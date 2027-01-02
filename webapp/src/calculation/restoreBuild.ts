import type { CatalogAgent } from "@/types/calculation"
import { restoreBuffConfig } from "./buffConfig"
import { numeric } from "@/calculation/configValues"
import {
  ensureSingleSkillEventsUnlocked,
  normalizeDamageConfig,
  defaultSkillLevels,
  authoredSkillLevels,
} from "@/calculation/damageConfig"
import { DISC_MODES, type BuildSnapshot, type CatalogMeta, type DiscMode } from "@/types/calculation"
import { DEFAULT_DAMAGE_TARGET_PRESET_ID, DEFAULT_TARGET_DEFENSE } from "@core/damageTargetPresets.js"
import { normalizeTargetConfig } from "@/calculation/targetConfig"
import { DAMAGE_ELEMENTS as ELEMENTS } from "@core/combatDefinitions.js"
import { normalizePotentialLevel } from "@core/potentialVision.js"
import { normalizeAnomalySourceSnapshot } from "@core/anomalyRelease.js"
import { clampWEngineModificationLevel, coreSkillDefaultLevel, defaultWEngineIdForAgent } from "@core/shared-combat.js"

function stringRecord(value: any): Record<string, string> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {}
  }
  return Object.fromEntries(
    Object.entries(value)
      .map(([key, raw]) => [String(key), String(raw ?? "")])
      .filter(([key, raw]) => key && raw),
  )
}

export function normalizeDiscMode(value: unknown): DiscMode {
  return DISC_MODES.includes(value as DiscMode) ? value as DiscMode : "manual"
}

export function displayWEngines(meta: any = null) {
  return meta?.displayWEngines ?? meta?.wEngines ?? []
}

// 先完整还原一个角色的选择，再一次性交给配装状态。旧字段只在这个入口读取。
export function restoreBuild(agent: CatalogAgent, meta: CatalogMeta, config: any = {}): Omit<BuildSnapshot, "ownerId"> {
  const availableWEngines = displayWEngines(meta)
  const wEngineId = defaultWEngineIdForAgent(availableWEngines, agent.id, config.wEngineId)
  const wEngine = availableWEngines.find((item: any) => item.id === wEngineId)
  const rawDamageConfig = config.damage ?? config.damageConfig
  const cinemaLevel = numeric(config.cinemaLevel, 0)
  const potentialLevel = normalizePotentialLevel(
    agent,
    config.potentialLevel,
    agent?.potentialVision?.defaultLevel ?? 0,
  )
  const authoredLevels = authoredSkillLevels(agent, cinemaLevel, potentialLevel)
  const explicitLevels = config.skillLevels
    ?? config.skillLevelsByCategory
    ?? config.damage?.skillLevelsByCategory
    ?? {}
  const legacyDefaultLevels = rawDamageConfig?.mode === "adminDefault"
    && Object.keys(authoredLevels).length > 0
    && Object.keys(explicitLevels).length > 0
    && Object.values(explicitLevels).every(value => Number(value) === 12)
  const skillLevels = {
    ...defaultSkillLevels(),
    ...authoredLevels,
    ...(legacyDefaultLevels ? {} : explicitLevels),
  }
  const rawTargetConfig = config.targetConfig ?? rawDamageConfig?.target ?? rawDamageConfig?.targetConfig ?? {}
  const legacyBossEncounterId = String(rawTargetConfig?.bossEncounterId ?? "")
  const damageConfig = ensureSingleSkillEventsUnlocked(
    normalizeDamageConfig({
      ...(rawDamageConfig ?? {}),
      target: rawDamageConfig?.target ?? rawTargetConfig,
      ...(legacyDefaultLevels ? { skillLevelsByCategory: authoredLevels } : {}),
    }, agent, cinemaLevel, potentialLevel),
    agent,
    meta,
    cinemaLevel,
    skillLevels,
  )
  const targetConfig = normalizeTargetConfig(legacyBossEncounterId ? {
    ...rawTargetConfig,
    presetId: DEFAULT_DAMAGE_TARGET_PRESET_ID,
    defense: DEFAULT_TARGET_DEFENSE,
    resistanceByElement: Object.fromEntries(ELEMENTS.map(element => [element, 0])),
  } : rawTargetConfig)
  return {
    agentId: agent.id,
    agentLevel: numeric(config.agentLevel, 60),
    coreSkillLevel: config.coreSkillLevel ?? coreSkillDefaultLevel(agent),
    cinemaLevel,
    potentialLevel,
    skillLevels,
    wEngineId,
    wEngineLevel: numeric(config.wEngineLevel, 60),
    wEngineModificationLevel: clampWEngineModificationLevel(config.wEngineModificationLevel ?? 1, wEngine),
    ...restoreBuffConfig(agent, meta, config, legacyBossEncounterId),
    damageConfig,
    targetConfig,
    discMode: normalizeDiscMode(config.discMode ?? config.driveDiscMode ?? config.mode),
    manualDriveDiscIdsBySlot: stringRecord(
      config.manualDriveDiscIdsBySlot ?? config.manualDriveDiscsBySlot ?? config.driveDiscIdsBySlot,
    ),
    selectedLoadoutId: String(config.selectedLoadoutId ?? config.loadoutId ?? ""),
    selectedOptimizedRank: numeric(config.selectedOptimizedRank, 0),
    lastAnomalySourceSnapshot: normalizeAnomalySourceSnapshot(config.lastAnomalySourceSnapshot),
  }
}
