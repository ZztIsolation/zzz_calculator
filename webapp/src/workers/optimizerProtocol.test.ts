import { expect, it } from "vitest"
import { classifyWorkerReply, isWorkerReply, isWorkerRequest } from "./optimizerProtocol"

function fullSchemeDiscs(firstId: unknown = "001") {
  return [
    { id: firstId, partition: 1 },
    { id: "d2", partition: 2 },
    { id: "d3", partition: 3 },
    { id: "d4", partition: 4 },
    { id: "d5", partition: 5 },
    { id: "d6", partition: 6 },
  ]
}

it("rejects wrong-direction or stale optimizer messages", () => {
  expect(isWorkerRequest({ type: "complete", runId: "new" })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "new", input: [] })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "new", input: { settings: "bad" } })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "new", input: { settings: [] } })).toBe(false)
  expect(isWorkerRequest({ type: "preview", runId: "new", input: { settings: 123 } })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "new", input: { settings: null } })).toBe(true)
  expect(isWorkerRequest({ type: "start", runId: "new", input: { settings: {} } })).toBe(true)
  expect(isWorkerReply({ type: "start", runId: "new" }, "new")).toBe(false)
  expect(isWorkerReply({ type: "progress", runId: "old", job: {} }, "new")).toBe(false)
  expect(isWorkerReply({ type: "preview", runId: "new", job: {} }, "new", "preview")).toBe(false)
  expect(isWorkerReply({ type: "preview", runId: "new", preview: {} }, "new", "preview")).toBe(true)
  expect(isWorkerReply({ type: "progress", runId: "new", job: { currentResults: [null] } }, "new")).toBe(false)
  expect(isWorkerReply({ type: "complete", runId: "new", result: { results: [null] } }, "new")).toBe(false)
  expect(isWorkerReply({ type: "complete", runId: "new", result: {} }, "new")).toBe(false)
  expect(isWorkerReply({ type: "complete", runId: "new", result: { results: [] } }, "new")).toBe(true)
  for (const row of [{ rank: 1, score: 12 }, { rank: 1, score: 12, driveDiscs: [] }]) {
    expect(isWorkerReply({ type: "progress", runId: "new", job: { currentResults: [row] } }, "new")).toBe(false)
  }
})

it.each([["001", true], [1234, true], ["   ", false], [null, false], ["", false], [0.4, false], [{}, false]])(
  "handles stored disc id %j consistently in final (6-slot) and provisional results", (id, accepted) => {
    const finalResults = [{ rank: 1, score: 120, driveDiscs: fullSchemeDiscs(id) }]
    const provisionalResults = [{ rank: 1, score: 120, driveDiscs: [{ id }] }]
    expect(isWorkerReply({ type: "complete", runId: "a", result: { results: finalResults } }, "a")).toBe(accepted)
    expect(isWorkerReply({ type: "progress", runId: "a", job: { currentResults: provisionalResults } }, "a")).toBe(accepted)
  },
)

it("separates malformed provisional progress from fatal malformed terminal replies", () => {
  expect(classifyWorkerReply({ type: "progress", runId: "old", job: { currentResults: [null] } }, "cur").kind).toBe("ignore")
  expect(classifyWorkerReply({ type: "progress", runId: "cur", job: { currentResults: [null] } }, "cur").kind).toBe("invalid-progress")
  expect(classifyWorkerReply({ type: "complete", runId: "cur", result: { results: [{ rank: 1, score: 100, driveDiscs: [{ id: "only-one", partition: 1 }] }] } }, "cur").kind).toBe("invalid-terminal")
  expect(classifyWorkerReply({ type: "complete", runId: "cur", result: { results: [
    { rank: 1, score: 100, driveDiscs: fullSchemeDiscs("a1") },
    { rank: 1, score: 90, driveDiscs: fullSchemeDiscs("b1") },
  ] } }, "cur").kind).toBe("invalid-terminal")
  expect(classifyWorkerReply({ type: "preview", runId: "cur", preview: null }, "cur", "preview").kind).toBe("invalid-terminal")
})

it("does not skip holes in cloned result or disc arrays", () => {
  for (const results of [new Array(1), [{ rank: 1, score: 10, driveDiscs: new Array(6) }]]) {
    expect(isWorkerReply(structuredClone({ type: "complete", runId: "a", result: { results } }), "a")).toBe(false)
    expect(isWorkerReply(structuredClone({ type: "progress", runId: "a", job: { currentResults: results } }), "a")).toBe(false)
  }
})

it("rejects missing, reversed and excessive final ranks, preserving the core tie order", () => {
  const valid = (scores: number[]) => isWorkerReply({
    type: "complete", runId: "cur", result: { results: scores.map((score, index) =>
      ({ rank: index + 1, score, driveDiscs: fullSchemeDiscs("disc" + index) })) },
  }, "cur")
  expect(valid([1, 2])).toBe(false)
  expect(valid([1, 1 + Number.EPSILON])).toBe(true)
  expect(valid(Array.from({ length: 11 }, (_, i) => 11 - i))).toBe(false)
  expect(valid([])).toBe(true)
})

