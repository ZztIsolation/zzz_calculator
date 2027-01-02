<script setup lang="ts">
import { computed, defineAsyncComponent, inject, nextTick, onMounted, onBeforeUnmount, reactive, ref, watch, type Component } from "vue"
import { routerKey } from "vue-router"
import { NButton, NInputNumber, NPopover, NSelect, NTooltip, useMessage } from "naive-ui"
import { AlertCircle, ArrowRight, Ban, CheckSquare, ChevronRight, Columns2, Disc3, LineChart, LockKeyhole, Plus, Save, SlidersHorizontal, Square, UnlockKeyhole, Users, X } from "lucide-vue-next"
import DriveDiscSlotCard from "@/components/DriveDiscSlotCard.vue"
import AgentSelect from "@/components/AgentSelect.vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import LuminescenceParameterFields from "@/components/LuminescenceParameterFields.vue"
import OptimizerResultSelector from "@/components/OptimizerResultSelector.vue"
import WorkbenchSegmentedControl from "@/components/workbench/WorkbenchSegmentedControl.vue"
import { useSaveLoadout } from "@/components/workbench/useSaveLoadout"
import { isInventoryReadyForOwner, runWorkbenchLoad, type WorkbenchLoadStatus } from "@/components/workbench/workbenchLifecycle"
import SaveLoadoutModal from "@/components/workbench/SaveLoadoutModal.vue"
import SchemeReservationConflictModal from "@/components/workbench/SchemeReservationConflictModal.vue"
import WorkbenchQuickModals from "@/components/workbench/WorkbenchQuickModals.vue"
import WorkbenchResultColumn from "@/components/workbench/WorkbenchResultColumn.vue"
import WEngineSelect from "@/components/WEngineSelect.vue"

function createRetryableLoader<T>(factory: () => Promise<T>): () => Promise<T> {
  let cached: Promise<T> | null = null
  return () => {
    if (!cached) {
      cached = factory().catch(error => {
        cached = null
        throw error
      })
    }
    return cached
  }
}

function prefetchModal(loader: () => Promise<unknown>) {
  void loader().catch(() => {})
}

const loadBuffPickerModal = createRetryableLoader(() => import("@/components/BuffPickerModal.vue"))
const loadCalculationConfigModal = createRetryableLoader(() => import("@/components/CalculationConfigModal.vue"))
const loadDriveDiscAnalysisModal = createRetryableLoader(() => import("@/components/DriveDiscAnalysisModal.vue"))
const loadDriveDiscPickerModal = createRetryableLoader(() => import("@/components/DriveDiscPickerModal.vue"))
const loadOptimizerConfigModal = createRetryableLoader(() => import("@/components/OptimizerConfigModal.vue"))
const loadOptimizerComparisonModal = createRetryableLoader(() => import("@/components/OptimizerComparisonModal.vue"))
const loadOptimizerSetChoiceModal = createRetryableLoader(() => import("@/components/workbench/OptimizerSetChoiceModal.vue"))
const CustomPanelWorkbenchColumn = defineAsyncComponent(() => import("@/components/custom-panel/CustomPanelWorkbenchColumn.vue"))
import { thumbnailForAgent, thumbnailForBuff, thumbnailForDriveDiscSet } from "@/utils/assets"
import { buildCombatBuffGroups, teammateBuffCandidates, type BuffCategory } from "@/utils/combatBuffs"
import { resolveSharedMechanismRuntimeInputs } from "@/utils/sharedMechanismUi"
import { inferBuffPickerState, normalizeBuffPickerState, selectedTeammateOwnerIds, type TeammateSlot } from "@/utils/teammateBuffPicker"
import { sameTeammateValue, syncEnkaTeammates, type TeammateSources } from '@/utils/enkaTeammates'
import { readTeammateSources } from '@runtime/enka-teammate-sources'
import { accountSnapshotImportHistoryForOwner, mergeTeammateImportHistories } from "@core/account-import/index.js"
import { enkaImportHistoryForOwner } from "@core/enka-import/import-plan.js"
import { countEffectiveDriveDiscSubstats, importantSubStatsForAgent } from "@/utils/driveDiscSubstats"
import { buildDefaultLoadoutName } from "@/utils/loadoutNaming"
import { countVisibleSetChips } from "@/utils/optimizerSetChips"
import { minimumSummary } from "@/utils/optimizerMinimums"
import { resolveDriveDiscDisplaySetName } from "@core/inventory-model.js"
import {
  buffEffectLines,
  damageEventSummaryTitle,
  damageModeLabel,
  entityMetaText,
  formatNumber,
  formatDriveDiscStat,
  labelOf,
  skillCategoryLabel,
  statLabel,
  textOf,
} from "@/utils/format"
import { SKILL_CATEGORIES, activeDriveDisc4pcRuntimeInputs, savedAnomalySourceSnapshotForAgent, useBuildStore } from "@/stores/build"
import { savedCustomAnomalySourceSnapshotForAgent, useCustomPanelStore } from "@/stores/custom-panel"
import { useAccountStore } from "@/stores/account"
import { useAppConfigStore } from "@/stores/app-config"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import {
  preferredFourPieceBuffRuntimeInputs,
  readOptimizerSettingsForAgent,
  readValidOptimizerResults,
  recommendedMainStats,
  useOptimizerStore,
} from "@/stores/optimizer"
import { fourPieceBuffEntriesForSet } from "@/utils/fourPieceRuntime"
import { useWorkbenchMode } from "@runtime/workbench-mode"
import { calculateOutOfCombatPanel } from "@core/calculator-core.js"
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
import { isCustomBuffEnabled } from "@core/shared-combat.js"
import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"
import { evaluateOptimalComparison } from "@/utils/optimalComparison"
import {
  defaultObjectiveModeForAgent,
  findUnresolvedPriorityRules,
  hasActivePriorityObjectives,
  recommendedPrioritiesForAgent,
  sameOptimizationPriorities,
  type OptimizerObjectiveMode,
} from "@core/optimizer-objectives.js"
import { evaluateWorkbenchObjectiveDisplay, formatPriorityChain } from "@/utils/optimizerObjectives"

const catalogStore = useCatalogStore()
const accountStore = useAccountStore()
const appConfigStore = useAppConfigStore()
const inventoryStore = useInventoryStore()
const buildStore = useBuildStore()
const customPanelStore = useCustomPanelStore()
const optimizerStore = useOptimizerStore()
const { mode: workbenchMode, isCustomPanelMode, setMode: setWorkbenchMode } = useWorkbenchMode()
const workbenchModeOptions = [
  { label: "驱动盘配装", value: "driveDisc" },
  { label: "自定义面板", value: "customPanel" },
]
function switchWorkbenchMode(value: string) {
  if (value !== "driveDisc" && value !== "customPanel") return
  if (value === workbenchMode.value) return
  setWorkbenchMode(value)
}
const message = useMessage()
const router = inject(routerKey, null)
const reservationUiEnabled = computed(() => appConfigStore.driveDiscReservationsUiEnabled)
const exclusionUiEnabled = computed(() => reservationUiEnabled.value && appConfigStore.driveDiscExclusionsUiEnabled)
const inventoryLoadError = computed(() => String((inventoryStore as any).error ?? "").trim())
const initializedOwner = ref<string | null>(null)
const buildReady = computed(() => !!initializedOwner.value && initializedOwner.value === accountStore.currentOwnerId)
const inventoryBound = ref(false)
const inventoryReady = computed(() => buildReady.value && inventoryBound.value && isInventoryReadyForOwner(inventoryStore, accountStore.currentOwnerId))
const workbenchLoadStatus = ref<WorkbenchLoadStatus>("ready")
const inventoryUnavailable = computed(() => !inventoryStore.loading && !inventoryReady.value && (
  Boolean(inventoryLoadError.value)
  || workbenchLoadStatus.value === "inventory-error"
  || Boolean(inventoryStore.store && String(inventoryStore.store.currentOwnerId ?? "") !== String(accountStore.currentOwnerId ?? ""))
))
const hasNoDriveDiscsInWarehouse = computed(() =>
  inventoryReady.value
  && inventoryStore.driveDiscs.length === 0,
)
const optimizerMissingDiscsError = computed(() =>
  String(optimizerStore.error ?? "").includes("没有可用于优化的驱动盘"),
)

function goToDiscsWarehouse() {
  if (router) {
    void router.push("/discs")
  } else if (typeof window !== "undefined") {
    window.location.href = "/discs"
  }
}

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
  showOptimizerConfig.value = false
  showOptimizerComparison.value = false
  showManualDiscPicker.value = false
  activeManualDiscSlot.value = 0
  showFourPieceSetModal.value = false
  showTwoPieceSetModal.value = false
  showDriveDiscAnalysis.value = false
  showEmptyTeamModal.value = false
  showSchemeReservationConflict.value = false
  pendingSchemeReservation.value = null
  buildStore.result = null
  buildStore.outOfCombat = null
  buildStore.error = ""
  optimizationRequest++
  optimizerStore.reset()
}
watch(() => [accountStore.currentOwnerId, buildStore.agentId], invalidateOptimization, { flush: "sync" })
function handleCustomPanelLifecycleFlush() {
  if (isCustomPanelMode.value) {
    void customPanelStore.flushPendingSave()
  }
}

function handleCustomPanelVisibilityChange() {
  if (typeof document !== "undefined" && document.visibilityState === "hidden") {
    handleCustomPanelLifecycleFlush()
  }
}

