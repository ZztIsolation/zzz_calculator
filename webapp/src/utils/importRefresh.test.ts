import { createPinia, setActivePinia } from "pinia"
import { expect, it, vi } from "vitest"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { refreshCommittedImport } from "./importRefresh"

it.each(["inventory", "catalog", "account", "superseded", "owner", "newer"])(
  "does not initialize a committed import from an invalid read (%s)", async reason => {
    setActivePinia(createPinia())
    const accounts = useAccountStore()
    const inventory = useInventoryStore()
    const catalog = useCatalogStore()
    accounts.$patch({ summary: { currentOwnerId: "default" }, loadState: "ready" })
    inventory.store = { currentOwnerId: "default" }
    catalog.$patch({ loaded: true, catalog: {}, meta: {} })
    vi.spyOn(accounts, "load").mockResolvedValue(accounts.summary)
    vi.spyOn(catalog, "load").mockResolvedValue(undefined)
    const initialize = vi.fn()
    let valid = true
    vi.spyOn(inventory, "load").mockImplementationOnce(async () => {
      if (reason === "owner") {
        accounts.summary = { currentOwnerId: "other" }
        accounts.summary = { currentOwnerId: "default" }
      }
      if (reason === "newer") valid = false
      if (reason === "inventory") inventory.error = "read failed"
      if (reason === "catalog") catalog.error = "read failed"
      if (reason === "account") accounts.error = "read failed"
      return reason === "superseded" ? "superseded" : "loaded"
    })
    const result = await refreshCommittedImport("default", inventory, accounts, catalog, initialize, () => valid)
    expect(result).toBe(["owner", "newer"].includes(reason) ? "switched" : "failed")
    expect(initialize).not.toHaveBeenCalled()
  },
)
