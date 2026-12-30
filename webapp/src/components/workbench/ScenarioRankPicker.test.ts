import path from "node:path"
import { fileURLToPath } from "node:url"
import { markRaw, nextTick } from "vue"
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { loadCalculatorContext } from "../../../../backend/calculator.js"
import { buildMeta } from "@core/calculator-core.js"
import { toCalculatorDriveDisc } from "@core/drive-disc-core.js"
import { defaultCustomPanelValues } from "@core/customPanel-core.js"
import { driveDiscOptimizationInventoryFingerprint } from "@core/inventory-model.js"
import { useBuildStore } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import {
  optimizerCalculationInputFingerprint,
  optimizerSettingsFingerprint,
  useOptimizerStore,
} from "@/stores/optimizer"
import { captureDiscScenario, evaluateScenario, type ScenarioDraft } from "@/stores/scenario"
import { CALCULATION_SEMANTICS_VERSION } from "@/utils/calculationVersion"
import { cloneWorkerPayload } from "@/utils/optimizerPayload"
import { compareScenarios } from "@/utils/scenarioComparison"
import ScenarioRankPicker from "./ScenarioRankPicker.vue"

const RESULTS_KEY = "zzz-calculator.webapp.optimizer-results.v1"
const SETTINGS_KEY = "zzz-calculator.webapp.optimizer.v1"

const catalog = markRaw(await loadCalculatorContext(
  path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.."),
))
const meta = markRaw(buildMeta(catalog))
const example = catalog.examples.yeShunguang.input

let wrappers: Array<ReturnType<typeof mount>> = []

function makeSixDiscs(prefix: string, extraCritDmg = 0, ownerId = "default") {
  return example.driveDiscs.map((disc: any, index: number) => ({
    ...structuredClone(disc),
    id: `${prefix}-${index + 1}`,
    ownerId,
    partition: index + 1,
    subStats: [
      ...(disc.subStats ?? []).map((item: any) => ({ ...item })),
      ...(index === 0 && extraCritDmg > 0 ? [{ stat: "critDmg", value: extraCritDmg }] : []),
    ],
  }))
}

function completedSettingsFor(optimizer: ReturnType<typeof useOptimizerStore>, overrides: Record<string, any> = {}) {
  return {
    ...cloneWorkerPayload(optimizer.settings),
    algorithm: "exact-super-bound",
    enableUpperBoundPruning: true,
    ...overrides,
  }
}

function calcFingerprintFor(build: ReturnType<typeof useBuildStore>) {
  return optimizerCalculationInputFingerprint(build.buildInput(catalog, meta, []))
}

function setupStores(ownerId = "default", agentId = example.agentId, wEngineId = example.wEngineId) {
  const catalogStore = useCatalogStore()
  catalogStore.catalog = catalog
  catalogStore.meta = meta
  catalogStore.error = ""

  const buildStore = useBuildStore()
  buildStore.applyAgentConfig(agentId, meta, { wEngineId })

  const inventoryStore = useInventoryStore()
  inventoryStore.store = {
    version: 1,
    currentOwnerId: ownerId,
    owners: [{ id: ownerId, label: ownerId }],
    driveDiscs: [],
    driveDiscLoadouts: [],
    imports: [],
  } as any

  const optimizerStore = useOptimizerStore()
  const agent = catalogStore.agents.find((item: any) => item.id === agentId)
  optimizerStore.initialize(catalog, agent)
  optimizerStore.setCatalogFingerprint(catalogStore.optimizerFingerprint)

  return { catalogStore, buildStore, inventoryStore, optimizerStore, agent }
}

function mountPicker(initial: ScenarioDraft, inventoryReady = true) {
  const wrapper = mount(ScenarioRankPicker, {
    attachTo: document.body,
    global: {
      stubs: {
        transition: false,
      },
    },
    props: { initial, inventoryReady },
  })
  wrappers.push(wrapper)
  return wrapper
}

beforeEach(() => {
  setActivePinia(createPinia())
  localStorage.removeItem(RESULTS_KEY)
  localStorage.removeItem(SETTINGS_KEY)
})

afterEach(() => {
  for (const wrapper of wrappers) wrapper.unmount()
  wrappers = []
  document.body.innerHTML = ""
  vi.restoreAllMocks()
  localStorage.removeItem(RESULTS_KEY)
  localStorage.removeItem(SETTINGS_KEY)
})

