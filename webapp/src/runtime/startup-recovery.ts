import { recoverAllPendingDriveDiscImports } from "@runtime/drive-disc-import-transaction"
import { recoverPendingEnkaImport } from "@runtime/enka-import-transaction"
import { loadUserDriveDiscStoreFresh } from "@runtime/local-store.js"
import { recoverPersonalRestore } from "@runtime/personal-backup"

const STARTUP_RECOVERY_LOCK_TIMEOUT_MS = 5_000

type OwnerJournal = { pendingJournal?: unknown; undoJournal?: { status?: string } | null }

function hasPendingImports(store: {
  driveDiscImportState?: { byOwner?: Record<string, OwnerJournal> }
  enkaImportState?: { byOwner?: Record<string, OwnerJournal> }
}) {
  // Avoid cloning potentially large undo histories just to inspect their status.
  return Object.values(store.driveDiscImportState?.byOwner ?? {}).some(owner => owner?.pendingJournal != null)
    || Object.values(store.enkaImportState?.byOwner ?? {}).some(owner => owner?.undoJournal?.status === "prepared")
}

export async function recoverStartupData() {
  await recoverPersonalRestore()
  // Probe after backup recovery. Only the existing recovery routines may act
  // on journals, using fresh reads under the write lock.
  const snapshot = await loadUserDriveDiscStoreFresh()
  if (!hasPendingImports(snapshot)) return

  const recoveryLockOptions = {
    waitTimeoutMs: STARTUP_RECOVERY_LOCK_TIMEOUT_MS,
    purpose: "恢复未完成的驱动盘导入",
  }
  await recoverAllPendingDriveDiscImports(recoveryLockOptions)
  const store = await loadUserDriveDiscStoreFresh()
  const ownerIds = new Set([
    String(store?.currentOwnerId ?? "default"),
    ...(store?.owners ?? []).map((owner: any) => String(owner?.id ?? "")).filter(Boolean),
    ...Object.keys(store?.enkaImportState?.byOwner ?? {}),
  ])
  for (const ownerId of ownerIds) {
    await recoverPendingEnkaImport(ownerId, recoveryLockOptions)
  }
}
