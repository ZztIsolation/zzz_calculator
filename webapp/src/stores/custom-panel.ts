import { defineStore } from "pinia"
import { createAnomalySourceSnapshot, normalizeAnomalySourceSnapshot } from "@core/anomalyRelease.js"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"
import {
  customAgentRecordFingerprint,
  readCustomAgentRecord,
  saveCustomAgentRecordLocked,
  type CustomAgentPanelRecord,
} from "@runtime/custom-panel-storage"
import { defaultFourPieceRuntimeInputsForSet, fourPieceBuffEntriesForSet, normalizeFourPieceRuntimeForBuff } from "@/utils/fourPieceRuntime"

export type CustomAnalysisTab = "diff" | "gains" | "main"

type CustomPanelCoreModule = typeof import("@core/customPanel-core.js")

let cachedCorePromise: Promise<CustomPanelCoreModule> | null = null

export function loadCustomPanelCore(): Promise<CustomPanelCoreModule> {
  if (!cachedCorePromise) {
    cachedCorePromise = import("@core/customPanel-core.js")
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

type StoreRuntimeState = {
  generation: number
  analysisEpoch: number
  analysisTimer: ReturnType<typeof setTimeout> | null
  saveTimer: ReturnType<typeof setTimeout> | null
  lastCalculator: any | null
  lastCalculatorKey: string
  lastCatalog: any | null
  lastSharedInput: any | null
  lastLuminescenceValid: boolean
  lastBaseSignature: string
  savedFingerprint: string
  hasSavedRecord: boolean
}

const runtimeStates = new WeakMap<object, StoreRuntimeState>()

function runtimeFor(store: object): StoreRuntimeState {
  let state = runtimeStates.get(store)
  if (!state) {
    state = {
      generation: 0,
      analysisEpoch: 0,
      analysisTimer: null,
      saveTimer: null,
      lastCalculator: null,
      lastCalculatorKey: "",
      lastCatalog: null,
      lastSharedInput: null,
      lastLuminescenceValid: true,
      lastBaseSignature: "",
      savedFingerprint: "",
      hasSavedRecord: false,
    }
    runtimeStates.set(store, state)
  }
  return state
}

function clearTimers(rt: StoreRuntimeState) {
  if (rt.analysisTimer !== null) {
    clearTimeout(rt.analysisTimer)
    rt.analysisTimer = null
  }
  if (rt.saveTimer !== null) {
    clearTimeout(rt.saveTimer)
    rt.saveTimer = null
  }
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
      rt.lastCalculator = null
      rt.lastCalculatorKey = ""
      this.analysisLoading = false
    },
    resetMemoryState() {
      this.cancelPendingWork()
      const rt = runtimeFor(this)
      rt.lastCatalog = null
      rt.lastSharedInput = null
      rt.lastBaseSignature = ""
      rt.savedFingerprint = ""
      rt.hasSavedRecord = false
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

      if (saved) {
        this.panel = core.normalizeCustomPanelValues(saved.panel, baseline)
        this.fourPieceSetId = saved.fourPieceSetId
        this.twoPieceSetId = saved.twoPieceSetId
        this.mainStats = { ...saved.mainStats }
        this.fourPieceRuntimeInputs = clone(saved.fourPieceRuntimeInputs)
        this.lastAnomalySourceSnapshot = clone(saved.lastAnomalySourceSnapshot)
        rt.savedFingerprint = customAgentRecordFingerprint(saved)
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

      this.ready = true
      await this.recalculate(catalog, sharedInput, {
        luminescenceValid: options.luminescenceValid,
        persist: false,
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
      options: { luminescenceValid?: boolean; persist?: boolean; immediateAnalysis?: boolean } = {},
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
        if (previousSnapshot && nextSnapshot) {
          const { capturedAt: prevCapturedAt, ...prevBody } = previousSnapshot
          const { capturedAt: _nextCapturedAt, ...nextBody } = nextSnapshot
          if (prevCapturedAt && JSON.stringify(prevBody) === JSON.stringify(nextBody)) {
            nextSnapshot.capturedAt = prevCapturedAt
          }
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

        if (options.persist !== false && (this.dirty || rt.hasSavedRecord)) {
          this.schedulePersist()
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
    schedulePersist(options: { immediate?: boolean; allowOverwriteConflict?: boolean } = {}) {
      const rt = runtimeFor(this)
      if (rt.saveTimer !== null) {
        clearTimeout(rt.saveTimer)
        rt.saveTimer = null
      }
      if (!this.ready || !this.ownerId || !this.agentId || this.storageReadError) return
      const gen = rt.generation
      const ownerId = this.ownerId
      const agentId = this.agentId
      const commit = async () => {
        rt.saveTimer = null
        if (rt.generation !== gen || this.ownerId !== ownerId || this.agentId !== agentId) return
        try {
          const snapshotRecord = this.currentRecord
          const outcome = await saveCustomAgentRecordLocked(ownerId, agentId, snapshotRecord, {
            expectedFingerprint: rt.savedFingerprint,
            allowOverwriteConflict: Boolean(options.allowOverwriteConflict),
          })
          if (rt.generation !== gen) return
          if (outcome.conflict) {
            this.externalConflictNotice = "其他标签页已修改当前角色的自定义面板，已保留本页草稿。"
            return
          }
          this.persistError = ""
          this.externalConflictNotice = ""
          rt.savedFingerprint = outcome.fingerprint
          rt.hasSavedRecord = true
          this.dirty = false
          if (outcome.saved) {
            broadcastAppDataSync("custom-panel-changed", ownerId)
          }
        } catch (err) {
          if (rt.generation !== gen) return
          this.persistError = err instanceof Error ? err.message : String(err)
        }
      }

      if (options.immediate) {
        void commit()
      } else {
        rt.saveTimer = setTimeout(() => {
          void commit()
        }, 260)
      }
    },
    updateStatValue(key: string, value: number) {
      if (!Number.isFinite(value)) return
      this.panel = {
        ...this.panel,
        [key]: value,
      }
      this.dirty = true
      this.equipmentChangedNotice = ""
      const rt = runtimeFor(this)
      if (rt.lastCatalog && rt.lastSharedInput) {
        void this.recalculate(rt.lastCatalog, rt.lastSharedInput, {
          luminescenceValid: rt.lastLuminescenceValid,
          persist: true,
        })
      }
    },
    updateSets(payload: { fourPieceSetId?: string; twoPieceSetId?: string }) {
      if (payload.fourPieceSetId !== undefined) {
        this.fourPieceSetId = String(payload.fourPieceSetId ?? "").trim()
      }
      if (payload.twoPieceSetId !== undefined) {
        this.twoPieceSetId = String(payload.twoPieceSetId ?? "").trim()
      }
      this.dirty = true
      const rt = runtimeFor(this)
      if (rt.lastCatalog && rt.lastSharedInput) {
        void this.recalculate(rt.lastCatalog, rt.lastSharedInput, {
          luminescenceValid: rt.lastLuminescenceValid,
          persist: true,
          immediateAnalysis: true,
        })
      }
    },
    updateFourPieceRuntimeInputs(patch: Record<string, any>) {
      this.fourPieceRuntimeInputs = {
        ...this.fourPieceRuntimeInputs,
        ...clone(patch),
      }
      this.dirty = true
      const rt = runtimeFor(this)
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
      this.mainStats = {
        ...this.mainStats,
        [slot]: nextValue,
      }
      this.dirty = true
      const rt = runtimeFor(this)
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
      this.baselinePanel = baseline
      this.panel = clone(baseline)
      this.fourPieceSetId = ""
      this.twoPieceSetId = ""
      this.mainStats = { "4": "", "5": "", "6": "" }
      this.equipmentChangedNotice = ""
      this.dirty = true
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

      this.panel = imported
      this.fourPieceSetId = fourPiece
      this.twoPieceSetId = twoPiece
      this.mainStats = nextMainStats
      this.equipmentChangedNotice = ""
      this.dirty = true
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
      this.externalConflictNotice = ""
      if (action === "reload" && rt.lastCatalog && rt.lastSharedInput) {
        this.isEditing = false
        this.dirty = false
        await this.loadForContext(this.ownerId, this.agentId, rt.lastCatalog, rt.lastSharedInput, {
          forceReload: true,
          luminescenceValid: rt.lastLuminescenceValid,
        })
        return
      }
      if (action === "overwrite") {
        this.dirty = true
        this.schedulePersist({ immediate: true, allowOverwriteConflict: true })
      }
    },
  },
})

export function customPanelHasOwn(obj: unknown, key: string) {
  return hasOwn(obj, key)
}
