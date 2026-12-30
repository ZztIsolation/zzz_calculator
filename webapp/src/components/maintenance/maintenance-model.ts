import {
  applySystemManagedMaintenanceFields,
  FIELD_BUFF_GAME_VERSIONS,
  SYSTEM_MANAGED_SKILL_GROUP_COUNTS,
} from "@core/maintenanceValidation.js"
import { legacySkillTypeForMove, normalizeSkillTargetsInValue } from "@core/skillTargets.js"
import { anomalySettlementTypes, normalizeLegacyEffectAppliesToInValue } from "@core/effectRuleTargets.js"
import { isAllowedInCombatFormulaOutput, migrateLegacyBloodMarrowWEngine } from "@core/effectFormula.js"
import { isReleaseSettlement, isVelinaReleaseAgent, normalizeAnomalyReleaseEventForAgent } from "@core/anomalyRelease.js"
import { isPercentPanelStat } from "@core/panelStats.js"
import { preferredMainStatSource, isMainStatSourceObject, mainStatSlotValues } from "@core/preferred-main-stats.js"
import { outOfCombatPriorityStatLabel } from "@/utils/optimizerObjectives"

export type ResourceValue =
  | "agents"
  | "agent-skills"
  | "w-engines"
  | "drive-disc-sets"
  | "anomaly-effects"
  | "teammate-buffs"
  | "field-buffs"
  | "boss-buffs"

export interface SelectOption {
  label: string
  value: string | number
  [key: string]: unknown
}

export interface CreateOptions {
  name?: string
  agentId?: string
  anomalyType?: "anomaly" | "disorder" | "turbulence"
  teammateMode?: "new" | "existing"
  teammateId?: string
  modeId?: string
  gameVersion?: string
  phaseNo?: number
  bossMode?: "new" | "existing"
  bossId?: string
}

const FIELD_LABELS: Record<string, string> = {
  name: "名称",
  label: "标签",
  zhCN: "中文",
  en: "英文",
  rarity: "稀有度",
  attribute: "显示属性",
  damageElement: "伤害属性",
  specialty: "特性",
  faction: "阵营",
  attackTypes: "攻击类型",
  images: "图片",
  portrait: "角色立绘",
  icon: "图标",
  source: "来源",
  sources: "资料来源",
  hidden: "前台隐藏",
  level60: "60 级属性",
  hpBase: "基础生命值",
  atkBase: "基础攻击力",
  defBase: "基础防御力",
  critRate: "暴击率",
  guaranteedCrit: "覆盖期间必定暴击",
  critDmg: "暴击伤害",
  lacerationDmg: "锐暴伤害",
  sharpDmgBonus: "锐化伤害加成",
  sharpProfile: "锋御伤害档案",
  impact: "冲击力",
  anomalyProficiency: "异常精通",
  anomalyMastery: "异常掌控",
  energyRegen: "能量自动回复",
  penRatio: "穿透率",
  combatBuffs: "角色 Buff",
  sharedMechanisms: "共享辅助机制",
  mechanismRef: "共享机制引用",
  mechanismId: "共享机制",
  effectIds: "效果映射",
  modifierIds: "修饰映射",
  teamValue: "队友数值",
  skillScaling: "技能等级成长",
  skillScalingField: "技能成长字段",
  parameterDeltas: "公式参数增量",
  targetMechanismId: "目标共享机制",
  legacyEffectId: "旧主控效果映射",
  legacyTeamEffectId: "旧队友效果映射",
  corePassive: "核心被动",
  additionalAbility: "额外能力",
  skillBuffs: "技能来源 Buff",
  sourceSkillRef: "来源技能",
  potentialVision: "潜能影像",
  potentialVariants: "潜能方案",
  minPotentialLevel: "最低潜能等级",
  maxPotentialLevel: "最高潜能等级",
  mechanicUnlockLevel: "机制解锁等级",
  eventCountRange: "事件次数范围",
  cinemaBuffs: "影画 Buff",
  cinemaLevel: "影画等级",
  cinemaName: "影画名称",
  defaultChecked: "默认启用",
  description: "说明",
  condition: "触发条件",
  conditionLabel: "条件标签",
  scope: "生效范围",
  coverage: "覆盖率",
  default: "默认值",
  min: "最小值",
  max: "最大值",
  step: "步长",
  durationSeconds: "持续时间（秒）",
  cooldownSeconds: "冷却时间（秒）",
  effects: "效果规则",
  buffModifiers: "Buff 修饰器",
  type: "规则类型",
  stat: "增益属性",
  mode: "计算方式",
  basis: "计算基准",
  value: "数值",
  valuePerStack: "每层数值",
  maxStacks: "最大层数",
  defaultStacks: "默认层数",
  activationStacks: "激活层数",
  stackGroup: "共享层数组",
  sourceLabel: "来源名称",
  defaultSourceValue: "默认来源数值",
  ratio: "转换比例",
  ratioPct: "转换比例",
  cap: "数值上限",
  formula: "公式",
  expression: "公式表达式",
  valueUnit: "数值单位",
  target: "增幅目标",
  kind: "类型",
  appliesTo: "旧筛选",
  damageKinds: "旧事件种类筛选",
  anomalyEffects: "异常效果",
  anomalyDurationBonusSeconds: "异常持续时间延长（秒）",
  elements: "元素",
  skillTargets: "技能目标",
  releaseTargets: "指定异放",
  releaseTarget: "指定异放",
  agentId: "角色",
  profileId: "异放方案",
  agentSkillId: "角色",
  categoryId: "技能目录",
  skillType: "技能大类",
  moveId: "招式",
  rowId: "倍率行",
  factor: "倍率",
  operation: "处理方式",
  parameter: "目标公式参数",
  baseValue: "参数基准值",
  sourceBuffId: "来源 Buff",
  sourceEffectId: "来源效果",
  targetBuffIds: "目标 Buff",
  targetEffectIds: "目标效果",
  preferredDriveDiscs: "推荐驱动盘",
  defaultSetId: "默认套装",
  defaultSetIds: "默认 4 件套",
  defaultTwoPieceSetIds: "默认 2 件套",
  defaultFourPieceBuffRuntimeInputs: "推荐 4 件套默认触发参数",
  defaultObjectiveMode: "默认优化模式",
  optimizationPriorities: "推荐优化优先级",
  targetSource: "动态目标来源",
  mainStatLimits: "主词条限制",
  importantSubStats: "重要副词条",
  importantPanelStats: "重要面板属性",
  skillGroups: "技能组",
  defaultCount: "默认次数",
  minCount: "最少次数",
  events: "计算事件",
  defaultCalculationConfig: "默认计算配置",
  variants: "影画配置变体",
  selectedEventId: "目标事件",
  count: "次数",
  damageRatioPct: "伤害比例%",
  critMode: "暴击模式",
  skillMultiplier: "技能倍率",
  elapsedSeconds: "已生效时间（秒）",
  procCount: "结算次数",
  anomalyEffect: "异常效果",
  anomalyVariant: "异常形态",
  skillRef: "技能引用",
  skillGroupId: "技能组",
  categories: "技能大类",
  levelScale: "等级类型",
  levelRange: "等级范围",
  moves: "招式",
  rows: "倍率行",
  values: "各等级数值",
  damageBasis: "伤害基准",
  advancedStat: "高级属性",
  relatedAgentId: "关联角色",
  modification: "改装等级",
  minLevel: "最低改装等级",
  maxLevel: "最高改装等级",
  defaultLevel: "默认改装等级",
  requirement: "生效要求",
  runtimeParameters: "Buff 运行时参数",
  runtimeParameter: "运行时参数条件",
  defaultValue: "默认值",
  oneOf: "允许值",
  excludedAgentIds: "排除角色",
  agentIds: "限定角色",
  appliesToOutOfCombatPanel: "应用于局外面板",
  selfBuff: "佩戴者效果",
  teamBuff: "团队效果",
  buff: "Buff 效果",
  effect: "音擎效果",
  twoPiece: "2 件套",
  fourPiece: "4 件套",
  effectText: "效果文案",
  settlementType: "结算类型",
  element: "元素",
  baseMultiplier: "基础倍率",
  defaultProcCount: "默认结算次数",
  fixedMultiplier: "固定倍率",
  tickMultiplier: "每跳倍率",
  tickIntervalSeconds: "跳伤间隔（秒）",
  defaultDurationSeconds: "默认持续时间（秒）",
  period: "版本与期数",
  modeId: "玩法模式",
  gameVersion: "游戏版本",
  phaseNo: "期数",
  phaseName: "期数名称",
  sourcePeriod: "来源期数",
  bossName: "Boss 名称",
  bossSource: "Boss 来源",
  verification: "校验记录",
}

