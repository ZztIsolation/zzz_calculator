import type { Pinia } from "pinia"
import { hasPendingCaptureImport, useDriveCaptureStore } from "@/stores/drive-capture"

export const pendingCaptureRecoveryKey = Symbol("pending capture inventory recovery")

export function installPendingCaptureImportRecovery(pinia: Pinia) {
  const capture = useDriveCaptureStore(pinia)
  let timer: ReturnType<typeof setTimeout> | undefined
  let checking = false
  let stopped = false

  function schedule(delay = 0) {
    if (stopped || checking || timer !== undefined || capture.retryAfter === Infinity || !hasPendingCaptureImport()) return
    timer = setTimeout(check, delay)
  }

  async function check() {
    timer = undefined
    if (!hasPendingCaptureImport()) return
    checking = true
    let delay = 1000
    try {
      await capture.refreshAndImport()
    } catch {
      // A disconnected local service can become available again.
      delay = 5000
    } finally {
      checking = false
      schedule(delay)
    }
  }

  const unsubscribe = capture.$onAction(({ name, after }) => {
    if (name === "start") after(() => schedule())
  })
  schedule()
  return () => {
    stopped = true
    clearTimeout(timer)
    unsubscribe()
  }
}
