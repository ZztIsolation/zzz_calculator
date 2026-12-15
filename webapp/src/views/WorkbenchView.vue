<script setup lang="ts">
import DriveDiscPickerEmpty from "@/components/DriveDiscPickerEmpty.vue"
import { computed, h, nextTick, onMounted, onBeforeUnmount, ref, watch } from "vue"
import { NAlert, NButton, NInput, NInputNumber, NModal, NPopover, NSelect, NTag, NTooltip, useMessage } from "naive-ui"
import { AlertCircle, ArrowRight, Ban, CheckSquare, ChevronRight, Disc3, LineChart, LockKeyhole, Plus, Save, SlidersHorizontal, Square, UnlockKeyhole, Users, X } from "lucide-vue-next"
import BuffPickerModal from "@/components/BuffPickerModal.vue"
import CalculationConfigModal from "@/components/CalculationConfigModal.vue"
import DriveDiscAnalysisModal from "@/components/DriveDiscAnalysisModal.vue"
import DriveDiscPickerModal from "@/components/DriveDiscPickerModal.vue"
import DriveDiscPagination from "@/components/DriveDiscPagination.vue"
import { useDriveDiscPagination } from "@/utils/driveDiscPagination"
import DriveDiscSlotCard from "@/components/DriveDiscSlotCard.vue"
import EnemyTargetConfigPanel from "@/components/EnemyTargetConfigPanel.vue"
import AgentSelect from "@/components/AgentSelect.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import LuminescenceParameterFields from "@/components/LuminescenceParameterFields.vue"
import OptimizerConfigModal from "@/components/OptimizerConfigModal.vue"
import OptimizerResultSelector from "@/components/OptimizerResultSelector.vue"
import OptimizerSetChoiceModal from "@/components/workbench/OptimizerSetChoiceModal.vue"
import WorkbenchSegmentedControl from "@/components/workbench/WorkbenchSegmentedControl.vue"
import WorkbenchResultColumn from "@/components/workbench/WorkbenchResultColumn.vue"
import WEngineSelect from "@/components/WEngineSelect.vue"
import { thumbnailForAgent, thumbnailForBuff, thumbnailForDriveDiscSet } from "@/utils/assets"
import { buildCombatBuffGroups, teammateBuffCandidates, type BuffCategory } from "@/utils/combatBuffs"
import { inferBuffPickerState, normalizeBuffPickerState, selectedTeammateOwnerIds, type TeammateSlot } from "@/utils/teammateBuffPicker"
import { sameTeammateValue, syncEnkaTeammates, type TeammateSources } from '@/utils/enkaTeammates'
import { readTeammateSources } from '@runtime/enka-teammate-sources'
import { accountSnapshotImportHistoryForOwner, mergeTeammateImportHistories } from "@core/account-import/index.js"
import { enkaImportHistoryForOwner } from "@core/enka-import/import-plan.js"
import { countEffectiveDriveDiscSubstats, driveDiscAdditionalRollText, driveDiscEffectiveRollsById, importantSubStatsForAgent } from "@/utils/driveDiscSubstats"
import { buildDefaultLoadoutName } from "@/utils/loadoutNaming"
import { countVisibleSetChips } from "@/utils/optimizerSetChips"
import { driveDiscImportFingerprint } from "@core/drive-disc-import/transaction-plan.js"
import { resolveDriveDiscDisplaySetName } from "@core/inventory-model.js"
import {
  buffEffectLines,
  damageEventSummaryTitle,
  damageModeLabel,
  entityMetaText,
  formatNumber,
  formatDriveDiscStat,
  formatStoredStatValue,
  labelOf,
  skillCategoryLabel,
  statLabel,
  storedStatLabel,
  textOf,
} from "@/utils/format"
import { SKILL_CATEGORIES, activeDriveDisc4pcRuntimeInputs, isArmorerAgent, savedAnomalySourceSnapshotForAgent, useBuildStore } from "@/stores/build"
import { useAccountStore } from "@/stores/account"
import { useAppConfigStore } from "@/stores/app-config"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { useOptimizerStore } from "@/stores/optimizer"
import {
  damageSkillRowsWithGeneratedTotals,
  defaultSkillLevel,
  normalizeSkillLevel,
  skillLevelLabel,
  skillLevelValues,
} from "@core/skillMultiplierCandidates.js"
import { resolveDefaultCalculationConfig } from "@core/defaultCalculationConfig.js"
import { driveDiscUsageStateForAgent } from "@core/inventory-model.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"

const catalogStore = useCatalogStore()
const accountStore = useAccountStore()
const appConfigStore = useAppConfigStore()
const inventoryStore = useInventoryStore()
const buildStore = useBuildStore()
const optimizerStore = useOptimizerStore()
const message = useMessage()
const reservationUiEnabled = computed(() => appConfigStore.driveDiscReservationsUiEnabled)
const exclusionUiEnabled = computed(() => reservationUiEnabled.value && appConfigStore.driveDiscExclusionsUiEnabled)

type BuffPickerScope = "character" | "team" | "environment"
const showBuffPicker = ref(false)
const buffPickerScope = ref<BuffPickerScope>("team")
const buffPickerInitialTab = ref<BuffCategory | "skills" | undefined>(undefined)
const openingBuffPicker = ref(false)
const buffContextReady = ref(false)
const buffContextError = ref('')
const buffPickerResetNotice = ref("")
const teammateSources = ref<TeammateSources>()
const soloConfirmedAgents = ref<Set<string>>(new Set())
const showEmptyTeamModal = ref(false)
const showLegacyTeammateResetModal = ref(false)
const legacyTeammateResetBusy = ref(false)
const pendingTeamOpenTarget = ref<{ initialTab?: BuffCategory | "skills", teamTarget?: "slot0" | "slot1" | "wengine" | "disc4" } | null>(null)
const showLuminescenceModal = ref(false)
const showOptimizerErrorDetail = ref(false)
const restrictionHelpOpen = ref(false)
let buffSession: { context: Awaited<ReturnType<typeof readTeammateSources>>, state: string, agentId: string } | null = null
let disposed = false
let optimizationRequest = 0
function invalidateOptimization() {
  optimizationRequest++
  optimizerStore.reset()
}
watch(() => [accountStore.currentOwnerId, buildStore.agentId], invalidateOptimization, { flush: "sync" })
onBeforeUnmount(() => {
  disposed = true
  optimizationRequest++
  setChipsResizeObserver?.disconnect()
  setChipsResizeObserver = null
  // Leaving the page must settle a running task, but a completed result should
  // stay available when the user navigates back within the same session.
  if (optimizerStore.isBusy) optimizerStore.reset()
})

function currentBuffPayload() {
  return { selectedBuffIds: buildStore.activeBuffIds(catalogStore.meta), addedBuffs: buildStore.addedBuffs,
    runtimeInputs: buildStore.runtimeInputs, buffPickerState: buildStore.buffPickerState }
}

async function commitBuffDraft(payload: any, session: NonNullable<typeof buffSession>) {
  await buildStore.saveBuffState(payload, catalogStore.meta, {
    expectedBuild: session.context.build,
    expectedLegacy: session.context.legacy,
    validate: async () => {
      const current = await readTeammateSources()
      if (disposed || buildStore.agentId !== session.agentId
        || accountStore.currentOwnerId !== session.context.sources.ownerId
        || buildStore.buffSaveFingerprint() !== session.state
        || !sameTeammateValue(current.sources, session.context.sources)) {
        throw new Error('账号、配装或导入资料已变化，草稿已保留。请核对后重新打开 Buff 配置。')
      }
    },
  })
}

async function refreshAutomaticTeammates() {
  if (showBuffPicker.value || disposed) return
  const ownerId = accountStore.currentOwnerId
  const agentId = buildStore.agentId
  await nextTick()
  if (disposed || ownerId !== accountStore.currentOwnerId || agentId !== buildStore.agentId) return
  await buildStore.persist()
  const state = buildStore.buffSaveFingerprint()
  const context = await readTeammateSources()
  if (disposed || showBuffPicker.value || ownerId !== accountStore.currentOwnerId || context.sources.ownerId !== ownerId
    || agentId !== buildStore.agentId || state !== buildStore.buffSaveFingerprint()) return
  const input = currentBuffPayload()
  if (!input.buffPickerState) {
    const candidates = teammateBuffCandidates(catalogStore.meta)
    const owners = selectedTeammateOwnerIds(candidates, input.selectedBuffIds)
    // Leave the existing explicit legacy reset flow in charge of >2 owners.
    if (!owners.size || owners.size > 2) return
    input.buffPickerState = inferBuffPickerState(candidates, input.selectedBuffIds)
  }
  const result = syncEnkaTeammates(input, context.sources, catalogStore.meta, agentId, { kind: 'refresh' }, buildStore.wEngineId)
  if (!sameTeammateValue(currentBuffPayload(), result.payload)) await commitBuffDraft(result.payload, { context, state, agentId })
}
const showCalculationConfig = ref(false)
const showEnemyTargetModal = ref(false)
const showOptimizerConfig = ref(false)
const showDriveDiscAnalysis = ref(false)
const showFourPieceSetModal = ref(false)
const showTwoPieceSetModal = ref(false)
const showManualDiscPicker = ref(false)
const showSaveLoadoutModal = ref(false)
const showSchemeReservationConflict = ref(false)
const schemeReservationConflicts = ref<any[]>([])
const pendingSchemeReservation = ref<any | null>(null)
const schemeReservationBusy = ref(false)
// 套装选择弹窗打开时的草稿初始值；草稿本身由弹窗组件管理。
const fourPieceSetModalInitialIds = ref<string[]>([])
const twoPieceSetModalInitialIds = ref<string[]>([])
const activeManualDiscSlot = ref(0)
const manualDiscSetFilterIds = ref<string[]>([])
const manualDiscMainStatFilter = ref("")
const manualDiscSearch = ref("")
const loadoutNameDraft = ref("")
type SaveLoadoutDraft = {
  id: string
  ownerId: string
  mode: "manual" | "optimized"
  defaultName: string
  summaryText?: string
  agentId: string
  driveDiscIdsBySlot: Record<string, string>
  source: Record<string, unknown>
  score?: unknown
}
const saveLoadoutDraft = ref<SaveLoadoutDraft | null>(null)
const saveLoadoutBusy = ref(false)
const saveLoadoutError = ref("")
const OPTIMIZED_RESULT_LIMIT = 10
const OPTIMIZER_RESULT_SLOTS = [1, 2, 3, 4, 5, 6]
const DRIVE_DISC_DISPLAY_SLOTS = [1, 6, 2, 5, 3, 4]
const SAVE_LOADOUT_WAIT_TIMEOUT_MS = 5_000
const SAVE_LOADOUT_STORAGE_TIMEOUT_MS = 15_000

let loadSequence = 0
async function loadWorkbench(initial = false) {
  const sequence = ++loadSequence
  const ownerId = accountStore.currentOwnerId
  buffContextReady.value = false
  buffContextError.value = ''
  try {
    await catalogStore.load()
    await inventoryStore.load()
    if (disposed || sequence !== loadSequence || ownerId !== accountStore.currentOwnerId) return
    if (!catalogStore.catalog || !catalogStore.meta) throw new Error('目录加载失败，请重试。')
    buildStore.initialize(catalogStore.catalog, catalogStore.meta)
    if (initial) optimizerStore.initialize(catalogStore.catalog, catalogStore.displayAgents.find((item: any) => item.id === buildStore.agentId))
    else {
      optimizerStore.reset()
      optimizerStore.loadAgentSettings(catalogStore.displayAgents.find((item: any) => item.id === buildStore.agentId), catalogStore.catalog)
    }
    recalculate()
    restoreOptimizerResults()
    await refreshAutomaticTeammates()
    await nextTick()
    if (disposed || sequence !== loadSequence || ownerId !== accountStore.currentOwnerId) return
    await buildStore.persist()
    if (!disposed && sequence === loadSequence) buffContextReady.value = true
  } catch (error) {
    if (!disposed && sequence === loadSequence) buffContextError.value = error instanceof Error ? error.message : '队友资料加载失败，请重试。'
  }
}
onMounted(() => {
  observeSetChipsWidth()
  void loadWorkbench(true)
})
watch(() => accountStore.currentOwnerId, () => loadWorkbench())

// 优化结果只在内存里，刷新或切换角色后会丢失；这里从本地恢复该角色上次的结果。
// 恢复不到却仍停在“优化结果”时，回到“自选”并提示，避免显示一个空方案。
// 提示是否关闭与结果是否失效解耦：点 × 仅隐藏横幅，按钮仍保持「重新优化」。
const optimizedResultsExpired = ref(false)
const expiredNoticeDismissed = ref(false)
const showExpiredNotice = computed(() => optimizedResultsExpired.value && !expiredNoticeDismissed.value)
const catalogFingerprint = computed(() => catalogStore.meta
  ? driveDiscImportFingerprint(catalogStore.meta)
  : "")
function restoreOptimizerResults() {
  if (!catalogStore.catalog || !inventoryStore.store || optimizerStore.isBusy) return
  const ownerId = String(inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default")
  const restored = optimizerStore.restoreSavedResults(
    ownerId, buildStore.agentId, inventoryStore.driveDiscs, catalogFingerprint.value,
  )
  if (restored) {
    // A restored set can miss the previously selected rank after filtering.
    if (!optimizerStore.selectedResult(buildStore.selectedOptimizedRank) && optimizerStore.resultSchemes.length) {
      buildStore.selectOptimizedRank(Number(optimizerStore.resultSchemes[0].rank))
    }
  }
  if (restored || optimizerStore.resultSchemes.length) {
    optimizedResultsExpired.value = false
    expiredNoticeDismissed.value = false
    return
  }
  if (buildStore.discMode === "optimized") {
    buildStore.setDiscMode("manual")
    optimizedResultsExpired.value = true
    expiredNoticeDismissed.value = false
  }
}
watch(() => buildStore.agentId, (agentId, previousAgentId) => {
  // 加载时角色从空值初始化不算切换，不能清掉刚出现的“已失效”提示
  if (previousAgentId && previousAgentId !== agentId) {
    optimizedResultsExpired.value = false
    expiredNoticeDismissed.value = false
  }
  void nextTick(restoreOptimizerResults)
})
const restoredResultsTimeText = computed(() => {
  const savedAt = optimizerStore.restoredResultsSavedAt
  const date = savedAt ? new Date(savedAt) : null
  if (!date || Number.isNaN(date.getTime())) return ""
  return new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).format(date)
})
const restoredResultsNoteText = computed(() => {
  const time = restoredResultsTimeText.value
  if (!time) return ""
  return optimizerResultsAreStale.value || optimizerInventoryStale.value
    ? `正在查看 ${time} 的上次优化结果，配置或库存已变化，请重新优化。`
    : `正在查看 ${time} 的上次优化结果，可直接使用，也可重新优化。`
})

const selectedAgent = computed(() => catalogStore.displayAgents.find((item: any) => item.id === buildStore.agentId))
const importedAgentIds = computed(() => {
  const store = inventoryStore.store
  const ownerId = String(accountStore.currentOwnerId || store?.currentOwnerId || "default")
  if (!store) return []
  const enkaHistory = enkaImportHistoryForOwner(store, ownerId)
  const snapshotHistory = accountSnapshotImportHistoryForOwner(store, ownerId)
  const merged = mergeTeammateImportHistories(enkaHistory?.byAgent ?? {}, snapshotHistory?.byAgent ?? {})
  return Object.keys(merged)
})
const selectedWEngine = computed(() => catalogStore.displayWEngines.find((item: any) => item.id === buildStore.wEngineId))
const selectedSkillCatalog = computed(() => catalogStore.displayAgentSkills.find((item: any) => item.id === buildStore.agentId || item.agentId === buildStore.agentId))
const activeLuminescenceEvent = computed(() => (buildStore.damageConfig.events ?? [])
  .find((event: any) => isLuminescenceSettlement(event)) ?? null)
const resolvedLuminescenceParams = computed(() => activeLuminescenceEvent.value
  ? resolveLuminescenceParameters(activeLuminescenceEvent.value)
  : null)
const luminescenceParametersValid = computed(() => resolvedLuminescenceParams.value
  ? resolvedLuminescenceParams.value.valid
  : true)
const luminescenceSummaryText = computed(() => {
  const params = resolvedLuminescenceParams.value
  if (!params) return ""
  if (!params.valid) return "参数未完善，点击填写"
  const atk = formatNumber(params.teammateAttack ?? 0, 0)
  const share = formatNumber(params.luminescenceDamageSharePct ?? 0, 1)
  return `队友攻 ${atk} · 耀变占比 ${share}%`
})
const canTriggerOptimization = computed(() => Boolean(
  buildStore.agentId
  && buildStore.wEngineId
  && optimizerStore.fourPieceSetIds.length,
))
const optimizerBlockedReason = computed(() => {
  if (!buildStore.agentId) return "请先选择角色"
  if (!buildStore.wEngineId) return "请先选择音擎"
  if (!optimizerStore.fourPieceSetIds.length) return "请至少选择一套限定 4 件套后开始优化"
  return ""
})
const optimizerNeedsRerun = computed(() => Boolean(
  optimizedResultsExpired.value
  || optimizerResultsAreStale.value
  || optimizerInventoryStale.value
  || optimizerStore.error,
))
const optimizerPrimaryActionLabel = computed(() => optimizerNeedsRerun.value ? "重新优化" : "开始优化")
const canRunOptimization = computed(() => canTriggerOptimization.value && luminescenceParametersValid.value)
const selectedOptimizedScheme = computed(() => optimizerStore.selectedResult(buildStore.selectedOptimizedRank))
const currentAgentLoadouts = computed(() => inventoryStore.loadoutsForAgent(buildStore.agentId))
const selectedLoadout = computed(() => currentAgentLoadouts.value
  .find((item: any) => item.id === buildStore.selectedLoadoutId))
const loadoutOptions = computed(() => [
  { label: "选择套装预设", value: "" },
  ...currentAgentLoadouts.value.map((item: any) => ({ label: item.name || item.id, value: item.id })),
])
const hasMismatchedLoadoutSelection = computed(() => buildStore.discMode === "loadout"
  && Boolean(buildStore.selectedLoadoutId)
  && !selectedLoadout.value)
const selectedDriveDiscs = computed(() => inventoryStore.calculatorDriveDiscs({
  mode: buildStore.discMode,
  idsBySlot: buildStore.manualDriveDiscIdsBySlot,
  loadoutId: selectedLoadout.value?.id ?? "",
  agentId: buildStore.agentId,
  optimizedDriveDiscs: selectedOptimizedScheme.value?.driveDiscs ?? [],
}))
const selectedDriveDiscRuntimeInputs = computed(() => {
  if (!catalogStore.catalog) {
    return {}
  }
  return activeDriveDisc4pcRuntimeInputs(catalogStore.catalog, selectedDriveDiscs.value, optimizerStore.settings)
})
const selectedBuildOptions = computed(() => ({
  runtimeInputs: selectedDriveDiscRuntimeInputs.value,
}))
const driveDiscAnalysisInput = computed(() => {
  if (!catalogStore.catalog || !catalogStore.meta || !buildStore.agentId || !buildStore.wEngineId) {
    return null
  }
  try {
    return buildStore.buildInput(catalogStore.catalog, catalogStore.meta, selectedDriveDiscs.value, selectedBuildOptions.value)
  } catch {
    return null
  }
})
const coreSkillOptions = computed(() => {
  const levels = selectedAgent.value?.coreSkill?.levels ?? []
  return [
    { label: "无核心技", value: "none" },
    ...levels.map((level: any) => {
      const value = String(level.level)
      const label = String(level.label?.zhCN ?? level.label?.en ?? value)
      return {
        label: label && label !== value ? `${value} - ${label}` : value,
        value: level.level,
      }
    }),
  ]
})
const cinemaLevelOptions = Array.from({ length: 7 }, (_, level) => ({ label: `${level} 影`, value: level }))
const potentialLevelOptions = computed(() => {
  const maxLevel = Math.max(0, Math.trunc(Number(selectedAgent.value?.potentialVision?.maxLevel ?? 0)))
  return Array.from({ length: maxLevel + 1 }, (_, level) => ({
    label: level === 0 ? "P0 · 关闭 / 未激发" : `P${level}`,
    value: level,
  }))
})
const modificationOptions = computed(() => {
  const min = Number(selectedWEngine.value?.modification?.minLevel ?? 1)
  const max = Number(selectedWEngine.value?.modification?.maxLevel ?? 5)
  return Array.from({ length: Math.max(1, max - min + 1) }, (_, index) => {
    const value = min + index
    return { label: `${value} 精`, value }
  })
})
const optimizerSetChoices = computed(() => [...catalogStore.displayDriveDiscSets].sort((left: any, right: any) => labelOf(left).localeCompare(labelOf(right), "zh-CN")))
const selectedOptimizerSets = computed(() => optimizerStore.fourPieceSetIds
  .map(id => catalogStore.displayDriveDiscSets.find((set: any) => set.id === id))
  .filter(Boolean))
const fourPieceChipsEl = ref<HTMLElement | null>(null)
const twoPieceChipsEl = ref<HTMLElement | null>(null)
const fourPieceChipsWidth = ref(234)
const twoPieceChipsWidth = ref(197)
let setChipsResizeObserver: ResizeObserver | null = null

function measureSetChipsWidth() {
  if (fourPieceChipsEl.value && fourPieceChipsEl.value.clientWidth > 0) {
    fourPieceChipsWidth.value = fourPieceChipsEl.value.clientWidth
  }
  if (twoPieceChipsEl.value && twoPieceChipsEl.value.clientWidth > 0) {
    twoPieceChipsWidth.value = twoPieceChipsEl.value.clientWidth
  }
}

function observeSetChipsWidth() {
  measureSetChipsWidth()
  if (typeof ResizeObserver === "undefined") return
  setChipsResizeObserver?.disconnect()
  setChipsResizeObserver = new ResizeObserver(() => measureSetChipsWidth())
  if (fourPieceChipsEl.value) setChipsResizeObserver.observe(fourPieceChipsEl.value)
  if (twoPieceChipsEl.value) setChipsResizeObserver.observe(twoPieceChipsEl.value)
}

