import { isValidWorkerRunId, isWorkerRequest, type CalculationRequest, type WorkerJob, type WorkerReply } from "./optimizerProtocol"
import { createDriveDiscOptimizerRuntime } from "@core/driveDiscOptimizer-core.js"

const browserOptimizerRuntime = createDriveDiscOptimizerRuntime({
  yieldControl: () => new Promise(resolve => setTimeout(resolve, 0)),
})

let activeRunId = ""
let cancelRequested = false
let cachedCatalog: object | null = null
let cachedCatalogKey = ""

type ReplyPayload<K extends WorkerReply["type"]> = Omit<Extract<WorkerReply, { type: K }>, "type">
function post<K extends WorkerReply["type"]>(type: K, payload: ReplyPayload<K>): void
function post(type: "catalog-ready", payload: { catalogKey: string }): void
function post(type: string, payload: object) {
  self.postMessage({
    type,
    ...payload,
  })
}

function normalizeWorkerInput(input: CalculationRequest = {}) {
  // Only the Node scheduler can restrict a search to an internal task or shard.
  const { _optimizerTask, _optimizerShard, _optimizerFourPieceBranch,
    _globalCutoffScore, _globalCutoffRankingValues, ...request } = input
  return {
    ...request,
    settings: {
      ...(input.settings ?? {}),
      algorithm: "exact-super-bound",
      disableParallel: true,
      // Strict fail-closed whitelist bounds: proven rules use fast pruning;
      // unproven or unknown rules fall back to exact map enumeration in core.
      enableUpperBoundPruning: true,
    },
  }
}

self.onmessage = async event => {
  const message: unknown = event.data
  if (!isWorkerRequest(message)) {
    if (message && typeof message === "object" && !Array.isArray(message)) {
      const raw = message as Record<string, unknown>
      if ((raw.type === "start" || raw.type === "preview") && isValidWorkerRunId(raw.runId)) {
        post("error", { runId: raw.runId, error: "优化请求参数格式无效，请重试。" })
      }
    }
    return
  }
  if (message.type === "init-catalog") {
    cachedCatalog = message.catalog
    cachedCatalogKey = message.catalogKey ?? ""
    post("catalog-ready", { catalogKey: cachedCatalogKey })
    return
  }
  if (message.type !== "cancel" && message.catalog !== undefined) {
    cachedCatalog = message.catalog
    cachedCatalogKey = message.catalogKey ?? ""
  }
  const catalog = cachedCatalog
  if (message.type === "cancel") {
    if (!message.runId || message.runId === activeRunId) {
      cancelRequested = true
    }
    return
  }

  if (message.type === "preview") {
    try {
      if (!catalog) {
        throw new Error("Optimizer catalog is not initialized.")
      }
      if (message.catalog === undefined && message.catalogKey !== undefined && message.catalogKey !== cachedCatalogKey) {
        throw new Error("优化目录指纹与缓存不一致，请重新发送目录后重试。")
      }
      const preview = browserOptimizerRuntime.createJob(catalog, message.store, normalizeWorkerInput(message.input)).preview()
      post("preview", { runId: message.runId, preview })
    } catch (error) {
      post("error", { runId: message.runId, error: error instanceof Error ? error.message : String(error) })
    }
    return
  }

  if (message.type !== "start") {
    return
  }

  activeRunId = message.runId
  cancelRequested = false
  const startedAt = Date.now()
  const input = normalizeWorkerInput(message.input)
  try {
    if (!catalog) {
      throw new Error("Optimizer catalog is not initialized.")
    }
    if (message.catalog === undefined && message.catalogKey !== undefined && message.catalogKey !== cachedCatalogKey) {
      throw new Error("优化目录指纹与缓存不一致，请重新发送目录后重试。")
    }
    post("started", {
      runId: message.runId,
      job: {
        status: "preparing",
        elapsedMs: 0,
      },
    })

    const job = browserOptimizerRuntime.createJob(catalog, message.store, input, {
      onProgress: (progress: WorkerJob) => {
        post("progress", {
          runId: message.runId,
          job: {
            status: progress.status ?? "preparing",
            ...progress,
            elapsedMs: Date.now() - startedAt,
          },
        })
      },
    })
    const preview = job.preview()
    post("preview", {
      runId: message.runId,
      job: {
        status: "preview",
        ...preview,
        evaluated: 0,
        estimatedCombinationCount: preview.metrics?.estimatedCombinationCount ?? 0,
        percent: 0,
        elapsedMs: Date.now() - startedAt,
      },
    })

    const result = await job.run({
      chunkSize: 5000,
      progressIntervalMs: message.settings?.progressIntervalMs ?? 200,
      yieldIntervalMs: message.settings?.yieldIntervalMs ?? 50,
      shouldCancel: () => cancelRequested,
      onProgress: (progress: WorkerJob) => {
        post("progress", {
          runId: message.runId,
          job: {
            status: progress.status ?? "running",
            ...progress,
            elapsedMs: Date.now() - startedAt,
          },
        })
      },
    })
    post(cancelRequested ? "cancelled" : "complete", {
      runId: message.runId,
      result,
      job: {
        status: cancelRequested ? "cancelled" : "complete",
        result,
        settings: result.settings,
        metrics: result.metrics,
        elapsedMs: Date.now() - startedAt,
      },
    })
  } catch (error) {
    post(cancelRequested ? "cancelled" : "error", {
      runId: message.runId,
      error: error instanceof Error ? error.message : String(error),
      job: {
        status: cancelRequested ? "cancelled" : "error",
        error: error instanceof Error ? error.message : String(error),
        elapsedMs: Date.now() - startedAt,
      },
    })
  } finally {
    if (activeRunId === message.runId) {
      activeRunId = ""
      cancelRequested = false
    }
  }
}
