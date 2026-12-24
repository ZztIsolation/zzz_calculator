import { normalizedOptimizerDiscId, sixSlotDiscMap } from "@/utils/optimizerDisc"
import { cloneWorkerPayload } from "@/utils/optimizerPayload"
import { optimizerSession } from "@/workers/optimizerSession"
import {
  classifyWorkerReply,
  type CalculationRequest,
  type WorkerRequest,
} from "@/workers/optimizerProtocol"
import { defineStore } from "pinia"
import { cleanMinimumExtras, minimumStats } from "@/utils/optimizerMinimums"
import { toRaw } from "vue"
import { driveDiscContentFingerprint, driveDiscOptimizationInventoryFingerprint } from "@core/inventory-model.js"
import { toCalculatorDriveDisc } from "@core/drive-disc-core.js"
import { readSafeJson } from "@runtime/storage-guard.js"

type OptimizerStatus = "idle" | "estimating" | "preparing" | "running" | "cancelling" | "cancelled" | "done" | "error"

const SETTINGS_KEY = "zzz-calculator.webapp.optimizer.v1"
const SETTINGS_VERSION = 4
const SUPPORTED_SETTINGS_VERSIONS = new Set([2, 3, 4])
const FALLBACK_AGENT_SETTINGS_ID = "__default__"
const MINIMUM_STAT_KEYS = minimumStats.map(item => item.key)
const MINIMUM_DEFAULTS_VERSION = 2
const TWO_PIECE_DEFAULTS_VERSION = 1
const FOUR_PIECE_BUFF_DEFAULTS_VERSION = 1
const PREFERRED_FOUR_PIECE_BUFF_DEFAULTS_VERSION = 1
const CALCULATION_INPUT_FINGERPRINT_EXCLUDED_KEYS = new Set([
  "label",
  "settings",
  "ownerId",
  "driveDiscs",
])
const LEGACY_MINIMUM_DEFAULTS: Partial<Record<typeof MINIMUM_STAT_KEYS[number], number>> = {
  atk: 2500,
  anomalyProficiency: 250,
  critRate: 80,
  critDmg: 160,
}

// Provisional (in-progress) results are display-only. Cancellation, failure,
// reset and worker termination must drop them so they can never be saved.
function clearPartialResultState(store: any) {
  store.resultsAreProvisional = false
  store.results = []
  store.resultSchemes = []
  store.completedSettings = null
  store.completedSettingsFingerprint = ""
  store.completedInventoryFingerprint = ""
  store.completedCalculationInputFingerprint = ""
}

function readSettings() {
  return readSafeJson(SETTINGS_KEY, null)
}

// 上次优化结果：按“账号 + 角色”保存方案里的驱动盘快照，刷新或切回角色后可直接查看。
// 只保留最近几组，避免占满本地存储；读取失败时当作没有保存，不影响优化设置。
const RESULTS_KEY = "zzz-calculator.webapp.optimizer-results.v1"
const RESULTS_VERSION = 2
const CALCULATION_SEMANTICS_VERSION = 4
const MAX_SAVED_RESULT_SETS = 6

function savedResultsKey(ownerId: string, agentId: string) {
  return `${ownerId}::${agentId}`
}

const savedResultTextFields = [
  "savedAt", "catalogFingerprint", "completedSettingsFingerprint",
  "completedInventoryFingerprint", "completedCalculationInputFingerprint",
] as const

function readSavedResults(): Record<string, any> {
  try {
    const raw = localStorage.getItem(RESULTS_KEY)
    const value = raw ? JSON.parse(raw) : null
    if (value?.version !== RESULTS_VERSION || !value.entries
      || typeof value.entries !== "object" || Array.isArray(value.entries)) return {}
    // Validate before updating the store or sorting entries during the next save.
    const entries: Record<string, any> = value.entries
    return Object.fromEntries(Object.entries(entries).filter(([, entry]) =>
      Array.isArray(entry?.resultSchemes)
      && savedResultTextFields.every(key => entry[key] == null || typeof entry[key] === "string"),
    ))
  } catch {
    return {}
  }
}

function writeSavedResults(entries: Record<string, any>) {
  const kept = Object.entries(entries)
    .sort(([, left], [, right]) => String(right?.savedAt ?? "").localeCompare(String(left?.savedAt ?? "")))
    .slice(0, MAX_SAVED_RESULT_SETS)
  try {
    localStorage.setItem(RESULTS_KEY, JSON.stringify({ version: RESULTS_VERSION, entries: Object.fromEntries(kept) }))
  } catch {
    // 存储已满或不可用时放弃保存上次结果，本次结果仍在内存中可用
  }
}

function buildLiveDiscContentMap(discs: any[] = [], needed?: ReadonlySet<string>): Map<string, string> {
  const liveContent = new Map<string, string>()
  for (const disc of discs) {
    const id = normalizedOptimizerDiscId(disc?.id)
    if (!id || (needed && !needed.has(id))) continue
    try {
      liveContent.set(id, discContent(disc))
    } catch {
      // Ignore only the unusable disc, like a missing inventory entry.
      liveContent.delete(id)
    }
  }
  return liveContent
}

function filterValidSchemes(schemes: any[], liveContent: ReadonlyMap<string, string>, ownerId?: string) {
  // A repeated rank has no unique selection target. Discard both occurrences,
  // keeping original ranks for all unrelated rows.
  const ranks = new Map<number, number>()
  for (const row of schemes) {
    if (Number.isSafeInteger(row?.rank)) ranks.set(row.rank, (ranks.get(row.rank) ?? 0) + 1)
  }
  const normalizedSchemes: any[] = []
  for (const scheme of schemes) {
    if (!scheme || !Number.isSafeInteger(scheme.rank) || scheme.rank <= 0 || ranks.get(scheme.rank) !== 1
      || !Number.isFinite(scheme.score)
      || !sixSlotDiscMap(scheme.driveDiscs, scheme.driveDiscIdsBySlot)) continue
    try {
      const discs = scheme.driveDiscs.map((disc: any) =>
        typeof disc.partition === "number" ? disc : { ...disc, partition: Number(disc.partition) })
      if (discs.some((disc: any) =>
        (ownerId && disc.ownerId != null && disc.ownerId !== ownerId)
        || liveContent.get(normalizedOptimizerDiscId(disc.id)) !== discContent(disc))) continue
      normalizedSchemes.push({ ...scheme, driveDiscs: discs })
    } catch {
      // Malformed stored stats must not invalidate other completed schemes.
      continue
    }
  }
  return normalizedSchemes
}

function discContent(disc: any) {
  return driveDiscContentFingerprint(toCalculatorDriveDisc(disc))
}

function writeSettings(value: any) {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(value))
}

function plainObject(value: any = {}) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {}
  }
  return JSON.parse(JSON.stringify(value))
}

function settingsEnvelope(value: any = null) {
  return SUPPORTED_SETTINGS_VERSIONS.has(Number(value?.version))
    && value?.byAgent
    && typeof value.byAgent === "object"
    && !Array.isArray(value.byAgent)
    ? value
    : null
}

