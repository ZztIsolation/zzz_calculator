import {
  HOME_SELECTION_STORAGE_KEY,
  loadHomeSelection,
} from "@runtime/selection-storage.js"
import { readSafeJson } from "@runtime/storage-guard.js"

export const WEBAPP_BUILD_STORAGE_KEY = "zzz-calculator.webapp.build.v1"
export const APPLIED_DEFAULT_AGENT_STORAGE_KEY = "zzz-calculator.webapp.defaultAgentApplied.v1"

export function readAppliedDefaultAgents(): Record<string, string> {
  try {
    const raw = localStorage.getItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {}
    const byOwner = parsed.byOwner && typeof parsed.byOwner === "object" && !Array.isArray(parsed.byOwner)
      ? parsed.byOwner
      : {}
    return Object.fromEntries(
      Object.entries(byOwner)
        .map(([ownerId, agentId]) => [String(ownerId), String(agentId ?? "").trim()])
        .filter(([ownerId, agentId]) => ownerId && agentId),
    )
  } catch {
    return {}
  }
}

export function writeAppliedDefaultAgents(byOwner: Record<string, string>): void {
  try {
    if (!Object.keys(byOwner).length) {
      localStorage.removeItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY)
      return
    }
    localStorage.setItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY, JSON.stringify({
      version: 1,
      byOwner,
    }))
  } catch {
    // Discard best-effort UI preference write errors without interrupting builds.
  }
}

export function clearAppliedDefaultAgentForOwner(ownerId: string): void {
  if (!ownerId) return
  const byOwner = readAppliedDefaultAgents()
  if (!Object.prototype.hasOwnProperty.call(byOwner, ownerId)) return
  delete byOwner[ownerId]
  writeAppliedDefaultAgents(byOwner)
}

function readJson(key: string): any {
  return readSafeJson(key, null)
}

function sameDocument(left: any, right: any): boolean {
  return JSON.stringify(left ?? null) === JSON.stringify(right ?? null)
}

export function readBuildSelectionDocument(): any {
  return readJson(WEBAPP_BUILD_STORAGE_KEY) ?? { version: 2, currentOwnerId: "default", byOwner: {} }
}

export function writeBuildSelectionDocument(document: any): void {
  if (sameDocument(readBuildSelectionDocument(), document)) return
  localStorage.setItem(WEBAPP_BUILD_STORAGE_KEY, JSON.stringify(document))
}

export function readLegacySelectionDocument(): any {
  return loadHomeSelection()
}

export function writeLegacySelectionDocument(document: any): void {
  if (sameDocument(readLegacySelectionDocument(), document)) return
  localStorage.setItem(HOME_SELECTION_STORAGE_KEY, JSON.stringify(document))
}

export function writeSelectionDocuments(buildSelection: any, legacySelection: any): void {
  // Restore the exact first value (including absence) if the second write fails.
  // Both operations are synchronous; no new storage reads on ordinary loads.
  const before = localStorage.getItem(WEBAPP_BUILD_STORAGE_KEY)
  writeBuildSelectionDocument(buildSelection)
  try {
    writeLegacySelectionDocument(legacySelection)
  } catch (error) {
    try {
      if (localStorage.getItem(WEBAPP_BUILD_STORAGE_KEY) !== before) {
        if (before === null) localStorage.removeItem(WEBAPP_BUILD_STORAGE_KEY)
        else localStorage.setItem(WEBAPP_BUILD_STORAGE_KEY, before)
      }
    } catch (restoreError) {
      throw new AggregateError([error, restoreError], "保存配装失败，恢复原配置时也失败。")
    }
    throw error
  }
}

export function writeEnkaSelectionDocuments(buildSelection: any, legacySelection: any): void {
  writeSelectionDocuments(buildSelection, legacySelection)
}
