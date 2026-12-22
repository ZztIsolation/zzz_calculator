export interface CalculationRequest {
  agentId?: string
  settings?: { algorithm?: string; [key: string]: unknown }
  [key: string]: unknown
}

export interface WorkerJob {
  status?: string
  metrics?: { estimatedCombinationCount?: number; [key: string]: unknown }
  settings?: object
  evaluated?: number
  estimatedCombinationCount?: number
  elapsedMs?: number
  percent?: number
  result?: WorkerResult
  currentResults?: unknown[]
  [key: string]: unknown
}
interface WorkerResult {
  results?: unknown[]
  settings?: object
  metrics?: WorkerJob["metrics"]
  [key: string]: unknown
}

export type WorkerRequest =
  | { type: "init-catalog"; catalog: object; catalogKey?: string }
  | { type: "cancel"; runId: string }
  | { type: "start" | "preview"; runId: string; store?: object; input?: CalculationRequest;
      catalog?: object; catalogKey?: string; settings?: { progressIntervalMs?: number; yieldIntervalMs?: number } }

type ResponseData = {
  started: { job: WorkerJob }
  preview: { preview: WorkerJob } | { job: WorkerJob }
  progress: { job: WorkerJob }
  complete: { result: WorkerResult; job?: WorkerJob } | { job: WorkerJob & { result: WorkerResult } }
  cancelled: { job?: WorkerJob; result?: WorkerResult; error?: string }
  error: { error: string; job?: WorkerJob }
}

export type WorkerReply = {
  [Kind in keyof ResponseData]: { type: Kind; runId: string; job?: WorkerJob; result?: WorkerResult; preview?: WorkerJob }
    & ResponseData[Kind]
}[keyof ResponseData]

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

export function isWorkerRequest(value: unknown): value is WorkerRequest {
  if (!record(value)) return false
  if (value.type === "init-catalog") return record(value.catalog)
  if (typeof value.runId !== "string" || !value.runId) return false
  if (value.type === "cancel") return true
  if (record(value.input) && value.input.agentId !== undefined && typeof value.input.agentId !== "string") return false
  return (value.type === "preview" || value.type === "start")
    && (value.input === undefined || record(value.input))
    && (value.catalog === undefined || record(value.catalog))
    && (value.store === undefined || record(value.store))
}

function validDisc(disc: unknown) {
  if (!record(disc)) return false
  return typeof disc.id === "string" ? disc.id.length > 0 : Number.isSafeInteger(disc.id)
}

function validRows(rows: unknown) {
  if (rows == null) return true
  if (!Array.isArray(rows)) return false
  // for..of sees holes too. Array.every skips them after structured cloning.
  for (const row of rows) {
    if (!record(row) || !Number.isSafeInteger(row.rank) || Number(row.rank) <= 0
      || typeof row.score !== "number" || !Number.isFinite(row.score)
      || !Array.isArray(row.driveDiscs) || !row.driveDiscs.length) return false
    for (const disc of row.driveDiscs) if (!validDisc(disc)) return false
  }
  return true
}

export function isWorkerReply(value: unknown, runId: string, phase: "preview" | "start" = "start"): value is WorkerReply {
  if (!record(value) || value.runId !== runId || !runId) return false
  if (phase === "preview") return value.type === "preview" ? record(value.preview)
    : value.type === "error" && typeof value.error === "string"
  switch (value.type) {
    case "started": case "progress": return record(value.job)
      && validRows(value.job.currentResults)
    case "preview": return record(value.job)
    case "complete": {
      const result = value.result ?? (record(value.job) ? value.job.result : null)
      return record(result) && Array.isArray(result.results) && validRows(result.results)
    }
    case "cancelled": return true
    case "error": return typeof value.error === "string"
    default: return false
  }
}
