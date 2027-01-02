// @vitest-environment node
import { expect, it } from "vitest"
import { buildPersistenceDocuments } from "./buildPersistence"

it("preserves non-target rows and the active character when a queued save finishes", () => {
  const prior = { sourceConfigHash: "prior", extra: true }
  const document = { currentOwnerId: "a", byOwner: {
    a: { byAgent: { old: { unknown: 1, lastAnomalySourceSnapshot: prior }, active: { keep: 2 } } },
    b: { keep: 3 },
  } }
  const before = structuredClone(document)
  const snapshot = { ownerId: "a", agentId: "old", targetConfig: { level: 71 }, damageConfig: {
    events: [{ extension: 1 }], target: { level: 5 },
  } }
  for (const input of [document, {}]) {
    const { nextBuildSelection, nextLegacySelection, baseline } = buildPersistenceDocuments(
      snapshot, input, input, "a", "active",
    )
    const row = nextBuildSelection.byOwner.a.byAgent.old
    expect(row.damage).not.toHaveProperty("target")
    expect(row.damage.events).toEqual([{ extension: 1 }])
    expect(nextLegacySelection.byOwner.a.byAgent.old.damage.target).toEqual({ level: 71 })
    expect(nextBuildSelection.byOwner.a.currentAgentId).toBe("active")
    expect(JSON.parse(baseline.build)).toEqual(JSON.parse(JSON.stringify(row)))
    if (input === document) {
      expect(row).toMatchObject({ unknown: 1, lastAnomalySourceSnapshot: prior })
      expect(nextBuildSelection.byOwner.b).toEqual(document.byOwner.b)
      expect(nextLegacySelection.byOwner.a.byAgent.active.keep).toBe(2)
    }
  }
  expect(document).toEqual(before)
})

it("retains the legacy default owner and extensions on the first save for a different owner", () => {
  const original = { version: 1, extension: 7, currentAgentId: "x", byAgent: {
    x: { agentLevel: 43, lastAnomalySourceSnapshot: { future: true } },
    other: { event: { extra: 1 } },
  } }
  const saved = buildPersistenceDocuments({ ownerId: "alt", agentId: "x", agentLevel: 51, damageConfig: {} }, original, original, "alt", "x")
  for (const doc of [saved.nextBuildSelection, saved.nextLegacySelection]) {
    expect(doc.byOwner.default).toMatchObject({ currentAgentId: "x", byAgent: original.byAgent })
    expect(doc.byOwner.alt.byAgent.x.agentLevel).toBe(51)
    expect(doc).toMatchObject({ version: 2, currentOwnerId: "alt", extension: 7 })
  }
})
