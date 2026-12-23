import { watch } from "vue"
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

// Identity alone cannot distinguish a late reply after A → B → A.
export function trackOwner(accounts: { currentOwnerId: string | null }) {
  let switched = false
  const stop = watch(() => accounts.currentOwnerId, () => { switched = true }, { flush: "sync" })
  return { unchanged: () => !switched, stop }
}

export async function refreshCommittedImport(
  owner: string,
  inventory: ReturnType<typeof useInventoryStore>,
  accounts: ReturnType<typeof import("@/stores/account").useAccountStore>,
  catalog: ReturnType<typeof useCatalogStore>,
  initialize: () => void,
  valid: () => boolean = () => true,
): Promise<"loaded" | "switched" | "failed"> {
  if (!valid() || owner !== accounts.currentOwnerId) return "switched"
  const { unchanged, stop } = trackOwner(accounts)
  const current = () => unchanged() && valid() && owner === accounts.currentOwnerId
  try {
    const [read, account, directory] = await Promise.allSettled([inventory.load(current), accounts.load(), catalog.load()])
    if (!current()) return "switched"
    if (read.status === "rejected" || account.status === "rejected" || directory.status === "rejected") return "failed"
    requireImportReadback(owner, inventory, read.value, catalog)
    if (accounts.loadState !== "ready" || accounts.error) return "failed"
    initialize()
    return "loaded"
  } catch {
    return current() ? "failed" : "switched"
  } finally {
    stop()
  }
}
