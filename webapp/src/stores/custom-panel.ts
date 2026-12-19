import { defineStore } from "pinia"
import { createAnomalySourceSnapshot, normalizeAnomalySourceSnapshot } from "@core/anomalyRelease.js"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"
import {
  clearCustomPanelSessionDraft,
  currentCustomPanelLocalInvalidationEpoch,
  customAgentRecordFingerprint,
  ensureCustomPanelInvalidationEpoch,
  readCustomAgentRecord,
  readCustomPanelEffectiveEpoch,
  readCustomPanelSessionDraft,
  saveCustomAgentRecordLocked,
  writeCustomPanelSessionDraft,
  type CustomAgentPanelRecord,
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

function configFingerprint(value: unknown): string {
  const text = JSON.stringify(value ?? {})
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`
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

type PendingCommitJob = {
  ownerId: string
  agentId: string
  record: CustomAgentPanelRecord
  baselineFingerprint: string
  explicitOverwriteExpectedLive?: string | null
  expectedEpoch: string
  expectedLocalEpoch: number
  revision: number
  generation: number
  catalog: any
  sharedInput: any
}

type StoreRuntimeState = {
  generation: number
  revision: number
  analysisEpoch: number
  analysisTimer: ReturnType<typeof setTimeout> | null
  saveTimer: ReturnType<typeof setTimeout> | null
  pendingCommit: PendingCommitJob | null
  commitChain: Promise<void>
  lastCalculator: any | null
  lastCalculatorKey: string
  lastCatalog: any | null
  lastSharedInput: any | null
  lastLuminescenceValid: boolean
  lastBaseSignature: string
  savedFingerprint: string
  hasSavedRecord: boolean
  conflictActive: boolean
  conflictObservedLiveFingerprint: string | null
}

const tabCommittedTransitions = new Map<string, Map<string, string>>()

function transitionBucketKey(ownerId: string, agentId: string, epoch: string): string {
  return `${ownerId}\0${agentId}\0${epoch}`
}

function recordOwnCommittedTransition(
  ownerId: string,
  agentId: string,
  epoch: string,
  fromFingerprint: string,
  toFingerprint: string,
) {
  if (!epoch || fromFingerprint === toFingerprint) return
  const key = transitionBucketKey(ownerId, agentId, epoch)
  let map = tabCommittedTransitions.get(key)
  if (!map) {
    map = new Map()
    tabCommittedTransitions.set(key, map)
  }
  map.set(fromFingerprint, toFingerprint)
  if (map.size > 64) {
    const oldest = map.keys().next().value
    if (oldest !== undefined) map.delete(oldest)
  }
}

function resolveOwnExpectedFingerprint(
  ownerId: string,
  agentId: string,
  epoch: string,
  baselineFingerprint: string,
): string {
  if (!epoch) return baselineFingerprint
  const map = tabCommittedTransitions.get(transitionBucketKey(ownerId, agentId, epoch))
  if (!map) return baselineFingerprint
  let current = baselineFingerprint
  const visited = new Set<string>()
  while (!visited.has(current)) {
    visited.add(current)
    const next = map.get(current)
    if (next === undefined) break
    current = next
  }
  return current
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

async function computeRecordWithFreshSnapshot(job: PendingCommitJob): Promise<CustomAgentPanelRecord> {
  const record = clone(job.record)
  if (!job.catalog || !job.sharedInput?.agentId || !job.sharedInput?.wEngineId) {
    return record
  }
  try {
    const core = cachedCoreModule ?? await loadCustomPanelCore()
    const set = driveDiscSetById(job.catalog, record.fourPieceSetId)
    const normalizedRuntime: Record<string, any> = {}
    if (set) {
      for (const entry of fourPieceBuffEntriesForSet(set)) {
        const existing = record.fourPieceRuntimeInputs?.[entry.id]
        normalizedRuntime[entry.id] = existing
          ? normalizeFourPieceRuntimeForBuff(entry, existing)
          : defaultFourPieceRuntimeInputsForSet(set)[entry.id]
      }
    }
    const customPanelConfig = {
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
    const calculator = core.createCustomPanelCalculator(job.catalog, {
      ...job.sharedInput,
      customPanelConfig,
    })
    const calcResult = calculator.calculate()
    const calcKey = configFingerprint({
      ownerId: job.ownerId,
      agentId: job.agentId,
      calcInput: {
        agentId: job.sharedInput.agentId,
        coreSkillLevel: job.sharedInput.coreSkillLevel,
        cinemaLevel: job.sharedInput.cinemaLevel,
        potentialLevel: job.sharedInput.potentialLevel,
        wEngineId: job.sharedInput.wEngineId,
        wEngineModificationLevel: job.sharedInput.wEngineModificationLevel,
        combatBuffs: job.sharedInput.combatBuffs,
        damage: job.sharedInput.damage,
        panel: customPanelConfig.panel,
        fourPieceSetId: customPanelConfig.fourPieceSetId,
        twoPieceSetId: customPanelConfig.twoPieceSetId,
        fourPieceRuntimeInputs: customPanelConfig.fourPieceRuntimeInputs,
      },
    })
    const nextSnapshot = createAnomalySourceSnapshot({
      agentId: job.agentId,
      agentLevel: job.sharedInput.agentLevel ?? 60,
      outOfCombatPanel: calcResult?.outOfCombat?.panel,
      inCombatPanel: calcResult?.inCombat?.panel,
      buffTotals: calcResult?.inCombat?.buffTotals,
      sourceConfigHash: calcKey,
    })
    const previousSnapshot = record.lastAnomalySourceSnapshot
    if (previousSnapshot && nextSnapshot) {
      const { capturedAt: prevCapturedAt, ...prevBody } = previousSnapshot
      const { capturedAt: _nextCapturedAt, ...nextBody } = nextSnapshot
      if (prevCapturedAt && JSON.stringify(prevBody) === JSON.stringify(nextBody)) {
        nextSnapshot.capturedAt = prevCapturedAt
      }
    }
    record.lastAnomalySourceSnapshot = nextSnapshot
  } catch {
    // Keep existing snapshot on unexpected calculation error.
  }
  return record
}

const runtimeStates = new WeakMap<object, StoreRuntimeState>()

function runtimeFor(store: object): StoreRuntimeState {
  let state = runtimeStates.get(store)
  if (!state) {
    state = {
      generation: 0,
      revision: 0,
      analysisEpoch: 0,
      analysisTimer: null,
      saveTimer: null,
      pendingCommit: null,
      commitChain: Promise.resolve(),
      lastCalculator: null,
      lastCalculatorKey: "",
      lastCatalog: null,
      lastSharedInput: null,
      lastLuminescenceValid: true,
      lastBaseSignature: "",
      savedFingerprint: "",
      hasSavedRecord: false,
      conflictActive: false,
      conflictObservedLiveFingerprint: null,
    }
    runtimeStates.set(store, state)
  }
  return state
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
  },
  actions: {
    cancelPendingWork() {
      const rt = runtimeFor(this)
      rt.generation += 1
      rt.analysisEpoch += 1
      clearTimers(rt)
      rt.pendingCommit = null
      rt.lastCalculator = null
      rt.lastCalculatorKey = ""
      this.analysisLoading = false
    },
    resetMemoryState() {
      this.cancelPendingWork()
      const rt = runtimeFor(this)
      rt.revision += 1
      rt.lastCatalog = null
      rt.lastSharedInput = null
      rt.lastBaseSignature = ""
      rt.savedFingerprint = ""
      rt.hasSavedRecord = false
      rt.conflictActive = false
      rt.conflictObservedLiveFingerprint = null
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
      const needsGains = tab === "gains" && (!this.analysis?.gains || Number(this.analysis?.gains?.maxRolls ?? 0) < 10)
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
        if (rt.lastBaseSignature && rt.lastBaseSignature !== baseSignature) {
          const core = await loadCustomPanelCore()
          if (this.ownerId !== normalizedOwner || this.agentId !== normalizedAgent) return
          this.baselinePanel = core.defaultCustomPanelValues(catalog, sharedInput)
          if (rt.hasSavedRecord || this.dirty) {
            this.equipmentChangedNotice = "角色核心技或音擎已调整，当前仍保留手填面板；如需同步请手动核对或重置裸装。"
          } else {
            this.panel = clone(this.baselinePanel)
          }
          rt.lastBaseSignature = baseSignature
        }
        await this.recalculate(catalog, sharedInput, {
          luminescenceValid: options.luminescenceValid,
          persist: false,
        })
        return
      }

      if (this.ownerId && this.agentId) {
        void this.flushPendingSave()
      }
      this.cancelPendingWork()
      const gen = rt.generation
      const core = await loadCustomPanelCore()
      if (rt.generation !== gen) return

      this.ownerId = normalizedOwner
      this.agentId = normalizedAgent
      this.storageReadError = ""
      this.persistError = ""
      this.externalConflictNotice = ""
      this.equipmentChangedNotice = ""
      this.dirty = false
      this.isEditing = false
      rt.conflictActive = false
      rt.conflictObservedLiveFingerprint = null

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
      const liveEpoch = readCustomPanelEffectiveEpoch(normalizedOwner)
      let restoredFromDraft = false
      let draftConflict = false

      const pendingDraft = !this.storageReadError
        ? readCustomPanelSessionDraft(normalizedOwner, normalizedAgent)
        : null

      if (pendingDraft) {
        const draftValidation = core.validateCustomPanelValues(catalog, sharedInput, pendingDraft.record.panel)
        const epochMismatch = Boolean(pendingDraft.invalidationEpoch && pendingDraft.invalidationEpoch !== liveEpoch)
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
          rt.conflictActive = false
          rt.conflictObservedLiveFingerprint = null
          rt.revision = Math.max(rt.revision + 1, pendingDraft.revision + 1)
          this.dirty = true
          restoredFromDraft = true
        } else if (!liveFingerprint && pendingDraft.baselineFingerprint) {
          // Saved record was deleted/cleared while this tab held a draft; avoid resurrecting cleared data.
          clearCustomPanelSessionDraft(normalizedOwner, normalizedAgent)
        } else {
          // Keep original baselineFingerprint and freeze automatic saves until the user resolves the conflict.
          this.panel = core.normalizeCustomPanelValues(pendingDraft.record.panel, baseline)
          this.fourPieceSetId = pendingDraft.record.fourPieceSetId
          this.twoPieceSetId = pendingDraft.record.twoPieceSetId
          this.mainStats = { ...pendingDraft.record.mainStats }
          this.fourPieceRuntimeInputs = clone(pendingDraft.record.fourPieceRuntimeInputs)
          this.lastAnomalySourceSnapshot = null
          rt.savedFingerprint = pendingDraft.baselineFingerprint
          rt.hasSavedRecord = Boolean(saved)
          rt.conflictActive = true
          rt.conflictObservedLiveFingerprint = liveFingerprint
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
      })
    },
    buildCustomConfig(catalog: any) {
      const normalizedRuntime: Record<string, any> = {}
      const set = driveDiscSetById(catalog, this.fourPieceSetId)
      if (set) {
        for (const entry of fourPieceBuffEntriesForSet(set)) {
          const existing = this.fourPieceRuntimeInputs?.[entry.id]
          normalizedRuntime[entry.id] = existing
            ? normalizeFourPieceRuntimeForBuff(entry, existing)
            : defaultFourPieceRuntimeInputsForSet(set)[entry.id]
        }
      }
      return {
        panel: clone(this.panel),
        fourPieceSetId: this.fourPieceSetId,
        twoPieceSetId: this.twoPieceSetId,
        mainStats: {
          "4": String(this.mainStats?.["4"] ?? ""),
          "5": String(this.mainStats?.["5"] ?? ""),
          "6": String(this.mainStats?.["6"] ?? ""),
        },
        fourPieceRuntimeInputs: normalizedRuntime,
      }
    },
    async recalculate(
      catalog: any,
      sharedInput: any,
      options: { luminescenceValid?: boolean; persist?: boolean; immediatePersist?: boolean; immediateAnalysis?: boolean } = {},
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
        const customPanelConfig = this.buildCustomConfig(catalog)
        const calcInput = {
          ...sharedInput,
          customPanelConfig,
        }
        const calculator = core.createCustomPanelCalculator(catalog, calcInput)
        const result = calculator.calculate()
        if (rt.generation !== gen) return

        this.outOfCombat = result.outOfCombat
        this.result = result
        this.error = ""
        rt.lastCalculator = calculator
        rt.lastCalculatorKey = configFingerprint({
          ownerId: this.ownerId,
          agentId: this.agentId,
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

        // Update isolated custom anomaly source snapshot while preserving capturedAt when unchanged.
        const previousSnapshot = this.lastAnomalySourceSnapshot
        const nextSnapshot = createAnomalySourceSnapshot({
          agentId: this.agentId,
          agentLevel: sharedInput.agentLevel ?? 60,
          outOfCombatPanel: result?.outOfCombat?.panel,
          inCombatPanel: result?.inCombat?.panel,
          buffTotals: result?.inCombat?.buffTotals,
          sourceConfigHash: rt.lastCalculatorKey,
        })
        let snapshotChanged = false
        if (previousSnapshot && nextSnapshot) {
          const { capturedAt: prevCapturedAt, ...prevBody } = previousSnapshot
          const { capturedAt: _nextCapturedAt, ...nextBody } = nextSnapshot
          if (JSON.stringify(prevBody) === JSON.stringify(nextBody)) {
            if (prevCapturedAt) nextSnapshot.capturedAt = prevCapturedAt
          } else {
            snapshotChanged = true
          }
        } else if (Boolean(previousSnapshot) !== Boolean(nextSnapshot)) {
          snapshotChanged = true
        }
        this.lastAnomalySourceSnapshot = nextSnapshot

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
        const shouldSyncSnapshotOnly = !shouldPersistEdit && snapshotChanged && rt.hasSavedRecord
        if (!rt.conflictActive && (shouldPersistEdit || shouldSyncSnapshotOnly)) {
          this.schedulePersist({
            immediate: Boolean(options.immediatePersist),
            snapshotSyncOnly: shouldSyncSnapshotOnly,
          })
        }
      } catch (err) {
        this.error = err instanceof Error ? err.message : String(err)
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
        this.analysisLoading = false
        return
      }
      const epoch = ++rt.analysisEpoch
      const gen = rt.generation
      const targetOwner = this.ownerId
      const targetAgent = this.agentId
      const run = async () => {
        rt.analysisTimer = null
        const core = await loadCustomPanelCore()
        if (rt.generation !== gen || rt.analysisEpoch !== epoch) return
        if (this.ownerId !== targetOwner || this.agentId !== targetAgent) return
        try {
          const customPanelConfig = this.buildCustomConfig(catalog)
          const calcInput = {
            ...sharedInput,
            customPanelConfig,
          }
          const calculator = rt.lastCalculator ?? core.createCustomPanelCalculator(catalog, calcInput)
          const tab = this.activeAnalysisTab
          const next = core.analyzeCustomPanel(catalog, calcInput, {
            calculator,
            maxRolls: 10,
            includeGains: tab === "gains",
            includeMainStats: tab === "main" || Boolean(options.mainStatsOnly),
            objectiveKind: this.result?.damage?.objectiveKind,
          })
          if (rt.generation !== gen || rt.analysisEpoch !== epoch) return
          if (options.mainStatsOnly && this.analysis) {
            this.analysis = {
              ...this.analysis,
              mainStatDiffsBySlot: next.mainStatDiffsBySlot,
            }
          } else {
            this.analysis = {
              ...next,
              gains: tab === "gains" ? next.gains : (this.analysis?.gains && this.analysis?.baseline?.finalDamage === next.baseline.finalDamage ? this.analysis.gains : next.gains),
              mainStatDiffsBySlot: tab === "main" ? next.mainStatDiffsBySlot : (next.mainStatDiffsBySlot ?? {}),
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
      const run = async () => {
        try {
          if (job.expectedLocalEpoch !== currentCustomPanelLocalInvalidationEpoch()) {
            clearCustomPanelSessionDraft(job.ownerId, job.agentId, job.revision)
            return
          }
          if (readCustomPanelEffectiveEpoch(job.ownerId) !== job.expectedEpoch) {
            clearCustomPanelSessionDraft(job.ownerId, job.agentId, job.revision)
            return
          }

          const recordToPersist = await computeRecordWithFreshSnapshot(job)
          const expectedFingerprint = job.explicitOverwriteExpectedLive !== undefined && job.explicitOverwriteExpectedLive !== null
            ? job.explicitOverwriteExpectedLive
            : resolveOwnExpectedFingerprint(job.ownerId, job.agentId, job.expectedEpoch, job.baselineFingerprint)

          const verifyOwnerExists = typeof localStoreRuntime.checkPersistedOwnerExistsUnlocked === "function"
            ? () => localStoreRuntime.checkPersistedOwnerExistsUnlocked(job.ownerId)
            : undefined

          const outcome = await saveCustomAgentRecordLocked(job.ownerId, job.agentId, recordToPersist, {
            expectedFingerprint,
            allowOverwriteConflict: false,
            expectedEpoch: job.expectedEpoch,
            expectedLocalEpoch: job.expectedLocalEpoch,
            verifyOwnerExists,
          })
          const sameActiveTarget = this.ownerId === job.ownerId
            && this.agentId === job.agentId
            && rt.generation === job.generation
          if (outcome.invalidated) {
            clearCustomPanelSessionDraft(job.ownerId, job.agentId, job.revision)
            return
          }
          if (outcome.conflict) {
            if (sameActiveTarget) {
              clearSaveTimer(rt)
              rt.pendingCommit = null
              rt.conflictActive = true
              rt.conflictObservedLiveFingerprint = outcome.fingerprint
              this.externalConflictNotice = "其他标签页已修改当前角色的自定义面板，已保留本页草稿。"
            }
            return
          }
          recordOwnCommittedTransition(
            job.ownerId,
            job.agentId,
            job.expectedEpoch,
            expectedFingerprint,
            outcome.fingerprint,
          )
          clearCustomPanelSessionDraft(job.ownerId, job.agentId, job.revision)
          if (outcome.saved) {
            broadcastAppDataSync("custom-panel-changed", job.ownerId)
          }
          if (sameActiveTarget) {
            this.persistError = ""
            this.externalConflictNotice = ""
            rt.conflictActive = false
            rt.conflictObservedLiveFingerprint = null
            rt.savedFingerprint = outcome.fingerprint
            rt.hasSavedRecord = true
            if (rt.revision === job.revision) {
              this.lastAnomalySourceSnapshot = clone(recordToPersist.lastAnomalySourceSnapshot)
              this.dirty = false
            }
          }
        } catch (err) {
          const sameActiveTarget = this.ownerId === job.ownerId
            && this.agentId === job.agentId
            && rt.generation === job.generation
          if (sameActiveTarget) {
            this.persistError = err instanceof Error ? err.message : String(err)
          }
        }
      }
      rt.commitChain = rt.commitChain.then(run, run)
      return rt.commitChain
    },
    stageValidatedDraftSync(options: { explicitOverwriteExpectedLive?: string | null; snapshotSyncOnly?: boolean } = {}): PendingCommitJob | null {
      const rt = runtimeFor(this)
      if (!this.ready || !this.ownerId || !this.agentId || this.storageReadError) return null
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
      const epoch = ensureCustomPanelInvalidationEpoch(this.ownerId)
      const localEpoch = currentCustomPanelLocalInvalidationEpoch()
      const snapshotRecord = this.currentRecord
      if (!options.snapshotSyncOnly) {
        const draftRecord: CustomAgentPanelRecord = {
          ...snapshotRecord,
          lastAnomalySourceSnapshot: null,
        }
        writeCustomPanelSessionDraft(this.ownerId, this.agentId, {
          record: draftRecord,
          baselineFingerprint: rt.savedFingerprint,
          revision: rt.revision,
          invalidationEpoch: epoch,
        })
      }

      const isExplicitOverwrite = options.explicitOverwriteExpectedLive !== undefined && options.explicitOverwriteExpectedLive !== null
      if (rt.conflictActive && !isExplicitOverwrite) {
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
        expectedEpoch: epoch,
        expectedLocalEpoch: localEpoch,
        revision: rt.revision,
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
      if (rt.conflictActive && (job.explicitOverwriteExpectedLive === undefined || job.explicitOverwriteExpectedLive === null)) {
        return rt.commitChain
      }
      return this.enqueueCommitJob(job)
    },
    schedulePersist(options: { immediate?: boolean; explicitOverwriteExpectedLive?: string | null; snapshotSyncOnly?: boolean } = {}) {
      const rt = runtimeFor(this)
      clearSaveTimer(rt)
      if (!this.ready || !this.ownerId || !this.agentId || this.storageReadError) return
      const isExplicitOverwrite = options.explicitOverwriteExpectedLive !== undefined && options.explicitOverwriteExpectedLive !== null
      if (rt.conflictActive && !isExplicitOverwrite) {
        if (!options.snapshotSyncOnly) {
          this.stageValidatedDraftSync()
        }
        return
      }
      const job = this.stageValidatedDraftSync({
        explicitOverwriteExpectedLive: options.explicitOverwriteExpectedLive,
        snapshotSyncOnly: options.snapshotSyncOnly,
      })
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
    updateStatValue(key: string, value: number) {
      if (!Number.isFinite(value)) return
      if (Object.is(this.panel[key], value) && this.validationErrors.length === 0) return
      const rt = runtimeFor(this)
      rt.revision += 1
      this.panel = {
        ...this.panel,
        [key]: value,
      }
      this.dirty = true
      this.equipmentChangedNotice = ""
      this.validationErrors = []
      // Stage validated draft synchronously in the same input tick so an immediate reload cannot lose the edit.
      this.stageValidatedDraftSync()
      if (rt.lastCatalog && rt.lastSharedInput) {
        void this.recalculate(rt.lastCatalog, rt.lastSharedInput, {
          luminescenceValid: rt.lastLuminescenceValid,
          persist: true,
        })
      }
    },
    updateSets(payload: { fourPieceSetId?: string; twoPieceSetId?: string }) {
      const rt = runtimeFor(this)
      rt.revision += 1
      if (payload.fourPieceSetId !== undefined) {
        this.fourPieceSetId = String(payload.fourPieceSetId ?? "").trim()
      }
      if (payload.twoPieceSetId !== undefined) {
        this.twoPieceSetId = String(payload.twoPieceSetId ?? "").trim()
      }
      this.dirty = true
      this.stageValidatedDraftSync()
      if (rt.lastCatalog && rt.lastSharedInput) {
        void this.recalculate(rt.lastCatalog, rt.lastSharedInput, {
          luminescenceValid: rt.lastLuminescenceValid,
          persist: true,
          immediateAnalysis: true,
        })
      }
    },
    updateFourPieceRuntimeInputs(patch: Record<string, any>) {
      const rt = runtimeFor(this)
      rt.revision += 1
      this.fourPieceRuntimeInputs = {
        ...this.fourPieceRuntimeInputs,
        ...clone(patch),
      }
      this.dirty = true
      this.stageValidatedDraftSync()
      if (rt.lastCatalog && rt.lastSharedInput) {
        void this.recalculate(rt.lastCatalog, rt.lastSharedInput, {
          luminescenceValid: rt.lastLuminescenceValid,
          persist: true,
          immediateAnalysis: true,
        })
      }
    },
    updateMainStat(slot: "4" | "5" | "6", stat: string) {
      const nextValue = String(stat ?? "").trim()
      if (String(this.mainStats?.[slot] ?? "") === nextValue) return
      const rt = runtimeFor(this)
      rt.revision += 1
      this.mainStats = {
        ...this.mainStats,
        [slot]: nextValue,
      }
      this.dirty = true
      if (rt.lastCatalog && rt.lastSharedInput && rt.lastLuminescenceValid && this.validationErrors.length === 0) {
        // Main stat changes only affect replacement analysis; baseline damage is unchanged!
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
      const core = await loadCustomPanelCore()
      const baseline = core.defaultCustomPanelValues(rt.lastCatalog, rt.lastSharedInput)
      rt.revision += 1
      this.baselinePanel = baseline
      this.panel = clone(baseline)
      this.fourPieceSetId = ""
      this.twoPieceSetId = ""
      this.mainStats = { "4": "", "5": "", "6": "" }
      this.equipmentChangedNotice = ""
      this.validationErrors = []
      this.dirty = true
      this.stageValidatedDraftSync()
      await this.recalculate(rt.lastCatalog, rt.lastSharedInput, {
        luminescenceValid: rt.lastLuminescenceValid,
        persist: true,
        immediateAnalysis: true,
      })
    },
    async importFromEquipped(outOfCombatPanel: Record<string, any>, driveDiscs: any[] = []) {
      const rt = runtimeFor(this)
      if (!rt.lastCatalog || !rt.lastSharedInput || !outOfCombatPanel) return
      const core = await loadCustomPanelCore()
      const imported = core.customPanelValuesFromOutOfCombatPanel(outOfCombatPanel)
      const counts = new Map<string, number>()
      const nextMainStats: Record<string, string> = { "4": "", "5": "", "6": "" }
      for (const disc of driveDiscs ?? []) {
        if (disc?.setId) {
          counts.set(disc.setId, (counts.get(disc.setId) ?? 0) + 1)
        }
        const slot = String(disc?.partition ?? "")
        if ((slot === "4" || slot === "5" || slot === "6") && disc?.mainStat?.stat) {
          nextMainStats[slot] = String(disc.mainStat.stat)
        }
      }
      const fourPiece = [...counts.entries()].find(([, count]) => count >= 4)?.[0] ?? ""
      const twoPiece = [...counts.entries()].find(([id, count]) => id !== fourPiece && count >= 2)?.[0] ?? ""

      rt.revision += 1
      this.panel = imported
      this.fourPieceSetId = fourPiece
      this.twoPieceSetId = twoPiece
      this.mainStats = nextMainStats
      this.equipmentChangedNotice = ""
      this.validationErrors = []
      this.dirty = true
      this.stageValidatedDraftSync()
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
      if (this.isEditing || this.dirty) {
        clearSaveTimer(rt)
        rt.pendingCommit = null
        rt.conflictActive = true
        try {
          const live = readCustomAgentRecord(this.ownerId, this.agentId)
          rt.conflictObservedLiveFingerprint = customAgentRecordFingerprint(live)
        } catch {
          rt.conflictObservedLiveFingerprint = null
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
        rt.conflictActive = false
        rt.conflictObservedLiveFingerprint = null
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
        let expectedLive = rt.conflictObservedLiveFingerprint
        if (expectedLive === null) {
          try {
            expectedLive = customAgentRecordFingerprint(readCustomAgentRecord(this.ownerId, this.agentId))
          } catch {
            expectedLive = ""
          }
        }
        rt.revision += 1
        this.dirty = true
        this.schedulePersist({
          immediate: true,
          explicitOverwriteExpectedLive: expectedLive,
        })
        await this.flushPendingSave()
      }
    },
  },
})

export function customPanelHasOwn(obj: unknown, key: string) {
  return hasOwn(obj, key)
}
