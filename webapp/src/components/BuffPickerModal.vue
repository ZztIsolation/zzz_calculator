<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue"
import { NButton, NCheckbox, NInput, NInputNumber, NModal, NRadioButton, NRadioGroup, NSelect, NScrollbar, NTabPane, NTabs, NTag, NTooltip } from "naive-ui"
import { Disc3, Plus, Radio } from "lucide-vue-next"
import ExpandToggle from "@/components/ExpandToggle.vue"
import { BUFF_EFFECT_GROUPS, effectGroupsForRules, type BuffEffectGroup } from "@/utils/buffEffectGroups"
import { buffEffectSummary } from "@/utils/buffEffectSummary"
import { buffApplicabilityForAgent, ruleApplicabilityForAgent } from "@/utils/buffApplicability"
import {
  coverageMaxPercent,
  coverageMinPercent,
  coverageStepPercent,
  coverageToPercent,
  percentToCoverage,
  stripTrailingCoverageText,
} from "@/utils/coveragePercent"
import ImageAvatar from "@/components/ImageAvatar.vue"
import LayerSlider from "@/components/LayerSlider.vue"
import TeamGearDropdown from "@/components/TeamGearDropdown.vue"
import TeamMoreMenu from "@/components/TeamMoreMenu.vue"
import TeammateInlinePicker from "@/components/TeammateInlinePicker.vue"
import TeammateSelect from "@/components/TeammateSelect.vue"
import TeammateBuffCard from "@/components/TeammateBuffCard.vue"
import {
  hasImportedRuntimeOverride,
  hasImportedTeammateHistory,
  recordEnkaTeammateEdit,
  sameTeammateValue,
  syncEnkaTeammates,
  teammateImportStatus,
  teammateLoadoutOptions,
  teammateRecordSourceLabel,
  type TeammateSources,
  type TeammateSyncOperation,
  type TeammateSyncSummary,
} from '@/utils/enkaTeammates'
import { thumbnailForBuff } from "@/utils/assets"
import {
  inferBuffPickerState,
  clearManualTeammateKeys,
  hasManualTeammateKey,
  normalizeBuffPickerState,
  teammateCinemaLevel,
  teammateOwnerId,
  type BuffPickerState,
} from "@/utils/teammateBuffPicker"
import {
  BUFF_CATEGORY_TABS,
  buildCombatBuffGroups,
  teammateBuffCandidates,
  teamWEngineBuffCandidates,
  type BuffCategory,
} from "@/utils/combatBuffs"
import { damageSkillRowsWithGeneratedTotals } from "@core/skillMultiplierCandidates.js"
import { SKILL_TYPES, SKILL_TYPE_LABELS, normalizeSkillTargetsInValue, skillTypeForMove } from "@core/skillTargets.js"
import { attributeLabel, buffDisplayName, buffSubtitle, labelOf, specialtyLabel, statLabel } from "@/utils/format"
import {
  CUSTOM_BUFF_SKILL_STAT_OPTIONS,
  CUSTOM_BUFF_STAT_OPTIONS,
  RES_IGNORE_STAT_BY_ELEMENT,
  compareGameVersions,
  damageElementForAgent,
  damageElementShortLabel,
  effectRuleCoverage,
  effectRuleId,
  fieldBuffPeriod,
  fieldBuffPeriodKey,
  fieldBuffPeriodLabel,
  fieldBuffPhaseLabel,
  localizedText,
  normalizeCustomBuffEffect,
  normalizeCustomBuffStat,
  normalizeRuntimeForBuff,
  normalizedRuntimeParameterValue,
  runtimeEffectRules,
  runtimeParameterDefinitions,
  runtimeSourceGroups,
  runtimeStackGroups,
  runtimeCoverageForEffectRule,
  storedBuffModifierTexts,
  storedEffectRuleText,
} from "@core/shared-combat.js"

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
  save?: (payload: any) => Promise<void>
  outOfCombatPanel?: Record<string, number> | null
  modalTitle?: string
  allowedCategories?: BuffCategory[]
  initialTab?: BuffCategory | "skills"
  includeSkillsTab?: boolean
  skillLevelControls?: Array<{ id: string, label: string, value: number, options: Array<{ label: string, value: number }> }>
  scope?: "character" | "team" | "environment"
  initialTeamTarget?: "slot0" | "slot1" | "wengine" | "disc4"
  agentSummary?: {
    name: string
    meta?: string
    src?: string
    level?: number
    cinema?: number
    potential?: number | null
    core?: string
    wEngineName?: string
    wEngineLevel?: number
    refine?: number
  } | null
  targetConfig?: any
  damageElement?: string
  nextStepLabel?: string
  advanceNext?: () => void | Promise<void>
}>()

const emit = defineEmits<{
  "update:show": [value: boolean]
  apply: [value: {
    selectedBuffIds: string[]
    addedBuffs: any[]
    runtimeInputs: Record<string, any>
    buffPickerState: BuffPickerState | null
    skillLevels?: Record<string, number>
    targetConfig?: any
  }]
}>()

type PickerTabName = BuffCategory | "skills"
const allowsTeammateScope = computed(() =>
  !props.allowedCategories?.length
  || props.allowedCategories.some(cat => ["teammate", "teammateWEngine", "teammateDriveDisc"].includes(cat)),
)
const categoryTabs = computed<Array<{ name: PickerTabName, label: string }>>(() => {
  const allowed = props.allowedCategories?.length ? new Set(props.allowedCategories) : null
  const tabs: Array<{ name: PickerTabName, label: string }> = []
  if (props.includeSkillsTab) {
    tabs.push({ name: "skills", label: "基础与 5 技能" })
  }
  for (const tab of BUFF_CATEGORY_TABS) {
    if (!allowed || allowed.has(tab.name)) tabs.push(tab)
  }
  return tabs
})
const resolvedModalTitle = computed(() => String(props.modalTitle ?? "").trim() || "选择 Buff")
const isCharacterScoped = computed(() => props.scope === "character")
const isTeamScoped = computed(() => props.scope === "team")
const isEnvScoped = computed(() => props.scope === "environment")
const modalWidthStyle = computed(() => {
  if (isCharacterScoped.value) return "width: min(1060px, calc(100vw - 24px)); max-width: 1060px"
  if (isEnvScoped.value) return "width: min(1220px, calc(100vw - 24px)); max-width: 1220px"
  if (isTeamScoped.value) return "width: min(1440px, calc(100vw - 24px)); max-width: 1440px"
  return "width: min(1200px, calc(100vw - 16px)); max-width: 1200px"
})
const activeTab = ref<PickerTabName>("self")
const teamNavTarget = ref<"slot0" | "slot1" | "gear">("slot0")
const teamActiveSlot = ref<0 | 1>(0)
const teamPickingSlot = ref<0 | 1 | null>(null)
const teamActiveGearDropdown = ref<null | "wengine" | "disc4">(null)
const teamMoreOpenSlot = ref<0 | 1 | null>(null)
const teamExpandedGearLoreIds = ref<Set<string>>(new Set())
const teamGearEmptyCue = ref<{ wengine: boolean, disc4: boolean }>({ wengine: false, disc4: false })
const teamGearCueShownForSession = ref(false)
let teamGearCueTimer: ReturnType<typeof setTimeout> | null = null
const wengineRegionRef = ref<HTMLElement | null>(null)
const disc4RegionRef = ref<HTMLElement | null>(null)
const teamSyncSummary = ref<TeammateSyncSummary>({ equipmentOwnerNames: {}, slotIssues: {}, autoNotes: [] })
const teamSyncNotesOpen = ref(false)
const teamWEngineQuery = ref("")
const teamWEngineSpecialty = ref<string>("recommended")
const teamWEngineSearchRef = ref<any>(null)
const teamOverlayPortalRef = ref<HTMLElement | null>(null)
const characterToolsOpen = ref(false)

function clearTeamGearCueTimer() {
  if (teamGearCueTimer !== null) {
    clearTimeout(teamGearCueTimer)
    teamGearCueTimer = null
  }
}

function triggerTeamGearEmptyCue(wengine: boolean, disc4: boolean) {
  clearTeamGearCueTimer()
  teamGearEmptyCue.value = { wengine, disc4 }
  teamGearCueTimer = setTimeout(() => {
    teamGearEmptyCue.value = { wengine: false, disc4: false }
    teamGearCueTimer = null
  }, 2200)
}

onBeforeUnmount(() => {
  clearTeamGearCueTimer()
})

function setTeamGearDropdown(kind: "wengine" | "disc4", open: boolean) {
  if (open) {
    teamMoreOpenSlot.value = null
    if (teamGearEmptyCue.value[kind]) {
      teamGearEmptyCue.value = { ...teamGearEmptyCue.value, [kind]: false }
    }
    teamActiveGearDropdown.value = kind
    if (kind === "wengine") {
      if (!teamWEngineQuery.value.trim()) {
        teamWEngineSpecialty.value = currentTeamSpecialties.value.length ? "recommended" : "all"
      }
      void nextTick(() => {
        const inst = teamWEngineSearchRef.value
        if (inst && typeof inst.focus === "function") inst.focus()
      })
    }
  } else if (teamActiveGearDropdown.value === kind) {
    teamActiveGearDropdown.value = null
  }
}

function jumpOrOpenMobileGear(kind: "wengine" | "disc4") {
  teamNavTarget.value = "gear"
  activeTab.value = kind === "wengine" ? "teammateWEngine" : "teammateDriveDisc"
  const count = kind === "wengine" ? selectedTeamWEngineBuffs.value.length : selectedTeamDriveDiscBuffs.value.length
  if (!count) {
    void nextTick(() => setTeamGearDropdown(kind, true))
    return
  }
  void nextTick(() => {
    const el = kind === "wengine" ? wengineRegionRef.value : disc4RegionRef.value
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "start", behavior: "auto" })
    }
  })
}

function setTeamSlotMoreOpen(slotIndex: 0 | 1, open: boolean) {
  if (open) {
    teamActiveGearDropdown.value = null
    teamMoreOpenSlot.value = slotIndex
  } else if (teamMoreOpenSlot.value === slotIndex) {
    teamMoreOpenSlot.value = null
  }
}

function selectTeamNav(target: "slot0" | "slot1" | "gear") {
  teamNavTarget.value = target
  teamMoreOpenSlot.value = null
  if (target === "gear") {
    activeTab.value = "teammateWEngine"
    return
  }
  teamActiveGearDropdown.value = null
  activeTab.value = "teammate"
  const idx: 0 | 1 = target === "slot1" ? 1 : 0
  teamActiveSlot.value = idx
  teamPickingSlot.value = draftBuffPickerState.value.teammateSlots[idx] ? null : idx
}

function openTeamSlotPicker(index: 0 | 1) {
  teamMoreOpenSlot.value = null
  teamActiveGearDropdown.value = null
  teamActiveSlot.value = index
  teamNavTarget.value = index === 1 ? "slot1" : "slot0"
  activeTab.value = "teammate"
  teamPickingSlot.value = index
}

function cancelTeamSlotPicker() {
  const currentIdx = teamPickingSlot.value ?? teamActiveSlot.value
  teamPickingSlot.value = null
  const slots = draftBuffPickerState.value.teammateSlots
  if (!slots[currentIdx]) {
    const otherIdx: 0 | 1 = currentIdx === 0 ? 1 : 0
    if (slots[otherIdx]) {
      teamActiveSlot.value = otherIdx
      teamNavTarget.value = otherIdx === 1 ? "slot1" : "slot0"
    }
  }
}

function pickTeammateFromInline(teammateId: string) {
  const idx: 0 | 1 = teamPickingSlot.value ?? teamActiveSlot.value
  const previousCount = draftBuffPickerState.value.teammateSlots.filter(Boolean).length
  setTeammateSlot(idx, teammateId)
  teamActiveSlot.value = idx
  teamNavTarget.value = idx === 1 ? "slot1" : "slot0"
  teamPickingSlot.value = null
  const nextCount = draftBuffPickerState.value.teammateSlots.filter(Boolean).length
  if (previousCount < 2 && nextCount === 2 && !teamGearCueShownForSession.value) {
    teamGearCueShownForSession.value = true
    const emptyW = selectedTeamWEngineBuffs.value.length === 0
    const emptyD = selectedTeamDriveDiscBuffs.value.length === 0
    if (emptyW || emptyD) {
      triggerTeamGearEmptyCue(emptyW, emptyD)
    }
  }
}

function clearTeamSlot(index: 0 | 1) {
  teamMoreOpenSlot.value = null
  setTeammateSlot(index, null)
  teamActiveSlot.value = index
  teamNavTarget.value = index === 1 ? "slot1" : "slot0"
  activeTab.value = "teammate"
  teamPickingSlot.value = index
}

function isTeamGearLoreExpanded(id: string): boolean {
  return teamExpandedGearLoreIds.value.has(id)
}

