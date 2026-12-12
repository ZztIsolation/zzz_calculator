import { beforeEach, describe, expect, it, vi } from "vitest"

import { buildGameIdIndex } from "@core/game-id-mapping.js"
import {
  ACCOUNT_SNAPSHOT_FORMAT,
  ACCOUNT_SNAPSHOT_VERSION,
  accountSnapshotImportHistoryForOwner,
} from "@core/account-import/index.js"
import { pendingDriveDiscImportJournal } from "@core/drive-disc-import/transaction-plan.js"

const memory = vi.hoisted(() => ({
  store: null as any,
  buildSelection: null as any,
  legacySelection: null as any,
  failSelectionWriteOnce: false,
  storeSaveCall: 0,
  failStoreSaveAt: new Set<number>(),
}))

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

vi.mock("@runtime/local-store.js", () => ({
  loadUserDriveDiscStore: vi.fn(async () => clone(memory.store)),
  loadUserDriveDiscStoreFresh: vi.fn(async () => clone(memory.store)),
  saveUserDriveDiscStoreUnlocked: vi.fn(async (store: any) => {
    memory.storeSaveCall += 1
    if (memory.failStoreSaveAt.has(memory.storeSaveCall)) throw new Error("inventory write failed")
    memory.store = clone(store)
    return clone(store)
  }),
}))

vi.mock("@runtime/build-storage", () => ({
  readBuildSelectionDocument: vi.fn(() => clone(memory.buildSelection)),
  readLegacySelectionDocument: vi.fn(() => clone(memory.legacySelection)),
  writeSelectionDocuments: vi.fn((buildSelection: any, legacySelection: any) => {
    memory.buildSelection = clone(buildSelection)
    if (memory.failSelectionWriteOnce) {
      memory.failSelectionWriteOnce = false
      throw new Error("selection write failed")
    }
    memory.legacySelection = clone(legacySelection)
  }),
}))

import {
  applyAccountSnapshotImportPlan,
  computeSnapshotSha256,
  exportCurrentAccountSnapshot,
  planAccountSnapshotImport,
} from "@runtime/account-snapshot-import-transaction"
import {
  commitDriveDiscImportPlan,
  previewLastDriveDiscImportUndo,
  recoverPendingDriveDiscImport,
} from "@runtime/drive-disc-import-transaction"

const ownerId = "default"

const mockCatalog: any = {
  agents: [
    { id: "soldier_11", name: { zhCN: "11号" }, potentialVision: { maxLevel: 6 } },
    { id: "hoshimi_miyabi", name: { zhCN: "星见雅" } },
  ],
  displayAgents: [
    { id: "soldier_11", name: { zhCN: "11号" }, potentialVision: { maxLevel: 6 } },
    { id: "hoshimi_miyabi", name: { zhCN: "星见雅" } },
  ],
  wEngines: [
    { id: "hailfall_star_palace", name: { zhCN: "霰落星殿" }, modification: { minLevel: 1, maxLevel: 5 } },
    { id: "zzz_wiki_1107", name: { zhCN: "玲珑妆匣" }, modification: { minLevel: 1, maxLevel: 5 } },
  ],
  displayWEngines: [
    { id: "hailfall_star_palace", name: { zhCN: "霰落星殿" }, modification: { minLevel: 1, maxLevel: 5 } },
    { id: "zzz_wiki_1107", name: { zhCN: "玲珑妆匣" }, modification: { minLevel: 1, maxLevel: 5 } },
  ],
  teammateCombatBuffGroups: [
    { id: "yaojiayin", name: { zhCN: "耀嘉音" }, buffs: [] },
  ],
  displayTeammateCombatBuffGroups: [
    { id: "yaojiayin", name: { zhCN: "耀嘉音" }, buffs: [] },
  ],
  driveDiscSets: [
    { id: "zzz_wiki_2121", name: { zhCN: "荆棘玫瑰" } },
    { id: "zzz_wiki_1001", name: { zhCN: "静听嘉音" } },
  ],
  displayDriveDiscSets: [
    { id: "zzz_wiki_2121", name: { zhCN: "荆棘玫瑰" } },
    { id: "zzz_wiki_1001", name: { zhCN: "静听嘉音" } },
  ],
  statRules: {
    driveDisc: { sRankSubStatBaseStep: { critRate: 2.4, critDmg: 4.8 } },
  },
}
mockCatalog.gameIdIndex = buildGameIdIndex({
  agents: { "1041": { id: "soldier_11", name: "11号" }, "1091": { id: "hoshimi_miyabi", name: "星见雅" } },
  wEngines: {
    "14109": { id: "hailfall_star_palace", name: "霰落星殿" },
    "14131": { id: "zzz_wiki_1107", name: "玲珑妆匣" },
  },
  driveDiscSuits: {
    "34200": { id: "zzz_wiki_2121", name: "荆棘玫瑰" },
    "32800": { id: "zzz_wiki_1001", name: "静听嘉音" },
  },
}, mockCatalog)

