import {
  applyDriveDiscImportSnapshot,
  buildDriveDiscImportTransactionPlan,
  clearPendingDriveDiscImportJournal,
  driveDiscImportBaseMatches,
  driveDiscImportSnapshotMatches,
  driveDiscImportUndoFingerprint,
  driveDiscImportUndoJournalFingerprint,
  normalizeDriveDiscImportState,
  pendingDriveDiscImportJournal,
  pendingDriveDiscImportOwners,
} from "@core/drive-disc-import/transaction-plan.js"
import {
  loadUserDriveDiscStore,
  loadUserDriveDiscStoreFresh,
  saveUserDriveDiscStoreUnlocked,
} from "@runtime/local-store.js"
import {
  bumpCustomPanelOwnerInvalidationEpoch,
  clearCustomPanelSessionDraftsForOwner,
} from "@runtime/custom-panel-storage"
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
  if (value === null || value === undefined || typeof value !== "object") {
    return value
  }
  if (typeof structuredClone === "function") {
    try {
      return structuredClone(value)
    } catch {
      // Vue reactive Proxy objects are not directly structured-cloneable; fall back cleanly.
    }
  }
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
  const resolvedEntries = asEntries(inventoryPlan.reconciliation?.resolvedIds)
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
const MAX_CAPTURE_RECEIPTS_PER_OWNER = 100

export interface PacketCaptureReceiptInput {
  captureTaskId: string
  snapshotSeq: number
  snapshotSha256: string
  exportedAt?: string | null
}

export interface StoredPacketCaptureReceipt {
  key: string
  captureTaskId: string
  snapshotSeq: number
  snapshotSha256: string
  exportedAt: string | null
  transactionId: string | null
  committedAt: string
}

export interface CommitDriveDiscImportOptions {
  requireCurrentOwner?: boolean
  captureReceipt?: PacketCaptureReceiptInput | null
}

export function normalizeCaptureReceipt(
  raw: PacketCaptureReceiptInput | null | undefined,
): (PacketCaptureReceiptInput & { key: string; exportedAt: string | null }) | null {
  if (!raw) return null
  const captureTaskId = String(raw.captureTaskId ?? "").trim()
  const snapshotSeq = Number(raw.snapshotSeq)
  const snapshotSha256 = String(raw.snapshotSha256 ?? "").trim().toLowerCase()
  if (!captureTaskId) {
    throw Object.assign(new Error("抓包收据缺少有效的 captureTaskId。"), {
      code: "CAPTURE_RECEIPT_INVALID",
    })
  }
  if (!Number.isInteger(snapshotSeq) || snapshotSeq < 0) {
    throw Object.assign(new Error("抓包收据缺少有效的 snapshotSeq。"), {
      code: "CAPTURE_RECEIPT_INVALID",
    })
  }
  if (!snapshotSha256) {
    throw Object.assign(new Error("抓包收据缺少有效的 snapshotSha256 摘要。"), {
      code: "CAPTURE_RECEIPT_INVALID",
    })
  }
  const exportedAt = raw.exportedAt != null && String(raw.exportedAt).trim() !== ""
    ? String(raw.exportedAt).trim()
    : null
  return {
    key: `${captureTaskId}:${snapshotSeq}`,
    captureTaskId,
    snapshotSeq,
    snapshotSha256,
    exportedAt,
  }
}

export function readCaptureReceipt(
  store: any,
  ownerId: string,
  receipt: { key: string; captureTaskId: string; snapshotSeq: number } | null | undefined,
): StoredPacketCaptureReceipt | null {
  if (!receipt) return null
  const state = normalizeDriveDiscImportState(store)
  const receipts = state.byOwner?.[ownerId]?.captureReceipts
  if (!receipts || typeof receipts !== "object") return null
  const found = receipts[receipt.key]
  return found && typeof found === "object" ? plainSnapshot(found) : null
}

function assertCaptureReceiptCompatible(
  existing: StoredPacketCaptureReceipt | null,
  incoming: { captureTaskId: string; snapshotSeq: number; snapshotSha256: string },
) {
  if (existing && existing.snapshotSha256 !== incoming.snapshotSha256) {
    throw Object.assign(
      new Error(`抓包任务 ${incoming.captureTaskId} 序号 #${incoming.snapshotSeq} 的快照摘要与已提交记录不一致，已拦截覆盖写入。`),
      { code: "CAPTURE_RECEIPT_DIGEST_MISMATCH" },
    )
  }
}

