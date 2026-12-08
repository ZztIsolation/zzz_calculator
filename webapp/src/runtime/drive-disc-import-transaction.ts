import {
  applyDriveDiscImportSnapshot,
  buildDriveDiscImportTransactionPlan,
  clearPendingDriveDiscImportJournal,
  driveDiscImportBaseMatches,
  driveDiscImportSnapshotMatches,
  driveDiscImportUndoFingerprint,
  driveDiscImportUndoJournalFingerprint,
  pendingDriveDiscImportJournal,
  pendingDriveDiscImportOwners,
} from "@core/drive-disc-import/transaction-plan.js"
import {
  loadUserDriveDiscStore,
  loadUserDriveDiscStoreFresh,
  saveUserDriveDiscStoreUnlocked,
} from "@runtime/local-store.js"
import {
  withDriveDiscImportOwnerLock,
  type DriveDiscImportLockOptions,
} from "@runtime/drive-disc-import-lock"
import {
  readBuildSelectionDocument,
  readLegacySelectionDocument,
  writeSelectionDocuments,
} from "@runtime/build-storage"

function plainSnapshot<T>(value: T): T {
  return JSON.parse(JSON.stringify(value))
}

function asEntries(value: any): Array<[string, string]> {
  if (value instanceof Map) {
    return [...value.entries()].map(([from, to]) => [String(from), String(to)])
  }
  return Object.entries(value ?? {}).map(([from, to]) => [String(from), String(to)])
}

function ownerItemIds(items: any[], ownerId: string): Set<string> {
  return new Set((items ?? [])
    .filter(item => String(item?.ownerId ?? "default") === ownerId)
    .map(item => String(item?.id ?? ""))
    .filter(Boolean))
}

function actualDriveDiscReferenceChanges(inventoryPlan: any, ownerId: string, options: any) {
  const currentIds = ownerItemIds(inventoryPlan.currentStore?.driveDiscs, ownerId)
  const nextIds = ownerItemIds(inventoryPlan.nextStore?.driveDiscs, ownerId)
  // An overwrite can allocate a new local ID when a game ID collides with an
  // unverified record. Only the core plan's explicit reference remap is valid.
  const resolvedEntries = inventoryPlan.preview?.captureOverwrite
    ? [] : asEntries(inventoryPlan.reconciliation?.resolvedIds)
  const inferredRemap = Object.fromEntries(resolvedEntries.filter(([from, to]) => (
    from !== to && currentIds.has(from) && !nextIds.has(from) && nextIds.has(to)
  )))
  const explicitRemap = options.driveDiscIdRemap
    ?? inventoryPlan.driveDiscIdRemap
    ?? inventoryPlan.remappedIds
  const driveDiscIdRemap = {
    ...inferredRemap,
    ...Object.fromEntries(asEntries(explicitRemap)),
  }
  const remappedFromIds = new Set(Object.keys(driveDiscIdRemap))
  const inferredDeletedIds = [...currentIds]
    .filter(id => !nextIds.has(id) && !remappedFromIds.has(id))
  const deletedDriveDiscIds = options.deletedDriveDiscIds
    ?? inventoryPlan.deletedDriveDiscIds
    ?? inventoryPlan.deletedIds
    ?? inferredDeletedIds
  return {
    driveDiscIdRemap,
    deletedDriveDiscIds: [...deletedDriveDiscIds].map(String),
  }
}

function actualLoadoutReferenceChanges(inventoryPlan: any, ownerId: string, options: any) {
  const currentIds = ownerItemIds(inventoryPlan.currentStore?.driveDiscLoadouts, ownerId)
  const nextIds = ownerItemIds(inventoryPlan.nextStore?.driveDiscLoadouts, ownerId)
  const explicitRemap = options.loadoutIdRemap ?? inventoryPlan.loadoutIdRemap ?? {}
  const loadoutIdRemap = Object.fromEntries(asEntries(explicitRemap))
  const remappedFromIds = new Set(Object.keys(loadoutIdRemap))
  const inferredDeletedIds = [...currentIds]
    .filter(id => !nextIds.has(id) && !remappedFromIds.has(id))
  const deletedLoadoutIds = options.deletedLoadoutIds
    ?? inventoryPlan.deletedLoadoutIds
    ?? inferredDeletedIds
  return {
    loadoutIdRemap,
    deletedLoadoutIds: [...deletedLoadoutIds].map(String),
  }
}

async function currentState() {
  return {
    store: await loadUserDriveDiscStoreFresh(),
    buildSelection: readBuildSelectionDocument(),
    legacySelection: readLegacySelectionDocument(),
  }
}

