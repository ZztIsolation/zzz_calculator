import { beforeEach, describe, expect, it, vi } from "vitest"

import {
  buildDriveDiscImportTransactionPlan,
  pendingDriveDiscImportJournal,
} from "@core/drive-disc-import/transaction-plan.js"

const memory = vi.hoisted(() => ({
  store: null as any,
  buildSelection: null as any,
  legacySelection: null as any,
  failSelectionWriteOnce: false,
  storeSaveCall: 0,
  failStoreSaveAt: new Set<number>(),
  savedStores: [] as any[],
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
    memory.savedStores.push(clone(store))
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
      throw new Error("legacy write failed")
    }
    memory.legacySelection = clone(legacySelection)
  }),
}))

import {
  ensureCustomPanelInvalidationEpoch,
  readCustomAgentRecord,
  readCustomPanelEffectiveEpoch,
  readCustomPanelSessionDraft,
  saveCustomAgentRecordLocked,
  writeCustomPanelSessionDraft,
} from "@runtime/custom-panel-storage"
import {
  commitDriveDiscImportPlan,
  freezeDriveDiscInventoryImportPlan,
  freezeAccountSnapshotImportPlan,
  recoverPendingDriveDiscImport,
  previewLastDriveDiscImportUndo,
} from "@runtime/drive-disc-import-transaction"

const ownerId = "default"

function baseStore() {
  return {
    version: 1,
    currentOwnerId: ownerId,
    owners: [{ id: ownerId, label: "Default" }],
    imports: [],
    driveDiscs: [{ id: "disc-old", ownerId, level: 12 }],
    driveDiscLoadouts: [{
      id: "loadout-old",
      ownerId,
      driveDiscIdsBySlot: { 1: "disc-old" },
    }],
    enkaImportState: {
      version: 1,
      byOwner: {
        [ownerId]: { undoJournal: { id: "enka-old", status: "committed" } },
      },
    },
  }
}

function selection() {
  return {
    version: 2,
    currentOwnerId: ownerId,
    byOwner: {
      [ownerId]: {
        currentAgentId: "agent-a",
        byAgent: {
          "agent-a": {
            manualDriveDiscIdsBySlot: { 1: "disc-old" },
            selectedLoadoutId: "loadout-old",
            combat: { activeBuffIds: ["keep"] },
          },
        },
      },
    },
  }
}

function createPlan(transactionId = "tx-runtime") {
  const nextStore = baseStore()
  nextStore.driveDiscs = [{ id: "disc-canonical", ownerId, level: 15 }]
  nextStore.driveDiscLoadouts = [{
    id: "loadout-canonical",
    ownerId,
    driveDiscIdsBySlot: { 1: "disc-canonical" },
  }]
  nextStore.enkaImportState.byOwner[ownerId].undoJournal = {
    id: "enka-old",
    status: "invalidated",
    invalidatedBy: "scanner",
  }
  return buildDriveDiscImportTransactionPlan({
    kind: "scanner",
    ownerId,
    transactionId,
    store: clone(memory.store),
    nextStore,
    buildSelection: clone(memory.buildSelection),
    legacySelection: clone(memory.legacySelection),
    driveDiscIdRemap: { "disc-old": "disc-canonical" },
    loadoutIdRemap: { "loadout-old": "loadout-canonical" },
    now: new Date("2026-08-18T00:00:00.000Z"),
  })
}

beforeEach(() => {
  memory.store = baseStore()
  memory.buildSelection = selection()
  memory.legacySelection = selection()
  memory.failSelectionWriteOnce = false
  memory.storeSaveCall = 0
  memory.failStoreSaveAt.clear()
  memory.savedStores = []
})

