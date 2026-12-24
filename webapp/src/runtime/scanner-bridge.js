const HELPER_PORT = 22355
const LEGACY_PORT = 22350
const CONNECT_TIMEOUT_MS = 2500
const ENSURE_TIMEOUT_MS = 15 * 60 * 1000
const ENSURE_STALL_TIMEOUT_MS = 90 * 1000
const REQUEST_TIMEOUT_MS = 60 * 1000
const SCAN_HEARTBEAT_TIMEOUT_MS = 30 * 1000
const SCAN_STOP_TIMEOUT_MS = 15 * 1000
const HELPER_BASE_URL = `http://127.0.0.1:${HELPER_PORT}`
const HELPER_PROTOCOL_URL = `zzz-scanner://launch?origin=${encodeURIComponent(window.location.origin)}`
const LOOPBACK_PERMISSION_NAMES = ["loopback-network", "local-network-access"]
const LEGACY_FALLBACK_CODES = new Set(["helper_unreachable"])
const DEFAULT_SCAN_TUNING = {
    fastMode: true,
    captureMode: "dxgi",
    processName: "ZenlessZoneZero",
    visualProfileClient: "local",
    visualProfileQuality: "current",
    profileRouting: "strict",
    overlapConflictMode: "recover",
    panelAcceptMode: "safe",
    panelStabilityMode: "text-core",
    scrollAcceptMode: "early-one-row",
    postScrollPanelAcceptMode: "safe",
    panelMinAcceptFloorMs: 120,
    // 游戏 3.3 起点击背包底行不再翻页，默认使用 Scanner 自带的滚轮翻页并核对位移。
    rowAdvanceMode: "wheel",
}

export class ScannerConnectionError extends Error {
    constructor(code, stage, message, { permission = null, cause = null } = {}) {
        super(message)
        this.name = "ScannerConnectionError"
        this.code = code
        this.phase = "connect"
        this.stage = stage
        this.permissionName = String(permission?.name ?? "")
        this.permissionState = String(permission?.state ?? "unknown")
        this.retryable = code !== "helper_origin_rejected"
        this.details = {
            connectionStage: stage,
            permissionName: this.permissionName,
            permissionState: this.permissionState,
            causeName: String(cause?.name ?? ""),
        }
    }
}

export async function queryLoopbackPermission() {
    if (typeof navigator === "undefined" || typeof navigator.permissions?.query !== "function") {
        return { name: "", state: "unsupported" }
    }
    for (const name of LOOPBACK_PERMISSION_NAMES) {
        try {
            const status = await navigator.permissions.query({ name })
            const state = String(status?.state ?? "")
            if (state) {
                return { name, state }
            }
        } catch {
        }
    }
    return { name: "", state: "unsupported" }
}

function connectionError(code, stage, message, options = {}) {
    return new ScannerConnectionError(code, stage, message, options)
}

function permissionDeniedError(stage, permission, cause = null) {
    return connectionError(
        "loopback_permission_denied",
        stage,
        "浏览器已阻止当前网站连接本机扫描助手。",
        { permission, cause },
    )
}

export class ScannerBridge {
    constructor() {
        this._ws = null
        this._mode = ""
        this._helloData = null
        this._scanning = false
        this._scannerReady = false
        this._ensureResolver = null
        this._ensureQueue = []
        this._connectionEpoch = 0
        this._connectPromise = null
        this._rejectHandshake = null
        this._requestResolvers = new Map()
        this._heartbeatTimer = null
        this._lastHeartbeatAt = 0
        this._scanWasHidden = false
        this._stopTimer = null
        this._scanItems = new Map()
        this._scanRunId = 0
        this._scanTerminalDelivered = false
        this.onProgress = null
        this.onLauncherProgress = null
        this.onScannerReady = null
        this.onItem = null
        this.onComplete = null
        this.onError = null
        this.onDiagnostics = null
        this.onHelperUpdateProgress = null
        this.onHeartbeat = null
        this.onStopAck = null
        this.onDisconnect = null
        this.onCaptureEnsureProgress = null
        this.onCaptureStatus = null
        this.onCaptureSnapshot = null
        this.onCaptureError = null
        this.onCaptureDisconnect = null
    }

    get connected() {
        return this._ws?.readyState === WebSocket.OPEN
    }

    get connectionEpoch() {
        return this._connectionEpoch
    }

    get scanning() {
        return this._scanning
    }

    get ensuringScanner() {
        return Boolean(this._ensureResolver || this._ensureQueue.length > 0)
    }

    get mode() {
        return this._mode
    }

    get helperVersion() {
        return this._mode === "helper" ? String(this._helloData?.version ?? "") : ""
    }