const sampleSnapshot = {
  format: ACCOUNT_SNAPSHOT_FORMAT,
  version: ACCOUNT_SNAPSHOT_VERSION,
  source: { name: "test-capture", kind: "packet-capture" },
  skillLevelMode: "base",
  driveDiscs: [
    {
      id: "disc-1",
      uid: "u-1001",
      equipmentId: 34241,
      level: 15,
      locked: true,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [{ propertyId: 20103, value: 7.2, rolls: 3 }],
    },
  ],
  agents: [
    {
      agentId: 1041,
      level: 60,
      mindscape: 3,
      coreSkill: "F",
      potential: 4,
      skills: { basic: 11, special: 12 },
      equipped: {
        wEngine: { wEngineId: 14109, level: 60, modification: 5, phase: 2 },
        driveDiscRefs: { "1": "disc-1" },
      },
    },
  ],
}

function resetState() {
  memory.storeSaveCall = 0
  memory.failStoreSaveAt.clear()
  memory.failSelectionWriteOnce = false
  memory.store = {
    version: 1,
    currentOwnerId: ownerId,
    owners: [{ id: ownerId, label: "默认账号" }],
    imports: [],
    driveDiscs: [],
    driveDiscLoadouts: [],
  }
  memory.buildSelection = {
    version: 2,
    currentOwnerId: ownerId,
    byOwner: {
      [ownerId]: {
        currentAgentId: "soldier_11",
        byAgent: {
          soldier_11: {
            agentLevel: 50,
            cinemaLevel: 0,
            coreSkillLevel: "C",
            potentialLevel: 1,
            combat: { activeBuffIds: ["custom:keep"] },
          },
        },
      },
    },
  }
  memory.legacySelection = clone(memory.buildSelection)
}

beforeEach(() => {
  localStorage.clear()
  resetState()
})

