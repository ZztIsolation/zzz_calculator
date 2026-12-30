import { computed, onScopeDispose, ref, type Ref } from "vue"
import { createAnomalySourceSnapshot } from "@core/anomalyRelease.js"
import { withDriveDiscImportOwnerLock } from "@runtime/drive-disc-import-lock"
import { readCurrentInventoryUnlocked, checkPersistedOwnerExistsUnlocked } from "@runtime/local-store.js"
import { readBuildSelectionDocument, readLegacySelectionDocument, WEBAPP_BUILD_STORAGE_KEY } from "@runtime/build-storage"
import { buildPersistenceDocuments } from "@runtime/buildPersistence"
import { teammateSourcesFromStore } from "@runtime/enka-teammate-sources"
import { HOME_SELECTION_STORAGE_KEY, accountSelectionNeedsRepair, isAccountSwitchInFlight, readExplicitCurrentAccountId } from "@runtime/selection-storage.js"
import { broadcastAppDataSync, sharedExternalSyncConflict } from "@runtime/cross-tab-sync"
import { readWorkbenchMode, reloadWorkbenchModeFromStorage, useWorkbenchMode, WORKBENCH_MODE_STORAGE_KEY } from "@runtime/workbench-mode"
import { CUSTOM_PANELS_STORAGE_KEY, captureCustomPanelContextEpoch, isCustomPanelContextEpochCurrent, readCustomPanelEffectiveEpoch,
  normalizeCustomAgentRecord, readCustomPanelsDocument, readCustomPanelSessionDraft } from "@runtime/custom-panel-storage"
import { useAccountStore } from "@/stores/account"
import { useInventoryStore } from "@/stores/inventory"
import { activeBuffIdsForBuild, activeDriveDisc4pcRuntimeInputs, assembleBuildInput, buffSelectionPatch, previewBuildConfiguration, useBuildStore, type BuildConfiguration } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { evaluateCustomPanelRecord, loadCustomPanelCore, useCustomPanelStore } from "@/stores/custom-panel"
import { readOptimizerSettingsForAgent, useOptimizerStore } from "@/stores/optimizer"
import { evaluateScenario, hasScenarioAdjustments, type ScenarioSnapshot } from "@/stores/scenario"
import { configFingerprint, stableAnomalySnapshot } from "@/utils/anomalySnapshot"
import { cloneWorkerPayload } from "@/utils/optimizerPayload"
import { scenarioCompatibility, scenarioDiscValue } from "@/utils/scenarioCompatibility"
import { sameTeammateValue, syncEnkaTeammates } from "@/utils/enkaTeammates"

type Ready = Extract<ScenarioSnapshot, { status: "ready" }>
type Documents = Map<string, string | null>
const keys = [WEBAPP_BUILD_STORAGE_KEY, HOME_SELECTION_STORAGE_KEY, CUSTOM_PANELS_STORAGE_KEY, WORKBENCH_MODE_STORAGE_KEY]
const conflict = "配置或账号已变化，请核对后重新对比。"

function documents(): Documents {
  return new Map(keys.map(key => [key, localStorage.getItem(key)]))
}

function checkDocuments(expected: Documents) {
  for (const [key, raw] of expected) if (localStorage.getItem(key) !== raw) throw new Error(conflict)
}

function put(key: string, value: string | null) {
  if (value === null) localStorage.removeItem(key)
  else localStorage.setItem(key, value)
}

// 在同一把库存锁内同步提交。保存失败时只逆序撤回本次已经写入且尚未被替换的键。
export function commitScenarioDocuments(before: Documents, after: Documents) {
  checkDocuments(before)
  const written: string[] = []
  try {
    for (const [key, raw] of after) {
      if (raw === before.get(key)) continue
      put(key, raw)
      written.push(key)
    }
  } catch (error) {
    const failures = []
    for (const key of written.reverse()) {
      try {
        if (localStorage.getItem(key) !== after.get(key)) throw new Error(conflict)
        put(key, before.get(key) ?? null)
      } catch (failure) { failures.push(failure) }
    }
    if (failures.length) throw new AggregateError([error, ...failures], "写入和回退均未完成，请刷新后核对配置。")
    throw new Error("未能保存，原配置已保留。请检查浏览器存储空间。")
  }
}

function checkDiscValues(slots: any[], discs: Map<string, any>, ownerId: string) {
  for (const disc of slots) {
    if (!disc) continue
    const live = discs.get(String(disc.id))
    if (!live || (live.ownerId ?? "default") !== ownerId ||
      JSON.stringify(scenarioDiscValue(live)) !== JSON.stringify(scenarioDiscValue(disc))) {
      throw new Error("驱动盘已删除或数值发生变化，请重新选盘。")
    }
  }
}

