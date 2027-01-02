import { cachedRanking, storeRankings } from "@/test/optimizerResults"
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { createPinia, setActivePinia } from "pinia"
import { defineComponent, isReadonly, markRaw, ref } from "vue"
import { flushPromises, mount } from "@vue/test-utils"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { characterStore } from "../../../tests/fixtures/pr81-characters.js"
import { buildMeta, loadCalculatorContext } from "../../../backend/calculator.js"
import { readBuildSelectionDocument, readLegacySelectionDocument } from "@runtime/build-storage"
import { setCurrentAccountId } from "@runtime/selection-storage.js"
import { setWorkbenchMode } from "@runtime/workbench-mode"
import { useAccountStore } from "@/stores/account"
import { useBuildStore } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { useCustomPanelStore } from "@/stores/custom-panel"
import { useInventoryStore } from "@/stores/inventory"
import { useOptimizerStore } from "@/stores/optimizer"
import { createSetupPanel, createDiscsPanel, createOptimizerPanel } from "./workbenchPanels"
import { useBuildSummary } from "@/components/workbench/useBuildSummary"
import { useWorkbenchComparison } from "./useWorkbenchComparison"
import { useWorkbenchSession } from "./workbenchLifecycle"
import { isInventoryReadyForOwner } from "./workbenchContext"

describe("isInventoryReadyForOwner", () => {
  it("requires non-loading, error-free store matching the active owner", () => {
    expect(isInventoryReadyForOwner({ loading: false, error: "", store: { currentOwnerId: "a" } }, "a")).toBe(true)
    expect(isInventoryReadyForOwner({ loading: true, error: "", store: { currentOwnerId: "a" } }, "a")).toBe(false)
    expect(isInventoryReadyForOwner({ loading: false, error: "boom", store: { currentOwnerId: "a" } }, "a")).toBe(false)
    expect(isInventoryReadyForOwner({ loading: false, error: "", store: { currentOwnerId: "a" } }, "b")).toBe(false)
    expect(isInventoryReadyForOwner({ loading: false, error: "", store: null }, "a")).toBe(false)
    expect(isInventoryReadyForOwner({ loading: false, error: "", store: { currentOwnerId: "a" } }, "")).toBe(false)
  })
})

