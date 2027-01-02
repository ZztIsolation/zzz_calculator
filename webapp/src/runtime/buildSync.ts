import type { AppDataSyncEvent } from "./cross-tab-sync"

// 状态按需推导。当前角色无待写时，另一角色仍可能阻止切号或自动重载。
export type BuildSaveState = {
  readonly status: "idle" | "saving" | "failed" | "conflict"
  readonly pendingOwnerId: string | null
}

export function buildSaveState(
  pendingOwnerId: string | null, activeEdit: { error: string } | undefined, conflict: string,
): BuildSaveState {
  const status = conflict ? "conflict" : !activeEdit ? "idle" : activeEdit.error ? "failed" : "saving"
  return { status, pendingOwnerId }
}

export function pendingBuildAction(state: BuildSaveState | undefined, ownerId: string) {
  if (!state?.pendingOwnerId) return "load"
  return state.pendingOwnerId === ownerId ? "resume" : "defer"
}

// 同账号导入保留当前选择。切号优先，整库还原还需清掉临时面板。
export function externalReloadPlan(event: Pick<AppDataSyncEvent, "kind" | "ownerId"> | undefined,
  currentOwnerId: string, freshOwnerId: string) {
  const ownerChanged = Boolean(freshOwnerId && freshOwnerId !== currentOwnerId)
  const resetDrafts = event?.kind === "personal-restore" || event?.kind === "browser-cleared"
  const importedOwner = String(event?.ownerId ?? "").trim()
  const imported = event?.kind === "import-committed"
    && (!importedOwner || !currentOwnerId || importedOwner === currentOwnerId)
  if (!ownerChanged && !resetDrafts && !imported) return null
  return { ownerChanged, resetDrafts, preserveSavedSelection: imported && !ownerChanged }
}

// 单纯切换模式不重读配装。数据重载要保护所有待写角色，模式切换还要保护运行中的优化。
export function deferExternalChange(kind: "mode" | "data", context: {
  hasDraft: boolean
  hasConflict: boolean
  optimizing: boolean
  build?: BuildSaveState
}): boolean {
  if (context.hasDraft || context.hasConflict || context.build?.status === "conflict") return true
  return kind === "mode" ? context.optimizing : context.build?.pendingOwnerId != null
}
