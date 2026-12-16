import { beforeEach, describe, expect, it } from "vitest"
import { readMergedAccountSyncSummary } from "./accountSyncSummary"

describe("readMergedAccountSyncSummary", () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it("merges Enka and account-snapshot histories without mutating Enka binding and separates teammateOnly agents", async () => {
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify({
      version: 1,
      currentOwnerId: "default",
      owners: [{ id: "default", label: "主账号" }],
      driveDiscs: [],
      driveDiscLoadouts: [],
      imports: [],
      enkaImportState: {
        version: 1,
        byOwner: {
          default: {
            binding: { uid: "1300000001" },
            history: {
              version: 1,
              backfillVersion: 1,
              byAgent: {
                ellen_joe: {
                  agentId: "ellen_joe",
                  agentName: "艾莲",
                  completeness: "full",
                  lastImportedAt: "2026-12-01T10:00:00.000Z",
                  snapshot: { agentLevel: 60, cinemaLevel: 0, driveDiscCount: 6, driveDiscSourceCount: 6 },
                },
              },
            },
          },
        },
      },
      accountSnapshotImportState: {
        version: 1,
        byOwner: {
          default: {
            history: {
              version: 1,
              byAgent: {
                ellen_joe: {
                  agentId: "ellen_joe",
                  agentName: "艾莲",
                  completeness: "full",
                  lastImportedAt: "2026-12-10T10:00:00.000Z",
                  snapshot: { agentLevel: 60, cinemaLevel: 2, driveDiscCount: 6, driveDiscSourceCount: 6 },
                },
                astra_yao: {
                  agentId: "astra_yao",
                  agentName: "耀嘉音",
                  teammateOnly: true,
                  completeness: "full",
                  lastImportedAt: "2026-12-10T10:00:00.000Z",
                  snapshot: { agentLevel: 60, cinemaLevel: 1, driveDiscCount: 6, driveDiscSourceCount: 6 },
                },
              },
            },
          },
        },
      },
    }))

    const summary = await readMergedAccountSyncSummary({
      ownerId: "default",
      displayAgents: [{ id: "ellen_joe", name: { zhCN: "艾莲" } }],
      knownAgents: [
        { id: "ellen_joe", name: { zhCN: "艾莲" } },
        { id: "astra_yao", name: { zhCN: "耀嘉音" } },
      ],
    })

    expect(summary.agents).toHaveLength(2)
    expect(summary.playableCount).toBe(1)
    expect(summary.teammateOnlyCount).toBe(1)
    expect(summary.agents[0]?.agentId).toBe("ellen_joe")
    expect(summary.agents[0]?.sourceType).toBe("account-snapshot")
    expect(summary.agents[0]?.snapshot.cinemaLevel).toBe(2)
    expect(summary.agents[1]?.agentId).toBe("astra_yao")
    expect(summary.agents[1]?.teammateOnly).toBe(true)
  })
})