function options(...entries: Array<[string | number, string]>): SelectOption[] {
  return entries.map(([value, label]) => ({ value, label }))
}

export const ENUM_OPTIONS: Record<string, SelectOption[]> = {
  rarity: options(["S", "S"], ["A", "A"], ["B", "B"]),
  attribute: options(
    ["physical", "物理"], ["fire", "火"], ["ice", "冰"], ["electric", "电"], ["ether", "以太"],
    ["wind", "风"], ["honed_edge", "凛刃"], ["frost", "烈霜"], ["xuanmo", "玄墨"], ["liaoyuan", "燎源"], ["lumiflux", "流明"],
  ),
  damageElement: options(["physical", "物理"], ["fire", "火"], ["ice", "冰"], ["electric", "电"], ["ether", "以太"], ["wind", "风"], ["lumiflux", "流明"]),
  element: options(["physical", "物理"], ["fire", "火"], ["ice", "冰"], ["electric", "电"], ["ether", "以太"], ["wind", "风"]),
  specialty: options(["attack", "强攻"], ["stun", "击破"], ["anomaly", "异常"], ["support", "支援"], ["defense", "防护"], ["rupture", "命破"], ["armorer", "锋御"]),
  scope: options(["outOfCombat", "局外面板"], ["inCombat", "局内战斗"]),
  mode: options(["flat", "固定值"], ["pct", "百分比"]),
  basis: options(["baseHp", "基础生命"], ["outOfCombatHp", "局外生命"], ["baseAtk", "基础攻击"], ["outOfCombatAtk", "局外攻击"], ["baseDef", "基础防御"], ["outOfCombatDef", "局外防御"]),
  critMode: options(["expected", "期望伤害"], ["crit", "必定暴击"], ["nonCrit", "不暴击"], ["sharpCrit", "一次锐暴"], ["lacerationCrit", "二次锐暴"]),
  levelScale: options(["skill", "技能等级"], ["coreSkill", "核心技等级"]),
  damageBasis: options(["atk", "攻击力"], ["def", "防御力"], ["sheerForce", "贯穿力"], ["anomalyProficiency", "异常精通"]),
  anomalyVariant: options(["normal", "普通异常"], ["polarizedAssault", "极性强击"]),
  modeId: options(["defense_v5", "式舆防卫战"], ["critical_assault", "危局强袭战"]),
  gameVersion: FIELD_BUFF_GAME_VERSIONS.map(version => ({ label: `${version} 版本`, value: version })),
  phaseNo: options([1, "第 1 期"], [2, "第 2 期"], [3, "第 3 期"], [4, "第 4 期"]),
  operation: options(
    ["multiplyResolvedValue", "乘算已解析效果"],
    ["addValue", "加算基础数值"],
    ["addFormulaParameters", "叠加公式参数"],
    ["followBuffCoverage", "覆盖率随目标状态折算"],
    ["scaleFormulaParameterByCoverage", "按规则覆盖率缩放公式参数"],
  ),
  valueUnit: options(["storedValue", "普通数值"], ["storedPercent", "百分比数值"]),
  attackTypes: options(["slash", "斩击"], ["pierce", "穿刺"], ["strike", "打击"]),
}

export function deepClone<T>(value: T): T {
  return value == null ? value : JSON.parse(JSON.stringify(value))
}

export function textOf(value: any): string {
  if (value == null) return ""
  if (typeof value === "string" || typeof value === "number") return String(value)
  return String(value.zhCN ?? value.en ?? "")
}