    get protocolVersion() {
        return this._mode === "helper" ? Number(this._helloData?.protocolVersion ?? 0) : 0
    }

    get scannerInfo() {
        return this._helloData?.scanner ?? {}
    }

    get helperUpdate() {
        return this._helloData?.helperUpdate ?? null
    }

    get scannerVersion() {
        return String(this.scannerInfo?.version ?? this.scannerInfo?.appVersion ?? "")
    }

    get capabilities() {
        const raw = this._helloData?.capabilities
        return Array.isArray(raw) ? raw.map(item => String(item)) : []
    }

    get captureState() {
        return this._helloData?.capture ?? null
    }

    get supportsPacketCapture() {
        return this._mode === "helper"
            && this.protocolVersion >= 5
            && this.capabilities.includes("packet-capture")
    }

    async connect() {
        if (this._connectPromise) {
            return this._connectPromise
        }
        if (this.connected) {
            return this._helloData
        }

        this.disconnect()
        const epoch = this._connectionEpoch
        const pending = (async () => {
            const permission = await queryLoopbackPermission()
            this._assertConnectionEpoch(epoch)
            if (permission.state === "denied") {
                throw permissionDeniedError("permission", permission)
            }
            try {
                return await this._connectHelper(epoch)
            } catch (helperError) {
                this._assertConnectionEpoch(epoch)
                if (helperError instanceof ScannerConnectionError && !LEGACY_FALLBACK_CODES.has(helperError.code)) {
                    throw helperError
                }
                try {
                    return await this._connectLegacy(epoch)
                } catch {
                    this._assertConnectionEpoch(epoch)
                    throw helperError
                }
            }
        })()
        this._connectPromise = pending
        try {
            return await pending
        } finally {
            if (this._connectPromise === pending) this._connectPromise = null
        }
    }

    launchHelper() {
        const frame = document.createElement("iframe")
        frame.hidden = true
        frame.src = HELPER_PROTOCOL_URL
        document.body.append(frame)
        setTimeout(() => frame.remove(), 1200)
    }

    async ensureScanner() {
        if (!this.connected || this._connectPromise) {
            const connection = this.connect()
            const epoch = this._connectionEpoch
            await connection
            this._assertConnectionEpoch(epoch)
        }
        if (this._mode !== "helper") {
            return
        }
        return this._runEnsureCommand("ensure_scanner")
    }

    async repairScanner() {
        if (!this.connected || this._connectPromise) {
            const connection = this.connect()
            const epoch = this._connectionEpoch
            await connection
            this._assertConnectionEpoch(epoch)
        }
        this._scannerReady = false
        return this._runEnsureCommand("repair_scanner")
    }

    async restartScannerElevated() {
        if (!this.connected || this._connectPromise) {
            const connection = this.connect()
            const epoch = this._connectionEpoch
            await connection
            this._assertConnectionEpoch(epoch)
        }
        if (this._mode !== "helper") {
            throw Object.assign(new Error("当前连接不支持管理员启动，请连接扫描助手后重试。"), {
                code: "scanner_elevation_unsupported",
                phase: "prepare",
            })
        }
        this._scannerReady = false
        return this._runEnsureCommand("restart_scanner_elevated")
    }

    openLogFolder() {
        this._send("open_log_folder", {})
    }

    requestDiagnostics() {
        this._send("get_diagnostics", {})
    }

    async getDiagnostics() {
        if (!this.connected || this._connectPromise) {
            const connection = this.connect()
            const epoch = this._connectionEpoch
            await connection
            this._assertConnectionEpoch(epoch)
        }
        return this._request("get_diagnostics", "helper_diagnostics")
    }

    async getStorageInfo() {
        if (!this.connected || this._connectPromise) {
            const connection = this.connect()
            const epoch = this._connectionEpoch
            await connection
            this._assertConnectionEpoch(epoch)
        }
        this._requireProtocolV3()
        return this._request("get_storage_info", "storage_info")
    }

    async cleanupStorage() {
        if (!this.connected || this._connectPromise) {
            const connection = this.connect()
            const epoch = this._connectionEpoch
            await connection
            this._assertConnectionEpoch(epoch)
        }
        this._requireProtocolV3()
        return this._request("cleanup_storage", "storage_cleanup_result")
    }

    async updateHelper() {
        if (!this.connected || this._connectPromise) {
            const connection = this.connect()
            const epoch = this._connectionEpoch
            await connection
            this._assertConnectionEpoch(epoch)
        }
        this._requireProtocolV3()
        return this._request("update_helper", "helper_update_result", {}, 10 * 60 * 1000)
    }

