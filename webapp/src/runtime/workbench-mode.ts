import { computed, ref } from "vue"
import { broadcastAppDataSync } from "@runtime/cross-tab-sync"

export const WORKBENCH_MODE_STORAGE_KEY = "zzz-calculator.webapp.workbench-mode.v1"

export type WorkbenchMode = "driveDisc" | "customPanel"

const VALID_WORKBENCH_MODES: readonly WorkbenchMode[] = ["driveDisc", "customPanel"]

export function isValidWorkbenchMode(value: unknown): value is WorkbenchMode {
  return value === "driveDisc" || value === "customPanel"
}

export function normalizeWorkbenchMode(value: unknown): WorkbenchMode {
  return isValidWorkbenchMode(value) ? value : "driveDisc"
}

export function readWorkbenchMode(): WorkbenchMode {
  try {
    if (typeof localStorage === "undefined") return "driveDisc"
    const raw = localStorage.getItem(WORKBENCH_MODE_STORAGE_KEY)
    if (raw === null) return "driveDisc"
    return normalizeWorkbenchMode(raw.trim())
  } catch {
    return "driveDisc"
  }
}

const currentWorkbenchMode = ref<WorkbenchMode>(readWorkbenchMode())

export function reloadWorkbenchModeFromStorage(): WorkbenchMode {
  const next = readWorkbenchMode()
  currentWorkbenchMode.value = next
  return next
}

export function setWorkbenchMode(
  mode: WorkbenchMode,
  options: { broadcast?: boolean } = {},
): WorkbenchMode {
  const next = normalizeWorkbenchMode(mode)
  const changed = currentWorkbenchMode.value !== next
  currentWorkbenchMode.value = next
  try {
    if (typeof localStorage !== "undefined") {
      if (localStorage.getItem(WORKBENCH_MODE_STORAGE_KEY) !== next) {
        localStorage.setItem(WORKBENCH_MODE_STORAGE_KEY, next)
      }
    }
  } catch {
    // Keep in-memory state when localStorage is unavailable or quota-limited.
  }
  if (changed && options.broadcast !== false) {
    broadcastAppDataSync("workbench-mode-changed")
  }
  return next
}

export function useWorkbenchMode() {
  const mode = computed(() => currentWorkbenchMode.value)
  const isCustomPanelMode = computed(() => currentWorkbenchMode.value === "customPanel")
  return {
    mode,
    isCustomPanelMode,
    validModes: VALID_WORKBENCH_MODES,
    setMode: setWorkbenchMode,
    reload: reloadWorkbenchModeFromStorage,
  }
}