function agentSettingsId(agent: any = null, saved: any = null, fallback = "") {
  return String(agent?.id ?? settingsEnvelope(saved)?.currentAgentId ?? fallback ?? "").trim() || FALLBACK_AGENT_SETTINGS_ID
}

function defaultMainStatLimits(): Record<string, string[]> {
  return {
    "4": [],
    "5": [],
    "6": [],
  }
}

function defaultMinimums(): Record<string, number | null> {
  return {}
}

function normalizeArray(value: any) {
  return Array.isArray(value) ? value.map(String).filter(Boolean) : []
}

const BROWSER_ALGORITHM = "exact-super-bound"

function normalizeFourPieceBuffMode(value: any): "auto" | "manual" {
  return String(value ?? "manual").trim() === "auto" ? "auto" : "manual"
}

function cleanMinimums(value: any = {}) {
  return Object.fromEntries(
    MINIMUM_STAT_KEYS
      .filter(key => Object.prototype.hasOwnProperty.call(value ?? {}, key))
      .map(key => [key, value?.[key]] as const)
      .map(([key, raw]) => [key, raw === "" || raw === null || raw === undefined ? null : Number(raw)])
      .filter(([, raw]) => raw === null || Number.isFinite(raw as number)),
  )
}

function normalizeMinimums(value: any = {}, removeLegacyDefaults = false) {
  const minimums = cleanMinimums(value)
  if (removeLegacyDefaults) {
    for (const key of MINIMUM_STAT_KEYS) {
      if (LEGACY_MINIMUM_DEFAULTS[key] !== undefined && minimums[key] === LEGACY_MINIMUM_DEFAULTS[key]) {
        delete minimums[key]
      }
    }
  }
  return minimums
}

function savedMinimums(saved: any) {
  const values = normalizeMinimums(saved.minimums, saved.minimumDefaultsVersion !== MINIMUM_DEFAULTS_VERSION)
  // Retired pre-v2 energy inputs were percentages (e.g. 140), not panel values.
  if (saved.minimumDefaultsVersion !== MINIMUM_DEFAULTS_VERSION && !saved.minimumPercentUnit) delete values.energyRegen
  // The old integer input displayed 1 as 1%. Fractional ratios from older
  // imports, e.g. 0.72, were never enterable in that integer field.
  if (saved.minimumPercentUnit !== "percent") {
    for (const { key, percentage } of minimumStats) {
      if (!percentage) continue
      const value = values[key]
      if (value != null && value > 0 && value < 1) values[key] = Number((value * 100).toFixed(6))
    }
  }
  return values
}

function cleanMainStatLimits(value: any = {}) {
  return {
    ...defaultMainStatLimits(),
    ...Object.fromEntries(Object.entries(value ?? {}).map(([slot, values]) => [String(slot), normalizeArray(values)])),
  }
}

function canonicalValue(value: any): any {
  if (Array.isArray(value)) {
    return value.map(canonicalValue)
  }
  if (!value || typeof value !== "object") {
    return value
  }
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map(key => [key, canonicalValue(value[key])]),
  )
}

function normalizedSetIds(value: any, fallback: any = "") {
  const values = normalizeArray(value)
  if (!values.length && fallback) {
    values.push(String(fallback))
  }
  return [...new Set(values)].sort()
}

function optimizerSettingsFingerprint(settings: any = {}) {
  const mainStatLimits = cleanMainStatLimits(settings.explicitMainStatLimits ?? settings.mainStatLimits)
  return JSON.stringify(canonicalValue({
    constraintSemanticsVersion: 2,
    algorithm: BROWSER_ALGORITHM,
    fourPieceSetIds: normalizedSetIds(settings.fourPieceSetIds, settings.fourPieceSetId),
    twoPieceSetIds: normalizedSetIds(settings.twoPieceSetIds, settings.twoPieceSetId),
    fourPieceBuffMode: normalizeFourPieceBuffMode(settings.fourPieceBuffMode),
    fourPieceBuffRuntimeInputs: plainObject(settings.fourPieceBuffRuntimeInputs),
    mainStatLimits: Object.fromEntries(Object.entries(mainStatLimits)
      .map(([slot, values]) => [slot, [...new Set(normalizeArray(values))].sort()])),
    minimums: Object.fromEntries(Object.entries(cleanMinimums(settings.minimums)).filter(([, value]) => value != null)),
  }))
}

function optimizerCalculationInputFingerprint(input: any = {}) {
  const rawInput = toRaw(input)
  if (!rawInput || typeof rawInput !== "object" || Array.isArray(rawInput)) {
    return JSON.stringify({ calculationSemanticsVersion: CALCULATION_SEMANTICS_VERSION })
  }
  const calculationInput = Object.fromEntries(
    Object.entries(rawInput)
      .filter(([key]) => !CALCULATION_INPUT_FINGERPRINT_EXCLUDED_KEYS.has(key)),
  )
  return JSON.stringify(canonicalValue({
    ...calculationInput,
    calculationSemanticsVersion: CALCULATION_SEMANTICS_VERSION,
  }))
}

function settingsFromState(state: any) {
  return {
    objective: "damage",
    algorithm: BROWSER_ALGORITHM,
    minimumPercentUnit: "percent",
    fourPieceBuffDefaultsResolved: true,
    fourPieceSetIds: state.fourPieceSetIds,
    fourPieceSetId: state.fourPieceSetIds[0] ?? "",
    twoPieceSetIds: state.twoPieceSetIds,
    fourPieceBuffMode: state.fourPieceBuffMode,
    fourPieceBuffRuntimeInputs: state.fourPieceBuffRuntimeInputs,
    mainStatLimits: state.mainStatLimits,
    minimums: cleanMinimums(state.minimums),
    enableUpperBoundPruning: true,
  }
}

function optimizerDriveDiscSets(catalog: any = null) {
  return catalog?.displayDriveDiscSets ?? catalog?.driveDiscSets ?? []
}

function preferredDriveDiscDefaultSetIds(agent: any = null, catalog: any = null) {
  const legacy = agent?.preferredDriveDiscs?.defaultSetId
    ?? agent?.preferredDriveDiscs?.defaultSet
    ?? agent?.defaultDriveDiscSetId
    ?? ""
  const raw = agent?.preferredDriveDiscs?.defaultSetIds ?? (legacy ? [legacy] : [])
  const setIds = [...new Set(normalizeArray(Array.isArray(raw) ? raw : [raw]))]
  if (!catalog) return setIds
  const validIds = new Set(optimizerDriveDiscSets(catalog).map((set: any) => String(set?.id ?? "")).filter(Boolean))
  return setIds.filter(setId => validIds.has(setId))
}

