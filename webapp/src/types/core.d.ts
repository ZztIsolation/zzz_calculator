declare module "@runtime/catalog-loader.js" {
  export function loadCatalog(): Promise<import("@/types/calculation").Catalog>
  export function loadMeta(): Promise<import("@/types/calculation").CatalogMeta>
  export function invalidateCatalogCache(): void
}

declare module "@core/calculator-core.js" {
  import type { CalculationInput, CalculationResult, Catalog, CatalogMeta, OutOfCombatResult, Panel } from "@/types/calculation"
  export function resolveAnomalyCritForEvent(event: object, bonusTotals?: object, panel?: Panel, outOfCombatPanel?: Panel, upperBoundRounding?: boolean): { available: boolean; multiplier: number }
  export function buildMeta(catalog: Catalog): CatalogMeta
  export function normalizeCatalog(catalog: object): Catalog
  export function normalizeCatalogPayload(payload?: object): Catalog
  export function toWireCatalog(catalog: Catalog): Record<string, unknown>
  export function calculateOutOfCombatPanel(catalog: Catalog, input: CalculationInput): OutOfCombatResult
  export function calculateInCombatPanel(catalog: Catalog, input: CalculationInput): CalculationResult
  export function createInCombatPanelCalculator(catalog: Catalog, input: CalculationInput, options?: object): {
    calculate(driveDiscs?: CalculationInput["driveDiscs"], options?: { round?: boolean }): CalculationResult
    scoreOnlyFromDiscs(driveDiscs: CalculationInput["driveDiscs"]): { finalDamage: number; outOfCombatPanel: Panel }
  }
  export function resolvePreparedPanelBaseContext(catalog: Catalog, input: CalculationInput): object
  export function ceilPanelStatInteger(value: unknown): number
  export function floorPanelStatInteger(value: unknown): number
  export function ceilDamageDisplayInteger(value: unknown): number | null
  export function damageModifierAppliesTo(modifier?: any, event?: any): boolean
  export function isTeamAnomalyDamageModifier(modifier?: any): boolean
  export function hasCombatTwoPieceEffect(set?: any): boolean
}

declare module "@core/customPanel-core.js" {
  export const CUSTOM_PANEL_PERCENT_KEYS: Set<string>
  export const CUSTOM_PANEL_ELEMENT_DMG_KEYS: readonly string[]
  export const CUSTOM_PANEL_STAT_KEYS: readonly string[]
  export function customPanelValuesFromOutOfCombatPanel(outPanel?: Record<string, any>): Record<string, number>
  export function defaultCustomPanelValues(catalog: any, input?: any): Record<string, number>
  export function normalizeCustomPanelValues(rawValues?: Record<string, any>, fallbackValues?: Record<string, any>): Record<string, number>
  export function normalizeCustomMainStats(rawMainStats?: Record<string, any>): Record<string, string>
  export function buildCustomSetCounts(config?: { fourPieceSetId?: string; twoPieceSetId?: string }): Map<string, number>
  export function activeCustomFourPieceBuffIds(catalog: any, fourPieceSetId?: string): string[]
  export function buildCustomCombatInput(catalog: any, baseInput?: any, customConfig?: any): any
  export function validateCustomPanelValues(catalog: any, input?: any, customPanel?: Record<string, any>): {
    valid: boolean
    errors: Array<{ stat: string; reason: string }>
    warnings: Array<{ stat: string; value: number; baseline: number }>
    baseline: Record<string, number>
  }
  export function createCustomPanelCalculator(catalog: any, input?: any): {
    baseContext: any
    setCounts: Map<string, number>
    normalizedValues: Record<string, number>
    baseOutOfCombat: any
    preparedInput: any
    buildOutOfCombat(statDelta?: any, options?: any): any
    calculate(options?: any): any
    scoreWithDelta(statDelta?: any, options?: any): any
  }
  export function calculateCustomPanelInCombat(catalog: any, input?: any, options?: any): any
  export function analyzeCustomPanel(catalog: any, input?: any, options?: any): any
}

declare module "@core/sharpDamage.js" {
  export type SharpCritMode = "expected" | "nonCrit" | "sharpCrit" | "lacerationCrit"
  export interface SharpDamageProfile {
    id: "armorer"
    basisStat: "def"
    baseLacerationDmgPct: number
    critRateCapPct: number
    initialCritDmgToCritRateRatio: number
  }
  export interface SharpDamageEvent {
    kind: "sharp"
    skillRef?: Record<string, string | number>
    skillMultiplier?: number
    damageElement?: string
    critMode: SharpCritMode
    count: number
    stunned: boolean
  }
  export const ARMORER_SHARP_PROFILE: SharpDamageProfile
  export const SHARP_CRIT_MODES: readonly SharpCritMode[]
  export function normalizeSharpCritMode(value?: any): SharpCritMode
  export function normalizeSharpDamageEvent(event?: any, options?: any): any
  export function sharpOutOfCombatCritRate(options?: any): any
  export function sharpEffectiveCritRate(options?: any): any
  export function sharpLacerationDamage(options?: any): any
  export function sharpCritBreakdown(options?: any): any
  export function sharpDamageMultiplierForMode(breakdown?: any, mode?: SharpCritMode): number
  export function sharpDamageValue(options?: any): any
  export function sharpDamageVariants(options?: any): any
  export function sharpStatDependencies(event?: any, options?: any): string[]
  export function sharpWhiteBoxRows(options?: any): any[]
  export function isSharpDamageEvent(event?: any): boolean
}

declare module "@core/effectFormula.js" {
  export const IN_COMBAT_FORMULA_SOURCE_STATS: readonly string[]
  export const IN_COMBAT_FORMULA_SOURCE_TYPES: readonly string[]
  export function isAllowedInCombatFormulaOutput(rule?: any, sourceType?: string): boolean
  export function isInCombatFormulaRule(rule?: any): boolean
  export function isOutOfCombatFormulaRule(rule?: any): boolean
  export function isAllowedInCombatFormulaSourceStat(stat?: unknown): boolean
  export function isAllowedInCombatFormulaSourceType(sourceType?: unknown): boolean
  export function formulaSourceValue(rule?: any, panel?: any): any
  export function formulaParameterDefaults(rule?: any): Record<string, number>
  export function formulaParameterNames(rule?: any): string[]
  export function formulaParameterValues(rule?: any): Record<string, number>
  export function formulaParameterModificationValues(rule?: any): Record<string, number[]>
  export function materializeFormulaRuleForModificationLevel(rule?: any, level?: unknown, minLevel?: unknown): any
  export function evaluateInCombatFormulaRule(rule?: any, panel?: any): any
  export function migrateLegacySharpOverflowEffect(effect?: any): any
  export function migrateLegacyBloodMarrowWEngine(wEngine?: any): any
}

declare module "@core/damageEventMultipliers.js" {
  export function disorderElapsedStepSeconds(event?: any, catalog?: any): number
  export function turbulenceElapsedStepSeconds(event?: any, catalog?: any): number
  export function normalizeElapsedSeconds(value: unknown, durationSeconds?: number, stepSeconds?: number): number
  export function normalizeDamageScale(event?: any): number
  export function disorderBaseMultiplier(effect?: any, elapsedSeconds?: unknown, durationBonusSeconds?: unknown): { baseDuration: number, durationBonus: number, duration: number, elapsed: number, remaining: number, tickIntervalSeconds: number, tickCount: number, baseMultiplier: number }
  export function turbulenceBaseMultiplier(effect?: any, elapsedSeconds?: unknown, durationBonusSeconds?: unknown): { baseDuration: number, durationBonus: number, duration: number, elapsed: number, remaining: number, tickIntervalSeconds: number, tickCount: number, baseMultiplier: number }
  export function disorderMultiplierScale(type?: unknown, polarizedRatioPct?: unknown): number
  export function resolvePolarizedDisorderSkillRef(catalog?: any, agent?: any, skillRef?: any, options?: any): any
  export function resolveDamageEventMultiplier(event?: any, catalog?: any, releaseContext?: any): number | null
  export function disorderDurationSeconds(event?: any, catalog?: any, durationBonusSeconds?: unknown): number
}