describe("account-snapshot-import-transaction", () => {
  it("commits snapshot import, survives agent navigation, and supports full transactional undo", async () => {
    const beforeStore = clone(memory.store)
    const beforeBuild = clone(memory.buildSelection)

    const plan = await planAccountSnapshotImport({
      input: sampleSnapshot,
      catalog: mockCatalog,
      now: new Date("2026-12-06T12:00:00.000Z"),
    })
    expect(plan.hasChanges).toBe(true)
    expect(plan.preview.agents[0].potentialLevel).toBe(4)

    const committed = await applyAccountSnapshotImportPlan(plan)
    expect(committed.isNoop).toBe(false)
    expect(memory.store.driveDiscs).toHaveLength(1)
    expect(memory.buildSelection.byOwner.default.byAgent.soldier_11).toMatchObject({
      agentLevel: 60,
      cinemaLevel: 3,
      coreSkillLevel: "F",
      potentialLevel: 4,
      wEngineId: "hailfall_star_palace",
      wEngineModificationLevel: 2,
      combat: { activeBuffIds: ["custom:keep"] },
    })

    // Switching currently viewed agent must not block undo
    memory.buildSelection.byOwner.default.currentAgentId = "hoshimi_miyabi"
    const undoPlan = await previewLastDriveDiscImportUndo(ownerId)
    await commitDriveDiscImportPlan(undoPlan)

    expect(memory.store.driveDiscs).toEqual(beforeStore.driveDiscs)
    expect(memory.store.driveDiscLoadouts).toEqual(beforeStore.driveDiscLoadouts)
    expect(memory.buildSelection.byOwner.default.byAgent.soldier_11)
      .toEqual(beforeBuild.byOwner.default.byAgent.soldier_11)
  })

  it("blocks undo when imported drive discs or configs were modified afterwards", async () => {
    const plan = await planAccountSnapshotImport({ input: sampleSnapshot, catalog: mockCatalog })
    await applyAccountSnapshotImportPlan(plan)

    // Mutate an imported agent config afterwards
    memory.buildSelection.byOwner.default.byAgent.soldier_11.potentialLevel = 6
    await expect(previewLastDriveDiscImportUndo(ownerId)).rejects.toThrow(/已变化/)
  })

  it("rolls back both storage layers when selection write fails mid-commit", async () => {
    const beforeStore = clone(memory.store)
    const beforeBuild = clone(memory.buildSelection)
    const beforeLegacy = clone(memory.legacySelection)

    const plan = await planAccountSnapshotImport({ input: sampleSnapshot, catalog: mockCatalog })
    memory.failSelectionWriteOnce = true

    await expect(applyAccountSnapshotImportPlan(plan)).rejects.toThrow(/selection write failed/)
    expect(memory.store.driveDiscs).toEqual(beforeStore.driveDiscs)
    expect(memory.buildSelection).toEqual(beforeBuild)
    expect(memory.legacySelection).toEqual(beforeLegacy)
    expect(pendingDriveDiscImportJournal(memory.store, ownerId)).toBeNull()
  })

  it("recovers interrupted pending snapshot import after reload", async () => {
    const plan = await planAccountSnapshotImport({ input: sampleSnapshot, catalog: mockCatalog })
    // Simulate crash right after writing preparedStore + selection, before final journal commit
    memory.store = clone(plan.preparedStore)
    memory.buildSelection = clone(plan.nextBuildSelection)
    memory.legacySelection = clone(plan.nextLegacySelection)
    expect(pendingDriveDiscImportJournal(memory.store, ownerId)).not.toBeNull()

    const recovered = await recoverPendingDriveDiscImport(ownerId)
    expect(recovered).toBe("committed")
    expect(pendingDriveDiscImportJournal(memory.store, ownerId)).toBeNull()
    expect(memory.store.driveDiscImportState.byOwner[ownerId].undoJournal.status).toBe("committed")
  })

  it("rejects snapshot import while personalDataRestore transaction is pending", async () => {
    memory.store.personalDataRestore = { id: "restore-1", status: "prepared" }
    await expect(planAccountSnapshotImport({ input: sampleSnapshot, catalog: mockCatalog }))
      .rejects.toThrow(/未完成的个人数据恢复事务/)
  })

  it("warns and invalidates overlapping Enka undo journal without touching Enka UID binding", async () => {
    memory.store.enkaImportState = {
      version: 1,
      byOwner: {
        [ownerId]: {
          binding: { uid: "1302309616", boundAt: "2026-12-06T00:00:00.000Z" },
          undoJournal: {
            id: "enka-tx-1",
            status: "committed",
            affectedDriveDiscIds: [],
            affectedLoadoutIds: [],
            affectedAgentIds: ["soldier_11"],
          },
        },
      },
    }

    const plan = await planAccountSnapshotImport({ input: sampleSnapshot, catalog: mockCatalog })
    expect(plan.preview.warnings.some((w: string) => w.includes("展柜撤销记录将失效"))).toBe(true)
    await applyAccountSnapshotImportPlan(plan)

    expect(memory.store.enkaImportState.byOwner[ownerId].binding.uid).toBe("1302309616")
    expect(memory.store.enkaImportState.byOwner[ownerId].undoJournal.status).toBe("invalidated")
  })

  it("exports current account as numeric-ID snapshot and re-imports cleanly", async () => {
    const plan = await planAccountSnapshotImport({ input: sampleSnapshot, catalog: mockCatalog })
    await applyAccountSnapshotImportPlan(plan)

    const exported = await exportCurrentAccountSnapshot({ catalog: mockCatalog })
    expect(exported.payload.format).toBe(ACCOUNT_SNAPSHOT_FORMAT)
    expect(exported.payload.driveDiscs).toHaveLength(1)
    expect(exported.payload.driveDiscs[0].equipmentId).toBe(34241)
    expect(exported.payload.agents[0].agentId).toBe(1041)
    expect(exported.payload.agents[0].potential).toBe(4)

    resetState()
    const reimportPlan = await planAccountSnapshotImport({ input: exported.payload, catalog: mockCatalog })
    await applyAccountSnapshotImportPlan(reimportPlan)
    expect(memory.buildSelection.byOwner.default.byAgent.soldier_11.potentialLevel).toBe(4)
    expect(memory.buildSelection.byOwner.default.byAgent.soldier_11.cinemaLevel).toBe(3)
  })

  it("enforces idempotent capture receipts across duplicate submits and page reloads without re-writing storage", async () => {
    const sha256 = await computeSnapshotSha256(sampleSnapshot)
    const captureReceipt = {
      captureTaskId: "cap-task-01",
      snapshotSeq: 1,
      snapshotSha256: sha256,
    }
    const timestampedSnapshot = {
      ...sampleSnapshot,
      exportedAt: "2026-12-09T12:00:00.000Z",
    }

    const plan = await planAccountSnapshotImport({
      input: timestampedSnapshot,
      catalog: mockCatalog,
      requireCurrentOwner: true,
      captureReceipt,
      now: new Date("2026-12-09T12:00:05.000Z"),
    })
    const firstCommit = await applyAccountSnapshotImportPlan(plan)
    expect(firstCommit.isNoop).toBe(false)
    expect(firstCommit.idempotent).toBe(false)
    expect(firstCommit.receipt).toMatchObject({
      captureTaskId: "cap-task-01",
      snapshotSeq: 1,
      snapshotSha256: sha256,
    })

    const saveCountAfterFirst = memory.storeSaveCall

    // Duplicate click / reconnect re-submitting the exact same frozen plan
    const duplicateCommit = await applyAccountSnapshotImportPlan(plan)
    expect(duplicateCommit.isNoop).toBe(true)
    expect(duplicateCommit.idempotent).toBe(true)
    expect(memory.storeSaveCall).toBe(saveCountAfterFirst)

    // Simulated reload: re-plan + apply with the same taskId + seq + sha256
    const reloadedPlan = await planAccountSnapshotImport({
      input: timestampedSnapshot,
      catalog: mockCatalog,
      requireCurrentOwner: true,
      captureReceipt,
    })
    expect(reloadedPlan.idempotentReplay).toBe(true)
    const reloadedCommit = await applyAccountSnapshotImportPlan(reloadedPlan)
    expect(reloadedCommit.isNoop).toBe(true)
    expect(reloadedCommit.idempotent).toBe(true)
    expect(memory.storeSaveCall).toBe(saveCountAfterFirst)

    // Transactional undo still works cleanly after a capture-receipt commit
    const undoPlan = await previewLastDriveDiscImportUndo(ownerId)
    await commitDriveDiscImportPlan(undoPlan)
    expect(memory.store.driveDiscs).toHaveLength(0)
  })

  it("rejects capture receipt digest mismatch for the same captureTaskId and snapshotSeq", async () => {
    const firstReceipt = {
      captureTaskId: "cap-task-02",
      snapshotSeq: 3,
      snapshotSha256: "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
    }
    const plan = await planAccountSnapshotImport({
      input: sampleSnapshot,
      catalog: mockCatalog,
      captureReceipt: firstReceipt,
    })
    await applyAccountSnapshotImportPlan(plan)

    const tamperedReceipt = {
      captureTaskId: "cap-task-02",
      snapshotSeq: 3,
      snapshotSha256: "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb",
    }

    await expect(planAccountSnapshotImport({
      input: sampleSnapshot,
      catalog: mockCatalog,
      captureReceipt: tamperedReceipt,
    })).rejects.toMatchObject({ code: "CAPTURE_RECEIPT_DIGEST_MISMATCH" })

    await expect(applyAccountSnapshotImportPlan(plan, {
      captureReceipt: tamperedReceipt,
    })).rejects.toMatchObject({ code: "CAPTURE_RECEIPT_DIGEST_MISMATCH" })
  })

  it("validates owner existence and currentOwnerId inside the lock when requireCurrentOwner is true", async () => {
    memory.store.owners.push({ id: "alt", label: "小号" })

    const plan = await planAccountSnapshotImport({
      input: sampleSnapshot,
      catalog: mockCatalog,
      ownerId: "default",
      requireCurrentOwner: true,
    })

    // User switches current account before commit completes
    memory.store.currentOwnerId = "alt"
    await expect(applyAccountSnapshotImportPlan(plan)).rejects.toMatchObject({
      code: "CURRENT_OWNER_MISMATCH",
    })
    expect(memory.store.driveDiscs).toHaveLength(0)

    // Target account is deleted before commit completes
    memory.store.owners = [{ id: "alt", label: "小号" }]
    await expect(applyAccountSnapshotImportPlan(plan)).rejects.toMatchObject({
      code: "TARGET_OWNER_MISSING",
    })
    expect(memory.store.driveDiscs).toHaveLength(0)
  })

  it("commits and atomically rolls back teammate-only history and loadouts on undo", async () => {
    const teammateSnapshot = {
      format: ACCOUNT_SNAPSHOT_FORMAT,
      version: ACCOUNT_SNAPSHOT_VERSION,
      exportedAt: "2026-12-06T15:00:00.000Z",
      source: { name: "zzz-packet-capture", version: "1.0.2", kind: "packet-capture" },
      driveDiscs: [1, 2, 3, 4].map(slot => ({
        id: `y-${slot}`,
        uid: `7700${slot}`,
        equipmentId: 32840 + slot,
        level: 15,
        mainStat: { propertyId: 11103, value: 2200 },
        subStats: [{ propertyId: 20103, value: 4.8 }],
      })),
      agents: [
        {
          agentId: 1311,
          level: 60,
          mindscape: 2,
          coreSkill: "F",
          skills: { special: 12 },
          equipped: {
            wEngine: { wEngineId: 14131, level: 60, phase: 2 },
            driveDiscRefs: { "1": "y-1", "2": "y-2", "3": "y-3", "4": "y-4" },
          },
        },
      ],
    }

    const plan = await planAccountSnapshotImport({
      input: teammateSnapshot,
      catalog: mockCatalog,
      ownerId,
    })
    await applyAccountSnapshotImportPlan(plan)

    expect(accountSnapshotImportHistoryForOwner(memory.store, ownerId).byAgent.yaojiayin?.snapshot.cinemaLevel).toBe(2)
    expect(memory.store.driveDiscLoadouts.some((l: any) => l.agentId === "yaojiayin")).toBe(true)
    expect(memory.buildSelection.byOwner[ownerId].byAgent.yaojiayin).toBeUndefined()

    const exported = await exportCurrentAccountSnapshot({ catalog: mockCatalog })
    const exportedYao = exported.payload.agents.find((agent: any) => agent.agentId === 1311)
    expect(exportedYao).toMatchObject({
      agentId: 1311,
      level: 60,
      mindscape: 2,
      coreSkill: "F",
      skills: { special: 12 },
      equipped: {
        wEngine: { wEngineId: 14131, level: 60, phase: 2 },
      },
    })
    expect(Object.keys(exportedYao.equipped.driveDiscRefs)).toHaveLength(4)

    const undoPlan = await previewLastDriveDiscImportUndo(ownerId)
    await commitDriveDiscImportPlan(undoPlan)

    expect(accountSnapshotImportHistoryForOwner(memory.store, ownerId).byAgent.yaojiayin).toBeUndefined()
    expect(memory.store.driveDiscLoadouts).toHaveLength(0)
    expect(memory.store.driveDiscs).toHaveLength(0)
  })
})