export function preferredFourPieceBuffRuntimeInputs(agent: any = null, catalog: any = null) {
  const preferred = agent?.preferredDriveDiscs?.defaultFourPieceBuffRuntimeInputs
  if (!preferred || typeof preferred !== "object" || Array.isArray(preferred)) return {}
  const visibleSetIds = new Set(optimizerDriveDiscSets(catalog)
    .map((set: any) => String(set?.id ?? "").trim())
    .filter(Boolean))
  return Object.fromEntries(Object.entries(preferred).filter(([id, runtime]) => {
    const match = String(id).match(/^driveDisc4pc:(.+)\.(self|team)$/)
    return Boolean(match)
      && (!catalog || visibleSetIds.has(String(match?.[1] ?? "")))
      && runtime && typeof runtime === "object" && !Array.isArray(runtime)
  }).map(([id, runtime]) => [id, plainObject(runtime)]))
}

function mergeFourPieceBuffRuntimeInputs(defaults: any = {}, saved: any = {}) {
  const merged = plainObject(defaults)
  if (!saved || typeof saved !== "object" || Array.isArray(saved)) return merged
  for (const [id, rawRuntime] of Object.entries(saved)) {
    const runtime: any = rawRuntime
    if (!runtime || typeof runtime !== "object" || Array.isArray(runtime)) {
      merged[id] = runtime
      continue
    }
    const current: any = merged[id] && typeof merged[id] === "object" && !Array.isArray(merged[id]) ? merged[id] : {}
    const effects = runtime.effects && typeof runtime.effects === "object" && !Array.isArray(runtime.effects)
      ? Object.fromEntries(Object.entries(runtime.effects).map(([effectId, effectRuntime]) => {
          const base = current.effects?.[effectId]
          return [effectId, effectRuntime && typeof effectRuntime === "object" && !Array.isArray(effectRuntime)
            ? { ...(base ?? {}), ...effectRuntime }
            : effectRuntime]
        }))
      : runtime.effects
    merged[id] = { ...current, ...runtime, ...(effects !== undefined ? { effects: { ...(current.effects ?? {}), ...effects } } : {}) }
  }
  return merged
}

function firstDriveDiscSetId(catalog: any = null) {
  return String(optimizerDriveDiscSets(catalog)[0]?.id ?? "").trim()
}

export function recommendedMainStats(agent: any) {
  const preferredMainStatLimits = agent?.preferredDriveDiscs?.mainStatLimits
    ?? agent?.preferredDriveDiscs?.mainStats
    ?? agent?.preferredDriveDiscs
    ?? {}
  return Object.fromEntries(["4", "5", "6"].map(slot => {
    const value = preferredMainStatLimits[slot]
    return [slot, normalizeArray(Array.isArray(value) ? value : [value ?? ""])]
  }))
}

function normalizeOptimizerSettings(value: any = {}, catalog: any = null, agent: any = null) {
  const saved = value && typeof value === "object" && !Array.isArray(value) ? value : {}
  const visibleSetIds = new Set(
    optimizerDriveDiscSets(catalog)
      .map((set: any) => String(set?.id ?? "").trim())
      .filter(Boolean),
  )
  const preferredFourPieceSetIds = preferredDriveDiscDefaultSetIds(agent, catalog)
  const legacySavedSetId = String(saved.fourPieceSetId ?? "").trim()
  const rawSavedFourPieceSetIds = normalizeArray(
    saved.fourPieceSetIds ?? (legacySavedSetId ? [legacySavedSetId] : []),
  )
  const savedFourPieceSetIds = [...new Set(rawSavedFourPieceSetIds)]
    .filter(id => !catalog || visibleSetIds.has(id))
  const hasSavedFourPieceSets = saved.fourPieceSetIds !== undefined || saved.fourPieceSetId !== undefined
  const hasManualFourPieceSet = (saved.fourPieceSetSource === "manual"
    || (saved.fourPieceSetSource !== "preferred" && hasSavedFourPieceSets))
    && (savedFourPieceSetIds.length > 0 || rawSavedFourPieceSetIds.length === 0)
  const fourPieceSetIds = hasManualFourPieceSet
    ? savedFourPieceSetIds
    : preferredFourPieceSetIds.length
      ? preferredFourPieceSetIds
      : savedFourPieceSetIds.length
        ? savedFourPieceSetIds
        : [firstDriveDiscSetId(catalog)].filter(Boolean)
  const preferredTwoPieceSetIds = [...new Set(normalizeArray(agent?.preferredDriveDiscs?.defaultTwoPieceSetIds))]
    .filter(id => !catalog || visibleSetIds.has(id))
  const legacyTwoPieceSetId = String(saved.twoPieceSetId ?? "").trim()
  const savedTwoPieceSetIds = [...new Set(normalizeArray(saved.twoPieceSetIds
    ?? (legacyTwoPieceSetId ? [legacyTwoPieceSetId] : [])))]
    .filter(id => !catalog || visibleSetIds.has(id))
  // Recommendations initialize missing settings; saved choices (including empty) win.
  const migrateTwoPieceDefaults = preferredTwoPieceSetIds.length > 0
    && Number(saved.twoPieceDefaultsVersion ?? 0) < TWO_PIECE_DEFAULTS_VERSION
  const hasSavedTwoPieceSets = saved.twoPieceSetIds !== undefined || saved.twoPieceSetId !== undefined
  const followsTwoPieceDefaults = saved.twoPieceSetSource === "preferred"
    || (!hasSavedTwoPieceSets && saved.twoPieceSetSource !== "manual")
  const migrateFourPieceBuffDefaults = Number(saved.fourPieceBuffDefaultsVersion ?? 0) < FOUR_PIECE_BUFF_DEFAULTS_VERSION
  const migratePreferredFourPieceBuffDefaults = Number(saved.preferredFourPieceBuffDefaultsVersion ?? 0) < PREFERRED_FOUR_PIECE_BUFF_DEFAULTS_VERSION
  const defaultFourPieceBuffRuntimeInputs = preferredFourPieceBuffRuntimeInputs(agent, catalog)
  const preferredMainStatLimits = recommendedMainStats(agent)
  // Store output is the UI's source of truth: new configurations materialize the
  // recommended main stats so they show as checked. Core still applies the same
  // recommendations when a slot is omitted for direct/Node callers; both layers
  // must keep "explicit empty array means unrestricted" semantics.
  // Existing empty slots mean unrestricted.
  const mainStatLimits = Object.fromEntries(["4", "5", "6"].map(slot =>
    [slot, saved.mainStatLimits?.[slot] ?? preferredMainStatLimits[slot]]))
  return {
    algorithm: BROWSER_ALGORITHM,
    fourPieceSetIds,
    fourPieceSetSource: hasManualFourPieceSet ? "manual" : "preferred",
    twoPieceSetIds: followsTwoPieceDefaults ? preferredTwoPieceSetIds : savedTwoPieceSetIds,
    twoPieceSetSource: followsTwoPieceDefaults ? "preferred" : "manual",
    twoPieceDefaultsVersion: migrateTwoPieceDefaults
      ? TWO_PIECE_DEFAULTS_VERSION : Number(saved.twoPieceDefaultsVersion ?? 0),
    fourPieceBuffDefaultsVersion: FOUR_PIECE_BUFF_DEFAULTS_VERSION,
    preferredFourPieceBuffDefaultsVersion: PREFERRED_FOUR_PIECE_BUFF_DEFAULTS_VERSION,
    fourPieceBuffMode: migrateFourPieceBuffDefaults ? "manual" : normalizeFourPieceBuffMode(saved.fourPieceBuffMode),
    fourPieceBuffRuntimeInputs: migratePreferredFourPieceBuffDefaults
      ? mergeFourPieceBuffRuntimeInputs(defaultFourPieceBuffRuntimeInputs, saved.fourPieceBuffRuntimeInputs)
      : plainObject(saved.fourPieceBuffRuntimeInputs),
    mainStatLimits: cleanMainStatLimits(mainStatLimits),
    minimums: savedMinimums(saved),
    minimumExtras: cleanMinimumExtras(saved.minimumExtras),
  }
}

