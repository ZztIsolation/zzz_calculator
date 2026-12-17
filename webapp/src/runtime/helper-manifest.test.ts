import { afterEach, describe, expect, it, vi } from "vitest"
import bundledCaptureManifest from "@config/capture-manifest.json"
import bundledHelperManifest from "@config/helper-manifest.json"
import {
  BUNDLED_HELPER_DOWNLOAD_URL,
  BUNDLED_HELPER_VERSION,
  CAPTURE_MIN_HELPER_VERSION,
  getHelperDownloadUrl,
  getLatestHelperVersion,
  helperReleaseState,
  loadHelperManifest,
  OCR_MIN_HELPER_VERSION,
  parseRemoteHelperManifest,
  releaseVersionAtLeast,
  resetHelperManifestForTest,
} from "@runtime/helper-manifest"
import {
  confirmPendingHelperUpdateOnBridge,
  startHelperRestartReconnect,
} from "@runtime/helper-update-session"

describe("helper-manifest single source of truth", () => {
  afterEach(() => {
    resetHelperManifestForTest()
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("derives bundled defaults directly from config manifests", () => {
    expect(BUNDLED_HELPER_VERSION).toBe(bundledHelperManifest.version)
    expect(BUNDLED_HELPER_DOWNLOAD_URL).toBe(bundledHelperManifest.packageUrls[0])
    expect(CAPTURE_MIN_HELPER_VERSION).toBe(bundledCaptureManifest.launcherMinVersion)
    expect(releaseVersionAtLeast(BUNDLED_HELPER_VERSION, OCR_MIN_HELPER_VERSION)).toBe(true)
    expect(releaseVersionAtLeast(BUNDLED_HELPER_VERSION, CAPTURE_MIN_HELPER_VERSION)).toBe(true)
    expect(getLatestHelperVersion()).toBe(bundledHelperManifest.version)
    expect(getHelperDownloadUrl()).toBe(bundledHelperManifest.packageUrls[0])
  })

  it("refreshes helper version and download URL from remote helper-manifest.json when newer", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        schemaVersion: 1,
        version: "1.4.2",
        packageUrls: [
          "https://download.zzzcaculator.top/downloads/zzz-scanner/helper/1.4.2/ZZZ-Scanner-Helper.exe",
          "https://zzzcaculator.top/downloads/zzz-scanner/helper/1.4.2/ZZZ-Scanner-Helper.exe",
        ],
        sha256: "a".repeat(64),
        size: 9_123_456,
      }),
    })))

    await loadHelperManifest(true)

    expect(helperReleaseState.source).toBe("remote")
    expect(getLatestHelperVersion()).toBe("1.4.2")
    expect(getHelperDownloadUrl()).toBe(
      "https://download.zzzcaculator.top/downloads/zzz-scanner/helper/1.4.2/ZZZ-Scanner-Helper.exe",
    )
  })

  it("ignores stale or invalid remote helper manifests and keeps bundled baseline", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        schemaVersion: 1,
        version: "1.3.1",
        packageUrls: [
          "https://download.zzzcaculator.top/downloads/zzz-scanner/helper/1.3.1/ZZZ-Scanner-Helper.exe",
        ],
        sha256: "b".repeat(64),
        size: 8_267_264,
      }),
    })))

    await loadHelperManifest(true)

    expect(helperReleaseState.source).toBe("bundled")
    expect(getLatestHelperVersion()).toBe(BUNDLED_HELPER_VERSION)
    expect(getHelperDownloadUrl()).toBe(BUNDLED_HELPER_DOWNLOAD_URL)
    expect(parseRemoteHelperManifest({
      schemaVersion: 1,
      version: "1.5.0",
      packageUrls: ["http://evil.example.com/ZZZ-Scanner-Helper.exe"],
      sha256: "a".repeat(64),
      size: 100,
    })).toBeNull()
  })

  it("verifies diagnostics and commits pending helper update transactions across reconnects", async () => {
    vi.useFakeTimers()
    let attempt = 0
    const bridge = {
      helperVersion: "",
      protocolVersion: 0,
      helperUpdate: null as any,
      connect: vi.fn(async () => {
        attempt += 1
        if (attempt === 1) throw new Error("restarting")
        bridge.helperVersion = "1.4.0"
        bridge.protocolVersion = 5
        bridge.helperUpdate = { state: "pending_confirmation", transactionId: "tx-140", previousVersion: "1.3.1" }
        return {
          version: "1.4.0",
          protocolVersion: 5,
          helperUpdate: bridge.helperUpdate,
        }
      }),
      getDiagnostics: vi.fn(async () => ({ helperVersion: "1.4.0", protocolVersion: 5 })),
      confirmHelperUpdate: vi.fn(async (transactionId: string) => ({
        committed: true,
        transactionId,
        previousVersion: "1.3.1",
      })),
    }

    const onReady = vi.fn()
    const onTimeout = vi.fn()
    const onConfirmationError = vi.fn()
    const stop = startHelperRestartReconnect(bridge, {
      pollIntervalMs: 1000,
      timeoutMs: 10_000,
      onReady,
      onTimeout,
      onConfirmationError,
    })

    await vi.advanceTimersByTimeAsync(1000)
    expect(onReady).not.toHaveBeenCalled()

    await vi.advanceTimersByTimeAsync(1000)
    expect(bridge.getDiagnostics).toHaveBeenCalledTimes(1)
    expect(bridge.confirmHelperUpdate).toHaveBeenCalledWith("tx-140")
    expect(onReady).toHaveBeenCalledTimes(1)
    expect(onConfirmationError).not.toHaveBeenCalled()
    expect(onTimeout).not.toHaveBeenCalled()
    stop()
  })

  it("rejects helper update confirmation when diagnostics reports an unexpected version", async () => {
    const bridge = {
      getDiagnostics: vi.fn(async () => ({ helperVersion: "1.0.0", protocolVersion: 2 })),
      confirmHelperUpdate: vi.fn(),
    }

    await expect(confirmPendingHelperUpdateOnBridge(bridge, {
      helperUpdate: { state: "pending_confirmation", transactionId: "tx-bad", previousVersion: "1.3.1" },
    })).rejects.toThrow(/自检返回异常版本/)
    expect(bridge.confirmHelperUpdate).not.toHaveBeenCalled()
  })
})
