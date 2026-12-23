import { mkdtempSync, mkdirSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, it } from "vitest"
import { canonicalSandboxPath, isIsolatedMaintenanceSandbox } from "../../e2e/maintenance-sandbox"

describe("maintenance-sandbox path normalization", () => {
  it("accepts symlink/alias equivalent isolated sandbox paths and rejects non-isolated checkouts", () => {
    const baseTmp = mkdtempSync(path.join(tmpdir(), "zzz-sandbox-test-"))
    const checkout = path.join(baseTmp, "zzz-agent-browser-demo")
    const dataDir = path.join(checkout, "zzz-agent-browser-data")
    const aliasTmp = path.join(baseTmp, "tmp-link")
    mkdirSync(dataDir, { recursive: true })
    try {
      symlinkSync(baseTmp, aliasTmp, "junction")
      expect(canonicalSandboxPath(aliasTmp)).toBe(canonicalSandboxPath(baseTmp))
      expect(isIsolatedMaintenanceSandbox({
        flag: "1",
        rootPath: path.join(aliasTmp, "zzz-agent-browser-demo"),
        tempDir: baseTmp,
        dataDir,
        maintenanceEnabled: "true",
        port: 18123,
      })).toBe(true)

      const nested = path.join(baseTmp, "zzz-agent-browser-secondary")
      const link = path.join(nested, "zzz-agent-browser-data")
      const params = { flag: "1", rootPath: nested, tempDir: baseTmp, dataDir: link, maintenanceEnabled: "true", port: 18123 }
      expect(isIsolatedMaintenanceSandbox(params)).toBe(false)
      mkdirSync(nested)
      symlinkSync(dataDir, link, "junction")
      expect(isIsolatedMaintenanceSandbox(params)).toBe(false)

      // Reject non-disposable directory name or mismatched data directory
      expect(isIsolatedMaintenanceSandbox({
        flag: "1",
        rootPath: baseTmp,
        tempDir: path.dirname(baseTmp),
        dataDir: path.join(baseTmp, "data"),
        maintenanceEnabled: "true",
        port: 18123,
      })).toBe(false)

      // Reject out-of-range port or disabled maintenance
      expect(isIsolatedMaintenanceSandbox({
        flag: "1",
        rootPath: checkout,
        tempDir: baseTmp,
        dataDir,
        maintenanceEnabled: "false",
        port: 18123,
      })).toBe(false)
      expect(isIsolatedMaintenanceSandbox({
        flag: "1",
        rootPath: checkout,
        tempDir: baseTmp,
        dataDir,
        maintenanceEnabled: "true",
        port: 8080,
      })).toBe(false)
    } finally {
      rmSync(baseTmp, { recursive: true, force: true })
    }
  })
})
