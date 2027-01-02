import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"
import { DEFAULT_DRIVE_DISC_STORE_LOCK_TIMEOUT_MS, DRIVE_DISC_STORE_BUSY } from "@runtime/drive-disc-import-lock"
import { useBuildStore } from "@/stores/build"
import { useAccountStore } from "@/stores/account"
import {
  readBuildSelectionDocument,
  readLegacySelectionDocument,
  WEBAPP_BUILD_STORAGE_KEY,
} from "@runtime/build-storage"
import { loadUserDriveDiscStoreFresh } from "@runtime/local-store.js"
import { accountSelectionNeedsRepair, CURRENT_ACCOUNT_STORAGE_KEY, HOME_SELECTION_STORAGE_KEY } from "@runtime/selection-storage.js"

vi.mock("@runtime/cross-tab-sync", async importOriginal => ({
  ...await importOriginal<typeof import("@runtime/cross-tab-sync")>(),
  broadcastAppDataSync: vi.fn(),
}))

const runtimeMocks = vi.hoisted(() => ({
  accountSummary: vi.fn(),
  actualAccountSummary: null as null | (() => Promise<any>),
}))

vi.mock("@runtime/local-store.js", async importOriginal => {
  const actual = await importOriginal<any>()
  runtimeMocks.actualAccountSummary = actual.accountSummary
  return { ...actual, accountSummary: runtimeMocks.accountSummary }
})

function selectionDocument() {
  return {
    version: 2,
    currentOwnerId: "default",
    byOwner: {
      default: { currentAgentId: "agent-a", byAgent: { "agent-a": { agentLevel: 60 } } },
      alt: { currentAgentId: "agent-b", byAgent: { "agent-b": { agentLevel: 50 } } },
    },
  }
}

