import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { pendingCaptureRecoveryKey } from "@runtime/pending-capture-import"
import DriveCapturePanel from "@/components/DriveCapturePanel.vue"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { useDriveCaptureStore } from "@/stores/drive-capture"
import { saveUserDriveDiscStore } from "@runtime/local-store.js"

vi.mock("naive-ui", async original => ({
  ...(await original<typeof import("naive-ui")>()),
  NModal: { props: ["show"], template: "<div v-if=\"show\" class=\"modal-stub\"><slot /><slot name=\"footer\" /></div>" },
}))

let task: any
let gameRunning: boolean | null
const base = () => ({ version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "主账号" }, { id: "alt", label: "小号" }], driveDiscs: [], driveDiscLoadouts: [], imports: [] })

beforeEach(async () => {
  setActivePinia(createPinia())
  localStorage.clear()
  await saveUserDriveDiscStore(base())
  await useAccountStore().load()
  useCatalogStore().loaded = true as any
  task = null
  gameRunning = false
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: any) => {
    if (init?.method === "POST" && url === "/api/drive-capture") {
      task = { id: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", ...JSON.parse(init.body), phase: "awaiting_elevation", round: 1, phaseAt: Date.now() }
    } else if (init?.method === "POST" && url.endsWith("/cancel")) {
      task = { ...task, phase: "cancelled", errorCode: "CANCELLED", processRunning: false }
    }
    return { ok: true, json: async () => ({ ok: true, available: true, gameRunning, supportedClient: "国服正式 Windows PC", task }) }
  }))
  vi.spyOn(useCatalogStore(), "load").mockResolvedValue(undefined as any)
})
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers() })

async function mountPanel() {
  const wrapper = mount(DriveCapturePanel, { props: { show: true } })
  await flushPromises()
  return wrapper
}
const stepOf = (wrapper: any) => wrapper.get("[data-capture-step]").attributes("data-capture-step")
const button = (wrapper: any, label: string) => {
  const match = wrapper.findAll("button").find((item: any) => item.text().trim() === label)
  if (!match) throw new Error(`Button not found: ${label}`)
  return match
}

