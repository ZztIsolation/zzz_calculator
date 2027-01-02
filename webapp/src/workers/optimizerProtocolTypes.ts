import type { OptimizationPriorityRule, OptimizerObjectiveMode } from "@core/optimizer-objectives.js"
import type { CalculationInput, CombatInput, SkillLevels } from "@/types/calculation"

// The receiver validates the envelope. Deeper legacy fields are normalized in core.
export interface ReceivedCalculation {
  agentId?: string
  settings?: Record<string, unknown> | null
  [key: string]: unknown
}

export interface OptimizationSettings {
  algorithm?: string
  ownerId?: string
  objectiveMode?: OptimizerObjectiveMode
  optimizationPriorities?: OptimizationPriorityRule[]
  minimumPercentUnit?: string
  mainStatLimits?: Record<string, string[]>
  minimums?: Record<string, number | null>
  fourPieceSetIds?: string[]
  twoPieceSetIds?: string[]
  enableUpperBoundPruning?: boolean
  [key: string]: unknown
}

export interface CalculationRequest extends CalculationInput {
  ownerId?: string
  settings?: OptimizationSettings | null
  combat?: CombatInput
  skillLevelsByCategory?: SkillLevels
}

export interface WorkerRunSettings {
  progressIntervalMs?: number
  yieldIntervalMs?: number
  [key: string]: unknown
}

export interface WorkerMetrics {
  estimatedCombinationCount?: number | null
  processedCombinationCount?: number | null
  evaluated?: number | null
  prunedBySuperBound?: number | null
  percent?: number | null
  completedFourPieceSetCount?: number | null
  fourPieceSetCount?: number | null
  prepareStage?: string
  prepareStageLabel?: string
  [key: string]: unknown
}

export interface WorkerDiscRef {
  id: string | number
  partition?: number | string
  [key: string]: unknown
}

export interface ProvisionalResultRow {
  rank: number
  score: number
  driveDiscs: WorkerDiscRef[]
  rankingValues?: number[]
  objectiveValues?: Record<string, number>
  fourPieceSetId?: string
  [key: string]: unknown
}

export interface WorkerResultRow extends ProvisionalResultRow {
  driveDiscIdsBySlot?: Record<string, string | number>
}

export interface WorkerResultError {
  isError?: boolean
  reason?: string | null
  [key: string]: unknown
}

export interface WorkerResult {
  results?: WorkerResultRow[]
  settings?: OptimizationSettings
  metrics?: WorkerMetrics | null
  error?: string | WorkerResultError | null
  reason?: string
  cancelled?: boolean
  [key: string]: unknown
}

export interface WorkerJob {
  status?: string
  metrics?: WorkerMetrics | null
  settings?: OptimizationSettings | null
  evaluated?: number | null
  estimatedCombinationCount?: number | null
  elapsedMs?: number | null
  percent?: number | null
  result?: WorkerResult
  currentResults?: ProvisionalResultRow[] | null
  error?: string | WorkerResultError | null
  prepareStage?: string
  prepareStageLabel?: string
  fourPieceSetId?: string
  [key: string]: unknown
}

type WorkerControl =
  | { type: "init-catalog"; catalog: object; catalogKey?: string }
  | { type: "cancel"; runId: string }

interface WorkerCalculation {
  type: "start" | "preview"
  runId: string
  store?: object
  catalog?: object
  catalogKey?: string
  settings?: WorkerRunSettings
}

// 新请求必须带完整输入。旧客户端发来的消息在接收端另行校验和规范化。
export type WorkerRequest = WorkerControl | (WorkerCalculation & { input: CalculationRequest })
export type ReceivedWorkerRequest = WorkerControl | (WorkerCalculation & { input?: ReceivedCalculation })

export type ResponseData = {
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

export interface CatalogReadyMessage {
  type: "catalog-ready"
  catalogKey: string
}

export type WorkerOutgoingMessage = WorkerReply | CatalogReadyMessage
