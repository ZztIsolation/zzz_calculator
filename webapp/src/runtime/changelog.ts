import { computed, readonly, ref } from "vue"
import { CHANGELOG_STATE_STORAGE_KEY } from "@runtime/storage-keys.js"
import { RELEASE_NOTES, type ReleaseNoteEntry } from "@/data/releaseNotes"

const SITE_KEY_PREFIX = "zzz-calculator."

export interface ChangelogPersistedState {
  version: 1
  lastReadId: string | null
  lastNotifiedId: string | null
}

export type ChangelogAutoPrompt =
  | { mode: "modal"; entry: ReleaseNoteEntry }
  | { mode: "toast"; entry: ReleaseNoteEntry }

const state = ref<{ lastReadId: string | null; lastNotifiedId: string | null }>({
  lastReadId: null,
  lastNotifiedId: null,
})
const activeEntries = ref<readonly ReleaseNoteEntry[]>(RELEASE_NOTES)
const modalOpen = ref(false)
const toastEntry = ref<ReleaseNoteEntry | null>(null)
const modalUnreadIds = ref<ReadonlySet<string>>(new Set())

let initialized = false
let storageListenerAttached = false

function latestEntryId(entries: readonly ReleaseNoteEntry[]): string | null {
  return entries[0]?.id ?? null
}

function parsePersistedState(raw: string | null): ChangelogPersistedState | null {
  if (!raw) return null
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== "object" || parsed.version !== 1) return null
    const lastReadId = typeof parsed.lastReadId === "string" && parsed.lastReadId.trim()
      ? parsed.lastReadId
      : parsed.lastReadId === null
        ? null
        : undefined
    const lastNotifiedId = typeof parsed.lastNotifiedId === "string" && parsed.lastNotifiedId.trim()
      ? parsed.lastNotifiedId
      : parsed.lastNotifiedId === null
        ? null
        : undefined
    if (lastReadId === undefined || lastNotifiedId === undefined) return null
    return {
      version: 1,
      lastReadId,
      lastNotifiedId,
    }
  } catch {
    return null
  }
}

function hasExistingSiteStorage(): boolean {
  try {
    if (typeof localStorage === "undefined") return false
    for (let index = 0; index < localStorage.length; index += 1) {
      const key = localStorage.key(index)
      if (key && key !== CHANGELOG_STATE_STORAGE_KEY && key.startsWith(SITE_KEY_PREFIX)) {
        return true
      }
    }
    return false
  } catch {
    return false
  }
}

function readPersistedState(): ChangelogPersistedState | null {
  try {
    if (typeof localStorage === "undefined") return null
    return parsePersistedState(localStorage.getItem(CHANGELOG_STATE_STORAGE_KEY))
  } catch {
    return null
  }
}