async function persistState(snapshot: any) {
  const previousBuildSelection = readBuildSelectionDocument()
  const previousLegacySelection = readLegacySelectionDocument()
  try {
    writeSelectionDocuments(snapshot.buildSelection, snapshot.legacySelection)
    return await saveUserDriveDiscStoreUnlocked(snapshot.store)
  } catch (error) {
    try {
      writeSelectionDocuments(previousBuildSelection, previousLegacySelection)
    } catch (restoreError) {
      throw new Error(`保存驱动盘导入快照失败，且配置恢复未完成：${error instanceof Error ? error.message : String(error)}；恢复错误：${restoreError instanceof Error ? restoreError.message : String(restoreError)}`)
    }
    throw error
  }
}

const UNDOABLE_IMPORT_KINDS = ["scanner", "calculator-json", "account-snapshot"]
const UNDO_JOURNAL_VERSION = 1

function undoOwnerSelection(document: any, ownerId: string) {
  const selection = document?.byOwner
    ? document.byOwner[ownerId] ?? null : ownerId === "default" ? document : null
  if (!selection || typeof selection !== "object") return null
  // Switching the current agent is a UI navigation, not a data change; keep
  // undo available while still comparing every per-agent config and loadout.
  const { currentAgentId: _currentAgentId, ...rest } = selection
  return { ...rest, byAgent: rest.byAgent ?? {} }
}

function undoContext(snapshot: any, ownerId: string) {
  return {
    build: undoOwnerSelection(snapshot.buildSelection, ownerId),
    legacy: undoOwnerSelection(snapshot.legacySelection, ownerId),
    loadouts: (snapshot.store.driveDiscLoadouts ?? []).filter((row: any) => (row.ownerId ?? "default") === ownerId),
  }
}

function captureReceipt(record: any) {
  if (record?.type !== "zzz-calculator-drive-disc-export" || typeof record.sourcePath !== "string"
    || !record.sourcePath.startsWith("drive-capture:") || !record.id) return null
  return {
    sourcePath: record.sourcePath,
    importRecordId: record.id,
    captureDigest: record.captureDigest ?? null,
    sourceExportedAt: record.sourceExportedAt ?? null,
    summary: record.summary ?? null,
  }
}

// 本地版：抓包导入的回执。撤销记录只保存指纹，所以在提交时把回执一并存入撤销记录。
function journalCaptureReceipt(journal: any, store: any = null) {
  if (journal?.captureReceipt) return journal.captureReceipt
  const recordId = journal?.metadata?.importRecordId
  if (!recordId) return null
  const entries = journal?.after?.inventory?.imports?.entries ?? []
  const fromJournal = entries.find((entry: any) => entry.id === recordId
    && String(entry.value?.ownerId ?? "default") === journal.ownerId)?.value
  return captureReceipt(fromJournal ?? (store?.imports ?? []).find((record: any) => record.id === recordId
    && String(record.ownerId ?? "default") === journal.ownerId))
}

export function getDriveCaptureReceipt(store: any, ownerId: string, sourcePath: string) {
  if (!sourcePath.startsWith("drive-capture:")) return null
  const state = store?.driveDiscImportState?.byOwner?.[ownerId]
  const undone = state?.undoneCaptures?.[sourcePath]
  if (undone) return { ...undone, status: "undone" as const }
  const pending = state?.pendingJournal
  // A prepared store already contains the new inventory and import record.
  const pendingRecordId = pending?.status === "prepared" ? pending.metadata?.importRecordId : null
  const row = (store?.imports ?? []).find((record: any) =>
    String(record.ownerId ?? "default") === ownerId && record.sourcePath === sourcePath
    && record.type === "zzz-calculator-drive-disc-export" && record.id !== pendingRecordId)
  const receipt = captureReceipt(row)
  return receipt ? { ...receipt, status: "committed" as const } : null
}

