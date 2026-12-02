import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import { createPinia, setActivePinia } from "pinia"
import { hasPendingCaptureImport, useDriveCaptureStore } from "./drive-capture"
import { useAccountStore } from "./account"
import { useCatalogStore } from "./catalog"
import { useInventoryStore } from "./inventory"
import * as localStore from "@runtime/local-store.js"
import { loadUserDriveDiscStoreFresh, saveUserDriveDiscStore } from "@runtime/local-store.js"
import { commitDriveDiscImportPlan, previewLastDriveDiscImportUndo } from "@runtime/drive-disc-import-transaction"
import fixture from "../../../tests/fixtures/drive-capture-v1.json"

let task: any
let requests: any[]
const base = () => ({ version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "主账号" }, { id: "alt", label: "小号" }], driveDiscs: [], driveDiscLoadouts: [], imports: [] })
const copy = (value: any) => JSON.parse(JSON.stringify(value))

beforeEach(async () => {
  setActivePinia(createPinia())
  localStorage.clear()
  await saveUserDriveDiscStore(base())
  await useAccountStore().load()
  useCatalogStore().catalog = { driveDiscSets: [{ id: "woodpecker_electro" }] } as any
  requests = []
  task = { id: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", ownerId: "default", ownerLabel: "主账号", declaredUid: "", uidSkipped: true, phase: "ready", discCount: 1, round: 1 }
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: any) => {
    requests.push({ url, init })
    if (init?.method === "POST" && url === "/api/drive-capture") task = { ...task, ...JSON.parse(init.body), phase: "waiting_login" }
    return { ok: true, json: async () => ({ ok: true, available: true, task: copy(task), payload: copy(fixture) }) }
  }))
})
afterEach(() => vi.unstubAllGlobals())

