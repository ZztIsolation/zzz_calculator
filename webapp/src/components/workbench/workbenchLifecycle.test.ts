import { describe, expect, it, vi } from "vitest"
import { isInventoryReadyForOwner, runWorkbenchLoad } from "./workbenchLifecycle"

function makeDeps(overrides: Partial<Parameters<typeof runWorkbenchLoad>[0]> = {}) {
  return {
    ownerId: "default",
    initial: true,
    isCurrent: () => true,
    isCustomPanelMode: () => false,
    loadCatalog: vi.fn().mockResolvedValue(undefined),
    isCatalogReady: () => true,
    loadInventory: vi.fn().mockResolvedValue("loaded"),
    isInventoryReady: () => true,
    initializeBuild: vi.fn(),
    initializeOptimizer: vi.fn(),
    recalculate: vi.fn(),
    restoreOptimizerResults: vi.fn(),
    refreshAutomaticTeammates: vi.fn().mockResolvedValue(undefined),
    waitTick: vi.fn().mockResolvedValue(undefined),
    persistBuild: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  }
}

describe("isInventoryReadyForOwner", () => {
  it("requires non-loading, error-free store matching the active owner", () => {
    expect(isInventoryReadyForOwner({ loading: false, error: "", store: { currentOwnerId: "a" } }, "a")).toBe(true)
    expect(isInventoryReadyForOwner({ loading: true, error: "", store: { currentOwnerId: "a" } }, "a")).toBe(false)
    expect(isInventoryReadyForOwner({ loading: false, error: "boom", store: { currentOwnerId: "a" } }, "a")).toBe(false)
    expect(isInventoryReadyForOwner({ loading: false, error: "", store: { currentOwnerId: "a" } }, "b")).toBe(false)
    expect(isInventoryReadyForOwner({ loading: false, error: "", store: null }, "a")).toBe(false)
    expect(isInventoryReadyForOwner({ loading: false, error: "", store: { currentOwnerId: "a" } }, "")).toBe(false)
  })
})

describe("runWorkbenchLoad", () => {
  it("runs full initialization when both catalog and inventory succeed", async () => {
    const deps = makeDeps()
    const result = await runWorkbenchLoad(deps)
    expect(result).toEqual({ status: "ready" })
    expect(deps.initializeBuild).toHaveBeenCalledWith("default")
    expect(deps.initializeOptimizer).toHaveBeenCalledWith(true)
    expect(deps.recalculate).toHaveBeenCalledTimes(1)
    expect(deps.restoreOptimizerResults).toHaveBeenCalledTimes(1)
    expect(deps.refreshAutomaticTeammates).toHaveBeenCalledTimes(1)
    expect(deps.persistBuild).toHaveBeenCalledTimes(1)
  })

  it("blocks build initialization and persistence on catalog failure", async () => {
    const deps = makeDeps({ isCatalogReady: () => false })
    const result = await runWorkbenchLoad(deps)
    expect(result.status).toBe("catalog-error")
    expect(deps.initializeBuild).not.toHaveBeenCalled()
    expect(deps.recalculate).not.toHaveBeenCalled()
    expect(deps.persistBuild).not.toHaveBeenCalled()
  })

  it("keeps custom panel operational when inventory fails without persisting or touching optimizer", async () => {
    const deps = makeDeps({
      isCustomPanelMode: () => true,
      loadInventory: vi.fn().mockResolvedValue("failed"),
      isInventoryReady: () => false,
    })
    const result = await runWorkbenchLoad(deps)
    expect(result.status).toBe("inventory-error")
    expect(deps.initializeBuild).toHaveBeenCalledWith("default")
    expect(deps.recalculate).toHaveBeenCalledTimes(1)
    expect(deps.initializeOptimizer).not.toHaveBeenCalled()
    expect(deps.restoreOptimizerResults).not.toHaveBeenCalled()
    expect(deps.refreshAutomaticTeammates).not.toHaveBeenCalled()
    expect(deps.persistBuild).not.toHaveBeenCalled()
  })

  it("skips drive-disc calculation, optimizer restore, and persistence when inventory fails in drive-disc mode", async () => {
    const deps = makeDeps({
      isCustomPanelMode: () => false,
      loadInventory: vi.fn().mockResolvedValue("failed"),
      isInventoryReady: () => false,
    })
    const result = await runWorkbenchLoad(deps)
    expect(result.status).toBe("inventory-error")
    expect(deps.initializeBuild).toHaveBeenCalledWith("default")
    expect(deps.recalculate).not.toHaveBeenCalled()
    expect(deps.initializeOptimizer).not.toHaveBeenCalled()
    expect(deps.restoreOptimizerResults).not.toHaveBeenCalled()
    expect(deps.refreshAutomaticTeammates).not.toHaveBeenCalled()
    expect(deps.persistBuild).not.toHaveBeenCalled()
  })

  it("aborts cleanly when superseded or disposed before persist", async () => {
    let active = true
    const deps = makeDeps({
      isCurrent: () => active,
      refreshAutomaticTeammates: vi.fn().mockImplementation(async () => {
        active = false
      }),
    })
    const result = await runWorkbenchLoad(deps)
    expect(result).toEqual({ status: "stale" })
    expect(deps.persistBuild).not.toHaveBeenCalled()
  })

  it("rejects mismatched owner inventory even when loadInventory resolves", async () => {
    const deps = makeDeps({
      ownerId: "owner-b",
      isInventoryReady: owner => owner === "owner-a",
    })
    const result = await runWorkbenchLoad(deps)
    expect(result.status).toBe("inventory-error")
    expect(deps.recalculate).not.toHaveBeenCalled()
    expect(deps.persistBuild).not.toHaveBeenCalled()
  })
})
