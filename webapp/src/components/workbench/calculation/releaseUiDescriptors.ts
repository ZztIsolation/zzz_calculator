import {
  isAriaReleaseSourceLocked,
  isFioniReleaseSourceLocked,
  isVelinaReleaseAgent,
  VELINA_RELEASE_SOURCES,
} from "@core/anomalyRelease.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"

export const ARIA_RELEASE_CORE_DESCRIPTION = "爱芮的第三段[普通攻击：绝对音准]重击命中处于以太异常状态、电属性异常状态、火属性异常状态、物理属性异常状态、冰属性异常状态的目标时，触发一次[异放]：额外结算一次属性异常伤害，相对于原属性异常伤害的比例为每10点初始异常掌控27.5%/14.3%/35.7%/2.5%/3.6%，当目标处于失衡状态下时，该伤害比例额外提升50%。"

export const VELINA_FIXED_ANOMALY_EFFECT = "wind_corrosion" as const

export const VELINA_RELEASE_SOURCE_OPTIONS = VELINA_RELEASE_SOURCES.map(source => ({
  label: source.label,
  value: source.value,
}))

export interface ReleaseUiDescriptor {
  isVelina: boolean
  isFioniLocked: boolean
  isAriaLocked: boolean
  sourceLocked: boolean
  sourceReadOnly: boolean
  showAnomalyEffectField: boolean
  showTriggerField: boolean
  showVelinaSourceField: boolean
  showAnomalySourceField: boolean
  showProfileField: boolean
  showSnapshotField: boolean
  profileFieldLayoutName: "fioni-release-profile" | "release-profile"
  profileFieldLabel: "异放来源" | "倍率方案"
  profileFieldAriaLabel: "菲欧妮异放来源" | "异放倍率方案"
  explanationMode: "velina" | "fioni" | "generic"
  coreDescription: string | null
  velinaSourceOptions: Array<{ label: string, value: string }>
  velinaFixedAnomalyEffect: typeof VELINA_FIXED_ANOMALY_EFFECT
  explanationLead: (sourceLabel: string, triggerLabel: string) => string
}

export function describeReleaseUi(agent: any, releaseProfileCount: number): ReleaseUiDescriptor {
  const isVelina = isVelinaReleaseAgent(agent)
  const isAriaLocked = isAriaReleaseSourceLocked(agent)
  const isFioniLocked = isFioniReleaseSourceLocked(agent)
  const sourceLocked = isAriaLocked
  const sourceReadOnly = sourceLocked || isFioniLocked

  const explanationMode: ReleaseUiDescriptor["explanationMode"] = isVelina
    ? "velina"
    : isFioniLocked
      ? "fioni"
      : "generic"

  return {
    isVelina,
    isFioniLocked,
    isAriaLocked,
    sourceLocked,
    sourceReadOnly,
    showAnomalyEffectField: !isVelina,
    showTriggerField: !isVelina,
    showVelinaSourceField: isVelina,
    showAnomalySourceField: !isVelina && !isFioniLocked,
    showProfileField: !isVelina && releaseProfileCount > 1,
    showSnapshotField: !isVelina && !sourceReadOnly,
    profileFieldLayoutName: isFioniLocked ? "fioni-release-profile" : "release-profile",
    profileFieldLabel: isFioniLocked ? "异放来源" : "倍率方案",
    profileFieldAriaLabel: isFioniLocked ? "菲欧妮异放来源" : "异放倍率方案",
    explanationMode,
    coreDescription: sourceLocked ? ARIA_RELEASE_CORE_DESCRIPTION : null,
    velinaSourceOptions: VELINA_RELEASE_SOURCE_OPTIONS,
    velinaFixedAnomalyEffect: VELINA_FIXED_ANOMALY_EFFECT,
    explanationLead(sourceLabel: string, triggerLabel: string) {
      if (isVelina) {
        return "使用维琳娜当前面板结算风属性异放，倍率由所选异放来源决定。"
      }
      if (isFioniLocked) {
        return "使用菲欧妮当前面板结算所选属性异放，技能倍率随工作台对应技能等级更新。"
      }
      return `${sourceLabel}提供原异常单次倍率与伤害快照，${triggerLabel}提供角色专属异放倍率。`
    },
  }
}

export interface LuminescenceUiDescriptor {
  supportsLuminescence: boolean
  isFixedScoringModel: boolean
  fixedModelTagLabel: string
}

export function supportsLuminescenceForAgent(agent: any): boolean {
  return agent?.id === "remielle_dan" || agent?.luminescenceModel?.status === "implemented"
}

export function describeLuminescenceUi(
  agent: any,
  options: { isAdminDefaultMode?: boolean, event?: any } = {},
): LuminescenceUiDescriptor {
  const supportsLuminescence = supportsLuminescenceForAgent(agent)
  const isFixedScoringModel = Boolean(options.isAdminDefaultMode) && isLuminescenceSettlement(options.event)
  return {
    supportsLuminescence,
    isFixedScoringModel,
    fixedModelTagLabel: "固定评分模型",
  }
}
