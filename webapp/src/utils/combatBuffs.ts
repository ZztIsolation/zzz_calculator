import {
  clampWEngineModificationLevel,
  effectRules,
  localizedText,
  materializeWEngineForModificationLevel,
  nameOf,
} from "@core/shared-combat.js"
import {
  currentAgentBuffCandidates as agentCandidates,
  dedupeById,
  equippedWEngineBuffs,
  inCombatEffect,
  teammateBuffCandidates,
  wEngineEffectData,
  wEngineTeamBuff,
  withCatalogSelfBuffs,
} from "@/calculation/combatBuffCandidates"
import { buffDisplayName } from "@/utils/format"

export { teammateBuffCandidates, teammateDriveDiscSetIdsFromBuffIds, wEngineIdFromTeamBuffId } from "@/calculation/combatBuffCandidates"

export type BuffCategory = "self" | "selfWEngine" | "teammate" | "teammateWEngine" | "teammateDriveDisc" | "field" | "boss" | "custom"

export const BUFF_CATEGORY_TABS: Array<{ name: BuffCategory, label: string }> = [
  { name: "self", label: "自身 Buff" },
  { name: "selfWEngine", label: "自身音擎 Buff" },
  { name: "teammate", label: "队友 Buff" },
  { name: "teammateWEngine", label: "队友音擎 Buff" },
  { name: "teammateDriveDisc", label: "队友驱动盘 Buff" },
  { name: "field", label: "场地 Buff" },
  { name: "boss", label: "Boss Buff" },
  { name: "custom", label: "自定义 Buff" },
]

type CombatBuffContext = {
  meta?: any
  catalogBuffs?: readonly any[]
  driveDiscSets?: readonly any[]
  agentId?: string
  coreSkillLevel?: string
  cinemaLevel?: number
  potentialLevel?: number
  wEngineId?: string
  wEngineModificationLevel?: number
  addedBuffs?: any[]
  skillLevels?: Record<string, number>
}

function combatBuffsFromContext(context: CombatBuffContext): readonly any[] {
  return context.catalogBuffs ?? context.meta?.displayCombatBuffs ?? context.meta?.combatBuffs ?? []
}

function agentBuffSourceLabel(key: string, buff: any = {}) {
  if (buff.source || buff.sourceLabel) {
    return buff.source ?? buff.sourceLabel
  }
  const labels: Record<string, string> = {
    corePassive: "核心被动",
    additionalAbility: "额外能力",
  }
  return { zhCN: labels[key] ?? key }
}

function cinemaBuffName(buff: any = {}) {
  const level = Number(buff.cinemaLevel)
  const prefix = Number.isInteger(level) ? `影画${level}` : "影画"
  return {
    zhCN: [prefix, localizedText(buff.cinemaName)].filter(Boolean).join("｜"),
  }
}

function skillCatalogs(meta: any): any[] {
  if (Array.isArray(meta?.displayAgentSkills)) {
    return meta.displayAgentSkills
  }
  if (Array.isArray(meta?.agentSkills)) {
    return meta.agentSkills
  }
  return meta?.agentSkills?.agentSkills ?? []
}

function skillBuffSourceLabel(meta: any, buff: any = {}) {
  const ref = buff.sourceSkillRef ?? {}
  const skill = skillCatalogs(meta).find((item: any) =>
    item?.id === ref.agentSkillId || item?.agentId === ref.agentSkillId)
  const category = (skill?.categories ?? []).find((item: any) => item?.id === ref.categoryId)
  const move = (category?.moves ?? []).find((item: any) => item?.id === ref.moveId)
  const sourceName = localizedText(move?.name)
    || localizedText(category?.name)
    || localizedText(buff.source)
    || localizedText(buff.sourceLabel)
    || "技能"
  const buffName = localizedText(buff.name)
  return { zhCN: [sourceName, buffName].filter(Boolean).join("｜") }
}

