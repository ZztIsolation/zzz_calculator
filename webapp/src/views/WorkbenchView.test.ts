import { cachedRanking, RESULTS_KEY, storeRankings } from "@/test/optimizerResults"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { buildMeta, loadCalculatorContext } from "../../../backend/calculator.js"
import { useCustomPanelStore } from "@/stores/custom-panel"
import { setWorkbenchMode } from "@runtime/workbench-mode"
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, describe, expect, it, vi } from "vitest"
import { defineComponent, h, isReadonly, markRaw, nextTick } from "vue"
import { readTeammateSources } from "@runtime/enka-teammate-sources"
import { useAccountStore } from "@/stores/account"
import { useBuildStore } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { useOptimizerStore } from "@/stores/optimizer"
import agentsData from "../../../data/agents.json"
import agentSkillsData from "../../../data/agent_skills.json"
import wEnginesData from "../../../data/w_engines.json"
import driveDiscSetsData from "../../../data/drive_disc_sets.json"
import combatBuffCatalog from "../../../data/combat_buffs.json"
import { projectTeammateGroupMechanismBuffs } from "@core/sharedMechanism.js"

function projectedRobinTeammateGroup() {
  const raw = combatBuffCatalog.teammates.find(group => group.id === "robin")!
  return projectTeammateGroupMechanismBuffs(structuredClone(raw), agentsData.agents)
}

const messageMock = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}))

const optimizerConfigImportState = vi.hoisted(() => ({
  shouldFailNext: false,
  attempts: 0,
}))

vi.mock("naive-ui", async importOriginal => {
  const actual = await importOriginal<typeof import("naive-ui")>()
  return {
    ...actual,
    useMessage: () => messageMock,
  }
})

vi.mock("@runtime/enka-teammate-sources", () => ({
  readTeammateSources: vi.fn(async () => ({
    build: "",
    legacy: "",
    sources: { ownerId: "default", history: {}, loadouts: [] },
  })),
}))

vi.mock("@/components/CalculationConfigModal.vue", () => ({
  __esModule: true,
  default: defineComponent({
    name: "CalculationConfigModal",
    props: ["show", "saveHandler", "targetConfig", "linkedBoss", "damageConfig"],
    emits: ["update:show", "save", "change-boss"],
    setup(props) {
      return () => (props.show ? h("div", { "data-testid": "stub-calculation-config-modal" }) : null)
    },
  }),
}))

vi.mock("@/components/BuffPickerModal.vue", () => ({
  __esModule: true,
  default: defineComponent({
    name: "BuffPickerModal",
    props: ["show", "scope", "allowedCategories", "includeSkillsTab", "coreSkillLevel", "potentialLevel"],
    emits: ["update:show"],
    setup: () => () => null,
  }),
}))

vi.mock("@/components/workbench/OptimizerSetChoiceModal.vue", () => ({
  __esModule: true,
  default: defineComponent({
    name: "OptimizerSetChoiceModal",
    props: { show: Boolean, initialIds: Array, requireSelection: Boolean },
    emits: ["apply", "update:show"],
    setup: () => () => null,
  }),
}))

vi.mock("@/components/OptimizerComparisonModal.vue", () => ({
  __esModule: true,
  default: defineComponent({
    name: "OptimizerComparisonModal",
    props: ["show", "selectedRank", "schemes"],
    setup: () => () => null,
  }),
}))

vi.mock("@/components/OptimizerConfigModal.vue", () => {
  optimizerConfigImportState.attempts += 1
  if (optimizerConfigImportState.shouldFailNext) {
    optimizerConfigImportState.shouldFailNext = false
    throw new Error("Chunk load failed")
  }
  return {
    __esModule: true,
    default: defineComponent({
      name: "OptimizerConfigModal",
      props: ["show", "agent", "currentPanel", "minimumExtras"],
      emits: ["update:show", "save"],
      setup(props) {
        return () => (props.show ? h("div", { "data-testid": "stub-optimizer-config-modal" }) : null)
      },
    }),
  }
})

import LuminescenceParameterFields from "@/components/LuminescenceParameterFields.vue"
import WorkbenchView from "@/views/WorkbenchView.vue"

