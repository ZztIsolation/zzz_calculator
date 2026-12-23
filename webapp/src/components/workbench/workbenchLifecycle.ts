export interface InventoryReadinessLike {
  loading?: boolean
  error?: string | null
  store?: { currentOwnerId?: string | null } | null
}

export type WorkbenchLoadStatus = "stale" | "catalog-error" | "inventory-error" | "ready"

export interface WorkbenchLoadResult {
  status: WorkbenchLoadStatus
  errorMessage?: string
}

export function isInventoryReadyForOwner(
  inventory: InventoryReadinessLike | null | undefined,
  ownerId: string | null | undefined,
): boolean {
  const expected = String(ownerId ?? "").trim()
  if (!expected || !inventory) return false
  if (inventory.loading) return false
  if (String(inventory.error ?? "").trim()) return false
  const storeOwner = String(inventory.store?.currentOwnerId ?? "").trim()
  return Boolean(inventory.store) && storeOwner === expected
}

export interface WorkbenchLoadDeps {
  ownerId: string | null | undefined
  initial: boolean
  isCurrent: () => boolean
  isCustomPanelMode: () => boolean
  loadCatalog: () => Promise<unknown>
  isCatalogReady: () => boolean
  loadInventory: () => Promise<unknown>
  isInventoryReady: (ownerId: string | null | undefined) => boolean
  inventoryLoaded?: () => void
  initializeBuild: (ownerId: string | null | undefined) => void
  initializeOptimizer: (initial: boolean) => void
  recalculate: () => void
  restoreOptimizerResults: () => void
  refreshAutomaticTeammates: () => Promise<unknown>
  waitTick: () => Promise<void>
  persistBuild: () => Promise<unknown>
}

// Separates catalog/build initialization from drive-disc inventory loading so
// custom-panel mode stays usable when inventory fails, while never exposing
// another account's inventory or persisting incomplete state.
export async function runWorkbenchLoad(deps: WorkbenchLoadDeps): Promise<WorkbenchLoadResult> {
  const [catalogOutcome, inventoryOutcome] = await Promise.allSettled([
    deps.loadCatalog(),
    deps.loadInventory(),
  ])
  if (!deps.isCurrent()) return { status: "stale" }

  if (catalogOutcome.status === "rejected" || !deps.isCatalogReady()) {
    const message = catalogOutcome.status === "rejected" && catalogOutcome.reason instanceof Error
      ? catalogOutcome.reason.message
      : "目录加载失败，请重试。"
    return { status: "catalog-error", errorMessage: message }
  }

  if (!deps.ownerId) return { status: "inventory-error", errorMessage: "请先重新加载账号。" }
  deps.initializeBuild(deps.ownerId)

  const invLoadValue = inventoryOutcome.status === "fulfilled" ? inventoryOutcome.value : "failed"
  const inventoryOk = inventoryOutcome.status === "fulfilled"
    && invLoadValue !== "failed"
    && invLoadValue !== "superseded"
    && deps.isInventoryReady(deps.ownerId)

  if (!inventoryOk) {
    if (deps.isCustomPanelMode()) {
      deps.recalculate()
    }
    const message = inventoryOutcome.status === "rejected" && inventoryOutcome.reason instanceof Error
      ? inventoryOutcome.reason.message
      : "库存加载失败，请重试。"
    return { status: "inventory-error", errorMessage: message }
  }

  deps.inventoryLoaded?.()
  if (!deps.isCustomPanelMode()) {
    deps.initializeOptimizer(deps.initial)
  }
  deps.recalculate()
  if (!deps.isCustomPanelMode()) {
    deps.restoreOptimizerResults()
  }
  await deps.refreshAutomaticTeammates()
  await deps.waitTick()
  if (!deps.isCurrent() || !deps.isInventoryReady(deps.ownerId)) {
    return { status: "stale" }
  }
  if (!deps.isCustomPanelMode()) {
    await deps.persistBuild()
  }
  if (!deps.isCurrent() || !deps.isInventoryReady(deps.ownerId)) {
    return { status: "stale" }
  }
  return { status: "ready" }
}
