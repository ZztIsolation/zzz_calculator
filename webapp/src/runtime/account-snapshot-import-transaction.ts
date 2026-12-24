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
  normalizeCaptureReceipt,
  readCaptureReceipt,
  type PacketCaptureReceiptInput,
} from "@runtime/drive-disc-import-transaction"

export type {
  PacketCaptureReceiptInput,
  StoredPacketCaptureReceipt,
} from "@runtime/drive-disc-import-transaction"

export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(",")}]`
  }
  if (value && typeof value === "object") {
    return `{${Object.keys(value as Record<string, unknown>).sort().map(key => (
      `${JSON.stringify(key)}:${canonicalJson((value as Record<string, unknown>)[key])}`
    )).join(",")}}`
  }
  return JSON.stringify(value ?? null)
}

function fallbackSha256Hex(text: string): string {
  // Deterministic 256-bit fallback when SubtleCrypto is unavailable in non-secure contexts.
  let h0 = 0x6a09e667n
  let h1 = 0xbb67ae85n
  let h2 = 0x3c6ef372n
  let h3 = 0xa54ff53an
  for (let index = 0; index < text.length; index += 1) {
    const ch = BigInt(text.charCodeAt(index))
    h0 = BigInt.asUintN(64, (h0 ^ ch) * 1099511628211n)
    h1 = BigInt.asUintN(64, (h1 ^ (ch + 17n)) * 1099511628211n)
    h2 = BigInt.asUintN(64, (h2 ^ (ch + 31n)) * 1099511628211n)
    h3 = BigInt.asUintN(64, (h3 ^ (ch + 47n)) * 1099511628211n)
  }
  return [h0, h1, h2, h3].map(part => part.toString(16).padStart(16, "0")).join("")
}

export async function computeSnapshotSha256(input: unknown): Promise<string> {
  const serialized = typeof input === "string" ? input : canonicalJson(input)
  if (globalThis.crypto?.subtle?.digest && typeof TextEncoder !== "undefined") {
    const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(serialized))
    return Array.from(new Uint8Array(digest))
      .map(byte => byte.toString(16).padStart(2, "0"))
      .join("")
  }
  return fallbackSha256Hex(serialized)
}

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
  requireCurrentOwner?: boolean
  captureReceipt?: PacketCaptureReceiptInput | null
  now?: Date
  importId?: string
  transactionId?: string
}

export interface ApplyAccountSnapshotImportOptions {
  requireCurrentOwner?: boolean
  captureReceipt?: PacketCaptureReceiptInput | null
}

export async function planAccountSnapshotImport(options: AccountSnapshotImportOptions): Promise<any> {
  const store = await loadUserDriveDiscStoreFresh()
  if (store?.personalDataRestore) {
    throw new Error("存在未完成的个人数据恢复事务，请刷新页面完成恢复后再导入账号快照。")
  }
  const buildSelection = readBuildSelectionDocument()
  const legacySelection = readLegacySelectionDocument()
  const now = options.now ?? new Date()
  const currentOwnerId = String(store.currentOwnerId ?? "default")
  const ownerId = String(options.ownerId ?? currentOwnerId)
  if (options.captureReceipt && Array.isArray(store?.owners) && !store.owners.some((owner: any) => owner.id === ownerId)) {
    throw Object.assign(new Error("目标账号已删除，请重新选择。"), { code: "TARGET_OWNER_MISSING" })
  }
  if (options.requireCurrentOwner && ownerId !== currentOwnerId) {
    throw Object.assign(
      new Error(`当前账号已切换，已阻止将抓包数据规划到非当前账号（目标：${ownerId}，当前：${currentOwnerId}）。`),
      { code: "CURRENT_OWNER_MISMATCH" },
    )
  }

  const normalizedReceipt = normalizeCaptureReceipt(
    options.captureReceipt
      ? {
          ...options.captureReceipt,
          exportedAt: options.captureReceipt.exportedAt ?? options.input?.exportedAt ?? null,
        }
      : null,
  )
  let existingReceipt = null
  if (normalizedReceipt) {
    existingReceipt = readCaptureReceipt(store, ownerId, normalizedReceipt)
    if (existingReceipt && existingReceipt.snapshotSha256 !== normalizedReceipt.snapshotSha256) {
      throw Object.assign(
        new Error(`抓包任务 ${normalizedReceipt.captureTaskId} 序号 #${normalizedReceipt.snapshotSeq} 的快照摘要与已提交记录不一致，已拦截覆盖写入。`),
        { code: "CAPTURE_RECEIPT_DIGEST_MISMATCH" },
      )
    }
  }

  const importId = options.importId ?? `account-snapshot-${globalThis.crypto?.randomUUID?.() ?? now.getTime()}`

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

  const frozen = await freezeAccountSnapshotImportPlan(snapshotPlan, {
    now,
    transactionId: options.transactionId,
    requireCurrentOwner: Boolean(options.requireCurrentOwner),
    captureReceipt: normalizedReceipt,
    idempotentReplay: Boolean(existingReceipt),
    existingReceipt,
    metadata: normalizedReceipt ? { captureReceipt: normalizedReceipt } : {},
  })
  if (!normalizedReceipt) return frozen
  const before = frozen.journal.before.inventory.driveDiscs.entries
  const afterIds = new Set(frozen.journal.after.inventory.driveDiscs.entries.map((row: any) => row.id))
  // The journal contains only affected rows. Do not retain a second full store for the modal.
  const removedDiscs = before.filter((row: any) => !afterIds.has(row.id)).map((row: any) => row.value)
  return { ...frozen, removedDiscs, importId, importedAt: now.toISOString() }
}

export async function applyAccountSnapshotImportPlan(
  plan: any,
  options: ApplyAccountSnapshotImportOptions = {},
): Promise<any> {
  const requireCurrentOwner = Boolean(options?.requireCurrentOwner ?? plan?.requireCurrentOwner)
  const captureReceipt = options?.captureReceipt ?? plan?.captureReceipt ?? null
  if (!plan?.hasChanges && !requireCurrentOwner && !captureReceipt) {
    return {
      isNoop: true,
      idempotent: false,
      ownerId: plan?.ownerId ?? null,
      kind: "account-snapshot",
    }
  }
  const committed = await commitDriveDiscImportPlan(plan, {
    requireCurrentOwner,
    captureReceipt,
  })
  return {
    ...committed,
    isNoop: Boolean(committed?.isNoop),
    idempotent: Boolean(committed?.idempotent),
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