it("rejects mixed presence and mismatched lengths of rankingValues across final rows", () => {
  const row = (rank: number, score: number, rankingValues?: number[]) => ({
    rank,
    score,
    ...(rankingValues !== undefined ? { rankingValues } : {}),
    driveDiscs: fullSchemeDiscs(`scheme-${rank}-d1`),
  })
  expect(classifyWorkerReply({
    type: "complete",
    runId: "cur",
    result: { results: [row(1, 100, [1, 100]), row(2, 90)] },
  }, "cur").kind).toBe("invalid-terminal")
  expect(classifyWorkerReply({
    type: "complete",
    runId: "cur",
    result: { results: [row(1, 100), row(2, 90, [1, 90])] },
  }, "cur").kind).toBe("invalid-terminal")
  expect(classifyWorkerReply({
    type: "complete",
    runId: "cur",
    result: { results: [row(1, 100, [1, 100]), row(2, 90, [1, 0, 90])] },
  }, "cur").kind).toBe("invalid-terminal")
  expect(classifyWorkerReply({
    type: "complete",
    runId: "cur",
    result: { results: [row(1, 100, [1, 100]), row(2, 90, [1, 90])] },
  }, "cur").kind).toBe("reply")
})

it("rejects blank runIds and invalid catalogKey or top-level interval fields on requests", () => {
  for (const runId of ["", "   ", "\t\n"]) {
    expect(isWorkerRequest({ type: "start", runId })).toBe(false)
    expect(isWorkerRequest({ type: "preview", runId, input: { agentId: "robin" } })).toBe(false)
    expect(isWorkerRequest({ type: "cancel", runId })).toBe(false)
  }
  expect(isWorkerRequest({ type: "start", runId: " run-1 " })).toBe(true)
  expect(isWorkerRequest({ type: "init-catalog", runId: "", catalog: { agents: [] }, catalogKey: "fp-1" })).toBe(true)
  expect(isWorkerRequest({ type: "init-catalog", catalog: [] })).toBe(false)
  expect(isWorkerRequest({ type: "init-catalog", catalog: {}, catalogKey: 7 })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "r1", catalog: "bad" })).toBe(false)
  expect(isWorkerRequest({ type: "preview", runId: "r1", store: [] })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "r1", catalogKey: 42 })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "r1", settings: { progressIntervalMs: Number.NaN } })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "r1", settings: { progressIntervalMs: Infinity } })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "r1", settings: { progressIntervalMs: -1 } })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "r1", settings: { yieldIntervalMs: "50" } })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "r1", settings: [] })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "r1", settings: { progressIntervalMs: 0, yieldIntervalMs: 50 } })).toBe(true)
})

it("treats non-finite job numbers and malformed metrics containers as ignorable progress", () => {
  for (const type of ["started", "progress", "preview"]) {
    for (const job of [
      { percent: Number.NaN },
      { evaluated: Infinity },
      { estimatedCombinationCount: Number.POSITIVE_INFINITY },
      { estimatedCombinationCount: "12" },
      { elapsedMs: Number.NEGATIVE_INFINITY },
      { metrics: "bad" },
      { metrics: [] },
      { currentResults: [{ rank: 1, score: Number.NaN, driveDiscs: [{ id: "d1" }] }] },
    ]) {
      expect(classifyWorkerReply({ type, runId: "cur", job }, "cur").kind).toBe("invalid-progress")
    }
  }
  expect(isWorkerReply({ type: "progress", runId: "cur", job: { metrics: null, currentResults: null } }, "cur")).toBe(true)
  expect(isWorkerReply({
    type: "progress",
    runId: "cur",
    job: {
      status: "preparing",
      prepareStage: "four-piece-branch",
      prepareStageLabel: "正在准备分支 A",
      fourPieceSetId: "set-a",
      percent: 0,
      evaluated: 0,
      elapsedMs: 12,
      metrics: { prepareStage: "four-piece-branch", completedFourPieceSetCount: 0 },
    },
  }, "cur")).toBe(true)
})

it("checks optional provisional partitions and slot count without requiring partitions on partial rows", () => {
  for (const partition of [0, 7, "0", "9", "abc", null]) {
    expect(isWorkerReply({
      type: "progress", runId: "cur",
      job: { currentResults: [{ rank: 1, score: 10, driveDiscs: [{ id: "d1", partition }] }] },
    }, "cur")).toBe(false)
  }
  for (const partition of [4, "4", undefined]) {
    expect(isWorkerReply({
      type: "progress", runId: "cur",
      job: { currentResults: [{ rank: 1, score: 10, driveDiscs: [{ id: "d1", ...(partition !== undefined ? { partition } : {}) }] }] },
    }, "cur")).toBe(true)
  }
  expect(isWorkerReply({
    type: "progress", runId: "cur",
    job: { currentResults: [{ rank: 1, score: 10, driveDiscs: Array.from({ length: 7 }, (_, i) => ({ id: `d${i}` })) }] },
  }, "cur")).toBe(false)
})