const fourPieceVisibleLimit = computed(() => countVisibleSetChips(
  selectedOptimizerSets.value.map(labelOf),
  fourPieceChipsWidth.value,
  { removable: false, maxVisible: 4 },
))
const visibleFourPieceSets = computed(() => selectedOptimizerSets.value.slice(0, fourPieceVisibleLimit.value))
const hiddenFourPieceSets = computed(() => selectedOptimizerSets.value.slice(fourPieceVisibleLimit.value))
const selectedOptimizedFourPieceSet = computed(() => catalogStore.displayDriveDiscSets
  .find((set: any) => set.id === selectedOptimizedScheme.value?.fourPieceSetId))
const optimizedResultSetIsUserPinned = computed(() => {
  const id = selectedOptimizedScheme.value?.fourPieceSetId
  return !!id && optimizerStore.fourPieceSetIds.includes(id)
})
const selectedTwoPieceSets = computed(() => optimizerStore.twoPieceSetIds
  .map(id => catalogStore.displayDriveDiscSets.find((set: any) => set.id === id))
  .filter(Boolean))
const twoPieceVisibleLimit = computed(() => countVisibleSetChips(
  selectedTwoPieceSets.value.map(labelOf),
  twoPieceChipsWidth.value,
  { removable: true, maxVisible: 3 },
))
const visibleTwoPieceSets = computed(() => selectedTwoPieceSets.value.slice(0, twoPieceVisibleLimit.value))
const hiddenTwoPieceSets = computed(() => selectedTwoPieceSets.value.slice(twoPieceVisibleLimit.value))
const optimizerAlgorithmOptions = [
  { label: "精确搜索（超界剪枝）", value: "exact-super-bound" },
  { label: "启发式潜力", value: "heuristic-potential" },
  { label: "旧版精确", value: "exact-legacy" },
]
const driveDiscModeOptions = [
  { label: "自选", value: "manual" },
  { label: "已有套装", value: "loadout" },
  { label: "优化结果", value: "optimized" },
]
const minimumStats = computed(() => isArmorerAgent(selectedAgent.value)
  ? [
      { key: "def", label: "防御力" },
      { key: "critRate", label: "暴击率%" },
      { key: "critDmg", label: "暴击伤害%" },
      { key: "lacerationDmg", label: "锐暴伤害%" },
    ]
  : [
      { key: "atk", label: "攻击力" },
      { key: "anomalyProficiency", label: "异常精通" },
      { key: "critRate", label: "暴击率%" },
      { key: "critDmg", label: "暴击伤害%" },
    ])
const mainStatOptionsBySlot = computed(() => {
  const pools = catalogStore.meta?.statRules?.driveDisc?.mainStatPools ?? {}
  const fallback = ["critRate", "critDmg", "atkPct", "hpPct", "defPct", "anomalyProficiency", "anomalyMastery", "energyRegen"]
  return Object.fromEntries([4, 5, 6].map(slot => {
    const pool = pools[String(slot)] ?? fallback
    return [String(slot), pool.map((stat: string) => ({ label: statLabel(stat, catalogStore.meta), value: stat }))]
  }))
})
const topOptimizedResultSchemes = computed(() => optimizerStore.resultSchemes.slice(0, OPTIMIZED_RESULT_LIMIT))
const isLuminescenceScore = computed(() => ["luminescenceTeamScore", "luminescenceScore"]
  .includes(String(buildStore.result?.damage?.objectiveKind ?? "")))
const currentLuminescenceDamageMultiplier = computed(() => {
  const event = (buildStore.result?.damage?.events ?? [])
    .find((item: any) => item?.settlementType === "luminescence")
  if (!event) return undefined
  const value = Number(event?.luminescence?.luminescenceDamageMultiplier)
  return Number.isFinite(value) && value >= 0 ? value : undefined
})
const currentTeamAnomalyDamageMultiplier = computed(() => {
  const event = (buildStore.result?.damage?.events ?? [])
    .find((item: any) => item?.settlementType === "luminescence")
  if (!event) return undefined
  const value = Number(event?.luminescence?.teamAnomalyDamageMultiplier)
  return Number.isFinite(value) && value >= 0 ? value : undefined
})

const currentScoreSuffix = computed(() => isLuminescenceScore.value
  ? String(buildStore.result?.damage?.scoreSuffix ?? "× k")
  : "")

const selectedDriveDiscRows = computed<Array<{ slot: number, disc: any | null }>>(() => {
  const inventoryById = new Map<string, any>(
    inventoryStore.driveDiscs.map((disc: any) => [String(disc.id), disc] as [string, any]),
  )
  const bySlot = new Map<number, any>(
    selectedDriveDiscs.value.map((disc: any) => {
      const inventoryDisc = inventoryById.get(String(disc.id))
      const displayDisc = inventoryDisc
        ? {
            ...disc,
            reservedForAgentId: inventoryDisc.reservedForAgentId ?? null,
            excludedForAgentIds: inventoryDisc.excludedForAgentIds ?? [],
          }
        : disc
      return [Number(disc.partition), displayDisc] as [number, any]
    }),
  )
  return DRIVE_DISC_DISPLAY_SLOTS.map(slot => ({
    slot,
    disc: bySlot.get(slot) ?? null,
  }))
})
const selectedSchemeInventoryDiscs = computed(() => {
  const inventoryById = new Map<string, any>(inventoryStore.driveDiscs.map((disc: any) => [String(disc.id), disc]))
  return selectedDriveDiscRows.value.map(row => {
    const disc = inventoryById.get(String(row.disc?.id ?? ""))
    return disc && Number(disc.partition) === row.slot ? disc : null
  })
})
const selectedSchemeCanBeLocked = computed(() => !optimizerStore.resultsAreProvisional
  && buildStore.discMode === "optimized"
  && Boolean(buildStore.agentId)
  && accountStore.currentOwnerId === inventoryStore.store?.currentOwnerId
  && selectedSchemeInventoryDiscs.value.every(disc => Boolean(disc?.id))
  && new Set(selectedSchemeInventoryDiscs.value.map(disc => disc?.id)).size === 6)
const selectedSchemeIsLocked = computed(() => selectedSchemeCanBeLocked.value
  && selectedSchemeInventoryDiscs.value.every(disc => disc.reservedForAgentId === buildStore.agentId))