function updateOwnerPacketCaptureWatermark(ownerState: any, exportedAt: string | null | undefined, committedAt: string, meta: { captureTaskId?: string; snapshotSeq?: number } = {}) {
  if (!exportedAt || !String(exportedAt).trim()) return
  const iso = String(exportedAt).trim()
  const incomingMs = Date.parse(iso)
  if (!Number.isFinite(incomingMs)) return
  const existingIso = ownerState?.packetCaptureWatermark?.exportedAt
  const existingMs = existingIso ? Date.parse(String(existingIso)) : NaN
  if (!Number.isFinite(existingMs) || incomingMs >= existingMs) {
    ownerState.packetCaptureWatermark = {
      exportedAt: iso,
      updatedAt: committedAt,
      ...(meta.captureTaskId ? { captureTaskId: meta.captureTaskId } : {}),
      ...(meta.snapshotSeq != null ? { snapshotSeq: meta.snapshotSeq } : {}),
    }
  }
}

function recordCaptureReceiptInOwnerState(
  ownerState: any,
  receipt: PacketCaptureReceiptInput & { key: string; exportedAt: string | null },
  transactionId: string | null,
  committedAt: string,
): StoredPacketCaptureReceipt {
  const stored: StoredPacketCaptureReceipt = {
    key: receipt.key,
    captureTaskId: receipt.captureTaskId,
    snapshotSeq: receipt.snapshotSeq,
    snapshotSha256: receipt.snapshotSha256,
    exportedAt: receipt.exportedAt ?? null,
    transactionId,
    committedAt,
  }
  const existingReceipts = ownerState.captureReceipts && typeof ownerState.captureReceipts === "object"
    ? plainSnapshot(ownerState.captureReceipts)
    : {}
  existingReceipts[receipt.key] = stored
  const entries = Object.entries(existingReceipts) as Array<[string, StoredPacketCaptureReceipt]>
  if (entries.length > MAX_CAPTURE_RECEIPTS_PER_OWNER) {
    entries.sort(([, left], [, right]) => (
      (Date.parse(String(left?.committedAt ?? "")) || 0)
      - (Date.parse(String(right?.committedAt ?? "")) || 0)
    ))
    const trimmed = entries.slice(entries.length - MAX_CAPTURE_RECEIPTS_PER_OWNER)
    ownerState.captureReceipts = Object.fromEntries(trimmed)
  } else {
    ownerState.captureReceipts = existingReceipts
  }
  updateOwnerPacketCaptureWatermark(ownerState, receipt.exportedAt, committedAt, {
    captureTaskId: receipt.captureTaskId,
    snapshotSeq: receipt.snapshotSeq,
  })
  return stored
}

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

