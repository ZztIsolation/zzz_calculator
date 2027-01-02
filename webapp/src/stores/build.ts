import { displayWEngines, normalizeDiscMode, restoreBuild } from "@/calculation/restoreBuild"
import { buffDraftPatch } from "@/calculation/buffConfig"
import {
  defaultBuffIds,
  activeBuffIds,
  addedBuffRuntimeInputs,
  resolveTeammates,
} from "@/calculation/buffSelection"
import { buildCalculationInput } from "@/calculation/buildInput"
import { evaluateBuild } from "@/calculation/evaluateBuild"
import { clone, numeric } from "@/calculation/configValues"
import {
  defaultEvent,
  normalizeDamageEvent,
  isSingleSkillDamageMode,
  ensureSingleSkillEventsUnlocked,
  normalizeDamageConfig,
  defaultSkillLevels,
  authoredSkillLevels,
  shouldAdoptAuthoredSkillLevels,
  defaultDamageConfig,
  hasAdminDefaultCalculation,
} from "@/calculation/damageConfig"
import {
  DISC_MODES,
  type AnomalySourceSnapshot,
  type BuildSnapshot,
  type Catalog,
  type CatalogMeta,
  type CalculationInput,
  type CalculationResult,
  type CombatBuff,
  type DiscMode,
  type EquippedDisc,
  type OutOfCombatResult,
  type RuntimeInputs,
} from "@/types/calculation"
import {
  defaultTargetConfig,
  activeBossBuff,
  effectiveTargetConfig,
  detachedTargetConfig,
  normalizeTargetConfig,
  resolveBossTargetConfig,
} from "@/calculation/targetConfig"
import { DAMAGE_ELEMENTS as ELEMENTS } from "@core/combatDefinitions.js"
import { SKILL_CATEGORY_KEYS as SKILL_CATEGORIES } from "@core/skillLevels.js"
import { captureBuild } from "@runtime/buildPersistence"
import { createBuildSession, type BuildPersistOptions } from "@runtime/buildSession"
import { pendingBuildAction, type BuildSaveState } from "@runtime/buildSync"
import { defineStore, getActivePinia } from "pinia"
import { normalizePotentialLevel } from "@core/potentialVision.js"
import { isReleaseSettlement, normalizeAnomalySourceSnapshot } from "@core/anomalyRelease.js"
import {
  currentAgentBuffCandidates, equippedWEngineBuffs, teammateBuffCandidates, withCatalogSelfBuffs,
} from "@/calculation/combatBuffCandidates"
import { selectedTeammateOwnerIds } from "@/calculation/teammateSelection"
import type { BuffPickerState } from "@/calculation/teammateState"
import { clampWEngineModificationLevel, sortWEnginesForAgent } from "@core/shared-combat.js"
import {
  activeOwnerId,
  savedCurrentAgentId,
  savedConfigForAgent,
  appliedDefaultAgentIdForOwner,
  markDefaultAgentApplied,
  APPLIED_DEFAULT_AGENT_STORAGE_KEY,
  clearAppliedDefaultAgentForOwner,
  WEBAPP_BUILD_STORAGE_KEY,
} from "@runtime/build-storage"

export { APPLIED_DEFAULT_AGENT_STORAGE_KEY, clearAppliedDefaultAgentForOwner }
export const STORAGE_KEY = WEBAPP_BUILD_STORAGE_KEY

type BuildState = Omit<BuildSnapshot, "ownerId">
type BuildSession = ReturnType<typeof createBuildSession>
const buildSessions = new WeakMap<object, BuildSession>()

function sessionFor(state: BuildState): BuildSession {
  let session = buildSessions.get(state)
  if (!session) {
    session = createBuildSession(() => state.agentId)
    buildSessions.set(state, session)
  }
  return session
}

function buildPersistSnapshotFor(state: BuildState) {
  return captureBuild(state, sessionFor(state).loadedOwnerId.value || activeOwnerId())
}

function isLocalAccountSwitchPendingReinit(ctx?: BuildSession): boolean {
  if (!ctx?.loadedOwnerId.value) return false
  const piniaAccount = (getActivePinia() as any)?._s?.get?.("account")
  const localOwnerId = String(piniaAccount?.currentOwnerId ?? "").trim()
  return Boolean(localOwnerId && localOwnerId !== ctx.loadedOwnerId.value)
}

