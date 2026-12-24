import { materializeCorePassiveScalingEffect } from "@core/corePassiveScaling.js"
import {
  defaultRuntimeForBuff,
  localizedText,
  storedBuffModifierTexts,
  storedEffectRuleText,
} from "@core/shared-combat.js"
import * as sharedMechanismCore from "@core/sharedMechanism.js"
import { buffDisplayName, statLabel } from "@/utils/format"
import type { BuffPickerState } from "@/utils/teammateBuffPicker"

export interface SharedMechanismRuntimeConflict {
  key: string
  targetBuffId: string
  targetEffectId: string
  targetBuffName: string
  modifierBuffId: string
  legacyEffectId: string
  modifierBuffName: string
  targetValue: number
  legacyValue: number
  adoptedSource: "target" | "legacy"
  adoptedValue: number
  preservedValue: number
  reason: "targetPriority" | "manualMarker" | "legacyBackfill"
  message: string
}

export interface SharedMechanismRuntimeResolution {
  runtimeInputs: Record<string, any>
  conflicts: SharedMechanismRuntimeConflict[]
  usedCoreNormalizer: boolean
}

const PARAMETER_LABELS: Record<string, string> = {
  rate: "比例",
  cap: "上限",
  threshold: "门槛",
  damage: "伤害加成",
  critDamage: "暴击伤害",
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

export function sharedParameterLabel(name: string): string {
  return PARAMETER_LABELS[name] ?? name
}

export function formatSharedModifierText(modifier: any): string {
  const explicitLabel = localizedText(modifier?.label)
  if (explicitLabel) return explicitLabel
  if (modifier?.operation === "addFormulaParameters") {
    const deltas = modifier?.parameterDeltas && typeof modifier.parameterDeltas === "object"
      ? Object.entries(modifier.parameterDeltas)
          .filter(([, value]) => Number.isFinite(Number(value)) && Number(value) !== 0)
          .map(([key, value]) => {
            const num = Number(value)
            return `${sharedParameterLabel(key)} ${num > 0 ? "+" : ""}${num}`
          })
      : []
    return deltas.length ? `叠加公式参数：${deltas.join("，")}` : "叠加公式参数"
  }
  const sharedTexts = storedBuffModifierTexts({ buffModifiers: [modifier] })
  if (sharedTexts.length) return sharedTexts[0]!
  if (modifier?.operation === "addValue") {
    const val = Number(modifier?.value ?? 0)
    return `关联效果数值 ${val >= 0 ? "+" : ""}${val}`
  }
  return `乘算关联效果 ×${modifier?.factor ?? 1}`
}

export function formatSharedMechanismModifiers(buff: any): string[] {
  const modifiers = Array.isArray(buff?.buffModifiers) ? buff.buffModifiers : []
  return modifiers.map(formatSharedModifierText).filter(Boolean)
}

export function formatSharedMechanismPreview(
  projectedBuff: any,
  options: {
    side: "self" | "team"
    meta?: any
    agent?: any
    coreSkillLevel?: string
    skillLevels?: Record<string, number>
  },
): { lines: string[], modifiers: string[] } {
  if (!projectedBuff) return { lines: [], modifiers: [] }
  const meta = options.meta ?? {}
  if (options.side === "team") {
    const defaultRuntime = defaultRuntimeForBuff(projectedBuff)
    const lines = (projectedBuff.effects ?? [])
      .map((rule: any) => storedEffectRuleText(rule, defaultRuntime, projectedBuff, meta))
      .filter(Boolean)
    return {
      lines,
      modifiers: formatSharedMechanismModifiers(projectedBuff),
    }
  }

  let materialized = projectedBuff
  if (options.agent) {
    const level = options.coreSkillLevel ?? options.agent?.coreSkill?.defaultLevel ?? "F"
    materialized = materializeCorePassiveScalingEffect(materialized, options.agent, level)
  }
  if (materialized?.skillScaling) {
    materialized = sharedMechanismCore.materializeSelfMechanismSkillBuff(
      materialized,
      options.skillLevels ?? {},
    )
  }

  const defaultRuntime = defaultRuntimeForBuff(materialized)
  const hasSkillScaling = Boolean(materialized?.skillScaling)
  const hasCoreScaling = (materialized?.effects ?? []).some((rule: any) =>
    rule?.valueSource?.kind === "corePassiveScaling"
    || Object.values(rule?.formula?.parameterSources ?? {}).some((src: any) => src?.kind === "corePassiveScaling"),
  )
  const previewBadge = hasSkillScaling
    ? "（12 级预览）"
    : hasCoreScaling
      ? `（核心 ${options.coreSkillLevel ?? options.agent?.coreSkill?.defaultLevel ?? "F"} 预览）`
      : ""

  const lines = (materialized.effects ?? []).map((rule: any) => {
    if (rule?.type === "formula") {
      const params = rule.formula?.parameters
        ? Object.entries(rule.formula.parameters)
            .map(([key, value]) => `${sharedParameterLabel(key)}=${value}`)
            .join("，")
        : ""
      const stat = statLabel(rule.stat, meta)
      return `${stat}：${rule.formula?.expression ?? ""}${params ? `（${params}）` : ""}${previewBadge}`
    }
    const text = storedEffectRuleText(rule, defaultRuntime, materialized, meta)
    return previewBadge && text ? `${text}${previewBadge}` : text
  }).filter(Boolean)

  return {
    lines,
    modifiers: formatSharedMechanismModifiers(materialized),
  }
}

export function isCoreSharedMechanismRuntimeMigrationAvailable(): boolean {
  return typeof (sharedMechanismCore as any).normalizeSharedMechanismRuntimeInputs === "function"
}

export function resolveSharedMechanismRuntimeInputs(
  runtimeInputs: Record<string, any> | null | undefined,
  buffs: any[] = [],
  options: {
    buffPickerState?: BuffPickerState | null
    activeBuffIds?: Iterable<string> | null
    normalizeFn?: ((runtimeInputs: Record<string, any>, buffs: any[]) => Record<string, any>) | null
  } = {},
): SharedMechanismRuntimeResolution {
  const sourceRuntime = runtimeInputs && typeof runtimeInputs === "object" && !Array.isArray(runtimeInputs)
    ? runtimeInputs
    : {}
  const activeSet = options.activeBuffIds ? new Set(options.activeBuffIds) : null
  const buffList = Array.isArray(buffs) ? buffs.filter(Boolean) : []
  const buffById = new Map<string, any>(buffList.map(buff => [String(buff.id ?? ""), buff]))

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
  } else if (typeof (sharedMechanismCore as any).normalizeSharedMechanismRuntimeInputs === "function") {
    normalized = sharedMechanismCore.normalizeSharedMechanismRuntimeInputs(inputForCore, buffList)
    usedCoreNormalizer = true
  } else {
    normalized = clone(inputForCore)
  }

  const coreNotices = usedCoreNormalizer && typeof (sharedMechanismCore as any).sharedMechanismRuntimeMigrationNotices === "function"
    ? sharedMechanismCore.sharedMechanismRuntimeMigrationNotices(normalized)
    : []
  const coreNoticeByPair = new Map<string, any>(
    coreNotices.map((notice: any) => [
      `${notice.targetBuffId}:${notice.targetEffectId}<-${notice.legacyBuffId}:${notice.legacyEffectId}`,
      notice,
    ]),
  )

  const conflicts: SharedMechanismRuntimeConflict[] = []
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
    const targetBuff = buffById.get(pair.targetBuffId)
    const modifierBuff = buffById.get(pair.modifierBuffId)
    const targetBuffName = targetBuff ? buffDisplayName(targetBuff) : "核心被动"
    const modifierBuffName = modifierBuff ? buffDisplayName(modifierBuff) : "影画二"

    const reason: SharedMechanismRuntimeConflict["reason"] = adoptedSource === "legacy"
      ? (pair.legacyHasManual && !pair.targetHasManual ? "manualMarker" : "legacyBackfill")
      : (pair.targetHasManual && !pair.legacyHasManual ? "manualMarker" : "targetPriority")

    const message = adoptedSource === "legacy"
      ? (reason === "manualMarker"
          ? `旧存档中「${targetBuffName}」（${pair.targetValue}）与「${modifierBuffName}」（${pair.legacyValue}）填写了不同的来源数值；已按手动修改记录采用「${modifierBuffName}」的 ${adoptedValue}，旧存档原值已保留。`
          : `旧存档中「${targetBuffName}」（${pair.targetValue}）与「${modifierBuffName}」（${pair.legacyValue}）填写了不同的来源数值；当前已采用「${modifierBuffName}」的手填数值 ${adoptedValue}，旧存档原值已保留。`)
      : `旧存档中「${targetBuffName}」（${pair.targetValue}）与「${modifierBuffName}」（${pair.legacyValue}）填写了不同的来源数值；当前采用「${targetBuffName}」的 ${adoptedValue}，旧存档原值已保留。`

    conflicts.push({
      key,
      targetBuffId: pair.targetBuffId,
      targetEffectId: pair.targetEffectId,
      targetBuffName,
      modifierBuffId: pair.modifierBuffId,
      legacyEffectId: pair.legacyEffectId,
      modifierBuffName,
      targetValue: pair.targetValue,
      legacyValue: pair.legacyValue,
      adoptedSource,
      adoptedValue,
      preservedValue,
      reason,
      message,
    })
  }

  return {
    runtimeInputs: normalized,
    conflicts,
    usedCoreNormalizer,
  }
}

export function isExpandedLinkedBuff(buff: any): boolean {
  return sharedMechanismCore.usesSharedMechanism(buff)
    && ((Array.isArray(buff?.effects) && buff.effects.length > 0)
      || (Array.isArray(buff?.buffModifiers) && buff.buffModifiers.length > 0))
}