    async confirmHelperUpdate(transactionId) {
        if (!this.connected || this._connectPromise) {
            const connection = this.connect()
            const epoch = this._connectionEpoch
            await connection
            this._assertConnectionEpoch(epoch)
        }
        if (this._mode !== "helper" || this.protocolVersion < 4) {
            throw new Error("当前 Helper 不支持更新事务确认。")
        }
        return this._request(
            "confirm_helper_update",
            "helper_update_commit_result",
            { transactionId },
            15_000,
        )
    }

    async ensureCapture({ forceRepair = false } = {}) {
        await this._ensureConnected()
        this._requirePacketCapture()
        return this._request(
            "ensure_capture",
            "capture_ready",
            { forceRepair: Boolean(forceRepair) },
            ENSURE_TIMEOUT_MS,
            { stallTimeoutMs: ENSURE_STALL_TIMEOUT_MS },
        )
    }

    async startCapture({ mode = "once", region = "auto" } = {}) {
        await this._ensureConnected()
        this._requirePacketCapture()
        return this._request(
            "start_capture",
            "capture_started",
            {
                mode: mode === "live" ? "live" : "once",
                region: String(region || "auto"),
            },
            REQUEST_TIMEOUT_MS,
        )
    }

    async stopCapture(taskId = "") {
        await this._ensureConnected()
        this._requirePacketCapture()
        return this._request(
            "stop_capture",
            "capture_stopped",
            { taskId: String(taskId ?? "") },
            SCAN_STOP_TIMEOUT_MS,
        )
    }

    async getCaptureStatus() {
        await this._ensureConnected()
        this._requirePacketCapture()
        return this._request(
            "get_capture_status",
            "capture_status_result",
            {},
            REQUEST_TIMEOUT_MS,
        )
    }

    async _ensureConnected() {
        if (!this.connected || this._connectPromise) {
            const connection = this.connect()
            const epoch = this._connectionEpoch
            await connection
            this._assertConnectionEpoch(epoch)
        }
    }

    _requirePacketCapture() {
        if (!this.supportsPacketCapture) {
            throw Object.assign(new Error("当前扫描助手不支持抓包读取，请先升级到支持抓包的最新版扫描助手。"), {
                code: "capture_unsupported",
                phase: "helper",
            })
        }
    }

    _requireProtocolV3() {
        if (this._mode !== "helper" || this.protocolVersion < 3) {
            throw new Error("当前 Helper 不支持存储管理，请先安装 1.2.0 或更高版本。")
        }
    }

    _requestTimeoutError(command, stalled = false) {
        if (command === "ensure_capture") {
            return Object.assign(
                new Error(stalled ? "抓包组件准备过程连续 90 秒没有进展。" : "抓包组件在 15 分钟内没有完成准备。"),
                {
                    code: stalled ? "capture_prepare_stalled" : "capture_prepare_timeout",
                    phase: "prepare",
                },
            )
        }
        if (command === "start_capture") {
            return Object.assign(new Error("启动抓包响应超时，请查看系统任务栏是否有待允许的管理员授权窗口后重试。"), {
                code: "capture_start_timeout",
                phase: "capture",
            })
        }
        if (command === "stop_capture") {
            return Object.assign(new Error("停止抓包响应超时，请重试。"), {
                code: "capture_stop_timeout",
                phase: "capture",
            })
        }
        const helperUpdateCommand = ["update_helper", "confirm_helper_update"].includes(command)
        const code = helperUpdateCommand ? "helper_update_failed" : "prepare_failed"
        return Object.assign(new Error("扫描助手响应超时，请重试。"), {
            code,
            phase: helperUpdateCommand ? "helper" : "prepare",
        })
    }

    _clearPendingRequestTimers(pending) {
        if (pending?.timer) clearTimeout(pending.timer)
        if (pending?.stallTimer) clearTimeout(pending.stallTimer)
    }

    _touchCaptureEnsureStallTimers() {
        for (const [requestId, pending] of this._requestResolvers.entries()) {
            if (pending.command !== "ensure_capture" || !pending.stallTimeoutMs) continue
            if (pending.stallTimer) clearTimeout(pending.stallTimer)
            pending.stallTimer = setTimeout(() => {
                this._clearPendingRequestTimers(pending)
                this._requestResolvers.delete(requestId)
                pending.reject(this._requestTimeoutError(pending.command, true))
            }, pending.stallTimeoutMs)
        }
    }

    _findFallbackPendingByResponseCommand(cmd) {
        if (!["capture_ready", "capture_started", "capture_stopped", "capture_status_result"].includes(cmd)) {
            return null
        }
        for (const [requestId, pending] of this._requestResolvers.entries()) {
            if (pending.responseCommand === cmd) {
                return { requestId, pending }
            }
        }
        return null
    }

