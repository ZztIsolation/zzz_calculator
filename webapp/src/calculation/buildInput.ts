import type {
  BuildConfig, CalculationInput, Catalog, CatalogAgent, CatalogMeta, CombatBuff, EquippedDisc, RuntimeInputs,
} from "@/types/calculation"
import { effectiveTargetConfig } from "@/calculation/targetConfig"
import {
  activeBuffIds as resolveActiveBuffIds,
  addedBuffRuntimeInputs,
  resolveTeammates,
  wEngineForTeamBuffId,
  customManualCalculationEntries,
  wEngineTeamModificationLevelsFromAddedBuffs,
} from "@/calculation/buffSelection"
import {
  calculationAgentFor,
  normalizeDamageConfig,
  defaultDamageConfig,
  hasAdminDefaultCalculation,
} from "@/calculation/damageConfig"
import { expandCalculationConfigSkillGroups } from "@core/calculationSkillGroups.js"
import { normalizeWEngineKeyedRecord } from "@core/wEngineBuffKeys.js"
import {
  currentAgentBuffCandidates,
  wEngineTeamBuff,
  teammateDriveDiscSetIdsFromBuffIds,
} from "@/calculation/combatBuffCandidates"
import { resolveSharedMechanismRuntimeInputs } from "@/calculation/sharedMechanismRuntime"
import {
  defaultRuntimeForBuff,
  nameOf,
  mergeBuffRuntimeInputs,
  normalizeRuntimeForBuff,
  synchronizeAgentSharedStackRuntimeInputs,
} from "@core/shared-combat.js"

function resolveRuntimeInputs(
  config: BuildConfig,
  meta: CatalogMeta,
  activeBuffIds: string[],
  teammates: CombatBuff[],
  overrides: RuntimeInputs,
): RuntimeInputs {
  const runtimeDefaults = Object.fromEntries([
    ...(meta?.combatBuffs ?? []),
    ...config.addedBuffs,
  ].map((buff: any) => [buff.id, defaultRuntimeForBuff(buff)]))
  const addedRuntimeById = addedBuffRuntimeInputs(config.addedBuffs)
  const expandedMechanismBuffs = [
    ...teammates,
    ...currentAgentBuffCandidates(
      meta,
      config.agentId,
      config.cinemaLevel,
      String(config.coreSkillLevel),
      config.potentialLevel,
      config.skillLevels,
    ),
  ]
  const rawUserRuntimeInputs: RuntimeInputs = {}
  const rawRuntimeKeys = new Set([
    ...Object.keys(addedRuntimeById),
    ...Object.keys(config.runtimeInputs ?? {}),
    ...Object.keys(overrides ?? {}),
  ])
  for (const id of rawRuntimeKeys) {
    rawUserRuntimeInputs[id] = mergeBuffRuntimeInputs(
      addedRuntimeById[id],
      config.runtimeInputs?.[id],
      overrides?.[id],
    )
  }
  const migratedUserRuntimeInputs = resolveSharedMechanismRuntimeInputs(
    normalizeWEngineKeyedRecord(meta, rawUserRuntimeInputs),
    expandedMechanismBuffs,
    {
      buffPickerState: config.buffPickerState,
      activeBuffIds,
    },
  ).runtimeInputs
  const normalizedRuntimeInputs: RuntimeInputs = {
    ...runtimeDefaults,
    ...migratedUserRuntimeInputs,
  }
  for (const buff of [...(meta?.combatBuffs ?? []), ...expandedMechanismBuffs, ...config.addedBuffs]) {
    if (buff?.id) {
      const runtime = migratedUserRuntimeInputs[buff.id] ?? {}
      // 队友音擎存档只保存引用。旧版整体覆盖率须按真实效果拆分，不能按空引用清掉。
      const definition = buff.sourceKind === "wEngineTeam" && runtime.coverage != null
        ? wEngineTeamBuff(wEngineForTeamBuffId(meta, buff.id)) ?? buff
        : buff
      normalizedRuntimeInputs[buff.id] = normalizeRuntimeForBuff(definition, runtime)
    }
  }
  return normalizedRuntimeInputs
}

function expandedDamageConfig(config: BuildConfig, damageAgent: CatalogAgent | null) {
  const untouchedFallbackDamage = config.damageConfig?.mode === "single"
    && damageAgent?.id !== "velina"
    && config.damageConfig?.selectedEventId === "direct-1"
    && config.damageConfig?.events?.length === 1
    && config.damageConfig?.events?.[0]?.id === "direct-1"
    && hasAdminDefaultCalculation(damageAgent, config.cinemaLevel, config.potentialLevel)
  const sourceDamageConfig = untouchedFallbackDamage
    ? defaultDamageConfig(damageAgent, config.cinemaLevel, config.potentialLevel)
    : config.damageConfig
  const damage = normalizeDamageConfig({
    ...sourceDamageConfig,
    agentLevel: config.agentLevel,
    skillLevelsByCategory: {
      ...(sourceDamageConfig.skillLevelsByCategory ?? {}),
      ...config.skillLevels,
    },
  }, damageAgent, config.cinemaLevel, config.potentialLevel)
  return expandCalculationConfigSkillGroups(damage, damageAgent, {
    strict: true,
    potentialLevel: config.potentialLevel,
  })
}

// 工作台、方案比较、词条分析和优化都用同一份配装规则。只读已确认配置。
export function buildCalculationInput(
  config: BuildConfig,
  catalog: Catalog,
  meta: CatalogMeta,
  driveDiscs: EquippedDisc[],
  overrides: RuntimeInputs = {},
): CalculationInput {
  const agent = meta?.agents?.find(item => item.id === config.agentId)
  const damageAgent = calculationAgentFor(agent, catalog, config.agentId)
  const wEngine = meta?.wEngines?.find(item => item.id === config.wEngineId)
  const activeBuffIds = resolveActiveBuffIds(config, meta, catalog, driveDiscs)
  const { candidates, teammateCinemaLevels, teammateIds } = resolveTeammates(config, meta, activeBuffIds)
  const runtimeInputs = resolveRuntimeInputs(config, meta, activeBuffIds, candidates, overrides)
  const expandedDamage = expandedDamageConfig(config, damageAgent)
  const synchronizedRuntimeInputs = synchronizeAgentSharedStackRuntimeInputs(
    damageAgent ?? agent,
    runtimeInputs,
    activeBuffIds,
  )
  const customManual = customManualCalculationEntries(config.addedBuffs, synchronizedRuntimeInputs, meta)
  return {
    agentId: config.agentId,
    agentLevel: config.agentLevel,
    coreSkillLevel: config.coreSkillLevel,
    cinemaLevel: config.cinemaLevel,
    potentialLevel: config.potentialLevel,
    wEngineId: config.wEngineId,
    wEngineLevel: config.wEngineLevel,
    wEngineModificationLevel: config.wEngineModificationLevel,
    driveDiscs,
    combatBuffs: {
      activeBuffIds,
      ...(teammateCinemaLevels && { teammateCinemaLevels }),
      ...(teammateIds && { teammateIds }),
      teammateDriveDiscSetIds: teammateDriveDiscSetIdsFromBuffIds(activeBuffIds),
      manualStats: customManual.manualStats,
      manualEffects: customManual.manualEffects,
      runtimeInputs: synchronizedRuntimeInputs,
      wEngineTeamModificationLevels: wEngineTeamModificationLevelsFromAddedBuffs(config.addedBuffs, meta),
    },
    damage: {
      ...expandedDamage,
      target: effectiveTargetConfig(config, meta),
    },
    label: `${nameOf(agent)} / ${nameOf(wEngine)}`,
  }
}
