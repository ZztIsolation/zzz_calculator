import { defineComponent } from "vue"
import { createPinia, setActivePinia } from "pinia"
import { mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { useCatalogStore } from "@/stores/catalog"

const mocks = vi.hoisted(() => ({
  accountStore: null as any,
  routerPush: vi.fn(),
  exportCurrentAccountSnapshot: vi.fn(),
}))

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: mocks.routerPush }),
}))

vi.mock("@runtime/account-snapshot-import-transaction", () => ({
  exportCurrentAccountSnapshot: mocks.exportCurrentAccountSnapshot,
}))

vi.mock("@/stores/account", async () => {
  const { reactive } = await import("vue")
  mocks.accountStore = reactive({
    loadState: "ready",
    error: "",
    operation: "",
    operationError: "",
    currentOwnerId: "default",
    owners: [
      {
        id: "default",
        label: "myself",
        driveDiscCount: 6,
        loadoutCount: 1,
        importCount: 1,
        syncedAgentCount: 2,
        enkaUid: "12199509",
        gameUid: "12199509",
        gameUidSource: "enka",
        lastSyncedAt: "2026-12-10T10:00:00.000Z",
      },
      {
        id: "second",
        label: "second",
        driveDiscCount: 0,
        loadoutCount: 0,
        importCount: 0,
        syncedAgentCount: 0,
        enkaUid: null,
        gameUid: null,
        gameUidSource: null,
        lastSyncedAt: null,
      },
    ],
    ensureLoaded: vi.fn(async () => {}),
    load: vi.fn(async () => {}),
    readFreshSummaryReadOnly: vi.fn(async () => ({
      currentOwnerId: mocks.accountStore.currentOwnerId,
      owners: mocks.accountStore.owners,
    })),
    switchTo: vi.fn(async () => {}),
    rename: vi.fn(async () => {}),
    create: vi.fn(async () => {}),
    remove: vi.fn(async () => {}),
  })
  return { useAccountStore: () => mocks.accountStore }
})

vi.mock("naive-ui", () => ({
  NAlert: { props: ["title"], template: '<div role="alert"><strong>{{ title }}</strong><slot /></div>' },
  NButton: {
    props: ["disabled", "loading"],
    emits: ["click"],
    template: '<button :disabled="disabled" :data-loading="String(Boolean(loading))" @click="$emit(\'click\')"><slot name="icon" /><slot /></button>',
  },
  NInput: {
    props: ["value", "disabled", "placeholder"],
    emits: ["update:value"],
    template: '<input :value="value" :disabled="disabled" :placeholder="placeholder" @input="$emit(\'update:value\', $event.target.value)" />',
  },
  NModal: {
    props: ["show", "title"],
    emits: ["update:show"],
    template: '<div v-if="show" data-testid="account-editor-modal"><h3>{{ title }}</h3><slot /><slot name="footer" /></div>',
  },
  NTag: { template: '<span><slot /></span>' },
}))

import AccountsView from "@/views/AccountsView.vue"

const ConfirmDialogStub = defineComponent({
  inheritAttrs: false,
  props: ["show", "title", "message"],
  emits: ["update:show", "confirm"],
  template: `<div v-if="show" data-testid="confirm-dialog"><h3>{{ title }}</h3><p>{{ message }}</p><button data-testid="confirm-dialog-ok" @click="$emit('confirm')">确认</button></div>`,
})

function mountAccountsView(pinia?: ReturnType<typeof createPinia>) {
  return mount(AccountsView, {
    global: {
      ...(pinia ? { plugins: [pinia] } : {}),
      stubs: {
        ConfirmDialog: ConfirmDialogStub,
      },
    },
  })
}