function writePersistedState(next: { lastReadId: string | null; lastNotifiedId: string | null }) {
  state.value = { lastReadId: next.lastReadId, lastNotifiedId: next.lastNotifiedId }
  try {
    if (typeof localStorage === "undefined") return
    const payload: ChangelogPersistedState = {
      version: 1,
      lastReadId: next.lastReadId,
      lastNotifiedId: next.lastNotifiedId,
    }
    localStorage.setItem(CHANGELOG_STATE_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // 存储不可用时本次会话仍保持内存状态。
  }
}

function entriesAheadOf(
  entries: readonly ReleaseNoteEntry[],
  markerId: string | null,
): readonly ReleaseNoteEntry[] {
  if (!entries.length) return []
  if (!markerId) return entries
  const index = entries.findIndex(entry => entry.id === markerId)
  return index === -1 ? entries : entries.slice(0, index)
}

export function getUnreadReleaseNoteIds(
  entries: readonly ReleaseNoteEntry[],
  lastReadId: string | null,
): Set<string> {
  return new Set(entriesAheadOf(entries, lastReadId).map(entry => entry.id))
}

export function getPendingReleasePrompt(
  entries: readonly ReleaseNoteEntry[],
  lastNotifiedId: string | null,
): ChangelogAutoPrompt | null {
  const unseen = entriesAheadOf(entries, lastNotifiedId)
  const major = unseen.find(entry => entry.level === "major")
  if (major) return { mode: "modal", entry: major }
  const highlight = unseen.find(entry => entry.level === "highlight")
  if (highlight) return { mode: "toast", entry: highlight }
  return null
}

function handleStorageEvent(event: StorageEvent) {
  if (event.key !== CHANGELOG_STATE_STORAGE_KEY && event.key !== null) return
  const parsed = event.key === CHANGELOG_STATE_STORAGE_KEY
    ? parsePersistedState(event.newValue)
    : readPersistedState()
  if (!parsed) return
  state.value = {
    lastReadId: parsed.lastReadId,
    lastNotifiedId: parsed.lastNotifiedId,
  }
  if (toastEntry.value) {
    const stillUnseen = entriesAheadOf(activeEntries.value, state.value.lastNotifiedId)
    if (!stillUnseen.some(entry => entry.id === toastEntry.value?.id)) {
      toastEntry.value = null
    }
  }
}

function attachStorageListener() {
  if (storageListenerAttached || typeof window === "undefined") return
  storageListenerAttached = true
  window.addEventListener("storage", handleStorageEvent)
}

export function initChangelog(options: { entries?: readonly ReleaseNoteEntry[]; force?: boolean } = {}) {
  const entries = options.entries ?? activeEntries.value
  if (options.entries) activeEntries.value = options.entries
  if (initialized && !options.force) return
  initialized = true
  attachStorageListener()

  const persisted = readPersistedState()
  if (persisted) {
    state.value = {
      lastReadId: persisted.lastReadId,
      lastNotifiedId: persisted.lastNotifiedId,
    }
    return
  }

  const latestId = latestEntryId(entries)
  if (hasExistingSiteStorage()) {
    // 回访老用户首次接入更新日志时暂不落盘，等待提示展示后关闭或查看再确认。
    state.value = { lastReadId: null, lastNotifiedId: null }
  } else {
    // 纯新访客首屏静默标记为已读且已提醒，避免打扰。
    writePersistedState({ lastReadId: latestId, lastNotifiedId: latestId })
  }
}

const unreadIds = computed(() => getUnreadReleaseNoteIds(activeEntries.value, state.value.lastReadId))
const hasUnread = computed(() => unreadIds.value.size > 0)
const pendingPrompt = computed(() => getPendingReleasePrompt(activeEntries.value, state.value.lastNotifiedId))

function openChangelogModal() {
  modalUnreadIds.value = new Set(unreadIds.value)
  toastEntry.value = null
  modalOpen.value = true
  const latestId = latestEntryId(activeEntries.value)
  writePersistedState({
    lastReadId: latestId ?? state.value.lastReadId,
    lastNotifiedId: latestId ?? state.value.lastNotifiedId,
  })
}

function closeChangelogModal() {
  modalOpen.value = false
  modalUnreadIds.value = new Set()
}

function dismissChangelogToast() {
  toastEntry.value = null
  const latestId = latestEntryId(activeEntries.value)
  writePersistedState({
    lastReadId: state.value.lastReadId,
    lastNotifiedId: latestId ?? state.value.lastNotifiedId,
  })
}

function tryAutoPrompt(options: { blocked: boolean }) {
  if (options.blocked || modalOpen.value) return
  const prompt = pendingPrompt.value
  if (!prompt) return
  if (prompt.mode === "modal") {
    openChangelogModal()
    return
  }
  toastEntry.value = prompt.entry
}

export function useChangelog(entries?: readonly ReleaseNoteEntry[]) {
  if (entries) {
    initChangelog({ entries, force: true })
  } else {
    initChangelog()
  }
  return {
    entries: readonly(activeEntries),
    state: readonly(state),
    unreadIds,
    hasUnread,
    pendingPrompt,
    modalOpen: readonly(modalOpen),
    toastEntry: readonly(toastEntry),
    modalUnreadIds: readonly(modalUnreadIds),
    openChangelogModal,
    closeChangelogModal,
    dismissChangelogToast,
    tryAutoPrompt,
  }
}

export function resetChangelogForTest() {
  initialized = false
  activeEntries.value = RELEASE_NOTES
  state.value = { lastReadId: null, lastNotifiedId: null }
  modalOpen.value = false
  toastEntry.value = null
  modalUnreadIds.value = new Set()
  if (storageListenerAttached && typeof window !== "undefined") {
    window.removeEventListener("storage", handleStorageEvent)
    storageListenerAttached = false
  }
}