    _request(command, responseCommand, data = {}, timeoutMs = REQUEST_TIMEOUT_MS, options = {}) {
        const requestId = `${Date.now().toString(36)}-${Math.random().toString(16).slice(2)}`
        const stallTimeoutMs = Number(options?.stallTimeoutMs) || 0
        return new Promise((resolve, reject) => {
            const entry = {
                command,
                responseCommand,
                resolve,
                reject,
                timer: null,
                stallTimer: null,
                stallTimeoutMs,
            }
            entry.timer = setTimeout(() => {
                this._clearPendingRequestTimers(entry)
                this._requestResolvers.delete(requestId)
                reject(this._requestTimeoutError(command, false))
            }, timeoutMs)
            if (stallTimeoutMs > 0) {
                entry.stallTimer = setTimeout(() => {
                    this._clearPendingRequestTimers(entry)
                    this._requestResolvers.delete(requestId)
                    reject(this._requestTimeoutError(command, true))
                }, stallTimeoutMs)
            }
            this._requestResolvers.set(requestId, entry)
            this._send(command, { ...data, requestId })
        })
    }

    _runEnsureCommand(command) {
        if (!this.connected) return Promise.reject(this._disconnectedError())
        // Only adjacent requests may share a response: ensure, restart, ensure
        // must retain that order even though the first and last commands match.
        const previous = this._ensureQueue.at(-1) ?? this._ensureResolver
        if (previous?.command === command) return previous.promise
        let resolveEnsure
        let rejectEnsure
        const promise = new Promise((resolve, reject) => {
            resolveEnsure = resolve
            rejectEnsure = reject
        })
        this._ensureQueue.push({
            command, resolve: resolveEnsure, reject: rejectEnsure, promise,
            epoch: this._connectionEpoch, socket: this._ws, timer: null, stallTimer: null,
        })
        this._drainEnsureQueue()
        return promise
    }

    _drainEnsureQueue() {
        if (this._ensureResolver || this._ensureQueue.length === 0) return
        const pending = this._ensureQueue.shift()
        if (!this.connected || pending.epoch !== this._connectionEpoch || pending.socket !== this._ws) {
            pending.reject(this._disconnectedError())
            this._rejectEnsure(this._disconnectedError())
            return
        }
        this._ensureResolver = pending
        pending.timer = setTimeout(() => {
            this._expireEnsure(pending, Object.assign(new Error("OCR 扫描器在 15 分钟内没有完成准备。"), {
                code: "scanner_prepare_timeout",
                phase: "prepare",
            }))
        }, ENSURE_TIMEOUT_MS)
        this._touchEnsureProgress()
        try {
            this._send(pending.command, {})
        } catch (error) {
            this._disconnect(error)
        }
    }

    _expireEnsure(pending, error) {
        if (this._ensureResolver !== pending) return
        // Preparation replies have no request id. Retire the socket before a
        // retry so a late scanner_ready can never settle the next operation.
        this._disconnect(error)
    }

    _touchEnsureProgress() {
        const pending = this._ensureResolver
        if (!pending) return
        if (pending.stallTimer) clearTimeout(pending.stallTimer)
        pending.stallTimer = setTimeout(() => {
            this._expireEnsure(pending, Object.assign(new Error("扫描器准备过程连续 90 秒没有进展。"), {
                code: "scanner_prepare_stalled",
                phase: "prepare",
            }))
        }, ENSURE_STALL_TIMEOUT_MS)
    }

    _disconnectedError() {
        return Object.assign(new Error("扫描助手连接已断开。"), {
            code: "helper_disconnected",
            phase: "helper",
        })
    }

    _assertConnectionEpoch(epoch) {
        if (epoch !== this._connectionEpoch) throw this._disconnectedError()
    }

    disconnect() {
        this._disconnect(this._disconnectedError())
    }

    _disconnect(error) {
        const socket = this._ws
        this._ws = null
        this._connectionEpoch += 1
        this._connectPromise = null
        this._rejectHandshake?.(error)
        this._rejectHandshake = null
        this._scanning = false
        this._scannerReady = false
        this._rejectEnsure(error)
        this._rejectRequests(error)
        this._clearScanTimers()
        if (socket) try { socket.close() } catch {}
    }

