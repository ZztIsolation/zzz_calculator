export const SCANNER_STORAGE_ROOT_CACHE_KEY = "zzz-calculator.scanner.last-storage-root.v1"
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