export function internalId(prefix: string): string {
  const random = globalThis.crypto?.randomUUID?.().replaceAll("-", "").slice(0, 10)
    ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`.slice(0, 10)
  return `${prefix}_${random}`
}

function ensureId(item: any, prefix: string) {
  if (item && typeof item === "object" && !Array.isArray(item) && !item.id) item.id = internalId(prefix)
  return item
}

const SHARP_LEGACY_FIELDS = new Set([
  "sharpProfileId",
  "sharpComponent",
  "maimTrigger",
  "sharpScenario",
  "sharpComponents",
  "sharpScenarioAnyOf",
  "sharpMaimMultiplier",
  "crimsonInscription",
  "gashStacks",
  "remnantEdgeActive",
  "perfectDodgeCoverage",
  "triggeredEngineEffects",
  "sharpOverflowPerCritRate",
  "sharpOverflowCap",
])

function stripSharpLegacyFields(value: any): any {
  if (Array.isArray(value)) {
    for (let index = value.length - 1; index >= 0; index -= 1) {
      const child = value[index]
      if (child && typeof child === "object" && !Array.isArray(child)
        && (["sharpOverflowPerCritRate", "sharpOverflowCap"].includes(String(child.stat ?? ""))
          || ["sharpOverflowPerCritRate", "sharpOverflowCap"].includes(String(child.kind ?? ""))
          || ["marrow-overflow-rate", "marrow-overflow-cap"].includes(String(child.id ?? "")))) {
        value.splice(index, 1)
      } else {
        stripSharpLegacyFields(child)
      }
    }
    return value
  }
  if (!value || typeof value !== "object") return value
  for (const key of Object.keys(value)) {
    if (SHARP_LEGACY_FIELDS.has(key)) delete value[key]
    else stripSharpLegacyFields(value[key])
  }
  for (const key of ["effects", "stats"]) {
    if (Array.isArray(value[key])) {
      value[key] = value[key].filter(child => !(child && typeof child === "object"
        && (["sharpOverflowPerCritRate", "sharpOverflowCap"].includes(String(child.stat ?? ""))
          || ["sharpOverflowPerCritRate", "sharpOverflowCap"].includes(String(child.kind ?? ""))
          || ["marrow-overflow-rate", "marrow-overflow-cap"].includes(String(child.id ?? "")))))
    }
  }
  return value
}

function normalizeEffectRule(rule: any) {
  ensureId(rule, "effect")
  if (rule.type === "damageModifier") {
    const skillTargets = rule.appliesTo?.skillTargets ?? []
    const rawValue = Number(rule.value ?? 0)
    rule.type = "fixed"
    rule.stat = rule.kind === "directDamageBonus" ? "dmgBonus" : rule.kind
    rule.value = rule.valueUnit === "decimal" || Math.abs(rawValue) <= 1 ? rawValue * 100 : rawValue
    rule.mode = "flat"
    rule.target = skillTargets.length ? { kind: "skill", skillTargets } : { kind: "default" }
  }
  rule.type ??= "fixed"
  rule.target ??= { kind: "default" }
  if (rule.target?.kind === "sharp") rule.target = { kind: "default" }
  rule.stat ??= "atkFlat"
  rule.mode ??= "flat"
  if (rule.type === "derived") {
    rule.sourceLabel ??= { zhCN: "来源数值" }
    rule.defaultSourceValue ??= 0
    rule.ratio ??= 0
  }
  if (rule.type === "formula") {
    rule.source ??= { variable: "x", label: { zhCN: "来源数值" }, defaultValue: 0 }
    rule.source.label ??= { zhCN: "来源数值" }
    rule.formula ??= { expression: "", valueUnit: "storedValue" }
    if (rule.source.kind === "inCombatStat") {
      rule.scope = "inCombat"
      if (!isAllowedInCombatFormulaOutput(rule)) {
        rule.stat = "dmgBonus"
        rule.mode = "flat"
        rule.target = { kind: "default" }
      }
      rule.source.variable = "x"
      rule.source.unit ??= ["critRate", "critDmg", "penRatio"].includes(rule.source.stat)
        ? "storedPercent"
        : "storedValue"
    } else if (rule.source.kind === "outOfCombatStat") {
      rule.scope = "inCombat"
      const anomalyFormulaTarget = ["anomalyCritRate", "anomalyDamageBonus"].includes(rule.stat)
        && rule.source.stat === "anomalyMastery"
        && rule.formula?.valueUnit === "storedPercent"
        && rule.target?.kind === "anomaly"
        && anomalySettlementTypes(rule.target).every((type: string) => ["attribute", "turbulence", "release"].includes(type))
      if (!anomalyFormulaTarget) rule.target = { kind: "default" }
      rule.source.variable = "x"
      rule.source.unit ??= ["critRate", "critDmg", "penRatio"].includes(rule.source.stat)
        ? "storedPercent"
        : "storedValue"
    }
  }
  if (rule.type === "stacked") {
    rule.valuePerStack ??= Number(rule.value ?? 0)
    rule.maxStacks ??= 1
    rule.defaultStacks ??= rule.maxStacks
  }
  return rule
}

function ensureEffectIds(effect: any) {
  if (!effect || typeof effect !== "object") return
  if (Array.isArray(effect.effects)) effect.effects.forEach(normalizeEffectRule)
  if (Array.isArray(effect.buffModifiers)) effect.buffModifiers.forEach((item: any) => ensureId(item, "modifier"))
}

function ensureCalculationConfigIds(config: any) {
  if (!config || typeof config !== "object") return
  if (Array.isArray(config.events)) config.events.forEach((event: any) => {
    ensureId(event, "event")
    if (event?.settlementType === "luminescence") {
      const id = event.id
      const legacyRecord = Array.isArray(event.records)
        ? event.records.find((record: any) => ["normal", "ordinary", undefined].includes(record?.kind))
        : null
      const teammateAttack = event.teammateAttack ?? legacyRecord?.T ?? legacyRecord?.teammateAttack ?? 2800
      const luminescenceDamageSharePct = Object.prototype.hasOwnProperty.call(event, "luminescenceDamageSharePct")
        ? event.luminescenceDamageSharePct
        : 50
      const triggerActorRef = { agentId: String(event.triggerActorRef?.agentId ?? "") }
      Object.keys(event).forEach(key => delete event[key])
      Object.assign(event, {
        id,
        kind: "anomaly",
        settlementType: "luminescence",
        triggerActorRef,
        teammateAttack,
        luminescenceDamageSharePct,
      })
    } else {
      event.stunned ??= true
    }
  })
  if (Array.isArray(config.variants)) config.variants.forEach(ensureCalculationConfigIds)
  if (Array.isArray(config.potentialVariants)) config.potentialVariants.forEach(ensureCalculationConfigIds)
}

export function normalizeVelinaReleaseConfig(config: any, agent: any) {
  if (!config || !isVelinaReleaseAgent(agent)) return
  for (const event of config.events ?? []) {
    if (!isReleaseSettlement(event)) continue
    const normalized = normalizeAnomalyReleaseEventForAgent(event, agent)
    Object.keys(event).forEach(key => delete event[key])
    Object.assign(event, normalized)
  }
  for (const entry of [...(config.variants ?? []), ...(config.potentialVariants ?? []), ...(config.skillGroups ?? [])]) {
    normalizeVelinaReleaseConfig(entry, agent)
  }
}

export function hasCompleteMainStatPools(statRules: any): boolean {
  const pools = statRules?.driveDisc?.mainStatPools
  return Boolean(pools && [4, 5, 6].every(slot => Array.isArray(pools[String(slot)]) && pools[String(slot)].length > 0))
}

export function prepareDraft(resource: ResourceValue, input: any): any {
  const cloned = deepClone(input ?? {})
  const migrated = resource === "w-engines" ? migrateLegacyBloodMarrowWEngine(cloned) : cloned
  const item = stripSharpLegacyFields(normalizeLegacyEffectAppliesToInValue(normalizeSkillTargetsInValue(migrated)))
  if (resource === "agents") {
    item.name ??= { zhCN: "" }
    item.damageElement ??= ""
    item.attackTypes ??= []
    item.images ??= { portrait: "", source: "" }
    item.level60 ??= {}
    if (item.specialty === "armorer") {
      item.sharpProfile ??= {
        id: "armorer",
        basisStat: "def",
        baseLacerationDmgPct: 150,
        critRateCapPct: 200,
        initialCritDmgToCritRateRatio: 0.35,
      }
    }
    item.sources ??= []
    item.preferredDriveDiscs ??= {}
    const legacyDefaultSetId = String(item.preferredDriveDiscs.defaultSetId ?? item.preferredDriveDiscs.defaultSet ?? "").trim()
    item.preferredDriveDiscs.defaultSetIds ??= legacyDefaultSetId ? [legacyDefaultSetId] : []
    item.preferredDriveDiscs.defaultTwoPieceSetIds ??= []
    item.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs ??= {}
    delete item.preferredDriveDiscs.defaultSetId
    delete item.preferredDriveDiscs.defaultSet
    const mainStatSource = preferredMainStatSource(item.preferredDriveDiscs)
    const rawMainStatContainer = item.preferredDriveDiscs.mainStatLimits ?? item.preferredDriveDiscs.mainStats
    const invalidMainStatContainer = rawMainStatContainer != null && !isMainStatSourceObject(rawMainStatContainer)
    if (invalidMainStatContainer) {
      item.preferredDriveDiscs.mainStatLimits = deepClone(rawMainStatContainer)
    } else {
      item.preferredDriveDiscs.mainStatLimits = Object.fromEntries(
        [4, 5, 6].map(slot => [String(slot), [...mainStatSlotValues(mainStatSource, slot)]]),
      )
    }
    item.importantSubStats ??= []
    item.importantPanelStats ??= []
    item.combatBuffs ??= { corePassive: null, additionalAbility: null, skillBuffs: [], cinemaBuffs: [] }
    item.combatBuffs.skillBuffs ??= []
    item.combatBuffs.cinemaBuffs ??= []
    ensureEffectIds(item.combatBuffs.corePassive)
    ensureEffectIds(item.combatBuffs.additionalAbility)
    if (Array.isArray(item.combatBuffs.sharedMechanisms)) {
      item.combatBuffs.sharedMechanisms.forEach(ensureEffectIds)
    }
    item.combatBuffs.skillBuffs.forEach((buff: any) => {
      ensureId(buff, "skill_buff")
      buff.name ??= { zhCN: "" }
      buff.description ??= { zhCN: "" }
      buff.scope ??= "inCombat"
      buff.defaultChecked ??= false
      buff.sourceSkillRef ??= { agentSkillId: "", categoryId: "", moveId: "" }
      buff.effects ??= []
      buff.buffModifiers ??= []
      ensureEffectIds(buff)
    })
    item.combatBuffs.cinemaBuffs.forEach(ensureEffectIds)
    if (item.potentialVision) {
      item.potentialVision.name ??= { zhCN: "潜能影像" }
      item.potentialVision.maxLevel ??= 6
      item.potentialVision.defaultLevel ??= 0
      item.potentialVision.mechanicUnlockLevel ??= 1
      item.potentialVision.scaling ??= { name: { zhCN: "潜能觉醒" }, levels: [] }
      item.potentialVision.scaling.name ??= { zhCN: "潜能觉醒" }
      item.potentialVision.scaling.levels ??= []
    }
    item.skillGroups ??= []
    item.skillGroups.forEach((group: any) => {
      ensureId(group, "skill_group")
      delete group.requiresPotentialLevel
      delete group.maxCount
      group.name ??= { zhCN: "" }
      group.description ??= { zhCN: "" }
      if (group.authoredCountRange !== true) {
        Object.assign(group, SYSTEM_MANAGED_SKILL_GROUP_COUNTS)
      }
      group.events ??= []
      group.events.forEach((event: any) => {
        ensureId(event, "event")
        event.stunned ??= true
      })
    })
    ensureCalculationConfigIds(item.defaultCalculationConfig)
    normalizeVelinaReleaseConfig(item.defaultCalculationConfig, item)
    for (const group of item.skillGroups ?? []) normalizeVelinaReleaseConfig(group, item)
    if (item.defaultCalculationConfig) {
      item.defaultCalculationConfig.cinemaLevel ??= 0
      item.defaultCalculationConfig.name ??= { zhCN: "默认方案" }
      item.defaultCalculationConfig.mode ??= "custom"
      item.defaultCalculationConfig.events ??= []
      item.defaultCalculationConfig.variants ??= []
      item.defaultCalculationConfig.potentialVariants ??= []
      item.defaultCalculationConfig.variants.forEach((variant: any, index: number) => {
        variant.cinemaLevel ??= index + 1
        variant.name ??= { zhCN: `${variant.cinemaLevel}影默认方案` }
        variant.mode ??= "custom"
        variant.events ??= []
      })
      item.defaultCalculationConfig.potentialVariants.forEach((variant: any) => {
        variant.minPotentialLevel ??= 1
        variant.maxPotentialLevel ??= item.potentialVision?.maxLevel ?? 6
        variant.cinemaLevel ??= 0
        variant.name ??= { zhCN: `P${variant.minPotentialLevel}+默认方案` }
        variant.mode ??= "custom"
        variant.events ??= []
        variant.variants ??= []
      })
    }
    if (item.coreSkill) {
      item.coreSkill.name ??= { zhCN: "核心技" }
      item.coreSkill.defaultLevel ??= "F"
      item.coreSkill.maxLevel ??= "F"
      item.coreSkill.levels ??= []
      item.coreSkill.sources ??= []
    }
  } else if (resource === "agent-skills") {
    item.name ??= { zhCN: "" }
    item.sources ??= []
    item.categories ??= []
    item.categories.forEach((category: any) => {
      ensureId(category, "skill_category")
      delete category.requiresPotentialLevel
      category.name ??= { zhCN: "" }
      category.levelScale ??= Array.isArray(category.levelRange?.levels) ? "coreSkill" : "skill"
      category.levelRange ??= category.levelScale === "coreSkill" ? { levels: ["A", "B", "C", "D", "E", "F"], default: "F" } : { min: 1, max: 12, default: 12 }
      category.moves ??= []
      category.moves.forEach((move: any) => {
        ensureId(move, "skill_move")
        delete move.requiresPotentialLevel
        move.name ??= { zhCN: "" }
        move.skillType ||= legacySkillTypeForMove(category, move) || "basic"
        move.skillTags ??= []
        move.damageElement ??= "physical"
        move.rows ??= []
        move.rows.forEach((row: any) => {
          ensureId(row, "skill_row")
          delete row.requiresPotentialLevel
          row.label ??= { zhCN: "" }
          row.kind ??= "damageMultiplier"
          row.values ??= []
        })
      })
    })
  } else if (resource === "w-engines") {
    item.name ??= { zhCN: "" }
    item.images ??= { icon: "", source: "" }
    item.sources ??= []
    item.level60 ??= item.specialty === "armorer"
      ? { defBase: 0, advancedStat: { stat: "critDmg", value: 0, mode: "flat" } }
      : { atkBase: 0, advancedStat: { stat: "critDmg", value: 0, mode: "flat" } }
    item.level60.advancedStat ??= { stat: "critDmg", value: 0, mode: "flat" }
    if (item.specialty === "armorer") {
      if (!Object.prototype.hasOwnProperty.call(item.level60, "defBase")
        && Object.prototype.hasOwnProperty.call(item.level60, "atkBase")) {
        item.level60.defBase = Number(item.level60.atkBase ?? 0)
        delete item.level60.atkBase
      } else if (!Object.prototype.hasOwnProperty.call(item.level60, "defBase")) {
        item.level60.defBase = 0
      }
    } else if (!Object.prototype.hasOwnProperty.call(item.level60, "atkBase")
      && Object.prototype.hasOwnProperty.call(item.level60, "defBase")) {
      item.level60.atkBase = Number(item.level60.defBase ?? 0)
      delete item.level60.defBase
    }
    item.modification ??= { minLevel: 1, maxLevel: 5, defaultLevel: 1 }
    item.effect ??= { name: { zhCN: "" }, description: { zhCN: "" }, selfBuff: null, teamBuff: null }
    item.effect.name ??= { zhCN: "" }
    item.effect.description ??= { zhCN: "", en: "" }
    item.effect.requirement ??= { specialty: item.specialty ?? "" }
    if (!item.effect.selfBuff && item.effect.buff) item.effect.selfBuff = item.effect.buff
    ensureEffectIds(item.effect.selfBuff ?? item.effect.buff)
    ensureEffectIds(item.effect.teamBuff)
  } else if (resource === "drive-disc-sets") {
    item.name ??= { zhCN: "" }
    item.images ??= { icon: "", source: "" }
    item.sources ??= []
    item.twoPiece ??= null
    item.fourPiece ??= null
    if (item.fourPiece) {
      item.fourPiece.effectText ??= { zhCN: "", en: "" }
      item.fourPiece.selfBuff ??= null
      item.fourPiece.teamBuff ??= null
    }
    ensureEffectIds(item.twoPiece)
    ensureEffectIds(item.fourPiece?.selfBuff)
    ensureEffectIds(item.fourPiece?.teamBuff)
  } else if (resource === "teammate-buffs" && Array.isArray(item.buffs)) {
    item.name ??= { zhCN: "" }
    item.attribute ??= ""
    item.specialty ??= ""
    item.images ??= { icon: "", source: "" }
    delete item.runtimeParameters
    item.buffs = item.buffs.map((buff: any) => prepareDraft(resource, buff))
  } else if (resource === "boss-buffs" && Array.isArray(item.encounters)) {
    item.name ??= { zhCN: "" }
    item.aliases ??= []
    item.images ??= { icon: "", source: "" }
    item.target ??= { defense: 952.8, weaknessElements: [], resistanceElements: [], resistanceOverrides: {} }
    item.target.weaknessElements ??= []
    item.target.resistanceElements ??= []
    item.target.resistanceOverrides ??= {}
    item.encounters = item.encounters.map((encounter: any) => prepareDraft(resource, encounter))
  } else if (["teammate-buffs", "field-buffs", "boss-buffs"].includes(resource)) {
    item.scope ??= "inCombat"
    item.description ??= { zhCN: "" }
    item.effects ??= []
    item.buffModifiers ??= []
    if (resource === "teammate-buffs") {
      item.source ??= { zhCN: "" }
      item.runtimeParameters ??= []
    }
    if (resource === "field-buffs") {
      item.name ??= { zhCN: "" }
      item.period ??= { modeId: "defense_v5", gameVersion: "3.0", phaseNo: 1 }
    }
    if (resource === "boss-buffs") {
      const isEncounter = Array.isArray(item.appearances)
        || item.enemyIntel !== undefined
        || item.playerBuffs !== undefined
        || item.playerDebuffs !== undefined
      if (isEncounter) {
        delete item.scope
        delete item.description
        delete item.effects
        delete item.buffModifiers
        delete item.mechanics
        delete item.scoreRules
        item.appearances ??= [{ modeId: "critical_assault", gameVersion: "3.0", phaseNo: 1, startDate: "", endDate: "" }]
        item.enemyIntel ??= { zhCN: "" }
        item.recommendedSpecialties ??= []
        item.playerBuffs ??= []
        item.playerDebuffs ??= []
        item.sources ??= []
        for (const group of [item.playerBuffs, item.playerDebuffs]) {
          group.forEach((entry: any) => {
            ensureId(entry, "boss_effect")
            entry.name ??= { zhCN: "" }
            entry.description ??= { zhCN: "" }
            entry.calculationStatus ??= "descriptiveOnly"
            entry.effects ??= []
            entry.buffModifiers ??= []
            ensureEffectIds(entry)
          })
        }
      }
    }
    ensureEffectIds(item)
  }
  return applySystemManagedMaintenanceFields(item)
}

function localizedName(name: string) {
  return { zhCN: name || "未命名" }
}

function blankEffectSet(scope = "inCombat") {
  return {
    scope,
    effects: [defaultArrayItem("effects")],
    buffModifiers: [],
  }
}

function blankSkillCategory() {
  return {
    id: internalId("skill_category"),
    name: localizedName("新技能大类"),
    levelScale: "skill",
    levelRange: { min: 1, max: 12, default: 12 },
    moves: [defaultArrayItem("moves")],
  }
}

export function blankRecord(resource: ResourceValue, catalog: any, options: CreateOptions = {}): any {
  const name = options.name?.trim() || "未命名"
  if (resource === "agents") {
    return prepareDraft(resource, {
      name: localizedName(name), rarity: "S", attribute: "physical", damageElement: "physical", specialty: "attack",
      attackTypes: [], faction: "", images: { portrait: "", source: "" },
      level60: { hpBase: 1, atkBase: 1, defBase: 1, critRate: 5, critDmg: 50, impact: 0, anomalyProficiency: 0, anomalyMastery: 0, energyRegen: 120, penRatio: 0 },
      combatBuffs: { corePassive: null, additionalAbility: null, skillBuffs: [], cinemaBuffs: [] },
      preferredDriveDiscs: { defaultSetIds: [], defaultTwoPieceSetIds: [], defaultFourPieceBuffRuntimeInputs: {}, mainStatLimits: { 4: [], 5: [], 6: [] } }, importantSubStats: [], importantPanelStats: [], skillGroups: [], defaultCalculationConfig: null,
      potentialVision: null,
      sources: [], verification: {}, hidden: false,
    })
  }
  if (resource === "agent-skills") {
    return prepareDraft(resource, { agentId: options.agentId ?? catalog?.agents?.agents?.[0]?.id ?? "", name: localizedName(name), categories: [blankSkillCategory()], sources: [], verification: {} })
  }
  if (resource === "w-engines") {
    return prepareDraft(resource, {
      name: localizedName(name), rarity: "S", specialty: "attack", attribute: "physical", images: { icon: "", source: "" },
      level60: { atkBase: 1, advancedStat: { stat: "critDmg", value: 1, mode: "flat" } },
      modification: { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
      effect: { name: localizedName("新音擎效果"), requirement: { specialty: "attack" }, description: localizedName("待填写"), selfBuff: null, teamBuff: null },
      sources: [], verification: {}, hidden: false,
    })
  }
  if (resource === "drive-disc-sets") {
    return prepareDraft(resource, { name: localizedName(name), images: { icon: "", source: "" }, sources: [], twoPiece: null, fourPiece: null, hidden: false })
  }
  if (resource === "anomaly-effects") {
    return options.anomalyType === "disorder"
      ? { maintenanceType: "disorder", settlementType: "disorder", label: localizedName(name), element: "physical", fixedMultiplier: 4.5, tickMultiplier: 0, tickIntervalSeconds: 1, defaultDurationSeconds: 10 }
      : options.anomalyType === "turbulence"
        ? { maintenanceType: "turbulence", settlementType: "turbulence", label: localizedName(name), element: "physical", sourceAnomalyEffect: "assault", fixedMultiplier: 8, tickMultiplier: 0.075, tickIntervalSeconds: 1, defaultDurationSeconds: 10 }
      : { maintenanceType: "anomaly", settlementType: "attribute", label: localizedName(name), element: "physical", baseMultiplier: 1, defaultProcCount: 1 }
  }
  if (resource === "teammate-buffs") {
    const teammate = options.teammateMode === "existing"
      ? deepClone((catalog?.combatBuffs?.teammates ?? []).find((item: any) => item.id === options.teammateId) ?? {})
      : { name: localizedName(name), attribute: "", specialty: "", images: { icon: "", source: "" }, buffs: [] }
    teammate.id ||= internalId("teammate")
    teammate.buffs ??= []
    teammate.buffs.push(prepareDraft(resource, {
      id: internalId("buff"), source: localizedName("新 Buff"), description: localizedName("待填写"), scope: "inCombat",
      effects: [defaultArrayItem("effects")], buffModifiers: [], hidden: false,
    }))
    return teammate
  }
  if (resource === "field-buffs") {
    return prepareDraft(resource, {
      sourceType: "field", scope: "inCombat",
      period: { modeId: options.modeId ?? "defense_v5", gameVersion: options.gameVersion ?? "3.0", phaseNo: options.phaseNo ?? 1, phaseName: localizedName(`第 ${options.phaseNo ?? 1} 期`) },
      name: localizedName(name), source: localizedName("场地效果"), sourcePeriod: localizedName(""), description: localizedName("待填写"),
      effects: [defaultArrayItem("effects")], buffModifiers: [], hidden: false,
    })
  }
  const existingBoss = options.bossMode === "existing"
    ? deepClone((catalog?.bosses?.bosses ?? []).find((item: any) => item.id === options.bossId) ?? {})
    : {
        id: internalId("boss"),
        name: localizedName(name),
        aliases: [],
        images: { icon: "", source: "" },
        target: { defense: 952.8, weaknessElements: [], resistanceElements: [], resistanceOverrides: {} },
        encounters: [],
        hidden: false,
      }
  existingBoss.encounters ??= []
  existingBoss.encounters.push({
    id: internalId("boss_encounter"),
    appearances: [{ modeId: "critical_assault", gameVersion: "3.0", phaseNo: 1, startDate: "", endDate: "" }],
    enemyIntel: localizedName("待填写"),
    recommendedSpecialties: [],
    playerBuffs: [],
    playerDebuffs: [],
    sources: [],
    hidden: false,
  })
  return prepareDraft(resource, existingBoss)
}

export function defaultValueForPath(path: string): any {
  const key = path.split(".").at(-1) ?? ""
  if (["corePassive", "additionalAbility", "selfBuff", "teamBuff", "buff"].includes(key)) return blankEffectSet("inCombat")
  if (key === "twoPiece") return { effects: [defaultArrayItem("effects")] }
  if (key === "fourPiece") return { effectText: localizedName("待填写"), selfBuff: blankEffectSet("inCombat"), teamBuff: null }
  if (key === "defaultCalculationConfig") return { mode: "custom", name: localizedName("默认方案"), events: [defaultArrayItem("events")] }
  return {}
}

export function defaultArrayItem(path: string, parent?: any): any {
  const key = path.split(".").at(-1) ?? path
  if (key === "effects") return { id: internalId("effect"), type: "fixed", target: { kind: "default" }, stat: "atkFlat", mode: "flat", value: 1 }
  if (key === "buffModifiers") return { id: internalId("modifier"), operation: "multiplyResolvedValue", factor: 1, targetBuffIds: [], targetEffectIds: [], label: localizedName("") }
  if (key === "skillBuffs") return { id: internalId("skill_buff"), name: localizedName("新技能 Buff"), description: localizedName(""), scope: "inCombat", defaultChecked: false, sourceSkillRef: { agentSkillId: "", categoryId: "", moveId: "" }, effects: [], buffModifiers: [] }
  if (key === "cinemaBuffs") return { cinemaLevel: Math.min(6, (parent?.length ?? 0) + 1), cinemaName: localizedName("新影画"), description: localizedName("待填写"), scope: "inCombat", defaultChecked: false, effects: [defaultArrayItem("effects")], buffModifiers: [] }
  if (key === "categories") return blankSkillCategory()
  if (key === "moves") return { id: internalId("skill_move"), name: localizedName("新招式"), skillType: "basic", skillTags: [], damageElement: "physical", rows: [defaultArrayItem("rows")] }
  if (key === "rows") return { id: internalId("skill_row"), label: localizedName("新倍率行"), kind: "damageMultiplier", values: [0] }
  if (key === "skillGroups") return { id: internalId("skill_group"), name: localizedName("新技能组"), description: localizedName(""), ...SYSTEM_MANAGED_SKILL_GROUP_COUNTS, events: [defaultArrayItem("events")] }
  if (key === "events") return { id: internalId("event"), kind: "direct", count: 1, critMode: "expected", skillMultiplier: 100, damageElement: "physical" }
  if (key === "variants") return { cinemaLevel: 1, name: localizedName("影画方案"), mode: "custom", events: [defaultArrayItem("events")] }
  if (key === "potentialVariants") return { minPotentialLevel: 1, maxPotentialLevel: 6, cinemaLevel: 0, name: localizedName("潜能方案"), mode: "custom", events: [defaultArrayItem("events")], variants: [] }
  if (key === "skillTargets") return {}
  if (key === "values") return 0
  return ""
}

export function cloneForCreate(resource: ResourceValue, input: any): any {
  const item = deepClone(input)
  const replacements = new Map<string, string>()
  const ownedKeys = new Set(["id"])
  const internalReferenceKeys = new Set(["selectedEventId", "skillGroupId", "sourceEffectId"])
  const internalReferenceListKeys = new Set(["targetBuffIds", "targetEffectIds", "pairedCritDmgEffectIds"])
  if (resource === "agents") {
    internalReferenceKeys.add("mechanismId")
    internalReferenceKeys.add("targetMechanismId")
    internalReferenceKeys.add("effectId")
  }
  function remap(value: any, path = "") {
    if (Array.isArray(value)) {
      value.forEach((entry, index) => remap(entry, `${path}[${index}]`))
      return
    }
    if (!value || typeof value !== "object") return
    for (const [key, child] of Object.entries(value)) {
      if (ownedKeys.has(key) && typeof child === "string" && child) {
        const prefix = child.split(/[_.-]/)[0] || "item"
        const next = replacements.get(child) ?? internalId(prefix)
        replacements.set(child, next)
        value[key] = next
      } else if (key === "stackGroup" && typeof child === "string" && child) {
        const next = replacements.get(child) ?? internalId("stack")
        replacements.set(child, next)
        value[key] = next
      } else if (resource === "agents" && (key === "effectIds" || key === "modifierIds") && child && typeof child === "object") {
        for (const oldId of Object.values(child)) {
          if (typeof oldId === "string" && !replacements.has(oldId)) {
            replacements.set(oldId, internalId(key === "effectIds" ? "effect" : "modifier"))
          }
        }
      } else {
        remap(child, path ? `${path}.${key}` : key)
      }
    }
  }
  remap(item)
  function rewrite(value: any, parentKey = "") {
    if (Array.isArray(value)) {
      for (let index = 0; index < value.length; index += 1) {
        if (internalReferenceListKeys.has(parentKey) && typeof value[index] === "string" && replacements.has(value[index])) value[index] = replacements.get(value[index])
        else rewrite(value[index], parentKey)
      }
    } else if (value && typeof value === "object") {
      for (const [key, child] of Object.entries(value)) {
        if (resource === "agents" && (key === "effectIds" || key === "modifierIds") && child && typeof child === "object") {
          // A template's IDs are regenerated. Keep each mapping attached to its new definition.
          value[key] = Object.fromEntries(Object.entries(child).map(([templateId, oldId]) =>
            [replacements.get(templateId) ?? templateId, replacements.get(String(oldId)) ?? oldId]))
        } else if (internalReferenceKeys.has(key) && typeof child === "string" && replacements.has(child)) value[key] = replacements.get(child)
        else rewrite(child, key)
      }
    }
  }
  rewrite(item)
  if (resource !== "teammate-buffs" && resource !== "field-buffs" && (resource !== "boss-buffs" || !Array.isArray(item.appearances))) delete item.id
  return prepareDraft(resource, item)
}

export function fieldLabel(key: string): string {
  return FIELD_LABELS[key] ?? key.replace(/([a-z])([A-Z])/g, "$1 $2")
}

export function displayLabelForRecord(resource: ResourceValue, item: any): string {
  if (!item) return "未选择资料"
  if (resource === "teammate-buffs") return textOf(item.name) || "未命名队友"
  if (resource === "anomaly-effects") return textOf(item.label) || "未命名异常"
  if (resource === "boss-buffs") return textOf(item.name ?? item.bossName) || "未命名 Boss"
  return textOf(item.name) || textOf(item.source) || "未命名条目"
}

export function displayMetaForRecord(resource: ResourceValue, item: any): string {
  if (!item) return ""
  if (resource === "agents") return [ENUM_OPTIONS.attribute.find(entry => entry.value === item.attribute)?.label, ENUM_OPTIONS.specialty.find(entry => entry.value === item.specialty)?.label, item.rarity].filter(Boolean).join(" · ")
  if (resource === "agent-skills") return `${item.categories?.length ?? 0} 个技能大类`
  if (resource === "w-engines") return [item.rarity, ENUM_OPTIONS.specialty.find(entry => entry.value === item.specialty)?.label].filter(Boolean).join(" · ")
  if (resource === "drive-disc-sets") return [item.twoPiece ? "2 件套" : "", item.fourPiece ? "4 件套" : ""].filter(Boolean).join(" · ")
  if (resource === "anomaly-effects") return `${item.settlementType === "disorder" ? "紊乱" : item.settlementType === "turbulence" ? "乱流" : "属性异常"} · ${ENUM_OPTIONS.element.find(entry => entry.value === item.element)?.label ?? item.element}`
  if (resource === "teammate-buffs") return [
    ENUM_OPTIONS.attribute.find(entry => entry.value === item.attribute)?.label,
    ENUM_OPTIONS.specialty.find(entry => entry.value === item.specialty)?.label,
    `${item.buffs?.length ?? 0} 个 Buff`,
  ].filter(Boolean).join(" · ")
  if (resource === "field-buffs") return [textOf(item.source), item.period?.gameVersion ? `${item.period.gameVersion} 版本` : "", item.period?.phaseNo ? `第 ${item.period.phaseNo} 期` : ""].filter(Boolean).join(" · ")
  if (resource === "boss-buffs") return `${item.encounters?.length ?? 0} 个敌情版本`
  return [textOf(item.bossSource), textOf(item.sourcePeriod)].filter(Boolean).join(" · ")
}

export function searchableText(resource: ResourceValue, item: any): string {
  const visible = [displayLabelForRecord(resource, item), displayMetaForRecord(resource, item), textOf(item.description)]
  if (resource === "teammate-buffs") visible.push(...(item.buffs ?? []).flatMap((buff: any) => [textOf(buff.source), textOf(buff.description)]))
  if (resource === "boss-buffs") visible.push(...(item.aliases ?? []), ...(item.encounters ?? []).map((encounter: any) => textOf(encounter.enemyIntel)))
  return visible.filter(Boolean).join(" ").toLowerCase()
}

function formatPreviewPriorityRule(rule: any, sharedMechanisms: any[]): string {
  if (!rule || typeof rule !== "object") return ""
  if (rule.type === "output") return "当前计算目标输出最高"
  const statText = outOfCombatPriorityStatLabel(rule.stat)
  if (rule.type === "maximize") return `${statText} 越高越好`
  if (rule.type === "reach") {
    if (rule.targetSource?.kind === "mechanismCap") {
      const mechId = String(rule.targetSource.mechanismId ?? "")
      const found = sharedMechanisms.find((item: any) => item?.id === mechId)
      const mechName = textOf(found?.name) || "未知共享机制"
      return `${statText} 优先达到（随机制：${mechName}）`
    }
    const value = Number(rule.value)
    if (Number.isFinite(value)) {
      const unit = isPercentPanelStat(String(rule.stat ?? "")) ? "%" : ""
      return `${statText} 优先达到 ${value}${unit}`
    }
    return `${statText} 优先达到`
  }
  return ""
}

function formatPreviewObjectiveMode(mode: unknown): string {
  if (mode === "damage") return "伤害优先"
  if (mode === "priority") return "属性优先"
  return String(mode ?? "")
}

export function maskedPreview(value: any, driveDiscSets: any[] = [], sharedMechanisms?: any[]): any {
  const mechanisms = Array.isArray(sharedMechanisms)
    ? sharedMechanisms
    : (value && typeof value === "object" && !Array.isArray(value) && Array.isArray(value.combatBuffs?.sharedMechanisms)
        ? value.combatBuffs.sharedMechanisms
        : [])
  if (Array.isArray(value)) return value.map(item => maskedPreview(item, driveDiscSets, mechanisms))
  if (!value || typeof value !== "object") return value
  const nextMechanisms = Array.isArray(value.combatBuffs?.sharedMechanisms)
    ? value.combatBuffs.sharedMechanisms
    : mechanisms
  const discPreferenceFields = ["defaultSetIds", "defaultTwoPieceSetIds", "defaultFourPieceBuffRuntimeInputs"]
  return Object.fromEntries(Object.entries(value)
    .filter(([key]) => discPreferenceFields.includes(key) || (!key.startsWith("_")
      && key !== "id"
      && !key.endsWith("Id")
      && !key.endsWith("Ids")
      && key !== "moveIdPrefixes"
      && key !== "mechanismRef"
      && key !== "stackGroup"
      && key !== "defaultCount"
      && key !== "minCount"
      && key !== "maxCount"
      && key !== "step"
      && key !== "authoredCountRange"
      && key !== "maintenanceType"))
    .map(([key, child]) => key === "defaultObjectiveMode"
      ? [fieldLabel(key), formatPreviewObjectiveMode(child)]
      : key === "optimizationPriorities"
        ? [fieldLabel(key), (Array.isArray(child) ? child : []).map(rule => formatPreviewPriorityRule(rule, nextMechanisms)).filter(Boolean)]
      : key === "defaultFourPieceBuffRuntimeInputs"
      ? [fieldLabel(key), maskedPreview(child, driveDiscSets, nextMechanisms)]
      : discPreferenceFields.includes(key)
        ? [fieldLabel(key), (Array.isArray(child) ? child : []).map(id => textOf(driveDiscSets.find(set => set.id === id)?.name) || "未知套装")]
      : key === "coverage" && child && typeof child === "object"
      ? [key, { default: `${Number((Number((child as any).default ?? 1) * 100).toFixed(2))}%` }]
      : [key, maskedPreview(child, driveDiscSets, nextMechanisms)]))
}
