import type { BuffEffectGroup } from "@/utils/buffEffectGroups"
import {
  coverageMaxPercent,
  coverageMinPercent,
  coverageStepPercent,
} from "@/utils/coveragePercent"
import type { BuffCategory } from "@/utils/combatBuffs"
import type { TeammateSources, TeammateSyncSummary } from "@/utils/enkaTeammates"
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
  storedBuffModifierTexts,
} from "@core/shared-combat.js"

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

export const bossElementLabels: Record<string, string> = {
  physical: "物理",
  fire: "火",
  ice: "冰",
  electric: "电",
  ether: "以太",
  wind: "风",
}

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

export function teamCoverageMinPercent(coverage: any): number {
  return coverageMinPercent(coverage)
}

export function teamCoverageMaxPercent(coverage: any): number {
  return coverageMaxPercent(coverage)
}

export function teamCoverageStepPercent(coverage: any): number {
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
  return storedBuffModifierTexts(buff)
}

export function isTeammateOwnedBuff(buff: any): boolean {
  return Boolean(buff?.isTeammateWEngine || buff?.sourceType === "teammate" || teammateOwnerId(buff))
}

export interface BuffPickerPanelContext {
  resetNotice?: string
  agentSummary?: {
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
  } | null
  includeSkillsTab?: boolean
  skillLevelControls?: Array<{ id: string, label: string, value: number, options: Array<{ label: string, value: number }> }>
  teammateSources?: TeammateSources
  saving: boolean
  saveError: string
  resyncNotice: string
  isCharacterScoped: boolean
  isTeamScoped: boolean
  isEnvScoped: boolean
  activeTab: BuffCategory | "skills"
  categoryTabs: Array<{ name: BuffCategory | "skills", label: string }>
  draftSkillLevels: Record<string, number>
  characterToolsOpen: boolean
  query: string
  draft: Set<string>
  groupedBuffs: Record<string, any[]>
  selectedCount: number
  canBulkAddVisible: boolean
  buffSections: Array<any>
  expandedSkillTargets: Set<string>
  teamNavTarget: "slot0" | "slot1" | "gear"
  teamActiveSlot: 0 | 1
  teamPickingSlot: 0 | 1 | null
  teamActiveGearDropdown: null | "wengine" | "disc4"
  teamMoreOpenSlot: 0 | 1 | null
  teamGearEmptyCue: { wengine: boolean, disc4: boolean }
  teamSyncSummary: TeammateSyncSummary
  teamSyncNotesOpen: boolean
  teamWEngineQuery: string
  teamWEngineSpecialty: string
  teamOverlayPortalRef: HTMLElement | null
  teamRailSlots: Array<any>
  pickingTeamSlotIndex: 0 | 1
  pickingTeamSlotEntry: any
  activeTeammateCount: number
  canResyncTeammates: boolean
  resyncTeammateTooltip: string
  currentTeamSpecialties: string[]
  selectedTeamWEngineBuffs: any[]
  selectedTeamDriveDiscBuffs: any[]
  selectedTeamWEngineChips: any[]
  selectedTeamDriveDiscChips: any[]
  mobileGearPreviewIcons: Array<{ id: string, src: string, name: string, round: boolean }>
  teamWEngineSpecialtyChips: Array<{ value: string, label: string }>
  filteredTeamWEnginePickerBuffs: any[]
  envCategoryCards: Array<any>
  fieldVersion: string
  fieldPeriod: string
  fieldName: string
  fieldVersionOptions: Array<{ label: string, value: string }>
  fieldPeriodOptions: Array<{ label: string, value: string }>
  fieldNameOptions: Array<{ label: string, value: string }>
  bossVersion: string
  bossPeriod: string
  bossName: string
  bossVersionOptions: Array<{ label: string, value: string }>
  bossPeriodOptions: Array<{ label: string, value: string }>
  bossNameOptions: Array<{ label: string, value: string }>
  visibleBuffs: any[]
  activePinnedEnvBuff: any
  activePinnedEnvHidden: boolean
  editingCustomBuffId: string | null
  customName: string
  customRow: any
  customQuickPresets: Array<{ label: string, optionIndex: number }>
  customStatOptions: Array<{ label: string, value: number }>
  customSkillTargetFields: any
  envCustomBuffCount: number
  customBuffs: any[]
  effectFilter: BuffEffectGroup | "all"
  specialtyFilter: string
  effectFilterOptions: Array<{ id: BuffEffectGroup, label: string }>
  specialtyFilterOptions: Array<{ value: string, label: string }>
  setWengineRegionRef: (el: any) => void
  setTeamWEngineSearchRef: (el: any) => void
  setDisc4RegionRef: (el: any) => void
  draftSkillPresetActive: (preset: 12 | "max") => boolean
  applyDraftSkillPreset: (preset: 12 | "max") => void
  categorySelectedCount: (name: BuffCategory) => number
  categoryTabLabel: (tab: { name: BuffCategory | "skills", label: string }) => string
  addVisibleBuffs: () => void
  removeVisibleBuffs: () => void
  startsUnpinned: (buffs: any[], index: number) => boolean
  isBuffExpanded: (buff: any) => boolean
  toggleBuffExpanded: (buff: any) => void
  toggle: (id: string, checked: boolean, recordManual?: boolean) => void
  summaryFor: (buff: any) => string
  runtimeFor: (buff: any) => any
  runtimeParameterValue: (buff: any, definition: any) => any
  setRuntimeParameterValue: (buff: any, definition: any, value: unknown) => void
  effectRowsFor: (buff: any) => any[]
  toggleSkillTargets: (key: string) => void
  teamCoveragePercent: (rule: any, buff: any) => number
  setTeamRuleCoveragePercent: (buff: any, row: { rule: any, coverage: any }, rawPercent: number | null) => void
  isLoreExpanded: (buff: any) => boolean
  toggleBuffLore: (buff: any) => void
  setSourceValue: (buff: any, group: any, value: number | null) => void
  setStacks: (buff: any, group: any, value: number | null) => void
  setRuleCoverage: (buff: any, rule: any, value: number | null) => void
  setRuleEnabled: (buff: any, rule: any, enabled: boolean) => void
  selectTeamNav: (target: "slot0" | "slot1" | "gear") => void
  openTeamSlotPicker: (index: 0 | 1) => void
  cancelTeamSlotPicker: () => void
  pickTeammateFromInline: (teammateId: string) => void
  clearTeamSlot: (index: 0 | 1) => void
  teammateOptionsFor: (index: number) => any[]
  setTeammateSlot: (index: number, value: string | null) => void
  setTeammateCinema: (index: number, value: number) => void
  teammateCinemaSource: (index: number) => string
  teammateSourceLabel: (buff: any) => string
  setTeammateLoadout: (index: number, value: string | null) => void
  showTeamSlotMoreMenu: (index: 0 | 1) => boolean
  showTeamSlotLoadout: (index: 0 | 1) => boolean
  teamSlotIssues: (index: 0 | 1) => any[]
  teamSlotLoadoutOptions: (index: 0 | 1) => any[]
  setTeamSlotMoreOpen: (slotIndex: 0 | 1, open: boolean) => void
  resyncTeammatesFromImport: () => void
  teamSlotBuffGroups: (index: 0 | 1) => { regular: any[], cinema: any[], all: any[] }
  teamEffectRowsFor: (buff: any) => any[]
  teamBuffApplicabilityFor: (buff: any) => any
  jumpOrOpenMobileGear: (kind: "wengine" | "disc4") => void
  setTeamGearDropdown: (kind: "wengine" | "disc4", open: boolean) => void
  selectedTeamWEngineLevel: (buff: any) => number
  setTeamWEngineModificationLevel: (buff: any, value: unknown) => void
  isTeamGearLoreExpanded: (id: string) => boolean
  toggleTeamGearLore: (id: string) => void
  teamGearRuleText: (buff: any, row: { rule: any, text: string, coverage: any }) => string
  teamGearCoverageAriaLabel: (buff: any, row: { rule: any, text: string, coverage: any }) => string
  driveDiscTileShortStat: (buff: any) => string
  envBuffApplicabilityFor: (buff: any) => any
  envEffectRowsFor: (buff: any) => any[]
  activePinnedEnvMeta: (buff: any) => string
  locatePinnedEnvBuff: () => void
  clearPinnedEnvBuff: () => void
  startEditCustomBuff: (buff: any) => void
  cancelEditCustomBuff: () => void
  setCustomTargetKind: (value: string) => void
  setCustomOptionIndex: (value: number | string) => void
  updateCustomSkillAgent: (agentSkillId: string) => void
  updateCustomSkillType: (skillType: string) => void
  updateCustomGeneralSkillTypes: (values: Array<string | number>) => void
  updateCustomSkillMove: (moveId: string) => void
  updateCustomSkillRow: (rowId: string) => void
  addCustomBuff: () => void
  removeCustomBuff: (id: string) => void
}
