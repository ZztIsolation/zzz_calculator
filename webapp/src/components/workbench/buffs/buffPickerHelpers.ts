import type { DeepReadonly } from "vue"
import { RESISTANCE_ELEMENT_LABELS } from "@core/combatDefinitions.js"
import {
  coverageMaxPercent,
  coverageMinPercent,
  coverageStepPercent,
} from "@/utils/coveragePercent"
import type { BuffCategory } from "@/utils/combatBuffs"
import type { TeammateSources } from "@/utils/enkaTeammates"
import type { BuffPickerState } from "@/utils/teammateBuffPicker"
import { attributeLabel, buffDisplayName, buffSubtitle, specialtyLabel } from "@/utils/format"
import { teammateOwnerId } from "@/utils/teammateBuffPicker"
import { damageSkillRowsWithGeneratedTotals } from "@core/skillMultiplierCandidates.js"
import { SKILL_TYPES, SKILL_TYPE_LABELS } from "@core/skillTargets.js"
import {
  fieldBuffPeriod,
  fieldBuffPeriodLabel,
  fieldBuffPhaseLabel,
  localizedText,
  runtimeSourceGroups,
  runtimeStackGroups,
} from "@core/shared-combat.js"
import { formatSharedMechanismModifiers } from "@/utils/sharedMechanismUi"

export type BuffPickerScope = "character" | "team" | "environment"

export interface SkillLevelControl {
  id: string
  label: string
  value: number
  options: Array<{ label: string, value: number }>
}

export interface BuffPickerAgentSummary {
  name: string
  meta?: string
  src?: string
  level?: number
  cinema?: number
  potential?: number | null
  core?: string
  wEngineName?: string
  wEngineLevel?: number
  refine?: number
}

export interface BuffPickerApplyPayload {
  selectedBuffIds: string[]
  addedBuffs: any[]
  runtimeInputs: Record<string, any>
  buffPickerState: BuffPickerState | null
  skillLevels?: Record<string, number>
  targetConfig?: any
}

export interface BuffPickerModalProps {
  show: boolean
  buffs: readonly any[]
  selectedIds: string[]
  defaultIds?: string[]
  addedBuffs?: readonly any[]
  runtimeInputs?: Record<string, any>
  buffPickerState?: DeepReadonly<BuffPickerState> | null
  resetNotice?: string
  meta?: any
  driveDiscSets?: readonly any[]
  agentId?: string
  coreSkillLevel?: string
  cinemaLevel?: number
  potentialLevel?: number
  wEngineId?: string
  wEngineModificationLevel?: number
  inCombatPanel?: Record<string, number> | null
  teammateSources?: TeammateSources
  save?: (payload: BuffPickerApplyPayload) => Promise<void>
  outOfCombatPanel?: Record<string, number> | null
  modalTitle?: string
  allowedCategories?: BuffCategory[]
  initialTab?: BuffCategory | "skills"
  includeSkillsTab?: boolean
  skillLevelControls?: SkillLevelControl[]
  scope?: BuffPickerScope
  initialTeamTarget?: "slot0" | "slot1" | "wengine" | "disc4"
  agentSummary?: BuffPickerAgentSummary | null
  targetConfig?: any
  damageElement?: string
  nextStepLabel?: string
  advanceNext?: () => void | Promise<void>
}

export function resolveBuffPickerScope(
  scope: BuffPickerScope | undefined,
  allowedCategories?: BuffCategory[],
  initialTab?: BuffCategory | "skills",
): BuffPickerScope {
  if (scope === "character" || scope === "team" || scope === "environment") {
    return scope
  }
  const cats = allowedCategories ?? []
  const hasTeammate = cats.some(cat =>
    cat === "teammate" || cat === "teammateWEngine" || cat === "teammateDriveDisc",
  )
  const hasSelf = cats.includes("self") || cats.includes("selfWEngine")
  if (hasTeammate && !hasSelf) return "team"
  if (cats.length > 0 && cats.every(cat => cat === "field" || cat === "boss" || cat === "custom" || (cat as string) === "other")) {
    return "environment"
  }
  if (initialTab === "teammate" || initialTab === "teammateWEngine" || initialTab === "teammateDriveDisc") {
    return "team"
  }
  if (initialTab === "field" || initialTab === "boss" || initialTab === "custom" || (initialTab as string) === "other") {
    return "environment"
  }
  return "character"
}

export const SCOPE_DEFAULT_CATEGORIES: Record<BuffPickerScope, BuffCategory[]> = {
  character: ["self", "selfWEngine"],
  team: ["teammate", "teammateWEngine", "teammateDriveDisc"],
  environment: ["field", "boss", "custom"],
}

export const customTargetKindOptions = [
  { label: "常规属性 / 全局效果", value: "default" },
  { label: "指定角色招式", value: "specific" },
  { label: "通用技能大类", value: "skillType" },
]