function toggleTeamGearLore(id: string) {
  const next = new Set(teamExpandedGearLoreIds.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  teamExpandedGearLoreIds.value = next
}
const draftSkillLevels = ref<Record<string, number>>({})
const query = ref("")
const draft = ref<Set<string>>(new Set())
const draftAddedBuffs = ref<any[]>([])
const draftRuntimeInputs = ref<Record<string, any>>({})
const draftBuffPickerState = ref<BuffPickerState>({ teammateSlots: [null, null] })
const editingCustomBuffId = ref<string | null>(null)
const initialDraftSnapshot = ref("")
const saving = ref(false)
const saveError = ref('')
const resyncNotice = ref('')

function currentDraftSnapshot(): string {
  return JSON.stringify({
    selected: [...draft.value].sort(),
    added: draftAddedBuffs.value,
    runtime: draftRuntimeInputs.value,
    pickerState: draftBuffPickerState.value,
    skills: props.includeSkillsTab ? draftSkillLevels.value : null,
  })
}

const hasDraftChanges = computed(() =>
  Boolean(initialDraftSnapshot.value) && currentDraftSnapshot() !== initialDraftSnapshot.value,
)

function syncTeammates(operation: TeammateSyncOperation = { kind: 'refresh' }) {
  if (!allowsTeammateScope.value || !props.teammateSources) {
    teamSyncSummary.value = { equipmentOwnerNames: {}, slotIssues: {}, autoNotes: [] }
    return
  }
  const syncMeta = props.meta?.driveDiscSets?.length || !props.driveDiscSets?.length
    ? props.meta
    : { ...(props.meta ?? {}), driveDiscSets: props.driveDiscSets }
  const result = syncEnkaTeammates({
    selectedBuffIds: [...draft.value], addedBuffs: draftAddedBuffs.value,
    runtimeInputs: draftRuntimeInputs.value, buffPickerState: draftBuffPickerState.value,
  }, props.teammateSources, syncMeta, props.agentId ?? '', operation, props.wEngineId)
  draft.value = new Set(result.payload.selectedBuffIds)
  draftAddedBuffs.value = result.payload.addedBuffs
  draftRuntimeInputs.value = result.payload.runtimeInputs
  draftBuffPickerState.value = result.payload.buffPickerState
  teamSyncSummary.value = result.syncSummary ?? { equipmentOwnerNames: {}, slotIssues: {}, autoNotes: [] }
}

function applyDraftSkillPreset(preset: 12 | "max") {
  const controls = props.skillLevelControls ?? []
  const next = { ...draftSkillLevels.value }
  for (const control of controls) {
    const values = control.options.map(option => Number(option.value)).filter(Number.isFinite)
    if (!values.length) continue
    if (preset === "max") {
      next[control.id] = Math.max(...values)
    } else {
      const target = values.includes(12)
        ? 12
        : values.reduce((closest, val) => (Math.abs(val - 12) < Math.abs(closest - 12) ? val : closest), values[0])
      next[control.id] = target
    }
  }
  draftSkillLevels.value = next
}

function draftSkillPresetActive(preset: 12 | "max") {
  const controls = props.skillLevelControls ?? []
  if (!controls.length) return false
  return controls.every(control => {
    const values = control.options.map(option => Number(option.value)).filter(Number.isFinite)
    if (!values.length) return false
    const expected = preset === "max"
      ? Math.max(...values)
      : (values.includes(12) ? 12 : values.reduce((closest, val) => (Math.abs(val - 12) < Math.abs(closest - 12) ? val : closest), values[0]))
    return Number(draftSkillLevels.value[control.id] ?? control.value) === expected
  })
}

function setTeammateLoadout(index: number, value: string | null) {
  const slot = draftBuffPickerState.value.teammateSlots[index]
  if (!slot) return
  resyncNotice.value = ''
  recordEnkaTeammateEdit(draftBuffPickerState.value, `loadout:${index}`, value || null)
  if (value) slot.loadoutId = value
  else delete slot.loadoutId
  syncTeammates()
}

function teammateSourceLabel(buff: any): string {
  const owner = teammateOwnerId(buff)
  if (teammateImportStatus(props.teammateSources, owner) !== 'imported') return ''
  const enabledKey = `enabled:${buff.id}`
  if (hasManualTeammateKey(draftBuffPickerState.value, enabledKey)
    || Object.prototype.hasOwnProperty.call(draftBuffPickerState.value.enka?.overrides ?? {}, enabledKey)
    || hasImportedRuntimeOverride(draftBuffPickerState.value, buff.id)) return '用户修改'
  return teammateRecordSourceLabel(props.teammateSources, owner)
}
const fieldVersion = ref("")
const fieldPeriod = ref("")
const fieldName = ref("")
const bossVersion = ref("")
const bossPeriod = ref("")
const bossName = ref("")
const customName = ref("自定义 Buff")
const customRow = ref<any>({
  targetKind: "default",
  optionIndex: 0,
  value: 0,
  skillTargets: [],
})
// 记录用户手动切换过展开状态的条目：已选条目默认展开、未选默认收起，点箭头在默认值上取反。
const expandedBuffs = ref<Set<string>>(new Set())
// 筛选标签：效果分类、音擎特性；切换页签或重新打开弹窗时回到“全部”
const effectFilter = ref<BuffEffectGroup | "all">("all")
const specialtyFilter = ref<string>("all")
// 已选置顶以打开弹窗/切换页签时的选择为准，勾选时不立刻跳位，列表不会在手下移动
const pinnedIds = ref<Set<string>>(new Set())
function resetListFilters() {
  effectFilter.value = "all"
  specialtyFilter.value = "all"
  pinnedIds.value = new Set(draft.value)
}

function isBuffExpanded(buff: any) {
  return draft.value.has(buff?.id) !== expandedBuffs.value.has(String(buff?.id ?? ""))
}

function toggleBuffExpanded(buff: any) {
  const id = String(buff?.id ?? "")
  if (!id) return
  const next = new Set(expandedBuffs.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expandedBuffs.value = next
}

watch(() => props.show, value => {
  if (value) {
    draftAddedBuffs.value = normalizeSkillTargetsInValue(JSON.parse(JSON.stringify(props.addedBuffs ?? [])))
    const teamWEngineCandidates = teamWEngineBuffCandidates(props.meta, props.wEngineId, draftAddedBuffs.value)
    const teamWEngineCandidateIds = new Set(teamWEngineCandidates.map((buff: any) => buff.id))
    const selected = new Set(props.selectedIds)
    for (const item of draftAddedBuffs.value) {
      if (item?.sourceKind === "wEngineTeam" && teamWEngineCandidateIds.has(item.id)) {
        selected.add(item.id)
      }
    }
    draft.value = selected
    draftBuffPickerState.value = normalizeBuffPickerState(props.buffPickerState)
      ?? (allowsTeammateScope.value
        ? inferBuffPickerState(groupedBuffs.value.teammate ?? [], selected)
        : { teammateSlots: [null, null] })
    if (allowsTeammateScope.value) {
      syncSelectedTeamWEngineReferences(teamWEngineCandidates)
    }
    draftRuntimeInputs.value = JSON.parse(JSON.stringify(props.runtimeInputs ?? {}))
    draftSkillLevels.value = Object.fromEntries(
      (props.skillLevelControls ?? []).map(control => [control.id, Number(control.value)]),
    )
    saveError.value = ''
    resyncNotice.value = ''
    editingCustomBuffId.value = null
    if (allowsTeammateScope.value) {
      syncTeammates()
    }
    query.value = ""
    fieldVersion.value = ""
    fieldPeriod.value = ""
    fieldName.value = ""
    bossVersion.value = ""
    bossPeriod.value = ""
    bossName.value = ""
    const tabNames = categoryTabs.value.map(tab => tab.name)
    characterToolsOpen.value = false
    if (isCharacterScoped.value) {
      activeTab.value = "self"
    } else if (isTeamScoped.value) {
      clearTeamGearCueTimer()
      teamGearEmptyCue.value = { wengine: false, disc4: false }
      teamSyncNotesOpen.value = false
      teamWEngineQuery.value = ""
      teamExpandedGearLoreIds.value = new Set()
      teamActiveGearDropdown.value = null
      teamMoreOpenSlot.value = null
      const slots = draftBuffPickerState.value.teammateSlots
      teamGearCueShownForSession.value = Boolean(slots[0]?.teammateId && slots[1]?.teammateId)
      const target = props.initialTeamTarget
        ?? (props.initialTab === "teammateWEngine"
          ? "wengine"
          : props.initialTab === "teammateDriveDisc"
            ? "disc4"
            : "slot0")
      const isEmptyTeam = !slots[0] && !slots[1]
      if (target === "slot1") {
        teamActiveSlot.value = 1
        teamNavTarget.value = "slot1"
        activeTab.value = "teammate"
        teamPickingSlot.value = slots[1] ? null : 1
      } else if (target === "wengine" || target === "disc4") {
        teamActiveSlot.value = slots[0] ? 0 : (slots[1] ? 1 : 0)
        teamNavTarget.value = "gear"
        activeTab.value = target === "wengine" ? "teammateWEngine" : "teammateDriveDisc"
        teamPickingSlot.value = isEmptyTeam ? 0 : null
        void nextTick(() => setTeamGearDropdown(target, true))
      } else {
        const defaultIdx: 0 | 1 = slots[0] ? 0 : (slots[1] ? 1 : 0)
        teamActiveSlot.value = defaultIdx
        teamNavTarget.value = defaultIdx === 1 ? "slot1" : "slot0"
        activeTab.value = "teammate"
        teamPickingSlot.value = isEmptyTeam ? 0 : null
      }
      teamWEngineSpecialty.value = currentTeamSpecialties.value.length ? "recommended" : "all"
    } else {
      activeTab.value = props.initialTab && tabNames.includes(props.initialTab)
        ? props.initialTab
        : (tabNames[0] ?? "self")
    }
    expandedBuffs.value = new Set()
    expandedLoreBuffs.value = new Set()
    resetListFilters()
    syncFieldFilters()
    syncBossFilters()
    initialDraftSnapshot.value = currentDraftSnapshot()
  } else {
    clearTeamGearCueTimer()
    teamGearEmptyCue.value = { wengine: false, disc4: false }
    teamActiveGearDropdown.value = null
    teamMoreOpenSlot.value = null
    editingCustomBuffId.value = null
  }
})

const customTargetKindOptions = [
  { label: "常规属性 / 全局效果", value: "default" },
  { label: "指定角色招式", value: "specific" },
  { label: "通用技能大类", value: "skillType" },
]
const customSkillTypeOptions = SKILL_TYPES.map((value: string) => ({ label: SKILL_TYPE_LABELS[value] ?? value, value }))

type CustomBuffOption = [string, string, string, string | null]

const selectedAgent = computed(() => (props.meta?.agents ?? [])
  .find((agent: any) => agent?.id === props.agentId) ?? null)

const currentDamageElement = computed(() => damageElementForAgent(selectedAgent.value ?? {}))

const customOptionList = computed<CustomBuffOption[]>(() => {
  const options = customRow.value.targetKind !== "default" ? CUSTOM_BUFF_SKILL_STAT_OPTIONS : CUSTOM_BUFF_STAT_OPTIONS
  if (currentDamageElement.value !== "lumiflux") return options
  return options.filter(([stat]) => !["enemyResReduction", "allResIgnore", "currentResIgnore"].includes(stat))
})

const customStatOptions = computed(() => customOptionList.value.map((option, index) => ({
  label: option[1],
  value: index,
})))

const displayAgents = computed(() => props.meta?.displayAgents ?? props.meta?.agents ?? [])
const displayAgentSkills = computed(() => props.meta?.displayAgentSkills ?? props.meta?.agentSkills ?? [])

const agentSkillOptions = computed(() => displayAgentSkills.value.map((skill: any) => {
  const agent = displayAgents.value.find((item: any) => item?.id === skill?.agentId || item?.id === skill?.id)
  const label = localizedText(agent?.name) || localizedText(skill?.name) || skill?.id
  return {
    label: String(label).replace(/技能倍率$/u, "").trim() || skill?.id,
    value: skill?.id,
  }
}).filter((option: any) => option.value))

const defaultSkillCatalog = computed(() => displayAgentSkills.value
  .find((skill: any) => skill?.id === props.agentId || skill?.agentId === props.agentId)
  ?? (props.meta?.agentSkills ?? [])[0]
  ?? null)

function skillCatalogById(agentSkillId = "") {
  return displayAgentSkills.value.find((skill: any) => skill?.id === agentSkillId || skill?.agentId === agentSkillId)
    ?? defaultSkillCatalog.value
    ?? null
}

function rowsForSkillTarget(category: any, move: any) {
  return damageSkillRowsWithGeneratedTotals(category ?? {}, move ?? {})
}

function optionValueExists(options: Array<{ value: string }>, value = "") {
  return options.some(option => option.value === value)
}

function normalizedCustomSkillTarget(target: any = {}) {
  const selectedSkillId = target.agentSkillId && optionValueExists(agentSkillOptions.value, target.agentSkillId)
    ? target.agentSkillId
    : defaultSkillCatalog.value?.id ?? agentSkillOptions.value[0]?.value ?? ""
  const skill = skillCatalogById(selectedSkillId)
  const categories = skill?.categories ?? []
  const availableTypes = SKILL_TYPES.filter((skillType: string) => categories.some((category: any) =>
    (category.moves ?? []).some((move: any) => skillTypeForMove(category, move) === skillType)))
  const selectedSkillType = availableTypes.includes(target.skillType) ? target.skillType : availableTypes[0] ?? "basic"
  const category = categories.find((item: any) => item?.id === target.categoryId
    && (item.moves ?? []).some((move: any) => skillTypeForMove(item, move) === selectedSkillType))
    ?? categories.find((item: any) => (item.moves ?? []).some((move: any) => skillTypeForMove(item, move) === selectedSkillType))
    ?? null
  const moves = (category?.moves ?? []).filter((move: any) => skillTypeForMove(category, move) === selectedSkillType)
  const explicitlyAllMoves = Object.prototype.hasOwnProperty.call(target, "moveId") && !target.moveId
  const move = explicitlyAllMoves ? null : moves.find((item: any) => item?.id === target.moveId) ?? moves[0] ?? null
  const rows = rowsForSkillTarget(category, move)
  const row = rows.find((item: any) => item?.id === target.rowId) ?? null
  return {
    kind: "specific",
    agentSkillId: selectedSkillId,
    categoryId: category?.id ?? "",
    skillType: selectedSkillType,
    ...(move ? { moveId: move.id } : {}),
    ...(row ? { rowId: row.id } : {}),
  }
}

const customSkillTargetFields = computed(() => {
  const current = normalizedCustomSkillTarget(customRow.value.skillTargets?.[0] ?? {})
  const skill = skillCatalogById(current.agentSkillId)
  const categories = skill?.categories ?? []
  const category = categories.find((item: any) => item?.id === current.categoryId) ?? null
  const moves = (category?.moves ?? []).filter((item: any) => skillTypeForMove(category, item) === current.skillType)
  const move = moves.find((item: any) => item?.id === current.moveId) ?? null
  const availableTypes = new Set<string>()
  for (const candidateCategory of categories) for (const candidateMove of candidateCategory.moves ?? []) {
    const skillType = skillTypeForMove(candidateCategory, candidateMove)
    if (skillType) availableTypes.add(skillType)
  }
  return {
    target: current,
    skillOptions: agentSkillOptions.value,
    skillTypeOptions: customSkillTypeOptions.filter(option => availableTypes.has(option.value)),
    moveOptions: [
      { label: "该角色此大类的全部招式", value: "" },
      ...moves.map((item: any) => ({ label: labelOf(item), value: item.id })),
    ],
    rowOptions: [
      { label: "整招式", value: "" },
      ...rowsForSkillTarget(category, move).map((item: any) => ({
        label: localizedText(item?.label) || labelOf(item) || item?.id,
        value: item.id,
      })),
    ],
  }
})

function setCustomTargetKind(value: string) {
  const targetKind = ["specific", "skillType"].includes(value) ? value : "default"
  customRow.value = {
    targetKind,
    optionIndex: 0,
    value: customRow.value.value ?? 0,
    skillTargets: targetKind === "specific"
      ? [normalizedCustomSkillTarget({})]
      : targetKind === "skillType"
        ? [{ kind: "skillType", skillType: "basic" }]
        : [],
  }
}

function setCustomOptionIndex(value: number | string) {
  customRow.value = {
    ...customRow.value,
    optionIndex: Number(value) || 0,
  }
}

function setCustomSkillTarget(target: any) {
  customRow.value = {
    ...customRow.value,
    skillTargets: [normalizedCustomSkillTarget(target)],
  }
}

function updateCustomSkillAgent(agentSkillId: string) {
  setCustomSkillTarget({ agentSkillId })
}

function updateCustomSkillType(skillType: string) {
  const current = customSkillTargetFields.value.target
  setCustomSkillTarget({ agentSkillId: current.agentSkillId, skillType })
}

function updateCustomGeneralSkillTypes(values: Array<string | number>) {
  customRow.value = {
    ...customRow.value,
    skillTargets: values.map(value => ({ kind: "skillType", skillType: String(value) })),
  }
}

function updateCustomSkillMove(moveId: string) {
  const current = customSkillTargetFields.value.target
  setCustomSkillTarget({
    agentSkillId: current.agentSkillId,
    categoryId: current.categoryId,
    skillType: current.skillType,
    moveId,
  })
}

function updateCustomSkillRow(rowId: string) {
  const current = customSkillTargetFields.value.target
  setCustomSkillTarget({
    ...current,
    rowId,
  })
}

function fallbackCategoryForDefaultId(id: string): BuffCategory {
  if (id.startsWith("wEngine:")) {
    return "selfWEngine"
  }
  return "self"
}

function fallbackDefaultBuff(id: string) {
  return {
    id,
    name: { zhCN: id.includes(".self") ? "音擎自身 Buff" : id.includes(".team") ? "音擎团队 Buff" : "默认 Buff" },
    sourceCategory: id.startsWith("wEngine:") ? "wEngine" : "agent",
    sourceType: id.startsWith("wEngine:") ? "wEngine" : "self",
    sourceKind: id.startsWith("wEngine:") ? "wEngine" : "self",
    conditionLabel: { zhCN: "默认启用，可在此手动取消" },
    effects: [],
  }
}

const groupedBuffs = computed(() => {
  const groups = buildCombatBuffGroups({
    meta: props.meta,
    catalogBuffs: props.buffs ?? [],
    driveDiscSets: props.driveDiscSets ?? [],
    agentId: props.agentId,
    coreSkillLevel: props.coreSkillLevel,
    cinemaLevel: props.cinemaLevel,
    potentialLevel: props.potentialLevel,
    wEngineId: props.wEngineId,
    wEngineModificationLevel: props.wEngineModificationLevel,
    addedBuffs: draftAddedBuffs.value,
  })
  const existing = new Set(Object.values(groups).flat().map((buff: any) => buff?.id))
  for (const id of props.defaultIds ?? []) {
    if (!existing.has(id)) {
      groups[fallbackCategoryForDefaultId(id)].push(fallbackDefaultBuff(id))
      existing.add(id)
    }
  }
  groups.teammate = groups.teammate.filter((buff: any) => buff?.hidden !== true)
  return groups
})

function buffText(buff: any) {
  const period = fieldBuffPeriod(buff)
  const bossEntryText = [...(buff?.playerBuffs ?? []), ...(buff?.playerDebuffs ?? [])]
    .flatMap(entry => [localizedText(entry?.name), localizedText(entry?.description), localizedText(entry?.unmodeledReason)])
  return [
    buffDisplayName(buff),
    localizedText(buff?.name),
    localizedText(buff?.description),
    localizedText(buff?.conditionLabel),
    localizedText(buff?.sourceLabel),
    localizedText(buff?.source),
    localizedText(buff?.sourcePeriod),
    period.gameVersion,
    fieldBuffPhaseLabel(buff),
    localizedText(buff?.ownerName),
    buff?.teammateAttribute ? attributeLabel(buff.teammateAttribute) : "",
    buff?.teammateSpecialty ? specialtyLabel(buff.teammateSpecialty) : "",
    ...(buff?.aliases ?? []),
    ...bossAppearances(buff).map(bossAppearanceLabel),
    localizedText(buff?.enemyIntel),
    ...bossEntryText,
    buff?.id,
  ].filter(Boolean).join(" ").toLowerCase()
}

const fieldBuffs = computed(() => groupedBuffs.value.field ?? [])
const bossBuffs = computed(() => groupedBuffs.value.boss ?? [])

const bossModeLabels: Record<string, string> = {
  critical_assault: "危局强袭战",
  defense_v5: "式舆防卫战",
}

const bossElementLabels: Record<string, string> = {
  physical: "物理",
  fire: "火",
  ice: "冰",
  electric: "电",
  ether: "以太",
  wind: "风",
}

function bossAppearances(buff: any) {
  if (Array.isArray(buff?.appearances) && buff.appearances.length) return buff.appearances
  const period = fieldBuffPeriod(buff)
  return period.gameVersion ? [period] : []
}

function bossAppearanceKey(appearance: any) {
  return [appearance?.modeId ?? "", appearance?.gameVersion ?? "", Number(appearance?.phaseNo) || ""].join(":")
}

function bossAppearanceLabel(appearance: any) {
  const mode = bossModeLabels[String(appearance?.modeId ?? "")] ?? String(appearance?.modeId ?? "敌情")
  const version = String(appearance?.gameVersion ?? "?")
  const phase = Number(appearance?.phaseNo)
  return `${mode} · ${version}版本第${Number.isFinite(phase) ? phase : "?"}期`
}

function bossMatchesAppearance(buff: any, version: string, periodKey = "") {
  return bossAppearances(buff).some((appearance: any) => (
    (!version || appearance.gameVersion === version)
      && (!periodKey || bossAppearanceKey(appearance) === periodKey)
  ))
}

function bossDisplayName(buff: any) {
  return localizedText(buff?.bossName) || buffDisplayName(buff)
}

function bossEntryGroups(buff: any) {
  return [
    { key: "buffs", label: "玩家增益", entries: buff?.playerBuffs ?? [] },
    { key: "debuffs", label: "玩家减益", entries: buff?.playerDebuffs ?? [] },
  ].filter(group => group.entries.length)
}

const fieldVersionOptions = computed(() => {
  const versions = [...new Set(fieldBuffs.value
    .map(buff => fieldBuffPeriod(buff).gameVersion)
    .filter(Boolean))]
  return versions
    .sort((left, right) => compareGameVersions(right, left))
    .map(version => ({ label: `${version}版本`, value: version }))
})

const selectedFieldVersion = computed(() => fieldVersion.value || fieldVersionOptions.value[0]?.value || "")

const fieldPeriodOptions = computed(() => {
  const seen = new Set<string>()
  return fieldBuffs.value
    .filter(buff => fieldBuffPeriod(buff).gameVersion === selectedFieldVersion.value)
    .sort((left, right) => {
      const leftPeriod = fieldBuffPeriod(left)
      const rightPeriod = fieldBuffPeriod(right)
      const phaseOrder = rightPeriod.phaseNo - leftPeriod.phaseNo
      if (phaseOrder !== 0) return phaseOrder
      // When both modes publish the same current phase, Defense Battle is the active default.
      const modeOrder = (modeId: string) => modeId === "defense_v5" ? 1 : 0
      return modeOrder(rightPeriod.modeId) - modeOrder(leftPeriod.modeId)
    })
    .map(buff => {
      const key = fieldBuffPeriodKey(buff)
      if (!key || seen.has(key)) {
        return null
      }
      seen.add(key)
      return {
        label: fieldBuffPeriodLabel(buff) || fieldBuffPhaseLabel(buff) || key,
        value: key,
      }
    })
    .filter(Boolean) as Array<{ label: string, value: string }>
})

const selectedFieldPeriod = computed(() => fieldPeriod.value || fieldPeriodOptions.value[0]?.value || "")

const fieldNameOptions = computed(() => [
  { label: "全部名称", value: "" },
  ...fieldBuffs.value
    .filter(buff => fieldBuffPeriod(buff).gameVersion === selectedFieldVersion.value)
    .filter(buff => !selectedFieldPeriod.value || fieldBuffPeriodKey(buff) === selectedFieldPeriod.value)
    .map(buff => ({
      label: buffDisplayName(buff),
      value: buff.id,
    })),
])

function syncFieldFilters() {
  const nextVersion = fieldVersionOptions.value[0]?.value ?? ""
  if (!fieldVersion.value || !fieldVersionOptions.value.some(option => option.value === fieldVersion.value)) {
    fieldVersion.value = nextVersion
  }

  const nextPeriod = fieldPeriodOptions.value[0]?.value ?? ""
  if (!fieldPeriod.value || !fieldPeriodOptions.value.some(option => option.value === fieldPeriod.value)) {
    fieldPeriod.value = nextPeriod
  }

  if (fieldName.value && !fieldNameOptions.value.some(option => option.value === fieldName.value)) {
    fieldName.value = ""
  }
}

let pendingLocatedFieldPeriod = ""
let pendingLocatedBossPeriod = ""

watch(fieldBuffs, syncFieldFilters)
watch(fieldVersion, () => {
  fieldPeriod.value = pendingLocatedFieldPeriod
  pendingLocatedFieldPeriod = ""
  fieldName.value = ""
  syncFieldFilters()
})
watch(fieldPeriod, () => {
  fieldName.value = ""
  syncFieldFilters()
})

function fieldBuffMatchesFilters(buff: any) {
  const period = fieldBuffPeriod(buff)
  return (!selectedFieldVersion.value || period.gameVersion === selectedFieldVersion.value)
    && (!selectedFieldPeriod.value || fieldBuffPeriodKey(buff) === selectedFieldPeriod.value)
    && (!fieldName.value || buff.id === fieldName.value)
}

const bossVersionOptions = computed(() => {
  const versions = [...new Set(bossBuffs.value
    .flatMap(buff => bossAppearances(buff).map((appearance: any) => appearance.gameVersion))
    .filter(Boolean))]
  return versions
    .sort((left, right) => compareGameVersions(right, left))
    .map(version => ({ label: `${version}版本`, value: version }))
})

const selectedBossVersion = computed(() => bossVersion.value || bossVersionOptions.value[0]?.value || "")

const bossPeriodOptions = computed(() => {
  const appearances = bossBuffs.value
    .flatMap(buff => bossAppearances(buff))
    .filter((appearance: any) => appearance.gameVersion === selectedBossVersion.value)
    .sort((left: any, right: any) => Number(right.phaseNo) - Number(left.phaseNo)
      || String(right.modeId).localeCompare(String(left.modeId)))
  const seen = new Set<string>()
  return appearances.flatMap((appearance: any) => {
    const key = bossAppearanceKey(appearance)
    if (!key || seen.has(key)) return []
    seen.add(key)
    return [{ label: bossAppearanceLabel(appearance), value: key }]
  })
})

const selectedBossPeriod = computed(() => bossPeriod.value || bossPeriodOptions.value[0]?.value || "")

const bossNameOptions = computed(() => {
  const seen = new Set<string>()
  return [
    { label: "全部 Boss", value: "" },
    ...bossBuffs.value
      .filter(buff => bossMatchesAppearance(buff, selectedBossVersion.value, selectedBossPeriod.value))
      .flatMap(buff => {
        const value = String(buff?.bossId ?? buff?.id ?? "")
        if (!value || seen.has(value)) return []
        seen.add(value)
        return [{ label: bossDisplayName(buff), value }]
      }),
  ]
})

function syncBossFilters() {
  const nextVersion = bossVersionOptions.value[0]?.value ?? ""
  if (!bossVersion.value || !bossVersionOptions.value.some(option => option.value === bossVersion.value)) {
    bossVersion.value = nextVersion
  }
  const nextPeriod = bossPeriodOptions.value[0]?.value ?? ""
  if (!bossPeriod.value || !bossPeriodOptions.value.some(option => option.value === bossPeriod.value)) {
    bossPeriod.value = nextPeriod
  }
  if (bossName.value && !bossNameOptions.value.some(option => option.value === bossName.value)) {
    bossName.value = ""
  }
}

watch(bossBuffs, syncBossFilters)
watch(bossVersion, () => {
  bossPeriod.value = pendingLocatedBossPeriod
  pendingLocatedBossPeriod = ""
  bossName.value = ""
  syncBossFilters()
})
watch(bossPeriod, () => {
  bossName.value = ""
  syncBossFilters()
})

function bossBuffMatchesFilters(buff: any) {
  return bossMatchesAppearance(buff, selectedBossVersion.value, selectedBossPeriod.value)
    && (!bossName.value || String(buff?.bossId ?? buff?.id ?? "") === bossName.value)
}

const teammateOwners = computed(() => {
  const owners = new Map<string, any>()
  for (const buff of groupedBuffs.value.teammate) {
    const id = teammateOwnerId(buff)
    if (id && id !== props.agentId && !owners.has(id)) owners.set(id, buff)
  }
  return [...owners].map(([value, buff]) => ({
    value,
    label: localizedText(buff.ownerName ?? buff.teammateName) || value,
    buff,
  }))
})

const teammateCinemaOptions = Array.from({ length: 7 }, (_, value) => ({ label: `${value} 影`, value }))

function teammateOptionsFor(index: number) {
  const otherId = draftBuffPickerState.value.teammateSlots[1 - index]?.teammateId
  return teammateOwners.value
    .filter(owner => owner.value !== otherId)
    .map(({ label, value, buff }) => ({
      label,
      value,
      attribute: buff.teammateAttribute ?? undefined,
      specialty: buff.teammateSpecialty ?? undefined,
      avatar: thumbnailForBuff(buff),
      aliases: Array.isArray(buff.aliases) ? buff.aliases : [],
      importStatus: teammateImportStatus(props.teammateSources, value),
    }))
}

function setTeammateSlot(index: number, value: string | null) {
  const teammateId = String(value ?? "").trim()
  const slots = draftBuffPickerState.value.teammateSlots
  const previousId = slots[index]?.teammateId
  if ((previousId ?? "") === teammateId || (teammateId && (slots[1 - index]?.teammateId === teammateId
    || !teammateOwners.value.some(owner => owner.value === teammateId)))) return

  recordEnkaTeammateEdit(draftBuffPickerState.value, `slot:${index}:teammateId`, teammateId || null, previousId || null)

  if (previousId) {
    // Include catalog entries that are no longer displayed when removing an owner.
    const meta = props.meta ?? {}
    const allCandidates = teammateBuffCandidates({
      ...meta,
      displayTeammateCombatBuffGroups: meta.teammateCombatBuffGroups ?? meta.displayTeammateCombatBuffGroups,
      displayCombatBuffs: meta.combatBuffs ?? meta.displayCombatBuffs,
    })
    const ids = new Set([...groupedBuffs.value.teammate, ...allCandidates]
      .filter(buff => teammateOwnerId(buff) === previousId).map(buff => buff.id))
    const otherSlotId = slots[1 - index]?.teammateId ?? ""
    const otherImportedEngineId = otherSlotId
      && teammateImportStatus(props.teammateSources, otherSlotId) === 'imported'
      ? props.teammateSources?.history?.[otherSlotId]?.snapshot?.wEngine?.id
      : null
    const sharedEngineBuffId = otherImportedEngineId ? `wEngine:${otherImportedEngineId}.team` : ""
    const previousOwnedKeys = new Set(
      Object.entries(draftBuffPickerState.value.enka?.owners ?? {})
        .filter(([, owner]) => owner === previousId)
        .map(([key]) => key),
    )
    const previousEngineId = teammateImportStatus(props.teammateSources, previousId) === 'imported'
      ? props.teammateSources?.history?.[previousId]?.snapshot?.wEngine?.id
      : null
    const previousEngineBuffId = previousEngineId ? `wEngine:${previousEngineId}.team` : ""
    if (previousEngineBuffId && previousEngineBuffId !== sharedEngineBuffId) {
      previousOwnedKeys.add(`enabled:${previousEngineBuffId}`)
      previousOwnedKeys.add(`engine:${previousEngineBuffId}`)
      previousOwnedKeys.add(`runtime:${previousEngineBuffId}`)
    }
    clearManualTeammateKeys(draftBuffPickerState.value, key => key === `cinema:${previousId}`
      || previousOwnedKeys.has(key)
      || [...ids].some(id => key === `enabled:${id}` || key === `runtime:${id}` || key === `engine:${id}`))
    draft.value = new Set([...draft.value].filter(id => !ids.has(id)))
    draftRuntimeInputs.value = Object.fromEntries(Object.entries(draftRuntimeInputs.value)
      .filter(([id]) => !ids.has(id) && id !== `teammate:${previousId}`))
  }
  const nextSlots = [...slots] as BuffPickerState["teammateSlots"]
  nextSlots[index] = teammateId ? { teammateId, cinemaLevel: 0 } : null
  draftBuffPickerState.value = { ...draftBuffPickerState.value, teammateSlots: nextSlots }
  if (teammateId) {
    for (const buff of groupedBuffs.value.teammate) {
      if (teammateOwnerId(buff) === teammateId && teammateCinemaLevel(buff) === null) toggle(buff.id, true, false)
    }
  }
  resyncNotice.value = ''
  syncTeammates({ kind: 'select', slotIndex: index })
}

function setTeammateCinema(index: number, value: number) {
  const slot = draftBuffPickerState.value.teammateSlots[index]
  const cinemaLevel = Math.max(0, Math.min(6, Math.trunc(Number(value) || 0)))
  if (!slot || slot.cinemaLevel === cinemaLevel) return
  resyncNotice.value = ''
  recordEnkaTeammateEdit(draftBuffPickerState.value, `cinema:${slot.teammateId}`, cinemaLevel, slot.cinemaLevel)
  const slots = [...draftBuffPickerState.value.teammateSlots] as BuffPickerState["teammateSlots"]
  slots[index] = { ...slot, cinemaLevel }
  draftBuffPickerState.value = { ...draftBuffPickerState.value, teammateSlots: slots }
  const source = props.teammateSources
  if (teammateImportStatus(source, slot.teammateId) === 'imported') {
    syncTeammates({ kind: 'cinema', slotIndex: index })
    return
  }
  for (const buff of groupedBuffs.value.teammate) {
    const level = teammateCinemaLevel(buff)
    if (teammateOwnerId(buff) === slot.teammateId && level !== null) toggle(buff.id, level <= cinemaLevel, false)
  }
}

function teammateCinemaSource(index: number): string {
  const slot = draftBuffPickerState.value.teammateSlots[index]
  if (!slot) return ''
  if (teammateImportStatus(props.teammateSources, slot.teammateId) !== 'imported') return ''
  if (hasManualTeammateKey(draftBuffPickerState.value, `cinema:${slot.teammateId}`)
    || Object.prototype.hasOwnProperty.call(draftBuffPickerState.value.enka?.overrides ?? {}, `cinema:${slot.teammateId}`)) return '用户修改'
  return teammateRecordSourceLabel(props.teammateSources, slot.teammateId)
}

const hasSelectedImportedTeammate = computed(() =>
  draftBuffPickerState.value.teammateSlots.some(slot =>
    Boolean(slot && slot.teammateId !== props.agentId
      && teammateImportStatus(props.teammateSources, slot.teammateId) === 'imported')))

const canResyncTeammates = computed(() => {
  if (!props.show || (!isTeamScoped.value && activeTab.value !== 'teammate') || !props.teammateSources || !hasSelectedImportedTeammate.value) {
    return false
  }
  const currentSelected = [...draft.value].sort()
  const resynced = syncEnkaTeammates({
    selectedBuffIds: [...draft.value],
    addedBuffs: draftAddedBuffs.value,
    runtimeInputs: draftRuntimeInputs.value,
    buffPickerState: draftBuffPickerState.value,
  }, props.teammateSources, props.meta, props.agentId ?? '', { kind: 'resync' }, props.wEngineId).payload

  const sortAddedBuffs = (items: any[] | undefined) => [...(items ?? [])].sort((left, right) => {
    const leftKey = `${String(left?.sourceKind ?? '')}:${String(left?.id ?? '')}`
    const rightKey = `${String(right?.sourceKind ?? '')}:${String(right?.id ?? '')}`
    return leftKey.localeCompare(rightKey)
  })
  const resyncedSelected = [...(resynced.selectedBuffIds ?? [])].sort()
  if (!sameTeammateValue(currentSelected, resyncedSelected)) return true
  if (!sameTeammateValue(sortAddedBuffs(draftAddedBuffs.value), sortAddedBuffs(resynced.addedBuffs))) return true
  if (!sameTeammateValue(draftRuntimeInputs.value, resynced.runtimeInputs)) return true
  if (!sameTeammateValue(draftBuffPickerState.value.teammateSlots, resynced.buffPickerState?.teammateSlots)) return true

  const slots = draftBuffPickerState.value.teammateSlots
  for (let index = 0; index < slots.length; index += 1) {
    if (teammateCinemaSource(index) === '用户修改') return true
  }
  const activeImportedOwners = new Set(
    slots
      .filter(slot => slot && slot.teammateId !== props.agentId
        && teammateImportStatus(props.teammateSources, slot.teammateId) === 'imported')
      .map(slot => slot!.teammateId),
  )
  for (const buff of groupedBuffs.value.teammate ?? []) {
    if (activeImportedOwners.has(teammateOwnerId(buff)) && teammateSourceLabel(buff) === '用户修改') return true
  }
  return false
})

const resyncTeammateTooltip = computed(() => {
  if (!hasSelectedImportedTeammate.value) {
    return '当前未选择已导入资料的队友。'
  }
  if (!canResyncTeammates.value) {
    return '当前队友配置已与导入数据一致，无需重置（仅同步影画、技能等级、音擎、Buff 勾选与驱动盘，保留手填面板与覆盖率）。'
  }
  return '将当前队友的影画、技能等级、音擎、Buff 勾选与驱动盘恢复为最近一次导入的数据（保留手填面板与覆盖率，点「应用选择」后生效）。'
})

function resyncTeammatesFromImport() {
  if (!canResyncTeammates.value) return
  syncTeammates({ kind: 'resync' })
  teamMoreOpenSlot.value = null
  resyncNotice.value = '已重置为导入配置，点击「应用选择」后生效。'
}

const categoryBuffs = computed(() => {
  if (activeTab.value === "skills") return []
  const needle = query.value.trim().toLowerCase()
  const source = activeTab.value === "field"
    ? (isEnvScoped.value && needle ? fieldBuffs.value : fieldBuffs.value.filter(fieldBuffMatchesFilters))
    : activeTab.value === "boss"
      ? (isEnvScoped.value && needle ? bossBuffs.value : bossBuffs.value.filter(bossBuffMatchesFilters))
      : activeTab.value === "teammate"
        ? (groupedBuffs.value.teammate ?? []).filter(buff => draftBuffPickerState.value.teammateSlots
          .some(slot => slot?.teammateId === teammateOwnerId(buff)))
        : groupedBuffs.value[activeTab.value] ?? []
  return source
    .filter(buff => !needle || buffText(buff).includes(needle))
})

function effectGroupsFor(buff: any): Set<BuffEffectGroup> {
  return effectGroupsForRules(runtimeEffectRules(buff, runtimeFor(buff)))
}

function buffSpecialty(buff: any): string {
  return String(buff?.ownerSpecialty ?? "")
}

// 当前页签里实际出现的效果分类 / 特性，只显示有内容的标签
const effectFilterOptions = computed(() => {
  if (activeTab.value === "custom") return []
  const present = new Set<BuffEffectGroup>()
  for (const buff of categoryBuffs.value) for (const group of effectGroupsFor(buff)) present.add(group)
  return BUFF_EFFECT_GROUPS.filter(group => present.has(group.id))
})
const specialtyFilterOptions = computed(() => {
  if (activeTab.value !== "teammateWEngine") return []
  const present = [...new Set(categoryBuffs.value.map(buffSpecialty).filter(Boolean))]
  return present.map(value => ({ value, label: specialtyLabel(value) || value }))
})

// 搜索或场地条件改变后，不让不可见的旧筛选继续隐藏所有结果。
watch(effectFilterOptions, options => {
  if (effectFilter.value !== "all" && !options.some(option => option.id === effectFilter.value)) effectFilter.value = "all"
})
watch(specialtyFilterOptions, options => {
  if (specialtyFilter.value !== "all" && !options.some(option => option.value === specialtyFilter.value)) specialtyFilter.value = "all"
})

const filteredCategoryBuffs = computed(() => {
  const filtered = categoryBuffs.value.filter(buff =>
    (effectFilter.value === "all" || effectGroupsFor(buff).has(effectFilter.value))
    && (specialtyFilter.value === "all" || buffSpecialty(buff) === specialtyFilter.value))
  const pinned = filtered.filter(buff => pinnedIds.value.has(buff.id))
  return pinned.length ? [...pinned, ...filtered.filter(buff => !pinnedIds.value.has(buff.id))] : filtered
})

watch(activeTab, () => {
  if (isEnvScoped.value) query.value = ""
  resetListFilters()
})

const customBuffs = computed(() => {
  const needle = query.value.trim().toLowerCase()
  return draftAddedBuffs.value
    .filter(buff => buff?.sourceKind === "custom")
    .filter(buff => !needle || buffText(buff).includes(needle))
})

const characterVisibleSelfBuffs = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const filtered = (groupedBuffs.value.self ?? []).filter(buff => !needle || buffText(buff).includes(needle))
  const pinned = filtered.filter(buff => pinnedIds.value.has(buff.id))
  return pinned.length ? [...pinned, ...filtered.filter(buff => !pinnedIds.value.has(buff.id))] : filtered
})

