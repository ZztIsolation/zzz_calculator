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
