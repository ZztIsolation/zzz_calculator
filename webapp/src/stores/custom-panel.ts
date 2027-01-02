import { configFingerprint, stableAnomalySnapshot } from "@/calculation/anomalySnapshot"
import { defineStore } from "pinia"
import { createAnomalySourceSnapshot, normalizeAnomalySourceSnapshot } from "@core/anomalyRelease.js"
import { hasCombatTwoPieceEffect } from "@core/calculator-core.js"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"
import {
  advanceCustomPanelSessionDraftBaseline,
  captureCustomPanelContextEpoch,
  clearCustomPanelSessionDraft,
  customAgentRecordFingerprint,
  isCustomPanelContextEpochCurrent,
  readCustomAgentRecord,
  readCustomPanelEffectiveEpoch,
  readCustomPanelSessionDraft,
  saveCustomAgentRecordLocked,
  writeCustomPanelSessionDraft,
  type CustomAgentPanelRecord,
  type CustomPanelContextEpoch,
} from "@runtime/custom-panel-storage"
import * as localStoreRuntime from "@runtime/local-store.js"
import { defaultFourPieceRuntimeInputsForSet, fourPieceBuffEntriesForSet, normalizeFourPieceRuntimeForBuff } from "@/utils/fourPieceRuntime"

export type CustomAnalysisTab = "diff" | "gains" | "main"

type CustomPanelCoreModule = typeof import("@core/customPanel-core.js")

let cachedCorePromise: Promise<CustomPanelCoreModule> | null = null
let cachedCoreModule: CustomPanelCoreModule | null = null

export function loadCustomPanelCore(): Promise<CustomPanelCoreModule> {
  if (!cachedCorePromise) {
    cachedCorePromise = import("@core/customPanel-core.js").then(mod => {
      cachedCoreModule = mod
      return mod
    })
  }
  return cachedCorePromise
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

function hasOwn(obj: unknown, key: string): boolean {
  return Boolean(obj && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, key))
}

function driveDiscSetById(catalog: any, setId: string) {
  if (!setId) return null
  return catalog?.driveDiscSetsMap?.get?.(setId)
    ?? (catalog?.driveDiscSets ?? []).find((item: any) => item?.id === setId)
    ?? null
}

function buildCustomPanelConfig(catalog: any, record: Pick<CustomAgentPanelRecord, "panel" | "fourPieceSetId" | "twoPieceSetId" | "mainStats" | "fourPieceRuntimeInputs">) {
  const normalizedRuntime: Record<string, any> = {}
  const set = driveDiscSetById(catalog, record.fourPieceSetId)
  if (set) {
    for (const entry of fourPieceBuffEntriesForSet(set)) {
      const existing = record.fourPieceRuntimeInputs?.[entry.id]
      normalizedRuntime[entry.id] = existing
        ? normalizeFourPieceRuntimeForBuff(entry, existing)
        : defaultFourPieceRuntimeInputsForSet(set)[entry.id]
    }
  }
  return {
    panel: clone(record.panel),
    fourPieceSetId: record.fourPieceSetId,
    twoPieceSetId: record.twoPieceSetId,
    mainStats: {
      "4": String(record.mainStats?.["4"] ?? ""),
      "5": String(record.mainStats?.["5"] ?? ""),
      "6": String(record.mainStats?.["6"] ?? ""),
    },
    fourPieceRuntimeInputs: normalizedRuntime,
  }
}

function evaluateCustomPanelRecord(
  core: CustomPanelCoreModule,
  catalog: any,
  sharedInput: any,
  ownerId: string,
  agentId: string,
  record: Pick<CustomAgentPanelRecord, "panel" | "fourPieceSetId" | "twoPieceSetId" | "mainStats" | "fourPieceRuntimeInputs">,
  previousSnapshot: any | null,
) {
  const customPanelConfig = buildCustomPanelConfig(catalog, record)
  const calcInput = {
    ...sharedInput,
    customPanelConfig,
  }
  const calculator = core.createCustomPanelCalculator(catalog, calcInput)
  const result = calculator.calculate()
  const calcKey = configFingerprint({
    ownerId,
    agentId,
    calcInput: {
      agentId: sharedInput.agentId,
      coreSkillLevel: sharedInput.coreSkillLevel,
      cinemaLevel: sharedInput.cinemaLevel,
      potentialLevel: sharedInput.potentialLevel,
      wEngineId: sharedInput.wEngineId,
      wEngineModificationLevel: sharedInput.wEngineModificationLevel,
      combatBuffs: sharedInput.combatBuffs,
      damage: sharedInput.damage,
      panel: customPanelConfig.panel,
      fourPieceSetId: customPanelConfig.fourPieceSetId,
      twoPieceSetId: customPanelConfig.twoPieceSetId,
      fourPieceRuntimeInputs: customPanelConfig.fourPieceRuntimeInputs,
    },
  })

  const nextSnapshot = createAnomalySourceSnapshot({
    agentId,
    agentLevel: sharedInput.agentLevel ?? 60,
    outOfCombatPanel: result?.outOfCombat?.panel,
    inCombatPanel: result?.inCombat?.panel,
    buffTotals: result?.inCombat?.buffTotals,
    sourceConfigHash: calcKey,
  })
  const stable = stableAnomalySnapshot(previousSnapshot, nextSnapshot)
  return { calculator, calcKey, result, nextSnapshot: stable.snapshot, snapshotChanged: stable.changed }
}

function editableRecordFingerprint(record: CustomAgentPanelRecord | null): string {
  if (!record) return ""
  return JSON.stringify({
    panel: record.panel,
    fourPieceSetId: record.fourPieceSetId,
    twoPieceSetId: record.twoPieceSetId,
    mainStats: record.mainStats,
    fourPieceRuntimeInputs: record.fourPieceRuntimeInputs,
  })
}

type PendingCommitJob = {
  ownerId: string
  agentId: string
  record: CustomAgentPanelRecord
  baselineFingerprint: string
  explicitOverwriteExpectedLive?: string | null
  contextEpoch: CustomPanelContextEpoch
  revision: number
  sharedInputSeq: number
  generation: number
  catalog: any
  sharedInput: any
}

