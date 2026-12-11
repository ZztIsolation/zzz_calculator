import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { existsSync, readFileSync, statSync } from "node:fs"
import { dirname, join, normalize } from "node:path"
import { fileURLToPath } from "node:url"

const originalWindow = globalThis.window
const originalDocument = globalThis.document
const originalFetch = globalThis.fetch
const originalWebSocket = globalThis.WebSocket

function installDom() {
    const appended = []
    globalThis.window = { location: { origin: "http://localhost:8787" } }
    globalThis.document = {
        createElement(tag) {
            return {
                tag,
                hidden: false,
                src: "",
                remove() {
                    this.removed = true
                },
            }
        },
        body: {
            append(node) {
                appended.push(node)
            },
        },
    }
    return appended
}

function okJson(payload) {
    return {
        ok: true,
        json: async () => payload,
    }
}

async function loadBridge() {
    return await import(`../webapp/src/runtime/scanner-bridge.js?case=${Date.now()}-${Math.random()}`)
}

function assertScannerPackageManifest() {
    const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
    const scannerRoot = join(repoRoot, "downloads", "zzz-scanner")
    const manifestPath = join(repoRoot, "config", "scanner-manifest.json")
    const manifest = JSON.parse(readFileSync(manifestPath, "utf8"))
    const helperManifest = JSON.parse(readFileSync(join(repoRoot, "config", "helper-manifest.json"), "utf8"))
    assert.equal(manifest.schemaVersion, 3)
    assert.equal(manifest.launcherMinVersion, "1.3.1")
    assert.equal(manifest.scannerVersion, "1.0.53")
    assert.equal(helperManifest.schemaVersion, 1)
    assert.equal(helperManifest.version, "1.4.0")
    assert.equal(manifest.support.minWindowsBuild, 17763)
    assert.deepEqual(manifest.support.architectures, ["x64"])
    assert.deepEqual(manifest.packages.map(packageInfo => packageInfo.id), ["win-x64-fdd", "win-x64-self-contained"])
    assert.equal(manifest.packages[0].framework.name, "Microsoft.WindowsDesktop.App")
    assert.equal(manifest.packages[1].framework, undefined)

    for (const packageInfo of manifest.packages) {
        assert.ok(packageInfo.size > 0)
        assert.ok(packageInfo.expandedSize >= packageInfo.size)
        assert.equal(packageInfo.entry, "ZZZ-Scanner.Next.exe")
        assert.ok(packageInfo.packageUrls[0].startsWith(`https://download.zzzcaculator.top/downloads/zzz-scanner/${manifest.scannerVersion}/`))
        assert.ok(packageInfo.packageUrls.some(url => url.startsWith(`./${manifest.scannerVersion}/`)))
        assert.ok(packageInfo.packageUrls.some(url => url.startsWith(`https://zzzcaculator.top/downloads/zzz-scanner/${manifest.scannerVersion}/`)))
        assert.ok(packageInfo.packageUrls.some(url => url.startsWith("https://github.com/")))
        assert.equal(packageInfo.packageUrls.some(url => url.startsWith("http://121.199.21.10")), false)
        assert.ok(packageInfo.files.length > 0)
        assert.equal(packageInfo.files.reduce((sum, file) => sum + file.size, 0), packageInfo.expandedSize)
        assert.ok(packageInfo.files.some(file => file.path === packageInfo.entry))

        const localUrl = packageInfo.packageUrls.find(url => url.startsWith("./"))
        const packagePath = normalize(join(scannerRoot, localUrl))
        if (existsSync(packagePath)) {
            const packageStat = statSync(packagePath)
            assert.equal(packageStat.size, packageInfo.size)
            assert.equal(createHash("sha256").update(readFileSync(packagePath)).digest("hex"), packageInfo.sha256)
        }
    }
}

