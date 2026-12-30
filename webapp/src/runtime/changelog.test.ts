import { beforeEach, describe, expect, it } from "vitest"
import { CHANGELOG_STATE_STORAGE_KEY } from "@runtime/storage-keys.js"
import type { ReleaseNoteEntry } from "@/data/releaseNotes"
import {
  getPendingReleasePrompt,
  getUnreadReleaseNoteIds,
  resetChangelogForTest,
  useChangelog,
} from "@/runtime/changelog"

const SAMPLE_ENTRIES: ReleaseNoteEntry[] = [
  {
    id: "note-3-silent",
    date: "2026-12-30",
    title: "日常修复",
    level: "silent",
    summary: "小幅修复",
    items: [{ kind: "fixed", text: "修复若干显示问题。" }],
  },
  {
    id: "note-2-highlight",
    date: "2026-12-29",
    title: "重点更新",
    level: "highlight",
    summary: "重大功能上线",
    items: [{ kind: "added", text: "新增属性优先优化器。" }],
  },
  {
    id: "note-1-old",
    date: "2026-12-20",
    title: "历史版本",
    level: "silent",
    summary: "旧更新",
    items: [{ kind: "improved", text: "优化列表性能。" }],
  },
]

const MAJOR_ENTRIES: ReleaseNoteEntry[] = [
  {
    id: "note-4-major",
    date: "2026-12-31",
    title: "必看变更",
    level: "major",
    summary: "需重新计算",
    items: [{ kind: "notice", text: "旧榜单已失效。" }],
  },
  ...SAMPLE_ENTRIES,
]

beforeEach(() => {
  localStorage.clear()
  resetChangelogForTest()
})

describe("changelog helpers", () => {
  it("computes unread ids ahead of lastReadId", () => {
    expect([...getUnreadReleaseNoteIds(SAMPLE_ENTRIES, null)]).toEqual([
      "note-3-silent",
      "note-2-highlight",
      "note-1-old",
    ])
    expect([...getUnreadReleaseNoteIds(SAMPLE_ENTRIES, "note-2-highlight")]).toEqual(["note-3-silent"])
    expect([...getUnreadReleaseNoteIds(SAMPLE_ENTRIES, "note-3-silent")]).toEqual([])
    expect([...getUnreadReleaseNoteIds(SAMPLE_ENTRIES, "missing-id")]).toEqual([
      "note-3-silent",
      "note-2-highlight",
      "note-1-old",
    ])
  })

  it("picks major modal over highlight toast and ignores silent-only updates", () => {
    expect(getPendingReleasePrompt(SAMPLE_ENTRIES, "note-2-highlight")).toBeNull()
    expect(getPendingReleasePrompt(SAMPLE_ENTRIES, "note-1-old")).toEqual({
      mode: "toast",
      entry: SAMPLE_ENTRIES[1],
    })
    expect(getPendingReleasePrompt(MAJOR_ENTRIES, "note-1-old")).toEqual({
      mode: "modal",
      entry: MAJOR_ENTRIES[0],
    })
  })
})