function finishImportJournal(store: any, journal: any) {
  const next = clearPendingDriveDiscImportJournal(store, journal.ownerId, journal.id)
  const ownerState = next.driveDiscImportState.byOwner[journal.ownerId] ?? {}
  if (UNDOABLE_IMPORT_KINDS.includes(journal.kind) && journal.metadata?.allowUndo !== false) {
    ownerState.undoJournal = {
      version: UNDO_JOURNAL_VERSION,
      id: journal.id,
      kind: journal.kind,
      ownerId: journal.ownerId,
      createdAt: journal.createdAt ?? null,
      affected: plainSnapshot(journal.affected),
      before: plainSnapshot(journal.before),
      afterFingerprint: driveDiscImportUndoJournalFingerprint(journal),
      undoContext: plainSnapshot(journal.metadata?.undoContext ?? null),
      captureReceipt: plainSnapshot(journalCaptureReceipt(journal, store)),
      status: "committed",
    }
    next.driveDiscImportState.byOwner[journal.ownerId] = ownerState
  } else if (journal.kind === "drive-disc-undo") {
    const receipt = journal.metadata?.undoneCapture
    if (receipt) {
      ownerState.undoneCaptures = { ...ownerState.undoneCaptures, [receipt.sourcePath]: receipt }
    }
    delete ownerState.undoJournal
    next.driveDiscImportState.byOwner[journal.ownerId] = ownerState
  }
  return next
}

export async function previewLastDriveDiscImportUndo(ownerId: string): Promise<any> {
  const current = await currentState()
  if (current.store.personalDataRestore) {
    throw new Error("存在未完成的个人数据恢复事务，请刷新页面完成恢复后再撤销导入。")
  }
  if (current.store.currentOwnerId !== ownerId) throw new Error("目标账号已切换，请重新打开撤销预览。")
  const journal = current.store.driveDiscImportState?.byOwner?.[ownerId]?.undoJournal
  if (journal?.status !== "committed") throw new Error("当前账号没有可撤销的 JSON 或扫描导入。")
  const currentFingerprint = driveDiscImportUndoFingerprint({
    store: current.store,
    buildSelection: current.buildSelection,
    legacySelection: current.legacySelection,
    journal,
  })
  if (!journal.afterFingerprint || currentFingerprint !== journal.afterFingerprint
    || JSON.stringify(undoContext(current, ownerId)) !== JSON.stringify(journal.undoContext)) {
    throw new Error("导入后的相关驱动盘、配置或套装引用已变化，已阻止撤销以免覆盖新数据。")
  }
  const target = applyDriveDiscImportSnapshot({ ...current, journal }, "before")
  const transactionId = globalThis.crypto?.randomUUID?.() ?? `drive-disc-undo-${Date.now()}`
  return buildDriveDiscImportTransactionPlan({
    kind: "drive-disc-undo", ownerId, transactionId,
    store: current.store, nextStore: target.store,
    buildSelection: current.buildSelection, legacySelection: current.legacySelection,
    nextBuildSelection: target.buildSelection, nextLegacySelection: target.legacySelection,
    metadata: { revertedImport: journal.id, undoneCapture: journalCaptureReceipt(journal) },
  })
}

export { withDriveDiscImportOwnerLock } from "@runtime/drive-disc-import-lock"

async function recoverPendingUnlocked(ownerId: string): Promise<"none" | "committed" | "rolled-back"> {
  const current = await currentState()
  const journal = pendingDriveDiscImportJournal(current.store, ownerId)
  if (!journal) return "none"
  if (driveDiscImportSnapshotMatches({ ...current, journal }, "after")) {
    await saveUserDriveDiscStoreUnlocked(finishImportJournal(current.store, journal))
    return "committed"
  }
  await persistState(applyDriveDiscImportSnapshot({ ...current, journal }, "before"))
  return "rolled-back"
}