try {
    const appended = installDom()
    let fetchUrls = []
    globalThis.fetch = async (url) => {
        fetchUrls.push(String(url))
        if (String(url).endsWith("/")) {
            return okJson({ scanner: { installed: false } })
        }
        return okJson({ token: "abc" })
    }

    class HelperSocket {
        static OPEN = 1
        constructor(url) {
            this.url = url
            this.readyState = HelperSocket.OPEN
            HelperSocket.last = this
            queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ cmd: "hello", data: { ok: true } }) }))
        }
        send(raw) {
            this.sent = JSON.parse(raw)
            if (["ensure_scanner", "repair_scanner", "restart_scanner_elevated"].includes(this.sent.cmd)) {
                queueMicrotask(() => this.onmessage?.({
                    data: JSON.stringify({ cmd: "scanner_ready", data: { installed: true } }),
                }))
            }
        }
        close() {}
    }
    globalThis.WebSocket = HelperSocket

    const { ScannerBridge } = await loadBridge()
    const bridge = new ScannerBridge()
    await bridge.connect()
    assert.equal(bridge.mode, "helper")
    const connectedEpoch = bridge.connectionEpoch
    assert.equal(typeof connectedEpoch, "number")
    assert.equal(Object.getOwnPropertyDescriptor(ScannerBridge.prototype, "connectionEpoch").set, undefined)
    assert.deepEqual(fetchUrls, ["http://127.0.0.1:22355/", "http://127.0.0.1:22355/token"])
    assert.equal(HelperSocket.last.url, "ws://127.0.0.1:22355/ws/abc")
    await bridge.ensureScanner()
    assert.equal(HelperSocket.last.sent.cmd, "ensure_scanner")
    await bridge.repairScanner()
    assert.equal(HelperSocket.last.sent.cmd, "repair_scanner")
    await bridge.restartScannerElevated()
    assert.equal(HelperSocket.last.sent.cmd, "restart_scanner_elevated")
    bridge.openLogFolder()
    assert.equal(HelperSocket.last.sent.cmd, "open_log_folder")

    let structuredError = null
    bridge.onError = data => { structuredError = data }
    HelperSocket.last.onmessage({
        data: JSON.stringify({
            cmd: "scan_error",
            data: { code: "disk_insufficient", phase: "preflight", message: "磁盘空间不足" },
        }),
    })
    assert.equal(structuredError.code, "disk_insufficient")
    bridge.startScan({ maxItems: 12, rarities: ["S", "A"] })
    assert.deepEqual(HelperSocket.last.sent, {
        cmd: "scan_req",
        data: {
            maxItems: 12,
            rarities: ["S", "A"],
            resultDelivery: "stream-items-v1",
            stopAtNonLevel15: true,
            profileName: "",
            processName: "ZenlessZoneZero",
            visualProfileClient: "local",
            visualProfileQuality: "current",
            fastMode: true,
            captureMode: "dxgi",
            profileRouting: "strict",
            overlapConflictMode: "recover",
            panelAcceptMode: "safe",
            panelStabilityMode: "text-core",
            scrollAcceptMode: "early-one-row",
            postScrollPanelAcceptMode: "safe",
            panelMinAcceptFloorMs: 120,
            rowAdvanceMode: "wheel",
        },
    })

    bridge.startScan({
        maxItems: 3,
        processName: "Zenless Zone Zero Cloud",
        visualProfileClient: "cloud",
        visualProfileQuality: "current",
    })
    assert.equal(HelperSocket.last.sent.data.processName, "Zenless Zone Zero Cloud")
    assert.equal(HelperSocket.last.sent.data.visualProfileClient, "cloud")
    assert.equal(HelperSocket.last.sent.data.visualProfileQuality, "current")

    let completedItems = null
    bridge.onComplete = (data) => {
        completedItems = data.items
    }
    HelperSocket.last.onmessage({
        data: JSON.stringify({ Cmd: "scan_complete", Data: { items: [{ name: "from child" }] } }),
    })
    assert.deepEqual(completedItems, [{ name: "from child" }])

    bridge.launchHelper()
    assert.equal(appended.at(-1).src, "zzz-scanner://launch?origin=http%3A%2F%2Flocalhost%3A8787")
    bridge.disconnect()
    assert.ok(bridge.connectionEpoch > connectedEpoch)

    globalThis.fetch = async (url) => {
        fetchUrls.push(String(url))
        if (String(url).endsWith("/")) {
            return okJson({ scanner: { installed: true, version: "1.0.36" } })
        }
        return okJson({ token: "ready" })
    }
    class ReadySocket {
        static OPEN = 1
        static scannerVersion = "1.0.53"
        constructor(url) {
            this.url = url
            this.readyState = ReadySocket.OPEN
            ReadySocket.last = this
            this.sent = []
            queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ cmd: "hello", data: { ok: true } }) }))
        }
        send(raw) {
            const envelope = JSON.parse(raw)
            this.sent.push(envelope)
            if (envelope.cmd === "ensure_scanner") {
                queueMicrotask(() => this.onmessage?.({
                    data: JSON.stringify({ cmd: "scanner_ready", data: { installed: true, version: ReadySocket.scannerVersion } }),
                }))
            }
        }
        close() {}
    }
    globalThis.WebSocket = ReadySocket
    const readyBridge = new ScannerBridge()
    await readyBridge.connect()
    const currentReady = await readyBridge.ensureScanner()
    assert.equal(currentReady.version, "1.0.53")
    assert.deepEqual(ReadySocket.last.sent.map(envelope => envelope.cmd), ["ensure_scanner"])
    readyBridge.disconnect()

    ReadySocket.scannerVersion = "1.0.43"
    const rollbackCompatibleBridge = new ScannerBridge()
    await rollbackCompatibleBridge.connect()
    const rollbackReady = await rollbackCompatibleBridge.ensureScanner()
    assert.equal(rollbackReady.version, "1.0.43")
    assert.deepEqual(ReadySocket.last.sent.map(envelope => envelope.cmd), ["ensure_scanner"])
    rollbackCompatibleBridge.disconnect()

    let legacyAttempted = false
    globalThis.fetch = async () => {
        throw new Error("helper down")
    }
    class LegacySocket {
        static OPEN = 1
        constructor(url) {
            legacyAttempted = true
            this.url = url
            this.readyState = LegacySocket.OPEN
            queueMicrotask(() => this.onmessage?.({ data: JSON.stringify({ cmd: "hello", data: { legacy: true } }) }))
        }
        send() {}
        close() {}
    }
    globalThis.WebSocket = LegacySocket
    const legacyBridge = new ScannerBridge()
    await legacyBridge.connect()
    assert.equal(legacyBridge.mode, "legacy")
    assert.equal(legacyAttempted, true)
    await assert.rejects(legacyBridge.restartScannerElevated(), { code: "scanner_elevation_unsupported" })
    legacyBridge.disconnect()

    // Helper 1.3.1 (protocolVersion 4, no packet-capture capability) compatibility
    globalThis.fetch = async (url) => (
        String(url).endsWith("/") ? okJson({ scanner: { installed: true, version: "1.0.53" } }) : okJson({ token: "v4" })
    )
    class HelperV4Socket {
        static OPEN = 1
        constructor(url) {
            this.url = url
            this.readyState = HelperV4Socket.OPEN
            HelperV4Socket.last = this
            this.sent = []
            queueMicrotask(() => this.onmessage?.({
                data: JSON.stringify({ cmd: "hello", data: { version: "1.3.1", protocolVersion: 4 } }),
            }))
        }
        send(raw) {
            const envelope = JSON.parse(raw)
            this.sent.push(envelope)
            if (envelope.cmd === "ensure_scanner") {
                queueMicrotask(() => this.onmessage?.({
                    data: JSON.stringify({ cmd: "scanner_ready", data: { installed: true, version: "1.0.53" } }),
                }))
            }
        }
        close() {}
    }
    globalThis.WebSocket = HelperV4Socket
    const v4Bridge = new ScannerBridge()
    await v4Bridge.connect()
    assert.equal(v4Bridge.protocolVersion, 4)
    assert.deepEqual(v4Bridge.capabilities, [])
    assert.equal(v4Bridge.captureState, null)
    assert.equal(v4Bridge.supportsPacketCapture, false)
    await assert.rejects(v4Bridge.ensureCapture(), { code: "capture_unsupported" })
    await assert.rejects(v4Bridge.startCapture(), { code: "capture_unsupported" })
    const v4ScannerReady = await v4Bridge.ensureScanner()
    assert.equal(v4ScannerReady.version, "1.0.53")
    v4Bridge.disconnect()

    // Helper 1.4.0+ (protocolVersion 5 + packet-capture capability) full command & event coverage
    globalThis.fetch = async (url) => (
        String(url).endsWith("/") ? okJson({ scanner: { installed: true, version: "1.0.53" } }) : okJson({ token: "v5" })
    )
    class HelperV5Socket {
        static OPEN = 1
        constructor(url) {
            this.url = url
            this.readyState = HelperV5Socket.OPEN
            HelperV5Socket.last = this
            this.sent = []
            queueMicrotask(() => this.onmessage?.({
                data: JSON.stringify({
                    cmd: "hello",
                    data: {
                        version: "1.4.0",
                        protocolVersion: 5,
                        capabilities: ["ocr-scan", "packet-capture"],
                        capture: { installed: false, engineVersion: "" },
                    },
                }),
            }))
        }
        send(raw) {
            const envelope = JSON.parse(raw)
            this.sent.push(envelope)
            const reqId = envelope.data?.requestId
            if (envelope.cmd === "ensure_capture") {
                queueMicrotask(() => {
                    this.onmessage?.({
                        data: JSON.stringify({ cmd: "capture_ensure_progress", data: { stage: "download", percent: 55 } }),
                    })
                    this.onmessage?.({
                        data: JSON.stringify({ cmd: "capture_ready", data: { requestId: reqId, installed: true, engineVersion: "0.2.0" } }),
                    })
                })
            } else if (envelope.cmd === "start_capture") {
                queueMicrotask(() => this.onmessage?.({
                    data: JSON.stringify({ cmd: "capture_started", data: { requestId: reqId, taskId: "cap-101", mode: envelope.data.mode } }),
                }))
            } else if (envelope.cmd === "get_capture_status") {
                queueMicrotask(() => this.onmessage?.({
                    data: JSON.stringify({ cmd: "capture_status_result", data: { requestId: reqId, state: "waiting_login", taskId: "cap-101" } }),
                }))
            } else if (envelope.cmd === "stop_capture") {
                queueMicrotask(() => this.onmessage?.({
                    data: JSON.stringify({ cmd: "capture_stopped", data: { requestId: reqId, taskId: envelope.data.taskId, stopped: true } }),
                }))
            }
        }
        close() {}
    }
    globalThis.WebSocket = HelperV5Socket
    const v5Bridge = new ScannerBridge()
    const ensureProgressEvents = []
    const captureStatusEvents = []
    const captureSnapshotEvents = []
    const captureErrorEvents = []
    v5Bridge.onCaptureEnsureProgress = data => ensureProgressEvents.push(data)
    v5Bridge.onCaptureStatus = data => captureStatusEvents.push(data)
    v5Bridge.onCaptureSnapshot = data => captureSnapshotEvents.push(data)
    v5Bridge.onCaptureError = data => captureErrorEvents.push(data)

    await v5Bridge.connect()
    assert.equal(v5Bridge.protocolVersion, 5)
    assert.deepEqual(v5Bridge.capabilities, ["ocr-scan", "packet-capture"])
    assert.deepEqual(v5Bridge.captureState, { installed: false, engineVersion: "" })
    assert.equal(v5Bridge.supportsPacketCapture, true)

    const readyCapture = await v5Bridge.ensureCapture({ forceRepair: true })
    assert.equal(readyCapture.engineVersion, "0.2.0")
    assert.equal(HelperV5Socket.last.sent[0].cmd, "ensure_capture")
    assert.equal(HelperV5Socket.last.sent[0].data.forceRepair, true)
    assert.equal(ensureProgressEvents.length, 1)
    assert.equal(ensureProgressEvents[0].percent, 55)
    assert.equal(v5Bridge.captureState.installed, true)

    const startedCapture = await v5Bridge.startCapture({ mode: "live", region: "cn" })
    assert.equal(startedCapture.taskId, "cap-101")
    assert.equal(HelperV5Socket.last.sent[1].cmd, "start_capture")
    assert.equal(HelperV5Socket.last.sent[1].data.mode, "live")
    assert.equal(HelperV5Socket.last.sent[1].data.region, "cn")

    const statusResult = await v5Bridge.getCaptureStatus()
    assert.equal(statusResult.state, "waiting_login")

    HelperV5Socket.last.onmessage({
        data: JSON.stringify({ cmd: "capture_status", data: { taskId: "cap-101", state: "waiting_login", immediateTraffic: true } }),
    })
    HelperV5Socket.last.onmessage({
        data: JSON.stringify({ cmd: "capture_snapshot", data: { taskId: "cap-101", snapshotSeq: 1, snapshotSha256: "abc" } }),
    })
    HelperV5Socket.last.onmessage({
        data: JSON.stringify({ cmd: "capture_error", data: { code: "PKTMON_BUSY", message: "busy" } }),
    })
    assert.equal(captureStatusEvents.length, 1)
    assert.equal(captureStatusEvents[0].immediateTraffic, true)
    assert.equal(captureSnapshotEvents.length, 1)
    assert.equal(captureSnapshotEvents[0].snapshotSeq, 1)
    assert.equal(captureErrorEvents.length, 1)
    assert.equal(captureErrorEvents[0].code, "PKTMON_BUSY")

    const stoppedCapture = await v5Bridge.stopCapture("cap-101")
    assert.equal(stoppedCapture.stopped, true)
    assert.equal(HelperV5Socket.last.sent[3].cmd, "stop_capture")
    assert.equal(HelperV5Socket.last.sent[3].data.taskId, "cap-101")
    v5Bridge.disconnect()

    // Helper 1.4.0 CaptureReadyResponse with ready=false must NOT falsely mark captureState.installed=true
    class HelperV5UpdatingSocket {
        static OPEN = 1
        constructor(url) {
            this.url = url
            this.readyState = HelperV5UpdatingSocket.OPEN
            this.sent = []
            queueMicrotask(() => this.onmessage?.({
                data: JSON.stringify({
                    cmd: "hello",
                    data: {
                        version: "1.4.0",
                        protocolVersion: 5,
                        capabilities: ["ocr-scan", "packet-capture"],
                        capture: { installed: false, manifestStatus: "updating" },
                    },
                }),
            }))
        }
        send(raw) {
            const envelope = JSON.parse(raw)
            this.sent.push(envelope)
            if (envelope.cmd === "ensure_capture") {
                queueMicrotask(() => this.onmessage?.({
                    data: JSON.stringify({
                        cmd: "capture_ready",
                        data: {
                            requestId: envelope.data?.requestId,
                            ready: false,
                            supported: true,
                            manifestStatus: "updating",
                            manifestMessage: "暗发占位中",
                            capture: { installed: false, manifestStatus: "updating" },
                        },
                    }),
                }))
            }
        }
        close() {}
    }
    globalThis.WebSocket = HelperV5UpdatingSocket
    const v5UpdatingBridge = new ScannerBridge()
    await v5UpdatingBridge.connect()
    const updatingReady = await v5UpdatingBridge.ensureCapture()
    assert.equal(updatingReady.ready, false)
    assert.equal(updatingReady.manifestStatus, "updating")
    assert.equal(v5UpdatingBridge.captureState.installed, false)
    v5UpdatingBridge.disconnect()

    assertScannerPackageManifest()
} finally {
    globalThis.window = originalWindow
    globalThis.document = originalDocument
    globalThis.fetch = originalFetch
    globalThis.WebSocket = originalWebSocket
}