describe("useChangelog", () => {
  it("silently marks a brand-new visitor as caught up without showing unread dot or prompt", () => {
    const changelog = useChangelog(SAMPLE_ENTRIES)
    expect(changelog.hasUnread.value).toBe(false)
    expect(changelog.pendingPrompt.value).toBeNull()

    changelog.tryAutoPrompt({ blocked: false })
    expect(changelog.toastEntry.value).toBeNull()
    expect(changelog.modalOpen.value).toBe(false)

    const saved = JSON.parse(localStorage.getItem(CHANGELOG_STATE_STORAGE_KEY) || "null")
    expect(saved).toEqual({
      version: 1,
      lastReadId: "note-3-silent",
      lastNotifiedId: "note-3-silent",
    })
  })

  it("prompts a returning user once with a toast and persists dismissal without clearing unread dot", () => {
    localStorage.setItem("zzz-calculator.webapp.theme.v1", "dark")
    const changelog = useChangelog(SAMPLE_ENTRIES)

    expect(changelog.hasUnread.value).toBe(true)
    changelog.tryAutoPrompt({ blocked: true })
    expect(changelog.toastEntry.value).toBeNull()

    changelog.tryAutoPrompt({ blocked: false })
    expect(changelog.toastEntry.value?.id).toBe("note-2-highlight")
    expect(changelog.modalOpen.value).toBe(false)

    changelog.dismissChangelogToast()
    expect(changelog.toastEntry.value).toBeNull()
    expect(changelog.hasUnread.value).toBe(true)

    resetChangelogForTest()
    const reloaded = useChangelog(SAMPLE_ENTRIES)
    reloaded.tryAutoPrompt({ blocked: false })
    expect(reloaded.toastEntry.value).toBeNull()
    expect(reloaded.hasUnread.value).toBe(true)
  })

  it("snapshots unread entries on open and clears both unread dot and toast", () => {
    localStorage.setItem("zzz-calculator.webapp.theme.v1", "light")
    const changelog = useChangelog(SAMPLE_ENTRIES)
    changelog.tryAutoPrompt({ blocked: false })
    expect(changelog.toastEntry.value?.id).toBe("note-2-highlight")

    changelog.openChangelogModal()
    expect(changelog.modalOpen.value).toBe(true)
    expect(changelog.toastEntry.value).toBeNull()
    expect(changelog.hasUnread.value).toBe(false)
    expect(changelog.modalUnreadIds.value.has("note-3-silent")).toBe(true)
    expect(changelog.modalUnreadIds.value.has("note-2-highlight")).toBe(true)

    changelog.closeChangelogModal()
    expect(changelog.modalOpen.value).toBe(false)
    expect(changelog.modalUnreadIds.value.size).toBe(0)
  })

  it("auto-opens modal once for major updates and only shows dot for silent updates", () => {
    localStorage.setItem(CHANGELOG_STATE_STORAGE_KEY, JSON.stringify({
      version: 1,
      lastReadId: "note-2-highlight",
      lastNotifiedId: "note-2-highlight",
    }))
    const silentOnly = useChangelog(SAMPLE_ENTRIES)
    expect(silentOnly.hasUnread.value).toBe(true)
    silentOnly.tryAutoPrompt({ blocked: false })
    expect(silentOnly.toastEntry.value).toBeNull()
    expect(silentOnly.modalOpen.value).toBe(false)

    resetChangelogForTest()
    localStorage.setItem(CHANGELOG_STATE_STORAGE_KEY, JSON.stringify({
      version: 1,
      lastReadId: "note-3-silent",
      lastNotifiedId: "note-3-silent",
    }))
    const withMajor = useChangelog(MAJOR_ENTRIES)
    withMajor.tryAutoPrompt({ blocked: false })
    expect(withMajor.modalOpen.value).toBe(true)
    expect(withMajor.hasUnread.value).toBe(false)

    withMajor.closeChangelogModal()
    resetChangelogForTest()
    const reloaded = useChangelog(MAJOR_ENTRIES)
    reloaded.tryAutoPrompt({ blocked: false })
    expect(reloaded.modalOpen.value).toBe(false)
  })

  it("falls back cleanly when persisted JSON is corrupted and syncs across tabs via storage event", () => {
    localStorage.setItem("zzz-calculator.userStore.v1", "{}")
    localStorage.setItem(CHANGELOG_STATE_STORAGE_KEY, "{broken")
    const changelog = useChangelog(SAMPLE_ENTRIES)
    changelog.tryAutoPrompt({ blocked: false })
    expect(changelog.toastEntry.value?.id).toBe("note-2-highlight")

    const syncedPayload = JSON.stringify({
      version: 1,
      lastReadId: "note-3-silent",
      lastNotifiedId: "note-3-silent",
    })
    window.dispatchEvent(new StorageEvent("storage", {
      key: CHANGELOG_STATE_STORAGE_KEY,
      newValue: syncedPayload,
    }))

    expect(changelog.toastEntry.value).toBeNull()
    expect(changelog.hasUnread.value).toBe(false)
  })
})
