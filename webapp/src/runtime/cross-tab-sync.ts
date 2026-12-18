import { ref } from "vue"
import { WEBAPP_BUILD_STORAGE_KEY } from "@runtime/build-storage"
import { CUSTOM_PANELS_STORAGE_KEY } from "@runtime/custom-panel-storage"
import { CURRENT_ACCOUNT_STORAGE_KEY, HOME_SELECTION_STORAGE_KEY } from "@runtime/selection-storage.js"

const WORKBENCH_MODE_SYNC_STORAGE_KEY = "zzz-calculator.webapp.workbench-mode.v1"

export const sharedExternalSyncConflict = ref("")

export type AppDataSyncEventKind =
  | "account-switched"
  | "account-mutated"
  | "import-committed"
  | "personal-restore"
  | "browser-cleared"
  | "storage-changed"
  | "workbench-mode-changed"
  | "custom-panel-changed"

export type AppDataSyncEvent = {
  kind: AppDataSyncEventKind
  ownerId?: string
  sourceTabId: string
  timestamp: number
}

const SYNC_CHANNEL_NAME = "zzz-calculator.sync.v1"
const LOCAL_TAB_ID = typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
  ? crypto.randomUUID()
  : `tab-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`

export function broadcastAppDataSync(
  kind: AppDataSyncEventKind,
  ownerOrOptions?: string | { ownerId?: string | null },
) {
  if (typeof BroadcastChannel === "undefined") return
  const rawOwnerId = typeof ownerOrOptions === "string"
    ? ownerOrOptions
    : ownerOrOptions?.ownerId
  const ownerId = String(rawOwnerId ?? "").trim()
  try {
    const channel = new BroadcastChannel(SYNC_CHANNEL_NAME)
    const payload: AppDataSyncEvent = {
      kind,
      ...(ownerId ? { ownerId } : {}),
      sourceTabId: LOCAL_TAB_ID,
      timestamp: Date.now(),
    }
    channel.postMessage(payload)
    channel.close()
  } catch {
    // Best-effort hint only; persistence locks and write-time fences enforce safety.
  }
}

export function subscribeAppDataSync(onExternalChange: (event: AppDataSyncEvent) => void): () => void {
  let channel: BroadcastChannel | null = null
  if (typeof BroadcastChannel !== "undefined") {
    try {
      channel = new BroadcastChannel(SYNC_CHANNEL_NAME)
      channel.onmessage = messageEvent => {
        const data = messageEvent?.data as AppDataSyncEvent | undefined
        if (!data || typeof data !== "object" || data.sourceTabId === LOCAL_TAB_ID) return
        onExternalChange(data)
      }
    } catch {
      channel = null
    }
  }

  const watchedStorageKeys = new Set([
    CURRENT_ACCOUNT_STORAGE_KEY,
    WEBAPP_BUILD_STORAGE_KEY,
    HOME_SELECTION_STORAGE_KEY,
    WORKBENCH_MODE_SYNC_STORAGE_KEY,
    CUSTOM_PANELS_STORAGE_KEY,
  ])
  const handleStorage = (event: StorageEvent) => {
    if (event.key !== null && !watchedStorageKeys.has(event.key)) return
    let kind: AppDataSyncEventKind = "storage-changed"
    if (event.key === CURRENT_ACCOUNT_STORAGE_KEY) {
      kind = "account-switched"
    } else if (event.key === WORKBENCH_MODE_SYNC_STORAGE_KEY) {
      kind = "workbench-mode-changed"
    } else if (event.key === CUSTOM_PANELS_STORAGE_KEY) {
      kind = "custom-panel-changed"
    }
    onExternalChange({
      kind,
      ...(event.key === CURRENT_ACCOUNT_STORAGE_KEY && event.newValue ? { ownerId: event.newValue } : {}),
      sourceTabId: "storage-event",
      timestamp: Date.now(),
    })
  }
  if (typeof window !== "undefined") {
    window.addEventListener("storage", handleStorage)
  }

  return () => {
    if (channel) {
      try {
        channel.close()
      } catch {
        // Ignore teardown errors
      }
      channel = null
    }
    if (typeof window !== "undefined") {
      window.removeEventListener("storage", handleStorage)
    }
  }
}