declare module "@core/anomalyRelease.js" {
  export function isReleaseSettlement(event?: any): boolean
  export function anomalyReleaseProfiles(agent?: any, cinemaLevel?: number): any[]
  export function defaultAnomalyReleaseProfile(agent?: any, damageElement?: string, cinemaLevel?: number): any
  export function anomalyReleaseProfile(agent?: any, profileId?: string, damageElement?: string, cinemaLevel?: number): any
  export function isAriaReleaseSourceLocked(agent?: any): boolean
  export function isFioniReleaseSourceLocked(agent?: any): boolean
  export function isVelinaReleaseAgent(agent?: any): boolean
  export function velinaReleaseSourceId(event?: any): string
  export const VELINA_RELEASE_SOURCES: ReadonlyArray<{ value: string, label: string }>
  export function normalizeAnomalyReleaseEventForAgent(event?: any, agent?: any, options?: any): any
  export function resolveReleaseSkillRef(catalog: any, agent: any, skillRef?: any, options?: any): any
  export function evaluateReleaseExpression(node?: any, context?: any): any
  export function evaluateReleaseExpressionInterval(node?: any, context?: any): { min: number, max: number }
  export function evaluateAnomalyReleaseProfile(profile?: any, context?: any): any
  export function evaluateAnomalyReleaseProfileInterval(profile?: any, context?: any): any
  export function releaseFormulaStatDependencies(profile?: any): string[]
  export function validateAnomalyReleaseProfile(profile?: any): string[]
  import type { AnomalySourceSnapshot, Panel } from "@/types/calculation"
  export function normalizeAnomalySourceSnapshot(snapshot?: unknown): AnomalySourceSnapshot | null
  export function createAnomalySourceSnapshot(input: {
    agentId: string
    agentLevel: number
    outOfCombatPanel: Panel
    inCombatPanel: Panel
    buffTotals: Record<string, unknown>
    sourceConfigHash: string
    capturedAt?: string
  }): AnomalySourceSnapshot | null
}

declare module "@core/luminescence.js" {
  export type LuminescenceCoreLevel = "initial" | "A" | "B" | "C" | "D" | "E" | "F"
  export type LuminescenceObjectiveKind = "luminescenceTeamScore"
  export type LuminescenceDisplayObjectiveKind = LuminescenceObjectiveKind | "luminescenceScore"

  export interface LuminescenceEvent {
    id?: string
    kind: "anomaly"
    count?: number
    settlementType: "luminescence"
    triggerActorRef?: { agentId: string }
    teammateAttack: number
    luminescenceDamageSharePct: number
  }

  export interface LuminescenceEvaluationInput {
    id?: string
    label?: string
    kind?: "anomaly"
    settlementType?: "luminescence"
    triggerActorRef?: { agentId: string }
    teammateAttack?: number
    luminescenceDamageSharePct?: number
    danInitialAtk?: number
    danAnomalyProficiency?: number
    coreSkillLevel?: LuminescenceCoreLevel
    cinemaLevel?: number
    teamAnomalyDamageMultiplier?: number
    luminescenceDamageMultiplier?: number
  }

  export interface NormalizedLuminescenceEvent {
    id?: string
    label?: string
    kind: "anomaly"
    settlementType: "luminescence"
    triggerActorRef?: { agentId: string }
    teammateAttack: number
    luminescenceDamageSharePct: number
    danInitialAtk: number
    danAnomalyProficiency: number
    coreSkillLevel: LuminescenceCoreLevel
    cinemaLevel: number
    teamAnomalyDamageMultiplier: number
    luminescenceDamageMultiplier: number
    anomalyAgentCount: 3
    additionalAbilityActive: true
    objectiveKind: LuminescenceObjectiveKind
    scoreSuffix: "× k"
  }

  export interface LuminescenceScoreStatus {
    scalarReady: true
    objectiveKind: LuminescenceObjectiveKind
    scoreSuffix: "× k"
    dependencies: string[]
    reasons: string[]
    warnings: unknown[]
    teammateAttack: number
  }

  export interface LuminescenceFormulaValues {
    teammateAttack: number
    danInitialAtk: number
    danAnomalyProficiency: number
    shareRate: number
    sharedAttack: number
    sharedAttackCap: number
    attackPool: number
    baseConversionCoefficient: number
    cinemaTwoBonus: number
    proficiencyConversionRate: number
    proficiencyConversionBonus: number
    conversionCoefficient: number
    coreAlpha: number
    proficiencyMultiplier: number
    teamAnomalyDamageMultiplier: number
    teamAnomalyDamageBonus: number
    luminescenceDamageMultiplier: number
    luminescenceDamageBonus: number
    luminescenceExclusiveDamageBonus: number
    luminescenceDamageSharePct: number
    luminescenceDamageShare: number
    commonDamageFactor: number
    otherAnomalyFactor: number
    luminescenceFactor: number
    exclusiveLuminescenceFactor: number
    luminescenceRelativeDamageMultiplier: number
    luminescenceRelativeFactor: number
    weightedOtherAnomalyMultiplier?: number
    weightedExclusiveMultiplier?: number
    weightedTeamScoreMultiplier?: number
    referenceAnomalyProficiency?: number
    referenceProficiencyMultiplier?: number
    referenceLuminescenceDamageMultiplier?: number
    referenceLuminescenceFactor?: number
    referenceOtherAnomalyFactor?: number
    referenceFactorsExplicit?: boolean
    usesImplicitReference?: boolean
    referenceSource?: "frozenBuild" | "currentBuildFallback"
    otherAnomalyContribution?: number
    luminescenceContribution?: number
    weightedReferenceRatio?: number
    baseTeamFactor: number
    luminescenceExclusiveFactor: number
  }

  export interface LuminescenceFactors {
    event: NormalizedLuminescenceEvent
    formulaValues: LuminescenceFormulaValues
    teammateAttack: number
    danInitialAtk: number
    danAnomalyProficiency: number
    shareRate: number
    sharedAttack: number
    attackPool: number
    baseConversionCoefficient: number
    cinemaTwoBonus: number
    proficiencyConversionBonus: number
    conversionCoefficient: number
    alpha: number
    proficiencyMultiplier: number
    teamAnomalyDamageMultiplier: number
    teamAnomalyDamageBonus: number
    luminescenceDamageMultiplier: number
    luminescenceDamageBonus: number
    luminescenceExclusiveDamageBonus: number
    luminescenceDamageSharePct: number
    luminescenceDamageShare: number
    commonDamageFactor: number
    otherAnomalyFactor: number
    luminescenceFactor: number
    exclusiveLuminescenceFactor: number
    luminescenceRelativeDamageMultiplier: number
    luminescenceRelativeFactor: number
    baseTeamFactor: number
    luminescenceExclusiveFactor: number
  }