function finishImportJournal(store: any, journal: any) {
  const next = clearPendingDriveDiscImportJournal(store, journal.ownerId, journal.id)
  const ownerState = next.driveDiscImportState.byOwner[journal.ownerId] ?? {}
  if (UNDOABLE_IMPORT_KINDS.includes(journal.kind)) {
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
      status: "committed",
    }
    const committedAt = journal.createdAt ?? new Date().toISOString()
    const normalizedReceipt = normalizeCaptureReceipt(journal.metadata?.captureReceipt)
    if (normalizedReceipt) {
      recordCaptureReceiptInOwnerState(ownerState, normalizedReceipt, journal.id ?? null, committedAt)
    } else if (journal.kind === "account-snapshot" && journal.metadata?.source?.kind === "packet-capture") {
      updateOwnerPacketCaptureWatermark(ownerState, journal.metadata?.exportedAt ?? null, committedAt)
    }
    next.driveDiscImportState.byOwner[journal.ownerId] = ownerState
  } else if (journal.kind === "drive-disc-undo") {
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
    metadata: { revertedImport: journal.id },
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

export async function commitDriveDiscImportPlan(plan: any, options: CommitDriveDiscImportOptions = {}): Promise<any> {
  const frozenPlan = plainSnapshot(plan)
  if (frozenPlan.hasUnresolvedConflicts || frozenPlan.conflicts?.length) {
    throw new Error("仍有疑似同盘需要确认，请处理后重新生成预览。")
  }
  const requireCurrentOwner = Boolean(options?.requireCurrentOwner ?? frozenPlan.requireCurrentOwner)
  const captureReceipt = normalizeCaptureReceipt(
    options?.captureReceipt
      ?? frozenPlan.captureReceipt
      ?? frozenPlan.journal?.metadata?.captureReceipt,
  )
  return withDriveDiscImportOwnerLock(frozenPlan.ownerId, async () => {
    if (pendingDriveDiscImportJournal(await loadUserDriveDiscStoreFresh(), frozenPlan.ownerId)) {
      await recoverPendingUnlocked(frozenPlan.ownerId)
    }
    const before = await currentState()
    const owners = before.store?.owners
    if (frozenPlan.kind === "account-snapshot" || requireCurrentOwner || Array.isArray(owners)) {
      const ownerExists = Array.isArray(owners)
        && owners.some((owner: any) => String(owner?.id ?? "") === frozenPlan.ownerId)
      if (!ownerExists) {
        throw Object.assign(
          new Error(`目标账号 "${frozenPlan.ownerId}" 已不存在，已取消本次写入以免污染其他账号。`),
          { code: "TARGET_OWNER_MISSING" },
        )
      }
    }
    if (requireCurrentOwner) {
      const currentOwnerId = String(before.store?.currentOwnerId ?? "default")
      if (currentOwnerId !== frozenPlan.ownerId) {
        throw Object.assign(
          new Error(`当前账号已切换，已阻止写入非当前账号（目标：${frozenPlan.ownerId}，当前：${currentOwnerId}）。`),
          { code: "CURRENT_OWNER_MISMATCH" },
        )
      }
    }

    if (captureReceipt) {
      const existingReceipt = readCaptureReceipt(before.store, frozenPlan.ownerId, captureReceipt)
      assertCaptureReceiptCompatible(existingReceipt, captureReceipt)
      if (existingReceipt) {
        return {
          transactionId: existingReceipt.transactionId ?? frozenPlan.transactionId,
          ownerId: frozenPlan.ownerId,
          kind: frozenPlan.kind,
          isNoop: true,
          idempotent: true,
          receipt: existingReceipt,
        }
      }
      if (frozenPlan.hasChanges === false) {
        const nextState = normalizeDriveDiscImportState(before.store)
        const ownerState = nextState.byOwner[frozenPlan.ownerId] ?? {}
        const storedReceipt = recordCaptureReceiptInOwnerState(
          ownerState,
          captureReceipt,
          null,
          new Date().toISOString(),
        )
        nextState.byOwner[frozenPlan.ownerId] = ownerState
        await saveUserDriveDiscStoreUnlocked({
          ...before.store,
          driveDiscImportState: nextState,
        })
        return {
          transactionId: frozenPlan.transactionId,
          ownerId: frozenPlan.ownerId,
          kind: frozenPlan.kind,
          isNoop: true,
          idempotent: false,
          receipt: storedReceipt,
        }
      }
    } else if (frozenPlan.hasChanges === false) {
      return {
        transactionId: frozenPlan.transactionId,
        ownerId: frozenPlan.ownerId,
        kind: frozenPlan.kind,
        isNoop: true,
        idempotent: false,
      }
    }

    if (!driveDiscImportBaseMatches({ ...before, journal: frozenPlan.journal })
      || !driveDiscImportSnapshotMatches({ ...before, journal: frozenPlan.journal }, "before")) {
      throw new Error("预览后相关配置或库存已变化，请重新生成预览。")
    }

    if (captureReceipt) {
      frozenPlan.journal.metadata = {
        ...(frozenPlan.journal.metadata ?? {}),
        captureReceipt,
      }
      if (frozenPlan.preparedStore?.driveDiscImportState?.byOwner?.[frozenPlan.ownerId]?.pendingJournal) {
        frozenPlan.preparedStore.driveDiscImportState.byOwner[frozenPlan.ownerId].pendingJournal = plainSnapshot(frozenPlan.journal)
      }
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
      if (frozenPlan.kind === "account-delete") {
        clearCustomPanelSessionDraftsForOwner(frozenPlan.ownerId)
        bumpCustomPanelOwnerInvalidationEpoch(frozenPlan.ownerId)
      }
      const committedReceipt = captureReceipt
        ? readCaptureReceipt(committedStore, frozenPlan.ownerId, captureReceipt)
        : null
      return {
        transactionId: frozenPlan.transactionId,
        ownerId: frozenPlan.ownerId,
        kind: frozenPlan.kind,
        idempotent: false,
        ...(committedReceipt ? { receipt: committedReceipt } : {}),
      }
    } catch (error) {
      if (preparedSaved) {
        try {
          const current = await currentState()
          const journal = pendingDriveDiscImportJournal(current.store, frozenPlan.ownerId) ?? frozenPlan.journal
          await persistState(applyDriveDiscImportSnapshot({ ...current, journal }, "before"))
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
    deletedLoadoutIds: snapshotPlan.deletedLoadoutIds ?? [],
    affectedLoadoutIds: snapshotPlan.reusedLoadoutIds ?? [],
    affectedAgentIds: snapshotPlan.affectedAgentIds ?? [],
    metadata: {
      importRecordId: snapshotPlan.importId ?? null,
      source: snapshotPlan.preview?.source ?? null,
      exportedAt: snapshotPlan.preview?.exportedAt ?? null,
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
    ...(options.requireCurrentOwner ? { requireCurrentOwner: true } : {}),
    ...(options.captureReceipt ? { captureReceipt: plainSnapshot(options.captureReceipt) } : {}),
    ...(options.idempotentReplay ? { idempotentReplay: true } : {}),
    ...(options.existingReceipt ? { existingReceipt: plainSnapshot(options.existingReceipt) } : {}),
    preview,
  }
}

export async function hasPendingDriveDiscImport(ownerId: string): Promise<boolean> {
  return Boolean(pendingDriveDiscImportJournal(await loadUserDriveDiscStore(), ownerId))
}