const characterVisibleWEngineBuffs = computed(() => {
  const needle = query.value.trim().toLowerCase()
  const filtered = (groupedBuffs.value.selfWEngine ?? []).filter(buff => !needle || buffText(buff).includes(needle))
  const pinned = filtered.filter(buff => pinnedIds.value.has(buff.id))
  return pinned.length ? [...pinned, ...filtered.filter(buff => !pinnedIds.value.has(buff.id))] : filtered
})

const visibleBuffs = computed(() => {
  if (isCharacterScoped.value) {
    return [...characterVisibleSelfBuffs.value, ...characterVisibleWEngineBuffs.value]
  }
  if (activeTab.value === "custom") {
    return customBuffs.value
  }
  return filteredCategoryBuffs.value
})

const activePinnedEnvBuff = computed(() => {
  if (!isEnvScoped.value) return null
  if (activeTab.value === "field") {
    return fieldBuffs.value.find(buff => draft.value.has(buff.id)) ?? null
  }
  if (activeTab.value === "boss") {
    return bossBuffs.value.find(buff => draft.value.has(buff.id)) ?? null
  }
  return null
})

const activePinnedEnvHidden = computed(() => {
  const active = activePinnedEnvBuff.value
  if (!active) return false
  return !visibleBuffs.value.some(buff => buff.id === active.id)
})

function activePinnedEnvMeta(buff: any): string {
  if (!buff) return ""
  if (activeTab.value === "field") {
    return localizedText(buff.sourcePeriod) || fieldBuffPeriodLabel(buff) || ""
  }
  const appearances = bossAppearances(buff)
  return appearances[0] ? bossAppearanceLabel(appearances[0]) : ""
}

function locatePinnedEnvBuff() {
  const active = activePinnedEnvBuff.value
  if (!active) return
  query.value = ""
  effectFilter.value = "all"
  if (activeTab.value === "field") {
    const period = fieldBuffPeriod(active)
    const key = fieldBuffPeriodKey(active)
    if (period.gameVersion && period.gameVersion !== fieldVersion.value) {
      pendingLocatedFieldPeriod = key || ""
      fieldVersion.value = period.gameVersion
    }
    if (key) fieldPeriod.value = key
    fieldName.value = ""
  } else if (activeTab.value === "boss") {
    const first = bossAppearances(active)[0]
    const key = first ? bossAppearanceKey(first) : ""
    if (first?.gameVersion && first.gameVersion !== bossVersion.value) {
      pendingLocatedBossPeriod = key || ""
      bossVersion.value = first.gameVersion
    }
    if (key) bossPeriod.value = key
    bossName.value = ""
  }
}

const envSelectedFieldBuff = computed(() =>
  fieldBuffs.value.find(buff => draft.value.has(buff.id)) ?? null,
)
const envSelectedBossBuff = computed(() =>
  bossBuffs.value.find(buff => draft.value.has(buff.id)) ?? null,
)
const envCustomBuffCount = computed(() =>
  draftAddedBuffs.value.filter(buff => buff?.sourceKind === "custom").length,
)

const envCategoryCards = computed(() => {
  return categoryTabs.value.map(tab => {
    if (tab.name === "field") {
      const selected = envSelectedFieldBuff.value
      return {
        name: tab.name,
        title: "场地 Buff",
        configured: Boolean(selected),
        badge: selected ? "已启用" : "未选择",
        statusText: selected ? envBuffDisplayTitle(selected) : "未选择场地增益",
      }
    }
    if (tab.name === "boss") {
      const selected = envSelectedBossBuff.value
      return {
        name: tab.name,
        title: "Boss Buff",
        configured: Boolean(selected),
        badge: selected ? "已关联目标" : "未选择",
        statusText: selected ? envBuffDisplayTitle(selected) : "选择危局 Boss · 自动联动目标",
      }
    }
    return {
      name: tab.name,
      title: "自定义 Buff",
      configured: envCustomBuffCount.value > 0,
      badge: envCustomBuffCount.value > 0 ? `${envCustomBuffCount.value} 项` : "未添加",
      statusText: envCustomBuffCount.value > 0 ? `已添加 ${envCustomBuffCount.value} 项自定义增益` : "按需补充全局或招式增益",
    }
  })
})

function envBuffDisplayTitle(buff: any): string {
  if (buff?.sourceType === "boss") return bossDisplayName(buff)
  return buffDisplayName(buff)
}

function envBuffPeriodMeta(buff: any): string {
  if (!buff) return ""
  if (buff.sourceType === "boss") {
    const appearances = bossAppearances(buff)
    return appearances[0] ? bossAppearanceLabel(appearances[0]) : ""
  }
  return localizedText(buff.sourcePeriod) || fieldBuffPeriodLabel(buff) || ""
}

function envBossIntelText(buff: any): string {
  if (!buff) return ""
  return localizedText(buff.enemyIntel).trim() || buffSubtitle(buff).trim()
}

function envEffectRowsFor(buff: any) {
  return effectRowsFor(buff).map((row: any) => ({
    ...row,
    applicability: ruleApplicabilityForAgent(row.rule, selectedAgent.value, props.meta),
  }))
}

function envBuffApplicabilityFor(buff: any) {
  return buffApplicabilityForAgent(
    envEffectRowsFor(buff),
    modifierLinesFor(buff),
    selectedAgent.value,
  )
}

const customQuickPresets = computed(() => {
  if (customRow.value.targetKind !== "default") return []
  const wanted: Array<{ label: string, match: (opt: CustomBuffOption) => boolean }> = [
    { label: "局外攻击%", match: ([stat, , , basis]) => stat === "atkPct" && basis === "outOfCombatAtk" },
    { label: "固定攻击", match: ([stat]) => stat === "atkFlat" },
    { label: "暴击率%", match: ([stat]) => stat === "critRate" },
    { label: "暴击伤害%", match: ([stat]) => stat === "critDmg" },
    { label: "通用增伤%", match: ([stat]) => stat === "dmgBonus" },
    { label: "减防%", match: ([stat]) => stat === "enemyDefReduction" },
    { label: "减抗%", match: ([stat]) => stat === "enemyResReduction" },
    { label: "失衡易伤%", match: ([stat]) => stat === "stunDmgMultiplierBonus" },
  ]
  const list = customOptionList.value
  return wanted.flatMap(item => {
    const index = list.findIndex(item.match)
    return index >= 0 ? [{ label: item.label, optionIndex: index }] : []
  })
})

function startEditCustomBuff(buff: any) {
  if (!buff) return
  const firstStat = Array.isArray(buff.stats) && buff.stats.length ? buff.stats[0] : null
  const firstEffect = Array.isArray(buff.effects) && buff.effects.length ? buff.effects[0] : null
  const entry = firstStat ?? firstEffect
  if (!entry) return

  let targetKind: "default" | "specific" | "skillType" = "default"
  let skillTargets: any[] = []
  if (firstEffect?.target?.kind === "skill" && Array.isArray(firstEffect.target.skillTargets) && firstEffect.target.skillTargets.length) {
    if (firstEffect.target.skillTargets[0]?.kind === "specific") {
      targetKind = "specific"
      skillTargets = [normalizedCustomSkillTarget(firstEffect.target.skillTargets[0])]
    } else {
      targetKind = "skillType"
      skillTargets = firstEffect.target.skillTargets.map((t: any) => ({ kind: "skillType", skillType: String(t.skillType ?? "basic") }))
    }
  }

  const options = targetKind !== "default" ? CUSTOM_BUFF_SKILL_STAT_OPTIONS : CUSTOM_BUFF_STAT_OPTIONS
  const filteredOptions = currentDamageElement.value === "lumiflux"
    ? options.filter(([stat]: any) => !["enemyResReduction", "allResIgnore", "currentResIgnore"].includes(stat))
    : options

  const matchIndex = filteredOptions.findIndex(([optStat, optLabel, optMode, optBasis]: any) => {
    const resolvedStat = resolveCustomBuffStatOption(optStat)
    if (resolvedStat !== entry.stat) return false
    if (firstStat) {
      if (optMode !== entry.mode) return false
      if ((optBasis ?? null) !== (entry.basis ?? null)) return false
      if (optStat === "enemyDefIgnore" && !String(entry.label ?? "").includes("无视")) return false
      if (optStat === "enemyDefReduction" && String(entry.label ?? "").includes("无视")) return false
      return true
    }
    const resolvedLabel = resolveCustomBuffStatLabel(optStat, optLabel)
    return !entry.label || resolvedLabel === entry.label || optLabel === entry.label
  })
  const fallbackIndex = matchIndex >= 0
    ? matchIndex
    : Math.max(0, filteredOptions.findIndex(([optStat]: any) => resolveCustomBuffStatOption(optStat) === entry.stat))

  editingCustomBuffId.value = buff.id
  customName.value = buffDisplayName(buff) || "自定义 Buff"
  customRow.value = {
    targetKind,
    optionIndex: fallbackIndex,
    value: Number(entry.value ?? 0),
    skillTargets,
  }
}

function cancelEditCustomBuff() {
  editingCustomBuffId.value = null
  customName.value = "自定义 Buff"
  customRow.value = {
    targetKind: "default",
    optionIndex: 0,
    value: 0,
    skillTargets: [],
  }
}

function clearPinnedEnvBuff() {
  const active = activePinnedEnvBuff.value
  if (!active) return
  toggle(active.id, false)
}

const teamRailSlots = computed(() => draftBuffPickerState.value.teammateSlots.map((slot, index) => {
  const owner = slot ? teammateOwners.value.find(item => item.value === slot.teammateId) : null
  const agent = slot ? displayAgents.value.find((item: any) => item?.id === slot.teammateId) : null
  const name = slot
    ? (agent ? labelOf(agent) : (owner?.label ?? slot.teammateId))
    : ""
  const src = slot
    ? (owner ? thumbnailForBuff(owner.buff) : "")
    : ""
  const specialty = slot
    ? String(owner?.buff?.teammateSpecialty ?? agent?.specialty ?? "").trim()
    : ""
  const selectedSlotCount = slot
    ? (groupedBuffs.value.teammate ?? []).filter(buff => teammateOwnerId(buff) === slot.teammateId && draft.value.has(buff.id)).length
    : 0
  const sourceTag = slot ? teammateCinemaSource(index) : ""
  return {
    index: index as 0 | 1,
    navKey: (index === 0 ? "slot0" : "slot1") as "slot0" | "slot1",
    label: index === 0 ? "队友一" : "队友二",
    shortLabel: `队友 ${index + 1}`,
    slot,
    name,
    src,
    specialty,
    specialtyText: specialty ? specialtyLabel(specialty) : "",
    selectedCount: selectedSlotCount,
    sourceTag,
  }
}))

const pickingTeamSlotIndex = computed<0 | 1>(() => teamPickingSlot.value ?? teamActiveSlot.value)
const pickingTeamSlotEntry = computed(() => teamRailSlots.value[pickingTeamSlotIndex.value]!)

const teamSlotBuffGroupsByIndex = computed(() => teamRailSlots.value.map(entry => {
  const slot = entry.slot
  if (!slot) {
    return { regular: [] as any[], cinema: [] as any[], all: [] as any[] }
  }
  const all = (groupedBuffs.value.teammate ?? []).filter(buff => teammateOwnerId(buff) === slot.teammateId)
  const regular: any[] = []
  const cinemaItems: Array<{ buff: any, level: number, order: number }> = []
  all.forEach((buff, order) => {
    const level = teammateCinemaLevel(buff)
    if (level === null) {
      regular.push(buff)
    } else {
      cinemaItems.push({ buff, level, order })
    }
  })
  cinemaItems.sort((left, right) => (left.level - right.level) || (left.order - right.order))
  const cinema = cinemaItems.map(item => item.buff)
  return { regular, cinema, all }
}))

function teamSlotBuffGroups(index: 0 | 1) {
  return teamSlotBuffGroupsByIndex.value[index] ?? { regular: [], cinema: [], all: [] }
}

function teamSlotIssues(index: 0 | 1) {
  return teamSyncSummary.value.slotIssues[index] ?? []
}

function teamSlotLoadoutOptions(index: 0 | 1) {
  const slot = teamRailSlots.value[index]?.slot
  if (!slot || !props.teammateSources) return []
  const base = teammateLoadoutOptions(props.teammateSources, slot.teammateId)
  if (slot.loadoutId && !base.some(option => option.value === slot.loadoutId)) {
    return [{ label: "已失效的驱动盘方案", value: slot.loadoutId, disabled: true }, ...base]
  }
  return base
}

function showTeamSlotLoadout(index: 0 | 1): boolean {
  const slot = teamRailSlots.value[index]?.slot
  if (!slot || !props.teammateSources) return false
  return teamSlotLoadoutOptions(index).length > 0
    || teammateImportStatus(props.teammateSources, slot.teammateId) === "imported"
    || Boolean(slot.loadoutId)
}

function showTeamSlotMoreMenu(index: 0 | 1): boolean {
  return showTeamSlotLoadout(index) || hasImportedTeammateHistory(props.teammateSources)
}

function teamCoveragePercent(rule: any, buff: any): number {
  return coverageToPercent(runtimeCoverageForEffectRule(rule, buff, runtimeFor(buff)))
}

function teamCoverageMinPercent(coverage: any): number {
  return coverageMinPercent(coverage)
}

function teamCoverageMaxPercent(coverage: any): number {
  return coverageMaxPercent(coverage)
}

function teamCoverageStepPercent(coverage: any): number {
  return coverageStepPercent(coverage)
}

function setTeamRuleCoveragePercent(buff: any, row: { rule: any, coverage: any }, rawPercent: number | null) {
  setRuleCoverage(buff, row.rule, percentToCoverage(rawPercent, row.coverage))
}

function teamGearDisplayName(buff: any): string {
  return buff?.isTeammateWEngine ? stripTeamWEngineName(buff) : buffDisplayName(buff)
}

function teamGearRuleText(buff: any, row: { rule: any, text: string, coverage: any }): string {
  const stacks = runtimeStackGroups(buff)
  const rows = effectRowsFor(buff)
  const allStacked = rows.length > 0 && rows.every((item: any) => item.rule?.type === "stacked")
  return stripTrailingCoverageText(row.text, {
    hasCoverage: Boolean(row.coverage),
    hasStacks: stacks.length > 0,
    allRulesStacked: allStacked,
  })
}

function teamGearCoverageAriaLabel(buff: any, row: { rule: any, text: string, coverage: any }): string {
  const gearName = teamGearDisplayName(buff)
  const rows = effectRowsFor(buff)
  if (rows.length <= 1) return `${gearName}覆盖率`
  return `${gearName} ${teamGearRuleText(buff, row)}覆盖率`
}

function teamGearStackLabel(buff: any, group: any): string {
  const raw = String(group?.label ?? "").trim()
  if (!raw) return "层数"
  const gearName = teamGearDisplayName(buff)
  if (gearName && raw.startsWith(gearName) && raw.length > gearName.length) {
    return raw.slice(gearName.length).trim() || "层数"
  }
  return raw
}

function teamGearRealCondition(buff: any): string {
  const text = buffConditionText(buff)
  if (!text) return ""
  const lore = buffSubtitle(buff).trim()
  if (lore && text === lore) return ""
  // 音擎通用佩戴特性提示已由特性徽标呈现，避免重复占行；其余真实触发条件原样呈现
  if (/^对于【.+】角色，能够触发以下效果$/u.test(text)) return ""
  return text
}

const currentTeamSpecialties = computed(() => {
  const specs: string[] = []
  for (const item of teamRailSlots.value) {
    if (item.specialty && !specs.includes(item.specialty)) specs.push(item.specialty)
  }
  return specs
})

function stripTeamWEngineName(buff: any): string {
  return buffDisplayName(buff).replace(/[（(]队友携带[）)]$/u, "").trim()
}

const selectedTeamWEngineBuffs = computed(() =>
  (groupedBuffs.value.teammateWEngine ?? []).filter(buff => draft.value.has(buff.id)),
)

const selectedTeamDriveDiscBuffs = computed(() =>
  (groupedBuffs.value.teammateDriveDisc ?? []).filter(buff => draft.value.has(buff.id)),
)

const selectedTeamWEngineChips = computed(() =>
  selectedTeamWEngineBuffs.value.map(buff => ({
    id: buff.id,
    name: stripTeamWEngineName(buff),
    icon: thumbnailForBuff(buff),
    roundIcon: false,
  })),
)

const selectedTeamDriveDiscChips = computed(() =>
  selectedTeamDriveDiscBuffs.value.map(buff => ({
    id: buff.id,
    name: buffDisplayName(buff),
    icon: thumbnailForBuff(buff),
    roundIcon: true,
  })),
)

const mobileGearPreviewIcons = computed(() => {
  const items: Array<{ id: string, src: string, name: string, round: boolean }> = []
  for (const buff of selectedTeamWEngineBuffs.value.slice(0, 2)) {
    items.push({ id: buff.id, src: thumbnailForBuff(buff), name: stripTeamWEngineName(buff), round: false })
  }
  for (const buff of selectedTeamDriveDiscBuffs.value.slice(0, Math.max(0, 3 - items.length))) {
    items.push({ id: buff.id, src: thumbnailForBuff(buff), name: buffDisplayName(buff), round: true })
  }
  return items
})

const teamWEngineSpecialtyChips = computed(() => {
  const present = [...new Set((groupedBuffs.value.teammateWEngine ?? []).map(buffSpecialty).filter(Boolean))]
  const order = ["support", "stun", "defense", "anomaly", "attack", "rupture", "armorer"]
  const ordered = [
    ...order.filter(item => present.includes(item)),
    ...present.filter(item => !order.includes(item)),
  ]
  return ordered.map(value => ({ value, label: specialtyLabel(value) || value }))
})

const filteredTeamWEnginePickerBuffs = computed(() => {
  const needle = teamWEngineQuery.value.trim().toLowerCase()
  const specs = currentTeamSpecialties.value
  const list = (groupedBuffs.value.teammateWEngine ?? []).filter(buff => {
    if (teamWEngineSpecialty.value !== "all" && teamWEngineSpecialty.value !== "recommended") {
      if (buffSpecialty(buff) !== teamWEngineSpecialty.value) return false
    }
    if (!needle) return true
    return buffText(buff).includes(needle)
  })
  if (teamWEngineSpecialty.value === "recommended" && specs.length) {
    return [...list].sort((left, right) => {
      const leftMatch = specs.includes(buffSpecialty(left)) ? 0 : 1
      const rightMatch = specs.includes(buffSpecialty(right)) ? 0 : 1
      if (leftMatch !== rightMatch) return leftMatch - rightMatch
      const leftPinned = pinnedIds.value.has(left.id) ? 0 : 1
      const rightPinned = pinnedIds.value.has(right.id) ? 0 : 1
      return leftPinned - rightPinned
    })
  }
  const pinned = list.filter(buff => pinnedIds.value.has(buff.id))
  return pinned.length ? [...pinned, ...list.filter(buff => !pinnedIds.value.has(buff.id))] : list
})

function driveDiscTileShortStat(buff: any): string {
  const rules = runtimeEffectRules(buff, runtimeFor(buff))
  const first = rules[0]
  if (first) {
    const statShort: Record<string, string> = {
      dmgBonus: "增伤",
      critDmg: "暴伤",
      sharpDmgBonus: "锐化增伤",
      atkPct: "攻击",
      atkFlat: "攻击",
      anomalyProficiency: "精通",
      enemyDefReduction: "减防",
      penRatio: "穿透",
    }
    const label = statShort[String(first.stat ?? "")] || statLabel(String(first.stat ?? ""))
    const unit = first.stat === "atkFlat" || first.stat === "anomalyProficiency" ? "" : "%"
    if (first.type === "stacked" && Number(first.valuePerStack) > 0 && Number(first.maxStacks) > 0) {
      const total = Number(first.valuePerStack) * Number(first.maxStacks)
      const val = Number.isInteger(total) ? String(total) : total.toFixed(1).replace(/\.0$/, "")
      return `满层${label} +${val}${unit}`
    }
    if (Number.isFinite(Number(first.value)) && Number(first.value) > 0) {
      const v = Number(first.value)
      const val = Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, "")
      return `${first.stat === "sharpDmgBonus" ? "" : "全队"}${label} +${val}${unit}`
    }
  }
  return summaryFor(buff)
}

const activeTeammateCount = computed(() =>
  draftBuffPickerState.value.teammateSlots.filter(Boolean).length,
)

// 每行摘要只算一次，避免在文本和 title 里各算一遍。
const effectSummaryById = computed(() => {
  const summaries = new Map<string, string>()
  const pool = isTeamScoped.value
    ? [
        ...(groupedBuffs.value.teammate ?? []),
        ...(groupedBuffs.value.teammateWEngine ?? []),
        ...(groupedBuffs.value.teammateDriveDisc ?? []),
      ]
    : isEnvScoped.value
      ? [
          ...visibleBuffs.value,
          ...(envSelectedFieldBuff.value ? [envSelectedFieldBuff.value] : []),
          ...(envSelectedBossBuff.value ? [envSelectedBossBuff.value] : []),
        ]
      : visibleBuffs.value
  for (const buff of pool) {
    summaries.set(String(buff?.id ?? ""), effectSummaryFor(buff))
  }
  return summaries
})
function summaryFor(buff: any) {
  return effectSummaryById.value.get(String(buff?.id ?? "")) ?? ""
}

// 置顶区后面的第一条前显示“未选”分隔
function startsUnpinned(buffs: any[], index: number) {
  return index > 0 && !pinnedIds.value.has(buffs[index]?.id) && pinnedIds.value.has(buffs[index - 1]?.id)
}
const buffSections = computed(() => {
  if (isCharacterScoped.value) {
    return [
      {
        key: "self",
        slotIndex: 0,
        label: "角色自身增益",
        slot: null,
        buffs: characterVisibleSelfBuffs.value,
        selectedCount: categorySelectedCount("self"),
        totalCount: (groupedBuffs.value.self ?? []).length,
      },
      {
        key: "selfWEngine",
        slotIndex: 1,
        label: "装备音擎增益",
        slot: null,
        buffs: characterVisibleWEngineBuffs.value,
        selectedCount: categorySelectedCount("selfWEngine"),
        totalCount: (groupedBuffs.value.selfWEngine ?? []).length,
      },
    ]
  }
  if (activeTab.value === "teammate") {
    const allSlots = draftBuffPickerState.value.teammateSlots.map((slot, index) => ({
      key: `teammate-${index}`,
      slotIndex: index,
      label: index === 0 ? "队友一" : "队友二",
      slot,
      buffs: slot ? visibleBuffs.value.filter(buff => teammateOwnerId(buff) === slot.teammateId) : [],
      selectedCount: slot ? groupedBuffs.value.teammate.filter(buff =>
        teammateOwnerId(buff) === slot.teammateId && draft.value.has(buff.id)).length : 0,
      totalCount: 0,
    }))
    if (isTeamScoped.value) {
      const activeIdx = teamNavTarget.value === "slot1" ? 1 : 0
      return [allSlots[activeIdx]!]
    }
    return allSlots
  }
  return [{ key: activeTab.value, slotIndex: 0, label: "", slot: null, buffs: visibleBuffs.value, selectedCount: 0, totalCount: 0 }]
})
const selectedCount = computed(() => {
  if (props.allowedCategories?.length) {
    return props.allowedCategories.reduce((sum, cat) => sum + categorySelectedCount(cat), 0)
  }
  return draft.value.size
    + draftAddedBuffs.value.filter(buff => buff?.sourceKind === "custom").length
})
function categorySelectedCount(name: BuffCategory) {
  if (name === "custom") return draftAddedBuffs.value.filter(buff => buff?.sourceKind === "custom").length
  return (groupedBuffs.value[name] ?? []).filter(buff => draft.value.has(buff.id)).length
}
function categoryTabLabel(tab: { name: PickerTabName, label: string }) {
  if (tab.name === "skills") return tab.label
  const count = categorySelectedCount(tab.name)
  return count ? `${tab.label} (${count})` : tab.label
}
const canBulkAddVisible = computed(() => isCharacterScoped.value || !["skills", "custom", "field", "boss"].includes(activeTab.value))

function normalizedTeamWEngineLevel(buff: any, value: unknown) {
  const min = Number.isInteger(Number(buff?.wEngineModificationMin)) ? Number(buff.wEngineModificationMin) : 1
  const maxValue = Number.isInteger(Number(buff?.wEngineModificationMax)) ? Number(buff.wEngineModificationMax) : 5
  const max = Math.max(min, maxValue)
  const fallback = Number.isInteger(Number(buff?.wEngineModificationLevel)) ? Number(buff.wEngineModificationLevel) : min
  const numeric = Number(value)
  const level = Number.isFinite(numeric) ? Math.trunc(numeric) : fallback
  return Math.max(min, Math.min(max, level))
}

function teamWEngineModificationOptions(buff: any) {
  const min = Number.isInteger(Number(buff?.wEngineModificationMin)) ? Number(buff.wEngineModificationMin) : 1
  const maxValue = Number.isInteger(Number(buff?.wEngineModificationMax)) ? Number(buff.wEngineModificationMax) : 5
  const max = Math.max(min, maxValue)
  return Array.from({ length: max - min + 1 }, (_, index) => {
    const value = min + index
    return { label: `精 ${value}`, value }
  })
}

function selectedTeamWEngineLevel(buff: any) {
  const reference = draftAddedBuffs.value.find(item => item?.sourceKind === "wEngineTeam" && item?.id === buff?.id)
  return normalizedTeamWEngineLevel(buff, reference?.wEngineModificationLevel)
}