describe("drive disc import runtime transaction", () => {
  async function importForUndo() {
    const next = clone(memory.store)
    next.driveDiscs[0].level = 15
    next.driveDiscs.push({ id: "added", ownerId, level: 15 })
    const plan = await freezeDriveDiscInventoryImportPlan({ currentStore: clone(memory.store), nextStore: next, ownerId,
      normalized: { importRecord: { type: "zzz-calculator-drive-disc-export" } } })
    await commitDriveDiscImportPlan(plan)
  }

  it.each(["inventory", "snapshot"])("isolates preview and prepared undo metadata for %s", async kind => {
    const next = clone(memory.store)
    next.driveDiscs[0].level = 15
    const input = {
      currentStore: clone(memory.store), nextStore: next, ownerId,
      currentBuildSelection: memory.buildSelection, nextBuildSelection: memory.buildSelection,
      currentLegacySelection: memory.legacySelection, nextLegacySelection: memory.legacySelection,
      preview: { warnings: ["original"] },
    }
    const freeze = kind === "inventory" ? freezeDriveDiscInventoryImportPlan : freezeAccountSnapshotImportPlan
    const plan = await freeze(input, { transactionId: "fixed" })
    const pending = plan.preparedStore.driveDiscImportState.byOwner[ownerId].pendingJournal
    expect(pending.metadata.undoContext).toBeTruthy()
    expect(pending).toEqual(plan.journal)
    expect(pending.metadata.undoContext).not.toBe(plan.journal.metadata.undoContext)
    plan.preview.warnings.push("preview only")
    expect(input.preview.warnings).toEqual(["original"])
  })

  it("undoes only the latest successful import and preserves unrelated new discs", async () => {
    await importForUndo()
    memory.store.driveDiscs.push({ id: "unrelated-new", ownerId, level: 1 })
    await commitDriveDiscImportPlan(await previewLastDriveDiscImportUndo(ownerId))
    expect(memory.store.driveDiscs.map((disc: any) => disc.id)).toEqual(["disc-old", "unrelated-new"])
    expect(memory.store.driveDiscs[0].level).toBe(12)
    expect(memory.store.driveDiscImportState.byOwner[ownerId].undoJournal).toBeUndefined()
  })

  it("blocks undo after an imported disc changes", async () => {
    await importForUndo()
    memory.store.driveDiscs[0].level = 14
    await expect(previewLastDriveDiscImportUndo(ownerId)).rejects.toThrow("已变化")
    expect(memory.store.driveDiscs[0].level).toBe(14)
  })

  it("blocks undo when a new configuration references an imported disc", async () => {
    await importForUndo()
    memory.buildSelection.byOwner.default.byAgent["new-agent"] = { manualDriveDiscIdsBySlot: { 2: "added" } }
    await expect(previewLastDriveDiscImportUndo(ownerId)).rejects.toThrow("已变化")
  })

  it("restores undo availability after an interrupted import completed both writes", async () => {
    const next = clone(memory.store)
    next.driveDiscs[0].level = 15
    const plan = await freezeDriveDiscInventoryImportPlan({ currentStore: clone(memory.store), nextStore: next, ownerId })
    memory.store = clone(plan.preparedStore)
    memory.buildSelection = clone(plan.nextBuildSelection)
    memory.legacySelection = clone(plan.nextLegacySelection)
    expect(await recoverPendingDriveDiscImport(ownerId)).toBe("committed")
    await expect(previewLastDriveDiscImportUndo(ownerId)).resolves.toMatchObject({ kind: "drive-disc-undo" })
  })

  it("keeps undo available after switching the current agent", async () => {
    await importForUndo()
    memory.buildSelection.byOwner[ownerId].currentAgentId = "agent-b"
    memory.legacySelection.byOwner[ownerId].currentAgentId = "agent-b"

    await expect(previewLastDriveDiscImportUndo(ownerId)).resolves.toMatchObject({ kind: "drive-disc-undo" })
  })

  it("stores a compact undo journal with a fingerprint instead of the full after image", async () => {
    await importForUndo()
    const journal = memory.store.driveDiscImportState.byOwner[ownerId].undoJournal

    expect(journal.status).toBe("committed")
    expect(journal.afterFingerprint).toBeTruthy()
    expect(journal.after).toBeUndefined()
    expect(journal.before.inventory.driveDiscs.entries.length).toBeGreaterThan(0)
    await expect(previewLastDriveDiscImportUndo(ownerId)).resolves.toMatchObject({ kind: "drive-disc-undo" })
  })

  it("keeps only the latest successful import undoable", async () => {
    await importForUndo()
    const next = clone(memory.store)
    next.driveDiscs.push({ id: "added-2", ownerId, level: 10 })
    await commitDriveDiscImportPlan(await freezeDriveDiscInventoryImportPlan({
      currentStore: clone(memory.store), nextStore: next, ownerId,
    }))

    await commitDriveDiscImportPlan(await previewLastDriveDiscImportUndo(ownerId))
    expect(memory.store.driveDiscs.map((disc: any) => disc.id)).toEqual(["disc-old", "added"])
  })

  it("rejects undo for another account and while a personal restore is pending", async () => {
    await importForUndo()
    await expect(previewLastDriveDiscImportUndo("alt")).rejects.toThrow("目标账号已切换")
    memory.store.personalDataRestore = { version: 1, id: "pending-restore" }
    await expect(previewLastDriveDiscImportUndo(ownerId)).rejects.toThrow("未完成的个人数据恢复事务")
  })

  it("generates an undo transaction id when crypto.randomUUID is unavailable", async () => {
    await importForUndo()
    vi.stubGlobal("crypto", {})
    try {
      const plan = await previewLastDriveDiscImportUndo(ownerId)
      expect(plan.transactionId).toMatch(/^drive-disc-undo-/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("checks for a pending journal before acquiring the startup recovery lock", async () => {
    const request = vi.fn()
    const original = Object.getOwnPropertyDescriptor(navigator, "locks")
    Object.defineProperty(navigator, "locks", {
      configurable: true,
      value: { request },
    })
    try {
      await expect(recoverPendingDriveDiscImport(ownerId)).resolves.toBe("none")
      expect(request).not.toHaveBeenCalled()
    } finally {
      if (original) Object.defineProperty(navigator, "locks", original)
      else Reflect.deleteProperty(navigator, "locks")
    }
  })

  it("writes a prepared journal before configs and clears it only after both configs", async () => {
    const plan = createPlan()
    await commitDriveDiscImportPlan(plan)

    expect(memory.savedStores).toHaveLength(2)
    expect(pendingDriveDiscImportJournal(memory.savedStores[0], ownerId)?.id).toBe(plan.transactionId)
    expect(pendingDriveDiscImportJournal(memory.savedStores[1], ownerId)).toBeNull()
    expect(memory.buildSelection.byOwner[ownerId].byAgent["agent-a"].manualDriveDiscIdsBySlot[1]).toBe("disc-canonical")
    expect(memory.legacySelection.byOwner[ownerId].byAgent["agent-a"].selectedLoadoutId).toBe("loadout-canonical")
    expect(memory.store.enkaImportState.byOwner[ownerId].undoJournal.status).toBe("invalidated")
  })

  it("rolls back inventory, both configs, and the invalidated Enka undo state", async () => {
    const plan = createPlan()
    memory.failSelectionWriteOnce = true
    await expect(commitDriveDiscImportPlan(plan)).rejects.toThrow("legacy write failed")

    expect(memory.store.driveDiscs[0].id).toBe("disc-old")
    expect(memory.store.enkaImportState.byOwner[ownerId].undoJournal.status).toBe("committed")
    expect(pendingDriveDiscImportJournal(memory.store, ownerId)).toBeNull()
    expect(memory.buildSelection).toEqual(selection())
    expect(memory.legacySelection).toEqual(selection())
  })

  it("rolls back after the final inventory commit fails", async () => {
    const plan = createPlan()
    memory.failStoreSaveAt.add(2)
    await expect(commitDriveDiscImportPlan(plan)).rejects.toThrow("inventory write failed")

    expect(memory.store.driveDiscs[0].id).toBe("disc-old")
    expect(memory.store.enkaImportState.byOwner[ownerId].undoJournal.status).toBe("committed")
    expect(memory.buildSelection).toEqual(selection())
    expect(memory.legacySelection).toEqual(selection())
  })

  it("finishes recovery when inventory and both configs already match the after-image", async () => {
    const plan = createPlan("tx-recover-commit")
    memory.store = clone(plan.preparedStore)
    memory.buildSelection = clone(plan.nextBuildSelection)
    memory.legacySelection = clone(plan.nextLegacySelection)

    await expect(recoverPendingDriveDiscImport(ownerId)).resolves.toBe("committed")
    expect(memory.store.driveDiscs[0].id).toBe("disc-canonical")
    expect(pendingDriveDiscImportJournal(memory.store, ownerId)).toBeNull()
  })

  it("rolls recovery back when only one config reached the after-image", async () => {
    const plan = createPlan("tx-recover-rollback")
    memory.store = clone(plan.preparedStore)
    memory.buildSelection = clone(plan.nextBuildSelection)

    await expect(recoverPendingDriveDiscImport(ownerId)).resolves.toBe("rolled-back")
    expect(memory.store.driveDiscs[0].id).toBe("disc-old")
    expect(memory.store.enkaImportState.byOwner[ownerId].undoJournal.status).toBe("committed")
    expect(memory.buildSelection).toEqual(selection())
    expect(memory.legacySelection).toEqual(selection())
  })

  it("rejects a frozen plan after any of the three stores changes", async () => {
    const plan = createPlan()
    memory.legacySelection.byOwner[ownerId].byAgent["agent-a"].combat.activeBuffIds.push("changed")
    await expect(commitDriveDiscImportPlan(plan)).rejects.toThrow("请重新生成预览")
    expect(memory.savedStores).toHaveLength(0)
  })

  it("does not treat a scanner incoming ID alias as a stored ID migration", async () => {
    memory.store.driveDiscs = [{ id: "disc-canonical", ownerId, level: 15 }]
    memory.store.driveDiscLoadouts = []
    memory.buildSelection.byOwner[ownerId].byAgent["agent-a"].manualDriveDiscIdsBySlot = { 1: "scanner-incoming" }
    memory.legacySelection = clone(memory.buildSelection)
    const nextStore = clone(memory.store)
    nextStore.driveDiscs[0].provenance = { version: 1, scanner: { batchId: "batch" } }
    const frozen = await freezeDriveDiscInventoryImportPlan({
      currentStore: clone(memory.store),
      nextStore,
      ownerId,
      normalized: { importRecord: { id: "import-1", type: "scanner", sourcePath: "scan" } },
      reconciliation: {
        resolvedIds: { "scanner-incoming": "disc-canonical" },
        conflicts: [],
      },
      summary: {},
      preview: {},
      hasUnresolvedConflicts: false,
    }, { transactionId: "tx-no-false-remap" })

    expect(frozen.nextBuildSelection.byOwner[ownerId].byAgent["agent-a"].manualDriveDiscIdsBySlot[1]).toBe("scanner-incoming")
  })

  it("uses resolved IDs only when an existing canonical record is truly replaced", async () => {
    const nextStore = clone(memory.store)
    nextStore.driveDiscs = [{ id: "disc-canonical", ownerId, level: 15 }]
    nextStore.driveDiscLoadouts = []
    const frozen = await freezeDriveDiscInventoryImportPlan({
      currentStore: clone(memory.store),
      nextStore,
      ownerId,
      normalized: { importRecord: { id: "import-2", type: "scanner", sourcePath: "scan" } },
      reconciliation: {
        resolvedIds: { "disc-old": "disc-canonical" },
        conflicts: [],
      },
      driveDiscIdRemap: {},
      deletedDriveDiscIds: ["disc-old"],
      summary: {},
      preview: {},
      hasUnresolvedConflicts: false,
    }, { transactionId: "tx-actual-remap" })

    const config = frozen.nextBuildSelection.byOwner[ownerId].byAgent["agent-a"]
    expect(config.manualDriveDiscIdsBySlot[1]).toBe("disc-canonical")
    expect(config.selectedLoadoutId).toBe("")
  })

  it("cleans up deleted owner's custom panel, session draft, and invalidation epoch during account-delete crash recovery", async () => {
    localStorage.clear()
    sessionStorage.clear()
    const delOwner = "acc-del-recover"
    memory.store = {
      ...baseStore(),
      currentOwnerId: delOwner,
      owners: [{ id: ownerId, label: "Default" }, { id: delOwner, label: "Delete Me" }],
      driveDiscs: [],
      driveDiscLoadouts: [],
    }
    memory.buildSelection = { version: 2, currentOwnerId: delOwner, byOwner: { [ownerId]: { byAgent: {} }, [delOwner]: { byAgent: {} } } }
    memory.legacySelection = clone(memory.buildSelection)

    const epochBefore = ensureCustomPanelInvalidationEpoch(delOwner)
    await saveCustomAgentRecordLocked(delOwner, "ellen_joe", {
      panel: { hp: 10000, atk: 3700 },
      fourPieceSetId: "",
      twoPieceSetId: "",
      mainStats: { "4": "", "5": "", "6": "" },
      fourPieceRuntimeInputs: {},
      lastAnomalySourceSnapshot: null,
    })
    writeCustomPanelSessionDraft(delOwner, "ellen_joe", {
      record: {
        panel: { hp: 10000, atk: 3800 },
        fourPieceSetId: "",
        twoPieceSetId: "",
        mainStats: { "4": "", "5": "", "6": "" },
        fourPieceRuntimeInputs: {},
        lastAnomalySourceSnapshot: null,
      },
      baselineFingerprint: "",
      revision: 1,
      invalidationEpoch: epochBefore,
    })

    const nextStore = {
      ...baseStore(),
      currentOwnerId: ownerId,
      owners: [{ id: ownerId, label: "Default" }],
      driveDiscs: [],
      driveDiscLoadouts: [],
    }
    const nextBuild = { version: 2, currentOwnerId: ownerId, byOwner: { [ownerId]: { byAgent: {} } } }
    const plan = buildDriveDiscImportTransactionPlan({
      kind: "account-delete",
      ownerId: delOwner,
      transactionId: "tx-del-recover",
      store: clone(memory.store),
      nextStore,
      buildSelection: clone(memory.buildSelection),
      legacySelection: clone(memory.legacySelection),
      nextBuildSelection: nextBuild,
      nextLegacySelection: clone(nextBuild),
    })

    // Simulate crash right after writing prepared store & selection documents, before commit finish
    memory.store = clone(plan.preparedStore)
    memory.buildSelection = clone(plan.nextBuildSelection)
    memory.legacySelection = clone(plan.nextLegacySelection)

    const recovered = await recoverPendingDriveDiscImport(delOwner)
    expect(recovered).toBe("committed")
    expect(readCustomAgentRecord(delOwner, "ellen_joe")).toBeNull()
    expect(readCustomPanelSessionDraft(delOwner, "ellen_joe")).toBeNull()
    expect(readCustomPanelEffectiveEpoch(delOwner)).not.toBe(epochBefore)
  })
})
