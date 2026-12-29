export interface CalculationRequest {
  agentId?: string
  settings?: { algorithm?: string; [key: string]: unknown } | null
  [key: string]: unknown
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
  totalFourPieceSetCount?: number | null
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
  settings?: object
  metrics?: WorkerMetrics | null
  error?: string | WorkerResultError | null
  reason?: string
  cancelled?: boolean
  [key: string]: unknown
}

export interface WorkerJob {
  status?: string
  metrics?: WorkerMetrics | null
  settings?: object | null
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

export type WorkerRequest =
  | { type: "init-catalog"; catalog: object; catalogKey?: string }
  | { type: "cancel"; runId: string }
  | { type: "start"; runId: string; store?: object; input?: CalculationRequest; catalog?: object; catalogKey?: string; settings?: WorkerRunSettings }
  | { type: "preview"; runId: string; store?: object; input?: CalculationRequest; catalog?: object; catalogKey?: string; settings?: WorkerRunSettings }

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
