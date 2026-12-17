import { reactive } from "vue"
import bundledCaptureManifest from "@config/capture-manifest.json"
import bundledHelperManifest from "@config/helper-manifest.json"

export const HELPER_MANIFEST_URL = "/downloads/zzz-scanner/helper-manifest.json"

const RELEASE_VERSION_RE = /^\d+\.\d+\.\d+(?:\.\d+)?$/
const SHA256_RE = /^[a-f0-9]{64}$/i

export interface HelperManifestSnapshot {
  schemaVersion: number
  version: string
  packageUrls: string[]
  sha256: string
  size: number
}

export interface HelperReleaseState {
  version: string
  downloadUrl: string
  mirrorDownloadUrl: string
  packageUrls: string[]
  loaded: boolean
  source: "bundled" | "remote"
}

function isLoopbackHost(hostname: string): boolean {
  const lower = hostname.toLowerCase()
  return lower === "127.0.0.1" || lower === "localhost" || lower === "::1" || lower === "[::1]"
}

export function isTrustedHelperArtifactUrl(rawUrl: unknown): boolean {
  const text = String(rawUrl ?? "").trim()
  if (!text) return false
  try {
    const parsed = new URL(text)
    if (parsed.protocol === "https:") return true
    if (parsed.protocol === "http:" && isLoopbackHost(parsed.hostname)) return true
    return false
  } catch {
    return false
  }
}

function sanitizePackageUrls(urls: unknown): string[] {
  if (!Array.isArray(urls)) return []
  const cleaned: string[] = []
  for (const item of urls) {
    const text = String(item ?? "").trim()
    if (text && isTrustedHelperArtifactUrl(text) && !cleaned.includes(text)) {
      cleaned.push(text)
    }
  }
  return cleaned
}

export function compareReleaseVersions(left: unknown, right: unknown): number {
  const parse = (value: unknown) => {
    const text = String(value ?? "").trim()
    if (!text) return [0]
    return text.split(".").map(part => {
      const n = Number(part)
      return Number.isFinite(n) ? n : 0
    })
  }
  const a = parse(left)
  const b = parse(right)
  const len = Math.max(a.length, b.length)
  for (let index = 0; index < len; index += 1) {
    const delta = (a[index] ?? 0) - (b[index] ?? 0)
    if (delta !== 0) return delta
  }
  return 0
}

export function releaseVersionAtLeast(actual = "", required = ""): boolean {
  return compareReleaseVersions(actual, required) >= 0
}

const bundledUrls = sanitizePackageUrls(bundledHelperManifest.packageUrls)
export const BUNDLED_HELPER_VERSION = String(bundledHelperManifest.version ?? "").trim()
export const BUNDLED_HELPER_DOWNLOAD_URLS = Object.freeze([...bundledUrls])
export const BUNDLED_HELPER_DOWNLOAD_URL = BUNDLED_HELPER_DOWNLOAD_URLS[0] ?? ""
export const BUNDLED_HELPER_MIRROR_DOWNLOAD_URL = BUNDLED_HELPER_DOWNLOAD_URLS[1] ?? BUNDLED_HELPER_DOWNLOAD_URL

export const OCR_MIN_HELPER_VERSION = (
  typeof __ZZZ_SCANNER_LAUNCHER_MIN_VERSION__ === "string" && __ZZZ_SCANNER_LAUNCHER_MIN_VERSION__.trim()
    ? __ZZZ_SCANNER_LAUNCHER_MIN_VERSION__.trim()
    : BUNDLED_HELPER_VERSION
)

export const CAPTURE_MIN_HELPER_VERSION = String(
  bundledCaptureManifest.launcherMinVersion ?? BUNDLED_HELPER_VERSION,
).trim() || BUNDLED_HELPER_VERSION

function createBundledReleaseState(): HelperReleaseState {
  return {
    version: BUNDLED_HELPER_VERSION,
    downloadUrl: BUNDLED_HELPER_DOWNLOAD_URL,
    mirrorDownloadUrl: BUNDLED_HELPER_MIRROR_DOWNLOAD_URL,
    packageUrls: [...BUNDLED_HELPER_DOWNLOAD_URLS],
    loaded: false,
    source: "bundled",
  }
}

export const helperReleaseState = reactive<HelperReleaseState>(createBundledReleaseState())

let pendingManifestRequest: Promise<HelperReleaseState> | null = null

export function parseRemoteHelperManifest(raw: unknown): HelperManifestSnapshot | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const candidate = raw as Record<string, unknown>
  if (candidate.schemaVersion !== 1) return null
  const version = String(candidate.version ?? "").trim()
  if (!RELEASE_VERSION_RE.test(version)) return null
  const packageUrls = sanitizePackageUrls(candidate.packageUrls)
  if (packageUrls.length === 0) return null
  const sha256 = String(candidate.sha256 ?? "").trim()
  if (!SHA256_RE.test(sha256)) return null
  const size = Number(candidate.size)
  if (!Number.isInteger(size) || size <= 0) return null
  return {
    schemaVersion: 1,
    version,
    packageUrls,
    sha256: sha256.toLowerCase(),
    size,
  }
}

export async function loadHelperManifest(force = false): Promise<HelperReleaseState> {
  if (helperReleaseState.loaded && !force) {
    return helperReleaseState
  }
  if (pendingManifestRequest && !force) {
    return pendingManifestRequest
  }
  let task: Promise<HelperReleaseState> | null = null
  task = (async () => {
    try {
      if (typeof fetch !== "function") {
        helperReleaseState.loaded = true
        return helperReleaseState
      }
      const response = await fetch(HELPER_MANIFEST_URL, { cache: "no-store" })
      if (!response.ok) {
        helperReleaseState.loaded = true
        return helperReleaseState
      }
      const parsed = parseRemoteHelperManifest(await response.json())
      if (parsed && compareReleaseVersions(parsed.version, BUNDLED_HELPER_VERSION) >= 0) {
        helperReleaseState.version = parsed.version
        helperReleaseState.packageUrls = [...parsed.packageUrls]
        helperReleaseState.downloadUrl = parsed.packageUrls[0] ?? BUNDLED_HELPER_DOWNLOAD_URL
        helperReleaseState.mirrorDownloadUrl = parsed.packageUrls[1] ?? helperReleaseState.downloadUrl
        helperReleaseState.source = "remote"
      }
      helperReleaseState.loaded = true
      return helperReleaseState
    } catch {
      helperReleaseState.loaded = true
      return helperReleaseState
    } finally {
      if (pendingManifestRequest === task) {
        pendingManifestRequest = null
      }
    }
  })()
  pendingManifestRequest = task
  return task
}

export function getLatestHelperVersion(): string {
  return helperReleaseState.version || BUNDLED_HELPER_VERSION
}

export function getHelperDownloadUrl(): string {
  return helperReleaseState.downloadUrl || BUNDLED_HELPER_DOWNLOAD_URL
}

export function getHelperMirrorDownloadUrl(): string {
  return helperReleaseState.mirrorDownloadUrl || BUNDLED_HELPER_MIRROR_DOWNLOAD_URL
}

export function resetHelperManifestForTest(): void {
  pendingManifestRequest = null
  const fresh = createBundledReleaseState()
  helperReleaseState.version = fresh.version
  helperReleaseState.downloadUrl = fresh.downloadUrl
  helperReleaseState.mirrorDownloadUrl = fresh.mirrorDownloadUrl
  helperReleaseState.packageUrls = fresh.packageUrls
  helperReleaseState.loaded = fresh.loaded
  helperReleaseState.source = fresh.source
}