    startScan(options = {}) {
        if (!this.connected) {
            throw new Error("Not connected")
        }
        if (this._scanning) throw new Error("已有扫描正在进行。")
        this._scanning = true
        this._scanRunId += 1
        this._scanVersions = new Set([this.scannerVersion].filter(Boolean))
        this._scanIndexConflict = false
        this._scanItems.clear()
        this._scanTerminalDelivered = false
        this._lastHeartbeatAt = Date.now()
        this._startHeartbeatWatchdog()
        this._send("scan_req", {
            maxItems: options.maxItems ?? 0,
            rarities: options.rarities ?? ["S"],
            resultDelivery: "stream-items-v1",
            stopAtNonLevel15: options.stopAtNonLevel15 ?? true,
            profileName: options.profileName ?? "",
            processName: options.processName ?? DEFAULT_SCAN_TUNING.processName,
            visualProfileClient: options.visualProfileClient ?? DEFAULT_SCAN_TUNING.visualProfileClient,
            visualProfileQuality: options.visualProfileQuality ?? DEFAULT_SCAN_TUNING.visualProfileQuality,
            fastMode: options.fastMode ?? DEFAULT_SCAN_TUNING.fastMode,
            captureMode: options.captureMode ?? DEFAULT_SCAN_TUNING.captureMode,
            profileRouting: options.profileRouting ?? DEFAULT_SCAN_TUNING.profileRouting,
            overlapConflictMode: options.overlapConflictMode ?? DEFAULT_SCAN_TUNING.overlapConflictMode,
            panelAcceptMode: options.panelAcceptMode ?? DEFAULT_SCAN_TUNING.panelAcceptMode,
            panelStabilityMode: options.panelStabilityMode ?? DEFAULT_SCAN_TUNING.panelStabilityMode,
            scrollAcceptMode: options.scrollAcceptMode ?? DEFAULT_SCAN_TUNING.scrollAcceptMode,
            postScrollPanelAcceptMode: options.postScrollPanelAcceptMode ?? DEFAULT_SCAN_TUNING.postScrollPanelAcceptMode,
            panelMinAcceptFloorMs: options.panelMinAcceptFloorMs ?? DEFAULT_SCAN_TUNING.panelMinAcceptFloorMs,
            rowAdvanceMode: options.rowAdvanceMode ?? DEFAULT_SCAN_TUNING.rowAdvanceMode,
        })
    }

    stopScan() {
        if (!this.connected || !this._scanning) {
            return
        }
        this._send("scan_stop", {})
        if (this._stopTimer) clearTimeout(this._stopTimer)
        const run = this._scanRunId
        this._stopTimer = setTimeout(() => {
            if (!this._scanning || this._scanRunId !== run) return
            this._expireScan({
                code: "scan_stop_timeout",
                phase: "scan",
                title: "停止扫描超时",
                message: "15 秒内未收到扫描器停止回应。",
                remedy: "请重新连接扫描助手，或在系统托盘中重启助手。",
                retryable: true,
                actions: [{ kind: "retry_connect", label: "重新连接" }],
            })
        }, SCAN_STOP_TIMEOUT_MS)
    }

    // The wire protocol has no request id. Retire the old connection before
    // invoking callbacks so a retry can never consume its remaining messages.
    _expireScan(failure) {
        this._disconnect(Object.assign(new Error(failure.message), failure))
        this._deliverScanTerminal("error", failure)
    }

    _startHeartbeatWatchdog() {
        if (this._mode !== "helper" || this.protocolVersion < 4) return
        if (this._heartbeatTimer) clearInterval(this._heartbeatTimer)
        this._scanWasHidden = typeof document !== "undefined" && document.visibilityState === "hidden"
        const run = this._scanRunId
        this._heartbeatTimer = setInterval(() => {
            if (run !== this._scanRunId) return
            if (!this._scanning) {
                this._clearScanTimers()
                return
            }
            const hidden = typeof document !== "undefined" && document.visibilityState === "hidden"
            if (hidden) {
                this._scanWasHidden = true
                return
            }
            if (this._scanWasHidden) {
                this._scanWasHidden = false
                this._lastHeartbeatAt = Date.now()
                return
            }
            if (Date.now() - this._lastHeartbeatAt < SCAN_HEARTBEAT_TIMEOUT_MS) return
            this._expireScan({
                code: "scanner_heartbeat_lost",
                phase: "scan",
                title: "扫描器失去响应",
                message: "连续 30 秒未收到扫描器回应。",
                remedy: "请确认扫描助手仍在运行，然后重新连接。",
                retryable: true,
                actions: [{ kind: "retry_connect", label: "重新连接" }],
            })
        }, 1000)
    }

    _touchHeartbeat(data = {}) {
        this._lastHeartbeatAt = Date.now()
        this.onHeartbeat?.(data)
    }

    _clearScanTimers() {
        if (this._heartbeatTimer) clearInterval(this._heartbeatTimer)
        if (this._stopTimer) clearTimeout(this._stopTimer)
        this._heartbeatTimer = null
        this._stopTimer = null
    }

