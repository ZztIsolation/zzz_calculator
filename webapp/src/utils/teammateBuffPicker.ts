import {
  usesTeammateSkillScaling,
  ZHAO_ADDITIONAL_BUFF_ID,
  ZHAO_ADDITIONAL_EFFECT_ID,
  ZHAO_CORE_BUFF_ID,
} from "@core/shared-combat.js"
import type { EnkaTeammateState } from './enkaTeammates'

export { ZHAO_ADDITIONAL_BUFF_ID, ZHAO_ADDITIONAL_EFFECT_ID, ZHAO_CORE_BUFF_ID }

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

const chineseCinemaLevels: Record<string, number> = {
  一: 1,
  二: 2,
  三: 3,
  四: 4,
  五: 5,
  六: 6,
}

function sourceTexts(value: unknown): string[] {
  if (typeof value === "string") return [value]
  if (!value || typeof value !== "object" || Array.isArray(value)) return []
  return Object.values(value).filter((text): text is string => typeof text === "string")
}

function buffSourceTexts(buff: any): string[] {
  return [...sourceTexts(buff?.sourceLabel), ...sourceTexts(buff?.source)]
}

export function teammateOwnerId(buff: any): string {
  return String(buff?.ownerId ?? "").trim() || String(buff?.teammateId ?? "").trim()
}

// The catalog keeps teammate cinema entries as ordinary Buffs. Resolve their
// level for the picker only, without adding requirements to their effects.
export function teammateCinemaLevel(buff: any): number | null {
  const explicit = buff?.cinemaLevel
  if (typeof explicit === "number" || typeof explicit === "string") {
    const level = Number(explicit)
    if (Number.isInteger(level) && level >= 1 && level <= 6) return level
  }
  for (const text of buffSourceTexts(buff)) {
    const match = text.match(/影画\s*([一二三四五六1-6])(?![一二三四五六七八九十\d])/u)
      ?? text.match(/\bcinema\s*([1-6])(?!\d)/i)
    if (match) return chineseCinemaLevels[match[1]!] ?? Number(match[1])
  }
  const idMatch = String(buff?.id ?? "").match(/(?:^|[.:_-])cinema[._-]?([1-6])(?:[._-]|$)/i)
  return idMatch ? Number(idMatch[1]) : null
}

const ZHAO_ADDITIONAL_REQUIRED_SPECIALTIES = new Set(["attack", "anomaly", "support"])

export function zhaoAdditionalAbilityConditionMet(specialties: Iterable<unknown>): boolean {
  for (const specialty of specialties) {
    if (ZHAO_ADDITIONAL_REQUIRED_SPECIALTIES.has(String(specialty ?? "").trim())) {
      return true
    }
  }
  return false
}

export function shouldAutoSelectTeammateBuff(
  buff: any,
  teamSpecialties: Iterable<unknown> = [],
): boolean {
  if (teammateCinemaLevel(buff) !== null) return false
  if (buff?.defaultChecked === false) return false
  if (buff?.id === ZHAO_ADDITIONAL_BUFF_ID) {
    return zhaoAdditionalAbilityConditionMet(teamSpecialties)
  }
  return true
}

export function isTeammatePotentialBuff(buff: any): boolean {
  return (Array.isArray(buff?.runtimeParameters)
    && buff.runtimeParameters.some((parameter: any) => parameter?.id === "potentialLevel"))
    || buffSourceTexts(buff).some(text => /潜能|\bpotential\b/i.test(text))
    || /(?:^|[.:_-])potential(?:[.:_-]|$)/i.test(String(buff?.id ?? ""))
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

export function hasManualTeammateKey(state: BuffPickerState | null | undefined, key: string): boolean {
  return Boolean(state?.manualKeys?.includes(key))
}

export function markManualTeammateKey(state: BuffPickerState, key: string): void {
  const normalized = String(key ?? '').trim()
  if (!normalized) return
  state.manualKeys = [...new Set([...(state.manualKeys ?? []), normalized])]
  state.origin ??= 'adminDefault'
}

export function clearManualTeammateKeys(state: BuffPickerState, predicate: (key: string) => boolean): void {
  for (const key of state.manualKeys ?? []) if (predicate(key)) {
    if (state.enka) delete state.enka.overrides[key]
  }
  state.manualKeys = (state.manualKeys ?? []).filter(key => !predicate(key))
  if (!state.manualKeys.length) delete state.manualKeys
}

export function selectedTeammateOwnerIds(buffs: any[], selectedIds: Iterable<string>): Set<string> {
  const selected = new Set(selectedIds)
  const selectedOwners = new Set<string>()
  for (const buff of buffs) {
    const ownerId = teammateOwnerId(buff)
    if (ownerId && selected.has(buff?.id)) selectedOwners.add(ownerId)
  }
  // Follow the authored owner order even if selected child entries are interleaved.
  return new Set(buffs.map(teammateOwnerId).filter(ownerId => selectedOwners.has(ownerId)))
}

// Work on cloned state only. Import overrides are sparse, so normalizing
// them as full runtimes would overwrite independent coverage and HP inputs.
export function clearLegacyTeammateSkillLevels(buffs: any[], runtimeInputs: Record<string, any>, enka?: EnkaTeammateState) {
  for (const buff of buffs) {
    const key = `runtime:${buff.id}`
    for (const rule of buff.effects ?? []) {
      if (rule.valueSource?.kind !== "teammateSkillScaling") continue
      for (const runtime of [runtimeInputs[buff.id], enka?.applied[key], enka?.overrides[key]]) {
        delete runtime?.effects?.[rule.id]?.sourceValue
        delete runtime?.[rule.id]?.sourceValue
      }
    }
  }
}

// Only enabled, scaling skills consume slot cinema. Other picker edits must
// leave the optimizer input and the workbench calculation signature unchanged.
export function activeTeammateCinemaLevels(buffs: any[], selectedIds: Iterable<string>, picker: BuffPickerState | null) {
  const active = new Set(selectedIds)
  const scaling = buffs.filter(buff => active.has(buff.id) && usesTeammateSkillScaling(buff))
  if (!scaling.length) return undefined
  const slots = (picker ?? inferBuffPickerState(buffs, active)).teammateSlots
  const levels: Record<string, number> = {}
  for (const buff of scaling) {
    const owner = teammateOwnerId(buff)
    levels[owner] = slots.find(slot => slot?.teammateId === owner)?.cinemaLevel ?? 0
  }
  return levels
}

export function selectedTeammateIds(buffs: any[], selectedIds: Iterable<string>, picker?: BuffPickerState | null): string[] {
  const slots = (picker ?? inferBuffPickerState(buffs, selectedIds)).teammateSlots
  return slots.flatMap(slot => slot ? [slot.teammateId] : [])
}

export function inferBuffPickerState(buffs: any[], selectedIds: Iterable<string>): BuffPickerState {
  const selected = new Set(selectedIds)
  const owners = [...selectedTeammateOwnerIds(buffs, selected)].slice(0, 2)
  const state: BuffPickerState = { teammateSlots: [null, null] }
  for (const index of [0, 1] as const) {
    const teammateId = owners[index]
    if (!teammateId) continue
    let cinemaLevel = 0
    for (const buff of buffs) {
      if (teammateOwnerId(buff) === teammateId && selected.has(buff?.id)) {
        cinemaLevel = Math.max(cinemaLevel, teammateCinemaLevel(buff) ?? 0)
      }
    }
    state.teammateSlots[index] = { teammateId, cinemaLevel }
  }
  return state
}
