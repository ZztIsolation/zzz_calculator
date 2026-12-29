import { reactive } from "vue"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { optimizerSession } from "./optimizerSession"

class MockWorker {
  static instances: MockWorker[] = []
  onmessage: ((event: any) => void) | null = null
  onerror: ((event: any) => void) | null = null
  terminated = false
  messages: any[] = []

  constructor() {
    MockWorker.instances.push(this)
  }

  postMessage(message: any) {
    this.messages.push(message)
  }

  terminate() {
    this.terminated = true
  }
}

describe("optimizerSession", () => {
  beforeEach(() => {
    MockWorker.instances = []
    vi.stubGlobal("Worker", MockWorker as any)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it("shares one session across reactive proxies of the same raw store and isolates distinct stores", () => {
    const rawA = { name: "a" }
    const rawB = { name: "b" }
    expect(optimizerSession(reactive(rawA))).toBe(optimizerSession(rawA))
    expect(optimizerSession(rawA)).not.toBe(optimizerSession(rawB))
  })

  it("reuses worker and catalog cache on non-terminating finish and ignores stale task finish", () => {
    const store = {}
    const runtime = optimizerSession(store)
    const catalog = { agents: [{ id: "sunbringer" }], agentsMap: new Map([["sunbringer", { id: "sunbringer" }]]) }

    const s1 = runtime.start()
    const settle1 = vi.fn()
    s1.begin(settle1)
    expect(runtime.catalogForWorker(catalog, "fp-1")).toEqual(catalog)
    expect(runtime.catalogForWorker(catalog, "fp-1")).toBeUndefined()

    s1.finish(false, { metrics: { estimatedCombinationCount: 10 } })
    expect(settle1).toHaveBeenCalledWith({ metrics: { estimatedCombinationCount: 10 } })
    expect(MockWorker.instances[0].terminated).toBe(false)

    const s2 = runtime.start()
    const settle2 = vi.fn()
    s2.begin(settle2)
    expect(s2.worker).toBe(s1.worker)
    expect(runtime.catalogForWorker(catalog, "fp-1")).toBeUndefined()

    // Finishing stale task id must not disturb active task or worker.
    runtime.finish(s1.id, true)
    expect(s2.currentTask()).toBe(true)
    expect(s2.worker.terminated).toBe(false)
    expect(settle2).not.toHaveBeenCalled()

    // Terminating active task clears catalog cache so next start resends catalog.
    s2.finish(true)
    expect(settle2).toHaveBeenCalledWith(null)
    expect(MockWorker.instances[0].terminated).toBe(true)

    const s3 = runtime.start()
    expect(s3.worker).not.toBe(s1.worker)
    expect(runtime.catalogForWorker(catalog, "fp-1")).toEqual(catalog)
    s3.finish(true)
  })

  it("re-sends catalog when the same object reference mutates without a known fingerprint", () => {
    const store = {}
    const runtime = optimizerSession(store)
    const catalog = { sets: [{ id: "a" }] }

    expect(runtime.catalogForWorker(catalog)).toEqual(catalog)
    expect(runtime.catalogForWorker(catalog)).toBeUndefined()
    catalog.sets[0].id = "b"
    expect(runtime.catalogForWorker(catalog)).toEqual({ sets: [{ id: "b" }] })
  })

  it("does not poison catalog cache when cloning throws during catalogForWorker", () => {
    const store = {}
    const runtime = optimizerSession(store)
    let shouldThrow = true
    const catalog: Record<string, unknown> = {
      sets: [{ id: "a" }],
      get flaky() {
        if (shouldThrow) throw new Error("uncloneable getter")
        return "ok"
      },
    }

    // Use knownFingerprint so JSON.stringify doesn't run before cloneWorkerPayload.
    expect(() => runtime.catalogForWorker(catalog, "fp-flaky")).toThrow("uncloneable getter")

    shouldThrow = false
    const retried = runtime.catalogForWorker(catalog, "fp-flaky")
    expect(retried).toEqual({ sets: [{ id: "a" }], flaky: "ok" })
    // Only after cloning succeeded may the cache skip resending.
    expect(runtime.catalogForWorker(catalog, "fp-flaky")).toBeUndefined()
  })

  it("triggers stalled watchdog after 45s without touch and resets timer on touch", async () => {
    vi.useFakeTimers()
    const store = {}
    const runtime = optimizerSession(store)
    const session = runtime.start()
    const stalled = vi.fn(() => session.finish(true))
    session.begin(vi.fn(), stalled)

    await vi.advanceTimersByTimeAsync(40_000)
    expect(stalled).not.toHaveBeenCalled()
    session.touch()

    await vi.advanceTimersByTimeAsync(40_000)
    expect(stalled).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(6_000)
    expect(stalled).toHaveBeenCalledTimes(1)
    expect(MockWorker.instances[0].terminated).toBe(true)
  })
})
