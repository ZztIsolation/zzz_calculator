import { expect, it } from "vitest"
import { isWorkerReply, isWorkerRequest } from "./optimizerProtocol"

it("rejects wrong-direction or stale optimizer messages", () => {
  expect(isWorkerRequest({ type: "complete", runId: "new" })).toBe(false)
  expect(isWorkerRequest({ type: "start", runId: "new", input: [] })).toBe(false)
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

it.each([["001", true], [1234, true], [null, false], ["", false], [0.4, false], [{}, false]])(
  "handles stored disc id %j consistently in final and provisional results", (id, accepted) => {
    const results = [{ rank: 1, score: 120, driveDiscs: [{ id }] }]
    expect(isWorkerReply({ type: "complete", runId: "a", result: { results } }, "a")).toBe(accepted)
    expect(isWorkerReply({ type: "progress", runId: "a", job: { currentResults: results } }, "a")).toBe(accepted)
  },
)

it("does not skip holes in cloned result or disc arrays", () => {
  for (const results of [new Array(1), [{ rank: 1, score: 10, driveDiscs: new Array(6) }]]) {
    expect(isWorkerReply(structuredClone({ type: "complete", runId: "a", result: { results } }), "a")).toBe(false)
    expect(isWorkerReply(structuredClone({ type: "progress", runId: "a", job: { currentResults: results } }), "a")).toBe(false)
  }
})
