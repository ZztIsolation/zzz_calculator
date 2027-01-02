import { selectionForOwner } from "./buildPersistence"
import {
  HOME_SELECTION_STORAGE_KEY,
  currentAccountId,
  loadCurrentOwnerSelection,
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

export function appliedDefaultAgentIdForOwner(ownerId = activeOwnerId()) {
  return readAppliedDefaultAgents()[ownerId] ?? ""
}

export function markDefaultAgentApplied(agentId: string, ownerId = activeOwnerId()) {
  const normalized = String(agentId ?? "").trim()
  if (!normalized || !ownerId) return
  const byOwner = readAppliedDefaultAgents()
  if (byOwner[ownerId] === normalized) return
  writeAppliedDefaultAgents({ ...byOwner, [ownerId]: normalized })
}

export function activeOwnerId() {
  try {
    return String(currentAccountId() || "default")
  } catch {
    return "default"
  }
}

// 已分账号的网页存档优先，随后是首页存档，最后才用旧版的默认账号数据。
function savedSelections(ownerId: string) {
  const document = readJson(WEBAPP_BUILD_STORAGE_KEY)
  const webapp = selectionForOwner(document, ownerId)
  let legacy
  try {
    legacy = loadCurrentOwnerSelection(ownerId)
  } catch {
    legacy = selectionForOwner(readJson(HOME_SELECTION_STORAGE_KEY), ownerId)
  }
  const [first, second] = document?.byOwner && typeof document.byOwner === "object"
    ? [webapp, legacy]
    : [legacy, webapp]
  return { first, second, webapp, legacy }
}

// 选中的配置和冲突检查的基线来自同一次读取，避免把后来的外部写入当作已读。
export function readSavedAgent(agentId: string, ownerId: string) {
  const { first, second, webapp, legacy } = savedSelections(ownerId)
  return {
    config: first?.byAgent?.[agentId] ?? second?.byAgent?.[agentId] ?? {},
    build: webapp?.byAgent?.[agentId],
    legacy: legacy?.byAgent?.[agentId],
  }
}

export function savedConfigForAgent(agentId: string, ownerId = activeOwnerId()) {
  return readSavedAgent(agentId, ownerId).config
}

export function savedCurrentAgentId(ownerId = activeOwnerId()) {
  const { first, second } = savedSelections(ownerId)
  return first?.currentAgentId ?? second?.currentAgentId ?? ""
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
  // 两份文档都成功后，调用方才可以更新读取基线。失败时恢复原文或原来的缺失状态。
  const previous = [WEBAPP_BUILD_STORAGE_KEY, HOME_SELECTION_STORAGE_KEY]
    .map(key => [key, localStorage.getItem(key)] as const)
  try {
    writeBuildSelectionDocument(buildSelection)
    writeLegacySelectionDocument(legacySelection)
  } catch (error) {
    const errors: unknown[] = [error]
    for (const [key, value] of previous) {
      try {
        if (localStorage.getItem(key) === value) continue
        if (value === null) localStorage.removeItem(key)
        else localStorage.setItem(key, value)
      } catch (restoreError) {
        errors.push(restoreError)
      }
    }
    if (errors.length > 1) throw new AggregateError(errors, "保存配装失败，恢复原配置时也失败。")
    throw error
  }
}

export function writeEnkaSelectionDocuments(buildSelection: any, legacySelection: any): void {
  writeSelectionDocuments(buildSelection, legacySelection)
}
