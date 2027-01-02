import * as sharedMechanismCore from "@core/sharedMechanism.js"
import type { BuffPickerState } from "@/calculation/teammateState"

export interface RuntimeConflict {
  key: string
  targetBuffId: string
  targetEffectId: string
  modifierBuffId: string
  legacyEffectId: string
  targetValue: number
  legacyValue: number
  adoptedSource: "target" | "legacy"
  adoptedValue: number
  preservedValue: number
  reason: "targetPriority" | "manualMarker" | "legacyBackfill"
}

export interface RuntimeResolution {
  runtimeInputs: Record<string, any>
  conflicts: RuntimeConflict[]
  usedCoreNormalizer: boolean
}

function clone<T>(value: T): T {
  return value === undefined ? value : JSON.parse(JSON.stringify(value))
}

function finiteNumberOrNull(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return null
  const num = Number(value)
  return Number.isFinite(num) ? num : null
}

function explicitSourceValueFromRuntime(runtime: any, effectId: string): number | null {
  if (!runtime || typeof runtime !== "object" || Array.isArray(runtime)) return null
  const fromEffects = finiteNumberOrNull(runtime.effects?.[effectId]?.sourceValue)
  if (fromEffects !== null) return fromEffects
  const fromFlatEffect = finiteNumberOrNull(runtime[effectId]?.sourceValue)
  if (fromFlatEffect !== null) return fromFlatEffect
  return finiteNumberOrNull(runtime.sourceValue)
}

function stampManualFlagOnRuntime(runtime: any, effectId: string): any {
  const next = runtime && typeof runtime === "object" && !Array.isArray(runtime) ? clone(runtime) : {}
  const nextEffects = next.effects && typeof next.effects === "object" && !Array.isArray(next.effects)
    ? { ...next.effects }
    : {}
  const prevRule = nextEffects[effectId] && typeof nextEffects[effectId] === "object"
    ? nextEffects[effectId]
    : {}
  nextEffects[effectId] = { ...prevRule, sourceManual: true }
  next.effects = nextEffects
  return next
}

function clearSourceValueFromRuntime(runtime: any, effectId: string): any {
  if (!runtime || typeof runtime !== "object" || Array.isArray(runtime)) return runtime
  const next = clone(runtime)
  if (next.effects?.[effectId] && typeof next.effects[effectId] === "object") {
    delete next.effects[effectId].sourceValue
    delete next.effects[effectId].sourceManual
    delete next.effects[effectId].manualSource
    if (!Object.keys(next.effects[effectId]).length) delete next.effects[effectId]
    if (!Object.keys(next.effects).length) delete next.effects
  }
  if (next[effectId] && typeof next[effectId] === "object") {
    delete next[effectId].sourceValue
    delete next[effectId].sourceManual
    delete next[effectId].manualSource
    if (!Object.keys(next[effectId]).length) delete next[effectId]
  }
  delete next.sourceValue
  delete next.sourceManual
  delete next.manualSource
  return next
}

function hasManualRuntimeSource(
  buffPickerState: BuffPickerState | null | undefined,
  buffId: string,
  effectId: string,
): boolean {
  if (!buffPickerState || !buffId) return false
  const key = `runtime:${buffId}`
  if (Array.isArray(buffPickerState.manualKeys) && buffPickerState.manualKeys.includes(key)) {
    return true
  }
  const override = buffPickerState.enka?.overrides?.[key]
  if (!override || typeof override !== "object") return false
  return explicitSourceValueFromRuntime(override, effectId) !== null
}