  export interface LuminescenceScoreResult extends LuminescenceScoreStatus, LuminescenceFactors {
    score: number
    damage: number
    finalDamage: number
    complete: true
    modelKind: "referenceCalibrated" | "geometricShare"
    weightedOtherAnomalyMultiplier: number
    weightedExclusiveMultiplier: number
    weightedTeamScoreMultiplier: number
    scoreBeforeLuminescenceDamageMultiplier: number
    referenceLuminescenceFactor?: number
    referenceOtherAnomalyFactor?: number
    referenceFactors?: LuminescenceReferenceFactors
    otherAnomalyRatio?: number
    luminescenceRatio?: number
    weightedReferenceRatio?: number
    weightedLuminescenceFactor?: number
    referenceAnomalyProficiency?: number
    referenceProficiencyMultiplier?: number
    referenceLuminescenceDamageMultiplier?: number
    referenceFactorsExplicit?: boolean
    usesImplicitReference?: boolean
    referenceSource?: "frozenBuild" | "currentBuildFallback"
    otherAnomalyContribution?: number
    luminescenceContribution?: number
  }

  export interface LuminescenceReferenceFactors {
    otherAnomalyFactor: number
    luminescenceFactor: number
  }

  export interface LuminescenceModelComparison {
    candidateId?: string
    constantShareRelativeScore: number
    referenceCalibratedRelativeScore: number
    relativeDifference: number
    differencePercent: number
    baseRatio: number
    otherAnomalyRatio: number
    luminescenceRatio: number
    luminescenceDamageSharePct: number
  }

  export interface LuminescenceModelRankingEntry {
    candidateIndex: number
    candidateId?: string
    relativeScore: number
    rank: number
  }

  export interface LuminescenceModelRankDifference {
    candidateIndex: number
    candidateId?: string
    constantShareRank: number
    referenceCalibratedRank: number
    rankDifference: number
  }

  export interface LuminescenceRankedModelComparison extends LuminescenceModelComparison, LuminescenceModelRankDifference {}

  export interface LuminescenceModelComparisonSet {
    candidates: LuminescenceRankedModelComparison[]
    constantShareRanking: LuminescenceModelRankingEntry[]
    referenceCalibratedRanking: LuminescenceModelRankingEntry[]
    rankingDifferences: LuminescenceModelRankDifference[]
    hasRankingDifference: boolean
  }

  export const LUMINESCENCE_SETTLEMENT_TYPE: "luminescence"
  export const LUMINESCENCE_OBJECTIVE_KIND: LuminescenceObjectiveKind
  export const LUMINESCENCE_SCORE_SUFFIX: "× k"
  export const LUMINESCENCE_DEFAULT_TEAMMATE_ATTACK: number
  export const LUMINESCENCE_DEFAULT_DAMAGE_SHARE_PCT: number
  export const LUMINESCENCE_SHARE_RATE: number
  export const LUMINESCENCE_SHARED_ATK_CAP: number
  export const LUMINESCENCE_CORE_ALPHA_BY_LEVEL: Readonly<Record<LuminescenceCoreLevel, number>>
  export const LUMINESCENCE_MOVE_IDS: Readonly<Record<string, string>>
  export const LUMINESCENCE_MOVE_REFS: Readonly<Record<string, string>>
  export const LUMINESCENCE_MOVE_MULTIPLIERS_PERCENT: Readonly<Record<string, readonly number[]>>
  export const LUMINESCENCE_MOVE_MULTIPLIER_METADATA: Readonly<Record<string, any>>
  export function isLuminescenceSettlement(event?: any): boolean
  export function parseLuminescenceCoreLevel(value?: any): LuminescenceCoreLevel | null
  export function resolveLuminescenceAlpha(coreSkillLevel?: LuminescenceCoreLevel): number
  export function parseLuminescenceMoveId(value?: any): string | null
  export function parseLuminescenceSkillLevel(value?: any): number | null
  export function resolveLuminescenceMoveMultiplierPercent(move?: any, level?: any): number
  export function resolveLuminescenceMoveMultiplier(move?: any, level?: any): number
  export function luminescenceMoveMultiplierSourceWarnings(move?: any, level?: any): any[]
  export function luminescenceShareRate(): number
  export function normalizeLuminescenceEvent(event?: LuminescenceEvaluationInput): NormalizedLuminescenceEvent
  export function luminescenceStatDependencies(event?: LuminescenceEvaluationInput): string[]
  export function luminescenceScoreStatus(event?: LuminescenceEvaluationInput): LuminescenceScoreStatus
  export function luminescenceScalarOptimizationStatus(event?: LuminescenceEvaluationInput): LuminescenceScoreStatus
  export function isLuminescenceScalarReady(event?: LuminescenceEvaluationInput): boolean
  export function evaluateLuminescenceFactors(event?: LuminescenceEvaluationInput): LuminescenceFactors
  export function evaluateGeometricShareTeamScore(event?: LuminescenceEvaluationInput): LuminescenceScoreResult
  export function evaluateConstantShareTeamScore(event?: LuminescenceEvaluationInput): LuminescenceScoreResult
  export function evaluateReferenceCalibratedTeamScore(event: LuminescenceEvaluationInput | undefined, referenceLuminescenceFactor: number | LuminescenceReferenceFactors): LuminescenceScoreResult
  export function compareLuminescenceTeamScoreModels(candidateEvent?: LuminescenceEvaluationInput, referenceEvent?: LuminescenceEvaluationInput): LuminescenceModelComparison
  export function compareLuminescenceTeamScoreModels(candidateEvents: LuminescenceEvaluationInput[], referenceEvent?: LuminescenceEvaluationInput): LuminescenceModelComparisonSet
  export function evaluateLuminescenceScore(event?: LuminescenceEvaluationInput): LuminescenceScoreResult
  export function evaluateLuminescence(event?: LuminescenceEvaluationInput): LuminescenceScoreResult
}

declare module "@core/sharedMechanism.js" {
  export const SHARED_MECHANISM_SKILL_LEVEL_COUNT: number
  export const ADD_FORMULA_PARAMETERS_OPERATION: "addFormulaParameters"
  export const FOLLOW_BUFF_COVERAGE_OPERATION: "followBuffCoverage"
  export const SCALE_FORMULA_PARAMETER_BY_COVERAGE_OPERATION: "scaleFormulaParameterByCoverage"
  export function usesSharedMechanism(buff?: any): boolean
  export function sharedMechanismsOf(agentOrCombatBuffs?: any): any[]
  export function findSharedMechanism(agent?: any, mechanismId?: string): any
  export function listSelfMechanismConsumers(agent?: any): Array<{ buff: any, buffId: string, slot: "corePassive" | "additionalAbility" | "cinemaBuffs" | "skillBuffs" }>
  export function inspectMechanismConsumerBindings(mechanism?: any, consumer?: any): string[]
  export function projectSelfMechanismBuff(agent: any, buff: any, mechanism: any, resolveConsumer?: (targetMechanismId: string) => any): any
  export function projectAgentSelfMechanismBuffs(agent: any): any
  export function projectTeammateMechanismBuff(group: any, buff: any, agents?: any[]): any
  export function projectTeammateGroupMechanismBuffs(group: any, agents?: any[]): any
  export function materializeSelfMechanismSkillBuff(buff: any, skillLevelsByCategory?: Record<string, number>): any
  export function applySharedMechanismFormulaModifiers(input?: {
    activeCatalogBuffs?: any[]
    activeAgentBuffs?: any[]
    runtimeInputs?: Record<string, any>
  }): {
    activeCatalogBuffs: any[]
    activeAgentBuffs: any[]
    runtimeInputs?: Record<string, any>
  }
  export function inspectSharedMechanismRuntimeInputs(runtimeInputs?: Record<string, any>, buffs?: any[]): {
    runtimeInputs: Record<string, any>
    notices: Array<{
      type: string
      adopted: string
      adoptedSourceValue: number
      legacySourceValue: number
      targetBuffId: string
      targetEffectId: string
      legacyBuffId: string
      legacyEffectId: string
      message: string
    }>
  }
  export function normalizeSharedMechanismRuntimeInputs(runtimeInputs?: Record<string, any>, buffs?: any[]): Record<string, any>
  export function sharedMechanismRuntimeMigrationNotices(runtimeInputs?: Record<string, any>): Array<{
    type: string
    adopted: string
    adoptedSourceValue: number
    legacySourceValue: number
    targetBuffId: string
    targetEffectId: string
    legacyBuffId: string
    legacyEffectId: string
    message: string
  }>
  export function sharedMechanismCatalogReferenceIssues(agents?: any[], teammateGroups?: any[]): string[]
}

