import { toRaw } from "vue"
import { cloneWorkerPayload } from "@/utils/optimizerPayload"
import type { WorkerJob } from "./optimizerProtocol"

const STALL_TIMEOUT_MS = 45_000

const sessions = new WeakMap<object, ReturnType<typeof createSession>>()

export function optimizerSession(store: object) {
  // Pinia may wrap each action call in a fresh proxy in development.
  const key = toRaw(store)
  let session = sessions.get(key)
  if (!session) {
    session = createSession()
    sessions.set(key, session)
  }
  return session
}

// A store owns its worker and catalog cache. A reset in another Pinia
// must not settle this store's waiter or dispose its running worker.
function createSession() {
  let worker: Worker | null = null
  let active: {
    id: string
    settle: (result: WorkerJob | null) => void
    watchdog?: ReturnType<typeof setInterval>
    lastMessageAt: number
  } | null = null
  let catalogSource: unknown
  let catalogFingerprint = ""

  function finishOptimizerSession(id?: string, terminate = true, preview: WorkerJob | null = null) {
    if (id !== undefined && id !== active?.id) return
    const task = active
    active = null
    if (task?.watchdog !== undefined) clearInterval(task.watchdog)
    if (worker) {
      worker.onmessage = null
      worker.onerror = null
    }
    if (terminate) {
      worker?.terminate()
      worker = null
      catalogSource = undefined
      catalogFingerprint = ""
    }
    task?.settle(preview)
  }

  function startOptimizerSession() {
    if (active) finishOptimizerSession()
    const current = worker ??= new Worker(new URL("./optimizer.worker.ts", import.meta.url), { type: "module" })
    const id = runId()
    const currentTask = () => active?.id === id && worker === current
    return {
      id, worker: current, currentTask,
      begin(settle: (result: WorkerJob | null) => void, stalled?: () => void) {
        const task: NonNullable<typeof active> = { id, settle, lastMessageAt: Date.now() }
        active = task
        if (stalled) {
          task.watchdog = setInterval(() => {
            if (currentTask() && Date.now() - task.lastMessageAt >= STALL_TIMEOUT_MS) stalled()
          }, 1000)
        }
      },
      touch() { if (active?.id === id) active.lastMessageAt = Date.now() },
      finish(terminate = false, preview: WorkerJob | null = null) {
        finishOptimizerSession(id, terminate, preview)
      },
    }
  }

  function catalogForWorker(catalog: object, knownFingerprint = "") {
    const rawCatalog = toRaw(catalog)
    if (knownFingerprint && rawCatalog === catalogSource && knownFingerprint === catalogFingerprint) {
      return undefined
    }
    const fingerprint = knownFingerprint || JSON.stringify(rawCatalog, (_key, value) => value instanceof Map
      ? { mapEntries: [...value] } : value instanceof Set ? { setValues: [...value] } : value)
    if (rawCatalog === catalogSource && fingerprint === catalogFingerprint) {
      return undefined
    }
    const payload = cloneWorkerPayload(catalog)
    catalogSource = rawCatalog
    catalogFingerprint = fingerprint
    return payload
  }

  return { start: startOptimizerSession, finish: finishOptimizerSession, catalogForWorker }
}

function runId() {
  return `opt-${Date.now()}-${Math.random().toString(16).slice(2)}`
}
