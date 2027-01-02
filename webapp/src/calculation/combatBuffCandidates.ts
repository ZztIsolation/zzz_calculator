import { materializeWEngineForModificationLevel } from "@core/shared-combat.js"
import { materializeCorePassiveScalingEffect } from "@core/corePassiveScaling.js"
import { materializePotentialVisionEffect } from "@core/potentialVision.js"
import type { CombatBuff } from "@/types/calculation"
import {
  materializeSelfMechanismSkillBuff,
  projectAgentSelfMechanismBuffs,
  projectTeammateGroupMechanismBuffs,
} from "@core/sharedMechanism.js"

export function dedupeById<T extends { id?: string }>(items: T[]): T[] {
  const seen = new Set<string>()
  return items.filter(item => {
    const id = String(item?.id ?? "")
    if (!id || seen.has(id)) {
      return false
    }
    seen.add(id)
    return true
  })
}

export function inCombatEffect(effect: any): boolean {
  return Boolean(effect) && (!effect.scope || effect.scope === "inCombat")
}

export function currentAgentBuffCandidates(
  meta: any,
  agentId = "",
  cinemaLevel = 0,
  coreSkillLevel?: string,
  potentialLevel = 0,
  skillLevels?: Record<string, number>,
): Array<CombatBuff & { sourceKey: string }> {
  const foundAgent = (meta?.agents ?? []).find((item: any) => item.id === agentId)
  if (!foundAgent) {
    return []
  }
  const agent = projectAgentSelfMechanismBuffs(foundAgent)
  const combatBuffs = agent.combatBuffs ?? {}

  // 计算与编辑器共用同一套等级、潜能和技能生效条件。名称和显示来源由界面补全。
  function candidate(raw: any, kind: "self" | "skill" | "cinema", key: string) {
    const scaled = key === "additionalAbility"
      ? raw
      : materializeCorePassiveScalingEffect(raw, agent, coreSkillLevel)
    const potential = materializePotentialVisionEffect(scaled, agent, potentialLevel)
    const buff = materializeSelfMechanismSkillBuff(potential, skillLevels)
    return {
      ...buff,
      id: `agent:${agent.id}.${key}`,
      sourceType: "self",
      sourceCategory: "agent",
      sourceKind: kind,
      sourceKey: key,
      ownerId: agent.id,
      ownerName: agent.name,
      ownerImages: agent.images ?? null,
    }
  }

  const result = []
  for (const key of ["corePassive", "additionalAbility"]) {
    if (inCombatEffect(combatBuffs[key])) result.push(candidate(combatBuffs[key], "self", key))
  }
  for (const buff of combatBuffs.skillBuffs ?? []) {
    if (inCombatEffect(buff)) result.push(candidate(buff, "skill", `skill.${buff.id}`))
  }
  for (const buff of combatBuffs.cinemaBuffs ?? []) {
    const level = Number(buff?.cinemaLevel)
    if (inCombatEffect(buff) && Number.isInteger(level) && level >= 1 && level <= Number(cinemaLevel ?? 0)) {
      result.push(candidate(buff, "cinema", `cinema.${buff.cinemaLevel}`))
    }
  }
  return result
}

export function withCatalogSelfBuffs(agentBuffs: CombatBuff[], catalogBuffs: readonly CombatBuff[]): CombatBuff[] {
  return dedupeById([...agentBuffs, ...catalogBuffs.filter(buff => buff?.sourceType === "self")])
}

export function wEngineEffectData(wEngine: any) {
  if (wEngine?.effect) {
    return wEngine.effect
  }
  if (wEngine?.passive) {
    return {
      name: wEngine.passive.name,
      description: null,
      requirement: wEngine.specialty ? { specialty: wEngine.specialty } : null,
      buff: wEngine.passive,
    }
  }
  return null
}

export function wEngineSelfBuff(wEngine: any) {
  const effect = wEngineEffectData(wEngine)
  return effect?.selfBuff ?? wEngine?.selfBuff ?? effect?.buff ?? wEngine?.passive ?? null
}

export function wEngineTeamBuff(wEngine: any) {
  const effect = wEngineEffectData(wEngine)
  return effect?.teamBuff ?? wEngine?.teamBuff ?? null
}

export function wEngineIdFromTeamBuffId(id = ""): string {
  return String(id ?? "").match(/^wEngine:(.+)\.team$/)?.[1] ?? ""
}

export function equippedWEngineBuffs(meta: any, wEngineId = "", modificationLevel = 1) {
  const raw = (meta?.wEngines ?? []).find((item: any) => item.id === wEngineId)
  if (!raw) return []
  const wEngine = materializeWEngineForModificationLevel(raw, modificationLevel)
  return [
    { id: `wEngine:${wEngine.id}.self`, team: false, wEngine, buff: wEngineSelfBuff(wEngine) },
    { id: `wEngine:${wEngine.id}.team`, team: true, wEngine, buff: wEngineTeamBuff(wEngine) },
  ].filter(item => inCombatEffect(item.buff))
}

export function teammateBuffCandidates(meta: any): any[] {
  const groupedIds = new Set<string>()
  const groups = (meta?.displayTeammateCombatBuffGroups ?? meta?.teammateCombatBuffGroups ?? [])
    .map((group: any) => {
      try {
        return projectTeammateGroupMechanismBuffs(group, meta?.agents ?? [])
      } catch {
        // Partial synthetic meta in callers may omit a linked mechanism's owner agent.
        return group
      }
    })
    .flatMap((group: any) => (group.buffs ?? []).map((buff: any) => {
      groupedIds.add(buff.id)
      return {
        ...buff,
        id: buff.id,
        sourceType: "teammate",
        sourceCategory: "agent",
        sourceKind: "teammate",
        ownerId: group.id,
        ownerName: group.name,
        ownerImages: group.images ?? buff.teammateImages ?? null,
        teammateAttribute: group.attribute ?? null,
        teammateSpecialty: group.specialty ?? null,
        teammateImages: group.images ?? buff.teammateImages ?? null,
        runtimeParameters: buff.runtimeParameters ?? [],
        sourceLabel: buff.sourceLabel ?? buff.source,
        source: buff.source,
      }
    }))
  const fallback = (meta?.displayCombatBuffs ?? meta?.combatBuffs ?? [])
    .filter((buff: any) => buff?.sourceType === "teammate" && !groupedIds.has(buff.id))
  return dedupeById([...groups, ...fallback])
}

export function teammateDriveDiscSetIdsFromBuffIds(ids: string[]): string[] {
  return ids
    .map(id => {
      const parts = String(id ?? "").split(":")
      if (parts[0] !== "teammateDriveDisc4pc") {
        return ""
      }
      return parts.length >= 3 ? parts[2] : parts[1]
    })
    .filter(Boolean)
}
