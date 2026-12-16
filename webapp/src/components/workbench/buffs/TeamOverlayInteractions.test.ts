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

  it("tracks trigger rect through 360ms RAF window, modal transitionend/animationend, and ResizeObserver, cleaning up on close and unmount", async () => {
    vi.stubEnv("VITEST", "")

    let now = 0
    vi.spyOn(performance, "now").mockImplementation(() => now)

    const rafCallbacks = new Map<number, FrameRequestCallback>()
    let nextRafId = 1
    const rafSpy = vi.spyOn(window, "requestAnimationFrame").mockImplementation(cb => {
      const id = nextRafId++
      rafCallbacks.set(id, cb)
      return id
    })
    const cancelRafSpy = vi.spyOn(window, "cancelAnimationFrame").mockImplementation(id => {
      rafCallbacks.delete(id)
    })

    const resizeObservers: Array<{ callback: ResizeObserverCallback, observe: ReturnType<typeof vi.fn>, disconnect: ReturnType<typeof vi.fn> }> = []
    const originalResizeObserver = globalThis.ResizeObserver
    class MockResizeObserver {
      callback: ResizeObserverCallback
      observe = vi.fn()
      unobserve = vi.fn()
      disconnect = vi.fn()
      constructor(callback: ResizeObserverCallback) {
        this.callback = callback
        resizeObservers.push(this)
      }
    }
    ;(globalThis as any).ResizeObserver = MockResizeObserver

    const modalHost = document.createElement("div")
    modalHost.className = "n-modal"
    document.body.appendChild(modalHost)
    const modalRemoveSpy = vi.spyOn(modalHost, "removeEventListener")

    try {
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
      expect(panel).toBeTruthy()
      expect(panel.style.top).toBe("114px")
      expect(rafSpy).toHaveBeenCalledTimes(1)
      expect(resizeObservers).toHaveLength(1)
      expect(resizeObservers[0]!.observe).toHaveBeenCalledWith(triggerEl)

      // 模拟 NModal 缩放动画期间按钮坐标偏移，RAF 帧内自动跟进
      currentRect = { ...currentRect, top: 150, bottom: 178, left: 160, right: 280, x: 160, y: 150 }
      now = 120
      const firstCb = [...rafCallbacks.values()][0]!
      rafCallbacks.clear()
      firstCb(now)
      await nextTick()
      expect(panel.style.top).toBe("184px")
      expect(panel.style.left).toBe("160px")
      expect(rafCallbacks.size).toBe(1)

      // 超过 360ms 窗口后 RAF 循环自动停止
      now = 400
      const secondCb = [...rafCallbacks.values()][0]!
      rafCallbacks.clear()
      secondCb(now)
      await nextTick()
      expect(rafCallbacks.size).toBe(0)

      // 触发 .n-modal transitionend / animationend 时立即重算位置
      currentRect = { ...currentRect, top: 210, bottom: 238, left: 200, right: 320, x: 200, y: 210 }
      modalHost.dispatchEvent(new Event("transitionend"))
      await nextTick()
      expect(panel.style.top).toBe("244px")

      currentRect = { ...currentRect, top: 225, bottom: 253, left: 210, right: 330, x: 210, y: 225 }
      modalHost.dispatchEvent(new Event("animationend"))
      await nextTick()
      expect(panel.style.top).toBe("259px")

      // 触发按钮尺寸变化通过 ResizeObserver 重算位置
      currentRect = { ...currentRect, top: 240, bottom: 268, width: 150, right: 360 }
      resizeObservers[0]!.callback([] as any, resizeObservers[0] as any)
      await nextTick()
      expect(panel.style.top).toBe("274px")

      // 关闭下拉时彻底清理 Observer、transitionend/animationend 监听
      await wrapper.setProps({ open: false })
      await nextTick()
      expect(resizeObservers[0]!.disconnect).toHaveBeenCalledTimes(1)
      expect(modalRemoveSpy.mock.calls.some(([type]) => type === "transitionend")).toBe(true)
      expect(modalRemoveSpy.mock.calls.some(([type]) => type === "animationend")).toBe(true)

      // 再次打开并在 RAF 活跃期间直接 unmount，验证 cancelAnimationFrame 与全部清理
      now = 0
      await wrapper.setProps({ open: true })
      await nextTick()
      await nextTick()
      expect(rafCallbacks.size).toBe(1)
      wrapper.unmount()
      expect(cancelRafSpy).toHaveBeenCalled()
      expect(resizeObservers[1]!.disconnect).toHaveBeenCalledTimes(1)
    } finally {
      ;(globalThis as any).ResizeObserver = originalResizeObserver
    }
  })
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
