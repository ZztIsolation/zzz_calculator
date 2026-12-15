<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, reactive, ref, toRef, watch } from "vue"
import { NButton, NModal } from "naive-ui"
import { BUFF_EFFECT_GROUPS, effectGroupsForRules, type BuffEffectGroup } from "@/utils/buffEffectGroups"
import { buffEffectSummary } from "@/utils/buffEffectSummary"
import { buffApplicabilityForAgent, ruleApplicabilityForAgent } from "@/utils/buffApplicability"
import {
  coverageToPercent,
  percentToCoverage,
  stripTrailingCoverageText,
} from "@/utils/coveragePercent"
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
} from "@/utils/enkaTeammates"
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
import { SKILL_TYPES, normalizeSkillTargetsInValue, skillTypeForMove } from "@core/skillTargets.js"
import { buffDisplayName, buffSubtitle, labelOf, specialtyLabel, statLabel } from "@/utils/format"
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
  runtimeStackGroups,
  runtimeCoverageForEffectRule,
  storedEffectRuleText,
} from "@core/shared-combat.js"
import CharacterBuffModalPanel from "@/components/workbench/buffs/CharacterBuffModalPanel.vue"
import TeamBuffModalPanel from "@/components/workbench/buffs/TeamBuffModalPanel.vue"
import EnvironmentBuffModalPanel from "@/components/workbench/buffs/EnvironmentBuffModalPanel.vue"
import LegacyUnscopedBuffPanel from "@/components/workbench/buffs/LegacyUnscopedBuffPanel.vue"
import {
  type BuffPickerPanelContext,
  type CustomBuffOption,
  bossAppearanceKey,
  bossAppearanceLabel,
  bossAppearances,
  bossDisplayName,
  bossMatchesAppearance,
  buffSpecialty,
  buffText,
  customSkillTypeOptions,
  envBuffDisplayTitle,
  fallbackCategoryForDefaultId,
  fallbackDefaultBuff,
  imbuementBuffIds,
  isTeammateOwnedBuff,
  modifierLinesFor,
  normalizedTeamWEngineLevel,
  optionValueExists,
  rowsForSkillTarget,
  stripTeamWEngineName,
  teamGearDisplayName,
} from "@/components/workbench/buffs/buffPickerHelpers"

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

function setWengineRegionRef(el: any) {
  wengineRegionRef.value = el as HTMLElement | null
}
function setTeamWEngineSearchRef(el: any) {
  teamWEngineSearchRef.value = el
}
function setDisc4RegionRef(el: any) {
  disc4RegionRef.value = el as HTMLElement | null
}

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
const saveError = ref("")
const resyncNotice = ref("")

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

function syncTeammates(operation: TeammateSyncOperation = { kind: "refresh" }) {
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
  }, props.teammateSources, syncMeta, props.agentId ?? "", operation, props.wEngineId)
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
  resyncNotice.value = ""
  recordEnkaTeammateEdit(draftBuffPickerState.value, `loadout:${index}`, value || null)
  if (value) slot.loadoutId = value
  else delete slot.loadoutId
  syncTeammates()
}

function teammateSourceLabel(buff: any): string {
  const owner = teammateOwnerId(buff)
  if (teammateImportStatus(props.teammateSources, owner) !== "imported") return ""
  const enabledKey = `enabled:${buff.id}`
  if (hasManualTeammateKey(draftBuffPickerState.value, enabledKey)
    || Object.prototype.hasOwnProperty.call(draftBuffPickerState.value.enka?.overrides ?? {}, enabledKey)
    || hasImportedRuntimeOverride(draftBuffPickerState.value, buff.id)) return "用户修改"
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
    saveError.value = ""
    resyncNotice.value = ""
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

const fieldBuffs = computed(() => groupedBuffs.value.field ?? [])
const bossBuffs = computed(() => groupedBuffs.value.boss ?? [])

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
      && teammateImportStatus(props.teammateSources, otherSlotId) === "imported"
      ? props.teammateSources?.history?.[otherSlotId]?.snapshot?.wEngine?.id
      : null
    const sharedEngineBuffId = otherImportedEngineId ? `wEngine:${otherImportedEngineId}.team` : ""
    const previousOwnedKeys = new Set(
      Object.entries(draftBuffPickerState.value.enka?.owners ?? {})
        .filter(([, owner]) => owner === previousId)
        .map(([key]) => key),
    )
    const previousEngineId = teammateImportStatus(props.teammateSources, previousId) === "imported"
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
  resyncNotice.value = ""
  syncTeammates({ kind: "select", slotIndex: index })
}