type StoreRuntimeState = {
  generation: number
  revision: number
  sharedInputSeq: number
  analysisEpoch: number
  analysisTimer: ReturnType<typeof setTimeout> | null
  saveTimer: ReturnType<typeof setTimeout> | null
  pendingCommit: PendingCommitJob | null
  queuedJobs: PendingCommitJob[]
  commitChain: Promise<void>
  lastCalculator: any | null
  lastCalculatorKey: string
  lastAnalysisCalculatorKey: string
  lastGainsCalculatorKey: string
  pendingFullAnalysis: boolean
  lastCatalog: any | null
  lastSharedInput: any | null
  lastLuminescenceValid: boolean
  lastBaseSignature: string
  savedFingerprint: string
  hasSavedRecord: boolean
  contextEpoch: CustomPanelContextEpoch | null
  conflictExpectedLiveFingerprint: string | null
}

const runtimeStates = new WeakMap<object, StoreRuntimeState>()

function runtimeFor(store: object): StoreRuntimeState {
  let state = runtimeStates.get(store)
  if (!state) {
    state = {
      generation: 0,
      revision: 0,
      sharedInputSeq: 0,
      analysisEpoch: 0,
      analysisTimer: null,
      saveTimer: null,
      pendingCommit: null,
      queuedJobs: [],
      commitChain: Promise.resolve(),
      lastCalculator: null,
      lastCalculatorKey: "",
      lastAnalysisCalculatorKey: "",
      lastGainsCalculatorKey: "",
      pendingFullAnalysis: false,
      lastCatalog: null,
      lastSharedInput: null,
      lastLuminescenceValid: true,
      lastBaseSignature: "",
      savedFingerprint: "",
      hasSavedRecord: false,
      contextEpoch: null,
      conflictExpectedLiveFingerprint: null,
    }
    runtimeStates.set(store, state)
  }
  return state
}

function isConflicted(rt: StoreRuntimeState): boolean {
  return rt.conflictExpectedLiveFingerprint !== null
}

function clearSaveTimer(rt: StoreRuntimeState) {
  if (rt.saveTimer !== null) {
    clearTimeout(rt.saveTimer)
    rt.saveTimer = null
  }
}

function clearTimers(rt: StoreRuntimeState) {
  if (rt.analysisTimer !== null) {
    clearTimeout(rt.analysisTimer)
    rt.analysisTimer = null
  }
  clearSaveTimer(rt)
}

export function savedCustomAnomalySourceSnapshotForAgent(ownerId: string, agentId: string) {
  try {
    const record = readCustomAgentRecord(ownerId, agentId)
    return normalizeAnomalySourceSnapshot(record?.lastAnomalySourceSnapshot ?? null)
  } catch {
    return null
  }
}

