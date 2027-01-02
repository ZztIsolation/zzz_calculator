// 已规范化的工作台数据。导入文件、旧存档和外部消息仍需在各自入口检查。
import type { DAMAGE_ELEMENT_SHORT_LABELS, DAMAGE_KIND_LABELS, DISORDER_TYPES, LUMIFLUX_DAMAGE_ELEMENT, SPECIALTY_LABELS, TEAMMATE_ABILITY_LABELS } from "@core/combatDefinitions.js"
import type { BuffPickerState } from "@/calculation/teammateState"

export type Specialty = keyof typeof SPECIALTY_LABELS
export type DamageElement = keyof typeof DAMAGE_ELEMENT_SHORT_LABELS
export type ResistanceElement = Exclude<DamageElement, typeof LUMIFLUX_DAMAGE_ELEMENT>
export type DamageKind = keyof typeof DAMAGE_KIND_LABELS
export const DISC_MODES = ["manual", "loadout", "optimized"] as const
export type DiscMode = typeof DISC_MODES[number]
export type SkillLevels = Record<string, number>

export interface TargetConfig {
  presetId: string
  defense: number
  levelCoefficient: number
  stunMultiplierPercent: number
  resistanceByElement: Record<string, number>
}

export interface SkillRef {
  agentSkillId: string
  categoryId: string
  moveId: string
  rowId: string
  level?: number
}

export interface DamageEvent {
  id: string
  kind: DamageKind
  count?: number
  stunned?: boolean
  damageElement?: DamageElement
  skillRef?: SkillRef
  skillMultiplier?: number
  critMode?: string
  settlementType?: "attribute" | "disorder" | "turbulence" | "release" | "luminescence"
  disorderType?: typeof DISORDER_TYPES[number]
  anomalyEffect?: string
  elapsedSeconds?: number
  teammateAttack?: number | null
  luminescenceDamageSharePct?: number | null
  [field: string]: unknown
}

export interface SkillGroupRef {
  kind: "skillGroup"
  id: string
  skillGroupId: string
  count: number
  stunned: boolean
}

export interface DamageConfig {
  mode: "single" | "adminDefault" | "custom" | "sheer" | "sharp" | "anomaly"
  selectedEventId: string
  events: (DamageEvent | SkillGroupRef)[]
  agentLevel: number
  skillLevelsByCategory: SkillLevels
}

export interface EffectRule {
  id?: string
  type?: string
  stat?: string
  value?: number
  requirement?: {
    team?: { specialty: Specialty; minimum: number }
    specialty?: Specialty
    [field: string]: unknown
  }
  [field: string]: unknown
}

export interface CombatBuff {
  id: string
  cinemaLevel?: number
  abilityType?: keyof typeof TEAMMATE_ABILITY_LABELS
  sourceType?: string
  sourceKind?: string
  effects?: EffectRule[]
  [field: string]: unknown
}

export interface BuffRuntime {
  enabled?: boolean
  coverage?: number
  parameters?: Record<string, unknown>
  effects?: Record<string, { enabled?: boolean; coverage?: number; sourceValue?: number; [field: string]: unknown }>
  [field: string]: unknown
}
export type RuntimeInputs = Record<string, BuffRuntime>

interface CatalogEntry {
  id: string
  name?: { zhCN?: string; en?: string }
  images?: Record<string, string>
  hidden?: boolean
  [field: string]: unknown
}
export interface CatalogAgent extends CatalogEntry {
  specialty?: Specialty
  coreSkill?: { levels?: { level: string; label?: { zhCN?: string; en?: string } }[] }
  defaultTeammates?: unknown[]
  potentialVision?: { defaultLevel?: number; maxLevel?: number; levels?: unknown[] } | null
  attribute?: string
  damageElement?: DamageElement
  importantSubStats?: string[]
  importantPanelStats?: string[]
  defaultCalculationConfig?: Partial<DamageConfig> | null
  preferredDriveDiscs?: { mainStatLimits?: Record<string, string[]>; [field: string]: unknown }
}

interface SkillCatalog extends CatalogEntry {
  agentId?: string
  categories?: { id: string; moves: { id: string; rows: { id: string }[] }[] }[]
}

interface WEngine extends CatalogEntry {
  specialty?: Specialty
  modification?: { minLevel?: number; maxLevel?: number; defaultLevel?: number }
}