function setTeammateCinema(index: number, value: number) {
  const slot = draftBuffPickerState.value.teammateSlots[index]
  const cinemaLevel = Math.max(0, Math.min(6, Math.trunc(Number(value) || 0)))
  if (!slot || slot.cinemaLevel === cinemaLevel) return
  resyncNotice.value = ""
  recordEnkaTeammateEdit(draftBuffPickerState.value, `cinema:${slot.teammateId}`, cinemaLevel, slot.cinemaLevel)
  const slots = [...draftBuffPickerState.value.teammateSlots] as BuffPickerState["teammateSlots"]
  slots[index] = { ...slot, cinemaLevel }
  draftBuffPickerState.value = { ...draftBuffPickerState.value, teammateSlots: slots }
  const source = props.teammateSources
  if (teammateImportStatus(source, slot.teammateId) === "imported") {
    syncTeammates({ kind: "cinema", slotIndex: index })
    return
  }
  for (const buff of groupedBuffs.value.teammate) {
    const level = teammateCinemaLevel(buff)
    if (teammateOwnerId(buff) === slot.teammateId && level !== null) toggle(buff.id, level <= cinemaLevel, false)
  }
}

function teammateCinemaSource(index: number): string {
  const slot = draftBuffPickerState.value.teammateSlots[index]
  if (!slot) return ""
  if (teammateImportStatus(props.teammateSources, slot.teammateId) !== "imported") return ""
  if (hasManualTeammateKey(draftBuffPickerState.value, `cinema:${slot.teammateId}`)
    || Object.prototype.hasOwnProperty.call(draftBuffPickerState.value.enka?.overrides ?? {}, `cinema:${slot.teammateId}`)) return "用户修改"
  return teammateRecordSourceLabel(props.teammateSources, slot.teammateId)
}

const hasSelectedImportedTeammate = computed(() =>
  draftBuffPickerState.value.teammateSlots.some(slot =>
    Boolean(slot && slot.teammateId !== props.agentId
      && teammateImportStatus(props.teammateSources, slot.teammateId) === "imported")))

const canResyncTeammates = computed(() => {
  if (!props.show || (!isTeamScoped.value && activeTab.value !== "teammate") || !props.teammateSources || !hasSelectedImportedTeammate.value) {
    return false
  }
  const currentSelected = [...draft.value].sort()
  const resynced = syncEnkaTeammates({
    selectedBuffIds: [...draft.value],
    addedBuffs: draftAddedBuffs.value,
    runtimeInputs: draftRuntimeInputs.value,
    buffPickerState: draftBuffPickerState.value,
  }, props.teammateSources, props.meta, props.agentId ?? "", { kind: "resync" }, props.wEngineId).payload

  const sortAddedBuffs = (items: any[] | undefined) => [...(items ?? [])].sort((left, right) => {
    const leftKey = `${String(left?.sourceKind ?? "")}:${String(left?.id ?? "")}`
    const rightKey = `${String(right?.sourceKind ?? "")}:${String(right?.id ?? "")}`
    return leftKey.localeCompare(rightKey)
  })
  const resyncedSelected = [...(resynced.selectedBuffIds ?? [])].sort()
  if (!sameTeammateValue(currentSelected, resyncedSelected)) return true
  if (!sameTeammateValue(sortAddedBuffs(draftAddedBuffs.value), sortAddedBuffs(resynced.addedBuffs))) return true
  if (!sameTeammateValue(draftRuntimeInputs.value, resynced.runtimeInputs)) return true
  if (!sameTeammateValue(draftBuffPickerState.value.teammateSlots, resynced.buffPickerState?.teammateSlots)) return true

  const slots = draftBuffPickerState.value.teammateSlots
  for (let index = 0; index < slots.length; index += 1) {
    if (teammateCinemaSource(index) === "用户修改") return true
  }
  const activeImportedOwners = new Set(
    slots
      .filter(slot => slot && slot.teammateId !== props.agentId
        && teammateImportStatus(props.teammateSources, slot.teammateId) === "imported")
      .map(slot => slot!.teammateId),
  )
  for (const buff of groupedBuffs.value.teammate ?? []) {
    if (activeImportedOwners.has(teammateOwnerId(buff)) && teammateSourceLabel(buff) === "用户修改") return true
  }
  return false
})

