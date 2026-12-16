import { createPinia, setActivePinia } from "pinia"
import { mount } from "@vue/test-utils"
import { beforeEach, describe, expect, it, vi } from "vitest"
import TopbarAccountMenu from "@/components/TopbarAccountMenu.vue"

const routerPush = vi.hoisted(() => vi.fn())

const accountFixture = vi.hoisted(() => ({
  loadState: "ready" as "idle" | "loading" | "ready" | "error",
  error: "",
  operation: "",
  operationError: "",
  currentOwnerId: "default" as string | null,
  currentOwnerLabel: "主号" as string | null,
  owners: [
    { id: "default", label: "主号", driveDiscCount: 42 },
    { id: "alt", label: "小号", driveDiscCount: 8 },
  ] as Array<{ id: string; label: string; driveDiscCount?: number }>,
  load: vi.fn(async () => {}),
  ensureLoaded: vi.fn(async () => {}),
  switchTo: vi.fn(async (id: string, hooks?: { beforeSwitch?: () => Promise<void> | void; onSwitchFailed?: () => void }) => {
    await hooks?.beforeSwitch?.()
    accountFixture.currentOwnerId = id
    const found = accountFixture.owners.find(o => o.id === id)
    accountFixture.currentOwnerLabel = found?.label ?? null
  }),
  create: vi.fn(async (label: string) => {
    const id = `created-${accountFixture.owners.length + 1}`
    accountFixture.owners.push({ id, label, driveDiscCount: 0 })
  }),
}))

const buildFixture = vi.hoisted(() => ({
  prepareForAccountSwitch: vi.fn(async () => {}),
  resumeAfterFailedAccountSwitch: vi.fn(),
}))

const optimizerFixture = vi.hoisted(() => ({
  isBusy: false,
  cancel: vi.fn(),
}))

const inventoryFixture = vi.hoisted(() => ({
  scanIsActive: false,
  scanPreparing: false,
  scanStatus: "idle",
  importApplying: false,
}))

const packetCaptureFixture = vi.hoisted(() => ({
  isActive: false,
  status: "idle",
}))

vi.mock("vue-router", () => ({
  useRouter: () => ({ push: routerPush }),
}))

vi.mock("@/stores/account", () => ({
  useAccountStore: () => accountFixture,
}))

vi.mock("@/stores/build", () => ({
  useBuildStore: () => buildFixture,
}))

vi.mock("@/stores/optimizer", () => ({
  useOptimizerStore: () => optimizerFixture,
}))

vi.mock("@/stores/inventory", () => ({
  useInventoryStore: () => inventoryFixture,
}))

vi.mock("@/stores/packet-capture", () => ({
  usePacketCaptureStore: () => packetCaptureFixture,
}))

vi.mock("naive-ui", () => ({
  NAlert: { template: '<div role="alert"><slot /></div>' },
  NButton: {
    props: ["disabled", "loading"],
    emits: ["click"],
    template: '<button :disabled="disabled" @click="$emit(\'click\')"><slot name="icon" /><slot /></button>',
  },
  NInput: {
    props: ["value", "disabled", "placeholder"],
    emits: ["update:value"],
    template: '<input :value="value" :disabled="disabled" :placeholder="placeholder" @input="$emit(\'update:value\', $event.target.value)" />',
  },
  NModal: {
    props: ["show", "title"],
    emits: ["update:show"],
    template: '<div v-if="show" data-testid="create-account-modal"><h3>{{ title }}</h3><slot /><slot name="footer" /></div>',
  },
}))

