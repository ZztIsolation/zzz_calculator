import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { describe, expect, it, vi, afterEach } from "vitest"

const workerPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "optimizer.worker.ts")
const source = readFileSync(workerPath, "utf8")

describe("browser optimizer worker runtime", () => {
  it("forces strict serial execution without nested task workers", () => {
    expect(source).not.toContain("createBrowserParallelRunner")
    expect(source).not.toContain("optimizer-task.worker")
    expect(source).not.toContain("runParallel")
  })
})

const createJob = vi.hoisted(() => vi.fn())
vi.mock("@core/driveDiscOptimizer-core.js", () => ({
  createDriveDiscOptimizerRuntime: () => ({ createJob }),
}))

afterEach(() => {
  vi.unstubAllGlobals()
  vi.resetModules()
  createJob.mockReset()
})

async function harness() {
  const scope = { postMessage: vi.fn(), onmessage: null as any }
  vi.stubGlobal("self", scope)
  await import("./optimizer.worker")
  const send = (type: string, runId: string, data = {}) => scope.onmessage({ data: { type, runId, ...data } })
  const raw = (data: unknown) => scope.onmessage({ data })
  return { send, raw, messages: () => scope.postMessage.mock.calls.map(([message]) => message) }
}

it.each(["exact-legacy", "exact-super-bound-parallel", "heuristic-potential", "", null, undefined, "unknown"])(
  "rejects missing catalogs, reuses preview data and forces serial execution for %s", async algorithm => {
    const { send, messages } = await harness()
    for (const type of ["start", "preview"]) {
      await send(type, type)
      expect(messages().at(-1)).toMatchObject({ type: "error", runId: type, error: expect.stringContaining("not initialized") })
    }
    const catalog = { agents: [] }
    const injected = {
      _optimizerShard: { index: 0, total: 2 },
      _optimizerTask: { superPlanIndex: 0 },
      _optimizerFourPieceBranch: true,
      _globalCutoffScore: 999999,
      _globalCutoffRankingValues: [999999],
    }
    const input = {
      agentId: "robin",
      ...injected,
      settings: { algorithm, disableParallel: false, enableUpperBoundPruning: false, topN: 7 },
    }
    const result = { results: [], metrics: {} }
    const preview = { metrics: { estimatedCombinationCount: 12 } }
    createJob.mockReturnValue({ preview: () => preview, run: async (options: any) => {
      options.onProgress({ evaluated: 4 })
      return result
    } })
    await send("init-catalog", "", { catalog, catalogKey: "v1" })
    await send("preview", "p", { input })
    await send("start", "s", { input })
    expect(createJob).toHaveBeenCalledTimes(2)
    for (const [source, , request] of createJob.mock.calls) {
      expect(source).toBe(catalog)
      expect(request.agentId).toBe("robin")
      for (const field of Object.keys(injected)) expect(request).not.toHaveProperty(field)
      expect(request.settings).toEqual({
        algorithm: "exact-super-bound",
        disableParallel: true,
        enableUpperBoundPruning: true,
        topN: 7,
      })
    }
    expect(messages().slice(2).map(m => m.type)).toEqual(["catalog-ready", "preview", "started", "preview", "progress", "complete"])
    expect(messages()[3].preview).toEqual(preview)
    expect(messages().at(-1)).toMatchObject({ runId: "s", result })
    createJob.mockImplementation(() => { throw new Error("invalid input") })
    await send("start", "bad")
    expect(messages().at(-1)).toMatchObject({ type: "error", runId: "bad", error: "invalid input" })
  },
)

it("only cancels the matching run and clears cancellation for the next job", async () => {
  const { send, messages } = await harness()
  const run = vi.fn(async ({ shouldCancel }) => {
    expect(shouldCancel()).toBe(false)
    await send("cancel", "old")
    expect(shouldCancel()).toBe(false)
    await send("cancel", "a")
    return { cancelled: shouldCancel() }
  })
  createJob.mockReturnValue({ preview: () => ({}), run })
  await send("start", "a", { catalog: {} })
  expect(messages().at(-1)).toMatchObject({ type: "cancelled", result: { cancelled: true } })
  await send("start", "b")
  expect(messages().at(-1)).toMatchObject({ type: "complete", result: { cancelled: false } })
})

it("returns an explicit error reply for malformed start/preview requests with a valid runId", async () => {
  const { send, messages } = await harness()
  await send("start", "bad-req", { input: { agentId: 123 } })
  expect(messages().at(-1)).toMatchObject({ type: "error", runId: "bad-req", error: expect.stringContaining("无效") })
  await send("preview", "bad-prev", { input: [] })
  expect(messages().at(-1)).toMatchObject({ type: "error", runId: "bad-prev", error: expect.stringContaining("无效") })
})