onBeforeUnmount(() => {
  disposed = true
  optimizationRequest++
  setChipsResizeObserver?.disconnect()
  setChipsResizeObserver = null
  if (typeof window !== "undefined") {
    window.removeEventListener("pagehide", handleCustomPanelLifecycleFlush)
  }
  if (typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", handleCustomPanelVisibilityChange)
  }
  // Leaving the page must settle a running task, but a completed result should
  // stay available when the user navigates back within the same session.
  if (optimizerStore.isBusy) optimizerStore.reset()
  void customPanelStore.flushPendingSave()
  customPanelStore.cancelPendingWork()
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
  if (showBuffPicker.value || disposed || !inventoryReady.value) return
  const sequence = loadSequence
  const ownerId = accountStore.currentOwnerId
  const agentId = buildStore.agentId
  if (!ownerId || !agentId || (buildStore.loadedOwnerId && buildStore.loadedOwnerId !== ownerId)) return
  await nextTick()
  if (disposed || sequence !== loadSequence || !inventoryReady.value || ownerId !== accountStore.currentOwnerId || agentId !== buildStore.agentId) return
  await buildStore.persist()
  if (disposed || sequence !== loadSequence || !inventoryReady.value || ownerId !== accountStore.currentOwnerId || agentId !== buildStore.agentId) return
  const input = currentBuffPayload()
  if (!input.buffPickerState) {
    const candidates = teammateBuffCandidates(catalogStore.meta)
    const owners = selectedTeammateOwnerIds(candidates, input.selectedBuffIds)
    // Leave the existing explicit legacy reset flow in charge of >2 owners.
    if (!owners.size || owners.size > 2) return
    input.buffPickerState = inferBuffPickerState(candidates, input.selectedBuffIds)
  }
  const state = buildStore.buffSaveFingerprint()
  const context = await readTeammateSources()
  if (disposed || sequence !== loadSequence || showBuffPicker.value || !inventoryReady.value || ownerId !== accountStore.currentOwnerId || context.sources.ownerId !== ownerId
    || agentId !== buildStore.agentId || state !== buildStore.buffSaveFingerprint()) return
  const result = syncEnkaTeammates(input, context.sources, catalogStore.meta, agentId, { kind: 'refresh' }, buildStore.wEngineId)
  if (!sameTeammateValue(currentBuffPayload(), result.payload)) await commitBuffDraft(result.payload, { context, state, agentId })
}
const showCalculationConfig = ref(false)
const showEnemyTargetModal = ref(false)
const showOptimizerConfig = ref(false)
const pendingOptimizerObjectiveMode = ref<OptimizerObjectiveMode | null>(null)
const showOptimizerComparison = ref(false)
const showDriveDiscAnalysis = ref(false)
const showFourPieceSetModal = ref(false)
const showTwoPieceSetModal = ref(false)
const showManualDiscPicker = ref(false)

const showSchemeReservationConflict = ref(false)
const mountedModals = reactive({
  buffPicker: false,
  calculationConfig: false,
  driveDiscAnalysis: false,
  manualDiscPicker: false,
  fourPieceSet: false,
  twoPieceSet: false,
  optimizerConfig: false,
  optimizerComparison: false,
})
watch(showBuffPicker, visible => { if (visible) mountedModals.buffPicker = true })
watch(showCalculationConfig, visible => { if (visible) mountedModals.calculationConfig = true })
watch(showDriveDiscAnalysis, visible => { if (visible) mountedModals.driveDiscAnalysis = true })
watch(showManualDiscPicker, visible => { if (visible) mountedModals.manualDiscPicker = true })
watch(showFourPieceSetModal, visible => { if (visible) mountedModals.fourPieceSet = true })
watch(showTwoPieceSetModal, visible => { if (visible) mountedModals.twoPieceSet = true })
watch(showOptimizerConfig, visible => {
  if (visible) {
    mountedModals.optimizerConfig = true
  } else {
    pendingOptimizerObjectiveMode.value = null
  }
})
watch(showOptimizerComparison, visible => { if (visible) mountedModals.optimizerComparison = true })

function createModalAsyncComponent<T extends Component>(
  loader: () => Promise<{ default: T } | T>,
  resetModalState: () => void,
) {
  return defineAsyncComponent({
    loader: loader as () => Promise<T>,
    onError(_error, _retry, fail) {
      resetModalState()
      if (!disposed) {
        message.error("弹窗加载失败，请重试或刷新页面")
      }
      fail()
    },
  })
}

const BuffPickerModal = createModalAsyncComponent(loadBuffPickerModal, () => {
  showBuffPicker.value = false
  mountedModals.buffPicker = false
})
const CalculationConfigModal = createModalAsyncComponent(loadCalculationConfigModal, () => {
  showCalculationConfig.value = false
  mountedModals.calculationConfig = false
})
const DriveDiscAnalysisModal = createModalAsyncComponent(loadDriveDiscAnalysisModal, () => {
  showDriveDiscAnalysis.value = false
  mountedModals.driveDiscAnalysis = false
})
const DriveDiscPickerModal = createModalAsyncComponent(loadDriveDiscPickerModal, () => {
  showManualDiscPicker.value = false
  mountedModals.manualDiscPicker = false
})
const OptimizerConfigModal = createModalAsyncComponent(loadOptimizerConfigModal, () => {
  showOptimizerConfig.value = false
  mountedModals.optimizerConfig = false
})
const OptimizerComparisonModal = createModalAsyncComponent(loadOptimizerComparisonModal, () => {
  showOptimizerComparison.value = false
  mountedModals.optimizerComparison = false
})
const OptimizerSetChoiceModal = createModalAsyncComponent(loadOptimizerSetChoiceModal, () => {
  showFourPieceSetModal.value = false
  mountedModals.fourPieceSet = false
  showTwoPieceSetModal.value = false
  mountedModals.twoPieceSet = false
})
const schemeReservationConflicts = ref<any[]>([])
const pendingSchemeReservation = ref<any | null>(null)
const schemeReservationBusy = ref(false)
// 套装选择弹窗打开时的草稿初始值；草稿本身由弹窗组件管理。
const fourPieceSetModalInitialIds = ref<string[]>([])
const twoPieceSetModalInitialIds = ref<string[]>([])
const activeManualDiscSlot = ref(0)
const OPTIMIZED_RESULT_LIMIT = 10

const DRIVE_DISC_DISPLAY_SLOTS = [1, 6, 2, 5, 3, 4]


let loadSequence = 0
async function loadWorkbench(initial = false, retry = false) {
  const keepBuild = retry && buildReady.value && !!buildStore.agentId
  if (!keepBuild) initializedOwner.value = null
  inventoryBound.value = false
  const sequence = ++loadSequence
  const ownerId = accountStore.currentOwnerId
  buffContextReady.value = false
  buffContextError.value = ""
  const isCurrent = () => !disposed && sequence === loadSequence && ownerId === accountStore.currentOwnerId
  try {
    const outcome = await runWorkbenchLoad({
      ownerId,
      initial,
      isCurrent,
      isCustomPanelMode: () => isCustomPanelMode.value,
      loadCatalog: () => catalogStore.load(),
      isCatalogReady: () => Boolean(catalogStore.catalog && catalogStore.meta && !catalogStore.error),
      loadInventory: () => inventoryStore.load(isCurrent),
      isInventoryReady: targetOwner => isInventoryReadyForOwner(inventoryStore, targetOwner),
      inventoryLoaded: () => { inventoryBound.value = true },
      initializeBuild: () => {
        if (!keepBuild) buildStore.initialize(catalogStore.catalog, catalogStore.meta, { ownerId })
        initializedOwner.value = ownerId
      },
      initializeOptimizer: firstLoad => {
        if (firstLoad) {
          optimizerStore.initialize(catalogStore.catalog, catalogStore.displayAgents.find((item: any) => item.id === buildStore.agentId))
        } else {
          optimizerStore.reset()
          optimizerStore.loadAgentSettings(catalogStore.displayAgents.find((item: any) => item.id === buildStore.agentId), catalogStore.catalog)
        }
      },
      recalculate,
      restoreOptimizerResults,
      refreshAutomaticTeammates,
      waitTick: () => nextTick(),
      persistBuild: () => buildStore.persist(),
    })
    if (!isCurrent()) return
    workbenchLoadStatus.value = outcome.status
    if (outcome.status === "ready") {
      buffContextReady.value = true
    } else if (outcome.status === "catalog-error" || outcome.status === "inventory-error") {
      buffContextError.value = outcome.errorMessage ?? "加载失败，请重试。"
    }
  } catch (error) {
    if (isCurrent()) {
      workbenchLoadStatus.value = "inventory-error"
      buffContextError.value = error instanceof Error ? error.message : "队友资料加载失败，请重试。"
    }
  }
}
onMounted(() => {
  observeSetChipsWidth()
  if (typeof window !== "undefined") {
    window.addEventListener("pagehide", handleCustomPanelLifecycleFlush)
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleCustomPanelVisibilityChange)
  }
  void loadWorkbench(true)
})
watch(() => [accountStore.currentOwnerId, accountStore.externalReloadVersion], () => {
  if (disposed) return
  closeSaveLoadoutModal()
  showCalculationConfig.value = false
  showEnemyTargetModal.value = false
  showBuffPicker.value = false
  buffSession = null
  void loadWorkbench()
}, { flush: "sync" })
function retryWorkbench() {
  if (!inventoryStore.loading) void loadWorkbench(false, true)
}