describe("capture browser import transaction", () => {
  it("automatically overwrites only a newly started task, including after reopening", async () => {
    const historical = useDriveCaptureStore()
    await historical.refreshAndImport()
    expect((await loadUserDriveDiscStoreFresh()).imports).toHaveLength(0)
    await historical.start("default", "")
    expect(hasPendingCaptureImport()).toBe(true)
    const old = { ...copy(fixture.driveDiscs[0]), id: "missing-from-export", ownerId: "default", source: { type: "manual" } }
    const other = { ...old, ownerId: "alt" }
    await saveUserDriveDiscStore({ ...base(), driveDiscs: [old, other] })
    setActivePinia(createPinia())
    await useAccountStore().load()
    useCatalogStore().catalog = { driveDiscSets: [{ id: "woodpecker_electro" }] } as any
    const reopened = useDriveCaptureStore()
    task.phase = "ready"
    await reopened.refresh()
    expect((await loadUserDriveDiscStoreFresh()).imports).toHaveLength(0)
    await Promise.all([reopened.refreshAndImport(), reopened.refreshAndImport()])
    expect(reopened.imported).toBe(true)
    expect(hasPendingCaptureImport()).toBe(false)
    const saved = await loadUserDriveDiscStoreFresh()
    expect(saved.imports).toHaveLength(1)
    expect(saved.driveDiscs.map((row: any) => [row.ownerId, row.id])).toEqual(expect.arrayContaining([
      ["alt", old.id], ["default", fixture.driveDiscs[0].id],
    ]))
    expect(saved.driveDiscs).toHaveLength(2)
    const reads = vi.spyOn(localStore, "loadUserDriveDiscStoreFresh")
    try {
      await reopened.refreshAndImport()
      await reopened.refresh()
      expect(reads).not.toHaveBeenCalled()
    } finally { reads.mockRestore() }
  })

  it("waits for the original account and clears authorization on a terminal failure", async () => {
    const store = useDriveCaptureStore()
    await store.start("default", "")
    task.phase = "ready"
    await useAccountStore().switchTo("alt")
    await store.refreshAndImport()
    expect((await loadUserDriveDiscStoreFresh()).imports).toHaveLength(0)
    expect(hasPendingCaptureImport()).toBe(true)
    await useAccountStore().switchTo("default")
    await store.refreshAndImport()
    expect(store.imported).toBe(true)
    task = { ...task, id: "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb" }
    await store.start("alt", "")
    task.phase = "failed"
    await store.refreshAndImport()
    expect(hasPendingCaptureImport()).toBe(false)
  })

  it("resumes after switching back when the account changes while building the import", async () => {
    const store = useDriveCaptureStore()
    const inventory = useInventoryStore()
    const plan = inventory.createFrozenImportPlan.bind(inventory)
    await store.start("default", "")
    task.phase = "ready"
    vi.spyOn(inventory, "createFrozenImportPlan").mockImplementationOnce(async draft => {
      const frozen = await plan(draft)
      await useAccountStore().switchTo("alt")
      return frozen
    })
    await store.refreshAndImport()
    expect((await loadUserDriveDiscStoreFresh()).imports).toHaveLength(0)
    await useAccountStore().switchTo("default")
    await store.refreshAndImport()
    expect(store.imported).toBe(true)
  })

  it("honors discarding the pending task and does not retry an invalid result every poll", async () => {
    const store = useDriveCaptureStore()
    await store.start("default", "")
    task.phase = "ready"
    task.discCount = 7
    await expect(store.refreshAndImport()).rejects.toThrow()
    const resultRequests = () => requests.filter(row => row.url.endsWith("/result")).length
    expect(resultRequests()).toBe(1)
    await store.refreshAndImport()
    expect(resultRequests()).toBe(1)
    store.discardPendingImport()
    expect(hasPendingCaptureImport()).toBe(false)
    task.discCount = 1
    await store.refreshAndImport()
    expect((await loadUserDriveDiscStoreFresh()).imports).toHaveLength(0)
  })

  it("loads the catalog when recovering on a page that has never opened the calculator", async () => {
    const store = useDriveCaptureStore()
    const catalog = useCatalogStore()
    catalog.invalidate()
    await store.start("default", "")
    const originalFetch = vi.mocked(fetch).getMockImplementation()!
    vi.mocked(fetch).mockImplementation(async (input, init) => String(input) === "/api/catalog"
      ? new Response(JSON.stringify({ agents: [], wEngines: [], driveDiscSets: [{ id: "woodpecker_electro" }] }))
      : originalFetch(input, init))
    task.phase = "ready"
    await store.refreshAndImport()
    expect(store.imported).toBe(true)
    expect(catalog.driveDiscSets.some((set: any) => set.id === "woodpecker_electro")).toBe(true)
  })

  it.each([["NetworkError", true], ["QuotaExceededError", false]] as const)(
    "handles a %s error from the storage transaction after confirming",
    async (errorName, recoverable) => {
      const store = useDriveCaptureStore()
      await store.start("default", "")
      task.phase = "ready"
      vi.spyOn(useInventoryStore(), "commitFrozenImport").mockRejectedValueOnce(new DOMException("storage fault", errorName))
      await expect(store.refreshAndImport()).rejects.toThrow("storage fault")
      expect(Number.isFinite(store.retryAfter)).toBe(recoverable)
      expect(store.imported).toBe(false)
      if (recoverable) {
        const now = vi.spyOn(Date, "now").mockReturnValue(store.retryAfter + 1)
        try { await store.refreshAndImport() } finally { now.mockRestore() }
        expect(store.imported).toBe(true)
      }
    },
  )

  it("ignores a status request that returns after a new task has started", async () => {
    const store = useDriveCaptureStore()
    const prior = copy(task)
    let deliver!: () => void
    vi.mocked(fetch).mockImplementationOnce(() => new Promise<Response>(resolve => {
      deliver = () => resolve({ ok: true, json: async () => ({ ok: true, available: true, task: prior }) } as Response)
    }))
    const previousRefresh = store.refresh()
    task = { ...task, id: "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb" }
    await store.start("default", "")
    deliver()
    await previousRefresh
    expect(store.task.id).toBe(task.id)
    expect(hasPendingCaptureImport()).toBe(true)
  })

  it("skips UID and freezes the selected owner", async () => {
    const store = useDriveCaptureStore()
    await store.start("alt", "")
    expect(store.task.ownerId).toBe("alt")
    expect(store.task.declaredUid).toBe("")
    expect(requests[0].init.headers["X-ZZZ-Local-Request"]).toBe("1")
    await useAccountStore().switchTo("default")
    expect(store.task.ownerId).toBe("alt")
    expect(store.ownerProblem).toContain("切换")
  })
  it("requires acknowledgement of a different declared UID", async () => {
    const store = useDriveCaptureStore()
    localStorage.setItem("zzz-calculator.capture-uid.v1", JSON.stringify({ default: "1234" }))
    await expect(store.start("default", "5678")).rejects.toThrow("不同")
    expect(requests).toHaveLength(0)
    await store.start("default", "5678", true)
    expect(store.declaredUid("default")).toBe("5678")
    expect(store.task.verifiedUid).toBeUndefined()
  })
  it("commits, reads back on refresh and does not duplicate after adding a UID", async () => {
    const store = useDriveCaptureStore()
    await store.refresh(); await store.preview()
    expect(store.plan.preview.summary.added).toBe(1)
    expect(store.draft.options.removeMissing).toBe(false)
    expect(store.plan.requireCurrentOwner).toBe(true)
    await store.confirm()
    expect(store.imported).toBe(true)
    expect((await loadUserDriveDiscStoreFresh()).driveDiscs).toHaveLength(1)
    store.importedTaskId = ""
    await store.refresh()
    expect(store.imported).toBe(true)
    task = { ...task, id: "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb", declaredUid: "123456789" }
    await store.refresh(); await store.preview()
    expect(store.plan.preview.summary.added).toBe(0)
    await store.confirm()
    expect((await loadUserDriveDiscStoreFresh()).driveDiscs).toHaveLength(1)
  })
  it.each(["merge", "overwrite"] as const)("blocks switched/deleted owners before and after preview (%s)", async mode => {
    const store = useDriveCaptureStore()
    await store.refresh()
    store.importMode = mode
    await store.refresh()
    await useAccountStore().switchTo("alt")
    await expect(store.preview()).rejects.toThrow("切回")
    await useAccountStore().switchTo("default")
    await store.preview()
    await useAccountStore().switchTo("alt")
    await expect(store.confirm()).rejects.toThrow("切回")
    expect((await loadUserDriveDiscStoreFresh()).driveDiscs).toHaveLength(0)
    await useAccountStore().remove("default")
    await expect(store.preview()).rejects.toThrow("删除")
  })
  it.each(["merge", "overwrite"] as const)("invalidates a stale preview without discarding the capture (%s)", async mode => {
    const store = useDriveCaptureStore()
    await store.refresh()
    store.importMode = mode
    await store.refresh(); await store.preview()
    const current = await loadUserDriveDiscStoreFresh()
    current.driveDiscs.push({ ...copy(fixture.driveDiscs[0]), id: "unrelated-disc", ownerId: "default", level: 12 })
    await saveUserDriveDiscStore(current)
    await expect(store.confirm()).rejects.toThrow("变化")
    expect(store.plan).toBeNull()
    expect(store.task.phase).toBe("ready")
    expect(store.imported).toBe(false)
  })
  it.each(["merge", "overwrite"] as const)("retains the capture and never claims success after a commit failure (%s)", async mode => {
    const store = useDriveCaptureStore()
    await store.refresh()
    store.importMode = mode
    await store.refresh(); await store.preview()
    vi.spyOn(useInventoryStore(), "commitFrozenImport").mockRejectedValueOnce(new Error("disk full"))
    await expect(store.confirm()).rejects.toThrow("disk full")
    expect(store.imported).toBe(false)
    expect(store.task.phase).toBe("ready")
    expect((await loadUserDriveDiscStoreFresh()).driveDiscs).toHaveLength(0)
  })
  it("rejects a result for another frozen owner", async () => {
    const store = useDriveCaptureStore()
    await store.refresh()
    task.ownerId = "alt"
    await expect(store.preview()).rejects.toThrow("不一致")
    expect(store.plan).toBeNull()
  })
  it("previews full capture replacement, clears deleted references and can undo the confirmed overwrite", async () => {
    const old = { ...copy(fixture.driveDiscs[0]), id: "scanner-old", ownerId: "default", source: { type: "zzz-scanner", sequence: 7 } }
    const missing = { ...copy(old), id: "manual-missing", level: 12, source: { type: "manual" } }
    const other = { ...copy(old), id: "other-disc", ownerId: "alt" }
    const initial = { ...base(), driveDiscs: [old, missing, other], driveDiscLoadouts: [
      { id: "main-loadout", ownerId: "default", driveDiscIdsBySlot: { 6: old.id } },
      { id: "alt-loadout", ownerId: "alt", driveDiscIdsBySlot: { 6: other.id } },
    ] }
    await saveUserDriveDiscStore(initial)
    const before = await loadUserDriveDiscStoreFresh()
    const store = useDriveCaptureStore()
    await store.refresh(); await store.preview()
    expect(store.importMode).toBe("merge")
    expect(store.plan.hasUnresolvedConflicts).toBe(true)
    const mergePlan = store.plan
    await store.setImportMode("overwrite")
    expect(store.plan).not.toBe(mergePlan)
    expect(store.plan.preview.captureOverwrite).toBe(true)
    expect(store.draft.options.removeMissing).toBe(true)
    expect(store.plan.preview.currentCount).toBe(2)
    expect(store.plan.preview.nextCount).toBe(1)
    expect(store.plan.summary.removed).toBe(2)
    expect(store.plan.hasUnresolvedConflicts).toBe(false)
    expect(await loadUserDriveDiscStoreFresh()).toEqual(before)
    await store.confirm()
    const persisted = await loadUserDriveDiscStoreFresh()
    expect(persisted.driveDiscs.filter((disc: any) => disc.ownerId === "default").map((disc: any) => disc.id)).toEqual([fixture.driveDiscs[0].id])
    expect(persisted.driveDiscs.find((disc: any) => disc.id === other.id)).toEqual(before.driveDiscs.find((disc: any) => disc.id === other.id))
    expect(persisted.driveDiscLoadouts.find((row: any) => row.id === "main-loadout").driveDiscIdsBySlot).toEqual({})
    expect(persisted.driveDiscLoadouts.find((row: any) => row.id === "alt-loadout")).toEqual(before.driveDiscLoadouts.find((row: any) => row.id === "alt-loadout"))
    const undo = await previewLastDriveDiscImportUndo("default")
    await commitDriveDiscImportPlan(undo)
    const restored = await loadUserDriveDiscStoreFresh()
    expect(restored.driveDiscs).toEqual(before.driveDiscs)
    expect(restored.driveDiscLoadouts).toEqual(before.driveDiscLoadouts)
  })
  it("keeps a failed mode-change preview uncommittable and resets the mode for a new capture", async () => {
    const store = useDriveCaptureStore()
    await store.refresh(); await store.preview()
    vi.spyOn(useInventoryStore(), "createFrozenImportPlan").mockRejectedValueOnce(new Error("preview failed"))
    await expect(store.setImportMode("overwrite")).rejects.toThrow("preview failed")
    expect(store.plan).toBeNull()
    expect(store.draft).toBeNull()
    expect((await loadUserDriveDiscStoreFresh()).driveDiscs).toHaveLength(0)
    await store.setImportMode("merge")
    expect(store.plan.preview.captureOverwrite).toBe(false)
    await store.setImportMode("overwrite")
    task = { ...task, id: "cccccccc-cccc-4ccc-cccc-cccccccccccc" }
    await store.refresh()
    expect(store.importMode).toBe("merge")
    expect(store.plan).toBeNull()
  })

})
