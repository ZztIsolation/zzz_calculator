// @vitest-environment node
import { expect, it } from "vitest"
import { configFingerprint, stableAnomalySnapshot } from "./anomalySnapshot"

it("stabilizes source times without editing the input or rounding stats", () => {
  const previous = Object.freeze({ capturedAt: String("old"), panel: { energyRegen: 2.496 } })
  const next = Object.freeze({ ...previous, capturedAt: String("new") })
  expect(stableAnomalySnapshot(null, null)).toEqual({ snapshot: null, changed: false })
  expect(stableAnomalySnapshot(null, next)).toEqual({ snapshot: next, changed: true })
  expect(stableAnomalySnapshot(previous, null)).toEqual({ snapshot: null, changed: true })
  expect(stableAnomalySnapshot(previous, next)).toEqual({ snapshot: previous, changed: false })
  expect(stableAnomalySnapshot({ ...previous, capturedAt: "" }, { ...next, capturedAt: String(next.capturedAt) }))
    .toEqual({ snapshot: next, changed: false })
  expect(stableAnomalySnapshot({ ...next, panel: { energyRegen: 2.5 } }, next).changed).toBe(true)
  expect(configFingerprint({})).toBe("fnv1a-5465b825")
})
