// 已保存的异常快照和队友默认值沿用原来的短标识，不能改用优化榜单的比较格式。
export function configFingerprint(value: unknown): string {
  const text = JSON.stringify(value ?? {})
  let hash = 2166136261
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 16777619)
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, "0")}`
}

interface SourceSnapshot {
  capturedAt?: string | null
}

export function stableAnomalySnapshot<T extends SourceSnapshot>(
  previous: T | null | undefined, next: T | null,
) {
  if (!previous || !next) return { snapshot: next, changed: Boolean(previous) !== Boolean(next) }
  const { capturedAt, ...before } = previous
  const { capturedAt: _collected, ...after } = next
  if (JSON.stringify(before) !== JSON.stringify(after)) return { snapshot: next, changed: true }
  return { snapshot: capturedAt ? { ...next, capturedAt } : next, changed: false }
}