declare module "@core/corePassiveScaling.js" {
  export function activeCoreSkillLevelCount(agent?: any, requestedLevel?: any): number
  export function corePassiveScalingRow(agent?: any, requestedLevel?: any): any
  export function materializeCorePassiveScalingRule(rule?: any, agent?: any, requestedLevel?: any): any
  export function materializeCorePassiveScalingEffect(effect?: any, agent?: any, requestedLevel?: any): any
}

declare module "@core/calculationSkillGroups.js" {
  export function calculationSkillGroups(source?: any, options?: { potentialLevel?: number }): any[]
  export function hasCalculationSkillGroups(source?: any, options?: { potentialLevel?: number }): boolean
  export function skillGroupById(source?: any, groupId?: string, options?: { potentialLevel?: number }): any
  export function skillGroupCountLimits(group?: any): { min: number, step: number }
  export function normalizeSkillGroupCounts(source?: object, inputCounts?: Record<string, unknown>, options?: { potentialLevel?: number }): Record<string, number>
  export function isSkillGroupReferenceEvent(event?: any): boolean
  export function normalizeSkillGroupReferenceEvent(event?: any, source?: any, index?: number, options?: any): any
  export function defaultSkillGroupReferenceEvent(source?: object, groupId?: string, index?: number, options?: { potentialLevel?: number; strict?: boolean; defaultStunned?: boolean }): import("@/types/calculation").SkillGroupRef | null
  export function normalizeCalculationEventsWithSkillGroups(events?: any[], source?: any, options?: any): any[]
  export function expandCalculationEvents(events?: any[], source?: any, options?: any): any
  import type { DamageConfig, DamageEvent } from "@/types/calculation"
  export function expandCalculationConfigSkillGroups(config: DamageConfig, source: object | null, options: {
    strict: true; potentialLevel?: number
  }): Omit<DamageConfig, "events" | "selectedEventId"> & { events: DamageEvent[]; selectedEventId: string | null }
  export function expandCalculationSkillGroups(config?: any, options?: any): any
}

declare module "@core/defaultCalculationConfig.js" {
  export function isDefaultCalculationCinemaLevel(value: any): boolean
  export function normalizeDefaultCalculationCinemaLevel(value: any, fallback?: number): number
  export function defaultCalculationVariantName(cinemaLevel?: number): { zhCN: string }
  export function withDefaultCalculationVariantName(config?: any): any
  export function defaultCalculationConfigEntries(config?: any): any[]
  export function resolveDefaultCalculationConfig(config?: any, cinemaLevel?: number, potentialLevel?: number): any
}

declare module "@core/potentialVision.js" {
  export function normalizePotentialLevel(agent?: any, value?: any, fallback?: number): number
  export function materializePotentialVisionEffect(effect?: any, agent?: any, potentialLevel?: number): any
}

declare module "@core/driveDiscOptimizer-core.js" {
  export function previewDriveDiscOptimization(catalog: any, store: any, input?: any, options?: any): any
  export function optimizeDriveDiscsAsync(catalog: any, store: any, input?: any, options?: any): Promise<any>
  export function createDriveDiscOptimizerRuntime(runtime?: any): {
    createJob(catalog: any, store: any, input?: any, options?: any): {
      preview(): any
      run(options?: any): Promise<any>
    }
    optimizeDriveDiscsAsync(catalog: any, store: any, input?: any, options?: any): Promise<any>
  }
}

declare module "@runtime/local-store.js" {
  export const DRIVE_DISC_STORAGE_TIMEOUT: "DRIVE_DISC_STORAGE_TIMEOUT"
  export const DEFAULT_STORAGE_TIMEOUT_MS: number
  export interface LocalStoreOperationOptions {
    expectedOwnerId?: string
    unreadableFallback?: string
    personalDataRestoreTransactionId?: string
    ownerId?: string
    waitTimeoutMs?: number
    lockTimeoutMs?: number
    storageTimeoutMs?: number
    purpose?: string
    signal?: AbortSignal
  }
  export function isAppStorageKey(key: string): boolean
  export function clearAllBrowserData(): Promise<void>
  export function currentInventoryWriteRevision(): number
  export function driveDiscContentFingerprint(disc: any): string
  export function driveDiscIdentityFingerprint(disc: any): string
  export function ownerScopedStore(store: any, ownerId?: string): any
  export function accountSummary(options?: LocalStoreOperationOptions): Promise<any>
  export function accountSummaryFresh(options?: LocalStoreOperationOptions): Promise<any>
  export function createAccount(account?: any, options?: LocalStoreOperationOptions): Promise<any>
  export function updateAccount(id: string, patch?: any, options?: LocalStoreOperationOptions): Promise<any>
  export function switchAccount(id: string, options?: LocalStoreOperationOptions): Promise<any>
  export function deleteAccount(id: string, options?: LocalStoreOperationOptions): Promise<any>
  export function loadCurrentUserDriveDiscStore(options?: LocalStoreOperationOptions): Promise<any>
  export function loadCurrentUserDriveDiscStoreFresh(options?: LocalStoreOperationOptions): Promise<any>
  export function loadUserDriveDiscStore(options?: LocalStoreOperationOptions): Promise<any>
  export function loadUserDriveDiscStoreFresh(options?: LocalStoreOperationOptions): Promise<any>
  export function readRawInventory(options?: LocalStoreOperationOptions): Promise<any>
  export function checkPersistedOwnerExistsUnlocked(ownerId: string, options?: LocalStoreOperationOptions): Promise<boolean>
  export function exportCurrentUserDriveDiscs(options?: LocalStoreOperationOptions & { exportedAt?: string }): Promise<any>
  export function saveUserDriveDiscStore(store: any, options?: LocalStoreOperationOptions): Promise<any>
  export function saveUserDriveDiscStoreUnlocked(store: any, options?: LocalStoreOperationOptions): Promise<any>
  export function restoreUnreadableInventoryFallback(raw: string, transactionId: string): void
  export function clearUserDriveDiscStore(ownerId?: string | null, options?: LocalStoreOperationOptions): Promise<any>
  export function previewScannerExportImport(input: any, options?: any): Promise<any>
  export function planScannerExportImport(input: any, options?: any): Promise<any>
  export function upsertUserDriveDisc(driveDisc: any, options?: LocalStoreOperationOptions): Promise<any>
  export function deleteUserDriveDisc(id: string, options?: LocalStoreOperationOptions): Promise<any>
  export function setDriveDiscReservations(input: { ownerId?: string; discIds: string[]; reservedForAgentId: string | null; allowTransfer?: boolean; allowExclusionOverride?: boolean; expectedReservedForAgentId?: string }, options?: LocalStoreOperationOptions): Promise<any>
  export function setDriveDiscExclusions(input: { ownerId?: string; discIds: string[]; excludedForAgentId: string; excluded: boolean; allowReservationRelease?: boolean }, options?: LocalStoreOperationOptions): Promise<any>
  export function resetDriveDiscRestrictions(input?: { ownerId?: string; clearReservations?: boolean; clearExclusions?: boolean }, options?: LocalStoreOperationOptions): Promise<any>
  export function upsertDriveDiscLoadout(loadout: any, options?: LocalStoreOperationOptions & { reserveDiscs?: boolean; allowTransfer?: boolean }): Promise<any>
  export function deleteDriveDiscLoadout(id: string, options?: LocalStoreOperationOptions): Promise<any>
}