describe("TopbarAccountMenu", () => {
  let pinia = createPinia()

  function mountMenu(extraOptions: Record<string, unknown> = {}) {
    return mount(TopbarAccountMenu, {
      ...extraOptions,
      global: {
        plugins: [pinia],
      },
    })
  }

  beforeEach(() => {
    pinia = createPinia()
    setActivePinia(pinia)
    routerPush.mockReset()
    accountFixture.loadState = "ready"
    accountFixture.error = ""
    accountFixture.operation = ""
    accountFixture.operationError = ""
    accountFixture.currentOwnerId = "default"
    accountFixture.currentOwnerLabel = "主号"
    accountFixture.owners = [
      { id: "default", label: "主号", driveDiscCount: 42 },
      { id: "alt", label: "小号", driveDiscCount: 8 },
    ]
    accountFixture.load.mockClear()
    accountFixture.ensureLoaded.mockClear()
    accountFixture.switchTo.mockClear()
    accountFixture.create.mockClear()
    buildFixture.prepareForAccountSwitch.mockClear()
    buildFixture.resumeAfterFailedAccountSwitch.mockClear()
    optimizerFixture.isBusy = false
    optimizerFixture.cancel.mockClear()
    inventoryFixture.scanIsActive = false
    inventoryFixture.scanPreparing = false
    inventoryFixture.scanStatus = "idle"
    inventoryFixture.importApplying = false
    packetCaptureFixture.isActive = false
    packetCaptureFixture.status = "idle"
  })

  it("renders account list with disc counts, highlights current account, and switches safely", async () => {
    optimizerFixture.isBusy = true
    const wrapper = mountMenu()

    await wrapper.get('[data-testid="topbar-account-trigger"]').trigger("click")
    const menu = wrapper.get('[data-testid="topbar-account-menu"]')
    expect(menu.text()).toContain("主号")
    expect(menu.text()).toContain("42 张盘")
    expect(menu.text()).toContain("小号")
    expect(menu.text()).toContain("8 张盘")
    expect(wrapper.get('[data-testid="topbar-account-option-default"]').attributes("aria-checked")).toBe("true")

    await wrapper.get('[data-testid="topbar-account-option-alt"]').trigger("click")
    await vi.waitFor(() => expect(wrapper.find('[data-testid="topbar-account-menu"]').exists()).toBe(false))
    expect(optimizerFixture.cancel).toHaveBeenCalledOnce()
    expect(accountFixture.switchTo).toHaveBeenCalledWith("alt", expect.objectContaining({
      beforeSwitch: expect.any(Function),
      onSwitchFailed: expect.any(Function),
    }))
    expect(buildFixture.prepareForAccountSwitch).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it("creates a new account and switches to it automatically", async () => {
    const wrapper = mountMenu()
    await wrapper.get('[data-testid="topbar-account-trigger"]').trigger("click")
    await wrapper.get('[data-testid="topbar-account-create"]').trigger("click")

    const modal = wrapper.get('[data-testid="create-account-modal"]')
    const input = modal.get("input")
    await input.setValue("亚服小号")
    await input.trigger("keyup.enter")

    await vi.waitFor(() => expect(accountFixture.create).toHaveBeenCalledWith("亚服小号"))
    await vi.waitFor(() => expect(wrapper.find('[data-testid="create-account-modal"]').exists()).toBe(false))
    expect(accountFixture.switchTo).toHaveBeenCalledWith("created-3", expect.any(Object))
    wrapper.unmount()
  })

  it("locks account switching during OCR scan or packet capture", async () => {
    inventoryFixture.scanIsActive = true
    const wrapper = mountMenu()
    await wrapper.get('[data-testid="topbar-account-trigger"]').trigger("click")

    expect(wrapper.get('[data-testid="topbar-account-lock-notice"]').text()).toContain("扫描或抓包进行中，暂不可切换")
    expect(wrapper.get('[data-testid="topbar-account-option-alt"]').attributes("disabled")).toBeDefined()
    wrapper.unmount()

    inventoryFixture.scanIsActive = false
    packetCaptureFixture.status = "preview"
    const wrapper2 = mountMenu()
    await wrapper2.get('[data-testid="topbar-account-trigger"]').trigger("click")
    expect(wrapper2.get('[data-testid="topbar-account-lock-notice"]').text()).toContain("扫描或抓包进行中，暂不可切换")
    expect(wrapper2.get('[data-testid="topbar-account-option-alt"]').attributes("disabled")).toBeDefined()
    wrapper2.unmount()
  })

  it("closes the menu on Esc and restores focus to the trigger button", async () => {
    const wrapper = mountMenu({ attachTo: document.body })
    const trigger = wrapper.get('[data-testid="topbar-account-trigger"]')
    await trigger.trigger("click")
    expect(wrapper.find('[data-testid="topbar-account-menu"]').exists()).toBe(true)

    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))
    await wrapper.vm.$nextTick()
    await wrapper.vm.$nextTick()

    expect(wrapper.find('[data-testid="topbar-account-menu"]').exists()).toBe(false)
    expect(document.activeElement).toBe(trigger.element)
    wrapper.unmount()
  })

  it("hides internal owner id in error state and offers retry in the dropdown", async () => {
    accountFixture.loadState = "error"
    accountFixture.currentOwnerId = "secret-internal-owner-id"
    accountFixture.currentOwnerLabel = null
    accountFixture.error = "IndexedDB 拒绝访问"

    const wrapper = mountMenu()
    const trigger = wrapper.get('[data-testid="topbar-account-trigger"]')
    expect(trigger.text()).toContain("账号加载失败")
    expect(wrapper.html()).not.toContain("secret-internal-owner-id")

    await trigger.trigger("click")
    expect(wrapper.get('[data-testid="topbar-account-menu"]').text()).toContain("IndexedDB 拒绝访问")
    expect(wrapper.html()).not.toContain("secret-internal-owner-id")

    await wrapper.get('[data-testid="topbar-account-retry"]').trigger("click")
    expect(accountFixture.load).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it("navigates to /accounts from the manage action", async () => {
    const wrapper = mountMenu()
    await wrapper.get('[data-testid="topbar-account-trigger"]').trigger("click")
    await wrapper.get('[data-testid="topbar-account-manage"]').trigger("click")

    expect(routerPush).toHaveBeenCalledWith("/accounts")
    expect(wrapper.find('[data-testid="topbar-account-menu"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it("changes create button label to 创建账号 when switchLockedByTask is active and skips auto-switch", async () => {
    inventoryFixture.scanIsActive = true
    const wrapper = mountMenu()
    await wrapper.get('[data-testid="topbar-account-trigger"]').trigger("click")
    await wrapper.get('[data-testid="topbar-account-create"]').trigger("click")

    const confirmBtn = wrapper.get('[data-testid="topbar-create-confirm-btn"]')
    expect(confirmBtn.text()).toBe("创建账号")
    await confirmBtn.trigger("click")
    await vi.waitFor(() => expect(accountFixture.create).toHaveBeenCalledOnce())
    expect(accountFixture.switchTo).not.toHaveBeenCalled()
    expect(wrapper.find('[data-testid="create-account-modal"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it("closes create modal before surfacing error when create succeeds but auto-switch fails", async () => {
    accountFixture.switchTo.mockRejectedValueOnce(new Error("切号锁超时"))
    const wrapper = mountMenu()
    await wrapper.get('[data-testid="topbar-account-trigger"]').trigger("click")
    await wrapper.get('[data-testid="topbar-account-create"]').trigger("click")

    await wrapper.get('[data-testid="topbar-create-confirm-btn"]').trigger("click")
    await vi.waitFor(() => expect(wrapper.find('[data-testid="create-account-modal"]').exists()).toBe(false))
    expect(accountFixture.create).toHaveBeenCalledOnce()
    expect(wrapper.get('[data-testid="topbar-account-menu"]').text()).toContain("账号已创建，但切换失败：切号锁超时")
    wrapper.unmount()
  })
})
