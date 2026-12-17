import { OCR_MIN_HELPER_VERSION, releaseVersionAtLeast } from "@runtime/helper-manifest"

export interface HelperUpdateConfirmOptions {
  minVersion?: string
  minProtocolVersion?: number
}

export interface HelperUpdateConfirmResult {
  needed: boolean
  confirmed: boolean
  transactionId: string
  previousVersion: string
  diagnostics?: any
}

export interface HelperRestartWaitOptions {
  pollIntervalMs?: number
  timeoutMs?: number
  minVersion?: string
  minProtocolVersion?: number
  shouldContinue?: () => boolean
  isReady?: (hello: any, bridge: any) => boolean
  onConnected?: (hello: any, bridge: any) => void
  onConfirmationError?: (error: unknown) => void
}

export async function confirmPendingHelperUpdateOnBridge(
  bridge: any,
  hello: any = {},
  options: HelperUpdateConfirmOptions = {},
): Promise<HelperUpdateConfirmResult> {
  const helperUpdate = hello?.helperUpdate ?? bridge?.helperUpdate
  if (helperUpdate?.state !== "pending_confirmation" || !helperUpdate?.transactionId) {
    return {
      needed: false,
      confirmed: true,
      transactionId: "",
      previousVersion: "",
    }
  }

  const transactionId = String(helperUpdate.transactionId)
  const minVersion = options.minVersion || OCR_MIN_HELPER_VERSION
  const minProtocolVersion = options.minProtocolVersion ?? 4

  let diagnostics: any = null
  if (typeof bridge?.getDiagnostics === "function") {
    diagnostics = await bridge.getDiagnostics()
    const diagnosticVersion = String(diagnostics?.helperVersion ?? "")
    const diagnosticProtocol = Number(diagnostics?.protocolVersion ?? 0)
    if (!releaseVersionAtLeast(diagnosticVersion, minVersion) || diagnosticProtocol < minProtocolVersion) {
      throw new Error(
        `新版 Helper 自检返回异常版本 ${diagnosticVersion || "unknown"} / 协议 ${diagnosticProtocol || "unknown"}。`,
      )
    }
  }

  const result = await bridge.confirmHelperUpdate(transactionId)
  if (!result?.committed || result?.transactionId !== transactionId) {
    throw new Error("Helper 更新事务未被确认。")
  }

  return {
    needed: true,
    confirmed: true,
    transactionId,
    previousVersion: String(result?.previousVersion ?? helperUpdate?.previousVersion ?? ""),
    diagnostics,
  }
}

export function startHelperRestartReconnect(
  bridge: any,
  options: HelperRestartWaitOptions & {
    onReady: (hello: any) => void
    onTimeout: () => void
    onError?: (error: unknown) => void
  },
): () => void {
  const pollIntervalMs = options.pollIntervalMs ?? 2500
  const timeoutMs = options.timeoutMs ?? 60_000
  let stopped = false
  let polling = false

  const stop = () => {
    if (stopped) return
    stopped = true
    clearInterval(pollTimer)
    clearTimeout(deadlineTimer)
  }

  const pollTimer = setInterval(async () => {
    if (stopped || polling) return
    if (options.shouldContinue && !options.shouldContinue()) {
      stop()
      return
    }
    polling = true
    try {
      const hello = await bridge.connect()
      if (stopped || (options.shouldContinue && !options.shouldContinue())) {
        stop()
        return
      }
      options.onConnected?.(hello, bridge)
      try {
        await confirmPendingHelperUpdateOnBridge(bridge, hello, {
          minVersion: options.minVersion,
          minProtocolVersion: options.minProtocolVersion,
        })
      } catch (confirmError) {
        stop()
        if (options.onConfirmationError) {
          options.onConfirmationError(confirmError)
        } else {
          options.onError?.(confirmError)
        }
        return
      }
      if (stopped || (options.shouldContinue && !options.shouldContinue())) {
        stop()
        return
      }
      const ready = options.isReady ? options.isReady(hello, bridge) : true
      if (ready) {
        stop()
        options.onReady(hello)
      }
    } catch {
      // Helper is still restarting; keep polling until timeout.
    } finally {
      polling = false
    }
  }, pollIntervalMs)

  const deadlineTimer = setTimeout(() => {
    if (stopped) return
    stop()
    options.onTimeout()
  }, timeoutMs)

  return stop
}