const calculationModeLabel = computed(() => {
  if (buildStore.damageConfig.mode !== "adminDefault") {
    return damageModeLabel(buildStore.damageConfig.mode)
  }
  const config = resolveDefaultCalculationConfig(
    selectedAgent.value?.defaultCalculationConfig,
    buildStore.cinemaLevel,
    buildStore.potentialLevel,
  )
  if (!config) {
    return "默认方案"
  }
  const name = labelOf(config).trim()
  if (!name || name === "-") {
    return "默认方案"
  }
  return /^默认方案[（(·\s]/u.test(name) ? name : `默认方案 · ${name}`
})
const activeManualDiscSlotDiscs = computed(() => inventoryStore.discOptionsForSlot(activeManualDiscSlot.value))
const manualDiscPickerTitle = computed(() => activeManualDiscSlot.value ? `选择 ${activeManualDiscSlot.value} 号位驱动盘` : "选择驱动盘")
const manualDiscSetFilterOptions = computed(() => {
  const sets = new Map<string, { label: string, value: string, set: any, searchText: string }>()
  for (const disc of inventoryStore.driveDiscs) {
    const set = driveDiscSetForDisc(disc)
    const id = String(set?.id || disc?.setId || "")
    if (id) {
      const label = driveDiscSetName(disc)
      sets.set(id, {
        label,
        value: id,
        set,
        searchText: `${label} ${id}`,
      })
    }
  }
  return [...sets.values()]
    .sort((left, right) => left.label.localeCompare(right.label, "zh-CN"))
})
watch(manualDiscSetFilterOptions, options => {
  const availableSetIds = new Set(options.map(option => option.value))
  const validSetIds = manualDiscSetFilterIds.value.filter(id => availableSetIds.has(id))
  if (validSetIds.length !== manualDiscSetFilterIds.value.length) {
    manualDiscSetFilterIds.value = validSetIds
  }
})
const manualDiscMainStatFilterOptions = computed(() => {
  const stats = Array.from(new Set<string>(activeManualDiscSlotDiscs.value
    .map((disc: any) => String(disc.mainStat?.stat ?? ""))
    .filter(Boolean)))
    .sort((left: string, right: string) => statLabel(left, catalogStore.meta).localeCompare(statLabel(right, catalogStore.meta), "zh-CN"))
  return [
    { label: "全部主词条", value: "" },
    ...stats.map((stat: string) => ({ label: statLabel(stat, catalogStore.meta), value: stat })),
  ]
})
// 默认选盘弹窗（关闭使用限制界面时）与公共选盘弹窗保持同一套排序语义：
// 默认按当前角色重要副词条的有效条数排序，可切换为按套装；无重要副词条时按套装。
const manualDiscSortMode = ref<"effective" | "set">("effective")
const manualDiscImportantSubStats = computed(() => importantSubStatsForAgent(
  buildStore.agentId, catalogStore.meta, catalogStore.displayAgents,
))
const manualDiscImportantSubStatSet = computed(() => new Set(manualDiscImportantSubStats.value))
const manualDiscCanSortByEffective = computed(() => manualDiscImportantSubStats.value.length > 0)
const manualDiscHasActiveFilters = computed(() => Boolean(
  manualDiscSetFilterIds.value.length || manualDiscMainStatFilter.value || manualDiscSearch.value.trim(),
))
function manualDiscMainStatLabel(disc: any) {
  const stat = disc?.mainStat
  if (!stat?.stat) return "-"
  return storedStatLabel(stat.stat, stat.mode, catalogStore.meta)
}
function manualDiscMainStatValue(disc: any) {
  const stat = disc?.mainStat
  if (!stat?.stat) return ""
  return formatStoredStatValue(stat.stat, stat.value, stat.mode)
}
function manualDiscSubStatRows(disc: any) {
  return (disc?.subStats ?? []).map((stat: any) => ({
    stat: String(stat.stat ?? ""),
    label: statLabel(stat.stat, catalogStore.meta),
    rolls: driveDiscAdditionalRollText(stat.stat, stat.value, catalogStore.meta, disc?.rarity),
    value: formatStoredStatValue(stat.stat, stat.value, stat.mode),
    important: manualDiscImportantSubStatSet.value.has(String(stat.stat ?? "")),
  }))
}
const manualDiscSlotDiscs = computed(() => inventoryStore.driveDiscs
  .filter((disc: any) => Number(disc.partition) === Number(activeManualDiscSlot.value)))
const manualDiscEffectiveRollsById = computed(() => driveDiscEffectiveRollsById(
  manualDiscSlotDiscs.value, manualDiscImportantSubStats.value, catalogStore.meta,
))
function manualDiscEffectiveRolls(disc: any) {
  return manualDiscEffectiveRollsById.value.get(String(disc?.id ?? "")) ?? 0
}
const filteredManualDiscOptions = computed(() => {
  const slot = Number(activeManualDiscSlot.value)
  const setIds = manualDiscSetFilterIds.value
  const mainStat = manualDiscMainStatFilter.value
  const search = manualDiscSearch.value.trim().toLowerCase()
  const selectedId = buildStore.manualDriveDiscIdsBySlot[String(slot)] ?? ""
  return inventoryStore.driveDiscs
    .filter((disc: any) => {
      const set = driveDiscSetForDisc(disc)
      const discSetId = String(set?.id || disc?.setId || "")
      const haystack = [
        disc.id,
        disc.setId,
        disc.setName,
        driveDiscSetName(disc),
        disc.source?.sequence,
        storedStatLabel(disc.mainStat?.stat, disc.mainStat?.mode, catalogStore.meta),
        disc.mainStat?.label,
        ...(disc.subStats ?? []).flatMap((stat: any) => [
          storedStatLabel(stat.stat, stat.mode, catalogStore.meta),
          stat.label,
        ]),
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
      return Number(disc.partition) === slot
        && (!setIds.length || setIds.includes(discSetId))
        && (!mainStat || disc.mainStat?.stat === mainStat)
        && (!search || haystack.includes(search))
    })
    .sort((left: any, right: any) => {
      const leftSelected = left.id === selectedId ? 0 : 1
      const rightSelected = right.id === selectedId ? 0 : 1
      const byEffective = manualDiscSortMode.value === "effective" && manualDiscCanSortByEffective.value
        ? manualDiscEffectiveRolls(right) - manualDiscEffectiveRolls(left)
        : 0
      return leftSelected - rightSelected
        || byEffective
        || driveDiscSetName(left).localeCompare(driveDiscSetName(right), "zh-CN")
        || Number(left.source?.sequence ?? 999999) - Number(right.source?.sequence ?? 999999)
    })
})
const { page: manualDiscPage, pageSize: manualDiscPageSize, pagedItems: pagedManualDiscOptions } = useDriveDiscPagination(filteredManualDiscOptions, 20)
const saveLoadoutIdsBySlot = computed(() => saveLoadoutDraft.value?.driveDiscIdsBySlot ?? {})
const saveLoadoutDiscCount = computed(() => Object.keys(saveLoadoutIdsBySlot.value).length)
const saveLoadoutMissingSlots = computed(() => OPTIMIZER_RESULT_SLOTS.filter(slot => !saveLoadoutIdsBySlot.value[String(slot)]))
const saveLoadoutTitle = computed(() => saveLoadoutDraft.value?.mode === "optimized" ? "保存优化结果" : "保存自选套装")
const saveLoadoutSummaryText = computed(() => saveLoadoutDraft.value?.summaryText ?? "")
const canSaveCurrentScheme = computed(() => {
  if (buildStore.discMode === "manual") {
    return selectedDriveDiscs.value.length > 0
  }
  if (buildStore.discMode === "optimized") {
    return !optimizerStore.resultsAreProvisional && Boolean(selectedOptimizedScheme.value?.driveDiscs?.length)
  }
  return false
})
const activeMainStatLimitCount = computed(() => Object.values(optimizerStore.mainStatLimits ?? {})
  .reduce((total: number, values: any) => total + (Array.isArray(values) ? values.length : 0), 0))
const activeMinimumCount = computed(() => Object.values(optimizerStore.minimums ?? {})
  .filter(value => value !== null && value !== undefined).length)
const optimizerConstraintChips = computed(() => [
  optimizerStore.algorithm === "heuristic-potential"
    ? { key: "algorithm", label: "启发式搜索", type: "warning" as const }
    : null,
  optimizerStore.fourPieceBuffMode === "manual"
    ? { key: "four-piece-buff", label: "4件套 Buff：手动", type: "info" as const }
    : null,
  activeMainStatLimitCount.value
    ? { key: "main-stats", label: `主词条限制 ${activeMainStatLimitCount.value} 项`, type: "default" as const }
    : null,
  activeMinimumCount.value
    ? { key: "minimums", label: `属性下限 ${activeMinimumCount.value} 项`, type: "default" as const }
    : null,
].filter(Boolean))
watch(topOptimizedResultSchemes, schemes => {
  const values = schemes.map(scheme => Number(scheme.rank))
  if (!values.length) {
    // Result-list housekeeping must not switch the user's loadout source or
    // persist the previous character while this view is initializing.
    buildStore.selectedOptimizedRank = 0
    return
  }
  if (!values.includes(Number(buildStore.selectedOptimizedRank))) {
    buildStore.selectedOptimizedRank = values[0]!
  }
}, { immediate: true })
const skillLevelControls = computed(() => SKILL_CATEGORIES.map(categoryId => {
  const category = selectedSkillCatalog.value?.categories?.find((item: any) => item.id === categoryId)
  if (!category) {
    return {
      id: categoryId,
      label: skillCategoryLabel(categoryId),
      value: Number(buildStore.skillLevels[categoryId] ?? 12),
      options: Array.from({ length: 16 }, (_, index) => ({ label: `LV${index + 1}`, value: index + 1 })),
      summary: "暂无倍率目录，按等级保存",
    }
  }
  const firstMove = (category.moves ?? []).find((move: any) => damageSkillRowsWithGeneratedTotals(category, move).length)
  const firstRow = firstMove ? damageSkillRowsWithGeneratedTotals(category, firstMove)[0] : null
  if (!firstMove || !firstRow) {
    return {
      id: categoryId,
      label: skillCategoryLabel(categoryId, category),
      value: Number(buildStore.skillLevels[categoryId] ?? 12),
      options: Array.from({ length: 16 }, (_, index) => ({ label: `LV${index + 1}`, value: index + 1 })),
      summary: "暂无可选伤害倍率，按等级保存",
    }
  }
  const value = normalizeSkillLevel(category, firstMove, firstRow, buildStore.skillLevels[categoryId] ?? defaultSkillLevel(category, firstMove, firstRow))
  return {
    id: categoryId,
    label: skillCategoryLabel(categoryId, category),
    value,
    options: skillLevelValues(category, firstMove, firstRow).map((level: any) => ({
      label: skillLevelLabel(category, level),
      value: level,
    })),
    summary: `${labelOf(firstMove)} · ${labelOf(firstRow)} · ${skillLevelLabel(category, value)}`,
  }
}))
const skillLevelsSummaryText = computed(() => skillLevelControls.value
  .map(control => String(control.value))
  .join("/"))
const agentEyebrowMeta = computed(() => selectedAgent.value ? entityMetaText(selectedAgent.value) : "")
// 事件摘要拆成“名称 + 次数”两列显示；标题文字末尾的“×N”就是次数。
const damageEventSummary = computed(() => (buildStore.damageConfig.events ?? []).map((event: any) => {
  const label = damageEventSummaryTitle(event, catalogStore.meta, selectedSkillCatalog.value)
  const match = /^(.*?)\s*×\s*([\d.]+)$/.exec(label)
  return {
    id: event.id,
    label,
    name: match ? match[1] : label,
    count: match ? match[2] : "",
  }
}))
const damageEventTooltipText = computed(() => damageEventSummary.value
  .map((event: { label: string }) => event.label)
  .join(" / "))
const currentDamageModePill = computed(() => {
  if (isLuminescenceScore.value) return "队伍异常评分"
  const critMode = selectedDamageEvent.value?.critMode
  if (critMode === "crit") return "暴击"
  if (critMode === "nonCrit") return "非暴击"
  return "期望"
})
const selectedDamageEvent = computed(() => {
  const events = buildStore.damageConfig.events ?? []
  return events.find((event: any) => event.id === buildStore.damageConfig.selectedEventId) ?? events[0]
})
const currentDamageElement = computed(() => selectedDamageEvent.value?.damageElement ?? selectedAgent.value?.damageElement ?? selectedAgent.value?.attribute ?? "physical")
const fourPieceRuntimeBuffs = computed(() => {
  const buffs: any[] = []
  for (const set of selectedOptimizerSets.value) {
    const fourPiece = set?.fourPiece
    const selfBuff = fourPiece?.selfBuff ?? (Array.isArray(fourPiece?.effects) ? fourPiece : null)
    if (selfBuff?.effects?.length) {
      buffs.push({
        ...selfBuff,
        id: `driveDisc4pc:${set.id}.self`,
        name: { zhCN: `${labelOf(set)} 4 件套自身` },
        description: fourPiece.effectText,
        sourceCategory: "driveDisc",
      })
    }
    if (fourPiece?.teamBuff?.effects?.length) {
      buffs.push({
        ...fourPiece.teamBuff,
        id: `driveDisc4pc:${set.id}.team`,
        name: { zhCN: `${labelOf(set)} 4 件套团队` },
        description: fourPiece.effectText,
        sourceCategory: "driveDisc",
      })
    }
  }
  return buffs
})
const activeBuffIdsForPanel = computed(() => buildStore.activeBuffIds(catalogStore.meta, catalogStore.catalog, selectedDriveDiscs.value))
const activeBuffIdSet = computed(() => new Set(activeBuffIdsForPanel.value))
const combatBuffGroupsForWorkbench = computed(() => buildCombatBuffGroups({
  meta: catalogStore.meta,
  catalogBuffs: catalogStore.combatBuffs,
  driveDiscSets: catalogStore.displayDriveDiscSets,
  agentId: buildStore.agentId,
  coreSkillLevel: String(buildStore.coreSkillLevel),
  cinemaLevel: buildStore.cinemaLevel,
  potentialLevel: buildStore.potentialLevel,
  wEngineId: buildStore.wEngineId,
  wEngineModificationLevel: buildStore.wEngineModificationLevel,
  addedBuffs: buildStore.addedBuffs,
}))
function countActiveBuffsInCategory(category: BuffCategory): number {
  const active = activeBuffIdSet.value
  return (combatBuffGroupsForWorkbench.value[category] ?? []).filter((buff: any) => active.has(buff.id)).length
}
const selfBuffCount = computed(() => countActiveBuffsInCategory("self"))
const selfWEngineBuffCount = computed(() => countActiveBuffsInCategory("selfWEngine"))
const characterBuffCount = computed(() => selfBuffCount.value + selfWEngineBuffCount.value)
const teammateBuffCount = computed(() => countActiveBuffsInCategory("teammate"))
const teammateWEngineBuffCount = computed(() => countActiveBuffsInCategory("teammateWEngine"))
const teammateDriveDiscBuffCount = computed(() => countActiveBuffsInCategory("teammateDriveDisc"))
const teamTotalBuffCount = computed(() => teammateBuffCount.value + teammateWEngineBuffCount.value + teammateDriveDiscBuffCount.value)
const fieldBuffCount = computed(() => countActiveBuffsInCategory("field"))
const bossBuffCount = computed(() => countActiveBuffsInCategory("boss"))
const customAddedBuffCount = computed(() => buildStore.addedBuffs
  .filter((buff: any) => buff?.sourceKind === "custom" && activeBuffIdSet.value.has(buff.id)).length)
const envTotalBuffCount = computed(() => fieldBuffCount.value + bossBuffCount.value + customAddedBuffCount.value)
const activeFieldBuff = computed(() => {
  const active = activeBuffIdSet.value
  return (combatBuffGroupsForWorkbench.value.field ?? []).find((buff: any) => active.has(buff.id)) ?? null
})
const activeBossBuff = computed(() => buildStore.activeBossBuff(catalogStore.meta))
const envCategoryPills = computed(() => [
  {
    key: "field" as const,
    label: "场地",
    active: Boolean(activeFieldBuff.value),
    text: activeFieldBuff.value ? labelOf(activeFieldBuff.value) : "未选",
  },
  {
    key: "boss" as const,
    label: "Boss",
    active: Boolean(activeBossBuff.value),
    text: activeBossBuff.value ? (textOf(activeBossBuff.value.bossName) || labelOf(activeBossBuff.value)) : "未选",
  },
  {
    key: "custom" as const,
    label: "自定义",
    active: customAddedBuffCount.value > 0,
    text: customAddedBuffCount.value > 0 ? `${customAddedBuffCount.value} 项` : "0",
  },
])
const envSummaryText = computed(() => {
  const parts: string[] = []
  if (fieldBuffCount.value) parts.push(`场地 ${fieldBuffCount.value}`)
  if (bossBuffCount.value) parts.push(`Boss ${bossBuffCount.value}`)
  if (customAddedBuffCount.value) parts.push(`自定义 ${customAddedBuffCount.value}`)
  return parts.length ? parts.join(" · ") : "未启用场地、Boss 或自定义增益"
})

const buffPickerModalTitle = computed(() => {
  if (buffPickerScope.value === "character") {
    return `角色与装备配置（${selectedAgent.value ? labelOf(selectedAgent.value) : "当前角色"}）`
  }
  if (buffPickerScope.value === "environment") {
    return "配置环境与其他 Buff"
  }
  return "配置队伍与装备增益"
})
const buffPickerAllowedCategories = computed<BuffCategory[]>(() => {
  if (buffPickerScope.value === "character") return ["self", "selfWEngine"]
  if (buffPickerScope.value === "environment") return ["field", "boss", "custom"]
  return ["teammate", "teammateWEngine", "teammateDriveDisc"]
})
const buffPickerIncludeSkillsTab = computed(() => buffPickerScope.value === "character")
const buffPickerInitialTeamTarget = ref<"slot0" | "slot1" | "wengine" | "disc4">("slot0")
const characterModalSummary = computed(() => {
  if (!selectedAgent.value) return null
  return {
    name: labelOf(selectedAgent.value),
    meta: agentEyebrowMeta.value,
    src: thumbnailForAgent(selectedAgent.value),
    level: Number(buildStore.agentLevel ?? 60),
    cinema: Number(buildStore.cinemaLevel ?? 0),
    potential: potentialLevelOptions.value.length > 1 ? Number(buildStore.potentialLevel ?? 0) : null,
    core: String(buildStore.coreSkillLevel ?? "F"),
    wEngineName: selectedWEngine.value ? labelOf(selectedWEngine.value) : "",
    wEngineLevel: Number(buildStore.wEngineLevel ?? 60),
    refine: Number(buildStore.wEngineModificationLevel ?? 1),
  }
})

type ResolvedTeammateSlotItem = {
  index: 0 | 1
  slot: TeammateSlot | null
  id: string
  name: string
  src: string
  meta: string
}

const resolvedTeammateSlots = computed<ResolvedTeammateSlotItem[]>(() => {
  const candidates = teammateBuffCandidates(catalogStore.meta)
  const normalized = normalizeBuffPickerState(buildStore.buffPickerState)
  const rawSlots = normalized
    ? normalized.teammateSlots
    : inferBuffPickerState(candidates, activeBuffIdsForPanel.value).teammateSlots
  const agents = catalogStore.meta?.agents ?? []
  const active = activeBuffIdSet.value
  return ([0, 1] as const).map(index => {
    const slot = rawSlots[index] ?? null
    if (!slot?.teammateId) {
      return { index, slot: null, id: "", name: "", src: "", meta: "" }
    }
    const id = slot.teammateId
    const agent = agents.find((item: any) => item.id === id)
    const sampleBuff = candidates.find((buff: any) => String(buff?.ownerId ?? buff?.teammateId ?? "") === id)
    const ownerActiveCount = candidates.filter((buff: any) =>
      String(buff?.ownerId ?? buff?.teammateId ?? "") === id && active.has(buff.id)).length
    const name = agent
      ? labelOf(agent)
      : (sampleBuff?.ownerName ? labelOf({ name: sampleBuff.ownerName }) : id)
    const src = agent
      ? thumbnailForAgent(agent)
      : (sampleBuff ? thumbnailForBuff(sampleBuff) : "")
    const meta = ownerActiveCount > 0
      ? `${slot.cinemaLevel} 影 · ${ownerActiveCount} 项`
      : `${slot.cinemaLevel} 影`
    return { index, slot, id, name, src, meta }
  })
})

const hasAnyTeammateConfig = computed(() =>
  resolvedTeammateSlots.value.some(item => Boolean(item.slot))
  || teamTotalBuffCount.value > 0,
)

const currentSoloConfirmKey = computed(() =>
  `${accountStore.currentOwnerId || "default"}:${buildStore.agentId || "none"}`,
)

watch(hasAnyTeammateConfig, hasTeam => {
  if (!hasTeam) return
  if (soloConfirmedAgents.value.has(currentSoloConfirmKey.value)) {
    const next = new Set(soloConfirmedAgents.value)
    next.delete(currentSoloConfirmKey.value)
    soloConfirmedAgents.value = next
  }
})

const equippedSetSummary = computed(() => {
  const counts = new Map<string, { name: string, count: number }>()
  for (const disc of selectedDriveDiscs.value) {
    const set = driveDiscSetForDisc(disc)
    const id = String(set?.id || disc?.setId || "")
    if (!id) continue
    const name = driveDiscSetName(disc)
    const existing = counts.get(id)
    if (existing) existing.count += 1
    else counts.set(id, { name, count: 1 })
  }
  const activeParts = [...counts.values()]
    .filter(item => item.count >= 2)
    .sort((left, right) => right.count - left.count)
    .map(item => `${item.name} ${item.count >= 4 ? "4" : "2"}`)
  if (activeParts.length) {
    return { text: activeParts.join(" + "), hasActiveSets: true }
  }
  return {
    text: selectedDriveDiscs.value.length ? "未凑齐套装效果" : "点击下方槽位选择驱动盘",
    hasActiveSets: false,
  }
})
const equippedSetCompositionText = computed(() => equippedSetSummary.value.text)
const hasActiveEquippedSetEffects = computed(() => equippedSetSummary.value.hasActiveSets)
const emberSettlementEventCount = computed(() => (buildStore.result?.damage?.events ?? [])
  .filter((event: any) => event?.kind === "emberSettlement").length)

const resistanceElementLabels: Record<string, string> = {
  physical: "物理",
  fire: "火",
  ice: "冰",
  electric: "电",
  ether: "以太",
  wind: "风",
}

const effectiveTargetConfig = computed(() => buildStore.effectiveTargetConfig(catalogStore.meta))

const activeLinkedBoss = computed(() => {
  const boss = activeBossBuff.value
  if (!boss?.target || typeof boss.target !== "object") return null
  const eff = effectiveTargetConfig.value
  const appearance = Array.isArray(boss.appearances) ? boss.appearances[0] : null
  const modeLabel = appearance?.modeId === "critical_assault"
    ? "危局强袭战"
    : appearance?.modeId === "defense_v5"
      ? "式舆防卫战"
      : ""
  const period = appearance
    ? `${modeLabel ? `${modeLabel} · ` : ""}${appearance.gameVersion ?? "?"}版本第${appearance.phaseNo ?? "?"}期`
    : ""
  return {
    id: String(boss.id),
    name: textOf(boss.bossName) || labelOf(boss),
    period,
    icon: thumbnailForBuff(boss),
    defense: Number(eff?.defense ?? boss.target.defense ?? 952.8),
    resistanceByElement: eff?.resistanceByElement ?? {},
  }
})

const bossCompactSummary = computed(() => {
  const linked = activeLinkedBoss.value
  const target = effectiveTargetConfig.value ?? {}
  const presets = catalogStore.meta?.damageTargetPresets ?? []
  const preset = !linked ? presets.find((item: any) => item.id === target.presetId) : null
  const presetName = linked ? linked.name : (preset ? labelOf(preset) : "自定义 Boss")
  const rawDefense = linked
    ? linked.defense
    : (preset && Number.isFinite(Number(preset.defense)) ? Number(preset.defense) : Number(target.defense ?? 952.8))
  const defense = Math.round(rawDefense * 10) / 10
  const stunRatio = Number(target.stunMultiplierPercent ?? 150)
  const element = String(currentDamageElement.value ?? "")
  const resLabel = resistanceElementLabels[element]
  const resVal = resLabel ? Number(target.resistanceByElement?.[element] ?? 0) : null
  return {
    presetName,
    isBossLinked: Boolean(linked),
    statsText: `防御 ${defense} · 失衡 ${stunRatio}%${resLabel ? ` · ${resLabel}抗 ${resVal}%` : ""}`,
  }
})

function handleStartOptimizationClick() {
  if (!luminescenceParametersValid.value) {
    showLuminescenceModal.value = true
    return
  }
  if (!canTriggerOptimization.value) {
    void runOptimization()
    return
  }
  if (!hasAnyTeammateConfig.value && !soloConfirmedAgents.value.has(currentSoloConfirmKey.value)) {
    showEmptyTeamModal.value = true
    return
  }
  void runOptimization()
}

function handleEmptyTeamGoConfig() {
  showEmptyTeamModal.value = false
  void openBuffPicker("team", "teammate")
}

function handleEmptyTeamContinueRun() {
  const next = new Set(soloConfirmedAgents.value)
  next.add(currentSoloConfirmKey.value)
  soloConfirmedAgents.value = next
  showEmptyTeamModal.value = false
  void runOptimization()
}
const optimizerProgress = computed(() => optimizerStore.progress ?? null)
const optimizerMetrics = computed(() => optimizerProgress.value?.metrics ?? optimizerStore.metrics ?? {})
const optimizerProgressPercent = computed(() => Math.max(0, Math.min(100, Number(optimizerProgress.value?.percent ?? 0))))
const optimizerProgressFillStyle = computed(() => ({ width: `${optimizerProgressPercent.value}%` }))
const optimizerElapsed = computed(() => formatDuration(optimizerProgress.value?.elapsedMs ?? 0))
const optimizerUiStatus = computed(() => optimizerStore.status === "done"
  ? "done"
  : String(optimizerProgress.value?.status ?? optimizerStore.status ?? "idle"))
const optimizerProgressVisible = computed(() => [
  "preparing",
  "preview",
  "running",
  "cancelling",
  "cancelled",
  "complete",
  "done",
].includes(optimizerUiStatus.value))
const optimizerProgressIndeterminate = computed(() => optimizerUiStatus.value === "preparing"
  && optimizerProgressPercent.value <= 0)
const optimizerPrepareStageLabel = computed(() => optimizerProgress.value?.status === "preparing"
  ? optimizerProgress.value?.prepareStageLabel ?? optimizerMetrics.value?.prepareStageLabel ?? ""
  : "")
const optimizerProgressPrimaryText = computed(() => optimizerProgressIndeterminate.value
  ? "准备中"
  : formatPercentValue(optimizerProgressPercent.value))
const optimizerResultAlgorithm = computed(() => optimizerProgress.value?.settings?.algorithm
  ?? optimizerStore.completedSettings?.algorithm
  ?? optimizerStore.algorithm)
const optimizerResultKindText = computed(() => optimizerResultAlgorithm.value === "heuristic-potential"
  ? "启发式结果，可能不是全局最优"
  : "精确结果")
const optimizerStatusSummary = computed(() => {
  if (optimizerUiStatus.value === "preparing") {
    return optimizerPrepareStageLabel.value || "正在准备候选数据"
  }
  if (["preview", "running"].includes(optimizerUiStatus.value)) {
    return optimizerStore.resultsAreProvisional
      ? `正在优化 · 已找到 ${optimizerStore.resultSchemes.length} 套临时方案`
      : "正在优化"
  }
  if (optimizerUiStatus.value === "cancelling") {
    return "正在取消优化"
  }
  if (optimizerUiStatus.value === "cancelled") {
    return "优化已取消"
  }
  if (["complete", "done"].includes(optimizerUiStatus.value)) {
    return `优化完成 · 找到 ${optimizerStore.resultSchemes.length} 套 · ${optimizerResultKindText.value}`
  }
  return ""
})
const optimizerGuidance = computed(() => {
  if (!["preparing", "preview", "running"].includes(optimizerUiStatus.value)) {
    return ""
  }
  const complexity = optimizerMetrics.value?.complexity
  if (!["high", "extreme"].includes(String(complexity?.level ?? ""))) {
    return ""
  }
  const settings = optimizerProgress.value?.settings ?? optimizerStore.settings
  const hasMainStatLimit = Object.values(settings.mainStatLimits ?? {})
    .some((values: any) => Array.isArray(values) && values.length > 0)
  const hasTwoPieceLimit = Array.isArray(settings.twoPieceSetIds)
    ? settings.twoPieceSetIds.length > 0
    : Boolean(settings.twoPieceSetId)
  if (!hasMainStatLimit && !hasTwoPieceLimit) {
    return "候选较多，可限定额外 2 件套或 4/5/6 号位主词条以缩短时间。"
  }
  if (!hasTwoPieceLimit) {
    return "候选仍多，可再限定额外 2 件套以缩短时间。"
  }
  if (!hasMainStatLimit) {
    return "候选仍多，可再限定 4/5/6 号位主词条以缩短时间。"
  }
  return "候选仍多，可继续收窄主词条限制。"
})

function anomalySourceSnapshotForAgent(agentId: string) {
  if (agentId === buildStore.agentId) return buildStore.lastAnomalySourceSnapshot
  return savedAnomalySourceSnapshotForAgent(agentId)
}
const optimizerInventoryStale = computed(() => optimizerStore.inventoryRestrictionsChanged(
  inventoryStore.store,
  inventoryStore.store?.currentOwnerId ?? "default",
  buildStore.agentId,
))

const optimizerCalculationStale = computed(() => {
  if (!catalogStore.catalog || !catalogStore.meta || !buildStore.agentId || !buildStore.wEngineId) {
    return false
  }
  try {
    return optimizerStore.calculationInputChanged(optimizerInput())
  } catch {
    return false
  }
})
const optimizerResultsAreStale = computed(() => optimizerStore.resultsAreStale || optimizerCalculationStale.value)
const currentDriveDiscScore = computed<number | null>(() => {
  const damage = buildStore.result?.damage ?? {}
  const value = isLuminescenceScore.value
    ? damage.score ?? damage.finalDamage ?? damage.totalFinalDamage
    : damage.totalFinalDamage ?? damage.finalDamage
  const numeric = Number(value)
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null
})
const unifiedDisplayScore = computed<number | null>(() => {
  if (buildStore.discMode === "optimized") {
    const schemeScore = Number(selectedOptimizedScheme.value?.score)
    if (Number.isFinite(schemeScore) && schemeScore > 0) return schemeScore
  }
  return currentDriveDiscScore.value
})
const optimizerReferenceScore = computed<number | null>(() => {
  const numeric = Number(topOptimizedResultSchemes.value[0]?.score)
  return Number.isFinite(numeric) && numeric > 0 ? numeric : null
})
const showDriveDiscComparisonPercentage = computed(() => optimizerReferenceScore.value !== null && !optimizerResultsAreStale.value)
const selectedAgentImportantSubStats = computed(() => {
  const agentId = String(buildStore.agentId ?? "")
  const metaAgent = (catalogStore.meta?.agents ?? []).find((agent: any) => String(agent?.id ?? "") === agentId)
  if (Array.isArray(metaAgent?.importantSubStats)) return metaAgent.importantSubStats
  return Array.isArray(selectedAgent.value?.importantSubStats) ? selectedAgent.value.importantSubStats : []
})
const effectiveDriveDiscSubstats = computed(() => countEffectiveDriveDiscSubstats(
  selectedDriveDiscs.value,
  selectedAgentImportantSubStats.value,
  catalogStore.meta,
))

const buildSignature = computed(() => JSON.stringify({
  agentId: buildStore.agentId,
  agentLevel: buildStore.agentLevel,
  coreSkillLevel: buildStore.coreSkillLevel,
  cinemaLevel: buildStore.cinemaLevel,
  potentialLevel: buildStore.potentialLevel,
  skillLevels: buildStore.skillLevels,
  wEngineId: buildStore.wEngineId,
  wEngineLevel: buildStore.wEngineLevel,
  wEngineModificationLevel: buildStore.wEngineModificationLevel,
  selectedBuffIds: buildStore.selectedBuffIds,
  addedBuffs: buildStore.addedBuffs,
  runtimeInputs: buildStore.runtimeInputs,
  uncheckedDefaultBuffs: buildStore.manuallyUncheckedDefaultBuffIds,
  damageConfig: buildStore.damageConfig,
  targetConfig: buildStore.targetConfig,
  discMode: buildStore.discMode,
  manualDriveDiscIdsBySlot: buildStore.manualDriveDiscIdsBySlot,
  loadoutId: buildStore.selectedLoadoutId,
  optimizedRank: buildStore.selectedOptimizedRank,
  discs: selectedDriveDiscs.value.map((disc: any) => disc.id),
  driveDiscRuntimeInputs: selectedDriveDiscRuntimeInputs.value,
}))

watch(buildSignature, () => recalculate())

// 结果条的涨跌只比较同一角色、同一驱动盘方案下的参数调整；
// 切换角色、方案来源、已有套装、优化结果第几套，或优化过程中结果刷新时只重置基准。
// 自选模式下手动换盘属于参数调整，仍显示涨跌。
const summaryContextKey = computed(() => {
  const mode = buildStore.discMode
  const scheme = mode === "manual"
    ? ""
    : selectedDriveDiscs.value.map((disc: any) => disc.id).join(",")
  return `${buildStore.agentId}|${mode}|${scheme}`
})

function recalculate() {
  buildStore.calculate(catalogStore.catalog, catalogStore.meta, selectedDriveDiscs.value, selectedBuildOptions.value)
}

function filterSelectOption(pattern: string, option: any) {
  const needle = pattern.trim().toLowerCase()
  if (!needle) {
    return true
  }
  return String(option?.searchText ?? option?.label ?? option?.value ?? "").toLowerCase().includes(needle)
}

function renderManualDiscSetLabel(option: any) {
  const set = option?.set ?? catalogStore.driveDiscSets.find((item: any) => item.id === option?.value)
  const label = labelOf(set) || String(option?.label ?? option?.value ?? "未知套装")
  return h("span", { class: "manual-disc-set-select-label" }, [
    h(ImageAvatar, {
      src: thumbnailForDriveDiscSet(set),
      name: label,
      size: 22,
      round: true,
      bare: true,
    }),
    h("span", { class: "manual-disc-set-select-name", title: label }, label),
  ])
}

function updateManualDiscSetFilter(value: Array<string | number> | null) {
  manualDiscSetFilterIds.value = Array.isArray(value) ? value.map(String) : []
}

function clearManualDiscFilters() {
  manualDiscSearch.value = ""
  manualDiscMainStatFilter.value = ""
  manualDiscSetFilterIds.value = []
}

const buffPickerNextStepLabel = computed(() => {
  if (buffPickerScope.value === "character") return "去配队"
  if (buffPickerScope.value === "team") return "去环境 Buff"
  return "去技能循环"
})

async function advanceFromBuffPicker() {
  const fromScope = buffPickerScope.value
  await nextTick()
  if (disposed) return
  if (fromScope === "character") {
    await openBuffPicker("team", "teammate")
    return
  }
  if (fromScope === "team") {
    await openBuffPicker("environment", "field")
    return
  }
  showCalculationConfig.value = true
}

function cancelLegacyTeammateReset() {
  if (legacyTeammateResetBusy.value) return
  showLegacyTeammateResetModal.value = false
  pendingTeamOpenTarget.value = null
}

async function confirmLegacyTeammateReset() {
  if (legacyTeammateResetBusy.value) return
  const pending = pendingTeamOpenTarget.value
  legacyTeammateResetBusy.value = true
  try {
    const opened = await openBuffPicker("team", pending?.initialTab, pending?.teamTarget, { confirmedLegacyReset: true })
    if (opened) {
      showLegacyTeammateResetModal.value = false
      pendingTeamOpenTarget.value = null
    }
  } finally {
    legacyTeammateResetBusy.value = false
  }
}

async function openBuffPicker(
  scope: BuffPickerScope = "team",
  initialTab?: BuffCategory | "skills",
  teamTarget?: "slot0" | "slot1" | "wengine" | "disc4",
  options?: { confirmedLegacyReset?: boolean },
): Promise<boolean> {
  if (openingBuffPicker.value || !buffContextReady.value) return false
  // 仅在队伍视角对旧版 >2 队友存档做只读预检，确认后再清理并写入，默认进入不擅自修改旧数据。
  if (scope === "team" && !options?.confirmedLegacyReset && buildStore.needsLegacyTeammateReset(catalogStore.meta)) {
    pendingTeamOpenTarget.value = { initialTab, teamTarget }
    showLegacyTeammateResetModal.value = true
    return false
  }
  const ownerId = accountStore.currentOwnerId
  const agentId = buildStore.agentId
  openingBuffPicker.value = true
  buffPickerScope.value = scope
  buffPickerInitialTab.value = initialTab ?? (scope === "character" ? "skills" : scope === "environment" ? "field" : "teammate")
  buffPickerInitialTeamTarget.value = teamTarget
    ?? (initialTab === "teammateWEngine" ? "wengine" : initialTab === "teammateDriveDisc" ? "disc4" : "slot0")
  buffPickerResetNotice.value = ""
  try {
    // 只有打开队伍弹窗并经确认时才执行旧版 >2 队友清理，避免角色/环境弹窗意外改动旧配置。
    const reset = scope === "team" && Boolean(options?.confirmedLegacyReset)
      ? await buildStore.prepareBuffPicker(catalogStore.meta)
      : false
    // Flush calculation watchers and queued writes before capturing the draft baseline.
    await nextTick()
    if (disposed || ownerId !== accountStore.currentOwnerId || agentId !== buildStore.agentId) return false
    await buildStore.persist()
    const context = await readTeammateSources()
    if (ownerId !== accountStore.currentOwnerId || agentId !== buildStore.agentId) return false
    if (context.sources.ownerId !== ownerId || disposed) return false
    teammateSources.value = context.sources
    buffSession = { context, state: buildStore.buffSaveFingerprint(), agentId }
    buffPickerResetNotice.value = reset
      ? "旧配置包含超过两名队友，已保留自身及自身音擎 Buff，其余已重置"
      : ""
    showBuffPicker.value = true
    return true
  } catch (error) {
    message.error(error instanceof Error ? error.message : "Buff 配置保存失败，请重试。")
    return false
  } finally {
    openingBuffPicker.value = false
  }
}

async function applyBuffs(payload: any) {
  if (!buffSession) throw new Error('请重新打开 Buff 配置。')
  await commitBuffDraft(payload, buffSession)
}

function saveCalculationConfig(config: any) {
  buildStore.setDamageConfig(config, selectedAgent.value)
}

async function saveCalculationAndTargetConfig(payload: { damageConfig: any, targetConfig?: any, detachBoss?: boolean }) {
  buildStore.setDamageConfig(payload.damageConfig, selectedAgent.value)
  if (payload.detachBoss) {
    buildStore.exitBossTargetToCustom(catalogStore.meta, payload.targetConfig)
  } else if (payload.targetConfig && typeof payload.targetConfig === "object") {
    if (activeLinkedBoss.value) {
      buildStore.setTargetConfig({
        ...buildStore.targetConfig,
        stunMultiplierPercent: payload.targetConfig.stunMultiplierPercent,
      })
    } else {
      buildStore.setTargetConfig(payload.targetConfig)
    }
  }
  await buildStore.persist()
}

function openBossFromTargetModal() {
  showEnemyTargetModal.value = false
  void openBuffPicker("environment", "boss")
}

function detachLinkedBossTarget() {
  buildStore.exitBossTargetToCustom(catalogStore.meta)
}

function openBossFromCalculationModal() {
  showCalculationConfig.value = false
  void openBuffPicker("environment", "boss")
}

function updateLuminescenceParameters(patch: Record<string, unknown>) {
  const current = activeLuminescenceEvent.value
  if (!current || optimizerStore.isBusy) return
  const events = [...(buildStore.damageConfig.events ?? [])]
  const index = events.findIndex((event: any) => event === current
    || (event?.id === current?.id && isLuminescenceSettlement(event)))
  if (index < 0) return
  events[index] = { ...events[index], ...patch }
  buildStore.setDamageConfig({
    ...buildStore.damageConfig,
    events,
  }, selectedAgent.value)
}

function saveOptimizerConfig(config: any) {
  optimizerStore.applyAdvancedSettings(config)
}

function selectAgent(agentId: string) {
  buildStore.selectAgent(agentId, catalogStore.meta)
  void refreshAutomaticTeammates().catch(error => {
    if (!disposed) message.error(error instanceof Error ? error.message : '队友资料同步失败，请打开 Buff 配置重试。')
  })
  optimizerStore.loadAgentSettings(
    catalogStore.displayAgents.find((item: any) => item.id === agentId),
    catalogStore.catalog,
  )
}

function updateTargetConfig(config: any) {
  if (activeLinkedBoss.value) {
    buildStore.setTargetConfig({
      ...buildStore.targetConfig,
      stunMultiplierPercent: config?.stunMultiplierPercent,
    })
    return
  }
  buildStore.setTargetConfig(config)
}

function optimizerInput(ownerId = inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default") {
  return {
    ...buildStore.buildInput(catalogStore.catalog, catalogStore.meta, []),
    ownerId,
  }
}

async function runOptimization() {
  const request = ++optimizationRequest
  const requestedOwnerId = accountStore.currentOwnerId
  const requestedAgentId = buildStore.agentId
  const isCurrent = () => !disposed && request === optimizationRequest
    && requestedOwnerId === accountStore.currentOwnerId && requestedAgentId === buildStore.agentId
  optimizerStore.setCatalogFingerprint(catalogFingerprint.value)
  try {
    await inventoryStore.load()
  } catch (error) {
    if (isCurrent()) optimizerStore.failBeforeRun(error instanceof Error ? error.message : String(error), optimizerStore.settings)
    return
  }
  if (!isCurrent()) return
  const ownerId = inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default"
  const owner = (inventoryStore.store?.owners ?? accountStore.owners ?? []).find((item: any) => item.id === ownerId)
  if (!luminescenceParametersValid.value) {
    optimizerStore.failBeforeRun(
      "请先填写有效的队友初始攻击力和耀变伤害占比。",
      optimizerStore.settings,
    )
    return
  }
  if (!canRunOptimization.value) {
    optimizerStore.failBeforeRun(
      "当前没有可用于优化的可见角色、音擎或驱动盘套装。请先在维护页启用至少一项。",
      optimizerStore.settings,
    )
    return
  }
  const input = optimizerInput(ownerId)
  const inputWithSettings = optimizerStore.inputWithSettings(input, inventoryStore.store)
  if (!inventoryStore.driveDiscs.length) {
    const ownerLabel = String(owner?.label ?? "").trim()
    optimizerStore.failBeforeRun(
      `当前账号${ownerLabel ? `「${ownerLabel}」` : ""}没有可用于优化的驱动盘。请先到驱动盘页导入，或切换到包含驱动盘的账号。`,
      inputWithSettings.settings,
    )
    return
  }
  await optimizerStore.run(catalogStore.catalog, inventoryStore.store, input)
  if (isCurrent() && optimizerStore.status === "done" && optimizerStore.resultSchemes[0]) {
    optimizedResultsExpired.value = false
    expiredNoticeDismissed.value = false
    buildStore.selectOptimizedRank(Number(optimizerStore.resultSchemes[0].rank))
  }
}

function driveDiscIdsBySlotFromDiscs(discs: any[] = []) {
  return Object.fromEntries(
    discs
      .map((disc: any): [string, string] => [String(Number(disc.partition)), String(disc.id ?? "")])
      .filter(([slot, id]) => Number(slot) >= 1 && Number(slot) <= 6 && Boolean(id)),
  )
}

function defaultLoadoutName() {
  return buildDefaultLoadoutName({
    wEngineName: selectedWEngine.value ? labelOf(selectedWEngine.value) : "",
    teammateNames: resolvedTeammateSlots.value.map(item => item.name).filter(Boolean),
    existingNames: currentAgentLoadouts.value.map((item: any) => String(item?.name ?? "")),
  })
}

function buildSaveLoadoutSummaryText(discs: any[]) {
  const parts: string[] = []
  if (equippedSetCompositionText.value) {
    parts.push(equippedSetCompositionText.value)
  }
  if (selectedAgentImportantSubStats.value.length > 0 && discs.length > 0) {
    const counts = countEffectiveDriveDiscSubstats(discs, selectedAgentImportantSubStats.value, catalogStore.meta)
    parts.push(
      counts.includesPenFlat
        ? `有效副词条 ${counts.total}（不含穿透 ${counts.withoutPenFlat}）`
        : `有效副词条 ${counts.total}`,
    )
  }
  return parts.join(" · ")
}

function createLoadoutId() {
  const uuid = globalThis.crypto?.randomUUID?.()
  return uuid
    ? `loadout-${uuid}`
    : `loadout-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
}

function openSaveCurrentLoadout() {
  if (buildStore.discMode === "optimized") {
    openSaveOptimizedLoadout()
    return
  }
  openSaveManualLoadout()
}

function openSaveManualLoadout() {
  if (!selectedDriveDiscs.value.length) {
    return
  }
  const defaultName = defaultLoadoutName()
  saveLoadoutDraft.value = {
    id: createLoadoutId(),
    ownerId: String(inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default"),
    mode: "manual",
    defaultName,
    summaryText: buildSaveLoadoutSummaryText(selectedDriveDiscs.value),
    agentId: String(buildStore.agentId ?? ""),
    driveDiscIdsBySlot: driveDiscIdsBySlotFromDiscs(selectedDriveDiscs.value),
    source: { type: "manual", scope: "workbench" },
  }
  loadoutNameDraft.value = defaultName
  saveLoadoutError.value = ""
  showSaveLoadoutModal.value = true
}

function openSaveOptimizedLoadout() {
  if (optimizerStore.resultsAreProvisional) return
  const scheme = selectedOptimizedScheme.value
  if (!scheme?.driveDiscs?.length) {
    return
  }
  const defaultName = defaultLoadoutName()
  saveLoadoutDraft.value = {
    id: createLoadoutId(),
    ownerId: String(inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default"),
    mode: "optimized",
    defaultName,
    summaryText: buildSaveLoadoutSummaryText(scheme.driveDiscs),
    agentId: String(buildStore.agentId ?? ""),
    driveDiscIdsBySlot: driveDiscIdsBySlotFromDiscs(scheme.driveDiscs),
    score: scheme.score,
    source: { type: "optimizer", rank: scheme.rank },
  }
  loadoutNameDraft.value = defaultName
  saveLoadoutError.value = ""
  showSaveLoadoutModal.value = true
}

function closeSaveLoadoutModal() {
  if (saveLoadoutBusy.value) {
    return
  }
  showSaveLoadoutModal.value = false
  saveLoadoutError.value = ""
  saveLoadoutDraft.value = null
}

function updateSaveLoadoutModalVisibility(visible: boolean) {
  if (saveLoadoutBusy.value) {
    return
  }
  if (!visible) {
    closeSaveLoadoutModal()
  }
}

function saveLoadoutFailureMessage(error: unknown) {
  const code = error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : ""
  if (code === "DRIVE_DISC_STORE_BUSY") {
    return "其他页面或旧版本页面正在写入驱动盘库存。请刷新或关闭其他 Calculator 页面后重试。"
  }
  if (code === "DRIVE_DISC_STORAGE_TIMEOUT") {
    return "浏览器数据库响应超时，本次套装未保存。请稍后重试。"
  }
  const detail = error instanceof Error ? error.message : String(error ?? "")
  return detail || "保存套装时发生未知错误，请重试。"
}

async function saveLoadoutFromModal() {
  const draft = saveLoadoutDraft.value
  if (saveLoadoutBusy.value || !draft || !Object.keys(draft.driveDiscIdsBySlot).length) {
    return
  }
  saveLoadoutBusy.value = true
  saveLoadoutError.value = ""
  let loadout: any = null
  try {
    loadout = await inventoryStore.saveLoadout({
      id: draft.id,
      name: loadoutNameDraft.value.trim() || draft.defaultName,
      agentId: draft.agentId,
      driveDiscIdsBySlot: { ...draft.driveDiscIdsBySlot },
      source: { ...draft.source },
      ...(draft.mode === "optimized" ? { score: draft.score } : {}),
    }, {
      ownerId: draft.ownerId,
      waitTimeoutMs: SAVE_LOADOUT_WAIT_TIMEOUT_MS,
      storageTimeoutMs: SAVE_LOADOUT_STORAGE_TIMEOUT_MS,
      purpose: "保存套装",
    })
  } catch (error) {
    saveLoadoutError.value = saveLoadoutFailureMessage(error)
    message.error(saveLoadoutError.value)
    return
  } finally {
    saveLoadoutBusy.value = false
  }
  const mode = draft.mode
  closeSaveLoadoutModal()
  if (mode === "optimized") {
    buildStore.selectLoadout(loadout.id)
  }
  message.success("套装已保存")
}

function schemeConflictDisc(conflict: any) {
  return inventoryStore.driveDiscs.find((disc: any) => disc.id === conflict?.discId)
}

function agentNameForId(agentId: string | null | undefined) {
  const agent = catalogStore.displayAgents.find((item: any) => item.id === agentId)
  return agent ? labelOf(agent) : `未知角色（${agentId}）`
}

async function applySchemeDiscReservation(action: any, options: any = {}) {
  if (schemeReservationBusy.value) return false
  const contextAgentId = action.contextAgentId ?? action.agentId
  if (action.ownerId && (action.ownerId !== accountStore.currentOwnerId
    || action.ownerId !== inventoryStore.store?.currentOwnerId || contextAgentId !== buildStore.agentId)) {
    showSchemeReservationConflict.value = false
    pendingSchemeReservation.value = null
    schemeReservationConflicts.value = []
    message.warning("账号或角色已切换，请重新选择方案后操作")
    return false
  }
  const discIds = action.discIds ?? [action.discId]
  schemeReservationBusy.value = true
  try {
    const result = await inventoryStore.reserveDiscs(
      discIds,
      action.agentId,
      options.allowTransfer === true,
      options.allowExclusionOverride === true,
      { ownerId: action.ownerId, expectedReservedForAgentId: action.expectedReservedForAgentId },
    )
    if (action.ownerId && (action.ownerId !== accountStore.currentOwnerId || contextAgentId !== buildStore.agentId)) {
      await inventoryStore.load()
      showSchemeReservationConflict.value = false
      schemeReservationConflicts.value = []
      pendingSchemeReservation.value = null
      return result.applied
    }
    if (!result.applied) {
      pendingSchemeReservation.value = action
      schemeReservationConflicts.value = result.conflicts ?? []
      showSchemeReservationConflict.value = true
      return false
    }
    message.success(action.agentId
      ? discIds.length > 1
        ? `已将${discIds.length}张盘锁定给${agentNameForId(action.agentId)}`
        : `已锁定给${agentNameForId(action.agentId)}`
      : discIds.length > 1 ? `已解锁${discIds.length}张盘` : "已解除角色专属")
    showSchemeReservationConflict.value = false
    schemeReservationConflicts.value = []
    pendingSchemeReservation.value = null
    return true
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
    return false
  } finally {
    schemeReservationBusy.value = false
  }
}

async function toggleSelectedSchemeReservation() {
  if (!reservationUiEnabled.value || !selectedSchemeCanBeLocked.value
    || schemeReservationBusy.value) return
  const releasing = selectedSchemeIsLocked.value
  await applySchemeDiscReservation({
    kind: "reservation",
    discIds: selectedSchemeInventoryDiscs.value.map(disc => String(disc.id)),
    agentId: releasing ? null : buildStore.agentId,
    contextAgentId: buildStore.agentId,
    expectedReservedForAgentId: releasing ? buildStore.agentId : undefined,
    ownerId: accountStore.currentOwnerId,
  })
}

async function applySchemeDiscExclusion(action: any, allowReservationRelease = false) {
  schemeReservationBusy.value = true
  try {
    const result = await inventoryStore.excludeDiscs(
      [action.discId],
      action.agentId,
      action.excluded,
      allowReservationRelease,
    )
    if (!result.applied) {
      pendingSchemeReservation.value = { ...action, kind: "exclusion" }
      schemeReservationConflicts.value = result.conflicts ?? []
      showSchemeReservationConflict.value = true
      return false
    }
    message.success(action.excluded ? "已排除，下次自动优化将跳过此盘" : "已取消排除")
    showSchemeReservationConflict.value = false
    schemeReservationConflicts.value = []
    pendingSchemeReservation.value = null
    return true
  } catch (error) {
    message.error(error instanceof Error ? error.message : String(error))
    return false
  } finally {
    schemeReservationBusy.value = false
  }
}

async function toggleSchemeDiscReservation(disc: any) {
  const inventoryDisc = inventoryStore.driveDiscs.find((item: any) => item.id === disc?.id)
  if (!inventoryDisc?.id || !buildStore.agentId) return
  const currentAgentId = String(inventoryDisc.reservedForAgentId ?? "").trim()
  await applySchemeDiscReservation({
    kind: "reservation",
    discId: inventoryDisc.id,
    agentId: currentAgentId === buildStore.agentId ? null : buildStore.agentId,
  })
}

async function toggleSchemeDiscExclusion(disc: any) {
  const inventoryDisc = inventoryStore.driveDiscs.find((item: any) => item.id === disc?.id)
  if (!inventoryDisc?.id || !buildStore.agentId) return
  const state = driveDiscUsageStateForAgent(inventoryDisc, buildStore.agentId).state
  if (state === "excluded-by-reservation") return
  await applySchemeDiscExclusion({
    kind: "exclusion",
    discId: inventoryDisc.id,
    agentId: buildStore.agentId,
    excluded: state !== "excluded-explicit",
  })
}

const schemeRestrictionConfirmMode = computed(() => {
  if ((pendingSchemeReservation.value?.discIds?.length ?? 0) > 1) {
    return {
      title: "整套锁定存在冲突",
      copy: "当前方案含其他角色专属盘或已主动排除的盘。确认后会转移列出的专属关系、取消当前角色对这些盘的排除，并将本方案六张盘一起锁定给当前角色。取消不会改动任何盘。",
      action: "确认锁定当前方案",
    }
  }
  const kind = schemeReservationConflicts.value[0]?.kind
  if (pendingSchemeReservation.value?.kind === "exclusion" || kind === "reserved-current") {
    return {
      title: "解除锁定并排除",
      copy: "此盘当前锁定给该角色。确认后会解除锁定并加入该角色的主动排除列表，其他角色不受影响。",
      action: "解除锁定并排除",
    }
  }
  if (kind === "excluded-current") {
    return {
      title: "取消排除并锁定",
      copy: "此盘已被该角色主动排除。确认后会取消该角色的排除记录并锁定给该角色。",
      action: "取消排除并锁定",
    }
  }
  return {
    title: "专属角色冲突",
    copy: "该驱动盘已专属其他角色。确认后只转移这一块盘，未确认前不会修改专属关系。",
    action: "转移并锁定",
  }
})

async function confirmSchemeReservationTransfer() {
  if (!pendingSchemeReservation.value) return
  if (pendingSchemeReservation.value.kind === "exclusion") {
    await applySchemeDiscExclusion(pendingSchemeReservation.value, true)
    return
  }
  const conflicts = schemeReservationConflicts.value
  await applySchemeDiscReservation(pendingSchemeReservation.value, {
    allowTransfer: conflicts.some(conflict => conflict.kind !== "excluded-current"),
    allowExclusionOverride: conflicts.some(conflict => conflict.kind === "excluded-current"),
  })
}

function openManualDiscPicker(slot: number) {
  if (buildStore.discMode !== "manual") {
    return
  }
  activeManualDiscSlot.value = Number(slot)
  manualDiscMainStatFilter.value = ""
  manualDiscSearch.value = ""
  showManualDiscPicker.value = true
}

function selectManualDriveDisc(disc: any) {
  if (!activeManualDiscSlot.value || !disc?.id) {
    return
  }
  buildStore.setManualDriveDisc(activeManualDiscSlot.value, disc.id)
  showManualDiscPicker.value = false
}

function clearManualDriveDiscSlot() {
  if (!activeManualDiscSlot.value) {
    return
  }
  buildStore.setManualDriveDisc(activeManualDiscSlot.value, "")
  showManualDiscPicker.value = false
}

function driveDiscSetForDisc(disc: any) {
  const byId = catalogStore.driveDiscSets.find((set: any) => set.id === disc?.setId)
  if (byId) {
    return byId
  }
  const setName = String(disc?.setName ?? "").trim()
  const byName = setName
    ? catalogStore.driveDiscSets.find((set: any) => labelOf(set) === setName || set?.name?.zhCN === setName || set?.name?.en === setName)
    : null
  if (byName) {
    return byName
  }
  return {
    id: String(disc?.setId ?? ""),
    name: { zhCN: setName || String(disc?.setId ?? "未知套装") },
    images: {},
  }
}

function driveDiscSetName(disc: any) {
  return resolveDriveDiscDisplaySetName(disc, labelOf(driveDiscSetForDisc(disc)))
}

function driveDiscSetIcon(disc: any) {
  return thumbnailForDriveDiscSet(driveDiscSetForDisc(disc))
}

function driveDiscStatText(stat: any) {
  return formatDriveDiscStat(stat, catalogStore.meta)
}

function driveDiscRarityLevelText(disc: any) {
  const rarity = disc?.rarity ? String(disc.rarity) : "-"
  const level = Number(disc?.level)
  return `${rarity}${Number.isFinite(level) ? ` +${level}` : ""}`
}

function twoPieceSetEffectText(set: any) {
  return buffEffectLines(set?.twoPiece, undefined, catalogStore.meta).join("；") || "2件套效果未录入"
}

function openFourPieceSetModal() {
  fourPieceSetModalInitialIds.value = [...optimizerStore.fourPieceSetIds]
  showFourPieceSetModal.value = true
}

function applyFourPieceSetModalSelection(ids: string[]) {
  optimizerStore.setFourPieceSets(ids)
  showFourPieceSetModal.value = false
}

function openTwoPieceSetModal() {
  twoPieceSetModalInitialIds.value = [...optimizerStore.twoPieceSetIds]
  showTwoPieceSetModal.value = true
}

function applyTwoPieceSetModalSelection(ids: string[]) {
  optimizerStore.setTwoPieceSetIds(ids)
  showTwoPieceSetModal.value = false
}

function removeTwoPieceSet(id: string) {
  optimizerStore.setTwoPieceSetIds(optimizerStore.twoPieceSetIds.filter(setId => setId !== id))
}

function clearTwoPieceSetLimits() {
  optimizerStore.setTwoPieceSetIds([])
}

function formatDuration(ms: any) {
  const totalSeconds = Math.max(0, Math.floor(Number(ms ?? 0) / 1000))
  const hours = Math.floor(totalSeconds / 3600)
  const minutes = Math.floor((totalSeconds % 3600) / 60)
  const seconds = totalSeconds % 60
  const mm = String(minutes).padStart(2, "0")
  const ss = String(seconds).padStart(2, "0")
  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

function formatPercentValue(value: any) {
  const percent = Math.max(0, Math.min(100, Number(value ?? 0)))
  if (percent > 0 && percent < 0.1) {
    return "<0.1%"
  }
  if (percent > 0 && percent < 10) {
    return `${formatNumber(percent, 1)}%`
  }
  return `${formatNumber(Math.round(percent))}%`
}

</script>

<template>
  <div class="workbench-page-shell">
    <section class="workbench-grid workbench-merged-grid ui-layout-scope" data-layout-surface="workbench">
    <aside class="workbench-left workbench-column">
      <!-- 1. 角色与装备 -->
      <section class="workbench-card workbench-section workbench-agent-section card-agent">
        <div class="workbench-agent-hero">
          <div class="workbench-agent-step-eyebrow">
            <div class="workbench-step-title-group">
              <span class="workbench-step-badge">1</span>
              <h1 class="panel-title">角色与装备</h1>
            </div>
          </div>
          <AgentSelect
            class="workbench-entity-select"
            :value="buildStore.agentId"
            :items="catalogStore.displayAgents"
            :imported-agent-ids="importedAgentIds"
            aria-label="选择角色"
            @update:value="value => selectAgent(String(value))"
          />
        </div>

        <div class="workbench-agent-body">
          <div
            class="build-compact-grid build-profile-grid ui-field-grid"
            :class="{ 'build-profile-grid--potential': selectedAgent?.potentialVision }"
            data-layout-surface="agent-profile-fields"
          >
            <label class="compact-field ui-field" data-layout-field>
              <span>等级</span>
              <NInputNumber v-model:value="buildStore.agentLevel" :min="1" :max="60" :show-button="false" size="small" />
            </label>
            <label class="compact-field ui-field" data-layout-field>
              <span>影画</span>
              <NSelect
                :value="buildStore.cinemaLevel"
                :options="cinemaLevelOptions"
                size="small"
                @update:value="buildStore.setCinemaLevel(Number($event ?? 0), catalogStore.meta)"
              />
            </label>
            <label v-if="selectedAgent?.potentialVision" class="compact-field ui-field" data-layout-field>
              <span>潜能影像</span>
              <NSelect
                :value="buildStore.potentialLevel"
                :options="potentialLevelOptions"
                size="small"
                aria-label="潜能影像"
                @update:value="buildStore.setPotentialLevel(Number($event ?? 0), catalogStore.meta)"
              />
            </label>
            <label class="compact-field compact-field-wide ui-field" data-layout-field>
              <span>核心技</span>
              <NSelect v-model:value="buildStore.coreSkillLevel" :options="coreSkillOptions" size="small" />
            </label>
          </div>

          <div class="workbench-w-engine-section">
            <WEngineSelect
              class="workbench-entity-select"
              :value="buildStore.wEngineId"
              :items="catalogStore.displayWEngines"
              :agent="selectedAgent"
              aria-label="选择音擎"
              @update:value="value => buildStore.selectWEngine(value, catalogStore.meta)"
            />
            <div class="build-compact-grid workbench-w-engine-inline-fields ui-field-grid" data-layout-surface="w-engine-fields">
              <label class="compact-field compact-field--inline ui-field" data-layout-field>
                <span>等级</span>
                <NInputNumber v-model:value="buildStore.wEngineLevel" :min="0" :max="60" :show-button="false" size="small" />
              </label>
              <label class="compact-field compact-field--inline ui-field" data-layout-field>
                <span>精修</span>
                <NSelect v-model:value="buildStore.wEngineModificationLevel" :options="modificationOptions" size="small" />
              </label>
            </div>
          </div>

          <button
            type="button"
            class="agent-summary-bar"
            data-testid="open-character-config"
            :disabled="openingBuffPicker || !buffContextReady"
            @click="openBuffPicker('character', 'skills')"
          >
            <span class="agent-summary-text">
              <span>技能 <b>{{ skillLevelsSummaryText }}</b></span>
              <span class="agent-summary-dot">·</span>
              <span>自身/音擎 <b>{{ characterBuffCount }}</b> 项</span>
            </span>
            <span class="agent-summary-action">
              技能与增益
              <ChevronRight :size="14" aria-hidden="true" />
            </span>
          </button>
        </div>
      </section>

      <!-- 2. 队伍配置 -->
      <section class="workbench-card workbench-section card-team">
        <div class="panel-header workbench-section-header workbench-compact-head">
          <div class="workbench-step-title-group">
            <span class="workbench-step-badge">2</span>
            <h2 class="panel-title">队伍配置</h2>
          </div>
          <span
            v-if="!hasAnyTeammateConfig"
            class="wb-pill wb-pill--warn"
            data-testid="workbench-team-status"
          >
            未选队友
          </span>
          <div
            v-else
            class="wb-gear-pills"
            data-testid="workbench-team-status"
            :title="`队友 Buff ${teammateBuffCount} · 队友音擎 ${teammateWEngineBuffCount} · 队友四件套 ${teammateDriveDiscBuffCount}`"
          >
            <button
              type="button"
              class="wb-pill wb-gear-pill"
              :class="{ 'wb-gear-pill--active': teammateWEngineBuffCount > 0 }"
              data-testid="workbench-team-wengine-pill"
              :disabled="openingBuffPicker || !buffContextReady"
              @click="openBuffPicker('team', 'teammateWEngine', 'wengine')"
            >
              音擎 {{ teammateWEngineBuffCount }}
            </button>
            <button
              type="button"
              class="wb-pill wb-gear-pill"
              :class="{ 'wb-gear-pill--active': teammateDriveDiscBuffCount > 0 }"
              data-testid="workbench-team-disc-pill"
              :disabled="openingBuffPicker || !buffContextReady"
              @click="openBuffPicker('team', 'teammateDriveDisc', 'disc4')"
            >
              四件套 {{ teammateDriveDiscBuffCount }}
            </button>
          </div>
        </div>
        <div class="workbench-section-body workbench-compact-body">
          <p v-if="buffContextError" class="workbench-inline-error" role="alert">
            <span>{{ buffContextError }}</span>
            <NButton size="tiny" @click="loadWorkbench()">重试</NButton>
          </p>
          <div class="team-slots">
            <button
              v-for="item in resolvedTeammateSlots"
              :key="item.index"
              type="button"
              class="team-slot-btn"
              :class="{ 'is-empty': !item.slot }"
              :data-testid="`workbench-teammate-slot-${item.index}`"
              :disabled="openingBuffPicker || !buffContextReady"
              @click="openBuffPicker('team', 'teammate', item.index === 1 ? 'slot1' : 'slot0')"
            >
              <template v-if="item.slot">
                <ImageAvatar :src="item.src" :name="item.name" :size="30" round />
                <span class="team-slot-copy">
                  <strong>{{ item.name }}</strong>
                  <small>{{ item.meta }}</small>
                </span>
              </template>
              <template v-else>
                <Plus :size="14" aria-hidden="true" />
                <span>选择队友 {{ item.index + 1 }}</span>
              </template>
            </button>
          </div>
          <NButton
            class="left-sec-btn workbench-action-button"
            size="small"
            data-testid="open-buff-picker"
            :loading="openingBuffPicker"
            :disabled="openingBuffPicker || !buffContextReady"
            @click="openBuffPicker('team', 'teammate')"
          >
            <template #icon><Users :size="15" /></template>
            <span>配置队友与装备增益</span>
            <ArrowRight :size="14" class="workbench-action-arrow" aria-hidden="true" />
          </NButton>
        </div>
      </section>

      <!-- 3. 环境与其他 Buff -->
      <section class="workbench-card workbench-section card-env">
        <div class="panel-header workbench-section-header workbench-compact-head">
          <div class="workbench-step-title-group">
            <span class="workbench-step-badge">3</span>
            <h2 class="panel-title">环境与其他 Buff</h2>
          </div>
          <span
            class="wb-pill"
            :class="envTotalBuffCount > 0 ? 'wb-pill--ok' : 'wb-pill--muted'"
            data-testid="workbench-env-status"
          >
            {{ envTotalBuffCount > 0 ? `已启用 ${envTotalBuffCount} 项` : '未启用' }}
          </span>
        </div>
        <div class="workbench-section-body workbench-compact-body card-env-body">
          <div class="env-mini-pills" :title="envSummaryText">
            <button
              v-for="item in envCategoryPills"
              :key="item.key"
              type="button"
              class="env-mini-pill"
              :class="{ 'is-active': item.active }"
              :disabled="openingBuffPicker || !buffContextReady"
              @click="openBuffPicker('environment', item.key)"
            >
              <span class="env-mini-pill-k">{{ item.label }}</span>
              <strong :title="item.text">{{ item.text }}</strong>
            </button>
          </div>
          <NButton
            class="left-sec-btn workbench-action-button"
            size="small"
            data-testid="open-env-buff-picker"
            :loading="openingBuffPicker && buffPickerScope === 'environment'"
            :disabled="openingBuffPicker || !buffContextReady"
            @click="openBuffPicker('environment', 'field')"
          >
            <template #icon><SlidersHorizontal :size="14" /></template>
            <span>配置环境与 Boss Buff</span>
            <ArrowRight :size="14" class="workbench-action-arrow" aria-hidden="true" />
          </NButton>
        </div>
      </section>

      <!-- 4. 战斗与目标 -->
      <section class="workbench-card workbench-section workbench-calculation-section card-battle">
        <div class="panel-header workbench-section-header workbench-compact-head">
          <div class="workbench-step-title-group">
            <span class="workbench-step-badge">4</span>
            <h2 class="panel-title">战斗与目标</h2>
          </div>
          <span class="wb-pill wb-pill--muted">{{ currentDamageModePill }}</span>
        </div>
        <div class="workbench-section-body workbench-compact-body card-battle-body" data-layout-surface="calculation-summary">
          <button
            type="button"
            class="battle-row battle-row--clickable"
            :title="damageEventTooltipText"
            :disabled="optimizerStore.isBusy"
            @click="showCalculationConfig = true"
          >
            <span class="battle-row-copy">
              <strong>{{ calculationModeLabel }}</strong>
              <small v-if="emberSettlementEventCount > 0">
                {{ damageEventSummary.length }} 项配置 · 另有 {{ emberSettlementEventCount }} 段烬灭
              </small>
              <small v-else>共 {{ damageEventSummary.length }} 项事件</small>
            </span>
            <ChevronRight :size="14" class="battle-row-chevron" aria-hidden="true" />
          </button>

          <div
            v-if="activeLuminescenceEvent"
            class="battle-row"
            :class="{ 'is-error': !luminescenceParametersValid }"
            data-testid="luminescence-summary-row"
          >
            <div class="battle-row-copy">
              <strong>队伍评分参数</strong>
              <small>{{ luminescenceSummaryText }}</small>
            </div>
            <NButton
              size="tiny"
              :type="luminescenceParametersValid ? 'default' : 'error'"
              data-testid="open-luminescence-modal"
              :disabled="optimizerStore.isBusy"
              @click="showLuminescenceModal = true"
            >
              {{ luminescenceParametersValid ? '参数' : '立即填写' }}
            </NButton>
          </div>

          <div class="battle-row" :class="{ 'is-boss-linked': bossCompactSummary.isBossLinked }">
            <div class="battle-row-copy">
              <strong class="battle-target-title">
                <span>{{ bossCompactSummary.presetName }}</span>
                <span v-if="bossCompactSummary.isBossLinked" class="battle-boss-tag">跟随 Boss</span>
              </strong>
              <small>{{ bossCompactSummary.statsText }}</small>
            </div>
            <NButton
              size="tiny"
              secondary
              :type="bossCompactSummary.isBossLinked ? 'primary' : 'default'"
              data-testid="open-enemy-target-modal"
              @click="showEnemyTargetModal = true"
            >{{ bossCompactSummary.isBossLinked ? '查看目标' : 'Boss 设置' }}</NButton>
          </div>

          <NButton
            class="left-sec-btn workbench-action-button card-battle-cta"
            size="small"
            data-testid="open-calculation-config"
            :disabled="optimizerStore.isBusy"
            @click="showCalculationConfig = true"
          >
            <template #icon><CheckSquare :size="15" /></template>
            <span>配置技能循环与目标</span>
            <ArrowRight :size="14" class="workbench-action-arrow" aria-hidden="true" />
          </NButton>
        </div>
      </section>
    </aside>

    <main class="workbench-center workbench-column">
      <!-- 顶部卡片：驱动盘优化（方案 A：卡头独立计算配置，中间行 4 件套 + 2 件套 + 右侧等高独立大执行块，底部通栏状态槽，全状态 0 跳动） -->
      <section class="workbench-card workbench-section optimizer-constraint-panel card-opt-top">
        <div class="panel-header workbench-section-header opt-top-head">
          <div class="workbench-card-title-group">
            <SlidersHorizontal :size="15" class="workbench-card-title-icon" aria-hidden="true" />
            <h2 class="panel-title">驱动盘优化</h2>
          </div>
          <div class="opt-top-actions">
            <NButton
              class="workbench-action-button workbench-action-button--optimizer"
              size="small"
              data-testid="open-optimizer-config"
              @click="showOptimizerConfig = true"
            >
              <template #icon><SlidersHorizontal :size="14" /></template>
              计算配置
            </NButton>
          </div>
        </div>

        <div class="workbench-section-body opt-top-body">
          <div class="opt-set-grid" data-layout-surface="optimizer-set-fields">
            <div class="opt-set-box" data-layout-field="four-piece-sets">
              <div class="opt-set-head">
                <span>限定 4 件套</span>
                <NButton class="optimizer-set-select-button" size="tiny" @click="openFourPieceSetModal">选择</NButton>
              </div>
              <div ref="fourPieceChipsEl" class="opt-set-chips" aria-live="polite">
                <template v-if="selectedOptimizerSets.length">
                  <span v-for="set in visibleFourPieceSets" :key="set.id" class="selected-set-chip selected-set-chip-with-icon">
                    <img :src="thumbnailForDriveDiscSet(set)" alt="" loading="lazy" decoding="async">
                    <span>{{ labelOf(set) }}</span>
                  </span>
                  <NTooltip v-if="hiddenFourPieceSets.length" trigger="hover">
                    <template #trigger>
                      <button
                        type="button"
                        class="set-chip-more"
                        :aria-label="`还有 ${hiddenFourPieceSets.length} 套限定 4 件套`"
                        @click="openFourPieceSetModal"
                      >
                        +{{ hiddenFourPieceSets.length }}
                      </button>
                    </template>
                    {{ selectedOptimizerSets.map(labelOf).join("、") }}
                  </NTooltip>
                </template>
                <span v-else class="selected-set-empty">未选择限定 4 件套</span>
              </div>
            </div>

            <div class="opt-set-box" data-layout-field="two-piece-sets">
              <div class="opt-set-head">
                <span>额外 2 件套</span>
                <span class="optimizer-set-head-actions">
                  <NButton v-if="optimizerStore.twoPieceSetIds.length" size="tiny" text @click="clearTwoPieceSetLimits">清空</NButton>
                  <NButton class="optimizer-set-select-button" size="tiny" @click="openTwoPieceSetModal">选择</NButton>
                </span>
              </div>
              <div ref="twoPieceChipsEl" class="opt-set-chips" aria-live="polite">
                <span v-if="!selectedTwoPieceSets.length" class="selected-set-empty">自动匹配任意 2 件套</span>
                <template v-else>
                  <span v-for="set in visibleTwoPieceSets" :key="set.id" class="selected-set-chip selected-set-chip-with-icon selected-set-chip--removable">
                    <img :src="thumbnailForDriveDiscSet(set)" alt="" loading="lazy" decoding="async">
                    <span>{{ labelOf(set) }}</span>
                    <button type="button" class="selected-set-remove" :aria-label="`移除 ${labelOf(set)}`" @click="removeTwoPieceSet(set.id)">
                      <X :size="12" />
                    </button>
                  </span>
                  <NTooltip v-if="hiddenTwoPieceSets.length" trigger="hover">
                    <template #trigger>
                      <button
                        type="button"
                        class="set-chip-more"
                        :aria-label="`还有 ${hiddenTwoPieceSets.length} 套额外 2 件套`"
                        @click="openTwoPieceSetModal"
                      >
                        +{{ hiddenTwoPieceSets.length }}
                      </button>
                    </template>
                    {{ selectedTwoPieceSets.map(labelOf).join("、") }}
                  </NTooltip>
                </template>
              </div>
            </div>

            <div class="opt-cta-cell">
              <NButton
                v-if="!optimizerStore.isBusy"
                class="optimizer-action-button optimizer-action-button--start"
                :class="{ 'is-rerun': optimizerNeedsRerun }"
                type="primary"
                data-testid="start-optimization-btn"
                :disabled="!canTriggerOptimization"
                @click="handleStartOptimizationClick"
              >
                <template #icon>
                  <svg
                    class="optimizer-cta-disc-icon"
                    width="15"
                    height="15"
                    viewBox="0 0 16 16"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.5"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="8" cy="8" r="6" />
                    <circle cx="8" cy="8" r="2" />
                    <path d="M8 2v1.6M14 8h-1.6M8 14v-1.6M2 8h1.6" />
                  </svg>
                </template>
                {{ optimizerPrimaryActionLabel }}
              </NButton>
              <NButton
                v-else
                type="error"
                class="optimizer-action-button optimizer-action-button--cancel"
                data-testid="cancel-optimization-btn"
                @click="optimizerStore.cancel"
              >
                <template #icon><Square :size="13" /></template>
                取消优化
              </NButton>
            </div>
          </div>

          <!-- 固定 28~32px 单行通栏状态与进度槽（全状态 0 跳动） -->
          <div
            class="opt-status-slot"
            :class="{
              'is-running': optimizerStore.isBusy,
              'is-error': !optimizerStore.isBusy && Boolean(optimizerStore.error),
              'is-warn': !optimizerStore.isBusy && !optimizerStore.error && (optimizerStore.resultsAreProvisional || showExpiredNotice || optimizerResultsAreStale || optimizerInventoryStale || !canTriggerOptimization),
            }"
            data-testid="optimizer-status-slot"
            :data-status="optimizerUiStatus"
            role="status"
            aria-live="polite"
            :title="optimizerGuidance || undefined"
          >
            <template v-if="optimizerStore.isBusy">
              <span class="opt-status-text">
                <strong>{{ optimizerStatusSummary }}</strong>
              </span>
              <div
                class="opt-progress-bar"
                role="progressbar"
                aria-valuemin="0"
                aria-valuemax="100"
                :aria-valuenow="optimizerProgressIndeterminate ? undefined : Math.round(optimizerProgressPercent)"
                :aria-valuetext="optimizerProgressIndeterminate ? optimizerStatusSummary : undefined"
                :aria-label="optimizerStatusSummary"
              >
                <div
                  class="opt-progress-fill"
                  :class="{ 'is-indeterminate': optimizerProgressIndeterminate }"
                  :style="optimizerProgressIndeterminate ? undefined : optimizerProgressFillStyle"
                />
              </div>
              <span class="opt-elapsed">{{ optimizerProgressPrimaryText }} · {{ optimizerElapsed }}</span>
            </template>

            <template v-else-if="optimizerStore.error">
              <span class="opt-status-text optimizer-error-state" role="alert" :title="optimizerStore.error">
                <AlertCircle :size="14" aria-hidden="true" />
                <span>{{ optimizerStore.error }}</span>
              </span>
              <NButton size="tiny" text type="error" @click="showOptimizerErrorDetail = true">查看详情</NButton>
            </template>

            <template v-else-if="optimizerStore.resultsAreProvisional">
              <span class="opt-status-text" data-testid="optimizer-provisional-notice">
                搜索未完成，当前为临时结果，完整结果出来后可保存或锁定。
              </span>
              <NButton v-if="buildStore.discMode !== 'optimized'" size="tiny" text type="primary" @click="buildStore.selectOptimizedRank(1)">
                查看当前方案
              </NButton>
            </template>

            <template v-else-if="showExpiredNotice">
              <span class="opt-status-text" data-testid="optimizer-results-expired-notice">
                上次优化结果已失效，已切换到“自选”，点击「重新优化」生成新方案。
              </span>
              <button type="button" class="opt-status-dismiss" aria-label="关闭提示" @click="expiredNoticeDismissed = true">
                <X :size="13" />
              </button>
            </template>

            <template v-else-if="!canTriggerOptimization && optimizerBlockedReason">
              <span class="opt-status-text" data-testid="optimizer-blocked-notice">
                {{ optimizerBlockedReason }}
              </span>
              <span class="opt-status-pill">待完善</span>
            </template>

            <template v-else-if="optimizerInventoryStale || optimizerResultsAreStale">
              <span class="opt-status-text">
                {{ optimizerInventoryStale ? '驱动盘使用限制已更新，需重新优化。当前结果仍可查看和计算。' : '配置已更新，需重新优化' }}
              </span>
              <span class="opt-status-pill">需重跑</span>
            </template>

            <template v-else-if="optimizerProgressVisible || restoredResultsNoteText">
              <span class="opt-status-text" :data-testid="restoredResultsNoteText && !optimizerProgressVisible ? 'optimizer-restored-results-note' : undefined">
                {{ optimizerProgressVisible ? optimizerStatusSummary : restoredResultsNoteText }}
              </span>
              <span class="opt-status-pill">{{ optimizerProgressVisible ? optimizerElapsed : '已恢复' }}</span>
            </template>

            <template v-else>
              <span class="opt-status-text">
                <template v-if="optimizerConstraintChips.length">
                  <span v-for="chip in optimizerConstraintChips" :key="chip?.key" class="opt-constraint-inline-chip">{{ chip?.label }}</span>
                </template>
                <span v-else>就绪 · 可调整套装或计算配置后开始优化</span>
              </span>
              <span class="opt-status-pill">待优化</span>
            </template>
          </div>
        </div>
      </section>

      <!-- 底部卡片：驱动盘方案（统一顶行指标 + 固定 38px 模式槽 + 6 槽左右分栏 116px） -->
      <section class="workbench-card workbench-section drive-disc-workbench-panel card-discs">
        <div class="panel-header workbench-section-header">
          <div class="disc-head-left">
            <div class="workbench-card-title-group">
              <Disc3 :size="16" class="workbench-card-title-icon" aria-hidden="true" />
              <h2 class="panel-title">驱动盘方案</h2>
            </div>
            <NPopover
              v-if="reservationUiEnabled"
              v-model:show="restrictionHelpOpen"
              trigger="hover"
              placement="bottom-start"
              :show-arrow="false"
            >
              <template #trigger>
                <button
                  type="button"
                  class="help-pill-btn"
                  data-testid="disc-restriction-help"
                  aria-label="驱动盘锁定与排除说明"
                  @click="restrictionHelpOpen = !restrictionHelpOpen"
                >
                  <span class="q-dot" aria-hidden="true">?</span>
                  <span>锁/排说明</span>
                </button>
              </template>
              <div class="disc-help-popover-body" aria-label="驱动盘使用限制说明">
                <div class="disc-help-row">
                  <span class="restriction-hint-button restriction-hint-button-lock" aria-hidden="true">
                    <LockKeyhole :size="12" />
                  </span>
                  <span><strong>锁定：</strong>自动优化时只供当前角色使用，其他角色会自动排除。</span>
                </div>
                <div v-if="exclusionUiEnabled" class="disc-help-row">
                  <span class="restriction-hint-button restriction-hint-button-exclusion" aria-hidden="true">
                    <Ban :size="12" />
                  </span>
                  <span><strong>排除：</strong>当前角色下次优化跳过此盘，不影响其他角色、手动方案或已有套装。</span>
                </div>
              </div>
            </NPopover>
          </div>
          <div class="toolbar drive-disc-action-toolbar">
            <NButton class="drive-disc-save-btn" size="small" :disabled="!canSaveCurrentScheme" @click="openSaveCurrentLoadout">
              <template #icon><Save :size="14" /></template>
              存为套装
            </NButton>
            <NButton class="drive-disc-analysis-btn" size="small" data-testid="open-drive-disc-analysis" :disabled="!selectedDriveDiscs.length" @click="showDriveDiscAnalysis = true">
              <template #icon><LineChart :size="15" /></template>
              词条分析
            </NButton>
          </div>
        </div>

        <div class="workbench-section-body section-band drive-disc-panel-body">
          <div class="drive-disc-source-bar">
            <div class="drive-disc-source-row" role="group" aria-label="驱动盘方案来源">
              <WorkbenchSegmentedControl
                class="drive-disc-source-options"
                :model-value="buildStore.discMode"
                :options="driveDiscModeOptions.map(option => ({ ...option, disabled: option.value === 'optimized' && !optimizerStore.resultSchemes.length }))"
                aria-label="驱动盘方案来源"
                @update:model-value="value => buildStore.setDiscMode(value as any)"
              />
            </div>

            <div v-if="!selectedDriveDiscs.length" class="drive-disc-analysis-strip">
              <span>未选择驱动盘</span>
            </div>
            <OptimizerResultSelector
              v-else
              class="drive-disc-inline-score"
              compact
              :model-value="buildStore.discMode === 'optimized' ? buildStore.selectedOptimizedRank : 0"
              :results="buildStore.discMode === 'optimized' ? topOptimizedResultSchemes : []"
              :current-score="unifiedDisplayScore"
              :reference-score="optimizerReferenceScore"
              :stale="buildStore.discMode === 'optimized' && optimizerResultsAreStale"
              :show-rank="false"
              :show-controls="false"
              :show-score="false"
              :show-percentage="showDriveDiscComparisonPercentage"
              :score-label="isLuminescenceScore ? '队伍异常评分' : '评分'"
              :score-suffix="currentScoreSuffix"
              :score-digits="isLuminescenceScore ? 3 : 0"
              :effective-substat-counts="effectiveDriveDiscSubstats"
            />
          </div>

          <!-- 固定 38px 模式控制栏（自选 / 已有套装 / 优化结果严格同高） -->
          <div class="mode-control-slot" data-testid="disc-mode-control-slot">
            <div v-if="buildStore.discMode === 'manual'" class="mode-manual-bar">
              <span class="mode-manual-summary">
                <strong>已装备 {{ selectedDriveDiscs.length }}/6 盘</strong>
                <span>{{ equippedSetCompositionText }}</span>
              </span>
              <span class="mode-manual-tip">点击下方槽位可更换</span>
            </div>

            <div v-else-if="buildStore.discMode === 'loadout'" class="mode-loadout-wrap">
              <NSelect
                :value="selectedLoadout?.id ?? ''"
                :options="loadoutOptions"
                size="small"
                filterable
                @update:value="buildStore.selectLoadout(String($event ?? ''))"
              />
              <div class="mode-loadout-meta">
                <span v-if="hasMismatchedLoadoutSelection" class="wb-pill wb-pill--warn loadout-agent-mismatch-alert" title="当前保存的套装不属于该角色，请重新选择该角色的套装。">
                  当前保存的套装不属于该角色
                </span>
                <template v-else-if="selectedLoadout">
                  <span class="mode-loadout-sets" :title="equippedSetCompositionText">{{ equippedSetCompositionText }}</span>
                  <span class="wb-pill" :class="selectedDriveDiscs.length === 6 ? 'wb-pill--ok' : 'wb-pill--warn'">
                    {{ selectedDriveDiscs.length === 6 ? '完整 6/6' : `缺 ${6 - selectedDriveDiscs.length} 盘` }}
                  </span>
                </template>
                <span v-else class="mode-loadout-sets">选择已保存的套装预设</span>
              </div>
            </div>

            <OptimizerResultSelector
              v-else
              class="mode-opt-bar"
              bar-mode
              :show-metrics="false"
              :model-value="buildStore.selectedOptimizedRank"
              :results="topOptimizedResultSchemes"
              :stale="optimizerResultsAreStale"
              :score-label="isLuminescenceScore ? '队伍异常评分' : '评分'"
              :score-suffix="currentScoreSuffix"
              :score-digits="isLuminescenceScore ? 3 : 0"
              :effective-substat-counts="effectiveDriveDiscSubstats"
              @update:model-value="buildStore.selectOptimizedRank"
            >
              <template #middle>
                <span
                  v-if="hasActiveEquippedSetEffects"
                  class="actual-4pc-pill actual-set-composition-pill"
                  :title="equippedSetCompositionText"
                >
                  <img
                    v-if="selectedOptimizedFourPieceSet"
                    :src="thumbnailForDriveDiscSet(selectedOptimizedFourPieceSet)"
                    alt=""
                    loading="lazy"
                    decoding="async"
                  >
                  <span class="actual-set-composition-text">{{ equippedSetCompositionText }}</span>
                </span>
              </template>
              <template v-if="reservationUiEnabled" #rank-actions>
                <NButton
                  size="tiny"
                  type="primary"
                  secondary
                  data-testid="lock-optimized-scheme"
                  :loading="schemeReservationBusy"
                  :disabled="optimizerStore.resultsAreProvisional || !selectedSchemeCanBeLocked || schemeReservationBusy"
                  :title="selectedSchemeIsLocked ? '解除当前方案六张盘对当前角色的专属锁定' : '将当前方案六张盘锁定给当前角色'"
                  @click="toggleSelectedSchemeReservation"
                >
                  <template #icon><UnlockKeyhole v-if="selectedSchemeIsLocked" :size="14" /><LockKeyhole v-else :size="14" /></template>
                  {{ selectedSchemeIsLocked ? '一键解锁' : '一键锁定' }}
                </NButton>
              </template>
            </OptimizerResultSelector>
          </div>

          <div class="drive-disc-slot-grid">
            <DriveDiscSlotCard
              v-for="row in selectedDriveDiscRows"
              :key="row.slot"
              :slot="row.slot"
              :disc="row.disc"
              :drive-disc-sets="catalogStore.displayDriveDiscSets"
              :meta="catalogStore.meta"
              :agents="catalogStore.displayAgents"
              :target-agent-id="buildStore.agentId"
              :interactive="buildStore.discMode === 'manual'"
              :show-reservation="reservationUiEnabled"
              :reservation-action="reservationUiEnabled"
              :reservation-busy="schemeReservationBusy"
              :show-exclusion="exclusionUiEnabled"
              :exclusion-action="exclusionUiEnabled"
              :exclusion-busy="schemeReservationBusy"
              stat-layout="vertical"
              @select="openManualDiscPicker"
              @toggle-reservation="toggleSchemeDiscReservation"
              @toggle-exclusion="toggleSchemeDiscExclusion"
            />
          </div>
        </div>
      </section>
    </main>

    <WorkbenchResultColumn
      :summary-context-key="summaryContextKey"
      :is-luminescence-score="isLuminescenceScore"
      :selected-agent="selectedAgent"
      :selected-skill-catalog="selectedSkillCatalog"
      @open-luminescence="showLuminescenceModal = true"
    />
  </section>
  </div>

  <!-- 空队单人优化确认弹窗（仅未配置任何队友及队友增益时提示一次） -->
  <NModal
    :show="showLegacyTeammateResetModal"
    preset="card"
    title="整理旧版多队友配置"
    class="calculation-modal"
    style="width: min(480px, calc(100vw - 24px)); max-width: 480px"
    data-testid="legacy-teammate-reset-modal"
    :mask-closable="!legacyTeammateResetBusy"
    :close-on-esc="!legacyTeammateResetBusy"
    :closable="!legacyTeammateResetBusy"
    @update:show="value => { if (!value) cancelLegacyTeammateReset() }"
  >
    <p class="empty-team-modal-copy">
      当前角色的旧版配置包含超过 2 名队友。整理并进入后，将保留自身与自身音擎增益，并清空其余旧队友与环境勾选项。
    </p>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton data-testid="legacy-teammate-reset-cancel" :disabled="legacyTeammateResetBusy" @click="cancelLegacyTeammateReset">先返回</NButton>
        <NButton type="primary" data-testid="legacy-teammate-reset-confirm" :loading="legacyTeammateResetBusy" @click="confirmLegacyTeammateReset">整理旧配置并进入</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    v-model:show="showEmptyTeamModal"
    preset="card"
    title="尚未配置队友"
    class="calculation-modal"
    style="width: min(460px, calc(100vw - 24px)); max-width: 460px"
    data-testid="empty-team-confirm-modal"
  >
    <p class="empty-team-modal-copy">
      当前未选择队友或队友增益，继续优化将按单人面板计算驱动盘方案。
    </p>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer empty-team-footer">
        <NButton @click="showEmptyTeamModal = false">取消</NButton>
        <span class="toolbar">
          <NButton data-testid="empty-team-continue" @click="handleEmptyTeamContinueRun">不带队友，继续优化</NButton>
          <NButton type="primary" data-testid="empty-team-go-config" @click="handleEmptyTeamGoConfig">去配置队友</NButton>
        </span>
      </div>
    </template>
  </NModal>

  <!-- 耀变队伍评分参数独立弹窗 -->
  <NModal
    v-model:show="showLuminescenceModal"
    preset="card"
    title="队伍评分参数"
    class="calculation-modal"
    style="width: min(500px, calc(100vw - 24px)); max-width: 500px"
    data-testid="luminescence-param-modal"
  >
    <div v-if="activeLuminescenceEvent" class="section-band" data-layout-surface="luminescence-params">
      <NAlert v-if="!luminescenceParametersValid" type="error" :show-icon="false">
        请先填写有效的队友初始攻击力和耀变伤害占比。
      </NAlert>
      <LuminescenceParameterFields
        :event="activeLuminescenceEvent"
        :disabled="optimizerStore.isBusy"
        variant="compact"
        @update="updateLuminescenceParameters"
      />
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton type="primary" @click="showLuminescenceModal = false">完成</NButton>
      </div>
    </template>
  </NModal>

  <!-- 优化错误详情弹窗（避免长报错破坏中栏固定高度） -->
  <NModal
    v-model:show="showOptimizerErrorDetail"
    preset="card"
    title="优化失败详情"
    class="calculation-modal"
    style="width: min(500px, calc(100vw - 24px)); max-width: 500px"
  >
    <NAlert type="error" :show-icon="false">{{ optimizerStore.error }}</NAlert>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton type="primary" @click="showOptimizerErrorDetail = false">关闭</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    v-model:show="showEnemyTargetModal"
    preset="card"
    title="Boss / 敌方效果"
    class="calculation-modal"
    style="width: min(500px, calc(100vw - 24px)); max-width: 500px"
    data-testid="enemy-target-modal"
  >
    <div class="calculation-modal-body ui-layout-scope" data-layout-surface="enemy-target">
      <EnemyTargetConfigPanel
        class="workbench-enemy-modal-panel"
        :target-config="effectiveTargetConfig"
        :meta="catalogStore.meta"
        :damage-element="currentDamageElement"
        :linked-boss="activeLinkedBoss"
        hide-header
        @update:target-config="updateTargetConfig"
        @change-boss="openBossFromTargetModal"
        @detach-boss="detachLinkedBossTarget"
      />
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton type="primary" @click="showEnemyTargetModal = false">完成</NButton>
      </div>
    </template>
  </NModal>

  <DriveDiscPickerModal
    v-if="reservationUiEnabled"
    v-model:show="showManualDiscPicker"
    :slot="activeManualDiscSlot"
    :discs="inventoryStore.driveDiscs"
    :selected-id="buildStore.manualDriveDiscIdsBySlot[String(activeManualDiscSlot)] ?? ''"
    :drive-disc-sets="catalogStore.displayDriveDiscSets"
    :meta="catalogStore.meta"
    :agents="catalogStore.displayAgents"
    :target-agent-id="buildStore.agentId"
    show-reservation
    :show-exclusion="exclusionUiEnabled"
    @select="selectManualDriveDisc"
    @clear="clearManualDriveDiscSlot"
  />
  <NModal v-else v-model:show="showManualDiscPicker" preset="card" :title="manualDiscPickerTitle" class="calculation-modal" style="width: min(1020px, calc(100vw - 24px)); max-width: 1020px">
    <div class="section-band calculation-modal-body manual-disc-picker ui-layout-scope" data-layout-surface="manual-drive-disc-picker">
      <div class="manual-disc-picker-head">
        <span class="manual-disc-picker-head-copy">
          <span>只显示当前号位的已有驱动盘</span>
          <NTag round size="small">{{ filteredManualDiscOptions.length }} 件可选</NTag>
        </span>
        <span class="manual-disc-picker-head-actions">
          <WorkbenchSegmentedControl
            v-if="manualDiscCanSortByEffective"
            :model-value="manualDiscSortMode"
            :options="[{ label: '有效词条优先', value: 'effective' }, { label: '按套装', value: 'set' }]"
            aria-label="驱动盘排序方式"
            @update:model-value="manualDiscSortMode = $event === 'set' ? 'set' : 'effective'"
          />
          <NButton v-if="manualDiscHasActiveFilters" size="tiny" @click="clearManualDiscFilters">清空筛选</NButton>
        </span>
      </div>
      <div class="manual-disc-filter-row ui-field-grid ui-field-grid--comfortable" data-layout-surface="manual-drive-disc-filters">
        <div class="metric" data-layout-field>
          <dt>套装</dt>
          <dd>
            <NSelect
              class="manual-disc-set-select"
              :value="manualDiscSetFilterIds"
              :options="manualDiscSetFilterOptions"
              :filter="filterSelectOption"
              :render-label="renderManualDiscSetLabel"
              max-tag-count="responsive"
              multiple
              filterable
              clearable
              placeholder="请选择套装"
              @update:value="updateManualDiscSetFilter"
            />
          </dd>
        </div>
        <div class="metric" data-layout-field>
          <dt>主词条</dt>
          <dd>
            <NSelect
              :value="manualDiscMainStatFilter"
              :options="manualDiscMainStatFilterOptions"
              clearable
              @update:value="manualDiscMainStatFilter = String($event ?? '')"
            />
          </dd>
        </div>
        <div class="metric" data-layout-field>
          <dt>搜索</dt>
          <dd><NInput v-model:value="manualDiscSearch" clearable placeholder="套装、属性、序号" /></dd>
        </div>
      </div>

      <div v-if="filteredManualDiscOptions.length" class="manual-disc-option-list">
        <button
          v-for="disc in pagedManualDiscOptions"
          :key="disc.id"
          type="button"
          class="manual-disc-option"
          :class="{ active: buildStore.manualDriveDiscIdsBySlot[String(activeManualDiscSlot)] === disc.id }"
          @click="selectManualDriveDisc(disc)"
        >
          <div class="manual-disc-vinyl-left">
            <div class="manual-disc-vinyl-head">
              <span class="manual-disc-slot-badge">{{ disc.partition }}</span>
              <strong class="manual-disc-set-title">{{ driveDiscSetName(disc) }}</strong>
              <span class="manual-disc-rarity-lvl">{{ driveDiscRarityLevelText(disc) }}</span>
            </div>
            <div class="manual-disc-vinyl-main">
              <img :src="driveDiscSetIcon(disc)" alt="" loading="lazy" decoding="async">
              <div class="manual-disc-main-copy">
                <small>{{ manualDiscMainStatLabel(disc) }}</small>
                <strong class="num">{{ manualDiscMainStatValue(disc) || driveDiscStatText(disc.mainStat) }}</strong>
              </div>
            </div>
            <div class="manual-disc-option-tags">
              <em v-if="manualDiscCanSortByEffective" class="manual-disc-effective" :title="`当前角色的有效副词条 ${manualDiscEffectiveRolls(disc)} 条（含强化次数）`">有效 {{ manualDiscEffectiveRolls(disc) }}</em>
              <span v-if="disc.source?.sequence" class="manual-disc-seq-chip">#{{ disc.source.sequence }}</span>
            </div>
          </div>
          <span class="manual-disc-vinyl-divider" aria-hidden="true"></span>
          <div class="manual-disc-option-stat">
            <span
              v-for="(row, idx) in manualDiscSubStatRows(disc)"
              :key="`${disc.id}-${row.stat}-${idx}`"
              class="manual-disc-sub-row"
              :class="{ 'is-important': row.important }"
            >
              <span class="manual-disc-sub-label">{{ row.label }}</span>
              <span class="manual-disc-sub-roll num">{{ row.rolls ? ` ${row.rolls}` : "" }}</span>
              <span class="manual-disc-sub-val num">{{ ` ${row.value}` }}</span>
            </span>
            <span v-if="!manualDiscSubStatRows(disc).length" class="manual-disc-sub-empty">-</span>
          </div>
        </button>
      </div>
      <DriveDiscPickerEmpty v-else :has-slot-discs="manualDiscSlotDiscs.length > 0" @clear-filters="clearManualDiscFilters" />
      <DriveDiscPagination v-if="filteredManualDiscOptions.length" v-model:page="manualDiscPage" :total="filteredManualDiscOptions.length" :page-size="manualDiscPageSize" />
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <span class="modal-summary">{{ activeManualDiscSlot ? `${activeManualDiscSlot} 号位` : "未选择槽位" }}</span>
        <span class="toolbar">
          <NButton
            type="error"
            :disabled="!buildStore.manualDriveDiscIdsBySlot[String(activeManualDiscSlot)]"
            @click="clearManualDriveDiscSlot"
          >
            卸下此槽位
          </NButton>
          <NButton @click="showManualDiscPicker = false">关闭</NButton>
        </span>
      </div>
    </template>
  </NModal>

  <NModal
    v-if="reservationUiEnabled"
    v-model:show="showSchemeReservationConflict"
    preset="card"
    :title="schemeRestrictionConfirmMode.title"
    class="calculation-modal"
    style="width: min(680px, calc(100vw - 24px)); max-width: 680px"
  >
    <div class="section-band">
      <NAlert type="warning" :show-icon="false">
        {{ schemeRestrictionConfirmMode.copy }}
      </NAlert>
      <div class="scheme-reservation-conflict-list">
        <div v-for="conflict in schemeReservationConflicts" :key="`${conflict.kind ?? 'reservation'}-${conflict.discId}`" class="scheme-reservation-conflict-row">
          <div>
            <strong>{{ driveDiscSetName(schemeConflictDisc(conflict)) }} · {{ schemeConflictDisc(conflict)?.partition }}号位</strong>
            <span>{{ driveDiscStatText(schemeConflictDisc(conflict)?.mainStat) }}</span>
          </div>
          <span v-if="conflict.kind === 'excluded-current'">已被{{ agentNameForId(conflict.requestedAgentId) }}主动排除</span>
          <span v-else>{{ agentNameForId(conflict.currentAgentId) }} → {{ agentNameForId(conflict.requestedAgentId) }}</span>
        </div>
      </div>
    </div>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <NButton :disabled="schemeReservationBusy" @click="showSchemeReservationConflict = false">取消</NButton>
        <NButton type="primary" :loading="schemeReservationBusy" @click="confirmSchemeReservationTransfer">{{ schemeRestrictionConfirmMode.action }}</NButton>
      </div>
    </template>
  </NModal>

  <NModal
    :show="showSaveLoadoutModal"
    preset="card"
    :title="saveLoadoutTitle"
    class="calculation-modal"
    style="width: min(560px, calc(100vw - 24px)); max-width: 560px"
    data-testid="save-loadout-modal"
    :mask-closable="!saveLoadoutBusy"
    :close-on-esc="!saveLoadoutBusy"
    :closable="!saveLoadoutBusy"
    @update:show="updateSaveLoadoutModalVisibility"
  >
    <div class="section-band ui-layout-scope" data-layout-surface="save-loadout">
      <div class="metric" data-layout-field>
        <dt>套装名称</dt>
        <dd><NInput v-model:value="loadoutNameDraft" clearable placeholder="输入套装名称" :disabled="saveLoadoutBusy" /></dd>
      </div>
      <div v-if="saveLoadoutSummaryText || saveLoadoutMissingSlots.length" class="save-loadout-summary">
        <NTag v-if="saveLoadoutMissingSlots.length" type="warning" size="small" round>
          缺失 {{ saveLoadoutMissingSlots.join('、') }} 号位
        </NTag>
        <span v-if="saveLoadoutSummaryText" class="save-loadout-summary-text">{{ saveLoadoutSummaryText }}</span>
      </div>
    </div>
    <NAlert
      v-if="saveLoadoutError"
      class="save-loadout-error"
      type="error"
      title="套装未保存"
      data-testid="save-loadout-error"
    >
      {{ saveLoadoutError }}
    </NAlert>
    <template #footer>
      <div class="drawer-footer calculation-modal-footer">
        <span class="modal-summary">保存后会更新驱动盘页中的套装预设</span>
        <span class="toolbar">
          <NButton data-testid="cancel-save-loadout" :disabled="saveLoadoutBusy" @click="closeSaveLoadoutModal">取消</NButton>
          <NButton
            type="primary"
            data-testid="confirm-save-loadout"
            :loading="saveLoadoutBusy"
            :disabled="saveLoadoutBusy || !saveLoadoutDiscCount"
            @click="saveLoadoutFromModal"
          >
            保存套装
          </NButton>
        </span>
      </div>
    </template>
  </NModal>

  <OptimizerSetChoiceModal
    v-model:show="showFourPieceSetModal"
    title="选择限定 4 件套（可多选）"
    :sets="optimizerSetChoices"
    :initial-ids="fourPieceSetModalInitialIds"
    :committed-ids="optimizerStore.fourPieceSetIds"
    :describe="twoPieceSetEffectText"
    require-selection
    empty-summary="至少选择一套 4 件套"
    :selected-summary="count => `已选择 ${count} 套`"
    @apply="applyFourPieceSetModalSelection"
  />

  <OptimizerSetChoiceModal
    v-model:show="showTwoPieceSetModal"
    title="选择额外 2 件套"
    :sets="optimizerSetChoices"
    :initial-ids="twoPieceSetModalInitialIds"
    :committed-ids="optimizerStore.twoPieceSetIds"
    :describe="twoPieceSetEffectText"
    empty-summary="自动匹配任意 2 件套"
    :selected-summary="count => `已选择 ${count} 个额外 2 件套`"
    @apply="applyTwoPieceSetModalSelection"
  />

  <BuffPickerModal
    v-model:show="showBuffPicker"
    :scope="buffPickerScope"
    :initial-team-target="buffPickerInitialTeamTarget"
    :agent-summary="characterModalSummary"
    :modal-title="buffPickerModalTitle"
    :allowed-categories="buffPickerAllowedCategories"
    :initial-tab="buffPickerInitialTab"
    :include-skills-tab="buffPickerIncludeSkillsTab"
    :skill-level-controls="skillLevelControls"
    :buffs="catalogStore.combatBuffs"
    :selected-ids="buildStore.activeBuffIds(catalogStore.meta)"
    :default-ids="buildStore.defaultBuffIds(catalogStore.meta)"
    :added-buffs="buildStore.addedBuffs"
    :runtime-inputs="buildStore.runtimeInputs"
    :buff-picker-state="buildStore.buffPickerState"
    :reset-notice="buffPickerResetNotice"
    :meta="catalogStore.meta"
    :drive-disc-sets="catalogStore.displayDriveDiscSets"
    :agent-id="buildStore.agentId"
    :core-skill-level="String(buildStore.coreSkillLevel)"
    :cinema-level="buildStore.cinemaLevel"
    :potential-level="buildStore.potentialLevel"
    :w-engine-id="buildStore.wEngineId"
    :w-engine-modification-level="buildStore.wEngineModificationLevel"
    :in-combat-panel="buildStore.result?.inCombat?.panel"
    :teammate-sources="teammateSources"
    :save="applyBuffs"
    :out-of-combat-panel="buildStore.result?.outOfCombat?.panel"
    :target-config="buildStore.targetConfig"
    :damage-element="currentDamageElement"
    :next-step-label="buffPickerNextStepLabel"
    :advance-next="advanceFromBuffPicker"
  />

  <CalculationConfigModal
    v-model:show="showCalculationConfig"
    :damage-config="buildStore.damageConfig"
    :skill-catalog="selectedSkillCatalog"
    :skill-levels="buildStore.skillLevels"
    :meta="catalogStore.meta"
    :agent="selectedAgent"
    :cinema-level="buildStore.cinemaLevel"
    :potential-level="buildStore.potentialLevel"
    :combat-effects="buildStore.result?.inCombat?.activeEffects ?? []"
    :release-context="{ inCombatPanel: buildStore.result?.inCombat?.panel, outOfCombatPanel: buildStore.result?.outOfCombat?.panel, outOfCombatBaseAtk: buildStore.result?.outOfCombat?.base?.atk, coreSkillLevel: buildStore.coreSkillLevel, luminescenceDamageMultiplier: currentLuminescenceDamageMultiplier, teamAnomalyDamageMultiplier: currentTeamAnomalyDamageMultiplier }"
    :source-snapshot-provider="anomalySourceSnapshotForAgent"
    :target-config="effectiveTargetConfig"
    :linked-boss="activeLinkedBoss"
    :damage-element="currentDamageElement"
    :save-handler="saveCalculationAndTargetConfig"
    @change-boss="openBossFromCalculationModal"
    @save="saveCalculationConfig"
  />

  <OptimizerConfigModal
    v-model:show="showOptimizerConfig"
    :optimizer-config="optimizerStore.settings"
    :optimizer-algorithm-options="optimizerAlgorithmOptions"
    :main-stat-options-by-slot="mainStatOptionsBySlot"
    :minimum-stats="minimumStats"
    :four-piece-runtime-buffs="fourPieceRuntimeBuffs"
    @save="saveOptimizerConfig"
  />

  <DriveDiscAnalysisModal
    v-model:show="showDriveDiscAnalysis"
    :catalog="catalogStore.catalog"
    :meta="catalogStore.meta"
    :input="driveDiscAnalysisInput"
  />
</template>

<style scoped>
.workbench-page-shell {
  min-width: 0;
}

/* 三栏画布：1580px 上限（左 360 / 中 780 / 右 416，两道 12px 间距，平滑无断层跳变） */
.workbench-merged-grid {
  display: grid;
  grid-template-columns: minmax(294px, 360fr) minmax(580px, 780fr) minmax(352px, 416fr);
  gap: 12px;
  align-items: start;
}

.workbench-left,
.workbench-center,
.workbench-right {
  min-width: 0;
}

.workbench-left {
  width: 100%;
  max-width: 100%;
  gap: calc(6px + 0.1875 * var(--wb-breath));
}

.workbench-center {
  gap: calc(10px + 0.25 * var(--wb-breath));
  container-type: inline-size;
  container-name: center-col;
}

.workbench-left > *,
.workbench-left .section-band,
.workbench-left .metric-grid,
.workbench-left .metric,
.workbench-left .chip-row {
  min-width: 0;
  max-width: 100%;
}

.workbench-left .section-band {
  grid-template-columns: minmax(0, 1fr);
  gap: 6px;
}

.workbench-step-title-group,
.workbench-card-title-group {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.workbench-card-title-icon {
  flex: 0 0 auto;
  color: var(--app-accent);
}

.workbench-step-badge {
  display: inline-grid;
  place-items: center;
  width: 20px;
  height: 20px;
  border-radius: 6px;
  background: var(--app-slot-bg);
  color: var(--app-slot-ink);
  font-family: var(--app-font-num);
  font-size: 11.5px;
  font-weight: 750;
  line-height: 1;
  flex: 0 0 auto;
}

.workbench-compact-head {
  padding: calc(8px + 0.1875 * var(--wb-breath)) 12px calc(5px + 0.125 * var(--wb-breath));
  gap: 8px;
}

.workbench-compact-body {
  display: flex;
  flex-direction: column;
  gap: calc(6px + 0.1875 * var(--wb-breath));
  padding: 0 12px calc(9px + 0.1875 * var(--wb-breath));
  min-width: 0;
}

.wb-pill {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  max-width: 100%;
  padding: 2px 7px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 650;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.wb-pill--warn {
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.wb-pill--ok {
  border-color: color-mix(in srgb, var(--app-green-strong) 38%, transparent);
  background: var(--app-green-soft);
  color: var(--app-green-strong);
}

.wb-gear-pills {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  flex-shrink: 0;
}

.wb-gear-pill {
  font: inherit;
  font-size: 11px;
  font-weight: 700;
  cursor: pointer;
  transition: border-color 0.12s ease, background-color 0.12s ease, color 0.12s ease;
}

.wb-gear-pill:hover:not(:disabled) {
  border-color: var(--app-blue-line);
  color: var(--app-text);
}

.wb-gear-pill:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.wb-gear-pill--active {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

/* ===== 左栏步骤 1：角色与装备 ===== */
.card-agent {
  flex: 0 0 auto;
}

.workbench-agent-hero {
  display: flex;
  flex-direction: column;
  gap: calc(5px + 0.0625 * var(--wb-breath));
  padding: calc(6px + 0.125 * var(--wb-breath)) 12px calc(7px + 0.125 * var(--wb-breath));
  border-bottom: 1px solid var(--app-border);
  background-color: var(--app-hero-bg);
  background-image:
    linear-gradient(122deg, transparent 0 72%, color-mix(in srgb, var(--app-accent) 9%, transparent) 72% 100%);
}

.workbench-agent-step-eyebrow {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.workbench-agent-body {
  display: flex;
  flex-direction: column;
  gap: calc(6px + 0.125 * var(--wb-breath));
  padding: calc(6px + 0.125 * var(--wb-breath)) 12px calc(8px + 0.125 * var(--wb-breath));
}

.workbench-left .build-profile-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 6px;
}

.workbench-left .build-profile-grid--potential {
  grid-template-columns: minmax(0, 0.84fr) minmax(0, 1.18fr) minmax(0, 1.12fr) minmax(0, 0.86fr);
  gap: 5px;
}

.workbench-left .build-profile-grid--potential :deep(.n-base-selection) {
  --n-padding-single: 0 20px 0 6px;
}

.workbench-left .build-profile-grid--potential :deep(.n-base-selection-label) {
  padding-left: 6px;
  padding-right: 18px;
}

.workbench-left .build-profile-grid--potential :deep(.n-base-selection-input),
.workbench-left .build-profile-grid--potential :deep(.n-base-selection-overlay) {
  padding-left: 6px;
  padding-right: 18px;
}

.workbench-left .build-profile-grid--potential :deep(.n-base-suffix) {
  right: 4px;
}

.workbench-left .build-profile-grid--potential :deep(.n-input__input-el) {
  padding-left: 6px;
  padding-right: 6px;
}

.workbench-left .build-profile-grid .compact-field-wide {
  grid-column: auto;
}

.workbench-w-engine-section {
  display: flex;
  flex-direction: column;
  gap: calc(6px + 0.125 * var(--wb-breath));
  padding-top: calc(7px + 0.1875 * var(--wb-breath));
  border-top: 1px solid var(--app-border);
}

.workbench-w-engine-inline-fields {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.compact-field--inline {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 6px;
}

.compact-field--inline > span {
  white-space: nowrap;
}

.agent-summary-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  width: 100%;
  min-height: calc(32px + 0.25 * var(--wb-breath));
  padding: 4px 9px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 12px;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.agent-summary-bar:not(:disabled):hover {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.agent-summary-bar:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.agent-summary-bar:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.agent-summary-text {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.agent-summary-text b {
  color: var(--app-text);
  font-family: var(--app-font-num);
  font-weight: 700;
}

.agent-summary-dot {
  color: var(--app-muted);
}

.agent-summary-action {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex: 0 0 auto;
  color: var(--app-blue-strong);
  font-weight: 650;
  white-space: nowrap;
}

/* ===== 左栏步骤 2：队伍配置 ===== */
.card-team {
  flex: 0 0 auto;
}

.workbench-inline-error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin: 0;
  padding: 5px 8px;
  border: 1px solid var(--app-red-line);
  border-radius: 7px;
  background: var(--app-red-soft);
  color: var(--app-red-strong);
  font-size: 12px;
}

.team-slots {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 7px;
}

.team-slot-btn {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 7px;
  width: 100%;
  height: calc(40px + 0.375 * var(--wb-breath));
  min-width: 0;
  padding: 5px 8px;
  border: 1px solid var(--app-border);
  border-radius: 9px;
  background: var(--app-panel-muted);
  color: var(--app-text);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, color 0.14s ease;
}

.team-slot-btn.is-empty {
  justify-content: center;
  border-style: dashed;
  border-color: var(--app-border-strong);
  background: transparent;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.team-slot-btn:not(:disabled):hover {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.team-slot-btn:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.team-slot-btn:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}

.team-slot-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.team-slot-copy strong {
  color: var(--app-text);
  font-size: 12.5px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.team-slot-copy small {
  color: var(--app-muted);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.left-sec-btn {
  width: 100%;
  height: calc(30px + 0.125 * var(--wb-breath));
  padding: 0 11px;
  border: 1px solid var(--app-blue-line);
  border-radius: 8px;
  background: color-mix(in srgb, var(--app-blue-soft) 68%, var(--app-panel));
  color: var(--app-blue-strong);
  font-size: 12.5px;
  font-weight: 700;
}

.left-sec-btn:not(.n-button--disabled):hover {
  border-color: var(--app-blue);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.left-sec-btn :deep(.n-button__content) {
  display: flex;
  flex: 1 1 auto;
  align-items: center;
  gap: 6px;
}

/* ===== 左栏步骤 3：环境与其他 Buff ===== */
.card-env {
  flex: 0 0 auto;
}

.card-env-body {
  display: grid;
  gap: 5px;
}

.env-mini-pills {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 5px;
}

.env-mini-pill {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 3px;
  min-width: 0;
  height: 22px;
  padding: 0 6px;
  line-height: 1.2;
  border: 1px solid var(--app-border);
  border-radius: 7px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.env-mini-pill:not(:disabled):hover {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
}

.env-mini-pill.is-active {
  border-color: color-mix(in srgb, var(--app-green) 42%, transparent);
  background: var(--app-green-soft);
}

.env-mini-pill-k {
  flex-shrink: 0;
  font-size: 10.5px;
  color: var(--app-muted);
  font-weight: 650;
}

.env-mini-pill strong {
  min-width: 0;
  font-size: 11px;
  font-weight: 700;
  color: var(--app-text);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.env-mini-pill:not(.is-active) strong {
  color: var(--app-muted);
  font-weight: 600;
}

.battle-row--clickable {
  width: 100%;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease;
}

.battle-row--clickable:not(:disabled):hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.battle-row-chevron {
  flex-shrink: 0;
  color: var(--app-muted);
}

.battle-row.is-boss-linked {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
}

.battle-target-title {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.battle-target-title > span:first-child {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.battle-boss-tag {
  flex-shrink: 0;
  padding: 0 5px;
  border-radius: 999px;
  background: var(--app-blue-soft);
  border: 1px solid var(--app-blue-line);
  color: var(--app-blue-strong);
  font-size: 10px;
  font-weight: 700;
  line-height: 16px;
}

/* ===== 左栏步骤 4：战斗与目标 ===== */
.card-battle {
  flex: 0 0 auto;
}

.card-battle-body {
  flex: 0 0 auto;
}

.battle-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  min-height: calc(38px + 0.25 * var(--wb-breath));
  padding: 6px 9px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel-muted);
}

.battle-row.is-error {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
}

.battle-row.is-error strong,
.battle-row.is-error small {
  color: var(--app-red-strong);
}

.battle-row-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.battle-row-copy strong {
  color: var(--app-text);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.battle-row-copy small {
  color: var(--app-muted);
  font-size: 11px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.card-battle-cta {
  margin-top: 2px;
}

.workbench-enemy-modal-panel {
  border: 0;
  box-shadow: none;
}

.workbench-enemy-modal-panel :deep(.enemy-target-config-header) {
  padding: 0 0 10px;
}

.workbench-enemy-modal-panel :deep(.enemy-target-config-body) {
  padding: 10px 0 0;
}

.workbench-left :deep(.n-input),
.workbench-left :deep(.n-input-number),
.workbench-left :deep(.n-base-selection) {
  min-height: calc(28px + 0.1875 * var(--wb-breath));
}

.workbench-left :deep(.n-select),
.workbench-left :deep(.n-input),
.workbench-left :deep(.n-input-number),
.workbench-left :deep(.n-base-selection),
.workbench-left :deep(.n-input-wrapper) {
  min-width: 0;
  max-width: 100%;
}

.workbench-action-arrow {
  margin-left: auto;
  transition: transform 0.16s cubic-bezier(0.22, 1, 0.36, 1);
}

.workbench-action-button:not(.n-button--disabled):hover .workbench-action-arrow {
  transform: translateX(3px);
}

.workbench-action-button {
  position: relative;
  overflow: hidden;
  transition: background-color 0.16s ease, border-color 0.16s ease, color 0.16s ease, transform 0.14s ease;
}

.workbench-action-button :deep(.n-button__border),
.workbench-action-button :deep(.n-button__state-border),
.optimizer-action-button :deep(.n-button__border),
.optimizer-action-button :deep(.n-button__state-border) {
  display: none;
}

.workbench-action-button:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

/* ===== 中栏上卡：驱动盘优化（固定高度，全状态 0 跳动） ===== */
.card-opt-top {
  flex: 0 0 auto;
}

.opt-top-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: calc(10px + 0.125 * var(--wb-breath)) 12px calc(8px + 0.125 * var(--wb-breath));
}

.opt-top-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.workbench-action-button--optimizer {
  height: 32px;
  padding: 0 12px;
  border: 1px solid var(--app-border-strong);
  border-radius: 8px;
  background: var(--app-panel-muted);
  color: var(--app-text);
  font-size: 12.5px;
  font-weight: 650;
}

.workbench-action-button--optimizer:not(.n-button--disabled):hover {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
}

.opt-cta-cell {
  display: flex;
  align-items: center;
  justify-content: center;
  min-width: 0;
}

.optimizer-action-button {
  position: relative;
  width: 100%;
  min-width: 136px;
  height: calc(40px + 0.125 * var(--wb-breath));
  padding: 0 12px;
  overflow: hidden;
  border-radius: 10px;
  border: 1px solid transparent;
  font-size: 14px;
  font-weight: 650;
  letter-spacing: 0.02em;
  transition: background-color 0.16s ease, border-color 0.16s ease, box-shadow 0.16s ease, color 0.16s ease, transform 0.14s ease;
}

.optimizer-action-button :deep(.n-button__content),
.optimizer-action-button :deep(.n-button__icon) {
  position: relative;
  z-index: 1;
}

.optimizer-action-button :deep(.n-button__icon) {
  margin-right: 7px;
}

.optimizer-action-button--start {
  --n-color: var(--app-cta-ready-bg);
  --n-color-hover: var(--app-cta-ready-hover);
  --n-color-pressed: var(--app-cta-ready-bg);
  --n-color-focus: var(--app-cta-ready-bg);
  --n-text-color: var(--app-cta-ready-ink);
  --n-text-color-hover: var(--app-cta-ready-ink);
  --n-text-color-pressed: var(--app-cta-ready-ink);
  --n-text-color-focus: var(--app-cta-ready-ink);
  --n-border: 1px solid var(--app-cta-ready-border);
  --n-border-hover: 1px solid var(--app-cta-ready-border);
  --n-border-pressed: 1px solid var(--app-cta-ready-border);
  --n-border-focus: 1px solid var(--app-cta-ready-border);
  border-color: var(--app-cta-ready-border);
  background-color: var(--app-cta-ready-bg);
  background-image: var(--app-cta-ready-sheen);
  color: var(--app-cta-ready-ink);
  box-shadow: var(--app-cta-ready-shadow);
}

.optimizer-action-button--start:not(.n-button--disabled) :deep(.n-button__icon) {
  color: var(--app-cta-ready-icon);
}

.optimizer-action-button--start:not(.n-button--disabled):hover,
.optimizer-action-button--start:not(.n-button--disabled):focus-visible {
  border-color: var(--app-cta-ready-border);
  background-color: var(--app-cta-ready-hover);
  background-image: var(--app-cta-ready-hover-sheen);
  color: var(--app-cta-ready-ink);
}

.optimizer-action-button--start:not(.n-button--disabled):hover {
  box-shadow: var(--app-cta-ready-hover-shadow);
  transform: translateY(-1px);
}

.optimizer-action-button--start:not(.n-button--disabled):active {
  transform: translateY(0);
}

.optimizer-action-button--cancel {
  border-width: 1.5px;
  --n-color: var(--app-red-soft);
  --n-color-hover: color-mix(in srgb, var(--app-red) 20%, var(--app-panel));
  --n-color-pressed: color-mix(in srgb, var(--app-red) 24%, var(--app-panel));
  --n-color-focus: var(--app-red-soft);
  --n-text-color: var(--app-red-strong);
  --n-text-color-hover: var(--app-red-strong);
  --n-text-color-pressed: var(--app-red-strong);
  --n-text-color-focus: var(--app-red-strong);
  --n-border: 1.5px solid var(--app-red-line);
  --n-border-hover: 1.5px solid var(--app-red);
  --n-border-pressed: 1.5px solid var(--app-red);
  --n-border-focus: 1.5px solid var(--app-red);
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
  box-shadow: none;
}

.optimizer-action-button--cancel:not(.n-button--disabled):hover,
.optimizer-action-button--cancel:not(.n-button--disabled):focus-visible {
  border-color: var(--app-red);
  background: color-mix(in srgb, var(--app-red) 20%, var(--app-panel));
  color: var(--app-red-strong);
}

.optimizer-action-button--cancel:not(.n-button--disabled):hover {
  transform: translateY(-1px);
}

.optimizer-action-button--cancel:not(.n-button--disabled):active {
  transform: translateY(0);
}

.optimizer-action-button:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 3px;
}

.optimizer-action-button.n-button--disabled {
  border-color: var(--app-border);
  background-color: var(--app-panel-muted);
  background-image: none;
  color: var(--app-muted);
  opacity: 0.78;
  filter: none;
  box-shadow: none;
}

@media (prefers-reduced-motion: reduce) {
  .optimizer-action-button,
  .workbench-action-button,
  .workbench-action-arrow {
    transition: none;
  }

  .optimizer-action-button:not(.n-button--disabled):hover,
  .optimizer-action-button:not(.n-button--disabled):active {
    transform: none;
  }
}

.opt-top-body {
  display: flex;
  flex-direction: column;
  gap: calc(8px + 0.125 * var(--wb-breath));
  padding: 0 12px calc(10px + 0.125 * var(--wb-breath));
  container-type: inline-size;
  container-name: opt-top;
}

.opt-set-grid {
  display: grid;
  grid-template-columns: minmax(0, 1.16fr) minmax(0, 1fr) clamp(138px, 20.8%, 148px);
  align-items: center;
  gap: 8px;
  min-width: 0;
}

@container opt-top (max-width: 560px) {
  .opt-set-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .opt-cta-cell {
    grid-column: 1 / -1;
  }

  .optimizer-action-button {
    height: 42px;
  }
}

.opt-set-box {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  height: calc(54px + 0.375 * var(--wb-breath));
  padding: 5px 7px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel-muted);
  min-width: 0;
}

.opt-set-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
  color: var(--app-muted);
  font-size: 11px;
  font-weight: 650;
}

.optimizer-set-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 6px;
}

.opt-set-chips {
  display: flex;
  align-items: center;
  gap: 7px;
  height: 22px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
}

.set-chip-more {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: 0 0 auto;
  height: 21px;
  padding: 0 7px;
  border: 1px solid var(--app-blue-line);
  border-radius: 999px;
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
  font-family: var(--app-font-num);
  font-size: 11px;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;
}

/* 单行状态与进度槽（随视口高度在 28~32px 间定高）：常态去空灰通栏底色，运行/告警/报错切高亮条带，全状态 0 跳动 */
.opt-status-slot {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: 8px;
  height: calc(28px + 0.25 * var(--wb-breath));
  padding: 0 2px;
  border: 1px solid transparent;
  border-radius: 7px;
  background: transparent;
  color: var(--app-muted);
  font-size: 12px;
  overflow: hidden;
  transition: background-color 0.16s ease, border-color 0.16s ease, padding 0.16s ease;
}

.opt-status-slot.is-running {
  justify-content: space-between;
  padding: 0 10px;
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-text-secondary);
}

.opt-status-slot.is-warn {
  padding: 0 10px;
  border-color: var(--app-amber-line);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
}

.opt-status-slot.is-error {
  justify-content: space-between;
  padding: 0 10px;
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

.opt-status-text {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.opt-status-text > span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.opt-constraint-inline-chip {
  display: inline-flex;
  align-items: center;
  height: 20px;
  padding: 0 7px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font-size: 11px;
  font-weight: 600;
  flex: 0 0 auto;
}

.opt-status-pill {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  height: 20px;
  padding: 0 7px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-muted);
  font-family: var(--app-font-num);
  font-size: 11px;
  font-weight: 650;
  line-height: 1;
  white-space: nowrap;
}

.opt-status-dismiss {
  display: inline-grid;
  place-items: center;
  flex: 0 0 auto;
  width: 20px;
  height: 20px;
  margin-left: auto;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: inherit;
  cursor: pointer;
}

.opt-progress-bar {
  position: relative;
  flex: 1 1 160px;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: var(--app-border);
}

.opt-progress-fill {
  height: 100%;
  border-radius: inherit;
  background: var(--app-accent);
  transition: width 0.2s ease;
}

.opt-progress-fill.is-indeterminate {
  width: 36%;
  animation: optimizer-progress-indeterminate 1.2s ease-in-out infinite;
}

@keyframes optimizer-progress-indeterminate {
  0% {
    transform: translateX(-110%);
  }
  100% {
    transform: translateX(300%);
  }
}

.opt-elapsed {
  flex: 0 0 auto;
  color: var(--app-text);
  font-family: var(--app-font-num);
  font-size: 12px;
  font-weight: 700;
  white-space: nowrap;
}

/* ===== 中栏下卡：驱动盘方案（均匀行距 + 固定 38px 模式槽 + 6 盘左右分栏） ===== */
.card-discs {
  flex: 0 0 auto;
}

.card-discs > .panel-header {
  flex-wrap: wrap;
  row-gap: 6px;
  padding: calc(10px + 0.1875 * var(--wb-breath)) 12px calc(7px + 0.125 * var(--wb-breath));
}

.card-discs .panel-title {
  white-space: nowrap;
}

.drive-disc-panel-body {
  display: flex;
  flex-direction: column;
  gap: calc(11px + 0.1875 * var(--wb-breath));
  padding: 2px 12px calc(14px + 0.1875 * var(--wb-breath));
}

.disc-head-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

/* 克制的「? 锁/排说明」中性胶囊，仅问号圆点微强调，不与主执行钮抢焦 */
.help-pill-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 26px;
  padding: 0 9px 0 4px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel-muted);
  color: var(--app-text-secondary);
  font-size: 11.5px;
  font-weight: 650;
  white-space: nowrap;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease, color 0.14s ease;
}

.help-pill-btn:hover {
  border-color: var(--app-accent-surface-border);
  color: var(--app-text);
}

.help-pill-btn:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.help-pill-btn .q-dot {
  display: inline-grid;
  place-items: center;
  width: 18px;
  height: 18px;
  border-radius: 50%;
  background: var(--app-accent);
  color: var(--app-accent-on);
  font-family: var(--app-font-num);
  font-size: 12px;
  font-weight: 800;
  line-height: 1;
}

.drive-disc-action-toolbar {
  justify-content: flex-end;
  gap: 8px;
}

.drive-disc-action-toolbar :deep(.drive-disc-save-btn:not(.n-button--disabled)) {
  border: 1px solid var(--app-border);
  background: transparent;
  color: var(--app-text-secondary);
  font-weight: 600;
}

.drive-disc-action-toolbar :deep(.drive-disc-save-btn:not(.n-button--disabled):hover) {
  border-color: var(--app-border-strong);
  background: var(--app-panel-muted);
  color: var(--app-text);
}

.drive-disc-action-toolbar :deep(.drive-disc-save-btn .n-button__border),
.drive-disc-action-toolbar :deep(.drive-disc-save-btn .n-button__state-border) {
  display: none;
}

.drive-disc-action-toolbar :deep(.drive-disc-analysis-btn:not(.n-button--disabled)) {
  border: 1px solid var(--app-accent-surface-border);
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font-weight: 700;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.05);
}

.drive-disc-action-toolbar :deep(.drive-disc-analysis-btn:not(.n-button--disabled):hover) {
  border-color: var(--app-accent);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.drive-disc-action-toolbar :deep(.drive-disc-analysis-btn.n-button--disabled) {
  border: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-muted);
}

.drive-disc-action-toolbar :deep(.drive-disc-analysis-btn .n-button__border),
.drive-disc-action-toolbar :deep(.drive-disc-analysis-btn .n-button__state-border) {
  display: none;
}

.drive-disc-source-bar {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 10px;
  min-height: calc(34px + 0.25 * var(--wb-breath));
  min-width: 0;
}

.drive-disc-source-row {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  min-width: 0;
  max-width: 100%;
}

.drive-disc-source-options {
  min-width: min(216px, 100%);
}

@container center-col (max-width: 690px) {
  .drive-disc-source-options {
    min-width: 184px;
  }

  .drive-disc-source-options :deep(.workbench-segmented-control__option) {
    padding: 0 7px;
    font-size: 12px;
  }
}

@container center-col (max-width: 520px) {
  .drive-disc-source-bar {
    flex-wrap: wrap;
  }
}

.drive-disc-analysis-strip {
  display: inline-flex;
  align-items: center;
  margin-left: auto;
  min-height: calc(32px + 0.1875 * var(--wb-breath));
  padding: 0 11px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel-muted);
}

.drive-disc-analysis-strip span {
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.drive-disc-inline-score {
  flex: 1 1 0;
  min-width: 0;
}

/* 模式控制槽（自选 / 已有套装 / 优化结果同高，随视口高度在 38~44px 间定高） */
.mode-control-slot {
  display: flex;
  align-items: center;
  height: calc(38px + 0.375 * var(--wb-breath));
  padding: 0 10px;
  border: 1px solid var(--app-border);
  border-radius: 8px;
  background: var(--app-panel-muted);
  min-width: 0;
  container-type: inline-size;
  container-name: mode-bar;
}

.mode-manual-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  width: 100%;
  min-width: 0;
}

.mode-manual-summary {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  color: var(--app-text-secondary);
  font-size: 12px;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.mode-manual-summary strong {
  color: var(--app-text);
  font-weight: 700;
  flex: 0 0 auto;
}

.mode-manual-summary > span {
  overflow: hidden;
  text-overflow: ellipsis;
}

.mode-manual-tip {
  flex: 0 0 auto;
  color: var(--app-muted);
  font-size: 11.5px;
  white-space: nowrap;
}

.mode-loadout-wrap {
  display: grid;
  grid-template-columns: minmax(220px, 1.15fr) minmax(0, 0.85fr);
  align-items: center;
  gap: 10px;
  width: 100%;
  min-width: 0;
}

.mode-loadout-meta {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 7px;
  min-width: 0;
  color: var(--app-text-secondary);
  font-size: 11.5px;
}

.mode-loadout-sets {
  min-width: 0;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.mode-opt-bar {
  width: 100%;
}

.actual-4pc-pill {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  max-width: 240px;
  height: 24px;
  padding: 0 8px 0 5px;
  border: 1px solid var(--app-border);
  border-radius: 999px;
  background: var(--app-panel);
  color: var(--app-text-secondary);
  font-size: 11px;
  font-weight: 600;
  white-space: nowrap;
  flex: 0 1 auto;
  min-width: 0;
  overflow: hidden;
}

.actual-set-composition-text {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.actual-4pc-pill img {
  flex: 0 0 auto;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  object-fit: contain;
}

@container mode-bar (max-width: 500px) {
  .actual-set-composition-pill {
    display: none;
  }
}

@container mode-bar (max-width: 470px) {
  .mode-loadout-wrap {
    grid-template-columns: minmax(0, 1fr);
  }
  .mode-loadout-meta,
  .mode-manual-tip {
    display: none;
  }
}

/* 6 槽 2×3 网格（均匀行距，消除卡片底部空带） */
.drive-disc-slot-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  row-gap: calc(16px + 0.25 * var(--wb-breath));
  column-gap: 10px;
  min-width: 0;
  container-type: inline-size;
  container-name: drive-disc-slots;
}

.drive-disc-slot-grid > * {
  min-width: 0;
}

.empty-team-modal-copy {
  margin: 0;
  color: var(--app-text-secondary);
  font-size: 13.5px;
  line-height: 1.6;
}

.empty-team-footer {
  justify-content: space-between;
}

.manual-disc-picker {
  gap: 12px;
}

.manual-disc-picker-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  color: var(--app-muted);
  font-size: 12px;
}

.manual-disc-picker-head-actions {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.manual-disc-sort {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--app-muted);
  font-size: 12px;
}

.manual-disc-sort select {
  height: 26px;
  padding: 0 4px;
  border: 1px solid var(--app-border-strong, #cbd5e1);
  border-radius: 6px;
  background: var(--app-panel, #fff);
  color: var(--app-text, inherit);
  font: inherit;
}

.manual-disc-effective {
  display: inline-block;
  margin-left: 6px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--app-blue-soft, #edf4ff);
  color: var(--app-blue-strong, #1d5fd6);
  font-size: 11px;
  font-style: normal;
  font-weight: 700;
  vertical-align: middle;
}

.manual-disc-filter-row {
  --ui-field-min: 180px;
  gap: 10px;
}

.manual-disc-set-select-label {
  display: inline-flex;
  align-items: center;
  max-width: 100%;
  min-width: 0;
  gap: 6px;
  vertical-align: middle;
}

.manual-disc-set-select-label :deep(.avatar) {
  flex: 0 0 auto;
}

.manual-disc-set-select-label :deep(.avatar img) {
  object-fit: contain;
}

.manual-disc-set-select-name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manual-disc-set-select :deep(.n-base-selection-tags) {
  min-width: 0;
}

.manual-disc-set-select :deep(.n-tag__content) {
  min-width: 0;
  max-width: 100%;
}

.manual-disc-picker-head-copy {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.manual-disc-option-list {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  grid-auto-rows: max-content;
  gap: 9px;
}

@container ui-layout (min-width: 720px) {
  .manual-disc-option-list {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

.manual-disc-option {
  display: grid;
  grid-template-columns: minmax(0, 1.05fr) 1px minmax(0, 1fr);
  align-items: stretch;
  gap: 0 11px;
  width: 100%;
  min-height: 108px;
  padding: 9px 11px;
  border: 1px solid var(--app-radio-card-border);
  border-radius: 11px;
  background: var(--app-radio-card-bg);
  color: inherit;
  box-shadow: var(--app-radio-card-shadow);
  text-align: left;
  cursor: pointer;
  transition: border-color 0.14s ease, background-color 0.14s ease, box-shadow 0.14s ease;
}

.manual-disc-option:hover {
  border-color: var(--app-radio-card-hover-border);
  background: var(--app-radio-card-hover-bg);
}

.manual-disc-option.active {
  border-color: var(--app-blue);
  background: var(--app-radio-card-active-bg);
  box-shadow: var(--app-radio-card-active-shadow);
}

.manual-disc-option:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.manual-disc-vinyl-left {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: 6px;
  min-width: 0;
}

.manual-disc-vinyl-head {
  display: flex;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.manual-disc-slot-badge {
  display: inline-grid;
  place-items: center;
  flex: 0 0 22px;
  width: 22px;
  height: 20px;
  border: 1px solid var(--app-slot-border, transparent);
  border-radius: 5px;
  background: var(--app-slot-bg);
  color: var(--app-slot-ink);
  font-family: var(--app-font-num);
  font-size: 12.5px;
  font-weight: 800;
  line-height: 1;
}

.manual-disc-set-title {
  color: var(--app-text);
  font-size: 12.5px;
  font-weight: 750;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manual-disc-rarity-lvl {
  margin-left: auto;
  color: var(--app-muted);
  font-family: var(--app-font-num);
  font-size: 11.5px;
  white-space: nowrap;
}

.manual-disc-vinyl-main {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.manual-disc-vinyl-main img {
  flex: 0 0 44px;
  width: 44px;
  height: 44px;
  object-fit: contain;
  border: 0;
  border-radius: 50%;
  background: transparent;
  filter: drop-shadow(0 2px 4px rgba(15, 23, 42, 0.16));
}

.manual-disc-main-copy {
  display: grid;
  gap: 1px;
  min-width: 0;
}

.manual-disc-main-copy small {
  color: var(--app-muted);
  font-size: 11.5px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manual-disc-main-copy strong {
  color: var(--app-text);
  font-family: var(--app-font-num);
  font-size: 15.5px;
  font-weight: 800;
  line-height: 1.15;
}

.manual-disc-option-tags {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
}

.manual-disc-seq-chip {
  display: inline-flex;
  align-items: center;
  padding: 0 6px;
  height: 18px;
  border-radius: 999px;
  border: 1px solid var(--app-border);
  background: var(--app-panel-muted);
  color: var(--app-muted);
  font-family: var(--app-font-num);
  font-size: 11px;
}

.manual-disc-vinyl-divider {
  background: var(--app-border);
}

.manual-disc-option-stat {
  display: grid;
  align-content: center;
  gap: 4px;
  min-width: 0;
}

.manual-disc-sub-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 24px minmax(36px, auto);
  align-items: center;
  gap: 4px;
  font-size: 12px;
  line-height: 1.3;
  color: var(--app-muted);
}

.manual-disc-sub-row.is-important {
  color: var(--app-highlight);
  font-weight: 700;
}

.manual-disc-sub-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.manual-disc-sub-roll {
  text-align: right;
  color: var(--app-highlight);
  font-family: var(--app-font-num);
  font-size: 11.5px;
  font-weight: 750;
}

.manual-disc-sub-val {
  text-align: right;
  color: var(--app-text);
  font-family: var(--app-font-num);
  font-weight: 650;
}

.manual-disc-sub-row.is-important .manual-disc-sub-val {
  color: var(--app-highlight);
}

.manual-disc-sub-empty {
  color: var(--app-muted);
  font-size: 12px;
}

.save-loadout-summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
  margin-top: 10px;
}

.save-loadout-summary-text {
  color: var(--app-muted);
  font-size: 12.5px;
  font-weight: 600;
}

.save-loadout-error {
  margin-top: 12px;
}

.scheme-reservation-conflict-list {
  display: grid;
  gap: 1px;
  overflow: hidden;
  border: 1px solid var(--app-border);
  border-radius: 6px;
}

.scheme-reservation-conflict-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(180px, auto);
  gap: 16px;
  align-items: center;
  padding: 10px 12px;
  background: var(--app-surface);
}

.scheme-reservation-conflict-row > div {
  display: grid;
  gap: 3px;
  min-width: 0;
}

.scheme-reservation-conflict-row span {
  color: var(--app-muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}

.build-compact-grid {
  --ui-field-min: 80px;
  gap: 6px;
}

.compact-field {
  display: grid;
  min-width: 0;
  gap: 3px;
}

.compact-field > span {
  overflow: visible;
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 650;
  text-overflow: clip;
  white-space: normal;
  overflow-wrap: anywhere;
}

.compact-field-wide {
  grid-column: 1 / -1;
}

.compact-field :deep(.n-input-number),
.compact-field :deep(.n-select) {
  width: 100%;
  min-width: 0;
}

.workbench-entity-select :deep(.n-base-selection) {
  min-height: 36px;
}

.workbench-entity-select :deep(.n-base-selection-label) {
  min-height: 34px;
  align-items: center;
}

.workbench-agent-section :deep(.n-input),
.workbench-agent-section :deep(.n-input-number),
.workbench-agent-section :deep(.n-base-selection) {
  min-height: 28px;
}

/* 边框只由 naive-ui 的覆盖层绘制：宿主若也加 border，覆盖层会被推入内侧，两层叠成双倍粗边。 */
.optimizer-set-select-button {
  min-width: 40px;
  height: 22px;
  padding: 0 7px;
  color: var(--app-text-secondary);
  background: var(--app-panel);
  font-size: 11.5px;
  font-weight: 650;
}

.optimizer-set-select-button :deep(.n-button__border),
.optimizer-set-select-button :deep(.n-button__state-border) {
  border: 1px solid var(--app-border-strong);
}

.optimizer-set-select-button:not(.n-button--disabled):hover {
  color: var(--app-text);
  background: var(--app-panel-muted);
}

.optimizer-set-select-button:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 2px;
}

.selected-set-empty {
  color: var(--app-muted);
  font-size: 11.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
}

.selected-set-chip {
  display: inline-flex;
  align-items: center;
  flex: 0 0 auto;
  height: 22px;
  gap: 3px;
  padding: 0;
  border: 0;
  border-radius: 4px;
  background: transparent;
  color: var(--app-text);
  font-size: 11.5px;
  font-weight: 650;
}

.selected-set-chip img {
  width: 17px;
  height: 17px;
  flex: 0 0 auto;
  object-fit: contain;
  border-radius: 50%;
}

.selected-set-chip span {
  white-space: nowrap;
}

.selected-set-remove {
  display: inline-grid;
  width: 15px;
  height: 15px;
  margin-left: 1px;
  padding: 0;
  place-items: center;
  border: 0;
  border-radius: 50%;
  background: transparent;
  color: var(--app-muted);
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.selected-set-remove:hover {
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}

@media (prefers-reduced-motion: reduce) {
  .opt-progress-fill.is-indeterminate {
    width: 100%;
    opacity: 0.45;
    animation: none;
  }
}

.modal-summary {
  min-width: 0;
  color: var(--app-muted);
  font-size: 13px;
  overflow-wrap: anywhere;
}

@media (max-width: 1280px) {
  .workbench-merged-grid {
    grid-template-columns: minmax(260px, 320px) minmax(0, 1fr);
    align-items: start;
  }

  .workbench-right {
    grid-column: 1 / -1;
  }
}

@media (max-width: 980px) {
  .workbench-merged-grid {
    grid-template-columns: 1fr;
  }

  .workbench-right {
    order: -1;
  }

  .workbench-left {
    order: 0;
  }

  .workbench-center {
    order: 1;
  }

  .workbench-left :deep(.n-input),
  .workbench-left :deep(.n-input-number),
  .workbench-left :deep(.n-base-selection) {
    min-height: 34px;
  }

  .opt-set-grid,
  .manual-disc-filter-row {
    grid-template-columns: 1fr;
  }

  .opt-cta-cell .optimizer-action-button {
    height: 44px;
  }

  .drive-disc-source-bar {
    flex-direction: column;
    align-items: stretch;
  }

  .drive-disc-source-row,
  .drive-disc-source-options {
    width: 100%;
  }

  .drive-disc-analysis-strip,
  .drive-disc-inline-score {
    margin-left: 0;
    flex: 0 0 auto;
    width: 100%;
  }

  .drive-disc-action-toolbar {
    justify-content: flex-start;
  }
}

@media (max-width: 680px) {
  .workbench-left .build-profile-grid--potential {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .drive-disc-slot-grid {
    grid-template-columns: 1fr;
  }

  .scheme-reservation-conflict-row {
    grid-template-columns: minmax(0, 1fr);
    gap: 6px;
  }

  .manual-disc-option {
    grid-template-columns: minmax(0, 1fr);
    gap: 8px;
  }

  .manual-disc-vinyl-divider {
    height: 1px;
  }
}
</style>

<style>
.disc-help-popover-body {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(320px, calc(100vw - 32px));
  font-size: 12px;
  line-height: 1.5;
  color: var(--app-text-secondary);
}

.disc-help-row {
  display: grid;
  grid-template-columns: 20px minmax(0, 1fr);
  gap: 8px;
  align-items: start;
}

.disc-help-row strong {
  color: var(--app-text);
}

.disc-help-popover-body .restriction-hint-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 20px;
  height: 20px;
  margin-top: 1px;
  border: 1px solid;
  border-radius: 50%;
}

.disc-help-popover-body .restriction-hint-button-lock {
  border-color: var(--app-blue-line);
  background: var(--app-blue-soft);
  color: var(--app-blue-strong);
}

.disc-help-popover-body .restriction-hint-button-exclusion {
  border-color: var(--app-red-line);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
}
</style>
