// 队伍在草稿与存档间共享的字段。旧存档缺少来源时，按玩家已有选择保留。
export type EnkaTeammateState = {
  version: 1
  ownerId: string
  uid: string
  owners: Record<string, string>
  applied: Record<string, any>
  overrides: Record<string, any>
}

export type TeammateSlot = {
  teammateId: string
  cinemaLevel: number
  loadoutId?: string
}

export type TeammateStateOrigin = 'adminDefault' | 'enkaAuto' | 'legacyUser'

export type BuffPickerState = {
  teammateSlots: [TeammateSlot | null, TeammateSlot | null]
  origin?: TeammateStateOrigin
  defaultFingerprint?: string
  manualKeys?: string[]
  enka?: EnkaTeammateState
}

export function normalizeBuffPickerState(value: unknown): BuffPickerState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null
  const slots = (value as { teammateSlots?: unknown }).teammateSlots
  if (!Array.isArray(slots)) return null
  const seen = new Set<string>()
  const normalized: BuffPickerState = { teammateSlots: [null, null] }
  for (const index of [0, 1] as const) {
    const slot = slots[index]
    if (!slot || typeof slot !== "object" || Array.isArray(slot)) continue
    const teammateId = typeof slot.teammateId === "string" ? slot.teammateId.trim() : ""
    if (!teammateId || seen.has(teammateId)) continue
    seen.add(teammateId)
    const level = typeof slot.cinemaLevel === "number" || typeof slot.cinemaLevel === "string"
      ? Number(slot.cinemaLevel)
      : 0
    normalized.teammateSlots[index] = {
      teammateId,
      cinemaLevel: Number.isFinite(level) ? Math.min(6, Math.max(0, Math.trunc(level))) : 0,
      ...(typeof slot.loadoutId === 'string' && slot.loadoutId ? { loadoutId: slot.loadoutId } : {}),
    }
  }
  const origin = (value as { origin?: unknown }).origin
  if (origin === 'adminDefault' || origin === 'enkaAuto' || origin === 'legacyUser') {
    normalized.origin = origin
  }
  const defaultFingerprint = (value as { defaultFingerprint?: unknown }).defaultFingerprint
  if (typeof defaultFingerprint === 'string' && defaultFingerprint) normalized.defaultFingerprint = defaultFingerprint
  const manualKeys = (value as { manualKeys?: unknown }).manualKeys
  if (Array.isArray(manualKeys)) {
    normalized.manualKeys = [...new Set(manualKeys.filter((key): key is string => typeof key === 'string'
      && /^(slot:[01]:teammateId|loadout:[01]|(?:cinema|enabled|runtime|engine):.+)$/.test(key)))]
  }
  const enka = (value as { enka?: EnkaTeammateState }).enka
  if (enka?.version === 1 && typeof enka.ownerId === 'string' && typeof enka.uid === 'string'
    && enka.owners && enka.applied && enka.overrides) normalized.enka = JSON.parse(JSON.stringify(enka))
  return normalized
}

export function normalizePersistedBuffPickerState(value: unknown) {
  const state = normalizeBuffPickerState(value)
  if (state && !state.origin) state.origin = 'legacyUser'
  return state
}

export type TeammateSyncOperation =
  | { kind: 'refresh' | 'resync' }
  | { kind: 'select' | 'cinema'; slotIndex: number }

// 没接入过导入资料的旧队伍继续使用手动联动，直到主动选人或重置。
export function followsTeammateImports(picker: BuffPickerState): boolean {
  return picker.origin === 'adminDefault' || picker.origin === 'enkaAuto' || Boolean(picker.enka)
}

export function hasManualTeammateKey(state: BuffPickerState | null | undefined, key: string): boolean {
  return Boolean(state?.manualKeys?.includes(key))
}

// 旧档可能只有覆盖值。显式关闭和选回默认值也算手动选择。
export function hasManualTeammateChoice(state: BuffPickerState, key: string, overrides = state.enka?.overrides): boolean {
  return hasManualTeammateKey(state, key) || Object.prototype.hasOwnProperty.call(overrides ?? {}, key)
}

export function markManualTeammateKey(state: BuffPickerState, key: string): void {
  const normalized = String(key ?? '').trim()
  if (!normalized) return
  state.manualKeys = [...new Set([...(state.manualKeys ?? []), normalized])]
  state.origin ??= 'adminDefault'
}

export function clearManualTeammateKeys(state: BuffPickerState, predicate: (key: string) => boolean): void {
  if (!state.manualKeys) return
  state.manualKeys = state.manualKeys.filter(key => {
    if (!predicate(key)) return true
    if (state.enka) delete state.enka.overrides[key]
    return false
  })
  if (!state.manualKeys.length) delete state.manualKeys
}

export function clearTeammateChoice(state: BuffPickerState, key: string, overrides = state.enka?.overrides): void {
  clearManualTeammateKeys(state, field => field === key)
  if (overrides) delete overrides[key]
}