it("ignores stale runIds, blank current runIds and catalog-ready notices in every phase", () => {
  const samples = [
    { type: "started", runId: "old", job: { status: "preparing" } },
    { type: "progress", runId: "old", job: { currentResults: [null] } },
    { type: "preview", runId: "old", preview: {} },
    { type: "preview", runId: "old", job: {} },
    { type: "complete", runId: "old", result: { results: [] } },
    { type: "cancelled", runId: "old" },
    { type: "error", runId: "old", error: "late error" },
  ]
  for (const phase of ["start", "preview"] as const) {
    for (const sample of samples) {
      expect(classifyWorkerReply(sample, "cur", phase).kind).toBe("ignore")
      expect(isWorkerReply(sample, "cur", phase)).toBe(false)
    }
    expect(classifyWorkerReply({ type: "cancelled", runId: "   " }, "   ", phase).kind).toBe("ignore")
    expect(classifyWorkerReply({ type: "catalog-ready", catalogKey: "fp-1" }, "cur", phase).kind).toBe("ignore")
  }
})

it("preserves legacy complete envelopes and final slot/ranking invariants", () => {
  const stringSlotRow = {
    rank: 1,
    score: 100,
    rankingValues: [100, 1],
    driveDiscs: fullSchemeDiscs("a").map((disc, index) => ({ ...disc, partition: String(index + 1) })),
    driveDiscIdsBySlot: { 1: "a", 2: "d2", 3: "d3", 4: "d4", 5: "d5", 6: "d6" },
  }
  expect(isWorkerReply({ type: "complete", runId: "cur", job: { result: { results: [stringSlotRow] } } }, "cur")).toBe(true)
  expect(isWorkerReply({ type: "complete", runId: "cur", result: { results: [stringSlotRow] }, job: { status: "complete" } }, "cur")).toBe(true)
  expect(isWorkerReply({ type: "complete", runId: "cur", result: { results: [] }, job: { status: "complete" } }, "cur")).toBe(true)
  expect(isWorkerReply({
    type: "complete", runId: "cur",
    result: { results: [{ ...stringSlotRow, driveDiscIdsBySlot: { ...stringSlotRow.driveDiscIdsBySlot, 1: "other" } }] },
  }, "cur")).toBe(false)
  for (const badRanking of [[], [Number.NaN], [Infinity]]) {
    expect(isWorkerReply({
      type: "complete", runId: "cur",
      result: { results: [{ ...stringSlotRow, rankingValues: badRanking }] },
    }, "cur")).toBe(false)
  }
  expect(isWorkerReply({ type: "cancelled", runId: "cur", job: { status: "cancelled" } }, "cur")).toBe(true)
  expect(classifyWorkerReply({ type: "error", runId: "cur", error: { message: "bad" } }, "cur").kind).toBe("invalid-terminal")
  expect(classifyWorkerReply({ type: "preview", runId: "cur", preview: { metrics: { estimatedCombinationCount: 5 } } }, "cur", "preview").kind).toBe("reply")
  expect(classifyWorkerReply({ type: "preview", runId: "cur", preview: { metrics: 5 } }, "cur", "preview").kind).toBe("invalid-terminal")
})

it("rejects non-finite and object-poisoned numbers inside job.metrics that mergeProgress passes to Number", () => {
  const numeric = (value: unknown, fallback = 0) => {
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : fallback
  }
  // Demonstrate the original root cause: NaN inside metrics overwrites the merged value and numeric() turns it into 0.
  const mergedMetrics = { estimatedCombinationCount: 66, ...{ estimatedCombinationCount: Number.NaN } }
  expect(numeric(mergedMetrics.estimatedCombinationCount)).toBe(0)

  const metricKeys = [
    "estimatedCombinationCount",
    "processedCombinationCount",
    "evaluated",
    "prunedBySuperBound",
    "percent",
    "completedFourPieceSetCount",
    "fourPieceSetCount",
  ]
  for (const key of metricKeys) {
    for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, "66", [66], { toString: null }]) {
      const job = { metrics: { [key]: bad }, estimatedCombinationCount: 66 }
      expect(classifyWorkerReply({ type: "progress", runId: "cur", job }, "cur").kind).toBe("invalid-progress")
      expect(classifyWorkerReply({ type: "started", runId: "cur", job }, "cur").kind).toBe("invalid-progress")
      expect(classifyWorkerReply({ type: "preview", runId: "cur", job }, "cur").kind).toBe("invalid-progress")
    }
  }
  for (const key of ["evaluated", "estimatedCombinationCount", "percent", "elapsedMs"]) {
    for (const bad of [Number.NaN, Infinity, "66", { toString: null }]) {
      expect(classifyWorkerReply({ type: "progress", runId: "cur", job: { [key]: bad, metrics: { estimatedCombinationCount: 66 } } }, "cur").kind)
        .toBe("invalid-progress")
    }
  }
})