export const customSkillTypeOptions = SKILL_TYPES.map((value: string) => ({
  label: SKILL_TYPE_LABELS[value] ?? value,
  value,
}))

export type CustomBuffOption = [string, string, string, string | null]

export const teammateCinemaOptions = Array.from({ length: 7 }, (_, value) => ({
  label: `${value} 影`,
  value,
}))

export const bossModeLabels: Record<string, string> = {
  critical_assault: "危局强袭战",
  defense_v5: "式舆防卫战",
}

export const bossElementLabels: Readonly<Record<string, string>> = RESISTANCE_ELEMENT_LABELS

export const imbuementBuffIds = ["system.imbuement", "roxy.additional_ability"]

export function rowsForSkillTarget(category: any, move: any) {
  return damageSkillRowsWithGeneratedTotals(category ?? {}, move ?? {})
}

export function optionValueExists(options: Array<{ value: string }>, value = "") {
  return options.some(option => option.value === value)
}

export function fallbackCategoryForDefaultId(id: string): BuffCategory {
  if (id.startsWith("wEngine:")) {
    return "selfWEngine"
  }
  return "self"
}

export function fallbackDefaultBuff(id: string) {
  return {
    id,
    name: { zhCN: id.includes(".self") ? "音擎自身 Buff" : id.includes(".team") ? "音擎团队 Buff" : "默认 Buff" },
    sourceCategory: id.startsWith("wEngine:") ? "wEngine" : "agent",
    sourceType: id.startsWith("wEngine:") ? "wEngine" : "self",
    sourceKind: id.startsWith("wEngine:") ? "wEngine" : "self",
    conditionLabel: { zhCN: "默认启用，可在此手动取消" },
    effects: [],
  }
}

export function bossAppearances(buff: any) {
  if (Array.isArray(buff?.appearances) && buff.appearances.length) return buff.appearances
  const period = fieldBuffPeriod(buff)
  return period.gameVersion ? [period] : []
}

export function bossAppearanceKey(appearance: any) {
  return [appearance?.modeId ?? "", appearance?.gameVersion ?? "", Number(appearance?.phaseNo) || ""].join(":")
}

export function bossAppearanceLabel(appearance: any) {
  const mode = bossModeLabels[String(appearance?.modeId ?? "")] ?? String(appearance?.modeId ?? "敌情")
  const version = String(appearance?.gameVersion ?? "?")
  const phase = Number(appearance?.phaseNo)
  return `${mode} · ${version}版本第${Number.isFinite(phase) ? phase : "?"}期`
}

export function bossMatchesAppearance(buff: any, version: string, periodKey = "") {
  return bossAppearances(buff).some((appearance: any) => (
    (!version || appearance.gameVersion === version)
      && (!periodKey || bossAppearanceKey(appearance) === periodKey)
  ))
}

export function bossDisplayName(buff: any) {
  return localizedText(buff?.bossName) || buffDisplayName(buff)
}

export function bossEntryGroups(buff: any) {
  return [
    { key: "buffs", label: "玩家增益", entries: buff?.playerBuffs ?? [] },
    { key: "debuffs", label: "玩家减益", entries: buff?.playerDebuffs ?? [] },
  ].filter(group => group.entries.length)
}

export function buffText(buff: any) {
  const period = fieldBuffPeriod(buff)
  const bossEntryText = [...(buff?.playerBuffs ?? []), ...(buff?.playerDebuffs ?? [])]
    .flatMap(entry => [localizedText(entry?.name), localizedText(entry?.description), localizedText(entry?.unmodeledReason)])
  return [
    buffDisplayName(buff),
    localizedText(buff?.name),
    localizedText(buff?.description),
    localizedText(buff?.conditionLabel),
    localizedText(buff?.sourceLabel),
    localizedText(buff?.source),
    localizedText(buff?.sourcePeriod),
    period.gameVersion,
    fieldBuffPhaseLabel(buff),
    localizedText(buff?.ownerName),
    buff?.teammateAttribute ? attributeLabel(buff.teammateAttribute) : "",
    buff?.teammateSpecialty ? specialtyLabel(buff.teammateSpecialty) : "",
    ...(buff?.aliases ?? []),
    ...bossAppearances(buff).map(bossAppearanceLabel),
    localizedText(buff?.enemyIntel),
    ...bossEntryText,
    buff?.id,
  ].filter(Boolean).join(" ").toLowerCase()
}

export function buffSpecialty(buff: any): string {
  return String(buff?.ownerSpecialty ?? "")
}

export function envBuffDisplayTitle(buff: any): string {
  if (buff?.sourceType === "boss") return bossDisplayName(buff)
  return buffDisplayName(buff)
}

