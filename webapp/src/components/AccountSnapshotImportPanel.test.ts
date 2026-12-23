import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import AccountSnapshotImportPanel from "@/components/AccountSnapshotImportPanel.vue"
import { useInventoryStore } from "@/stores/inventory"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"

const messageMock = vi.hoisted(() => ({
  info: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}))

const transactionMock = vi.hoisted(() => ({
  planAccountSnapshotImport: vi.fn(),
  applyAccountSnapshotImportPlan: vi.fn(),
  exportCurrentAccountSnapshot: vi.fn(),
}))

vi.mock("@runtime/account-snapshot-import-transaction", () => transactionMock)

vi.mock("naive-ui", () => ({
  NAlert: {
    props: ["title", "type"],
    template: "<aside role=\"alert\"><strong>{{ title }}</strong><slot /></aside>",
  },
  NButton: {
    props: ["disabled", "loading"],
    emits: ["click"],
    template: "<button type=\"button\" :disabled=\"disabled\" @click=\"$emit('click', $event)\"><slot name=\"icon\" /><slot /></button>",
  },
  NCard: {
    template: "<div class=\"n-card\"><slot /></div>",
  },
  NCheckbox: {
    props: ["checked", "disabled"],
    emits: ["update:checked"],
    template: "<label><input type=\"checkbox\" :checked=\"checked\" :disabled=\"disabled\" @change=\"$emit('update:checked', $event.target.checked)\"><slot /></label>",
  },
  NInput: {
    props: ["value", "disabled", "placeholder"],
    emits: ["update:value"],
    template: "<textarea :value=\"value\" :disabled=\"disabled\" :placeholder=\"placeholder\" @input=\"$emit('update:value', $event.target.value)\" />",
  },
  NTag: {
    template: "<span><slot /></span>",
  },
  useMessage: () => messageMock,
}))

