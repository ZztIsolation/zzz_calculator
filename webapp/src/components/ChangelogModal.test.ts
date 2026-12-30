import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import ChangelogModal from "@/components/ChangelogModal.vue"
import ChangelogToast from "@/components/ChangelogToast.vue"
import { GITHUB_CHANGELOG_URL, type ReleaseNoteEntry } from "@/data/releaseNotes"

vi.mock("naive-ui", () => ({
  NButton: { emits: ["click"], template: '<button @click="$emit(\'click\')"><slot /></button>' },
  NModal: {
    props: ["show", "title"],
    emits: ["update:show"],
    template: '<div v-if="show" data-testid="n-modal-stub"><h2>{{ title }}</h2><slot /><slot name="footer" /></div>',
  },
}))

const ENTRIES: ReleaseNoteEntry[] = [
  {
    id: "latest",
    date: "2026-12-29",
    title: "最新重点更新",
    level: "highlight",
    summary: "这是最新重点更新摘要。",
    items: [
      { kind: "added", text: "新增功能 A。" },
      { kind: "improved", text: "优化体验 B。" },
      { kind: "fixed", text: "修复问题 C。" },
      { kind: "notice", text: "注意事项 D。" },
    ],
  },
  {
    id: "older",
    date: "2026-12-20",
    title: "较早更新",
    level: "silent",
    summary: "较早摘要。",
    items: [{ kind: "added", text: "旧功能。" }],
  },
]

describe("ChangelogModal", () => {
  it("renders entries in order with category labels, unread badges, and GitHub link", async () => {
    const wrapper = mount(ChangelogModal, {
      props: {
        show: true,
        entries: ENTRIES,
        unreadIds: new Set(["latest"]),
      },
    })

    const modal = wrapper.get('[data-testid="changelog-modal"]')
    const cards = modal.findAll(".changelog-entry")
    expect(cards).toHaveLength(2)
    expect(cards[0]!.text()).toContain("2026-12-29")
    expect(cards[0]!.text()).toContain("最新重点更新")
    expect(cards[0]!.find('[data-testid="changelog-entry-new"]').exists()).toBe(true)
    expect(cards[0]!.text()).toContain("新增")
    expect(cards[0]!.text()).toContain("优化")
    expect(cards[0]!.text()).toContain("修复")
    expect(cards[0]!.text()).toContain("注意")
    expect(cards[1]!.find('[data-testid="changelog-entry-new"]').exists()).toBe(false)

    const link = wrapper.get('[data-testid="changelog-github-link"]')
    expect(link.attributes("href")).toBe(GITHUB_CHANGELOG_URL)
    expect(link.attributes("target")).toBe("_blank")
    expect(link.attributes("rel")).toBe("noopener noreferrer")

    await wrapper.get('[data-testid="changelog-modal-close"]').trigger("click")
    expect(wrapper.emitted("update:show")).toEqual([[false]])
  })
})

describe("ChangelogToast", () => {
  it("renders highlight entry and emits view and dismiss actions", async () => {
    const wrapper = mount(ChangelogToast, {
      props: { entry: ENTRIES[0]! },
    })

    const toast = wrapper.get('[data-testid="changelog-toast"]')
    expect(toast.text()).toContain("网站已更新 · 2026-12-29")
    expect(toast.text()).toContain("最新重点更新")
    expect(toast.text()).toContain("这是最新重点更新摘要。")

    await wrapper.get('[data-testid="changelog-toast-view"]').trigger("click")
    expect(wrapper.emitted("view")).toHaveLength(1)

    await wrapper.get('[data-testid="changelog-toast-dismiss"]').trigger("click")
    await wrapper.get('[data-testid="changelog-toast-close"]').trigger("click")
    expect(wrapper.emitted("dismiss")).toHaveLength(2)
  })

  it("renders nothing when entry is null", () => {
    const wrapper = mount(ChangelogToast, {
      props: { entry: null },
    })
    expect(wrapper.find('[data-testid="changelog-toast"]').exists()).toBe(false)
  })
})