export async function commitDriveDiscImportPlan(plan: any): Promise<any> {
  const frozenPlan = plainSnapshot(plan)
  if (frozenPlan.hasUnresolvedConflicts || frozenPlan.conflicts?.length) {
    throw new Error("仍有疑似同盘需要确认，请处理后重新生成预览。")
  }
  return withDriveDiscImportOwnerLock(frozenPlan.ownerId, async () => {
    if (pendingDriveDiscImportJournal(await loadUserDriveDiscStoreFresh(), frozenPlan.ownerId)) {
      await recoverPendingUnlocked(frozenPlan.ownerId)
    }
    const before = await currentState()
    if (frozenPlan.requireCurrentOwner && (before.store.currentOwnerId !== frozenPlan.ownerId
      || !before.store.owners.some((owner: any) => owner.id === frozenPlan.ownerId))) {
      throw new Error("目标账号已切换或删除，请切回目标账号后重新预览。")
    }
    const capture = journalCaptureReceipt(frozenPlan.journal)
    if (capture) {
      const receipt = getDriveCaptureReceipt(before.store, frozenPlan.ownerId, capture.sourcePath)
      if (receipt) {
        if (capture.captureDigest && receipt.captureDigest && capture.captureDigest !== receipt.captureDigest) {
          throw new Error("同一次采集任务的结果摘要已变化，请重新采集。")
        }
        return { transactionId: frozenPlan.transactionId, ownerId: frozenPlan.ownerId,
          kind: frozenPlan.kind, duplicate: true, receipt }
      }
    }
    if (!driveDiscImportBaseMatches({ ...before, journal: frozenPlan.journal })
      || !driveDiscImportSnapshotMatches({ ...before, journal: frozenPlan.journal }, "before")) {
      throw new Error("预览后相关配置或库存已变化，请重新生成预览。")
    }

    let preparedSaved = false
    try {
      await saveUserDriveDiscStoreUnlocked(frozenPlan.preparedStore)
      preparedSaved = true
      writeSelectionDocuments(frozenPlan.nextBuildSelection, frozenPlan.nextLegacySelection)
      const preparedStore = await loadUserDriveDiscStoreFresh()
      const pending = pendingDriveDiscImportJournal(preparedStore, frozenPlan.ownerId)
      if (!pending || pending.id !== frozenPlan.transactionId) throw new Error("驱动盘导入事务已失效。")
      const committedStore = finishImportJournal(preparedStore, pending)
      await saveUserDriveDiscStoreUnlocked(committedStore)
      return {
        transactionId: frozenPlan.transactionId,
        ownerId: frozenPlan.ownerId,
        kind: frozenPlan.kind,
      }
    } catch (error) {
      if (preparedSaved) {
        try {
          const current = await currentState()
          const journal = pendingDriveDiscImportJournal(current.store, frozenPlan.ownerId)
          if (journal?.id === frozenPlan.transactionId) {
            await persistState(applyDriveDiscImportSnapshot({ ...current, journal }, "before"))
          }
        } catch (rollbackError) {
          throw new Error(`导入失败且自动回滚未完成；刷新页面将再次恢复。原错误：${error instanceof Error ? error.message : String(error)}；回滚错误：${rollbackError instanceof Error ? rollbackError.message : String(rollbackError)}`)
        }
      }
      throw error
    }
  })
}

export async function recoverPendingDriveDiscImport(
  ownerId: string,
  lockOptions: DriveDiscImportLockOptions = {},
): Promise<"none" | "committed" | "rolled-back"> {
  const store = await loadUserDriveDiscStoreFresh()
  if (!pendingDriveDiscImportJournal(store, ownerId)) return "none"
  return withDriveDiscImportOwnerLock(ownerId, () => recoverPendingUnlocked(ownerId), lockOptions)
}

export async function recoverAllPendingDriveDiscImports(
  lockOptions: DriveDiscImportLockOptions = {},
): Promise<Record<string, "committed" | "rolled-back">> {
  const result: Record<string, "committed" | "rolled-back"> = {}
  const ownerIds = pendingDriveDiscImportOwners(await loadUserDriveDiscStoreFresh())
  for (const ownerId of ownerIds) {
    const recovered = await recoverPendingDriveDiscImport(ownerId, lockOptions)
    if (recovered !== "none") result[ownerId] = recovered
  }
  return result
}

