import { mount } from "@vue/test-utils"
import { nextTick } from "vue"
import { afterEach, describe, expect, it, vi } from "vitest"
import TeamGearDropdown from "@/components/TeamGearDropdown.vue"
import TeamMoreMenu from "@/components/TeamMoreMenu.vue"

describe("TeamGearDropdown real-browser anchor tracking", () => {
  const originalVitestEnv = (import.meta as any).env?.VITEST

  afterEach(() => {
    vi.unstubAllEnvs()
    if ((import.meta as any).env) {
      ;(import.meta as any).env.VITEST = originalVitestEnv
    }
    vi.restoreAllMocks()
    document.body.innerHTML = ""
  })

  it("re-aligns to trigger after modal transitionend or resize and cleans up listener on close", async () => {
    vi.stubEnv("VITEST", "")

    const modalHost = document.createElement("div")
    modalHost.className = "n-modal"
    document.body.appendChild(modalHost)
    const modalRemoveSpy = vi.spyOn(modalHost, "removeEventListener")

    let currentRect = { top: 80, bottom: 108, left: 100, right: 220, width: 120, height: 28, x: 100, y: 80, toJSON: () => ({}) }
    const wrapper = mount(TeamGearDropdown, {
      attachTo: modalHost,
      props: {
        open: false,
        label: "队友音擎",
        compactTrigger: true,
        teleportTo: modalHost,
        triggerTestid: "gear-trigger",
        panelTestid: "gear-panel",
      },
      slots: { default: "<div>内容</div>" },
    })

    const triggerEl = wrapper.get('[data-testid="gear-trigger"]').element as HTMLElement
    vi.spyOn(triggerEl, "getBoundingClientRect").mockImplementation(() => currentRect as DOMRect)

    await wrapper.setProps({ open: true })
    await nextTick()
    await nextTick()

    const panel = modalHost.querySelector('[data-testid="gear-panel"]') as HTMLElement
    expect(panel.style.top).toBe("114px")

    currentRect = { ...currentRect, top: 210, bottom: 238, left: 200, right: 320, x: 200, y: 210 }
    modalHost.dispatchEvent(new Event("transitionend"))
    await nextTick()
    expect(panel.style.top).toBe("244px")
    expect(panel.style.left).toBe("200px")

    await wrapper.setProps({ open: false })
    await nextTick()
    expect(modalRemoveSpy.mock.calls.some(([type]) => type === "transitionend")).toBe(true)
    wrapper.unmount()
  })
})

it.each(["gear", "more"])("cleans up %s menu listeners on close, reopen and unmount", async kind => {
  const add = vi.spyOn(window, "addEventListener")
  const remove = vi.spyOn(window, "removeEventListener")
  const wrapper = kind === "gear"
    ? mount(TeamGearDropdown, { props: { open: false, label: "音擎", triggerTestid: "gear", panelTestid: "panel" } })
    : mount(TeamMoreMenu, { props: { open: false } })
  try {
    for (const unmount of [false, true]) {
      add.mockClear()
      remove.mockClear()
      await wrapper.setProps({ open: true })
      const events = add.mock.calls.filter(([type]) => ["keydown", "pointerdown", "resize", "scroll"].includes(type))
      expect(events.map(([type]) => type).sort()).toEqual(["keydown", "pointerdown", "resize", "scroll"])
      if (unmount) wrapper.unmount()
      else await wrapper.setProps({ open: false })
      for (const [type, listener] of events) {
        if (type === "resize") expect(remove).toHaveBeenCalledWith(type, listener)
        else expect(remove).toHaveBeenCalledWith(type, listener, true)
      }
    }
  } finally {
    add.mockRestore()
    remove.mockRestore()
  }
})

describe("TeamMoreMenu capture-phase Escape priority", () => {
  afterEach(() => {
    document.body.innerHTML = ""
  })

  it("yields first Escape when an inner Naive UI select dropdown is open, then closes on second Escape", async () => {
    const wrapper = mount(TeamMoreMenu, {
      attachTo: document.body,
      props: { open: true },
      slots: { default: "<div class='inner-content'>驱动盘方案</div>" },
    })
    await nextTick()

    const selectMenu = document.createElement("div")
    selectMenu.className = "n-base-select-menu n-select-menu"
    document.body.appendChild(selectMenu)
    try {
      const firstEsc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true })
      window.dispatchEvent(firstEsc)
      await nextTick()
      expect(firstEsc.defaultPrevented).toBe(false)
      expect(wrapper.emitted("update:open")).toBeUndefined()

      // 内层下拉收起后（display: none）第二次 Esc 关闭「更多」菜单
      selectMenu.style.display = "none"
      const secondEsc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true })
      window.dispatchEvent(secondEsc)
      await nextTick()
      expect(secondEsc.defaultPrevented).toBe(true)
      expect(wrapper.emitted("update:open")).toEqual([[false]])
    } finally {
      selectMenu.remove()
      wrapper.unmount()
    }
  })

  it("also yields Escape when focus is inside an active .n-base-selection--active element", async () => {
    const wrapper = mount(TeamMoreMenu, {
      attachTo: document.body,
      props: { open: true },
      slots: {
        default: "<div class='n-base-selection n-base-selection--active'><input data-testid='fake-select-input' /></div>",
      },
    })
    await nextTick()

    const input = document.body.querySelector('[data-testid="fake-select-input"]') as HTMLInputElement
    expect(input).toBeTruthy()
    input.focus()
    const firstEsc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true })
    window.dispatchEvent(firstEsc)
    await nextTick()
    expect(wrapper.emitted("update:open")).toBeUndefined()

    input.closest(".n-base-selection")!.classList.remove("n-base-selection--active")
    const secondEsc = new KeyboardEvent("keydown", { key: "Escape", cancelable: true })
    window.dispatchEvent(secondEsc)
    await nextTick()
    expect(wrapper.emitted("update:open")).toEqual([[false]])
    wrapper.unmount()
  })
})