function checkDiscs(snapshot: Ready, build: BuildConfiguration, store: any, discs: Map<string, any>) {
  const { source, ownerId } = snapshot.draft
  if (source.kind !== "driveDisc") return
  checkDiscValues(source.slots, discs, ownerId)
  if (build.discMode === "loadout" && build.selectedLoadoutId) {
    const loadout = store.driveDiscLoadouts.find((item: any) => item.id === build.selectedLoadoutId && item.agentId === build.agentId)
    const slots = loadout?.driveDiscIdsBySlot ?? loadout?.idsBySlot
    // 与工作台保持一致，已失效的预设或盘号按空位处理。
    if (source.slots.some((disc, i) => {
      const id = slots?.[i + 1]
      const live = id != null ? discs.get(String(id)) : null
      return String(disc?.id ?? "") !== String(live?.id ?? "")
    })) {
      throw new Error("套装预设已更新，请重新对比。")
    }
  }
}

function editableState(a: Ready, b: Ready, equipped: any[]): BuildConfiguration {
  const state = cloneWorkerPayload(a.draft.build)
  const next = b.draft.build
  // 盘来源与未展示的手选盘只认当前工作台。历史预设和排名不能在本次会话中复活。
  const fields = [
    "agentLevel", "coreSkillLevel", "cinemaLevel", "potentialLevel", "skillLevels",
    "wEngineId", "wEngineLevel", "wEngineModificationLevel", "targetConfig", "damageConfig",
    "selectedBuffIds", "manuallyUncheckedDefaultBuffIds", "runtimeInputs", "addedBuffs", "buffPickerState",
    "janeFrenzySplitVersion", "zhaoAdditionalSplitVersion",
  ] as const satisfies readonly (keyof BuildConfiguration)[]
  Object.assign(state, cloneWorkerPayload(Object.fromEntries(fields.map(key => [key, next[key]]))))
  const source = b.draft.source
  const original = a.draft.source.kind === "driveDisc" ? a.draft.source.slots
    : Array.from({ length: 6 }, (_, i) => equipped.find(d => Number(d.partition) === i + 1) ?? null)
  if (source.kind === "driveDisc" && (JSON.stringify(original.map(scenarioDiscValue)) !== JSON.stringify(source.slots.map(scenarioDiscValue))
    || (state.discMode === "optimized" && source.slots.some(disc => !disc)))) {
    state.discMode = "manual"
    state.manualDriveDiscIdsBySlot = Object.fromEntries(source.slots.flatMap((disc, i) => disc ? [[i + 1, String(disc.id)]] : []))
  }
  return state
}

function sameResult(actual: Ready["result"] | null, expected: Ready) {
  return !!actual && actual.damage.totalFinalDamage === expected.result.damage.totalFinalDamage
    && actual.damage.events.length === expected.result.damage.events.length
    && actual.damage.events.every((event, i) => event.id === expected.result.damage.events[i].id
      && event.finalDamage === expected.result.damage.events[i].finalDamage)
    && JSON.stringify(actual.outOfCombat.panel) === JSON.stringify(expected.result.outOfCombat.panel)
}