    async _connectHelper(epoch) {
        let probe
        try {
            probe = await fetch(`${HELPER_BASE_URL}/`, {
                method: "GET",
                cache: "no-store",
                mode: "cors",
            })
        } catch (cause) {
            throw await this._fetchConnectionError("probe", cause)
        }
        this._assertConnectionEpoch(epoch)
        if (!probe.ok) {
            throw connectionError(
                "helper_unreachable",
                "probe",
                `扫描助手健康检查失败${probe.status ? `（HTTP ${probe.status}）` : ""}。`,
            )
        }
        const info = await probe.json().catch(() => ({}))
        this._assertConnectionEpoch(epoch)

        let tokenResponse
        try {
            tokenResponse = await fetch(`${HELPER_BASE_URL}/token`, {
                method: "POST",
                cache: "no-store",
                mode: "cors",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({ origin: window.location.origin }),
            })
        } catch (cause) {
            throw await this._fetchConnectionError("token", cause)
        }
        this._assertConnectionEpoch(epoch)
        if (!tokenResponse.ok) {
            if (tokenResponse.status === 403) {
                throw connectionError(
                    "helper_origin_rejected",
                    "token",
                    "当前扫描助手无法连接这个网站，请更新扫描助手后重试。",
                )
            }
            throw connectionError(
                "helper_unreachable",
                "token",
                `扫描助手令牌请求失败${tokenResponse.status ? `（HTTP ${tokenResponse.status}）` : ""}。`,
            )
        }
        const tokenData = await tokenResponse.json()
        this._assertConnectionEpoch(epoch)
        if (!tokenData?.token) {
            throw connectionError("helper_origin_rejected", "token", "扫描助手未返回有效连接令牌，请更新扫描助手后重试。")
        }

        this._mode = "helper"
        this._scannerReady = Boolean(info?.scanner?.installed)
        try {
            return await this._openWebSocket(`ws://127.0.0.1:${HELPER_PORT}/ws/${encodeURIComponent(tokenData.token)}`, "helper", epoch)
        } catch (error) {
            const latestPermission = await queryLoopbackPermission()
            if (latestPermission.state === "denied") {
                throw permissionDeniedError("websocket", latestPermission, error)
            }
            throw error
        }
    }

    async _fetchConnectionError(stage, cause) {
        const permission = await queryLoopbackPermission()
        if (permission.state === "denied") {
            return permissionDeniedError(stage, permission, cause)
        }
        return connectionError(
            "helper_unreachable",
            stage,
            stage === "probe" ? "无法访问本机扫描助手。" : "无法向本机扫描助手申请连接令牌。",
            { permission, cause },
        )
    }

    async _connectLegacy(epoch) {
        this._assertConnectionEpoch(epoch)
        this._mode = "legacy"
        this._scannerReady = true
        return await this._openWebSocket(`ws://127.0.0.1:${LEGACY_PORT}/ws/`, "legacy", epoch)
    }

    _openWebSocket(url, mode, epoch = this._connectionEpoch) {
        return new Promise((resolve, reject) => {
            let settled = false
            let handshakeComplete = false
            let timer = null
            let socket
            const socketError = (code, message, cause = null) => mode === "helper"
                ? connectionError(code, "websocket", message, { cause })
                : new Error(message)

            try {
                this._assertConnectionEpoch(epoch)
                socket = new WebSocket(url)
                this._ws = socket
            } catch (cause) {
                reject(socketError("helper_websocket_blocked", "已找到扫描助手，但网页连接失败。", cause))
                return
            }
            const isCurrent = () => this._ws === socket && this._connectionEpoch === epoch
            const rejectHandshake = (error) => {
                if (settled) return
                settled = true
                clearTimeout(timer)
                if (this._rejectHandshake === rejectHandshake) this._rejectHandshake = null
                reject(error)
            }
            const failHandshake = (error) => {
                rejectHandshake(error)
                if (isCurrent()) this._ws = null
                try { socket.close() } catch {}
            }
            this._rejectHandshake = rejectHandshake

            timer = setTimeout(() => {
                if (!settled && isCurrent()) {
                    failHandshake(socketError("helper_connection_timeout", "连接扫描助手超时。"))
                }
            }, CONNECT_TIMEOUT_MS)

            socket.onmessage = (event) => {
                if (!isCurrent()) return
                let envelope
                try { envelope = JSON.parse(event.data) } catch { return }
                const cmd = this._envelopeCmd(envelope)
                if (!settled && cmd === "hello") {
                    settled = true
                    handshakeComplete = true
                    clearTimeout(timer)
                    this._rejectHandshake = null
                    this._mode = mode
                    this._helloData = this._envelopeData(envelope)
                    this._bindMessageHandler(socket, epoch)
                    resolve(this._helloData)
                    return
                }
                this._handleMessage(envelope)
            }

            const connectionClosed = () => {
                if (!isCurrent() || !handshakeComplete) return
                const wasScanning = this._scanning
                const failure = this._scanPayload({
                    code: "helper_disconnected",
                    phase: wasScanning ? "scan" : "helper",
                    title: "扫描助手连接已断开",
                    message: "网页与扫描助手的连接意外中断。",
                    remedy: "请确认扫描助手仍在运行，然后重新连接。",
                    retryable: true,
                    actions: [{ kind: "retry_connect", label: "重新连接" }],
                })
                this._disconnect(Object.assign(new Error(failure.message), failure))
                if (!wasScanning || !this._scanTerminalDelivered) {
                    if (wasScanning) this._scanTerminalDelivered = true
                    this.onDisconnect?.(failure)
                }
                this.onCaptureDisconnect?.(failure)
            }
            socket.onerror = (event) => {
                if (!isCurrent()) return
                if (!settled) {
                    failHandshake(socketError("helper_websocket_blocked", "已找到扫描助手，但网页连接失败。", event))
                    return
                }
                connectionClosed()
            }
            socket.onclose = () => {
                if (!isCurrent()) return
                if (!settled) {
                    failHandshake(socketError("helper_websocket_blocked", "已找到扫描助手，但网页连接提前断开。"))
                    return
                }
                connectionClosed()
            }
        })
    }