export { activeDriveDisc4pcBuffIds, activeDriveDisc4pcRuntimeInputs } from "@/calculation/driveDiscBuffs"
export { defaultBuffIdsFor } from "@/calculation/buffSelection"
export { ELEMENTS, SKILL_CATEGORIES, defaultTargetConfig, resolveBossTargetConfig }
export { DISC_MODES }
export {
  defaultDamageConfig,
  hasAdminDefaultCalculation,
  isArmorerAgent,
  isDamageModeAllowedForAgent,
  isRuptureAgent,
  normalizeDamageModeForAgent,
  primaryDamageModeForAgent,
} from "@/calculation/damageConfig"

export function savedAnomalySourceSnapshotForAgent(agentId: string) {
  return normalizeAnomalySourceSnapshot(savedConfigForAgent(agentId)?.lastAnomalySourceSnapshot)
}

function configuredDefaultAgentId(meta: any, catalog: any = null, agents: any[] = displayAgents(meta)) {
  const candidate = String(meta?.defaultAgentId ?? catalog?.defaultAgentId ?? "").trim()
  if (!candidate) return ""
  return agents.some((item: any) => item?.id === candidate) ? candidate : ""
}

export function markDefaultAgentAppliedForMeta(meta: any, ownerId = activeOwnerId(), catalog: any = null) {
  const defaultAgentId = configuredDefaultAgentId(meta, catalog, displayAgents(meta))
  if (defaultAgentId) {
    markDefaultAgentApplied(defaultAgentId, ownerId)
  }
}

function displayAgents(meta: any = null) {
  return meta?.displayAgents ?? meta?.agents ?? []
}

// persist 会在当前配装上显示错误。同步控件不等待写入，显式保存的调用方仍可捕获失败。
function autoSave(store: { persist(): Promise<void> }) {
  void store.persist().catch(() => undefined)
}

function activateAgent(
  store: BuildState & { $patch(update: (state: BuildState) => void): void },
  agentId: string, meta: any, supplied?: object, catalog?: Catalog,
) {
  const agent = displayAgents(meta).find((item: any) => item.id === agentId)
  if (!agent) return
  const session = sessionFor(store)
  const selection = restoreBuild(agent, meta, session.openAgent(agent.id, supplied))
  markDefaultAgentAppliedForMeta(meta, session.loadedOwnerId.value, catalog)
  store.$patch(state => { Object.assign(state, selection) })
}