export function resolveSharedMechanismRuntimeInputs(
  runtimeInputs: Record<string, any> | null | undefined,
  buffs: any[] = [],
  options: {
    buffPickerState?: BuffPickerState | null
    activeBuffIds?: Iterable<string> | null
    normalizeFn?: ((runtimeInputs: Record<string, any>, buffs: any[]) => Record<string, any>) | null
  } = {},
): RuntimeResolution {
  const sourceRuntime = runtimeInputs && typeof runtimeInputs === "object" && !Array.isArray(runtimeInputs)
    ? runtimeInputs
    : {}
  const activeSet = options.activeBuffIds ? new Set(options.activeBuffIds) : null
  const buffList = Array.isArray(buffs) ? buffs.filter(Boolean) : []

  const inputForCore: Record<string, any> = clone(sourceRuntime)
  const trackedPairs: Array<{
    targetBuffId: string
    targetEffectId: string
    modifierBuffId: string
    legacyEffectId: string
    targetValue: number | null
    legacyValue: number
    targetHasManual: boolean
    legacyHasManual: boolean
  }> = []

  for (const modifierBuff of buffList) {
    const modifierBuffId = String(modifierBuff?.id ?? "").trim()
    if (!modifierBuffId) continue
    const isSelfBuff = modifierBuffId.startsWith("agent:")
    const modifiers = Array.isArray(modifierBuff?.buffModifiers) ? modifierBuff.buffModifiers : []
    for (const modifier of modifiers) {
      const legacyEffectId = String(
        (isSelfBuff ? modifier?.legacyEffectId : modifier?.legacyTeamEffectId)
        ?? modifier?.legacyTeamEffectId
        ?? modifier?.legacyEffectId
        ?? "",
      ).trim()
      const targetBuffId = String(modifier?.targetBuffIds?.[0] ?? "").trim()
      const targetEffectId = String(modifier?.targetEffectIds?.[0] ?? "").trim()
      if (!legacyEffectId || !targetBuffId || !targetEffectId) continue

      const legacyValue = explicitSourceValueFromRuntime(sourceRuntime[modifierBuffId], legacyEffectId)
      if (legacyValue === null) continue

      const targetValue = explicitSourceValueFromRuntime(sourceRuntime[targetBuffId], targetEffectId)
      const targetHasManual = hasManualRuntimeSource(options.buffPickerState, targetBuffId, targetEffectId)
      const legacyHasManual = hasManualRuntimeSource(options.buffPickerState, modifierBuffId, legacyEffectId)

      if (targetValue !== null && targetHasManual) {
        inputForCore[targetBuffId] = stampManualFlagOnRuntime(inputForCore[targetBuffId], targetEffectId)
      }
      if (legacyHasManual) {
        inputForCore[modifierBuffId] = stampManualFlagOnRuntime(inputForCore[modifierBuffId], legacyEffectId)
      }
      // When manual markers exist ONLY on the legacy buff and not on the target buff,
      // omit the non-manual target sourceValue in the cloned input so the core normalizer adopts the legacy manual value.
      if (targetValue !== null && targetValue !== legacyValue && !targetHasManual && legacyHasManual) {
        const cleanedTarget = clearSourceValueFromRuntime(inputForCore[targetBuffId], targetEffectId)
        if (cleanedTarget && Object.keys(cleanedTarget).length) {
          inputForCore[targetBuffId] = cleanedTarget
        } else {
          delete inputForCore[targetBuffId]
        }
      }

      trackedPairs.push({
        targetBuffId,
        targetEffectId,
        modifierBuffId,
        legacyEffectId,
        targetValue,
        legacyValue,
        targetHasManual,
        legacyHasManual,
      })
    }
  }

  let normalized: Record<string, any>
  let usedCoreNormalizer = false

  if (typeof options.normalizeFn === "function") {
    normalized = options.normalizeFn(inputForCore, buffList)
    usedCoreNormalizer = true
  } else if (typeof sharedMechanismCore.normalizeSharedMechanismRuntimeInputs === "function") {
    normalized = sharedMechanismCore.normalizeSharedMechanismRuntimeInputs(inputForCore, buffList)
    usedCoreNormalizer = true
  } else {
    normalized = clone(inputForCore)
  }

  const coreNotices = usedCoreNormalizer && typeof sharedMechanismCore.sharedMechanismRuntimeMigrationNotices === "function"
    ? sharedMechanismCore.sharedMechanismRuntimeMigrationNotices(normalized)
    : []
  const coreNoticeByPair = new Map<string, any>(
    coreNotices.map((notice: any) => [
      `${notice.targetBuffId}:${notice.targetEffectId}<-${notice.legacyBuffId}:${notice.legacyEffectId}`,
      notice,
    ]),
  )

  const conflicts: RuntimeConflict[] = []
  for (const pair of trackedPairs) {
    if (pair.targetValue === null || pair.targetValue === pair.legacyValue) continue
    if (activeSet && !activeSet.has(pair.modifierBuffId) && !activeSet.has(pair.targetBuffId)) continue

    const key = `${pair.targetBuffId}:${pair.targetEffectId}<-${pair.modifierBuffId}:${pair.legacyEffectId}`
    const coreNotice = coreNoticeByPair.get(key)
    const adoptedValue = explicitSourceValueFromRuntime(normalized[pair.targetBuffId], pair.targetEffectId)
      ?? coreNotice?.adoptedSourceValue
      ?? pair.targetValue
    const adoptedSource: "target" | "legacy" = adoptedValue === pair.legacyValue && adoptedValue !== pair.targetValue
      ? "legacy"
      : "target"
    const preservedValue = adoptedSource === "legacy" ? pair.targetValue : pair.legacyValue
    const reason: RuntimeConflict["reason"] = adoptedSource === "legacy"
      ? (pair.legacyHasManual && !pair.targetHasManual ? "manualMarker" : "legacyBackfill")
      : (pair.targetHasManual && !pair.legacyHasManual ? "manualMarker" : "targetPriority")

    conflicts.push({
      key,
      targetBuffId: pair.targetBuffId,
      targetEffectId: pair.targetEffectId,
      modifierBuffId: pair.modifierBuffId,
      legacyEffectId: pair.legacyEffectId,
      targetValue: pair.targetValue,
      legacyValue: pair.legacyValue,
      adoptedSource,
      adoptedValue,
      preservedValue,
      reason,
    })
  }

  return {
    runtimeInputs: normalized,
    conflicts,
    usedCoreNormalizer,
  }
}
