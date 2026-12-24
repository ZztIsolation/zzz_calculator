import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { describe, expect, it, vi } from "vitest"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { useBuildStore } from "@/stores/build"
import DriveDiscImportUndo from "./DriveDiscImportUndo.vue"

const commit = vi.hoisted(() => vi.fn())
vi.mock("@runtime/drive-disc-import-transaction", async original => ({
  ...await original<typeof import("@runtime/drive-disc-import-transaction")>(),
  commitDriveDiscImportPlan: commit,
  previewLastDriveDiscImportUndo: async () => ({ ownerId: "default" }),
}))
vi.mock("naive-ui", async original => ({
  ...await original<typeof import("naive-ui")>(),
  useMessage: () => ({ success: vi.fn(), warning: vi.fn() }),
}))

describe("drive disc undo recovery", () => {
  it.each(["failed commit", "retry", "switch"])("keeps undo single-shot on %s", async scenario => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const accounts = useAccountStore()
    const catalog = useCatalogStore()
    const inventory = useInventoryStore()
    accounts.$patch({ loadState: "ready", summary: { currentOwnerId: "default" } })
    catalog.$patch({ loaded: true, catalog: {}, meta: {} })
    inventory.store = { currentOwnerId: "default", driveDiscImportState: {
      byOwner: { default: { undoJournal: { status: "committed", transactionId: "journal" } } },
    } }
    vi.spyOn(accounts, "load").mockResolvedValue(accounts.summary)
    vi.spyOn(catalog, "load").mockResolvedValue(undefined)
    const initialize = vi.spyOn(useBuildStore(), "initialize").mockImplementation(() => {})
    const load = vi.spyOn(inventory, "load").mockResolvedValueOnce("failed").mockRejectedValueOnce(new Error("read failed"))
    commit.mockReset()
    if (scenario === "failed commit") commit.mockRejectedValueOnce(new Error("write failed"))
    const wrapper = mount(DriveDiscImportUndo, { global: { plugins: [pinia], stubs: {
      ConfirmDialog: { props: ["show"], emits: ["confirm", "update:show"], template: '<button v-if="show" id="confirm" @click="$emit(\'confirm\')">确认</button>' },
    } } })
    try {
      await wrapper.get("button").trigger("click")
      await flushPromises()
      await wrapper.get("#confirm").trigger("click")
      await flushPromises()
      expect(commit).toHaveBeenCalledOnce()
      if (scenario === "failed commit") {
        expect(load).not.toHaveBeenCalled()
        expect(wrapper.find("#confirm").exists()).toBe(true)
        return
      }
      const retry = '[data-testid="undo-retry-refresh-btn"]'
      await wrapper.get(retry).trigger("click")
      await flushPromises()
      expect(wrapper.text()).toContain("页面刷新失败")
      let resolve!: (value: "loaded") => void
      load.mockImplementationOnce(() => new Promise(done => { resolve = done }))
      await wrapper.get(retry).trigger("click")
      if (scenario === "switch") {
        accounts.summary = { currentOwnerId: "other" }
        accounts.summary = { currentOwnerId: "default" }
      }
      resolve("loaded")
      await flushPromises()
      expect(initialize).toHaveBeenCalledTimes(scenario === "switch" ? 0 : 1)
      expect(wrapper.emitted("undone") ?? []).toHaveLength(scenario === "switch" ? 0 : 1)
      expect(commit).toHaveBeenCalledOnce()
    } finally {
      wrapper.unmount()
    }
  })
})
