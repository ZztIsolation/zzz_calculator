import { DAMAGE_ELEMENTS as ELEMENTS } from "@core/combatDefinitions.js"
import {
  DAMAGE_TARGET_PRESETS, DEFAULT_DAMAGE_TARGET_PRESET_ID, DEFAULT_TARGET_DEFENSE,
  DEFAULT_DAMAGE_LEVEL_COEFFICIENT, DEFAULT_DAMAGE_STUN_MULTIPLIER_PERCENT,
} from "@core/damageTargetPresets.js"
import type { BuildConfig, CatalogMeta, TargetConfig } from "@/types/calculation"
import { clone, numeric } from "./configValues"

const TARGET_PRESET_DEFENSES: Record<string, number> = Object.fromEntries(
  DAMAGE_TARGET_PRESETS.map(preset => [preset.id, preset.defense]),
)

function roundTargetDefense(value: unknown, fallback = DEFAULT_TARGET_DEFENSE): number {
  const num = Math.max(0, numeric(value, fallback))
  return Math.round(num * 10) / 10
}

function presetForDefense(value: number) {
  return DAMAGE_TARGET_PRESETS.find(preset => Math.abs(preset.defense - value) < 1e-9)?.id
}

export function defaultTargetConfig() {
  return {
    presetId: DEFAULT_DAMAGE_TARGET_PRESET_ID,
    defense: DEFAULT_TARGET_DEFENSE,
    levelCoefficient: DEFAULT_DAMAGE_LEVEL_COEFFICIENT,
    stunMultiplierPercent: DEFAULT_DAMAGE_STUN_MULTIPLIER_PERCENT,
    resistanceByElement: Object.fromEntries(ELEMENTS.map(element => [element, 0])),
  }
}

export function resolveBossTargetConfig(bossBuff: any, baseTargetConfig: any = {}) {
  const base = normalizeTargetConfig(baseTargetConfig)
  const bossTarget = bossBuff?.target ?? {}
  const defense = roundTargetDefense(bossTarget.defense, base.defense)
  const weakness = Array.isArray(bossTarget.weaknessElements) ? bossTarget.weaknessElements : []
  const resistance = Array.isArray(bossTarget.resistanceElements) ? bossTarget.resistanceElements : []
  const overrides = bossTarget.resistanceOverrides && typeof bossTarget.resistanceOverrides === "object"
    ? bossTarget.resistanceOverrides
    : {}
  const resistanceByElement: Record<string, number> = {}
  for (const element of ELEMENTS) {
    const raw = overrides[element]
    const hasOverride = raw !== undefined && raw !== null && (typeof raw !== "string" || raw.trim() !== "")
    const override = hasOverride ? Number(raw) : Number.NaN
    if (Number.isFinite(override)) {
      resistanceByElement[element] = Math.round(Math.min(100, Math.max(-100, override)))
    } else if (weakness.includes(element)) {
      resistanceByElement[element] = -20
    } else if (resistance.includes(element)) {
      resistanceByElement[element] = 20
    } else {
      resistanceByElement[element] = 0
    }
  }
  return {
    presetId: "boss",
    defense,
    levelCoefficient: base.levelCoefficient,
    stunMultiplierPercent: base.stunMultiplierPercent,
    resistanceByElement,
  }
}

export function normalizeTargetConfig(value: any = {}) {
  const fallback = defaultTargetConfig()
  const requestedPresetId = String(value?.presetId ?? "")
  const parsedDefense = roundTargetDefense(value?.defense, fallback.defense)
  const matchingPresetId = presetForDefense(parsedDefense)
  const presetId = requestedPresetId === "custom" || TARGET_PRESET_DEFENSES[requestedPresetId] !== undefined
    ? requestedPresetId
    : matchingPresetId ?? fallback.presetId
  const resistanceByElement = { ...fallback.resistanceByElement }
  for (const element of ELEMENTS) {
    resistanceByElement[element] = numeric(value?.resistanceByElement?.[element], resistanceByElement[element])
  }
  return {
    presetId,
    defense: presetId === "custom"
      ? parsedDefense
      : TARGET_PRESET_DEFENSES[presetId] ?? fallback.defense,
    levelCoefficient: numeric(value?.levelCoefficient, fallback.levelCoefficient),
    stunMultiplierPercent: Math.max(0, numeric(value?.stunMultiplierPercent, fallback.stunMultiplierPercent)),
    resistanceByElement,
  }
}

export function detachedTargetConfig(seed: any) {
  const presetId = seed?.presetId && seed.presetId !== "boss"
    ? seed.presetId
    : presetForDefense(roundTargetDefense(seed?.defense)) ?? "custom"
  return normalizeTargetConfig({ ...seed, presetId })
}

function bossBuffList(meta: any) {
  const byId = new Map<string, any>()
  for (const buff of meta?.combatBuffs ?? []) {
    if (buff?.sourceType === "boss" && buff?.id) byId.set(String(buff.id), buff)
  }
  for (const buff of meta?.bossCombatBuffs ?? []) {
    if (buff?.id) byId.set(String(buff.id), buff)
  }
  return [...byId.values()]
}

function bossBuffIdSet(meta: any) {
  return new Set<string>(bossBuffList(meta).map((buff: any) => String(buff.id)))
}

export function normalizeBossBuffSelection(selectedIds: string[], runtimeInputs: Record<string, any>, meta: any, preferredBossId = "") {
  const bossIds = bossBuffIdSet(meta)
  const winner = preferredBossId && bossIds.has(preferredBossId)
    ? preferredBossId
    : selectedIds.find(id => bossIds.has(id)) ?? ""
  const normalizedIds = selectedIds.filter(id => !bossIds.has(id) || id === winner)
  const normalizedRuntimeInputs = { ...(runtimeInputs ?? {}) }
  for (const id of bossIds) {
    if (id !== winner) delete normalizedRuntimeInputs[id]
  }
  if (preferredBossId && preferredBossId !== winner) delete normalizedRuntimeInputs[preferredBossId]
  return { selectedIds: normalizedIds, runtimeInputs: normalizedRuntimeInputs, winner }
}

export function activeBossBuff(selectedIds: string[], meta: CatalogMeta | null) {
  const byId = new Map(bossBuffList(meta).map(buff => [String(buff.id), buff]))
  const selected = selectedIds.find(id => byId.has(String(id)))
  return selected ? byId.get(String(selected)) ?? null : null
}

export function effectiveTargetConfig(config: Pick<BuildConfig, "selectedBuffIds" | "targetConfig">, meta: CatalogMeta | null): TargetConfig {
  const boss = activeBossBuff(config.selectedBuffIds, meta)
  return boss?.target && typeof boss.target === "object"
    ? resolveBossTargetConfig(boss, config.targetConfig)
    : clone(config.targetConfig)
}