declare module "@core/agentAttributes.js" {
  export const AGENT_ATTRIBUTE_LABELS: Readonly<Record<string, string>>
  export function attributeFilterGroup(attribute: string): string
  export function matchesAgentAttribute(agent: { attribute?: string }, required: string): boolean
}

declare module "@core/shared-combat.js" {
  export const ZHAO_CORE_BUFF_ID: string
  export const ZHAO_ADDITIONAL_BUFF_ID: string
  export const ZHAO_ADDITIONAL_EFFECT_ID: string
  export function extractLegacyZhaoAdditionalEffectRuntime(runtimeInputs?: Record<string, any>): { effect: Record<string, any> | null, wasExplicitlyDisabled: boolean }
  export function mergeLegacySplitBuffRuntimeInput(buffId: string | undefined, runtimeInputs?: Record<string, any>): Record<string, any>
  export const ANOMALY_EFFECT_LABELS: Record<string, string>
  export const DAMAGE_ELEMENT_SHORT_LABELS: Record<string, string>
  export const DAMAGE_KIND_LABELS: Record<string, string>
  export const DAMAGE_MODIFIER_KIND_LABELS: Record<string, string>
  export const DISORDER_EFFECT_LABELS: Record<string, string>
  export const CUSTOM_BUFF_SKILL_STAT_OPTIONS: Array<[string, string, string, string | null]>
  export const CUSTOM_BUFF_STAT_OPTIONS: Array<[string, string, string, string | null]>
  export const CUSTOM_BUFF_GROUPS: ReadonlyArray<{ key: string, label: string }>
  export const CUSTOM_BUFF_UI_CATEGORIES: ReadonlyArray<{ key: string, label: string }>
  export const CUSTOM_BUFF_GROUP_LABELS: Readonly<Record<string, string>>
  export const CUSTOM_BUFF_OPTION_DEFINITIONS: ReadonlyArray<any>
  export const CUSTOM_BUFF_STAT_GOVERNANCE: Readonly<{ direct: readonly string[], simplified: readonly string[], internalOrMaintenanceOnly: readonly string[] }>
  export const ELEMENT_RES_IGNORE_STATS: readonly string[]
  export const ELEMENT_RES_REDUCTION_STATS: readonly string[]
  export function buildCustomBuffManualEntries(addedBuffs?: any[], runtimeInputs?: Record<string, any>, normalizers?: { normalizeStat?: (stat: any) => any, normalizeEffect?: (effect: any) => any }): { manualStats: any[], manualEffects: any[] }
  export function customBuffCoverageConfigFor(defaultCoverage?: number): { default: number, min: number, max: number, step: number }
  export function customBuffElementForBoundStat(stat?: string): string
  export function customBuffElementShortLabel(element?: string): string
  export function customBuffOptionById(optionId?: string): any
  export function customBuffOptionGroupsForTarget(targetKind?: string, options?: { damageElement?: string }): any[]
  export function customBuffOptionMatchesQuery(option: any, query?: string): boolean
  export function customBuffOptionSearchHaystack(option: any): string
  export function customBuffOptionsForTarget(targetKind?: string, options?: { damageElement?: string }): any[]
  export function customBuffQuickPresetsForTarget(targetKind?: string, options?: { damageElement?: string }): Array<{ label: string, optionId: string }>
  export function customBuffScopeForTargetKind(targetKind?: string): "default" | "skill"
  export function customBuffUiCategoriesForTarget(targetKind?: string, options?: { damageElement?: string }): Array<{ key: string, label: string }>
  export function findCustomBuffOptionMatchForRule(rule: any, targetKind?: string): { option: any, boundElement: string, preservedStat: string } | null
  export function isCustomBuffEnabled(buff?: any): boolean
  export function isLegacyFullResReductionRule(rule?: any): boolean
  export function normalizeCustomBuffCoverageConfig(coverage?: any): { default: number, min: number, max: number, step: number } | null
  export function resolveCustomBuffOptionLabel(optionId: string, options?: { targetKind?: string, damageElement?: string }): string
  export function resolveCustomBuffOptionStat(optionId: string, damageElement?: string): string
  export function canonicalCustomStatRuleId(rawStat: any, index?: number): string
  export function canonicalCustomEffectRuleId(rawEffect: any, index?: number): string
  export function mergeBuffRuntimeInputs(...layers: any[]): Record<string, any>
  export function resolveCustomBuffRuleCoverage(rule: any, buff?: any, runtimeInput?: any): { hasCoverage: boolean, coverage: number, config: any }
  export function resolveCustomBuffTargetElement(options?: { targetKind?: string, skillTarget?: any, skillCatalog?: any, fallbackElement?: string }): string
  export function unclassifiedCustomBuffCombatStats(stats?: string[]): string[]
  export function skillTargetLabel(target?: any, meta?: any): string
  export const RES_IGNORE_STAT_BY_ELEMENT: Record<string, string>
  export function nameOf(item: any): string
  export function localizedText(value: any): string
  export function compareGameVersions(left: string, right: string): number
  import type { Catalog, CatalogAgent, CatalogMeta, Specialty } from "@/types/calculation"
  export function teamSpecialtyCount(catalog: Catalog | CatalogMeta, agent: CatalogAgent, teammateIds: string[], specialty: Specialty): number
  export function teamRequirementMatches(team: { specialty: Specialty; minimum: number }, catalog: Catalog | CatalogMeta, agent: CatalogAgent, teammateIds: string[]): boolean
  export function fieldBuffPeriod(buff?: any): { modeId: string, gameVersion: string, phaseNo: number, phaseName: any }
  export function fieldBuffPeriodKey(buff?: any): string
  export function fieldBuffPhaseLabel(buff?: any): string
  export function fieldBuffPeriodLabel(buff?: any): string
  export function combatBuffDisplayName(buff: any): string
  export function damageElementForAgent(agent?: any): string
  export function damageElementShortLabel(element?: string): string
  export function enumLabel(type: string, value: any): string
  export function rarityLabel(value: any): string
  export function statLabel(key: string, meta?: any): string
  export function storedStatLabel(key: string, mode?: string, meta?: any): string
  export function formatStoredStatValue(stat: string, value: number, options?: any): string
  export function defaultWEngineIdForAgent(wEngines: any[], agentId: string, savedWEngineId?: string): string
  export function sortWEnginesForAgent(wEngines: any[], agent?: any): any[]
  export function materializeWEngineForModificationLevel(wEngine: any, value: unknown): any
  export function materializeTeammateSkillBuff(buff: any, cinemaLevel?: number): any
  export function usesTeammateSkillScaling(buff: any): boolean
  export function coreSkillDefaultLevel(agent: any): string
  export function coreSkillSummary(agent: any, selectedLevel: string, meta?: any): string
  export function clampWEngineModificationLevel(value: unknown, wEngine?: any): number
  export function defaultRuntimeForBuff(buff?: any): any
  export function runtimeParameterDefinitions(effect?: any): any[]
  export function normalizedRuntimeParameterValue(definition?: any, value?: unknown): any
  export function runtimeParameterDefaults(effect?: any): Record<string, any>
  export function runtimeParameterRequirementMatches(rule?: any, runtimeInput?: any): boolean
  export function runtimeEffectRules(effect?: any, runtimeInput?: any): any[]
  export function normalizeCustomBuffEffect(effect?: any): any
  export function normalizeCustomBuffStat(stat?: any, meta?: any): any
  export function normalizeRuntimeForBuff(buff?: any, runtime?: any): any
  export function effectRules(effect?: any): any[]
  export function buffModifiers(effect?: any): any[]
  export function effectRuleId(rule?: any): string
  export function effectRuleCoverage(rule?: any, effect?: any): any
  export function defaultCoverageForEffectRule(rule?: any, effect?: any): number
  export function runtimeCoverageForEffectRule(rule?: any, effect?: any, runtime?: any): number
  export function runtimeSourceGroups(effect?: any): any[]
  export function runtimeStackGroups(effect?: any): any[]
  export function agentSelfBuffEntriesForSharedStacks(agent?: any): Array<{ id: string, buff: any }>
  export function synchronizeSharedStackGroupRuntimeInputs(
    entries?: Array<{ id?: string, buff?: any }>,
    runtimeInputs?: Record<string, any>,
    options?: { activeBuffIds?: Set<string> | string[] | null },
  ): Record<string, any>
  export function synchronizeAgentSharedStackRuntimeInputs(
    agent?: any,
    runtimeInputs?: Record<string, any>,
    activeBuffIds?: Set<string> | string[] | null,
  ): Record<string, any>
  export function storedBuffModifierTexts(effect: any): string[]
  export function storedEffectRuleText(rule: any, runtime?: any, effect?: any, meta?: any, displayContext?: any): string
  export function storedEffectRulesText(effect: any, runtime?: any, meta?: any, displayContext?: any): string
}