export function envBuffPeriodMeta(buff: any): string {
  if (!buff) return ""
  if (buff.sourceType === "boss") {
    const appearances = bossAppearances(buff)
    return appearances[0] ? bossAppearanceLabel(appearances[0]) : ""
  }
  return localizedText(buff.sourcePeriod) || fieldBuffPeriodLabel(buff) || ""
}

export function envBossIntelText(buff: any): string {
  if (!buff) return ""
  return localizedText(buff.enemyIntel).trim() || buffSubtitle(buff).trim()
}

export function ruleCoverageMinPercent(coverage: any): number {
  return coverageMinPercent(coverage)
}

export function ruleCoverageMaxPercent(coverage: any): number {
  return coverageMaxPercent(coverage)
}

export function ruleCoverageStepPercent(coverage: any): number {
  return coverageStepPercent(coverage)
}

export function stripTeamWEngineName(buff: any): string {
  return buffDisplayName(buff).replace(/[（(]队友携带[）)]$/u, "").trim()
}

export function teamGearDisplayName(buff: any): string {
  return buff?.isTeammateWEngine ? stripTeamWEngineName(buff) : buffDisplayName(buff)
}

export function teamGearStackLabel(buff: any, group: any): string {
  const raw = String(group?.label ?? "").trim()
  if (!raw) return "层数"
  const gearName = teamGearDisplayName(buff)
  if (gearName && raw.startsWith(gearName) && raw.length > gearName.length) {
    return raw.slice(gearName.length).trim() || "层数"
  }
  return raw
}

export const LORE_FOLD_THRESHOLD = 36

export function buffConditionText(buff: any): string {
  const text = localizedText(buff?.conditionLabel).trim()
  if (!text || /^[a-z][A-Za-z0-9_.:-]*$/.test(text)) return ""
  return text
}

export function hasCollapsibleLore(buff: any): boolean {
  const lore = buffSubtitle(buff).trim()
  if (!lore) return false
  const condition = buffConditionText(buff)
  if (condition && lore === condition) return false
  return lore.length > LORE_FOLD_THRESHOLD
}

export function teamGearRealCondition(buff: any): string {
  const text = buffConditionText(buff)
  if (!text) return ""
  const lore = buffSubtitle(buff).trim()
  if (lore && text === lore) return ""
  // 音擎通用佩戴特性提示已由特性徽标呈现，避免重复占行；其余真实触发条件原样呈现
  if (/^对于【.+】角色，能够触发以下效果$/u.test(text)) return ""
  return text
}

export function normalizedTeamWEngineLevel(buff: any, value: unknown) {
  const min = Number.isInteger(Number(buff?.wEngineModificationMin)) ? Number(buff.wEngineModificationMin) : 1
  const maxValue = Number.isInteger(Number(buff?.wEngineModificationMax)) ? Number(buff.wEngineModificationMax) : 5
  const max = Math.max(min, maxValue)
  const fallback = Number.isInteger(Number(buff?.wEngineModificationLevel)) ? Number(buff.wEngineModificationLevel) : min
  const numeric = Number(value)
  const level = Number.isFinite(numeric) ? Math.trunc(numeric) : fallback
  return Math.max(min, Math.min(max, level))
}

export function teamWEngineModificationOptions(buff: any) {
  const min = Number.isInteger(Number(buff?.wEngineModificationMin)) ? Number(buff.wEngineModificationMin) : 1
  const maxValue = Number.isInteger(Number(buff?.wEngineModificationMax)) ? Number(buff.wEngineModificationMax) : 5
  const max = Math.max(min, maxValue)
  return Array.from({ length: max - min + 1 }, (_, index) => {
    const value = min + index
    return { label: `精 ${value}`, value }
  })
}

export function hasRuntimeControls(buff: any) {
  return Boolean(runtimeSourceGroups(buff).length || runtimeStackGroups(buff).length)
}

export function hasIndependentRuleControls(buff: any) {
  return ["field", "boss"].includes(buff?.sourceType)
}

export function runtimeParameterLabel(definition: any) {
  if (definition?.id === "anomalyAgentCount") return "异常特性代理人人数"
  return localizedText(definition?.label) || String(definition?.id ?? "队伍参数")
}

export const SKILL_TARGET_FOLD_THRESHOLD = 3

export function skillTargetParts(text: string) {
  const match = /^(.*?)（技能：([^）]*)）(.*)$/s.exec(String(text ?? ""))
  if (!match) return null
  const skills = match[2]!.split("；").map(item => item.trim()).filter(Boolean)
  if (skills.length <= SKILL_TARGET_FOLD_THRESHOLD) return null
  return { head: match[1]!, skills, tail: match[3]! }
}

export function modifierLinesFor(buff: any) {
  return formatSharedMechanismModifiers(buff)
}

export function isTeammateOwnedBuff(buff: any): boolean {
  return Boolean(buff?.isTeammateWEngine || buff?.sourceType === "driveDisc4pcTeam"
    || buff?.sourceType === "teammate" || teammateOwnerId(buff))
}