function optimizerSettingsPayload(state: any = {}, previous: any = {}) {
  const fourPieceSetIds = [...new Set(normalizeArray(state.fourPieceSetIds))]
  return {
    ...plainObject(previous),
    // Dormant automatic-mode overrides are retained outside the active Worker input.
    ...(previous.fourPieceBuffMode === "auto" && state.fourPieceBuffMode === "manual" && previous.fourPieceBuffRuntimeInputs
      ? { legacyAutoRuntimeInputs: plainObject(previous.fourPieceBuffRuntimeInputs) } : {}),
    algorithm: BROWSER_ALGORITHM,
    fourPieceSetId: fourPieceSetIds[0] ?? "",
    fourPieceSetIds,
    fourPieceSetSource: state.fourPieceSetSource === "manual" ? "manual" : "preferred",
    twoPieceSetIds: normalizeArray(state.twoPieceSetIds),
    twoPieceSetSource: state.twoPieceSetSource === "manual" ? "manual" : "preferred",
    twoPieceDefaultsVersion: Number(state.twoPieceDefaultsVersion ?? 0),
    fourPieceBuffDefaultsVersion: FOUR_PIECE_BUFF_DEFAULTS_VERSION,
    preferredFourPieceBuffDefaultsVersion: PREFERRED_FOUR_PIECE_BUFF_DEFAULTS_VERSION,
    fourPieceBuffMode: normalizeFourPieceBuffMode(state.fourPieceBuffMode),
    fourPieceBuffRuntimeInputs: plainObject(state.fourPieceBuffRuntimeInputs),
    mainStatLimits: cleanMainStatLimits(state.mainStatLimits),
    minimumDefaultsVersion: MINIMUM_DEFAULTS_VERSION,
    minimumPercentUnit: "percent",
    minimums: normalizeMinimums(state.minimums),
    minimumExtras: cleanMinimumExtras(state.minimumExtras),
  }
}

function storedOptimizerSettingsForAgent(saved: any = null, agentId = "") {
  const envelope = settingsEnvelope(saved)
  if (envelope) {
    return envelope.byAgent?.[agentId] ?? {}
  }
  return saved && typeof saved === "object" && !Array.isArray(saved) ? saved : {}
}

function numeric(value: unknown, fallback = 0) {
  const parsed = Number(value)
  return Number.isFinite(parsed) ? parsed : fallback
}

function processedCombinationCount(metrics: any = {}, fallback: unknown = null) {
  if (fallback !== null && fallback !== undefined) {
    return numeric(fallback)
  }
  return numeric(
    metrics?.processedCombinationCount
      ?? (numeric(metrics?.evaluated) + numeric(metrics?.prunedBySuperBound)),
  )
}

function percentFromProgress(progress: any = {}, metrics: any = {}) {
  const direct = Number(progress?.percent ?? metrics?.percent)
  if (Number.isFinite(direct)) {
    return Math.max(0, Math.min(100, direct))
  }
  const estimated = numeric(progress?.estimatedCombinationCount ?? metrics?.estimatedCombinationCount)
  if (progress?.status === "complete" && estimated > 0) {
    return 100
  }
  if (estimated <= 0) {
    return 0
  }
  return Math.max(0, Math.min(100, (processedCombinationCount(metrics, progress?.evaluated) / estimated) * 100))
}

function mergeProgress(previous: any = null, progress: any = {}) {
  const metrics = {
    ...(previous?.metrics ?? {}),
    ...(progress?.metrics ?? {}),
  }
  const estimatedCombinationCount = numeric(
    progress?.estimatedCombinationCount
      ?? metrics.estimatedCombinationCount
      ?? previous?.estimatedCombinationCount,
  )
  const evaluated = processedCombinationCount(metrics, progress?.evaluated ?? previous?.evaluated)
  const percent = percentFromProgress({ ...previous, ...progress, evaluated, estimatedCombinationCount }, metrics)
  return {
    ...(previous ?? {}),
    ...(progress ?? {}),
    status: progress?.status ?? previous?.status ?? "idle",
    settings: progress?.settings ?? previous?.settings ?? null,
    metrics,
    evaluated,
    estimatedCombinationCount,
    percent,
    elapsedMs: numeric(progress?.elapsedMs ?? previous?.elapsedMs),
  }
}

interface OptimizerDisc {
  id: string | number
  ownerId?: string
  setId?: string
  setName?: string
  partition?: number
  rarity?: string
  level?: number
  maxLevel?: number
  locked?: boolean
  equippedBy?: string | null
  reservedForAgentId?: string | null
  excludedForAgentIds?: string[]
  mainStat?: object | null
  subStats?: object[]
  source?: { type?: string; sequence?: number; rawIndex?: number }
}

interface OptimizerInventory {
  version?: number
  currentOwnerId?: string
  owners?: { id: string; label?: string; name?: string }[]
  driveDiscs?: OptimizerDisc[]
}

function cloneOptimizerDriveDisc(disc: Partial<OptimizerDisc> = {}, ownerId = "default") {
  return {
    id: disc.id,
    ownerId: disc.ownerId ?? ownerId,
    setId: disc.setId,
    setName: disc.setName,
    partition: disc.partition,
    rarity: disc.rarity,
    level: disc.level,
    maxLevel: disc.maxLevel,
    locked: Boolean(disc.locked),
    equippedBy: disc.equippedBy ?? null,
    reservedForAgentId: disc.reservedForAgentId ?? null,
    excludedForAgentIds: Array.isArray(disc.excludedForAgentIds) ? [...disc.excludedForAgentIds] : [],
    mainStat: disc.mainStat ? { ...disc.mainStat } : null,
    subStats: Array.isArray(disc.subStats) ? disc.subStats.map(stat => ({ ...stat })) : [],
    source: disc.source
      ? {
          type: disc.source.type,
          sequence: disc.source.sequence,
          rawIndex: disc.source.rawIndex,
        }
      : undefined,
  }
}


