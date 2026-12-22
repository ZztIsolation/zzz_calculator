import { CUSTOM_PANEL_INVALIDATION_EPOCH_KEY } from "./storage-keys.js"
import { withDriveDiscImportOwnerLock } from "@runtime/drive-disc-import-lock"
import { readSafeJson, storageIssues } from "@runtime/storage-guard.js"

export const CUSTOM_PANELS_STORAGE_KEY = "zzz-calculator.webapp.custom-panels.v1"
export const CUSTOM_PANEL_SESSION_DRAFTS_KEY = "zzz-calculator.webapp.custom-panel-drafts.v1"
export { CUSTOM_PANEL_INVALIDATION_EPOCH_KEY }
export const CUSTOM_PANELS_STORAGE_VERSION = 1

type CustomPanelInvalidationEpochDoc = {
  global: string
  byOwner: Record<string, string>
}

export interface CustomPanelContextEpoch {
  globalLocal: number
  ownerLocal: number
  storageEpoch: string
}

let localGlobalEpoch = 0
const localOwnerEpochs = new Map<string, number>()
let epochSequence = 0

function newEpochToken(): string {
  epochSequence += 1
  const uuid = globalThis.crypto?.randomUUID?.()
  return typeof uuid === "string" && uuid
    ? `${uuid}-${epochSequence}`
    : `ep-${Date.now()}-${epochSequence}-${Math.random().toString(16).slice(2)}`
}

function normalizedOwnerId(ownerId: string): string {
  return String(ownerId || "default").trim() || "default"
}

