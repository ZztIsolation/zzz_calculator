import { withDriveDiscImportOwnerLock } from "@runtime/drive-disc-import-lock"
import { readSafeJson, storageIssues } from "@runtime/storage-guard.js"

export const CUSTOM_PANELS_STORAGE_KEY = "zzz-calculator.webapp.custom-panels.v1"
export const CUSTOM_PANELS_STORAGE_VERSION = 1

export interface CustomAgentPanelRecord {
  panel: Record<string, number>
  fourPieceSetId: string
  twoPieceSetId: string
  mainStats: Record<string, string>
  fourPieceRuntimeInputs: Record<string, any>
  lastAnomalySourceSnapshot: any | null
  updatedAt?: string
}

export interface CustomPanelsOwnerDocument {
  byAgent: Record<string, CustomAgentPanelRecord>
}

export interface CustomPanelsDocument {
  version: number
  byOwner: Record<string, CustomPanelsOwnerDocument>
}

function hasOwn(obj: unknown, key: string): boolean {
  return Boolean(obj && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, key))
}

function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

export function emptyCustomPanelsDocument(): CustomPanelsDocument {
  return {
    version: CUSTOM_PANELS_STORAGE_VERSION,
    byOwner: {},
  }
}

export function isValidCustomPanelsDocument(value: unknown): value is CustomPanelsDocument {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false
  const record = value as Record<string, unknown>
  if (record.version !== CUSTOM_PANELS_STORAGE_VERSION) return false
  if (!record.byOwner || typeof record.byOwner !== "object" || Array.isArray(record.byOwner)) return false
  for (const ownerEntry of Object.values(record.byOwner as Record<string, unknown>)) {
    if (!ownerEntry || typeof ownerEntry !== "object" || Array.isArray(ownerEntry)) return false
    const byAgent = (ownerEntry as Record<string, unknown>).byAgent
    if (!byAgent || typeof byAgent !== "object" || Array.isArray(byAgent)) return false
    for (const agentEntry of Object.values(byAgent as Record<string, unknown>)) {
      if (!agentEntry || typeof agentEntry !== "object" || Array.isArray(agentEntry)) return false
      const item = agentEntry as Record<string, unknown>
      if (item.panel !== undefined && (!item.panel || typeof item.panel !== "object" || Array.isArray(item.panel))) {
        return false
      }
    }
  }
  return true
}

export function normalizeCustomAgentRecord(raw: any): CustomAgentPanelRecord | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const panel: Record<string, number> = {}
  if (raw.panel && typeof raw.panel === "object" && !Array.isArray(raw.panel)) {
    for (const [key, value] of Object.entries(raw.panel)) {
      const num = Number(value)
      if (Number.isFinite(num)) {
        panel[String(key)] = num
      }
    }
  }
  const mainStats: Record<string, string> = { "4": "", "5": "", "6": "" }
  if (raw.mainStats && typeof raw.mainStats === "object" && !Array.isArray(raw.mainStats)) {
    for (const slot of ["4", "5", "6"]) {
      const value = raw.mainStats[slot]
      mainStats[slot] = typeof value === "string" ? value.trim() : ""
    }
  }
  const fourPieceRuntimeInputs = raw.fourPieceRuntimeInputs
    && typeof raw.fourPieceRuntimeInputs === "object"
    && !Array.isArray(raw.fourPieceRuntimeInputs)
    ? clone(raw.fourPieceRuntimeInputs)
    : {}
  return {
    panel,
    fourPieceSetId: typeof raw.fourPieceSetId === "string" ? raw.fourPieceSetId.trim() : "",
    twoPieceSetId: typeof raw.twoPieceSetId === "string" ? raw.twoPieceSetId.trim() : "",
    mainStats,
    fourPieceRuntimeInputs,
    lastAnomalySourceSnapshot: raw.lastAnomalySourceSnapshot && typeof raw.lastAnomalySourceSnapshot === "object"
      ? clone(raw.lastAnomalySourceSnapshot)
      : null,
    ...(typeof raw.updatedAt === "string" && raw.updatedAt ? { updatedAt: raw.updatedAt } : {}),
  }
}

export function readCustomPanelsDocument(): CustomPanelsDocument {
  if (typeof localStorage === "undefined") return emptyCustomPanelsDocument()
  const raw = readSafeJson(CUSTOM_PANELS_STORAGE_KEY, null)
  if (raw === null) return emptyCustomPanelsDocument()
  if (!isValidCustomPanelsDocument(raw)) {
    throw new Error("自定义面板本地记录格式无效，已保留原始内容以防覆盖。")
  }
  return raw
}

export function hasCustomPanelsStorageReadError(): boolean {
  return (storageIssues.value ?? []).some((issue: any) => issue?.key === CUSTOM_PANELS_STORAGE_KEY)
}