it("rejects invalid progress labels and contradictory completed rankings", () => {
  const bad = { toString: null }
  for (const job of [{ status: bad }, { prepareStageLabel: bad }, { metrics: { complexity: { level: bad } } }]) {
    expect(classifyWorkerReply({ type: "progress", runId: "cur", job }, "cur").kind).toBe("invalid-progress")
  }
  const results = [{ rank: 1, score: 1, driveDiscs: fullSchemeDiscs() }]
  for (const flags of [{ cancelled: true }, { error: { isError: true } }, { error: "failed" }]) {
    expect(classifyWorkerReply({ type: "complete", runId: "cur", result: { results, ...flags } }, "cur").kind).toBe("invalid-terminal")
  }
})

it("rejects structured-cloneable {toString:null} payloads in preview metrics and complete result.metrics", () => {
  const evil = structuredClone({ toString: null })
  expect(() => Number(evil)).toThrow(TypeError)

  // Preview phase errors must terminate (not reply and not be ignored).
  for (const metrics of [
    { estimatedCombinationCount: evil },
    { processedCombinationCount: evil },
    { evaluated: evil },
    { estimatedCombinationCount: Number.NaN },
    { percent: Infinity },
  ]) {
    expect(classifyWorkerReply({ type: "preview", runId: "cur", preview: { metrics } }, "cur", "preview").kind)
      .toBe("invalid-terminal")
    expect(isWorkerReply({ type: "preview", runId: "cur", preview: { metrics } }, "cur", "preview")).toBe(false)
  }

  // Terminal result metrics failures must be rejected so old cached boards are never polluted.
  for (const metrics of [
    { estimatedCombinationCount: evil },
    { processedCombinationCount: evil },
    { prunedBySuperBound: evil },
    { percent: { valueOf: null, toString: null } },
    { estimatedCombinationCount: Number.NaN },
    { processedCombinationCount: Infinity },
  ]) {
    for (const results of [[], [ { rank: 1, score: 100, driveDiscs: fullSchemeDiscs("a") } ]]) {
      const classified = classifyWorkerReply({ type: "complete", runId: "cur", result: { results, metrics } }, "cur")
      expect(classified.kind).toBe("invalid-terminal")
      if (classified.kind === "invalid-terminal") expect(classified.error).toContain("不完整或异常结果")
    }
  }
  // Complete envelope where metrics only ride on job.result is guarded by the same check.
  expect(classifyWorkerReply({
    type: "complete", runId: "cur",
    job: { status: "complete", result: { results: [], metrics: { estimatedCombinationCount: Number.NaN } } },
  }, "cur").kind).toBe("invalid-terminal")
})

it("keeps null metrics containers and nullable numeric sentinels compatible across progress, preview and complete", () => {
  expect(isWorkerReply({ type: "progress", runId: "cur", job: { metrics: null } }, "cur")).toBe(true)
  expect(isWorkerReply({
    type: "progress", runId: "cur",
    job: {
      evaluated: null, estimatedCombinationCount: null, percent: null, elapsedMs: null,
      metrics: { estimatedCombinationCount: null, processedCombinationCount: null, evaluated: null, prunedBySuperBound: null, percent: null },
    },
  }, "cur")).toBe(true)
  expect(isWorkerReply({ type: "preview", runId: "cur", preview: { metrics: null } }, "cur", "preview")).toBe(true)
  expect(isWorkerReply({
    type: "preview", runId: "cur",
    preview: { metrics: { estimatedCombinationCount: null, processedCombinationCount: null, percent: null } },
  }, "cur", "preview")).toBe(true)
  expect(isWorkerReply({ type: "complete", runId: "cur", result: { results: [], metrics: null } }, "cur")).toBe(true)
  expect(isWorkerReply({ type: "complete", runId: "cur", result: { results: [], metrics: { estimatedCombinationCount: null } } }, "cur")).toBe(true)
  expect(isWorkerReply({
    type: "progress", runId: "cur",
    job: { evaluated: 40, percent: 50, estimatedCombinationCount: 80, elapsedMs: 120, metrics: { estimatedCombinationCount: 80, processedCombinationCount: 30, evaluated: 30, prunedBySuperBound: 10 } },
  }, "cur")).toBe(true)
})