function syncSelectedTeamWEngineReferences(candidates: any[] = []) {
  const candidateById = new Map(candidates.map(buff => [buff.id, buff]))
  const seen = new Set<string>()
  const next: any[] = []
  for (const item of draftAddedBuffs.value) {
    if (item?.sourceKind !== "wEngineTeam") {
      next.push(item)
      continue
    }
    const buff = candidateById.get(item.id)
    if (!buff || !draft.value.has(item.id)) {
      next.push(item)
      continue
    }
    if (seen.has(item.id)) {
      continue
    }
    seen.add(item.id)
    next.push({
      ...item,
      id: buff.id,
      sourceCategory: "wEngine",
      sourceKind: "wEngineTeam",
      wEngineModificationLevel: normalizedTeamWEngineLevel(buff, item.wEngineModificationLevel),
    })
  }
  for (const buff of candidates) {
    if (!draft.value.has(buff.id) || seen.has(buff.id)) {
      continue
    }
    next.push({
      id: buff.id,
      sourceCategory: "wEngine",
      sourceKind: "wEngineTeam",
      wEngineModificationLevel: normalizedTeamWEngineLevel(buff, buff.wEngineModificationLevel),
    })
  }
  draftAddedBuffs.value = next
}

function upsertTeamWEngineReference(buff: any, value: unknown = buff?.wEngineModificationLevel) {
  const level = normalizedTeamWEngineLevel(buff, value)
  let found = false
  const next = draftAddedBuffs.value.map(item => {
    if (item?.sourceKind !== "wEngineTeam" || item?.id !== buff.id) {
      return item
    }
    found = true
    return {
      ...item,
      sourceCategory: "wEngine",
      sourceKind: "wEngineTeam",
      wEngineModificationLevel: level,
    }
  })
  if (!found) {
    next.push({
      id: buff.id,
      sourceCategory: "wEngine",
      sourceKind: "wEngineTeam",
      wEngineModificationLevel: level,
    })
  }
  draftAddedBuffs.value = next
}

function removeTeamWEngineReference(id: string) {
  draftAddedBuffs.value = draftAddedBuffs.value.filter(item =>
    item?.sourceKind !== "wEngineTeam" || item?.id !== id)
}

function setTeamWEngineModificationLevel(buff: any, value: unknown) {
  resyncNotice.value = ''
  upsertTeamWEngineReference(buff, value)
  recordEnkaTeammateEdit(draftBuffPickerState.value, `engine:${buff.id}`, normalizedTeamWEngineLevel(buff, value))
}

function hasRuntimeControls(buff: any) {
  return Boolean(runtimeSourceGroups(buff).length || runtimeStackGroups(buff).length)
}

function hasIndependentRuleControls(buff: any) {
  return ["field", "boss"].includes(buff?.sourceType)
}

function runtimeFor(buff: any) {
  const ownRuntime = draftRuntimeInputs.value[buff.id] ?? {}
  const ownerId = teammateOwnerId(buff)
  const legacyRuntime = ownerId ? draftRuntimeInputs.value[`teammate:${ownerId}`] ?? {} : {}
  return normalizeRuntimeForBuff(buff, {
    ...ownRuntime,
    parameters: {
      ...(legacyRuntime?.parameters ?? {}),
      ...(ownRuntime?.parameters ?? {}),
    },
  })
}

function runtimeParameterValue(buff: any, definition: any) {
  return normalizedRuntimeParameterValue(
    definition,
    runtimeFor(buff)?.parameters?.[definition.id],
  )
}

function setRuntimeParameterValue(buff: any, definition: any, value: unknown) {
  const runtime = runtimeFor(buff)
  updateRuntime(buff, {
    ...runtime,
    parameters: {
      ...(runtime.parameters ?? {}),
      [definition.id]: normalizedRuntimeParameterValue(definition, value),
    },
  })
}

function runtimeParameterLabel(definition: any) {
  if (definition?.id === "anomalyAgentCount") return "异常特性代理人人数"
  return localizedText(definition?.label) || String(definition?.id ?? "队伍参数")
}

function effectRowsFor(buff: any) {
  const runtime = runtimeFor(buff)
  return runtimeEffectRules(buff, runtime).map((rule: any) => {
    const id = effectRuleId(rule)
    const coverage = effectRuleCoverage(rule, buff)
    const rawText = storedEffectRuleText(rule, runtime, buff, props.meta, {
      inCombatPanel: props.inCombatPanel,
      outOfCombatPanel: props.outOfCombatPanel,
    })
    return {
      id,
      rule,
      text: stripTrailingCoverageText(rawText, { hasCoverage: Boolean(coverage) }),
      coverage,
      enabled: runtime.effects?.[id]?.enabled !== false,
    }
  }).filter((row: any) => row.text)
}

function teamEffectRowsFor(buff: any) {
  return effectRowsFor(buff).map((row: any) => ({
    ...row,
    applicability: ruleApplicabilityForAgent(row.rule, selectedAgent.value, props.meta),
  }))
}

function teamBuffApplicabilityFor(buff: any) {
  return buffApplicabilityForAgent(
    teamEffectRowsFor(buff),
    modifierLinesFor(buff),
    selectedAgent.value,
  )
}

// 摘要行只保留“属性 +数值”，适用技能、异常类型等括注留在展开区
function effectSummaryFor(buff: any) {
  return buffEffectSummary(effectRowsFor(buff), modifierLinesFor(buff), buffSubtitle(buff))
}

