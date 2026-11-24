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
const base = () => ({ version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "主账号" }, { id: "alt", label: "小号" }], driveDiscs: [], driveDiscLoadouts: [], imports: [] })

beforeEach(async () => {
  setActivePinia(createPinia())
  localStorage.clear()
  await saveUserDriveDiscStore(base())
  await useAccountStore().load()
  useCatalogStore().loaded = true as any
  task = null
  vi.stubGlobal("fetch", vi.fn(async (url: string, init: any) => {
    if (init?.method === "POST" && url === "/api/drive-capture") {
      task = { id: "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa", ...JSON.parse(init.body), phase: "awaiting_elevation", round: 1, phaseAt: Date.now() }
    }
    return { ok: true, json: async () => ({ ok: true, available: true, supportedClient: "国服正式 Windows PC", task }) }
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

describe("DriveCapturePanel wizard", () => {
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

  it("renders removed discs without an after record and takes the confirmation label from the frozen preview", async () => {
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
    expect(wrapper.get(".is-removed").text()).toBe("1")

    capture.summary = { added: 0, updated: 0, removed: 1 }
    capture.importedTaskId = task.id
    await flushPromises()
    expect(stepOf(wrapper)).toBe("done")
    expect(wrapper.text()).toContain("新增 0，更新 0，移除 1")
    wrapper.unmount()
  })

  it("shows the introduction once and skips it after it is dismissed", async () => {
    const first = await mountPanel()
    expect(stepOf(first)).toBe("intro")
    await first.get(".n-checkbox").trigger("click")
    await button(first, "下一步").trigger("click")
    expect(stepOf(first)).toBe("target")
    first.unmount()

    const second = await mountPanel()
    expect(stepOf(second)).toBe("target")
    second.unmount()
  })

  it("resolves a UID mismatch with two explicit choices instead of a checkbox", async () => {
    localStorage.setItem("zzz-calculator.capture-intro-dismissed.v1", "1")
    localStorage.setItem("zzz-calculator.capture-uid.v1", JSON.stringify({ default: "1234", alt: "5678" }))
    const wrapper = await mountPanel()
    await wrapper.get(".n-input input").setValue("5678")
    await flushPromises()

    const group = wrapper.get('[aria-label="UID 不一致"]')
    expect(group.find(".n-checkbox").exists()).toBe(false)
    expect(button(wrapper, "下一步").attributes("disabled")).toBeDefined()
    expect(group.text()).toContain("切换到「小号」")
    await button(wrapper, "仍使用「主账号」，将声明 UID 改为 5678（不影响 Enka 绑定）").trigger("click")
    expect(button(wrapper, "下一步").attributes("disabled")).toBeUndefined()
    wrapper.unmount()
  })

  it("keeps an in-game user out of capture until they return and explicitly start", async () => {
    localStorage.setItem("zzz-calculator.capture-intro-dismissed.v1", "1")
    const wrapper = await mountPanel()
    await button(wrapper, "下一步").trigger("click")
    await button(wrapper, "我已经进游戏了").trigger("click")
    expect(stepOf(wrapper)).toBe("inGame")
    expect(wrapper.text()).toContain("本次尚未开始抓包")
    expect(wrapper.findAll("button").some(item => item.text().includes("开始抓包"))).toBe(false)
    await button(wrapper, "已回到登录页").trigger("click")
    expect(stepOf(wrapper)).toBe("prepare")
    expect(task).toBeNull()
    await button(wrapper, "我在登录页，开始抓包").trigger("click")
    await flushPromises()
    expect(stepOf(wrapper)).toBe("authorize")
    wrapper.unmount()
  })

  it("starts directly from preparation and then follows the task phase", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    localStorage.setItem("zzz-calculator.capture-intro-dismissed.v1", "1")
    const wrapper = await mountPanel()
    await button(wrapper, "下一步").trigger("click")
    expect(stepOf(wrapper)).toBe("prepare")
    expect(wrapper.text()).toContain("成功后自动同步到「主账号」")
    expect(wrapper.text()).toContain("删除本次完整结果里没有的驱动盘")
    expect(wrapper.find(".n-checkbox").exists()).toBe(false)
    expect(button(wrapper, "我在登录页，开始抓包").attributes("disabled")).toBeUndefined()
    await button(wrapper, "我在登录页，开始抓包").trigger("click")
    await flushPromises()
    expect(stepOf(wrapper)).toBe("authorize")

    task = { ...task, phase: "waiting_login", phaseAt: Date.now() - 30_000 }
    await vi.advanceTimersByTimeAsync(1100)
    await flushPromises()
    expect(stepOf(wrapper)).toBe("login")
    expect(wrapper.text()).toContain("请登录游戏")
    expect(wrapper.text()).toMatch(/2:(29|30)/)

    task = { ...task, phase: "needs_second_login" }
    await vi.advanceTimersByTimeAsync(1100)
    await flushPromises()
    expect(stepOf(wrapper)).toBe("failed")
    expect(wrapper.text()).toContain("再登录一次")
    wrapper.unmount()
  })

  it.each([
    ["VERSION_MAPPING", "重新开始抓包"],
    ["RECOVERY_UNAVAILABLE", "再登录一次"],
    ["UAC_REJECTED", "重新开始"],
  ])("offers a next step for %s and states the inventory is unchanged", async (code, label) => {
    task = { id: "bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "failed", errorCode: code, round: 1 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("failed")
    expect(wrapper.text()).toContain("本地库存未发生任何变化")
    expect(wrapper.text()).toContain(`错误码 ${code}`)
    await button(wrapper, label).trigger("click")
    expect(stepOf(wrapper)).toBe("prepare")
    wrapper.unmount()
  })

  it("explains a capture that has waited over a minute without finding drive discs", async () => {
    task = { id: "dddddddd-dddd-4ddd-dddd-dddddddddddd", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "capturing", round: 1, phaseAt: Date.now() - 30_000 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("working")
    expect(wrapper.find('[data-testid="capture-stalled-hint"]').exists()).toBe(false)
    wrapper.unmount()

    task = { ...task, phaseAt: Date.now() - 70_000 }
    const stalled = await mountPanel()
    expect(stalled.get('[data-testid="capture-stalled-hint"]').text()).toContain("扫描助手")
    stalled.unmount()
  })

  it("starts a fresh capture for the current account when the last result belongs to a deleted account", async () => {
    localStorage.setItem("zzz-calculator.capture-intro-dismissed.v1", "1")
    task = { id: "ffffffff-ffff-4fff-ffff-ffffffffffff", ownerId: "deleted-owner", ownerLabel: "旧账号", declaredUid: "", phase: "ready", discCount: 1216 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("target")
    expect(wrapper.text()).not.toContain("目标账号已被删除")
    expect(wrapper.find('[data-testid="capture-pending-other"]').exists()).toBe(false)
    await button(wrapper, "下一步").trigger("click")
    expect(stepOf(wrapper)).toBe("prepare")
    expect(wrapper.text()).toContain("将导入到：主账号")
    expect(wrapper.text()).toContain("成功后自动同步到「主账号」")
    wrapper.unmount()
  })

  it("keeps another account's unimported result reachable without blocking the current account", async () => {
    localStorage.setItem("zzz-calculator.capture-intro-dismissed.v1", "1")
    task = { id: "99999999-9999-4999-9999-999999999999", ownerId: "alt", ownerLabel: "小号", declaredUid: "", phase: "ready", discCount: 300 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("target")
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
    localStorage.setItem("zzz-calculator.capture-intro-dismissed.v1", "1")
    task = { id: "88888888-8888-4888-8888-888888888888", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "ready", discCount: 12 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("review")
    await useAccountStore().switchTo("alt")
    await flushPromises()
    expect(stepOf(wrapper)).toBe("target")
    expect(wrapper.find('[data-testid="capture-pending-other"]').text()).toContain("「主账号」还有一份未入库的抓包结果")
    wrapper.unmount()
  })

  it("lets the user discard a read result and capture again", async () => {
    localStorage.setItem("zzz-calculator.capture-intro-dismissed.v1", "1")
    task = { id: "77777777-7777-4777-7777-777777777777", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "ready", discCount: 12 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("review")
    await wrapper.get('[data-testid="capture-discard"]').trigger("click")
    expect(stepOf(wrapper)).toBe("prepare")
    expect(button(wrapper, "我在登录页，开始抓包").attributes("disabled")).toBeUndefined()
    wrapper.unmount()
  })

  it("asks for one more login after a capture that could not be decrypted alone", async () => {
    task = { id: "66666666-6666-4666-8666-666666666666", ownerId: "default", ownerLabel: "主账号", declaredUid: "", phase: "failed", errorCode: "RECOVERY_UNAVAILABLE", round: 1 }
    const wrapper = await mountPanel()
    expect(stepOf(wrapper)).toBe("failed")
    expect(wrapper.text()).toContain("还需要再登录一次")
    expect(wrapper.text()).toContain("这次登录的数据已保存")
    expect(button(wrapper, "改用扫描助手").exists()).toBe(true)
    await button(wrapper, "再登录一次").trigger("click")
    expect(stepOf(wrapper)).toBe("prepare")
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
