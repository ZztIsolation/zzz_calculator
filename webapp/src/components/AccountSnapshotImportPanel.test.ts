import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import AccountSnapshotImportPanel from "@/components/AccountSnapshotImportPanel.vue"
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
    expect(wrapper.text()).toContain("账号文件导入与导出")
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
      initialText: JSON.stringify({ format: "zzz-calculator-account-snapshot", version: 1, driveDiscs: [], agents: [] }),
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
})
