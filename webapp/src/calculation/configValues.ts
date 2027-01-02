export function clone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value ?? null))
}

export function numeric(value: unknown, fallback: number) {
  const number = Number(value)
  return Number.isFinite(number) ? number : fallback
}

export function damageConfigFields(value: object = {}) {
  const cloned = clone(value ?? {})
  if (!cloned || typeof cloned !== "object" || Array.isArray(cloned)) {
    return {}
  }
  const { target: _target, targetConfig: _targetConfig, ...damage } = cloned as Record<string, unknown>
  return damage
}