function optimizerStorePayload(sourceStore: OptimizerInventory = {}, ownerId = "default") {
  const normalizedOwnerId = String(ownerId || sourceStore?.currentOwnerId || "default")
  const owner = (sourceStore?.owners ?? []).find(item => item.id === normalizedOwnerId)
  const ownerPayload = owner
    ? {
        id: String(owner.id ?? normalizedOwnerId),
        label: String(owner.label ?? owner.name ?? owner.id ?? normalizedOwnerId),
      }
    : { id: normalizedOwnerId, label: normalizedOwnerId || "默认用户" }
  return {
    version: sourceStore?.version ?? 1,
    currentOwnerId: normalizedOwnerId,
    owners: [ownerPayload],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: (sourceStore?.driveDiscs ?? [])
      .filter(disc => (disc.ownerId ?? "default") === normalizedOwnerId)
      .map(disc => cloneOptimizerDriveDisc(disc, normalizedOwnerId)),
  }
}

function resultReason(result: any = {}) {
  return result?.error?.reason
    ?? result?.reason
    ?? "没有符合条件的结果。请放宽 2 件套、主词条或最小值限制后重试。"
}

export const useOptimizerStore = defineStore("optimizer", {
  state: () => ({
    status: "idle" as OptimizerStatus,
    activeAgentId: "",
    algorithm: BROWSER_ALGORITHM,
    fourPieceSetIds: [] as string[],
    fourPieceSetSource: "preferred" as "preferred" | "manual",
    twoPieceSetIds: [] as string[],
    twoPieceSetSource: "preferred" as "preferred" | "manual",
    twoPieceDefaultsVersion: 0,
    fourPieceBuffDefaultsVersion: FOUR_PIECE_BUFF_DEFAULTS_VERSION,
    preferredFourPieceBuffDefaultsVersion: PREFERRED_FOUR_PIECE_BUFF_DEFAULTS_VERSION,
    fourPieceBuffMode: "manual" as "auto" | "manual",
    fourPieceBuffRuntimeInputs: {} as Record<string, any>,
    mainStatLimits: defaultMainStatLimits(),
    minimums: defaultMinimums(),
    minimumExtras: [] as string[],
    metrics: null as any,
    progressMetrics: null as any,
    progress: null as any,
    results: [] as any[],
    resultSchemes: [] as any[],
    resultsAreProvisional: false,
    completedOwnerId: "",
    completedAgentId: "",
    completedSettings: null as any,
    completedSettingsFingerprint: "",
    completedInventoryFingerprint: "",
    completedCalculationInputFingerprint: "",
    /** 当前结果来自本地保存的上次优化时为保存时间（ISO），本次运行得到的结果为空串 */
    restoredResultsSavedAt: "",
    /** 目录元数据指纹；目录/应用内容变化后不恢复旧结果 */
    catalogFingerprint: "",
    error: "",
    cancelRequested: false,
  }),
  getters: {
    isBusy: state => state.status === "estimating" || state.status === "preparing" || state.status === "running" || state.status === "cancelling",
    fourPieceSetId: state => state.fourPieceSetIds[0] ?? "",
    selectedResult: state => (rank: number) => state.resultSchemes.find((item: any) => Number(item.rank) === Number(rank)),
    settings: state => settingsFromState(state),
    resultsAreStale: state => Boolean(
      state.resultSchemes.length
      && state.completedSettingsFingerprint
      && state.completedSettingsFingerprint !== optimizerSettingsFingerprint(settingsFromState(state)),
    ),
    inventoryRestrictionsChanged: state => (store: any, ownerId: string, agentId: string) => Boolean(
      state.completedInventoryFingerprint
      && state.resultSchemes.length
      && state.completedInventoryFingerprint !== driveDiscOptimizationInventoryFingerprint(store, { ownerId, agentId }),
    ),
    calculationInputChanged: state => (input: any) => Boolean(
      state.resultSchemes.length
      && state.completedCalculationInputFingerprint
      && state.completedCalculationInputFingerprint !== optimizerCalculationInputFingerprint(input),
    ),
  },
  actions: {
    initialize(catalog: any = null, agent: any = null) {
      this.loadAgentSettings(agent, catalog)
    },
    applySettings(settings: any = {}) {
      this.algorithm = BROWSER_ALGORITHM
      this.fourPieceSetIds = settings.fourPieceSetIds
      this.fourPieceSetSource = settings.fourPieceSetSource
      this.twoPieceSetIds = settings.twoPieceSetIds
      this.twoPieceSetSource = settings.twoPieceSetSource
      this.twoPieceDefaultsVersion = settings.twoPieceDefaultsVersion
      this.fourPieceBuffDefaultsVersion = settings.fourPieceBuffDefaultsVersion
      this.preferredFourPieceBuffDefaultsVersion = settings.preferredFourPieceBuffDefaultsVersion
      this.fourPieceBuffMode = normalizeFourPieceBuffMode(settings.fourPieceBuffMode)
      this.fourPieceBuffRuntimeInputs = settings.fourPieceBuffRuntimeInputs
      this.mainStatLimits = settings.mainStatLimits
      this.minimums = settings.minimums
      this.minimumExtras = settings.minimumExtras
    },
    loadAgentSettings(agent: any = null, catalog: any = null) {
      const saved = readSettings()
      const agentId = agentSettingsId(agent, saved, this.activeAgentId)
      const settings = normalizeOptimizerSettings(storedOptimizerSettingsForAgent(saved, agentId), catalog, agent)
      this.activeAgentId = agentId
      this.applySettings(settings)
      this.persistSettings()
    },
    applyAgentPreferredDriveDiscSet(agent: any = null, catalog: any = null) {
      if (this.fourPieceSetSource === "manual") return
      const preferredFourPieceSetIds = preferredDriveDiscDefaultSetIds(agent, catalog)
      if (!preferredFourPieceSetIds.length
        || JSON.stringify(preferredFourPieceSetIds) === JSON.stringify(this.fourPieceSetIds)) {
        return
      }
      this.fourPieceSetIds = preferredFourPieceSetIds
      this.fourPieceSetSource = "preferred"
      this.persistSettings()
    },
    persistSettings(overrides?: Record<string, unknown>) {
      const saved = readSettings()
      const envelope = settingsEnvelope(saved)
      const currentAgentId = this.activeAgentId || agentSettingsId(null, saved)
      const previousAgentSettings = envelope?.byAgent?.[currentAgentId]
        ?? storedOptimizerSettingsForAgent(saved, currentAgentId)
      const byAgent = {
        ...(envelope?.byAgent ?? {}),
        [currentAgentId]: optimizerSettingsPayload(overrides ? { ...this.$state, ...overrides } : this, previousAgentSettings),
      }
      writeSettings({
        ...plainObject(envelope),
        version: SETTINGS_VERSION,
        currentAgentId,
        byAgent,
      })
    },
    setFourPieceSet(id: string) {
      this.setFourPieceSets(id ? [id] : [])
    },
    setFourPieceSets(ids: string[], expectedAgent?: string) {
      if (expectedAgent !== undefined && expectedAgent !== this.activeAgentId) return
      this.fourPieceSetIds = [...new Set(normalizeArray(ids))]
      this.fourPieceSetSource = "manual"
      this.persistSettings()
    },
    setTwoPieceSetIds(ids: string[], expectedAgent?: string) {
      if (expectedAgent !== undefined && expectedAgent !== this.activeAgentId) return
      this.twoPieceSetIds = [...new Set(normalizeArray(ids))]
      this.twoPieceSetSource = "manual"
      this.persistSettings()
    },
    applyAdvancedSettings(settings: any = {}, expectedAgent?: string) {
      if (expectedAgent !== undefined && expectedAgent !== this.activeAgentId) return
      const next = {
        algorithm: BROWSER_ALGORITHM,
        fourPieceBuffMode: normalizeFourPieceBuffMode(settings.fourPieceBuffMode),
        fourPieceBuffRuntimeInputs: plainObject(settings.fourPieceBuffRuntimeInputs),
        mainStatLimits: cleanMainStatLimits(settings.mainStatLimits),
        minimums: normalizeMinimums(settings.minimums),
        minimumExtras: cleanMinimumExtras(settings.minimumExtras ?? this.minimumExtras),
      }
      // Commit only after localStorage accepted the entire draft.
      this.persistSettings(next)
      Object.assign(this, next)
    },
    setMainStatLimits(limits: any = {}) {
      this.mainStatLimits = cleanMainStatLimits(limits)
      this.persistSettings()
    },
    setMinimums(minimums: any = {}) {
      this.minimums = normalizeMinimums(minimums)
      this.persistSettings()
    },
    setFourPieceBuffRuntimeInputs(inputs: any = {}) {
      this.fourPieceBuffRuntimeInputs = plainObject(inputs)
      this.persistSettings()
    },
    toggleMainStatLimit(slot: string | number, stat: string) {
      const key = String(slot)
      const values = new Set(this.mainStatLimits[key] ?? [])
      if (values.has(stat)) {
        values.delete(stat)
      } else {
        values.add(stat)
      }
      this.mainStatLimits = {
        ...this.mainStatLimits,
        [key]: [...values],
      }
      this.persistSettings()
    },
    clearMainStatLimit(slot: string | number) {
      this.mainStatLimits = {
        ...this.mainStatLimits,
        [String(slot)]: [],
      }
      this.persistSettings()
    },
    setMinimum(stat: string, value: number | null) {
      if (!MINIMUM_STAT_KEYS.includes(stat)) {
        return
      }
      this.minimums = {
        ...this.minimums,
        [stat]: value === null || value === undefined || !Number.isFinite(Number(value)) ? null : Number(value),
      }
      this.persistSettings()
    },
    setFourPieceBuffMode(mode: "auto" | "manual") {
      this.fourPieceBuffMode = mode === "manual" ? "manual" : "auto"
      this.persistSettings()
    },
    setFourPieceBuffRuntimeInput(id: string, runtime: any) {
      this.fourPieceBuffRuntimeInputs = {
        ...this.fourPieceBuffRuntimeInputs,
        [id]: runtime,
      }
      this.persistSettings()
    },
    reset() {
      optimizerSession(this).finish()
      this.resultsAreProvisional = false
      this.status = "idle"
      this.metrics = null
      this.progressMetrics = null
      this.progress = null
      this.results = []
      this.resultSchemes = []
      this.completedOwnerId = ""
      this.completedAgentId = ""
      this.completedSettings = null
      this.completedSettingsFingerprint = ""
      this.completedInventoryFingerprint = ""
      this.completedCalculationInputFingerprint = ""
      this.restoredResultsSavedAt = ""
      this.error = ""
      this.cancelRequested = false
    },
    setCatalogFingerprint(value: string) {
      this.catalogFingerprint = String(value ?? "")
    },
    saveCompletedResults(ownerId: string, agentId: string) {
      if (!ownerId || !agentId || !this.resultSchemes.length || this.resultsAreProvisional) return
      const entries = readSavedResults()
      entries[savedResultsKey(ownerId, agentId)] = {
        savedAt: new Date().toISOString(),
        calculationSemanticsVersion: CALCULATION_SEMANTICS_VERSION,
        catalogFingerprint: this.catalogFingerprint,
        resultSchemes: cloneWorkerPayload(this.resultSchemes),
        completedSettings: cloneWorkerPayload(this.completedSettings),
        completedSettingsFingerprint: this.completedSettingsFingerprint,
        completedInventoryFingerprint: this.completedInventoryFingerprint,
        completedCalculationInputFingerprint: this.completedCalculationInputFingerprint,
      }
      writeSavedResults(entries)
    },
    ensureResultContext(ownerId: string, agentId: string, catalogFingerprint = "") {
      if (this.isBusy || !this.resultSchemes.length) return
      const cleanOwner = String(ownerId ?? "")
      const cleanAgent = String(agentId ?? "")
      if (
        (this.completedOwnerId && cleanOwner && this.completedOwnerId !== cleanOwner)
        || (this.completedAgentId && cleanAgent && this.completedAgentId !== cleanAgent)
        || (catalogFingerprint && this.catalogFingerprint && this.catalogFingerprint !== catalogFingerprint)
      ) {
        this.reset()
      }
    },
    /**
     * 恢复该账号、角色上次保存的优化结果。方案中任一驱动盘已删除或词条已变化时丢弃该方案；
     * 正在优化或同账号有效内存结果时不覆盖；若内存结果属于其他账号或角色则先释放再恢复。
     */
    restoreSavedResults(ownerId: string, agentId: string, inventoryDiscs: any[] = [], catalogFingerprint = "") {
      this.ensureResultContext(ownerId, agentId, catalogFingerprint)
      if (this.isBusy || !ownerId || !agentId) return false
      let liveContent: Map<string, string> | undefined
      const validSchemes = (schemes: any[]) => {
        liveContent ??= buildLiveDiscContentMap(inventoryDiscs)
        return filterValidSchemes(schemes, liveContent)
      }
      if (this.resultSchemes.length) {
        if (!this.completedOwnerId) return false
        const validInMemory = validSchemes(this.resultSchemes)
        if (validInMemory.length === this.resultSchemes.length) return false
        if (validInMemory.length > 0) {
          this.resultSchemes = validInMemory
          if (this.results.length) {
            const survivingRanks = new Set(validInMemory.map((item: any) => Number(item.rank)))
            this.results = this.results.filter((item: any) => survivingRanks.has(Number(item?.rank)))
          }
          return true
        }
        this.reset()
      }
      const entry = readSavedResults()[savedResultsKey(ownerId, agentId)]
      if (!entry || !Array.isArray(entry.resultSchemes)) return false
      // Calculation semantics changes (e.g. out-of-combat rounding / Sheer Force split)
      // invalidate cached schemes even when catalog and inventory are unchanged.
      if (entry.calculationSemanticsVersion !== CALCULATION_SEMANTICS_VERSION) return false
      if (entry.completedSettings?.algorithm !== BROWSER_ALGORITHM) return false
      // Catalog changes can alter scoring without touching the inventory; a
      // result saved under another catalog must not be shown as usable.
      if (catalogFingerprint && entry.catalogFingerprint !== catalogFingerprint) return false
      const schemes = validSchemes(entry.resultSchemes)
      if (!schemes.length) return false
      this.resultSchemes = schemes
      this.results = []
      this.resultsAreProvisional = false
      this.completedOwnerId = String(ownerId)
      this.completedAgentId = String(agentId)
      if (catalogFingerprint) this.catalogFingerprint = catalogFingerprint
      this.completedSettings = entry.completedSettings ?? null
      this.completedSettingsFingerprint = String(entry.completedSettingsFingerprint ?? "")
      this.completedInventoryFingerprint = String(entry.completedInventoryFingerprint ?? "")
      this.completedCalculationInputFingerprint = String(entry.completedCalculationInputFingerprint ?? "")
      this.restoredResultsSavedAt = String(entry.savedAt ?? "")
      this.status = "idle"
      this.error = ""
      return true
    },
    disposeRuntime() {
      if (this.isBusy) this.cancel()
      else optimizerSession(this).finish()
    },
    failBeforeRun(message: string, settings: any = null) {
      this.resultsAreProvisional = false
      optimizerSession(this).finish()
      this.status = "error"
      this.error = message
      this.results = []
      this.resultSchemes = []
      this.completedOwnerId = ""
      this.completedAgentId = ""
      this.completedSettings = null
      this.completedSettingsFingerprint = ""
      this.completedInventoryFingerprint = ""
      this.completedCalculationInputFingerprint = ""
      this.cancelRequested = false
      this.progress = null
      this.applyProgress({
        status: "error",
        settings,
        metrics: {
          candidateCountsBySlot: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0, 6: 0 },
          estimatedCombinationCount: 0,
          processedCombinationCount: 0,
        },
        evaluated: 0,
        estimatedCombinationCount: 0,
        percent: 0,
        elapsedMs: 0,
      })
    },
    inputWithSettings(input: CalculationRequest, sourceStore: OptimizerInventory | null = null) {
      const ownerId = String(input?.ownerId ?? sourceStore?.currentOwnerId ?? "default")
      return {
        ...input,
        ownerId,
        settings: {
          ...(input?.settings ?? {}),
          ...this.settings,
          ownerId,
        },
      }
    },
    applyProgress(progress: any = {}) {
      this.progress = mergeProgress(this.progress, progress)
      this.metrics = this.progress.metrics
      this.progressMetrics = this.progress
    },
    preview(catalog: object, store: OptimizerInventory, input: CalculationRequest) {
      if (this.resultsAreProvisional) clearPartialResultState(this)
      this.cancelRequested = false
      this.status = "estimating"
      this.error = ""
      const prepare = () => {
        const runtime = optimizerSession(this)
        const session = runtime.start()
        const { worker, id } = session
        const workerInput = this.inputWithSettings(input, store)
        const workerStore = optimizerStorePayload(store, workerInput.ownerId)
        const workerCatalog = runtime.catalogForWorker(catalog)
        return { session, worker, id, workerInput, workerStore, workerCatalog }
      }
      let prepared: ReturnType<typeof prepare>
      try {
        prepared = prepare()
      } catch (error) {
        optimizerSession(this).finish()
        this.error = error instanceof Error ? error.message : String(error)
        this.status = "error"
        return Promise.resolve(null)
      }
      const { session, worker, id, workerInput, workerStore, workerCatalog } = prepared
      return new Promise(resolve => {
        session.begin(resolve, () => {
          this.error = "预估长时间未响应，已停止，请重试。"
          this.status = "error"
          session.finish(true)
        })
        worker.onmessage = event => {
          if (!session.currentTask()) return
          const classified = classifyWorkerReply(event.data, id, "preview")
          if (classified.kind === "ignore" || classified.kind === "invalid-progress") {
            return
          }
          if (classified.kind === "invalid-terminal") {
            this.error = classified.error
            this.status = "error"
            session.finish(true)
            return
          }
          const message = classified.message
          if (message.type === "preview") {
            this.applyProgress({
              status: "preview",
              settings: message.preview?.settings,
              metrics: message.preview?.metrics ?? {},
              evaluated: message.preview?.metrics?.processedCombinationCount ?? message.preview?.metrics?.evaluated ?? 0,
              estimatedCombinationCount: message.preview?.metrics?.estimatedCombinationCount ?? 0,
              percent: 0,
            })
            this.status = "idle"
            session.finish(false, message.preview)
          } else {
            this.error = message.type === "error" ? message.error : "预估失败"
            this.status = "error"
            session.finish(true)
          }
        }
        worker.onerror = event => {
          if (!session.currentTask()) return
          this.error = event.message
          this.status = "error"
          session.finish(true)
        }
        try {
          worker.postMessage({
            type: "preview",
            runId: id,
            ...(workerCatalog ? { catalog: workerCatalog } : {}),
            store: workerStore,
            input: cloneWorkerPayload(workerInput),
          } satisfies WorkerRequest)
        } catch (error) {
          this.error = error instanceof Error ? error.message : String(error)
          this.status = "error"
          session.finish(true)
        }
      })
    },
    async run(catalog: object, store: OptimizerInventory, input: CalculationRequest) {
      this.status = "preparing"
      this.resultsAreProvisional = false
      this.restoredResultsSavedAt = ""
      this.error = ""
      this.results = []
      this.resultSchemes = []
      this.completedOwnerId = ""
      this.completedAgentId = ""
      this.completedSettings = null
      this.completedSettingsFingerprint = ""
      this.completedInventoryFingerprint = ""
      this.completedCalculationInputFingerprint = ""
      this.cancelRequested = false
      this.progress = null
      this.applyProgress({
        status: "preparing",
        metrics: {},
        evaluated: 0,
        estimatedCombinationCount: 0,
        percent: 0,
        elapsedMs: 0,
      })
      const prepare = () => {
        const runtime = optimizerSession(this)
        const session = runtime.start()
        const { worker, id } = session
        const workerInput = this.inputWithSettings(input, store)
        const submittedSettingsFingerprint = optimizerSettingsFingerprint(workerInput.settings)
        const submittedCalculationInputFingerprint = optimizerCalculationInputFingerprint(workerInput)
        const inventoryFingerprint = driveDiscOptimizationInventoryFingerprint(store, {
          ownerId: workerInput.ownerId,
          agentId: workerInput.agentId,
        })
        const workerStore = optimizerStorePayload(store, workerInput.ownerId)
        const workerCatalog = runtime.catalogForWorker(catalog)
        const workerRequestInput = cloneWorkerPayload(workerInput)
        return { session, worker, id, workerInput, workerStore, workerCatalog, submittedSettingsFingerprint, submittedCalculationInputFingerprint, inventoryFingerprint, workerRequestInput }
      }
      let prepared: ReturnType<typeof prepare>
      try {
        prepared = prepare()
      } catch (error) {
        optimizerSession(this).finish()
        this.error = error instanceof Error ? error.message : String(error)
        this.status = "error"
        return
      }
      const { session, worker, id, workerInput, workerStore, workerCatalog, submittedSettingsFingerprint, submittedCalculationInputFingerprint, inventoryFingerprint, workerRequestInput } = prepared
      await new Promise<void>(resolve => {
        const finishRun = (terminate = false) => session.finish(terminate)
        const failRunWithError = (errorText: string) => {
          this.error = errorText
          this.status = "error"
          clearPartialResultState(this)
          this.applyProgress({
            status: "error",
            percent: this.progress?.percent ?? 0,
            elapsedMs: this.progress?.elapsedMs ?? 0,
          })
          finishRun(true)
        }
        const failStalledRun = () => {
          failRunWithError("优化 Worker 长时间没有返回进度，已自动停止。通常是候选数据准备或剪枝计划构建过重，请先限定 2 件套或 4/5/6 号位主词条后重试。")
        }
        session.begin(() => resolve(), failStalledRun)

        worker.onmessage = event => {
          if (!session.currentTask()) return
          const classified = classifyWorkerReply(event.data, id)
          if (classified.kind === "ignore" || classified.kind === "invalid-progress") {
            return
          }
          if (classified.kind === "invalid-terminal") {
            failRunWithError(classified.error)
            return
          }
          const message = classified.message
          session.touch()
          if (message.type === "started") {
            if (this.status !== "cancelling" && this.status !== "cancelled") {
              this.status = "preparing"
            }
            this.applyProgress({
              status: "preparing",
              ...(message.job ?? {}),
            })
            return
          }
          if (message.type === "preview") {
            const job = message.job ?? {}
            const metrics = job.metrics ?? {}
            if (this.status !== "cancelling" && this.status !== "cancelled") {
              this.status = "running"
            }
            this.applyProgress({
              status: "preview",
              settings: job.settings,
              metrics,
              evaluated: job.evaluated ?? processedCombinationCount(metrics),
              estimatedCombinationCount: job.estimatedCombinationCount ?? metrics.estimatedCombinationCount ?? 0,
              percent: job.percent ?? 0,
              elapsedMs: job.elapsedMs ?? this.progress?.elapsedMs ?? 0,
            })
            return
          }
          if (message.type === "progress") {
            if (this.status !== "cancelling" && this.status !== "cancelled") {
              this.status = message.job?.status === "preparing" ? "preparing" : "running"
            }
            this.applyProgress(message.job ?? {})
            if (message.job?.currentResults?.length && !this.cancelRequested) {
              this.resultsAreProvisional = true
              this.resultSchemes = message.job.currentResults.map((row: any) => ({ ...row, driveDiscs: row.driveDiscs ?? [] }))
            }
            return
          }
          if (message.type === "complete") {
            this.resultsAreProvisional = false
            const result = message.result ?? message.job?.result ?? {}
            const metrics = result.metrics ?? {}
            const rawResults = result.results ?? []
            // Final rows refer to at most 60 discs. Fingerprint only those IDs
            // from the submitted snapshot, never the mutable current inventory.
            const needed = new Set<string>()
            for (const row of rawResults) {
              for (const disc of row.driveDiscs) needed.add(normalizedOptimizerDiscId(disc.id))
            }
            const validatedResults = rawResults.length
              ? filterValidSchemes(rawResults, buildLiveDiscContentMap(workerStore.driveDiscs, needed), workerInput.ownerId)
              : []
            if (rawResults.length > 0 && validatedResults.length !== rawResults.length) {
              failRunWithError("优化返回了不完整或与当前库存不一致的结果，已停止，请重新优化。")
              return
            }
            const results = validatedResults
            const hasResults = results.length > 0
            const completedSettings = result.settings ?? workerInput.settings
            this.applyProgress({
              status: hasResults ? "complete" : "error",
              settings: completedSettings,
              metrics,
              evaluated: processedCombinationCount(metrics),
              estimatedCombinationCount: metrics.estimatedCombinationCount ?? 0,
              percent: hasResults ? 100 : this.progress?.percent ?? 0,
            })
            this.results = results
            this.completedOwnerId = hasResults ? String(workerInput.ownerId ?? "") : ""
            this.completedAgentId = hasResults ? String(workerInput.agentId ?? "") : ""
            this.completedSettings = hasResults ? cloneWorkerPayload(completedSettings) : null
            this.completedSettingsFingerprint = hasResults ? submittedSettingsFingerprint : ""
            this.completedInventoryFingerprint = hasResults ? inventoryFingerprint : ""
            this.completedCalculationInputFingerprint = hasResults ? submittedCalculationInputFingerprint : ""
            this.resultSchemes = this.results.map((result: any) => ({
              rank: result.rank,
              score: result.score,
              fourPieceSetId: result.fourPieceSetId,
              driveDiscs: result.driveDiscs ?? [],
              loadoutName: `${input?.label ?? "优化方案"}-${Math.round(Number(result.score ?? 0))}-第 ${result.rank} 名`,
            }))
            if (hasResults) {
              this.status = "done"
              this.error = ""
              this.saveCompletedResults(String(workerInput.ownerId ?? ""), String(workerInput.agentId ?? ""))
            } else {
              this.status = "error"
              this.error = resultReason(result)
            }
            finishRun()
            return
          }
          if (message.type === "cancelled") {
            this.applyProgress({
              status: "cancelled",
              percent: this.progress?.percent ?? 0,
              elapsedMs: this.progress?.elapsedMs ?? 0,
            })
            this.status = "cancelled"
            clearPartialResultState(this)
            finishRun(true)
            return
          }
          if (message.type === "error") {
            this.error = message.error ?? "优化失败"
            this.status = "error"
            clearPartialResultState(this)
            this.applyProgress({
              status: "error",
              percent: this.progress?.percent ?? 0,
              elapsedMs: this.progress?.elapsedMs ?? 0,
            })
            finishRun(true)
          }
        }
        worker.onerror = event => {
          if (!session.currentTask()) return
          this.error = event.message
          this.status = "error"
          clearPartialResultState(this)
          this.applyProgress({
            status: "error",
            percent: this.progress?.percent ?? 0,
            elapsedMs: this.progress?.elapsedMs ?? 0,
          })
          finishRun(true)
        }
        try {
          worker.postMessage({
            type: "start",
            runId: id,
            ...(workerCatalog ? { catalog: workerCatalog } : {}),
            store: workerStore,
            input: workerRequestInput,
            settings: {
              progressIntervalMs: 200,
              yieldIntervalMs: 50,
            },
          } satisfies WorkerRequest)
        } catch (error) {
          this.error = error instanceof Error ? error.message : String(error)
          this.status = "error"
          clearPartialResultState(this)
          this.applyProgress({
            status: "error",
            percent: this.progress?.percent ?? 0,
            elapsedMs: this.progress?.elapsedMs ?? 0,
          })
          finishRun(true)
        }
      })
    },
    cancel() {
      if (!["estimating", "preparing", "running", "cancelling"].includes(this.status)) {
        return
      }
      if (this.status === "estimating") {
        this.status = "idle"
        optimizerSession(this).finish()
        return
      }
      this.cancelRequested = true
      this.status = "cancelled"
      clearPartialResultState(this)
      this.applyProgress({
        status: "cancelled",
        percent: this.progress?.percent ?? 0,
        elapsedMs: this.progress?.elapsedMs ?? 0,
      })
      optimizerSession(this).finish()
    },
  },
})