export function readCustomAgentRecord(ownerId: string, agentId: string): CustomAgentPanelRecord | null {
  const owner = String(ownerId || "default").trim() || "default"
  const agent = String(agentId || "").trim()
  if (!agent) return null
  const doc = readCustomPanelsDocument()
  const raw = doc.byOwner?.[owner]?.byAgent?.[agent] ?? null
  return normalizeCustomAgentRecord(raw)
}

export function customAgentRecordFingerprint(record: CustomAgentPanelRecord | null): string {
  if (!record) return ""
  const { updatedAt: _ignoreUpdatedAt, ...rest } = record
  return JSON.stringify(rest)
}

export async function saveCustomAgentRecordLocked(
  ownerId: string,
  agentId: string,
  record: CustomAgentPanelRecord,
  options: { expectedFingerprint?: string; allowOverwriteConflict?: boolean } = {},
): Promise<{ saved: boolean; conflict: boolean; fingerprint: string }> {
  const owner = String(ownerId || "default").trim() || "default"
  const agent = String(agentId || "").trim()
  if (!agent) {
    return { saved: false, conflict: false, fingerprint: "" }
  }
  if (hasCustomPanelsStorageReadError()) {
    throw new Error("自定义面板本地数据损坏，已阻止写入以保护原始内容。")
  }

  return withDriveDiscImportOwnerLock(owner, () => {
    const doc = readCustomPanelsDocument()
    const existing = normalizeCustomAgentRecord(doc.byOwner?.[owner]?.byAgent?.[agent] ?? null)
    const liveFingerprint = customAgentRecordFingerprint(existing)
    if (
      options.expectedFingerprint !== undefined
      && !options.allowOverwriteConflict
      && liveFingerprint !== options.expectedFingerprint
    ) {
      return { saved: false, conflict: true, fingerprint: liveFingerprint }
    }

    const normalized = normalizeCustomAgentRecord(record)
    if (!normalized) {
      return { saved: false, conflict: false, fingerprint: liveFingerprint }
    }
    const nextFingerprint = customAgentRecordFingerprint(normalized)
    if (nextFingerprint === liveFingerprint) {
      return { saved: false, conflict: false, fingerprint: liveFingerprint }
    }

    const nextDoc: CustomPanelsDocument = {
      version: CUSTOM_PANELS_STORAGE_VERSION,
      byOwner: {
        ...(doc.byOwner ?? {}),
        [owner]: {
          byAgent: {
            ...(doc.byOwner?.[owner]?.byAgent ?? {}),
            [agent]: {
              ...normalized,
              updatedAt: new Date().toISOString(),
            },
          },
        },
      },
    }
    localStorage.setItem(CUSTOM_PANELS_STORAGE_KEY, JSON.stringify(nextDoc))
    return { saved: true, conflict: false, fingerprint: nextFingerprint }
  }, { purpose: "保存自定义面板" })
}

export async function clearCustomPanelsForOwnerSafe(ownerId: string): Promise<boolean> {
  const owner = String(ownerId || "").trim()
  if (!owner || typeof localStorage === "undefined") return false
  if (hasCustomPanelsStorageReadError()) return false
  try {
    return await withDriveDiscImportOwnerLock(owner, () => {
      const doc = readCustomPanelsDocument()
      if (!hasOwn(doc.byOwner, owner)) return false
      const nextByOwner = { ...doc.byOwner }
      delete nextByOwner[owner]
      const nextDoc: CustomPanelsDocument = {
        version: CUSTOM_PANELS_STORAGE_VERSION,
        byOwner: nextByOwner,
      }
      localStorage.setItem(CUSTOM_PANELS_STORAGE_KEY, JSON.stringify(nextDoc))
      return true
    }, { purpose: "清理已删除账号的自定义面板" })
  } catch {
    // Cleanup failure must never turn a committed account deletion into an error.
    return false
  }
}

export async function pruneOrphanCustomPanelOwnersSafe(validOwnerIds: string[]): Promise<boolean> {
  if (typeof localStorage === "undefined" || !Array.isArray(validOwnerIds) || !validOwnerIds.length) return false
  if (hasCustomPanelsStorageReadError()) return false
  const valid = new Set(validOwnerIds.map(id => String(id ?? "").trim()).filter(Boolean))
  if (!valid.size) return false
  try {
    return await withDriveDiscImportOwnerLock("all", () => {
      const doc = readCustomPanelsDocument()
      const keys = Object.keys(doc.byOwner ?? {})
      const orphans = keys.filter(key => !valid.has(key))
      if (!orphans.length) return false
      const nextByOwner: Record<string, CustomPanelsOwnerDocument> = {}
      for (const key of keys) {
        if (valid.has(key)) {
          nextByOwner[key] = doc.byOwner[key]
        }
      }
      localStorage.setItem(CUSTOM_PANELS_STORAGE_KEY, JSON.stringify({
        version: CUSTOM_PANELS_STORAGE_VERSION,
        byOwner: nextByOwner,
      }))
      return true
    }, { purpose: "清理孤立账号的自定义面板" })
  } catch {
    return false
  }
}
