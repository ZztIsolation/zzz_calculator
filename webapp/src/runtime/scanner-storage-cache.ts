export const SCANNER_STORAGE_ROOT_CACHE_KEY = "zzz-calculator.scanner.last-storage-root.v1"
export const HELPER_EVER_CONNECTED_KEY = "zzz-calculator.helper.ever-connected.v1"
export const DEFAULT_SCANNER_STORAGE_ROOT = "%LOCALAPPDATA%\\ZZZScannerNext"

export function readCachedScannerStorageRoot(): string {
  try {
    if (typeof localStorage === "undefined") return ""
    return String(localStorage.getItem(SCANNER_STORAGE_ROOT_CACHE_KEY) ?? "").trim()
  } catch {
    return ""
  }
}

export function rememberScannerStorageRoot(rawRoot: unknown): string {
  const root = String(rawRoot ?? "").trim()
  if (!root) return ""
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SCANNER_STORAGE_ROOT_CACHE_KEY, root)
    }
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
  return root
}

export function hasEverConnectedHelper(): boolean {
  try {
    if (typeof localStorage === "undefined") return false
    if (localStorage.getItem(HELPER_EVER_CONNECTED_KEY) === "1") return true
    return Boolean(readCachedScannerStorageRoot())
  } catch {
    return false
  }
}

export function markHelperEverConnected(): void {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(HELPER_EVER_CONNECTED_KEY, "1")
    }
  } catch {
    // Ignore storage quota or private-mode restrictions.
  }
}