// 优化结果只在内存里，刷新或切换角色后会丢失；这里从本地恢复该角色上次的结果。
// 恢复不到却仍停在“优化结果”时，回到“自选”并提示，避免显示一个空方案。
// 提示是否关闭与结果是否失效解耦：点 × 仅隐藏横幅，按钮仍保持「重新优化」。
const optimizedResultsExpired = ref(false)
const expiredNoticeDismissed = ref(false)
const showExpiredNotice = computed(() => optimizedResultsExpired.value && !expiredNoticeDismissed.value)
const catalogFingerprint = computed(() => catalogStore.optimizerFingerprint)
function restoreOptimizerResults() {
  if (isCustomPanelMode.value) return
  if (!catalogStore.catalog || !inventoryReady.value || !inventoryStore.store || optimizerStore.isBusy) return
  const ownerId = String(inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default")
  optimizerStore.ensureResultContext(ownerId, buildStore.agentId, catalogFingerprint.value)
  const restored = optimizerStore.restoreSavedResults(
    ownerId, buildStore.agentId, inventoryStore.driveDiscs, catalogFingerprint.value,
  )
  if (restored && !optimizerStore.selectedResult(buildStore.selectedOptimizedRank) && optimizerStore.resultSchemes.length) {
    // Repair the rank without switching the user's current disc source.
    buildStore.selectedOptimizedRank = Number(optimizerStore.resultSchemes[0].rank)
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
  if (!isCustomPanelMode.value) {
    void nextTick(restoreOptimizerResults)
  }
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
  if (!inventoryReady.value || !inventoryStore.store) return []
  const store = inventoryStore.store
  const ownerId = String(accountStore.currentOwnerId || store?.currentOwnerId || "default")
  const enkaHistory = enkaImportHistoryForOwner(store, ownerId)
  const snapshotHistory = accountSnapshotImportHistoryForOwner(store, ownerId)
  const merged = mergeTeammateImportHistories(enkaHistory?.byAgent ?? {}, snapshotHistory?.byAgent ?? {})
  return Object.keys(merged)
})
const selectedWEngine = computed(() => catalogStore.displayWEngines.find((item: any) => item.id === buildStore.wEngineId))
const selectedSkillCatalog = computed(() => catalogStore.displayAgentSkills.find((item: any) => item.id === buildStore.agentId || item.agentId === buildStore.agentId))
const activeLuminescenceEvent = computed(() => (buildStore.damageConfig.events ?? [])
  .find((event: any) => isLuminescenceSettlement(event)) ?? null)
const luminescenceDraftPatch = ref<Record<string, unknown> | null>(null)
const activeLuminescenceSourceKey = computed(() => {
  const event = activeLuminescenceEvent.value
  if (!event) return ""
  return `${accountStore.currentOwnerId}|${buildStore.agentId}|${String(event.id ?? "")}|${JSON.stringify(event.teammateAttack)}|${JSON.stringify(event.luminescenceDamageSharePct)}`
})
watch(activeLuminescenceSourceKey, () => {
  luminescenceDraftPatch.value = null
})
const displayedLuminescenceEvent = computed(() => {
  if (!activeLuminescenceEvent.value) return null
  return luminescenceDraftPatch.value
    ? { ...activeLuminescenceEvent.value, ...luminescenceDraftPatch.value }
    : activeLuminescenceEvent.value
})
const isPureLuminescenceMode = computed(() => Boolean(
  activeLuminescenceEvent.value
  && (buildStore.damageConfig.events?.length ?? 0) === 1,
))
const resolvedLuminescenceParams = computed(() => {
  if (!activeLuminescenceEvent.value) return null
  const committed = resolveLuminescenceParameters(activeLuminescenceEvent.value)
  return luminescenceDraftPatch.value
    ? resolveLuminescenceParameters(displayedLuminescenceEvent.value)
    : committed
})
const luminescenceParametersValid = computed(() => resolvedLuminescenceParams.value
  ? resolvedLuminescenceParams.value.valid
  : true)
const optimizerReady = computed(() => inventoryReady.value && !!buildStore.agentId
  && optimizerStore.activeAgentId === buildStore.agentId)
const canTriggerOptimization = computed(() => Boolean(
  optimizerReady.value && buildStore.agentId
  && buildStore.wEngineId
  && optimizerStore.fourPieceSetIds.length
  && !hasUnresolvedPriorityRules.value,
))
const optimizerBlockedReason = computed(() => {
  if (!buildStore.agentId) return "请先选择角色"
  if (!buildStore.wEngineId) return "请先选择音擎"
  if (!optimizerStore.fourPieceSetIds.length) return "请至少选择一套限定 4 件套后开始优化"
  if (hasUnresolvedPriorityRules.value) return "动态优化目标已失效，请打开优化条件修正或切换为伤害优先"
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
const currentAgentLoadouts = computed(() => (
  inventoryReady.value ? inventoryStore.loadoutsForAgent(buildStore.agentId) : []
))
const selectedLoadout = computed(() => currentAgentLoadouts.value
  .find((item: any) => item.id === buildStore.selectedLoadoutId))
const loadoutOptions = computed(() => [
  { label: "选择套装预设", value: "" },
  ...currentAgentLoadouts.value.map((item: any) => ({ label: item.name || item.id, value: item.id })),
])
const hasMismatchedLoadoutSelection = computed(() => inventoryReady.value
  && buildStore.discMode === "loadout"
  && Boolean(buildStore.selectedLoadoutId)
  && !selectedLoadout.value)
const selectedDriveDiscs = computed(() => {
  if (!inventoryReady.value) return []
  return inventoryStore.calculatorDriveDiscs({
    mode: buildStore.discMode,
    idsBySlot: buildStore.manualDriveDiscIdsBySlot,
    loadoutId: selectedLoadout.value?.id ?? "",
    agentId: buildStore.agentId,
    optimizedDriveDiscs: selectedOptimizedScheme.value?.driveDiscs ?? [],
  })
})
const effectiveOptimizerSettings = computed(() => {
  if (!catalogStore.catalog) return {}
  if (buildStore.agentId && optimizerStore.activeAgentId === buildStore.agentId) {
    return optimizerStore.settings
  }
  return readOptimizerSettingsForAgent(selectedAgent.value, catalogStore.catalog)
})
const equippedDiscsForCustomImport = computed(() => {
  if (!inventoryReady.value) return []
  if (!isCustomPanelMode.value || buildStore.discMode !== "optimized") {
    return selectedDriveDiscs.value
  }
  const ownerId = String(inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default")
  const memoryAligned = optimizerStore.completedOwnerId === ownerId
    && optimizerStore.completedAgentId === buildStore.agentId
    && Boolean(selectedOptimizedScheme.value)
  if (memoryAligned) return selectedDriveDiscs.value
  const saved = readValidOptimizerResults(ownerId, buildStore.agentId, inventoryStore.driveDiscs, catalogFingerprint.value)
  const scheme = saved?.schemes.find(item => Number(item.rank) === Number(buildStore.selectedOptimizedRank))
    ?? saved?.schemes[0]
  if (scheme?.driveDiscs?.length) {
    return inventoryStore.calculatorDriveDiscs({
      mode: "optimized",
      idsBySlot: buildStore.manualDriveDiscIdsBySlot,
      loadoutId: "",
      agentId: buildStore.agentId,
      optimizedDriveDiscs: scheme.driveDiscs,
    })
  }
  // 缓存优化结果缺失或已失效时回退到自选配装，避免自定义面板模式下导入入口消失。
  return inventoryStore.calculatorDriveDiscs({
    mode: "manual",
    idsBySlot: buildStore.manualDriveDiscIdsBySlot,
    loadoutId: "",
    agentId: buildStore.agentId,
    optimizedDriveDiscs: [],
  })
})
const selectedDriveDiscRuntimeInputs = computed(() => {
  if (!catalogStore.catalog) {
    return {}
  }
  return activeDriveDisc4pcRuntimeInputs(catalogStore.catalog, selectedDriveDiscs.value, effectiveOptimizerSettings.value)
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
const driveDiscModeOptions = [
  { label: "自选", value: "manual" },
  { label: "已有套装", value: "loadout" },
  { label: "优化结果", value: "optimized" },
]
const mainStatOptionsBySlot = computed(() => {
  const pools = catalogStore.meta?.statRules?.driveDisc?.mainStatPools ?? {}
  const fallback = ["critRate", "critDmg", "atkPct", "hpPct", "defPct", "anomalyProficiency", "anomalyMastery", "energyRegen"]
  return Object.fromEntries([4, 5, 6].map(slot => {
    const pool = pools[String(slot)] ?? fallback
    return [String(slot), pool.map((stat: string) => ({ label: statLabel(stat, catalogStore.meta), value: stat }))]
  }))
})
const topOptimizedResultSchemes = computed(() => optimizerStore.resultSchemes.slice(0, OPTIMIZED_RESULT_LIMIT))
const canDisplayResult = computed(() => buildReady.value && (isCustomPanelMode.value
  ? customPanelStore.ownerId === initializedOwner.value && customPanelStore.agentId === buildStore.agentId
  : inventoryBound.value && !inventoryLoadError.value && inventoryStore.store?.currentOwnerId === initializedOwner.value))
const activeOutOfCombat = computed(() => !canDisplayResult.value ? null
  : isCustomPanelMode.value ? customPanelStore.outOfCombat : buildStore.outOfCombat)
const activeCalcResult = computed(() => !canDisplayResult.value ? null
  : isCustomPanelMode.value ? customPanelStore.result : buildStore.result)
const activeCalcError = computed(() => !canDisplayResult.value ? ""
  : isCustomPanelMode.value ? customPanelStore.error : buildStore.error)
const whiteBoxContextKey = computed(() => `${String(accountStore.currentOwnerId ?? "default")}|${workbenchMode.value}|${String(buildStore.agentId ?? "")}`)
const resultColumnContext = computed(() => ({
  result: activeCalcResult.value,
  outOfCombat: activeOutOfCombat.value,
  error: activeCalcError.value,
  whiteBoxContextKey: whiteBoxContextKey.value,
}))
const isLuminescenceScore = computed(() => ["luminescenceTeamScore", "luminescenceScore"]
  .includes(String(activeCalcResult.value?.damage?.objectiveKind ?? "")))
const currentLuminescenceDamageMultiplier = computed(() => {
  const event = (activeCalcResult.value?.damage?.events ?? [])
    .find((item: any) => item?.settlementType === "luminescence")
  if (!event) return undefined
  const value = Number(event?.luminescence?.luminescenceDamageMultiplier)
  return Number.isFinite(value) && value >= 0 ? value : undefined
})
const currentTeamAnomalyDamageMultiplier = computed(() => {
  const event = (activeCalcResult.value?.damage?.events ?? [])
    .find((item: any) => item?.settlementType === "luminescence")
  if (!event) return undefined
  const value = Number(event?.luminescence?.teamAnomalyDamageMultiplier)
  return Number.isFinite(value) && value >= 0 ? value : undefined
})

const currentScoreSuffix = computed(() => isLuminescenceScore.value
  ? String(buildStore.result?.damage?.scoreSuffix ?? "× k")
  : "")

const selectedDriveDiscRows = computed<Array<{
  slot: number
  disc: any | null
  differsFromManual: boolean
  manualDifferenceLabel: string
}>>(() => {
  const inventoryById = new Map<string, any>(
    inventoryReady.value
      ? inventoryStore.driveDiscs.map((disc: any) => [String(disc.id), disc] as [string, any])
      : [],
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
  const resolvedManualIdBySlot = new Map<number, string>()
  for (const slot of DRIVE_DISC_DISPLAY_SLOTS) {
    const rawId = String(buildStore.manualDriveDiscIdsBySlot?.[String(slot)] ?? "").trim()
    if (rawId && inventoryById.has(rawId)) {
      resolvedManualIdBySlot.set(slot, rawId)
    }
  }
  const compareManual = buildStore.discMode !== "manual" && resolvedManualIdBySlot.size > 0
  return DRIVE_DISC_DISPLAY_SLOTS.map(slot => {
    const disc = bySlot.get(slot) ?? null
    const manualId = resolvedManualIdBySlot.get(slot) ?? ""
    const differsFromManual = Boolean(compareManual && disc?.id && String(disc.id) !== manualId)
    return {
      slot,
      disc,
      differsFromManual,
      manualDifferenceLabel: differsFromManual
        ? (manualId ? "与当前自选不一致" : "当前自选此号位为空")
        : "",
    }
  })
})
const selectedSchemeInventoryDiscs = computed(() => {
  if (!inventoryReady.value) return DRIVE_DISC_DISPLAY_SLOTS.map(() => null)
  const inventoryById = new Map<string, any>(inventoryStore.driveDiscs.map((disc: any) => [String(disc.id), disc]))
  return selectedDriveDiscRows.value.map(row => {
    const disc = inventoryById.get(String(row.disc?.id ?? ""))
    return disc && Number(disc.partition) === row.slot ? disc : null
  })
})
const selectedSchemeCanBeLocked = computed(() => inventoryReady.value
  && !optimizerStore.resultsAreProvisional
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

const canSaveCurrentScheme = computed(() => {
  if (!inventoryReady.value) return false
  if (buildStore.discMode === "manual") {
    return selectedDriveDiscs.value.length > 0
  }
  if (buildStore.discMode === "optimized") {
    return !optimizerStore.resultsAreProvisional && Boolean(selectedOptimizedScheme.value?.driveDiscs?.length)
  }
  return false
})
const defaultAgentObjectiveMode = computed<OptimizerObjectiveMode>(() => defaultObjectiveModeForAgent(selectedAgent.value))
const recommendedAgentPriorities = computed(() => recommendedPrioritiesForAgent(selectedAgent.value))
const priorityResolutionContext = computed(() => ({
  agent: selectedAgent.value,
  coreSkillLevel: String(buildStore.coreSkillLevel ?? ""),
  cinemaLevel: Number(buildStore.cinemaLevel ?? 0),
  potentialLevel: Number(buildStore.potentialLevel ?? 0),
  skillLevelsByCategory: buildStore.skillLevels,
  activeBuffIds: activeBuffIdsForPanel.value,
  runtimeInputs: buildStore.runtimeInputs,
}))
const isPriorityObjectiveMode = computed(() => optimizerStore.objectiveMode === "priority")
const unresolvedPriorityRules = computed(() => (
  isPriorityObjectiveMode.value
    ? findUnresolvedPriorityRules(optimizerStore.optimizationPriorities, priorityResolutionContext.value)
    : []
))
const hasUnresolvedPriorityRules = computed(() => unresolvedPriorityRules.value.length > 0)
const hasCustomPriorities = computed(() => isPriorityObjectiveMode.value
  && optimizerStore.optimizationPriorities.length > 0
  && (!recommendedAgentPriorities.value.length
    || !sameOptimizationPriorities(optimizerStore.optimizationPriorities, recommendedAgentPriorities.value)))
const priorityChainSummary = computed(() => {
  if (!isPriorityObjectiveMode.value) return ""
  if (hasUnresolvedPriorityRules.value) return "动态目标已失效 · 点击修正"
  const text = formatPriorityChain(optimizerStore.optimizationPriorities, catalogStore.meta, priorityResolutionContext.value)
  return text || "点击配置属性优先级"
})

function switchWorkbenchObjectiveMode(mode: OptimizerObjectiveMode) {
  if (!optimizerReady.value || optimizerStore.isBusy) return
  if (optimizerStore.objectiveMode === mode) return
  if (mode === "priority"
    && !hasActivePriorityObjectives("priority", optimizerStore.optimizationPriorities)
    && !recommendedAgentPriorities.value.some(rule => rule.type !== "output")) {
    pendingOptimizerObjectiveMode.value = "priority"
    showOptimizerConfig.value = true
    return
  }
  optimizerStore.setObjectiveMode(mode, selectedAgent.value, buildStore.agentId)
  if (mode === "damage") {
    optimizerStore.clearUnresolvedPriorityError()
  }
}

const optimizerConditions = computed(() => {
  if (!optimizerReady.value) return { mainStats: "条件暂不可用", minimum: "", title: "请先加载库存" }
  const slots = ["4", "5", "6"].filter(slot => optimizerStore.mainStatLimits[slot]?.length)
  const mainStats = !slots.length ? "主词条不限"
    : slots.length === 3 ? "主词条已限定" : slots.join("、") + " 号位已限定"
  const limits = minimumSummary(optimizerStore.minimums)
  const first = limits[0] ?? "面板不限"
  const constraintParts = [mainStats, ...(limits.length ? limits : [first])]
  return {
    mainStats,
    minimum: limits.length > 1 ? first + " 等 " + limits.length + " 项" : first,
    title: isPriorityObjectiveMode.value && priorityChainSummary.value
      ? `${priorityChainSummary.value} · ${constraintParts.join(" · ")}`
      : constraintParts.join(" · "),
  }
})
watch(topOptimizedResultSchemes, schemes => {
  if (isCustomPanelMode.value) return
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
const fourPieceRuntimeBuffs = computed(() => selectedOptimizerSets.value.flatMap((set: any) =>
  fourPieceBuffEntriesForSet(set).map(buff => ({
    ...buff,
    icon: thumbnailForDriveDiscSet(set),
    description: set.fourPiece?.effectText ?? buff.description,
  })),
))
const optimizerRecommendations = computed(() => ({
  mainStatLimits: recommendedMainStats(selectedAgent.value),
  fourPieceBuffRuntimeInputs: preferredFourPieceBuffRuntimeInputs(selectedAgent.value, catalogStore.catalog),
}))
// This is a per-slot check. The optimizer validates full 4+2 combinations.
const availableMainStats = computed(() => {
  if (!showOptimizerConfig.value || !inventoryStore.store || inventoryStore.loading || inventoryLoadError.value
    || !optimizerStore.fourPieceSetIds.length) return null
  const allowed = optimizerStore.twoPieceSetIds.length
    ? new Set([...optimizerStore.twoPieceSetIds, ...optimizerStore.fourPieceSetIds]) : null
  const stats: Record<string, Set<string>> = { 4: new Set(), 5: new Set(), 6: new Set() }
  const owner = inventoryStore.store.currentOwnerId ?? accountStore.currentOwnerId ?? "default"
  for (const disc of inventoryStore.driveDiscs) {
    const pool = stats[disc.partition]
    const stat = disc.mainStat?.stat
    if (!pool || !stat || stat === "unknown" || !disc.setId || (disc.ownerId ?? "default") !== owner) continue
    if (allowed && !allowed.has(disc.setId)) continue
    if (driveDiscUsageStateForAgent(disc, buildStore.agentId).available) pool.add(stat)
  }
  return stats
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
  skillLevels: buildStore.skillLevels,
}))
const activeSharedMechanismConflicts = computed(() => resolveSharedMechanismRuntimeInputs(
  buildStore.runtimeInputs,
  [
    ...(combatBuffGroupsForWorkbench.value.self ?? []),
    ...(combatBuffGroupsForWorkbench.value.teammate ?? []),
  ],
  {
    buffPickerState: buildStore.buffPickerState,
    activeBuffIds: activeBuffIdsForPanel.value,
  },
).conflicts)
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
const customTotalBuffCount = computed(() => buildStore.addedBuffs
  .filter((buff: any) => buff?.sourceKind === "custom").length)
const customAddedBuffCount = computed(() => buildStore.addedBuffs
  .filter((buff: any) => buff?.sourceKind === "custom" && isCustomBuffEnabled(buff)).length)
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
    text: customTotalBuffCount.value > 0
      ? (customAddedBuffCount.value < customTotalBuffCount.value
        ? `${customAddedBuffCount.value}/${customTotalBuffCount.value}`
        : `${customAddedBuffCount.value} 项`)
      : "0",
  },
])
const envSummaryText = computed(() => {
  const parts: string[] = []
  if (fieldBuffCount.value) parts.push(`场地 ${fieldBuffCount.value}`)
  if (bossBuffCount.value) parts.push(`Boss ${bossBuffCount.value}`)
  if (customAddedBuffCount.value) {
    parts.push(customAddedBuffCount.value < customTotalBuffCount.value
      ? `自定义 ${customAddedBuffCount.value}/${customTotalBuffCount.value}`
      : `自定义 ${customAddedBuffCount.value}`)
  } else if (customTotalBuffCount.value) {
    parts.push(`自定义 0/${customTotalBuffCount.value}`)
  }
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
const emberSettlementEventCount = computed(() => (activeCalcResult.value?.damage?.events ?? [])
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
    return `优化完成 · 找到 ${optimizerStore.resultSchemes.length} 套`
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
  if (isCustomPanelMode.value) {
    const ownerId = String(accountStore.currentOwnerId ?? "default")
    if (agentId === buildStore.agentId) return customPanelStore.lastAnomalySourceSnapshot
    return savedCustomAnomalySourceSnapshotForAgent(ownerId, agentId)
  }
  if (agentId === buildStore.agentId) return buildStore.lastAnomalySourceSnapshot
  return savedAnomalySourceSnapshotForAgent(agentId)
}
const optimizerInventoryStale = computed(() => optimizerStore.inventoryRestrictionsChanged(
  inventoryStore.store,
  inventoryStore.store?.currentOwnerId ?? "default",
  buildStore.agentId,
))

const optimizerCalculationStale = computed<boolean | null>(() => {
  if (!catalogStore.catalog || !catalogStore.meta || !buildStore.agentId || !buildStore.wEngineId) {
    return null
  }
  try {
    return optimizerStore.calculationInputChanged(optimizerInput())
  } catch {
    return null
  }
})
const optimizerResultsAreStale = computed(() => optimizerStore.resultsAreStale || optimizerCalculationStale.value === true)
const currentDriveDiscScore = computed<number | null>(() => {
  const damage = activeCalcResult.value?.damage ?? {}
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
const optimalComparisonContextValid = computed(() => Boolean(
  inventoryReady.value
  && !catalogStore.error
  && catalogFingerprint.value
  && optimizerStore.completedOwnerId === accountStore.currentOwnerId
  && optimizerStore.completedAgentId === buildStore.agentId
  && optimizerStore.catalogFingerprint === catalogFingerprint.value
  && optimizerCalculationStale.value !== null
  && !optimizerStore.resultsAreProvisional
  && !optimizerResultsAreStale.value
  && !optimizerInventoryStale.value
  && optimizerStore.completedSettingsFingerprint
  && optimizerStore.completedInventoryFingerprint
  && optimizerStore.completedCalculationInputFingerprint,
))
const bestOptimizedScheme = computed(() => (
  topOptimizedResultSchemes.value.find(scheme => Number(scheme.rank) === 1) ?? null
))
const optimalComparison = computed(() => evaluateOptimalComparison({
  contextValid: optimalComparisonContextValid.value,
  bestScheme: bestOptimizedScheme.value,
  selectedDiscs: selectedDriveDiscs.value,
  selectedScore: unifiedDisplayScore.value,
}))
const optimizerReferenceScore = computed<number | null>(() => (
  optimalComparison.value.visible ? optimalComparison.value.referenceScore : null
))
const optimizerSettingsAligned = computed(() => Boolean(
  buildStore.agentId && optimizerStore.activeAgentId === buildStore.agentId,
))
const workbenchObjectiveDisplay = computed(() => evaluateWorkbenchObjectiveDisplay({
  objectiveMode: optimizerSettingsAligned.value ? optimizerStore.objectiveMode : "damage",
  priorities: optimizerSettingsAligned.value ? optimizerStore.optimizationPriorities : [],
  agent: selectedAgent.value,
  meta: catalogStore.meta,
  priorityContext: priorityResolutionContext.value,
  outOfCombatPanel: activeOutOfCombat.value?.panel ?? null,
  currentDamage: unifiedDisplayScore.value,
  referenceScheme: bestOptimizedScheme.value,
  referenceValid: optimalComparisonContextValid.value,
  sameAsReference: optimalComparison.value.sameLoadout,
  isStale: buildStore.discMode === "optimized" && (optimizerResultsAreStale.value || optimizerInventoryStale.value),
  isManualOutsideReference: buildStore.discMode !== "optimized",
  candidateSchemes: topOptimizedResultSchemes.value,
}))
const showDriveDiscComparisonPercentage = computed(() => !workbenchObjectiveDisplay.value.active && optimalComparison.value.visible)
const canOpenOptimizerComparison = computed(() => topOptimizedResultSchemes.value.length > 0 && !optimizerStore.resultsAreProvisional)
const manualDiscsForComparison = computed(() => {
  if (!showOptimizerComparison.value || !inventoryReady.value) return []
  return inventoryStore.calculatorDriveDiscs({
    mode: "manual",
    idsBySlot: buildStore.manualDriveDiscIdsBySlot,
    loadoutId: "",
    agentId: buildStore.agentId,
    optimizedDriveDiscs: [],
  })
})
const manualComparisonSnapshot = computed(() => {
  if (!showOptimizerComparison.value || !manualDiscsForComparison.value.length || !catalogStore.catalog || !catalogStore.meta) {
    return { panel: null as Record<string, number> | null, score: null as number | null, setText: "" }
  }
  try {
    const manualRuntime = activeDriveDisc4pcRuntimeInputs(catalogStore.catalog, manualDiscsForComparison.value, optimizerStore.settings)
    const input = buildStore.buildInput(catalogStore.catalog, catalogStore.meta, manualDiscsForComparison.value, { runtimeInputs: manualRuntime })
    const out = calculateOutOfCombatPanel(catalogStore.catalog, input)
    const counts = new Map<string, { name: string, count: number }>()
    for (const disc of manualDiscsForComparison.value) {
      const id = String(disc?.setId ?? "")
      if (!id) continue
      const name = driveDiscSetName(disc)
      const existing = counts.get(id)
      if (existing) existing.count += 1
      else counts.set(id, { name, count: 1 })
    }
    const setText = [...counts.values()]
      .filter(item => item.count >= 2)
      .sort((a, b) => b.count - a.count)
      .map(item => `${item.name} ${item.count >= 4 ? "4" : "2"}`)
      .join(" + ") || "散件"
    const score = buildStore.discMode === "manual" ? currentDriveDiscScore.value : null
    return { panel: out?.panel ?? null, score, setText }
  } catch {
    return { panel: null, score: null, setText: "" }
  }
})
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

const sharedCombatSignature = computed(() => JSON.stringify({
  ownerId: accountStore.currentOwnerId ?? "default",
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
  teammateCinemaLevels: buildStore.teammateCinemaLevels(catalogStore.meta),
  teammateIds: buildStore.fieldTeammateIds(catalogStore.meta),
  addedBuffs: buildStore.addedBuffs,
  runtimeInputs: buildStore.runtimeInputs,
  uncheckedDefaultBuffs: buildStore.manuallyUncheckedDefaultBuffIds,
  damageConfig: buildStore.damageConfig,
  targetConfig: buildStore.targetConfig,
  luminescenceValid: luminescenceParametersValid.value,
  luminescenceDraft: luminescenceDraftPatch.value,
}))

const buildSignature = computed(() => JSON.stringify({
  shared: sharedCombatSignature.value,
  discMode: buildStore.discMode,
  manualDriveDiscIdsBySlot: buildStore.manualDriveDiscIdsBySlot,
  loadoutId: buildStore.selectedLoadoutId,
  optimizedRank: buildStore.selectedOptimizedRank,
  discs: selectedDriveDiscs.value.map((disc: any) => disc.id),
  driveDiscRuntimeInputs: selectedDriveDiscRuntimeInputs.value,
}))

watch(buildSignature, () => {
  if (!isCustomPanelMode.value) recalculate()
})

watch(sharedCombatSignature, () => {
  if (isCustomPanelMode.value) recalculate()
})

watch(isCustomPanelMode, customActive => {
  if (customActive) {
    optimizationRequest += 1
    if (optimizerStore.isBusy) {
      optimizerStore.cancel()
    }
    showOptimizerConfig.value = false
    showOptimizerComparison.value = false
    showDriveDiscAnalysis.value = false
    showFourPieceSetModal.value = false
    showTwoPieceSetModal.value = false
    showManualDiscPicker.value = false
    showSaveLoadoutModal.value = false
    showSchemeReservationConflict.value = false
    recalculate()
    return
  }
  void customPanelStore.flushPendingSave()
  customPanelStore.cancelPendingWork()
  void nextTick(() => {
    if (disposed || isCustomPanelMode.value) return
    observeSetChipsWidth()
    if (!inventoryReady.value || workbenchLoadStatus.value !== "ready") {
      retryWorkbench()
      return
    }
    if (catalogStore.catalog) {
      optimizerStore.loadAgentSettings(
        catalogStore.displayAgents.find((item: any) => item.id === buildStore.agentId),
        catalogStore.catalog,
      )
      restoreOptimizerResults()
    }
    recalculate()
  })
})

// 结果条的涨跌只比较同一账号、角色、模式、同一驱动盘方案下的参数调整；
// 切换角色、模式、方案来源、已有套装、优化结果第几套，或优化过程中结果刷新时只重置基准。
// 自选模式下手动换盘属于参数调整，仍显示涨跌。
const summaryContextKey = computed(() => {
  const owner = String(accountStore.currentOwnerId ?? "default")
  if (isCustomPanelMode.value) {
    return `${owner}|customPanel|${buildStore.agentId}`
  }
  const mode = buildStore.discMode
  const scheme = mode === "manual"
    ? ""
    : selectedDriveDiscs.value.map((disc: any) => disc.id).join(",")
  return `${owner}|driveDisc|${buildStore.agentId}|${mode}|${scheme}`
})

function recalculate() {
  if (!buildReady.value || disposed) return
  if (!catalogStore.catalog || !catalogStore.meta || !buildStore.agentId || !buildStore.wEngineId) {
    return
  }
  if (isCustomPanelMode.value) {
    const ownerId = String(accountStore.currentOwnerId ?? "default")
    const sharedInput = buildStore.buildInput(catalogStore.catalog, catalogStore.meta, [])
    void customPanelStore.loadForContext(ownerId, buildStore.agentId, catalogStore.catalog, sharedInput, {
      luminescenceValid: luminescenceParametersValid.value,
    })
    return
  }
  if (!inventoryReady.value) {
    return
  }
  buildStore.calculate(catalogStore.catalog, catalogStore.meta, selectedDriveDiscs.value, selectedBuildOptions.value)
}

function handleImportEquippedToCustomPanel() {
  const discs = equippedDiscsForCustomImport.value
  if (!catalogStore.catalog || !catalogStore.meta || !inventoryReady.value || !discs.length) return
  try {
    const input = buildStore.buildInput(catalogStore.catalog, catalogStore.meta, discs)
    const out = calculateOutOfCombatPanel(catalogStore.catalog, input)
    const runtimeInputs = activeDriveDisc4pcRuntimeInputs(catalogStore.catalog, discs, effectiveOptimizerSettings.value)
    void customPanelStore.importFromEquipped(
      out?.panel ?? {},
      discs,
      runtimeInputs,
    )
    message.success("已填入当前穿戴面板、套装与触发设置")
  } catch (error) {
    message.error(error instanceof Error ? error.message : "读取当前配装失败")
  }
}

const buffPickerNextStepLabel = computed(() => {
  if (buffPickerScope.value === "character") return "去配队"
  if (buffPickerScope.value === "team") return "去环境 Buff"
  return "去技能循环"
})

async function advanceFromBuffPicker() {
  const fromScope = buffPickerScope.value
  if (fromScope === "environment") prefetchModal(loadCalculationConfigModal)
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
  prefetchModal(loadBuffPickerModal)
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
  luminescenceDraftPatch.value = null
  buildStore.setDamageConfig(config, selectedAgent.value)
}

async function saveCalculationAndTargetConfig(payload: { damageConfig: any, targetConfig?: any, detachBoss?: boolean }) {
  await buildStore.applyCalculationAndTargetConfig(payload, selectedAgent.value, catalogStore.meta)
  luminescenceDraftPatch.value = null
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
  const nextCandidate = {
    ...current,
    ...(luminescenceDraftPatch.value ?? {}),
    ...patch,
  }
  const nextResolved = resolveLuminescenceParameters(nextCandidate)
  if (!nextResolved.valid) {
    luminescenceDraftPatch.value = {
      ...(luminescenceDraftPatch.value ?? {}),
      ...patch,
    }
    return
  }
  const events = [...(buildStore.damageConfig.events ?? [])]
  const index = events.findIndex((event: any) => event === current
    || (event?.id === current?.id && isLuminescenceSettlement(event)))
  if (index < 0) return
  if (luminescenceDraftPatch.value) {
    events[index] = { ...events[index], ...luminescenceDraftPatch.value }
  }
  luminescenceDraftPatch.value = null
  events[index] = { ...events[index], ...patch }
  buildStore.setDamageConfig({
    ...buildStore.damageConfig,
    events,
  }, selectedAgent.value)
}

function saveOptimizerConfig(config: any) {
  if (!optimizerReady.value || !showOptimizerConfig.value) return
  try {
    optimizerStore.applyAdvancedSettings(config, buildStore.agentId)
    showOptimizerConfig.value = false
  } catch {
    message.error("保存失败，请检查浏览器存储空间后重试。")
  }
}

function selectAgent(agentId: string) {
  if (!buildReady.value) return
  buildStore.selectAgent(agentId, catalogStore.meta)
  if (inventoryReady.value) {
    void refreshAutomaticTeammates().catch(error => {
      if (!disposed) message.error(error instanceof Error ? error.message : '队友资料同步失败，请打开 Buff 配置重试。')
    })
  }
  if (!isCustomPanelMode.value && inventoryReady.value) {
    optimizerStore.loadAgentSettings(
      catalogStore.displayAgents.find((item: any) => item.id === agentId),
      catalogStore.catalog,
    )
  }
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
  if (isCustomPanelMode.value || !optimizerReady.value) return
  const request = ++optimizationRequest
  const requestedOwnerId = accountStore.currentOwnerId
  const requestedAgentId = buildStore.agentId
  const isCurrent = () => !disposed && !isCustomPanelMode.value && request === optimizationRequest
    && requestedOwnerId === accountStore.currentOwnerId && requestedAgentId === buildStore.agentId
  optimizerStore.setCatalogFingerprint(catalogFingerprint.value)
  try {
    const loaded = await inventoryStore.load()
    if (loaded === "failed" || loaded === "superseded" || inventoryStore.error
      || inventoryStore.store?.currentOwnerId !== requestedOwnerId) throw new Error("库存加载失败，请重试。")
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
  if (hasUnresolvedPriorityRules.value) {
    optimizerStore.failBeforeRun(
      "存在已失效的动态优化目标，无法执行优化。请打开优化条件修正或恢复推荐，或切换为伤害优先模式。",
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

const {
  openSaveCurrentLoadout: openDraft, showSaveLoadoutModal, loadoutNameDraft, saveLoadoutBusy,
  saveLoadoutError, saveLoadoutTitle, saveLoadoutDiscCount, saveLoadoutSummaryText, saveLoadoutMissingSlots,
  updateSaveLoadoutModalVisibility, closeSaveLoadoutModal, saveLoadoutFromModal,
} = useSaveLoadout(
  (draft, options) => inventoryStore.saveLoadout(draft, options),
  (id, ownerId, agentId) => {
    if (accountStore.currentOwnerId === ownerId && buildStore.agentId === agentId
      && inventoryStore.store?.currentOwnerId === ownerId) buildStore.selectLoadout(id)
  },
  message,
)

function openSaveCurrentLoadout() {
  if (!inventoryReady.value) return
  const optimized = buildStore.discMode === "optimized"
  if (optimized && optimizerStore.resultsAreProvisional) return
  const scheme = optimized ? selectedOptimizedScheme.value : null
  const discs = optimized ? scheme?.driveDiscs : selectedDriveDiscs.value
  if (!discs?.length) return
  openDraft({
    mode: optimized ? "optimized" : "manual",
    ownerId: String(inventoryStore.store?.currentOwnerId ?? accountStore.currentOwnerId ?? "default"),
    agentId: String(buildStore.agentId ?? ""), defaultName: defaultLoadoutName(),
    summaryText: buildSaveLoadoutSummaryText(discs), discs, rank: scheme?.rank, score: scheme?.score,
  })
}

const legacyTeammateResetModalState = computed(() => ({
  show: showLegacyTeammateResetModal.value,
  busy: legacyTeammateResetBusy.value,
}))

const luminescenceModalState = computed(() => ({
  show: showLuminescenceModal.value,
  event: displayedLuminescenceEvent.value,
  valid: luminescenceParametersValid.value,
  disabled: optimizerStore.isBusy,
}))

const optimizerErrorModalState = computed(() => ({
  show: showOptimizerErrorDetail.value,
  message: optimizerStore.error,
}))

const enemyTargetModalState = computed(() => ({
  show: showEnemyTargetModal.value,
  targetConfig: effectiveTargetConfig.value,
  meta: catalogStore.meta,
  damageElement: currentDamageElement.value,
  linkedBoss: activeLinkedBoss.value,
}))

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
  if (schemeReservationBusy.value) return false
  if (action.ownerId && (action.ownerId !== accountStore.currentOwnerId
    || action.ownerId !== inventoryStore.store?.currentOwnerId || action.agentId !== buildStore.agentId)) {
    showSchemeReservationConflict.value = false
    pendingSchemeReservation.value = null
    schemeReservationConflicts.value = []
    message.warning("账号或角色已切换，请重新选择方案后操作")
    return false
  }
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

const provisionalScheme = computed(() => buildStore.discMode === "optimized" && optimizerStore.resultsAreProvisional)

async function toggleSchemeDiscReservation(disc: any) {
  if (provisionalScheme.value || !inventoryReady.value) return
  const inventoryDisc = inventoryStore.driveDiscs.find((item: any) => item.id === disc?.id)
  if (!inventoryDisc?.id || !buildStore.agentId) return
  const currentAgentId = String(inventoryDisc.reservedForAgentId ?? "").trim()
  await applySchemeDiscReservation({
    kind: "reservation",
    discId: inventoryDisc.id,
    agentId: currentAgentId === buildStore.agentId ? null : buildStore.agentId,
    contextAgentId: buildStore.agentId,
    ownerId: accountStore.currentOwnerId,
  })
}

async function toggleSchemeDiscExclusion(disc: any) {
  if (provisionalScheme.value || !inventoryReady.value) return
  const inventoryDisc = inventoryStore.driveDiscs.find((item: any) => item.id === disc?.id)
  if (!inventoryDisc?.id || !buildStore.agentId) return
  const state = driveDiscUsageStateForAgent(inventoryDisc, buildStore.agentId).state
  if (state === "excluded-by-reservation") return
  await applySchemeDiscExclusion({
    kind: "exclusion",
    discId: inventoryDisc.id,
    agentId: buildStore.agentId,
    ownerId: accountStore.currentOwnerId,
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
  if (buildStore.discMode !== "manual" || !inventoryReady.value) {
    return
  }
  prefetchModal(loadDriveDiscPickerModal)
  activeManualDiscSlot.value = Number(slot)
  showManualDiscPicker.value = true
}

function selectManualDriveDisc(disc: any) {
  if (!inventoryReady.value || !showManualDiscPicker.value || !activeManualDiscSlot.value || !disc?.id) {
    return
  }
  buildStore.setManualDriveDisc(activeManualDiscSlot.value, disc.id)
  showManualDiscPicker.value = false
}

function clearManualDriveDiscSlot() {
  if (!inventoryReady.value || !showManualDiscPicker.value || !activeManualDiscSlot.value) {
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

function twoPieceSetEffectText(set: any) {
  return buffEffectLines(set?.twoPiece, undefined, catalogStore.meta).join("；") || "2件套效果未录入"
}

function openFourPieceSetModal() {
  if (!optimizerReady.value) return
  prefetchModal(loadOptimizerSetChoiceModal)
  fourPieceSetModalInitialIds.value = [...optimizerStore.fourPieceSetIds]
  showFourPieceSetModal.value = true
}

function applyFourPieceSetModalSelection(ids: string[]) {
  if (!optimizerReady.value || !showFourPieceSetModal.value) return
  optimizerStore.setFourPieceSets(ids, buildStore.agentId)
  showFourPieceSetModal.value = false
}

function openTwoPieceSetModal() {
  if (!optimizerReady.value) return
  prefetchModal(loadOptimizerSetChoiceModal)
  twoPieceSetModalInitialIds.value = [...optimizerStore.twoPieceSetIds]
  showTwoPieceSetModal.value = true
}

function applyTwoPieceSetModalSelection(ids: string[]) {
  if (!optimizerReady.value || !showTwoPieceSetModal.value) return
  optimizerStore.setTwoPieceSetIds(ids, buildStore.agentId)
  showTwoPieceSetModal.value = false
}

function removeTwoPieceSet(id: string) {
  if (!optimizerReady.value) return
  optimizerStore.setTwoPieceSetIds(optimizerStore.twoPieceSetIds.filter(setId => setId !== id), buildStore.agentId)
}

function clearTwoPieceSetLimits() {
  if (!optimizerReady.value) return
  optimizerStore.setTwoPieceSetIds([], buildStore.agentId)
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
    <div class="workbench-mode-bar" data-testid="workbench-mode-bar">
      <WorkbenchSegmentedControl
        class="workbench-mode-switch"
        :model-value="workbenchMode"
        :options="workbenchModeOptions"
        aria-label="工作台配装模式"
        data-testid="workbench-mode-switch"
        @update:model-value="switchWorkbenchMode"
      />
    </div>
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
            @pointerenter="prefetchModal(loadBuffPickerModal)"
            @focus="prefetchModal(loadBuffPickerModal)"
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
      <section
        class="workbench-card workbench-section card-team"
        @pointerenter="prefetchModal(loadBuffPickerModal)"
        @focusin="prefetchModal(loadBuffPickerModal)"
      >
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
            <NButton size="tiny" @click="retryWorkbench">重试</NButton>
          </p>
          <p
            v-for="conflict in activeSharedMechanismConflicts"
            :key="conflict.key"
            class="workbench-inline-notice"
            role="status"
            data-testid="workbench-shared-mechanism-conflict-notice"
          >{{ conflict.message }}</p>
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
      <section
        class="workbench-card workbench-section card-env"
        @pointerenter="prefetchModal(loadBuffPickerModal)"
        @focusin="prefetchModal(loadBuffPickerModal)"
      >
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
            v-if="!isPureLuminescenceMode"
            type="button"
            class="battle-row battle-row--clickable"
            :title="damageEventTooltipText"
            :disabled="optimizerStore.isBusy || !selectedAgent"
            @pointerenter="prefetchModal(loadCalculationConfigModal)"
            @focus="prefetchModal(loadCalculationConfigModal)"
            @click="selectedAgent && (showCalculationConfig = true)"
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
            v-if="displayedLuminescenceEvent"
            class="battle-row battle-row--luminescence"
            :class="{ 'is-error': !luminescenceParametersValid }"
            data-testid="luminescence-summary-row"
          >
            <LuminescenceParameterFields
              :event="displayedLuminescenceEvent"
              :disabled="optimizerStore.isBusy"
              variant="compact"
              @update="updateLuminescenceParameters"
            />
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
              :disabled="!selectedAgent"
              data-testid="open-enemy-target-modal"
              @click="selectedAgent && (showEnemyTargetModal = true)"
            >{{ bossCompactSummary.isBossLinked ? '查看目标' : 'Boss 设置' }}</NButton>
          </div>

          <NButton
            class="left-sec-btn workbench-action-button card-battle-cta"
            size="small"
            data-testid="open-calculation-config"
            :disabled="optimizerStore.isBusy || !selectedAgent"
            @pointerenter="prefetchModal(loadCalculationConfigModal)"
            @focus="prefetchModal(loadCalculationConfigModal)"
            @click="selectedAgent && (showCalculationConfig = true)"
          >
            <template #icon><CheckSquare :size="15" /></template>
            <span>配置技能循环与目标</span>
            <ArrowRight :size="14" class="workbench-action-arrow" aria-hidden="true" />
          </NButton>
        </div>
      </section>
    </aside>

    <main class="workbench-center workbench-column">
      <CustomPanelWorkbenchColumn
        v-if="isCustomPanelMode"
        :catalog="catalogStore.catalog"
        :meta="catalogStore.meta"
        :selected-agent="selectedAgent"
        :drive-disc-sets="catalogStore.displayDriveDiscSets"
        :can-import-from-equipped="equippedDiscsForCustomImport.length > 0"
        :luminescence-parameters-valid="luminescenceParametersValid"
        @import-equipped="handleImportEquippedToCustomPanel"
      />
      <template v-else>
      <section class="workbench-card workbench-section optimizer-constraint-panel card-opt-top">
        <div class="panel-header workbench-section-header opt-top-head">
          <div class="opt-head-left">
            <div class="workbench-card-title-group">
              <SlidersHorizontal :size="15" class="workbench-card-title-icon" aria-hidden="true" />
              <h2 class="panel-title">驱动盘优化</h2>
            </div>
            <div
              class="opt-mode-switch"
              role="radiogroup"
              aria-label="驱动盘优化目标模式"
              data-testid="workbench-objective-mode-switch"
            >
              <button
                type="button"
                class="opt-mode-btn"
                role="radio"
                data-testid="workbench-objective-mode-damage"
                :aria-checked="optimizerStore.objectiveMode === 'damage'"
                :class="{ 'is-active': optimizerStore.objectiveMode === 'damage' }"
                :disabled="!optimizerReady || optimizerStore.isBusy"
                @click="switchWorkbenchObjectiveMode('damage')"
              >
                <span>伤害优先</span>
                <em v-if="defaultAgentObjectiveMode === 'damage'" class="opt-mode-rec" title="该角色默认推荐">荐</em>
              </button>
              <button
                type="button"
                class="opt-mode-btn"
                role="radio"
                data-testid="workbench-objective-mode-priority"
                :aria-checked="optimizerStore.objectiveMode === 'priority'"
                :class="{ 'is-active': optimizerStore.objectiveMode === 'priority' }"
                :disabled="!optimizerReady || optimizerStore.isBusy"
                @click="switchWorkbenchObjectiveMode('priority')"
              >
                <span>属性优先</span>
                <em v-if="defaultAgentObjectiveMode === 'priority'" class="opt-mode-rec" title="该角色默认推荐">荐</em>
              </button>
            </div>
          </div>
          <div
            class="opt-status-slot"
            :class="{
              'is-running': optimizerStore.isBusy,
              'is-error': !optimizerStore.isBusy && Boolean(optimizerStore.error),
              'is-warn': !optimizerStore.isBusy && !optimizerStore.error && (optimizerStore.resultsAreProvisional || showExpiredNotice || optimizerResultsAreStale || optimizerInventoryStale || !canTriggerOptimization || Boolean(workbenchObjectiveDisplay.unmetNotice)),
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
                <span>{{ optimizerMissingDiscsError ? "暂无驱动盘" : optimizerStore.error }}</span>
              </span>
              <span class="opt-error-actions">
                <NButton
                  v-if="optimizerMissingDiscsError"
                  size="tiny"
                  text
                  type="primary"
                  data-testid="workbench-opt-error-goto-discs-btn"
                  @click="goToDiscsWarehouse"
                >
                  <span class="opt-action-prefix">前往驱动盘</span><span class="opt-action-short">去</span>仓库
                </NButton>
                <NButton size="tiny" text type="error" @click="showOptimizerErrorDetail = true"><span class="opt-action-prefix">查看</span>详情</NButton>
              </span>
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

            <template v-else-if="workbenchObjectiveDisplay.unmetNotice">
              <span class="opt-status-text" data-testid="optimizer-unmet-notice" :title="workbenchObjectiveDisplay.unmetNoticeTitle || workbenchObjectiveDisplay.unmetNotice">
                {{ workbenchObjectiveDisplay.unmetNotice }}
              </span>
              <span class="opt-status-pill">{{ workbenchObjectiveDisplay.unmetNoticePill || '未全达标' }}</span>
            </template>

            <template v-else-if="optimizerProgressVisible || restoredResultsNoteText">
              <span class="opt-status-text" :data-testid="restoredResultsNoteText && !optimizerProgressVisible ? 'optimizer-restored-results-note' : undefined">
                {{ optimizerProgressVisible ? optimizerStatusSummary : restoredResultsNoteText }}
              </span>
              <span class="opt-status-pill">{{ optimizerProgressVisible ? optimizerElapsed : '已恢复' }}</span>
            </template>

            <span v-else class="opt-status-pill">待优化</span>
          </div>
        </div>

        <div class="workbench-section-body opt-top-body">
          <div
            class="opt-set-grid"
            data-layout-surface="optimizer-set-fields"
            @pointerenter="prefetchModal(loadOptimizerSetChoiceModal)"
            @focusin="prefetchModal(loadOptimizerSetChoiceModal)"
          >
            <div class="opt-set-box" data-layout-field="four-piece-sets">
              <div class="opt-set-head">
                <span>限定 4 件套</span>
                <NButton class="optimizer-set-select-button" :disabled="!optimizerReady" size="tiny" @click="openFourPieceSetModal">选择</NButton>
              </div>
              <div ref="fourPieceChipsEl" class="opt-set-chips" aria-live="polite">
                <template v-if="optimizerReady && selectedOptimizerSets.length">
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
                  <NButton v-if="optimizerReady && optimizerStore.twoPieceSetIds.length" size="tiny" text @click="clearTwoPieceSetLimits">清空</NButton>
                  <NButton class="optimizer-set-select-button" :disabled="!optimizerReady" size="tiny" @click="openTwoPieceSetModal">选择</NButton>
                </span>
              </div>
              <div ref="twoPieceChipsEl" class="opt-set-chips" aria-live="polite">
                <span v-if="!optimizerReady || !selectedTwoPieceSets.length" class="selected-set-empty">自动匹配任意 2 件套</span>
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
          </div>

          <div class="opt-actions-row">
            <button
              class="opt-conditions-summary"
              :class="{ 'opt-conditions-summary--dual': isPriorityObjectiveMode }"
              type="button"
              data-testid="optimizer-condition-summary"
              :disabled="!optimizerReady"
              :title="optimizerConditions.title"
              :aria-label="'编辑优化条件，' + optimizerConditions.title"
              @pointerenter="prefetchModal(loadOptimizerConfigModal)"
              @focus="prefetchModal(loadOptimizerConfigModal)"
              @click="showOptimizerConfig = true"
            >
              <template v-if="isPriorityObjectiveMode">
                <span class="opt-priority-line" data-testid="optimizer-priority-summary-line">
                  <span v-if="hasCustomPriorities" class="opt-custom-badge">已自定义</span>
                  <span class="opt-priority-chain">{{ priorityChainSummary }}</span>
                  <ChevronRight :size="13" aria-hidden="true" />
                </span>
                <span class="opt-constraints-subline">
                  <span>{{ optimizerConditions.mainStats }}</span>
                  <span class="opt-minimum-summary">{{ optimizerConditions.minimum }}</span>
                </span>
              </template>
              <template v-else>
                <span>{{ optimizerConditions.mainStats }}</span>
                <span class="opt-minimum-summary">{{ optimizerConditions.minimum }}</span>
                <ChevronRight :size="14" aria-hidden="true" />
              </template>
            </button>
            <NButton
              class="workbench-action-button workbench-action-button--optimizer"
              data-testid="open-optimizer-config"
              :disabled="!optimizerReady"
              @pointerenter="prefetchModal(loadOptimizerConfigModal)"
              @focus="prefetchModal(loadOptimizerConfigModal)"
              @click="showOptimizerConfig = true"
            >
              <template #icon><SlidersHorizontal :size="16" /></template>
              优化条件
            </NButton>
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
                <div class="disc-help-footer">
                  批量管理或一键重置请前往「驱动盘」页。
                </div>
              </div>
            </NPopover>
          </div>
          <div class="toolbar drive-disc-action-toolbar">
            <NButton
              v-if="canOpenOptimizerComparison"
              class="drive-disc-compare-btn"
              size="small"
              data-testid="open-optimizer-comparison"
              @pointerenter="prefetchModal(loadOptimizerComparisonModal)"
              @focus="prefetchModal(loadOptimizerComparisonModal)"
              @click="showOptimizerComparison = true"
            >
              <template #icon><Columns2 :size="14" /></template>
              方案对比
            </NButton>
            <NButton class="drive-disc-save-btn" size="small" :disabled="!canSaveCurrentScheme" @click="openSaveCurrentLoadout">
              <template #icon><Save :size="14" /></template>
              存为套装
            </NButton>
            <NButton class="drive-disc-analysis-btn" size="small" data-testid="open-drive-disc-analysis" :disabled="!selectedDriveDiscs.length" @pointerenter="prefetchModal(loadDriveDiscAnalysisModal)" @focus="prefetchModal(loadDriveDiscAnalysisModal)" @click="showDriveDiscAnalysis = true">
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
                :options="driveDiscModeOptions.map(option => ({ ...option, disabled: !inventoryReady || option.value === 'optimized' && !optimizerStore.resultSchemes.length }))"
                aria-label="驱动盘方案来源"
                @update:model-value="value => inventoryReady && buildStore.setDiscMode(value as any)"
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
              :same-as-reference="optimalComparison.sameLoadout"
              :stale="buildStore.discMode === 'optimized' && (optimizerResultsAreStale || optimizerInventoryStale)"
              :show-rank="false"
              :show-controls="false"
              :show-score="false"
              :show-percentage="showDriveDiscComparisonPercentage"
              :score-label="isLuminescenceScore ? '队伍异常评分' : '评分'"
              :score-suffix="currentScoreSuffix"
              :score-digits="isLuminescenceScore ? 3 : 0"
              :effective-substat-counts="effectiveDriveDiscSubstats"
              :objective-display="workbenchObjectiveDisplay"
              :can-open-comparison="canOpenOptimizerComparison"
              @open-comparison="showOptimizerComparison = true"
            />
          </div>

          <!-- 固定 38px 模式控制栏（自选 / 已有套装 / 优化结果严格同高） -->
          <div class="mode-control-slot" data-testid="disc-mode-control-slot">
            <div v-if="inventoryUnavailable" class="mode-manual-bar">
              <span class="mode-manual-summary">
                <strong>驱动盘库存暂不可用</strong>
              </span>
              <span class="mode-manual-status mode-manual-status--error" role="alert">
                <span>{{ inventoryLoadError || "驱动盘加载失败" }}</span>
                <NButton size="tiny" secondary type="error" data-testid="workbench-retry-inventory-btn" @click="retryWorkbench">重试加载</NButton>
              </span>
            </div>
            <div v-else-if="buildStore.discMode === 'manual'" class="mode-manual-bar">
              <span class="mode-manual-summary">
                <strong>已装备 {{ selectedDriveDiscs.length }}/6 盘</strong>
                <span>{{ equippedSetCompositionText }}</span>
              </span>
              <button
                v-if="hasNoDriveDiscsInWarehouse"
                type="button"
                class="mode-manual-goto-discs"
                data-testid="workbench-goto-discs-btn"
                @click="goToDiscsWarehouse"
              >
                仓库暂无驱动盘 · 前往驱动盘仓库 →
              </button>
              <span v-else class="mode-manual-tip">点击下方槽位可更换</span>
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
              :stale="optimizerResultsAreStale || optimizerInventoryStale"
              :show-percentage="showDriveDiscComparisonPercentage"
              :reference-score="optimizerReferenceScore ?? undefined"
              :same-as-reference="optimalComparison.sameLoadout"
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

          <div
            class="drive-disc-slot-grid"
            @pointerenter="() => { if (buildStore.discMode === 'manual') prefetchModal(loadDriveDiscPickerModal) }"
            @focusin="() => { if (buildStore.discMode === 'manual') prefetchModal(loadDriveDiscPickerModal) }"
          >
            <DriveDiscSlotCard
              v-for="row in selectedDriveDiscRows"
              :key="row.slot"
              :slot="row.slot"
              :disc="row.disc"
              :drive-disc-sets="catalogStore.displayDriveDiscSets"
              :meta="catalogStore.meta"
              :agents="catalogStore.displayAgents"
              :target-agent-id="buildStore.agentId"
              :interactive="buildStore.discMode === 'manual' && inventoryReady"
              :show-reservation="reservationUiEnabled"
              :reservation-action="reservationUiEnabled && inventoryReady && !provisionalScheme"
              :reservation-busy="schemeReservationBusy"
              :show-exclusion="exclusionUiEnabled"
              :exclusion-action="exclusionUiEnabled && inventoryReady && !provisionalScheme"
              :exclusion-busy="schemeReservationBusy"
              :differs-from-manual="row.differsFromManual"
              :manual-difference-label="row.manualDifferenceLabel"
              stat-layout="vertical"
              @select="openManualDiscPicker"
              @toggle-reservation="toggleSchemeDiscReservation"
              @toggle-exclusion="toggleSchemeDiscExclusion"
            />
          </div>
        </div>
      </section>
      </template>
    </main>

    <WorkbenchResultColumn
      :summary-context-key="summaryContextKey"
      :is-luminescence-score="isLuminescenceScore"
      :luminescence-parameters-valid="luminescenceParametersValid"
      :selected-agent="selectedAgent"
      :selected-skill-catalog="selectedSkillCatalog"
      :calculation-context="resultColumnContext"
      :objective-badges="!isCustomPanelMode && workbenchObjectiveDisplay.active ? workbenchObjectiveDisplay.panelBadges : null"
      @open-luminescence="showLuminescenceModal = true"
    />
  </section>
  </div>

  <WorkbenchQuickModals
    v-model:show-empty-team-modal="showEmptyTeamModal"
    :legacy-teammate-reset="legacyTeammateResetModalState"
    :luminescence="luminescenceModalState"
    :optimizer-error="optimizerErrorModalState"
    :enemy-target="enemyTargetModalState"
    @cancel-legacy-teammate-reset="cancelLegacyTeammateReset"
    @confirm-legacy-teammate-reset="confirmLegacyTeammateReset"
    @empty-team-continue="handleEmptyTeamContinueRun"
    @empty-team-go-config="handleEmptyTeamGoConfig"
    @update:show-luminescence-modal="showLuminescenceModal = $event"
    @update-luminescence="updateLuminescenceParameters"
    @update:show-optimizer-error="showOptimizerErrorDetail = $event"
    @update:show-enemy-target="showEnemyTargetModal = $event"
    @update-target-config="updateTargetConfig"
    @change-boss="openBossFromTargetModal"
    @detach-boss="detachLinkedBossTarget"
  />

  <SchemeReservationConflictModal
    v-model:show="showSchemeReservationConflict"
    :enabled="reservationUiEnabled"
    :mode="schemeRestrictionConfirmMode"
    :conflicts="schemeReservationConflicts"
    :busy="schemeReservationBusy"
    :resolve-disc="schemeConflictDisc"
    :format-set-name="driveDiscSetName"
    :format-main-stat="driveDiscStatText"
    :format-agent-name="agentNameForId"
    @confirm="confirmSchemeReservationTransfer"
  />

  <SaveLoadoutModal
    :show="showSaveLoadoutModal"
    v-model:name="loadoutNameDraft"
    :title="saveLoadoutTitle"
    :busy="saveLoadoutBusy"
    :summary-text="saveLoadoutSummaryText"
    :missing-slots="saveLoadoutMissingSlots"
    :error="saveLoadoutError"
    :disc-count="saveLoadoutDiscCount"
    @update:show="updateSaveLoadoutModalVisibility"
    @cancel="closeSaveLoadoutModal"
    @save="saveLoadoutFromModal"
  />

  <DriveDiscPickerModal
    v-if="mountedModals.manualDiscPicker || showManualDiscPicker"
    v-model:show="showManualDiscPicker"
    :slot="activeManualDiscSlot"
    :discs="inventoryReady ? inventoryStore.driveDiscs : []"
    :selected-id="buildStore.manualDriveDiscIdsBySlot[String(activeManualDiscSlot)] ?? ''"
    :drive-disc-sets="catalogStore.displayDriveDiscSets"
    :meta="catalogStore.meta"
    :agents="catalogStore.displayAgents"
    :target-agent-id="buildStore.agentId"
    :show-reservation="reservationUiEnabled"
    :show-exclusion="exclusionUiEnabled"
    @select="selectManualDriveDisc"
    @clear="clearManualDriveDiscSlot"
  />

  <OptimizerSetChoiceModal
    v-if="mountedModals.fourPieceSet || showFourPieceSetModal"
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
    v-if="mountedModals.twoPieceSet || showTwoPieceSetModal"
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
    v-if="mountedModals.buffPicker || showBuffPicker"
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
    :in-combat-panel="activeCalcResult?.inCombat?.panel"
    :teammate-sources="teammateSources"
    :save="applyBuffs"
    :out-of-combat-panel="activeCalcResult?.outOfCombat?.panel"
    :target-config="buildStore.targetConfig"
    :damage-element="currentDamageElement"
    :next-step-label="buffPickerNextStepLabel"
    :advance-next="advanceFromBuffPicker"
  />

  <CalculationConfigModal
    v-if="mountedModals.calculationConfig || showCalculationConfig"
    v-model:show="showCalculationConfig"
    :damage-config="buildStore.damageConfig"
    :skill-catalog="selectedSkillCatalog"
    :skill-levels="buildStore.skillLevels"
    :meta="catalogStore.meta"
    :agent="selectedAgent"
    :cinema-level="buildStore.cinemaLevel"
    :potential-level="buildStore.potentialLevel"
    :combat-effects="activeCalcResult?.inCombat?.activeEffects ?? []"
    :release-context="{ inCombatPanel: activeCalcResult?.inCombat?.panel, outOfCombatPanel: activeCalcResult?.outOfCombat?.panel, outOfCombatBaseAtk: activeCalcResult?.outOfCombat?.base?.atk, coreSkillLevel: buildStore.coreSkillLevel, luminescenceDamageMultiplier: currentLuminescenceDamageMultiplier, teamAnomalyDamageMultiplier: currentTeamAnomalyDamageMultiplier }"
    :source-snapshot-provider="anomalySourceSnapshotForAgent"
    :target-config="effectiveTargetConfig"
    :linked-boss="activeLinkedBoss"
    :damage-element="currentDamageElement"
    :save-handler="saveCalculationAndTargetConfig"
    @change-boss="openBossFromCalculationModal"
    @save="saveCalculationConfig"
  />

  <OptimizerConfigModal
    v-if="mountedModals.optimizerConfig || showOptimizerConfig"
    v-model:show="showOptimizerConfig"
    :optimizer-config="optimizerStore.modalConfig"
    :initial-objective-mode="pendingOptimizerObjectiveMode"
    :recommendations="optimizerRecommendations"
    :available-main-stats="availableMainStats"
    :current-panel="activeOutOfCombat?.panel"
    :main-stat-options-by-slot="mainStatOptionsBySlot"
    :agent="selectedAgent"
    :meta="catalogStore.meta"
    :priority-context="priorityResolutionContext"
    :minimum-extras="optimizerStore.minimumExtras"
    :four-piece-runtime-buffs="fourPieceRuntimeBuffs"
    @save="saveOptimizerConfig"
  />

  <OptimizerComparisonModal
    v-if="mountedModals.optimizerComparison || showOptimizerComparison"
    v-model:show="showOptimizerComparison"
    :schemes="topOptimizedResultSchemes"
    :selected-rank="buildStore.selectedOptimizedRank"
    :disc-mode="buildStore.discMode"
    :objective-mode="optimizerStore.objectiveMode"
    :priorities="optimizerStore.optimizationPriorities"
    :results-stale="optimizerNeedsRerun"
    :agent="selectedAgent"
    :meta="catalogStore.meta"
    :priority-context="priorityResolutionContext"
    :drive-disc-sets="catalogStore.displayDriveDiscSets"
    :manual-panel="manualComparisonSnapshot.panel"
    :manual-score="manualComparisonSnapshot.score"
    :manual-set-text="manualComparisonSnapshot.setText"
    :has-manual-discs="manualDiscsForComparison.length > 0"
    :is-luminescence-score="isLuminescenceScore"
    :score-suffix="currentScoreSuffix"
    @select-rank="rank => buildStore.selectOptimizedRank(rank)"
  />

  <DriveDiscAnalysisModal
    v-if="mountedModals.driveDiscAnalysis || showDriveDiscAnalysis"
    v-model:show="showDriveDiscAnalysis"
    :catalog="catalogStore.catalog"
    :meta="catalogStore.meta"
    :input="driveDiscAnalysisInput"
    :objective-mode="optimizerStore.objectiveMode"
    :optimization-priorities="optimizerStore.optimizationPriorities"
    :agent="selectedAgent"
    :priority-context="priorityResolutionContext"
  />
</template>

<style scoped src="../styles/workbench-view.css"></style>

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

.disc-help-footer {
  padding-top: 6px;
  border-top: 1px solid var(--app-border);
  color: var(--app-muted);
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

.opt-error-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  flex: 0 0 auto;
}

.mode-manual-goto-discs {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 10px;
  border: 1px solid var(--app-accent-surface-border);
  border-radius: 999px;
  background: var(--app-accent-surface);
  color: var(--app-blue-strong);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  white-space: nowrap;
  transition: border-color 0.15s ease, background-color 0.15s ease;
}

.mode-manual-goto-discs:hover {
  border-color: var(--app-blue);
}

.mode-manual-goto-discs:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: 1px;
}

.mode-manual-status--error {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  color: var(--app-red-strong);
  font-size: 12px;
  font-weight: 600;
}
</style>