describe("account store transactions", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.mocked(broadcastAppDataSync).mockClear()
    runtimeMocks.accountSummary.mockReset()
    runtimeMocks.accountSummary.mockImplementation(() => runtimeMocks.actualAccountSummary!())
    localStorage.clear()
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify({
      version: 1,
      currentOwnerId: "default",
      owners: [{ id: "default", label: "默认账号" }, { id: "alt", label: "待删除账号" }],
      imports: [{ id: "import-alt", ownerId: "alt" }],
      driveDiscs: [{ id: "disc-alt", ownerId: "alt" }],
      driveDiscLoadouts: [{ id: "loadout-alt", ownerId: "alt" }],
      enkaImportState: {
        version: 1,
        byOwner: {
          alt: {
            binding: { uid: "1300000000" },
            history: {
              version: 1,
              backfillVersion: 1,
              byAgent: {
                aria: {
                  agentId: "aria",
                  agentName: "爱芮",
                  uid: "1300000000",
                  completeness: "full",
                  firstImportedAt: "2026-08-18T00:00:00.000Z",
                  lastImportedAt: "2026-08-18T00:00:00.000Z",
                  snapshot: { driveDiscCount: 0, driveDiscSourceCount: 0 },
                },
              },
            },
          },
        },
      },
    }))
    localStorage.setItem(WEBAPP_BUILD_STORAGE_KEY, JSON.stringify(selectionDocument()))
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, JSON.stringify(selectionDocument()))
  })

  it("defers a different owner when an edit fails while the account summary is loading", async () => {
    const accounts = useAccountStore()
    await accounts.load()
    const build = useBuildStore()
    build.initialize({}, { agents: [{ id: "agent-a" }] })
    let finish!: (summary: any) => void
    runtimeMocks.accountSummary.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    const loading = accounts.load()
    localStorage.setItem(CURRENT_ACCOUNT_STORAGE_KEY, "alt")
    build.cinemaLevel = 2
    await expect(build.persist()).rejects.toThrow("已切换当前账号")
    finish({ ...accounts.summary, currentOwnerId: "alt" })
    await loading
    expect(accounts.currentOwnerId).toBe("default")
    expect(build.hasPendingSelections).toBe(true)
    expect(build.cinemaLevel).toBe(2)
    expect(accounts.loading).toBe(false)
  })

  it.each([false, true])("checks a late draft before publishing a different owner (shared read: %s)", async shared => {
    const accounts = useAccountStore()
    await accounts.load()
    let finish!: (summary: any) => void
    runtimeMocks.accountSummary.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
    let draftOpen = false
    const first = shared ? accounts.load() : null
    const automatic = accounts.load({ canApply: () => !draftOpen })
    draftOpen = true
    localStorage.setItem(CURRENT_ACCOUNT_STORAGE_KEY, "alt")
    const switched = { ...accounts.summary, currentOwnerId: "alt" }
    finish(switched)
    await Promise.all([first, automatic])
    expect(accounts.currentOwnerId).toBe("default")
    expect(accounts.loadState).toBe("ready")
    runtimeMocks.accountSummary.mockResolvedValueOnce(switched)
    await accounts.load()
    expect(accounts.currentOwnerId).toBe("alt")
  })

  it("applies a forceApply explicit reload even while a guarded automatic read is in flight", async () => {
    const accounts = useAccountStore()
    await accounts.load()
    const switched = { ...accounts.summary, currentOwnerId: "alt" }
    localStorage.setItem(CURRENT_ACCOUNT_STORAGE_KEY, "alt")

    // Passive concurrent read still respects an active draft guard.
    let finishPassive!: (summary: any) => void
    runtimeMocks.accountSummary.mockImplementationOnce(() => new Promise(resolve => { finishPassive = resolve }))
    const guarded = accounts.load({ canApply: () => false })
    const passive = accounts.load()
    finishPassive(switched)
    await Promise.all([guarded, passive])
    expect(accounts.currentOwnerId).toBe("default")

    // Explicit user reload overrides the in-flight guard and applies the fresh owner.
    let finishExplicit!: (summary: any) => void
    runtimeMocks.accountSummary.mockImplementationOnce(() => new Promise(resolve => { finishExplicit = resolve }))
    const autoLoad = accounts.load({ canApply: () => false })
    const explicitLoad = accounts.load({ forceApply: true })
    finishExplicit(switched)
    await Promise.all([autoLoad, explicitLoad])
    expect(accounts.currentOwnerId).toBe("alt")
    expect(accounts.loadState).toBe("ready")
  })

  it("coalesces concurrent loading and exposes labels only after the account summary is ready", async () => {
    let resolveSummary: (value: any) => void = () => {}
    runtimeMocks.accountSummary.mockImplementationOnce(() => new Promise(resolve => { resolveSummary = resolve }))
    const accountStore = useAccountStore()

    expect(accountStore.loadState).toBe("idle")
    expect(accountStore.currentOwnerId).toBeNull()
    expect(accountStore.currentOwnerLabel).toBeNull()

    const first = accountStore.ensureLoaded()
    const second = accountStore.ensureLoaded()
    expect(runtimeMocks.accountSummary).toHaveBeenCalledOnce()
    expect(accountStore.loadState).toBe("loading")

    resolveSummary({
      currentOwnerId: "default",
      owners: [{ id: "default", label: "默认账号" }],
    })
    await Promise.all([first, second])

    expect(accountStore.loadState).toBe("ready")
    expect(accountStore.currentOwnerId).toBe("default")
    expect(accountStore.currentOwnerLabel).toBe("默认账号")
    expect(accountStore.ownerLabelById("default")).toBe("默认账号")
    expect(accountStore.ownerLabelById("missing")).toBeNull()
  })

  it("keeps the raw owner id hidden after a failed load and supports retry", async () => {
    runtimeMocks.accountSummary.mockRejectedValueOnce(new Error("IndexedDB unavailable"))
    const accountStore = useAccountStore()

    await expect(accountStore.ensureLoaded()).rejects.toThrow("IndexedDB unavailable")
    expect(accountStore.loadState).toBe("error")
    expect(accountStore.error).toBe("IndexedDB unavailable")
    expect(accountStore.currentOwnerId).toBeNull()
    expect(accountStore.currentOwnerLabel).toBeNull()

    runtimeMocks.accountSummary.mockResolvedValueOnce({
      currentOwnerId: "internal-owner-id",
      owners: [{ id: "internal-owner-id", label: "游戏账号" }],
    })
    await accountStore.ensureLoaded()
    expect(accountStore.loadState).toBe("ready")
    expect(accountStore.currentOwnerLabel).toBe("游戏账号")
  })

  it("fails closed when synchronizing the current account selection is unavailable", async () => {
    const set = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new DOMException("Storage access denied", "SecurityError")
    })
    const accountStore = useAccountStore()

    await expect(accountStore.ensureLoaded()).rejects.toThrow("Storage access denied")
    expect(accountStore.loadState).toBe("error")
    set.mockRestore()
    expect(accountStore.error).toBe("Storage access denied")
    expect(accountStore.currentOwnerId).toBeNull()
    expect(accountStore.currentOwnerLabel).toBeNull()
    expect(localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY)).toBeNull()
  })

  it("updates the displayed label when switching accounts", async () => {
    const accountStore = useAccountStore()
    await accountStore.ensureLoaded()

    await accountStore.switchTo("alt")

    expect(accountStore.loadState).toBe("ready")
    expect(accountStore.currentOwnerId).toBe("alt")
    expect(accountStore.currentOwnerLabel).toBe("待删除账号")
    expect(localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY)).toBe("alt")
  })

  it("stays locked after a mutation cannot synchronize selection and recovers on retry", async () => {
    const accountStore = useAccountStore()
    await accountStore.ensureLoaded()
    const original = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === CURRENT_ACCOUNT_STORAGE_KEY) throw new DOMException("Storage access denied", "SecurityError")
      original.call(this, key, value)
    })
    try {
      await expect(accountStore.switchTo("alt")).rejects.toThrow("Storage access denied")
      expect(broadcastAppDataSync).not.toHaveBeenCalled()
      expect(accountSelectionNeedsRepair()).toBe(true)
      expect(accountStore.loadState).toBe("error")
      expect(accountStore.currentOwnerId).toBe("default")
      expect((await loadUserDriveDiscStoreFresh()).currentOwnerId).toBe("alt")
    } finally {
      spy.mockRestore()
    }
    await accountStore.ensureLoaded({ force: true })
    expect(accountStore.loadState).toBe("ready")
    expect(accountSelectionNeedsRepair()).toBe(false)
    expect(accountStore.currentOwnerId).toBe("alt")
    expect(localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY)).toBe("alt")
  })

  it("keeps the original owner and sends no success event when the switch lock times out", async () => {
    const accounts = useAccountStore()
    await accounts.load()
    const original = Object.getOwnPropertyDescriptor(navigator, "locks")
    vi.useFakeTimers()
    try {
      Object.defineProperty(navigator, "locks", { configurable: true, value: {
        request: (_name: string, { signal }: { signal: AbortSignal }) =>
          new Promise((_, reject) => signal.addEventListener("abort", () => reject(signal.reason))),
      } })
      const failed = expect(accounts.switchTo("alt")).rejects.toMatchObject({ code: DRIVE_DISC_STORE_BUSY })
      await vi.advanceTimersByTimeAsync(DEFAULT_DRIVE_DISC_STORE_LOCK_TIMEOUT_MS + 1)
      await failed
      expect(broadcastAppDataSync).not.toHaveBeenCalled()
      expect(accounts.currentOwnerId).toBe("default")
      expect(localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY)).toBe("default")
    } finally {
      vi.useRealTimers()
      if (original) Object.defineProperty(navigator, "locks", original)
      else Reflect.deleteProperty(navigator, "locks")
    }
    await accounts.switchTo("alt")
    expect(broadcastAppDataSync).toHaveBeenCalledWith("account-switched", "alt")
  })

  it("rejects inventory writes until a failed account switch is repaired", async () => {
    const { useInventoryStore } = await import("@/stores/inventory")
    const accounts = useAccountStore()
    const inventory = useInventoryStore()
    await accounts.load()
    await inventory.ensureLoaded(accounts.currentOwnerId)
    const draft = { id: "draft-disc", setId: "woodpecker_electro", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } }
    const original = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === CURRENT_ACCOUNT_STORAGE_KEY) throw new DOMException("blocked")
      original.call(this, key, value)
    })
    try {
      await expect(accounts.switchTo("alt")).rejects.toThrow("blocked")
      expect(accounts.currentOwnerId).toBe("default")
      const before = await loadUserDriveDiscStoreFresh()
      expect(before.currentOwnerId).toBe("alt")
      await expect(inventory.saveDisc(draft)).rejects.toThrow("账号")
      await expect(inventory.removeDisc("disc-alt")).rejects.toThrow("账号")
      await expect(inventory.clearCurrentStore()).rejects.toThrow("账号")
      await expect(inventory.removeLoadout("loadout-alt")).rejects.toThrow("账号")
      expect(await loadUserDriveDiscStoreFresh()).toEqual(before)
    } finally {
      spy.mockRestore()
      await accounts.load()
    }
    // A corrected key must not authorize a draft from the still-mounted old warehouse.
    await expect(inventory.saveDisc(draft)).rejects.toThrow("账号")
    await inventory.ensureLoaded(accounts.currentOwnerId)
    await inventory.saveDisc(draft)
    expect((await loadUserDriveDiscStoreFresh()).driveDiscs).toContainEqual(expect.objectContaining({
      id: draft.id, ownerId: "alt",
    }))
  })

  it("keeps an explicit loadout owner across an external switch but rejects a deleted owner", async () => {
    const { useInventoryStore } = await import("@/stores/inventory")
    const { switchAccount, deleteAccount } = await import("@runtime/local-store.js")
    const inventory = useInventoryStore()
    await useAccountStore().load()
    await inventory.load()
    const draft = { id: "pinned", name: "原账号套装", agentId: "agent-a", driveDiscIdsBySlot: {} }
    await switchAccount("alt")
    await expect(inventory.saveLoadout(draft)).rejects.toThrow("账号")
    await expect(inventory.saveLoadout(draft, { ownerId: "default" })).resolves.toMatchObject({ ownerId: "default" })
    await deleteAccount("default")
    await expect(inventory.saveLoadout(draft, { ownerId: "default" })).rejects.toThrow("账号已不存在")
    expect((await loadUserDriveDiscStoreFresh()).driveDiscLoadouts.some((row: any) => row.id === draft.id)).toBe(false)
  })

  it("invalidates loads started during a switch if selection synchronization fails", async () => {
    const accounts = useAccountStore()
    await accounts.load()
    const previous = accounts.summary
    let resume!: (value: any) => void
    runtimeMocks.accountSummary.mockReturnValueOnce(new Promise(resolve => { resume = resolve }))
    const original = Storage.prototype.setItem
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === CURRENT_ACCOUNT_STORAGE_KEY) throw new DOMException("blocked")
      original.call(this, key, value)
    })
    try {
      const failed = expect(accounts.switchTo("alt")).rejects.toThrow("blocked")
      const delayed = accounts.load()
      await failed
      resume(previous)
      await delayed
      expect(accounts.loadState).toBe("error")
      await expect(accounts.ensureLoaded()).rejects.toThrow("blocked")
      expect(broadcastAppDataSync).not.toHaveBeenCalled()
    } finally {
      spy.mockRestore()
      await accounts.ensureLoaded()
    }
    expect(accounts.currentOwnerId).toBe("alt")
    expect(accounts.loadState).toBe("ready")
  })

  it("never writes a delayed summary over a second tab's switch", async () => {
    const accounts = useAccountStore()
    await accounts.load()
    const old = accounts.summary
    let resume!: (value: any) => void
    runtimeMocks.accountSummary.mockReturnValueOnce(new Promise(resolve => { resume = resolve }))
    const pending = accounts.load()
    const { switchAccount } = await import("@runtime/local-store.js")
    await switchAccount("alt")
    const write = vi.spyOn(Storage.prototype, "setItem")
    try {
      resume(old)
      await pending
      expect(write.mock.calls.some(([key]) => key === CURRENT_ACCOUNT_STORAGE_KEY)).toBe(false)
    } finally {
      write.mockRestore()
    }
    expect(accounts.currentOwnerId).toBe("alt")
    expect(localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY)).toBe("alt")
    await accounts.load()
    expect(accounts.currentOwnerId).toBe("alt")
  })

  it("does not let a stale load overwrite a newer account mutation", async () => {
    let resolveSummary: (value: any) => void = () => {}
    runtimeMocks.accountSummary.mockImplementationOnce(() => new Promise(resolve => { resolveSummary = resolve }))
    const accountStore = useAccountStore()
    const staleLoad = accountStore.ensureLoaded()

    await accountStore.rename("default", "myself")
    expect(accountStore.currentOwnerLabel).toBe("myself")

    resolveSummary({
      currentOwnerId: "default",
      owners: [{ id: "default", label: "过期名称" }, { id: "alt", label: "待删除账号" }],
    })
    await staleLoad

    expect(accountStore.loadState).toBe("ready")
    expect(accountStore.currentOwnerLabel).toBe("myself")
  })

  it("deletes inventory, Enka binding, and both configuration documents atomically", async () => {
    const accountStore = useAccountStore()
    await accountStore.load()
    await expect(accountStore.remove("default")).rejects.toThrow("Cannot delete the current account")
    await accountStore.remove("alt")
    expect(localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY)).toBe("default")

    const persisted = await loadUserDriveDiscStoreFresh()
    expect(persisted.owners.map((owner: any) => owner.id)).toEqual(["default"])
    expect(persisted.driveDiscs).toEqual([])
    expect(persisted.driveDiscLoadouts).toEqual([])
    expect(persisted.imports).toEqual([])
    expect(persisted.enkaImportState?.byOwner?.alt).toBeUndefined()
    expect(readBuildSelectionDocument().byOwner.alt).toBeUndefined()
    expect(readLegacySelectionDocument().byOwner.alt).toBeUndefined()
    expect(accountStore.currentOwnerId).toBe("default")
  })

  it("supports readFreshSummaryReadOnly without mutating shared selection keys and switches cleanly", async () => {
    const accountStore = useAccountStore()
    await accountStore.ensureLoaded()
    const write = vi.spyOn(Storage.prototype, "setItem")

    const fresh = await accountStore.readFreshSummaryReadOnly()
    expect(fresh.currentOwnerId).toBe("default")
    expect(write.mock.calls.some(([key]) => key === CURRENT_ACCOUNT_STORAGE_KEY)).toBe(false)
    write.mockRestore()

    await accountStore.switchTo("alt")
    expect(accountStore.currentOwnerId).toBe("alt")
  })
})