describe("AccountSnapshotImportPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  function mountPanel(props: Record<string, unknown> = {}) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const catalogStore = useCatalogStore(pinia)
    catalogStore.$patch({
      catalog: { driveDiscSets: [] },
      meta: {
        agents: [{ id: "soldier_11", name: { zhCN: "11号" }, images: { portrait: "/assets/agents/soldier_11.webp" } }],
        teammateCombatBuffGroups: [{ id: "yaojiayin", name: { zhCN: "耀嘉音" }, images: { icon: "/assets/agents/yaojiayin.png" } }],
        wEngines: [{ id: "hailfall_star_palace", name: { zhCN: "霰落星殿" } }],
      },
    })
    const accountStore = useAccountStore(pinia)
    accountStore.$patch({
      loadState: "ready",
      summary: {
        currentOwnerId: "default",
        owners: [
          { id: "default", label: "主账号" },
          { id: "alt", label: "小号" },
        ],
      },
    })

    return { wrapper: mount(AccountSnapshotImportPanel, {
      props: { showUndo: false, ...props },
      global: { plugins: [pinia] },
    }), accountStore }
  }

  it("hides the paste textarea by default, avoids technical jargon in copy, and formats preview diffs cleanly", async () => {
    transactionMock.planAccountSnapshotImport.mockResolvedValue({
      hasChanges: true,
      preview: {
        includeDriveDiscs: true,
        driveDiscs: { currentCount: 10, nextCount: 12, summary: { added: 2, updated: 0, skipped: 10, removed: 0 } },
        allMappedAgents: [
          { agentId: "soldier_11", agentGameId: 1041, agentName: "11号", teammateOnly: false },
          { agentId: "yaojiayin", agentGameId: 1311, agentName: "耀嘉音", teammateOnly: true },
        ],
        agents: [
          {
            agentId: "soldier_11",
            agentName: "11号",
            teammateOnly: false,
            hasChanges: true,
            changes: [
              { field: "wEngineId", label: "音擎", before: "未设置", after: "hailfall_star_palace" },
              { field: "skillLevels", label: "技能等级", before: "未设置", after: "{\"basic\":13,\"special\":14}" },
            ],
          },
          {
            agentId: "yaojiayin",
            agentName: "耀嘉音",
            teammateOnly: true,
            hasChanges: true,
            changes: [
              { field: "cinemaLevel", label: "影画", before: "未导入", after: "2 影" },
            ],
          },
        ],
        skippedAgents: [],
        warnings: [],
        hasChanges: true,
      },
    })

    const { wrapper } = mountPanel()
    expect(wrapper.text()).toContain("单账号数据文件（JSON）")
    expect(wrapper.text()).not.toContain("zzz-calculator-account-snapshot")
    expect(wrapper.text()).not.toContain("游戏数字 ID")
    expect(wrapper.find('textarea[aria-label="账号快照 JSON 内容"]').exists()).toBe(false)

    await wrapper.get('[data-testid="snapshot-toggle-paste"]').trigger("click")
    const textarea = wrapper.get('textarea[aria-label="账号快照 JSON 内容"]')
    await textarea.setValue(JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1, driveDiscs: [], agents: [] }))
    const previewBtn = wrapper.findAll("button").find(btn => btn.text().includes("解析预览"))!
    await previewBtn.trigger("click")
    await flushPromises()

    const previewText = wrapper.get('[data-testid="snapshot-preview"]').text()
    expect(previewText).toContain("11号")
    expect(previewText).toContain("耀嘉音")
    expect(previewText).toContain("队友联动")
    expect(previewText).toContain("霰落星殿")
    expect(previewText).toContain("普攻 13 · 特殊 14")
    expect(previewText).not.toContain("hailfall_star_palace")
    expect(previewText).not.toContain('{"basic":13')
    expect(previewText).not.toContain("#1041")
    expect(transactionMock.planAccountSnapshotImport).toHaveBeenCalledWith(expect.objectContaining({
      ownerId: "default",
      requireCurrentOwner: true,
    }))
    wrapper.unmount()
  })

  it.each(["write failure", "switch", "unmount"])("ignores stale snapshot work on %s", async scenario => {
    transactionMock.planAccountSnapshotImport.mockResolvedValueOnce({
      ownerId: "default", hasChanges: true,
      preview: { includeDriveDiscs: true, driveDiscs: { summary: { added: 1 } }, agents: [], hasChanges: true },
    })
    if (scenario === "write failure") transactionMock.applyAccountSnapshotImportPlan.mockRejectedValueOnce(new Error("写入中断"))
    else transactionMock.applyAccountSnapshotImportPlan.mockResolvedValueOnce({ isNoop: false })
    const { wrapper, accountStore } = mountPanel({
      initialText: JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1, driveDiscs: [{ id: "d1" }], agents: [] }),
    })
    await flushPromises()
    const { useBuildStore } = await import("@/stores/build")
    const init = vi.spyOn(useBuildStore(), "initialize")
    vi.spyOn(accountStore, "load").mockResolvedValue(accountStore.summary)
    let finish!: (value: "loaded") => void
    const read = vi.spyOn(useInventoryStore(), "load").mockImplementationOnce(() => new Promise(done => { finish = done }))
    await wrapper.get('[data-testid="snapshot-confirm-import-btn"]').trigger("click")
    await flushPromises()
    if (scenario === "write failure") {
      expect(read).not.toHaveBeenCalled()
      expect(wrapper.text()).toContain("写入中断")
    } else {
      if (scenario === "switch") {
        accountStore.summary = { currentOwnerId: "alt" }
        accountStore.summary = { currentOwnerId: "default" }
      } else wrapper.unmount()
      finish("loaded")
      await flushPromises()
    }
    expect(init).not.toHaveBeenCalled()
    expect(wrapper.emitted("imported")).toBeUndefined()
    expect(transactionMock.applyAccountSnapshotImportPlan).toHaveBeenCalledOnce()
    if (scenario !== "unmount") wrapper.unmount()
  })

  it("warns after a committed snapshot if the fresh inventory read failed", async () => {
    transactionMock.planAccountSnapshotImport.mockResolvedValueOnce({
      ownerId: "default", hasChanges: true,
      preview: { includeDriveDiscs: true, driveDiscs: { summary: { added: 1 } }, agents: [], hasChanges: true },
    })
    transactionMock.applyAccountSnapshotImportPlan.mockResolvedValueOnce({ isNoop: false })
    const { wrapper, accountStore } = mountPanel({
      initialText: JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1, driveDiscs: [{ id: "d1" }], agents: [] }),
    })
    await flushPromises()
    const inventory = useInventoryStore()
    vi.spyOn(accountStore, "load").mockResolvedValue(accountStore.summary)
    vi.spyOn(inventory, "load").mockImplementationOnce(async () => { inventory.error = "read failed" })
    await wrapper.get('[data-testid="snapshot-confirm-import-btn"]').trigger("click")
    await flushPromises()
    expect(transactionMock.applyAccountSnapshotImportPlan).toHaveBeenCalledOnce()
    expect(messageMock.success).not.toHaveBeenCalled()
    expect(messageMock.warning).toHaveBeenCalledWith(expect.stringContaining("刷新失败"))
    expect(wrapper.emitted("imported")).toBeUndefined()
    expect(wrapper.emitted("busyChange")?.at(-1)).toEqual([false])
    inventory.error = ""
    vi.mocked(inventory.load).mockResolvedValueOnce("loaded")
    const retry = wrapper.findAll("button").find(b => b.text() === "重新加载")
    expect(retry).toBeTruthy()
    await retry!.trigger("click")
    await flushPromises()
    expect(transactionMock.applyAccountSnapshotImportPlan).toHaveBeenCalledOnce()
    expect(wrapper.emitted("imported")).toHaveLength(1)
    wrapper.unmount()
  })

  it("enforces requireCurrentOwner on confirm and rebuilds preview when active account changes", async () => {
    const planFor = (ownerId: string) => ({
      ownerId,
      hasChanges: true,
      preview: {
        includeDriveDiscs: true,
        driveDiscs: { currentCount: 0, nextCount: 1, summary: { added: 1, updated: 0, skipped: 0, removed: 0 } },
        allMappedAgents: [],
        agents: [],
        skippedAgents: [],
        warnings: [],
        hasChanges: true,
      },
    })
    transactionMock.planAccountSnapshotImport
      .mockResolvedValueOnce(planFor("default"))
      .mockResolvedValueOnce(planFor("alt"))
    transactionMock.applyAccountSnapshotImportPlan.mockResolvedValue({ isNoop: false })

    const { wrapper, accountStore } = mountPanel({
      initialText: JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1, driveDiscs: [{ id: "d1" }], agents: [] }),
    })
    await flushPromises()
    expect(transactionMock.planAccountSnapshotImport).toHaveBeenCalledTimes(1)

    // Switch account while preview is open -> must invalidate stale plan and replan for "alt"
    accountStore.$patch({
      summary: {
        currentOwnerId: "alt",
        owners: [
          { id: "default", label: "主账号" },
          { id: "alt", label: "小号" },
        ],
      },
    })
    await flushPromises()
    expect(transactionMock.planAccountSnapshotImport).toHaveBeenCalledTimes(2)
    expect(transactionMock.planAccountSnapshotImport).toHaveBeenLastCalledWith(expect.objectContaining({
      ownerId: "alt",
      requireCurrentOwner: true,
    }))

    await wrapper.get('[data-testid="snapshot-confirm-import-btn"]').trigger("click")
    await flushPromises()
    expect(transactionMock.applyAccountSnapshotImportPlan).toHaveBeenCalledWith(
      expect.objectContaining({ ownerId: "alt" }),
      { requireCurrentOwner: true },
    )
    wrapper.unmount()
  })

  it("restores all changed agents via 仅选有变更 even after clicking 全不选", async () => {
    const allMappedAgents = [
      { agentId: "soldier_11", agentGameId: 1041, agentName: "11号", teammateOnly: false },
      { agentId: "yaojiayin", agentGameId: 1311, agentName: "耀嘉音", teammateOnly: true },
    ]
    const changedSoldier = {
      agentId: "soldier_11",
      agentName: "11号",
      teammateOnly: false,
      hasChanges: true,
      changes: [{ field: "wEngineId", label: "音擎", before: "未设置", after: "hailfall_star_palace" }],
    }
    const unchangedYao = {
      agentId: "yaojiayin",
      agentName: "耀嘉音",
      teammateOnly: true,
      hasChanges: false,
      changes: [],
    }
    transactionMock.planAccountSnapshotImport.mockImplementation(async ({ selectedAgentIds }: any) => {
      const selected = selectedAgentIds == null
        ? ["soldier_11", "yaojiayin"]
        : selectedAgentIds
      const agents = [changedSoldier, unchangedYao].filter(item => selected.includes(item.agentId))
      const hasChanges = agents.some(item => item.hasChanges)
      return {
        ownerId: "default",
        hasChanges,
        preview: {
          includeDriveDiscs: false,
          driveDiscs: { currentCount: 0, nextCount: 0, summary: { added: 0, updated: 0, skipped: 0, removed: 0 } },
          allMappedAgents,
          agents,
          skippedAgents: [],
          warnings: [],
          hasChanges,
        },
      }
    })

    const { wrapper } = mountPanel({
      initialText: JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1, agents: [] }),
    })
    await flushPromises()
    expect(wrapper.get('[data-testid="snapshot-preview"]').text()).toContain("已选 2 / 2 个")

    const clearBtn = wrapper.findAll("button").find(btn => btn.text().trim() === "全不选")!
    await clearBtn.trigger("click")
    await flushPromises()
    expect(wrapper.get('[data-testid="snapshot-preview"]').text()).toContain("已选 0 / 2 个")
    expect(wrapper.get('[data-testid="snapshot-confirm-import-btn"]').attributes("disabled")).toBeDefined()

    const changedOnlyBtn = wrapper.findAll("button").find(btn => btn.text().trim() === "仅选有变更")!
    await changedOnlyBtn.trigger("click")
    await flushPromises()
    expect(wrapper.get('[data-testid="snapshot-preview"]').text()).toContain("已选 1 / 2 个")
    expect(transactionMock.planAccountSnapshotImport).toHaveBeenLastCalledWith(expect.objectContaining({
      selectedAgentIds: ["soldier_11"],
    }))
    expect(wrapper.get('[data-testid="snapshot-confirm-import-btn"]').attributes("disabled")).toBeUndefined()
    wrapper.unmount()
  })

  it("invalidates stale plans on text edit or async option replans and resets removeMissing on new file", async () => {
    const planWith = (ownerId: string, removed: number) => ({
      ownerId,
      hasChanges: true,
      preview: {
        includeDriveDiscs: true,
        driveDiscs: { currentCount: 2, nextCount: 2 - removed, summary: { added: 0, updated: 1, skipped: 1, removed } },
        allMappedAgents: [],
        agents: [],
        skippedAgents: [],
        warnings: [],
        hasChanges: true,
      },
    })
    let resolveSlowReplan!: (value: any) => void
    transactionMock.planAccountSnapshotImport
      .mockResolvedValueOnce(planWith("default", 0))
      .mockImplementationOnce(() => new Promise(resolve => { resolveSlowReplan = resolve }))
      .mockResolvedValueOnce(planWith("alt", 0))
      .mockResolvedValueOnce(planWith("alt", 0))

    const { wrapper, accountStore } = mountPanel({
      initialText: JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1, driveDiscs: [{ id: "d1" }], agents: [] }),
    })
    await flushPromises()

    // 1. Toggle removeMissing -> immediately invalidates old plan while replanning
    const checkboxes = wrapper.findAll('input[type="checkbox"]')
    const removeMissingBox = checkboxes[1]
    await removeMissingBox.setValue(true)
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-testid="snapshot-confirm-import-btn"]').attributes("disabled")).toBeDefined()
    await wrapper.get('[data-testid="snapshot-confirm-import-btn"]').trigger("click")
    expect(transactionMock.applyAccountSnapshotImportPlan).not.toHaveBeenCalled()

    // 2. Switching account while slow replan is in-flight starts a newer generation and resets removeMissing
    accountStore.$patch({
      summary: {
        currentOwnerId: "alt",
        owners: [
          { id: "default", label: "主账号" },
          { id: "alt", label: "小号" },
        ],
      },
    })
    await flushPromises()
    expect(transactionMock.planAccountSnapshotImport).toHaveBeenLastCalledWith(expect.objectContaining({
      ownerId: "alt",
      removeMissing: false,
    }))

    // Resolving the stale slow replan out of order must not overwrite the newer plan
    resolveSlowReplan(planWith("default", 2))
    await flushPromises()
    expect(wrapper.get('[data-testid="snapshot-preview"]').text()).not.toContain("移除 2")

    // 3. Editing JSON text immediately clears the current plan so stale preview cannot be submitted
    const textarea = wrapper.get('textarea[aria-label="账号快照 JSON 内容"]')
    await textarea.setValue('{"format":"zzz-calculator-account-snapshot","version":1,"driveDiscs":[],"agents":[],"edited":true}')
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-testid="snapshot-preview"]').exists()).toBe(false)

    // Re-parsing builds a fresh plan with removeMissing reset to false
    const previewBtn = wrapper.findAll("button").find(btn => btn.text().includes("解析预览"))!
    await previewBtn.trigger("click")
    await flushPromises()
    expect(wrapper.find('[data-testid="snapshot-preview"]').exists()).toBe(true)
    expect(transactionMock.planAccountSnapshotImport).toHaveBeenLastCalledWith(expect.objectContaining({
      ownerId: "alt",
      removeMissing: false,
    }))
    wrapper.unmount()
  })

  it("shows clear Chinese guidance to settings when a personal-backup JSON is pasted instead of an account snapshot", async () => {
    const { wrapper } = mountPanel()
    await wrapper.get('[data-testid="snapshot-toggle-paste"]').trigger("click")
    const textarea = wrapper.get('textarea[aria-label="账号快照 JSON 内容"]')
    await textarea.setValue(JSON.stringify({
      format: "zzz-calculator-personal-backup",
      version: 1,
      storage: {},
    }))
    const previewBtn = wrapper.findAll("button").find(btn => btn.text().includes("解析预览"))!
    await previewBtn.trigger("click")
    await flushPromises()

    expect(transactionMock.planAccountSnapshotImport).not.toHaveBeenCalled()
    const guidance = wrapper.get('[data-testid="snapshot-wrong-entry-guidance"]')
    expect(guidance.text()).toContain("完整个人备份")
    expect(guidance.text()).toContain("设置页")
    expect(wrapper.get('[data-testid="snapshot-wrong-entry-action"]').text()).toContain("前往完整备份恢复")
    wrapper.unmount()
  })

  it("disables removeMissing for 0-disc snapshots and keeps the options bar visible after replan errors so users can recover", async () => {
    transactionMock.planAccountSnapshotImport
      .mockResolvedValueOnce({
        ownerId: "default",
        hasChanges: true,
        preview: {
          includeDriveDiscs: true,
          driveDiscs: { currentCount: 5, nextCount: 5, summary: { added: 0, updated: 0, skipped: 0, removed: 0 } },
          allMappedAgents: [],
          agents: [],
          skippedAgents: [],
          warnings: [],
          hasChanges: true,
        },
      })
      .mockRejectedValueOnce(Object.assign(
        new Error("快照不含任何驱动盘，已阻止覆盖移除现有库存。"),
        { code: "ACCOUNT_SNAPSHOT_EMPTY_OVERWRITE_REJECTED" },
      ))
      .mockResolvedValueOnce({
        ownerId: "default",
        hasChanges: true,
        preview: {
          includeDriveDiscs: false,
          driveDiscs: { currentCount: 5, nextCount: 5, summary: { added: 0, updated: 0, skipped: 0, removed: 0 } },
          allMappedAgents: [],
          agents: [],
          skippedAgents: [],
          warnings: [],
          hasChanges: true,
        },
      })

    const { wrapper } = mountPanel({
      initialText: JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1, driveDiscs: [], agents: [] }),
    })
    await flushPromises()

    // 0-disc snapshot disables removeMissing checkbox and displays concise Chinese reason
    const checkboxes = wrapper.findAll('input[type="checkbox"]')
    expect(checkboxes).toHaveLength(2)
    expect(checkboxes[1]!.attributes("disabled")).toBeDefined()
    expect(wrapper.get('[data-testid="snapshot-empty-discs-hint"]').text()).toContain("0 张驱动盘")

    // Triggering a replan that throws still keeps snapshot-options-bar visible so user can toggle options to recover
    await checkboxes[0]!.setValue(false)
    await flushPromises()
    expect(wrapper.find('[data-testid="snapshot-preview"]').exists()).toBe(false)
    expect(wrapper.find('[role="alert"]').text()).toContain("阻止覆盖移除")
    expect(wrapper.find('[data-testid="snapshot-options-bar"]').exists()).toBe(true)

    await wrapper.findAll('input[type="checkbox"]')[0]!.setValue(true)
    await flushPromises()
    expect(wrapper.find('[data-testid="snapshot-preview"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it("emits navigateGuidance instead of calling router.push when parent handles guidance", async () => {
    const onNavigateGuidance = vi.fn()
    const { wrapper } = mountPanel({ onNavigateGuidance })
    await wrapper.get('[data-testid="snapshot-toggle-paste"]').trigger("click")
    await wrapper.get('textarea[aria-label="账号快照 JSON 内容"]').setValue(JSON.stringify({ drive_discs: [] }))
    const previewBtn = wrapper.findAll("button").find(btn => btn.text().includes("解析预览"))!
    await previewBtn.trigger("click")
    await flushPromises()

    await wrapper.get('[data-testid="snapshot-wrong-entry-action"]').trigger("click")
    expect(onNavigateGuidance).toHaveBeenCalledWith("/discs")
    wrapper.unmount()
  })

  it("guards snapshot readback retry against reentry and reports repeated refresh failures", async () => {
    transactionMock.planAccountSnapshotImport.mockResolvedValue({
      ownerId: "default",
      hasChanges: true,
      preview: {
        includeDriveDiscs: true,
        driveDiscs: { currentCount: 0, nextCount: 1, summary: { added: 1, updated: 0, skipped: 0, removed: 0 } },
        allMappedAgents: [],
        agents: [],
        skippedAgents: [],
        warnings: [],
        hasChanges: true,
      },
    })
    transactionMock.applyAccountSnapshotImportPlan.mockResolvedValue({ ownerId: "default" })
    const { wrapper, accountStore } = mountPanel({
      initialText: JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1, driveDiscs: [{ id: "d1" }], agents: [] }),
    })
    await flushPromises()
    const inventoryStore = useInventoryStore()
    const catalogStore = useCatalogStore()
    catalogStore.$patch({ loaded: true, catalog: {}, meta: {}, error: "" })
    vi.spyOn(catalogStore, "load").mockResolvedValue(undefined as any)
    vi.spyOn(accountStore, "load").mockResolvedValue(accountStore.summary as any)
    let resolvePendingLoad!: (value: "failed") => void
    const loadSpy = vi.spyOn(inventoryStore, "load")
      .mockResolvedValueOnce("failed")
      .mockImplementationOnce(() => new Promise(resolve => { resolvePendingLoad = resolve }))
      .mockImplementationOnce(async () => {
        inventoryStore.error = ""
        inventoryStore.store = { currentOwnerId: "default", owners: [{ id: "default", label: "主账号" }], driveDiscs: [], driveDiscLoadouts: [] } as any
        return "loaded"
      })

    await wrapper.get('[data-testid="snapshot-confirm-import-btn"]').trigger("click")
    await flushPromises()
    expect(transactionMock.applyAccountSnapshotImportPlan).toHaveBeenCalledTimes(1)
    const retryBtn = wrapper.findAll("button").find(btn => btn.text().trim() === "重新加载")!
    expect(retryBtn).toBeTruthy()

    // Triggering twice concurrently only issues one readback load
    await retryBtn.trigger("click")
    await retryBtn.trigger("click")
    expect(loadSpy).toHaveBeenCalledTimes(2)
    resolvePendingLoad("failed")
    await flushPromises()
    expect(messageMock.warning).toHaveBeenCalledWith(expect.stringContaining("页面刷新仍失败"))

    // Final retry succeeds read-only without replaying applyAccountSnapshotImportPlan
    await retryBtn.trigger("click")
    await flushPromises()
    expect(transactionMock.applyAccountSnapshotImportPlan).toHaveBeenCalledTimes(1)
    expect(messageMock.success).toHaveBeenCalledWith("页面已重新加载。")
    wrapper.unmount()
  })
})