export function currentAgentBuffCandidates(...args: Parameters<typeof agentCandidates>): any[] {
  const [meta] = args
  return agentCandidates(...args).map(({ sourceKey, ...buff }) => {
    const source = buff.sourceKind === "skill" ? skillBuffSourceLabel(meta, buff)
      : buff.sourceKind === "cinema" ? cinemaBuffName(buff)
      : agentBuffSourceLabel(sourceKey, buff)
    return {
      ...buff,
      agentName: buff.ownerName,
      agentImages: buff.ownerImages,
      source,
      sourceLabel: source,
      name: buff.name ?? source,
      description: buff.description ?? null,
      conditionLabel: buff.conditionLabel ?? buff.condition ?? null,
    }
  })
}

function wEngineTeamBuffReference(addedBuffs: any[] = [], id = "") {
  return addedBuffs.find(item => item?.sourceKind === "wEngineTeam" && item?.id === id) ?? null
}

function wEngineModificationRange(wEngine: any = {}) {
  const modification = wEngine?.modification ?? {}
  const min = Number.isInteger(Number(modification.minLevel)) ? Number(modification.minLevel) : 1
  const max = Number.isInteger(Number(modification.maxLevel)) ? Number(modification.maxLevel) : 5
  return { min, max: Math.max(min, max) }
}

export function currentWEngineBuffCandidates(meta: any, wEngineId = "", modificationLevel = 1): any[] {
  return equippedWEngineBuffs(meta, wEngineId, modificationLevel).map(({ id, team, wEngine, buff }) => {
    const effect = wEngineEffectData(wEngine)
    const kind = team ? "wEngineTeam" : "wEngine"
    return {
      ...buff,
      id,
      sourceType: kind,
      sourceCategory: "wEngine",
      sourceKind: kind,
      ownerName: wEngine.name,
      ownerImages: wEngine.images ?? null,
      name: { zhCN: `${nameOf(effect) || nameOf(wEngine)}（${team ? "团队" : "限佩戴者"}）` },
      description: effect?.description ?? buff.description ?? null,
      conditionLabel: localizedText(effect?.requirement?.label) || buff.condition,
    }
  })
}

export function teamWEngineBuffCandidates(meta: any, currentWEngineId = "", addedBuffs: any[] = []): any[] {
  return (meta?.displayWEngines ?? meta?.wEngines ?? [])
    .filter((wEngine: any) => wEngine?.id && wEngine.id !== currentWEngineId)
    .map((rawWEngine: any) => {
      const id = `wEngine:${rawWEngine.id}.team`
      const reference = wEngineTeamBuffReference(addedBuffs, id)
      const modificationLevel = clampWEngineModificationLevel(reference?.wEngineModificationLevel, rawWEngine)
      const wEngine = materializeWEngineForModificationLevel(rawWEngine, modificationLevel)
      const effect = wEngineEffectData(wEngine)
      const buff = wEngineTeamBuff(wEngine)
      if (!inCombatEffect(buff)) {
        return null
      }
      const modificationRange = wEngineModificationRange(rawWEngine)
      return {
        ...buff,
        id,
        sourceType: "wEngineTeam",
        sourceCategory: "wEngine",
        sourceKind: "wEngineTeam",
        isTeammateWEngine: true,
        // 供 Buff 弹窗按音擎特性（强攻、支援…）筛选
        ownerSpecialty: rawWEngine.specialty ?? null,
        wEngineModificationLevel: wEngine.selectedModificationLevel ?? modificationLevel,
        wEngineModificationMin: modificationRange.min,
        wEngineModificationMax: modificationRange.max,
        ownerName: wEngine.name,
        ownerImages: wEngine.images ?? null,
        name: { zhCN: `${nameOf(wEngine)}（队友携带）` },
        description: effect?.description ?? buff.description ?? buff.conditionLabel,
        conditionLabel: buff.condition ?? effect?.requirement?.label,
      }
    })
    .filter(Boolean)
}

function driveDiscFourPieceTeamBuff(set: any) {
  const buff = set?.fourPiece?.teamBuff ?? null
  return effectRules(buff).length ? { ...buff, scope: "inCombat" } : null
}

