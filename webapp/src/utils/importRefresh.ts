import type { useInventoryStore } from "@/stores/inventory"
import type { useCatalogStore } from "@/stores/catalog"

// A resolved load can also mean that the error was recorded for display,
// or that a newer read replaced this one. Never initialize from that snapshot.
export function requireImportReadback(
  ownerId: string,
  inventory: ReturnType<typeof useInventoryStore>,
  result: Awaited<ReturnType<typeof inventory.load>>,
  catalog?: ReturnType<typeof useCatalogStore>,
) {
  if (result === "superseded" || result === "failed" || inventory.error || inventory.loading
    || (inventory.store && inventory.store.currentOwnerId !== ownerId)) {
    throw new Error("库存刷新失败")
  }
  if (catalog && (catalog.error || catalog.loading || !catalog.catalog || !catalog.meta)) {
    throw new Error("目录刷新失败")
  }
}

export async function refreshCommittedImport(
  owner: string,
  inventory: ReturnType<typeof useInventoryStore>,
  accounts: ReturnType<typeof import("@/stores/account").useAccountStore>,
  catalog: ReturnType<typeof useCatalogStore>,
  initialize: () => void,
): Promise<"loaded" | "switched" | "failed"> {
  const current = () => owner === accounts.currentOwnerId
  try {
    const [result] = await Promise.all([inventory.load(), accounts.load(), catalog.load()])
    if (!current()) return "switched"
    requireImportReadback(owner, inventory, result, catalog)
    if (accounts.loadState !== "ready" || accounts.error) return "failed"
    initialize()
    return "loaded"
  } catch {
    return current() ? "failed" : "switched"
  }
}