const resyncTeammateTooltip = computed(() => {
  if (!hasSelectedImportedTeammate.value) {
    return "当前未选择已导入资料的队友。"
  }
  if (!canResyncTeammates.value) {
    return "当前队友配置已与导入数据一致，无需重置（仅同步影画、技能等级、音擎、Buff 勾选与驱动盘，保留手填面板与覆盖率）。"
  }
  return "将当前队友的影画、技能等级、音擎、Buff 勾选与驱动盘恢复为最近一次导入的数据（保留手填面板与覆盖率，点「应用选择」后生效）。"
})

function resyncTeammatesFromImport() {
  if (!canResyncTeammates.value) return
  syncTeammates({ kind: "resync" })
  teamMoreOpenSlot.value = null
  resyncNotice.value = "已重置为导入配置，点击「应用选择」后生效。"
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

function setTeamRuleCoveragePercent(buff: any, row: { rule: any, coverage: any }, rawPercent: number | null) {
  setRuleCoverage(buff, row.rule, percentToCoverage(rawPercent, row.coverage))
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

const currentTeamSpecialties = computed(() => {
  const specs: string[] = []
  for (const item of teamRailSlots.value) {
    if (item.specialty && !specs.includes(item.specialty)) specs.push(item.specialty)
  }
  return specs
})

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
  resyncNotice.value = ""
  upsertTeamWEngineReference(buff, value)
  recordEnkaTeammateEdit(draftBuffPickerState.value, `engine:${buff.id}`, normalizedTeamWEngineLevel(buff, value))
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

function effectSummaryFor(buff: any) {
  return buffEffectSummary(effectRowsFor(buff), modifierLinesFor(buff), buffSubtitle(buff))
}

const expandedSkillTargets = ref<Set<string>>(new Set())
function toggleSkillTargets(key: string) {
  const next = new Set(expandedSkillTargets.value)
  if (next.has(key)) next.delete(key)
  else next.add(key)
  expandedSkillTargets.value = next
}

const expandedLoreBuffs = ref<Set<string>>(new Set())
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

function updateRuntime(buff: any, runtime: any) {
  resyncNotice.value = ""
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

function toggle(id: string, checked: boolean, recordManual = true) {
  if (expandedBuffs.value.has(id)) {
    const nextExpanded = new Set(expandedBuffs.value)
    nextExpanded.delete(id)
    expandedBuffs.value = nextExpanded
  }
  const next = new Set(draft.value)
  const nextRuntime = { ...draftRuntimeInputs.value }
  const buff = Object.values(groupedBuffs.value).flat().find((item: any) => item?.id === id) as any
  if (recordManual) resyncNotice.value = ""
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
  resyncNotice.value = ""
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
  saveError.value = ""
  resyncNotice.value = ""
  try {
    if (props.save) await props.save(payload)
    else emit("apply", payload)
    emit("update:show", false)
    return true
  } catch (error) {
    saveError.value = error instanceof Error ? error.message : "保存失败，请重试。"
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

const panelCtx: BuffPickerPanelContext = reactive({
  resetNotice: toRef(props, "resetNotice"),
  agentSummary: toRef(props, "agentSummary"),
  includeSkillsTab: toRef(props, "includeSkillsTab"),
  skillLevelControls: toRef(props, "skillLevelControls"),
  teammateSources: toRef(props, "teammateSources"),
  saving,
  saveError,
  resyncNotice,
  isCharacterScoped,
  isTeamScoped,
  isEnvScoped,
  activeTab,
  categoryTabs,
  draftSkillLevels,
  characterToolsOpen,
  query,
  draft,
  groupedBuffs,
  selectedCount,
  canBulkAddVisible,
  buffSections,
  expandedSkillTargets,
  teamNavTarget,
  teamActiveSlot,
  teamPickingSlot,
  teamActiveGearDropdown,
  teamMoreOpenSlot,
  teamGearEmptyCue,
  teamSyncSummary,
  teamSyncNotesOpen,
  teamWEngineQuery,
  teamWEngineSpecialty,
  teamOverlayPortalRef,
  teamRailSlots,
  pickingTeamSlotIndex,
  pickingTeamSlotEntry,
  activeTeammateCount,
  canResyncTeammates,
  resyncTeammateTooltip,
  currentTeamSpecialties,
  selectedTeamWEngineBuffs,
  selectedTeamDriveDiscBuffs,
  selectedTeamWEngineChips,
  selectedTeamDriveDiscChips,
  mobileGearPreviewIcons,
  teamWEngineSpecialtyChips,
  filteredTeamWEnginePickerBuffs,
  envCategoryCards,
  fieldVersion,
  fieldPeriod,
  fieldName,
  fieldVersionOptions,
  fieldPeriodOptions,
  fieldNameOptions,
  bossVersion,
  bossPeriod,
  bossName,
  bossVersionOptions,
  bossPeriodOptions,
  bossNameOptions,
  visibleBuffs,
  activePinnedEnvBuff,
  activePinnedEnvHidden,
  editingCustomBuffId,
  customName,
  customRow,
  customQuickPresets,
  customStatOptions,
  customSkillTargetFields,
  envCustomBuffCount,
  customBuffs,
  effectFilter,
  specialtyFilter,
  effectFilterOptions,
  specialtyFilterOptions,
  setWengineRegionRef,
  setTeamWEngineSearchRef,
  setDisc4RegionRef,
  draftSkillPresetActive,
  applyDraftSkillPreset,
  categorySelectedCount,
  categoryTabLabel,
  addVisibleBuffs,
  removeVisibleBuffs,
  startsUnpinned,
  isBuffExpanded,
  toggleBuffExpanded,
  toggle,
  summaryFor,
  runtimeFor,
  runtimeParameterValue,
  setRuntimeParameterValue,
  effectRowsFor,
  toggleSkillTargets,
  teamCoveragePercent,
  setTeamRuleCoveragePercent,
  isLoreExpanded,
  toggleBuffLore,
  setSourceValue,
  setStacks,
  setRuleCoverage,
  setRuleEnabled,
  selectTeamNav,
  openTeamSlotPicker,
  cancelTeamSlotPicker,
  pickTeammateFromInline,
  clearTeamSlot,
  teammateOptionsFor,
  setTeammateSlot,
  setTeammateCinema,
  teammateCinemaSource,
  teammateSourceLabel,
  setTeammateLoadout,
  showTeamSlotMoreMenu,
  showTeamSlotLoadout,
  teamSlotIssues,
  teamSlotLoadoutOptions,
  setTeamSlotMoreOpen,
  resyncTeammatesFromImport,
  teamSlotBuffGroups,
  teamEffectRowsFor,
  teamBuffApplicabilityFor,
  jumpOrOpenMobileGear,
  setTeamGearDropdown,
  selectedTeamWEngineLevel,
  setTeamWEngineModificationLevel,
  isTeamGearLoreExpanded,
  toggleTeamGearLore,
  teamGearRuleText,
  teamGearCoverageAriaLabel,
  driveDiscTileShortStat,
  envBuffApplicabilityFor,
  envEffectRowsFor,
  activePinnedEnvMeta,
  locatePinnedEnvBuff,
  clearPinnedEnvBuff,
  startEditCustomBuff,
  cancelEditCustomBuff,
  setCustomTargetKind,
  setCustomOptionIndex,
  updateCustomSkillAgent,
  updateCustomSkillType,
  updateCustomGeneralSkillTypes,
  updateCustomSkillMove,
  updateCustomSkillRow,
  addCustomBuff,
  removeCustomBuff,
})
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
    <CharacterBuffModalPanel v-if="isCharacterScoped" :ctx="panelCtx" />
    <TeamBuffModalPanel v-else-if="isTeamScoped" :ctx="panelCtx" />
    <EnvironmentBuffModalPanel v-else-if="isEnvScoped" :ctx="panelCtx" />
    <LegacyUnscopedBuffPanel v-else :ctx="panelCtx" />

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

<style src="./workbench/buffs/BuffPickerModal.css"></style>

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
