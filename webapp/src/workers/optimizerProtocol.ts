import { compareTopResult, RESULT_LIMIT } from "@core/optimizer-ranking.js"
import { normalizedOptimizerDiscId, sixSlotDiscMap } from "@/utils/optimizerDisc"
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
  results?: Array<{ rank: number; score: number; driveDiscs: Array<{ id: string | number }> }>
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
  if (record(value.input) && value.input.settings != null && !record(value.input.settings)) return false
  return (value.type === "preview" || value.type === "start")
    && (value.input === undefined || record(value.input))
    && (value.catalog === undefined || record(value.catalog))
    && (value.store === undefined || record(value.store))
}

function validProvisionalDisc(disc: unknown) {
  if (!record(disc)) return false
  return Boolean(normalizedOptimizerDiscId(disc.id))
}

function validProvisionalRows(rows: unknown) {
  if (rows == null) return true
  if (!Array.isArray(rows)) return false
  // for..of sees holes too. Array.every skips them after structured cloning.
  for (const row of rows) {
    if (!record(row) || !Number.isSafeInteger(row.rank) || Number(row.rank) <= 0
      || typeof row.score !== "number" || !Number.isFinite(row.score)
      || !Array.isArray(row.driveDiscs) || !row.driveDiscs.length) return false
    for (const disc of row.driveDiscs) if (!validProvisionalDisc(disc)) return false
  }
  return true
}

export function validFinalRows(rows: unknown): boolean {
  if (!Array.isArray(rows)) return false
  if (rows.length > RESULT_LIMIT) return false
  let rank = 0
  let previous: object | undefined
  let expectedRankingLength: number | null = null
  for (const row of rows) {
    if (!record(row) || row.rank !== ++rank
      || typeof row.score !== "number" || !Number.isFinite(row.score)
      || !sixSlotDiscMap(row.driveDiscs, row.driveDiscIdsBySlot)) return false
    let rowRankingLength = 0
    if (row.rankingValues !== undefined) {
      if (!Array.isArray(row.rankingValues) || !row.rankingValues.length) return false
      for (const value of row.rankingValues) {
        if (typeof value !== "number" || !Number.isFinite(value)) return false
      }
      rowRankingLength = row.rankingValues.length
    }
    if (expectedRankingLength === null) {
      expectedRankingLength = rowRankingLength
    } else if (rowRankingLength !== expectedRankingLength) {
      return false
    }
    try {
      if (previous && compareTopResult(previous, row) > 0) return false
    } catch {
      return false
    }
    previous = row
  }
  return true
}

export type WorkerReplyClassification =
  | { kind: "ignore" }
  | { kind: "reply"; message: WorkerReply }
  | { kind: "invalid-progress" }
  | { kind: "invalid-terminal"; error: string }

export function classifyWorkerReply(
  value: unknown,
  runId: string,
  phase: "preview" | "start" = "start",
): WorkerReplyClassification {
  if (!record(value) || !runId || value.runId !== runId) {
    return { kind: "ignore" }
  }
  if (phase === "preview") {
    if (value.type === "preview") {
      return record(value.preview)
        ? { kind: "reply", message: value as unknown as WorkerReply }
        : { kind: "invalid-terminal", error: "优化预估返回了异常数据，请重试。" }
    }
    if (value.type === "error") {
      return typeof value.error === "string"
        ? { kind: "reply", message: value as unknown as WorkerReply }
        : { kind: "invalid-terminal", error: "优化预估返回了异常错误，请重试。" }
    }
    return { kind: "invalid-terminal", error: "优化预估收到无效回复，请重试。" }
  }

  switch (value.type) {
    case "started":
    case "progress":
      return record(value.job) && validProvisionalRows(value.job.currentResults)
        ? { kind: "reply", message: value as unknown as WorkerReply }
        : { kind: "invalid-progress" }
    case "preview":
      return record(value.job)
        ? { kind: "reply", message: value as unknown as WorkerReply }
        : { kind: "invalid-progress" }
    case "complete": {
      const result = value.result ?? (record(value.job) ? value.job.result : null)
      return record(result) && validFinalRows(result.results)
        ? { kind: "reply", message: value as unknown as WorkerReply }
        : { kind: "invalid-terminal", error: "优化返回了不完整或异常结果，已停止，请重新优化。" }
    }
    case "cancelled":
      return { kind: "reply", message: value as unknown as WorkerReply }
    case "error":
      return typeof value.error === "string"
        ? { kind: "reply", message: value as unknown as WorkerReply }
        : { kind: "invalid-terminal", error: "优化返回了异常错误，请重新优化。" }
    default:
      return { kind: "invalid-terminal", error: "优化收到无法识别的响应，请重新优化。" }
  }
}

export function isWorkerReply(value: unknown, runId: string, phase: "preview" | "start" = "start"): value is WorkerReply {
  return classifyWorkerReply(value, runId, phase).kind === "reply"
}