export function teammateDriveDiscBuffCandidates(driveDiscSets: readonly any[] = []): any[] {
  return driveDiscSets
    .filter(set => set?.fourPiece)
    .map(set => {
      const teamBuff = driveDiscFourPieceTeamBuff(set)
      if (!teamBuff) {
        return null
      }
      return {
        ...teamBuff,
        id: `teammateDriveDisc4pc:${set.id}`,
        sourceType: "driveDisc4pcTeam",
        sourceCategory: "driveDisc",
        sourceKind: "teammateDriveDisc4pc",
        setId: set.id,
        ownerName: { zhCN: "队友", en: "Teammate" },
        ownerImages: set.images ?? null,
        images: set.images ?? null,
        name: set.name,
        description: set.fourPiece?.effectText ?? teamBuff.condition,
        conditionLabel: teamBuff.condition,
      }
    })
    .filter(Boolean)
}

export function fieldBuffCandidates(context: CombatBuffContext): any[] {
  return dedupeById(combatBuffsFromContext(context)
    .filter((buff: any) => buff?.sourceType === "field" && buff?.hidden !== true))
}

export function bossBuffCandidates(context: CombatBuffContext): any[] {
  const byId = new Map<string, any>()
  for (const buff of combatBuffsFromContext(context).filter((item: any) => item?.sourceType === "boss" && item?.hidden !== true)) {
    if (buff?.id) byId.set(String(buff.id), buff)
  }
  for (const buff of (context.meta?.bossCombatBuffs ?? []).filter((item: any) => item?.hidden !== true)) {
    if (!buff?.id) continue
    const id = String(buff.id)
    byId.set(id, { ...(byId.get(id) ?? {}), ...buff })
  }
  return dedupeById([...byId.values()])
}

export function buildCombatBuffGroups(context: CombatBuffContext): Record<BuffCategory, any[]> {
  const catalogBuffs = combatBuffsFromContext(context)
  return {
    self: withCatalogSelfBuffs(
      currentAgentBuffCandidates(
        context.meta,
        context.agentId,
        context.cinemaLevel,
        context.coreSkillLevel,
        context.potentialLevel,
        context.skillLevels,
      ),
      catalogBuffs,
    ),
    selfWEngine: currentWEngineBuffCandidates(context.meta, context.wEngineId, context.wEngineModificationLevel),
    teammate: teammateBuffCandidates(context.meta),
    teammateWEngine: teamWEngineBuffCandidates(context.meta, context.wEngineId, context.addedBuffs),
    teammateDriveDisc: teammateDriveDiscBuffCandidates(context.driveDiscSets),
    field: fieldBuffCandidates(context),
    boss: bossBuffCandidates(context),
    custom: (context.addedBuffs ?? []).filter((buff: any) => buff?.sourceKind === "custom"),
  }
}

export function allDisplayCombatBuffCandidates(context: CombatBuffContext): any[] {
  const groups = buildCombatBuffGroups(context)
  return dedupeById([
    ...Object.values(groups).flat(),
    ...combatBuffsFromContext(context).filter((buff: any) => !buff?.hidden),
    ...(context.addedBuffs ?? []).filter((buff: any) => buff?.sourceKind === "custom"),
  ])
}

export function buffLabelForId(id: string, context: CombatBuffContext): string {
  const buff = allDisplayCombatBuffCandidates(context).find(item => item?.id === id)
  if (buff) {
    const label = buffDisplayName(buff)
    return buff?.isTeammateWEngine && Number.isInteger(Number(buff.wEngineModificationLevel))
      ? `${label} · 精 ${Number(buff.wEngineModificationLevel)}`
      : label
  }
  const driveDiscMatch = String(id ?? "").match(/^driveDisc4pc:([^.:]+)(?:\.(self|team))?$/)
  if (driveDiscMatch) {
    const set = (context.driveDiscSets ?? context.meta?.driveDiscSets ?? []).find((item: any) => item?.id === driveDiscMatch[1])
    const partLabel = driveDiscMatch[2] === "team" ? "团队" : "自身"
    return `${nameOf(set) || driveDiscMatch[1]} 4 件套（${partLabel}）`
  }
  return id
}
