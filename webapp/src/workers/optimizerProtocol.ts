import { compareTopResult, RESULT_LIMIT } from "@core/optimizer-ranking.js"
import { isFiniteOptimizerNumber, isPositiveSafeRank, normalizedOptimizerDiscId, normalizedOptimizerSlot, sixSlotDiscMap } from "@/utils/optimizerDisc"

export type {
  CalculationRequest,
  WorkerRunSettings,
  WorkerMetrics,
  WorkerDiscRef,
  ProvisionalResultRow,
  WorkerResultRow,
  WorkerResultError,
  WorkerResult,
  WorkerJob,
  WorkerRequest,
  ResponseData,
  WorkerReply,
  CatalogReadyMessage,
  WorkerOutgoingMessage,
} from "./optimizerProtocolTypes"

import type { ReceivedWorkerRequest, WorkerReply } from "./optimizerProtocolTypes"

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

export function isValidWorkerRunId(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0
}

function optionalFiniteNonNegative(value: unknown): boolean {
  return value === undefined || (isFiniteOptimizerNumber(value) && value >= 0)
}

const METRICS_FINITE_NUMBER_KEYS = [
  "estimatedCombinationCount",
  "processedCombinationCount",
  "evaluated",
  "prunedBySuperBound",
  "percent",
  "completedFourPieceSetCount",
  "fourPieceSetCount",
] as const

function validNullableFiniteNumber(value: unknown): boolean {
  return value === undefined || value === null || isFiniteOptimizerNumber(value)
}

function validStageFields(value: Record<string, unknown>): boolean {
  return (value.prepareStage == null || typeof value.prepareStage === "string")
    && (value.prepareStageLabel == null || typeof value.prepareStageLabel === "string")
}

function validMetricsNumbers(metrics: unknown): boolean {
  if (!record(metrics)) return false
  const complexity = metrics.complexity
  if (complexity != null && (!record(complexity)
    || (complexity.level != null && typeof complexity.level !== "string"))) return false
  return validStageFields(metrics) && METRICS_FINITE_NUMBER_KEYS.every(key => validNullableFiniteNumber(metrics[key]))
}

function validOptionalMetrics(metrics: unknown): boolean {
  return metrics === undefined || metrics === null || validMetricsNumbers(metrics)
}

function validJobProgress(job: Record<string, unknown>): boolean {
  if (!validOptionalMetrics(job.metrics) || !validStageFields(job)) return false
  if (job.status != null && typeof job.status !== "string") return false
  for (const key of ["evaluated", "estimatedCombinationCount", "percent", "elapsedMs"]) {
    if (!validNullableFiniteNumber(job[key])) return false
  }
  return true
}

export function isWorkerRequest(value: unknown): value is ReceivedWorkerRequest {
  if (!record(value)) return false
  if (value.type === "init-catalog") {
    return record(value.catalog)
      && (value.catalogKey === undefined || typeof value.catalogKey === "string")
  }
  if (!isValidWorkerRunId(value.runId)) return false
  if (value.type === "cancel") return true
  if (value.type !== "preview" && value.type !== "start") return false
  if (value.input !== undefined) {
    if (!record(value.input)) return false
    if (value.input.agentId !== undefined && typeof value.input.agentId !== "string") return false
    if (value.input.settings != null && !record(value.input.settings)) return false
  }
  if (value.catalog !== undefined && !record(value.catalog)) return false
  if (value.store !== undefined && !record(value.store)) return false
  if (value.catalogKey !== undefined && typeof value.catalogKey !== "string") return false
  if (value.settings !== undefined) {
    if (!record(value.settings)) return false
    if (!optionalFiniteNonNegative(value.settings.progressIntervalMs)
      || !optionalFiniteNonNegative(value.settings.yieldIntervalMs)) return false
  }
  return true
}

function validProvisionalDisc(disc: unknown) {
  if (!record(disc) || !normalizedOptimizerDiscId(disc.id)) return false
  return disc.partition === undefined || normalizedOptimizerSlot(disc.partition) !== null
}

function validProvisionalRows(rows: unknown) {
  if (rows == null) return true
  if (!Array.isArray(rows)) return false
  // for..of sees holes too. Array.every skips them after structured cloning.
  for (const row of rows) {
    if (!record(row) || !isPositiveSafeRank(row.rank)
      || !isFiniteOptimizerNumber(row.score)
      || !Array.isArray(row.driveDiscs) || !row.driveDiscs.length || row.driveDiscs.length > 6) return false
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
    if (!record(row) || !isPositiveSafeRank(row.rank) || row.rank !== rank + 1) return false
    rank += 1
    if (!isFiniteOptimizerNumber(row.score)
      || !sixSlotDiscMap(row.driveDiscs, row.driveDiscIdsBySlot)) return false
    let rowRankingLength = 0
    if (row.rankingValues !== undefined) {
      if (!Array.isArray(row.rankingValues) || !row.rankingValues.length) return false
      for (const value of row.rankingValues) {
        if (!isFiniteOptimizerNumber(value)) return false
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
  if (!record(value) || !isValidWorkerRunId(runId) || value.runId !== runId) {
    return { kind: "ignore" }
  }
  if (phase === "preview") {
    if (value.type === "preview") {
      return record(value.preview) && validJobProgress(value.preview)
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
    case "preview": {
      const job = value.job
      return record(job) && validJobProgress(job) && validProvisionalRows(job.currentResults)
        ? { kind: "reply", message: value as unknown as WorkerReply }
        : { kind: "invalid-progress" }
    }
    case "complete": {
      const result = value.result ?? (record(value.job) ? value.job.result : null)
      return record(result) && validOptionalMetrics(result.metrics) && validFinalRows(result.results)
        && result.cancelled !== true
        && (Array.isArray(result.results) && result.results.length === 0
          || !result.error || (record(result.error) && result.error.isError !== true))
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