declare module "@core/skillTargets.js" {
  export const SKILL_TYPES: readonly string[]
  export const SKILL_TYPE_LABELS: Readonly<Record<string, string>>
  export const SKILL_TYPE_VALUES: Set<string>
  export const SKILL_TAGS: readonly string[]
  export const SKILL_TAG_LABELS: Readonly<Record<string, string>>
  export const SKILL_TAG_VALUES: Set<string>
  export function skillMultiplierTargetId(ref?: { agentSkillId?: any, categoryId?: any, moveId?: any }): string
  export function skillTypeLabel(value?: any): string
  export function skillTagLabel(value?: any): string
  export function skillTagsForMove(move?: any): string[]
  export function skillTypeForMove(category?: any, move?: any): string
  export function legacySkillTypeForMove(category?: any, move?: any): string
  export function skillTypeForSource(source?: any): string
  export function skillTagsForSource(source?: any): string[]
  export function normalizeSkillTarget(target?: any): any[]
  export function normalizeSkillTargets(targets?: any[]): any[]
  export function normalizeSkillTargetsInValue<T>(value: T): T
  export function unknownLegacySkillTargetPrefixes(target?: any): string[]
  export function skillTargetMatches(target?: any, source?: any): boolean
}

declare module "@core/effectRuleTargets.js" {
  export const SKILL_TARGET_STAT_KEYS: readonly string[]
  export function isSkillTargetStat(stat: string): boolean
  export function anomalySettlementTypes(target?: any): string[]
  export const DAMAGE_ELEMENTS: readonly string[]
  export const ELEMENT_CRIT_DMG_STAT_BY_ELEMENT: Readonly<Record<string, string>>
  export const ELEMENT_DEF_IGNORE_STAT_BY_ELEMENT: Readonly<Record<string, string>>
  export const ELEMENT_CRIT_DMG_STATS: readonly string[]
  export const ELEMENT_DEF_IGNORE_STATS: readonly string[]
  export const ELEMENT_SHARP_DMG_STAT_BY_ELEMENT: Readonly<Record<string, string>>
  export const ELEMENT_SHARP_DMG_STATS: readonly string[]
  export function normalizeLegacyEffectAppliesToInValue<T>(value: T): T
  export function hasLegacyEffectAppliesTo(value: any): boolean
}

declare module "@runtime/selection-storage.js" {
  export const HOME_SELECTION_STORAGE_KEY: string
  export const CURRENT_ACCOUNT_STORAGE_KEY: string
  export const CURRENT_ACCOUNT_SWITCHING_KEY: string
  export function currentAccountId(): string
  export function readExplicitCurrentAccountId(): string | null
  export function markAccountSwitchInFlight(targetOwnerId: string): void
  export function clearAccountSwitchInFlight(): void
  export function accountSelectionNeedsRepair(): boolean
  export function assertAccountSelectionReady(currentOwnerId: string, expectedOwnerId?: string): void
  export function isAccountSwitchInFlight(): boolean
  export function loadHomeSelection(): any
  export function loadCurrentOwnerSelection(ownerId?: string): any
  export function saveCurrentOwnerSelection(selection: any, ownerId?: string): void
  export function setCurrentAccountId(ownerId: string): void
  export function deleteOwnerSelection(ownerId: string): void
}

declare module "@core/maintenanceValidation.js" {
  export function repairDynamicValueSourceFallbacks(agent: any, repairs?: any[]): any[]
  export const SYSTEM_MANAGED_SKILL_GROUP_COUNTS: Readonly<{ defaultCount: 1, minCount: 0, step: 1 }>
  export const SYSTEM_MANAGED_COVERAGE: Readonly<{ default: 1, min: 0, max: 1, step: 0.1 }>
  export function createSystemManagedCoverage(defaultValue?: number): { default: number, min: 0, max: 1, step: 0.1 }
  export function applySystemManagedMaintenanceFields<T>(value: T): T
  export const FIELD_BUFF_MODE_OPTIONS: Array<{ modeId: string, label: string, selectLabel?: { zhCN?: string }, source: { zhCN: string, en?: string } }>
  export const FIELD_BUFF_GAME_VERSIONS: string[]
  export const FIELD_BUFF_PHASE_OPTIONS: Array<{ phaseNo: number, phaseName: { zhCN: string } }>
  export function fieldBuffModeOption(modeId?: any): { modeId: string, label: string, selectLabel?: { zhCN?: string }, source: { zhCN: string, en?: string } } | null
  export function fieldBuffPhaseName(phaseNo?: any): { zhCN: string } | null
  export function validateMaintenanceItem(kind: string, item: any, context?: any): { ok: boolean, errors: string[] }
}

declare module "@core/drive-disc-core.js" {
  export function toCalculatorDriveDisc(inventoryDisc?: any): any
}

declare module "@core/drive-disc-import/transaction-plan.js" {
  export function applyDriveDiscImportSnapshot(input: any, phase?: "before" | "after"): any
  export function applyPositionedOwnerItemsSnapshot(items: any[], ownerId: string, snapshot: any): any[]
  export function buildDriveDiscImportTransactionPlan(options: any): any
  export function clearPendingDriveDiscImportJournal(store: any, ownerId: string, transactionId?: string | null): any
  export function driveDiscImportBaseMatches(input: any): boolean
  export function driveDiscImportFingerprint(input: any): string
  export function driveDiscImportSnapshotMatches(input: any, phase?: "before" | "after"): boolean
  export function driveDiscImportUndoFingerprint(input: any): string
  export function driveDiscImportUndoJournalFingerprint(journal: any): string
  export function normalizeDriveDiscImportState(store: any): { version: number; byOwner: Record<string, any> }
  export function pendingDriveDiscImportJournal(store: any, ownerId: string): any
  export function pendingDriveDiscImportOwners(store: any): string[]
  export function positionedOwnerItemsSnapshot(items: any[], ownerId: string, ids: Iterable<string>): any
  export function reconcileSelectionDriveDiscReferences(document: any, options?: any): { document: any; affectedAgentIds: string[] }
  export function reconcileStoreDriveDiscReferences(store: any, options?: any): { store: any; affectedLoadoutIds: string[] }
  export function selectionConfigsSnapshot(document: any, ownerId: string, agentIds: Iterable<string>): { version: 1; ownerPresent: boolean; currentAgentId: any; configs: Record<string, any> }
}