it("reuses worker catalog without JSON.stringify when a matching knownFingerprint is supplied", async () => {
  const { optimizerSession } = await import("./optimizerSession")
  const storeKey = {}
  const session = optimizerSession(storeKey)
  const catalog = { agents: [{ id: "sunbringer" }] }
  const stringifySpy = vi.spyOn(JSON, "stringify")
  try {
    expect(session.catalogForWorker(catalog, "fp-v1")).toEqual(catalog)
    expect(stringifySpy).not.toHaveBeenCalled()
    expect(session.catalogForWorker(catalog, "fp-v1")).toBeUndefined()
    expect(stringifySpy).not.toHaveBeenCalled()
    expect(session.catalogForWorker(catalog, "fp-v2")).toEqual(catalog)
    expect(stringifySpy).not.toHaveBeenCalled()
  } finally {
    stringifySpy.mockRestore()
  }
})

it("ignores blank-runId and wrong-direction requests while still rejecting valid-runId bad settings", async () => {
  const { send, raw, messages } = await harness()
  await raw({ type: "start", runId: "   ", input: { agentId: 123 } })
  await raw({ type: "preview", runId: "", input: [] })
  await raw({ type: "cancel", runId: "\t" })
  await raw({ type: "complete", runId: "r1", result: { results: [] } })
  await raw({ type: "init-catalog", runId: "x", catalog: [], catalogKey: "bad" })
  expect(messages()).toEqual([])
  expect(createJob).not.toHaveBeenCalled()

  await send("start", "bad-interval", { settings: { progressIntervalMs: Number.NaN } })
  expect(messages().at(-1)).toMatchObject({ type: "error", runId: "bad-interval", error: expect.stringContaining("无效") })
  expect(createJob).not.toHaveBeenCalled()
})

it("verifies catalogKey reuse, resend on catalog change and stale-key rejection alongside keyless store flow", async () => {
  const { send, messages } = await harness()
  const catalogV1 = { agents: [{ id: "v1" }] }
  const catalogV2 = { agents: [{ id: "v2" }] }
  const catalogV3 = { agents: [{ id: "v3" }] }
  createJob.mockReturnValue({
    preview: () => ({ metrics: { estimatedCombinationCount: 1 } }),
    run: async () => ({ results: [], metrics: {} }),
  })

  await send("init-catalog", "", { catalog: catalogV1, catalogKey: "fp-1" })
  expect(messages().at(-1)).toEqual({ type: "catalog-ready", catalogKey: "fp-1" })

  await send("preview", "p-reuse", { catalogKey: "fp-1" })
  expect(messages().at(-1)).toMatchObject({ type: "preview", runId: "p-reuse" })
  expect(createJob.mock.calls.at(-1)?.[0]).toBe(catalogV1)

  const callsBeforeStale = createJob.mock.calls.length
  await send("preview", "p-stale-key", { catalogKey: "fp-2" })
  expect(messages().at(-1)).toMatchObject({ type: "error", runId: "p-stale-key", error: expect.stringContaining("目录指纹") })
  await send("start", "s-stale-key", { catalogKey: "fp-2" })
  expect(messages().filter((m: any) => m.runId === "s-stale-key").map((m: any) => m.type)).toEqual(["error"])
  expect(createJob.mock.calls.length).toBe(callsBeforeStale)

  await send("start", "s-with-v2", { catalog: catalogV2, catalogKey: "fp-2" })
  expect(createJob.mock.calls.at(-1)?.[0]).toBe(catalogV2)
  await send("preview", "p-v2-reuse", { catalogKey: "fp-2" })
  expect(createJob.mock.calls.at(-1)?.[0]).toBe(catalogV2)
  expect(messages().at(-1)).toMatchObject({ type: "preview", runId: "p-v2-reuse" })

  // Store flow omits catalogKey: a fresh catalog object replaces the cache, and later requests omit catalog.
  await send("start", "s-keyless-v3", { catalog: catalogV3 })
  expect(createJob.mock.calls.at(-1)?.[0]).toBe(catalogV3)
  await send("start", "s-keyless-reuse", {})
  expect(createJob.mock.calls.at(-1)?.[0]).toBe(catalogV3)
  expect(messages().at(-1)).toMatchObject({ type: "complete", runId: "s-keyless-reuse" })

  // Replacing catalog without a key must not leave the old key pointing at the new catalog.
  const callsAfterV3 = createJob.mock.calls.length
  await send("preview", "p-old-key-after-keyless", { catalogKey: "fp-2" })
  expect(messages().at(-1)).toMatchObject({ type: "error", runId: "p-old-key-after-keyless" })
  expect(createJob.mock.calls.length).toBe(callsAfterV3)
})

it("supports legacy keyless init-catalog and keyless catalog reuse replies", async () => {
  const { send, messages } = await harness()
  const catalog = { agents: [{ id: "legacy" }] }
  createJob.mockReturnValue({ preview: () => ({ metrics: {} }), run: async () => ({ results: [], metrics: {} }) })

  await send("init-catalog", "", { catalog })
  expect(messages().at(-1)).toEqual({ type: "catalog-ready", catalogKey: "" })

  await send("preview", "legacy-p1", {})
  expect(createJob.mock.calls.at(-1)?.[0]).toBe(catalog)
  expect(messages().at(-1)).toMatchObject({ type: "preview", runId: "legacy-p1" })

  await send("start", "legacy-s1", {})
  expect(createJob.mock.calls.at(-1)?.[0]).toBe(catalog)
  expect(messages().at(-1)).toMatchObject({ type: "complete", runId: "legacy-s1" })
})
