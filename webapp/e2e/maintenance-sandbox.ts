import { realpathSync, statSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { tmpdir } from "node:os"

export function canonicalSandboxPath(targetPath: string | undefined | null): string {
  const raw = String(targetPath ?? "").trim()
  if (!raw) return ""
  const resolved = path.resolve(raw)
  let normalized = resolved
  try {
    normalized = realpathSync.native(resolved)
    if (!statSync(normalized).isDirectory()) return ""
  } catch {
    return ""
  }
  return process.platform === "win32" ? normalized.toLowerCase() : normalized
}

export function isIsolatedMaintenanceSandbox(params: {
  flag?: string
  rootPath: string
  tempDir?: string
  dataDir?: string
  maintenanceEnabled?: string
  port?: number | string
}): boolean {
  if (params.flag !== "1") return false
  if (params.maintenanceEnabled !== "true") return false
  const port = Number(params.port)
  if (!Number.isInteger(port) || port < 12000 || port > 65535) return false

  const canonicalRoot = canonicalSandboxPath(params.rootPath)
  const canonicalTmp = canonicalSandboxPath(params.tempDir ?? tmpdir())
  const canonicalData = canonicalSandboxPath(params.dataDir)
  if (!canonicalRoot || !canonicalTmp || !canonicalData) return false

  const expectedData = path.join(canonicalRoot, "zzz-agent-browser-data")
  return path.dirname(canonicalRoot) === canonicalTmp
    && path.basename(canonicalRoot).startsWith("zzz-agent-browser-")
    && canonicalData === expectedData
}

const root = import.meta.url.startsWith("file://")
  ? path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..")
  : path.resolve(process.cwd(), "..")

// Require the disposable checkout itself, not just a matching directory name.
export const maintenanceSandbox = isIsolatedMaintenanceSandbox({
  flag: process.env.ZZZ_MAINTENANCE_BROWSER,
  rootPath: root,
  tempDir: tmpdir(),
  dataDir: process.env.ZZZ_CALCULATOR_DATA_DIR,
  maintenanceEnabled: process.env.MAINTENANCE_ENABLED,
  port: process.env.PLAYWRIGHT_PORT,
})

if (process.env.ZZZ_MAINTENANCE_BROWSER === "1" && !maintenanceSandbox) {
  throw new Error("Missing isolated maintenance checkout, catalog or test port")
}