declare module "@core/inventory-model.js" {
  export function driveDiscContentFingerprint(disc: any, options?: any): string
  export function driveDiscIdentityFingerprint(disc: any, options?: any): string
  export function migrateDriveDiscSetAliases(store?: any, options?: any): any
  export function migrateDriveDiscStatUnits(store?: any, options?: any): any
  export function normalizeInventoryStore(store?: any, options?: any): any
  export function ownerScopedStore(store: any, ownerId?: string, options?: any): any
  export function hasUnknownDriveDiscStat(disc: unknown): boolean
  type ScannerStat = { stat: string; mode: string; value: number }
  export function normalizeScannerExport(input: unknown, options?: unknown): {
    driveDiscs: { mainStat: ScannerStat; subStats: ScannerStat[] }[]
  }
  export function buildScannerImportPlan(store: any, input: any, options?: any): any
  export function clearOwnerInventory(store: any, ownerId?: string | null): any
  export function upsertDriveDisc(store: any, driveDisc: any, options?: any): any
  export function setDriveDiscReservations(store: any, input: { ownerId?: string; discIds: string[]; reservedForAgentId: string | null; allowTransfer?: boolean; allowExclusionOverride?: boolean; expectedReservedForAgentId?: string }): any
  export function setDriveDiscExclusions(store: any, input: { ownerId?: string; discIds: string[]; excludedForAgentId: string; excluded: boolean; allowReservationRelease?: boolean }): any
  export function resetDriveDiscRestrictions(store: any, input?: { ownerId?: string; clearReservations?: boolean; clearExclusions?: boolean }): any
  export function driveDiscUsageStateForAgent(disc: any, agentId: string): any
  export function resolveDriveDiscDisplaySetName(disc: any, catalogSetLabel?: string): string
  export function driveDiscOptimizationInventoryFingerprint(store: object, input?: { ownerId?: string; agentId?: string }, options?: object): string
  export function driveDiscReservationStateForLoadout(store: any, loadout: any): any
  export function deleteDriveDisc(store: any, id: string): any
  export function upsertDriveDiscLoadout(store: any, loadout: any, options?: { reserveDiscs?: boolean; allowTransfer?: boolean }): any
  export function deleteDriveDiscLoadout(store: any, id: string): any
  export function accountSummary(store: any): any
  export function createAccount(store: any, account?: any): any
  export function updateAccount(store: any, id: string, patch?: any): any
  export function switchAccount(store: any, id: string): any
  export function deleteAccount(store: any, id: string): any
}

declare module "@core/game-id-mapping.js" {
  export const GAME_SET_ID_PREFIX: string
  export function buildGameIdIndex(gameIdMapping?: any, catalog?: any): any
  export function compactGameIdMapping(enkaMapping: any, options?: any): any
  export function parsePositiveGameId(value: any): number | null
  export function parseDriveDiscEquipmentId(rawEquipmentId: any): any
  export function buildDriveDiscEquipmentId(setGameId: any, rarity: any, slot: any): number | null
  export function resolveAgentByGameId(gameIdIndex: any, rawAgentId: any): any
  export function resolveTeammateByGameId(gameIdIndex: any, rawAgentId: any): any
  export function resolveWEngineByGameId(gameIdIndex: any, rawWEngineId: any): any
  export function resolveDriveDiscSetByGameId(gameIdIndex: any, rawSetId: any): any
  export function resolveDriveDiscEquipment(gameIdIndex: any, rawEquipmentId: any): any
  export function resolvePropertyByGameId(gameIdIndex: any, rawPropertyId: any): any
  export function driveDiscSetGameId(gameIdIndex: any, internalSetId: any): number | null
  export function agentGameId(gameIdIndex: any, internalAgentId: any): number | null
  export function wEngineGameId(gameIdIndex: any, internalWEngineId: any): number | null
  export function propertyGameId(gameIdIndex: any, statKey: any): number | null
}

declare module "@core/account-import/index.js" {
  export const ACCOUNT_SNAPSHOT_FORMAT: string
  export const ACCOUNT_SNAPSHOT_VERSION: number
  export const SKILL_CATEGORY_KEYS: readonly string[]
  export const VALID_SKILL_LEVEL_MODES: readonly string[]
  export function isAccountSnapshotPayload(input: any): boolean
  export function parseAccountSnapshot(input: any, options?: any): any
  export function mapAccountSnapshotToCatalog(parsed: any, catalog: any, options?: any): any
  export function mergeImportedAgentConfig(currentConfig: any, agent: any, driveResult?: any, options?: any): any
  export function readOwnerSelection(document: any, ownerId: string): any
  export function writeOwnerAgentConfigs(document: any, ownerId: string, updatedByAgent: any): any
  export const ACCOUNT_SNAPSHOT_IMPORT_STATE_VERSION: number
  export function normalizeAccountSnapshotImportState(store: any): { version: number; byOwner: Record<string, any> }
  export function accountSnapshotImportHistoryForOwner(store: any, ownerId: string): { version: number; byAgent: Record<string, any> }
  export function mergeTeammateImportHistories(enkaByAgent?: Record<string, any>, snapshotByAgent?: Record<string, any>): Record<string, any>
  export function snapshotLoadoutId(ownerId: string, agentId: string): string
  export function latestPacketCaptureWatermark(store: any, ownerId: string): { ms: number; exportedAt: string } | null
  export function buildAccountSnapshotImportPlan(options?: any): any
  export function createAccountSnapshotExport(options?: any): any
}

declare module "@core/driveDiscAnalysis-core.js" {
  export function analyzeDriveDiscSubstats(catalog: any, input?: any): any
  export function analyzeDriveDiscStatGains(catalog: any, input?: any): any
  export function analyzeDriveDiscStatDiffs(catalog: any, input?: any): any
}

declare module "@runtime/scanner-bridge.js" {
  export class ScannerBridge {
    onHelperUpdateProgress: ((progress: any) => void) | null
    onProgress: ((payload: any) => void) | null
    onLauncherProgress: ((payload: any) => void) | null
    onScannerReady: ((payload: any) => void) | null
    onItem: ((payload: any) => void) | null
    onComplete: ((payload: any) => void) | null
    onError: ((payload: any) => void) | null
    onDiagnostics: ((payload: any) => void) | null
    onHeartbeat: ((payload: any) => void) | null
    onStopAck: ((payload: any) => void) | null
    onDisconnect: ((failure?: any) => void) | null
    onCaptureEnsureProgress: ((payload: any) => void) | null
    onCaptureStatus: ((payload: any) => void) | null
    onCaptureSnapshot: ((payload: any) => void) | null
    onCaptureError: ((payload: any) => void) | null
    onCaptureDisconnect: ((failure?: any) => void) | null
    readonly connected: boolean
    readonly connectionEpoch: number
    readonly scanning: boolean
    readonly ensuringScanner: boolean
    readonly mode: string
    readonly helperVersion: string
    readonly protocolVersion: number
    readonly scannerInfo: any
    readonly scannerVersion: string
    readonly helperUpdate: any
    readonly capabilities: string[]
    readonly captureState: Record<string, any> | null
    readonly supportsPacketCapture: boolean
    connect(): Promise<any>
    launchHelper(): void
    getStorageInfo(): Promise<any>
    cleanupStorage(): Promise<any>
    updateHelper(): Promise<any>
    getDiagnostics(): Promise<any>
    confirmHelperUpdate(transactionId: string): Promise<any>
    ensureCapture(options?: { forceRepair?: boolean }): Promise<any>
    startCapture(options?: { mode?: "once" | "live"; region?: string }): Promise<any>
    stopCapture(taskId?: string): Promise<any>
    getCaptureStatus(): Promise<any>
    ensureScanner(): Promise<any>
    repairScanner(): Promise<any>
    restartScannerElevated(): Promise<any>
    openLogFolder(): void
    requestDiagnostics(): void
    disconnect(): void
    startScan(options?: any): void
    stopScan(): void
  }
}

