import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { reactive } from "vue"
import { useOptimizerStore } from "@/stores/optimizer"
import { useCatalogStore } from "@/stores/catalog"

class MockWorker {
  static instances: MockWorker[] = []
  static throwOnPostMessage = false
  onmessage: ((event: { data: any }) => void) | null = null
  onerror: ((event: { message: string }) => void) | null = null
  messages: any[] = []
  terminated = false

  constructor() {
    MockWorker.instances.push(this)
  }

  postMessage(message: any) {
    if (MockWorker.throwOnPostMessage) {
      throw new Error("could not be cloned")
    }
    this.messages.push(message)
  }

  terminate() {
    this.terminated = true
  }

  emit(message: any) {
    this.onmessage?.({ data: message })
  }

  fail(message = "worker failed") {
    this.onerror?.({ message })
  }
}

const catalog = { driveDiscSets: [{ id: "woodpecker_electro" }] }
const preferredCatalog = {
  driveDiscSets: [
    { id: "woodpecker_electro" },
    { id: "fanged_metal" },
    { id: "swing_jazz" },
  ],
}
const preferredAgentA = {
  id: "agent_a",
  preferredDriveDiscs: { defaultSetId: "woodpecker_electro" },
}
const preferredAgentB = {
  id: "agent_b",
  preferredDriveDiscs: { defaultSetId: "fanged_metal" },
}
const originalWorker = globalThis.Worker

function optimizerInput(overrides: any = {}) {
  return {
    ownerId: "default",
    agentId: "agent_a",
    label: "测试角色 / 测试音擎",
    ...overrides,
  }
}

function sampleWorkerDiscs(prefix = "worker-disc") {
  return Array.from({ length: 6 }, (_, index) => ({
    id: `${prefix}-${index + 1}`,
    ownerId: "default",
    partition: index + 1,
    setId: "woodpecker_electro",
    rarity: "S",
    level: 15,
    mainStat: { stat: "hpFlat", value: 2200 },
    subStats: [{ stat: "critRate", value: 2.4 }],
  }))
}

function inventoryStore(overrides: any = {}) {
  return {
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "默认用户" }],
    imports: [{ id: "import-a", ownerId: "default" }],
    driveDiscLoadouts: [{ id: "loadout-a", ownerId: "default" }],
    driveDiscs: sampleWorkerDiscs(),
    ...overrides,
  }
}