describe("workbench session", () => {
  let catalog: Awaited<ReturnType<typeof loadCalculatorContext>>
  let unmount: (() => void) | undefined

  beforeAll(async () => {
    catalog = markRaw(await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")))
  })
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })
  afterEach(() => {
    unmount?.()
    unmount = undefined
    vi.restoreAllMocks()
    setWorkbenchMode("driveDisc", { broadcast: false })
    localStorage.clear()
  })

  function setup() {
    const account = useAccountStore()
    account.summary = { currentOwnerId: "default" }
    const catalogStore = useCatalogStore()
    catalogStore.catalog = catalog
    const meta = buildMeta(catalog)
    const agent = { ...meta.agents.find(agent => agent.id === "hoshimi_miyabi"), defaultTeammates: [] }
    const other = { ...meta.agents.find(agent => agent.id === "evelyn_chevalier"), defaultTeammates: [] }
    catalogStore.meta = markRaw({ ...meta, defaultAgentId: agent.id, displayAgents: [agent, other] })
    const inventory = useInventoryStore()
    inventory.store = { currentOwnerId: "default", driveDiscs: [], driveDiscLoadouts: [] }
    const load = vi.spyOn(inventory, "load").mockResolvedValue("loaded")
    const build = useBuildStore()
    const persist = vi.spyOn(build, "persist")
    const calculate = vi.spyOn(build, "calculate")
    const optimizer = useOptimizerStore()
    const restore = vi.spyOn(optimizer, "restoreSavedResults")
    const initialize = vi.spyOn(optimizer, "initialize")
    const custom = vi.spyOn(useCustomPanelStore(), "loadForContext").mockResolvedValue(undefined)

    function open() {
      let session!: ReturnType<typeof useWorkbenchSession>
      const wrapper = mount(defineComponent({
        setup() {
          session = useWorkbenchSession(ref(false))
          return () => null
        },
      }))
      unmount = () => wrapper.unmount()
      return session
    }
    return { open, account, catalogStore, inventory, build, optimizer, load, persist, calculate, restore, initialize, custom }
  }

  it("calculates and saves the restored build once after both data sources succeed", async () => {
    const { open, build, initialize, restore, calculate, persist } = setup()
    const session = open()
    await flushPromises()
    expect(session.buffContextReady.value).toBe(true)
    expect(initialize).toHaveBeenCalledOnce()
    expect(restore).toHaveBeenCalledOnce()
    expect(calculate).toHaveBeenCalledOnce()
    expect(persist).toHaveBeenCalledOnce()
    expect(session.activeCalcResult.value?.damage.totalFinalDamage).toBeGreaterThan(0)
    const stored = readBuildSelectionDocument().byOwner.default
    expect(stored.currentAgentId).toBe(build.agentId)
    expect(stored.byAgent[build.agentId].lastAnomalySourceSnapshot).toEqual(build.lastAnomalySourceSnapshot)
  })

  it("shares live field values without passing stores or unrelated commands to the panels", async () => {
    const { open, build } = setup()
    const session = open()
    await flushPromises()
    const comparison = useWorkbenchComparison(session)
    const setupPanel = createSetupPanel(session, comparison)
    const optimizer = createOptimizerPanel(session, comparison)
    const discs = createDiscsPanel(session, comparison)
    for (const panel of [setupPanel, optimizer, discs]) {
      expect(panel).not.toHaveProperty("context")
      expect(panel.selection).not.toHaveProperty("$patch")
      expect(isReadonly(panel.selection)).toBe(true)
      for (const value of Object.values(panel)) expect(value).not.toHaveProperty("$patch")
    }
    expect(setupPanel).not.toHaveProperty("saveLoadout")
    expect(optimizer).not.toHaveProperty("setManualDriveDisc")
    expect(discs).not.toHaveProperty("applySettings")
    for (const shared of [
      setupPanel.selection.runtimeInputs, optimizer.optimizer.fourPieceSetIds,
      discs.selection.manualDriveDiscIdsBySlot, optimizer.priorityResolutionContext.value.runtimeInputs,
      discs.driveDiscs.value, optimizer.driveDiscs.value, discs.driveDiscAnalysisInput.value?.driveDiscs,
    ]) expect(isReadonly(shared)).toBe(true)
    setupPanel.agentLevel.value = 48
    expect(build.agentLevel).toBe(48)
    await setupPanel.selectAgent("evelyn_chevalier")
    for (const panel of [setupPanel, optimizer, discs]) expect(panel.selection.agentId).toBe("evelyn_chevalier")
  })

  it("protects catalog entries and the selected event through indirect panel reads", async () => {
    const { open, build } = setup()
    const session = open()
    await flushPromises()
    const comparison = useWorkbenchComparison(session)
    const setupPanel = createSetupPanel(session, comparison)
    const discs = createDiscsPanel(session, comparison)
    const optimizer = createOptimizerPanel(session, comparison)
    const { summary } = useBuildSummary(session)
    session.buffs.teammateSources.value = { ownerId: "default", uid: "", history: {}, configs: {}, loadouts: [], discs: [] }
    build.damageConfig.events = [{ id: "sample", settlementType: "luminescence", teammateAttack: 2800 } as any]
    for (const entry of [
      setupPanel.activeCalcResult.value?.damage, optimizer.activeOutOfCombat.value?.panel,
      setupPanel.anomalySourceSnapshotForAgent(build.agentId)?.panel, setupPanel.teammateSources.value?.discs,
      discs.accountScope.value, optimizer.buildScope.value,
      setupPanel.displayedLuminescenceEvent.value, summary.selectedDamageEvent.value,
      setupPanel.directory.meta!.agents[0], discs.directory.catalog!.agentsMap.get(build.agentId),
    ]) expect(isReadonly(entry), Object.keys(entry ?? {}).slice(0, 4).join(", ")).toBe(true)
  })

  function delayInventory(inventory: ReturnType<typeof useInventoryStore>, load: ReturnType<typeof setup>["load"]) {
    let finish!: () => void
    load.mockImplementationOnce(async () => {
      inventory.loading = true
      await new Promise<void>(resolve => { finish = resolve })
      inventory.loading = false
      return "loaded"
    })
    return () => finish()
  }

  it.each([
    { ranks: [1, 2], expected: 2, via: ["evelyn_chevalier"] },
    { ranks: [1, 2], expected: 2, via: ["evelyn_chevalier", "hoshimi_miyabi", "evelyn_chevalier"] },
    { ranks: [1], expected: 1, via: ["evelyn_chevalier"] },
    { ranks: [2], expected: 2, via: ["evelyn_chevalier"] },
  ])("restores the saved rank only after inventory validates $ranks via $via", async ({ ranks, expected, via }) => {
    const { open, load, inventory, catalogStore, build, optimizer } = setup()
    const other = "evelyn_chevalier"
    inventory.store = characterStore(2)
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2, currentOwnerId: "default", byOwner: { default: {
        currentAgentId: "hoshimi_miyabi", byAgent: { [other]: { discMode: "optimized", selectedOptimizedRank: 2 } },
      } },
    }))
    storeRankings({
      ["default::" + other]: cachedRanking(ranks.map(rank => ({
        rank, score: 300 - rank * 100,
        driveDiscs: inventory.store.driveDiscs.filter((disc: any) => disc.id.endsWith("-" + (rank - 1))),
      })), catalogStore.optimizerFingerprint),
    })
    const session = open()
    await flushPromises()
    const finish = delayInventory(inventory, load)
    const previous = session.optimization.runOptimization()
    for (const id of via) await session.selectAgent(id)
    await flushPromises()
    finish()
    await previous
    await flushPromises()
    expect(optimizer.resultSchemes.map(row => row.rank)).toEqual(ranks)
    expect(build.discMode).toBe("optimized")
    expect(build.selectedOptimizedRank).toBe(expected)
    expect(session.calculation.selectedDriveDiscs.value.map(disc => disc.id))
      .toEqual(optimizer.selectedResult(expected)?.driveDiscs.map(disc => disc.id))
    expect(readBuildSelectionDocument().byOwner.default.byAgent[other].selectedOptimizedRank).toBe(expected)
  })

  it("previews manual discs on a cache miss without invalidating import undo until an edit", async () => {
    const { open, build } = setup()
    const keys = ["zzz-calculator.webapp.build.v1", "zzz-calculator.homeSelection.v1"]
    const id = "hoshimi_miyabi"
    const saved = JSON.stringify({ version: 2, currentOwnerId: "default", byOwner: { default: {
      currentAgentId: id, byAgent: { [id]: { discMode: "optimized", selectedOptimizedRank: 3 } },
    } } })
    for (const key of keys) localStorage.setItem(key, saved)
    const session = open()
    await flushPromises()
    expect(session.optimization.optimizerNeedsRerun.value).toBe(true)
    expect(build.discMode).toBe("manual")
    expect(build.result).toBeTruthy()
    for (const key of keys) expect(localStorage.getItem(key)).toBe(saved)
    build.agentLevel = 55
    await flushPromises()
    for (const key of keys) expect(JSON.parse(localStorage.getItem(key)!).byOwner.default.byAgent[id])
      .toMatchObject({ agentLevel: 55, discMode: "manual", selectedOptimizedRank: 0 })
  })

  it("uses the same eligibility for the start button, message and task admission", async () => {
    const { open, load, optimizer, build } = setup()
    const session = open()
    await flushPromises()
    const { optimizerBlockedReason, canTriggerOptimization, runOptimization } = session.optimization
    expect(canTriggerOptimization.value).toBe(true)
    expect(optimizerBlockedReason.value).toBe("")
    const sets = optimizer.fourPieceSetIds
    optimizer.fourPieceSetIds = []
    expect(optimizerBlockedReason.value).toContain("4 件套")
    expect(canTriggerOptimization.value).toBe(false)
    await runOptimization()
    expect(load).toHaveBeenCalledOnce()
    optimizer.fourPieceSetIds = sets
    build.wEngineId = ""
    expect(optimizerBlockedReason.value).toContain("音擎")
    expect(canTriggerOptimization.value).toBe(false)
  })

  it("prevents a second inventory read until the initial save and teammate sync finish", async () => {
    const { open, persist, load } = setup()
    let release!: () => void
    persist.mockImplementationOnce(() => new Promise<void>(resolve => { release = resolve }))
    const session = open()
    await flushPromises()
    expect(session.context.inventoryReady.value).toBe(true)
    expect(session.optimization.canTriggerOptimization.value).toBe(false)
    await session.optimization.runOptimization()
    expect(load).toHaveBeenCalledOnce()
    release()
    await flushPromises()
    expect(session.buffContextReady.value).toBe(true)
    expect(session.optimization.canTriggerOptimization.value).toBe(true)
  })

  it.each([
    { via: ["evelyn_chevalier"] },
    { via: ["evelyn_chevalier", "hoshimi_miyabi"] },
  ])("ignores a stale initial teammate save after switching via $via", async ({ via }) => {
    const { open, build, inventory, optimizer } = setup()
    inventory.store = characterStore(2)
    const run = vi.spyOn(optimizer, "run").mockResolvedValue(undefined)
    const session = open()
    let failOld!: (error: Error) => void
    vi.spyOn(session.buffs, "refreshAutomaticTeammates")
      .mockImplementationOnce(() => new Promise<void>((_, reject) => { failOld = reject }))
    await flushPromises()
    expect(session.buffContextReady.value).toBe(false)
    for (const id of via) await session.selectAgent(id)
    failOld(new Error("旧队伍校验失败"))
    await flushPromises()
    expect(build.agentId).toBe(via.at(-1))
    expect(session.buffContextError.value).toBe("")
    expect(session.buffContextReady.value).toBe(true)
    await session.optimization.runOptimization()
    expect(run).toHaveBeenCalledOnce()
  })

  it("does not reuse an old pending save when returning to the same agent in one tick", async () => {
    const { open, persist, build } = setup()
    let fail!: (error: Error) => void
    persist.mockImplementationOnce(() => new Promise<void>((_, reject) => { fail = reject }))
    const session = open()
    await flushPromises()
    const away = session.selectAgent("evelyn_chevalier")
    const back = session.selectAgent("hoshimi_miyabi")
    await flushPromises()
    fail(new Error("已离开的角色写入失败"))
    await Promise.all([away, back])
    expect(session.buffContextError.value).toBe("")
    expect(build.result?.damage.totalFinalDamage).toBeGreaterThan(0)
    expect(session.optimization.canTriggerOptimization.value).toBe(true)
  })

  it("keeps a real initial teammate failure visible and recovers on retry", async () => {
    const { open } = setup()
    const session = open()
    vi.spyOn(session.buffs, "refreshAutomaticTeammates").mockRejectedValueOnce(new Error("队伍保存失败"))
    await flushPromises()
    expect(session.buffContextError.value).toBe("队伍保存失败")
    expect(session.optimization.canTriggerOptimization.value).toBe(false)
    session.retryWorkbench()
    await flushPromises()
    expect(session.buffContextError.value).toBe("")
    expect(session.optimization.canTriggerOptimization.value).toBe(true)
  })

  it("keeps a late teammate sync from unlocking optimization for a newer agent", async () => {
    const { open, load } = setup()
    const session = open()
    await flushPromises()
    let failFirst!: (error: Error) => void
    let finishLast!: () => void
    vi.spyOn(session.buffs, "refreshAutomaticTeammates")
      .mockImplementationOnce(() => new Promise<void>((_, reject) => { failFirst = reject }))
      .mockImplementationOnce(() => new Promise<void>(resolve => { finishLast = resolve }))
    const first = session.selectAgent("evelyn_chevalier")
    await flushPromises()
    const last = session.selectAgent("hoshimi_miyabi")
    await flushPromises()
    failFirst(new Error("旧角色同步失败"))
    await first
    expect(session.buffContextError.value).toBe("")
    expect(session.optimization.canTriggerOptimization.value).toBe(false)
    await session.optimization.runOptimization()
    expect(load).toHaveBeenCalledOnce()
    finishLast()
    await last
    expect(session.optimization.canTriggerOptimization.value).toBe(true)
  })

  it("clears a deferred teammate sync failure on the next agent", async () => {
    const { open, load, inventory } = setup()
    const session = open()
    await flushPromises()
    vi.spyOn(session.buffs, "refreshAutomaticTeammates").mockRejectedValueOnce(new Error("队友同步失败"))
    const finish = delayInventory(inventory, load)
    const previous = session.optimization.runOptimization()
    await session.selectAgent("evelyn_chevalier")
    finish()
    await previous
    await flushPromises()
    expect(session.buffContextError.value).toBe("队友同步失败")
    await session.selectAgent("hoshimi_miyabi")
    expect(session.buffContextError.value).toBe("")
    expect(session.buffContextReady.value).toBe(true)
  })

  it.each([["evelyn_chevalier"], ["evelyn_chevalier", "hoshimi_miyabi"]].map(sequence => ({ sequence })))(
    "binds only the final agent after a pending optimizer inventory read ($sequence)", async ({ sequence }) => {
      const { open, load, build, inventory, optimizer, restore } = setup()
      const run = vi.spyOn(optimizer, "run").mockResolvedValue(undefined)
      const session = open()
      await flushPromises()
      expect(session.optimization.canTriggerOptimization.value).toBe(true)
      restore.mockClear()
      const finish = delayInventory(inventory, load)
      const old = session.optimization.runOptimization()
      for (const id of sequence) await session.selectAgent(id)
      expect(session.context.inventoryReady.value).toBe(false)
      expect(restore).not.toHaveBeenCalled()
      finish()
      await old
      await flushPromises()
      expect(run).not.toHaveBeenCalled()
      expect(build.agentId).toBe(sequence.at(-1))
      expect(optimizer.activeAgentId).toBe(build.agentId)
      expect(session.optimization.canTriggerOptimization.value).toBe(true)
      expect(restore).toHaveBeenCalledOnce()
      expect(restore.mock.calls[0][1]).toBe(build.agentId)
    },
  )

  it("does not report a superseded optimization as a failure after an external reload", async () => {
    const { open, optimizer, account, load } = setup()
    const fail = vi.spyOn(optimizer, "failBeforeRun")
    const run = vi.spyOn(optimizer, "run").mockResolvedValue(undefined)
    const session = open()
    await flushPromises()
    let finish!: () => void
    load.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve("superseded") }))
    const previous = session.optimization.runOptimization()
    account.externalReloadVersion++
    await flushPromises()
    finish()
    await previous
    expect(session.buffContextReady.value).toBe(true)
    expect(run).not.toHaveBeenCalled()
    expect(fail).not.toHaveBeenCalled()
    expect(session.optimization.canTriggerOptimization.value).toBe(true)
  })

  it("binds the optimizer when returning from custom mode during a refresh", async () => {
    setWorkbenchMode("customPanel", { broadcast: false })
    const { open, inventory, restore, build, optimizer, load } = setup()
    const session = open()
    await flushPromises()
    inventory.loading = true
    setWorkbenchMode("driveDisc", { broadcast: false })
    expect(restore).not.toHaveBeenCalled()
    inventory.loading = false
    await flushPromises()
    expect(load).toHaveBeenCalledOnce()
    expect(restore).toHaveBeenCalledOnce()
    expect(optimizer.activeAgentId).toBe(build.agentId)
    expect(session.optimization.canTriggerOptimization.value).toBe(true)
  })

  it("keeps the last selected agent and unsaved changes through an inventory retry", async () => {
    const { open, load, build, restore, optimizer } = setup()
    load.mockResolvedValueOnce("failed")
    const session = open()
    await flushPromises()
    await session.selectAgent("evelyn_chevalier")
    build.cinemaLevel = 3
    expect(restore).not.toHaveBeenCalled()
    session.retryWorkbench()
    await flushPromises()
    expect(session.buffContextReady.value).toBe(true)
    expect(build.cinemaLevel).toBe(3)
    expect(optimizer.activeAgentId).toBe("evelyn_chevalier")
    expect(restore).toHaveBeenCalledOnce()
  })

  it("ignores an earlier owner load that resolves after switching accounts", async () => {
    const { open, load, inventory, account, restore, persist } = setup()
    let finish!: () => void
    load.mockImplementationOnce(() => new Promise(resolve => { finish = () => resolve("loaded") }))
    const session = open()
    setCurrentAccountId("other")
    account.summary = { currentOwnerId: "other" }
    inventory.store = { ...inventory.store, currentOwnerId: "other" }
    await flushPromises()
    expect(session.buffContextReady.value).toBe(true)
    expect(restore).toHaveBeenCalledOnce()
    persist.mockClear()
    finish()
    await flushPromises()
    expect(session.context.inventoryReady.value).toBe(true)
    expect(restore).toHaveBeenCalledOnce()
    expect(persist).not.toHaveBeenCalled()
    expect(Object.keys(readBuildSelectionDocument().byOwner)).toEqual(["other"])
  })

  it("does not recalculate or save on an unchanged inventory refresh", async () => {
    const { open, inventory, calculate, persist } = setup()
    const session = open()
    await flushPromises()
    calculate.mockClear()
    persist.mockClear()
    inventory.loading = true
    await flushPromises()
    expect(session.context.inventoryReady.value).toBe(false)
    inventory.loading = false
    await flushPromises()
    expect(session.context.inventoryReady.value).toBe(true)
    expect(calculate).not.toHaveBeenCalled()
    expect(persist).not.toHaveBeenCalled()
  })

  it("blocks initialization and persistence on catalog failure", async () => {
    const { open, catalogStore, build, calculate, persist } = setup()
    vi.spyOn(catalogStore, "load").mockRejectedValue(new Error("目录读取失败"))
    const session = open()
    await flushPromises()
    expect(session.buffContextError.value).toBe("目录读取失败")
    expect(build.agentId).toBe("")
    expect(calculate).not.toHaveBeenCalled()
    expect(persist).not.toHaveBeenCalled()
  })

  it("reloads a clean agent after warehouse import without losing another agent's failed edit", async () => {
    const { open, build, catalogStore } = setup()
    const session = open()
    await flushPromises()
    const first = build.agentId
    const fail = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => { throw new Error("quota") })
    try {
      build.setCinemaLevel(2, catalogStore.meta)
      await flushPromises()
    } finally {
      fail.mockRestore()
    }
    expect(build.hasPendingSelections).toBe(true)
    await session.selectAgent("evelyn_chevalier")
    unmount?.()
    const other = useBuildStore(createPinia())
    other.initialize(catalogStore.catalog, catalogStore.meta)
    other.cinemaLevel = 6
    await other.persist()
    build.initialize(catalogStore.catalog, catalogStore.meta, { ownerId: "default", preserveSavedSelection: true, resumePending: true })
    const reopened = open()
    await flushPromises()
    expect(build.cinemaLevel).toBe(6)
    await reopened.selectAgent(first)
    expect(build.cinemaLevel).toBe(2)
    for (const doc of [readBuildSelectionDocument(), readLegacySelectionDocument()]) {
      expect(doc.byOwner.default.byAgent.evelyn_chevalier.cinemaLevel).toBe(6)
      expect(doc.byOwner.default.byAgent[first].cinemaLevel).toBe(2)
    }
  })

  it.each(["edit", "reopen"])("recovers the custom result after a failed level edit (%s)", async recovery => {
    setWorkbenchMode("customPanel", { broadcast: false })
    const { open, build, custom } = setup()
    custom.mockRestore()
    let session = open()
    await flushPromises()
    const panel = createSetupPanel(session, useWorkbenchComparison(session))
    const original = Storage.prototype.setItem
    const fail = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === "zzz-calculator.homeSelection.v1") throw new Error("quota")
      return original.call(this, key, value)
    })
    try {
      panel.agentLevel.value = 48
      await flushPromises()
      expect(build.hasPendingSelections).toBe(true)
      expect(build.saveError).toContain("quota")
    } finally {
      fail.mockRestore()
    }
    if (recovery === "reopen") {
      unmount?.()
      session = open()
      await flushPromises()
      expect(build.agentLevel).toBe(48)
      expect(build.saveError).toContain("quota")
      await build.persist()
    } else {
      panel.agentLevel.value = 49
    }
    await vi.waitFor(() => expect(session.activeCalcResult.value?.damage.totalFinalDamage).toBeGreaterThan(0))
    expect(build.hasPendingSelections).toBe(false)
    expect(session.activeCalcError.value).toBe("")
    expect(build.saveError).toBe("")
    for (const doc of [readBuildSelectionDocument(), readLegacySelectionDocument()]) {
      expect(doc.byOwner.default.byAgent[build.agentId].agentLevel).toBe(recovery === "reopen" ? 48 : 49)
    }
  })

  it("keeps the four profile controls across agent changes in custom mode", async () => {
    setWorkbenchMode("customPanel", { broadcast: false })
    const { open, build } = setup()
    const session = open()
    await flushPromises()
    const panel = createSetupPanel(session, useWorkbenchComparison(session))
    const levels = { agentLevel: 48, coreSkillLevel: 4, wEngineLevel: 50, wEngineModificationLevel: 3 }
    for (const key of Object.keys(levels) as (keyof typeof levels)[]) panel[key].value = levels[key]
    await session.selectAgent("evelyn_chevalier")
    await session.selectAgent("hoshimi_miyabi")
    expect(build).toMatchObject(levels)
    expect(readBuildSelectionDocument().byOwner.default.byAgent.hoshimi_miyabi).toMatchObject(levels)
  })

  it("keeps custom panels independent of a failed inventory", async () => {
    setWorkbenchMode("customPanel", { broadcast: false })
    const { open, load, custom, initialize, restore, calculate, persist } = setup()
    load.mockResolvedValue("failed")
    const session = open()
    await flushPromises()
    expect(session.context.inventoryReady.value).toBe(false)
    expect(custom).toHaveBeenCalledOnce()
    expect(custom.mock.calls[0][3].driveDiscs).toEqual([])
    expect(calculate).not.toHaveBeenCalled()
    expect(initialize).not.toHaveBeenCalled()
    expect(restore).not.toHaveBeenCalled()
    expect(persist).not.toHaveBeenCalled()
  })

  it.each(["failed", "mismatched"])("blocks calculation and saving with %s inventory", async reason => {
    const { open, inventory, load, calculate, initialize, restore, persist } = setup()
    if (reason === "failed") load.mockResolvedValue("failed")
    else inventory.store.currentOwnerId = "other"
    const session = open()
    await flushPromises()
    expect(session.inventoryUnavailable.value).toBe(true)
    expect(calculate).not.toHaveBeenCalled()
    expect(initialize).not.toHaveBeenCalled()
    expect(restore).not.toHaveBeenCalled()
    expect(persist).not.toHaveBeenCalled()
  })

  it("ignores a delayed load after leaving the workbench", async () => {
    const { open, load, calculate, persist, initialize } = setup()
    let finish!: () => void
    load.mockImplementation(() => new Promise(resolve => { finish = () => resolve("loaded") }))
    const session = open()
    unmount!()
    unmount = undefined
    finish()
    await flushPromises()
    expect(session.buffContextReady.value).toBe(false)
    expect(initialize).not.toHaveBeenCalled()
    expect(calculate).not.toHaveBeenCalled()
    expect(persist).not.toHaveBeenCalled()
  })
})