export async function freezeDriveDiscInventoryImportPlan(inventoryPlan: any, options: any = {}): Promise<any> {
  if (!inventoryPlan?.currentStore || !inventoryPlan?.nextStore) {
    throw new Error("驱动盘库存导入计划不完整。")
  }
  const buildSelection = readBuildSelectionDocument()
  const legacySelection = readLegacySelectionDocument()
  const ownerId = String(inventoryPlan.ownerId ?? inventoryPlan.currentStore.currentOwnerId ?? "default")
  const transactionId = String(options.transactionId
    ?? globalThis.crypto?.randomUUID?.()
    ?? `drive-disc-import-${Date.now()}`)
  const kind = String(options.kind
    ?? (inventoryPlan.normalized?.importRecord?.type === "zzz-calculator-drive-disc-export"
      ? "calculator-json"
      : "scanner"))
  const driveDiscReferences = actualDriveDiscReferenceChanges(inventoryPlan, ownerId, options)
  const loadoutReferences = actualLoadoutReferenceChanges(inventoryPlan, ownerId, options)
  const transactionPlan = buildDriveDiscImportTransactionPlan({
    kind,
    ownerId,
    transactionId,
    store: inventoryPlan.currentStore,
    nextStore: inventoryPlan.nextStore,
    buildSelection,
    legacySelection,
    driveDiscIdRemap: driveDiscReferences.driveDiscIdRemap,
    deletedDriveDiscIds: driveDiscReferences.deletedDriveDiscIds,
    loadoutIdRemap: loadoutReferences.loadoutIdRemap,
    deletedLoadoutIds: loadoutReferences.deletedLoadoutIds,
    metadata: {
      importRecordId: inventoryPlan.normalized?.importRecord?.id ?? null,
      summary: inventoryPlan.summary ?? null,
      allowUndo: options.recordUndo !== false,
      ...plainSnapshot(options.metadata ?? {}),
    },
    now: options.now ?? new Date(),
    hasUnresolvedConflicts: Boolean(inventoryPlan.hasUnresolvedConflicts),
  })
  transactionPlan.journal.metadata.undoContext = plainSnapshot(undoContext({
    store: transactionPlan.nextStore,
    buildSelection: transactionPlan.nextBuildSelection,
    legacySelection: transactionPlan.nextLegacySelection,
  }, ownerId))
  // The prepared journal must carry the same undo context across a browser crash.
  transactionPlan.preparedStore.driveDiscImportState.byOwner[ownerId].pendingJournal = plainSnapshot(transactionPlan.journal)
  const preview = plainSnapshot(inventoryPlan.preview ?? null)
  const invalidationWarning = transactionPlan.enkaUndoInvalidation
    ? "本次导入会修改上次展柜数据导入涉及的库存或配置，原撤销记录将失效。"
    : ""
  if (preview && invalidationWarning) {
    preview.warnings = [...new Set([...(preview.warnings ?? []), invalidationWarning])]
  }
  return {
    ...transactionPlan,
    requireCurrentOwner: Boolean(options.requireCurrentOwner),
    preview,
    summary: plainSnapshot(inventoryPlan.summary ?? null),
    conflicts: plainSnapshot(inventoryPlan.reconciliation?.conflicts ?? inventoryPlan.preview?.conflicts ?? []),
  }
}

export async function freezeAccountSnapshotImportPlan(snapshotPlan: any, options: any = {}): Promise<any> {
  if (!snapshotPlan?.currentStore || !snapshotPlan?.nextStore) {
    throw new Error("账号快照导入计划不完整。")
  }
  const ownerId = String(snapshotPlan.ownerId ?? snapshotPlan.currentStore.currentOwnerId ?? "default")
  if (snapshotPlan.currentStore.personalDataRestore) {
    throw new Error("存在未完成的个人数据恢复事务，请刷新页面完成恢复后再导入账号快照。")
  }
  const transactionId = String(options.transactionId
    ?? globalThis.crypto?.randomUUID?.()
    ?? `account-snapshot-import-${Date.now()}`)
  const transactionPlan = buildDriveDiscImportTransactionPlan({
    kind: "account-snapshot",
    ownerId,
    transactionId,
    store: snapshotPlan.currentStore,
    nextStore: snapshotPlan.nextStore,
    buildSelection: snapshotPlan.currentBuildSelection,
    legacySelection: snapshotPlan.currentLegacySelection,
    nextBuildSelection: snapshotPlan.nextBuildSelection,
    nextLegacySelection: snapshotPlan.nextLegacySelection,
    deletedDriveDiscIds: snapshotPlan.deletedDriveDiscIds ?? [],
    affectedAgentIds: snapshotPlan.affectedAgentIds ?? [],
    metadata: {
      importRecordId: snapshotPlan.importId ?? null,
      source: snapshotPlan.preview?.source ?? null,
      ...plainSnapshot(options.metadata ?? {}),
    },
    now: options.now ?? new Date(),
  })
  transactionPlan.journal.metadata.undoContext = plainSnapshot(undoContext({
    store: transactionPlan.nextStore,
    buildSelection: transactionPlan.nextBuildSelection,
    legacySelection: transactionPlan.nextLegacySelection,
  }, ownerId))
  transactionPlan.preparedStore.driveDiscImportState.byOwner[ownerId].pendingJournal = plainSnapshot(transactionPlan.journal)
  const preview = plainSnapshot(snapshotPlan.preview ?? null)
  const invalidationWarning = transactionPlan.enkaUndoInvalidation
    ? "本次导入会修改上次展柜数据导入涉及的库存或配置，原展柜撤销记录将失效。"
    : ""
  if (preview && invalidationWarning) {
    preview.warnings = [...new Set([...(preview.warnings ?? []), invalidationWarning])]
  }
  return {
    ...transactionPlan,
    hasChanges: Boolean(snapshotPlan.hasChanges),
    preview,
  }
}

export async function hasPendingDriveDiscImport(ownerId: string): Promise<boolean> {
  return Boolean(pendingDriveDiscImportJournal(await loadUserDriveDiscStore(), ownerId))
}