export function useScenarioCommit(
  base: Ref<ScenarioSnapshot | undefined>, candidate: Ref<ScenarioSnapshot | undefined>,
  props: { initial: Ready["draft"]; inventoryReady: boolean; equipped: any[]; publish: (update: () => void) => Promise<void> },
) {
  const build = useBuildStore(), catalog = useCatalogStore(), panel = useCustomPanelStore()
  const account = useAccountStore(), optimizer = useOptimizerStore()
  const inventory = useInventoryStore()
  const { mode } = useWorkbenchMode()
  const { ownerId, build: { agentId } } = props.initial
  const current = { ownerId, agentId, catalogFingerprint: catalog.optimizerFingerprint }
  const busy = ref(false), applied = ref(false), error = ref(""), pendingRead = ref(false)
  let closed = false
  onScopeDispose(() => { closed = true })
  let memory = build.buffSaveFingerprint()
  let original: Documents | undefined
  let epoch: ReturnType<typeof captureCustomPanelContextEpoch>
  try {
    epoch = captureCustomPanelContextEpoch(ownerId)
    original = documents()
  } catch { error.value = "本地存储不可用，仅可试算。" }
  let expected = original
  let receipt: { target: Ready; state: BuildConfiguration; restore: boolean } | null = null
  let appliedState: BuildConfiguration | undefined
  let committed: Ready | undefined
  // 手填面板、预设与优化排名都可能保留一套未展示的手选盘。恢复前也要核对它们。
  function captureManual() {
    const ids = new Set(Object.values(props.initial.build.manualDriveDiscIdsBySlot).map(String))
    const originals = new Map<string, any>()
    for (const disc of [...props.equipped, ...inventory.driveDiscs]) {
      if (ids.has(String(disc.id))) originals.set(String(disc.id), cloneWorkerPayload(scenarioDiscValue(disc)))
    }
    return originals
  }
  let manual = props.inventoryReady ? captureManual() : undefined

  const canApply = computed(() => {
    const a = base.value, b = candidate.value
    if (!original || busy.value || applied.value || pendingRead.value || !a || !b || hasScenarioAdjustments(b.draft) || optimizer.isBusy) return false
    const result = scenarioCompatibility(a, b, current)
    return result.allowDelta && result.changes.length > 0
  })

  function context() {
    if (closed || account.currentOwnerId !== ownerId || build.agentId !== agentId || build.loadedOwnerId !== ownerId
      || accountSelectionNeedsRepair() || isAccountSwitchInFlight() || (readExplicitCurrentAccountId() ?? "default") !== ownerId
      || current.catalogFingerprint !== catalog.optimizerFingerprint || optimizer.isBusy || sharedExternalSyncConflict.value
      || !isCustomPanelContextEpochCurrent(ownerId, epoch) || readCustomPanelEffectiveEpoch(ownerId) !== epoch.storageEpoch) throw new Error(conflict)
  }

  function validate(from: Ready) {
    context()
    build.assertScenarioBaseline(ownerId, agentId)
    if (!expected || memory !== build.buffSaveFingerprint() || mode.value !== from.draft.source.kind || readWorkbenchMode() !== mode.value) throw new Error(conflict)
    checkDocuments(expected)
    if (readCustomPanelSessionDraft(ownerId, agentId)) throw new Error("请先处理尚未保存的自定义面板。")
    if (from.draft.source.kind === "customPanel") {
      panel.assertScenarioBaseline()
      if (panel.agentId !== agentId || panel.ownerId !== ownerId) throw new Error(conflict)
    } else if (JSON.stringify(props.equipped.map(d => scenarioDiscValue(d)!).sort((a,b) => a.partition - b.partition))
      !== JSON.stringify(from.draft.source.slots.filter(Boolean).map(scenarioDiscValue))) {
      throw new Error("当前配装已变动，请重新对比。")
    }
    if (!sameResult(mode.value === "customPanel" ? panel.result : build.result, from)) throw new Error(conflict)
  }

  async function validateInventory(a: Ready, b: Ready, state: BuildConfiguration) {
    const usesDiscs = a.draft.source.kind === "driveDisc" || b.draft.source.kind === "driveDisc"
    const imported = [a, b].filter(side => side.draft.build.buffPickerState?.enka)
    if (!usesDiscs && !imported.length) {
      if (!await checkPersistedOwnerExistsUnlocked(ownerId, { requireCurrent: true })) throw new Error(conflict)
      return
    }
    if (usesDiscs && !props.inventoryReady) throw new Error("请先加载当前账号的驱动盘。")
    manual ??= captureManual()
    const live = await readCurrentInventoryUnlocked({ purpose: "核对对比配装" })
    if (live.currentOwnerId !== ownerId) throw new Error(conflict)
    // 按工作台刷新规则复算自动带入的队友效果。保留手动覆盖，拦截已失效的四件套等变化。
    if (imported.length) {
      const sources = teammateSourcesFromStore(live)
      for (const side of imported) {
        const config = side.draft.build
        const input = { selectedBuffIds: activeBuffIdsForBuild(config, catalog.meta), addedBuffs: config.addedBuffs,
          runtimeInputs: config.runtimeInputs, buffPickerState: config.buffPickerState }
        const { payload } = syncEnkaTeammates(input, sources, catalog.meta, agentId, { kind: "refresh" }, config.wEngineId)
        if (sameTeammateValue(input, payload)) continue
        const updated = { ...config, ...buffSelectionPatch(config, payload, catalog.meta) }
        const refreshed = await evaluateScenario({ ...side.draft, build: updated }, catalog)
        if (refreshed.status !== "ready" || refreshed.inputFingerprint !== side.inputFingerprint) {
          throw new Error("导入队友的配置已变化，请刷新后重新对比。")
        }
      }
    }
    if (!usesDiscs) return
    const discs = new Map<string, any>(live.driveDiscs.map((item: any) => [String(item.id), item]))
    checkDiscs(a, a.draft.build, live, discs)
    checkDiscs(b, state, live, discs)
    for (const id of Object.values(a.draft.build.manualDriveDiscIdsBySlot)) {
      if (!id) continue
      const originalDisc = manual.get(String(id))
      if (originalDisc) checkDiscValues([originalDisc], discs, ownerId)
      else if (discs.has(String(id))) throw new Error("原手选盘已变化，请核对后重新对比。")
    }
  }

  async function prepare(a: Ready, b: Ready, restore: boolean, edited: BuildConfiguration) {
    const target = restore ? a : b
    const state = restore ? cloneWorkerPayload(a.draft.build) : edited
    const source = target.draft.source
    const next = new Map(original!)
    // 开窗前已丢失的隐藏手选盘不影响换盘，也不能随恢复点重新写回。
    if (manual && (a.draft.source.kind === "driveDisc" || b.draft.source.kind === "driveDisc")) {
      for (const [slot, id] of Object.entries(a.draft.build.manualDriveDiscIdsBySlot)) {
        if (!id || manual.has(String(id))) continue
        if (state.manualDriveDiscIdsBySlot[slot] === id) delete state.manualDriveDiscIdsBySlot[slot]
        if (!restore) continue
        for (const key of [WEBAPP_BUILD_STORAGE_KEY, HOME_SELECTION_STORAGE_KEY]) {
          const raw = next.get(key)
          if (!raw) continue
          const doc = JSON.parse(raw)
          const owner = doc.byOwner?.[ownerId] ?? (ownerId === "default" ? doc : undefined)
          const ids = owner?.byAgent?.[agentId]?.manualDriveDiscIdsBySlot
          if (ids?.[slot] === id) {
            delete ids[slot]
            next.set(key, JSON.stringify(doc))
          }
        }
      }
    }
    if (source.kind === "driveDisc") {
      const agent = catalog.agents.find((item: any) => item.id === agentId)
      const settings = readOptimizerSettingsForAgent(agent, catalog.catalog)
      const runtime = activeDriveDisc4pcRuntimeInputs(catalog.catalog, source.slots.filter(Boolean), settings)
      const live = await evaluateScenario({ ownerId, build: state, source: { ...source, runtimeInputs: runtime } }, catalog)
      if (live.status !== "ready" || live.inputFingerprint !== target.inputFingerprint || !sameResult(live.result, target)) {
        if (live.status === "ready" && JSON.stringify(live.conditions.equipment.effects) !== JSON.stringify(target.conditions.equipment.effects)) {
          throw new Error("方案与工作台的四件套触发设置不同，请先在工作台调整四件套设置再应用。")
        }
        throw new Error("四件套触发条件或配装已变化，请重新对比。")
      }
      if (!restore) {
        const snapshot = createAnomalySourceSnapshot({
          agentId, agentLevel: state.agentLevel, sourceConfigHash: configFingerprint(live.input),
          outOfCombatPanel: live.result.outOfCombat.panel, inCombatPanel: live.result.inCombat.panel,
          buffTotals: (live.result.inCombat as any).buffTotals,
        })
        state.lastAnomalySourceSnapshot = stableAnomalySnapshot(state.lastAnomalySourceSnapshot, snapshot).snapshot
      }
    } else if (!restore) {
      const core = await loadCustomPanelCore()
      const doc = readCustomPanelsDocument()
      const owner = doc.byOwner[ownerId] ??= { byAgent: {} }
      const record = normalizeCustomAgentRecord(source.record)
      if (!record) throw new Error("请检查自定义面板。")
      const shared = assembleBuildInput(state, catalog.catalog, catalog.meta, [])
      const evaluated = evaluateCustomPanelRecord(core, catalog.catalog, shared, ownerId, agentId, record, record.lastAnomalySourceSnapshot)
      if (!sameResult(evaluated.result, b)) throw new Error("当前面板与试算不一致，请重新对比。")
      owner.byAgent[agentId] = { ...record, lastAnomalySourceSnapshot: evaluated.nextSnapshot, updatedAt: new Date().toISOString() }
      next.set(CUSTOM_PANELS_STORAGE_KEY, JSON.stringify(doc))
    }
    if (!restore) {
      const docs = buildPersistenceDocuments({ ...state, ownerId } as Parameters<typeof buildPersistenceDocuments>[0],
        readBuildSelectionDocument(), readLegacySelectionDocument(), readExplicitCurrentAccountId(), agentId)
      const raw = JSON.stringify(docs.nextBuildSelection)
      const preview = previewBuildConfiguration(agentId, catalog.meta, JSON.parse(raw).byOwner[ownerId].byAgent[agentId])
      const read = await evaluateScenario({ ownerId, build: preview, source }, catalog)
      if (read.status !== "ready" || read.inputFingerprint !== target.inputFingerprint || !sameResult(read.result, target)) {
        throw new Error("重新载入的配置与试算不一致，请核对装备、练度和战斗条件。")
      }
      next.set(WEBAPP_BUILD_STORAGE_KEY, raw)
      next.set(HOME_SELECTION_STORAGE_KEY, JSON.stringify(docs.nextLegacySelection))
      if (source.kind !== a.draft.source.kind) next.set(WORKBENCH_MODE_STORAGE_KEY, source.kind)
    }
    return { next, target, state, restore }
  }

  async function readBack() {
    if (!receipt || !expected) return
    const { target, state, restore } = receipt
    const custom = target.draft.source.kind === "customPanel"
    context()
    checkDocuments(expected)
    if (readCustomPanelSessionDraft(ownerId, agentId)) throw new Error(conflict)
    const settings = !custom && readOptimizerSettingsForAgent(catalog.agents.find((item: any) => item.id === agentId), catalog.catalog)
    await props.publish(() => {
      context()
      if (panel.ready) panel.cancelPendingWork()
      build.$patch(store => Object.assign(store, cloneWorkerPayload(state)))
      build.refreshMountedBaselines(ownerId)
      if (settings) {
        optimizer.activeAgentId = agentId
        optimizer.applySettings(settings)
      }
      reloadWorkbenchModeFromStorage()
    })
    context()
    if (custom) {
      await panel.loadForContext(ownerId, agentId, catalog.catalog, build.buildInput(catalog.catalog, catalog.meta, []), { forceReload: true })
      // 首次进入手填模式时，面板加载器会在持锁期间初始化存储代次。
      if (!epoch.storageEpoch) epoch.storageEpoch = readCustomPanelEffectiveEpoch(ownerId)
    } else {
      const runtimeInputs = activeDriveDisc4pcRuntimeInputs(catalog.catalog, props.equipped, optimizer.settings)
      build.calculate(catalog.catalog, catalog.meta, props.equipped, { runtimeInputs, persist: false })
    }
    context()
    checkDocuments(expected)
    if (mode.value !== target.draft.source.kind || !sameResult(custom ? panel.result : build.result, target)
      || (custom ? panel.error || panel.storageReadError : build.error)) throw new Error("工作台结果与试算不一致。")
    memory = build.buffSaveFingerprint()
    applied.value = !restore
    if (restore) { appliedState = undefined; committed = undefined }
    receipt = null
    pendingRead.value = false
  }

  async function commit(restore = false) {
    if (busy.value) return
    busy.value = true
    error.value = ""
    try {
      const a = base.value, b = committed ?? candidate.value
      if (!a || !b || a.status !== "ready" || b.status !== "ready" || !original || !expected
        || hasScenarioAdjustments(b.draft) || hasScenarioAdjustments(a.draft) || restore !== applied.value && !pendingRead.value) throw new Error(conflict)
      const result = scenarioCompatibility(a, b, current)
      if (!result.allowDelta || !result.changes.length) throw new Error(conflict)
      await build.waitForBuildWrites()
      await withDriveDiscImportOwnerLock(ownerId, async () => {
        const from = restore ? b : a
        context()
        if (!receipt) validate(from)
        const edited = appliedState ?? editableState(a, b, props.equipped)
        await validateInventory(a, b, edited)
        if (receipt) return readBack()
        const plan = await prepare(a, b, restore, edited)
        validate(from)
        if ((!restore && candidate.value !== b) || base.value !== a) throw new Error(conflict)
        const previous = expected!
        commitScenarioDocuments(previous, plan.next)
        committed = b
        appliedState = edited
        expected = plan.next
        receipt = plan
        pendingRead.value = true
        if (plan.next.get(CUSTOM_PANELS_STORAGE_KEY) !== previous.get(CUSTOM_PANELS_STORAGE_KEY)) {
          broadcastAppDataSync("custom-panel-changed", ownerId)
        }
        if (plan.next.get(WORKBENCH_MODE_STORAGE_KEY) !== previous.get(WORKBENCH_MODE_STORAGE_KEY)) {
          broadcastAppDataSync("workbench-mode-changed")
        }
        await readBack()
      })
    } catch (e) {
      error.value = pendingRead.value ? "配置已写入，回读未完成。请重试读取或刷新核对。"
        : e instanceof Error ? e.message : "保存失败，请重试。"
    } finally {
      busy.value = false
    }
  }

  return { busy, applied, pendingRead, error, commit, canApply }
}