export const useCustomPanelStore = defineStore("custom-panel", {
  state: () => ({
    ownerId: "",
    agentId: "",
    ready: false,
    panel: {} as Record<string, number>,
    baselinePanel: {} as Record<string, number>,
    fourPieceSetId: "",
    twoPieceSetId: "",
    mainStats: { "4": "", "5": "", "6": "" } as Record<string, string>,
    fourPieceRuntimeInputs: {} as Record<string, any>,
    lastAnomalySourceSnapshot: null as any,
    outOfCombat: null as any,
    result: null as any,
    error: "",
    persistError: "",
    storageReadError: "",
    externalConflictNotice: "",
    equipmentChangedNotice: "",
    validationErrors: [] as Array<{ stat: string; reason: string }>,
    validationWarnings: [] as Array<{ stat: string; value: number; baseline: number }>,
    activeAnalysisTab: "diff" as CustomAnalysisTab,
    analysis: null as any,
    analysisLoading: false,
    analysisError: "",
    isEditing: false,
    dirty: false,
    resetUndoSnapshot: null as Pick<CustomAgentPanelRecord, "panel" | "fourPieceSetId" | "twoPieceSetId" | "mainStats" | "fourPieceRuntimeInputs"> | null,
  }),
  getters: {
    currentRecord(state): CustomAgentPanelRecord {
      return {
        panel: clone(state.panel),
        fourPieceSetId: state.fourPieceSetId,
        twoPieceSetId: state.twoPieceSetId,
        mainStats: {
          "4": String(state.mainStats?.["4"] ?? ""),
          "5": String(state.mainStats?.["5"] ?? ""),
          "6": String(state.mainStats?.["6"] ?? ""),
        },
        fourPieceRuntimeInputs: clone(state.fourPieceRuntimeInputs),
        lastAnomalySourceSnapshot: clone(state.lastAnomalySourceSnapshot),
      }
    },
    canUndoReset(state): boolean {
      return Boolean(state.resetUndoSnapshot)
    },
    isAtBaseline(state): boolean {
      if (!state.ready) return true
      if (state.fourPieceSetId || state.twoPieceSetId) return false
      if (state.mainStats?.["4"] || state.mainStats?.["5"] || state.mainStats?.["6"]) return false
      const baseKeys = Object.keys(state.baselinePanel ?? {})
      if (!baseKeys.length) return false
      return baseKeys.every(key => Math.abs(Number(state.panel?.[key] ?? 0) - Number(state.baselinePanel?.[key] ?? 0)) <= 1e-9)
    },
  },
  actions: {
    cancelPendingWork() {
      const rt = runtimeFor(this)
      rt.generation += 1
      rt.analysisEpoch += 1
      clearTimers(rt)
      rt.pendingCommit = null
      rt.pendingFullAnalysis = false
      rt.lastCalculator = null
      rt.lastCalculatorKey = ""
      rt.lastAnalysisCalculatorKey = ""
      rt.lastGainsCalculatorKey = ""
      this.ready = false
      this.isEditing = false
      this.analysisLoading = false
    },
    resetMemoryState() {
      this.cancelPendingWork()
      const rt = runtimeFor(this)
      rt.revision += 1
      rt.sharedInputSeq += 1
      rt.lastCatalog = null
      rt.lastSharedInput = null
      rt.lastBaseSignature = ""
      rt.savedFingerprint = ""
      rt.hasSavedRecord = false
      rt.contextEpoch = null
      rt.conflictExpectedLiveFingerprint = null
      this.ownerId = ""
      this.agentId = ""
      this.ready = false
      this.panel = {}
      this.baselinePanel = {}
      this.fourPieceSetId = ""
      this.twoPieceSetId = ""
      this.mainStats = { "4": "", "5": "", "6": "" }
      this.fourPieceRuntimeInputs = {}
      this.lastAnomalySourceSnapshot = null
      this.outOfCombat = null
      this.result = null
      this.error = ""
      this.persistError = ""
      this.storageReadError = ""
      this.externalConflictNotice = ""
      this.equipmentChangedNotice = ""
      this.validationErrors = []
      this.validationWarnings = []
      this.analysis = null
      this.analysisError = ""
      this.isEditing = false
      this.dirty = false
      this.resetUndoSnapshot = null
    },
    setEditing(value: boolean) {
      this.isEditing = Boolean(value)
    },
    setActiveAnalysisTab(tab: CustomAnalysisTab) {
      if (tab !== "diff" && tab !== "gains" && tab !== "main") return
      if (this.activeAnalysisTab === tab) return
      this.activeAnalysisTab = tab
      const rt = runtimeFor(this)
      if (!this.ready || !rt.lastCatalog || !rt.lastSharedInput || !rt.lastLuminescenceValid) return
      if (this.validationErrors.length > 0) return
      const needsGains = tab === "gains" && (
        !this.analysis?.gains
        || Number(this.analysis?.gains?.maxRolls ?? 0) < 10
        || rt.lastGainsCalculatorKey !== rt.lastCalculatorKey
      )
      const needsMain = tab === "main" && (!this.analysis?.mainStatDiffsBySlot || !Object.keys(this.analysis.mainStatDiffsBySlot).length)
      if (needsGains || needsMain) {
        this.scheduleAnalysis(rt.lastCatalog, rt.lastSharedInput, { immediate: true })
      }
    },
    async loadForContext(
      ownerId: string,
      agentId: string,
      catalog: any,
      sharedInput: any,
      options: { forceReload?: boolean; luminescenceValid?: boolean } = {},
    ) {
      const normalizedOwner = String(ownerId || "default").trim() || "default"
      const normalizedAgent = String(agentId || "").trim()
      if (!normalizedAgent || !catalog || !sharedInput?.wEngineId) {
        this.ready = false
        this.outOfCombat = null
        this.result = null
        this.analysis = null
        return
      }

      const rt = runtimeFor(this)
      const sameTarget = this.ownerId === normalizedOwner && this.agentId === normalizedAgent
      const baseSignature = `${normalizedOwner}|${normalizedAgent}|${String(sharedInput.coreSkillLevel ?? "")}|${String(sharedInput.wEngineId ?? "")}|${String(sharedInput.wEngineModificationLevel ?? 1)}`

      if (sameTarget && this.ready && !options.forceReload) {
        rt.sharedInputSeq += 1
        if (rt.pendingCommit) {
          rt.pendingCommit.sharedInput = clone(sharedInput)
          rt.pendingCommit.sharedInputSeq = rt.sharedInputSeq
        }
        if (rt.lastBaseSignature && rt.lastBaseSignature !== baseSignature) {
          const core = await loadCustomPanelCore()
          if (this.ownerId !== normalizedOwner || this.agentId !== normalizedAgent) return
          const nextBaseline = core.defaultCustomPanelValues(catalog, sharedInput)
          const baselineChanged = JSON.stringify(nextBaseline) !== JSON.stringify(this.baselinePanel)
          this.baselinePanel = nextBaseline
          if (baselineChanged) {
            this.resetUndoSnapshot = null
            if (rt.hasSavedRecord || this.dirty) {
              this.equipmentChangedNotice = "角色核心技或音擎已调整，当前仍保留手填面板；如需同步请手动核对或重置裸装。"
            } else {
              this.panel = clone(this.baselinePanel)
            }
          }
          rt.lastBaseSignature = baseSignature
        }
        await this.recalculate(catalog, sharedInput, {
          luminescenceValid: options.luminescenceValid,
          persist: false,
          syncSnapshotOnChange: true,
        })
        return
      }

      if (this.ownerId && this.agentId) {
        void this.flushPendingSave()
      }
      const hadInFlightForTarget = rt.queuedJobs.some(
        job => job.ownerId === normalizedOwner && job.agentId === normalizedAgent,
      )
      this.cancelPendingWork()
      const gen = rt.generation
      if (hadInFlightForTarget) {
        await rt.commitChain
        if (rt.generation !== gen) return
      }
      const core = await loadCustomPanelCore()
      if (rt.generation !== gen) return

      this.ownerId = normalizedOwner
      this.agentId = normalizedAgent
      this.storageReadError = ""
      this.persistError = ""
      this.externalConflictNotice = ""
      this.equipmentChangedNotice = ""
      this.resetUndoSnapshot = null
      this.dirty = false
      this.isEditing = false
      rt.sharedInputSeq += 1
      rt.conflictExpectedLiveFingerprint = null

      // Bind context epoch at load time; never mint a fresh token later on a stale context.
      try {
        rt.contextEpoch = captureCustomPanelContextEpoch(normalizedOwner, { ensureStorageEpoch: true })
      } catch {
        // Storage quota or restricted mode: fall back to local-only epoch without fabricating a storage token.
        rt.contextEpoch = captureCustomPanelContextEpoch(normalizedOwner, { ensureStorageEpoch: false })
      }

      const baseline = core.defaultCustomPanelValues(catalog, sharedInput)
      this.baselinePanel = baseline
      rt.lastBaseSignature = baseSignature

      let saved: CustomAgentPanelRecord | null = null
      try {
        saved = readCustomAgentRecord(normalizedOwner, normalizedAgent)
      } catch (err) {
        this.storageReadError = err instanceof Error ? err.message : String(err)
        saved = null
      }

      const liveFingerprint = customAgentRecordFingerprint(saved)
      const liveStorageEpoch = readCustomPanelEffectiveEpoch(normalizedOwner)
      let restoredFromDraft = false
      let draftConflict = false

      const pendingDraft = !this.storageReadError
        ? readCustomPanelSessionDraft(normalizedOwner, normalizedAgent)
        : null

      if (pendingDraft) {
        const draftValidation = core.validateCustomPanelValues(catalog, sharedInput, pendingDraft.record.panel)
        const epochMismatch = Boolean(pendingDraft.invalidationEpoch && pendingDraft.invalidationEpoch !== liveStorageEpoch)
        const sameEditableAsSaved = Boolean(
          saved && editableRecordFingerprint(pendingDraft.record) === editableRecordFingerprint(saved),
        )
        if (epochMismatch || !draftValidation.valid) {
          clearCustomPanelSessionDraft(normalizedOwner, normalizedAgent)
        } else if (pendingDraft.baselineFingerprint === liveFingerprint && sameEditableAsSaved) {
          clearCustomPanelSessionDraft(normalizedOwner, normalizedAgent)
        } else if (pendingDraft.baselineFingerprint === liveFingerprint) {
          this.panel = core.normalizeCustomPanelValues(pendingDraft.record.panel, baseline)
          this.fourPieceSetId = pendingDraft.record.fourPieceSetId
          this.twoPieceSetId = pendingDraft.record.twoPieceSetId
          this.mainStats = { ...pendingDraft.record.mainStats }
          this.fourPieceRuntimeInputs = clone(pendingDraft.record.fourPieceRuntimeInputs)
          this.lastAnomalySourceSnapshot = null
          rt.savedFingerprint = liveFingerprint
          rt.hasSavedRecord = Boolean(saved)
          rt.revision = Math.max(rt.revision + 1, pendingDraft.revision + 1)
          this.dirty = true
          restoredFromDraft = true
        } else if (!liveFingerprint && pendingDraft.baselineFingerprint) {
          clearCustomPanelSessionDraft(normalizedOwner, normalizedAgent)
        } else {
          // Preserve original baseline and freeze auto-commits until user explicitly resolves conflict.
          this.panel = core.normalizeCustomPanelValues(pendingDraft.record.panel, baseline)
          this.fourPieceSetId = pendingDraft.record.fourPieceSetId
          this.twoPieceSetId = pendingDraft.record.twoPieceSetId
          this.mainStats = { ...pendingDraft.record.mainStats }
          this.fourPieceRuntimeInputs = clone(pendingDraft.record.fourPieceRuntimeInputs)
          this.lastAnomalySourceSnapshot = null
          rt.savedFingerprint = pendingDraft.baselineFingerprint
          rt.hasSavedRecord = Boolean(saved)
          rt.conflictExpectedLiveFingerprint = liveFingerprint
          rt.revision = Math.max(rt.revision + 1, pendingDraft.revision + 1)
          this.dirty = true
          this.externalConflictNotice = "其他标签页已修改当前角色的自定义面板，已保留本页草稿。"
          draftConflict = true
        }
      }

      if (!restoredFromDraft && !draftConflict) {
        if (saved) {
          this.panel = core.normalizeCustomPanelValues(saved.panel, baseline)
          this.fourPieceSetId = saved.fourPieceSetId
          this.twoPieceSetId = saved.twoPieceSetId
          this.mainStats = { ...saved.mainStats }
          this.fourPieceRuntimeInputs = clone(saved.fourPieceRuntimeInputs)
          this.lastAnomalySourceSnapshot = clone(saved.lastAnomalySourceSnapshot)
          rt.savedFingerprint = liveFingerprint
          rt.hasSavedRecord = true
        } else {
          this.panel = clone(baseline)
          this.fourPieceSetId = ""
          this.twoPieceSetId = ""
          this.mainStats = { "4": "", "5": "", "6": "" }
          this.fourPieceRuntimeInputs = {}
          this.lastAnomalySourceSnapshot = null
          rt.savedFingerprint = ""
          rt.hasSavedRecord = false
        }
      }

      this.ready = true
      await this.recalculate(catalog, sharedInput, {
        luminescenceValid: options.luminescenceValid,
        persist: restoredFromDraft,
        immediatePersist: restoredFromDraft,
        syncSnapshotOnChange: false,
      })
    },
    buildCustomConfig(catalog: any) {
      return buildCustomPanelConfig(catalog, this)
    },
    async recalculate(
      catalog: any,
      sharedInput: any,
      options: {
        luminescenceValid?: boolean
        persist?: boolean
        immediatePersist?: boolean
        immediateAnalysis?: boolean
        syncSnapshotOnChange?: boolean
      } = {},
    ) {
      if (!this.ready || !catalog || !sharedInput?.agentId || !sharedInput?.wEngineId) {
        return
      }
      const rt = runtimeFor(this)
      const gen = rt.generation
      const core = await loadCustomPanelCore()
      if (rt.generation !== gen) return

      const luminescenceValid = options.luminescenceValid !== false
      rt.lastCatalog = catalog
      rt.lastSharedInput = sharedInput
      rt.lastLuminescenceValid = luminescenceValid

      const validation = core.validateCustomPanelValues(catalog, sharedInput, this.panel)
      this.validationErrors = validation.errors
      this.validationWarnings = validation.warnings
      this.baselinePanel = validation.baseline

      if (!validation.valid) {
        clearSaveTimer(rt)
        rt.pendingCommit = null
        this.error = "自定义面板存在无效数值（如生命值小于等于 0 或存在负数），请修正后再计算。"
        this.analysis = null
        this.analysisLoading = false
        rt.lastCalculator = null
        rt.lastCalculatorKey = ""
        return
      }

      try {
        const evalOut = evaluateCustomPanelRecord(
          core,
          catalog,
          sharedInput,
          this.ownerId,
          this.agentId,
          this,
          this.lastAnomalySourceSnapshot,
        )
        if (rt.generation !== gen) return

        this.outOfCombat = evalOut.result.outOfCombat
        this.result = evalOut.result
        this.error = ""
        rt.lastCalculator = evalOut.calculator
        rt.lastCalculatorKey = evalOut.calcKey
        this.lastAnomalySourceSnapshot = evalOut.nextSnapshot

        if (!luminescenceValid) {
          this.analysis = null
          this.analysisError = ""
          this.analysisLoading = false
        } else {
          this.scheduleAnalysis(catalog, sharedInput, {
            immediate: Boolean(options.immediateAnalysis),
          })
        }

        const shouldPersistEdit = options.persist !== false && (this.dirty || rt.hasSavedRecord)
        const shouldSyncSnapshotOnly = !shouldPersistEdit
          && Boolean(options.syncSnapshotOnChange)
          && !this.dirty
          && evalOut.snapshotChanged
          && rt.hasSavedRecord
        if (shouldPersistEdit || shouldSyncSnapshotOnly) {
          this.schedulePersist({
            immediate: Boolean(options.immediatePersist),
            snapshotSyncOnly: shouldSyncSnapshotOnly,
          })
        }
      } catch (err) {
        this.error = err instanceof Error ? err.message : String(err)
        this.lastAnomalySourceSnapshot = null
        this.analysis = null
        this.analysisLoading = false
        rt.lastCalculator = null
        rt.lastCalculatorKey = ""
      }
    },
    scheduleAnalysis(catalog: any, sharedInput: any, options: { immediate?: boolean; mainStatsOnly?: boolean } = {}) {
      const rt = runtimeFor(this)
      if (rt.analysisTimer !== null) {
        clearTimeout(rt.analysisTimer)
        rt.analysisTimer = null
      }
      if (!this.ready || this.validationErrors.length > 0 || !rt.lastLuminescenceValid) {
        rt.pendingFullAnalysis = false
        this.analysisLoading = false
        return
      }
      const effectiveMainStatsOnly = Boolean(
        options.mainStatsOnly
        && this.analysis
        && !rt.pendingFullAnalysis
        && rt.lastAnalysisCalculatorKey === rt.lastCalculatorKey,
      )
      if (!effectiveMainStatsOnly) {
        rt.pendingFullAnalysis = true
      }
      const epoch = ++rt.analysisEpoch
      const gen = rt.generation
      const targetOwner = this.ownerId
      const targetAgent = this.agentId
      const calcKeyAtStart = rt.lastCalculatorKey
      const run = async () => {
        rt.analysisTimer = null
        const core = await loadCustomPanelCore()
        if (rt.generation !== gen || rt.analysisEpoch !== epoch) return
        if (this.ownerId !== targetOwner || this.agentId !== targetAgent) return
        try {
          const customPanelConfig = buildCustomPanelConfig(catalog, this)
          const calcInput = { ...sharedInput, customPanelConfig }
          const calculator = rt.lastCalculator ?? core.createCustomPanelCalculator(catalog, calcInput)
          const tab = this.activeAnalysisTab
          const next = core.analyzeCustomPanel(catalog, calcInput, {
            calculator,
            maxRolls: 10,
            includeGains: tab === "gains",
            includeMainStats: tab === "main" || effectiveMainStatsOnly,
            objectiveKind: this.result?.damage?.objectiveKind,
          })
          if (rt.generation !== gen || rt.analysisEpoch !== epoch) return
          if (effectiveMainStatsOnly && this.analysis) {
            this.analysis = { ...this.analysis, mainStatDiffsBySlot: next.mainStatDiffsBySlot }
          } else {
            const reuseGains = tab !== "gains"
              && Boolean(this.analysis?.gains)
              && rt.lastGainsCalculatorKey === calcKeyAtStart
            this.analysis = {
              ...next,
              gains: tab === "gains" ? next.gains : (reuseGains ? this.analysis.gains : next.gains),
              mainStatDiffsBySlot: tab === "main" ? next.mainStatDiffsBySlot : (next.mainStatDiffsBySlot ?? {}),
            }
            rt.lastAnalysisCalculatorKey = calcKeyAtStart
            rt.pendingFullAnalysis = false
            if (tab === "gains") {
              rt.lastGainsCalculatorKey = calcKeyAtStart
            } else if (!reuseGains) {
              rt.lastGainsCalculatorKey = ""
            }
          }
          this.analysisError = ""
        } catch (err) {
          if (rt.generation !== gen || rt.analysisEpoch !== epoch) return
          this.analysisError = err instanceof Error ? err.message : String(err)
        } finally {
          if (rt.generation === gen && rt.analysisEpoch === epoch) {
            this.analysisLoading = false
          }
        }
      }

      if (options.immediate) {
        this.analysisLoading = true
        void run()
      } else {
        this.analysisLoading = true
        rt.analysisTimer = setTimeout(() => {
          void run()
        }, 180)
      }
    },
    enqueueCommitJob(job: PendingCommitJob): Promise<void> {
      const rt = runtimeFor(this)
      rt.queuedJobs.push(job)
      const run = async () => {
        try {
          if (!isCustomPanelContextEpochCurrent(job.ownerId, job.contextEpoch)) {
            clearCustomPanelSessionDraft(job.ownerId, job.agentId, job.revision)
            return
          }

          const recordToPersist = clone(job.record)
          if (job.catalog && job.sharedInput?.agentId && job.sharedInput?.wEngineId) {
            try {
              const core = cachedCoreModule ?? await loadCustomPanelCore()
              const evalOut = evaluateCustomPanelRecord(
                core,
                job.catalog,
                job.sharedInput,
                job.ownerId,
                job.agentId,
                recordToPersist,
                recordToPersist.lastAnomalySourceSnapshot,
              )
              recordToPersist.lastAnomalySourceSnapshot = evalOut.nextSnapshot
            } catch {
              // Calculation error must never carry forward a stale anomaly snapshot.
              recordToPersist.lastAnomalySourceSnapshot = null
            }
          }

          const expectedFingerprint = job.explicitOverwriteExpectedLive !== undefined && job.explicitOverwriteExpectedLive !== null
            ? job.explicitOverwriteExpectedLive
            : job.baselineFingerprint

          const verifyOwnerExists = typeof localStoreRuntime.checkPersistedOwnerExistsUnlocked === "function"
            ? () => localStoreRuntime.checkPersistedOwnerExistsUnlocked(job.ownerId)
            : undefined

          const outcome = await saveCustomAgentRecordLocked(job.ownerId, job.agentId, recordToPersist, {
            expectedFingerprint,
            expectedContextEpoch: job.contextEpoch,
            verifyOwnerExists,
          })

          const sameActiveTarget = this.ownerId === job.ownerId
            && this.agentId === job.agentId
            && rt.generation === job.generation

          if (outcome.status === "invalidated") {
            clearCustomPanelSessionDraft(job.ownerId, job.agentId, job.revision)
            return
          }

          if (outcome.status === "conflict") {
            if (sameActiveTarget) {
              clearSaveTimer(rt)
              rt.pendingCommit = null
              const wasExplicitOverwrite = job.explicitOverwriteExpectedLive !== undefined && job.explicitOverwriteExpectedLive !== null
              if (wasExplicitOverwrite || rt.conflictExpectedLiveFingerprint === null) {
                rt.conflictExpectedLiveFingerprint = outcome.fingerprint
              }
              this.externalConflictNotice = wasExplicitOverwrite
                ? "其他标签页再次更新了当前角色的自定义面板，请再次确认后覆盖。"
                : "其他标签页已修改当前角色的自定义面板，已保留本页草稿。"
            }
            return
          }

          // Advance baseline ONLY for immediately queued successor jobs in the same edit batch and any newer session draft.
          const nextFingerprint = outcome.fingerprint
          for (const queued of rt.queuedJobs) {
            if (queued !== job
              && queued.ownerId === job.ownerId
              && queued.agentId === job.agentId
              && queued.generation === job.generation
              && queued.baselineFingerprint === expectedFingerprint) {
              queued.baselineFingerprint = nextFingerprint
            }
          }
          if (rt.pendingCommit
            && rt.pendingCommit.ownerId === job.ownerId
            && rt.pendingCommit.agentId === job.agentId
            && rt.pendingCommit.generation === job.generation
            && rt.pendingCommit.baselineFingerprint === expectedFingerprint) {
            rt.pendingCommit.baselineFingerprint = nextFingerprint
          }
          advanceCustomPanelSessionDraftBaseline(job.ownerId, job.agentId, expectedFingerprint, nextFingerprint)
          clearCustomPanelSessionDraft(job.ownerId, job.agentId, job.revision)

          if (outcome.saved) {
            broadcastAppDataSync("custom-panel-changed", job.ownerId)
          }
          if (sameActiveTarget) {
            this.persistError = ""
            this.externalConflictNotice = ""
            rt.conflictExpectedLiveFingerprint = null
            rt.savedFingerprint = nextFingerprint
            rt.hasSavedRecord = true
            if (rt.revision === job.revision && rt.sharedInputSeq === job.sharedInputSeq) {
              this.lastAnomalySourceSnapshot = clone(recordToPersist.lastAnomalySourceSnapshot)
              this.dirty = false
            }
          } else if (
            !this.ready
            && !isConflicted(rt)
            && this.ownerId === job.ownerId
            && this.agentId === job.agentId
            && rt.revision === job.revision
            && rt.sharedInputSeq === job.sharedInputSeq
          ) {
            this.dirty = false
          }
        } catch (err) {
          const sameActiveTarget = this.ownerId === job.ownerId
            && this.agentId === job.agentId
            && rt.generation === job.generation
          if (sameActiveTarget) {
            this.persistError = err instanceof Error ? err.message : String(err)
          }
        } finally {
          const idx = rt.queuedJobs.indexOf(job)
          if (idx !== -1) rt.queuedJobs.splice(idx, 1)
        }
      }
      rt.commitChain = rt.commitChain.then(run, run)
      return rt.commitChain
    },
    stageAndPlanCommit(options: { explicitOverwriteExpectedLive?: string | null; snapshotSyncOnly?: boolean } = {}): PendingCommitJob | null {
      const rt = runtimeFor(this)
      if (!this.ready || !this.ownerId || !this.agentId || this.storageReadError) return null
      if (!rt.contextEpoch || !isCustomPanelContextEpochCurrent(this.ownerId, rt.contextEpoch)) {
        clearSaveTimer(rt)
        rt.pendingCommit = null
        return null
      }
      if (this.validationErrors.length > 0) {
        clearSaveTimer(rt)
        rt.pendingCommit = null
        return null
      }
      if (cachedCoreModule && rt.lastCatalog && rt.lastSharedInput) {
        const validation = cachedCoreModule.validateCustomPanelValues(rt.lastCatalog, rt.lastSharedInput, this.panel)
        if (!validation.valid) {
          this.validationErrors = validation.errors
          this.validationWarnings = validation.warnings
          this.baselinePanel = validation.baseline
          clearSaveTimer(rt)
          rt.pendingCommit = null
          return null
        }
      }

      const snapshotRecord = this.currentRecord
      if (!options.snapshotSyncOnly) {
        writeCustomPanelSessionDraft(this.ownerId, this.agentId, {
          record: { ...snapshotRecord, lastAnomalySourceSnapshot: null },
          baselineFingerprint: rt.savedFingerprint,
          revision: rt.revision,
          invalidationEpoch: rt.contextEpoch.storageEpoch,
        })
      }

      // Single conflict-freeze gate: while conflicted, drafts stay updated in sessionStorage,
      // and only an explicit overwrite confirmation may queue a formal commit.
      const isExplicitOverwrite = options.explicitOverwriteExpectedLive !== undefined && options.explicitOverwriteExpectedLive !== null
      if (isConflicted(rt) && !isExplicitOverwrite) {
        clearSaveTimer(rt)
        rt.pendingCommit = null
        return null
      }

      const job: PendingCommitJob = {
        ownerId: this.ownerId,
        agentId: this.agentId,
        record: snapshotRecord,
        baselineFingerprint: rt.savedFingerprint,
        ...(isExplicitOverwrite ? { explicitOverwriteExpectedLive: options.explicitOverwriteExpectedLive } : {}),
        contextEpoch: { ...rt.contextEpoch },
        revision: rt.revision,
        sharedInputSeq: rt.sharedInputSeq,
        generation: rt.generation,
        catalog: rt.lastCatalog,
        sharedInput: rt.lastSharedInput ? clone(rt.lastSharedInput) : null,
      }
      rt.pendingCommit = job
      return job
    },
    flushPendingSave(): Promise<void> {
      const rt = runtimeFor(this)
      clearSaveTimer(rt)
      const job = rt.pendingCommit
      rt.pendingCommit = null
      if (!job) return rt.commitChain
      return this.enqueueCommitJob(job)
    },
    schedulePersist(options: { immediate?: boolean; explicitOverwriteExpectedLive?: string | null; snapshotSyncOnly?: boolean } = {}) {
      const rt = runtimeFor(this)
      clearSaveTimer(rt)
      const job = this.stageAndPlanCommit(options)
      if (!job) return
      if (options.immediate) {
        void this.flushPendingSave()
      } else {
        rt.saveTimer = setTimeout(() => {
          rt.saveTimer = null
          void this.flushPendingSave()
        }, 260)
      }
    },
    commitLocalMutation(options: { immediateAnalysis?: boolean } = {}) {
      const rt = runtimeFor(this)
      this.dirty = true
      rt.lastCalculator = null
      rt.lastCalculatorKey = ""
      rt.pendingFullAnalysis = true
      this.stageAndPlanCommit()
      if (rt.lastCatalog && rt.lastSharedInput) {
        void this.recalculate(rt.lastCatalog, rt.lastSharedInput, {
          luminescenceValid: rt.lastLuminescenceValid,
          persist: true,
          immediateAnalysis: options.immediateAnalysis,
        })
      }
    },
    updateStatValue(key: string, value: number) {
      if (!Number.isFinite(value)) return
      if (Object.is(this.panel[key], value) && this.validationErrors.length === 0) return
      const rt = runtimeFor(this)
      rt.revision += 1
      this.panel = { ...this.panel, [key]: value }
      this.equipmentChangedNotice = ""
      this.resetUndoSnapshot = null
      this.validationErrors = []
      this.commitLocalMutation()
    },
    updateSets(payload: { fourPieceSetId?: string; twoPieceSetId?: string }) {
      const rt = runtimeFor(this)
      rt.revision += 1
      if (payload.fourPieceSetId !== undefined) {
        const nextFour = String(payload.fourPieceSetId ?? "").trim()
        if (nextFour !== this.fourPieceSetId) {
          this.fourPieceSetId = nextFour
          this.fourPieceRuntimeInputs = {}
        }
      }
      if (payload.twoPieceSetId !== undefined) {
        this.twoPieceSetId = String(payload.twoPieceSetId ?? "").trim()
      }
      this.resetUndoSnapshot = null
      this.commitLocalMutation({ immediateAnalysis: true })
    },
    updateFourPieceRuntimeInputs(patch: Record<string, any>) {
      const rt = runtimeFor(this)
      rt.revision += 1
      const set = driveDiscSetById(rt.lastCatalog, this.fourPieceSetId)
      const validIds = new Set(fourPieceBuffEntriesForSet(set).map((entry: any) => entry.id))
      const merged = { ...this.fourPieceRuntimeInputs, ...clone(patch) }
      this.fourPieceRuntimeInputs = validIds.size
        ? Object.fromEntries(Object.entries(merged).filter(([id]) => validIds.has(id)))
        : {}
      this.resetUndoSnapshot = null
      this.commitLocalMutation({ immediateAnalysis: true })
    },
    updateMainStat(slot: "4" | "5" | "6", stat: string) {
      const nextValue = String(stat ?? "").trim()
      if (String(this.mainStats?.[slot] ?? "") === nextValue) return
      const rt = runtimeFor(this)
      rt.revision += 1
      this.mainStats = { ...this.mainStats, [slot]: nextValue }
      this.resetUndoSnapshot = null
      this.dirty = true
      if (rt.lastCatalog && rt.lastSharedInput && rt.lastLuminescenceValid && this.validationErrors.length === 0) {
        this.scheduleAnalysis(rt.lastCatalog, rt.lastSharedInput, {
          immediate: true,
          mainStatsOnly: true,
        })
      }
      this.schedulePersist()
    },
    async resetToBaseline() {
      const rt = runtimeFor(this)
      if (!rt.lastCatalog || !rt.lastSharedInput) return
      if (this.isAtBaseline) return
      const previous = {
        panel: clone(this.panel),
        fourPieceSetId: this.fourPieceSetId,
        twoPieceSetId: this.twoPieceSetId,
        mainStats: {
          "4": String(this.mainStats?.["4"] ?? ""),
          "5": String(this.mainStats?.["5"] ?? ""),
          "6": String(this.mainStats?.["6"] ?? ""),
        },
        fourPieceRuntimeInputs: clone(this.fourPieceRuntimeInputs),
      }
      const core = await loadCustomPanelCore()
      const baseline = core.defaultCustomPanelValues(rt.lastCatalog, rt.lastSharedInput)
      rt.revision += 1
      this.baselinePanel = baseline
      this.panel = clone(baseline)
      this.fourPieceSetId = ""
      this.twoPieceSetId = ""
      this.mainStats = { "4": "", "5": "", "6": "" }
      this.fourPieceRuntimeInputs = {}
      this.equipmentChangedNotice = ""
      this.validationErrors = []
      this.resetUndoSnapshot = previous
      this.dirty = true
      this.stageAndPlanCommit()
      await this.recalculate(rt.lastCatalog, rt.lastSharedInput, {
        luminescenceValid: rt.lastLuminescenceValid,
        persist: true,
        immediateAnalysis: true,
      })
    },
    async undoReset() {
      const rt = runtimeFor(this)
      const snapshot = this.resetUndoSnapshot
      if (!snapshot || !rt.lastCatalog || !rt.lastSharedInput) return
      rt.revision += 1
      this.panel = clone(snapshot.panel)
      this.fourPieceSetId = snapshot.fourPieceSetId
      this.twoPieceSetId = snapshot.twoPieceSetId
      this.mainStats = clone(snapshot.mainStats)
      this.fourPieceRuntimeInputs = clone(snapshot.fourPieceRuntimeInputs)
      this.resetUndoSnapshot = null
      this.equipmentChangedNotice = ""
      this.validationErrors = []
      this.dirty = true
      this.stageAndPlanCommit()
      await this.recalculate(rt.lastCatalog, rt.lastSharedInput, {
        luminescenceValid: rt.lastLuminescenceValid,
        persist: true,
        immediateAnalysis: true,
      })
    },
    async importFromEquipped(
      outOfCombatPanel: Record<string, any>,
      driveDiscs: any[] = [],
      fourPieceRuntimeInputs?: Record<string, any> | null,
    ) {
      const rt = runtimeFor(this)
      if (!rt.lastCatalog || !rt.lastSharedInput || !outOfCombatPanel) return
      const core = await loadCustomPanelCore()
      const imported = core.customPanelValuesFromOutOfCombatPanel(outOfCombatPanel)
      const counts = new Map<string, number>()
      const nextMainStats: Record<string, string> = { "4": "", "5": "", "6": "" }
      for (const disc of driveDiscs ?? []) {
        if (disc?.setId) counts.set(disc.setId, (counts.get(disc.setId) ?? 0) + 1)
        const slot = String(disc?.partition ?? "")
        if ((slot === "4" || slot === "5" || slot === "6") && disc?.mainStat?.stat) {
          nextMainStats[slot] = String(disc.mainStat.stat)
        }
      }
      const fourPiece = [...counts.entries()].find(([, count]) => count >= 4)?.[0] ?? ""
      const twoPieceCandidates = [...counts.entries()]
        .filter(([id, count]) => id !== fourPiece && count >= 2)
        .map(([id]) => id)
      const twoPiece = twoPieceCandidates.find(id => hasCombatTwoPieceEffect(driveDiscSetById(rt.lastCatalog, id)))
        ?? twoPieceCandidates[0]
        ?? ""

      const nextRuntime: Record<string, any> = {}
      const set = driveDiscSetById(rt.lastCatalog, fourPiece)
      if (set) {
        const defaults = defaultFourPieceRuntimeInputsForSet(set)
        for (const entry of fourPieceBuffEntriesForSet(set)) {
          const incoming = fourPieceRuntimeInputs?.[entry.id]
          nextRuntime[entry.id] = incoming && typeof incoming === "object"
            ? normalizeFourPieceRuntimeForBuff(entry, clone(incoming))
            : clone(defaults[entry.id])
        }
      }

      rt.revision += 1
      this.panel = imported
      this.fourPieceSetId = fourPiece
      this.twoPieceSetId = twoPiece
      this.mainStats = nextMainStats
      this.fourPieceRuntimeInputs = nextRuntime
      this.resetUndoSnapshot = null
      this.equipmentChangedNotice = ""
      this.validationErrors = []
      this.dirty = true
      this.stageAndPlanCommit()
      await this.recalculate(rt.lastCatalog, rt.lastSharedInput, {
        luminescenceValid: rt.lastLuminescenceValid,
        persist: true,
        immediateAnalysis: true,
      })
    },
    async reloadFromExternalChange(ownerId?: string) {
      const rt = runtimeFor(this)
      if (!this.ready || !rt.lastCatalog || !rt.lastSharedInput) return
      const activeOwner = String(ownerId || this.ownerId || "default").trim() || "default"
      if (activeOwner !== this.ownerId) return

      let live: CustomAgentPanelRecord | null
      try {
        live = readCustomAgentRecord(this.ownerId, this.agentId)
      } catch (err) {
        this.storageReadError = err instanceof Error ? err.message : String(err)
        return
      }
      const liveFingerprint = customAgentRecordFingerprint(live)
      // Cross-tab sync broadcasts per owner; ignore updates belonging to other agents.
      if (liveFingerprint === rt.savedFingerprint) {
        return
      }

      if (this.isEditing || this.dirty) {
        clearSaveTimer(rt)
        rt.pendingCommit = null
        // Freeze the first observed conflict version so later external writes still require re-confirmation.
        if (rt.conflictExpectedLiveFingerprint === null) {
          rt.conflictExpectedLiveFingerprint = liveFingerprint
        }
        this.externalConflictNotice = "其他标签页已更新当前角色的自定义面板，已暂缓覆盖本页草稿。"
        return
      }
      await this.loadForContext(this.ownerId, this.agentId, rt.lastCatalog, rt.lastSharedInput, {
        forceReload: true,
        luminescenceValid: rt.lastLuminescenceValid,
      })
    },
    async resolveExternalConflict(action: "reload" | "overwrite") {
      const rt = runtimeFor(this)
      if (action === "reload" && rt.lastCatalog && rt.lastSharedInput) {
        this.externalConflictNotice = ""
        this.resetUndoSnapshot = null
        rt.conflictExpectedLiveFingerprint = null
        clearCustomPanelSessionDraft(this.ownerId, this.agentId)
        clearSaveTimer(rt)
        rt.pendingCommit = null
        this.isEditing = false
        this.dirty = false
        await this.loadForContext(this.ownerId, this.agentId, rt.lastCatalog, rt.lastSharedInput, {
          forceReload: true,
          luminescenceValid: rt.lastLuminescenceValid,
        })
        return
      }
      if (action === "overwrite") {
        let expectedLive = rt.conflictExpectedLiveFingerprint
        if (expectedLive === null) {
          try {
            expectedLive = customAgentRecordFingerprint(readCustomAgentRecord(this.ownerId, this.agentId))
          } catch (err) {
            this.storageReadError = err instanceof Error ? err.message : String(err)
            return
          }
        }
        rt.revision += 1
        this.dirty = true
        this.schedulePersist({
          immediate: true,
          explicitOverwriteExpectedLive: expectedLive,
        })
        await this.flushPendingSave()
        if (!isConflicted(rt) && !this.persistError) {
          this.resetUndoSnapshot = null
        }
      }
    },
  },
})

export function customPanelHasOwn(obj: unknown, key: string) {
  return hasOwn(obj, key)
}