// 适用技能超过 3 个时折叠成“适用 N 个技能”，点开再看完整列表；列表仍在页面文本中，搜索不受影响
const SKILL_TARGET_FOLD_THRESHOLD = 3
const expandedSkillTargets = ref<Set<string>>(new Set())
function skillTargetParts(text: string) {
  const match = /^(.*?)（技能：([^）]*)）(.*)$/s.exec(String(text ?? ""))
  if (!match) return null
  const skills = match[2]!.split("；").map(item => item.trim()).filter(Boolean)
  if (skills.length <= SKILL_TARGET_FOLD_THRESHOLD) return null
  return { head: match[1]!, skills, tail: match[3]! }
}
function toggleSkillTargets(key: string) {
  const next = new Set(expandedSkillTargets.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expandedSkillTargets.value = next
}

// 展开后的 Buff 卡默认折叠超长游戏技能原文，优先露出结构化数值、触发条件与覆盖率控件
const LORE_FOLD_THRESHOLD = 36
const expandedLoreBuffs = ref<Set<string>>(new Set())
function buffConditionText(buff: any): string {
  const text = localizedText(buff?.conditionLabel).trim()
  if (!text || /^[a-z][A-Za-z0-9_.:-]*$/.test(text)) return ""
  return text
}
function hasCollapsibleLore(buff: any): boolean {
  const lore = buffSubtitle(buff).trim()
  if (!lore) return false
  const condition = buffConditionText(buff)
  if (condition && lore === condition) return false
  return lore.length > LORE_FOLD_THRESHOLD
}
function isLoreExpanded(buff: any): boolean {
  return expandedLoreBuffs.value.has(String(buff?.id ?? ""))
}
function toggleBuffLore(buff: any) {
  const id = String(buff?.id ?? "")
  const next = new Set(expandedLoreBuffs.value)
  if (next.has(id)) next.delete(id)
  else next.add(id)
  expandedLoreBuffs.value = next
}

function modifierLinesFor(buff: any) {
  return storedBuffModifierTexts(buff)
}

function updateRuntime(buff: any, runtime: any) {
  resyncNotice.value = ''
  if (isTeammateOwnedBuff(buff)) recordEnkaTeammateEdit(draftBuffPickerState.value, `runtime:${buff.id}`, runtime, runtimeFor(buff))
  draftRuntimeInputs.value = {
    ...draftRuntimeInputs.value,
    [buff.id]: normalizeRuntimeForBuff(buff, runtime),
  }
}

function setRuleEnabled(buff: any, rule: any, enabled: boolean) {
  const runtime = runtimeFor(buff)
  const id = effectRuleId(rule)
  updateRuntime(buff, {
    ...runtime,
    effects: {
      ...(runtime.effects ?? {}),
      [id]: {
        ...(runtime.effects?.[id] ?? {}),
        enabled,
      },
    },
  })
}

function setRuleCoverage(buff: any, rule: any, value: number | null) {
  const runtime = runtimeFor(buff)
  const id = effectRuleId(rule)
  updateRuntime(buff, {
    ...runtime,
    effects: {
      ...(runtime.effects ?? {}),
      [id]: {
        ...(runtime.effects?.[id] ?? {}),
        coverage: Math.max(0, Math.min(1, Number(value ?? 0))),
      },
    },
  })
}

function setSourceValue(buff: any, group: any, value: number | null) {
  const runtime = runtimeFor(buff)
  const effects = { ...(runtime.effects ?? {}) }
  for (const id of group.ruleIds ?? []) {
    effects[id] = {
      ...(effects[id] ?? {}),
      sourceValue: Number(value ?? 0),
    }
  }
  updateRuntime(buff, { ...runtime, effects })
}

function setStacks(buff: any, group: any, value: number | null) {
  const runtime = runtimeFor(buff)
  const effects = { ...(runtime.effects ?? {}) }
  for (const id of group.ruleIds ?? []) {
    effects[id] = {
      ...(effects[id] ?? {}),
      stacks: Number(value ?? 0),
    }
  }
  updateRuntime(buff, { ...runtime, effects })
}

const imbuementBuffIds = ["system.imbuement", "roxy.additional_ability"]

function isTeammateOwnedBuff(buff: any): boolean {
  return Boolean(buff?.isTeammateWEngine || buff?.sourceType === 'teammate' || teammateOwnerId(buff))
}

function toggle(id: string, checked: boolean, recordManual = true) {
  if (expandedBuffs.value.has(id)) {
    const nextExpanded = new Set(expandedBuffs.value)
    nextExpanded.delete(id)
    expandedBuffs.value = nextExpanded
  }
  const next = new Set(draft.value)
  const nextRuntime = { ...draftRuntimeInputs.value }
  const buff = Object.values(groupedBuffs.value).flat().find((item: any) => item?.id === id) as any
  if (recordManual) resyncNotice.value = ''
  if (recordManual && isTeammateOwnedBuff(buff)) {
    recordEnkaTeammateEdit(draftBuffPickerState.value, `enabled:${id}`, checked)
  }
  if (checked) {
    if (imbuementBuffIds.includes(id)) {
      for (const otherId of imbuementBuffIds) {
        if (otherId !== id) {
          next.delete(otherId)
          delete nextRuntime[otherId]
        }
      }
    }
    const fieldBuff = fieldBuffs.value.find(buff => buff.id === id)
    if (fieldBuff) {
      for (const buff of fieldBuffs.value) {
        if (buff.id !== id) {
          next.delete(buff.id)
          delete nextRuntime[buff.id]
        }
      }
    }
    if (buff?.sourceType === "boss") {
      for (const bossBuff of bossBuffs.value) {
        if (bossBuff.id !== id) {
          next.delete(bossBuff.id)
          delete nextRuntime[bossBuff.id]
        }
      }
    }
    next.add(id)
    if (buff?.isTeammateWEngine) {
      upsertTeamWEngineReference(buff)
    }
  } else {
    next.delete(id)
    delete nextRuntime[id]
    if (teamExpandedGearLoreIds.value.has(id)) {
      const nextLore = new Set(teamExpandedGearLoreIds.value)
      nextLore.delete(id)
      teamExpandedGearLoreIds.value = nextLore
    }
    if (buff?.isTeammateWEngine) {
      removeTeamWEngineReference(id)
    }
  }
  draft.value = next
  draftRuntimeInputs.value = nextRuntime
}

function addVisibleBuffs() {
  if (!canBulkAddVisible.value) {
    return
  }
  const skipUnchanged = activeTab.value === "teammateWEngine"
  for (const buff of visibleBuffs.value) {
    if (skipUnchanged && draft.value.has(buff.id)) continue
    toggle(buff.id, true)
  }
}

function removeVisibleBuffs() {
  if (activeTab.value === "custom") {
    return
  }
  const skipUnchanged = activeTab.value === "teammateWEngine"
  for (const buff of visibleBuffs.value) {
    if (skipUnchanged && !draft.value.has(buff.id)) continue
    toggle(buff.id, false)
  }
}

function addCustomBuff() {
  const option = customOptionList.value[Number(customRow.value.optionIndex) || 0]
  const value = Number(customRow.value.value ?? 0)
  if (!option || !Number.isFinite(value) || value === 0
    || (customRow.value.targetKind !== "default" && !customRow.value.skillTargets?.length)) {
    return
  }
  const [optionStat, label, mode, basis] = option
  const stat = resolveCustomBuffStatOption(optionStat)
  const stats = mode !== "eventModifier" && customRow.value.targetKind === "default"
    ? [normalizeCustomBuffStat({
        id: "stat-1",
        label: resolveCustomBuffStatLabel(optionStat, label),
        stat,
        value,
        mode,
        basis,
      }, props.meta)].filter(Boolean)
    : []
  const effects = mode === "eventModifier" || customRow.value.targetKind !== "default"
    ? [normalizeCustomBuffEffect({
        id: "effect-1",
        type: "fixed",
        stat,
        label: resolveCustomBuffStatLabel(optionStat, label),
        value,
        mode: "flat",
        target: customRow.value.targetKind === "specific"
          ? { kind: "skill", skillTargets: [normalizedCustomSkillTarget(customRow.value.skillTargets?.[0] ?? {})] }
          : customRow.value.targetKind === "skillType"
            ? { kind: "skill", skillTargets: customRow.value.skillTargets }
            : { kind: "default" },
      })].filter(Boolean)
    : []
  if (!stats.length && !effects.length) {
    return
  }
  const editingId = editingCustomBuffId.value
  const entry = {
    id: editingId || `custom-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
    sourceCategory: "custom",
    sourceKind: "custom",
    name: { zhCN: customName.value.trim() || "自定义 Buff" },
    stats,
    effects,
  }
  if (editingId && draftAddedBuffs.value.some(item => item.id === editingId)) {
    draftAddedBuffs.value = draftAddedBuffs.value.map(item => item.id === editingId ? entry : item)
  } else {
    draftAddedBuffs.value = [...draftAddedBuffs.value, entry]
  }
  editingCustomBuffId.value = null
  customName.value = "自定义 Buff"
  customRow.value = {
    targetKind: "default",
    optionIndex: 0,
    value: 0,
    skillTargets: [],
  }
}

function resolveCustomBuffStatOption(stat: string) {
  if (stat === "enemyDefIgnore") {
    return "enemyDefReduction"
  }
  if (stat === "currentResIgnore") {
    return RES_IGNORE_STAT_BY_ELEMENT[currentDamageElement.value] ?? ""
  }
  return stat
}

function resolveCustomBuffStatLabel(stat: string, fallbackLabel: string) {
  const elementLabel = damageElementShortLabel(currentDamageElement.value)
  if (stat === "currentResIgnore") {
    return `${elementLabel}抗性无视%`
  }
  if (stat === "enemyResReduction") {
    return `${elementLabel}减抗%`
  }
  return fallbackLabel
}

function removeCustomBuff(id: string) {
  draftAddedBuffs.value = draftAddedBuffs.value.filter(buff => buff.id !== id)
  if (editingCustomBuffId.value === id) {
    cancelEditCustomBuff()
  }
  const nextRuntime = { ...draftRuntimeInputs.value }
  delete nextRuntime[id]
  draftRuntimeInputs.value = nextRuntime
}

function close() {
  if (saving.value) return
  resyncNotice.value = ''
  emit("update:show", false)
}

async function apply(): Promise<boolean> {
  if (saving.value) return false
  if (allowsTeammateScope.value) {
    syncTeammates()
  }
  const teamWEngineCandidates = groupedBuffs.value.teammateWEngine ?? []
  if (allowsTeammateScope.value) {
    syncSelectedTeamWEngineReferences(teamWEngineCandidates)
  }
  const availableTeamWEngineIds = new Set(teamWEngineCandidates.map((buff: any) => buff.id))
  const addedBuffs = allowsTeammateScope.value
    ? draftAddedBuffs.value.filter(item =>
      item?.sourceKind !== "wEngineTeam"
      || !availableTeamWEngineIds.has(item.id)
      || draft.value.has(item.id))
    : draftAddedBuffs.value
  const selectedBuffIds = [...draft.value]
  const buffById = new Map<string, any>(Object.values(groupedBuffs.value).flat().map((buff: any) => [buff.id, buff]))
  const runtimeInputDraft = { ...draftRuntimeInputs.value }
  const allowedCategorySet = props.allowedCategories?.length ? new Set(props.allowedCategories) : null
  for (const [cat, list] of Object.entries(groupedBuffs.value)) {
    if (allowedCategorySet && !allowedCategorySet.has(cat as BuffCategory)) continue
    for (const buff of list) {
      if (draft.value.has(buff.id) && runtimeParameterDefinitions(buff).length) {
        runtimeInputDraft[buff.id] = runtimeFor(buff)
      }
    }
  }
  const runtimeInputs = Object.fromEntries(Object.entries(runtimeInputDraft).flatMap(([id, runtime]) => {
    const buff = buffById.get(id)
    if (buff) return [[id, normalizeRuntimeForBuff(buff, runtime)]]
    return []
  }))
  const payload = {
    selectedBuffIds,
    addedBuffs,
    runtimeInputs,
    buffPickerState: allowsTeammateScope.value
      ? normalizeBuffPickerState(draftBuffPickerState.value)!
      : normalizeBuffPickerState(props.buffPickerState),
    ...(props.includeSkillsTab ? { skillLevels: { ...draftSkillLevels.value } } : {}),
  }
  saving.value = true
  saveError.value = ''
  resyncNotice.value = ''
  try {
    if (props.save) await props.save(payload)
    else emit('apply', payload)
    emit('update:show', false)
    return true
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : '保存失败，请重试。'
    return false
  } finally {
    saving.value = false
  }
}

async function handleAdvanceNext() {
  if (saving.value || !props.advanceNext) return
  if (hasDraftChanges.value) {
    const saved = await apply()
    if (!saved) return
  } else {
    close()
  }
  await props.advanceNext()
}
</script>

<template>
  <NModal
    :show="show"
    preset="card"
    :title="resolvedModalTitle"
    :mask-closable="!saving"
    :close-on-esc="!saving && !(isTeamScoped && (teamActiveGearDropdown !== null || teamMoreOpenSlot !== null || (teamPickingSlot !== null && activeTeammateCount > 0)))"
    :closable="!saving"
    class="calculation-modal calculation-modal--list buff-picker-modal"
    :class="{
      'is-teammate-picker': !isTeamScoped && activeTab === 'teammate',
      'buff-picker-modal--compact': isCharacterScoped || isEnvScoped,
      'buff-picker-modal--character': isCharacterScoped,
      'buff-picker-modal--team': isTeamScoped,
      'buff-picker-modal--env': isEnvScoped,
    }"
    :style="modalWidthStyle"
    @update:show="emit('update:show', $event)"
  >
    <div
      :inert="saving || undefined"
      class="section-band buff-picker-layout calculation-modal-body ui-layout-scope"
      :class="{
        'is-teammate-layout': !isTeamScoped && activeTab === 'teammate',
        'is-character-layout': isCharacterScoped,
        'is-team-master-layout': isTeamScoped,
        'is-env-layout': isEnvScoped,
      }"
      data-layout-surface="buff-picker"
    >
      <p v-if="saveError" class="buff-picker-error-notice" role="alert">{{ saveError }}</p>
      <p v-if="resetNotice && !isTeamScoped" class="buff-picker-reset-notice" role="status" data-testid="buff-picker-reset-notice">{{ resetNotice }}</p>
      <p v-if="resyncNotice && !isTeamScoped" class="buff-picker-resync-notice" role="status" data-testid="buff-picker-resync-notice">{{ resyncNotice }}</p>

      <!-- ================================================================
           视角 A：角色与装备配置（桌面左栏摘要+5技能 / 右栏全高滚动 Buff；窄屏整页单滚）
           ================================================================ -->
      <template v-if="isCharacterScoped">
        <div class="buff-char-split">
          <aside class="buff-char-rail" data-testid="character-master-rail">
            <header v-if="agentSummary" class="char-summary-strip" data-testid="character-identity-summary">
              <div class="char-summary-head">
                <ImageAvatar :src="agentSummary.src" :name="agentSummary.name" :size="40" round />
                <div class="char-summary-title-col">
                  <div class="char-summary-title-row">
                    <strong>{{ agentSummary.name }}</strong>
                    <span v-if="agentSummary.meta" class="v3-pill v3-pill--accent">{{ agentSummary.meta }}</span>
                  </div>
                  <span class="char-summary-spec-line">Lv.{{ agentSummary.level ?? 60 }} · {{ agentSummary.cinema ?? 0 }} 影<template v-if="agentSummary.potential !== null && agentSummary.potential !== undefined"> · P{{ agentSummary.potential }}</template> · 核心 {{ agentSummary.core ?? 'F' }}</span>
                </div>
              </div>
              <div v-if="agentSummary.wEngineName" class="char-summary-wengine-line">
                <span class="char-summary-wengine-label">音擎</span>
                <span class="char-summary-wengine-val" :title="`${agentSummary.wEngineName} · Lv.${agentSummary.wEngineLevel ?? 60} · ${agentSummary.refine ?? 1} 精`">{{ agentSummary.wEngineName }} · Lv.{{ agentSummary.wEngineLevel ?? 60 }} · {{ agentSummary.refine ?? 1 }} 精</span>
              </div>
            </header>

            <div v-if="includeSkillsTab" class="buff-skills-pane buff-skills-pane--compact" data-testid="character-skills-pane">
              <div class="buff-skills-head">
                <strong>5 技能等级</strong>
                <div class="buff-skills-presets" role="group" aria-label="技能等级快捷设置">
                  <NButton
                    size="tiny"
                    :type="draftSkillPresetActive(12) ? 'primary' : 'default'"
                    secondary
                    data-testid="skill-level-preset-12"
                    @click="applyDraftSkillPreset(12)"
                  >全 Lv12</NButton>
                  <NButton
                    size="tiny"
                    :type="draftSkillPresetActive('max') ? 'primary' : 'default'"
                    secondary
                    data-testid="skill-level-preset-max"
                    @click="applyDraftSkillPreset('max')"
                  >全满级</NButton>
                </div>
              </div>
              <div class="buff-skills-grid buff-skills-grid--five ui-field-grid" data-layout-surface="skill-level-fields">
                <label v-for="control in skillLevelControls ?? []" :key="control.id" class="custom-field buff-skill-row ui-field" data-layout-field>
                  <span>{{ control.label }}</span>
                  <NSelect
                    :value="draftSkillLevels[control.id] ?? control.value"
                    :options="control.options"
                    size="small"
                    @update:value="value => { draftSkillLevels = { ...draftSkillLevels, [control.id]: Number(value) } }"
                  />
                </label>
              </div>
            </div>
          </aside>

          <div class="buff-char-main">
            <div class="char-buff-toolbar">
              <div class="char-buff-counts">
                <span class="v3-pill">已选 {{ selectedCount }} 项</span>
                <span class="char-buff-count-sub">自身 {{ categorySelectedCount('self') }}/{{ (groupedBuffs.self ?? []).length }} · 音擎 {{ categorySelectedCount('selfWEngine') }}/{{ (groupedBuffs.selfWEngine ?? []).length }}</span>
              </div>
              <NButton
                size="tiny"
                :type="characterToolsOpen ? 'primary' : 'default'"
                secondary
                data-testid="character-buff-more-toggle"
                @click="characterToolsOpen = !characterToolsOpen"
              >{{ characterToolsOpen ? '收起筛选 ▴' : '更多筛选与批量 ▾' }}</NButton>
            </div>

            <div v-if="characterToolsOpen" class="toolbar char-more-bar" data-testid="character-buff-more-panel">
              <NInput v-model:value="query" clearable placeholder="搜索自身或音擎增益..." style="max-width: 280px" />
              <NButton size="small" :disabled="!canBulkAddVisible" @click="addVisibleBuffs">添加当前列表</NButton>
              <NButton size="small" @click="removeVisibleBuffs">移除当前列表</NButton>
            </div>

            <div class="buff-sections buff-sections--character">
              <section class="buff-section">
                <NScrollbar class="buff-list-scrollbar">
                  <div class="section-band buff-list">
                    <template v-for="section in buffSections" :key="section.key">
                      <div class="char-group-heading">
                        <strong>{{ section.label }}</strong>
                        <span class="v3-pill">{{ section.selectedCount }}/{{ section.totalCount }}</span>
                      </div>
                      <template v-for="(buff, buffIndex) in section.buffs" :key="buff.id">
                        <div v-if="startsUnpinned(section.buffs, buffIndex)" class="buff-list-divider" role="separator">未选</div>
                        <article
                          class="buff-row standard-buff-row"
                          :data-buff-id="buff.id"
                          :class="{ 'is-selected': draft.has(buff.id), 'is-expanded': isBuffExpanded(buff), 'is-selectable': true }"
                        >
                          <div class="buff-row-main">
                            <NCheckbox
                              class="buff-check"
                              :aria-label="buffDisplayName(buff)"
                              :checked="draft.has(buff.id)"
                              @update:checked="toggle(buff.id, Boolean($event))"
                            />
                            <button
                              type="button"
                              class="buff-row-toggle"
                              :aria-pressed="draft.has(buff.id)"
                              @click="toggle(buff.id, !draft.has(buff.id))"
                            >
                              <ImageAvatar :src="thumbnailForBuff(buff)" :name="buffDisplayName(buff)" :size="30" round />
                              <span class="buff-copy">
                                <strong :title="buffDisplayName(buff)">{{ buffDisplayName(buff) }}</strong>
                                <small class="buff-effect-summary" :title="`${summaryFor(buff)}\n${buffSubtitle(buff)}`">{{ summaryFor(buff) }}</small>
                              </span>
                            </button>
                            <ExpandToggle
                              class="buff-expand-toggle"
                              :expanded="isBuffExpanded(buff)"
                              :aria-label="`${isBuffExpanded(buff) ? '收起' : '展开'}${buffDisplayName(buff)}详情`"
                              @toggle="toggleBuffExpanded(buff)"
                            />
                          </div>
                          <div v-if="isBuffExpanded(buff) && runtimeParameterDefinitions(buff).length" class="buff-runtime-parameters">
                            <label v-for="definition in runtimeParameterDefinitions(buff)" :key="definition.id" class="buff-runtime-parameter">
                              <span>{{ runtimeParameterLabel(definition) }}</span>
                              <NRadioGroup :value="runtimeParameterValue(buff, definition)" size="small">
                                <NRadioButton
                                  v-for="value in definition.values ?? []"
                                  :key="String(value)"
                                  :value="value"
                                  :label="String(value)"
                                  @click="setRuntimeParameterValue(buff, definition, value)"
                                />
                              </NRadioGroup>
                            </label>
                          </div>
                          <div v-if="isBuffExpanded(buff) && (effectRowsFor(buff).length || modifierLinesFor(buff).length)" class="buff-effect-lines">
                            <div
                              v-for="row in effectRowsFor(buff)"
                              :key="row.id"
                              class="buff-effect-row"
                              :class="{ 'is-disabled': hasIndependentRuleControls(buff) && !row.enabled }"
                            >
                              <span v-if="!skillTargetParts(row.text)">{{ row.text }}</span>
                              <span v-else class="buff-effect-text">
                                {{ skillTargetParts(row.text)!.head }}<button
                                  type="button"
                                  class="skill-target-toggle"
                                  :aria-expanded="expandedSkillTargets.has(`${buff.id}:${row.id}`)"
                                  @click="toggleSkillTargets(`${buff.id}:${row.id}`)"
                                >适用 {{ skillTargetParts(row.text)!.skills.length }} 个技能</button>{{ skillTargetParts(row.text)!.tail }}
                                <span v-show="expandedSkillTargets.has(`${buff.id}:${row.id}`)" class="skill-target-list">（技能：{{ skillTargetParts(row.text)!.skills.join("；") }}）</span>
                              </span>
                              <label v-if="row.coverage" class="rule-coverage-control">
                                <span>覆盖率</span>
                                <NInputNumber
                                  :value="teamCoveragePercent(row.rule, buff)"
                                  :min="teamCoverageMinPercent(row.coverage)"
                                  :max="teamCoverageMaxPercent(row.coverage)"
                                  :step="teamCoverageStepPercent(row.coverage)"
                                  :disabled="!draft.has(buff.id)"
                                  size="small"
                                  @update:value="setTeamRuleCoveragePercent(buff, row, $event)"
                                />
                                <span class="rule-coverage-unit">%</span>
                              </label>
                            </div>
                            <span v-for="(line, index) in modifierLinesFor(buff)" :key="`modifier-${index}-${line}`">{{ line }}</span>
                          </div>
                          <div v-if="isBuffExpanded(buff)" class="buff-detail-meta">
                            <span v-if="buffConditionText(buff)" class="buff-condition-pill">条件：{{ buffConditionText(buff) }}</span>
                            <template v-if="hasCollapsibleLore(buff)">
                              <button
                                type="button"
                                class="buff-lore-toggle"
                                data-testid="buff-lore-toggle"
                                :aria-expanded="isLoreExpanded(buff)"
                                @click="toggleBuffLore(buff)"
                              >{{ isLoreExpanded(buff) ? '收起原文 ▴' : '原文说明 ▾' }}</button>
                              <div v-if="isLoreExpanded(buff)" class="buff-detail-description">{{ buffSubtitle(buff) }}</div>
                            </template>
                            <div v-else-if="!buffConditionText(buff)" class="buff-detail-description">{{ buffSubtitle(buff) }}</div>
                          </div>
                          <div v-if="isBuffExpanded(buff) && hasRuntimeControls(buff)" class="runtime-grid" data-layout-surface="buff-runtime">
                            <div v-for="group in runtimeSourceGroups(buff)" :key="group.key" class="metric runtime-metric ui-field" data-layout-field>
                              <dt>{{ group.label || "来源数值" }}</dt>
                              <dd>
                                <NInputNumber
                                  :value="runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                                  :min="Number.isFinite(group.min) ? group.min : undefined"
                                  :max="Number.isFinite(group.max) ? group.max : undefined"
                                  :step="Number.isFinite(group.step) ? group.step : undefined"
                                  size="small"
                                  @update:value="setSourceValue(buff, group, Number($event))"
                                />
                              </dd>
                            </div>
                            <div v-for="group in runtimeStackGroups(buff)" :key="group.key" class="metric layer-metric ui-field" data-layout-field>
                              <dd>
                                <LayerSlider
                                  :label="group.label || '层数'"
                                  :value="runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                                  :min="0" :max="group.maxStacks ?? 99" :step="1"
                                  @update:value="setStacks(buff, group, Number($event))"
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
      </template>

      <!-- ================================================================
           视角 B：队伍配置方案 A（宽屏 32/32/36 三列同屏：队友一 | 队友二 | 全队装备；中屏方案 B 左内双槽切换 + 右独立装备；窄屏三页签单层滚动）
           ================================================================ -->
      <template v-else-if="isTeamScoped">
        <p v-if="resetNotice" class="buff-picker-reset-notice" role="status" data-testid="buff-picker-reset-notice">{{ resetNotice }}</p>
        <p v-if="resyncNotice" class="buff-picker-resync-notice" role="status" data-testid="buff-picker-resync-notice">{{ resyncNotice }}</p>

        <div
          class="ta-shell"
          :class="{
            'is-picking': teamPickingSlot !== null,
            'is-mobile-gear': teamNavTarget === 'gear',
          }"
          data-testid="team-master-rail"
        >
          <!-- 槽位切换导航：窄屏显示队友一/队友二/全队装备；中屏仅位于左栏顶部；宽屏常态隐藏，仅在选人/换人时跨前两栏指明目标槽位 -->
          <div class="ta-top-roster" role="tablist" aria-label="队伍配置导航">
            <div
              v-for="item in teamRailSlots"
              :key="item.navKey"
              role="tab"
              tabindex="0"
              class="ta-slot-card"
              :class="{
                'is-empty': !item.slot,
                'is-active': (teamPickingSlot !== null ? teamPickingSlot === item.index : (teamActiveSlot === item.index && teamNavTarget !== 'gear')),
              }"
              :aria-selected="teamPickingSlot !== null ? teamPickingSlot === item.index : (teamActiveSlot === item.index && teamNavTarget !== 'gear')"
              :data-testid="`team-nav-slot-${item.index}`"
              @click="selectTeamNav(item.navKey)"
              @keydown.enter.prevent="selectTeamNav(item.navKey)"
              @keydown.space.prevent="selectTeamNav(item.navKey)"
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
                  <template v-if="teamPickingSlot === item.index">
                    {{ item.slot ? '正在更换队友' : '正在选择队友' }}
                  </template>
                  <template v-else>
                    {{ item.slot ? `${item.slot.cinemaLevel}影 · ${item.selectedCount}项增益` : '点击选择队友' }}
                  </template>
                </span>
              </span>
              <span v-if="item.slot && teamPickingSlot !== item.index" class="ta-nav-slot-actions">
                <NButton
                  size="tiny"
                  :data-testid="`team-nav-switch-${item.index}`"
                  @click.stop="openTeamSlotPicker(item.index)"
                >切换</NButton>
                <button
                  type="button"
                  class="ta-icon-btn"
                  :title="`清空${item.shortLabel}`"
                  :aria-label="`清空${item.shortLabel}`"
                  :data-testid="`team-nav-clear-${item.index}`"
                  @click.stop="clearTeamSlot(item.index)"
                >×</button>
              </span>
            </div>

            <button
              type="button"
              role="tab"
              class="ta-mobile-gear-tab"
              :class="{ 'is-active': teamNavTarget === 'gear' }"
              :aria-selected="teamNavTarget === 'gear'"
              data-testid="team-nav-gear"
              @click="selectTeamNav('gear')"
            >
              <span class="ta-mobile-gear-icons">
                <template v-if="mobileGearPreviewIcons.length">
                  <ImageAvatar
                    v-for="icon in mobileGearPreviewIcons"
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
                <span class="ta-slot-meta" data-testid="team-nav-gear-counts">音擎 {{ selectedTeamWEngineBuffs.length }} · 四件套 {{ selectedTeamDriveDiscBuffs.length }}</span>
              </span>
            </button>
          </div>

          <!-- 选人/换人面板：宽屏临时合用前两栏（不影响第三栏装备区），中/窄屏替换左栏 -->
          <section
            v-if="teamPickingSlot !== null"
            class="ta-pane ta-pane--picker"
            :class="{ 'ta-pane--mobile-hidden': teamNavTarget === 'gear' }"
            data-testid="team-left-pane"
          >
            <TeammateInlinePicker
              :slot-index="pickingTeamSlotIndex"
              :options="teammateOptionsFor(pickingTeamSlotIndex)"
              :current-teammate-id="pickingTeamSlotEntry.slot?.teammateId ?? null"
              :current-teammate-name="pickingTeamSlotEntry.name"
              :has-import-history="hasImportedTeammateHistory(teammateSources)"
              :can-cancel="activeTeammateCount > 0"
              @select="pickTeammateFromInline"
              @cancel="cancelTeamSlotPicker"
            />
          </section>

          <!-- 队友一、队友二独立编辑列：宽屏两列同时展示，中/窄屏展示当前激活槽位 -->
          <template v-else>
            <section
              v-for="slotEntry in teamRailSlots"
              :key="`pane-${slotEntry.navKey}`"
              class="ta-pane ta-pane--slot"
              :class="[
                `ta-pane--slot-${slotEntry.index}`,
                {
                  'is-active-slot': teamActiveSlot === slotEntry.index,
                  'ta-pane--mobile-hidden': teamNavTarget === 'gear' || teamActiveSlot !== slotEntry.index,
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
                        @click="openTeamSlotPicker(slotEntry.index)"
                      >切换</NButton>
                      <button
                        type="button"
                        class="ta-icon-btn"
                        :title="`清空${slotEntry.shortLabel}`"
                        :aria-label="`清空${slotEntry.shortLabel}`"
                        :data-testid="`team-clear-slot-${slotEntry.index}`"
                        @click="clearTeamSlot(slotEntry.index)"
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
                        @update:value="setTeammateCinema(slotEntry.index, $event)"
                      />
                    </label>
                    <TeamMoreMenu
                      v-if="showTeamSlotMoreMenu(slotEntry.index)"
                      :open="teamMoreOpenSlot === slotEntry.index"
                      :teleport-to="teamOverlayPortalRef"
                      :trigger-testid="`team-more-trigger-${slotEntry.index}`"
                      panel-testid="team-more-menu"
                      :has-alert="teamSlotIssues(slotEntry.index).some(issue => issue.code === 'invalid_loadout')"
                      @update:open="setTeamSlotMoreOpen(slotEntry.index, $event)"
                    >
                      <label v-if="showTeamSlotLoadout(slotEntry.index)" class="ta-more-field ui-field" data-layout-field>
                        <span class="ta-more-label">{{ slotEntry.name }} · 驱动盘方案</span>
                        <NSelect
                          class="ta-loadout-select"
                          :class="{ 'is-warn': teamSlotIssues(slotEntry.index).some(issue => issue.code === 'invalid_loadout') }"
                          size="small"
                          :value="slotEntry.slot.loadoutId ?? null"
                          :options="teamSlotLoadoutOptions(slotEntry.index)"
                          clearable
                          placeholder="使用导入配装"
                          :data-testid="`teammate-loadout-${slotEntry.index}`"
                          :aria-label="`${slotEntry.label}驱动盘方案`"
                          @update:value="setTeammateLoadout(slotEntry.index, $event)"
                        />
                      </label>
                      <div v-if="hasImportedTeammateHistory(teammateSources)" class="ta-more-resync">
                        <NButton
                          size="small"
                          block
                          :disabled="!canResyncTeammates"
                          data-testid="team-resync-import"
                          @click="resyncTeammatesFromImport"
                        >重置为导入配置</NButton>
                        <p class="ta-more-hint">{{ resyncTeammateTooltip }}</p>
                      </div>
                    </TeamMoreMenu>
                  </div>
                </header>

                <div
                  v-for="(issue, issueIdx) in teamSlotIssues(slotEntry.index)"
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
                    @click="setTeammateLoadout(slotEntry.index, null)"
                  >切回导入配装</NButton>
                </div>

                <div class="buff-section teammate-buff-column teammate-buff-column--master">
                  <NScrollbar class="buff-list-scrollbar">
                    <div class="section-band buff-list ta-pane-list">
                      <template v-if="teamSlotBuffGroups(slotEntry.index).regular.length">
                        <div class="ta-group-head">
                          <span class="ta-group-label">常规增益</span>
                        </div>
                        <TeammateBuffCard
                          v-for="buff in teamSlotBuffGroups(slotEntry.index).regular"
                          :key="buff.id"
                          :buff="buff"
                          :selected="draft.has(buff.id)"
                          :runtime="runtimeFor(buff)"
                          :effect-rows="teamEffectRowsFor(buff)"
                          :modifier-lines="modifierLinesFor(buff)"
                          :applicability="teamBuffApplicabilityFor(buff)"
                          :direct-lore="true"
                          :hide-source-label="true"
                          :coverage-percent="true"
                          @toggle="toggle(buff.id, $event)"
                          @coverage="(rule, value) => setRuleCoverage(buff, rule, value)"
                          @source-value="(group, value) => setSourceValue(buff, group, value)"
                          @stacks="(group, value) => setStacks(buff, group, value)"
                          @parameter="(definition, value) => setRuntimeParameterValue(buff, definition, value)"
                        />
                      </template>

                      <template v-if="teamSlotBuffGroups(slotEntry.index).cinema.length">
                        <div class="ta-group-head">
                          <span class="ta-group-label">影画增益</span>
                        </div>
                        <TeammateBuffCard
                          v-for="buff in teamSlotBuffGroups(slotEntry.index).cinema"
                          :key="buff.id"
                          :buff="buff"
                          :selected="draft.has(buff.id)"
                          :runtime="runtimeFor(buff)"
                          :effect-rows="teamEffectRowsFor(buff)"
                          :modifier-lines="modifierLinesFor(buff)"
                          :applicability="teamBuffApplicabilityFor(buff)"
                          :direct-lore="true"
                          :hide-source-label="true"
                          :coverage-percent="true"
                          @toggle="toggle(buff.id, $event)"
                          @coverage="(rule, value) => setRuleCoverage(buff, rule, value)"
                          @source-value="(group, value) => setSourceValue(buff, group, value)"
                          @stacks="(group, value) => setStacks(buff, group, value)"
                          @parameter="(definition, value) => setRuntimeParameterValue(buff, definition, value)"
                        />
                      </template>

                      <div v-if="!teamSlotBuffGroups(slotEntry.index).all.length" class="empty-state compact">暂无可用的队友增益</div>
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
                    @click="openTeamSlotPicker(slotEntry.index)"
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
            :class="{ 'ta-pane--mobile-hidden': teamNavTarget !== 'gear' }"
            data-testid="team-right-pane"
          >
            <!-- 移动端常驻双类别直达条 -->
            <div class="ta-mobile-gear-shortcuts" data-testid="team-mobile-gear-shortcuts">
              <button
                type="button"
                class="ta-mobile-cat-jump"
                data-testid="team-mobile-jump-wengine"
                @click="jumpOrOpenMobileGear('wengine')"
              >
                <Radio :size="14" aria-hidden="true" />
                <span>队友音擎</span>
                <span class="ta-cat-count">{{ selectedTeamWEngineBuffs.length }}</span>
              </button>
              <button
                type="button"
                class="ta-mobile-cat-jump"
                data-testid="team-mobile-jump-disc4"
                @click="jumpOrOpenMobileGear('disc4')"
              >
                <Disc3 :size="14" aria-hidden="true" />
                <span>驱动盘四件套</span>
                <span class="ta-cat-count">{{ selectedTeamDriveDiscBuffs.length }}</span>
              </button>
            </div>

            <!-- 冲突 / 自动去重说明（仅存在时就地显示） -->
            <div v-if="teamSyncSummary.autoNotes.length" class="ta-sync-strip ta-sync-strip--top" data-testid="team-sync-notes">
              <button
                type="button"
                class="ta-sync-toggle"
                :aria-expanded="teamSyncNotesOpen"
                @click="teamSyncNotesOpen = !teamSyncNotesOpen"
              >
                <span>ⓘ {{ teamSyncSummary.autoNotes.length }} 条装备同步说明</span>
                <span>{{ teamSyncNotesOpen ? '▴' : '▾' }}</span>
              </button>
              <ul v-if="teamSyncNotesOpen" class="ta-sync-list">
                <li v-for="(note, idx) in teamSyncSummary.autoNotes" :key="idx">{{ note }}</li>
              </ul>
            </div>

            <div
              class="ta-gear-regions"
              :class="{ 'has-both-cats': selectedTeamWEngineBuffs.length > 0 && selectedTeamDriveDiscBuffs.length > 0 }"
              data-testid="team-selected-gear-list"
            >
              <!-- 类别一：队友音擎 -->
              <div
                ref="wengineRegionRef"
                class="ta-gear-cat-region"
                :class="{
                  'is-empty-cat': !selectedTeamWEngineBuffs.length,
                  'is-cue-highlight': teamGearEmptyCue.wengine,
                }"
                data-testid="team-wengine-section"
              >
                <header class="ta-gear-cat-head" data-testid="team-wengine-header">
                  <div class="ta-gear-cat-title">
                    <Radio :size="15" class="ta-gear-cat-icon" aria-hidden="true" />
                    <strong>队友音擎</strong>
                    <span class="ta-cat-count" :class="{ 'is-nonzero': selectedTeamWEngineBuffs.length > 0 }" data-testid="team-wengine-count">{{ selectedTeamWEngineBuffs.length }}</span>
                  </div>
                  <TeamGearDropdown
                    :open="teamActiveGearDropdown === 'wengine'"
                    label="队友音擎"
                    compact-trigger
                    :action-text="selectedTeamWEngineBuffs.length ? '选择音擎' : '+ 添加音擎'"
                    :selected-items="selectedTeamWEngineChips"
                    :teleport-to="teamOverlayPortalRef"
                    trigger-testid="team-wengine-dropdown-trigger"
                    panel-testid="team-wengine-dropdown-panel"
                    :panel-min-width="360"
                    :panel-max-width="460"
                    @update:open="setTeamGearDropdown('wengine', $event)"
                    @remove="toggle($event, false)"
                  >
                    <div class="ta-dd-toolbar">
                      <NInput
                        ref="teamWEngineSearchRef"
                        v-model:value="teamWEngineQuery"
                        size="small"
                        clearable
                        placeholder="搜索音擎名称或增益效果"
                        data-testid="team-wengine-search"
                      />
                      <div v-if="teamWEngineSpecialtyChips.length > 1" class="ta-chip-row" role="group" aria-label="按音擎特性筛选">
                        <button
                          v-if="currentTeamSpecialties.length"
                          type="button"
                          class="ta-chip"
                          :class="{ 'is-active': teamWEngineSpecialty === 'recommended' }"
                          :aria-pressed="teamWEngineSpecialty === 'recommended'"
                          @click="teamWEngineSpecialty = 'recommended'"
                        >推荐优先</button>
                        <button
                          type="button"
                          class="ta-chip"
                          :class="{ 'is-active': teamWEngineSpecialty === 'all' }"
                          :aria-pressed="teamWEngineSpecialty === 'all'"
                          @click="teamWEngineSpecialty = 'all'"
                        >全部</button>
                        <button
                          v-for="option in teamWEngineSpecialtyChips"
                          :key="option.value"
                          type="button"
                          class="ta-chip"
                          :class="{ 'is-active': teamWEngineSpecialty === option.value }"
                          :aria-pressed="teamWEngineSpecialty === option.value"
                          @click="teamWEngineSpecialty = option.value"
                        >{{ option.label }}</button>
                      </div>
                    </div>
                    <div class="ta-dd-scroll" role="listbox" aria-label="选择队友音擎" aria-multiselectable="true">
                      <div
                        v-for="buff in filteredTeamWEnginePickerBuffs"
                        :key="buff.id"
                        class="ta-we-option"
                        :class="{ 'is-selected': draft.has(buff.id) }"
                        :data-buff-id="buff.id"
                        :data-testid="`team-wengine-option-${buff.id}`"
                        role="option"
                        :aria-selected="draft.has(buff.id)"
                      >
                        <NCheckbox
                          class="buff-check"
                          :aria-label="stripTeamWEngineName(buff)"
                          :checked="draft.has(buff.id)"
                          @update:checked="toggle(buff.id, Boolean($event))"
                        />
                        <button
                          type="button"
                          class="ta-we-picker-btn"
                          :aria-pressed="draft.has(buff.id)"
                          @click="toggle(buff.id, !draft.has(buff.id))"
                        >
                          <ImageAvatar :src="thumbnailForBuff(buff)" :name="stripTeamWEngineName(buff)" :size="28" />
                          <span class="ta-wengine-copy">
                            <span class="ta-wengine-name-line">
                              <strong class="ta-wengine-name" :title="stripTeamWEngineName(buff)">{{ stripTeamWEngineName(buff) }}</strong>
                              <span v-if="buff.ownerSpecialty" class="v3-pill">{{ specialtyLabel(buff.ownerSpecialty) }}</span>
                              <span v-if="currentTeamSpecialties.includes(buffSpecialty(buff))" class="v3-pill v3-pill--accent">适配</span>
                            </span>
                            <small class="ta-wengine-eff" :title="`${summaryFor(buff)}\n${buffSubtitle(buff)}`">{{ summaryFor(buff) }}</small>
                          </span>
                        </button>
                      </div>
                      <div v-if="!filteredTeamWEnginePickerBuffs.length" class="empty-state compact">暂无匹配的队友音擎</div>
                    </div>
                  </TeamGearDropdown>
                </header>

                <div class="ta-gear-cat-body">
                  <div v-if="selectedTeamWEngineBuffs.length > 2" class="ta-soft-note" data-testid="team-wengine-overflow-note">
                    已选 {{ selectedTeamWEngineBuffs.length }} 把队友音擎（常规双队友至多 2 把）
                  </div>

                  <button
                    v-if="!selectedTeamWEngineBuffs.length"
                    type="button"
                    class="ta-gear-empty-slot"
                    data-testid="team-wengine-empty-slot"
                    @click="setTeamGearDropdown('wengine', true)"
                  >
                    <Plus :size="15" aria-hidden="true" />
                    <span>点击添加队友音擎</span>
                  </button>

                  <div v-else class="ta-gear-group" data-testid="team-selected-wengines">
                    <article
                      v-for="buff in selectedTeamWEngineBuffs"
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
                          :value="selectedTeamWEngineLevel(buff)"
                          :options="teamWEngineModificationOptions(buff)"
                          @update:value="setTeamWEngineModificationLevel(buff, $event)"
                        />
                        <button
                          v-if="buffSubtitle(buff)"
                          type="button"
                          class="ta-gear-lore-btn"
                          :class="{ 'is-open': isTeamGearLoreExpanded(buff.id) }"
                          data-testid="team-gear-lore-toggle"
                          :aria-expanded="isTeamGearLoreExpanded(buff.id)"
                          :aria-label="`${isTeamGearLoreExpanded(buff.id) ? '收起' : '查看'}${stripTeamWEngineName(buff)}原文`"
                          @click="toggleTeamGearLore(buff.id)"
                        >{{ isTeamGearLoreExpanded(buff.id) ? '收起 ▴' : '原文 ▾' }}</button>
                        <button
                          type="button"
                          class="ta-icon-btn"
                          :aria-label="`移除${stripTeamWEngineName(buff)}`"
                          @click="toggle(buff.id, false)"
                        >×</button>
                      </div>

                      <div class="ta-gear-card-body">
                        <div v-if="runtimeParameterDefinitions(buff).length" class="buff-runtime-parameters ta-gear-params">
                          <label v-for="definition in runtimeParameterDefinitions(buff)" :key="definition.id" class="buff-runtime-parameter">
                            <span>{{ runtimeParameterLabel(definition) }}</span>
                            <NRadioGroup :value="runtimeParameterValue(buff, definition)" size="small" :aria-label="runtimeParameterLabel(definition)">
                              <NRadioButton
                                v-for="value in definition.values ?? []"
                                :key="String(value)"
                                :value="value"
                                :label="String(value)"
                                @click="setRuntimeParameterValue(buff, definition, value)"
                              />
                            </NRadioGroup>
                          </label>
                        </div>

                        <div v-if="teamEffectRowsFor(buff).length" class="buff-effect-lines ta-compact-effects">
                          <div
                            v-for="row in teamEffectRowsFor(buff)"
                            :key="row.id"
                            class="buff-effect-row"
                            :class="{ 'is-rule-inapplicable': row.applicability && !row.applicability.appliesToAgent }"
                          >
                            <span class="buff-effect-row-copy">
                              <span>{{ teamGearRuleText(buff, row) }}</span>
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
                                :value="teamCoveragePercent(row.rule, buff)"
                                :min="teamCoverageMinPercent(row.coverage)"
                                :max="teamCoverageMaxPercent(row.coverage)"
                                :step="teamCoverageStepPercent(row.coverage)"
                                size="small"
                                :aria-label="teamGearCoverageAriaLabel(buff, row)"
                                @update:value="setTeamRuleCoveragePercent(buff, row, $event)"
                              />
                              <span class="rule-coverage-unit">%</span>
                            </label>
                          </div>
                        </div>

                        <div v-if="hasRuntimeControls(buff)" class="runtime-grid ta-gear-runtime" data-layout-surface="buff-runtime">
                          <label v-for="group in runtimeSourceGroups(buff)" :key="group.key" class="runtime-metric ta-inline-runtime ui-field" data-layout-field>
                            <span>{{ group.label || '来源数值' }}</span>
                            <NInputNumber
                              :value="runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                              :min="Number.isFinite(group.min) ? group.min : undefined"
                              :max="Number.isFinite(group.max) ? group.max : undefined"
                              :step="Number.isFinite(group.step) ? group.step : undefined"
                              size="small"
                              :aria-label="`${stripTeamWEngineName(buff)}${group.label || '来源数值'}`"
                              @update:value="setSourceValue(buff, group, Number($event))"
                            />
                          </label>
                          <label v-for="group in runtimeStackGroups(buff)" :key="group.key" class="runtime-metric stack-metric ta-inline-runtime ui-field" data-layout-field>
                            <span>{{ teamGearStackLabel(buff, group) }}</span>
                            <NInputNumber
                              class="stack-input"
                              :value="runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                              :min="0"
                              :max="group.maxStacks ?? 99"
                              :step="1"
                              :precision="0"
                              size="small"
                              :aria-label="`${stripTeamWEngineName(buff)}${teamGearStackLabel(buff, group)}`"
                              @update:value="setStacks(buff, group, Number($event))"
                            />
                            <span v-if="Number.isFinite(Number(group.maxStacks))" class="stack-max-unit">/ {{ group.maxStacks }}</span>
                          </label>
                        </div>

                        <div v-if="isTeamGearLoreExpanded(buff.id) && buffSubtitle(buff)" class="ta-gear-lore-box">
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
                  'is-empty-cat': !selectedTeamDriveDiscBuffs.length,
                  'is-cue-highlight': teamGearEmptyCue.disc4,
                }"
                data-testid="team-disc4-section"
              >
                <header class="ta-gear-cat-head" data-testid="team-disc4-header">
                  <div class="ta-gear-cat-title">
                    <Disc3 :size="15" class="ta-gear-cat-icon" aria-hidden="true" />
                    <strong>驱动盘四件套</strong>
                    <span class="ta-cat-count" :class="{ 'is-nonzero': selectedTeamDriveDiscBuffs.length > 0 }" data-testid="team-disc4-count">{{ selectedTeamDriveDiscBuffs.length }}</span>
                  </div>
                  <TeamGearDropdown
                    :open="teamActiveGearDropdown === 'disc4'"
                    label="驱动盘四件套"
                    compact-trigger
                    :action-text="selectedTeamDriveDiscBuffs.length ? '选择四件套' : '+ 添加四件套'"
                    :selected-items="selectedTeamDriveDiscChips"
                    :teleport-to="teamOverlayPortalRef"
                    trigger-testid="team-disc4-dropdown-trigger"
                    panel-testid="team-disc4-dropdown-panel"
                    :panel-min-width="340"
                    :panel-max-width="440"
                    @update:open="setTeamGearDropdown('disc4', $event)"
                    @remove="toggle($event, false)"
                  >
                    <div class="ta-dd-disc-body" role="listbox" aria-label="选择驱动盘四件套" aria-multiselectable="true">
                      <div class="ta-disc-grid">
                        <button
                          v-for="buff in groupedBuffs.teammateDriveDisc ?? []"
                          :key="buff.id"
                          type="button"
                          role="option"
                          class="ta-disc-tile"
                          :class="{ 'is-selected': draft.has(buff.id) }"
                          :aria-selected="draft.has(buff.id)"
                          :aria-pressed="draft.has(buff.id)"
                          :data-buff-id="buff.id"
                          :data-testid="`team-disc-tile-${buff.setId || buff.id}`"
                          @click="toggle(buff.id, !draft.has(buff.id))"
                        >
                          <ImageAvatar :src="thumbnailForBuff(buff)" :name="buffDisplayName(buff)" :size="30" round bare />
                          <span class="ta-disc-tile-copy">
                            <span class="ta-disc-tile-name" :title="buffDisplayName(buff)">{{ buffDisplayName(buff) }}</span>
                            <span class="ta-disc-tile-stat" :title="summaryFor(buff)">{{ driveDiscTileShortStat(buff) }}</span>
                          </span>
                          <span class="ta-disc-tile-check" aria-hidden="true">✓</span>
                        </button>
                      </div>
                    </div>
                  </TeamGearDropdown>
                </header>

                <div class="ta-gear-cat-body">
                  <div v-if="selectedTeamDriveDiscBuffs.length > 2" class="ta-soft-note" data-testid="team-disc4-overflow-note">
                    已选 {{ selectedTeamDriveDiscBuffs.length }} 套团队四件套（常规双队友至多 2 套）
                  </div>

                  <button
                    v-if="!selectedTeamDriveDiscBuffs.length"
                    type="button"
                    class="ta-gear-empty-slot"
                    data-testid="team-disc4-empty-slot"
                    @click="setTeamGearDropdown('disc4', true)"
                  >
                    <Plus :size="15" aria-hidden="true" />
                    <span>点击添加驱动盘四件套</span>
                  </button>

                  <div v-else class="ta-gear-group" data-testid="team-disc4-params">
                    <article
                      v-for="buff in selectedTeamDriveDiscBuffs"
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
                          :class="{ 'is-open': isTeamGearLoreExpanded(buff.id) }"
                          data-testid="team-gear-lore-toggle"
                          :aria-expanded="isTeamGearLoreExpanded(buff.id)"
                          :aria-label="`${isTeamGearLoreExpanded(buff.id) ? '收起' : '查看'}${buffDisplayName(buff)}原文`"
                          @click="toggleTeamGearLore(buff.id)"
                        >{{ isTeamGearLoreExpanded(buff.id) ? '收起 ▴' : '原文 ▾' }}</button>
                        <button
                          type="button"
                          class="ta-icon-btn"
                          :aria-label="`取消${buffDisplayName(buff)}`"
                          @click="toggle(buff.id, false)"
                        >×</button>
                      </div>

                      <div class="ta-gear-card-body">
                        <div v-if="runtimeParameterDefinitions(buff).length" class="buff-runtime-parameters ta-gear-params">
                          <label v-for="definition in runtimeParameterDefinitions(buff)" :key="definition.id" class="buff-runtime-parameter">
                            <span>{{ runtimeParameterLabel(definition) }}</span>
                            <NRadioGroup :value="runtimeParameterValue(buff, definition)" size="small" :aria-label="runtimeParameterLabel(definition)">
                              <NRadioButton
                                v-for="value in definition.values ?? []"
                                :key="String(value)"
                                :value="value"
                                :label="String(value)"
                                @click="setRuntimeParameterValue(buff, definition, value)"
                              />
                            </NRadioGroup>
                          </label>
                        </div>

                        <div v-if="teamEffectRowsFor(buff).length" class="buff-effect-lines ta-compact-effects">
                          <div
                            v-for="row in teamEffectRowsFor(buff)"
                            :key="row.id"
                            class="buff-effect-row"
                            :class="{ 'is-rule-inapplicable': row.applicability && !row.applicability.appliesToAgent }"
                          >
                            <span class="buff-effect-row-copy">
                              <span>{{ teamGearRuleText(buff, row) }}</span>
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
                                :value="teamCoveragePercent(row.rule, buff)"
                                :min="teamCoverageMinPercent(row.coverage)"
                                :max="teamCoverageMaxPercent(row.coverage)"
                                :step="teamCoverageStepPercent(row.coverage)"
                                size="small"
                                :aria-label="teamGearCoverageAriaLabel(buff, row)"
                                @update:value="setTeamRuleCoveragePercent(buff, row, $event)"
                              />
                              <span class="rule-coverage-unit">%</span>
                            </label>
                          </div>
                        </div>

                        <div v-if="hasRuntimeControls(buff)" class="runtime-grid ta-gear-runtime" data-layout-surface="buff-runtime">
                          <label v-for="group in runtimeSourceGroups(buff)" :key="group.key" class="runtime-metric ta-inline-runtime ui-field" data-layout-field>
                            <span>{{ group.label || '来源数值' }}</span>
                            <NInputNumber
                              :value="runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                              :min="Number.isFinite(group.min) ? group.min : undefined"
                              :max="Number.isFinite(group.max) ? group.max : undefined"
                              :step="Number.isFinite(group.step) ? group.step : undefined"
                              size="small"
                              :aria-label="`${buffDisplayName(buff)}${group.label || '来源数值'}`"
                              @update:value="setSourceValue(buff, group, Number($event))"
                            />
                          </label>
                          <label v-for="group in runtimeStackGroups(buff)" :key="group.key" class="runtime-metric stack-metric ta-inline-runtime ui-field" data-layout-field>
                            <span>{{ teamGearStackLabel(buff, group) }}</span>
                            <NInputNumber
                              class="stack-input"
                              :value="runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                              :min="0"
                              :max="group.maxStacks ?? 99"
                              :step="1"
                              :precision="0"
                              size="small"
                              :aria-label="`${buffDisplayName(buff)}${teamGearStackLabel(buff, group)}`"
                              @update:value="setStacks(buff, group, Number($event))"
                            />
                            <span v-if="Number.isFinite(Number(group.maxStacks))" class="stack-max-unit">/ {{ group.maxStacks }}</span>
                          </label>
                        </div>

                        <div v-if="isTeamGearLoreExpanded(buff.id) && buffSubtitle(buff)" class="ta-gear-lore-box">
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
      </template>

      <!-- ================================================================
           视角 C：环境与其他 Buff（方案 E1：2 层紧凑头 + 左选右调双独立滚动）
           ================================================================ -->
      <template v-else-if="isEnvScoped">
        <div class="env-shell">
          <div class="env-top-bar" role="tablist" aria-label="环境 Buff 类别">
            <button
              v-for="card in envCategoryCards"
              :key="card.name"
              type="button"
              role="tab"
              class="n-tabs-tab env-cat-card"
              :class="{ 'is-active': activeTab === card.name, 'is-configured': card.configured }"
              :data-testid="`env-tab-${card.name}`"
              :aria-selected="activeTab === card.name"
              @click="activeTab = card.name"
            >
              <span class="env-cat-card-head">
                <strong class="env-cat-card-title">{{ card.title }}</strong>
                <span class="env-cat-card-badge" :class="{ 'is-configured': card.configured }">{{ card.badge }}</span>
              </span>
              <small class="env-cat-card-sub" :title="card.statusText">{{ card.statusText }}</small>
            </button>
          </div>

          <div
            v-if="activeTab === 'field' || activeTab === 'boss'"
            class="env-filter-bar"
            :data-layout-surface="activeTab === 'field' ? 'field-buff-filters' : 'boss-buff-filters'"
          >
            <template v-if="activeTab === 'field'">
              <NSelect
                v-model:value="fieldVersion"
                class="env-filter-version"
                size="small"
                aria-label="场地版本"
                :options="fieldVersionOptions"
              />
              <NSelect
                v-model:value="fieldPeriod"
                class="env-filter-period"
                size="small"
                aria-label="场地区间与期数"
                :options="fieldPeriodOptions"
              />
            </template>
            <template v-else>
              <NSelect
                v-model:value="bossVersion"
                class="env-filter-version"
                size="small"
                aria-label="Boss 版本"
                data-testid="boss-version-filter"
                :options="bossVersionOptions"
              />
              <NSelect
                v-model:value="bossPeriod"
                class="env-filter-period"
                size="small"
                aria-label="Boss 期数"
                data-testid="boss-period-filter"
                :options="bossPeriodOptions"
              />
            </template>
            <NInput
              v-model:value="query"
              class="env-filter-search"
              size="small"
              clearable
              :placeholder="activeTab === 'field' ? '跨期搜索场地 Buff、效果...' : '跨期搜索 Boss、敌情、弱点...'"
            />
            <span v-if="query.trim()" class="env-search-badge">跨期匹配 {{ visibleBuffs.length }} 项</span>
          </div>

          <!-- 场地 / Boss 主从双栏 -->
          <div v-if="activeTab === 'field' || activeTab === 'boss'" class="env-split">
            <section class="env-pane env-pane--list" data-testid="env-candidate-pane">
              <NScrollbar class="buff-list-scrollbar">
                <div class="env-option-list">
                  <button
                    v-for="buff in visibleBuffs"
                    :key="buff.id"
                    type="button"
                    class="env-option-card"
                    :class="{ 'is-selected': draft.has(buff.id) }"
                    :data-buff-id="buff.id"
                    :aria-pressed="draft.has(buff.id)"
                    @click="toggle(buff.id, !draft.has(buff.id))"
                  >
                    <span class="env-radio-dot" :class="{ 'is-checked': draft.has(buff.id) }" aria-hidden="true" />
                    <ImageAvatar
                      v-if="activeTab === 'boss'"
                      :src="thumbnailForBuff(buff)"
                      :name="envBuffDisplayTitle(buff)"
                      :size="40"
                    />
                    <span class="env-option-body">
                      <span class="env-option-head">
                        <strong class="env-option-title" :title="envBuffDisplayTitle(buff)">{{ envBuffDisplayTitle(buff) }}</strong>
                        <span v-if="query.trim() && envBuffPeriodMeta(buff)" class="env-option-period">{{ envBuffPeriodMeta(buff) }}</span>
                        <span
                          v-if="envBuffApplicabilityFor(buff)?.badgeText"
                          class="ta-inapplicable-badge"
                          data-testid="buff-inapplicable-badge"
                        >{{ envBuffApplicabilityFor(buff)?.badgeText }}</span>
                      </span>
                      <span v-if="activeTab === 'boss' && buff.target" class="env-option-boss-meta">
                        <span class="env-mini-stat">防 {{ buff.target.defense ?? '?' }}</span>
                        <span
                          v-if="(buff.target.weaknessElements ?? []).length"
                          class="env-mini-stat env-mini-stat--weak"
                        >弱 {{ (buff.target.weaknessElements ?? []).map((el: string) => bossElementLabels[el] ?? el).join('/') }}</span>
                        <span
                          v-if="(buff.target.resistanceElements ?? []).length"
                          class="env-mini-stat env-mini-stat--res"
                        >抗 {{ (buff.target.resistanceElements ?? []).map((el: string) => bossElementLabels[el] ?? el).join('/') }}</span>
                      </span>
                      <small class="env-option-summary" :title="summaryFor(buff)">{{ summaryFor(buff) }}</small>
                    </span>
                  </button>
                  <div v-if="!visibleBuffs.length" class="empty-state">
                    {{ activeTab === 'field' ? '没有匹配的场地 Buff' : '没有匹配的 Boss 敌情' }}
                  </div>
                </div>
              </NScrollbar>
            </section>

            <section class="env-pane env-pane--detail" data-testid="env-detail-pane">
              <NScrollbar class="buff-list-scrollbar">
                <div v-if="activePinnedEnvBuff" class="env-detail-card" :data-buff-id="activePinnedEnvBuff.id">
                  <header class="env-detail-head" data-testid="env-pinned-selection">
                    <div class="env-detail-identity">
                      <ImageAvatar
                        v-if="activeTab === 'boss'"
                        :src="thumbnailForBuff(activePinnedEnvBuff)"
                        :name="envBuffDisplayTitle(activePinnedEnvBuff)"
                        :size="46"
                      />
                      <div class="env-detail-title-wrap">
                        <div class="env-detail-title-row">
                          <h3>{{ envBuffDisplayTitle(activePinnedEnvBuff) }}</h3>
                          <span
                            v-if="envBuffApplicabilityFor(activePinnedEnvBuff)?.badgeText"
                            class="ta-inapplicable-badge"
                            data-testid="buff-inapplicable-badge"
                          >{{ envBuffApplicabilityFor(activePinnedEnvBuff)?.badgeText }}</span>
                        </div>
                        <div class="env-detail-sub-row">
                          <span v-if="envBuffPeriodMeta(activePinnedEnvBuff)" class="env-detail-period">{{ envBuffPeriodMeta(activePinnedEnvBuff) }}</span>
                          <span v-if="activePinnedEnvHidden" class="v3-pill v3-pill--amber">不在当前筛选内 · 已保留</span>
                        </div>
                      </div>
                    </div>
                    <div class="env-detail-head-actions">
                      <NButton v-if="activePinnedEnvHidden" size="tiny" secondary data-testid="env-pinned-locate" @click="locatePinnedEnvBuff">查看该项</NButton>
                      <NButton size="tiny" quaternary data-testid="env-pinned-clear" @click="clearPinnedEnvBuff">清除已选</NButton>
                    </div>
                  </header>

                  <!-- Boss 防御/弱点/抗性标签 + 自动关联敌方目标说明（4A） -->
                  <div v-if="activeTab === 'boss'" class="env-boss-meta-strip">
                    <div class="env-boss-tags">
                      <NTag size="small">防御 {{ activePinnedEnvBuff.target?.defense ?? '未知' }}</NTag>
                      <NTag v-for="element in activePinnedEnvBuff.target?.weaknessElements ?? []" :key="`weak-${element}`" size="small" type="success">弱点 · {{ bossElementLabels[element] ?? element }}</NTag>
                      <NTag v-for="element in activePinnedEnvBuff.target?.resistanceElements ?? []" :key="`res-${element}`" size="small" type="error">抗性 · {{ bossElementLabels[element] ?? element }}</NTag>
                    </div>
                    <div class="env-boss-sync-row" data-testid="env-boss-auto-link-note">
                      <span class="env-boss-sync-applied">✓ 应用后将自动设为敌方目标（固定防御与六属性抗性，取消选择即恢复原自定义目标）</span>
                    </div>
                  </div>

                  <!-- 核心参数与规则调节（层数滑条与开关置顶，打开即见） -->
                  <div class="env-detail-controls">
                    <div v-if="runtimeParameterDefinitions(activePinnedEnvBuff).length" class="buff-runtime-parameters">
                      <label v-for="definition in runtimeParameterDefinitions(activePinnedEnvBuff)" :key="definition.id" class="buff-runtime-parameter">
                        <span>{{ runtimeParameterLabel(definition) }}</span>
                        <NRadioGroup :value="runtimeParameterValue(activePinnedEnvBuff, definition)" size="small">
                          <NRadioButton
                            v-for="value in definition.values ?? []"
                            :key="String(value)"
                            :value="value"
                            :label="String(value)"
                            @click="setRuntimeParameterValue(activePinnedEnvBuff, definition, value)"
                          />
                        </NRadioGroup>
                      </label>
                    </div>

                    <div v-if="hasRuntimeControls(activePinnedEnvBuff)" class="env-runtime-strip" data-layout-surface="buff-runtime">
                      <div v-for="group in runtimeSourceGroups(activePinnedEnvBuff)" :key="group.key" class="metric runtime-metric ui-field" data-layout-field>
                        <dt>{{ group.label || "来源数值" }}</dt>
                        <dd>
                          <NInputNumber
                            :value="runtimeFor(activePinnedEnvBuff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                            :min="Number.isFinite(group.min) ? group.min : undefined"
                            :max="Number.isFinite(group.max) ? group.max : undefined"
                            :step="Number.isFinite(group.step) ? group.step : undefined"
                            size="small"
                            @update:value="setSourceValue(activePinnedEnvBuff, group, Number($event))"
                          />
                        </dd>
                      </div>
                      <div v-for="group in runtimeStackGroups(activePinnedEnvBuff)" :key="group.key" class="env-layer-field ui-field" data-layout-field>
                        <LayerSlider
                          :label="group.label || '层数'"
                          :value="runtimeFor(activePinnedEnvBuff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                          :min="0"
                          :max="group.maxStacks ?? 99"
                          :step="1"
                          @update:value="setStacks(activePinnedEnvBuff, group, Number($event))"
                        />
                      </div>
                    </div>

                    <div v-if="envEffectRowsFor(activePinnedEnvBuff).length || modifierLinesFor(activePinnedEnvBuff).length" class="env-rule-list">
                      <div
                        v-for="row in envEffectRowsFor(activePinnedEnvBuff)"
                        :key="row.id"
                        class="env-rule-row"
                        :class="{ 'is-disabled': !row.enabled }"
                      >
                        <div class="env-rule-copy">
                          <span v-if="!skillTargetParts(row.text)">{{ row.text }}</span>
                          <span v-else class="buff-effect-text">
                            {{ skillTargetParts(row.text)!.head }}<button
                              type="button"
                              class="skill-target-toggle"
                              :aria-expanded="expandedSkillTargets.has(`${activePinnedEnvBuff.id}:${row.id}`)"
                              @click="toggleSkillTargets(`${activePinnedEnvBuff.id}:${row.id}`)"
                            >适用 {{ skillTargetParts(row.text)!.skills.length }} 个技能</button>{{ skillTargetParts(row.text)!.tail }}
                            <span v-show="expandedSkillTargets.has(`${activePinnedEnvBuff.id}:${row.id}`)" class="skill-target-list">（技能：{{ skillTargetParts(row.text)!.skills.join("；") }}）</span>
                          </span>
                          <span
                            v-if="row.applicability?.scopeLabel"
                            class="ta-rule-scope"
                            :class="{ 'is-inapplicable': row.applicability.appliesToAgent === false }"
                            data-testid="buff-rule-scope-tag"
                          >{{ row.applicability.appliesToAgent === false && !envBuffApplicabilityFor(activePinnedEnvBuff)?.badgeText ? `${row.applicability.scopeLabel} · 当前角色不生效` : row.applicability.scopeLabel }}</span>
                        </div>
                        <div class="rule-runtime-controls">
                          <NCheckbox
                            class="rule-enabled-control"
                            :checked="row.enabled"
                            @update:checked="setRuleEnabled(activePinnedEnvBuff, row.rule, Boolean($event))"
                          >启用</NCheckbox>
                          <label v-if="row.coverage" class="rule-coverage-control">
                            <span>覆盖率</span>
                            <NInputNumber
                              :value="teamCoveragePercent(row.rule, activePinnedEnvBuff)"
                              :min="teamCoverageMinPercent(row.coverage)"
                              :max="teamCoverageMaxPercent(row.coverage)"
                              :step="teamCoverageStepPercent(row.coverage)"
                              :disabled="!row.enabled"
                              size="small"
                              @update:value="setTeamRuleCoveragePercent(activePinnedEnvBuff, row, $event)"
                            />
                            <span class="rule-coverage-unit">%</span>
                          </label>
                        </div>
                      </div>
                      <div v-for="(line, index) in modifierLinesFor(activePinnedEnvBuff)" :key="`modifier-${index}-${line}`" class="env-modifier-line">{{ line }}</div>
                    </div>
                  </div>

                  <!-- 原文 / 敌情（单次完整呈现，不二次折叠，不重复渲染） -->
                  <div class="env-detail-prose">
                    <template v-if="activeTab === 'boss'">
                      <div v-if="envBossIntelText(activePinnedEnvBuff)" class="env-prose-block">
                        <span class="env-prose-label">敌情机制</span>
                        <p class="env-prose-text" data-testid="env-boss-intel">{{ envBossIntelText(activePinnedEnvBuff) }}</p>
                      </div>
                      <div v-for="group in bossEntryGroups(activePinnedEnvBuff)" :key="group.key" class="env-boss-group">
                        <span class="env-prose-label">{{ group.label }}</span>
                        <div v-for="entry in group.entries" :key="entry.id" class="env-boss-entry">
                          <span class="env-boss-entry-copy">
                            <b>{{ localizedText(entry.name) }}</b>
                            <span>{{ localizedText(entry.description) }}</span>
                          </span>
                          <NTag size="small" :type="entry.calculationStatus === 'modeled' ? 'success' : 'warning'">
                            {{ entry.calculationStatus === 'modeled' ? '参与计算' : '仅说明' }}
                          </NTag>
                        </div>
                      </div>
                      <div v-if="bossAppearances(activePinnedEnvBuff).length > 1" class="env-appearances-row">
                        <span class="env-prose-label">登场期数</span>
                        <div class="chip-row">
                          <NTag v-for="appearance in bossAppearances(activePinnedEnvBuff)" :key="bossAppearanceKey(appearance)" size="small">{{ bossAppearanceLabel(appearance) }}</NTag>
                        </div>
                      </div>
                    </template>
                    <template v-else>
                      <div v-if="buffSubtitle(activePinnedEnvBuff)" class="env-prose-block">
                        <span class="env-prose-label">场地效果原文</span>
                        <p class="env-prose-text" data-testid="env-field-lore">{{ buffSubtitle(activePinnedEnvBuff) }}</p>
                      </div>
                    </template>
                  </div>
                </div>

                <div v-else class="env-detail-empty">
                  <strong>{{ activeTab === 'field' ? '未启用场地 Buff' : '未启用 Boss Buff' }}</strong>
                  <p>从左侧列表点选一项，即可在此调整层数、覆盖率并查看完整机制说明。</p>
                </div>
              </NScrollbar>
            </section>
          </div>

          <!-- 自定义 Buff 左右双栏（左表单 / 右已添清单） -->
          <div v-else class="env-split env-split--custom">
            <section class="env-pane env-pane--custom-form" data-testid="env-custom-form-pane">
              <NScrollbar class="buff-list-scrollbar">
                <div class="custom-buff-editor env-custom-editor">
                  <div class="env-custom-form-head">
                    <strong>{{ editingCustomBuffId ? '编辑自定义 Buff' : '新建自定义 Buff' }}</strong>
                    <NButton v-if="editingCustomBuffId" size="tiny" quaternary @click="cancelEditCustomBuff">取消编辑</NButton>
                  </div>

                  <label class="custom-field">
                    <span>名称</span>
                    <NInput v-model:value="customName" placeholder="名称" />
                  </label>

                  <div class="custom-effect-list">
                    <div class="custom-effect-row env-custom-effect-grid ui-field-grid" data-layout-surface="custom-buff-effect">
                      <div class="custom-field custom-target-kind-field ui-field ui-field--full" data-layout-field>
                        <span>增幅对象</span>
                        <NRadioGroup aria-label="增幅对象" :value="customRow.targetKind" size="small">
                          <NRadioButton v-for="item in customTargetKindOptions" :key="item.value" :value="item.value" :label="item.label" @click="setCustomTargetKind(String(item.value))" />
                        </NRadioGroup>
                      </div>

                      <div v-if="customQuickPresets.length" class="env-custom-presets ui-field--full">
                        <span class="env-custom-presets-label">常用属性</span>
                        <div class="env-custom-preset-chips">
                          <button
                            v-for="preset in customQuickPresets"
                            :key="preset.label"
                            type="button"
                            class="env-preset-chip"
                            :class="{ 'is-active': customRow.optionIndex === preset.optionIndex }"
                            @click="setCustomOptionIndex(preset.optionIndex)"
                          >{{ preset.label }}</button>
                        </div>
                      </div>

                      <label class="custom-field ui-field" data-layout-field>
                        <span>增幅类型</span>
                        <NSelect
                          :value="customRow.optionIndex"
                          :options="customStatOptions"
                          filterable
                          @update:value="setCustomOptionIndex"
                        />
                      </label>
                      <label class="custom-field ui-field" data-layout-field>
                        <span>数值</span>
                        <NInputNumber v-model:value="customRow.value" :step="0.1" />
                      </label>
                    </div>

                    <div v-if="customRow.targetKind === 'specific'" class="custom-skill-target-row ui-field-grid" data-layout-surface="custom-skill-target">
                      <label class="custom-field ui-field" data-layout-field>
                        <span>角色</span>
                        <NSelect
                          :value="customSkillTargetFields.target.agentSkillId"
                          :options="customSkillTargetFields.skillOptions"
                          @update:value="updateCustomSkillAgent(String($event))"
                        />
                      </label>
                      <label class="custom-field ui-field" data-layout-field>
                        <span>技能大类</span>
                        <NSelect
                          :value="customSkillTargetFields.target.skillType"
                          :options="customSkillTargetFields.skillTypeOptions"
                          @update:value="updateCustomSkillType(String($event))"
                        />
                      </label>
                      <label class="custom-field ui-field" data-layout-field>
                        <span>招式</span>
                        <NSelect
                          :value="customSkillTargetFields.target.moveId"
                          :options="customSkillTargetFields.moveOptions"
                          @update:value="updateCustomSkillMove(String($event))"
                        />
                      </label>
                      <label v-if="customSkillTargetFields.target.moveId" class="custom-field ui-field" data-layout-field>
                        <span>倍率行</span>
                        <NSelect
                          :value="customSkillTargetFields.target.rowId ?? ''"
                          :options="customSkillTargetFields.rowOptions"
                          @update:value="updateCustomSkillRow(String($event))"
                        />
                      </label>
                    </div>

                    <label v-if="customRow.targetKind === 'skillType'" class="custom-field custom-general-skill-types ui-field ui-field--full" data-layout-field>
                      <span>技能大类</span>
                      <NSelect
                        multiple
                        filterable
                        :value="customRow.skillTargets.map((target: any) => target.skillType)"
                        :options="customSkillTypeOptions"
                        placeholder="请选择至少一个技能大类"
                        @update:value="updateCustomGeneralSkillTypes($event)"
                      />
                    </label>
                  </div>

                  <div class="env-custom-submit-row">
                    <NButton type="primary" @click="addCustomBuff">{{ editingCustomBuffId ? '保存修改' : '添加到本次选择' }}</NButton>
                    <NButton v-if="editingCustomBuffId" @click="cancelEditCustomBuff">取消</NButton>
                  </div>
                </div>
              </NScrollbar>
            </section>

            <section class="env-pane env-pane--custom-list" data-testid="env-custom-list-pane">
              <div class="env-custom-list-head">
                <strong>已添加的自定义 Buff（{{ envCustomBuffCount }}）</strong>
                <NInput
                  v-if="envCustomBuffCount >= 4"
                  v-model:value="query"
                  size="small"
                  clearable
                  placeholder="筛选已添加项"
                  class="env-custom-list-search"
                />
              </div>
              <NScrollbar class="buff-list-scrollbar">
                <div v-if="customBuffs.length" class="env-custom-added-list">
                  <article
                    v-for="buff in customBuffs"
                    :key="buff.id"
                    class="env-custom-added-card"
                    :class="{ 'is-editing': editingCustomBuffId === buff.id }"
                    :data-buff-id="buff.id"
                  >
                    <div class="env-custom-added-main">
                      <div class="env-custom-added-copy">
                        <strong>{{ buffDisplayName(buff) }}</strong>
                        <small>{{ summaryFor(buff) }}</small>
                      </div>
                      <div class="env-custom-added-actions">
                        <NButton size="tiny" secondary @click="startEditCustomBuff(buff)">编辑</NButton>
                        <NButton size="tiny" quaternary type="error" @click="removeCustomBuff(buff.id)">移除</NButton>
                      </div>
                    </div>
                    <div v-if="effectRowsFor(buff).some((r: any) => r.coverage)" class="env-custom-added-coverage">
                      <label v-for="row in effectRowsFor(buff).filter((r: any) => r.coverage)" :key="row.id" class="rule-coverage-control">
                        <span>覆盖率</span>
                        <NInputNumber
                          :value="teamCoveragePercent(row.rule, buff)"
                          :min="teamCoverageMinPercent(row.coverage)"
                          :max="teamCoverageMaxPercent(row.coverage)"
                          :step="teamCoverageStepPercent(row.coverage)"
                          size="small"
                          @update:value="setTeamRuleCoveragePercent(buff, row, $event)"
                        />
                        <span class="rule-coverage-unit">%</span>
                      </label>
                    </div>
                  </article>
                </div>
                <div v-else class="env-detail-empty">
                  <strong>{{ envCustomBuffCount ? '没有匹配的自定义 Buff' : '尚未添加自定义 Buff' }}</strong>
                  <p>{{ envCustomBuffCount ? '清空筛选关键词即可查看全部已添加项。' : '在左侧选择增幅类型并填写数值后添加，支持随时回点修改。' }}</p>
                </div>
              </NScrollbar>
            </section>
          </div>
        </div>
      </template>

      <!-- ================================================================
           兼容全量模式（供历史单元测试直挂）
           ================================================================ -->
      <template v-else>
      <div v-if="isEnvScoped" class="env-top-bar">
        <NTabs v-model:value="activeTab" class="buff-category-tabs buff-category-tabs--v3" type="segment">
          <NTabPane v-for="tab in categoryTabs" :key="tab.name" :name="tab.name" :tab="categoryTabLabel(tab)" />
        </NTabs>
        <span class="env-scope-hint">防御 / 失衡 / 抗性请在工作台「Boss 设置」修改</span>
      </div>

      <div v-if="activeTab !== 'skills'" class="toolbar">
        <NInput v-model:value="query" clearable placeholder="搜索来源、名称、效果" style="max-width: 340px" />
        <NTag round>已选 {{ selectedCount }} 项</NTag>
        <NTooltip
          v-if="activeTab === 'teammate' && hasImportedTeammateHistory(teammateSources)"
          trigger="hover"
        >
          <template #trigger>
            <span class="toolbar-tooltip-trigger">
              <NButton
                size="small"
                :disabled="!canResyncTeammates"
                @click="resyncTeammatesFromImport"
              >重置为导入配置</NButton>
            </span>
          </template>
          {{ resyncTeammateTooltip }}
        </NTooltip>
        <NButton v-if="!isEnvScoped" size="small" :disabled="!canBulkAddVisible" @click="addVisibleBuffs">添加当前列表</NButton>
        <NButton size="small" :disabled="activeTab === 'custom'" @click="removeVisibleBuffs">移除当前列表</NButton>
      </div>

      <NTabs v-if="!isEnvScoped" v-model:value="activeTab" class="buff-category-tabs" type="segment">
        <NTabPane v-for="tab in categoryTabs" :key="tab.name" :name="tab.name" :tab="categoryTabLabel(tab)" />
      </NTabs>

      <div v-if="activeTab === 'skills'" class="buff-skills-pane" data-testid="character-skills-pane">
        <div class="buff-skills-head">
          <strong>技能等级</strong>
          <div class="buff-skills-presets" role="group" aria-label="技能等级快捷设置">
            <NButton
              size="small"
              :type="draftSkillPresetActive(12) ? 'primary' : 'default'"
              secondary
              data-testid="skill-level-preset-12"
              @click="applyDraftSkillPreset(12)"
            >全 Lv12</NButton>
            <NButton
              size="small"
              :type="draftSkillPresetActive('max') ? 'primary' : 'default'"
              secondary
              data-testid="skill-level-preset-max"
              @click="applyDraftSkillPreset('max')"
            >全满级</NButton>
          </div>
        </div>
        <div class="buff-skills-grid ui-field-grid" data-layout-surface="skill-level-fields">
          <label v-for="control in skillLevelControls ?? []" :key="control.id" class="custom-field ui-field" data-layout-field>
            <span>{{ control.label }}</span>
            <NSelect
              :value="draftSkillLevels[control.id] ?? control.value"
              :options="control.options"
              size="small"
              @update:value="value => { draftSkillLevels = { ...draftSkillLevels, [control.id]: Number(value) } }"
            />
          </label>
        </div>
      </div>

      <template v-else>

      <div v-if="activeTab === 'field'" class="field-buff-filter-row ui-field-grid ui-field-grid--comfortable" data-layout-surface="field-buff-filters">
        <label class="custom-field ui-field" data-layout-field>
          <span>版本</span>
          <NSelect
            v-model:value="fieldVersion"
            :options="fieldVersionOptions"
          />
        </label>
        <label class="custom-field ui-field" data-layout-field>
          <span>期数</span>
          <NSelect
            v-model:value="fieldPeriod"
            :options="fieldPeriodOptions"
          />
        </label>
        <label class="custom-field ui-field" data-layout-field>
          <span>名称</span>
          <NSelect
            v-model:value="fieldName"
            :options="fieldNameOptions"
          />
        </label>
      </div>

      <div v-if="activeTab === 'boss'" class="boss-buff-filter-row ui-field-grid ui-field-grid--comfortable" data-layout-surface="boss-buff-filters">
        <label class="custom-field ui-field" data-layout-field>
          <span>版本</span>
          <NSelect v-model:value="bossVersion" data-testid="boss-version-filter" :options="bossVersionOptions" />
        </label>
        <label class="custom-field ui-field" data-layout-field>
          <span>期数</span>
          <NSelect v-model:value="bossPeriod" data-testid="boss-period-filter" :options="bossPeriodOptions" />
        </label>
        <label class="custom-field ui-field" data-layout-field>
          <span>Boss</span>
          <NSelect v-model:value="bossName" data-testid="boss-name-filter" :options="bossNameOptions" />
        </label>
      </div>

      <div v-if="effectFilterOptions.length > 1 || specialtyFilterOptions.length > 1" class="buff-filter-chips" data-testid="buff-filter-chips">
        <div v-if="specialtyFilterOptions.length > 1" class="buff-filter-chip-row" role="group" aria-label="按特性筛选">
          <span class="buff-filter-chip-label">特性</span>
          <button type="button" class="buff-filter-chip" :class="{ 'is-active': specialtyFilter === 'all' }" :aria-pressed="specialtyFilter === 'all'" @click="specialtyFilter = 'all'">全部</button>
          <button
            v-for="option in specialtyFilterOptions"
            :key="option.value"
            type="button"
            class="buff-filter-chip"
            :class="{ 'is-active': specialtyFilter === option.value }"
            :aria-pressed="specialtyFilter === option.value"
            @click="specialtyFilter = option.value"
          >{{ option.label }}</button>
        </div>
        <div v-if="effectFilterOptions.length > 1" class="buff-filter-chip-row" role="group" aria-label="按效果筛选">
          <span class="buff-filter-chip-label">效果</span>
          <button type="button" class="buff-filter-chip" :class="{ 'is-active': effectFilter === 'all' }" :aria-pressed="effectFilter === 'all'" @click="effectFilter = 'all'">全部</button>
          <button
            v-for="option in effectFilterOptions"
            :key="option.id"
            type="button"
            class="buff-filter-chip"
            :class="{ 'is-active': effectFilter === option.id }"
            :aria-pressed="effectFilter === option.id"
            :data-effect-group="option.id"
            @click="effectFilter = option.id"
          >{{ option.label }}</button>
        </div>
      </div>

      <!-- 环境视角置顶当前已选条（切版本/期数筛选仍可见，支持定位与清除） -->
      <div
        v-if="isEnvScoped && activePinnedEnvBuff && (activeTab === 'field' || activeTab === 'boss')"
        class="env-pinned-bar"
        data-testid="env-pinned-selection"
      >
        <div class="env-pinned-copy">
          <span class="v3-pill v3-pill--accent">当前已选</span>
          <strong>{{ buffDisplayName(activePinnedEnvBuff) }}</strong>
          <span v-if="activePinnedEnvMeta(activePinnedEnvBuff)" class="env-pinned-period">{{ activePinnedEnvMeta(activePinnedEnvBuff) }}</span>
          <span v-if="activePinnedEnvHidden" class="v3-pill v3-pill--amber">不在当前筛选内 · 已保留</span>
        </div>
        <div class="env-pinned-actions">
          <NButton v-if="activePinnedEnvHidden" size="tiny" data-testid="env-pinned-locate" @click="locatePinnedEnvBuff">查看该项</NButton>
          <NButton size="tiny" data-testid="env-pinned-clear" @click="clearPinnedEnvBuff">清除已选</NButton>
        </div>
      </div>

      <div class="buff-sections" :class="{ 'is-teammate': activeTab === 'teammate' }">
        <section v-for="section in buffSections" :key="section.key" class="buff-section" :class="{ 'teammate-buff-column': activeTab === 'teammate' }">
          <header v-if="activeTab === 'teammate'" class="teammate-column-header">
            <strong class="teammate-column-title">{{ section.label }}</strong>
            <div class="teammate-slot-field ui-field" data-layout-field>
                <TeammateSelect
                  :value="section.slot?.teammateId ?? null"
                  :options="teammateOptionsFor(section.slotIndex)"
                  :data-testid="`teammate-slot-${section.slotIndex}`"
                  :label="section.label"
                  @update:value="setTeammateSlot(section.slotIndex, $event)"
                />
            </div>
              <div class="teammate-cinema-field ui-field" data-layout-field>
                <NSelect
                  :value="section.slot?.cinemaLevel ?? 0"
                  :options="teammateCinemaOptions"
                  :disabled="!section.slot"
                  :data-testid="`teammate-cinema-${section.slotIndex}`"
                  :aria-label="`${section.label}影画`"
                  @update:value="setTeammateCinema(section.slotIndex, $event)"
                />
                <span v-if="teammateCinemaSource(section.slotIndex)" class="teammate-source-tag">{{ teammateCinemaSource(section.slotIndex) }}</span>
              </div>
            <span class="teammate-selection-count">已选 {{ section.selectedCount }}</span>
            <NSelect
              v-if="section.slot && teammateSources"
              class="teammate-loadout-select"
              :value="section.slot.loadoutId ?? null"
              :options="teammateLoadoutOptions(teammateSources, section.slot.teammateId)"
              clearable placeholder="使用导入配装"
              :aria-label="`${section.label}驱动盘方案`"
              @update:value="setTeammateLoadout(section.slotIndex, $event)"
            />
          </header>
      <NScrollbar class="buff-list-scrollbar">
        <div class="section-band buff-list">
          <div v-if="activeTab === 'custom'" class="custom-buff-editor">
            <NInput v-model:value="customName" placeholder="名称" />
            <div class="custom-effect-list">
              <div class="custom-effect-row ui-field-grid" data-layout-surface="custom-buff-effect">
                <div class="custom-field custom-target-kind-field ui-field ui-field--full" data-layout-field>
                  <span>增幅对象</span>
                  <NRadioGroup
                    aria-label="增幅对象"
                    :value="customRow.targetKind"
                    size="small"
                  >
                    <NRadioButton v-for="item in customTargetKindOptions" :key="item.value" :value="item.value" :label="item.label" @click="setCustomTargetKind(String(item.value))" />
                  </NRadioGroup>
                </div>
                <label class="custom-field ui-field" data-layout-field>
                  <span>增幅类型</span>
                  <NSelect
                    :value="customRow.optionIndex"
                    :options="customStatOptions"
                    filterable
                    @update:value="setCustomOptionIndex"
                  />
                </label>
                <label class="custom-field ui-field" data-layout-field>
                  <span>数值</span>
                  <NInputNumber v-model:value="customRow.value" :step="0.1" />
                </label>
              </div>
              <div v-if="customRow.targetKind === 'specific'" class="custom-skill-target-row ui-field-grid" data-layout-surface="custom-skill-target">
                <label class="custom-field ui-field" data-layout-field>
                  <span>角色</span>
                  <NSelect
                    :value="customSkillTargetFields.target.agentSkillId"
                    :options="customSkillTargetFields.skillOptions"
                    @update:value="updateCustomSkillAgent(String($event))"
                  />
                </label>
                <label class="custom-field ui-field" data-layout-field>
                  <span>技能大类</span>
                  <NSelect
                    :value="customSkillTargetFields.target.skillType"
                    :options="customSkillTargetFields.skillTypeOptions"
                    @update:value="updateCustomSkillType(String($event))"
                  />
                </label>
                <label class="custom-field ui-field" data-layout-field>
                  <span>招式</span>
                  <NSelect
                    :value="customSkillTargetFields.target.moveId"
                    :options="customSkillTargetFields.moveOptions"
                    @update:value="updateCustomSkillMove(String($event))"
                  />
                </label>
                <label v-if="customSkillTargetFields.target.moveId" class="custom-field ui-field" data-layout-field>
                  <span>倍率行</span>
                  <NSelect
                    :value="customSkillTargetFields.target.rowId ?? ''"
                    :options="customSkillTargetFields.rowOptions"
                    @update:value="updateCustomSkillRow(String($event))"
                  />
                </label>
              </div>
              <label v-if="customRow.targetKind === 'skillType'" class="custom-field custom-general-skill-types ui-field ui-field--full" data-layout-field>
                <span>技能大类</span>
                <NSelect
                  multiple
                  filterable
                  :value="customRow.skillTargets.map((target: any) => target.skillType)"
                  :options="customSkillTypeOptions"
                  placeholder="请选择至少一个技能大类"
                  @update:value="updateCustomGeneralSkillTypes($event)"
                />
              </label>
            </div>
            <NButton type="primary" @click="addCustomBuff">添加到本次选择</NButton>
          </div>

          <template v-for="(buff, buffIndex) in section.buffs" :key="buff.id">
            <div v-if="startsUnpinned(section.buffs, buffIndex)" class="buff-list-divider" role="separator">未选</div>
            <TeammateBuffCard
              v-if="activeTab === 'teammate'"
              :buff="buff"
              :selected="draft.has(buff.id)"
              :runtime="runtimeFor(buff)"
              :effect-rows="effectRowsFor(buff)"
              :modifier-lines="modifierLinesFor(buff)"
              :source-label="teammateSourceLabel(buff)"
              @toggle="toggle(buff.id, $event)"
              @coverage="(rule, value) => setRuleCoverage(buff, rule, value)"
              @source-value="(group, value) => setSourceValue(buff, group, value)"
              @stacks="(group, value) => setStacks(buff, group, value)"
              @parameter="(definition, value) => setRuntimeParameterValue(buff, definition, value)"
            />
            <article
              v-else
              class="buff-row standard-buff-row"
              :data-buff-id="buff.id"
              :class="{ 'is-selected': draft.has(buff.id), 'is-selectable': activeTab !== 'custom' }"
            >
            <div class="buff-row-main">
              <NCheckbox
                v-if="activeTab !== 'custom'"
                class="buff-check"
                :aria-label="buffDisplayName(buff)"
                :checked="draft.has(buff.id)"
                @update:checked="toggle(buff.id, Boolean($event))"
              />
              <button
                v-if="activeTab !== 'custom'"
                type="button"
                class="buff-row-toggle"
                :aria-pressed="draft.has(buff.id)"
                @click="toggle(buff.id, !draft.has(buff.id))"
              >
                <ImageAvatar :src="thumbnailForBuff(buff)" :name="buffDisplayName(buff)" round />
                <span class="buff-copy">
                  <strong :title="buffDisplayName(buff)">{{ buffDisplayName(buff) }}</strong>
                  <small class="buff-effect-summary" :title="`${summaryFor(buff)}
${buffSubtitle(buff)}`">{{ summaryFor(buff) }}</small>
                </span>
              </button>
              <span v-else class="buff-row-toggle is-static">
                <ImageAvatar :src="thumbnailForBuff(buff)" :name="buffDisplayName(buff)" round />
                <span class="buff-copy">
                  <strong :title="buffDisplayName(buff)">{{ buffDisplayName(buff) }}</strong>
                  <small class="buff-effect-summary" :title="`${summaryFor(buff)}
${buffSubtitle(buff)}`">{{ summaryFor(buff) }}</small>
                </span>
              </span>
              <ExpandToggle
                class="buff-expand-toggle"
                :expanded="isBuffExpanded(buff)"
                :aria-label="`${isBuffExpanded(buff) ? '收起' : '展开'}${buffDisplayName(buff)}详情`"
                @toggle="toggleBuffExpanded(buff)"
              />
              <NButton v-if="activeTab === 'custom'" size="small" type="error" @click="removeCustomBuff(buff.id)">移除</NButton>
              <label v-if="buff.isTeammateWEngine && draft.has(buff.id) && isBuffExpanded(buff)" class="w-engine-modification-control">
                <span>精修</span>
                <NSelect
                  aria-label="队友音擎精修"
                  :value="selectedTeamWEngineLevel(buff)"
                  :options="teamWEngineModificationOptions(buff)"
                  size="small"
                  @update:value="setTeamWEngineModificationLevel(buff, $event)"
                />
              </label>
            </div>
            <div v-if="isBuffExpanded(buff) && runtimeParameterDefinitions(buff).length" class="buff-runtime-parameters">
              <label v-for="definition in runtimeParameterDefinitions(buff)" :key="definition.id" class="buff-runtime-parameter">
                <span>{{ runtimeParameterLabel(definition) }}</span>
                <NRadioGroup
                  :value="runtimeParameterValue(buff, definition)"
                  size="small"
                >
                  <NRadioButton
                    v-for="value in definition.values ?? []"
                    :key="String(value)"
                    :value="value"
                    :label="String(value)"
                    @click="setRuntimeParameterValue(buff, definition, value)"
                  />
                </NRadioGroup>
              </label>
            </div>
            <div v-if="isBuffExpanded(buff) && (effectRowsFor(buff).length || modifierLinesFor(buff).length)" class="buff-effect-lines">
              <div
                v-for="row in effectRowsFor(buff)"
                :key="row.id"
                class="buff-effect-row"
                :class="{ 'is-disabled': hasIndependentRuleControls(buff) && !row.enabled }"
              >
                <span v-if="!skillTargetParts(row.text)">{{ row.text }}</span>
                <span v-else class="buff-effect-text">
                  {{ skillTargetParts(row.text)!.head }}<button
                    type="button"
                    class="skill-target-toggle"
                    :aria-expanded="expandedSkillTargets.has(`${buff.id}:${row.id}`)"
                    @click="toggleSkillTargets(`${buff.id}:${row.id}`)"
                  >适用 {{ skillTargetParts(row.text)!.skills.length }} 个技能</button>{{ skillTargetParts(row.text)!.tail }}
                  <span v-show="expandedSkillTargets.has(`${buff.id}:${row.id}`)" class="skill-target-list">（技能：{{ skillTargetParts(row.text)!.skills.join("；") }}）</span>
                </span>
                <div v-if="hasIndependentRuleControls(buff)" class="rule-runtime-controls">
                  <NCheckbox
                    class="rule-enabled-control"
                    :checked="row.enabled"
                    :disabled="!draft.has(buff.id)"
                    @update:checked="setRuleEnabled(buff, row.rule, Boolean($event))"
                  >
                    启用
                  </NCheckbox>
                  <label v-if="row.coverage" class="rule-coverage-control">
                    <span>覆盖率</span>
                    <NInputNumber
                      :value="teamCoveragePercent(row.rule, buff)"
                      :min="teamCoverageMinPercent(row.coverage)"
                      :max="teamCoverageMaxPercent(row.coverage)"
                      :step="teamCoverageStepPercent(row.coverage)"
                      :disabled="!draft.has(buff.id) || !row.enabled"
                      size="small"
                      @update:value="setTeamRuleCoveragePercent(buff, row, $event)"
                    />
                    <span class="rule-coverage-unit">%</span>
                  </label>
                </div>
                <label v-else-if="row.coverage" class="rule-coverage-control">
                  <span>覆盖率</span>
                  <NInputNumber
                    :value="teamCoveragePercent(row.rule, buff)"
                    :min="teamCoverageMinPercent(row.coverage)"
                    :max="teamCoverageMaxPercent(row.coverage)"
                    :step="teamCoverageStepPercent(row.coverage)"
                    :disabled="activeTab !== 'custom' && !draft.has(buff.id)"
                    size="small"
                    @update:value="setTeamRuleCoveragePercent(buff, row, $event)"
                  />
                  <span class="rule-coverage-unit">%</span>
                </label>
              </div>
              <span v-for="(line, index) in modifierLinesFor(buff)" :key="`modifier-${index}-${line}`">{{ line }}</span>
            </div>
            <div v-if="isBuffExpanded(buff)" class="buff-detail-meta">
              <span v-if="buffConditionText(buff)" class="buff-condition-pill">条件：{{ buffConditionText(buff) }}</span>
              <template v-if="hasCollapsibleLore(buff)">
                <button
                  type="button"
                  class="buff-lore-toggle"
                  data-testid="buff-lore-toggle"
                  :aria-expanded="isLoreExpanded(buff)"
                  @click="toggleBuffLore(buff)"
                >{{ isLoreExpanded(buff) ? '收起原文 ▴' : '原文说明 ▾' }}</button>
                <div v-if="isLoreExpanded(buff)" class="buff-detail-description">{{ buffSubtitle(buff) }}</div>
              </template>
              <div v-else-if="!buffConditionText(buff)" class="buff-detail-description">{{ buffSubtitle(buff) }}</div>
            </div>
            <div v-if="isBuffExpanded(buff) && activeTab === 'boss'" class="boss-buff-details">
              <div class="chip-row">
                <NTag v-for="appearance in bossAppearances(buff)" :key="bossAppearanceKey(appearance)" size="small">{{ bossAppearanceLabel(appearance) }}</NTag>
                <NTag size="small">防御 {{ buff.target?.defense ?? '未知' }}</NTag>
                <NTag v-for="element in buff.target?.weaknessElements ?? []" :key="`weak-${element}`" size="small" type="success">弱点 · {{ bossElementLabels[element] ?? element }}</NTag>
                <NTag v-for="element in buff.target?.resistanceElements ?? []" :key="`res-${element}`" size="small" type="error">抗性 · {{ bossElementLabels[element] ?? element }}</NTag>
              </div>
              <p class="boss-enemy-intel">{{ localizedText(buff.enemyIntel) }}</p>
              <div v-for="group in bossEntryGroups(buff)" :key="group.key" class="boss-effect-group">
                <strong>{{ group.label }}</strong>
                <div v-for="entry in group.entries" :key="entry.id" class="boss-effect-entry">
                  <span><b>{{ localizedText(entry.name) }}</b>{{ localizedText(entry.description) }}</span>
                  <NTag size="small" :type="entry.calculationStatus === 'modeled' ? 'success' : 'warning'">
                    {{ entry.calculationStatus === 'modeled' ? '参与计算' : '仅说明，未计入计算' }}
                  </NTag>
                </div>
              </div>
            </div>
            <div v-if="isBuffExpanded(buff) && hasRuntimeControls(buff)" class="runtime-grid" data-layout-surface="buff-runtime">
              <div v-for="group in runtimeSourceGroups(buff)" :key="group.key" class="metric runtime-metric ui-field" data-layout-field>
                <dt>{{ group.label || "来源数值" }}</dt>
                <dd>
                  <NInputNumber
                    :value="runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.sourceValue ?? group.defaultValue ?? 0"
                    :min="Number.isFinite(group.min) ? group.min : undefined"
                    :max="Number.isFinite(group.max) ? group.max : undefined"
                    :step="Number.isFinite(group.step) ? group.step : undefined"
                    size="small"
                    @update:value="setSourceValue(buff, group, Number($event))"
                  />
                </dd>
              </div>
              <div v-for="group in runtimeStackGroups(buff)" :key="group.key" class="metric layer-metric ui-field" data-layout-field>
                <dd>
                  <LayerSlider
                    :label="group.label || '层数'"
                    :value="runtimeFor(buff).effects?.[group.ruleIds?.[0]]?.stacks ?? group.defaultStacks ?? group.maxStacks ?? 1"
                    :min="0"
                    :max="group.maxStacks ?? 99"
                    :step="1"
                    @update:value="setStacks(buff, group, Number($event))"
                  />
                </dd>
              </div>
            </div>
            </article>
          </template>
          <div v-if="!section.buffs.length" class="empty-state">{{ activeTab === 'teammate' && !section.slot ? '先选择一名队友，查看并调整其 Buff' : '暂无匹配的 Buff' }}</div>
        </div>
      </NScrollbar>
        </section>
      </div>
      </template>
      </template>
    </div>
    <div v-if="isTeamScoped" ref="teamOverlayPortalRef" class="ta-overlay-portal" />
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <span class="muted">{{ resetNotice ? '旧配置重置已保存；本次修改应用后生效' : hasDraftChanges ? '有未保存修改，应用后生效' : '应用前不会改动当前方案' }}</span>
        <span class="buff-modal-footer-actions">
          <NButton :disabled="saving" @click="close">取消</NButton>
          <NButton type="primary" :loading="saving" @click="apply">应用选择</NButton>
          <NButton
            v-if="nextStepLabel && advanceNext"
            secondary
            type="primary"
            class="buff-modal-advance-btn"
            data-testid="buff-picker-advance-next"
            :loading="saving"
            @click="handleAdvanceNext"
          >{{ hasDraftChanges ? `保存并${nextStepLabel} →` : `${nextStepLabel} →` }}</NButton>
        </span>
      </div>
    </template>
  </NModal>
</template>

<style scoped>
.teammate-loadout-select {
  grid-column: 1 / -1;
  min-width: 0;
}

.toolbar-tooltip-trigger {
  display: inline-flex;
  flex: 0 0 auto;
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

.buff-sections,
.buff-section {
  min-width: 0;
}

.buff-skills-pane {
  display: grid;
  gap: 14px;
  padding: 14px 16px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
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

.v3-pill--amber {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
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

.buff-skills-pane--compact {
  gap: 10px;
  padding: 10px 12px;
  border-radius: 10px;
}

.buff-skills-grid--five {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.buff-picker-layout.is-character-layout {
  overflow-y: auto;
  overscroll-behavior: contain;
}

.buff-picker-layout.is-character-layout .buff-sections--character,
.buff-picker-layout.is-character-layout .buff-sections--character > .buff-section {
  flex: 0 0 auto;
  overflow: visible;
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

  .buff-picker-layout.is-character-layout .buff-sections--character,
  .buff-picker-layout.is-character-layout .buff-sections--character > .buff-section {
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

.char-more-bar {
  flex: 0 0 auto;
  padding: 8px 10px;
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-muted);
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

/* 弹层内部样式（保持扁平类选择器以兼容 Teleport 到 body） */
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

.ta-gear-params {
  padding: 5px 8px;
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

/* 环境视角 E1：2 层紧凑头 + 左选右调双独立滚动 */
.env-shell {
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
  gap: 10px;
}

.env-top-bar {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 10px;
  flex-shrink: 0;
}

.env-cat-card {
  display: grid;
  gap: 3px;
  min-width: 0;
  padding: 9px 12px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  box-shadow: var(--app-radio-card-shadow);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.env-cat-card:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.env-cat-card.is-active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.env-cat-card:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.env-cat-card-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.env-cat-card-title {
  font-size: 13.5px;
  font-weight: 800;
  color: var(--app-text);
  white-space: nowrap;
}

.env-cat-card-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--app-border);
  background: var(--app-panel);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
  flex-shrink: 0;
}

.env-cat-card-badge.is-configured {
  border-color: color-mix(in srgb, var(--app-green) 42%, transparent);
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.env-cat-card-sub {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 12px;
  color: var(--app-muted);
}

.env-cat-card.is-configured .env-cat-card-sub {
  color: var(--app-text-secondary);
  font-weight: 600;
}

@container ui-layout (max-width: 640px) {
  .env-top-bar {
    gap: 6px;
  }

  .env-cat-card {
    padding: 7px 8px;
  }

  .env-cat-card-title {
    font-size: 12.5px;
  }

  .env-cat-card-badge {
    display: none;
  }

  .env-cat-card-sub {
    font-size: 11px;
  }
}

.env-filter-bar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  flex-shrink: 0;
  min-width: 0;
}

.env-filter-version {
  flex: 0 0 116px;
}

.env-filter-period {
  flex: 1 1 240px;
  max-width: 310px;
}

.env-filter-search {
  flex: 1 1 220px;
  max-width: 340px;
}

.env-search-badge {
  font-size: 12px;
  font-weight: 650;
  color: var(--app-blue-strong);
  background: var(--app-blue-soft);
  padding: 3px 9px;
  border-radius: 999px;
  white-space: nowrap;
}

.env-split {
  display: grid;
  grid-template-columns: minmax(320px, 41fr) minmax(0, 59fr);
  grid-template-rows: minmax(0, 1fr);
  gap: 14px;
  flex: 1 1 0;
  min-height: 0;
  min-width: 0;
}

.env-split--custom {
  grid-template-columns: minmax(340px, 46fr) minmax(0, 54fr);
}

.env-pane {
  display: flex;
  flex-direction: column;
  min-height: 0;
  min-width: 0;
  border: 1px solid var(--app-border);
  border-radius: 12px;
  background: var(--app-panel-sunken);
  overflow: hidden;
}

.env-pane--detail,
.env-pane--custom-form {
  background: var(--app-panel);
}

.env-pane :deep(.buff-list-scrollbar) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  height: auto;
  min-height: 0;
  min-width: 0;
}

.env-pane :deep(.buff-list-scrollbar > .n-scrollbar-container) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  overscroll-behavior: contain;
}

.env-option-list {
  display: grid;
  gap: 8px;
  padding: 10px;
}

.env-option-card {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  width: 100%;
  min-width: 0;
  padding: 11px 12px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  color: var(--app-text);
  box-shadow: var(--app-radio-card-shadow);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.env-option-card:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.env-option-card.is-selected {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.env-option-card:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.env-radio-dot {
  flex: 0 0 16px;
  width: 16px;
  height: 16px;
  margin-top: 3px;
  border: 2px solid var(--app-radio-card-radio-border);
  border-radius: 50%;
  background: transparent;
  position: relative;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.env-option-card:hover .env-radio-dot {
  border-color: var(--app-radio-card-hover-border);
}

.env-radio-dot.is-checked {
  border-color: var(--app-blue);
  background: var(--app-blue);
  box-shadow: inset 0 0 0 3px var(--app-radio-card-active-bg);
}

.env-option-body {
  display: grid;
  gap: 4px;
  flex: 1 1 auto;
  min-width: 0;
}

.env-option-head {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 5px 7px;
  min-width: 0;
}

.env-option-title {
  font-size: 13.5px;
  font-weight: 750;
  color: var(--app-text);
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.env-option-period {
  font-size: 11px;
  font-weight: 600;
  color: var(--app-muted);
  background: var(--app-panel-sunken);
  padding: 1px 6px;
  border-radius: 6px;
}

.env-option-boss-meta {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.env-mini-stat {
  font-size: 11px;
  font-weight: 650;
  padding: 1px 6px;
  border-radius: 5px;
  background: var(--app-panel-sunken);
  color: var(--app-text-secondary);
}

.env-mini-stat--weak {
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.env-mini-stat--res {
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.env-option-summary {
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
  color: var(--app-muted);
  font-size: 12px;
  line-height: 1.45;
}

.env-detail-card {
  display: grid;
  gap: 14px;
  padding: 16px 18px;
  min-width: 0;
}

.env-detail-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  padding-bottom: 12px;
  border-bottom: 1px solid var(--app-border);
}

.env-detail-identity {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  min-width: 0;
}

.env-detail-title-wrap {
  display: grid;
  gap: 4px;
  min-width: 0;
}

.env-detail-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.env-detail-title-row h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 800;
  color: var(--app-text);
  line-height: 1.3;
}

.env-detail-sub-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 8px;
}

.env-detail-period {
  font-size: 12px;
  color: var(--app-muted);
}

.env-detail-head-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.env-boss-meta-strip {
  display: grid;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--app-panel-muted);
  border: 1px solid var(--app-border);
}

.env-boss-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.env-boss-sync-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 10px;
  padding-top: 6px;
  border-top: 1px dashed var(--app-border);
  font-size: 12px;
}

.env-boss-sync-diff {
  color: var(--app-muted);
  font-variant-numeric: tabular-nums;
}

.env-boss-sync-applied {
  color: var(--app-blue-strong);
  font-weight: 650;
}

.env-boss-sync-matched {
  color: var(--app-green-strong);
  font-weight: 600;
}

.env-detail-controls {
  display: grid;
  gap: 12px;
}

.env-runtime-strip {
  display: flex;
  flex-wrap: wrap;
  align-items: stretch;
  gap: 12px 22px;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--app-panel-muted);
  border: 1px solid var(--app-border);
}

.env-layer-field {
  flex: 1 1 240px;
  min-width: min(100%, 240px);
}

.env-rule-list {
  display: grid;
  gap: 0;
  border: 1px solid var(--app-border);
  border-radius: 10px;
  overflow: hidden;
  background: var(--app-panel);
}

.env-rule-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px 12px;
  align-items: center;
  padding: 10px 12px;
  border-bottom: 1px solid var(--app-border);
}

.env-rule-row:last-child {
  border-bottom: 0;
}

.env-rule-row.is-disabled .env-rule-copy {
  color: var(--app-muted);
  text-decoration: line-through;
}

.env-rule-copy {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px 8px;
  min-width: 0;
  font-size: 13px;
  font-weight: 650;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.ta-inapplicable-badge {
  display: inline-flex;
  align-items: center;
  padding: 1px 7px;
  border-radius: 999px;
  border: 1px solid var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 11px;
  font-weight: 700;
  white-space: nowrap;
}

.ta-rule-scope {
  display: inline-flex;
  align-items: center;
  padding: 1px 6px;
  border-radius: 6px;
  border: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
}

.ta-rule-scope.is-inapplicable {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.env-modifier-line {
  padding: 8px 12px;
  font-size: 12.5px;
  color: var(--app-text-secondary);
  border-top: 1px solid var(--app-border);
}

.env-detail-prose {
  display: grid;
  gap: 12px;
  padding-top: 4px;
}

.env-prose-block,
.env-boss-group,
.env-appearances-row {
  display: grid;
  gap: 6px;
}

.env-prose-label {
  font-size: 12px;
  font-weight: 750;
  color: var(--app-muted);
  letter-spacing: 0.02em;
}

.env-prose-text {
  margin: 0;
  padding: 10px 12px;
  border-radius: 9px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12.5px;
  line-height: 1.65;
  white-space: pre-line;
  overflow-wrap: anywhere;
}

.env-boss-entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 8px 12px;
  align-items: start;
  padding: 8px 10px;
  border-radius: 8px;
  background: var(--app-panel-muted);
  font-size: 12.5px;
  line-height: 1.55;
}

.env-boss-entry-copy {
  display: grid;
  gap: 2px;
  min-width: 0;
  color: var(--app-text-secondary);
  overflow-wrap: anywhere;
}

.env-boss-entry-copy b {
  color: var(--app-text);
  font-weight: 700;
}

.env-detail-empty {
  display: grid;
  place-content: center;
  gap: 6px;
  min-height: 220px;
  padding: 28px 24px;
  text-align: center;
}

.env-detail-empty strong {
  font-size: 14px;
  color: var(--app-text);
}

.env-detail-empty p {
  margin: 0;
  font-size: 12.5px;
  color: var(--app-muted);
  line-height: 1.55;
}

/* 自定义 Buff 左右双栏 */
.env-custom-editor {
  padding: 16px 18px;
  gap: 12px;
}

.env-custom-form-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.env-custom-form-head strong {
  font-size: 14px;
  font-weight: 800;
  color: var(--app-text);
}

.env-custom-effect-grid {
  --ui-field-min: 140px;
  grid-template-columns: minmax(0, 1fr) 136px;
}

.env-custom-presets {
  display: grid;
  gap: 6px;
}

.env-custom-presets-label {
  font-size: 11.5px;
  font-weight: 700;
  color: var(--app-muted);
}

.env-custom-preset-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 5px;
}

.env-preset-chip {
  min-height: 25px;
  padding: 0 9px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 999px;
  background: var(--app-radio-card-bg);
  color: var(--app-text-secondary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease, box-shadow 0.14s ease;
}

.env-preset-chip:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
  color: var(--app-text);
}

.env-preset-chip.is-active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  color: var(--app-blue-strong);
  box-shadow: var(--app-radio-card-active-shadow);
}

.env-custom-submit-row {
  display: flex;
  align-items: center;
  gap: 8px;
  padding-top: 4px;
}

.env-custom-list-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 14px 10px;
  border-bottom: 1px solid var(--app-border);
  background: var(--app-panel);
  flex-shrink: 0;
}

.env-custom-list-head strong {
  font-size: 13.5px;
  font-weight: 750;
  color: var(--app-text);
}

.env-custom-list-search {
  max-width: 180px;
}

.env-custom-added-list {
  display: grid;
  gap: 8px;
  padding: 12px;
}

.env-custom-added-card {
  display: grid;
  gap: 8px;
  padding: 11px 12px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.env-custom-added-card.is-editing {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.env-custom-added-main {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.env-custom-added-copy {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.env-custom-added-copy strong {
  font-size: 13.5px;
  font-weight: 750;
  color: var(--app-text);
  overflow-wrap: anywhere;
}

.env-custom-added-copy small {
  font-size: 12px;
  color: var(--app-muted);
  overflow-wrap: anywhere;
}

.env-custom-added-actions {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.env-custom-added-coverage {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding-top: 6px;
  border-top: 1px solid var(--app-border);
}

@container ui-layout (max-width: 820px) {
  .env-split,
  .env-split--custom {
    display: flex;
    flex-direction: column;
    overflow-y: auto;
    overscroll-behavior: contain;
    gap: 10px;
  }

  .env-pane {
    flex: 0 0 auto;
    overflow: visible;
  }

  .env-pane :deep(.buff-list-scrollbar) {
    display: block;
    flex: none;
    height: auto;
    overflow: visible;
  }

  .env-pane :deep(.buff-list-scrollbar > .n-scrollbar-container) {
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
  }

  .env-pane :deep(.buff-list-scrollbar > .n-scrollbar-rail) {
    display: none;
  }

  .env-filter-version {
    flex: 1 1 110px;
  }

  .env-filter-period,
  .env-filter-search {
    flex: 1 1 100%;
    max-width: none;
  }

  .env-rule-row,
  .env-boss-entry {
    grid-template-columns: minmax(0, 1fr);
  }

  .env-custom-effect-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

.env-pinned-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 8px;
  padding: 7px 11px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 9px;
  background: var(--app-accent-surface);
  font-size: 12.5px;
}

.env-pinned-copy {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  min-width: 0;
}

.env-pinned-period {
  font-size: 12px;
  color: var(--app-muted);
}

.env-pinned-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-left: auto;
}

.buff-picker-layout {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-height: 0;
  gap: 10px;
  overflow: hidden;
}

.buff-sections:not(.is-teammate),
.buff-sections:not(.is-teammate) > .buff-section {
  display: flex;
  flex: 1;
  flex-direction: column;
  min-height: 0;
}

.buff-section :deep(.buff-list-scrollbar) {
  display: flex;
  flex: 1 1 auto;
  flex-direction: column;
  height: auto;
  min-height: 0;
  min-width: 0;
}

.buff-section :deep(.buff-list-scrollbar > .n-scrollbar-container) {
  flex: 1 1 auto;
  height: auto;
  min-height: 0;
  overscroll-behavior: contain;
}

.buff-picker-layout > :not(.buff-sections):not(.ta-shell):not(.buff-char-split):not(.env-shell) {
  flex-shrink: 0;
}

.buff-picker-layout.is-teammate-layout {
  overflow-y: auto;
}

.buff-sections.is-teammate {
  display: grid;
  flex: 1;
  /* Keep the selectors reachable when the toolbar fills a very short dialog. */
  min-height: 112px;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  grid-template-rows: minmax(0, 1fr);
  gap: 12px;
  align-items: stretch;
}

.teammate-buff-column:not(.teammate-buff-column--master) {
  container: teammate-column / inline-size;
  display: flex;
  flex-direction: column;
  min-height: 0;
  padding: 8px;
  border: 1px solid var(--app-border-strong);
  border-radius: var(--app-radius);
  background: var(--app-panel-muted);
}

.teammate-buff-column--master {
  container: teammate-column / inline-size;
  display: flex;
  flex-direction: column;
  flex: 1 1 0;
  min-height: 0;
}

.teammate-column-header:not(.teammate-column-header--master) {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) 84px auto;
  align-items: center;
  gap: 8px;
  flex-shrink: 0;
  padding-bottom: 8px;
}

.teammate-source-tag {
  color: var(--app-muted);
  font-size: 12px;
  white-space: nowrap;
}

.teammate-column-title {
  font-size: 14px;
  white-space: nowrap;
}

.teammate-selection-count {
  font-size: 13px;
  white-space: nowrap;
  color: var(--app-muted);
}

.teammate-buff-column .buff-list {
  gap: 8px;
}

@container teammate-column (max-width: 500px) {
  .teammate-column-header:not(.teammate-column-header--master) {
    grid-template-columns: minmax(0, 1fr) 84px;
  }
  .teammate-column-header:not(.teammate-column-header--master) .teammate-column-title { grid-area: 1 / 1; }
  .teammate-column-header:not(.teammate-column-header--master) .teammate-selection-count { grid-area: 1 / 2; text-align: right; }
  .teammate-column-header:not(.teammate-column-header--master) .teammate-slot-field { grid-area: 2 / 1; }
  .teammate-column-header:not(.teammate-column-header--master) .teammate-cinema-field { grid-area: 2 / 2; }
}

@container ui-layout (max-width: 899px) {
  .buff-sections.is-teammate {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: none;
    grid-auto-rows: max-content;
    align-items: start;
    overflow-y: auto;
    overscroll-behavior: contain;
  }
  .teammate-buff-column:not(.teammate-buff-column--master) :deep(.buff-list-scrollbar) {
    display: block;
    flex: none;
    height: auto;
    overflow: visible;
  }
  .teammate-buff-column:not(.teammate-buff-column--master) :deep(.buff-list-scrollbar > .n-scrollbar-container) {
    height: auto !important;
    max-height: none !important;
    overflow: visible !important;
  }
  .teammate-buff-column:not(.teammate-buff-column--master) :deep(.buff-list-scrollbar > .n-scrollbar-rail) {
    display: none;
  }
}

/* 页签改为紧凑分段轨道，与顶部导航同一风格 */
/* 筛选标签：参考 nanoka.cc 的分类筛选，“标签名 + 一排可点的小标签” */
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

/* 已选置顶区与其余条目之间的分隔 */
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

.buff-category-tabs {
  padding: 3px;
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-sunken);
}

.buff-category-tabs--v3 {
  flex: 0 1 auto;
  width: fit-content;
  max-width: 100%;
}

.buff-category-tabs--v3 :deep(.n-tabs-pane-wrapper),
.buff-category-tabs--v3 :deep(.n-tab-pane) {
  display: none;
  padding: 0;
}

.buff-category-tabs--v3 :deep(.n-tabs-nav) {
  padding-bottom: 0;
}

.buff-picker-layout,
.buff-list {
  grid-template-columns: minmax(0, 1fr);
  min-width: 0;
}

.buff-category-tabs :deep(.n-tabs-nav) {
  min-width: 0;
}

.buff-category-tabs :deep(.n-tabs-rail) {
  display: flex;
  align-items: center;
  gap: 2px;
  padding: 0;
  background: transparent;
}

.buff-category-tabs :deep(.n-tabs-tab-wrapper) {
  flex: 1 1 0;
  min-width: 0;
}

.buff-category-tabs--v3 :deep(.n-tabs-tab-wrapper) {
  flex: 0 0 auto;
}

.buff-category-tabs :deep(.n-tabs-tab-pad) {
  display: none;
}

.buff-category-tabs.n-tabs.n-tabs--segment-type :deep(.n-tabs-rail .n-tabs-tab) {
  justify-content: center;
  width: 100%;
  min-height: 30px;
  padding: 0 12px;
  border: 0;
  border-radius: 7px;
  background-color: transparent;
  color: var(--app-muted);
  font-size: 13px;
  font-weight: 700;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.buff-category-tabs.n-tabs.n-tabs--segment-type :deep(.n-tabs-rail .n-tabs-tab:hover) {
  color: var(--app-text);
}

.buff-category-tabs.n-tabs.n-tabs--segment-type :deep(.n-tabs-rail .n-tabs-tab:focus-visible) {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.buff-category-tabs.n-tabs.n-tabs--segment-type :deep(.n-tabs-rail .n-tabs-tab.n-tabs-tab--active) {
  background-color: var(--app-seg-active-bg, var(--app-panel));
  color: var(--app-seg-active-ink, var(--app-text));
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
}

:global([data-theme="dark"]) .buff-category-tabs.n-tabs.n-tabs--segment-type :deep(.n-tabs-rail .n-tabs-tab.n-tabs-tab--active) {
  background-color: var(--app-accent);
  color: var(--app-accent-on);
}

.buff-category-tabs :deep(.n-tabs-capsule) {
  display: none;
}

.field-buff-filter-row,
.boss-buff-filter-row {
  --ui-field-min: 180px;
  gap: 10px;
  align-items: end;
}

.boss-buff-details {
  display: grid;
  gap: 10px;
  padding: 12px;
  border: 1px solid var(--app-border);
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
}

.boss-enemy-intel {
  margin: 0;
  color: var(--app-text);
  line-height: 1.65;
}

.boss-effect-group {
  display: grid;
  gap: 7px;
}

.boss-effect-entry {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  align-items: start;
  color: var(--app-muted);
  line-height: 1.55;
}

.boss-effect-entry span {
  display: grid;
  gap: 2px;
}

.boss-effect-entry b {
  color: var(--app-text);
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

.standard-buff-row {
  display: grid;
  gap: 8px;
  min-height: 52px;
  padding: 7px 11px;
  border: 1px solid var(--app-radio-card-border);
  border-inline-start: 3px solid transparent;
  border-radius: 10px;
  background: var(--app-radio-card-bg);
  box-shadow: var(--app-radio-card-shadow);
  transition:
    border-color 0.14s ease,
    background-color 0.14s ease,
    box-shadow 0.14s ease;
}

.standard-buff-row.is-selectable:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.standard-buff-row.is-selected {
  border-color: var(--app-accent-surface-border);
  border-inline-start-color: var(--app-blue);
  background: var(--app-accent-surface);
}

.buff-row-main {
  display: flex;
  gap: 10px;
  align-items: center;
  min-height: 36px;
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

.buff-row-toggle {
  flex: 1 1 auto;
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  min-height: 36px;
  padding: 2px 4px;
  border: 1px solid transparent;
  border-radius: var(--app-radius-sm);
  background: transparent;
  color: inherit;
  text-align: left;
}

.buff-row-toggle :deep(.avatar) {
  flex: 0 0 auto;
}

button.buff-row-toggle {
  cursor: pointer;
}

button.buff-row-toggle:hover {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
}

button.buff-row-toggle:focus-visible {
  outline: 2px solid rgba(47, 125, 246, 0.38);
  outline-offset: 2px;
}

.buff-row-toggle.is-static {
  padding-left: 0;
}

.w-engine-modification-control {
  flex: 0 0 132px;
  display: grid;
  gap: 5px;
  min-width: 0;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

.buff-copy {
  flex: 1 1 auto;
  display: grid;
  gap: 3px;
  min-width: 0;
}

.buff-copy strong {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.buff-copy small {
  color: var(--app-muted);
  line-height: 1.45;
  overflow-wrap: anywhere;
  white-space: normal;
}

.buff-copy small.buff-effect-summary,
.buff-effect-summary {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.buff-detail-meta {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
}

.buff-condition-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12px;
  font-weight: 600;
}

.buff-lore-toggle {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 8px;
  border: 1px solid var(--app-border);
  border-radius: 6px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition: border-color 0.12s ease, color 0.12s ease, background-color 0.12s ease;
}

.buff-lore-toggle:hover {
  border-color: var(--app-border-strong);
  color: var(--app-text);
}

.buff-lore-toggle:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.buff-detail-description {
  width: 100%;
  padding: 8px 12px;
  border-radius: var(--app-radius-sm);
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 12.5px;
  line-height: 1.55;
  overflow-wrap: anywhere;
}

.buff-modal-footer-actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.skill-target-toggle {
  margin: 0 2px;
  padding: 0 6px;
  border: 1px solid var(--app-blue-line, #bcd4fb);
  border-radius: 999px;
  background: var(--app-blue-soft, #edf4ff);
  color: var(--app-blue-strong, #1d5fd6);
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  cursor: pointer;
}

.skill-target-toggle:focus-visible {
  outline: 3px solid rgba(47, 125, 246, 0.35);
  outline-offset: 1px;
}

.skill-target-list {
  display: block;
  margin-top: 4px;
  color: var(--app-muted);
  font-weight: 400;
  line-height: 1.6;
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

.buff-effect-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 10px;
  align-items: center;
  padding-bottom: 6px;
  border-bottom: 1px solid var(--app-border);
}

.buff-effect-row.is-disabled > span {
  color: var(--app-muted);
  font-weight: 650;
}

.rule-runtime-controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: 7px 14px;
}

.rule-enabled-control {
  font-size: 12px;
  font-weight: 650;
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

.rule-coverage-control :deep(.n-input-number) {
  width: 96px;
}

.rule-coverage-unit {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.runtime-grid {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 8px 10px;
}

.runtime-metric {
  display: grid;
  width: max-content;
  max-width: 100%;
  min-width: 0;
}

.runtime-metric :deep(.n-input-number) {
  width: 108px;
  max-width: 100%;
}

.runtime-grid .layer-metric {
  flex: 1 1 260px;
  min-width: min(100%, 260px);
}

.custom-buff-editor,
.custom-effect-list {
  display: grid;
  gap: 10px;
}

.custom-effect-row {
  --ui-field-min: 160px;
  gap: 8px;
  align-items: end;
}

.custom-target-kind-field {
  grid-column: 1 / -1;
}

.custom-target-kind-field :deep(.n-radio-group) {
  display: flex;
  flex-wrap: wrap;
}

.custom-general-skill-types {
  width: 100%;
}

.custom-skill-target-row {
  --ui-field-min: 150px;
  gap: 8px;
  align-items: end;
}

.custom-field {
  display: grid;
  gap: 5px;
  min-width: 0;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 700;
}

@container ui-layout (max-width: 720px) {
  .buff-category-tabs :deep(.n-tabs-rail) {
    overflow-x: auto;
    overflow-y: hidden;
    scrollbar-width: thin;
  }

  .buff-category-tabs :deep(.n-tabs-tab-wrapper) {
    flex: 0 0 auto;
  }

  .buff-category-tabs :deep(.n-tabs-tab) {
    min-width: max-content;
  }

  .buff-row-main {
    flex-wrap: wrap;
  }

  .w-engine-modification-control {
    flex: 1 1 100%;
    width: 100%;
  }

  .buff-effect-row {
    grid-template-columns: 1fr;
  }

  .boss-effect-entry {
    grid-template-columns: 1fr;
  }

  .rule-coverage-control {
    justify-content: flex-start;
  }

  .rule-runtime-controls {
    justify-content: flex-start;
  }
}
</style>

<style>
.calculation-modal.buff-picker-modal.buff-picker-modal--team.n-card {
  height: min(960px, calc(100vh - 32px));
  height: min(960px, calc(100dvh - 32px));
}

.calculation-modal.buff-picker-modal.buff-picker-modal--env.n-card {
  height: min(880px, calc(100vh - 32px));
  height: min(880px, calc(100dvh - 32px));
}
</style>
