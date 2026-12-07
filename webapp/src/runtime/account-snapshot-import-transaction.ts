import {
  buildAccountSnapshotImportPlan,
  createAccountSnapshotExport,
} from "@core/account-import/index.js"
import { loadUserDriveDiscStoreFresh } from "@runtime/local-store.js"
import {
  readBuildSelectionDocument,
  readLegacySelectionDocument,
} from "@runtime/build-storage"
import {
  commitDriveDiscImportPlan,
  freezeAccountSnapshotImportPlan,
} from "@runtime/drive-disc-import-transaction"

function exportFileSegment(value: string): string {
  const cleaned = String(value ?? "")
    .trim()
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/\s+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^-|-$/g, "")
  return cleaned || "account"
}

function localDateStamp(date = new Date()): string {
  const year = date.getFullYear()
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${year}${month}${day}`
}

export interface AccountSnapshotImportOptions {
  input: any
  catalog: any
  ownerId?: string | null
  selectedAgentIds?: string[] | null
  includeDriveDiscs?: boolean
  removeMissing?: boolean
  now?: Date
  transactionId?: string
}

export async function planAccountSnapshotImport(options: AccountSnapshotImportOptions): Promise<any> {
  const store = await loadUserDriveDiscStoreFresh()
  if (store?.personalDataRestore) {
    throw new Error("存在未完成的个人数据恢复事务，请刷新页面完成恢复后再导入账号快照。")
  }
  const buildSelection = readBuildSelectionDocument()
  const legacySelection = readLegacySelectionDocument()
  const now = options.now ?? new Date()
  const ownerId = String(options.ownerId ?? store.currentOwnerId ?? "default")
  const importId = `account-snapshot-${globalThis.crypto?.randomUUID?.() ?? now.getTime()}`

  const snapshotPlan = buildAccountSnapshotImportPlan({
    store,
    buildSelection,
    legacySelection,
    ownerId,
    input: options.input,
    catalog: options.catalog,
    selectedAgentIds: options.selectedAgentIds ?? null,
    includeDriveDiscs: options.includeDriveDiscs ?? true,
    removeMissing: options.removeMissing ?? false,
    importedAt: now.toISOString(),
    importId,
  })

  return freezeAccountSnapshotImportPlan(snapshotPlan, {
    now,
    transactionId: options.transactionId,
  })
}

export async function applyAccountSnapshotImportPlan(plan: any): Promise<any> {
  if (!plan?.hasChanges) {
    return {
      isNoop: true,
      ownerId: plan?.ownerId ?? null,
      kind: "account-snapshot",
    }
  }
  const committed = await commitDriveDiscImportPlan(plan)
  return {
    ...committed,
    isNoop: false,
  }
}

export async function exportCurrentAccountSnapshot(options: {
  catalog: any
  ownerId?: string | null
  now?: Date
}): Promise<{ payload: any, fileName: string, text: string, mimeType: string }> {
  const store = await loadUserDriveDiscStoreFresh()
  const buildSelection = readBuildSelectionDocument()
  const now = options.now ?? new Date()
  const payload = createAccountSnapshotExport({
    store,
    buildSelection,
    catalog: options.catalog,
    ownerId: options.ownerId ?? store.currentOwnerId,
    exportedAt: now.toISOString(),
  })
  const accountLabel = String(payload.account?.label ?? "account")
  return {
    payload,
    fileName: `zzz-account-snapshot-${exportFileSegment(accountLabel)}-${localDateStamp(now)}.json`,
    text: `${JSON.stringify(payload, null, 2)}\n`,
    mimeType: "application/json;charset=utf-8",
  }
}