describe("DriveCapturePanel one-screen flow and foolproofing", () => {
  it("opens directly on the single-screen prepare view without intro or UID steps", async () => {
    gameRunning = false
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("prepare")
    expect(wrapper.get('[data-testid="capture-target-card"]').text()).toContain("成功后自动同步到「主账号」")
    expect(wrapper.get('[data-testid="capture-target-card"]').text()).toContain("删除本次完整结果里没有的驱动盘")
    expect(wrapper.get('[data-testid="capture-foolproof-card"]').text()).toContain("检测到《绝区零》尚未运行")
    expect(wrapper.find(".n-input").exists()).toBe(false)
    expect(wrapper.find(".n-checkbox").exists()).toBe(false)
    expect(button(wrapper, "开始抓包").attributes("disabled")).toBeUndefined()
    wrapper.unmount()
  })

  it("shows an amber in-game logout/re-enter guide when ZenlessZoneZero.exe is already running", async () => {
    gameRunning = true
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("prepare")
    const card = wrapper.get('[data-testid="capture-foolproof-card"]')
    expect(card.text()).toContain("检测到《绝区零》正在运行")
    expect(card.text()).toContain("切勿直接在街区里挂机空等")
    expect(card.text()).toContain("ESC → 左下角登出/返回登录页 → 重新进入")
    expect(button(wrapper, "开始抓包").attributes("disabled")).toBeUndefined()
    await button(wrapper, "改用扫描助手").trigger("click")
    expect(wrapper.emitted("use-scanner")).toHaveLength(1)
    wrapper.unmount()
  })

  it("keeps an active capture running in background when closing the modal, cancelling only on explicit cancel", async () => {
    const wrapper = await mountPanel()
    await button(wrapper, "开始抓包").trigger("click")
    await flushPromises()
    expect(stepOf(wrapper)).toBe("authorize")

    await button(wrapper, "后台运行").trigger("click")
    expect(wrapper.emitted("update:show")).toEqual([[false]])
    expect(task.phase).toBe("awaiting_elevation")

    await wrapper.get('[data-testid="capture-cancel"]').trigger("click")
    await flushPromises()
    expect(task.phase).toBe("cancelled")
    expect(stepOf(wrapper)).toBe("prepare")
    wrapper.unmount()
  })

  it("leaves authorized periodic status reads to the app while the panel is open", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const capture = useDriveCaptureStore()
    await capture.start("default", "")
    const refresh = vi.spyOn(capture, "refresh")
    const wrapper = mount(DriveCapturePanel, {
      props: { show: true },
      global: { provide: { [pendingCaptureRecoveryKey]: true } },
    })
    await flushPromises()
    const initialReads = refresh.mock.calls.length
    await vi.advanceTimersByTimeAsync(3100)
    expect(refresh.mock.calls).toHaveLength(initialReads)
    wrapper.unmount()
  })

  it("shows synchronization without a competing confirm button for an authorized ready result", async () => {
    task = { id: "eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee", ownerId: "default", ownerLabel: "主账号", phase: "ready", discCount: 3 }
    const capture = useDriveCaptureStore()
    vi.spyOn(capture, "autoImportPending", "get").mockReturnValue(true)
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("sync")
    expect(wrapper.text()).toContain("正在同步 3 张驱动盘")
    expect(wrapper.findAll("button").some(item => item.text() === "预览变化")).toBe(false)
    wrapper.unmount()
  })

  it("nudges an in-game user after 8 seconds of capturing packets without equip data, and escalates after 60 seconds", async () => {
    task = { id: "dddddddd-dddd-4ddd-dddd-dddddddddddd", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "capturing", round: 1, phaseAt: Date.now() - 3_000 }
    const early = await mountPanel()
    expect(stepOf(early)).toBe("working")
    expect(early.find('[data-testid="capture-ingame-nudge"]').exists()).toBe(false)
    expect(early.find('[data-testid="capture-stalled-hint"]').exists()).toBe(false)
    early.unmount()

    task = { ...task, phaseAt: Date.now() - 10_000 }
    const mid = await mountPanel()
    expect(mid.get('[data-testid="capture-ingame-nudge"]').text()).toContain("你很可能人还在游戏街区里")
    expect(mid.get('[data-testid="capture-ingame-nudge"]').text()).toContain("ESC → 返回登录页 → 重新点击进入游戏")
    mid.unmount()

    task = { ...task, phaseAt: Date.now() - 70_000 }
    const stalled = await mountPanel()
    expect(stalled.get('[data-testid="capture-stalled-hint"]').text()).toContain("扫描助手")
    await button(stalled, "取消并改用扫描助手").trigger("click")
    await flushPromises()
    expect(stalled.emitted("use-scanner")).toHaveLength(1)
    stalled.unmount()
  })

  it("starts directly from prepare, shows login countdown, and immediately starts round 2 on RECOVERY_UNAVAILABLE relogin click", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("prepare")
    await button(wrapper, "开始抓包").trigger("click")
    await flushPromises()
    expect(stepOf(wrapper)).toBe("authorize")

    task = { ...task, phase: "waiting_login", phaseAt: Date.now() - 30_000 }
    await vi.advanceTimersByTimeAsync(1100)
    await flushPromises()
    expect(stepOf(wrapper)).toBe("login")
    expect(wrapper.text()).toContain("请登录游戏")
    expect(wrapper.text()).toMatch(/2:(29|30)/)

    task = { ...task, phase: "failed", errorCode: "RECOVERY_UNAVAILABLE", processRunning: false }
    await vi.advanceTimersByTimeAsync(1100)
    await flushPromises()
    expect(stepOf(wrapper)).toBe("failed")
    expect(wrapper.text()).toContain("还需要再登录一次")
    expect(wrapper.text()).toContain("已完成第 1 次采样")

    await button(wrapper, "再登录一次").trigger("click")
    await flushPromises()
    expect(stepOf(wrapper)).toBe("authorize")
    wrapper.unmount()
  })

  it.each([
    ["VERSION_MAPPING", "重新开始抓包"],
    ["UAC_REJECTED", "重新开始"],
  ])("returns to prepare for %s and states the inventory is unchanged", async (code, label) => {
    task = { id: "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "failed", errorCode: code, round: 1 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("failed")
    expect(wrapper.text()).toContain("本地库存未发生任何变化")
    expect(wrapper.text()).toContain(`错误码 ${code}`)
    await button(wrapper, label).trigger("click")
    expect(stepOf(wrapper)).toBe("prepare")
    wrapper.unmount()
  })

  it("invalidates the old preview while switching to overwrite and requires the new preview before confirmation", async () => {
    task = { id: "eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "ready", discCount: 1 }
    const wrapper = await mountPanel()
    const capture = useDriveCaptureStore()
    const plan = (captureOverwrite: boolean) => ({
      preview: { captureOverwrite, currentCount: 2, nextCount: captureOverwrite ? 1 : 3,
        summary: { added: 1, updated: 0, skipped: 0, removed: captureOverwrite ? 2 : 0 }, warnings: [] },
      conflicts: [], hasUnresolvedConflicts: false,
    })
    capture.draft = { resolutions: {} }
    capture.plan = plan(false)
    await flushPromises()
    expect((wrapper.get('input[value="merge"]').element as HTMLInputElement).checked).toBe(true)
    expect(button(wrapper, "确认入库").exists()).toBe(true)

    let finishPreview!: () => void
    const preview = vi.spyOn(capture, "preview").mockImplementation(async () => {
      capture.busy = true
      await new Promise<void>(resolve => { finishPreview = resolve })
      capture.draft = { resolutions: {} }
      capture.plan = plan(capture.importMode === "overwrite")
      capture.busy = false
    })
    const confirm = vi.spyOn(capture, "confirm").mockResolvedValue(undefined)
    await wrapper.get('input[value="overwrite"]').setValue(true)
    await flushPromises()
    expect(preview).toHaveBeenCalledOnce()
    expect(capture.plan).toBeNull()
    expect(wrapper.findAll("button").some(item => item.text().trim().startsWith("确认"))).toBe(false)
    expect(wrapper.text()).toContain("对应位置会变为空")

    finishPreview()
    await flushPromises()
    expect(wrapper.text()).toContain("当前库存 2 张 → 入库后 1 张")
    expect((wrapper.get('input[value="overwrite"]').element as HTMLInputElement).checked).toBe(true)
    await button(wrapper, "确认覆盖入库").trigger("click")
    await flushPromises()
    expect(confirm).toHaveBeenCalledOnce()
    wrapper.unmount()
  })

  it("renders removed discs without an after record and displays the completion summary grid", async () => {
    task = { id: "ffffffff-ffff-4fff-ffff-ffffffffffff", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "ready", discCount: 1 }
    const wrapper = await mountPanel()
    const capture = useDriveCaptureStore()
    capture.draft = { resolutions: {} }
    capture.plan = {
      preview: { captureOverwrite: true, currentCount: 2, nextCount: 1,
        summary: { added: 0, updated: 0, skipped: 1, removed: 1 }, warnings: [],
        removed: [{ id: "old-disc", setName: "摇摆爵士", partition: 2, level: 15, locked: false,
          mainStat: { stat: "atkFlat", value: 316, mode: "flat" }, subStats: [] }],
      },
      conflicts: [], hasUnresolvedConflicts: false,
    }
    await flushPromises()
    expect(capture.importMode).toBe("merge")
    expect(button(wrapper, "确认覆盖入库").exists()).toBe(true)
    await button(wrapper, "查看变化明细（共 1 条）").trigger("click")
    const removedRow = wrapper.get(".capture-differences article")
    expect(removedRow.text()).toContain("移除 · 摇摆爵士 · 2 号位")
    expect(removedRow.text()).toContain("原记录：等级 15")
    expect(removedRow.text()).not.toContain("本次：")

    capture.summary = { added: 0, updated: 0, removed: 1, skipped: 1 }
    capture.importedTaskId = task.id
    await flushPromises()
    expect(stepOf(wrapper)).toBe("done")
    expect(wrapper.text()).toContain("新增 0，更新 0，移除 1")
    wrapper.unmount()
  })

  it("starts a fresh capture for the current account when the last result belongs to a deleted account", async () => {
    task = { id: "ffffffff-ffff-4fff-ffff-ffffffffffff", ownerId: "deleted-owner", ownerLabel: "旧账号", declaredUid: "", phase: "ready", discCount: 1216 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("prepare")
    expect(wrapper.text()).not.toContain("目标账号已被删除")
    expect(wrapper.find('[data-testid="capture-pending-other"]').exists()).toBe(false)
    expect(wrapper.text()).toContain("将导入到：主账号")
    wrapper.unmount()
  })

  it("keeps another account's unimported result reachable without blocking the current account", async () => {
    task = { id: "99999999-9999-4999-9999-999999999999", ownerId: "alt", ownerLabel: "小号", declaredUid: "", phase: "ready", discCount: 300 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("prepare")
    const notice = wrapper.get('[data-testid="capture-pending-other"]')
    expect(notice.text()).toContain("「小号」还有一份未入库的抓包结果（300 张）")
    await button(wrapper, "切换到「小号」先入库").trigger("click")
    await flushPromises()
    expect(useAccountStore().currentOwnerId).toBe("alt")
    expect(stepOf(wrapper)).toBe("review")
    expect(wrapper.text()).toContain("将导入到：小号")
    wrapper.unmount()
  })

  it("returns to the new account's preparation when the account changes after a capture finished", async () => {
    task = { id: "88888888-8888-4888-8888-888888888888", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "ready", discCount: 12 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("review")
    await useAccountStore().switchTo("alt")
    await flushPromises()
    expect(stepOf(wrapper)).toBe("prepare")
    expect(wrapper.find('[data-testid="capture-pending-other"]').text()).toContain("「主账号」还有一份未入库的抓包结果")
    wrapper.unmount()
  })

  it("lets the user discard a read result and capture again", async () => {
    task = { id: "77777777-7777-4777-7777-777777777777", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "ready", discCount: 12 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("review")
    await wrapper.get('[data-testid="capture-discard"]').trigger("click")
    expect(stepOf(wrapper)).toBe("prepare")
    expect(button(wrapper, "开始抓包").attributes("disabled")).toBeUndefined()
    wrapper.unmount()
  })

  it("keeps the scanner as a fallback after an unsupported capture failure", async () => {
    task = { id: "cccccccc-cccc-4ccc-cccc-cccccccccccc", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "failed", errorCode: "VERSION_MAPPING", round: 1 }
    const wrapper = await mountPanel()
    expect(button(wrapper, "重新开始抓包").exists()).toBe(true)
    await button(wrapper, "改用扫描助手").trigger("click")
    expect(wrapper.emitted("use-scanner")).toHaveLength(1)
    wrapper.unmount()
  })
})
