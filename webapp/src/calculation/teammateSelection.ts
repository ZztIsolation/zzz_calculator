import { TEAMMATE_ABILITY_LABELS } from "@core/combatDefinitions.js"
import {
  buffModifiers,
  effectRules,
  usesTeammateSkillScaling,
  ZHAO_ADDITIONAL_BUFF_ID,
  ZHAO_ADDITIONAL_EFFECT_ID,
  ZHAO_CORE_BUFF_ID,
} from "@core/shared-combat.js"
import type { BuffPickerState, EnkaTeammateState } from "./teammateState"

export { ZHAO_ADDITIONAL_BUFF_ID, ZHAO_ADDITIONAL_EFFECT_ID, ZHAO_CORE_BUFF_ID }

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

// 新目录显式指定影画，0 表示不限。旧资料缺少该字段时才按原来的来源和编号推断。
export function teammateCinemaLevel(buff: any): number | null {
  const explicit = buff?.cinemaLevel
  if (explicit === 0 || explicit === "0") return null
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

// 只有未补齐来源类别的旧目录需要识别别名和文案。
export function teammateAbilityType(buff: any): keyof typeof TEAMMATE_ABILITY_LABELS {
  if (Object.prototype.hasOwnProperty.call(TEAMMATE_ABILITY_LABELS, buff?.abilityType)) return buff.abilityType
  const texts = buffSourceTexts(buff)
  if ((Array.isArray(buff?.runtimeParameters) && buff.runtimeParameters.some((p: any) => p?.id === "potentialLevel"))
    || /(?:^|[.:_-])potential(?:[.:_-]|$)/i.test(String(buff?.id ?? ""))
    || texts.some(text => /潜能|\bpotential\b/i.test(text))) return "potential"
  if (texts.some(text => /额外能力|additional/i.test(text))) return "additionalAbility"
  if (texts.some(text => /核心|core/i.test(text))) return "corePassive"
  // 旧目录可以单独给核心或额外能力加影画门槛，门槛本身不改变来源。
  return teammateCinemaLevel(buff) === null ? "other" : "cinema"
}

export function isTeammatePotentialBuff(buff: any): boolean {
  return teammateAbilityType(buff) === "potential"
}

export function teamSpecialtiesForSlots(
  mainSpecialty: unknown,
  slots: BuffPickerState["teammateSlots"],
  meta: any,
  candidates: readonly any[] = [],
) {
  return [mainSpecialty, ...slots.map(slot => {
    if (!slot) return ""
    const id = slot.teammateId
    return meta?.teammateCombatBuffGroups?.find((group: any) => group.id === id)?.specialty
      ?? candidates.find(buff => teammateOwnerId(buff) === id)?.teammateSpecialty
      ?? meta?.agents?.find((agent: any) => agent.id === id)?.specialty
      ?? ""
  })]
}

// 自动勾选时，特殊队伍条件和影画要求须同时成立。玩家手动勾选仍由草稿单独保留。
export function teammateRequirementsMet(buff: any, teamSpecialties: Iterable<unknown>, cinemaLevel: number): boolean {
  const required = teammateCinemaLevel(buff)
  if (required !== null && (!Number.isInteger(cinemaLevel) || cinemaLevel < required)) return false
  return buff?.id !== ZHAO_ADDITIONAL_BUFF_ID || zhaoAdditionalAbilityConditionMet(teamSpecialties)
}

// 导入资料能否确定增益，和当前队伍是否达标是两个问题。前者不决定玩家的手动开关。
export function importedBuffEligibility(buff: any, coreSkillLevel: unknown) {
  const ability = teammateAbilityType(buff)
  const modeled = Boolean(effectRules(buff).length || buffModifiers(buff).length)
  const confirmAdditional = ability === "additionalAbility" && buff.id !== ZHAO_ADDITIONAL_BUFF_ID
  const confirmCore = ability === "corePassive" && Number(coreSkillLevel) !== 6
  return { ability, modeled, confirmAdditional, confirmCore, selectable: modeled && !confirmAdditional && !confirmCore }
}

export function shouldAutoSelectTeammateBuff(
  buff: any,
  teamSpecialties: Iterable<unknown> = [],
  cinemaLevel = 0,
): boolean {
  return buff?.defaultChecked !== false && teammateRequirementsMet(buff, teamSpecialties, cinemaLevel)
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

export function selectedTeammateIds(buffs: any[], selectedIds: Iterable<string>, picker?: { teammateSlots: Readonly<BuffPickerState["teammateSlots"]> } | null): string[] {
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