function readInvalidationEpochDoc(): CustomPanelInvalidationEpochDoc | null {
  if (typeof localStorage === "undefined") return null
  try {
    const raw = localStorage.getItem(CUSTOM_PANEL_INVALIDATION_EPOCH_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null
    const global = typeof parsed.global === "string" ? parsed.global : ""
    if (!global) return null
    const byOwner: Record<string, string> = {}
    if (parsed.byOwner && typeof parsed.byOwner === "object" && !Array.isArray(parsed.byOwner)) {
      for (const [k, v] of Object.entries(parsed.byOwner)) {
        if (typeof v === "string" && v) byOwner[String(k)] = v
      }
    }
    return { global, byOwner }
  } catch {
    return null
  }
}

function writeInvalidationEpochDocStrict(doc: CustomPanelInvalidationEpochDoc): void {
  if (typeof localStorage === "undefined") return
  localStorage.setItem(CUSTOM_PANEL_INVALIDATION_EPOCH_KEY, JSON.stringify(doc))
}

function writeInvalidationEpochDocBestEffort(doc: CustomPanelInvalidationEpochDoc): void {
  try {
    writeInvalidationEpochDocStrict(doc)
  } catch {
    // Invalidation callers must not fail destructive cleanup on storage quota errors.
  }
}

export function readCustomPanelEffectiveEpoch(ownerId: string): string {
  const owner = normalizedOwnerId(ownerId)
  const doc = readInvalidationEpochDoc()
  if (!doc) return ""
  return `${doc.global}|${doc.byOwner[owner] ?? ""}`
}

export function captureCustomPanelContextEpoch(ownerId: string, options: { ensureStorageEpoch?: boolean } = {}): CustomPanelContextEpoch {
  const owner = normalizedOwnerId(ownerId)
  let storageEpoch = readCustomPanelEffectiveEpoch(owner)
  if (!storageEpoch && options.ensureStorageEpoch) {
    const doc: CustomPanelInvalidationEpochDoc = { global: newEpochToken(), byOwner: {} }
    writeInvalidationEpochDocStrict(doc)
    storageEpoch = `${doc.global}|`
  }
  return {
    globalLocal: localGlobalEpoch,
    ownerLocal: localOwnerEpochs.get(owner) ?? 0,
    storageEpoch,
  }
}

export function isCustomPanelContextEpochCurrent(ownerId: string, bound: CustomPanelContextEpoch | null | undefined): boolean {
  if (!bound) return true
  const owner = normalizedOwnerId(ownerId)
  if (bound.globalLocal !== localGlobalEpoch) return false
  if (bound.ownerLocal !== (localOwnerEpochs.get(owner) ?? 0)) return false
  if (bound.storageEpoch && readCustomPanelEffectiveEpoch(owner) !== bound.storageEpoch) return false
  return true
}

export function ensureCustomPanelInvalidationEpoch(ownerId: string): string {
  const owner = normalizedOwnerId(ownerId)
  let doc = readInvalidationEpochDoc()
  if (!doc) {
    doc = { global: newEpochToken(), byOwner: {} }
    writeInvalidationEpochDocStrict(doc)
  }
  return `${doc.global}|${doc.byOwner[owner] ?? ""}`
}

export function bumpCustomPanelInvalidationEpoch(): void {
  localGlobalEpoch += 1
  localOwnerEpochs.clear()
  writeInvalidationEpochDocBestEffort({ global: newEpochToken(), byOwner: {} })
}

export function notifyCustomPanelBrowserDataCleared(): void {
  localGlobalEpoch += 1
  localOwnerEpochs.clear()
}

export function bumpCustomPanelOwnerInvalidationEpoch(ownerId: string): void {
  const owner = String(ownerId || "").trim()
  if (!owner) return
  localOwnerEpochs.set(owner, (localOwnerEpochs.get(owner) ?? 0) + 1)
  const doc = readInvalidationEpochDoc() ?? { global: newEpochToken(), byOwner: {} }
  writeInvalidationEpochDocBestEffort({
    global: doc.global,
    byOwner: {
      ...doc.byOwner,
      [owner]: newEpochToken(),
    },
  })
}

export interface CustomPanelSessionDraft {
  ownerId: string
  agentId: string
  record: CustomAgentPanelRecord
  baselineFingerprint: string
  revision: number
  invalidationEpoch?: string
  savedAt: string
}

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
  const owner = normalizedOwnerId(ownerId)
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
  options: {
    expectedFingerprint?: string
    expectedContextEpoch?: CustomPanelContextEpoch | null
    verifyOwnerExists?: () => Promise<boolean> | boolean
  } = {},
): Promise<{ status: "saved" | "unchanged" | "conflict" | "invalidated"; saved: boolean; conflict: boolean; invalidated: boolean; fingerprint: string }> {
  const owner = normalizedOwnerId(ownerId)
  const agent = String(agentId || "").trim()
  if (!agent) {
    return { status: "unchanged", saved: false, conflict: false, invalidated: false, fingerprint: "" }
  }
  if (hasCustomPanelsStorageReadError()) {
    throw new Error("自定义面板本地数据损坏，已阻止写入以保护原始内容。")
  }

  return withDriveDiscImportOwnerLock(owner, async () => {
    if (options.expectedContextEpoch && !isCustomPanelContextEpochCurrent(owner, options.expectedContextEpoch)) {
      return { status: "invalidated", saved: false, conflict: false, invalidated: true, fingerprint: "" }
    }
    if (options.verifyOwnerExists) {
      const stillValid = await options.verifyOwnerExists()
      if (!stillValid) {
        return { status: "invalidated", saved: false, conflict: false, invalidated: true, fingerprint: "" }
      }
    }

    const doc = readCustomPanelsDocument()
    const existing = normalizeCustomAgentRecord(doc.byOwner?.[owner]?.byAgent?.[agent] ?? null)
    const liveFingerprint = customAgentRecordFingerprint(existing)
    if (options.expectedFingerprint !== undefined && liveFingerprint !== options.expectedFingerprint) {
      return { status: "conflict", saved: false, conflict: true, invalidated: false, fingerprint: liveFingerprint }
    }

    const normalized = normalizeCustomAgentRecord(record)
    if (!normalized) {
      return { status: "unchanged", saved: false, conflict: false, invalidated: false, fingerprint: liveFingerprint }
    }
    const nextFingerprint = customAgentRecordFingerprint(normalized)
    if (nextFingerprint === liveFingerprint) {
      return { status: "unchanged", saved: false, conflict: false, invalidated: false, fingerprint: liveFingerprint }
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
    return { status: "saved", saved: true, conflict: false, invalidated: false, fingerprint: nextFingerprint }
  }, { purpose: "保存自定义面板" })
}

function readCustomPanelSessionDraftMap(): Record<string, Record<string, CustomPanelSessionDraft>> {
  if (typeof sessionStorage === "undefined") return {}
  try {
    const raw = sessionStorage.getItem(CUSTOM_PANEL_SESSION_DRAFTS_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    return parsed as Record<string, Record<string, CustomPanelSessionDraft>>
  } catch {
    return {}
  }
}

function writeCustomPanelSessionDraftMap(map: Record<string, Record<string, CustomPanelSessionDraft>>) {
  if (typeof sessionStorage === "undefined") return
  try {
    if (!Object.keys(map).length) {
      sessionStorage.removeItem(CUSTOM_PANEL_SESSION_DRAFTS_KEY)
      return
    }
    sessionStorage.setItem(CUSTOM_PANEL_SESSION_DRAFTS_KEY, JSON.stringify(map))
  } catch {
    // Ignore sessionStorage quota or restricted-mode errors; locked save still proceeds.
  }
}

export function readCustomPanelSessionDraft(ownerId: string, agentId: string): CustomPanelSessionDraft | null {
  const owner = normalizedOwnerId(ownerId)
  const agent = String(agentId || "").trim()
  if (!agent) return null
  const map = readCustomPanelSessionDraftMap()
  const raw = map?.[owner]?.[agent]
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const record = normalizeCustomAgentRecord(raw.record)
  if (!record) return null
  const revision = Number(raw.revision)
  return {
    ownerId: owner,
    agentId: agent,
    record,
    baselineFingerprint: typeof raw.baselineFingerprint === "string" ? raw.baselineFingerprint : "",
    revision: Number.isFinite(revision) && revision >= 0 ? revision : 0,
    ...(typeof raw.invalidationEpoch === "string" ? { invalidationEpoch: raw.invalidationEpoch } : {}),
    savedAt: typeof raw.savedAt === "string" ? raw.savedAt : "",
  }
}

export function writeCustomPanelSessionDraft(
  ownerId: string,
  agentId: string,
  draft: { record: CustomAgentPanelRecord; baselineFingerprint: string; revision: number; invalidationEpoch?: string },
): void {
  const owner = normalizedOwnerId(ownerId)
  const agent = String(agentId || "").trim()
  if (!agent) return
  const normalized = normalizeCustomAgentRecord(draft.record)
  if (!normalized) return
  const map = readCustomPanelSessionDraftMap()
  const ownerMap = map[owner] && typeof map[owner] === "object" && !Array.isArray(map[owner])
    ? { ...map[owner] }
    : {}
  ownerMap[agent] = {
    ownerId: owner,
    agentId: agent,
    record: normalized,
    baselineFingerprint: String(draft.baselineFingerprint ?? ""),
    revision: Number.isFinite(draft.revision) ? draft.revision : 0,
    ...(typeof draft.invalidationEpoch === "string" && draft.invalidationEpoch
      ? { invalidationEpoch: draft.invalidationEpoch }
      : {}),
    savedAt: new Date().toISOString(),
  }
  writeCustomPanelSessionDraftMap({ ...map, [owner]: ownerMap })
}

export function advanceCustomPanelSessionDraftBaseline(
  ownerId: string,
  agentId: string,
  fromBaseline: string,
  toBaseline: string,
): void {
  if (fromBaseline === toBaseline) return
  const owner = normalizedOwnerId(ownerId)
  const agent = String(agentId || "").trim()
  if (!agent) return
  const map = readCustomPanelSessionDraftMap()
  const existing = map?.[owner]?.[agent]
  if (!existing || existing.baselineFingerprint !== fromBaseline) return
  const nextOwner = {
    ...map[owner],
    [agent]: {
      ...existing,
      baselineFingerprint: toBaseline,
    },
  }
  writeCustomPanelSessionDraftMap({ ...map, [owner]: nextOwner })
}

export function clearCustomPanelSessionDraft(ownerId: string, agentId: string, expectedRevision?: number): void {
  const owner = normalizedOwnerId(ownerId)
  const agent = String(agentId || "").trim()
  if (!agent) return
  const map = readCustomPanelSessionDraftMap()
  const existing = map?.[owner]?.[agent]
  if (!existing) return
  if (expectedRevision !== undefined && Number(existing.revision) !== expectedRevision) {
    return
  }
  const nextOwner = { ...map[owner] }
  delete nextOwner[agent]
  const nextMap = { ...map }
  if (Object.keys(nextOwner).length) {
    nextMap[owner] = nextOwner
  } else {
    delete nextMap[owner]
  }
  writeCustomPanelSessionDraftMap(nextMap)
}

export function clearCustomPanelSessionDraftsForOwner(ownerId: string): void {
  const owner = String(ownerId || "").trim()
  if (!owner) return
  const map = readCustomPanelSessionDraftMap()
  if (!hasOwn(map, owner)) return
  const nextMap = { ...map }
  delete nextMap[owner]
  writeCustomPanelSessionDraftMap(nextMap)
}

export function pruneOrphanCustomPanelSessionDrafts(validOwnerIds: string[]): void {
  if (!Array.isArray(validOwnerIds) || !validOwnerIds.length) return
  const valid = new Set(validOwnerIds.map(id => String(id ?? "").trim()).filter(Boolean))
  if (!valid.size) return
  const map = readCustomPanelSessionDraftMap()
  const keys = Object.keys(map)
  if (!keys.some(key => !valid.has(key))) return
  const nextMap: Record<string, Record<string, CustomPanelSessionDraft>> = {}
  for (const key of keys) {
    if (valid.has(key)) nextMap[key] = map[key]
  }
  writeCustomPanelSessionDraftMap(nextMap)
}

export function clearAllCustomPanelSessionDrafts(): void {
  if (typeof sessionStorage === "undefined") return
  try {
    sessionStorage.removeItem(CUSTOM_PANEL_SESSION_DRAFTS_KEY)
  } catch {
  }
}

/**
 * Idempotent cleanup for a deleted owner, safe to invoke while already holding the global store lock
 * (normal commit, crash-recovery commit, or deleteAccount).
 */
export function cleanupDeletedOwnerCustomPanelsUnlocked(ownerId: string): boolean {
  const owner = String(ownerId || "").trim()
  if (!owner) return false
  clearCustomPanelSessionDraftsForOwner(owner)
  bumpCustomPanelOwnerInvalidationEpoch(owner)
  if (typeof localStorage === "undefined" || hasCustomPanelsStorageReadError()) return false
  try {
    const doc = readCustomPanelsDocument()
    if (!hasOwn(doc.byOwner, owner)) return false
    const nextByOwner = { ...doc.byOwner }
    delete nextByOwner[owner]
    localStorage.setItem(CUSTOM_PANELS_STORAGE_KEY, JSON.stringify({
      version: CUSTOM_PANELS_STORAGE_VERSION,
      byOwner: nextByOwner,
    }))
    return true
  } catch {
    return false
  }
}

export async function clearCustomPanelsForOwnerSafe(ownerId: string): Promise<boolean> {
  const owner = String(ownerId || "").trim()
  if (!owner) return false
  clearCustomPanelSessionDraftsForOwner(owner)
  bumpCustomPanelOwnerInvalidationEpoch(owner)
  if (typeof localStorage === "undefined" || hasCustomPanelsStorageReadError()) return false
  try {
    return await withDriveDiscImportOwnerLock(owner, () => cleanupDeletedOwnerCustomPanelsUnlocked(owner), {
      purpose: "清理已删除账号的自定义面板",
    })
  } catch {
    return false
  }
}

export async function pruneOrphanCustomPanelOwnersSafe(validOwnerIds: string[]): Promise<boolean> {
  pruneOrphanCustomPanelSessionDrafts(validOwnerIds)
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
      for (const orphan of orphans) {
        bumpCustomPanelOwnerInvalidationEpoch(orphan)
      }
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