declare module "@core/anomalySettlement.js" {
  export function turbulenceBaseEffects(catalog: { effects?: any[], turbulenceEffects?: any[] }): any[]
  export const WIND_TURBULENCE_NOTICE: string
  export const LEGACY_TURBULENCE_FIELDS: readonly string[]
  export function isWindAgent(agent?: any): boolean
  export function isTurbulenceSettlement(event?: any): boolean
  export function isLegacyTurbulenceEvent(event?: any): boolean
  export function cleanStoredReactiveEvent(event?: any, agent?: any): any | null
}

declare module "@core/ownerSelection.js" {
  export interface OwnerSelection {
    currentAgentId?: string | null
    byAgent?: Record<string, Record<string, unknown>>
  }

  export function upgradeSelection(document: unknown, ownerId: string): {
    currentOwnerId?: string
    byOwner: Record<string, OwnerSelection>
  }
}

declare module "@core/optimizer-ranking.js" {
  export const RESULT_LIMIT: number
  export function rankingScore(value: number): number
  export function compareRankingScalar(leftValue: number, rightValue: number): number
  export function compareUpperBoundScalar(upperVal: number, cutoffVal: number, errorMargin?: number): "prune" | "tied" | "explore"
  export function compareRankingVectors(leftValues: number[], rightValues: number[]): number
  export function compareTopResult(left: object, right: object): number
}

declare module "@core/optimizer-stats.js" {
  export interface PriorityStatDefinition {
    key: string
    group: string
    precision: number
    step: number
    specialty: string
  }
  export const SUPPORTED_PRIORITY_STATS: readonly PriorityStatDefinition[]
  export function convertOptimizerUnitValue(stat: string, numeric: number, percentUnit?: string): number
}

declare module "@core/optimizer-objectives.js" {
  export type OptimizerObjectiveMode = "damage" | "priority"
  export interface OptimizationPriorityTargetSource {
    kind: "mechanismCap"
    mechanismId: string
    effectId?: string
  }
  export interface OptimizationPriorityRule {
    type: "reach" | "maximize" | "output"
    stat?: string | null
    value?: number | null
    targetSource?: OptimizationPriorityTargetSource | null
  }
  export interface PriorityResolutionContext {
    agent?: any
    projectedAgent?: any
    percentUnit?: string
    keepUnresolved?: boolean
    coreSkillLevel?: string | number | null
    cinemaLevel?: number | null
    potentialLevel?: number | null
    skillLevelsByCategory?: Record<string, number> | null
    activeBuffIds?: readonly string[] | ReadonlySet<string> | null
    runtimeInputs?: Record<string, any> | null
  }
  export interface ResolvedMechanismCapTarget {
    value: number
    capValue: number
    stat: string
    mechanismId: string
    mechanismName: string
    effectId: string | null
  }
  export interface ResolvedOptimizationPriorityRule {
    type: "reach" | "maximize" | "output"
    stat: string | null
    value: number | null
    targetValue: number | null
    targetSource: OptimizationPriorityTargetSource | null
    dynamic: boolean
    mechanismName: string | null
    unresolved?: boolean
  }
  export type PriorityStatDefinition = import("@core/optimizer-stats.js").PriorityStatDefinition
  export const OPTIMIZER_OBJECTIVE_MODES: readonly OptimizerObjectiveMode[]
  export const PRIORITY_TARGET_SOURCE_KINDS: readonly string[]
  export const MAX_OPTIMIZATION_PRIORITIES: number
  export const PRIORITY_REACH_EPSILON: number
  export const SUPPORTED_PRIORITY_STATS: readonly PriorityStatDefinition[]
  export const SUPPORTED_PRIORITY_STAT_MAP: Map<string, PriorityStatDefinition>
  export function isSupportedPriorityStat(stat: unknown, agent?: any): boolean
  export function priorityStatsForAgent(agent?: any): PriorityStatDefinition[]
  export function normalizePriorityTargetSource(raw: unknown): OptimizationPriorityTargetSource | null
  export function samePriorityTargetSource(left: unknown, right: unknown): boolean
  export function resolveMechanismCapTarget(agent: any, targetSource: unknown, options?: PriorityResolutionContext & { stat?: string }): ResolvedMechanismCapTarget | null
  export function listMechanismCapCandidates(agent: any, options?: PriorityResolutionContext): ResolvedMechanismCapTarget[]
  export function normalizePriorityTargetValue(stat: string, value: unknown, percentUnit?: string): number | null
  export function normalizeOptimizationPriorities(raw: unknown, options?: { agent?: any; ensureOutputTail?: boolean; preserveUnknownSources?: boolean }): OptimizationPriorityRule[]
  export function recommendedPrioritiesForAgent(agent?: any): OptimizationPriorityRule[]
  export function defaultObjectiveModeForAgent(agent?: any): OptimizerObjectiveMode
  export function normalizeObjectiveMode(value: unknown, agent?: any): OptimizerObjectiveMode
  export function hasActivePriorityObjectives(objectiveMode: unknown, priorities?: unknown): boolean
  export function resolveOptimizationPriorities(rawPriorities: unknown, options?: PriorityResolutionContext): ResolvedOptimizationPriorityRule[]
  export function findUnresolvedPriorityRules(rawPriorities: unknown, options?: PriorityResolutionContext): ResolvedOptimizationPriorityRule[]
  export function rankingVectorLength(resolvedPriorities?: ResolvedOptimizationPriorityRule[]): number
  export function priorityStatKeys(priorities?: unknown): string[]
  export function meetsReachTarget(actual: number, targetValue: number): boolean
  export function buildRankingFromPanel(resolvedPriorities: ResolvedOptimizationPriorityRule[], readPanelStat: (stat: string) => number, finalDamage: number): { rankingValues: number[]; objectiveValues: Record<string, number> }
  export function sameOptimizationPriorities(left?: unknown, right?: unknown): boolean
  export function evaluateObjectiveProgress(resolvedPriorities: ResolvedOptimizationPriorityRule[], outOfCombatPanel: Record<string, number> | null | undefined, finalDamage: number | null | undefined, reference?: any): {
    items: Array<{
      type: "reach" | "maximize" | "output"
      stat: string | null
      actual: number | null
      targetValue: number | null
      uiTargetValue: number | null
      met: boolean | null
      gap: number | null
      ratio: number | null
      referenceActual: number | null
    }>
    allReached: boolean
    firstUnmet: any | null
    firstDiff: {
      index: number
      type: "reach" | "maximize" | "output"
      stat: string | null
      diff: number
      actual: number | null
      referenceActual: number | null
      targetValue: number | null
      uiTargetValue: number | null
    } | null
  }
}

declare module "@core/preferred-main-stats.js" {
  export function preferredMainStatSource(preferredDriveDiscs: unknown): unknown
  export function isMainStatSourceObject(source: unknown): source is Record<string, unknown>
  export function mainStatSlotValues(source: unknown, slot: string | number): unknown[]
  export function preferredMainStatSlotValue(preferredDriveDiscs: unknown, slot: string | number): unknown
}
