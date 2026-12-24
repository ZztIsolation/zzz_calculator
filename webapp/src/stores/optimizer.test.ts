import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { reactive } from "vue"
import { useOptimizerStore } from "@/stores/optimizer"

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
      worker.emit({ type: "complete", runId, result: { results: [row] } })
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
    worker.emit({ type: "complete", runId, result: { results: [{ rank: 1, score: 8, driveDiscs: sampleWorkerDiscs() }] } })
    await run
    expect(store.status).toBe("done")
    expect(store.resultSchemes).toHaveLength(1)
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

    const input = store.inputWithSettings({ agentId: "agent_a" })
    expect(input.settings.algorithm).toBe("exact-super-bound")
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
    expect(store.completedSettings).toEqual({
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
      fourPieceBuffRuntimeInputs: {},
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
        settings: { ownerId: "default" },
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
        settings: { ownerId: "default" },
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
        calculationSemanticsVersion: 4, completedSettings: { algorithm },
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
        calculationSemanticsVersion: 4, completedSettings: { algorithm: "exact-super-bound" },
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
        calculationSemanticsVersion: 4, completedSettings: { algorithm: "exact-super-bound" },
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
      for (const oldSemanticsVersion of [1, 2, 3]) {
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
      expect(parsedInputFp.calculationSemanticsVersion).toBe(4)
      delete parsedInputFp.calculationSemanticsVersion
      fresh.completedCalculationInputFingerprint = JSON.stringify(parsedInputFp)
      expect(fresh.calculationInputChanged(optimizerInput())).toBe(true)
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
            calculationSemanticsVersion: 4,
            catalogFingerprint: "",
            completedSettings: { algorithm: "exact-super-bound" },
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
})