describe("optimizer store", () => {
  it("keeps a single worker for development-mode action proxies of one store", async () => {
    const { createApp } = await import("vue")
    const pinia = createPinia()
    createApp({}).use(pinia)
    const store = useOptimizerStore(pinia)
    const first = store.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances.at(-1)!
    const oldComplete = worker.onmessage!
    store.cancel()
    expect(worker.terminated).toBe(true)
    await first
    oldComplete({ data: { type: "complete", runId: worker.messages[0].runId,
      result: { results: [{ rank: 1, score: 9, driveDiscs: [{ id: "a" }] }] } } })
    expect(store.status).toBe("cancelled")
    for (const finish of ["reset", "disposeRuntime"] as const) {
      const pending = store.run(catalog, inventoryStore(), optimizerInput())
      const current = MockWorker.instances.at(-1)!
      store[finish]()
      expect(current.terminated).toBe(true)
      await pending
      expect(store.isBusy).toBe(false)
    }
  })

  it("ignores pending settings for another agent without changing memory or storage", () => {
    const store = useOptimizerStore()
    store.loadAgentSettings(preferredAgentB, catalog)
    const before = JSON.stringify(store.settings)
    const key = "zzz-calculator.webapp.optimizer.v1"
    const saved = localStorage.getItem(key)
    store.setFourPieceSets(["woodpecker_electro"], "agent_a")
    store.setTwoPieceSetIds(["swing_jazz"], "agent_a")
    store.applyAdvancedSettings({ minimums: { atk: 9999 } }, "agent_a")
    expect(JSON.stringify(store.settings)).toBe(before)
    expect(localStorage.getItem(key)).toBe(saved)
  })

  it("fails fast on malformed terminal replies without overwriting cached ranks, ignores malformed progress, and accepts valid 6-slot replies", async () => {
    const store = useOptimizerStore()
    const key = "zzz-calculator.webapp.optimizer-results.v1"
    const cached = JSON.stringify({ version: 2, entries: {} })
    localStorage.setItem(key, cached)

    // 1. Malformed complete replies fail immediately (never hang 45s) and never overwrite cache
    for (const row of [
      {},
      { rank: 1, score: 9 },
      { rank: 1, score: 9, driveDiscs: [] },
      { rank: 2, score: 5, driveDiscs: sampleWorkerDiscs() },
      { rank: 0, score: 5, driveDiscs: sampleWorkerDiscs() },
      { rank: 1, score: NaN, driveDiscs: sampleWorkerDiscs() },
      { rank: 1, score: 8, driveDiscs: [null] },
      { rank: 1, score: 8, driveDiscs: [sampleWorkerDiscs()[0]] },
      { rank: 1, score: 8, driveDiscs: sampleWorkerDiscs("foreign-disc") },
    ]) {
      const run = store.run(catalog, inventoryStore(), optimizerInput())
      const worker = MockWorker.instances.at(-1)!
      const { runId } = worker.messages.at(-1)
      worker.emit({ type: "complete", runId, result: { settings: store.settings, results: [row] } })
      await run
      expect(store.isBusy).toBe(false)
      expect(store.status).toBe("error")
      expect(worker.terminated).toBe(true)
      expect(localStorage.getItem(key)).toEqual(cached)
    }

    // 2. Malformed progress is ignored while the run stays alive and completes on a valid 6-slot reply
    const run = store.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances.at(-1)!
    const { runId } = worker.messages.at(-1)
    worker.emit({ type: "progress", runId, job: { currentResults: [null] } })
    expect(store.isBusy).toBe(true)
    worker.emit({ type: "complete", runId, result: { settings: store.settings, results: [{ rank: 1, score: 8, driveDiscs: sampleWorkerDiscs() }] } })
    await run
    expect(store.status).toBe("done")
    expect(store.resultSchemes).toHaveLength(1)
  })

  it("drops provisional rows immediately when completion settings cannot be normalized", async () => {
    const store = useOptimizerStore()
    const key = "zzz-calculator.webapp.optimizer-results.v1"
    const cached = JSON.stringify({ version: 2, entries: {} })
    localStorage.setItem(key, cached)
    for (const settings of [{ minimums: { atk: { toString: null } } }, { mainStatLimits: { 4: [{ toString: null }] } }]) {
      const run = store.run(catalog, inventoryStore(), optimizerInput())
      const worker = MockWorker.instances.at(-1)!
      const { runId, input } = worker.messages.at(-1)
      const row = { rank: 1, score: 12, driveDiscs: sampleWorkerDiscs() }
      worker.emit({ type: "progress", runId, job: { currentResults: [{ ...row, driveDiscs: row.driveDiscs.slice(0, 1) }] } })
      expect(store.resultsAreProvisional).toBe(true)
      worker.emit({ type: "complete", runId, result: { settings: { ...input.settings, ...settings }, results: [row] } })
      expect(store.status).toBe("error")
      expect(store.resultSchemes).toEqual([])
      expect(worker.terminated).toBe(true)
      expect(localStorage.getItem(key)).toBe(cached)
      await run
    }
  })

  it("isolates sessions across stores and releases runtime timers and provisional ranks", async () => {
    const first = useOptimizerStore()
    const second = useOptimizerStore(createPinia())
    const one = first.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances.at(-1)!
    worker.emit({ type: "progress", runId: worker.messages[0].runId, job: { currentResults: [{ rank: 1, score: 42, driveDiscs: [{ id: "in-progress" }] }] } })
    expect(first.resultsAreProvisional).toBe(true)
    const two = second.run(catalog, inventoryStore(), optimizerInput())
    const other = MockWorker.instances.at(-1)!
    const preview = first.preview(catalog, inventoryStore(), optimizerInput())
    const retry = MockWorker.instances.at(-1)!
    await one
    expect(first.resultSchemes).toEqual([])
    expect(worker.terminated).toBe(true)
    retry.emit({ type: "preview", runId: retry.messages[0].runId, preview: {} })
    await preview
    first.disposeRuntime()
    expect(second.isBusy).toBe(true)
    expect(other.terminated).toBe(false)
    second.disposeRuntime()
    await two
    expect(second.isBusy).toBe(false)
    expect(other.terminated).toBe(true)
  })

  it("settles a stalled preview once and allows a fresh worker on retry", async () => {
    vi.useFakeTimers()
    try {
      const store = useOptimizerStore()
      const pending = store.preview(catalog, inventoryStore(), optimizerInput())
      const worker = MockWorker.instances.at(-1)!
      await vi.advanceTimersByTimeAsync(45_000)
      expect(store.status).toBe("error")
      expect(worker.terminated).toBe(true)
      expect(vi.getTimerCount()).toBe(0)
      expect(await pending).toBeNull()
      const retry = store.preview(catalog, inventoryStore(), optimizerInput())
      const next = MockWorker.instances.at(-1)!
      next.emit({ type: "preview", runId: next.messages[0].runId, preview: { total: 1 } })
      expect(await retry).toEqual({ total: 1 })
      expect(vi.getTimerCount()).toBe(0)
    } finally {
      vi.useRealTimers()
    }
  })

  it.each(["preview", "run"] as const)("releases %s after worker construction fails", async method => {
    const store = useOptimizerStore()
    const installed = globalThis.Worker
    globalThis.Worker = class { constructor() { throw new Error("blocked") } } as any
    try {
      const value = await store[method](catalog, inventoryStore(), optimizerInput())
      if (method === "preview") expect(value).toBeNull()
      expect(store.status).toBe("error")
      expect(store.isBusy).toBe(false)
      expect(store.error).toContain("blocked")
    } finally {
      globalThis.Worker = installed
    }
  })

  it("seeds preferred four-piece runtime defaults once and preserves user overrides", () => {
    const agent = {
      id: "agent_a",
      preferredDriveDiscs: {
        defaultSetIds: ["woodpecker_electro", "fanged_metal"],
        defaultFourPieceBuffRuntimeInputs: {
          "driveDisc4pc:woodpecker_electro.self": {
            effects: {
              stacks: { stacks: 2, coverage: 0.6 },
              coverageOnly: { coverage: 0.4 },
            },
          },
          "driveDisc4pc:fanged_metal.team": { effects: { team: { coverage: 0.5 } } },
        },
      },
    }
    const store = useOptimizerStore()
    store.initialize({ driveDiscSets: [{ id: "woodpecker_electro" }, { id: "fanged_metal" }] }, agent)
    expect(store.fourPieceBuffRuntimeInputs["driveDisc4pc:woodpecker_electro.self"]).toEqual({
      effects: { stacks: { stacks: 2, coverage: 0.6 }, coverageOnly: { coverage: 0.4 } },
    })
    expect(store.fourPieceBuffRuntimeInputs["driveDisc4pc:fanged_metal.team"]).toEqual({ effects: { team: { coverage: 0.5 } } })
    expect(JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")!).byAgent.agent_a.preferredFourPieceBuffDefaultsVersion).toBe(1)

    store.setFourPieceBuffRuntimeInput("driveDisc4pc:woodpecker_electro.self", { effects: { stacks: { coverage: 0.2 } } })
    const changedAgent = structuredClone(agent)
    changedAgent.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs["driveDisc4pc:woodpecker_electro.self"].effects.stacks.coverage = 0.9
    store.loadAgentSettings(changedAgent, { driveDiscSets: [{ id: "woodpecker_electro" }, { id: "fanged_metal" }] })
    expect(store.fourPieceBuffRuntimeInputs["driveDisc4pc:woodpecker_electro.self"]).toEqual({ effects: { stacks: { coverage: 0.2 } } })
  })

  const energyAgent = {
    ...preferredAgentA,
    preferredDriveDiscs: { defaultSetIds: ["woodpecker_electro"], defaultTwoPieceSetIds: ["swing_jazz", "fanged_metal"] },
  }

  it.each([{ oldIds: [] }, { oldIds: ["woodpecker_electro"] }])("preserves legacy two-piece settings while recording defaults version: $oldIds", ({ oldIds }) => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      version: 4, currentAgentId: "agent_a", byAgent: {
        agent_a: { twoPieceSetIds: oldIds, fourPieceSetSource: "manual", fourPieceSetIds: ["fanged_metal"], minimums: { atk: 1234 }, minimumDefaultsVersion: 2 },
        agent_b: { twoPieceSetIds: ["woodpecker_electro"], sentinel: "untouched" },
      },
    }))
    const store = useOptimizerStore()
    store.initialize(preferredCatalog, energyAgent)
    expect(store.twoPieceSetIds).toEqual(oldIds)
    expect(store.twoPieceSetSource).toBe("manual")
    expect(store.fourPieceSetIds).toEqual(["fanged_metal"])
    expect(store.minimums.atk).toBe(1234)
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")!)
    expect(saved.byAgent.agent_a.twoPieceDefaultsVersion).toBe(1)
    expect(saved.byAgent.agent_b).toEqual({ twoPieceSetIds: ["woodpecker_electro"], sentinel: "untouched" })

    store.setTwoPieceSetIds([])
    store.loadAgentSettings(preferredAgentB, preferredCatalog)
    expect(store.twoPieceSetIds).toEqual(["woodpecker_electro"])
    store.loadAgentSettings(energyAgent, preferredCatalog)
    expect(store.twoPieceSetIds).toEqual([])
    expect(store.twoPieceSetSource).toBe("manual")
    setActivePinia(createPinia())
    const reloaded = useOptimizerStore()
    reloaded.initialize(preferredCatalog, energyAgent)
    expect(reloaded.twoPieceSetIds).toEqual([])
    reloaded.setTwoPieceSetIds(["woodpecker_electro"])
    reloaded.loadAgentSettings(energyAgent, preferredCatalog)
    expect(reloaded.twoPieceSetIds).toEqual(["woodpecker_electro"])
  })

  it("uses current recommendations only while following defaults", () => {
    const store = useOptimizerStore()
    store.initialize(preferredCatalog, energyAgent)
    expect(store.twoPieceSetIds).toEqual(["swing_jazz", "fanged_metal"])
    const changedAgent = { ...energyAgent, preferredDriveDiscs: { defaultTwoPieceSetIds: ["fanged_metal"] } }
    store.loadAgentSettings(changedAgent, preferredCatalog)
    expect(store.twoPieceSetIds).toEqual(["fanged_metal"])
    store.loadAgentSettings(preferredAgentA, preferredCatalog)
    expect(store.twoPieceSetIds).toEqual([])
    store.setTwoPieceSetIds(["woodpecker_electro"])
    store.loadAgentSettings(changedAgent, preferredCatalog)
    expect(store.twoPieceSetIds).toEqual(["woodpecker_electro"])
  })

  it("migrates the previous automatic four-piece default once", () => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      version: 4,
      currentAgentId: "agent_a",
      byAgent: {
        agent_a: {
          fourPieceBuffMode: "auto",
        },
      },
    }))
    const store = useOptimizerStore()

    store.initialize(preferredCatalog, preferredAgentA)

    expect(store.fourPieceBuffMode).toBe("manual")
    const migrated = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")!)
    expect(migrated.byAgent.agent_a.fourPieceBuffDefaultsVersion).toBe(1)

    store.setFourPieceBuffMode("auto")
    store.loadAgentSettings(preferredAgentA, preferredCatalog)
    expect(store.fourPieceBuffMode).toBe("auto")
  })

  it("keeps dormant auto overrides outside the saved manual settings and worker input", () => {
    const store = useOptimizerStore()
    const hidden = { "driveDisc4pc:fanged_metal.self": { coverage: 0.7 } }
    store.initialize(preferredCatalog, preferredAgentA)
    store.setFourPieceBuffRuntimeInputs(hidden)
    store.setFourPieceBuffMode("auto")
    store.loadAgentSettings(preferredAgentA, preferredCatalog)
    const edited = { "driveDisc4pc:woodpecker_electro.self": { coverage: 0.4 } }
    store.applyAdvancedSettings({ fourPieceBuffMode: "manual", fourPieceBuffRuntimeInputs: edited })
    store.loadAgentSettings(preferredAgentA, preferredCatalog)
    store.setFourPieceSets(["woodpecker_electro", "fanged_metal"])
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")!)
    expect(saved.byAgent.agent_a.legacyAutoRuntimeInputs).toEqual(hidden)
    expect(store.settings.fourPieceBuffRuntimeInputs).toEqual(edited)
    expect(store.settings).not.toHaveProperty("legacyAutoRuntimeInputs")
  })

  it("waits for valid recommendations before marking an agent migrated", () => {
    const store = useOptimizerStore()
    const hiddenCatalog = { ...preferredCatalog, displayDriveDiscSets: [{ id: "woodpecker_electro" }] }
    store.initialize(hiddenCatalog, energyAgent)
    expect(store.twoPieceSetIds).toEqual([])
    expect(store.twoPieceDefaultsVersion).toBe(0)
    store.loadAgentSettings(energyAgent, preferredCatalog)
    expect(store.twoPieceSetIds).toEqual(["swing_jazz", "fanged_metal"])
    expect(store.twoPieceDefaultsVersion).toBe(1)
  })

  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.removeItem("zzz-calculator.webapp.optimizer.v1")
    MockWorker.instances = []
    MockWorker.throwOnPostMessage = false
    vi.stubGlobal("Worker", MockWorker)
  })

  afterEach(() => {
    vi.useRealTimers()
    useOptimizerStore().disposeRuntime()
    if (originalWorker) {
      vi.stubGlobal("Worker", originalWorker)
    } else {
      delete (globalThis as any).Worker
    }
  })

  it("moves a manual cancel request to a settled cancelled state", () => {
    const store = useOptimizerStore()
    store.status = "running"
    store.cancel()
    expect(store.status).toBe("cancelled")
    expect(store.cancelRequested).toBe(true)
    expect(store.isBusy).toBe(false)
  })

  it("resets results and error together", () => {
    const store = useOptimizerStore()
    store.status = "error"
    store.error = "boom"
    store.results = [{ rank: 1 }]
    store.completedSettings = { ownerId: "default" }
    store.completedSettingsFingerprint = "saved"
    store.completedCalculationInputFingerprint = "saved"
    store.progress = { percent: 50 }
    store.reset()
    expect(store.status).toBe("idle")
    expect(store.error).toBe("")
    expect(store.results).toEqual([])
    expect(store.completedSettings).toBe(null)
    expect(store.completedSettingsFingerprint).toBe("")
    expect(store.completedCalculationInputFingerprint).toBe("")
    expect(store.progress).toBe(null)
  })

  it("can fail before starting a worker when the active account has no discs", () => {
    const store = useOptimizerStore()
    store.completedCalculationInputFingerprint = "saved"

    store.failBeforeRun("当前账号没有可用于优化的驱动盘。", { ownerId: "default" })

    expect(MockWorker.instances).toHaveLength(0)
    expect(store.status).toBe("error")
    expect(store.error).toContain("当前账号")
    expect(store.progress.status).toBe("error")
    expect(store.progress.metrics.candidateCountsBySlot).toEqual({ 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 })
    expect(store.completedCalculationInputFingerprint).toBe("")
    expect(store.isBusy).toBe(false)
  })

  it("persists optimizer constraints and exposes them in worker input", () => {
    const store = useOptimizerStore()
    store.initialize({ driveDiscSets: [{ id: "woodpecker_electro" }, { id: "swing_jazz" }] })
    store.setFourPieceSet("woodpecker_electro")
    store.setTwoPieceSetIds(["swing_jazz"])
    store.toggleMainStatLimit("4", "critRate")
    store.setMinimum("critRate", 50)
    store.setFourPieceBuffMode("manual")
    store.setFourPieceBuffRuntimeInput("driveDisc4pc:woodpecker_electro", { effects: {} })

    const input = store.inputWithSettings({ agentId: "agent_a", settings: { enableUpperBoundPruning: false } })
    expect(input.settings.algorithm).toBe("exact-super-bound")
    expect(input.settings.enableUpperBoundPruning).toBe(true)
    expect(input.settings.fourPieceSetId).toBe("woodpecker_electro")
    expect(input.settings.twoPieceSetIds).toEqual(["swing_jazz"])
    expect(input.settings.mainStatLimits["4"]).toEqual(["critRate"])
    expect(input.settings.minimums.critRate).toBe(50)
    expect(input.settings.fourPieceBuffMode).toBe("manual")
    expect(input.ownerId).toBe("default")
    expect(input.settings.ownerId).toBe("default")
  })

  it("drops saved hidden optimizer sets and falls back to the first visible set", () => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      fourPieceSetId: "hidden_set",
      fourPieceSetSource: "manual",
      twoPieceSetIds: ["hidden_set", "visible_two_piece"],
    }))
    const store = useOptimizerStore()
    const visibilityCatalog = {
      driveDiscSets: [
        { id: "hidden_set" },
        { id: "visible_four_piece" },
        { id: "visible_two_piece" },
      ],
      displayDriveDiscSets: [
        { id: "visible_four_piece" },
        { id: "visible_two_piece" },
      ],
    }

    store.initialize(visibilityCatalog, {
      id: "agent_a",
      preferredDriveDiscs: { defaultSetId: "hidden_set" },
    })

    expect(store.fourPieceSetId).toBe("visible_four_piece")
    expect(store.fourPieceSetSource).toBe("preferred")
    expect(store.twoPieceSetIds).toEqual(["visible_two_piece"])
  })

  it("keeps optimizer set selections empty when no sets are visible", () => {
    const store = useOptimizerStore()
    store.initialize({
      driveDiscSets: [{ id: "hidden_set" }],
      displayDriveDiscSets: [],
    }, {
      id: "agent_a",
      preferredDriveDiscs: { defaultSetId: "hidden_set" },
    })

    expect(store.fourPieceSetId).toBe("")
    expect(store.twoPieceSetIds).toEqual([])
  })

  it("preserves legacy four-piece choices without a source marker", () => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      fourPieceSetId: "woodpecker_electro",
    }))
    const store = useOptimizerStore()

    store.initialize(preferredCatalog, {
      id: "agent_a",
      preferredDriveDiscs: { defaultSetId: "fanged_metal" },
    })

    expect(store.fourPieceSetId).toBe("woodpecker_electro")
    expect(store.inputWithSettings({ agentId: "agent_a" }).settings.fourPieceSetId).toBe("woodpecker_electro")
  })

  it("loads, persists, and submits multiple preferred four-piece sets", () => {
    const store = useOptimizerStore()
    store.initialize(preferredCatalog, {
      id: "agent_a",
      preferredDriveDiscs: { defaultSetIds: ["woodpecker_electro", "fanged_metal"] },
    })

    expect(store.fourPieceSetIds).toEqual(["woodpecker_electro", "fanged_metal"])
    expect(store.inputWithSettings({ agentId: "agent_a" }).settings.fourPieceSetIds)
      .toEqual(["woodpecker_electro", "fanged_metal"])

    store.setFourPieceSets(["fanged_metal", "woodpecker_electro", "fanged_metal"])
    setActivePinia(createPinia())
    const reloaded = useOptimizerStore()
    reloaded.initialize(preferredCatalog, {
      id: "agent_a",
      preferredDriveDiscs: { defaultSetIds: ["woodpecker_electro", "fanged_metal"] },
    })
    expect(reloaded.fourPieceSetIds).toEqual(["fanged_metal", "woodpecker_electro"])
  })

  it("preserves an explicitly selected four-piece drive-disc set on reload", () => {
    const store = useOptimizerStore()
    store.initialize(preferredCatalog, preferredAgentB)
    store.setFourPieceSet("woodpecker_electro")

    setActivePinia(createPinia())
    const reloaded = useOptimizerStore()
    reloaded.initialize(preferredCatalog, preferredAgentB)

    expect(reloaded.fourPieceSetId).toBe("woodpecker_electro")
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1") || "{}")
    expect(saved.version).toBe(4)
    expect(saved.byAgent.agent_b.fourPieceSetId).toBe("woodpecker_electro")
    expect(saved.byAgent.agent_b.fourPieceSetIds).toEqual(["woodpecker_electro"])
  })

  it("upgrades version 2 settings to version 3 without losing the legacy choice or unknown fields", () => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      version: 2,
      currentAgentId: "agent_a",
      rolloutSentinel: "keep-envelope",
      byAgent: {
        agent_a: {
          algorithm: "exact-super-bound",
          fourPieceSetId: "fanged_metal",
          fourPieceSetSource: "manual",
          futureConstraint: { releaseProfileId: "aria-release" },
        },
        agent_b: { untouched: true },
      },
    }))
    const store = useOptimizerStore()

    store.initialize(preferredCatalog, preferredAgentA)

    expect(store.fourPieceSetIds).toEqual(["fanged_metal"])
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1") || "{}")
    expect(saved.version).toBe(4)
    expect(saved.rolloutSentinel).toBe("keep-envelope")
    expect(saved.byAgent.agent_a.fourPieceSetId).toBe("fanged_metal")
    expect(saved.byAgent.agent_a.fourPieceSetIds).toEqual(["fanged_metal"])
    expect(saved.byAgent.agent_a.futureConstraint).toEqual({ releaseProfileId: "aria-release" })
    expect(saved.byAgent.agent_b).toEqual({ untouched: true })
  })

  it("round-trips version 3 multi-set settings and unknown fields through the final store", () => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      version: 3,
      currentAgentId: "agent_a",
      rolloutSentinel: "keep-envelope",
      byAgent: {
        agent_a: {
          algorithm: "exact-super-bound",
          fourPieceSetIds: ["woodpecker_electro", "fanged_metal"],
          fourPieceSetSource: "manual",
          twoPieceSetIds: ["swing_jazz"],
          futureConstraint: { releaseProfileId: "aria-release" },
        },
        agent_b: {
          fourPieceSetId: "fanged_metal",
          fourPieceSetIds: ["fanged_metal"],
          untouched: true,
        },
      },
    }))
    const store = useOptimizerStore()

    store.initialize(preferredCatalog, preferredAgentA)

    expect(store.fourPieceSetId).toBe("woodpecker_electro")
    let saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1") || "{}")
    expect(saved.version).toBe(4)
    expect(saved.rolloutSentinel).toBe("keep-envelope")
    expect(saved.byAgent.agent_a.fourPieceSetIds).toEqual(["woodpecker_electro", "fanged_metal"])
    expect(saved.byAgent.agent_a.futureConstraint).toEqual({ releaseProfileId: "aria-release" })
    expect(saved.byAgent.agent_b).toMatchObject({ untouched: true, fourPieceSetIds: ["fanged_metal"] })

    store.setFourPieceSets(["fanged_metal", "woodpecker_electro"])
    saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1") || "{}")
    expect(saved.byAgent.agent_a.fourPieceSetId).toBe("fanged_metal")
    expect(saved.byAgent.agent_a.fourPieceSetIds).toEqual(["fanged_metal", "woodpecker_electro"])
    expect(saved.byAgent.agent_a.futureConstraint).toEqual({ releaseProfileId: "aria-release" })
  })

  it("keeps optimizer constraints scoped to each active agent", () => {
    const store = useOptimizerStore()
    store.initialize(preferredCatalog, preferredAgentA)
    store.setFourPieceSet("woodpecker_electro")
    store.setTwoPieceSetIds(["swing_jazz"])
    store.setFourPieceBuffMode("manual")
    store.setFourPieceBuffRuntimeInput("driveDisc4pc:woodpecker_electro.self", { coverage: 0.5 })
    store.toggleMainStatLimit("4", "critRate")
    store.setMinimum("critRate", 50)

    store.loadAgentSettings(preferredAgentB, preferredCatalog)

    expect(store.fourPieceSetId).toBe("fanged_metal")
    expect(store.fourPieceSetSource).toBe("preferred")
    expect(store.algorithm).toBe("exact-super-bound")
    expect(store.twoPieceSetIds).toEqual([])
    expect(store.fourPieceBuffMode).toBe("manual")
    expect(store.fourPieceBuffRuntimeInputs).toEqual({})
    expect(store.mainStatLimits).toEqual({ "4": [], "5": [], "6": [] })
    expect(store.minimums).toEqual({})

    store.setTwoPieceSetIds(["fanged_metal"])
    store.loadAgentSettings(preferredAgentA, preferredCatalog)

    expect(store.algorithm).toBe("exact-super-bound")
    expect(store.fourPieceSetId).toBe("woodpecker_electro")
    expect(store.fourPieceSetSource).toBe("manual")
    expect(store.twoPieceSetIds).toEqual(["swing_jazz"])
    expect(store.fourPieceBuffMode).toBe("manual")
    expect(store.fourPieceBuffRuntimeInputs["driveDisc4pc:woodpecker_electro.self"]).toEqual({ coverage: 0.5 })
    expect(store.mainStatLimits["4"]).toEqual(["critRate"])
    expect(store.minimums.critRate).toBe(50)

    store.loadAgentSettings(preferredAgentB, preferredCatalog)

    expect(store.algorithm).toBe("exact-super-bound")
    expect(store.twoPieceSetIds).toEqual(["fanged_metal"])
  })

  it("migrates legacy flat optimizer settings to only the initialized agent", () => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      algorithm: "heuristic-potential",
      fourPieceSetId: "woodpecker_electro",
      fourPieceSetSource: "manual",
      twoPieceSetIds: ["swing_jazz"],
      fourPieceBuffMode: "manual",
      fourPieceBuffRuntimeInputs: { "driveDisc4pc:woodpecker_electro.self": { coverage: 0.5 } },
      mainStatLimits: { "4": ["critRate"] },
      minimums: { critRate: 50 },
    }))
    const store = useOptimizerStore()

    store.initialize(preferredCatalog, preferredAgentA)

    expect(store.algorithm).toBe("exact-super-bound")
    expect(store.fourPieceSetId).toBe("woodpecker_electro")
    expect(store.twoPieceSetIds).toEqual(["swing_jazz"])
    expect(store.mainStatLimits["4"]).toEqual(["critRate"])
    expect(store.minimums.critRate).toBe(50)

    store.loadAgentSettings(preferredAgentB, preferredCatalog)

    expect(store.algorithm).toBe("exact-super-bound")
    expect(store.fourPieceSetId).toBe("fanged_metal")
    expect(store.twoPieceSetIds).toEqual([])
    expect(store.mainStatLimits).toEqual({ "4": [], "5": [], "6": [] })
    expect(store.minimums).toEqual({})

    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1") || "{}")
    expect(saved.version).toBe(4)
    expect(saved.currentAgentId).toBe("agent_b")
    expect(saved.byAgent.agent_a.twoPieceSetIds).toEqual(["swing_jazz"])
    expect(saved.byAgent.agent_b.twoPieceSetIds).toEqual([])
  })

  it("drops retired percentage energy fields and legacy defaults while preserving custom minimums", () => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      version: 2,
      currentAgentId: "agent_a",
      byAgent: {
        agent_a: {
          fourPieceSetId: "woodpecker_electro",
          fourPieceSetSource: "manual",
          minimumDefaultsVersion: 1,
          minimums: { atk: 2500, anomalyProficiency: 250, critRate: 50, critDmg: 160, energyRegen: 140 },
        },
      },
    }))
    const store = useOptimizerStore()

    store.initialize(preferredCatalog, preferredAgentA)

    expect(store.minimums).toEqual({ critRate: 50 })
    expect(store.minimums).not.toHaveProperty("energyRegen")
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1") || "{}")
    expect(saved.byAgent.agent_a.minimums).not.toHaveProperty("energyRegen")
    expect(saved.byAgent.agent_a.minimumDefaultsVersion).toBe(2)
    expect(saved.byAgent.agent_a.minimums).toEqual({ critRate: 50 })

    store.setMinimum("atk", null)
    setActivePinia(createPinia())
    const reloaded = useOptimizerStore()
    reloaded.initialize(preferredCatalog, preferredAgentA)
    expect(reloaded.minimums.atk).toBe(null)
    expect(reloaded.minimums).not.toHaveProperty("anomalyProficiency")
  })

  it("retains extra fields by agent, separates empty selections from active limits and sends panel units to the worker", () => {
    const store = useOptimizerStore()
    store.initialize(preferredCatalog, preferredAgentA)
    const minimums = { hp: 14000, impact: 131.5, def: 1250, energyRegen: 1.65, anomalyMastery: 178, penRatio: 24.5, penFlat: 18 }
    store.applyAdvancedSettings({ minimums, minimumExtras: ["energyRegen", "energyRegen", "anomalyProficiency", "unknown"] })
    expect(store.inputWithSettings({}).settings.minimums).toEqual(minimums)
    expect(store.inputWithSettings({}).settings).not.toHaveProperty("minimumExtras")
    store.loadAgentSettings(preferredAgentB, preferredCatalog)
    expect(store.minimumExtras).toEqual([])
    expect(store.minimums).toEqual({})
    setActivePinia(createPinia())
    const reloaded = useOptimizerStore()
    reloaded.initialize(preferredCatalog, preferredAgentA)
    expect(reloaded.minimumExtras).toEqual(["energyRegen", "anomalyProficiency"])
    expect(reloaded.minimums).toEqual(minimums)
    reloaded.applyAdvancedSettings({ minimums: {}, minimumExtras: [] })
    reloaded.loadAgentSettings(preferredAgentA, preferredCatalog)
    expect(reloaded.minimums).toEqual({})
    expect(reloaded.minimumExtras).toEqual([])
  })

  it.each(["exact-super-bound-parallel", "heuristic-potential", "exact-legacy"])("migrates %s to strict serial exact", algorithm => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      version: 2,
      currentAgentId: "agent_a",
      byAgent: {
        agent_a: {
          algorithm,
          fourPieceSetId: "woodpecker_electro",
          fourPieceSetSource: "manual",
          twoPieceSetIds: ["swing_jazz"],
        },
      },
    }))
    const store = useOptimizerStore()

    store.initialize(preferredCatalog, preferredAgentA)

    expect(store.algorithm).toBe("exact-super-bound")
    expect(store.inputWithSettings({ agentId: "agent_a" }).settings.algorithm).toBe("exact-super-bound")
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1") || "{}")
    expect(saved.byAgent.agent_a.algorithm).toBe("exact-super-bound")
  })

  it("distinguishes legacy fractional ratios from saved percentage points after a reload", () => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      version: 4, byAgent: { agent_a: { minimums: { critRate: 0.725, critDmg: 1 } } },
    }))
    const store = useOptimizerStore()
    store.initialize(preferredCatalog, preferredAgentA)
    expect(store.minimums).toEqual({ critRate: 72.5, critDmg: 1 })
    store.setMinimum("critRate", 0.5)
    store.loadAgentSettings(preferredAgentA, preferredCatalog)
    expect(store.inputWithSettings({}).settings).toMatchObject({
      minimumPercentUnit: "percent", minimums: { critRate: 0.5, critDmg: 1 },
    })
  })

  it("does not apply a failed config save", () => {
    const store = useOptimizerStore()
    store.initialize(preferredCatalog, preferredAgentA)
    const before = JSON.stringify(store.settings)
    const save = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("quota") })
    try {
      expect(() => store.applyAdvancedSettings({ minimums: { atk: 2222 } })).toThrow("quota")
      expect(JSON.stringify(store.settings)).toBe(before)
    } finally {
      save.mockRestore()
    }
  })

  it("applies advanced settings in one payload without changing worker input shape", () => {
    const store = useOptimizerStore()
    store.initialize({ driveDiscSets: [{ id: "woodpecker_electro" }] })

    store.applyAdvancedSettings({
      algorithm: "heuristic-potential",
      fourPieceBuffMode: "manual",
      fourPieceBuffRuntimeInputs: { "driveDisc4pc:woodpecker_electro.self": { coverage: 0.5 } },
      mainStatLimits: { "4": ["critRate"], "6": ["anomalyMastery"] },
      minimums: { critRate: 45 },
    })

    const input = store.inputWithSettings({ agentId: "agent_a" })
    expect(input.settings).toMatchObject({
      objective: "damage",
      algorithm: "exact-super-bound",
      minimumPercentUnit: "percent",
      fourPieceBuffDefaultsResolved: true,
      fourPieceBuffMode: "manual",
      mainStatLimits: { "4": ["critRate"], "6": ["anomalyMastery"] },
      minimums: { critRate: 45 },
    })
    expect(input.settings.fourPieceBuffRuntimeInputs["driveDisc4pc:woodpecker_electro.self"]).toEqual({ coverage: 0.5 })
  })

  it("preserves progress envelope fields and stores completed results", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog)
    store.applyAdvancedSettings({
      algorithm: "exact-super-bound",
      fourPieceBuffMode: "manual",
      fourPieceBuffRuntimeInputs: {
        "driveDisc4pc:woodpecker_electro.self": { coverage: 0.5 },
      },
      mainStatLimits: { "4": [], "5": [], "6": [] },
      minimums: {},
    })

    const runPromise = store.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances[0]
    const startMessage = worker.messages[0]

    worker.emit({
      type: "progress",
      runId: startMessage.runId,
      job: {
        status: "running",
        percent: 25,
        elapsedMs: 1200,
        evaluated: 5,
        estimatedCombinationCount: 20,
        metrics: {
          estimatedCombinationCount: 20,
          processedCombinationCount: 5,
          evaluationsPerSecond: 4,
        },
      },
    })

    expect(store.status).toBe("running")
    expect(store.progress.percent).toBe(25)
    expect(store.progress.elapsedMs).toBe(1200)
    expect(store.progress.evaluated).toBe(5)
    expect(store.metrics.evaluationsPerSecond).toBe(4)

    worker.emit({
      type: "complete",
      runId: startMessage.runId,
      result: {
        settings: {
          ...startMessage.input.settings,
          ownerId: "default",
          fourPieceBuffMode: "manual",
          fourPieceBuffRuntimeInputs: {
            "driveDisc4pc:woodpecker_electro.self": { coverage: 0.5 },
          },
        },
        metrics: {
          estimatedCombinationCount: 20,
          processedCombinationCount: 20,
          evaluationsPerSecond: 8,
        },
        results: [{
          rank: 1,
          score: 12345,
          driveDiscs: sampleWorkerDiscs(),
        }],
      },
    })
    await runPromise

    expect(store.status).toBe("done")
    expect(store.progress.status).toBe("complete")
    expect(store.progress.percent).toBe(100)
    expect(store.results).toHaveLength(1)
    expect(store.resultSchemes[0].loadoutName).toContain("第 1 名")
    expect(store.completedSettings).toMatchObject({
      ownerId: "default",
      fourPieceBuffMode: "manual",
      fourPieceBuffRuntimeInputs: {
        "driveDisc4pc:woodpecker_electro.self": { coverage: 0.5 },
      },
    })
    expect(store.resultsAreStale).toBe(false)

    store.applyAdvancedSettings({
      algorithm: "exact-super-bound",
      fourPieceBuffMode: "manual",
      fourPieceBuffRuntimeInputs: {
        "driveDisc4pc:woodpecker_electro.self": {
          effects: { crit: { enabled: false, coverage: 0.5 } },
        },
      },
      mainStatLimits: { "4": [], "5": [], "6": [] },
      minimums: {},
    })
    expect(store.resultsAreStale).toBe(true)

    store.applyAdvancedSettings({
      algorithm: "exact-super-bound",
      fourPieceBuffMode: "manual",
      fourPieceBuffRuntimeInputs: {
        "driveDisc4pc:woodpecker_electro.self": { coverage: 0.5 },
      },
      mainStatLimits: { "4": [], "5": [], "6": [] },
      minimums: {},
    })
    expect(store.resultsAreStale).toBe(false)
    expect(store.completedInventoryFingerprint).toBeTruthy()
    expect(store.inventoryRestrictionsChanged(inventoryStore(), "default", "agent_a")).toBe(false)
    expect(store.inventoryRestrictionsChanged(inventoryStore({
      driveDiscs: [{
        id: "new-restricted-disc",
        ownerId: "default",
        setId: "woodpecker_electro",
        partition: 1,
        rarity: "S",
        level: 15,
        mainStat: { stat: "hpFlat", value: 2200 },
        subStats: [],
        excludedForAgentIds: ["agent_a"],
      }],
    }), "default", "agent_a")).toBe(true)
    expect(worker.terminated).toBe(false)
  })

  it("marks results with an old constraint-semantics fingerprint as stale", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog, preferredAgentA)
    const runPromise = store.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances[0]
    worker.emit({
      type: "complete",
      runId: worker.messages[0].runId,
      result: {
        settings: store.settings,
        metrics: {},
        results: [{ rank: 1, score: 200, driveDiscs: sampleWorkerDiscs() }],
      },
    })
    await runPromise
    expect(store.resultsAreStale).toBe(false)

    const legacyFingerprint = JSON.parse(store.completedSettingsFingerprint)
    delete legacyFingerprint.constraintSemanticsVersion
    store.completedSettingsFingerprint = JSON.stringify(legacyFingerprint)
    expect(store.resultsAreStale).toBe(true)
  })

  it("tracks calculation input changes from the last successful run", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog)
    const completedInput = optimizerInput({
      agentLevel: 60,
      coreSkillLevel: "F",
      cinemaLevel: 2,
      wEngineId: "engine_a",
      wEngineLevel: 60,
      wEngineModificationLevel: 1,
      driveDiscs: [{ id: "equipped-disc" }],
      combatBuffs: {
        activeBuffIds: ["field_buff", "teammate_buff"],
        runtimeInputs: {
          field_buff: { enabled: true, stacks: 2 },
        },
      },
      damage: {
        mode: "adminDefault",
        events: [{
          id: "damage-event",
          kind: "anomaly",
          settlementType: "luminescence",
          teammateAttack: 2800,
          luminescenceDamageSharePct: 50,
        }],
        target: {
          defense: 953,
          resistanceByElement: { physical: 0, fire: 0.1 },
        },
      },
    })

    const runPromise = store.run(catalog, inventoryStore(), completedInput)
    const worker = MockWorker.instances[0]
    const startMessage = worker.messages[0]
    worker.emit({
      type: "complete",
      runId: startMessage.runId,
      result: {
        settings: startMessage.input.settings,
        metrics: { estimatedCombinationCount: 1, processedCombinationCount: 1 },
        results: [{ rank: 1, score: 12345, driveDiscs: sampleWorkerDiscs() }],
      },
    })
    await runPromise

    expect(store.completedCalculationInputFingerprint).toBeTruthy()
    expect(store.calculationInputChanged(completedInput)).toBe(false)
    expect(store.calculationInputChanged({
      ...structuredClone(completedInput),
      ownerId: "another-owner",
      label: "重命名方案",
      settings: { algorithm: "ignored" },
      driveDiscs: [{ id: "another-equipped-disc" }],
    })).toBe(false)

    const changedLuminescenceInput = structuredClone(completedInput)
    changedLuminescenceInput.damage.events[0].luminescenceDamageSharePct = 62.5
    expect(store.calculationInputChanged(changedLuminescenceInput)).toBe(true)
    changedLuminescenceInput.damage.events[0].luminescenceDamageSharePct = 50
    expect(store.calculationInputChanged(changedLuminescenceInput)).toBe(false)

    const changedInput = structuredClone(completedInput)
    changedInput.damage.target.defense = 1000
    expect(store.calculationInputChanged(changedInput)).toBe(true)
    expect(store.calculationInputChanged(completedInput)).toBe(false)

    const reverseObjectKeys = (value: any): any => {
      if (Array.isArray(value)) return value.map(reverseObjectKeys)
      if (!value || typeof value !== "object") return value
      return Object.fromEntries(
        Object.entries(value)
          .reverse()
          .map(([key, item]) => [key, reverseObjectKeys(item)]),
      )
    }
    expect(store.calculationInputChanged(reverseObjectKeys(completedInput))).toBe(false)

    const nextRun = store.run(catalog, inventoryStore(), changedInput)
    expect(store.completedCalculationInputFingerprint).toBe("")
    expect(store.calculationInputChanged(completedInput)).toBe(false)
    store.cancel()
    await nextRun
  })

  it("reuses one worker and transfers an unchanged catalog only once", async () => {
    const changedCatalog = structuredClone(catalog)
    const store = useOptimizerStore()
    store.initialize(catalog)

    const firstRun = store.run(changedCatalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances[0]
    const firstMessage = worker.messages[0]
    expect(firstMessage.catalog).toEqual(catalog)
    worker.emit({
      type: "complete",
      runId: firstMessage.runId,
      result: {
        settings: firstMessage.input.settings,
        metrics: { estimatedCombinationCount: 1, processedCombinationCount: 1 },
        results: [{ rank: 1, score: 1, driveDiscs: sampleWorkerDiscs() }],
      },
    })
    await firstRun

    const secondRun = store.run(changedCatalog, inventoryStore(), optimizerInput())
    const secondMessage = worker.messages[1]
    expect(MockWorker.instances).toHaveLength(1)
    expect(secondMessage.catalog).toBeUndefined()
    worker.emit({
      type: "complete",
      runId: secondMessage.runId,
      result: {
        settings: secondMessage.input.settings,
        metrics: { estimatedCombinationCount: 1, processedCombinationCount: 1 },
        results: [{ rank: 1, score: 1, driveDiscs: sampleWorkerDiscs() }],
      },
    })
    await secondRun
    expect(worker.terminated).toBe(false)
    changedCatalog.driveDiscSets[0].id = "changed"
    const thirdRun = store.run(changedCatalog, inventoryStore(), optimizerInput())
    expect(worker.messages[2].catalog).toEqual(changedCatalog)
    store.cancel()
    await thirdRun
  })

  it("reuses preview data and ignores late messages after leaving the account", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog)
    const preview = store.preview(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances[0]
    expect(worker.messages[0].catalog).toEqual(catalog)
    worker.emit({ type: "preview", runId: worker.messages[0].runId, preview: { metrics: { estimatedCombinationCount: 9 } } })
    await preview
    const pending = store.run(catalog, inventoryStore(), optimizerInput())
    const first = worker.messages[1]
    expect(first.catalog).toBeUndefined()
    const late = worker.onmessage!
    store.cancel()
    await pending
    store.reset()
    const next = store.run(catalog, { ...inventoryStore(), currentOwnerId: "other" }, { ...optimizerInput(), ownerId: "other" })
    const before = JSON.stringify(store.progress)
    late({ data: { type: "progress", runId: first.runId, job: { evaluated: 99 } } })
    late({ data: { type: "complete", runId: first.runId, result: { results: [{ score: 999 }] } } })
    expect(JSON.stringify(store.progress)).toBe(before)
    expect(store.resultSchemes).toEqual([])
    store.cancel()
    await next
  })

  it("creates a fresh worker and retransfers catalog after cancellation", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog)

    const firstRun = store.run(catalog, inventoryStore(), optimizerInput())
    store.cancel()
    await firstRun

    const secondRun = store.run(catalog, inventoryStore(), optimizerInput())
    const secondWorker = MockWorker.instances[1]
    expect(MockWorker.instances).toHaveLength(2)
    expect(secondWorker.messages[0].catalog).toEqual(catalog)
    store.cancel()
    await secondRun
  })

  it("keeps preparation stage progress visible before enumeration starts", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog)

    const runPromise = store.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances[0]
    const startMessage = worker.messages[0]

    worker.emit({
      type: "progress",
      runId: startMessage.runId,
      job: {
        status: "preparing",
        prepareStage: "enumeration-plans",
        prepareStageLabel: "正在构建枚举计划",
        elapsedMs: 500,
        metrics: {
          prepareStage: "enumeration-plans",
          prepareStageLabel: "正在构建枚举计划",
          candidateCountsBySlot: { 1: 10, 2: 8 },
          estimatedCombinationCount: 0,
        },
      },
    })

    expect(store.status).toBe("preparing")
    expect(store.progress.prepareStageLabel).toBe("正在构建枚举计划")
    expect(store.progressMetrics.metrics.candidateCountsBySlot).toEqual({ 1: 10, 2: 8 })

    store.cancel()
    await runPromise
  })

  it("keeps the run active while surfacing the startup preview", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog)

    const runPromise = store.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances[0]
    const startMessage = worker.messages[0]

    worker.emit({
      type: "preview",
      runId: startMessage.runId,
      job: {
        status: "preview",
        settings: { ownerId: "default" },
        estimatedCombinationCount: 1200,
        percent: 0,
        elapsedMs: 180,
        metrics: {
          estimatedCombinationCount: 1200,
          candidateCountsBySlot: { 1: 10, 2: 10, 3: 8, 4: 6, 5: 5, 6: 5 },
          algorithmLabel: "精确超级上界剪枝",
        },
      },
    })

    expect(store.status).toBe("running")
    expect(store.isBusy).toBe(true)
    expect(store.progress.status).toBe("preview")
    expect(store.progress.estimatedCombinationCount).toBe(1200)
    expect(store.progress.elapsedMs).toBe(180)
    expect(store.progress.metrics.candidateCountsBySlot["4"]).toBe(6)

    store.cancel()
    await runPromise
  })

  it("terminates the active worker and resolves run immediately on cancel", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog)

    const runPromise = store.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances[0]

    store.cancel()
    await runPromise

    expect(worker.terminated).toBe(true)
    expect(store.status).toBe("cancelled")
    expect(store.progress.status).toBe("cancelled")
    expect(store.isBusy).toBe(false)
  })

  it("fails and terminates the worker when no progress returns for too long", async () => {
    vi.useFakeTimers()
    const store = useOptimizerStore()
    store.initialize(catalog)

    const runPromise = store.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances[0]

    await vi.advanceTimersByTimeAsync(45_000)
    await runPromise

    expect(worker.terminated).toBe(true)
    expect(store.status).toBe("error")
    expect(store.error).toContain("长时间没有返回进度")
    expect(store.isBusy).toBe(false)
  })

  it("surfaces worker postMessage clone failures instead of staying busy", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog)
    MockWorker.throwOnPostMessage = true

    await store.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances[0]

    expect(worker.terminated).toBe(true)
    expect(store.status).toBe("error")
    expect(store.error).toContain("could not be cloned")
    expect(store.isBusy).toBe(false)
    MockWorker.throwOnPostMessage = false
    const retry = store.run(catalog, inventoryStore(), optimizerInput())
    expect(MockWorker.instances[1].messages[0].catalog).toEqual(catalog)
    store.cancel()
    await retry
  })

  it("sends a trimmed current-owner payload to the optimizer worker", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog)
    const sourceStore = inventoryStore({
      currentOwnerId: "alice",
      owners: [
        { id: "default", label: "默认用户" },
        { id: "alice", label: "Alice" },
      ],
      driveDiscs: [
        {
          id: "alice-disc",
          ownerId: "alice",
          setId: "woodpecker_electro",
          setName: "啄木鸟电音",
          partition: 1,
          rarity: "S",
          level: 15,
          reservedForAgentId: "agent-a",
          excludedForAgentIds: ["retired-agent"],
          mainStat: { stat: "hpFlat", value: 2200 },
          subStats: [{ stat: "critRate", value: 4.8 }],
          source: { type: "scanner", sequence: 1, rawIndex: 3, bulky: true },
        },
        {
          id: "default-disc",
          ownerId: "default",
          setId: "swing_jazz",
          partition: 1,
          mainStat: { stat: "hpFlat", value: 1200 },
          subStats: [],
        },
      ],
    })

    const runPromise = store.run(catalog, reactive(sourceStore), optimizerInput({ ownerId: "alice" }))
    const worker = MockWorker.instances[0]
    const startMessage = worker.messages[0]

    expect(() => structuredClone(startMessage)).not.toThrow()
    expect(startMessage.input.ownerId).toBe("alice")
    expect(startMessage.input.settings.ownerId).toBe("alice")
    expect(startMessage.store.currentOwnerId).toBe("alice")
    expect(startMessage.store.imports).toEqual([])
    expect(startMessage.store.driveDiscLoadouts).toEqual([])
    expect(startMessage.store.driveDiscs.map((disc: any) => disc.id)).toEqual(["alice-disc"])
    expect(startMessage.store.driveDiscs[0].reservedForAgentId).toBe("agent-a")
    expect(startMessage.store.driveDiscs[0].excludedForAgentIds).toEqual(["retired-agent"])
    expect(startMessage.store.driveDiscs[0].source).toEqual({ type: "scanner", sequence: 1, rawIndex: 3 })

    store.cancel()
    await runPromise
  })

  it("surfaces an empty-result reason after a completed worker run", async () => {
    const store = useOptimizerStore()
    store.initialize(catalog)

    const runPromise = store.run(catalog, inventoryStore(), optimizerInput())
    const worker = MockWorker.instances[0]
    const startMessage = worker.messages[0]

    worker.emit({
      type: "complete",
      runId: startMessage.runId,
      result: {
        settings: { ownerId: "default" },
        metrics: {
          estimatedCombinationCount: 0,
          processedCombinationCount: 0,
        },
        results: [],
        error: {
          isError: true,
          reason: "没有符合筛选条件的 4 号位驱动盘。",
        },
      },
    })
    await runPromise

    expect(store.status).toBe("error")
    expect(store.progress.status).toBe("error")
    expect(store.error).toBe("没有符合筛选条件的 4 号位驱动盘。")
    expect(store.resultSchemes).toEqual([])
  })

  describe("saved results", () => {
    const disc = (id: string, partition: number, critRate = 2.4) => ({
      id, partition, setId: "woodpecker_electro", rarity: "S", level: 15,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [{ stat: "critRate", value: critRate }],
    })

    function sixSlots(...items: ReturnType<typeof disc>[]) {
      return [...items, ...Array.from({ length: 6 }, (_, i) => i + 1)
        .filter(slot => !items.some(item => item.partition === slot))
        .map(slot => disc(`fixture-${slot}`, slot))]
    }

    async function completeRun(store: ReturnType<typeof useOptimizerStore>, input: any, results: any[]) {
      const discsById = new Map<string, any>()
      for (const row of results) {
        for (const item of row?.driveDiscs ?? []) {
          if (item?.id) discsById.set(String(item.id), { ownerId: input?.ownerId ?? "default", ...item })
        }
      }
      const runPromise = store.run(catalog, inventoryStore({ driveDiscs: [...discsById.values()] }), input)
      const worker = MockWorker.instances.at(-1)!
      const startMessage = worker.messages.at(-1)
      worker.emit({
        type: "complete",
        runId: startMessage.runId,
        result: { settings: startMessage.input.settings, metrics: { estimatedCombinationCount: 1, processedCombinationCount: 1 }, results },
      })
      await runPromise
    }

    beforeEach(() => { localStorage.removeItem("zzz-calculator.webapp.optimizer-results.v1") })

    it("expires both cached rankings when only base attack changes", async () => {
      const data = useCatalogStore()
      const forAttack = (atkBase: number) => ({ ...catalog, agents: [{ id: "agent_a", level60: { atkBase } }] })
      data.meta = { agents: [{ id: "agent_a" }] }
      data.catalog = forAttack(863)
      const store = useOptimizerStore()
      store.initialize(catalog)
      store.setCatalogFingerprint(data.optimizerFingerprint)
      const discs = sixSlots(disc("a", 1))
      await completeRun(store, optimizerInput(), [{ rank: 1, score: 200, driveDiscs: discs }])
      data.catalog = forAttack(863)
      const restored = useOptimizerStore(createPinia())
      expect(restored.restoreSavedResults("default", "agent_a", discs, data.optimizerFingerprint)).toBe(true)
      data.catalog = forAttack(868)
      expect(data.optimizerFingerprint).not.toBe(store.catalogFingerprint)
      expect(restored.restoreSavedResults("default", "agent_a", discs, data.optimizerFingerprint)).toBe(false)
      expect(restored.resultSchemes).toEqual([])
      expect(useOptimizerStore(createPinia()).restoreSavedResults("default", "agent_a", discs, data.optimizerFingerprint)).toBe(false)
    })

    it("treats corrupt saved conditions as a cache miss", async () => {
      const store = useOptimizerStore()
      store.initialize(catalog)
      const discs = sixSlots(disc("a", 1))
      await completeRun(store, optimizerInput(), [{ rank: 1, score: 200, driveDiscs: discs }])
      const key = "zzz-calculator.webapp.optimizer-results.v1"
      const original = localStorage.getItem(key)!
      for (const settings of [{ minimums: { critRate: { toString: null } } }, { mainStatLimits: { 4: [{ toString: null }] } }]) {
        const cache = JSON.parse(original)
        Object.assign(cache.entries["default::agent_a"].completedSettings, settings)
        localStorage.setItem(key, JSON.stringify(cache))
        const fresh = useOptimizerStore(createPinia())
        expect(fresh.restoreSavedResults("default", "agent_a", discs)).toBe(false)
        expect(fresh.resultSchemes).toEqual([])
      }
    })

    it.each([
      ["previous policy", { constraintSemanticsVersion: 3, enableUpperBoundPruning: false }, { enableUpperBoundPruning: false }],
      ["version only", { constraintSemanticsVersion: 3 }, {}],
      ["missing version", { constraintSemanticsVersion: undefined }, {}],
      ["missing algorithm", { algorithm: undefined }, {}],
      ["missing policy", { enableUpperBoundPruning: undefined }, {}],
      ["disabled policy", { enableUpperBoundPruning: false }, {}],
      ["missing completed flag", {}, { enableUpperBoundPruning: undefined }],
      ["disabled completed flag", {}, { enableUpperBoundPruning: false }],
      ["string completed flag", {}, { enableUpperBoundPruning: "true" }],
    ] as const)("rejects an incompatible v9 cache before normalization: %s", async (_, fingerprintChange, completedChange) => {
      const key = "zzz-calculator.webapp.optimizer-results.v1"
      const store = useOptimizerStore()
      store.initialize(catalog)
      const discs = sixSlots(disc("a", 1))
      await completeRun(store, optimizerInput(), [{ rank: 1, score: 200, driveDiscs: discs }])
      const cache = JSON.parse(localStorage.getItem(key)!)
      const entry = cache.entries["default::agent_a"]
      expect(entry.calculationSemanticsVersion).toBe(9)
      entry.completedSettingsFingerprint = JSON.stringify({
        ...JSON.parse(entry.completedSettingsFingerprint), ...fingerprintChange,
      })
      Object.assign(entry.completedSettings, completedChange)
      localStorage.setItem(key, JSON.stringify(cache))
      const reloaded = useOptimizerStore(createPinia())
      expect(reloaded.restoreSavedResults("default", "agent_a", discs)).toBe(false)
      expect(reloaded.resultSchemes).toEqual([])
      expect(reloaded.completedOwnerId).toBe("")
    })

    it.each([
      { algorithm: "exact-legacy", enableUpperBoundPruning: true },
      { algorithm: "exact-super-bound", enableUpperBoundPruning: false },
      { algorithm: "exact-super-bound", enableUpperBoundPruning: "true" },
      { algorithm: "exact-super-bound", enableUpperBoundPruning: true, minimums: { hp: 999999 } },
      { algorithm: "exact-super-bound", enableUpperBoundPruning: true, fourPieceBuffRuntimeInputs: { "driveDisc4pc:woodpecker_electro.self": { coverage: 0.5 } } },
      { algorithm: "exact-super-bound" },
      undefined,
    ])("rejects a final reply that disagrees with the submitted settings: %j", async settings => {
      const key = "zzz-calculator.webapp.optimizer-results.v1"
      const store = useOptimizerStore()
      store.initialize(catalog)
      const discs = sampleWorkerDiscs()
      await completeRun(store, optimizerInput(), [{ rank: 1, score: 200, driveDiscs: discs }])
      const saved = localStorage.getItem(key)
      expect(saved).toBeTruthy()
      const pending = store.run(catalog, inventoryStore(), optimizerInput())
      const worker = MockWorker.instances.at(-1)!
      const { runId } = worker.messages.at(-1)
      worker.emit({ type: "complete", runId, result: { settings, results: [{ rank: 1, score: 999, driveDiscs: discs }] } })
      await pending
      expect(store.status).toBe("error")
      expect(store.resultSchemes).toEqual([])
      expect(localStorage.getItem(key)).toBe(saved)
    })

    it.each(["cancelled", "error", "complete"])("preserves the previous cache after %s without final rows", async type => {
      const store = useOptimizerStore()
      const key = "zzz-calculator.webapp.optimizer-results.v1"
      await completeRun(store, optimizerInput(), [{ rank: 1, score: 200, driveDiscs: sixSlots(disc("a", 1)) }])
      const saved = localStorage.getItem(key)
      expect(saved).toBeTruthy()
      const pending = store.run(catalog, inventoryStore(), optimizerInput())
      const worker = MockWorker.instances.at(-1)!
      const { runId } = worker.messages.at(-1)
      worker.emit({ type: "progress", runId, job: { currentResults: [{ rank: 1, score: 999, driveDiscs: [{ id: "in-progress" }] }] } })
      expect(store.resultsAreProvisional).toBe(true)
      expect(localStorage.getItem(key)).toBe(saved)
      worker.emit({ type, runId, result: { results: [] }, error: "stopped" })
      await pending
      expect(localStorage.getItem(key)).toBe(saved)
    })

    it("restores the last completed results for the same account and agent after a reload", async () => {
      const store = useOptimizerStore()
      await completeRun(store, optimizerInput(), [
        { rank: 1, score: 200, driveDiscs: sixSlots(disc("a", 1), disc("b", 2)) },
        { rank: 2, score: 150, driveDiscs: sixSlots(disc("a", 1), disc("c", 2)) },
      ])
      expect(store.restoredResultsSavedAt).toBe("")

      setActivePinia(createPinia())
      const reloaded = useOptimizerStore()
      expect(reloaded.restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1), disc("b", 2), disc("c", 2)))).toBe(true)
      expect(reloaded.resultSchemes.map((scheme: any) => scheme.rank)).toEqual([1, 2])
      expect(reloaded.restoredResultsSavedAt).not.toBe("")
      expect(reloaded.completedSettingsFingerprint).toBe(store.completedSettingsFingerprint)

      // 其他账号或角色互不串用
      setActivePinia(createPinia())
      expect(useOptimizerStore().restoreSavedResults("default", "agent_b", sixSlots(disc("a", 1), disc("b", 2)))).toBe(false)
      setActivePinia(createPinia())
      expect(useOptimizerStore().restoreSavedResults("other", "agent_a", sixSlots(disc("a", 1), disc("b", 2)))).toBe(false)
    })

    it("refuses results saved under another catalog fingerprint", async () => {
      const store = useOptimizerStore()
      store.setCatalogFingerprint("catalog-v1")
      await completeRun(store, optimizerInput(), [{ rank: 1, score: 200, driveDiscs: sixSlots(disc("a", 1)) }])

      setActivePinia(createPinia())
      expect(useOptimizerStore().restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1)), "catalog-v2")).toBe(false)

      setActivePinia(createPinia())
      const reloaded = useOptimizerStore()
      expect(reloaded.restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1)), "catalog-v1")).toBe(true)
      expect(reloaded.resultSchemes).toHaveLength(1)
    })

    it("marks restored results from an older constraint fingerprint as stale", async () => {
      const store = useOptimizerStore()
      await completeRun(store, optimizerInput(), [{ rank: 1, score: 200, driveDiscs: sixSlots(disc("a", 1)) }])

      setActivePinia(createPinia())
      const reloaded = useOptimizerStore()
      reloaded.initialize(catalog)
      expect(reloaded.restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1)))).toBe(true)
      const fingerprint = JSON.parse(reloaded.completedSettingsFingerprint)
      delete fingerprint.constraintSemanticsVersion
      reloaded.completedSettingsFingerprint = JSON.stringify(fingerprint)
      expect(reloaded.resultsAreStale).toBe(true)
    })

    it.each(["exact-super-bound", "exact-super-bound-parallel", "exact-legacy", "heuristic-potential",
      "unknown", null, "", undefined])("validates the saved result algorithm %s", algorithm => {
      const entry = {
        calculationSemanticsVersion: 9, completedSettings: { algorithm, enableUpperBoundPruning: true },
        completedSettingsFingerprint: JSON.stringify({ constraintSemanticsVersion: 4, algorithm, enableUpperBoundPruning: true }),
        resultSchemes: [{ rank: 1, score: 100, driveDiscs: sixSlots(disc("ok", 1)) }],
      }
      localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", JSON.stringify({
        version: 2, entries: { "default::agent_a": entry },
      }))
      expect(useOptimizerStore().restoreSavedResults("default", "agent_a", sixSlots(disc("ok", 1))))
        .toBe(algorithm === "exact-super-bound")
    })

    it.each(["savedAt", "completedSettingsFingerprint", "completedInventoryFingerprint",
      "completedCalculationInputFingerprint", "catalogFingerprint"])("rejects corrupted %s before applying a cached result", field => {
      const valid = {
        calculationSemanticsVersion: 9, completedSettings: { algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        completedSettingsFingerprint: JSON.stringify({ constraintSemanticsVersion: 4, algorithm: "exact-super-bound", enableUpperBoundPruning: true }),
        resultSchemes: [{ rank: 1, score: 100, driveDiscs: sixSlots(disc("ok", 1)) }],
      }
      localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", JSON.stringify({
        version: 2, entries: {
          "default::agent_a": { ...valid, [field]: { toString: null } },
          "default::agent_b": valid,
        },
      }))
      const store = useOptimizerStore()
      const previousOwner = store.completedOwnerId
      expect(store.restoreSavedResults("default", "agent_a", sixSlots(disc("ok", 1)))).toBe(false)
      expect(store.completedOwnerId).toBe(previousOwner)
      expect(store.resultSchemes).toEqual([])
      expect(store.restoreSavedResults("default", "agent_b", sixSlots(disc("ok", 1)))).toBe(true)
    })

    it.each(["memory", "reload"])("rejects damaged completed schemes independently in %s", async path => {
      const store = useOptimizerStore()
      const discs = Array.from({ length: 6 }, (_, i) => disc(String(i + 1), i + 1))
      const valid = { score: 42, driveDiscs: discs }
      const rows = [
        { ...valid, rank: 1, score: "bad" },
        { ...valid, rank: 2, driveDiscs: discs.slice(0, 1) },
        { ...valid, rank: 3, driveDiscs: [...discs.slice(0, 5), discs[0]] },
        { ...valid, rank: 4, driveDiscIdsBySlot: { 1: "wrong" } },
        { ...valid, rank: 5 }, { ...valid, rank: 5 },
        { ...valid, rank: 6, driveDiscs: discs.map(d => ({ ...d, id: Number(d.id) })) },
      ]
      await completeRun(store, optimizerInput(), [{ ...valid, rank: 1 }])
      if (path === "memory") store.resultSchemes = rows
      else {
        const key = "zzz-calculator.webapp.optimizer-results.v1"
        const cache = JSON.parse(localStorage.getItem(key)!)
        cache.entries["default::agent_a"].resultSchemes = rows
        localStorage.setItem(key, JSON.stringify(cache))
        setActivePinia(createPinia())
      }
      const target = useOptimizerStore()
      expect(target.restoreSavedResults("default", "agent_a", discs)).toBe(true)
      expect(target.resultSchemes.map(s => s.rank)).toEqual([6])
    })

    it("drops malformed cached discs without losing valid ranks", () => {
      const good = disc("ok", 1)
      const entry = {
        calculationSemanticsVersion: 9, completedSettings: { algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        completedSettingsFingerprint: JSON.stringify({ constraintSemanticsVersion: 4, algorithm: "exact-super-bound", enableUpperBoundPruning: true }),
        resultSchemes: [
          { rank: 1, score: 1, driveDiscs: [null, ...sixSlots(good).slice(1)] },
          { rank: 2, score: 1, driveDiscs: [{ ...good, subStats: [null] }, ...sixSlots(good).slice(1)] },
          { rank: 3, score: 1, driveDiscs: [{ ...good, subStats: {} }, ...sixSlots(good).slice(1)] },
          { rank: 4, score: 80, driveDiscs: sixSlots(good) },
          ...[null, undefined, "bad", -1, 0, 1.5].map(rank => ({ rank, score: 50, driveDiscs: sixSlots(good) })),
          ...["id", "level", "setId", "partition"].map((key, i) => ({
            rank: i + 5, score: 50, driveDiscs: [{ ...good, [key]: { toString: null } }, ...sixSlots(good).slice(1)],
          })),
          { rank: 9, score: 30, driveDiscs: sixSlots(good) },
        ],
      }
      localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", JSON.stringify({
        version: 2, entries: { "default::agent_a": entry },
      }))
      const store = useOptimizerStore()
      expect(store.restoreSavedResults("default", "agent_a", sixSlots(good))).toBe(true)
      expect(store.resultSchemes.map(row => row.rank)).toEqual([4, 9])
    })

    it.each(["memory", "reload"])("keeps original ranks for valid discs in %s", async path => {
      const store = useOptimizerStore()
      await completeRun(store, optimizerInput(), [
        { rank: 1, score: 99, driveDiscs: sixSlots(disc("missing", 1)) },
        { rank: 2, score: 98, driveDiscs: sixSlots(disc("changed", 2)) },
        { rank: 3, score: 97, driveDiscs: sixSlots(disc("unused", 3)) },
        { rank: 4, score: 96, driveDiscs: sixSlots(disc("ok", 4)) },
      ])
      // Exercise a corrupted stored row independently from the Worker protocol.
      if (path === "reload") {
        const key = "zzz-calculator.webapp.optimizer-results.v1"
        const value = JSON.parse(localStorage.getItem(key)!)
        value.entries["default::agent_a"].resultSchemes[2].driveDiscs = []
        localStorage.setItem(key, JSON.stringify(value))
        setActivePinia(createPinia())
      } else store.resultSchemes[2].driveDiscs = []
      const current = useOptimizerStore()
      expect(current.restoreSavedResults("default", "agent_a", [...sixSlots(disc("ok", 4)), disc("changed", 2, 9.6)])).toBe(true)
      expect(current.resultSchemes.map(row => row.rank)).toEqual([4])
      current.restoreSavedResults("default", "agent_a", [])
      expect(current.resultSchemes).toEqual([])
    })

    it("drops schemes whose discs were deleted or changed and restores nothing when none remain", async () => {
      const store = useOptimizerStore()
      await completeRun(store, optimizerInput(), [
        { rank: 1, score: 200, driveDiscs: sixSlots(disc("a", 1), disc("b", 2)) },
        { rank: 2, score: 150, driveDiscs: sixSlots(disc("a", 1), disc("c", 2)) },
      ])

      setActivePinia(createPinia())
      const reloaded = useOptimizerStore()
      // b 的词条变了，c 被删除
      expect(reloaded.restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1), disc("b", 2, 9.6)))).toBe(false)
      expect(reloaded.resultSchemes).toEqual([])

      expect(reloaded.restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1), disc("b", 2, 9.6), disc("c", 2)))).toBe(true)
      expect(reloaded.resultSchemes.map((scheme: any) => scheme.rank)).toEqual([2])
    })

    it("never overwrites live results and clears the restored marker on reset", async () => {
      const store = useOptimizerStore()
      await completeRun(store, optimizerInput(), [{ rank: 1, score: 200, driveDiscs: sixSlots(disc("a", 1)) }])
      expect(store.restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1)))).toBe(false)
      expect(store.restoredResultsSavedAt).toBe("")

      store.reset()
      expect(store.restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1)))).toBe(true)
      expect(store.restoredResultsSavedAt).not.toBe("")
      store.reset()
      expect(store.restoredResultsSavedAt).toBe("")
    })

    it("keeps only the most recent saved result sets", async () => {
      const store = useOptimizerStore()
      for (let index = 0; index < 8; index++) {
        vi.setSystemTime(new Date(Date.UTC(2026, 9, 20, 0, index)))
        await completeRun(store, optimizerInput({ agentId: `agent_${index}` }), [{ rank: 1, score: 100 + index, driveDiscs: sixSlots(disc("a", 1)) }])
      }
      vi.useRealTimers()
      const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer-results.v1") ?? "{}")
      expect(saved.version).toBe(2)
      expect(Object.keys(saved.entries).sort()).toEqual(["default::agent_2", "default::agent_3", "default::agent_4", "default::agent_5", "default::agent_6", "default::agent_7"])
    })

    it("rejects legacy v1 cached results and mismatched calculationSemanticsVersion without discarding optimizer settings", async () => {
      const store = useOptimizerStore()
      store.initialize(catalog)
      store.setFourPieceSets(["set_a"])
      store.setMinimum("atk", 2500)
      const persistedSettingsBefore = localStorage.getItem("zzz-calculator.webapp.optimizer.v1")

      // Simulate pre-Plan-C v1 cache envelope
      localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", JSON.stringify({
        version: 1,
        entries: {
          "default::agent_a": {
            savedAt: "2026-12-17T00:00:00.000Z",
            catalogFingerprint: "",
            resultSchemes: [{ rank: 1, score: 200, driveDiscs: sixSlots(disc("a", 1)) }],
          },
        },
      }))
      setActivePinia(createPinia())
      const afterV1 = useOptimizerStore()
      expect(afterV1.restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1)))).toBe(false)
      expect(afterV1.resultSchemes).toEqual([])
      expect(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")).toBe(persistedSettingsBefore)

      // Simulate v2 envelope with outdated calculationSemanticsVersion
      for (const oldSemanticsVersion of [1, 2, 3, 4, 5, 6, 7, 8]) {
        localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", JSON.stringify({
          version: 2,
          entries: {
            "default::agent_a": {
              savedAt: "2026-12-17T00:00:00.000Z",
              calculationSemanticsVersion: oldSemanticsVersion,
              catalogFingerprint: "",
              resultSchemes: [{ rank: 1, score: 200, driveDiscs: sixSlots(disc("a", 1)) }],
            },
          },
        }))
        setActivePinia(createPinia())
        expect(useOptimizerStore().restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1)))).toBe(false)
      }

      // Older calculation input fingerprint without calculationSemanticsVersion must be marked stale
      setActivePinia(createPinia())
      const fresh = useOptimizerStore()
      await completeRun(fresh, optimizerInput(), [{ rank: 1, score: 200, driveDiscs: sixSlots(disc("a", 1)) }])
      const parsedInputFp = JSON.parse(fresh.completedCalculationInputFingerprint)
      expect(parsedInputFp.calculationSemanticsVersion).toBe(9)
      // A v8 result can have valid settings but predate negative-debuff coverage/critDmg lower-bound and leaf guard fixes.
      const key = "zzz-calculator.webapp.optimizer-results.v1"
      const old = JSON.parse(localStorage.getItem(key)!)
      old.entries["default::agent_a"].calculationSemanticsVersion = 8
      localStorage.setItem(key, JSON.stringify(old))
      expect(useOptimizerStore(createPinia()).restoreSavedResults("default", "agent_a", sixSlots(disc("a", 1)))).toBe(false)
      expect(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")).toBe(persistedSettingsBefore)
      delete parsedInputFp.calculationSemanticsVersion
      fresh.completedCalculationInputFingerprint = JSON.stringify(parsedInputFp)
      expect(fresh.calculationInputChanged(optimizerInput())).toBe(true)
    })

    it("invalidates v8 cached rankings across accounts while preserving fallback localStorage user data, allowing v9 rerun restore with strict account isolation", async () => {
      const resultsKey = "zzz-calculator.webapp.optimizer-results.v1"
      const optimizerKey = "zzz-calculator.webapp.optimizer.v1"
      const accountKey = "zzz-calculator.currentAccount.v1"
      const userStoreKey = "zzz-calculator.userStore.v1"
      const buildKey = "zzz-calculator.webapp.build.v1"

      const discsA = sixSlots(disc("accA", 1))
      const discsB = sixSlots(disc("accB", 1))
      // selection-storage.js stores the raw ownerId string under CURRENT_ACCOUNT_STORAGE_KEY.
      const seededAccount = "account_a"
      // Fallback localStorage inventory snapshot (not IndexedDB primary store).
      const seededUserStore = JSON.stringify({
        version: 1,
        currentOwnerId: "account_a",
        owners: [{ id: "account_a", label: "账号A" }, { id: "account_b", label: "账号B" }],
        driveDiscs: [...discsA, ...discsB],
        driveDiscLoadouts: [{ id: "loadout_keep", ownerId: "account_a", agentId: "agent_a", name: "保留套装" }],
      })
      const seededBuild = JSON.stringify({
        version: 2,
        currentOwnerId: "account_a",
        byOwner: {
          account_a: {
            currentAgentId: "agent_a",
            byAgent: {
              agent_a: {
                damage: { mode: "custom", events: [{ id: "custom-rot-1", kind: "direct", count: 3 }] },
              },
            },
          },
        },
      })
      localStorage.setItem(accountKey, seededAccount)
      localStorage.setItem(userStoreKey, seededUserStore)
      localStorage.setItem(buildKey, seededBuild)

      const store = useOptimizerStore()
      store.setCatalogFingerprint("cat-v1")
      store.initialize(preferredCatalog, preferredAgentA)
      store.setFourPieceSets(["woodpecker_electro"])
      store.setTwoPieceSetIds(["swing_jazz"])
      store.applyAdvancedSettings({
        mainStatLimits: { 4: ["critRate"], 5: [], 6: [] },
        minimums: { atk: 2600 },
      })
      const persistedSettingsBefore = localStorage.getItem(optimizerKey)
      expect(persistedSettingsBefore).toBeTruthy()

      // Seed genuinely valid entries via real completed runs for both accounts first,
      // then downgrade ONLY calculationSemanticsVersion to 8 so rejection proves version-gating alone.
      await completeRun(
        store,
        optimizerInput({ ownerId: "account_a", agentId: "agent_a" }),
        [{ rank: 1, score: 188, driveDiscs: discsA }],
      )
      await completeRun(
        store,
        optimizerInput({ ownerId: "account_b", agentId: "agent_a" }),
        [{ rank: 1, score: 199, driveDiscs: discsB }],
      )
      // Positive control: before downgrading to v8, both valid entries restore cleanly
      setActivePinia(createPinia())
      expect(useOptimizerStore().restoreSavedResults("account_a", "agent_a", discsA, "cat-v1")).toBe(true)
      setActivePinia(createPinia())
      expect(useOptimizerStore().restoreSavedResults("account_b", "agent_a", discsB, "cat-v1")).toBe(true)

      // Downgrade ONLY calculationSemanticsVersion (8) on both accounts
      const rawCache = JSON.parse(localStorage.getItem(resultsKey)!)
      for (const entryKey of ["account_a::agent_a", "account_b::agent_a"]) {
        const entry = rawCache.entries[entryKey]
        expect(entry.calculationSemanticsVersion).toBe(9)
        expect(typeof entry.completedSettingsFingerprint).toBe("string")
        expect(entry.completedSettingsFingerprint.length).toBeGreaterThan(2)
        entry.calculationSemanticsVersion = 8
        const inputFp = JSON.parse(entry.completedCalculationInputFingerprint)
        inputFp.calculationSemanticsVersion = 8
        entry.completedCalculationInputFingerprint = JSON.stringify(inputFp)
      }
      localStorage.setItem(resultsKey, JSON.stringify(rawCache))

      // Neither account restores stale v8 rankings, and all user data/settings remain intact
      setActivePinia(createPinia())
      const freshA = useOptimizerStore()
      freshA.setCatalogFingerprint("cat-v1")
      expect(freshA.restoreSavedResults("account_a", "agent_a", discsA, "cat-v1")).toBe(false)
      expect(freshA.resultSchemes).toEqual([])
      expect(localStorage.getItem(accountKey)).toBe(seededAccount)
      expect(localStorage.getItem(userStoreKey)).toBe(seededUserStore)
      expect(localStorage.getItem(buildKey)).toBe(seededBuild)
      expect(localStorage.getItem(optimizerKey)).toBe(persistedSettingsBefore)

      setActivePinia(createPinia())
      const freshB = useOptimizerStore()
      freshB.setCatalogFingerprint("cat-v1")
      expect(freshB.restoreSavedResults("account_b", "agent_a", discsB, "cat-v1")).toBe(false)
      expect(freshB.resultSchemes).toEqual([])

      // Account A reruns -> saves v9 entry and restores cleanly on reload
      setActivePinia(createPinia())
      const rerunA = useOptimizerStore()
      rerunA.setCatalogFingerprint("cat-v1")
      rerunA.initialize(preferredCatalog, preferredAgentA)
      await completeRun(
        rerunA,
        optimizerInput({ ownerId: "account_a", agentId: "agent_a" }),
        [{ rank: 1, score: 255, driveDiscs: discsA }],
      )
      const cacheAfterA = JSON.parse(localStorage.getItem(resultsKey)!)
      expect(cacheAfterA.entries["account_a::agent_a"].calculationSemanticsVersion).toBe(9)
      expect(cacheAfterA.entries["account_b::agent_a"].calculationSemanticsVersion).toBe(8)

      setActivePinia(createPinia())
      const reloadedA = useOptimizerStore()
      expect(reloadedA.restoreSavedResults("account_a", "agent_a", discsA, "cat-v1")).toBe(true)
      expect(reloadedA.resultSchemes).toHaveLength(1)
      expect(reloadedA.resultSchemes[0].score).toBe(255)
      expect(reloadedA.completedOwnerId).toBe("account_a")

      // Cross-account isolation: Account B still cannot restore its v8 entry and cannot read Account A's v9 entry
      expect(reloadedA.restoreSavedResults("account_b", "agent_a", discsB, "cat-v1")).toBe(false)
      expect(reloadedA.resultSchemes).toEqual([])
      expect(reloadedA.completedOwnerId).toBe("")
      setActivePinia(createPinia())
      const reloadedB = useOptimizerStore()
      expect(reloadedB.restoreSavedResults("account_b", "agent_a", discsB, "cat-v1")).toBe(false)
      expect(reloadedB.resultSchemes).toEqual([])

      // Account selection, fallback localStorage inventory, custom rotation, and manual limit settings remain untouched
      expect(localStorage.getItem(accountKey)).toBe(seededAccount)
      expect(localStorage.getItem(userStoreKey)).toBe(seededUserStore)
      expect(localStorage.getItem(buildKey)).toBe(seededBuild)
      expect(localStorage.getItem(optimizerKey)).toBe(persistedSettingsBefore)
    })

    it("normalizes legacy string slots 1..6 during cache restoration while rejecting invalid string slots", () => {
      const liveDiscs = sixSlots(disc("s1", 1))
      const stringSlotDiscs = liveDiscs.map(item => ({ ...item, partition: String(item.partition) }))
      const badSlotDiscs = liveDiscs.map((item, idx) => (idx === 0 ? { ...item, partition: "1.5" } : item))
      const key = "zzz-calculator.webapp.optimizer-results.v1"
      localStorage.setItem(key, JSON.stringify({
        version: 2,
        entries: {
          "default::agent_a": {
            savedAt: "2026-12-22T00:00:00.000Z",
            calculationSemanticsVersion: 9,
            catalogFingerprint: "",
            completedSettings: { algorithm: "exact-super-bound", enableUpperBoundPruning: true },
            completedSettingsFingerprint: JSON.stringify({ constraintSemanticsVersion: 4, algorithm: "exact-super-bound", enableUpperBoundPruning: true }),
            resultSchemes: [
              { rank: 1, score: 300, driveDiscs: stringSlotDiscs },
              { rank: 2, score: 250, driveDiscs: badSlotDiscs },
            ],
          },
        },
      }))
      setActivePinia(createPinia())
      const store = useOptimizerStore()
      expect(store.restoreSavedResults("default", "agent_a", liveDiscs)).toBe(true)
      expect(store.resultSchemes.map(r => r.rank)).toEqual([1])
      expect(store.resultSchemes[0].driveDiscs.every((d: any) => typeof d.partition === "number")).toBe(true)
    })
  })

  describe("optimization objectives persistence and guards", () => {
    it("preserves custom manual priorities and source flags through modalConfig re-save and reload", () => {
      const yaojiayin = {
        id: "yaojiayin",
        specialty: "support",
        preferredDriveDiscs: {
          defaultSetId: "woodpecker_electro",
          optimizationPriorities: [
            { type: "reach", stat: "atk", value: 3429 },
            { type: "maximize", stat: "energyRegen" },
            { type: "output" },
          ],
        },
      }
      const store = useOptimizerStore()
      store.initialize(preferredCatalog, yaojiayin)
      expect(store.objectiveMode).toBe("priority")
      expect(store.optimizationPriorities[0]).toEqual({ type: "reach", stat: "atk", value: 3429 })
      expect(store.prioritiesSource).toBe("preferred")

      // User edits target to 2100
      store.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [
          { type: "reach", stat: "atk", value: 2100 },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
        prioritiesSource: "manual",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      }, yaojiayin.id)

      // Worker settings must stay clean (no source flags)
      expect(store.settings).not.toHaveProperty("objectiveModeSource")
      expect(store.settings).not.toHaveProperty("prioritiesSource")

      // Reopen modal via modalConfig and re-save without edits
      const modalSnapshot = JSON.parse(JSON.stringify(store.modalConfig))
      expect(modalSnapshot.prioritiesSource).toBe("manual")
      expect(modalSnapshot.objectiveModeSource).toBe("manual")
      expect(modalSnapshot.optimizationPriorities[0]).toEqual({ type: "reach", stat: "atk", value: 2100 })
      store.applyAdvancedSettings(modalSnapshot, yaojiayin.id)

      // Simulate page refresh
      setActivePinia(createPinia())
      const reloaded = useOptimizerStore()
      reloaded.initialize(preferredCatalog, yaojiayin)
      expect(reloaded.objectiveMode).toBe("priority")
      expect(reloaded.objectiveModeSource).toBe("manual")
      expect(reloaded.prioritiesSource).toBe("manual")
      expect(reloaded.optimizationPriorities[0]).toEqual({ type: "reach", stat: "atk", value: 2100 })

      // Switching to damage keeps saved manual priorities intact in modalConfig
      reloaded.setObjectiveMode("damage", yaojiayin, yaojiayin.id)
      expect(reloaded.settings.objectiveMode).toBe("damage")
      expect(reloaded.settings.optimizationPriorities).toEqual([])
      expect(reloaded.modalConfig.prioritiesSource).toBe("manual")
      expect(reloaded.modalConfig.optimizationPriorities[0]).toEqual({ type: "reach", stat: "atk", value: 2100 })
    })

    it("falls back to damage mode whenever priority mode has no active stat rules", () => {
      const noRecAgent = { id: "miyabi", specialty: "anomaly", preferredDriveDiscs: { defaultSetId: "woodpecker_electro" } }
      // Legacy persisted priority + [] state
      localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
        version: 4,
        currentAgentId: "miyabi",
        byAgent: {
          miyabi: {
            algorithm: "exact-super-bound",
            objectiveMode: "priority",
            objectiveModeSource: "manual",
            optimizationPriorities: [],
            prioritiesSource: "manual",
          },
        },
      }))
      const store = useOptimizerStore()
      store.initialize(preferredCatalog, noRecAgent)
      expect(store.objectiveMode).toBe("damage")
      expect(store.settings.objectiveMode).toBe("damage")
      expect(store.modalConfig.objectiveMode).toBe("damage")

      // Direct applyAdvancedSettings with priority + [] also coerces to damage
      store.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [],
        prioritiesSource: "manual",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      }, noRecAgent.id)
      expect(store.objectiveMode).toBe("damage")
      const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")!)
      expect(saved.byAgent.miyabi.objectiveMode).toBe("damage")

      // Direct setObjectiveMode without rules stays on damage
      store.setObjectiveMode("priority", noRecAgent, noRecAgent.id)
      expect(store.objectiveMode).toBe("damage")
    })

    it("preserves unknown deleted_mech dynamic target on load/reload without opening modal or saving", () => {
      const yaojiayin = {
        id: "yaojiayin",
        specialty: "support",
        combatBuffs: {
          sharedMechanisms: [{
            id: "core_andante_atk",
            name: { zhCN: "《如歌的行板》核心加攻" },
            effects: [{
              id: "core_andante_atk_flat",
              type: "formula",
              stat: "atkFlat",
              source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x" },
              formula: { expression: "clamp(x * 0.35, 0, 1200)", parameters: {} },
            }],
          }],
        },
        preferredDriveDiscs: {
          defaultSetId: "woodpecker_electro",
          optimizationPriorities: [
            { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk" } },
            { type: "maximize", stat: "energyRegen" },
            { type: "output" },
          ],
        },
      }
      for (const savedPriorities of [
        [
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "deleted_mech" } },
          { type: "output" },
        ],
        [
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "deleted_mech" } },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
      ]) {
        localStorage.clear()
        localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
          version: 4,
          currentAgentId: "yaojiayin",
          byAgent: {
            yaojiayin: {
              objectiveMode: "priority",
              objectiveModeSource: "manual",
              prioritiesSource: "manual",
              optimizationPriorities: savedPriorities,
            },
          },
        }))
        setActivePinia(createPinia())
        const store = useOptimizerStore()
        store.loadAgentSettings(yaojiayin, preferredCatalog)
        expect(store.objectiveMode).toBe("priority")
        expect(store.objectiveModeSource).toBe("manual")
        expect(store.prioritiesSource).toBe("manual")
        expect(store.optimizationPriorities).toEqual(savedPriorities)
        expect(store.modalConfig.optimizationPriorities).toEqual(savedPriorities)

        const persisted = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")!)
        expect(persisted.byAgent.yaojiayin.objectiveMode).toBe("priority")
        expect(persisted.byAgent.yaojiayin.optimizationPriorities).toEqual(savedPriorities)

        // Simulate reload without ever opening modal or saving
        setActivePinia(createPinia())
        const reloaded = useOptimizerStore()
        reloaded.loadAgentSettings(yaojiayin, preferredCatalog)
        expect(reloaded.objectiveMode).toBe("priority")
        expect(reloaded.optimizationPriorities).toEqual(savedPriorities)
      }
    })

    it("refuses to run or write cache when priority mode has stale/deleted dynamic targets, and rejects priority results missing rankingValues", async () => {
      const yaojiayin = {
        id: "yaojiayin",
        specialty: "support",
        combatBuffs: {
          sharedMechanisms: [{
            id: "core_andante_atk",
            name: { zhCN: "《如歌的行板》核心加攻" },
            effects: [{
              id: "core_andante_atk_flat",
              type: "formula",
              stat: "atkFlat",
              source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x" },
              formula: { expression: "clamp(x * 0.35, 0, 1200)", parameters: {} },
            }],
          }],
        },
        preferredDriveDiscs: { defaultSetId: "woodpecker_electro" },
      }
      const catalogWithYao = {
        ...preferredCatalog,
        agents: [yaojiayin],
        agentsMap: new Map([["yaojiayin", yaojiayin]]),
      }
      localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
        version: 4,
        currentAgentId: "yaojiayin",
        byAgent: {
          yaojiayin: {
            objectiveMode: "priority",
            objectiveModeSource: "manual",
            prioritiesSource: "manual",
            optimizationPriorities: [
              { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk", effectId: "stale_id" } },
              { type: "output" },
            ],
            fourPieceSetIds: ["woodpecker_electro"],
            fourPieceSetSource: "manual",
          },
        },
      }))
      const store = useOptimizerStore()
      store.loadAgentSettings(yaojiayin, catalogWithYao)
      const workersBefore = MockWorker.instances.length
      await store.run(catalogWithYao, inventoryStore(), { ...optimizerInput(), agentId: "yaojiayin" })
      expect(MockWorker.instances.length).toBe(workersBefore)
      expect(store.status).toBe("error")
      expect(store.error).toContain("已失效的动态优化目标")
      expect(store.resultSchemes).toEqual([])
      expect(localStorage.getItem("zzz-calculator.webapp.optimizer-results.v1")).toBeNull()

      // Explicitly switching to damage mode allows running cleanly
      store.setObjectiveMode("damage", yaojiayin, yaojiayin.id)
      const dmgRun = store.run(catalogWithYao, inventoryStore(), { ...optimizerInput(), agentId: "yaojiayin" })
      const dmgWorker = MockWorker.instances.at(-1)!
      dmgWorker.emit({
        type: "complete",
        runId: dmgWorker.messages.at(-1).runId,
        result: {
          settings: store.settings,
          metrics: { evaluated: 1, estimatedCombinationCount: 1 },
          results: [{ rank: 1, score: 338528, fourPieceSetId: "woodpecker_electro", driveDiscs: inventoryStore().driveDiscs }],
        },
      })
      await dmgRun
      expect(store.status).toBe("done")
      expect(store.resultSchemes).toHaveLength(1)
      expect(localStorage.getItem("zzz-calculator.webapp.optimizer-results.v1")).not.toBeNull()

      // Defense in depth: priority completion missing rankingValues must fail and not write cache
      localStorage.removeItem("zzz-calculator.webapp.optimizer-results.v1")
      store.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [{ type: "maximize", stat: "energyRegen" }, { type: "output" }],
        prioritiesSource: "manual",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      }, yaojiayin.id)
      const badPrioRun = store.run(catalogWithYao, inventoryStore(), { ...optimizerInput(), agentId: "yaojiayin" })
      const prioWorker = MockWorker.instances.at(-1)!
      prioWorker.emit({
        type: "complete",
        runId: prioWorker.messages.at(-1).runId,
        result: {
          settings: store.settings,
          metrics: { evaluated: 1, estimatedCombinationCount: 1 },
          results: [{ rank: 1, score: 338528, fourPieceSetId: "woodpecker_electro", driveDiscs: inventoryStore().driveDiscs }],
        },
      })
      await badPrioRun
      expect(store.status).toBe("error")
      expect(store.error).toContain("缺少优先级排序向量")
      expect(localStorage.getItem("zzz-calculator.webapp.optimizer-results.v1")).toBeNull()
    })

    it("validates priority worker replies and cached v5 entries strictly against submitted intent", async () => {
      const yaojiayin = {
        id: "yaojiayin",
        specialty: "support",
        preferredDriveDiscs: { defaultSetId: "woodpecker_electro" },
      }
      const catalogWithYao = {
        ...preferredCatalog,
        agents: [yaojiayin],
        agentsMap: new Map([["yaojiayin", yaojiayin]]),
      }
      const reachPriorities = [
        { type: "reach" as const, stat: "energyRegen", value: 1.8 },
        { type: "output" as const },
      ]
      const store = useOptimizerStore()
      store.setCatalogFingerprint("cat-fp-1")
      store.loadAgentSettings(yaojiayin, catalogWithYao)
      store.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: reachPriorities,
        prioritiesSource: "manual",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      }, yaojiayin.id)

      const runWithMockReply = async (resultPayload: any) => {
        localStorage.removeItem("zzz-calculator.webapp.optimizer-results.v1")
        const pending = store.run(catalogWithYao, inventoryStore(), { ...optimizerInput(), agentId: "yaojiayin" })
        const worker = MockWorker.instances.at(-1)!
        worker.emit({
          type: "complete",
          runId: worker.messages.at(-1).runId,
          result: resultPayload,
        })
        await pending
      }

      const baseDiscs = inventoryStore().driveDiscs
      // 1. Tampered reply settings.objectiveMode === "damage" must fail and not write cache
      await runWithMockReply({
        settings: { ...store.settings, objectiveMode: "damage" },
        metrics: { evaluated: 1, estimatedCombinationCount: 1 },
        results: [{ rank: 1, score: 338528, fourPieceSetId: "woodpecker_electro", driveDiscs: baseDiscs }],
      })
      expect(store.status).toBe("error")
      expect(store.error).toContain("缺少优先级排序向量")
      expect(localStorage.getItem("zzz-calculator.webapp.optimizer-results.v1")).toBeNull()

      // 2. Truncated rankingValues ([1], expected 3) must fail and not write cache
      await runWithMockReply({
        settings: store.settings,
        metrics: { evaluated: 1, estimatedCombinationCount: 1 },
        results: [{
          rank: 1,
          score: 338528,
          rankingValues: [1],
          objectiveValues: { energyRegen: 2.16 },
          fourPieceSetId: "woodpecker_electro",
          driveDiscs: baseDiscs,
        }],
      })
      expect(store.status).toBe("error")
      expect(store.error).toContain("缺少优先级排序向量")
      expect(localStorage.getItem("zzz-calculator.webapp.optimizer-results.v1")).toBeNull()

      // 3. Missing objectiveValues or missing target stat key must fail and not write cache
      for (const badRow of [
        { rank: 1, score: 338528, rankingValues: [1, 0, 338528], fourPieceSetId: "woodpecker_electro", driveDiscs: baseDiscs },
        { rank: 1, score: 338528, rankingValues: [1, 0, 338528], objectiveValues: { hp: 16907 }, fourPieceSetId: "woodpecker_electro", driveDiscs: baseDiscs },
      ]) {
        await runWithMockReply({
          settings: store.settings,
          metrics: { evaluated: 1, estimatedCombinationCount: 1 },
          results: [badRow],
        })
        expect(store.status).toBe("error")
        expect(store.error).toContain("缺少优先级排序向量")
        expect(localStorage.getItem("zzz-calculator.webapp.optimizer-results.v1")).toBeNull()
      }

      // 4. Valid 3-element rankingValues + complete objectiveValues succeeds, saves cache, and restores cleanly
      await runWithMockReply({
        settings: store.settings,
        metrics: { evaluated: 1, estimatedCombinationCount: 1 },
        results: [{
          rank: 1,
          score: 338528,
          rankingValues: [1, 0, 338528],
          objectiveValues: { energyRegen: 2.16 },
          fourPieceSetId: "woodpecker_electro",
          driveDiscs: baseDiscs,
        }],
      })
      expect(store.status).toBe("done")
      expect(store.resultSchemes).toHaveLength(1)
      const savedRaw = localStorage.getItem("zzz-calculator.webapp.optimizer-results.v1")
      expect(savedRaw).not.toBeNull()

      const restoredValid = useOptimizerStore(createPinia())
      expect(restoredValid.restoreSavedResults("default", "yaojiayin", baseDiscs, "cat-fp-1")).toBe(true)
      expect(restoredValid.resultSchemes).toHaveLength(1)

      // 5. Corrupted v7 cache entries (truncated rankingValues / missing objectiveValues / tampered completedSettings vs fingerprint) are rejected
      for (const mutate of [
        (entry: any) => { entry.resultSchemes[0].rankingValues = [1] },
        (entry: any) => { delete entry.resultSchemes[0].objectiveValues.energyRegen },
        (entry: any) => { delete entry.resultSchemes[0].objectiveValues },
        // Keep priority completedSettingsFingerprint intact, tamper completedSettings.objectiveMode to "damage" and strip rankingValues
        (entry: any) => {
          entry.completedSettings.objectiveMode = "damage"
          delete entry.resultSchemes[0].rankingValues
        },
        // Keep priority completedSettingsFingerprint intact, clear completedSettings.optimizationPriorities and strip rankingValues
        (entry: any) => {
          entry.completedSettings.optimizationPriorities = []
          delete entry.resultSchemes[0].rankingValues
        },
        // Keep priority completedSettingsFingerprint (1.8) intact, alter only threshold value in completedSettings to 3
        (entry: any) => {
          entry.completedSettings.optimizationPriorities[0].value = 3
        },
        // Damage-mode fingerprint contradicted by completedSettings.objectiveMode === "priority"
        (entry: any) => {
          const fp = JSON.parse(entry.completedSettingsFingerprint)
          delete fp.objectiveMode
          delete fp.optimizationPriorities
          entry.completedSettingsFingerprint = JSON.stringify(fp)
        },
        // Missing / empty / truncated completedSettingsFingerprint must be rejected on v7 cache restore
        (entry: any) => {
          delete entry.completedSettingsFingerprint
        },
        (entry: any) => {
          entry.completedSettingsFingerprint = ""
        },
        (entry: any) => {
          entry.completedSettingsFingerprint = '{"constraintSemanticsVersion":2,"objectiveMode":"priority"'
        },
      ]) {
        const parsed = JSON.parse(savedRaw!)
        mutate(parsed.entries["default::yaojiayin"])
        localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", JSON.stringify(parsed))
        const restoredBad = useOptimizerStore(createPinia())
        expect(restoredBad.restoreSavedResults("default", "yaojiayin", baseDiscs, "cat-fp-1")).toBe(false)
        expect(restoredBad.resultSchemes).toEqual([])
      }

      // 6. Normal stale-result viewing still works: changing UI threshold to 3 restores intact 1.8 cache and marks it stale
      localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", savedRaw!)
      const staleViewer = useOptimizerStore(createPinia())
      staleViewer.loadAgentSettings(yaojiayin, catalogWithYao)
      staleViewer.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [{ type: "reach", stat: "energyRegen", value: 3 }, { type: "output" }],
        prioritiesSource: "manual",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      }, yaojiayin.id)
      expect(staleViewer.restoreSavedResults("default", "yaojiayin", baseDiscs, "cat-fp-1")).toBe(true)
      expect(staleViewer.resultSchemes).toHaveLength(1)
      expect(staleViewer.resultsAreStale).toBe(true)
      // Defense in depth: empty in-memory completedSettingsFingerprint must also be treated as stale
      staleViewer.completedSettingsFingerprint = ""
      expect(staleViewer.resultsAreStale).toBe(true)

      // 7. P2-1 full-field fingerprint tampering, rankingValues semantic tampering, and empty inventory/input fingerprints
      const parsedTamperCases = [
        // Tamper minimums inside completedSettingsFingerprint while completedSettings.minimums stays {}
        (entry: any) => {
          const fp = JSON.parse(entry.completedSettingsFingerprint)
          fp.minimums = { hp: 99999 }
          entry.completedSettingsFingerprint = JSON.stringify(fp)
        },
        // Tamper reach met flag to invalid value 42
        (entry: any) => {
          entry.resultSchemes[0].rankingValues = [42, 0, 338528]
        },
        // Tamper reach met=1 with non-zero second slot
        (entry: any) => {
          entry.resultSchemes[0].rankingValues = [1, 2.16, 338528]
        },
        // Tamper output slot to diverge from row score
        (entry: any) => {
          entry.resultSchemes[0].rankingValues = [1, 0, 999999]
        },
        // Tamper algorithm inside fingerprint
        (entry: any) => {
          const fp = JSON.parse(entry.completedSettingsFingerprint)
          fp.algorithm = "exact-legacy"
          entry.completedSettingsFingerprint = JSON.stringify(fp)
        },
      ]
      for (const mutate of parsedTamperCases) {
        const parsed = JSON.parse(savedRaw!)
        mutate(parsed.entries["default::yaojiayin"])
        localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", JSON.stringify(parsed))
        const bad = useOptimizerStore(createPinia())
        expect(bad.restoreSavedResults("default", "yaojiayin", baseDiscs, "cat-fp-1")).toBe(false)
        expect(bad.resultSchemes).toEqual([])
      }

      // Empty inventory/calculation fingerprints on an existing completed result must mark stale
      localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", savedRaw!)
      const missingFpStore = useOptimizerStore(createPinia())
      expect(missingFpStore.restoreSavedResults("default", "yaojiayin", baseDiscs, "cat-fp-1")).toBe(true)
      missingFpStore.completedCalculationInputFingerprint = ""
      expect(missingFpStore.calculationInputChanged({ agentId: "yaojiayin", coreSkillLevel: "A" })).toBe(true)
      missingFpStore.completedInventoryFingerprint = ""
      expect(missingFpStore.inventoryRestrictionsChanged(inventoryStore(baseDiscs), "default", "yaojiayin")).toBe(true)
    })

    it("restores real-Worker replies with explicitMainStatLimits slots 1..6 and rejects non-empty slot 1 tampering", async () => {
      const robinAgent = {
        id: "robin",
        specialty: "support",
        preferredDriveDiscs: { defaultSetId: "woodpecker_electro" },
      }
      const catalogWithRobin = {
        ...preferredCatalog,
        agents: [robinAgent],
        agentsMap: new Map([["robin", robinAgent]]),
      }
      const baseDiscs = inventoryStore().driveDiscs
      for (const mode of ["priority", "damage"] as const) {
        localStorage.removeItem("zzz-calculator.webapp.optimizer-results.v1")
        const store = useOptimizerStore(createPinia())
        store.setCatalogFingerprint("cat-fp-1")
        store.loadAgentSettings(robinAgent, catalogWithRobin)
        store.applyAdvancedSettings({
          objectiveMode: mode,
          objectiveModeSource: "manual",
          optimizationPriorities: mode === "priority"
            ? [{ type: "reach", stat: "hp", value: 16908 }, { type: "output" }]
            : [],
          prioritiesSource: "manual",
          fourPieceBuffMode: "manual",
          fourPieceBuffRuntimeInputs: {},
          mainStatLimits: { "4": [], "5": [], "6": [] },
          minimums: {},
        }, robinAgent.id)
        const pending = store.run(catalogWithRobin, inventoryStore(), { ...optimizerInput(), agentId: "robin" })
        const worker = MockWorker.instances.at(-1)!
        worker.emit({
          type: "complete",
          runId: worker.messages.at(-1).runId,
          result: {
            settings: {
              ...store.settings,
              mainStatLimits: { "1": [], "2": [], "3": [], "4": [], "5": [], "6": [] },
              explicitMainStatLimits: { "1": [], "2": [], "3": [], "4": [], "5": [], "6": [] },
            },
            metrics: { evaluated: 1, estimatedCombinationCount: 1 },
            results: [{
              rank: 1,
              score: 123456,
              ...(mode === "priority"
                ? { rankingValues: [1, 0, 123456], objectiveValues: { hp: 16908 } }
                : {}),
              fourPieceSetId: "woodpecker_electro",
              driveDiscs: baseDiscs,
            }],
          },
        })
        await pending
        expect(store.status).toBe("done")

        const reloaded = useOptimizerStore(createPinia())
        reloaded.setCatalogFingerprint("cat-fp-1")
        reloaded.loadAgentSettings(robinAgent, catalogWithRobin)
        reloaded.applyAdvancedSettings({
          objectiveMode: mode,
          objectiveModeSource: "manual",
          optimizationPriorities: mode === "priority"
            ? [{ type: "reach", stat: "hp", value: 16908 }, { type: "output" }]
            : [],
          prioritiesSource: "manual",
          fourPieceBuffMode: "manual",
          fourPieceBuffRuntimeInputs: {},
          mainStatLimits: { "4": [], "5": [], "6": [] },
          minimums: {},
        }, robinAgent.id)
        expect(reloaded.restoreSavedResults("default", "robin", baseDiscs, "cat-fp-1")).toBe(true)
        expect(reloaded.resultSchemes).toHaveLength(1)
        expect(reloaded.resultsAreStale).toBe(false)

        // Tampering a non-empty slot 1 constraint in completedSettings.explicitMainStatLimits must be rejected
        const key = "zzz-calculator.webapp.optimizer-results.v1"
        const parsed = JSON.parse(localStorage.getItem(key)!)
        parsed.entries["default::robin"].completedSettings.explicitMainStatLimits["1"] = ["hpFlat"]
        localStorage.setItem(key, JSON.stringify(parsed))
        const tampered = useOptimizerStore(createPinia())
        expect(tampered.restoreSavedResults("default", "robin", baseDiscs, "cat-fp-1")).toBe(false)
        expect(tampered.resultSchemes).toEqual([])
      }
    })

    it("cross-checks reach met bits against submitted static and dynamic thresholds on restore", async () => {
      const robinAgent = {
        id: "robin",
        specialty: "support",
        preferredDriveDiscs: {
          defaultSetId: "woodpecker_electro",
          defaultObjectiveMode: "priority",
          optimizationPriorities: [
            { type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "guardian_aria" } },
            { type: "output" },
          ],
        },
        combatBuffs: {
          sharedMechanisms: [{
            id: "guardian_aria",
            name: { zhCN: "守护咏叹" },
            effects: [{
              id: "guardian_aria_rule",
              type: "formula",
              stat: "atkFlat",
              mode: "flat",
              source: { kind: "outOfCombatStat", stat: "hp", unit: "storedValue", variable: "x" },
              formula: {
                expression: "clamp(floor((x - 16000) / 1000) * rate, 0, cap)",
                valueUnit: "storedValue",
                parameters: { rate: 80, cap: 800 },
              },
            }],
          }],
        },
      }
      const catalogWithRobin = {
        ...preferredCatalog,
        agents: [robinAgent],
        agentsMap: new Map([["robin", robinAgent]]),
      }
      const baseDiscs = inventoryStore().driveDiscs
      const key = "zzz-calculator.webapp.optimizer-results.v1"

      const runPriority = async (priorities: any[], row: any) => {
        localStorage.removeItem(key)
        const store = useOptimizerStore(createPinia())
        store.setCatalogFingerprint("cat-fp-1")
        store.loadAgentSettings(robinAgent, catalogWithRobin)
        store.applyAdvancedSettings({
          objectiveMode: "priority",
          objectiveModeSource: "manual",
          optimizationPriorities: priorities,
          prioritiesSource: "manual",
          fourPieceBuffMode: "manual",
          fourPieceBuffRuntimeInputs: {},
          mainStatLimits: { "4": [], "5": [], "6": [] },
          minimums: {},
        }, robinAgent.id)
        const pending = store.run(catalogWithRobin, inventoryStore(), { ...optimizerInput(), agentId: "robin" })
        const worker = MockWorker.instances.at(-1)!
        worker.emit({
          type: "complete",
          runId: worker.messages.at(-1).runId,
          result: {
            settings: {
              ...store.settings,
              mainStatLimits: { "1": [], "2": [], "3": [], "4": [], "5": [], "6": [] },
              explicitMainStatLimits: { "1": [], "2": [], "3": [], "4": [], "5": [], "6": [] },
            },
            metrics: { evaluated: 1, estimatedCombinationCount: 1 },
            results: [{ rank: 1, score: 120000, fourPieceSetId: "woodpecker_electro", driveDiscs: baseDiscs, ...row }],
          },
        })
        await pending
        return { store, savedRaw: localStorage.getItem(key)! }
      }

      // 1. Static reach hp=16908: valid [1, 0, score] with hp=16908; reject objectiveValues.hp=1 and [0, 16908, score]
      const metStatic = await runPriority(
        [{ type: "reach", stat: "hp", value: 16908 }, { type: "output" }],
        { rankingValues: [1, 0, 120000], objectiveValues: { hp: 16908 } },
      )
      expect(metStatic.store.status).toBe("done")
      const okStatic = useOptimizerStore(createPinia())
      okStatic.loadAgentSettings(robinAgent, catalogWithRobin)
      okStatic.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [{ type: "reach", stat: "hp", value: 16908 }, { type: "output" }],
        prioritiesSource: "manual",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      }, robinAgent.id)
      expect(okStatic.restoreSavedResults("default", "robin", baseDiscs, "cat-fp-1")).toBe(true)
      expect(okStatic.resultsAreStale).toBe(false)

      for (const mutate of [
        (entry: any) => { entry.resultSchemes[0].objectiveValues.hp = 1 },
        (entry: any) => { entry.resultSchemes[0].rankingValues = [0, 16908, 120000] },
      ]) {
        const parsed = JSON.parse(metStatic.savedRaw)
        mutate(parsed.entries["default::robin"])
        localStorage.setItem(key, JSON.stringify(parsed))
        expect(useOptimizerStore(createPinia()).restoreSavedResults("default", "robin", baseDiscs, "cat-fp-1")).toBe(false)
      }

      // 2. Static reach hp=26000: valid [0, 16908, score]; reject [1, 0, score]
      const unmetStatic = await runPriority(
        [{ type: "reach", stat: "hp", value: 26000 }, { type: "output" }],
        { rankingValues: [0, 16908, 120000], objectiveValues: { hp: 16908 } },
      )
      expect(unmetStatic.store.status).toBe("done")
      expect(useOptimizerStore(createPinia()).restoreSavedResults("default", "robin", baseDiscs, "cat-fp-1")).toBe(true)
      const parsedUnmet = JSON.parse(unmetStatic.savedRaw)
      parsedUnmet.entries["default::robin"].resultSchemes[0].rankingValues = [1, 0, 120000]
      localStorage.setItem(key, JSON.stringify(parsedUnmet))
      expect(useOptimizerStore(createPinia()).restoreSavedResults("default", "robin", baseDiscs, "cat-fp-1")).toBe(false)

      // 3. Dynamic reach (guardian_aria -> 26000): persists resolvedOptimizationPriorities, rejects forged [1, 0, score]
      //    or missing resolvedOptimizationPriorities, and stays restorable (as stale) after UI threshold changes.
      const dynRun = await runPriority(
        [{ type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "guardian_aria" } }, { type: "output" }],
        { rankingValues: [0, 16908, 120000], objectiveValues: { hp: 16908 } },
      )
      expect(dynRun.store.status).toBe("done")
      expect(dynRun.store.completedSettings.resolvedOptimizationPriorities[0].targetValue).toBe(26000)

      const dynReload = useOptimizerStore(createPinia())
      dynReload.loadAgentSettings(robinAgent, catalogWithRobin)
      dynReload.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [{ type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "guardian_aria" } }, { type: "output" }],
        prioritiesSource: "manual",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      }, robinAgent.id)
      expect(dynReload.restoreSavedResults("default", "robin", baseDiscs, "cat-fp-1")).toBe(true)
      expect(dynReload.resultsAreStale).toBe(false)

      // Changing current UI threshold to 10000 must still restore the intact 26000 cache and mark it stale
      const dynStale = useOptimizerStore(createPinia())
      dynStale.loadAgentSettings(robinAgent, catalogWithRobin)
      dynStale.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [{ type: "reach", stat: "hp", value: 10000 }, { type: "output" }],
        prioritiesSource: "manual",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      }, robinAgent.id)
      expect(dynStale.restoreSavedResults("default", "robin", baseDiscs, "cat-fp-1")).toBe(true)
      expect(dynStale.resultsAreStale).toBe(true)

      for (const mutate of [
        (entry: any) => { entry.resultSchemes[0].rankingValues = [1, 0, 120000] },
        (entry: any) => { delete entry.completedSettings.resolvedOptimizationPriorities },
      ]) {
        const parsed = JSON.parse(dynRun.savedRaw)
        mutate(parsed.entries["default::robin"])
        localStorage.setItem(key, JSON.stringify(parsed))
        expect(useOptimizerStore(createPinia()).restoreSavedResults("default", "robin", baseDiscs, "cat-fp-1")).toBe(false)
      }
    })

    it("enforces cross-row rank bounds, strict ascending order, and compareTopResult consistency while preserving surviving gaps", async () => {
      const discs1 = sampleWorkerDiscs("r1")
      const discs2 = sampleWorkerDiscs("r2")
      const discs10 = sampleWorkerDiscs("r10")
      const allLiveDiscs = [...discs1, ...discs2, ...discs10]
      const key = "zzz-calculator.webapp.optimizer-results.v1"

      const robinAgent = {
        id: "robin",
        specialty: "support",
        preferredDriveDiscs: { defaultSetId: "woodpecker_electro" },
      }
      const catalogWithRobin = {
        ...preferredCatalog,
        agents: [robinAgent],
        agentsMap: new Map([["robin", robinAgent]]),
      }
      const store = useOptimizerStore(createPinia())
      store.setCatalogFingerprint("cat-fp-1")
      store.loadAgentSettings(robinAgent, catalogWithRobin)
      store.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [{ type: "reach", stat: "hp", value: 26000 }, { type: "output" }],
        prioritiesSource: "manual",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      }, robinAgent.id)
      const pending = store.run(catalogWithRobin, inventoryStore({ driveDiscs: allLiveDiscs }), { ...optimizerInput(), agentId: "robin" })
      const worker = MockWorker.instances.at(-1)!
      worker.emit({
        type: "complete",
        runId: worker.messages.at(-1).runId,
        result: {
          settings: {
            ...store.settings,
            mainStatLimits: { "1": [], "2": [], "3": [], "4": [], "5": [], "6": [] },
            explicitMainStatLimits: { "1": [], "2": [], "3": [], "4": [], "5": [], "6": [] },
          },
          metrics: { evaluated: 3, estimatedCombinationCount: 3 },
          results: [
            { rank: 1, score: 136992.853404, rankingValues: [0, 16908, 136992.853404], objectiveValues: { hp: 16908 }, fourPieceSetId: "woodpecker_electro", driveDiscs: discs1 },
            { rank: 2, score: 135000, rankingValues: [0, 16908, 135000], objectiveValues: { hp: 16908 }, fourPieceSetId: "woodpecker_electro", driveDiscs: discs2 },
            { rank: 3, score: 130383.024055, rankingValues: [0, 16908, 130383.024055], objectiveValues: { hp: 16908 }, fourPieceSetId: "woodpecker_electro", driveDiscs: discs10 },
          ],
        },
      })
      await pending
      expect(store.status).toBe("done")
      const savedBase = JSON.parse(localStorage.getItem(key)!)
      savedBase.entries["default::robin"].resultSchemes[2].rank = 10
      const savedRaw = JSON.stringify(savedBase)
      localStorage.setItem(key, savedRaw)

      // Intact gapped [1, 2, 10] restores cleanly
      const ok = useOptimizerStore(createPinia())
      ok.loadAgentSettings(robinAgent, catalogWithRobin)
      ok.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: [{ type: "reach", stat: "hp", value: 26000 }, { type: "output" }],
        prioritiesSource: "manual",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: {},
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      }, robinAgent.id)
      expect(ok.restoreSavedResults("default", "robin", allLiveDiscs, "cat-fp-1")).toBe(true)
      expect(ok.resultsAreStale).toBe(false)

      // Deleting discs of rank 1 leaves gapped surviving [2, 10] with original ranks intact (no renumbering)
      const gapped = useOptimizerStore(createPinia())
      expect(gapped.restoreSavedResults("default", "robin", [...discs2, ...discs10], "cat-fp-1")).toBe(true)
      expect(gapped.resultSchemes.map(r => r.rank)).toEqual([2, 10])

      // Reject swapped ranks [10, 2, 1], swapped full rows renumbered [1, 2, 10], and out-of-range rank=999
      for (const mutate of [
        (entry: any) => {
          entry.resultSchemes[0].rank = 10
          entry.resultSchemes[2].rank = 1
        },
        (entry: any) => {
          const first = entry.resultSchemes[0]
          entry.resultSchemes[0] = { ...entry.resultSchemes[2], rank: 1 }
          entry.resultSchemes[2] = { ...first, rank: 10 }
        },
        (entry: any) => {
          entry.resultSchemes[0].rank = 999
        },
      ]) {
        const parsed = JSON.parse(savedRaw)
        mutate(parsed.entries["default::robin"])
        localStorage.setItem(key, JSON.stringify(parsed))
        expect(useOptimizerStore(createPinia()).restoreSavedResults("default", "robin", allLiveDiscs, "cat-fp-1")).toBe(false)
      }

      // Damage mode out-of-order scores (rank 1: 100 < rank 2: 200) must be rejected on complete and restore
      localStorage.removeItem(key)
      const dmgStore = useOptimizerStore(createPinia())
      dmgStore.setCatalogFingerprint("cat-fp-1")
      dmgStore.loadAgentSettings(robinAgent, catalogWithRobin)
      dmgStore.setObjectiveMode("damage", robinAgent, robinAgent.id)
      const dmgPending = dmgStore.run(catalogWithRobin, inventoryStore({ driveDiscs: allLiveDiscs }), { ...optimizerInput(), agentId: "robin" })
      const dmgWorker = MockWorker.instances.at(-1)!
      dmgWorker.emit({
        type: "complete",
        runId: dmgWorker.messages.at(-1).runId,
        result: {
          settings: {
            ...dmgStore.settings,
            mainStatLimits: { "1": [], "2": [], "3": [], "4": [], "5": [], "6": [] },
            explicitMainStatLimits: { "1": [], "2": [], "3": [], "4": [], "5": [], "6": [] },
          },
          metrics: { evaluated: 2, estimatedCombinationCount: 2 },
          results: [
            { rank: 1, score: 100, fourPieceSetId: "woodpecker_electro", driveDiscs: discs1 },
            { rank: 2, score: 200, fourPieceSetId: "woodpecker_electro", driveDiscs: discs2 },
          ],
        },
      })
      await dmgPending
      expect(dmgStore.status).toBe("error")
      expect(localStorage.getItem(key)).toBeNull()
    })

    it.each([
      ["manual with non-prefixed key", "manual", { "legacy-key": { coverage: 0.5 } }],
      ["auto with non-prefixed key", "auto", { other: { coverage: 0.7 } }],
      ["manual with null value", "manual", { "driveDisc4pc:moonlight_lullaby.self": null }],
    ] as const)("accepts sanitized core replies when fourPieceBuffRuntimeInputs contains %s without stripping saved settings", async (_, mode, runtimeInputs) => {
      const store = useOptimizerStore(createPinia())
      store.initialize(catalog)
      store.applyAdvancedSettings({
        algorithm: "exact-super-bound",
        fourPieceBuffMode: mode,
        fourPieceBuffRuntimeInputs: runtimeInputs,
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      })
      const savedSettingsBefore = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")!).byAgent[store.activeAgentId]
      expect(savedSettingsBefore.fourPieceBuffRuntimeInputs).toEqual(runtimeInputs)

      const pending = store.run(catalog, inventoryStore(), optimizerInput())
      const worker = MockWorker.instances.at(-1)!
      worker.emit({
        type: "complete",
        runId: worker.messages.at(-1).runId,
        result: {
          settings: {
            ...worker.messages.at(-1).input.settings,
            fourPieceBuffRuntimeInputs: {},
          },
          metrics: { evaluated: 1, estimatedCombinationCount: 1 },
          results: [{ rank: 1, score: 12345, driveDiscs: sampleWorkerDiscs() }],
        },
      })
      await pending
      expect(store.status).toBe("done")
      expect(store.resultsAreStale).toBe(false)
      expect(JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")!).byAgent[store.activeAgentId].fourPieceBuffRuntimeInputs).toEqual(runtimeInputs)

      // Tampering a legitimate driveDisc4pc:* override in the reply must still be rejected.
      store.applyAdvancedSettings({
        algorithm: "exact-super-bound",
        fourPieceBuffMode: "manual",
        fourPieceBuffRuntimeInputs: { "legacy-key": { coverage: 0.5 }, "driveDisc4pc:woodpecker_electro.self": { coverage: 0.2 } },
        mainStatLimits: { "4": [], "5": [], "6": [] },
        minimums: {},
      })
      const tampered = store.run(catalog, inventoryStore(), optimizerInput())
      const tamperedWorker = MockWorker.instances.at(-1)!
      tamperedWorker.emit({
        type: "complete",
        runId: tamperedWorker.messages.at(-1).runId,
        result: {
          settings: {
            ...tamperedWorker.messages.at(-1).input.settings,
            fourPieceBuffRuntimeInputs: { "driveDisc4pc:woodpecker_electro.self": { coverage: 0.9 } },
          },
          metrics: { evaluated: 1, estimatedCombinationCount: 1 },
          results: [{ rank: 1, score: 12345, driveDiscs: sampleWorkerDiscs() }],
        },
      })
      await tampered
      expect(store.status).toBe("error")
    })

    it("ignores caller residual singular twoPieceSetId when store twoPieceSetIds is unrestricted empty", async () => {
      const store = useOptimizerStore(createPinia())
      store.initialize(catalog)
      store.setTwoPieceSetIds([])
      const pending = store.run(catalog, inventoryStore(), optimizerInput({
        settings: { twoPieceSetId: "hormone_punk" },
      }))
      const worker = MockWorker.instances.at(-1)!
      expect(worker.messages.at(-1).input.settings.twoPieceSetIds).toEqual([])
      expect(worker.messages.at(-1).input.settings.twoPieceSetId).toBe("")
      worker.emit({
        type: "complete",
        runId: worker.messages.at(-1).runId,
        result: {
          settings: {
            ...worker.messages.at(-1).input.settings,
            twoPieceSetIds: [],
            twoPieceSetId: "",
          },
          metrics: { evaluated: 1, estimatedCombinationCount: 1 },
          results: [{ rank: 1, score: 12345, driveDiscs: sampleWorkerDiscs() }],
        },
      })
      await pending
      expect(store.status).toBe("done")
      expect(store.resultsAreStale).toBe(false)
    })

    it("reads legacy input.combat when resolving dynamic mechanismCap thresholds in preview and run", async () => {
      const compatAgent = {
        id: "robin_compat",
        specialty: "support",
        preferredDriveDiscs: {
          defaultSetId: "woodpecker_electro",
          defaultObjectiveMode: "priority",
          optimizationPriorities: [
            { type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "guardian_aria" } },
            { type: "output" },
          ],
        },
        combatBuffs: {
          sharedMechanisms: [{
            id: "guardian_aria",
            name: { zhCN: "守护咏叹" },
            effects: [{
              id: "guardian_aria_rule",
              type: "formula",
              stat: "atkFlat",
              mode: "flat",
              source: { kind: "outOfCombatStat", stat: "hp", unit: "storedValue", variable: "x" },
              formula: {
                expression: "clamp(floor((x - 16000) / 1000) * rate, 0, cap)",
                valueUnit: "storedValue",
                parameters: { rate: 80, cap: 800 },
              },
            }],
          }],
          corePassive: {
            mechanismRef: { mechanismId: "guardian_aria" },
            effects: [],
          },
          skillBuffs: [{
            id: "cap_boost",
            name: { zhCN: "上限提升" },
            effects: [],
            buffModifiers: [{
              id: "cap_boost_mod",
              operation: "addFormulaParameters",
              parameterDeltas: { cap: 400 },
              targetMechanismId: "guardian_aria",
              targetBuffIds: ["agent:robin_compat.corePassive"],
              targetEffectIds: ["guardian_aria_rule"],
            }],
          }],
        },
      }
      const compatCatalog = {
        ...preferredCatalog,
        agents: [compatAgent],
        agentsMap: new Map([[compatAgent.id, compatAgent]]),
      }
      const store = useOptimizerStore(createPinia())
      store.setCatalogFingerprint("cat-fp-1")
      store.loadAgentSettings(compatAgent, compatCatalog)
      const compatInput = {
        agentId: compatAgent.id,
        combat: { activeBuffIds: [`agent:${compatAgent.id}.skill.cap_boost`] },
      }
      const previewPromise = store.preview(compatCatalog, inventoryStore(), compatInput)
      const previewWorker = MockWorker.instances.at(-1)!
      previewWorker.emit({
        type: "preview",
        runId: previewWorker.messages.at(-1).runId,
        preview: { metrics: { estimatedCombinationCount: 1 } },
      })
      await previewPromise
      expect(store.status).toBe("idle")

      const runPromise = store.run(compatCatalog, inventoryStore(), compatInput)
      const runWorker = MockWorker.instances.at(-1)!
      runWorker.emit({
        type: "complete",
        runId: runWorker.messages.at(-1).runId,
        result: {
          settings: runWorker.messages.at(-1).input.settings,
          metrics: { evaluated: 1, estimatedCombinationCount: 1 },
          results: [{
            rank: 1,
            score: 120000,
            rankingValues: [0, 16908, 120000],
            objectiveValues: { hp: 16908 },
            fourPieceSetId: "woodpecker_electro",
            driveDiscs: sampleWorkerDiscs(),
          }],
        },
      })
      await runPromise
      expect(store.status).toBe("done")
      expect(store.completedSettings.resolvedOptimizationPriorities[0].targetValue).toBe(31000)
    })

    it("returns a resolved null promise from preview on unresolved priority and clears only unresolved-priority errors", async () => {
      const brokenAgent = {
        id: "broken_dynamic",
        specialty: "support",
        preferredDriveDiscs: {
          defaultSetId: "woodpecker_electro",
          defaultObjectiveMode: "priority",
          optimizationPriorities: [
            { type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "missing_mechanism" } },
            { type: "output" },
          ],
        },
        combatBuffs: { sharedMechanisms: [] },
      }
      const brokenCatalog = {
        ...preferredCatalog,
        agents: [brokenAgent],
        agentsMap: new Map([[brokenAgent.id, brokenAgent]]),
      }
      const store = useOptimizerStore(createPinia())
      store.loadAgentSettings(brokenAgent, brokenCatalog)
      store.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        prioritiesSource: "manual",
        optimizationPriorities: [
          { type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "missing_mechanism" } },
          { type: "output" },
        ],
      }, brokenAgent.id)

      const previewResult = store.preview(brokenCatalog, inventoryStore(), { agentId: brokenAgent.id })
      expect(previewResult).toBeInstanceOf(Promise)
      expect(await previewResult).toBeNull()
      expect(store.status).toBe("error")
      expect(store.errorCode).toBe("unresolved-priority")

      store.clearUnresolvedPriorityError()
      expect(store.status).toBe("idle")
      expect(store.error).toBe("")
      expect(store.errorCode).toBeNull()

      store.failBeforeRun("其他优化错误（含动态优化目标文本也不应被误清）")
      expect(store.errorCode).toBeNull()
      store.clearUnresolvedPriorityError()
      expect(store.status).toBe("error")
      expect(store.error).toBe("其他优化错误（含动态优化目标文本也不应被误清）")
    })
  })

  describe("priority scene combinations", () => {
    beforeEach(() => { localStorage.clear() })

    it("keeps draft order, dedupes and caps four stat rules plus output, and rejects output-only priority mode", () => {
      const store = useOptimizerStore()
      store.applyAdvancedSettings({
        objectiveMode: "priority",
        prioritiesSource: "manual",
        optimizationPriorities: [
          { type: "reach", stat: "hp", value: 26000 },
          { type: "maximize", stat: "energyRegen" },
          { type: "maximize", stat: "energyRegen" },
          { type: "reach", stat: "hp", value: 24000 },
          { type: "reach", stat: "atk", value: 3000 },
          { type: "maximize", stat: "hp" },
          { type: "maximize", stat: "def" },
        ],
      })
      const expected = [
        { type: "reach", stat: "hp", value: 26000 },
        { type: "maximize", stat: "energyRegen" },
        { type: "reach", stat: "atk", value: 3000 },
        { type: "maximize", stat: "hp" },
        { type: "output" },
      ]
      expect(store.objectiveMode).toBe("priority")
      expect(store.optimizationPriorities).toEqual(expected)
      expect(store.settings.optimizationPriorities).toEqual(expected)
      expect(store.modalConfig.optimizationPriorities).toEqual(expected)

      store.applyAdvancedSettings({ objectiveMode: "priority", optimizationPriorities: [{ type: "output" }] })
      expect(store.objectiveMode).toBe("damage")
      expect(store.settings.optimizationPriorities).toEqual([])
      expect(store.modalConfig.optimizationPriorities).toEqual([])
    })

    it("filters legacy saved manual rules by agent specialty but keeps edit-draft rules unfiltered", () => {
      const agent = {
        id: "attack-specialty-agent",
        specialty: "attack",
        preferredDriveDiscs: { defaultSetId: "woodpecker_electro" },
      }
      localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
        version: 4,
        currentAgentId: agent.id,
        byAgent: {
          [agent.id]: {
            objectiveMode: "priority",
            objectiveModeSource: "manual",
            prioritiesSource: "manual",
            optimizationPriorities: [
              { type: "maximize", stat: "sheerForce" },
              { type: "maximize", stat: "atk" },
              { type: "output" },
            ],
          },
        },
      }))
      const store = useOptimizerStore()
      store.loadAgentSettings(agent, catalog)
      expect(store.prioritiesSource).toBe("manual")
      expect(store.optimizationPriorities).toEqual([
        { type: "maximize", stat: "atk" },
        { type: "output" },
      ])

      store.applyAdvancedSettings({
        objectiveMode: "priority",
        prioritiesSource: "manual",
        optimizationPriorities: [{ type: "maximize", stat: "sheerForce" }, { type: "output" }],
      })
      expect(store.optimizationPriorities).toEqual([
        { type: "maximize", stat: "sheerForce" },
        { type: "output" },
      ])
    })

    it("keeps priority order and source references in constraint fingerprints", async () => {
      const store = useOptimizerStore()
      const agent = { id: "fp-order-agent", preferredDriveDiscs: { defaultSetId: "woodpecker_electro" } }
      const priorities = [
        { type: "reach", stat: "hp", value: 26000 },
        { type: "maximize", stat: "energyRegen" },
        { type: "output" },
      ]
      store.initialize(catalog, agent)
      store.applyAdvancedSettings({ objectiveMode: "priority", optimizationPriorities: priorities, prioritiesSource: "manual" })
      const pending = store.run(catalog, inventoryStore(), optimizerInput())
      const worker = MockWorker.instances.at(-1)!
      worker.emit({
        type: "complete",
        runId: worker.messages.at(-1).runId,
        result: {
          settings: store.settings,
          metrics: { evaluated: 1, estimatedCombinationCount: 1 },
          results: [{
            rank: 1,
            score: 12345,
            rankingValues: [1, 0, 2.88, 12345],
            objectiveValues: { hp: 26000, energyRegen: 2.88 },
            driveDiscs: inventoryStore().driveDiscs,
          }],
        },
      })
      await pending
      expect(store.status).toBe("done")
      expect(store.resultSchemes).toHaveLength(1)
      expect(store.resultsAreStale).toBe(false)
      expect(store.completedSettings.optimizationPriorities).toEqual(priorities)

      store.applyAdvancedSettings({
        objectiveMode: "priority",
        optimizationPriorities: [priorities[1], priorities[0]],
      })
      expect(store.resultsAreStale).toBe(true)
      expect(store.settings.optimizationPriorities).toEqual([priorities[1], priorities[0], { type: "output" }])

      store.applyAdvancedSettings({ objectiveMode: "priority", optimizationPriorities: priorities })
      expect(store.resultsAreStale).toBe(false)

      store.applyAdvancedSettings({
        objectiveMode: "priority",
        optimizationPriorities: [
          { type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "source_a" } },
          { type: "maximize", stat: "energyRegen" },
        ],
      })
      expect(store.resultsAreStale).toBe(true)
      expect(store.modalConfig.optimizationPriorities[0].targetSource).toEqual({ kind: "mechanismCap", mechanismId: "source_a" })
      expect(store.settings.optimizationPriorities[0].targetSource).toEqual({ kind: "mechanismCap", mechanismId: "source_a" })

      store.setObjectiveMode("damage", undefined, agent.id)
      expect(store.objectiveMode).toBe("damage")
      expect(store.settings.optimizationPriorities).toEqual([])
      const expectedDormant = [
        { type: "reach", stat: "hp", targetSource: { kind: "mechanismCap", mechanismId: "source_a" } },
        { type: "maximize", stat: "energyRegen" },
        { type: "output" },
      ]
      expect(store.modalConfig.optimizationPriorities).toEqual(expectedDormant)
      const persisted = JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")!).byAgent[agent.id]
      expect(persisted.objectiveMode).toBe("damage")
      expect(persisted.optimizationPriorities).toEqual(expectedDormant)
    })

    it("keeps legacy fixed numeric manual priorities compatible across save, reload and fingerprint comparison", () => {
      const agent = { id: "legacy-numeric-prio", specialty: "anomaly" }
      localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
        version: 4,
        currentAgentId: agent.id,
        byAgent: {
          [agent.id]: {
            objectiveMode: "priority",
            objectiveModeSource: "manual",
            prioritiesSource: "manual",
            optimizationPriorities: [
              { type: "reach", stat: "atk", value: 3000 },
              { type: "maximize", stat: "atk" },
              { type: "maximize", stat: "atk" },
            ],
          },
        },
      }))
      const store = useOptimizerStore()
      store.initialize(catalog, agent)
      const expected = [
        { type: "reach", stat: "atk", value: 3000 },
        { type: "maximize", stat: "atk" },
        { type: "output" },
      ]
      expect(store.optimizationPriorities).toEqual(expected)
      expect(store.settings.optimizationPriorities).toEqual(expected)

      setActivePinia(createPinia())
      const reloaded = useOptimizerStore()
      reloaded.initialize(catalog, agent)
      expect(reloaded.prioritiesSource).toBe("manual")
      expect(reloaded.optimizationPriorities).toEqual(expected)
      expect(reloaded.settings.optimizationPriorities).toEqual(expected)
    })
  })

  describe("R20 provisional, final, cache, and failed-worker guards", () => {
    const RESULTS_KEY = "zzz-calculator.webapp.optimizer-results.v1"

    function makeDisc(id: string, partition: number | string, overrides: Record<string, unknown> = {}) {
      return {
        id,
        ownerId: "default",
        setId: "woodpecker_electro",
        rarity: "S",
        level: 15,
        partition,
        mainStat: { stat: "hpFlat", value: 2200 },
        subStats: [{ stat: "critRate", value: 2.4 }],
        ...overrides,
      }
    }

    function sixDiscs(prefix: string, overrides: Record<string, unknown> = {}) {
      return Array.from({ length: 6 }, (_, i) => makeDisc(`${prefix}-${i + 1}`, i + 1, overrides))
    }

    it("applies separate rules to the same mixed sample across provisional, final, and cache restore", async () => {
      const discsGood1 = sixDiscs("g1")
      const discsMissing = sixDiscs("miss")
      const discsChanged = sixDiscs("chg")
      const discsOtherOwner = sixDiscs("oth", { ownerId: "other" })
      const discsBadSlot = sixDiscs("bad").map((d, i) => (i === 0 ? { ...d, partition: "1.5" } : d))
      const discsLegacyStr = sixDiscs("str").map(d => ({ ...d, partition: String(d.partition) }))
      const liveDiscs = [
        ...discsGood1,
        ...discsChanged.map((d, i) => (i === 0 ? { ...d, subStats: [{ stat: "critRate", value: 9.6 }] } : d)),
        ...discsOtherOwner,
        ...sixDiscs("bad"),
        ...sixDiscs("str"),
      ]
      const mixedRows = [
        { rank: 1, score: 300, driveDiscs: discsGood1 },
        { rank: 2, score: 250, driveDiscs: discsMissing },
        { rank: 3, score: 240, driveDiscs: discsChanged },
        { rank: 4, score: 230, driveDiscs: discsOtherOwner },
        { rank: 5, score: 220, driveDiscs: discsBadSlot },
        { rank: 6, score: 210, driveDiscs: discsLegacyStr },
      ]

      // 1) Seed an existing valid cache first so failed final completion must not overwrite it.
      const seedStore = useOptimizerStore(createPinia())
      seedStore.setCatalogFingerprint("cat-r20")
      seedStore.initialize(catalog)
      const seedRun = seedStore.run(catalog, inventoryStore({ driveDiscs: liveDiscs }), optimizerInput())
      const seedWorker = MockWorker.instances.at(-1)!
      const seedMsg = seedWorker.messages.at(-1)
      seedWorker.emit({
        type: "complete",
        runId: seedMsg.runId,
        result: {
          settings: seedMsg.input.settings,
          metrics: { estimatedCombinationCount: 1, processedCombinationCount: 1 },
          results: [{ rank: 1, score: 500, driveDiscs: discsGood1 }],
        },
      })
      await seedRun
      const savedBeforeRaw = localStorage.getItem(RESULTS_KEY)
      expect(savedBeforeRaw).toBeTruthy()

      // 2) Provisional progress: valid rows render read-only, invalid progress is ignored, cache untouched.
      const runStore = useOptimizerStore(createPinia())
      runStore.setCatalogFingerprint("cat-r20")
      runStore.initialize(catalog)
      const pending = runStore.run(catalog, inventoryStore({ driveDiscs: liveDiscs }), optimizerInput())
      const worker = MockWorker.instances.at(-1)!
      const msg = worker.messages.at(-1)
      worker.emit({
        type: "progress",
        runId: msg.runId,
        job: { status: "running", evaluated: 2, estimatedCombinationCount: 10, currentResults: [mixedRows[0]] },
      })
      expect(runStore.resultsAreProvisional).toBe(true)
      expect(runStore.resultSchemes.map(r => r.rank)).toEqual([1])
      worker.emit({
        type: "progress",
        runId: msg.runId,
        job: {
          status: "running",
          evaluated: 3,
          estimatedCombinationCount: 10,
          currentResults: [mixedRows[0], { rank: 2, score: 100, driveDiscs: [{ id: "   ", partition: 1 }] }],
        },
      })
      expect(runStore.resultsAreProvisional).toBe(true)
      expect(runStore.resultSchemes.map(r => r.rank)).toEqual([1])
      expect(runStore.progress?.evaluated).toBe(2)
      expect(localStorage.getItem(RESULTS_KEY)).toBe(savedBeforeRaw)

      // 3) Final completion: same mixed batch is rejected entirely and must not overwrite saved cache.
      worker.emit({
        type: "complete",
        runId: msg.runId,
        result: {
          settings: msg.input.settings,
          metrics: { estimatedCombinationCount: 6, processedCombinationCount: 6 },
          results: mixedRows,
        },
      })
      await pending
      expect(runStore.status).toBe("error")
      expect(runStore.resultsAreProvisional).toBe(false)
      expect(runStore.resultSchemes).toEqual([])
      expect(localStorage.getItem(RESULTS_KEY)).toBe(savedBeforeRaw)

      // 4) Cache restore: skip missing/changed/cross-owner/bad-slot rows, keep valid [1, 6] with numeric slots.
      const parsed = JSON.parse(savedBeforeRaw!)
      parsed.entries["default::agent_a"].resultSchemes = mixedRows
      localStorage.setItem(RESULTS_KEY, JSON.stringify(parsed))
      const restoreStore = useOptimizerStore(createPinia())
      expect(restoreStore.restoreSavedResults("default", "agent_a", liveDiscs, "cat-r20")).toBe(true)
      expect(restoreStore.resultSchemes.map(r => r.rank)).toEqual([1, 6])
      expect(restoreStore.resultSchemes[1].driveDiscs.every((d: any) => typeof d.partition === "number")).toBe(true)
    })

    it("filters cross-owner discs when restoring from mixed-owner inventory snapshots", () => {
      const discsA = sixDiscs("shared", { ownerId: "account_a" })
      const discsB = sixDiscs("shared", { ownerId: "account_b" })
      const entry = {
        savedAt: "2026-12-28T00:00:00.000Z",
        calculationSemanticsVersion: 9,
        catalogFingerprint: "cat-r20",
        completedSettings: { algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        completedSettingsFingerprint: JSON.stringify({
          constraintSemanticsVersion: 4,
          algorithm: "exact-super-bound",
          enableUpperBoundPruning: true,
        }),
        resultSchemes: [
          { rank: 1, score: 100, driveDiscs: discsB },
        ],
      }
      localStorage.setItem(RESULTS_KEY, JSON.stringify({
        version: 2,
        entries: { "account_a::agent_a": entry },
      }))
      const store = useOptimizerStore(createPinia())
      expect(store.restoreSavedResults("account_a", "agent_a", [...discsA, ...discsB], "cat-r20")).toBe(false)
      expect(store.resultSchemes).toEqual([])
    })

    it("discards late worker messages after cancel without altering a prior saved result", async () => {
      const goodDiscs = sixDiscs("keep")
      const store = useOptimizerStore(createPinia())
      store.setCatalogFingerprint("cat-r20")
      store.initialize(catalog)

      // Establish a valid completed run & cache.
      const first = store.run(catalog, inventoryStore({ driveDiscs: goodDiscs }), optimizerInput())
      const w1 = MockWorker.instances.at(-1)!
      const m1 = w1.messages.at(-1)
      w1.emit({
        type: "complete",
        runId: m1.runId,
        result: {
          settings: m1.input.settings,
          metrics: { estimatedCombinationCount: 1, processedCombinationCount: 1 },
          results: [{ rank: 1, score: 777, driveDiscs: goodDiscs }],
        },
      })
      await first
      const cachedBefore = localStorage.getItem(RESULTS_KEY)

      // Start a second run, grab handler, cancel it, then replay late messages.
      const second = store.run(catalog, inventoryStore({ driveDiscs: goodDiscs }), optimizerInput())
      const w2 = MockWorker.instances.at(-1)!
      const m2 = w2.messages.at(-1)
      const staleOnMessage = w2.onmessage!
      store.cancel()
      await second
      expect(store.status).toBe("cancelled")
      expect(w2.terminated).toBe(true)

      staleOnMessage({ data: { type: "progress", runId: m2.runId, job: { evaluated: 55, currentResults: [{ rank: 1, score: 999, driveDiscs: goodDiscs }] } } })
      staleOnMessage({ data: { type: "complete", runId: m2.runId, result: { settings: m2.input.settings, results: [{ rank: 1, score: 999, driveDiscs: goodDiscs }] } } })
      staleOnMessage({ data: { type: "error", runId: m2.runId, error: "late error" } })
      staleOnMessage({ data: { type: "cancelled", runId: m2.runId } })

      expect(store.status).toBe("cancelled")
      expect(store.resultSchemes).toEqual([])
      expect(localStorage.getItem(RESULTS_KEY)).toBe(cachedBefore)
    })

    it("terminates and replaces worker with resent catalog after preview postMessage or catalog clone failure", async () => {
      const store = useOptimizerStore(createPinia())
      store.initialize(catalog)

      // 1) Catalog clone failure during preview preparation
      let failClone = true
      const flakyCatalog: Record<string, unknown> = {
        ...catalog,
        get dynamic() {
          if (failClone) throw new Error("catalog clone boom")
          return "ready"
        },
      }
      store.setCatalogFingerprint("cat-flaky")
      expect(await store.preview(flakyCatalog, inventoryStore(), optimizerInput())).toBeNull()
      expect(store.status).toBe("error")
      expect(store.error).toContain("catalog clone boom")
      expect(MockWorker.instances[0].terminated).toBe(true)

      // Retry after clone recovers must spawn a new worker and resend the catalog.
      failClone = false
      const retryPreview = store.preview(flakyCatalog, inventoryStore(), optimizerInput())
      expect(MockWorker.instances).toHaveLength(2)
      expect(MockWorker.instances[1].messages[0].catalog).toBeTruthy()
      MockWorker.instances[1].emit({
        type: "preview",
        runId: MockWorker.instances[1].messages[0].runId,
        preview: { metrics: { estimatedCombinationCount: 4 } },
      })
      expect(await retryPreview).toEqual({ metrics: { estimatedCombinationCount: 4 } })

      // 2) postMessage failure during preview must also terminate worker and resend catalog next time.
      MockWorker.throwOnPostMessage = true
      expect(await store.preview(flakyCatalog, inventoryStore(), optimizerInput())).toBeNull()
      expect(store.status).toBe("error")
      expect(MockWorker.instances[1].terminated).toBe(true)
      MockWorker.throwOnPostMessage = false

      const nextRun = store.run(flakyCatalog, inventoryStore(), optimizerInput())
      expect(MockWorker.instances).toHaveLength(3)
      expect(MockWorker.instances[2].messages[0].catalog).toBeTruthy()
      store.cancel()
      await nextRun
    })

    it("sends matching catalogKey across preview/start first send, reuse, change, rejection re-init, and omits when empty", async () => {
      const discs = sixDiscs("ck")
      const store = useOptimizerStore(createPinia())
      store.initialize(catalog)

      // 1) Missing/empty catalogFingerprint: preserve legacy behavior (omit catalogKey)
      const legacyPreview = store.preview(catalog, inventoryStore({ driveDiscs: discs }), optimizerInput())
      const w0 = MockWorker.instances[0]
      expect(w0.messages[0].catalog).toEqual(catalog)
      expect("catalogKey" in w0.messages[0]).toBe(false)
      w0.emit({ type: "preview", runId: w0.messages[0].runId, preview: { metrics: { estimatedCombinationCount: 2 } } })
      await legacyPreview

      const legacyRun = store.run(catalog, inventoryStore({ driveDiscs: discs }), optimizerInput())
      expect(w0.messages[1].catalog).toBeUndefined()
      expect("catalogKey" in w0.messages[1]).toBe(false)
      w0.emit({
        type: "complete",
        runId: w0.messages[1].runId,
        result: { settings: w0.messages[1].input.settings, results: [{ rank: 1, score: 10, driveDiscs: discs }] },
      })
      await legacyRun

      // 2) First send with known non-empty catalogFingerprint sends both catalog and catalogKey
      store.setCatalogFingerprint("cat-v1")
      const p1 = store.preview(catalog, inventoryStore({ driveDiscs: discs }), optimizerInput())
      expect(w0.messages[2].catalog).toEqual(catalog)
      expect(w0.messages[2].catalogKey).toBe("cat-v1")
      w0.emit({ type: "preview", runId: w0.messages[2].runId, preview: { metrics: { estimatedCombinationCount: 2 } } })
      await p1

      // 3) Reuse on start: omits catalog, keeps exact matching catalogKey on same worker
      const r1 = store.run(catalog, inventoryStore({ driveDiscs: discs }), optimizerInput())
      expect(MockWorker.instances).toHaveLength(1)
      expect(w0.messages[3].catalog).toBeUndefined()
      expect(w0.messages[3].catalogKey).toBe("cat-v1")
      w0.emit({
        type: "complete",
        runId: w0.messages[3].runId,
        result: { settings: w0.messages[3].input.settings, results: [{ rank: 1, score: 20, driveDiscs: discs }] },
      })
      await r1

      // 4) Fingerprint change: resends catalog with new catalogKey
      store.setCatalogFingerprint("cat-v2")
      const r2 = store.run(catalog, inventoryStore({ driveDiscs: discs }), optimizerInput())
      expect(MockWorker.instances).toHaveLength(1)
      expect(w0.messages[4].catalog).toEqual(catalog)
      expect(w0.messages[4].catalogKey).toBe("cat-v2")

      // 5) Worker rejects catalogKey mismatch -> terminates worker, clears cache; retry spawns new worker & resends both
      w0.emit({
        type: "error",
        runId: w0.messages[4].runId,
        error: "优化目录指纹与缓存不一致，请重新发送目录后重试。",
      })
      await r2
      expect(store.status).toBe("error")
      expect(w0.terminated).toBe(true)

      const pRetry = store.preview(catalog, inventoryStore({ driveDiscs: discs }), optimizerInput())
      expect(MockWorker.instances).toHaveLength(2)
      const w1 = MockWorker.instances[1]
      expect(w1.messages[0].catalog).toEqual(catalog)
      expect(w1.messages[0].catalogKey).toBe("cat-v2")
      w1.emit({ type: "preview", runId: w1.messages[0].runId, preview: { metrics: { estimatedCombinationCount: 3 } } })
      await pRetry

      // 6) postMessage failure on start clears worker & catalog cache; next run resends catalog + catalogKey
      MockWorker.throwOnPostMessage = true
      await store.run(catalog, inventoryStore({ driveDiscs: discs }), optimizerInput())
      expect(store.status).toBe("error")
      expect(w1.terminated).toBe(true)
      MockWorker.throwOnPostMessage = false

      const rAfterSendFail = store.run(catalog, inventoryStore({ driveDiscs: discs }), optimizerInput())
      expect(MockWorker.instances).toHaveLength(3)
      const w2 = MockWorker.instances[2]
      expect(w2.messages[0].catalog).toEqual(catalog)
      expect(w2.messages[0].catalogKey).toBe("cat-v2")
      store.cancel()
      await rAfterSendFail

      // 7) Whitespace-only catalogFingerprint behaves as missing (omits catalogKey)
      store.setCatalogFingerprint("   ")
      const pBlank = store.preview(catalog, inventoryStore({ driveDiscs: discs }), optimizerInput())
      const w3 = MockWorker.instances[3]
      expect(w3.messages[0].catalog).toEqual(catalog)
      expect("catalogKey" in w3.messages[0]).toBe(false)
      store.cancel()
      await pBlank
    })
  })

  it("clears stale cancelled progress when restoring saved results", () => {
    const store = useOptimizerStore()
    const makeDisc = (id: string, partition: number, setId: string) => ({
      id,
      ownerId: "default",
      partition,
      setId,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "atkFlat", value: 100 },
      subStats: [],
    })
    const discs = [
      makeDisc("d1", 1, "woodpecker_electro"),
      makeDisc("d2", 2, "woodpecker_electro"),
      makeDisc("d3", 3, "woodpecker_electro"),
      makeDisc("d4", 4, "woodpecker_electro"),
      makeDisc("d5", 5, "hormone_punk"),
      makeDisc("d6", 6, "hormone_punk"),
    ]
    const fp = JSON.stringify({
      constraintSemanticsVersion: 4,
      algorithm: "exact-super-bound",
      enableUpperBoundPruning: true,
    })
    localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", JSON.stringify({
      version: 2,
      entries: {
        "default::ellen_joe": {
          calculationSemanticsVersion: 9,
          catalogFingerprint: "cat-v1",
          completedSettings: { algorithm: "exact-super-bound", enableUpperBoundPruning: true },
          completedSettingsFingerprint: fp,
          resultSchemes: [{ rank: 1, score: 500000, driveDiscs: discs }],
          savedAt: "2026-12-30T00:00:00.000Z",
        },
      },
    }))
    store.$patch({
      status: "cancelled",
      progress: { status: "cancelled", processedCombinations: 10 },
      metrics: { processedCombinationCount: 10 },
      progressMetrics: { processedCombinationCount: 10 },
    })
    const restored = store.restoreSavedResults("default", "ellen_joe", discs, "cat-v1")
    expect(restored).toBe(true)
    expect(store.status).toBe("idle")
    expect(store.progress).toBeNull()
    expect(store.metrics).toBeNull()
    expect(store.progressMetrics).toBeNull()
  })
})
