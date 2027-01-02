// @vitest-environment node
import { describe, expect, it } from "vitest"
import type { CalculationInput } from "@/types/calculation"
import { calculationInputFingerprint } from "./inputFingerprint"
import { defaultTargetConfig } from "./targetConfig"

const input: CalculationInput = {
  agentId: "main", agentLevel: 60, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
  wEngineId: "engine", wEngineLevel: 60, wEngineModificationLevel: 1, label: "方案",
  driveDiscs: [{ id: "one", partition: 1, setId: "set", subStats: [{ stat: "critRate", value: 2.4 }] }],
  combatBuffs: {
    activeBuffIds: ["field"], teammateIds: ["support"], teammateDriveDiscSetIds: [],
    manualStats: [], manualEffects: [], wEngineTeamModificationLevels: {},
    runtimeInputs: { field: { effects: { bonus: { coverage: 0.5 } } } },
  },
  damage: {
    mode: "custom", selectedEventId: "first", agentLevel: 60, skillLevelsByCategory: { basic: 12 },
    events: [{ id: "first", kind: "direct" }, { id: "second", kind: "anomaly" }],
    target: defaultTargetConfig(),
  },
}

describe.each(["workbench", "optimizer"] as const)("%s calculation inputs", scope => {
  const fingerprint = (value: CalculationInput) => calculationInputFingerprint(value, scope)

  it("uses the focused event for detail, but scores the full custom rotation", () => {
    const changed = structuredClone(input)
    changed.damage.selectedEventId = "second"
    expect(fingerprint(changed) === fingerprint(input)).toBe(scope === "optimizer")
    changed.damage.events[1].count = 2
    expect(fingerprint(changed)).not.toBe(fingerprint(input))
  })

  it("keeps teammate slots, explicit zero coverage and event order significant", () => {
    const before = fingerprint(input)
    const changed = structuredClone(input)
    changed.combatBuffs.teammateIds = []
    expect(fingerprint(changed)).not.toBe(before)
    changed.combatBuffs.teammateIds = ["support"]
    changed.combatBuffs.runtimeInputs.field.effects!.bonus.coverage = 0
    expect(fingerprint(changed)).not.toBe(before)
    changed.combatBuffs.runtimeInputs.field.effects!.bonus.coverage = 0.5
    expect(fingerprint(changed)).toBe(before)
    changed.damage.events.reverse()
    expect(fingerprint(changed)).not.toBe(before)
  })

  it("ignores names and only includes equipped stats for the current panel", () => {
    const before = fingerprint(input)
    const renamed = { ...structuredClone(input), label: "新名称" }
    expect(fingerprint(renamed)).toBe(before)
    renamed.driveDiscs[0].subStats![0].value += 2.4
    expect(fingerprint(renamed) === before).toBe(scope === "optimizer")
  })
})