describe("ScenarioRankPicker", () => {
  it("lists valid in-memory damage ranks, emits select(draft, rank) only with full discs and current 4pc triggers, and supports comparing #1 vs #3 without side effects", async () => {
    const { catalogStore, buildStore, inventoryStore, optimizerStore } = setupStores()
    const rank1Discs = makeSixDiscs("r1", 9.6)
    const rank2Discs = makeSixDiscs("r2", 4.8)
    const rank3Discs = makeSixDiscs("r3", 0)
    inventoryStore.store!.driveDiscs = [...rank1Discs, ...rank2Discs, ...rank3Discs]

    const fourPcId = `driveDisc4pc:${example.driveDiscs[0].setId}.self`
    const fourPcRuntime = { effects: { effect_n3x8p5rw: { coverage: 0.6 } } }
    optimizerStore.setFourPieceBuffMode("manual")
    optimizerStore.setFourPieceBuffRuntimeInputs({ [fourPcId]: fourPcRuntime })

    const completedSettings = completedSettingsFor(optimizerStore)
    optimizerStore.$patch({
      resultsAreProvisional: false,
      completedOwnerId: "default",
      completedAgentId: example.agentId,
      catalogFingerprint: catalogStore.optimizerFingerprint,
      completedSettings,
      completedSettingsFingerprint: optimizerSettingsFingerprint(completedSettings),
      completedInventoryFingerprint: driveDiscOptimizationInventoryFingerprint(inventoryStore.store, {
        ownerId: "default",
        agentId: example.agentId,
      }),
      completedCalculationInputFingerprint: calcFingerprintFor(buildStore),
      resultSchemes: [
        { rank: 1, score: 520000, driveDiscs: rank1Discs },
        { rank: 2, score: 505000, driveDiscs: rank2Discs },
        { rank: 3, score: 490000, driveDiscs: rank3Discs },
      ],
    })

    buildStore.discMode = "optimized"
    buildStore.selectedOptimizedRank = 2
    const initial = captureDiscScenario(buildStore, "default", rank2Discs)
    const initialBefore = JSON.stringify(initial)
    const buildBefore = JSON.stringify(buildStore.$state)
    const optimizerBefore = JSON.stringify(optimizerStore.$state)
    const inventoryBefore = JSON.stringify(inventoryStore.store)
    const writes = vi.spyOn(Storage.prototype, "setItem")

    const wrapper = mountPicker(initial, true)
    await nextTick()

    const btn1 = document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-1"]')
    const btn2 = document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-2"]')
    const btn3 = document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-3"]')
    expect(btn1).toBeTruthy()
    expect(btn2).toBeTruthy()
    expect(btn3).toBeTruthy()
    expect(btn1!.textContent).toContain("背包最优")
    expect(btn2!.textContent).toContain("当前")
    expect(btn3!.textContent).toContain("达最优 94.2%")
    expect(document.body.querySelector('[data-testid="scenario-rank-stale"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="scenario-missing-rank1"]')).toBeNull()

    btn1!.click()
    btn3!.click()
    await nextTick()

    const selected = wrapper.emitted("select")
    expect(selected).toHaveLength(2)
    expect(wrapper.emitted("close")).toBeUndefined()

    const [draft1, emittedRank1] = selected![0] as [ScenarioDraft, number]
    const [draft3, emittedRank3] = selected![1] as [ScenarioDraft, number]
    expect(emittedRank1).toBe(1)
    expect(emittedRank3).toBe(3)
    // Must not stuff selected rank into draft.build
    expect(draft1.build.selectedOptimizedRank).toBe(2)
    expect(draft3.build.selectedOptimizedRank).toBe(2)
    expect(draft1.ownerId).toBe("default")
    expect(draft1.source.kind).toBe("driveDisc")
    expect(draft3.source.kind).toBe("driveDisc")
    if (draft1.source.kind !== "driveDisc" || draft3.source.kind !== "driveDisc") throw new Error("expected driveDisc")

    expect(draft1.source.slots.map(d => d?.id)).toEqual(rank1Discs.map((d: any) => d.id))
    expect(draft1.source.slots[0]?.subStats).toEqual(toCalculatorDriveDisc(rank1Discs[0]).subStats)
    expect(draft1.source.runtimeInputs).toEqual({ [fourPcId]: fourPcRuntime })
    expect(draft3.source.slots.map(d => d?.id)).toEqual(rank3Discs.map((d: any) => d.id))
    expect(draft3.source.runtimeInputs).toEqual({ [fourPcId]: fourPcRuntime })

    // Verify #1 vs #3 can be evaluated and compared directly
    const snap1 = await evaluateScenario(draft1, catalogStore)
    const snap3 = await evaluateScenario(draft3, catalogStore)
    expect(snap1.status).toBe("ready")
    expect(snap3.status).toBe("ready")
    const comparison = compareScenarios(snap1, snap3, {
      ownerId: "default",
      agentId: example.agentId,
      catalogFingerprint: catalogStore.optimizerFingerprint,
    })
    expect(comparison.allowDelta).toBe(true)
    expect(comparison.total).toBeTruthy()
    expect(comparison.total!.delta!).toBeLessThan(0)

    // Zero side effects on initial draft, build, optimizer, inventory, or localStorage
    expect(JSON.stringify(initial)).toBe(initialBefore)
    expect(JSON.stringify(buildStore.$state)).toBe(buildBefore)
    expect(JSON.stringify(optimizerStore.$state)).toBe(optimizerBefore)
    expect(JSON.stringify(inventoryStore.store)).toBe(inventoryBefore)
    expect(writes).not.toHaveBeenCalled()

    // Explicit close button emits close
    document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-close"]')!.click()
    await nextTick()
    expect(wrapper.emitted("close")).toHaveLength(1)
  })

  it("validates cached rankings read-only via readValidOptimizerResults when entered directly from custom panel mode without mutating optimizerStore", async () => {
    const { catalogStore, buildStore, inventoryStore } = setupStores()
    const rank1Discs = makeSixDiscs("cp1", 9.6)
    const rank2Discs = makeSixDiscs("cp2", 0)
    inventoryStore.store!.driveDiscs = [...rank1Discs, ...rank2Discs]

    const fourPcId = `driveDisc4pc:${example.driveDiscs[0].setId}.self`
    const savedRuntime = { effects: { effect_n3x8p5rw: { coverage: 0.45 } } }
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({
      version: 4,
      currentAgentId: "zhu_yuan",
      byAgent: {
        [example.agentId]: {
          algorithm: "exact-super-bound",
          fourPieceSetIds: [example.driveDiscs[0].setId],
          fourPieceSetSource: "manual",
          twoPieceSetIds: [],
          twoPieceSetSource: "manual",
          fourPieceBuffMode: "manual",
          fourPieceBuffRuntimeInputs: { [fourPcId]: savedRuntime },
          fourPieceBuffDefaultsVersion: 1,
          preferredFourPieceBuffDefaultsVersion: 1,
          mainStatLimits: { "4": [], "5": [], "6": [] },
          minimums: {},
          minimumDefaultsVersion: 2,
          minimumPercentUnit: "percent",
        },
      },
    }))

    const completedSettings = {
      algorithm: "exact-super-bound",
      enableUpperBoundPruning: true,
      objectiveMode: "damage",
      optimizationPriorities: [],
      fourPieceSetIds: [example.driveDiscs[0].setId],
      twoPieceSetIds: [],
      fourPieceBuffMode: "manual",
      fourPieceBuffRuntimeInputs: { [fourPcId]: savedRuntime },
      mainStatLimits: { "4": [], "5": [], "6": [] },
      minimums: {},
    }
    localStorage.setItem(RESULTS_KEY, JSON.stringify({
      version: 2,
      entries: {
        [`default::${example.agentId}`]: {
          savedAt: "2026-12-30T09:30:00.000Z",
          calculationSemanticsVersion: CALCULATION_SEMANTICS_VERSION,
          catalogFingerprint: catalogStore.optimizerFingerprint,
          completedSettings,
          completedSettingsFingerprint: optimizerSettingsFingerprint(completedSettings),
          completedInventoryFingerprint: driveDiscOptimizationInventoryFingerprint(inventoryStore.store, {
            ownerId: "default",
            agentId: example.agentId,
          }),
          completedCalculationInputFingerprint: calcFingerprintFor(buildStore),
          resultSchemes: [
            { rank: 1, score: 510000, driveDiscs: rank1Discs },
            { rank: 2, score: 485000, driveDiscs: rank2Discs },
          ],
        },
      },
    }))

    // Simulate uninitialized / different-agent optimizerStore (direct entry into customPanel)
    const optimizerStore = useOptimizerStore()
    optimizerStore.$reset()
    optimizerStore.activeAgentId = "zhu_yuan"
    optimizerStore.completedOwnerId = "default"
    optimizerStore.completedAgentId = "zhu_yuan"
    optimizerStore.catalogFingerprint = catalogStore.optimizerFingerprint
    optimizerStore.resultSchemes = [{ rank: 1, score: 999999, driveDiscs: rank1Discs }]
    const optimizerBefore = JSON.stringify(optimizerStore.$state)
    const writes = vi.spyOn(Storage.prototype, "setItem")

    const panel = defaultCustomPanelValues(catalog, example)
    const initial: ScenarioDraft = {
      ownerId: "default",
      build: captureDiscScenario(buildStore, "default", []).build,
      source: {
        kind: "customPanel",
        record: {
          panel,
          fourPieceSetId: "",
          twoPieceSetId: "",
          mainStats: {},
          fourPieceRuntimeInputs: {},
          lastAnomalySourceSnapshot: null,
        },
      },
    }

    const wrapper = mountPicker(initial, true)
    await nextTick()

    expect(document.body.textContent).not.toContain("999,999")
    const btn1 = document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-1"]')
    const btn2 = document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-2"]')
    expect(btn1).toBeTruthy()
    expect(btn2).toBeTruthy()
    expect(btn1!.textContent).toContain("510,000")
    expect(btn1!.textContent).toContain("背包最优")
    expect(document.body.querySelector('[data-testid="scenario-rank-stale"]')).toBeNull()

    btn2!.click()
    await nextTick()

    const emitted = wrapper.emitted("select")
    expect(emitted).toHaveLength(1)
    const [draft, rank] = emitted![0] as [ScenarioDraft, number]
    expect(rank).toBe(2)
    expect(draft.source.kind).toBe("driveDisc")
    if (draft.source.kind !== "driveDisc") throw new Error("expected driveDisc")
    expect(draft.source.slots.map(d => d?.id)).toEqual(rank2Discs.map((d: any) => d.id))
    expect(draft.source.runtimeInputs).toEqual({ [fourPcId]: savedRuntime })
    expect(JSON.stringify(optimizerStore.$state)).toBe(optimizerBefore)
    expect(writes).not.toHaveBeenCalled()
  })

  it("rejects provisional, cross-owner, cross-agent, expired-catalog, outdated-version, invalidated-disc, and unready-inventory rankings", async () => {
    const { catalogStore, buildStore, inventoryStore, optimizerStore } = setupStores()
    const discs = makeSixDiscs("sec", 4.8)
    inventoryStore.store!.driveDiscs = discs
    const initial = captureDiscScenario(buildStore, "default", discs)

    const completedSettings = completedSettingsFor(optimizerStore)
    const validCacheEntry = {
      savedAt: "2026-12-30T09:00:00.000Z",
      calculationSemanticsVersion: CALCULATION_SEMANTICS_VERSION,
      catalogFingerprint: catalogStore.optimizerFingerprint,
      completedSettings,
      completedSettingsFingerprint: optimizerSettingsFingerprint(completedSettings),
      completedInventoryFingerprint: driveDiscOptimizationInventoryFingerprint(inventoryStore.store, {
        ownerId: "default",
        agentId: example.agentId,
      }),
      completedCalculationInputFingerprint: calcFingerprintFor(buildStore),
      resultSchemes: [{ rank: 1, score: 500000, driveDiscs: discs }],
    }

    // 1. Provisional in-memory run must be rejected even if a saved cache exists
    localStorage.setItem(RESULTS_KEY, JSON.stringify({
      version: 2,
      entries: { [`default::${example.agentId}`]: validCacheEntry },
    }))
    optimizerStore.$patch({
      resultsAreProvisional: true,
      completedOwnerId: "default",
      completedAgentId: example.agentId,
      catalogFingerprint: catalogStore.optimizerFingerprint,
      resultSchemes: [{ rank: 1, score: 450000, driveDiscs: discs }],
    })
    let wrapper = mountPicker(initial, true)
    await nextTick()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="scenario-rank-empty"]')?.textContent).toContain("临时排名")
    wrapper.unmount()

    // 2. Different account in memory and cache
    optimizerStore.resultsAreProvisional = false
    optimizerStore.completedOwnerId = "other-account"
    localStorage.setItem(RESULTS_KEY, JSON.stringify({
      version: 2,
      entries: { [`other-account::${example.agentId}`]: validCacheEntry },
    }))
    wrapper = mountPicker(initial, true)
    await nextTick()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="scenario-rank-empty"]')).toBeTruthy()
    wrapper.unmount()

    // 3. Different agent in memory and cache
    optimizerStore.completedOwnerId = "default"
    optimizerStore.completedAgentId = "zhu_yuan"
    localStorage.setItem(RESULTS_KEY, JSON.stringify({
      version: 2,
      entries: { [`default::zhu_yuan`]: validCacheEntry },
    }))
    wrapper = mountPicker(initial, true)
    await nextTick()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeNull()
    wrapper.unmount()

    // 4. Expired catalog fingerprint
    optimizerStore.completedAgentId = example.agentId
    optimizerStore.catalogFingerprint = "catalog:outdated"
    localStorage.setItem(RESULTS_KEY, JSON.stringify({
      version: 2,
      entries: { [`default::${example.agentId}`]: { ...validCacheEntry, catalogFingerprint: "catalog:outdated" } },
    }))
    wrapper = mountPicker(initial, true)
    await nextTick()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeNull()
    wrapper.unmount()

    // 5. Outdated calculation semantics version in cache (with empty memory)
    optimizerStore.resultSchemes = []
    localStorage.setItem(RESULTS_KEY, JSON.stringify({
      version: 2,
      entries: { [`default::${example.agentId}`]: { ...validCacheEntry, calculationSemanticsVersion: CALCULATION_SEMANTICS_VERSION - 1 } },
    }))
    wrapper = mountPicker(initial, true)
    await nextTick()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeNull()
    wrapper.unmount()

    // 6. Disc content modified in live inventory
    localStorage.setItem(RESULTS_KEY, JSON.stringify({
      version: 2,
      entries: { [`default::${example.agentId}`]: validCacheEntry },
    }))
    inventoryStore.store!.driveDiscs = discs.map((disc: any, i: number) => (
      i === 0 ? { ...disc, subStats: [...disc.subStats, { stat: "atkFlat", value: 19 }] } : disc
    ))
    wrapper = mountPicker(initial, true)
    await nextTick()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeNull()
    wrapper.unmount()

    // 7. Inventory not ready
    inventoryStore.store!.driveDiscs = discs
    wrapper = mountPicker(initial, false)
    await nextTick()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="scenario-rank-empty"]')?.textContent).toContain("库存尚未就绪")
  })

  it("preserves priority target achievement, unmet summary, and first deciding factor explanations", async () => {
    const { catalogStore, buildStore, inventoryStore, optimizerStore } = setupStores()
    const rank1Discs = makeSixDiscs("p1", 0)
    const rank2Discs = makeSixDiscs("p2", 4.8)
    inventoryStore.store!.driveDiscs = [...rank1Discs, ...rank2Discs]

    const priorities = [
      { type: "maximize" as const, stat: "energyRegen" },
      { type: "reach" as const, stat: "hp", value: 26000 },
      { type: "output" as const },
    ]
    optimizerStore.applyAdvancedSettings({
      objectiveMode: "priority",
      objectiveModeSource: "manual",
      optimizationPriorities: priorities,
      prioritiesSource: "manual",
      fourPieceBuffMode: optimizerStore.fourPieceBuffMode,
      fourPieceBuffRuntimeInputs: optimizerStore.fourPieceBuffRuntimeInputs,
      mainStatLimits: optimizerStore.mainStatLimits,
      minimums: optimizerStore.minimums,
    })

    const completedSettings = completedSettingsFor(optimizerStore, {
      objectiveMode: "priority",
      optimizationPriorities: priorities,
    })
    optimizerStore.$patch({
      resultsAreProvisional: false,
      completedOwnerId: "default",
      completedAgentId: example.agentId,
      catalogFingerprint: catalogStore.optimizerFingerprint,
      completedSettings,
      completedSettingsFingerprint: optimizerSettingsFingerprint(completedSettings),
      completedInventoryFingerprint: driveDiscOptimizationInventoryFingerprint(inventoryStore.store, {
        ownerId: "default",
        agentId: example.agentId,
      }),
      completedCalculationInputFingerprint: calcFingerprintFor(buildStore),
      resultSchemes: [
        {
          rank: 1,
          score: 131000,
          rankingValues: [1.98, 0, 24261, 131000],
          objectiveValues: { hp: 24261, energyRegen: 1.98 },
          driveDiscs: rank1Discs,
        },
        {
          rank: 2,
          score: 140000,
          rankingValues: [1.92, 1, 0, 140000],
          objectiveValues: { hp: 26362, energyRegen: 1.92 },
          driveDiscs: rank2Discs,
        },
      ],
    })

    const initial = captureDiscScenario(buildStore, "default", rank1Discs)
    mountPicker(initial, true)
    await nextTick()

    const summary = document.body.querySelector('[data-testid="scenario-rank-unmet-summary"]')
    expect(summary).toBeTruthy()
    expect(summary!.textContent).toContain("首套未全达标")
    expect(summary!.textContent).toContain("第 2 套")
    expect(summary!.textContent).not.toContain("背包无解")

    const btn1 = document.body.querySelector<HTMLElement>('[data-testid="scenario-rank-1"]')!
    const btn2 = document.body.querySelector<HTMLElement>('[data-testid="scenario-rank-2"]')!
    expect(btn1.querySelector(".rank-badge")?.textContent).toContain("生命差")
    expect(btn1.querySelector(".rank-badge")?.getAttribute("title")).toContain("首套")
    expect(btn2.querySelector(".rank-badge")?.textContent).toContain("回能低")
    expect(btn2.querySelector(".rank-badge")?.getAttribute("title")).toContain("首个差异")
    expect(btn2.querySelector(".is-met")?.textContent).toContain("✓")
  })

  it("shows missing rank 1 notice, preserves original surviving ranks (#2 and #3), and suppresses optimal badges", async () => {
    const { catalogStore, buildStore, inventoryStore, optimizerStore } = setupStores()
    const deletedRank1Discs = makeSixDiscs("gone1", 9.6)
    const rank2Discs = makeSixDiscs("keep2", 4.8)
    const rank3Discs = makeSixDiscs("keep3", 0)
    inventoryStore.store!.driveDiscs = [...rank2Discs, ...rank3Discs]

    const completedSettings = completedSettingsFor(optimizerStore)
    optimizerStore.$patch({
      resultsAreProvisional: false,
      completedOwnerId: "default",
      completedAgentId: example.agentId,
      catalogFingerprint: catalogStore.optimizerFingerprint,
      completedSettings,
      completedSettingsFingerprint: optimizerSettingsFingerprint(completedSettings),
      completedInventoryFingerprint: driveDiscOptimizationInventoryFingerprint(inventoryStore.store, {
        ownerId: "default",
        agentId: example.agentId,
      }),
      completedCalculationInputFingerprint: calcFingerprintFor(buildStore),
      resultSchemes: [
        { rank: 1, score: 520000, driveDiscs: deletedRank1Discs },
        { rank: 2, score: 500000, driveDiscs: rank2Discs },
        { rank: 3, score: 480000, driveDiscs: rank3Discs },
      ],
    })

    const initial = captureDiscScenario(buildStore, "default", rank2Discs)
    const wrapper = mountPicker(initial, true)
    await nextTick()

    expect(document.body.querySelector('[data-testid="scenario-missing-rank1"]')).toBeTruthy()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeNull()
    const btn2 = document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-2"]')
    const btn3 = document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-3"]')
    expect(btn2).toBeTruthy()
    expect(btn3).toBeTruthy()
    expect(btn2!.textContent).toContain("缺少第 1 名基准")
    expect(document.body.textContent).not.toContain("背包最优")
    expect(document.body.textContent).not.toContain("目标最优")

    btn3!.click()
    await nextTick()
    const emitted = wrapper.emitted("select")
    expect(emitted).toHaveLength(1)
    const [draft, rank] = emitted![0] as [ScenarioDraft, number]
    expect(rank).toBe(3)
    expect(draft.source.kind === "driveDisc" && draft.source.slots.map(d => d?.id)).toEqual(rank3Discs.map((d: any) => d.id))
  })

  it("explicitly labels scores as last-optimization scores and suppresses optimal badges when conditions changed", async () => {
    const { catalogStore, buildStore, inventoryStore, optimizerStore } = setupStores()
    const rank1Discs = makeSixDiscs("stale1", 9.6)
    const rank2Discs = makeSixDiscs("stale2", 0)
    inventoryStore.store!.driveDiscs = [...rank1Discs, ...rank2Discs]

    const completedSettings = completedSettingsFor(optimizerStore)
    const originalCalcFp = calcFingerprintFor(buildStore)
    optimizerStore.$patch({
      resultsAreProvisional: false,
      completedOwnerId: "default",
      completedAgentId: example.agentId,
      catalogFingerprint: catalogStore.optimizerFingerprint,
      completedSettings,
      completedSettingsFingerprint: optimizerSettingsFingerprint(completedSettings),
      completedInventoryFingerprint: driveDiscOptimizationInventoryFingerprint(inventoryStore.store, {
        ownerId: "default",
        agentId: example.agentId,
      }),
      completedCalculationInputFingerprint: originalCalcFp,
      resultSchemes: [
        { rank: 1, score: 520000, driveDiscs: rank1Discs },
        { rank: 2, score: 495000, driveDiscs: rank2Discs },
      ],
    })

    // Change build condition (cinema level) after optimization completed
    buildStore.cinemaLevel = (buildStore.cinemaLevel === 0 ? 1 : 0)
    const initial = captureDiscScenario(buildStore, "default", rank1Discs)

    const wrapper = mountPicker(initial, true)
    await nextTick()

    const staleBanner = document.body.querySelector('[data-testid="scenario-rank-stale"]')
    expect(staleBanner).toBeTruthy()
    expect(staleBanner!.textContent).toContain("上次优化分数")
    expect(document.body.textContent).not.toContain("背包最优")
    expect(document.body.textContent).not.toContain("达最优")

    // Still selectable: generates draft based on current initial build + rank 2 discs
    document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-2"]')!.click()
    await nextTick()
    const emitted = wrapper.emitted("select")
    expect(emitted).toHaveLength(1)
    const [draft, rank] = emitted![0] as [ScenarioDraft, number]
    expect(rank).toBe(2)
    expect(draft.build.cinemaLevel).toBe(initial.build.cinemaLevel)
  })

  it("supports keyboard navigation across rank buttons (ArrowDown, ArrowUp, Home, End)", async () => {
    const { catalogStore, buildStore, inventoryStore, optimizerStore } = setupStores()
    const rank1Discs = makeSixDiscs("kb1", 9.6)
    const rank2Discs = makeSixDiscs("kb2", 4.8)
    const rank3Discs = makeSixDiscs("kb3", 0)
    inventoryStore.store!.driveDiscs = [...rank1Discs, ...rank2Discs, ...rank3Discs]

    const completedSettings = completedSettingsFor(optimizerStore)
    optimizerStore.$patch({
      resultsAreProvisional: false,
      completedOwnerId: "default",
      completedAgentId: example.agentId,
      catalogFingerprint: catalogStore.optimizerFingerprint,
      completedSettings,
      completedSettingsFingerprint: optimizerSettingsFingerprint(completedSettings),
      completedInventoryFingerprint: driveDiscOptimizationInventoryFingerprint(inventoryStore.store, {
        ownerId: "default",
        agentId: example.agentId,
      }),
      completedCalculationInputFingerprint: calcFingerprintFor(buildStore),
      resultSchemes: [
        { rank: 1, score: 520000, driveDiscs: rank1Discs },
        { rank: 2, score: 505000, driveDiscs: rank2Discs },
        { rank: 3, score: 490000, driveDiscs: rank3Discs },
      ],
    })

    const initial = captureDiscScenario(buildStore, "default", rank1Discs)
    mountPicker(initial, true)
    await nextTick()
    await nextTick()

    const btn1 = document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-1"]')!
    const btn2 = document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-2"]')!
    const btn3 = document.body.querySelector<HTMLButtonElement>('[data-testid="scenario-rank-3"]')!
    const list = document.body.querySelector<HTMLElement>(".rank-list")!

    btn1.focus()
    expect(document.activeElement).toBe(btn1)

    list.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }))
    expect(document.activeElement).toBe(btn2)

    list.dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }))
    expect(document.activeElement).toBe(btn3)

    list.dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }))
    expect(document.activeElement).toBe(btn1)

    list.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }))
    expect(document.activeElement).toBe(btn3)
  })

  it("hides met checkmarks and unmet gap text in priority stat cells when conditions changed", async () => {
    const { catalogStore, buildStore, inventoryStore, optimizerStore } = setupStores()
    const rank1Discs = makeSixDiscs("sp1", 0)
    const rank2Discs = makeSixDiscs("sp2", 4.8)
    inventoryStore.store!.driveDiscs = [...rank1Discs, ...rank2Discs]

    const priorities = [
      { type: "maximize" as const, stat: "energyRegen" },
      { type: "reach" as const, stat: "hp", value: 26000 },
      { type: "output" as const },
    ]
    optimizerStore.applyAdvancedSettings({
      objectiveMode: "priority",
      objectiveModeSource: "manual",
      optimizationPriorities: priorities,
      prioritiesSource: "manual",
      fourPieceBuffMode: optimizerStore.fourPieceBuffMode,
      fourPieceBuffRuntimeInputs: optimizerStore.fourPieceBuffRuntimeInputs,
      mainStatLimits: optimizerStore.mainStatLimits,
      minimums: optimizerStore.minimums,
    })

    const completedSettings = completedSettingsFor(optimizerStore, {
      objectiveMode: "priority",
      optimizationPriorities: priorities,
    })
    const originalCalcFp = calcFingerprintFor(buildStore)
    optimizerStore.$patch({
      resultsAreProvisional: false,
      completedOwnerId: "default",
      completedAgentId: example.agentId,
      catalogFingerprint: catalogStore.optimizerFingerprint,
      completedSettings,
      completedSettingsFingerprint: optimizerSettingsFingerprint(completedSettings),
      completedInventoryFingerprint: driveDiscOptimizationInventoryFingerprint(inventoryStore.store, {
        ownerId: "default",
        agentId: example.agentId,
      }),
      completedCalculationInputFingerprint: originalCalcFp,
      resultSchemes: [
        {
          rank: 1,
          score: 131000,
          rankingValues: [1.98, 0, 24261, 131000],
          objectiveValues: { hp: 24261, energyRegen: 1.98 },
          driveDiscs: rank1Discs,
        },
        {
          rank: 2,
          score: 140000,
          rankingValues: [1.92, 1, 0, 140000],
          objectiveValues: { hp: 26362, energyRegen: 1.92 },
          driveDiscs: rank2Discs,
        },
      ],
    })

    // Sanity check before conditions change: met checkmark and gap text exist
    const freshInitial = captureDiscScenario(buildStore, "default", rank1Discs)
    const freshWrapper = mountPicker(freshInitial, true)
    await nextTick()
    expect(document.body.querySelector('[data-testid="scenario-rank-unmet-summary"]')).toBeTruthy()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"] .rank-stat-gap')?.textContent).toContain("差 1,739")
    expect(document.body.querySelector('[data-testid="scenario-rank-2"] .is-met')?.textContent).toContain("✓")
    freshWrapper.unmount()

    // Mutate build condition so conditionsChanged becomes true
    buildStore.cinemaLevel = buildStore.cinemaLevel === 0 ? 1 : 0
    const staleInitial = captureDiscScenario(buildStore, "default", rank1Discs)
    mountPicker(staleInitial, true)
    await nextTick()

    expect(document.body.querySelector('[data-testid="scenario-rank-stale"]')).toBeTruthy()
    expect(document.body.querySelector('[data-testid="scenario-rank-unmet-summary"]')).toBeNull()

    const btn1 = document.body.querySelector<HTMLElement>('[data-testid="scenario-rank-1"]')!
    const btn2 = document.body.querySelector<HTMLElement>('[data-testid="scenario-rank-2"]')!
    // Raw saved values stay visible, but met ✓ / gap / is-met / is-unmet are all suppressed
    expect(btn1.textContent).toContain("24,261")
    expect(btn2.textContent).toContain("26,362")
    expect(document.body.querySelector(".is-met")).toBeNull()
    expect(document.body.querySelector(".is-unmet")).toBeNull()
    expect(document.body.querySelector(".rank-stat-gap")).toBeNull()
    expect(btn1.textContent).not.toContain("✓")
    expect(btn2.textContent).not.toContain("✓")
    expect(btn1.textContent).not.toContain("差 ")
    expect(btn2.textContent).not.toContain("差 ")
    expect(btn1.querySelector(".rank-badge")?.textContent).toBe("上次优化")
    expect(btn2.querySelector(".rank-badge")?.textContent).toBe("上次优化")
  })

  it("blocks reading old memory and cached rankings when optimizer isBusy before provisional preview arrives", async () => {
    const { catalogStore, buildStore, inventoryStore, optimizerStore } = setupStores()
    const discs = makeSixDiscs("busy", 4.8)
    inventoryStore.store!.driveDiscs = discs
    const initial = captureDiscScenario(buildStore, "default", discs)

    const completedSettings = completedSettingsFor(optimizerStore)
    const validEntry = {
      savedAt: "2026-12-30T09:00:00.000Z",
      calculationSemanticsVersion: CALCULATION_SEMANTICS_VERSION,
      catalogFingerprint: catalogStore.optimizerFingerprint,
      completedSettings,
      completedSettingsFingerprint: optimizerSettingsFingerprint(completedSettings),
      completedInventoryFingerprint: driveDiscOptimizationInventoryFingerprint(inventoryStore.store, {
        ownerId: "default",
        agentId: example.agentId,
      }),
      completedCalculationInputFingerprint: calcFingerprintFor(buildStore),
      resultSchemes: [{ rank: 1, score: 500000, driveDiscs: discs }],
    }
    localStorage.setItem(RESULTS_KEY, JSON.stringify({
      version: 2,
      entries: { [`default::${example.agentId}`]: validEntry },
    }))
    optimizerStore.$patch({
      resultsAreProvisional: false,
      completedOwnerId: "default",
      completedAgentId: example.agentId,
      catalogFingerprint: catalogStore.optimizerFingerprint,
      completedSettings,
      completedSettingsFingerprint: validEntry.completedSettingsFingerprint,
      completedInventoryFingerprint: validEntry.completedInventoryFingerprint,
      completedCalculationInputFingerprint: validEntry.completedCalculationInputFingerprint,
      resultSchemes: validEntry.resultSchemes,
    })

    for (const busyStatus of ["estimating", "preparing", "running", "cancelling"] as const) {
      optimizerStore.status = busyStatus
      optimizerStore.resultsAreProvisional = false
      const wrapper = mountPicker(initial, true)
      await nextTick()
      expect(optimizerStore.isBusy).toBe(true)
      expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeNull()
      expect(document.body.querySelector('[data-testid="scenario-rank-empty"]')?.textContent).toContain("优化进行中")
      wrapper.unmount()
    }

    // Even when memory resultSchemes is empty (fresh run before first preview), must not fall back to cached rankings
    optimizerStore.resultSchemes = []
    optimizerStore.status = "running"
    optimizerStore.resultsAreProvisional = false
    const freshRunWrapper = mountPicker(initial, true)
    await nextTick()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="scenario-rank-empty"]')?.textContent).toContain("优化进行中")
    freshRunWrapper.unmount()

    // Once done, valid cached/memory ranking becomes readable again
    optimizerStore.status = "done"
    mountPicker(initial, true)
    await nextTick()
    expect(document.body.querySelector('[data-testid="scenario-rank-1"]')).toBeTruthy()
  })
})
