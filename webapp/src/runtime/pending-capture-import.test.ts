import { createPinia } from "pinia"
import { afterEach, describe, expect, it, vi } from "vitest"
import { installPendingCaptureImportRecovery } from "./pending-capture-import"

const mocks = vi.hoisted(() => ({
  pending: false,
  refresh: vi.fn(),
  observe: vi.fn(),
}))
vi.mock("@/stores/drive-capture", () => ({
  hasPendingCaptureImport: () => mocks.pending,
  useDriveCaptureStore: () => ({ refreshAndImport: mocks.refresh, $onAction: mocks.observe }),
}))

afterEach(() => { vi.useRealTimers(); vi.resetAllMocks(); mocks.pending = false })

describe("pending inventory import recovery", () => {
  it("leaves historical results alone and resumes after an explicitly started import", async () => {
    vi.useFakeTimers()
    let onAction!: (action: any) => void
    mocks.observe.mockImplementation(listener => { onAction = listener; return () => {} })
    const stop = installPendingCaptureImportRecovery(createPinia())
    await vi.advanceTimersByTimeAsync(5000)
    expect(mocks.refresh).not.toHaveBeenCalled()
    mocks.pending = true
    let started!: () => void
    onAction({ name: "start", after: (run: () => void) => { started = run } })
    started()
    await vi.advanceTimersByTimeAsync(0)
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
    mocks.pending = false
    await vi.advanceTimersByTimeAsync(5000)
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
    stop()
  })

  it("recovers an existing authorization on startup without overlapping a slow read", async () => {
    vi.useFakeTimers()
    mocks.pending = true
    mocks.observe.mockReturnValue(() => {})
    let finish!: () => void
    mocks.refresh.mockImplementationOnce(() => new Promise<void>(resolve => { finish = resolve }))
    const stop = installPendingCaptureImportRecovery(createPinia())
    await vi.advanceTimersByTimeAsync(5000)
    expect(mocks.refresh).toHaveBeenCalledTimes(1)
    finish()
    await vi.advanceTimersByTimeAsync(1500)
    expect(mocks.refresh).toHaveBeenCalledTimes(2)
    stop()
    await vi.advanceTimersByTimeAsync(5000)
    expect(mocks.refresh).toHaveBeenCalledTimes(2)
  })
})