export const useBuildStore = defineStore("build", {
  state: () => ({
    agentId: "",
    agentLevel: 60,
    coreSkillLevel: "none" as string | number,
    cinemaLevel: 0,
    potentialLevel: 0,
    skillLevels: defaultSkillLevels(),
    wEngineId: "",
    wEngineLevel: 60,
    wEngineModificationLevel: 1,
    selectedBuffIds: [] as string[],
    addedBuffs: [] as CombatBuff[],
    runtimeInputs: {} as RuntimeInputs,
    manuallyUncheckedDefaultBuffIds: [] as string[],
    janeFrenzySplitVersion: 0,
    zhaoAdditionalSplitVersion: 0,
    buffPickerState: null as BuffPickerState | null,
    targetConfig: defaultTargetConfig(),
    damageConfig: defaultDamageConfig(),
    discMode: "manual" as DiscMode,
    manualDriveDiscIdsBySlot: {} as Record<string, string>,
    selectedLoadoutId: "",
    selectedOptimizedRank: 0,
    result: null as CalculationResult | null,
    outOfCombat: null as OutOfCombatResult | null,
    lastAnomalySourceSnapshot: null as AnomalySourceSnapshot | null,
    error: "",
  }),
  getters: {
    title(state) {
      return state.agentId || "未选择角色"
    },
    loadedOwnerId(): string {
      return sessionFor(this).loadedOwnerId.value
    },
    saveState(): BuildSaveState {
      return sessionFor(this).saveState.value
    },
    hasPendingSelections(): boolean {
      return this.saveState.pendingOwnerId !== null
    },
    saveError(): string {
      return sessionFor(this).saveError.value
    },
    externalSyncConflict(): string {
      return sessionFor(this).externalSyncConflict.value
    },
  },
  actions: {
    initialize(catalog: any, meta: any, options: { preserveSavedSelection?: boolean; resumePending?: boolean; ownerId?: string | null } = {}) {
      const ctx = sessionFor(this)
      const agents = displayAgents(meta)
      const ownerId = String(options.ownerId || activeOwnerId() || "default")
      // 同账号重挂或导入后仍按角色回读。待写角色沿用原基线，其余角色与最新版本一起读取。
      const resume = options.resumePending && pendingBuildAction(this.saveState, ownerId) === "resume"
      if (!resume) ctx.begin(ownerId)
      const savedAgentId = savedCurrentAgentId(ownerId)
      const defaultAgentId = configuredDefaultAgentId(meta, catalog, agents)
      const shouldApplyFeaturedDefault = Boolean(
        !options.preserveSavedSelection
        && defaultAgentId
        && appliedDefaultAgentIdForOwner(ownerId) !== defaultAgentId,
      )
      const initialAgentId = resume ? this.agentId
        : shouldApplyFeaturedDefault ? defaultAgentId : savedAgentId || defaultAgentId || agents[0]?.id
      const agent = agents.find((item: any) => item.id === initialAgentId)
        ?? (defaultAgentId ? agents.find((item: any) => item.id === defaultAgentId) : null)
        ?? agents[0]
      if (!agent) {
        this.agentId = ""
        this.wEngineId = ""
        this.result = null
        this.outOfCombat = null
        return
      }
      activateAgent(this, agent.id, meta, undefined, catalog)
    },
    applyAgentConfig(agentId: string, meta: any, config: any = {}) {
      activateAgent(this, agentId, meta, config)
    },
    wEnginesForAgent(meta: any) {
      const agent = displayAgents(meta).find((item: any) => item.id === this.agentId)
      return sortWEnginesForAgent(displayWEngines(meta), agent)
    },
    selectAgent(agentId: string, meta: any) {
      activateAgent(this, agentId, meta)
      void this.persist("selectAgent").catch(() => undefined)
    },
    setCinemaLevel(level: number, meta: any = null) {
      const nextLevel = Math.max(0, Math.min(6, Math.trunc(numeric(level, 0))))
      const previousLevel = this.cinemaLevel
      const agent = meta?.agents?.find((item: any) => item.id === this.agentId)
      const adoptAuthoredLevels = shouldAdoptAuthoredSkillLevels(
        this.skillLevels,
        agent,
        previousLevel,
        this.potentialLevel,
      )
      this.cinemaLevel = nextLevel
      if (this.damageConfig?.mode === "adminDefault") {
        const nextAuthoredLevels = authoredSkillLevels(agent, this.cinemaLevel, this.potentialLevel)
        const sourceConfig = adoptAuthoredLevels && Object.keys(nextAuthoredLevels).length
          ? { ...this.damageConfig, skillLevelsByCategory: nextAuthoredLevels }
          : this.damageConfig
        this.damageConfig = normalizeDamageConfig(sourceConfig, agent, this.cinemaLevel, this.potentialLevel)
        if (adoptAuthoredLevels) {
          this.skillLevels = {
            ...this.skillLevels,
            ...this.damageConfig.skillLevelsByCategory,
          }
        }
      } else if (isSingleSkillDamageMode(this.damageConfig?.mode)) {
        this.damageConfig = ensureSingleSkillEventsUnlocked(
          this.damageConfig,
          agent,
          meta,
          this.cinemaLevel,
          this.skillLevels,
        )
      } else if (Array.isArray(this.damageConfig?.events) && this.damageConfig.events.some((event: any) => isReleaseSettlement(event))) {
        this.damageConfig = normalizeDamageConfig(this.damageConfig, agent, this.cinemaLevel, this.potentialLevel)
      }
      autoSave(this)
    },
    setPotentialLevel(level: number, meta: any = null) {
      const agent = meta?.agents?.find((item: any) => item.id === this.agentId)
      this.potentialLevel = normalizePotentialLevel(agent, level, 0)
      if (this.damageConfig?.mode === "adminDefault") {
        this.damageConfig = normalizeDamageConfig(this.damageConfig, agent, this.cinemaLevel, this.potentialLevel)
      }
      autoSave(this)
    },
    selectWEngine(id: string, meta: any) {
      const wEngine = displayWEngines(meta).find((item: any) => item.id === id)
      if (!wEngine) {
        return
      }
      this.wEngineId = id
      this.wEngineModificationLevel = clampWEngineModificationLevel(this.wEngineModificationLevel, wEngine)
      autoSave(this)
    },
    updateSkillLevel(categoryId: string, level: number) {
      this.updateSkillLevels({ [categoryId]: level })
    },
    /** 一次设置多个技能类别的等级，只持久化一次 */
    updateSkillLevels(levels: Record<string, number>) {
      if (!Object.keys(levels).length) return
      this.skillLevels = {
        ...this.skillLevels,
        ...levels,
      }
      this.damageConfig = {
        ...this.damageConfig,
        skillLevelsByCategory: {
          ...(this.damageConfig.skillLevelsByCategory ?? {}),
          ...levels,
        },
      }
      autoSave(this)
    },
    setDamageConfig(config: any, agent: any = null) {
      const hasTargetConfig = Object.prototype.hasOwnProperty.call(config ?? {}, "target")
        || Object.prototype.hasOwnProperty.call(config ?? {}, "targetConfig")
      if (hasTargetConfig) {
        this.targetConfig = normalizeTargetConfig(config.target ?? config.targetConfig)
      }
      this.damageConfig = normalizeDamageConfig(config, agent, this.cinemaLevel, this.potentialLevel)
      if (this.damageConfig.mode === "adminDefault"
        && Object.keys(this.damageConfig.skillLevelsByCategory ?? {}).length > 0) {
        this.skillLevels = {
          ...this.skillLevels,
          ...this.damageConfig.skillLevelsByCategory,
        }
      }
      autoSave(this)
    },
    setTargetConfig(target: any) {
      this.targetConfig = normalizeTargetConfig(target)
      autoSave(this)
    },
    activeBossBuff(meta: CatalogMeta | null) {
      return activeBossBuff(this.selectedBuffIds, meta)
    },
    effectiveTargetConfig(meta: CatalogMeta | null) {
      return effectiveTargetConfig(this, meta)
    },
    exitBossTargetToCustom(meta: any, nextCustomTarget?: any) {
      const boss = this.activeBossBuff(meta)
      const seed = nextCustomTarget ?? (boss?.target ? resolveBossTargetConfig(boss, this.targetConfig) : this.targetConfig)
      this.targetConfig = detachedTargetConfig(seed)
      if (boss) {
        this.selectedBuffIds = this.selectedBuffIds.filter(id => id !== boss.id)
        if (this.runtimeInputs && Object.prototype.hasOwnProperty.call(this.runtimeInputs, boss.id)) {
          const nextRuntime = { ...this.runtimeInputs }
          delete nextRuntime[boss.id]
          this.runtimeInputs = nextRuntime
        }
      }
      autoSave(this)
    },
    async applyCalculationAndTargetConfig(
      payload: { damageConfig: any; targetConfig?: any; detachBoss?: boolean },
      agent: any = null,
      meta: any = null,
    ): Promise<void> {
      const nextDamageConfig = normalizeDamageConfig(
        payload?.damageConfig,
        agent,
        this.cinemaLevel,
        this.potentialLevel,
      )
      const nextSkillLevels = nextDamageConfig.mode === "adminDefault"
        && Object.keys(nextDamageConfig.skillLevelsByCategory ?? {}).length > 0
        ? {
            ...this.skillLevels,
            ...nextDamageConfig.skillLevelsByCategory,
          }
        : clone(this.skillLevels)
      const boss = meta ? this.activeBossBuff(meta) : null
      let nextTargetConfig = clone(this.targetConfig)
      let nextSelectedBuffIds = clone(this.selectedBuffIds) as string[]
      let nextAddedBuffs = clone(this.addedBuffs)
      let nextRuntimeInputs = clone(this.runtimeInputs) as Record<string, any>
      let nextManuallyUncheckedDefaultBuffIds = clone(this.manuallyUncheckedDefaultBuffIds) as string[]

      if (payload?.detachBoss) {
        const seed = payload.targetConfig
          ?? (boss?.target ? resolveBossTargetConfig(boss, this.targetConfig) : this.targetConfig)
        nextTargetConfig = detachedTargetConfig(seed)
        if (boss) {
          const bossId = String(boss.id)
          nextSelectedBuffIds = nextSelectedBuffIds.filter(id => id !== bossId)
          nextAddedBuffs = nextAddedBuffs.filter((item: any) => String(item?.id ?? "") !== bossId)
          nextManuallyUncheckedDefaultBuffIds = nextManuallyUncheckedDefaultBuffIds.filter(id => id !== bossId)
          if (nextRuntimeInputs && Object.prototype.hasOwnProperty.call(nextRuntimeInputs, bossId)) {
            delete nextRuntimeInputs[bossId]
          }
        }
      } else if (payload?.targetConfig) {
        if (boss?.target && typeof boss.target === "object") {
          nextTargetConfig = normalizeTargetConfig({
            ...this.targetConfig,
            stunMultiplierPercent: payload.targetConfig.stunMultiplierPercent ?? this.targetConfig.stunMultiplierPercent,
          })
        } else {
          nextTargetConfig = normalizeTargetConfig(payload.targetConfig)
        }
      }

      const patch: Record<string, any> = {
        damageConfig: nextDamageConfig,
        skillLevels: nextSkillLevels,
        targetConfig: nextTargetConfig,
        ...(payload?.detachBoss ? {
          selectedBuffIds: nextSelectedBuffIds,
          addedBuffs: nextAddedBuffs,
          runtimeInputs: nextRuntimeInputs,
          manuallyUncheckedDefaultBuffIds: nextManuallyUncheckedDefaultBuffIds,
        } : {}),
      }
      if (this.agentId) {
        const session = sessionFor(this)
        const snapshot = { ...buildPersistSnapshotFor(this), ...patch }
        if (!await session.commitDraft(snapshot)) return
      }
      this.$patch(state => { Object.assign(state, patch) })
    },
    setRuntimeInputs(runtimeInputs: Record<string, any>) {
      this.runtimeInputs = runtimeInputs && typeof runtimeInputs === "object" ? runtimeInputs : {}
      autoSave(this)
    },
    upsertDamageEvent(event: any) {
      const next = normalizeDamageEvent(event)
      if (!next) return
      const events = [...(this.damageConfig.events ?? [])]
      const index = events.findIndex((item: any) => item.id === next.id)
      if (index >= 0) {
        events[index] = next
      } else {
        events.push(next)
      }
      this.setDamageConfig({
        ...this.damageConfig,
        selectedEventId: next.id,
        events,
      })
    },
    removeDamageEvent(id: string) {
      const events = (this.damageConfig.events ?? []).filter((event: any) => event.id !== id)
      const fallbackKind = this.damageConfig?.mode === "sharp"
        ? "sharp"
        : this.damageConfig?.mode === "sheer" ? "sheer" : "direct"
      this.setDamageConfig({
        ...this.damageConfig,
        selectedEventId: events[0]?.id,
        events: events.length ? events : [defaultEvent(fallbackKind, `${fallbackKind}-1`)],
      })
    },
    buffSaveFingerprint(): string {
      return JSON.stringify(buildPersistSnapshotFor(this))
    },
    async saveBuffState(payload: any, meta: any, options: BuildPersistOptions) {
      const patch = buffDraftPatch(this, payload, meta)
      const snapshot = { ...buildPersistSnapshotFor(this), ...patch }
      const session = sessionFor(this)
      if (await session.commitDraft(snapshot, options)) {
        // Replace nested Buff documents: a deep merge would retain overrides
        // and runtime fields that an explicit resync has just removed.
        this.$patch(state => { Object.assign(state, patch) })
      }
    },
    needsLegacyTeammateReset(meta: any): boolean {
      if (!this.agentId || this.buffPickerState) return false
      const candidates = teammateBuffCandidates(meta)
      return selectedTeammateOwnerIds(candidates, this.activeBuffIds(meta)).size >= 3
    },
    async prepareBuffPicker(meta: any): Promise<boolean> {
      if (!this.needsLegacyTeammateReset(meta)) return false
      const self = currentAgentBuffCandidates(
        meta, this.agentId, this.cinemaLevel, String(this.coreSkillLevel), this.potentialLevel,
      )
      const catalogBuffs = meta?.displayCombatBuffs ?? meta?.combatBuffs ?? []
      const activeIds = this.activeBuffIds(meta)
      const defaultIds = new Set(this.defaultBuffIds(meta))
      const preservedIds = new Set([
        ...withCatalogSelfBuffs(self, catalogBuffs).map(buff => String(buff.id)),
        ...equippedWEngineBuffs(meta, this.wEngineId, this.wEngineModificationLevel).map(item => item.id),
        ...defaultIds,
      ])
      const snapshot = buildPersistSnapshotFor(this)
      const uncheckedDefaults = new Set(snapshot.manuallyUncheckedDefaultBuffIds)
      // A legacy added-only reference may activate the equipped engine's team
      // effect. Keep that selection before removing all added references.
      snapshot.selectedBuffIds = [...new Set([
        ...snapshot.selectedBuffIds.filter(id => preservedIds.has(id)),
        ...activeIds.filter(id => preservedIds.has(id) && (!defaultIds.has(id) || uncheckedDefaults.has(id))),
      ])]
      snapshot.runtimeInputs = Object.fromEntries(Object.entries({
        ...addedBuffRuntimeInputs(snapshot.addedBuffs),
        ...snapshot.runtimeInputs,
      })
        .filter(([id]) => preservedIds.has(id)))
      snapshot.addedBuffs = []
      snapshot.buffPickerState = { teammateSlots: [null, null] }

      // Persist the reset before changing the visible build. Failed saves leave
      // the previous selection intact so opening the picker can be retried.
      const session = sessionFor(this)
      if (!await session.commitDraft(snapshot)) return false
      this.$patch(state => {
        state.selectedBuffIds = snapshot.selectedBuffIds
        state.addedBuffs = snapshot.addedBuffs
        state.runtimeInputs = snapshot.runtimeInputs
        state.manuallyUncheckedDefaultBuffIds = snapshot.manuallyUncheckedDefaultBuffIds
        state.buffPickerState = snapshot.buffPickerState
      })
      return true
    },
    defaultBuffIds(meta: CatalogMeta | null) {
      return defaultBuffIds(this, meta)
    },
    activeBuffIds(meta: CatalogMeta | null, catalog: Catalog | null = null, driveDiscs: EquippedDisc[] = []) {
      return activeBuffIds(this, meta, catalog, driveDiscs)
    },
    teammateCinemaLevels(meta: CatalogMeta | null, activeIds?: string[]) {
      return resolveTeammates(this, meta, activeIds ?? this.activeBuffIds(meta)).teammateCinemaLevels
    },
    fieldTeammateIds(meta: CatalogMeta | null, activeIds?: string[]) {
      return resolveTeammates(this, meta, activeIds ?? this.selectedBuffIds).teammateIds
    },
    previewManualDiscs() {
      this.discMode = "manual"
      this.selectedOptimizedRank = 0
      sessionFor(this).setManualPreview(buildPersistSnapshotFor(this))
    },
    setDiscMode(mode: DiscMode) {
      sessionFor(this).setManualPreview()
      this.discMode = normalizeDiscMode(mode)
      autoSave(this)
    },
    setManualDriveDisc(slot: number | string, id: string) {
      sessionFor(this).setManualPreview()
      const key = String(Number(slot))
      const next = { ...this.manualDriveDiscIdsBySlot }
      if (id) {
        next[key] = id
      } else {
        delete next[key]
      }
      this.manualDriveDiscIdsBySlot = next
      this.discMode = "manual"
      autoSave(this)
    },
    selectLoadout(id: string) {
      this.selectedLoadoutId = id
      this.discMode = id ? "loadout" : this.discMode
      autoSave(this)
    },
    selectOptimizedRank(rank: number) {
      this.selectedOptimizedRank = rank
      this.discMode = "optimized"
      autoSave(this)
    },
    buildInput(catalog: Catalog, meta: CatalogMeta, driveDiscs: EquippedDisc[], options: { runtimeInputs?: RuntimeInputs } = {}): CalculationInput {
      return buildCalculationInput(this, catalog, meta, driveDiscs, options.runtimeInputs)
    },
    calculate(catalog: Catalog, input: CalculationInput) {
      const panels = evaluateBuild(catalog, input, this.lastAnomalySourceSnapshot)
      this.outOfCombat = panels.outOfCombat
      this.result = panels.result
      this.lastAnomalySourceSnapshot = panels.lastAnomalySourceSnapshot
      this.error = ""
    },
    suspendPersistence() {
      return sessionFor(this).suspend()
    },
    discardForExternalReload() {
      return sessionFor(this).discardForExternalReload()
    },
    persist(reason?: "selectAgent") {
      if (!this.agentId) return Promise.resolve()
      const session = sessionFor(this)
      if (session.paused || isLocalAccountSwitchPendingReinit(session)) return Promise.resolve()
      return session.saveSelection(buildPersistSnapshotFor(this), reason === "selectAgent")
    },
  },
})