interface CatalogLists {
  defaultAgentId?: string | null
  agents: CatalogAgent[]
  agentSkills: SkillCatalog[]
  wEngines: WEngine[]
  driveDiscSets: CatalogEntry[]
  combatBuffs: CombatBuff[]
  fieldCombatBuffs: CombatBuff[]
  bossCombatBuffs: CombatBuff[]
  teammateCombatBuffGroups: (CatalogEntry & { specialty?: Specialty; buffs?: CombatBuff[] })[]
  displayAgents: CatalogAgent[]
  displayWEngines: WEngine[]
  displayDriveDiscSets: CatalogEntry[]
  displayTeammateCombatBuffGroups?: CatalogEntry[]
  statRules: {
    statDisplay?: Record<string, unknown>
    driveDisc?: {
      mainStatPools?: Record<string, string[]>
      subStatPool?: string[]
      sRankSubStatBaseStep?: Record<string, number>
    }
  }
}

export interface Catalog extends CatalogLists {
  gameIdIndex?: object
  agentsMap: Map<string, CatalogAgent>
  wEnginesMap: Map<string, WEngine>
  driveDiscSetsMap: Map<string, CatalogEntry>
  combatBuffsMap: Map<string, CombatBuff>
  examples: Record<string, { input: Partial<CalculationInput> }>
}

export interface CatalogMeta extends CatalogLists {
  displayAgentSkills: SkillCatalog[]
  damageTargetPresets: { id: string; defense: number; name: { zhCN: string } }[]
}

export interface EquippedDisc {
  id?: string | number
  partition: number
  setId: string
  mainStat?: { stat: string; value: number; mode?: string }
  subStats?: { stat: string; value: number; mode?: string }[]
}

interface CharacterSelection {
  agentId: string
  agentLevel: number
  coreSkillLevel: string | number
  cinemaLevel: number
  potentialLevel: number
  wEngineId: string
  wEngineLevel: number
  wEngineModificationLevel: number
}

export interface BuildConfig extends CharacterSelection {
  skillLevels: SkillLevels
  selectedBuffIds: string[]
  addedBuffs: CombatBuff[]
  runtimeInputs: RuntimeInputs
  manuallyUncheckedDefaultBuffIds: string[]
  buffPickerState: BuffPickerState | null
  targetConfig: TargetConfig
  damageConfig: DamageConfig
}

export interface BuildSnapshot extends BuildConfig {
  ownerId: string
  selectedLoadoutId: string
  selectedOptimizedRank: number
  lastAnomalySourceSnapshot: AnomalySourceSnapshot | null
  discMode: DiscMode
  manualDriveDiscIdsBySlot: Record<string, string>
  janeFrenzySplitVersion: number
  zhaoAdditionalSplitVersion: number
}

export interface CombatInput {
  activeBuffIds: string[]
  teammateIds?: string[]
  teammateCinemaLevels?: Record<string, number>
  teammateDriveDiscSetIds: string[]
  manualStats: { stat: string; value: number }[]
  manualEffects: EffectRule[]
  runtimeInputs: RuntimeInputs
  wEngineTeamModificationLevels: Record<string, number>
}

// 技能组在进入普通计算、方案比较和优化之前展开。
export interface CalculationInput extends CharacterSelection {
  driveDiscs: EquippedDisc[]
  combatBuffs: CombatInput
  damage: Omit<DamageConfig, "events" | "selectedEventId"> & {
    selectedEventId: string | null
    events: DamageEvent[]
    target: TargetConfig
  }
  label: string
}

export type Panel = Record<string, number>
export interface AnomalySourceSnapshot {
  schemaVersion: number
  agentId: string
  agentLevel: number
  capturedAt: string
  sourceConfigHash: string
  panel: Panel
  outOfCombatPanel: Panel
  buffTotals: Record<string, unknown>
}

export interface OutOfCombatResult {
  panel: Panel
  base: Panel
  rawPanel: Panel
  bonusTotals: Record<string, unknown>
}

export interface CalculationResult {
  outOfCombat: OutOfCombatResult
  inCombat: {
    panel: Panel
    buffTotals: Record<string, unknown>
    activeEffects: unknown[]
    ignoredEffects: unknown[]
  }
  damage: {
    selectedEventId: string | null
    finalDamage: number
    totalFinalDamage: number
    objectiveKind?: string
    score?: number
    scoreSuffix?: string
    events: {
      id: string
      finalDamage: number
      input: DamageEvent
      whiteBoxRows: unknown[]
      settlementType?: string
      luminescence?: { luminescenceDamageMultiplier?: number; teamAnomalyDamageMultiplier?: number }
    }[]
    whiteBoxRows: unknown[]
  }
}
