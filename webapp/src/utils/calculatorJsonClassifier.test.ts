import { describe, expect, it } from "vitest"
import { classifyCalculatorJson, wrongEntryGuidanceFor } from "./calculatorJsonClassifier"

describe("calculatorJsonClassifier", () => {
  it("recognizes all official Calculator JSON formats and rejects unknown or unsupported versions", () => {
    expect(classifyCalculatorJson("").kind).toBe("empty")
    expect(classifyCalculatorJson("{bad").kind).toBe("invalid-json")
    expect(classifyCalculatorJson(JSON.stringify({ format: "zzz-calculator-personal-backup", version: 1 })).kind).toBe("personal-backup")
    expect(classifyCalculatorJson(JSON.stringify({ format: "zzz-calculator-personal-backup", version: 99 })).kind).toBe("unsupported-version")
    expect(classifyCalculatorJson(JSON.stringify({ format: "zzz-calculator-recovery-copy", version: 1 })).kind).toBe("recovery-copy")
    expect(classifyCalculatorJson(JSON.stringify({ format: "zzz-calculator-unreadable-data", issues: [] })).kind).toBe("unreadable-data")
    expect(classifyCalculatorJson(JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1 })).kind).toBe("account-snapshot")
    expect(classifyCalculatorJson(JSON.stringify({ format: "zzz-calculator-drive-disc-export", version: 1 })).kind).toBe("drive-disc-export")
    expect(classifyCalculatorJson(JSON.stringify({ format: "other-tool-custom", version: 1 })).kind).toBe("unknown-format")
    expect(classifyCalculatorJson(JSON.stringify([{ 序号: 1, 名称: "啄木鸟电音" }])).kind).toBe("scanner-or-disc-raw")
    expect(classifyCalculatorJson(JSON.stringify({ drive_discs: [] })).kind).toBe("scanner-or-disc-raw")
    expect(classifyCalculatorJson(JSON.stringify({ data: [] })).kind).toBe("scanner-or-disc-raw")
    expect(classifyCalculatorJson(JSON.stringify({ export: [] })).kind).toBe("scanner-or-disc-raw")
  })

  it("returns actionable cross-page guidance when selecting a file in the wrong surface", () => {
    const personalInSnapshot = wrongEntryGuidanceFor(
      classifyCalculatorJson(JSON.stringify({ format: "zzz-calculator-personal-backup", version: 1 })),
      "account-snapshot",
    )
    expect(personalInSnapshot.blocked).toBe(true)
    expect(personalInSnapshot.targetRoute).toBe("/settings#personal-backup")

    const snapshotInPersonal = wrongEntryGuidanceFor(
      classifyCalculatorJson(JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1 })),
      "personal-backup",
    )
    expect(snapshotInPersonal.blocked).toBe(true)
    expect(snapshotInPersonal.targetRoute).toBe("/import#account-snapshot")

    const recoveryInPersonal = wrongEntryGuidanceFor(
      classifyCalculatorJson(JSON.stringify({ format: "zzz-calculator-recovery-copy", version: 1 })),
      "personal-backup",
    )
    expect(recoveryInPersonal.blocked).toBe(true)
    expect(recoveryInPersonal.targetRoute).toBeUndefined()

    const matching = wrongEntryGuidanceFor(
      classifyCalculatorJson(JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1 })),
      "account-snapshot",
    )
    expect(matching.blocked).toBe(false)
  })
})