describe("WorkbenchView runtime state & persistence guards", () => {
  const dan = (agentsData as any).agents.find((agent: any) => agent.id === "remielle_dan")
  const miyabi = (agentsData as any).agents.find((agent: any) => agent.id === "hoshimi_miyabi")
  const miyabiWEngine = (wEnginesData as any).wEngines[0]
  const firstSet = (driveDiscSetsData as any).sets[0]
  const sampleBoss = {
    id: "boss.test_guard",
    sourceType: "boss",
    bossName: { zhCN: "测试守卫 Boss" },
    name: { zhCN: "测试守卫 Boss" },
    target: { defense: 952.8, weaknessElements: ["ice"], resistanceElements: ["fire"] },
    effects: [],
  }

  async function mountWorkbenchWithStores(agent = miyabi, restore?: {
    mode: "manual" | "loadout" | "optimized"
    rank: number
    empty?: boolean
  }) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const catalogStore = useCatalogStore()
    const inventoryStore = useInventoryStore()
    const accountStore = useAccountStore()
    const buildStore = useBuildStore()
    const optimizerStore = useOptimizerStore()

    const agents = [miyabi, dan].map(item => item.id === agent.id ? agent : item)
    const meta = {
      agents,
      displayAgents: agents,
      wEngines: [miyabiWEngine],
      displayWEngines: [miyabiWEngine],
      driveDiscSets: [firstSet],
      displayDriveDiscSets: [firstSet],
      agentSkills: (agentSkillsData as any).agentSkills,
      displayAgentSkills: (agentSkillsData as any).agentSkills,
      combatBuffs: [sampleBoss],
      bossCombatBuffs: [sampleBoss],
      damageTargetPresets: [
        { id: "normal-boss", name: { zhCN: "正常boss" }, defense: 952.8 },
        { id: "taichu-nightmare", name: { zhCN: "太初梦魇" }, defense: 476.4 },
      ],
    }
    catalogStore.$patch({
      loaded: true,
      loading: false,
      catalog: {
        agents,
        wEngines: [miyabiWEngine],
        driveDiscSets: [firstSet],
        agentSkills: (agentSkillsData as any).agentSkills,
        combatBuffs: [sampleBoss],
        defaultAgentId: agent.id,
      },
      meta,
      combatBuffs: [sampleBoss],
    })
    vi.spyOn(catalogStore, "load").mockResolvedValue(undefined as any)
    inventoryStore.$patch({
      loading: false,
      store: { currentOwnerId: "default", owners: [{ id: "default", label: "默认账号" }], driveDiscs: [], loadouts: [] } as any,
      driveDiscs: [],
      loadouts: [],
    })
    vi.spyOn(inventoryStore, "load").mockResolvedValue(undefined as any)
    accountStore.$patch({
      loadState: "ready",
      summary: { currentOwnerId: "default", owners: [{ id: "default", label: "默认账号" }] },
    })
    vi.spyOn(buildStore, "initialize").mockImplementation(() => {
      buildStore.applyAgentConfig(agent.id, meta, restore ? {
        discMode: restore.mode, selectedOptimizedRank: restore.rank, selectedLoadoutId: "mine",
      } : {})
    })
    vi.spyOn(buildStore, "calculate").mockImplementation(() => {
      buildStore.result = {
        damage: buildStore.agentId === "remielle_dan"
          ? { objectiveKind: "luminescenceTeamScore", scoreSuffix: "× k", score: 1234.5, finalDamage: 1234.5, totalFinalDamage: 1234.5, events: [{}] }
          : { totalFinalDamage: 50000, finalDamage: 50000, events: [{}] },
        inCombat: { panel: { atk: 3000 }, activeEffects: [] },
        outOfCombat: { panel: { atk: 2500 }, base: { atk: 1500 } },
      }
      buildStore.outOfCombat = { panel: { atk: 2500 } }
      buildStore.error = ""
    })
    if (restore) {
      const discs = sampleDiscs("ok")
      inventoryStore.store.driveDiscs = restore.empty ? [] : discs
      inventoryStore.store.driveDiscLoadouts = [{
        id: "mine", ownerId: "default", agentId: agent.id,
        driveDiscIdsBySlot: Object.fromEntries(discs.map(disc => [disc.partition, disc.id])),
      }]
      storeRankings({
        ["default::" + agent.id]: cachedRanking([
          { rank: 1, score: 200, driveDiscs: sampleDiscs("deleted") },
          { rank: 2, score: 100, driveDiscs: discs },
        ], catalogStore.optimizerFingerprint),
      })
    } else {
      vi.spyOn(optimizerStore, "initialize").mockImplementation(() => { optimizerStore.activeAgentId = buildStore.agentId })
      vi.spyOn(optimizerStore, "loadAgentSettings").mockImplementation(() => { optimizerStore.activeAgentId = buildStore.agentId })
      vi.spyOn(optimizerStore, "reset").mockImplementation(() => {})
      vi.spyOn(optimizerStore, "restoreSavedResults").mockReturnValue(false)
      vi.spyOn(optimizerStore, "ensureResultContext").mockImplementation(() => {})
    }

    const wrapper = mount(WorkbenchView, {
      global: {
        plugins: [pinia],
        stubs: {
          AgentSelect: true,
          WEngineSelect: true,
          DriveDiscSlotCard: true,
          OptimizerResultSelector: true,
          SaveLoadoutModal: true,
          SchemeReservationConflictModal: true,
          WorkbenchQuickModals: true,
          DamageWhiteBox: true,
          PanelStatTable: true,
        },
      },
    })
    await flushPromises()
    await nextTick()
    return { wrapper, buildStore, accountStore, catalogStore, inventoryStore, optimizerStore }
  }

  it("prevents profile edits while a local account switch waits for storage", async () => {
    const { wrapper, accountStore } = await mountWorkbenchWithStores(miyabi)
    try {
      const workbench = wrapper.get(".workbench-page-shell")
      accountStore.operation = "switch"
      await nextTick()
      expect(workbench.attributes()).toHaveProperty("inert")
      accountStore.operation = ""
      await nextTick()
      expect(workbench.attributes()).not.toHaveProperty("inert")
    } finally {
      wrapper.unmount()
    }
  })

  it("passes read-only catalog and calculation data to the result column", async () => {
    const { wrapper } = await mountWorkbenchWithStores(miyabi)
    try {
      const props = wrapper.getComponent({ name: "WorkbenchResultColumn" }).props()
      expect(isReadonly(props.meta.agents[0])).toBe(true)
      expect(isReadonly(props.selectedAgent)).toBe(true)
      expect(isReadonly(props.calculationContext.result.damage)).toBe(true)
    } finally {
      wrapper.unmount()
    }
  })

  it.each([false, true])("loads teammate sources only when needed (default team: %s)", async hasTeam => {
    vi.mocked(readTeammateSources).mockClear()
    const defaultTeammates = hasTeam ? [{ teammateId: "robin", cinemaLevel: 0 }] : []
    const { wrapper } = await mountWorkbenchWithStores({ ...miyabi, defaultTeammates })
    try {
      await vi.waitFor(() => expect(wrapper.get('[data-testid="open-character-config"]').attributes("disabled")).toBeUndefined())
      expect(readTeammateSources).toHaveBeenCalledTimes(hasTeam ? 1 : 0)
    } finally {
      wrapper.unmount()
    }
  })

  const sampleDiscs = (prefix: string) => Array.from({ length: 6 }, (_, i) => ({
    id: prefix + i, partition: i + 1, setId: firstSet.id, level: 15, mainStat: { stat: "atkFlat", value: 10 }, subStats: [],
  }))

  it.each(["manual", "loadout", "optimized"] as const)("restores surviving ranks without changing %s mode", async mode => {
    const { wrapper, buildStore, optimizerStore } = await mountWorkbenchWithStores(miyabi, { mode, rank: 1 })
    try {
      expect(optimizerStore.resultSchemes.map(row => row.rank)).toEqual([2])
      expect(buildStore.selectedOptimizedRank).toBe(2)
      expect(buildStore.discMode).toBe(mode)
    } finally {
      wrapper.unmount()
      localStorage.removeItem(RESULTS_KEY)
    }
  })

  it("protects individual provisional discs but keeps manual and completed controls", async () => {
    const { wrapper, inventoryStore, optimizerStore, buildStore } = await mountWorkbenchWithStores()
    const { useAppConfigStore } = await import("@/stores/app-config")
    useAppConfigStore().$patch({ config: { driveDiscReservationsUiEnabled: true, driveDiscExclusionsUiEnabled: true } })
    const discs = sampleDiscs("partial")
    inventoryStore.store.driveDiscs = discs
    const reserve = vi.spyOn(inventoryStore, "reserveDiscs")
    const exclude = vi.spyOn(inventoryStore, "excludeDiscs")
    optimizerStore.$patch({ resultSchemes: [{ rank: 1, score: 101, driveDiscs: discs }], resultsAreProvisional: true })
    buildStore.selectedOptimizedRank = 1
    buildStore.discMode = "optimized"
    await nextTick()
    const card = wrapper.getComponent({ name: "DriveDiscSlotCard" })
    expect(card.props()).toMatchObject({ reservationAction: false, exclusionAction: false })
    card.vm.$emit("toggle-reservation", discs[0])
    card.vm.$emit("toggle-exclusion", discs[0])
    await flushPromises()
    expect(reserve).not.toHaveBeenCalled()
    expect(exclude).not.toHaveBeenCalled()
    buildStore.discMode = "manual"
    await nextTick()
    expect(card.props()).toMatchObject({ reservationAction: true, exclusionAction: true })
    buildStore.discMode = "optimized"
    optimizerStore.resultsAreProvisional = false
    await nextTick()
    expect(card.props()).toMatchObject({ reservationAction: true, exclusionAction: true })
    wrapper.unmount()
  })

  it("does not reopen a previous agent's exclusion conflict on a late response", async () => {
    const { wrapper, inventoryStore, buildStore } = await mountWorkbenchWithStores()
    const { useAppConfigStore } = await import("@/stores/app-config")
    useAppConfigStore().$patch({ config: { driveDiscReservationsUiEnabled: true, driveDiscExclusionsUiEnabled: true } })
    try {
      const disc = { ...sampleDiscs("earlier")[0], reservedForAgentId: buildStore.agentId }
      inventoryStore.store.driveDiscs = [disc]
      buildStore.manualDriveDiscIdsBySlot = { "1": disc.id }
      await nextTick()
      const exclude = vi.spyOn(inventoryStore, "excludeDiscs").mockResolvedValue({
        applied: false, conflicts: [{ discId: disc.id, kind: "reserved-current" }],
      })
      wrapper.getComponent({ name: "DriveDiscSlotCard" }).vm.$emit("toggle-exclusion", disc)
      expect(exclude).toHaveBeenCalledOnce()
      buildStore.agentId = dan.id
      await flushPromises()
      expect(wrapper.getComponent({ name: "SchemeReservationConflictModal" }).props("show")).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it("silently previews manual discs when no optimized ranks survive", async () => {
    const { wrapper, buildStore, optimizerStore } = await mountWorkbenchWithStores(miyabi, {
      mode: "optimized", rank: 1, empty: true,
    })
    try {
      expect(optimizerStore.resultSchemes).toEqual([])
      expect(buildStore.discMode).toBe("manual")
      expect(wrapper.get('[data-testid="optimizer-status-slot"]').text()).not.toContain("上次优化结果已失效")
      expect(wrapper.find('[data-testid="optimizer-results-expired-notice"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="start-optimization-btn"]').text()).toContain("重新优化")
    } finally {
      wrapper.unmount()
      localStorage.removeItem(RESULTS_KEY)
    }
  })

  it.each(["manual", "optimized"] as const)("freezes the %s selection and retries the same save", async mode => {
    const { wrapper, accountStore, buildStore, inventoryStore, optimizerStore } = await mountWorkbenchWithStores()
    accountStore.summary = { currentOwnerId: "save-owner", owners: [{ id: "save-owner", label: "保存账号" }, { id: "different-owner", label: "其他账号" }] } as any
    inventoryStore.store.currentOwnerId = "save-owner"
    await flushPromises()
    await nextTick()
    const first = sampleDiscs("a")
    const second = sampleDiscs("b")
    const selected = vi.spyOn(inventoryStore, "calculatorDriveDiscs").mockReturnValue(first)
    optimizerStore.resultSchemes = [first, second].map((driveDiscs, i) => ({ driveDiscs, rank: i + 1, score: 200 - i }))
    buildStore.discMode = mode
    buildStore.selectedOptimizedRank = 1
    let rejectSave!: (error: Error) => void
    const save = vi.spyOn(inventoryStore, "saveLoadout")
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject }))
      .mockRejectedValueOnce({ code: "DRIVE_DISC_STORAGE_TIMEOUT" })
      .mockResolvedValue({ id: "saved" } as any)
    await nextTick()
    await wrapper.get(".drive-disc-save-btn").trigger("click")
    const modal = wrapper.getComponent({ name: "SaveLoadoutModal" })
    expect(modal.props("show")).toBe(true)
    modal.vm.$emit("update:name", "原始方案")
    selected.mockReturnValue(second)
    inventoryStore.store.currentOwnerId = "different-owner"
    buildStore.agentId = dan.id
    buildStore.manualDriveDiscIdsBySlot = { "1": "b0" }
    buildStore.selectedOptimizedRank = 2
    await nextTick()
    modal.vm.$emit("save")
    modal.vm.$emit("save")
    modal.vm.$emit("cancel")
    await nextTick()
    expect(save).toHaveBeenCalledTimes(1)
    expect(modal.props()).toMatchObject({ busy: true, show: true })
    const [payload, options] = save.mock.calls[0]
    expect(payload).toMatchObject({
      id: expect.any(String), name: "原始方案", agentId: miyabi.id,
      driveDiscIdsBySlot: Object.fromEntries(first.map(d => [d.partition, d.id])),
      ...(mode === "manual" ? { source: { type: "manual", scope: "workbench" } } : { score: 200, source: { type: "optimizer", rank: 1 } }),
    })
    expect(options).toMatchObject({ ownerId: "save-owner", waitTimeoutMs: 5000, storageTimeoutMs: 15000, purpose: "保存套装" })
    rejectSave(Object.assign(new Error(), { code: "DRIVE_DISC_STORE_BUSY" }))
    for (const text of ["其他页面", "数据库响应超时"]) {
      await flushPromises()
      expect(modal.props()).toMatchObject({ show: true, busy: false, name: "原始方案", error: expect.stringContaining(text) })
      modal.vm.$emit("save")
    }
    await flushPromises()
    expect(save.mock.calls).toEqual(Array(3).fill([payload, options]))
    expect(buildStore.selectedLoadoutId).not.toBe("saved")
    expect(modal.props("show")).toBe(false)
    wrapper.unmount()
  })

  it("keeps rankings visible and marks only changed scoring inputs or constraints stale", async () => {
    const { wrapper, optimizerStore, buildStore, inventoryStore, catalogStore } = await mountWorkbenchWithStores()
    const discsA = sampleDiscs("a")
    inventoryStore.store.driveDiscs = discsA
    class WorkerStub {
      onmessage: any
      terminate() {}
      postMessage({ runId, input }: any) {
        queueMicrotask(() => this.onmessage({ data: { type: "complete", runId, result: {
          settings: input.settings, metrics: { estimatedCombinationCount: 1, processedCombinationCount: 1 },
          results: [{ rank: 1, score: 200, driveDiscs: discsA }],
        } } }))
      }
    }
    optimizerStore.fourPieceSetIds = [firstSet.id]
    vi.stubGlobal("Worker", WorkerStub)
    try {
      const input = { ...buildStore.buildInput(catalogStore.catalog, catalogStore.meta, []), ownerId: "default" }
      await optimizerStore.run(catalogStore.catalog, inventoryStore.store, input)
      buildStore.discMode = "optimized"
      await nextTick()
      const warning = "配置已更新，需重新优化"
      expect(optimizerStore.resultSchemes).toHaveLength(1)
      expect(wrapper.text()).not.toContain(warning)
      buildStore.buffPickerState = { teammateSlots: [null, null] } as any
      await nextTick()
      expect(wrapper.text()).not.toContain(warning)
      const old = optimizerStore.fourPieceSetIds
      optimizerStore.fourPieceSetIds = ["new-set"]
      await nextTick()
      expect(wrapper.text()).toContain(warning)
      optimizerStore.fourPieceSetIds = old
      await nextTick()
      expect(wrapper.text()).not.toContain(warning)
      buildStore.cinemaLevel = buildStore.cinemaLevel === 6 ? 0 : 6
      await nextTick()
      expect(wrapper.text()).toContain(warning)
      const selectors = wrapper.findAllComponents({ name: "OptimizerResultSelector" })
      expect(selectors.length).toBeGreaterThan(0)
      for (const selector of selectors) {
        expect(selector.props("stale")).toBe(true)
        expect(selector.props("results")[0]).toMatchObject({ rank: 1, score: 200 })
      }
      expect(optimizerStore.resultSchemes[0].score).toBe(200)
    } finally {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
    messageMock.error.mockReset()
    messageMock.success.mockReset()
    messageMock.warning.mockReset()
    messageMock.info.mockReset()
    optimizerConfigImportState.shouldFailNext = false
    localStorage.clear()
  })

  it("routes second-slot scaling changes only to the custom calculation", async () => {
    const { wrapper, buildStore, catalogStore } = await mountWorkbenchWithStores()
    const load = vi.spyOn(useCustomPanelStore(), "loadForContext").mockResolvedValue(undefined as any)
    try {
      catalogStore.meta.teammateCombatBuffGroups = [projectedRobinTeammateGroup()]
      buildStore.selectedBuffIds = ["robin.special.guardian_aria"]
      buildStore.buffPickerState = { teammateSlots: [null, { teammateId: "robin", cinemaLevel: 2 }] }
      setWorkbenchMode("customPanel", { broadcast: false })
      await flushPromises()
      vi.mocked(buildStore.calculate).mockClear()
      load.mockClear()
      buildStore.buffPickerState.teammateSlots[1]!.cinemaLevel = 3
      await nextTick()
      expect(load).toHaveBeenCalledTimes(1)
      expect(load.mock.calls[0][3].combatBuffs.teammateCinemaLevels).toEqual({ robin: 3 })
      expect(buildStore.calculate).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
      setWorkbenchMode("driveDisc", { broadcast: false })
    }
  })

  it.each([0, 1])("recalculates only for enabled teammate skills in slot %i", async slot => {
    const { wrapper, buildStore, catalogStore } = await mountWorkbenchWithStores()
    catalogStore.meta.teammateCombatBuffGroups = [projectedRobinTeammateGroup()]
    buildStore.selectedBuffIds = ["robin.special.guardian_aria"]
    buildStore.buffPickerState = { teammateSlots: [null, null] }
    buildStore.buffPickerState.teammateSlots[slot] = { teammateId: "robin", cinemaLevel: 2 }
    await nextTick()
    for (const cinemaLevel of [3, 4, 5, 2]) {
      vi.mocked(buildStore.calculate).mockClear()
      buildStore.buffPickerState.teammateSlots[slot]!.cinemaLevel = cinemaLevel
      await nextTick()
      expect(buildStore.calculate).toHaveBeenCalledTimes(1)
    }
    buildStore.selectedBuffIds = ["robin.core_polyphonic_resonance"]
    await nextTick()
    vi.mocked(buildStore.calculate).mockClear()
    buildStore.buffPickerState.teammateSlots[slot]!.cinemaLevel = 6
    await nextTick()
    expect(buildStore.calculate).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it("rolls back buildStore memory state cleanly when Step 4 saveCalculationAndTargetConfig persist() rejects, and delegates to applyCalculationAndTargetConfig when present", async () => {
    const { wrapper, buildStore, catalogStore } = await mountWorkbenchWithStores(miyabi)
    buildStore.$patch({
      selectedBuffIds: [sampleBoss.id],
      addedBuffs: [{ id: "custom-1", sourceKind: "custom", stats: [] }],
      manuallyUncheckedDefaultBuffIds: ["agent:hoshimi_miyabi.corePassive"],
      targetConfig: {
        presetId: "normal-boss",
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
      },
    })
    const beforeDamage = JSON.parse(JSON.stringify(buildStore.damageConfig))
    const beforeTarget = JSON.parse(JSON.stringify(buildStore.targetConfig))
    const beforeSelectedBuffs = [...buildStore.selectedBuffIds]
    const beforeAddedBuffs = JSON.parse(JSON.stringify(buildStore.addedBuffs))
    const beforeUnchecked = [...buildStore.manuallyUncheckedDefaultBuffIds]

    await wrapper.get('[data-testid="open-calculation-config"]').trigger("click")
    await flushPromises()
    const modal = wrapper.getComponent({ name: "CalculationConfigModal" })
    const saveHandler = modal.props("saveHandler") as (payload: any) => Promise<void>

    // 1) 真实原子事务：底层存储写入抛错时必须彻底保持内存状态不被污染并向上抛错
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("持久化写入失败")
    })
    await expect(saveHandler({
      damageConfig: { mode: "single", selectedEventId: "direct-1", events: [{ id: "direct-1", kind: "direct", skillMultiplier: 555, count: 2, stunned: false }] },
      targetConfig: { presetId: "taichu-nightmare", defense: 476.4, stunMultiplierPercent: 200, resistanceByElement: { physical: 0, fire: 0, ice: -20, electric: 0, ether: 0, wind: 0 } },
      detachBoss: true,
    })).rejects.toThrow("持久化写入失败")

    expect(setItemSpy).toHaveBeenCalledTimes(1)
    setItemSpy.mockRestore()
    expect(buildStore.damageConfig).toEqual(beforeDamage)
    expect(buildStore.targetConfig).toEqual(beforeTarget)
    expect(buildStore.selectedBuffIds).toEqual(beforeSelectedBuffs)
    expect(buildStore.addedBuffs).toEqual(beforeAddedBuffs)
    expect(buildStore.manuallyUncheckedDefaultBuffIds).toEqual(beforeUnchecked)

    // 2) 存储恢复正常后，委托 buildStore.applyCalculationAndTargetConfig 原子落盘并提交内存
    const atomicSpy = vi.spyOn(buildStore, "applyCalculationAndTargetConfig")
    const payload = {
      damageConfig: { mode: "single", selectedEventId: "direct-1", events: [{ id: "direct-1", kind: "direct", skillMultiplier: 555, count: 2, stunned: false }] },
      targetConfig: { presetId: "taichu-nightmare", defense: 476.4, stunMultiplierPercent: 200, resistanceByElement: { physical: 0, fire: 0, ice: -20, electric: 0, ether: 0, wind: 0 } },
      detachBoss: true,
    }
    await saveHandler(payload)
    expect(atomicSpy).toHaveBeenCalledTimes(1)
    expect(atomicSpy).toHaveBeenCalledWith(payload, miyabi, catalogStore.meta)
    expect(buildStore.selectedBuffIds).not.toContain(sampleBoss.id)
    expect(buildStore.targetConfig.presetId).toBe("taichu-nightmare")
    wrapper.unmount()
  })

  it("reloads workbench when accountStore.externalReloadVersion increments under the same currentOwnerId", async () => {
    const { wrapper, accountStore, inventoryStore } = await mountWorkbenchWithStores(miyabi)
    const initialLoads = (inventoryStore.load as any).mock.calls.length
    ;(accountStore as any).externalReloadVersion = 1
    await flushPromises()
    await nextTick()
    expect((inventoryStore.load as any).mock.calls.length).toBe(initialLoads + 1)
    wrapper.unmount()
  })

  it("keeps persisted valid Luminescence config intact when inline input is cleared and displays Chinese guidance without leaking English field names", async () => {
    const { wrapper, buildStore } = await mountWorkbenchWithStores(dan)
    const setDamageSpy = vi.spyOn(buildStore, "setDamageConfig")
    const lumFields = wrapper.getComponent(LuminescenceParameterFields)

    // 清空队友初始攻击力（输入 null）：不写回 buildStore.setDamageConfig，不覆盖合法落盘配置
    await lumFields.vm.$emit("update", { teammateAttack: null })
    await nextTick()
    expect(setDamageSpy).not.toHaveBeenCalled()
    expect(buildStore.damageConfig.events[0].teammateAttack).toBe(2800)
    expect(wrapper.get('[data-testid="luminescence-summary-row"]').classes()).toContain("is-error")
    expect(wrapper.get(".workbench-summary-section").text()).toContain("请先填写有效的队友初始攻击力与耀变伤害占比")
    expect(wrapper.get(".workbench-whitebox-section").text()).toContain("请先填写有效的队友初始攻击力与耀变伤害占比")
    expect(wrapper.text()).not.toContain("teammateAttack")
    expect(wrapper.text()).not.toContain("luminescenceDamageSharePct")

    // 重新输入合法数值后正常写回落盘并消除提示
    await lumFields.vm.$emit("update", { teammateAttack: 3200 })
    await nextTick()
    expect(setDamageSpy).toHaveBeenCalledTimes(1)
    expect(buildStore.damageConfig.events[0].teammateAttack).toBe(3200)
    expect(wrapper.get('[data-testid="luminescence-summary-row"]').classes()).not.toContain("is-error")
    wrapper.unmount()
  })

  it("clears failed lazy modal Promise cache on error, resets visibility, shows Chinese toast, and allows retry", async () => {
    const { wrapper } = await mountWorkbenchWithStores(miyabi)
    optimizerConfigImportState.attempts = 0
    optimizerConfigImportState.shouldFailNext = true

    // 首次点击加载失败：清除失败 Promise 缓存、复位弹窗可见态并给出中文轻提示
    await wrapper.get('[data-testid="open-optimizer-config"]').trigger("click")
    await flushPromises()
    await nextTick()
    expect(optimizerConfigImportState.attempts).toBe(1)
    expect(messageMock.error).toHaveBeenCalledWith("弹窗加载失败，请重试或刷新页面")
    expect(wrapper.find('[data-testid="stub-optimizer-config-modal"]').exists()).toBe(false)

    // 再次点击可重新触发加载并成功打开弹窗
    await wrapper.get('[data-testid="open-optimizer-config"]').trigger("click")
    await flushPromises()
    await nextTick()
    expect(optimizerConfigImportState.attempts).toBe(2)
    expect(wrapper.getComponent({ name: "OptimizerConfigModal" }).props()).toMatchObject({
      agent: { id: miyabi.id }, currentPanel: { atk: 2500 }, minimumExtras: useOptimizerStore().minimumExtras,
    })
    expect(wrapper.find('[data-testid="stub-optimizer-config-modal"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it("disables Step 4 calculation trigger before agent initialization or while optimizer is busy", async () => {
    const { wrapper, buildStore } = await mountWorkbenchWithStores(miyabi)
    const optimizerStore = useOptimizerStore()
    const trigger = wrapper.get('[data-testid="open-calculation-config"]')
    expect(trigger.attributes("disabled")).toBeUndefined()

    optimizerStore.$patch({ status: "running" })
    await nextTick()
    expect(trigger.attributes("disabled")).toBeDefined()

    optimizerStore.$patch({ status: "idle" })
    buildStore.$patch({ agentId: "" })
    await nextTick()
    expect(trigger.attributes("disabled")).toBeDefined()
    wrapper.unmount()
  })

  it("recovers full workbench state from drive-disc retry button after initial inventory failure", async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const catalogStore = useCatalogStore()
    const inventoryStore = useInventoryStore()
    const accountStore = useAccountStore()
    const buildStore = useBuildStore()
    const optimizerStore = useOptimizerStore()
    const meta = {
      agents: [miyabi],
      displayAgents: [miyabi],
      wEngines: [miyabiWEngine],
      displayWEngines: [miyabiWEngine],
      driveDiscSets: [firstSet],
      displayDriveDiscSets: [firstSet],
      agentSkills: (agentSkillsData as any).agentSkills,
      displayAgentSkills: (agentSkillsData as any).agentSkills,
      combatBuffs: [sampleBoss],
      bossCombatBuffs: [sampleBoss],
      damageTargetPresets: [{ id: "normal-boss", name: { zhCN: "正常boss" }, defense: 952.8 }],
    }
    catalogStore.$patch({
      loaded: true,
      loading: false,
      catalog: {
        agents: [miyabi],
        wEngines: [miyabiWEngine],
        driveDiscSets: [firstSet],
        agentSkills: (agentSkillsData as any).agentSkills,
        combatBuffs: [sampleBoss],
        defaultAgentId: miyabi.id,
      },
      meta,
      combatBuffs: [sampleBoss],
    })
    vi.spyOn(catalogStore, "load").mockResolvedValue(undefined as any)
    accountStore.$patch({
      loadState: "ready",
      summary: { currentOwnerId: "default", owners: [{ id: "default", label: "默认账号" }] },
    })
    const discs = sampleDiscs("ok")
    const invLoad = vi.spyOn(inventoryStore, "load")
      .mockImplementationOnce(async () => {
        inventoryStore.error = "IndexedDB 读取失败"
        inventoryStore.store = null
        return "failed"
      })
      .mockImplementationOnce(async () => {
        inventoryStore.error = ""
        inventoryStore.store = { currentOwnerId: "default", owners: [{ id: "default", label: "默认账号" }], driveDiscs: discs, driveDiscLoadouts: [] } as any
        return "loaded"
      })
    vi.spyOn(buildStore, "initialize").mockImplementation(() => {
      buildStore.applyAgentConfig(miyabi.id, meta, {})
    })
    const calcSpy = vi.spyOn(buildStore, "calculate").mockImplementation(() => {
      buildStore.result = { damage: { totalFinalDamage: 50000, finalDamage: 50000, events: [{}] }, inCombat: { panel: { atk: 3000 }, activeEffects: [] }, outOfCombat: { panel: { atk: 2500 }, base: { atk: 1500 } } }
      buildStore.outOfCombat = { panel: { atk: 2500 } }
    })
    const persistSpy = vi.spyOn(buildStore, "persist").mockResolvedValue(undefined as any)
    vi.spyOn(optimizerStore, "initialize").mockImplementation(() => { optimizerStore.activeAgentId = buildStore.agentId })
    vi.spyOn(optimizerStore, "loadAgentSettings").mockImplementation(() => { optimizerStore.activeAgentId = buildStore.agentId })
    vi.spyOn(optimizerStore, "reset").mockImplementation(() => {})
    vi.spyOn(optimizerStore, "restoreSavedResults").mockReturnValue(false)
    vi.spyOn(optimizerStore, "ensureResultContext").mockImplementation(() => {})

    const wrapper = mount(WorkbenchView, {
      global: {
        plugins: [pinia],
        stubs: {
          AgentSelect: true, WEngineSelect: true, DriveDiscSlotCard: true, OptimizerResultSelector: true,
          SaveLoadoutModal: true, SchemeReservationConflictModal: true, WorkbenchQuickModals: true, DamageWhiteBox: true, PanelStatTable: true,
        },
      },
    })
    await flushPromises()
    await nextTick()
    buildStore.wEngineLevel = 42
    await nextTick()
    expect(invLoad).toHaveBeenCalledTimes(1)
    expect(calcSpy).not.toHaveBeenCalled()
    expect(persistSpy).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="open-buff-picker"]').attributes("disabled")).toBeDefined()
    expect(wrapper.find('[data-testid="workbench-retry-inventory-btn"]').exists()).toBe(true)

    await wrapper.get('[data-testid="workbench-retry-inventory-btn"]').trigger("click")
    await flushPromises()
    await nextTick()
    await flushPromises()
    await nextTick()
    expect(invLoad).toHaveBeenCalledTimes(2)
    expect(buildStore.wEngineLevel).toBe(42)
    expect(calcSpy).toHaveBeenCalled()
    expect(wrapper.find(".workbench-inline-error").exists()).toBe(false)
    expect(wrapper.get('[data-testid="open-buff-picker"]').attributes("disabled")).toBeUndefined()
    expect(wrapper.find('[data-testid="workbench-retry-inventory-btn"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it("keeps custom panel operational when inventory fails and isolates previous account discs on failed switch", async () => {
    const { wrapper, accountStore, inventoryStore, buildStore } = await mountWorkbenchWithStores(miyabi)
    const customLoad = vi.spyOn(useCustomPanelStore(), "loadForContext").mockResolvedValue(undefined as any)
    const persistSpy = vi.spyOn(buildStore, "persist").mockResolvedValue(undefined as any)
    try {
      const discsA = sampleDiscs("owner-a")
      inventoryStore.store = { currentOwnerId: "default", owners: [{ id: "default", label: "A" }, { id: "owner-b", label: "B" }], driveDiscs: discsA, driveDiscLoadouts: [] } as any
      buildStore.manualDriveDiscIdsBySlot = Object.fromEntries(discsA.map(disc => [String(disc.partition), disc.id]))
      await nextTick()

      // Switch to owner-b with failing inventory load: must never leak owner-a's discs
      vi.spyOn(inventoryStore, "load").mockImplementationOnce(async () => {
        inventoryStore.error = "读取 B 账号库存失败"
        return "failed"
      })
      persistSpy.mockClear()
      accountStore.summary = { currentOwnerId: "owner-b", owners: [{ id: "default", label: "A" }, { id: "owner-b", label: "B" }] } as any
      await flushPromises()
      await nextTick()
      expect(wrapper.find('[data-testid="workbench-retry-inventory-btn"]').exists()).toBe(true)
      expect(wrapper.get(".drive-disc-save-btn").attributes("disabled")).toBeDefined()
      expect(persistSpy).not.toHaveBeenCalled()

      expect(wrapper.getComponent({ name: "WorkbenchResultColumn" }).props("calculationContext").result).toBeNull()
      expect(wrapper.get('[data-testid="open-optimizer-config"]').attributes("disabled")).toBeDefined()
      expect(wrapper.get('[data-testid="start-optimization-btn"]').attributes("disabled")).toBeDefined()
      // Switch to custom panel mode while inventory is still broken: custom panel still calculates independently
      customLoad.mockClear()
      setWorkbenchMode("customPanel", { broadcast: false })
      await flushPromises()
      await nextTick()
      expect(customLoad).toHaveBeenCalledTimes(1)
      expect(customLoad.mock.calls[0][0]).toBe("owner-b")
    } finally {
      wrapper.unmount()
      setWorkbenchMode("driveDisc", { broadcast: false })
    }
  })

  it("passes sameAsReference=true for identical 6-disc loadout so floating-point tail diffs still show optimal 100%", async () => {
    const { wrapper, buildStore, inventoryStore, optimizerStore, catalogStore } = await mountWorkbenchWithStores(miyabi)
    const bestDiscs = sampleDiscs("best")
    inventoryStore.store.driveDiscs = bestDiscs
    inventoryStore.store.driveDiscLoadouts = [{
      id: "saved-best", ownerId: "default", agentId: miyabi.id,
      driveDiscIdsBySlot: Object.fromEntries(bestDiscs.map(disc => [disc.partition, disc.id])),
    }]
    class WorkerStub {
      onmessage: any
      terminate() {}
      postMessage({ runId, input }: any) {
        queueMicrotask(() => this.onmessage({ data: { type: "complete", runId, result: {
          settings: input.settings, metrics: { estimatedCombinationCount: 1, processedCombinationCount: 1 },
          results: [{ rank: 1, score: 24472789.602230452, driveDiscs: bestDiscs }],
        } } }))
      }
    }
    vi.stubGlobal("Worker", WorkerStub)
    try {
      const fp = catalogStore.optimizerFingerprint
      optimizerStore.setCatalogFingerprint(fp)
      optimizerStore.fourPieceSetIds = [firstSet.id]
      const input = { ...buildStore.buildInput(catalogStore.catalog, catalogStore.meta, []), ownerId: "default" }
      await optimizerStore.run(catalogStore.catalog, inventoryStore.store, input)
      vi.mocked(buildStore.calculate).mockImplementation(() => {
        buildStore.result = {
          damage: { totalFinalDamage: 24472789.602230445, finalDamage: 24472789.602230445, events: [{}] },
          inCombat: { panel: { atk: 3000 }, activeEffects: [] },
          outOfCombat: { panel: { atk: 2500 }, base: { atk: 1500 } },
        }
        buildStore.outOfCombat = { panel: { atk: 2500 } }
      })
      buildStore.discMode = "loadout"
      buildStore.selectedLoadoutId = "saved-best"
      await nextTick()
      const selector = wrapper.getComponent({ name: "OptimizerResultSelector" })
      expect(selector.props("sameAsReference")).toBe(true)
      expect(selector.props("showPercentage")).toBe(true)
      expect(selector.props("referenceScore")).toBe(24472789.602230452)

      // 同一套盘和分数不能掩盖战斗条件的变化。还原后无需重新优化即可再次比较。
      const resistance = buildStore.targetConfig.resistanceByElement
      const original = resistance.ice
      resistance.ice += 10
      await nextTick()
      expect(selector.props("referenceScore")).toBeNull()
      expect(selector.props("showPercentage")).toBe(false)
      resistance.ice = original
      await nextTick()
      expect(selector.props("referenceScore")).toBe(24472789.602230452)
      expect(selector.props("showPercentage")).toBe(true)
    } finally {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
  })

  it("recalculates a field bonus when only the last defense slot changes, even with every teammate buff off", async () => {
    const { wrapper, buildStore, catalogStore } = await mountWorkbenchWithStores()
    try {
      const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
      const meta = buildMeta(catalog)
      catalogStore.catalog = markRaw(catalog)
      catalogStore.meta = markRaw(meta)
      vi.mocked(buildStore.calculate).mockRestore()
      buildStore.applyAgentConfig("sunbringer", meta, { wEngineId: "zzz_wiki_2330" })
      const field = "field.critical_assault.v3_4.p3.jianfeng"
      buildStore.selectedBuffIds = [field]
      buildStore.buffPickerState = { teammateSlots: [null, null] }
      await nextTick()
      const defense = () => buildStore.result.inCombat.panel.def
      const base = defense()
      const gains = buildStore.result.outOfCombat.panel.def * 0.15
      expect(gains).toBeGreaterThan(0)
      buildStore.buffPickerState.teammateSlots[1] = { teammateId: "robin", cinemaLevel: 0 }
      await nextTick()
      expect(defense() - base).toBeCloseTo(gains)
      buildStore.buffPickerState.teammateSlots[1] = null
      await nextTick()
      expect(defense()).toBeCloseTo(base)
      expect(buildStore.selectedBuffIds).toEqual([field])
      expect(buildStore.error).toBe("")
    } finally {
      wrapper.unmount()
    }
  })

  it("drops a pending legacy team reset on account data reload", async () => {
    const { wrapper, buildStore, accountStore } = await mountWorkbenchWithStores()
    vi.spyOn(buildStore, "needsLegacyTeammateReset").mockReturnValue(true)
    const reset = vi.spyOn(buildStore, "prepareBuffPicker").mockResolvedValue(true)
    const quick = wrapper.getComponent({ name: "WorkbenchQuickModals" })
    try {
      await wrapper.get('[data-testid="open-buff-picker"]').trigger("click")
      expect(quick.props("legacyTeammateReset").show).toBe(true)
      accountStore.externalReloadVersion++
      await flushPromises()
      quick.vm.$emit("confirm-legacy-teammate-reset")
      await flushPromises()
      expect(reset).not.toHaveBeenCalled()
      expect(quick.props("legacyTeammateReset").show).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it("opens each buff scope with its own categories and resets a legacy team only after confirmation", async () => {
    const { wrapper, buildStore } = await mountWorkbenchWithStores()
    const check = vi.spyOn(buildStore, "needsLegacyTeammateReset").mockReturnValue(true)
    const reset = vi.spyOn(buildStore, "prepareBuffPicker").mockResolvedValue(true)
    const quick = wrapper.getComponent({ name: "WorkbenchQuickModals" })
    const picker = () => wrapper.getComponent({ name: "BuffPickerModal" })
    try {
      for (const [button, scope, categories] of [
        ["open-character-config", "character", ["self", "selfWEngine"]],
        ["open-env-buff-picker", "environment", ["field", "boss", "custom"]],
      ] as const) {
        await wrapper.get(`[data-testid="${button}"]`).trigger("click")
        await flushPromises()
        expect(picker().props()).toMatchObject({
          show: true, scope, allowedCategories: categories, includeSkillsTab: scope === "character",
          coreSkillLevel: String(buildStore.coreSkillLevel), potentialLevel: buildStore.potentialLevel,
        })
        picker().vm.$emit("update:show", false)
        await nextTick()
      }
      expect(check).not.toHaveBeenCalled()
      const openTeam = () => wrapper.get('[data-testid="open-buff-picker"]').trigger("click")
      await openTeam()
      expect(quick.props("legacyTeammateReset").show).toBe(true)
      quick.vm.$emit("cancel-legacy-teammate-reset")
      await nextTick()
      expect(reset).not.toHaveBeenCalled()
      await openTeam()
      quick.vm.$emit("confirm-legacy-teammate-reset")
      await flushPromises()
      expect(reset).toHaveBeenCalledOnce()
      expect(picker().props()).toMatchObject({
        show: true, scope: "team", allowedCategories: ["teammate", "teammateWEngine", "teammateDriveDisc"],
      })
    } finally {
      wrapper.unmount()
    }
  })

  it("changes agent and constraint context together and only offers displayable agents and engines", async () => {
    const { wrapper, buildStore, catalogStore, optimizerStore } = await mountWorkbenchWithStores()
    try {
      const select = wrapper.getComponent({ name: "AgentSelect" })
      expect(select.props("items")).toEqual(catalogStore.displayAgents)
      expect(wrapper.getComponent({ name: "WEngineSelect" }).props("items")).toEqual(catalogStore.displayWEngines)
      select.vm.$emit("update:value", dan.id)
      await flushPromises()
      expect(buildStore.agentId).toBe(dan.id)
      expect(optimizerStore.activeAgentId).toBe(dan.id)
      expect(wrapper.getComponent({ name: "WEngineSelect" }).props("agent").id).toBe(dan.id)
      expect(wrapper.text()).toContain("队伍异常评分")
      expect(wrapper.find('[data-testid="luminescence-summary-row"]').exists()).toBe(true)
    } finally {
      wrapper.unmount()
    }
  })

  it("keeps set changes in the picker until applied and submits limits for the current agent", async () => {
    const { wrapper, buildStore, optimizerStore } = await mountWorkbenchWithStores()
    const applyFour = vi.spyOn(optimizerStore, "setFourPieceSets")
    const applyTwo = vi.spyOn(optimizerStore, "setTwoPieceSetIds")
    try {
      optimizerStore.fourPieceSetIds = [firstSet.id]
      optimizerStore.twoPieceSetIds = []
      const buttons = wrapper.findAll("button").filter(button => button.text() === "选择")
      expect(buttons).toHaveLength(2)
      for (const [index, apply] of [applyFour, applyTwo].entries()) {
        await buttons[index].trigger("click")
        await flushPromises()
        const picker = wrapper.findAllComponents({ name: "OptimizerSetChoiceModal" }).find(c => c.props("show"))!
        expect(picker.props("initialIds")).toEqual(index === 0 ? [firstSet.id] : [])
        expect(Boolean(picker.props("requireSelection"))).toBe(index === 0)
        expect(apply).not.toHaveBeenCalled()
        picker.vm.$emit("apply", ["next"])
        await nextTick()
        expect(apply).toHaveBeenCalledWith(["next"], buildStore.agentId)
      }
    } finally {
      wrapper.unmount()
    }
  })

  it("shows preparation and measured progress, hides search internals, and cancels the running job", async () => {
    const { wrapper, optimizerStore } = await mountWorkbenchWithStores()
    const cancel = vi.spyOn(optimizerStore, "cancel")
    try {
      const status = wrapper.get('[data-testid="optimizer-status-slot"]')
      optimizerStore.$patch({ status: "preparing", progress: { status: "preparing", elapsedMs: 100 } })
      await nextTick()
      expect(status.get('[role="progressbar"]').attributes("aria-valuenow")).toBeUndefined()
      expect(status.get('[role="progressbar"]').attributes("aria-valuetext")).toContain("正在准备")
      expect(wrapper.find('[data-testid="start-optimization-btn"]').exists()).toBe(false)
      optimizerStore.$patch({
        status: "running",
        progress: { status: "running", percent: 48.7, elapsedMs: 65_300, metrics: { prunedBySuperBound: 987654 } },
      })
      await nextTick()
      expect(status.text()).toContain("正在优化")
      expect(status.text()).toContain("49%")
      expect(status.text()).toContain("01:05")
      expect(status.get('[role="progressbar"]').attributes("aria-valuenow")).toBe("49")
      expect(wrapper.text()).not.toMatch(/987654|剪枝|真实评分|exact-super-bound|任务规模预估/)
      await wrapper.get('[data-testid="cancel-optimization-btn"]').trigger("click")
      expect(cancel).toHaveBeenCalledOnce()
    } finally {
      wrapper.unmount()
    }
  })

  it("requires a set, confirms a solo run once, and reloads the active inventory before starting", async () => {
    const { wrapper, optimizerStore, inventoryStore, buildStore } = await mountWorkbenchWithStores()
    const start = () => wrapper.get('[data-testid="start-optimization-btn"]')
    const quick = wrapper.getComponent({ name: "WorkbenchQuickModals" })
    const run = vi.spyOn(optimizerStore, "run").mockResolvedValue(undefined)
    try {
      optimizerStore.fourPieceSetIds = []
      await nextTick()
      expect(start().attributes("disabled")).toBeDefined()
      expect(wrapper.get('[data-testid="optimizer-blocked-notice"]').text()).toContain("4 件套")
      optimizerStore.fourPieceSetIds = [firstSet.id]
      buildStore.buffPickerState = { teammateSlots: [null, null] }
      inventoryStore.store.driveDiscs = sampleDiscs("new")
      await nextTick()
      vi.mocked(inventoryStore.load).mockClear()
      await start().trigger("click")
      expect(quick.props("showEmptyTeamModal")).toBe(true)
      expect(run).not.toHaveBeenCalled()
      quick.vm.$emit("empty-team-continue")
      await flushPromises()
      expect(quick.props("showEmptyTeamModal")).toBe(false)
      expect(inventoryStore.load).toHaveBeenCalledOnce()
      expect(run).toHaveBeenCalledOnce()
      expect(run.mock.calls[0][2]).toMatchObject({ ownerId: "default", agentId: miyabi.id, driveDiscs: [] })
      await start().trigger("click")
      await flushPromises()
      expect(run).toHaveBeenCalledTimes(2)
      expect(quick.props("showEmptyTeamModal")).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it("does not start an old request if the agent changes while inventory is loading", async () => {
    const { wrapper, optimizerStore, inventoryStore, buildStore } = await mountWorkbenchWithStores()
    const run = vi.spyOn(optimizerStore, "run").mockResolvedValue(undefined)
    let finish!: () => void
    try {
      optimizerStore.fourPieceSetIds = [firstSet.id]
      inventoryStore.store.driveDiscs = sampleDiscs("late")
      buildStore.buffPickerState = { teammateSlots: [null, null] }
      await nextTick()
      vi.mocked(inventoryStore.load).mockImplementationOnce(() => new Promise(resolve => {
        finish = () => resolve(undefined)
      }))
      await wrapper.get('[data-testid="start-optimization-btn"]').trigger("click")
      wrapper.getComponent({ name: "WorkbenchQuickModals" }).vm.$emit("empty-team-continue")
      await nextTick()
      buildStore.agentId = dan.id
      finish()
      await flushPromises()
      expect(run).not.toHaveBeenCalled()
      expect(optimizerStore.error).toBeFalsy()
    } finally {
      wrapper.unmount()
    }
  })

  it("ignores resistance key order but recalculates when a resistance changes", async () => {
    const { wrapper, buildStore } = await mountWorkbenchWithStores()
    try {
      const calculate = vi.mocked(buildStore.calculate)
      const target = buildStore.targetConfig
      const resistances = Object.entries(target.resistanceByElement)
      expect(resistances.length).toBeGreaterThan(1)
      calculate.mockClear()
      target.resistanceByElement = Object.fromEntries(resistances.reverse())
      await nextTick()
      expect(calculate).not.toHaveBeenCalled()
      target.resistanceByElement.ice += 10
      await nextTick()
      expect(calculate).toHaveBeenCalledTimes(1)
      expect(calculate.mock.calls[0][1].damage.target.resistanceByElement.ice).toBe(target.resistanceByElement.ice)
    } finally {
      wrapper.unmount()
    }
  })

  it("recalculates when an equipped disc changes stats under the same id, ignoring warehouse labels", async () => {
    const { wrapper, buildStore, inventoryStore } = await mountWorkbenchWithStores(miyabi, { mode: "loadout", rank: 1 })
    try {
      const calculate = vi.mocked(buildStore.calculate)
      const disc = inventoryStore.store.driveDiscs[0]
      expect(calculate.mock.calls.at(-1)?.[1].driveDiscs[0]?.mainStat?.value).toBe(10)
      calculate.mockClear()
      disc.note = "仅供仓库查看"
      await nextTick()
      expect(calculate).not.toHaveBeenCalled()
      disc.mainStat.value = 25
      await nextTick()
      expect(calculate).toHaveBeenCalledTimes(1)
      expect(calculate.mock.calls[0][1].driveDiscs[0]).toMatchObject({ id: disc.id, mainStat: { value: 25 } })
    } finally {
      wrapper.unmount()
    }
  })

  it("does not equip a saved loadout from a different agent", async () => {
    const { wrapper, buildStore, inventoryStore } = await mountWorkbenchWithStores(miyabi, { mode: "loadout", rank: 1 })
    try {
      const getDiscs = () => wrapper.findAllComponents({ name: "DriveDiscSlotCard" }).map(card => card.props("disc")?.id)
      expect(getDiscs().filter(Boolean).sort()).toEqual(sampleDiscs("ok").map(disc => disc.id))
      inventoryStore.store.driveDiscLoadouts[0].agentId = dan.id
      await nextTick()
      expect(wrapper.text()).toContain("当前保存的套装不属于该角色")
      expect(getDiscs().filter(Boolean)).toEqual([])
      expect(buildStore.discMode).toBe("loadout")
      expect(vi.mocked(buildStore.calculate).mock.calls.at(-1)?.[1].driveDiscs).toEqual([])
    } finally {
      wrapper.unmount()
    }
  })

  it("offers the warehouse for an empty account and disables selection of a missing optimizer result", async () => {
    const { wrapper, buildStore } = await mountWorkbenchWithStores()
    try {
      expect(wrapper.get('[data-testid="workbench-goto-discs-btn"]').text()).toContain("前往驱动盘仓库")
      const modes = wrapper.get('[role="radiogroup"][aria-label="驱动盘方案来源"]').findAll('[role="radio"]')
      const optimized = modes.find(option => option.text().includes("优化结果"))!
      expect(optimized.attributes("disabled")).toBeDefined()
      expect(buildStore.discMode).toBe("manual")
      expect(wrapper.get('[data-testid="open-drive-disc-analysis"]').attributes("disabled")).toBeDefined()
    } finally {
      wrapper.unmount()
    }
  })

  it("opens comparison at the selected rank and closes it when changing to a custom panel", async () => {
    const { wrapper, buildStore } = await mountWorkbenchWithStores(miyabi, { mode: "optimized", rank: 2 })
    try {
      await wrapper.get('[data-testid="open-optimizer-comparison"]').trigger("click")
      await flushPromises()
      const comparison = wrapper.getComponent({ name: "OptimizerComparisonModal" })
      expect(comparison.props()).toMatchObject({ show: true, selectedRank: 2 })
      expect(comparison.props("schemes").map((item: any) => item.rank)).toEqual([2])
      expect(buildStore.discMode).toBe("optimized")
      setWorkbenchMode("customPanel", { broadcast: false })
      await nextTick()
      const visibleComparisons = () => wrapper.findAllComponents({ name: "OptimizerComparisonModal" })
        .filter(modal => modal.props("show"))
      expect(visibleComparisons()).toHaveLength(0)
      setWorkbenchMode("driveDisc", { broadcast: false })
      await flushPromises()
      expect(wrapper.find('[data-testid="open-optimizer-comparison"]').exists()).toBe(true)
      expect(visibleComparisons()).toHaveLength(0)
    } finally {
      wrapper.unmount()
      setWorkbenchMode("driveDisc", { broadcast: false })
    }
  })

  it.each([
    ["unresolved-priority", "请检查属性", ""],
    [null, "动态优化目标之外的错误", "动态优化目标之外的错误"],
  ] as const)("returns to damage mode and only clears the priority error code %s", async (errorCode, error, remaining) => {
    const { wrapper, optimizerStore } = await mountWorkbenchWithStores()
    try {
      optimizerStore.$patch({ objectiveMode: "priority", status: "error", errorCode, error })
      await nextTick()
      await wrapper.get('[data-testid="workbench-objective-mode-damage"]').trigger("click")
      expect(optimizerStore.objectiveMode).toBe("damage")
      expect(optimizerStore.error).toBe(remaining)
    } finally {
      wrapper.unmount()
    }
  })

  it("switches driveDisc and customPanel directly from workbench mode bar and forwards 4pc trigger runtime on import", async () => {
    const { wrapper, buildStore, inventoryStore, optimizerStore } = await mountWorkbenchWithStores(miyabi)
    const customPanelStore = useCustomPanelStore()
    const importSpy = vi.spyOn(customPanelStore, "importFromEquipped").mockResolvedValue(undefined as any)
    try {
      const discs = sampleDiscs("equipped")
      inventoryStore.store.driveDiscs = discs
      buildStore.manualDriveDiscIdsBySlot = Object.fromEntries(discs.map(d => [String(d.partition), d.id]))
      const fourPcId = `driveDisc4pc:${firstSet.id}.self`
      optimizerStore.fourPieceBuffMode = "manual"
      optimizerStore.fourPieceBuffRuntimeInputs = { [fourPcId]: { effects: { rule1: { coverage: 0.5 } } } }
      await nextTick()

      const modeBar = wrapper.get('[data-testid="workbench-mode-bar"]')
      await modeBar.findAll('[role="radio"]')[1].trigger("click")
      await flushPromises()
      await nextTick()
      expect(wrapper.find('[data-testid="workbench-mode-bar"]').exists()).toBe(true)

      const importButton = '[data-testid="custom-panel-import-equipped"]'
      await vi.waitFor(() => expect(wrapper.find(importButton).exists()).toBe(true), { timeout: 5000 })
      await wrapper.get(importButton).trigger("click")
      expect(importSpy).toHaveBeenCalledTimes(1)
      expect(importSpy.mock.calls[0][1]).toHaveLength(6)
      expect(importSpy.mock.calls[0][2]).toEqual({ [fourPcId]: { effects: { rule1: { coverage: 0.5 } } } })

      await modeBar.findAll('[role="radio"]')[0].trigger("click")
      await flushPromises()
      await nextTick()
      expect(wrapper.find('[data-testid="open-optimizer-config"]').exists()).toBe(true)
    } finally {
      wrapper.unmount()
      setWorkbenchMode("driveDisc", { broadcast: false })
    }
  })

  it("hides optimizer objective badges in custom panel mode and prevents stale agent objectives from leaking across agent switches", async () => {
    const { wrapper, buildStore, optimizerStore } = await mountWorkbenchWithStores(miyabi)
    try {
      optimizerStore.$patch({
        activeAgentId: "robin",
        objectiveMode: "priority",
        optimizationPriorities: [
          { type: "reach", stat: "atk", value: 3000 },
          { type: "maximize", stat: "energyRegen" },
        ],
      })
      await nextTick()
      // Optimizer belongs to robin while workbench shows miyabi -> must not leak robin's badges
      expect(wrapper.getComponent({ name: "WorkbenchResultColumn" }).props("objectiveBadges")).toBeNull()

      // When activeAgentId aligns with current agent in driveDisc mode -> badges appear
      optimizerStore.activeAgentId = buildStore.agentId
      await nextTick()
      const driveDiscBadges = wrapper.getComponent({ name: "WorkbenchResultColumn" }).props("objectiveBadges")
      expect(driveDiscBadges).toBeTruthy()
      expect(driveDiscBadges).toHaveProperty("atk")
      expect(isReadonly(driveDiscBadges)).toBe(true)
      expect(isReadonly(driveDiscBadges.atk)).toBe(true)
      expect(driveDiscBadges).toHaveProperty("energyRegen")

      // Switching to customPanel mode hides optimizer objective badges immediately
      setWorkbenchMode("customPanel", { broadcast: false })
      await flushPromises()
      await nextTick()
      expect(wrapper.getComponent({ name: "WorkbenchResultColumn" }).props("objectiveBadges")).toBeNull()
    } finally {
      wrapper.unmount()
      setWorkbenchMode("driveDisc", { broadcast: false })
    }
  })

  it("imports saved optimized discs (or manual fallback) and current agent's own 4pc triggers in customPanel mode even when optimizerStore holds another agent", async () => {
    const { wrapper, buildStore, inventoryStore, optimizerStore, catalogStore } = await mountWorkbenchWithStores(miyabi)
    const customPanelStore = useCustomPanelStore()
    const importSpy = vi.spyOn(customPanelStore, "importFromEquipped").mockResolvedValue(undefined as any)
    try {
      const discs = sampleDiscs("opt-saved")
      inventoryStore.store.driveDiscs = discs
      const fourPcId = `driveDisc4pc:${firstSet.id}.self`
      // Persist miyabi's own optimizer settings with 4pc coverage 0.25, while memory holds another agent (robin) with 0.9
      localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
        version: 4,
        currentAgentId: "robin",
        byAgent: {
          [miyabi.id]: {
            fourPieceBuffMode: "manual",
            fourPieceBuffRuntimeInputs: { [fourPcId]: { effects: { rule1: { coverage: 0.25 } } } },
            fourPieceBuffDefaultsVersion: 1,
            preferredFourPieceBuffDefaultsVersion: 1,
          },
        },
      }))
      // Persist miyabi's saved optimized results while optimizerStore in memory has no schemes and belongs to robin
      storeRankings({
        ["default::" + miyabi.id]: cachedRanking([{ rank: 1, score: 123456, driveDiscs: discs }], catalogStore.optimizerFingerprint),
      })

      optimizerStore.$patch({
        activeAgentId: "robin",
        resultSchemes: [],
        completedAgentId: "robin",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: { [fourPcId]: { effects: { rule1: { coverage: 0.9 } } } },
      })
      buildStore.discMode = "optimized"
      buildStore.selectedOptimizedRank = 1
      setWorkbenchMode("customPanel", { broadcast: false })
      await flushPromises()
      await nextTick()

      const importButton = '[data-testid="custom-panel-import-equipped"]'
      await vi.waitFor(() => expect(wrapper.find(importButton).exists()).toBe(true), { timeout: 5000 })
      await wrapper.get(importButton).trigger("click")
      expect(importSpy).toHaveBeenCalledTimes(1)
      expect(importSpy.mock.calls[0][1]).toHaveLength(6)
      expect(importSpy.mock.calls[0][2]).toEqual({
        [fourPcId]: { effects: { rule1: { coverage: 0.25 } } },
      })

      // If saved optimized results expire, falls back to manual discs instead of hiding import button
      localStorage.removeItem(RESULTS_KEY)
      buildStore.manualDriveDiscIdsBySlot = { "1": discs[0].id }
      await nextTick()
      await wrapper.get(importButton).trigger("click")
      expect(importSpy.mock.calls[1][1].map(disc => disc.id)).toEqual([discs[0].id])
    } finally {
      wrapper.unmount()
      localStorage.removeItem("zzz-calculator.webapp.optimizer.v1")
      localStorage.removeItem(RESULTS_KEY)
      setWorkbenchMode("driveDisc", { broadcast: false })
    }
  })
})