describe("AccountsView", () => {
  beforeEach(() => {
    mocks.routerPush.mockReset()
    mocks.exportCurrentAccountSnapshot.mockReset()
    mocks.exportCurrentAccountSnapshot.mockResolvedValue({
      payload: { driveDiscs: [1, 2], agents: [1] },
      fileName: "zzz-account-snapshot-second-20261216.json",
      text: "{}\n",
      mimeType: "application/json;charset=utf-8",
    })
    mocks.accountStore.loadState = "ready"
    mocks.accountStore.error = ""
    mocks.accountStore.operation = ""
    mocks.accountStore.operationError = ""
    mocks.accountStore.currentOwnerId = "default"
    mocks.accountStore.owners = [
      {
        id: "default",
        label: "myself",
        driveDiscCount: 6,
        loadoutCount: 1,
        importCount: 1,
        syncedAgentCount: 2,
        enkaUid: "12199509",
        gameUid: "12199509",
        gameUidSource: "enka",
        lastSyncedAt: "2026-12-10T10:00:00.000Z",
      },
      {
        id: "second",
        label: "second",
        driveDiscCount: 0,
        loadoutCount: 0,
        importCount: 0,
        syncedAgentCount: 0,
        enkaUid: null,
        gameUid: null,
        gameUidSource: null,
        lastSyncedAt: null,
      },
    ]
    mocks.accountStore.ensureLoaded.mockClear()
    mocks.accountStore.load.mockClear()
    mocks.accountStore.readFreshSummaryReadOnly.mockClear()
    mocks.accountStore.readFreshSummaryReadOnly.mockImplementation(async () => ({
      currentOwnerId: mocks.accountStore.currentOwnerId,
      owners: mocks.accountStore.owners,
    }))
    mocks.accountStore.switchTo.mockClear()
    mocks.accountStore.rename.mockClear()
    mocks.accountStore.create.mockClear()
    mocks.accountStore.remove.mockClear()
  })

  it("labels the public showcase binding as the game UID", () => {
    const wrapper = mountAccountsView()

    expect(wrapper.findAll("dt").filter(node => node.text() === "游戏 UID")).toHaveLength(2)
    expect(wrapper.text()).toContain("12199509")
    expect(wrapper.text()).toContain("未绑定")
    expect(wrapper.text()).not.toContain("Enka UID")
  })

  it("routes current account with discs to /import and 0-disc current account to /discs", async () => {
    const wrapper = mountAccountsView()
    const currentCard = wrapper.get('[data-testid="account-card-default"]')
    await currentCard.get('[data-testid="account-action-import"]').trigger("click")
    expect(mocks.routerPush).toHaveBeenCalledWith("/import")

    mocks.routerPush.mockClear()
    mocks.accountStore.currentOwnerId = "second"
    await wrapper.vm.$nextTick()

    const zeroDiscCard = wrapper.get('[data-testid="account-card-second"]')
    await zeroDiscCard.get('[data-testid="account-action-discs"]').trigger("click")
    expect(mocks.routerPush).toHaveBeenCalledWith("/discs")
  })

  it("supports inline rename from the pencil button beside the account name", async () => {
    const wrapper = mountAccountsView()
    const renameBtn = wrapper.get('button[aria-label="重命名账号 myself"]')
    await renameBtn.trigger("click")

    const input = wrapper.get("input")
    await input.setValue("我的主号")
    await input.trigger("keyup.enter")

    expect(mocks.accountStore.rename).toHaveBeenCalledWith("default", "我的主号")
  })

  it("exports a non-current account snapshot directly without switching accounts", async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const catalogStore = useCatalogStore(pinia)
    const mockCatalog = { agents: [], wEngines: [], driveDiscSets: [] }
    catalogStore.$patch({ catalog: mockCatalog as any })
    const createObjectURL = vi.fn(() => "blob:mock-url")
    const revokeObjectURL = vi.fn()
    vi.stubGlobal("URL", { createObjectURL, revokeObjectURL })
    try {
      const wrapper = mountAccountsView(pinia)
      const secondCard = wrapper.get('[data-testid="account-card-second"]')
      await secondCard.get('[data-testid="account-action-export"]').trigger("click")

      await vi.waitFor(() => expect(mocks.exportCurrentAccountSnapshot).toHaveBeenCalledWith({
        catalog: mockCatalog,
        ownerId: "second",
      }))
      expect(mocks.accountStore.switchTo).not.toHaveBeenCalled()
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("aborts direct account export with a clear error when catalog fails to load", async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const catalogStore = useCatalogStore(pinia)
    catalogStore.$patch({ catalog: null, error: "目录接口超时" })
    vi.spyOn(catalogStore, "load").mockResolvedValue(null as any)

    const wrapper = mountAccountsView(pinia)
    const secondCard = wrapper.get('[data-testid="account-card-second"]')
    await secondCard.get('[data-testid="account-action-export"]').trigger("click")

    await vi.waitFor(() => expect(wrapper.text()).toContain("目录接口超时"))
    expect(mocks.exportCurrentAccountSnapshot).not.toHaveBeenCalled()
  })

  it("binds switch loading state only to the card being switched", async () => {
    mocks.accountStore.owners.push({
      id: "third",
      label: "third",
      driveDiscCount: 1,
      loadoutCount: 0,
      importCount: 0,
      syncedAgentCount: 0,
      enkaUid: null,
      gameUid: null,
      gameUidSource: null,
      lastSyncedAt: null,
    })
    let releaseSwitch!: () => void
    const switchGate = new Promise<void>(resolve => { releaseSwitch = resolve })
    mocks.accountStore.switchTo.mockImplementationOnce(async () => {
      mocks.accountStore.operation = "switch"
      await switchGate
      mocks.accountStore.operation = ""
    })

    const wrapper = mountAccountsView()
    const secondBtn = wrapper.get('[data-testid="account-card-second"] [data-testid="account-action-switch"]')
    const thirdBtn = wrapper.get('[data-testid="account-card-third"] [data-testid="account-action-switch"]')
    await secondBtn.trigger("click")
    await vi.waitFor(() => expect(mocks.accountStore.switchTo).toHaveBeenCalledWith("second", expect.any(Object)))
    await wrapper.vm.$nextTick()

    expect(secondBtn.attributes("data-loading")).toBe("true")
    expect(thirdBtn.attributes("data-loading")).toBe("false")

    releaseSwitch()
    await vi.waitFor(() => expect(secondBtn.attributes("data-loading")).toBe("false"))
  })

  it("explains why current or sole accounts cannot be deleted", async () => {
    const wrapper = mountAccountsView()
    const currentCard = wrapper.get('[data-testid="account-card-default"]')
    expect(currentCard.find('[data-testid="account-action-delete"]').exists()).toBe(false)
    expect(currentCard.get('[data-testid="account-delete-hint"]').text()).toBe("当前使用中")

    mocks.accountStore.owners = [mocks.accountStore.owners[0]]
    await wrapper.vm.$nextTick()
    expect(wrapper.get('[data-testid="account-delete-hint"]').text()).toBe("至少保留一个账号")
  })

  it("refreshes latest counts before opening delete confirmation dialog", async () => {
    mocks.accountStore.readFreshSummaryReadOnly.mockResolvedValueOnce({
      currentOwnerId: "default",
      owners: [
        mocks.accountStore.owners[0],
        {
          id: "second",
          label: "second",
          driveDiscCount: 19,
          loadoutCount: 3,
          importCount: 2,
          syncedAgentCount: 4,
          enkaUid: null,
          gameUid: null,
          gameUidSource: null,
          lastSyncedAt: null,
        },
      ],
    })

    const wrapper = mountAccountsView()
    const secondCard = wrapper.get('[data-testid="account-card-second"]')
    await secondCard.get('[data-testid="account-action-delete"]').trigger("click")

    await vi.waitFor(() => expect(wrapper.find('[data-testid="confirm-dialog"]').exists()).toBe(true))
    expect(mocks.accountStore.readFreshSummaryReadOnly).toHaveBeenCalledOnce()
    const dialogText = wrapper.get('[data-testid="confirm-dialog"]').text()
    expect(dialogText).toContain("19 张驱动盘")
    expect(dialogText).toContain("3 个套装预设")
    expect(dialogText).toContain("4 个已同步角色")
  })
})
