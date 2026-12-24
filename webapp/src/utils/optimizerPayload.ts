import { toRaw } from "vue"

// Plain objects omit function and symbol properties before transport.
type Payload<T> = T extends readonly unknown[] | Map<unknown, unknown> | Set<unknown> | Date
  ? T
  : { [K in keyof T as T[K] extends Function | symbol ? never : K]: T[K] }
export function cloneWorkerPayload<T extends object>(value: T): Payload<T>
export function cloneWorkerPayload(value: unknown, seen?: WeakMap<object, object>): unknown
export function cloneWorkerPayload(value: unknown, seen = new WeakMap<object, object>()): unknown {
  const raw = toRaw(value)
  if (raw === null || typeof raw !== "object") {
    return raw
  }
  if (seen.has(raw)) {
    return seen.get(raw)
  }
  if (raw instanceof Date) {
    return new Date(raw)
  }
  if (raw instanceof Map) {
    const output = new Map<unknown, unknown>()
    seen.set(raw, output)
    for (const [key, item] of raw.entries()) {
      output.set(cloneWorkerPayload(key, seen), cloneWorkerPayload(item, seen))
    }
    return output
  }
  if (raw instanceof Set) {
    const output = new Set<unknown>()
    seen.set(raw, output)
    for (const item of raw.values()) {
      output.add(cloneWorkerPayload(item, seen))
    }
    return output
  }
  if (Array.isArray(raw)) {
    const output: unknown[] = []
    seen.set(raw, output)
    for (const item of raw) {
      output.push(cloneWorkerPayload(item, seen))
    }
    return output
  }
  const prototype = Object.getPrototypeOf(raw)
  if (prototype !== Object.prototype && prototype !== null) {
    return raw
  }
  const output: Record<string, unknown> = {}
  seen.set(raw, output)
  for (const [key, item] of Object.entries(raw)) {
    if (typeof item === "function" || typeof item === "symbol") {
      continue
    }
    output[key] = cloneWorkerPayload(item, seen)
  }
  return output
}
