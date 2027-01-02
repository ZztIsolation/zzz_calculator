import type { BuildConfig, Catalog, CatalogMeta, EquippedDisc } from "@/types/calculation"
import { activeDriveDisc4pcBuffIds } from "./driveDiscBuffs"
import { clone } from "@/calculation/configValues"
import {
  teammateBuffCandidates, wEngineIdFromTeamBuffId, wEngineSelfBuff, wEngineTeamBuff,
} from "@/calculation/combatBuffCandidates"
import { activeTeammateCinemaLevels, selectedTeammateIds } from "@/calculation/teammateSelection"
import {
  buildCustomBuffManualEntries,
  clampWEngineModificationLevel,
  normalizeCustomBuffEffect,
  normalizeCustomBuffStat,
} from "@core/shared-combat.js"

export function wEngineForTeamBuffId(meta: any, id: string) {
  const wEngineId = wEngineIdFromTeamBuffId(id)
  return wEngineId
    ? (meta?.wEngines ?? []).find((item: any) => item?.id === wEngineId
      || (item?.legacyIds ?? []).includes(wEngineId)) ?? null
    : null
}

export function defaultBuffIdsFor(agent: any, cinemaLevel: number, wEngine: any) {
  const ids: string[] = []
  if (agent?.combatBuffs?.corePassive?.scope === "inCombat" && agent.combatBuffs.corePassive.defaultChecked !== false) {
    ids.push(`agent:${agent.id}.corePassive`)
  }
  if (agent?.combatBuffs?.additionalAbility?.scope === "inCombat" && agent.combatBuffs.additionalAbility.defaultChecked !== false) {
    ids.push(`agent:${agent.id}.additionalAbility`)
  }
  for (const buff of Array.isArray(agent?.combatBuffs?.skillBuffs) ? agent.combatBuffs.skillBuffs : []) {
    if (buff?.id && buff?.scope === "inCombat" && buff?.defaultChecked === true) {
      ids.push(`agent:${agent.id}.skill.${buff.id}`)
    }
  }
  for (const buff of agent?.combatBuffs?.cinemaBuffs ?? []) {
    if (buff?.scope === "inCombat" && Number(cinemaLevel) >= Number(buff?.cinemaLevel ?? 99)) {
      ids.push(`agent:${agent.id}.cinema.${buff.cinemaLevel}`)
    }
  }
  if (wEngineSelfBuff(wEngine)?.scope === "inCombat") {
    ids.push(`wEngine:${wEngine.id}.self`)
  }
  if (wEngineTeamBuff(wEngine)?.scope === "inCombat") {
    ids.push(`wEngine:${wEngine.id}.team`)
  }
  return ids
}

export function customManualCalculationEntries(addedBuffs: any[] = [], runtimeInputs: Record<string, any> = {}, meta: any = null) {
  return buildCustomBuffManualEntries(addedBuffs, runtimeInputs, {
    normalizeStat: (stat: any) => normalizeCustomBuffStat(stat, meta),
    normalizeEffect: normalizeCustomBuffEffect,
  })
}

export function addedBuffRuntimeInputs(addedBuffs: any[] = []) {
  const entries: Array<[string, any]> = []
  for (const item of Array.isArray(addedBuffs) ? addedBuffs : []) {
    if (item?.runtime && typeof item.runtime === "object" && !Array.isArray(item.runtime)) {
      if (item.sourceKind === "teammateDriveDisc4pc" && item.setId) {
        entries.push([`teammateDriveDisc4pc:${item.setId}`, clone(item.runtime)])
      } else if (item.id) {
        entries.push([String(item.id), clone(item.runtime)])
      }
    }
  }
  return Object.fromEntries(entries)
}

function activeWEngineTeamReferences(addedBuffs: any[] = [], meta: any = null) {
  return (Array.isArray(addedBuffs) ? addedBuffs : []).filter(item => {
    if (item?.sourceKind !== "wEngineTeam" || !item?.id) {
      return false
    }
    return Boolean(wEngineForTeamBuffId(meta, String(item.id)))
  })
}

export function wEngineTeamModificationLevelsFromAddedBuffs(addedBuffs: any[] = [], meta: any = null) {
  return Object.fromEntries(
    (Array.isArray(addedBuffs) ? addedBuffs : [])
      .filter(item => item?.sourceKind === "wEngineTeam" && item?.id)
      .map(item => {
        const wEngine = wEngineForTeamBuffId(meta, String(item.id))
        return [
          String(item.id),
          clampWEngineModificationLevel(item.wEngineModificationLevel, wEngine ?? {}),
        ]
      }),
  )
}

export function defaultBuffIds(config: BuildConfig, meta: CatalogMeta | null) {
  const agent = meta?.agents?.find(item => item.id === config.agentId)
  const wEngine = meta?.wEngines?.find(item => item.id === config.wEngineId)
  return defaultBuffIdsFor(agent, config.cinemaLevel, wEngine)
}

export function activeBuffIds(config: BuildConfig, meta: CatalogMeta | null, catalog: Catalog | null = null, driveDiscs: EquippedDisc[] = []) {
  const unchecked = new Set(config.manuallyUncheckedDefaultBuffIds)
  const defaults = defaultBuffIds(config, meta).filter(id => !unchecked.has(id))
  const legacyWEngineTeamIds = activeWEngineTeamReferences(config.addedBuffs, meta).map(item => String(item.id))
  const driveDiscBuffIds = catalog ? activeDriveDisc4pcBuffIds(catalog, driveDiscs) : []
  return [...new Set([...defaults, ...config.selectedBuffIds, ...legacyWEngineTeamIds, ...driveDiscBuffIds])]
}

// 技能等级、场地人数和手动参数必须依据同一批队友候选。
export function resolveTeammates(config: BuildConfig, meta: CatalogMeta | null, activeIds: string[]) {
  const candidates = teammateBuffCandidates(meta)
  const needsTeam = meta?.fieldCombatBuffs?.some(buff =>
    activeIds.includes(buff.id) && buff.effects?.some(rule => rule.requirement?.team))
  return {
    candidates,
    teammateCinemaLevels: activeTeammateCinemaLevels(candidates, activeIds, config.buffPickerState),
    teammateIds: needsTeam ? selectedTeammateIds(candidates, activeIds, config.buffPickerState) : undefined,
  }
}
