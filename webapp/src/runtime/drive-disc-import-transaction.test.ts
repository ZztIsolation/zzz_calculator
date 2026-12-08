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
  commitDriveDiscImportPlan,
  freezeDriveDiscInventoryImportPlan,
  getDriveCaptureReceipt,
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
  const sourcePath = "drive-capture:task-a"

  async function capturePlan(importId: string, owner = ownerId, digest = "digest-a") {
    const next = clone(memory.store)
    const record = { id: importId, ownerId: owner, type: "zzz-calculator-drive-disc-export",
      sourcePath, captureDigest: digest, sourceExportedAt: "2026-11-23T08:00:00Z", summary: { added: 1 } }
    next.imports.push(record)
    next.driveDiscs.push({ id: "captured", ownerId: owner, level: 15 })
    return freezeDriveDiscInventoryImportPlan({ ownerId: owner, currentStore: memory.store, nextStore: next,
      normalized: { importRecord: record }, summary: record.summary }, { requireCurrentOwner: true })
  }

  it("returns the persisted receipt for independently frozen confirmations, including after undo", async () => {
    const first = await capturePlan("record-a")
    const second = await capturePlan("record-b")
    await commitDriveDiscImportPlan(first)
    const count = memory.storeSaveCall
    await expect(commitDriveDiscImportPlan(second)).resolves.toMatchObject({
      duplicate: true, receipt: { status: "committed", importRecordId: "record-a", summary: { added: 1 } },
    })
    expect(memory.storeSaveCall).toBe(count)
    expect(memory.store.imports.map((record: any) => record.id)).toEqual(["record-a"])
    await expect(commitDriveDiscImportPlan(await capturePlan("changed", ownerId, "different"))).rejects.toThrow("摘要")
    const undo = await previewLastDriveDiscImportUndo(ownerId)
    await commitDriveDiscImportPlan(undo)
    expect(memory.store.imports).toEqual([])
    await expect(commitDriveDiscImportPlan(await capturePlan("retry"))).resolves.toMatchObject({
      duplicate: true, receipt: { status: "undone", importRecordId: "record-a" },
    })
    expect(memory.store.driveDiscs).toEqual(baseStore().driveDiscs)
  })

  it("commits only once when two confirmations queue on the same browser lock", async () => {
    const left = await capturePlan("left")
    const right = await capturePlan("right")
    const previous = Object.getOwnPropertyDescriptor(navigator, "locks")
    let queue = Promise.resolve()
    const request = vi.fn((_key: string, _options: any, callback: () => Promise<any>) => {
      const operation = queue.then(callback)
      queue = operation.then(() => undefined, () => undefined)
      return operation
    })
    Object.defineProperty(navigator, "locks", { configurable: true, value: { request } })
    try {
      const results = await Promise.all([commitDriveDiscImportPlan(left), commitDriveDiscImportPlan(right)])
      expect(results.filter(result => result.duplicate)).toHaveLength(1)
      expect(memory.store.imports).toHaveLength(1)
      expect(memory.savedStores).toHaveLength(2)
      expect(request.mock.calls.map(call => call[0])).toEqual(["zzz-drive-disc-import:store", "zzz-drive-disc-import:store"])
    } finally {
      if (previous) Object.defineProperty(navigator, "locks", previous)
      else Reflect.deleteProperty(navigator, "locks")
    }
  })

  it("does not acknowledge prepared imports and deduplicates after recovery or interrupted undo", async () => {
    const first = await capturePlan("record-a")
    const half = await capturePlan("record-b")
    memory.store = clone(first.preparedStore)
    expect(getDriveCaptureReceipt(memory.store, ownerId, sourcePath)).toBeNull()
    await expect(commitDriveDiscImportPlan(half)).resolves.toMatchObject({ duplicate: true })
    expect(memory.storeSaveCall).toBe(1)
    const undo = await previewLastDriveDiscImportUndo(ownerId)
    memory.store = clone(undo.preparedStore)
    memory.buildSelection = clone(undo.nextBuildSelection)
    memory.legacySelection = clone(undo.nextLegacySelection)
    await expect(recoverPendingDriveDiscImport(ownerId)).resolves.toBe("committed")
    expect(getDriveCaptureReceipt(memory.store, ownerId, sourcePath)).toMatchObject({ status: "undone" })
  })

  it("scopes old-format receipts to their owner and checks the current account before deduplicating", async () => {
    memory.store.owners.push({ id: "alt", label: "Other" })
    const frozen = await capturePlan("mine")
    memory.store.imports.push({ id: "mine-legacy", ownerId, type: "zzz-calculator-drive-disc-export", sourcePath })
    memory.store.currentOwnerId = "alt"
    expect(getDriveCaptureReceipt(memory.store, "alt", sourcePath)).toBeNull()
    await expect(commitDriveDiscImportPlan(frozen)).rejects.toThrow("账号已切换")
    await commitDriveDiscImportPlan(await capturePlan("other-record", "alt"))
    expect(getDriveCaptureReceipt(memory.store, ownerId, sourcePath)?.importRecordId).toBe("mine-legacy")
    expect(getDriveCaptureReceipt(memory.store, "alt", sourcePath)?.importRecordId).toBe("other-record")
  })

  async function importForUndo() {
    const next = clone(memory.store)
    next.driveDiscs[0].level = 15
    next.driveDiscs.push({ id: "added", ownerId, level: 15 })
    const plan = await freezeDriveDiscInventoryImportPlan({ currentStore: clone(memory.store), nextStore: next, ownerId,
      normalized: { importRecord: { type: "zzz-calculator-drive-disc-export" } } })
    await commitDriveDiscImportPlan(plan)
  }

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
  it("checks a capture's required current owner inside the transaction lock", async () => {
    const store = baseStore()
    memory.store = clone(store)
    memory.buildSelection = selection()
    memory.legacySelection = selection()
    const plan = buildDriveDiscImportTransactionPlan({
      kind: "calculator-json", ownerId, transactionId: "capture-owner-guard",
      store, nextStore: store, buildSelection: memory.buildSelection, legacySelection: memory.legacySelection,
    })
    memory.store.currentOwnerId = "alt"
    await expect(commitDriveDiscImportPlan({ ...plan, requireCurrentOwner: true })).rejects.toThrow("账号已切换或删除")
    expect(memory.storeSaveCall).toBe(0)
  })
  async function importForUndo() {
    const next = clone(memory.store)
    next.driveDiscs[0].level = 15
    next.driveDiscs.push({ id: "added", ownerId, level: 15 })
    const plan = await freezeDriveDiscInventoryImportPlan({ currentStore: clone(memory.store), nextStore: next, ownerId,
      normalized: { importRecord: { type: "zzz-calculator-drive-disc-export" } } })
    await commitDriveDiscImportPlan(plan)
  }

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

  it("clears references when a captured game ID collides with an unverified local ID", async () => {
    const nextStore = clone(memory.store)
    nextStore.driveDiscs = [{ id: "disc-new", ownerId, level: 15 }]
    const plan = await freezeDriveDiscInventoryImportPlan({
      ownerId, currentStore: memory.store, nextStore,
      preview: { captureOverwrite: true },
      reconciliation: { resolvedIds: { "disc-old": "disc-new" } },
      driveDiscIdRemap: {}, deletedDriveDiscIds: ["disc-old"],
    })
    for (const document of [plan.nextBuildSelection, plan.nextLegacySelection]) {
      expect(document.byOwner[ownerId].byAgent["agent-a"].manualDriveDiscIdsBySlot).toEqual({})
    }
    expect(plan.nextStore.driveDiscLoadouts[0].driveDiscIdsBySlot).toEqual({})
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
})