    _send(cmd, data) {
        if (this._ws?.readyState === WebSocket.OPEN) {
            this._ws.send(JSON.stringify({ cmd, data }))
        }
    }

    _rejectEnsure(error) {
        if (this._ensureResolver?.timer) {
            clearTimeout(this._ensureResolver.timer)
        }
        if (this._ensureResolver?.stallTimer) {
            clearTimeout(this._ensureResolver.stallTimer)
        }
        this._ensureResolver?.reject(error)
        this._ensureResolver = null
        for (const pending of this._ensureQueue) pending.reject(error)
        this._ensureQueue = []
    }

    _rejectRequests(error) {
        for (const pending of this._requestResolvers.values()) {
            this._clearPendingRequestTimers(pending)
            pending.reject(error)
        }
        this._requestResolvers.clear()
    }

    _bindMessageHandler(socket = this._ws, epoch = this._connectionEpoch) {
        if (!socket) {
            return
        }
        socket.onmessage = (event) => {
            if (this._ws !== socket || this._connectionEpoch !== epoch) return
            let envelope
            try { envelope = JSON.parse(event.data) } catch { return }
            this._handleMessage(envelope)
        }
    }

    _handleMessage(envelope) {
        const cmd = this._envelopeCmd(envelope)
        const data = this._envelopeData(envelope)
        const requestId = String(data?.requestId ?? "")
        let matchedKey = requestId
        let pending = requestId ? this._requestResolvers.get(requestId) : null
        if (!pending && !requestId) {
            const fallback = this._findFallbackPendingByResponseCommand(cmd)
            if (fallback) {
                matchedKey = fallback.requestId
                pending = fallback.pending
            }
        }
        if (pending && (cmd === "helper_update_error" || cmd === "request_error" || cmd === "capture_error")) {
            this._clearPendingRequestTimers(pending)
            this._requestResolvers.delete(matchedKey)
            pending.reject(Object.assign(new Error(data?.message || "扫描助手请求失败。"), data ?? {}))
            return
        }
        if (pending && pending.responseCommand === cmd) {
            this._clearPendingRequestTimers(pending)
            this._requestResolvers.delete(matchedKey)
            if (cmd === "capture_ready") {
                const capturePayload = data?.capture && typeof data.capture === "object"
                    ? data.capture
                    : {}
                const installed = capturePayload.installed !== undefined
                    ? Boolean(capturePayload.installed)
                    : data?.installed !== undefined
                        ? Boolean(data.installed)
                        : data?.ready !== undefined
                            ? Boolean(data.ready)
                            : true
                this._helloData = {
                    ...(this._helloData ?? {}),
                    capture: {
                        ...(this._helloData?.capture ?? {}),
                        ...(data ?? {}),
                        ...capturePayload,
                        installed,
                    },
                }
            } else if (cmd === "capture_status_result" && data && typeof data === "object") {
                this._helloData = {
                    ...(this._helloData ?? {}),
                    capture: {
                        ...(this._helloData?.capture ?? {}),
                        ...(data.capture && typeof data.capture === "object" ? data.capture : data),
                    },
                }
            }
            pending.resolve(data)
        }
        switch (cmd) {
            case "launcher_progress":
                this._touchEnsureProgress()
                this.onLauncherProgress?.(data)
                break
            case "scanner_ready":
                this._scannerReady = true
                if (this._scanning) {
                    const version = data?.version ?? data?.appVersion
                    if (version) this._scanVersions?.add(String(version))
                }
                this._helloData = {
                    ...(this._helloData ?? {}),
                    scanner: data ?? this._helloData?.scanner ?? {},
                }
                if (this._ensureResolver?.timer) clearTimeout(this._ensureResolver.timer)
                if (this._ensureResolver?.stallTimer) clearTimeout(this._ensureResolver.stallTimer)
                this._ensureResolver?.resolve(data)
                this._ensureResolver = null
                this.onScannerReady?.(data)
                this._drainEnsureQueue()
                break
            case "scan_progress":
                this._touchHeartbeat(data)
                this.onProgress?.(data)
                break
            case "scan_heartbeat":
                this._touchHeartbeat(data)
                break
            case "scan_stop_ack":
                this._touchHeartbeat(data)
                this.onStopAck?.(data)
                break
            case "scan_item":
                this._retainScanItem(data)
                this.onItem?.(data)
                break
            case "scan_complete":
                this._deliverScanTerminal("complete", data)
                break
            case "scan_error":
                this._rejectEnsure(Object.assign(new Error(data?.message || "Scanner error"), data ?? {}))
                this._deliverScanTerminal("error", data)
                break
            case "helper_diagnostics":
                this.onDiagnostics?.(data)
                break
            case "helper_update_progress":
                this.onHelperUpdateProgress?.(data)
                break
            case "capture_ensure_progress":
                this._touchCaptureEnsureStallTimers()
                this.onCaptureEnsureProgress?.(data)
                break
            case "capture_ready":
                if (!pending) {
                    this._helloData = {
                        ...(this._helloData ?? {}),
                        capture: {
                            ...(this._helloData?.capture ?? {}),
                            ...(data ?? {}),
                            installed: true,
                        },
                    }
                }
                break
            case "capture_status":
                if (data && typeof data === "object") {
                    this._helloData = {
                        ...(this._helloData ?? {}),
                        capture: {
                            ...(this._helloData?.capture ?? {}),
                            ...data,
                        },
                    }
                }
                this.onCaptureStatus?.(data)
                break
            case "capture_snapshot":
                this.onCaptureSnapshot?.(data)
                break
            case "capture_error":
                this.onCaptureError?.(data)
                break
        }
    }

    _retainScanItem(item) {
        if (!item || typeof item !== "object" || Array.isArray(item)) {
            this._scanIndexConflict = true
            return
        }
        const rawIndex = Number(item["序号"] ?? item.index ?? item.Index)
        const index = Number.isInteger(rawIndex) && rawIndex > 0
            ? rawIndex
            : this._scanItems.size + 1
        if (rawIndex !== index || this._scanItems.has(index)) this._scanIndexConflict = true
        this._scanItems.set(index, item)
    }

    _retainedScanItems() {
        return [...this._scanItems.entries()]
            .sort(([left], [right]) => left - right)
            .map(([, item]) => item)
    }

    _scanPayload(data = {}) {
        const source = data && typeof data === "object" && !Array.isArray(data) ? data : {}
        const legacyItems = Array.isArray(source.items) ? source.items : null
        const retainedItems = this._scanItems.size ? this._retainedScanItems() : legacyItems ?? []
        const expectedCount = Number(source.itemCount ?? source.completed)
        const streamed = source.resultDelivery === "stream-items-v1" || this._scanItems.size > 0
        const invalidPositions = this._scanIndexConflict
            || Array.from(this._scanItems.keys()).some(index => index > this._scanItems.size)
        const delivery = source.resultDelivery
        const invalidDelivery = (delivery !== undefined && !["stream-items-v1", "legacy-items"].includes(delivery))
            || (source.items != null && legacyItems === null)
            || (legacyItems !== null && streamed)
            || (delivery === "legacy-items" && this._scanItems.size > 0)
        const streamIncomplete = source.streamIncomplete === true || invalidPositions || invalidDelivery
            || (streamed && Number.isFinite(expectedCount) && expectedCount >= 0 && expectedCount !== retainedItems.length)
        return {
            ...source,
            items: retainedItems,
            retainedItems,
            scanRunId: this._scanRunId,
            scanVersions: [...(this._scanVersions ?? [])],
            streamIncomplete,
        }
    }

    _deliverScanTerminal(kind, data) {
        if (this._scanTerminalDelivered) return
        this._scanTerminalDelivered = true
        this._scanning = false
        this._clearScanTimers()
        const payload = this._scanPayload(data)
        if (kind === "complete") this.onComplete?.(payload)
        else this.onError?.(payload)
    }

    _envelopeCmd(envelope) {
        return envelope?.cmd ?? envelope?.Cmd ?? ""
    }

    _envelopeData(envelope) {
        return envelope?.data ?? envelope?.Data
    }
}
