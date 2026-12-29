import { RESULT_LIMIT, SCORE_TIE_EPSILON, scoreTieEpsilon, sourceOrder, stableDiscSignature, compareSignature, compareStableDiscs, compareTopResult, compareRankingVectors, compareUpperBoundScalar } from "./optimizer-ranking.js"
import {
    normalizeOptimizationPriorities,
    recommendedPrioritiesForAgent,
    hasActivePriorityObjectives,
    resolveOptimizationPriorities,
    findUnresolvedPriorityRules,
    rankingVectorLength,
    priorityStatKeys,
    buildRankingFromPanel,
    meetsReachTarget,
} from "./optimizer-objectives.js"
import { fixedScoreCapabilities } from "./fixed-score-capabilities.js"
import { isPercentPanelStat } from "./panelStats.js"
import { createInCombatPanelCalculator } from "./calculator-core.js"
import { toCalculatorDriveDisc } from "./drive-disc-core.js"
import { driveDiscUsageStateForAgent } from "./inventory-model.js"

function browserAvailableParallelism() {
    return Math.max(1, Number(globalThis.navigator?.hardwareConcurrency ?? 1))
}

const DEFAULT_OPTIMIZER_RUNTIME = Object.freeze({
    yieldControl: defaultYieldControl,
    availableParallelism: browserAvailableParallelism,
    runParallel: null,
    maxWorkerCount: 6,
})

const SLOT_NUMBERS = [1, 2, 3, 4, 5, 6]
const SUPER_BOUND_CHUNK_SIZE = 8
const DEFAULT_SEED_CUTOFF_ATTEMPTS = 768
const SUFFIX_TOPK_BOUND_MAX_LEAVES = 64
const FREE_TWO_PIECE_INSUFFICIENT_REASON = "已有驱动盘太少，无法组成 4+2 或 6 件同套。"
const SUFFIX_TOPK_PRUNE_EPSILON = SCORE_TIE_EPSILON
const SUFFIX_TOPK_SCORE_SAFETY_EPSILON = 1e-6

const COMPLEXITY_LEVELS = [
    { level: "low", max: 100_000, label: "较快" },
    { level: "medium", max: 1_000_000, label: "中等" },
    { level: "high", max: 5_000_000, label: "较慢" },
    { level: "extreme", max: Number.POSITIVE_INFINITY, label: "很慢" },
]
const ALGORITHM_DEFINITIONS = {
    "exact-super-bound": {
        id: "exact-super-bound",
        label: "精准 · 推荐",
        strictExact: true,
        pruningStrategy: "super-bound",
    },
    "exact-legacy": {
        id: "exact-legacy",
        label: "精准 · 旧算法对照",
        strictExact: true,
        pruningStrategy: "none",
    },
    "heuristic-potential": {
        id: "heuristic-potential",
        label: "非精准 · 极速",
        strictExact: false,
        pruningStrategy: "potential-filter+super-bound",
    },
    "exact-super-bound-parallel": {
        id: "exact-super-bound-parallel",
        label: "精准 · 推荐 · 并行",
        strictExact: true,
        pruningStrategy: "super-bound+parallel",
    },
}
const ALGORITHM_ALIASES = {
    exact: "exact-super-bound",
    legacy: "exact-legacy",
    "super-bound": "exact-super-bound",
}
const DEFAULT_POTENTIAL_WEIGHTS = {
    hpFlat: 0.02,
    hpPct: 4,
    defFlat: 0.05,
    defPct: 6,
    sheerForceFlat: 0.1,
    atkFlat: 0.05,
    atkPct: 6,
    critRate: 12,
    critDmg: 7,
    dmgBonus: 6,
    physicalDmg: 5,
    fireDmg: 5,
    iceDmg: 5,
    electricDmg: 5,
    etherDmg: 5,
    windDmg: 5,
    sheerDmgBonus: 5,
    physicalSheerDmg: 5,
    fireSheerDmg: 5,
    iceSheerDmg: 5,
    electricSheerDmg: 5,
    etherSheerDmg: 5,
    windSheerDmg: 5,
    sharpDmgBonus: 5,
    physicalSharpDmg: 5,
    fireSharpDmg: 5,
    iceSharpDmg: 5,
    electricSharpDmg: 5,
    etherSharpDmg: 5,
    windSharpDmg: 5,
    lacerationDmg: 7,
    penRatio: 5,
    penFlat: 0.03,
    allResIgnore: 5,
    physicalResIgnore: 5,
    fireResIgnore: 5,
    iceResIgnore: 5,
    electricResIgnore: 5,
    etherResIgnore: 5,
    windResIgnore: 5,
    anomalyProficiency: 0.01,
    energyRegen: 0.02,
    energyRegenPct: 0.02,
    impact: 0.02,
    impactPct: 0.02,
    anomalyMastery: 0.02,
}
function nowMs() {
    return typeof performance !== "undefined" && typeof performance.now === "function"
        ? performance.now()
        : Date.now()
}

function elapsedMsSince(startedAt) {
    return nowMs() - Number(startedAt ?? nowMs())
}

function addMetricTime(metrics, key, startedAt) {
    if (!metrics) {
        return
    }
    metrics[key] = Number(metrics[key] ?? 0) + elapsedMsSince(startedAt)
}

function normalizeAlgorithm(rawAlgorithm) {
    const raw = String(rawAlgorithm ?? "exact-super-bound").trim() || "exact-super-bound"
    const algorithm = ALGORITHM_ALIASES[raw] ?? raw
    return ALGORITHM_DEFINITIONS[algorithm] ? algorithm : "exact-super-bound"
}

function algorithmDefinition(algorithm) {
    return ALGORITHM_DEFINITIONS[normalizeAlgorithm(algorithm)]
}

function algorithmMetricFields(algorithm) {
    const definition = algorithmDefinition(algorithm)
    return {
        algorithmId: definition.id,
        algorithmLabel: definition.label,
        strictExact: definition.strictExact,
        pruningStrategy: definition.pruningStrategy,
    }
}

function usesSuperBoundAlgorithm(algorithm) {
    return ["exact-super-bound", "exact-super-bound-parallel", "heuristic-potential"].includes(normalizeAlgorithm(algorithm))
}

function nameOf(item) {
    return item?.name?.zhCN ?? item?.name?.en ?? item?.setName ?? item?.id ?? "-"
}

function hotMetricSample(metrics, key, callCount) {
    const count = Number(callCount ?? 0)
    if (count > 64 && count % 256 !== 0) {
        return null
    }
    return {
        startedAt: nowMs(),
        weight: count > 64 ? 256 : 1,
        samplesKey: `${key}Samples`,
    }
}

function finishHotMetricSample(metrics, key, sample) {
    if (!sample) {
        return
    }
    metrics[key] = Number(metrics[key] ?? 0) + elapsedMsSince(sample.startedAt) * sample.weight
    metrics[sample.samplesKey] = Number(metrics[sample.samplesKey] ?? 0) + 1
}

function preferredDriveDiscDefaultSetIds(agent = {}) {
    const preferred = agent?.preferredDriveDiscs ?? {}
    const legacy = preferred.defaultSetId ?? preferred.defaultSet ?? agent?.defaultDriveDiscSetId ?? ""
    const raw = preferred.defaultSetIds ?? (legacy ? [legacy] : [])
    return [...new Set((Array.isArray(raw) ? raw : [raw])
        .map(value => String(value ?? "").trim())
        .filter(Boolean))]
}

function requestedFourPieceSetIds(input = {}, agent = null) {
    const settings = input.settings ?? input.optimization ?? {}
    const legacy = settings.fourPieceSetId ?? input.fourPieceSetId ?? ""
    const raw = input._optimizerFourPieceBranch
        ? [legacy]
        : settings.fourPieceSetIds ?? input.fourPieceSetIds ?? (legacy ? [legacy] : preferredDriveDiscDefaultSetIds(agent))
    return [...new Set((Array.isArray(raw) ? raw : [raw])
        .map(value => String(value ?? "").trim())
        .filter(Boolean))]
}

function normalizeFourPieceBuffMode(value) {
    return String(value ?? "manual").trim() === "auto" ? "auto" : "manual"
}

function preferredFourPieceBuffRuntimeInputs(agent = null) {
    const value = agent?.preferredDriveDiscs?.defaultFourPieceBuffRuntimeInputs
    return value && typeof value === "object" && !Array.isArray(value)
        ? JSON.parse(JSON.stringify(value))
        : {}
}

function mergeFourPieceBuffRuntimeInputs(defaults = {}, saved = {}) {
    const merged = defaults && typeof defaults === "object" && !Array.isArray(defaults)
        ? JSON.parse(JSON.stringify(defaults))
        : {}
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return merged
    for (const [id, runtime] of Object.entries(saved)) {
        if (!runtime || typeof runtime !== "object" || Array.isArray(runtime)) {
            merged[id] = runtime
            continue
        }
        const current = merged[id] && typeof merged[id] === "object" && !Array.isArray(merged[id]) ? merged[id] : {}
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

function normalizeFourPieceBuffRuntimeInputs(value = {}) {
    if (!value || typeof value !== "object" || Array.isArray(value)) {
        return {}
    }
    return Object.fromEntries(
        Object.entries(value)
            .filter(([key, runtime]) =>
                String(key).startsWith("driveDisc4pc:")
                && runtime
                && typeof runtime === "object"
                && !Array.isArray(runtime)
            )
    )
}

function normalizeSettings(input = {}, agent = null) {
    const settings = input.settings ?? input.optimization ?? {}
    const fourPieceSetIds = requestedFourPieceSetIds(input, agent)
    const fourPieceSetId = fourPieceSetIds[0] ?? ""
    if (!fourPieceSetIds.length) {
        throw new Error("必须选择限定 4 件套。")
    }

    const rawTwoPieceIds = settings.twoPieceSetIds ?? settings.twoPieceSetId ?? input.twoPieceSetIds ?? input.twoPieceSetId
        ?? agent?.preferredDriveDiscs?.defaultTwoPieceSetIds ?? []
    const twoPieceSetIds = [...new Set((Array.isArray(rawTwoPieceIds) ? rawTwoPieceIds : [rawTwoPieceIds])
        .map(item => String(item ?? "").trim())
        .filter(Boolean))]
    const twoPieceSetId = twoPieceSetIds.length === 1 ? twoPieceSetIds[0] : ""
    const mainStatLimits = settings.mainStatLimits ?? settings.mainStats ?? {}
    const fourPieceBuffRuntimeInputs = mergeFourPieceBuffRuntimeInputs(
        // Browser snapshots already include the recommendations at first load.
        // Reapplying newer catalog defaults here would disagree with the editor.
        settings.fourPieceBuffDefaultsResolved === true ? {} : preferredFourPieceBuffRuntimeInputs(agent),
        normalizeFourPieceBuffRuntimeInputs(settings.fourPieceBuffRuntimeInputs ?? input.fourPieceBuffRuntimeInputs),
    )
    const minimums = settings.minimums ?? settings.minPanel ?? {}
    const rawObjectiveMode = String(settings.objectiveMode ?? input.objectiveMode ?? "").trim()
    const rawOptimizationPriorities = settings.optimizationPriorities ?? input.optimizationPriorities
    const objectiveMode = rawObjectiveMode === "priority"
        ? "priority"
        : rawObjectiveMode === "damage"
            ? "damage"
            : Array.isArray(rawOptimizationPriorities) && rawOptimizationPriorities.length > 0
                ? "priority"
                : "damage"
    const optimizationPriorities = objectiveMode === "priority"
        ? normalizeOptimizationPriorities(
            rawOptimizationPriorities !== undefined
                ? rawOptimizationPriorities
                : recommendedPrioritiesForAgent(agent),
            { agent, ensureOutputTail: true, preserveUnknownSources: true },
        )
        : []

    return {
        agentId: String(input.agentId ?? ""),
        ownerId: String(settings.ownerId ?? input.ownerId ?? "default"),
        objective: settings.objective ?? input.objective ?? "damage",
        objectiveMode,
        optimizationPriorities,
        algorithm: normalizeAlgorithm(settings.algorithm ?? input.algorithm ?? "exact-super-bound"),
        fourPieceSetId,
        fourPieceSetIds,
        twoPieceSetId,
        twoPieceSetIds,
        fourPieceBuffMode: normalizeFourPieceBuffMode(settings.fourPieceBuffMode ?? input.fourPieceBuffMode),
        fourPieceBuffRuntimeInputs,
        fourPieceBuffDefaultsResolved: settings.fourPieceBuffDefaultsResolved === true,
        minimumPercentUnit: settings.minimumPercentUnit,
        mainStatLimits,
        minimums,
        enableUpperBoundPruning: settings.enableUpperBoundPruning !== false,
        enableSpecializedScoreKernel: settings.enableSpecializedScoreKernel !== false,
        enableObjectiveScalarKernel: settings.enableObjectiveScalarKernel !== false,
        enableSuffixFrontierCache: settings.enableSuffixFrontierCache !== false,
        enableSuffixFrontierDominance: settings.enableSuffixFrontierDominance !== false,
        enableObjectiveRelevantDominance: settings.enableObjectiveRelevantDominance !== false,
        useIndexedScoreOnly: settings.useIndexedScoreOnly ?? input.useIndexedScoreOnly ?? "auto",
        workerCount: settings.workerCount ?? input.workerCount ?? "auto",
        parallelThreshold: Number(settings.parallelThreshold ?? input.parallelThreshold ?? 2_000_000),
        disableParallel: settings.disableParallel === true || input.disableParallel === true,
    }
}

function limitedTwoPieceSetIds(settings = {}) {
    if (Array.isArray(settings.twoPieceSetIds) && settings.twoPieceSetIds.length) {
        return settings.twoPieceSetIds
    }
    return settings.twoPieceSetId ? [settings.twoPieceSetId] : []
}

function hasTwoPieceLimit(settings = {}) {
    return limitedTwoPieceSetIds(settings).length > 0
}

function allowedExtraTwoPieceSetIds(settings = {}) {
    return limitedTwoPieceSetIds(settings).filter(setId => setId !== settings.fourPieceSetId)
}

function allowsSixPieceSameSet(settings = {}) {
    return limitedTwoPieceSetIds(settings).includes(settings.fourPieceSetId)
}

function statValueEntries(disc) {
    const entries = []
    if (disc?.mainStat?.stat) {
        entries.push([disc.mainStat.stat, Number(disc.mainStat.value ?? 0)])
    }
    for (const stat of disc?.subStats ?? []) {
        if (stat?.stat) {
            entries.push([stat.stat, Number(stat.value ?? 0)])
        }
    }
    return entries
}

function statVector(disc) {
    const vector = new Map()
    for (const [stat, value] of statValueEntries(disc)) {
        vector.set(stat, (vector.get(stat) ?? 0) + value)
    }
    return vector
}

function addToVector(vector, stat, value) {
    if (!stat || !Number.isFinite(Number(value))) {
        return
    }
    vector.set(stat, (vector.get(stat) ?? 0) + Number(value))
}

function indexMapFromIds(ids) {
    return new Map(ids.map((id, index) => [id, index]))
}

function mapToIndexedVector(vector, statIndexById) {
    const indexes = []
    const values = []
    for (const [stat, value] of vector?.entries?.() ?? []) {
        const index = statIndexById.get(stat)
        const numeric = Number(value)
        if (index === undefined || !Number.isFinite(numeric) || numeric === 0) {
            continue
        }
        indexes.push(index)
        values.push(numeric)
    }
    return { indexes, values }
}

function entriesToIndexedVector(entries, statIndexById) {
    const indexes = []
    const values = []
    for (const { stat, value } of entries ?? []) {
        const index = statIndexById.get(stat)
        const numeric = Number(value)
        if (index === undefined || !Number.isFinite(numeric) || numeric === 0) {
            continue
        }
        indexes.push(index)
        values.push(numeric)
    }
    return { indexes, values }
}

function addIndexedVectorToTotals(totals, indexedVector, direction = 1) {
    if (!totals || !indexedVector) {
        return
    }
    for (let cursor = 0; cursor < indexedVector.indexes.length; cursor += 1) {
        totals[indexedVector.indexes[cursor]] += indexedVector.values[cursor] * direction
    }
}

function addDenseVectorToTotals(totals, denseVector, direction = 1) {
    if (!totals || !denseVector) {
        return
    }
    for (let index = 0; index < denseVector.length; index += 1) {
        const value = Number(denseVector[index] ?? 0)
        if (value !== 0) {
            totals[index] += value * direction
        }
    }
}

function indexedStatTotalsToMap(values, statIds) {
    const totals = new Map()
    for (let index = 0; index < values.length; index += 1) {
        const value = Number(values[index] ?? 0)
        if (value !== 0) {
            totals.set(statIds[index], value)
        }
    }
    return totals
}

function indexedSetCountsToMap(counts, setIds) {
    const result = new Map()
    for (let index = 0; index < counts.length; index += 1) {
        const count = Number(counts[index] ?? 0)
        if (count > 0) {
            result.set(setIds[index], count)
        }
    }
    return result
}

function setCountsMapToArray(counts, setIndexById, setCount) {
    const result = new Int16Array(setCount)
    for (const [setId, count] of counts?.entries?.() ?? []) {
        const index = setIndexById.get(setId)
        if (index !== undefined) {
            result[index] = Number(count ?? 0)
        }
    }
    return result
}

function collectStatIds(candidatesBySlot, vectorById, optimisticEntries, optimisticEntriesByActiveCount, requiredStatIds = []) {
    const ids = new Set(Object.keys(DEFAULT_POTENTIAL_WEIGHTS))
    for (const stat of requiredStatIds ?? []) {
        if (stat) ids.add(String(stat))
    }
    for (const slot of SLOT_NUMBERS) {
        for (const disc of candidatesBySlot[String(slot)] ?? []) {
            for (const stat of (vectorById.get(disc.id) ?? new Map()).keys()) {
                ids.add(stat)
            }
        }
    }
    for (const { stat } of optimisticEntries ?? []) {
        if (stat) {
            ids.add(stat)
        }
    }
    for (const entries of Object.values(optimisticEntriesByActiveCount ?? {})) {
        for (const { stat } of entries ?? []) {
            if (stat) {
                ids.add(stat)
            }
        }
    }
    return [...ids].sort()
}

function collectSetIds(candidatesBySlot, settings) {
    const ids = new Set([settings.fourPieceSetId, ...limitedTwoPieceSetIds(settings)].filter(Boolean))
    for (const slot of SLOT_NUMBERS) {
        for (const disc of candidatesBySlot[String(slot)] ?? []) {
            if (disc.setId) {
                ids.add(disc.setId)
            }
        }
    }
    return [...ids].sort()
}

function prepareIndexedCandidateData(candidatesBySlot, candidateData, settings, optimisticEntries, optimisticEntriesByActiveCount, requiredStatIds = []) {
    const statIds = collectStatIds(
        candidatesBySlot,
        candidateData.vectorById,
        optimisticEntries,
        optimisticEntriesByActiveCount,
        requiredStatIds,
    )
    const setIds = collectSetIds(candidatesBySlot, settings)
    const statIndexById = indexMapFromIds(statIds)
    const setIndexById = indexMapFromIds(setIds)
    const indexedVectorById = new Map()
    const candidateStatIndexes = new Set()
    for (const [discId, vector] of candidateData.vectorById.entries()) {
        const indexedVector = mapToIndexedVector(vector, statIndexById)
        indexedVectorById.set(discId, indexedVector)
        for (const index of indexedVector.indexes) {
            candidateStatIndexes.add(index)
        }
    }
    const indexedOptimisticTwoPieceEntries = entriesToIndexedVector(optimisticEntries ?? [], statIndexById)
    const indexedOptimisticTwoPieceEntriesByActiveCount = Object.fromEntries(
        Object.entries(optimisticEntriesByActiveCount ?? {})
            .map(([count, entries]) => [count, entriesToIndexedVector(entries ?? [], statIndexById)]),
    )
    return {
        statIds,
        statIndexById,
        setIds,
        setIndexById,
        indexedVectorById,
        candidateStatIndexes: [...candidateStatIndexes].sort((left, right) => left - right),
        indexedOptimisticTwoPieceEntries,
        indexedOptimisticTwoPieceEntriesByActiveCount,
    }
}

function booleanSetting(value, fallback = null) {
    if (typeof value === "boolean") {
        return value
    }
    const normalized = String(value ?? "").trim().toLowerCase()
    if (["true", "1", "yes", "on"].includes(normalized)) {
        return true
    }
    if (["false", "0", "no", "off"].includes(normalized)) {
        return false
    }
    return fallback
}

function nearlyEqual(left, right, epsilon = 1e-8) {
    const a = Number(left ?? 0)
    const b = Number(right ?? 0)
    if (!Number.isFinite(a) || !Number.isFinite(b)) {
        return a === b
    }
    return Math.abs(a - b) <= epsilon * Math.max(1, Math.abs(a), Math.abs(b))
}

function summaryPanelValue(summary, key, panelStatIndexById, objectKey, valuesKey) {
    const panel = summary?.[objectKey]
    if (panel && Object.prototype.hasOwnProperty.call(panel, key)) {
        return panel[key]
    }
    const index = panelStatIndexById.get(key)
    return index === undefined ? undefined : summary?.[valuesKey]?.[index]
}

function scoreOnlySummariesMatch(left, right, panelStatIds = [], comparePanels = true) {
    if (!nearlyEqual(left?.finalDamage, right?.finalDamage)) {
        return false
    }
    if (!comparePanels) {
        return true
    }
    const panelStatIndexById = new Map(panelStatIds.map((key, index) => [key, index]))
    const leftPanel = left?.panel ?? {}
    const rightPanel = right?.panel ?? {}
    const keys = new Set([
        ...Object.keys(leftPanel),
        ...Object.keys(rightPanel),
        ...(left?.panelValues || right?.panelValues ? panelStatIds : []),
    ])
    for (const key of keys) {
        if (!nearlyEqual(
            summaryPanelValue(left, key, panelStatIndexById, "panel", "panelValues"),
            summaryPanelValue(right, key, panelStatIndexById, "panel", "panelValues"),
        )) {
            return false
        }
    }
    const leftOutOfCombatPanel = left?.outOfCombatPanel ?? {}
    const rightOutOfCombatPanel = right?.outOfCombatPanel ?? {}
    const outOfCombatKeys = new Set([
        ...Object.keys(leftOutOfCombatPanel),
        ...Object.keys(rightOutOfCombatPanel),
        ...(left?.outOfCombatPanelValues || right?.outOfCombatPanelValues ? panelStatIds : []),
    ])
    for (const key of outOfCombatKeys) {
        if (!nearlyEqual(
            summaryPanelValue(left, key, panelStatIndexById, "outOfCombatPanel", "outOfCombatPanelValues"),
            summaryPanelValue(right, key, panelStatIndexById, "outOfCombatPanel", "outOfCombatPanelValues"),
        )) {
            return false
        }
    }
    return true
}

function indexedProbeValues(indexedData, statEntries = [], setEntries = []) {
    const statValues = new Float64Array(indexedData.statIds?.length ?? 0)
    for (const [stat, value] of statEntries) {
        const index = indexedData.statIndexById?.get(stat)
        if (index !== undefined) {
            statValues[index] += Number(value ?? 0)
        }
    }
    const setCountValues = new Int16Array(indexedData.setIds?.length ?? 0)
    for (const [setId, count] of setEntries) {
        const index = indexedData.setIndexById?.get(setId)
        if (index !== undefined) {
            setCountValues[index] += Number(count ?? 0)
        }
    }
    return { statValues, setCountValues }
}

function validateIndexedScoreOnly(panelCalculator, indexedData) {
    const sampleStats = [
        ["atkFlat", 316],
        ["atkPct", 30],
        ["critRate", 24],
        ["critDmg", 48],
        ["dmgBonus", 15],
        ["iceDmg", 30],
        ["anomalyProficiency", 120],
        ["penRatio", 8],
    ].filter(([stat]) => indexedData.statIndexById?.has(stat))
    const broadStats = (indexedData.statIds ?? [])
        .slice(0, 12)
        .map((stat, index) => [stat, (index % 5 + 1) * 3])
    const setIds = indexedData.setIds ?? []
    const probes = [
        { stats: [], sets: [] },
        { stats: sampleStats, sets: [] },
        { stats: sampleStats.slice(0, 4), sets: setIds[0] ? [[setIds[0], 4]] : [] },
        {
            stats: broadStats,
            sets: [
                ...(setIds[0] ? [[setIds[0], 2]] : []),
                ...(setIds[1] ? [[setIds[1], 4]] : []),
            ],
        },
    ]

    for (const probe of probes) {
        const statTotals = new Map(probe.stats)
        const setCounts = new Map(probe.sets)
        const { statValues, setCountValues } = indexedProbeValues(indexedData, probe.stats, probe.sets)
        const mapSummary = panelCalculator.scoreOnlyFromSummary(statTotals, setCounts)
        const indexedSummary = panelCalculator.scoreOnlyFromIndexedSummary(
            statValues,
            indexedData.statIds,
            setCountValues,
            indexedData.setIds,
            indexedData.setIndexById,
        )
        if (!scoreOnlySummariesMatch(mapSummary, indexedSummary)) {
            return false
        }
    }
    return true
}

function shouldUseIndexedScoreOnly(panelCalculator, indexedData, settings) {
    if (!usesSuperBoundAlgorithm(settings.algorithm)) {
        return false
    }
    if (typeof panelCalculator.scoreOnlyFromIndexedSummary !== "function") {
        return false
    }

    if (String(settings.useIndexedScoreOnly ?? "").trim().toLowerCase() === "force") {
        return true
    }
    const explicit = booleanSetting(settings.useIndexedScoreOnly, null)
    if (explicit === false) {
        return false
    }
    if (explicit !== true) {
        return false
    }
    try {
        return validateIndexedScoreOnly(panelCalculator, indexedData)
    } catch {
        return false
    }
}

function denseProbeInputs(indexedData, candidatesBySlot, limit = 64) {
    const probes = []
    const pushProbe = (statValues, setCountValues) => {
        probes.push({
            statValues,
            setCountValues,
            statTotals: indexedStatTotalsToMap(statValues, indexedData.statIds ?? []),
            setCounts: indexedSetCountsToMap(setCountValues, indexedData.setIds ?? []),
        })
    }

    pushProbe(
        new Float64Array(indexedData.statIds?.length ?? 0),
        new Int16Array(indexedData.setIds?.length ?? 0),
    )

    const slotCandidates = SLOT_NUMBERS.map(slot => candidatesBySlot[String(slot)] ?? [])
    const maxLength = Math.max(0, ...slotCandidates.map(discs => discs.length))
    const rounds = Math.min(limit - probes.length, Math.max(1, maxLength, limit - 1))
    for (let round = 0; round < rounds && probes.length < limit; round += 1) {
        const statValues = new Float64Array(indexedData.statIds?.length ?? 0)
        const setCountValues = new Int16Array(indexedData.setIds?.length ?? 0)
        for (let slotIndex = 0; slotIndex < slotCandidates.length; slotIndex += 1) {
            const discs = slotCandidates[slotIndex]
            if (!discs.length) {
                continue
            }
            const disc = discs[(round + slotIndex * 7) % discs.length]
            addIndexedVectorToTotals(statValues, indexedData.indexedVectorById?.get(disc.id), 1)
            const setIndex = indexedData.setIndexById?.get(disc.setId)
            if (setIndex !== undefined) {
                setCountValues[setIndex] += 1
            }
        }
        pushProbe(statValues, setCountValues)
    }

    return probes
}

function probeCompiledDenseScoreKernel(panelCalculator, indexedData, denseTarget, candidatesBySlot, options = {}) {
    const startedAt = nowMs()
    const result = {
        enabled: false,
        scoreKernel: "map",
        scoreKernelProbeMs: 0,
        scoreKernelMapProbeMs: 0,
        scoreKernelDenseProbeMs: 0,
        scoreKernelProbeCount: 0,
        avgScoreKernelMs: 0,
        scoreKernelFallbackReason: null,
    }
    if (!denseTarget || typeof denseTarget.scoreDense !== "function") {
        result.scoreKernelFallbackReason = "unsupported"
        result.scoreKernelProbeMs = elapsedMsSince(startedAt)
        return result
    }

    const probes = denseProbeInputs(indexedData, candidatesBySlot, Number(options.limit ?? 64))
    result.scoreKernelProbeCount = probes.length
    try {
        const probeState = { panelCalculator }
        for (const probe of probes.slice(0, Math.min(16, probes.length))) {
            const mapSummary = scoreOnlyFromMaps(probeState, probe.statTotals, probe.setCounts)
            const denseSummary = denseTarget.scoreDense(probe.statValues, probe.setCountValues)
            if (!scoreOnlySummariesMatch(mapSummary, denseSummary, denseTarget.panelStatIds ?? [])) {
                result.scoreKernelFallbackReason = "mismatch"
                result.scoreKernelProbeMs = elapsedMsSince(startedAt)
                return result
            }
        }

        // Warm up JIT before timing both kernels so a cold-start spike cannot
        // falsely discard the compiled dense/specialized kernels.
        for (const probe of probes.slice(0, Math.min(4, probes.length))) {
            denseTarget.scoreDense(probe.statValues, probe.setCountValues)
            scoreOnlyFromMaps(probeState, probe.statTotals, probe.setCounts)
        }

        const timingProbes = probes.slice(0, Math.min(16, probes.length))
        let denseSink = 0
        const denseStartedAt = nowMs()
        for (const probe of timingProbes) {
            denseSink += Number(denseTarget.scoreDense(probe.statValues, probe.setCountValues)?.finalDamage ?? 0)
        }
        result.scoreKernelDenseProbeMs = elapsedMsSince(denseStartedAt)

        let mapSink = 0
        const mapStartedAt = nowMs()
        for (const probe of timingProbes) {
            mapSink += Number(scoreOnlyFromMaps(probeState, probe.statTotals, probe.setCounts)?.finalDamage ?? 0)
        }
        result.scoreKernelMapProbeMs = elapsedMsSince(mapStartedAt)
        if (!Number.isFinite(denseSink + mapSink)) {
            result.scoreKernelFallbackReason = "nonFinite"
            result.scoreKernelProbeMs = elapsedMsSince(startedAt)
            return result
        }

        const denseMs = Math.max(0.0001, result.scoreKernelDenseProbeMs)
        const mapMs = Math.max(0.0001, result.scoreKernelMapProbeMs)
        if (denseMs > mapMs * 1.15) {
            result.scoreKernelFallbackReason = "notFaster"
            result.scoreKernelProbeMs = elapsedMsSince(startedAt)
            result.avgScoreKernelMs = denseMs / Math.max(1, timingProbes.length)
            return result
        }

        result.enabled = true
        result.scoreKernel = "compiled-dense"
        result.avgScoreKernelMs = denseMs / Math.max(1, timingProbes.length)
        result.scoreKernelProbeMs = elapsedMsSince(startedAt)
        return result
    } catch (error) {
        result.scoreKernelFallbackReason = error?.message || "error"
        result.scoreKernelProbeMs = elapsedMsSince(startedAt)
        return result
    }
}

function dominanceRow(disc, index) {
    return {
        disc,
        index,
        vector: statVector(disc),
    }
}

function dominatesRow(left, right, relevantStatIds = null) {
    if (left.disc.setId !== right.disc.setId || Number(left.disc.partition) !== Number(right.disc.partition)) {
        return false
    }

    const keys = relevantStatIds?.size
        ? relevantStatIds
        : new Set([...left.vector.keys(), ...right.vector.keys()])
    let strictlyBetter = compareStableDiscs(left.disc, right.disc) < 0
    for (const key of keys) {
        const leftValue = left.vector.get(key) ?? 0
        const rightValue = right.vector.get(key) ?? 0
        if (leftValue < rightValue) {
            return false
        }
        if (leftValue > rightValue) {
            strictlyBetter = true
        }
    }

    return strictlyBetter
}

function removeDominatedDiscs(discs, relevantStatIds = null) {
    const rowsBySet = new Map()
    const rows = discs.map((disc, index) => dominanceRow(disc, index))
    for (const row of rows) {
        const key = String(row.disc.setId ?? "")
        if (!rowsBySet.has(key)) {
            rowsBySet.set(key, [])
        }
        rowsBySet.get(key).push(row)
    }

    const removed = new Set()
    for (const group of rowsBySet.values()) {
        for (const row of group) {
            const requiredDominators = relevantStatIds?.size ? RESULT_LIMIT : 1
            const dominatorCount = group.reduce((count, candidate) =>
                count + (candidate.index !== row.index && dominatesRow(candidate, row, relevantStatIds) ? 1 : 0),
            0)
            if (dominatorCount >= requiredDominators) {
                removed.add(row.index)
            }
        }
    }

    return discs.filter((_, index) => !removed.has(index))
}

function mainStatValuesForSlot(mainStatLimits = {}, slot) {
    const raw = mainStatLimits[String(slot)] ?? mainStatLimits[slot] ?? []
    const values = Array.isArray(raw) ? raw : raw ? [raw] : []
    return values.filter(Boolean).map(String)
}

function normalizeMainStatLimits(mainStatLimits = {}) {
    const result = {}
    for (const slot of SLOT_NUMBERS) {
        result[String(slot)] = new Set(mainStatValuesForSlot(mainStatLimits, slot))
    }
    return result
}

function passesMainStatLimit(disc, limits) {
    const limit = limits[String(disc.partition)]
    return !limit?.size || limit.has(disc.mainStat?.stat)
}

function preferredMainStatLimitsForAgent(agent = {}) {
    const source = agent.preferredDriveDiscs?.mainStatLimits
        ?? agent.preferredDriveDiscs?.mainStats
        ?? agent.preferredDriveDiscs
        ?? {}
    return Object.fromEntries([4, 5, 6].map(slot => [String(slot), mainStatValuesForSlot(source, slot)]))
}

function applyPreferredMainStatLimits(settings, agent) {
    const preferredMainStatLimits = preferredMainStatLimitsForAgent(agent)
    const mainStatLimits = {}
    const explicitMainStatLimits = {}
    const appliedPreferredMainStatLimits = {}
    for (const slot of SLOT_NUMBERS) {
        const explicit = mainStatValuesForSlot(settings.mainStatLimits, slot)
        const preferred = preferredMainStatLimits[String(slot)] ?? []
        explicitMainStatLimits[String(slot)] = explicit
        // Presence wins over recommendations: an explicit empty array means
        // unrestricted, and only an omitted slot inherits the recommendation.
        const hasExplicitLimit = settings.mainStatLimits?.[String(slot)] != null
        mainStatLimits[String(slot)] = hasExplicitLimit ? explicit : preferred
        appliedPreferredMainStatLimits[String(slot)] = hasExplicitLimit ? [] : preferred
    }
    return {
        ...settings,
        mainStatLimits,
        explicitMainStatLimits,
        preferredMainStatLimits,
        appliedPreferredMainStatLimits,
    }
}

function collectPossibleTwoPieceSetIds(store, settings) {
    const mainStatLimits = normalizeMainStatLimits(settings.mainStatLimits)
    const twoPieceSetIds = limitedTwoPieceSetIds(settings)
    const slotsBySet = new Map()
    for (const disc of store.driveDiscs ?? []) {
        if ((disc.ownerId ?? "default") !== settings.ownerId) continue
        const slot = Number(disc.partition)
        if (slot < 1 || slot > 6) continue
        if (!disc.setId || !disc.mainStat?.stat || disc.mainStat?.stat === "unknown") continue
        if (twoPieceSetIds.length) {
            if (twoPieceSetIds.length === 1 && twoPieceSetIds[0] === settings.fourPieceSetId) {
                if (disc.setId !== settings.fourPieceSetId) continue
            } else if (disc.setId !== settings.fourPieceSetId && !twoPieceSetIds.includes(disc.setId)) {
                continue
            }
        }
        if (!passesMainStatLimit(disc, mainStatLimits)) continue
        if (!driveDiscUsageStateForAgent(disc, settings.agentId).available) continue
        if (!slotsBySet.has(disc.setId)) slotsBySet.set(disc.setId, new Set())
        slotsBySet.get(disc.setId).add(slot)
    }
    return [...slotsBySet.entries()]
        .filter(([, slots]) => slots.size >= 2)
        .map(([setId]) => setId)
}

function groupCandidatesBySlot(store, settings, relevantStatIds = null, restrictionMetrics = null) {
    const mainStatLimits = normalizeMainStatLimits(settings.mainStatLimits)
    const eligibleBeforeReservation = (store.driveDiscs ?? [])
        .filter(disc => (disc.ownerId ?? "default") === settings.ownerId)
        .filter(disc => Number(disc.partition) >= 1 && Number(disc.partition) <= 6)
        .filter(disc => disc.setId && disc.mainStat?.stat && disc.mainStat?.stat !== "unknown")
        .filter(disc => {
            const twoPieceSetIds = limitedTwoPieceSetIds(settings)
            if (!twoPieceSetIds.length) {
                return true
            }
            if (twoPieceSetIds.length === 1 && twoPieceSetIds[0] === settings.fourPieceSetId) {
                return disc.setId === settings.fourPieceSetId
            }
            return disc.setId === settings.fourPieceSetId || twoPieceSetIds.includes(disc.setId)
        })
        .filter(disc => passesMainStatLimit(disc, mainStatLimits))
    const usageStates = eligibleBeforeReservation.map(disc => ({
        disc,
        usage: driveDiscUsageStateForAgent(disc, settings.agentId),
    }))
    const excludedByReservation = usageStates
        .filter(item => item.usage.state === "excluded-by-reservation")
        .map(item => item.disc)
    const excludedByExclusion = usageStates
        .filter(item => item.usage.state === "excluded-explicit")
        .map(item => item.disc)
    if (restrictionMetrics) {
        restrictionMetrics.excludedByReservation = excludedByReservation.length
        restrictionMetrics.excludedByReservationBySlot = Object.fromEntries(SLOT_NUMBERS.map(slot => [
            slot,
            excludedByReservation.filter(disc => Number(disc.partition) === slot).length,
        ]))
        restrictionMetrics.excludedByExclusion = excludedByExclusion.length
        restrictionMetrics.excludedByExclusionBySlot = Object.fromEntries(SLOT_NUMBERS.map(slot => [
            slot,
            excludedByExclusion.filter(disc => Number(disc.partition) === slot).length,
        ]))
    }
    const filtered = usageStates.filter(item => item.usage.available).map(item => item.disc)

    const canCompressDominatedCandidates = normalizeAlgorithm(settings.algorithm) === "heuristic-potential"
    return Object.fromEntries(SLOT_NUMBERS.map(slot => {
        const slotDiscs = filtered
            .filter(disc => Number(disc.partition) === slot)
            .sort((left, right) =>
                sourceOrder(left) - sourceOrder(right)
                || String(left.id).localeCompare(String(right.id))
            )
        if (!canCompressDominatedCandidates) {
            return [String(slot), slotDiscs]
        }
        const baselineCandidates = removeDominatedDiscs(slotDiscs)
        return [String(slot), relevantStatIds?.size
            ? removeDominatedDiscs(baselineCandidates, relevantStatIds)
            : baselineCandidates]
    }))
}

function bitCount(value) {
    let count = 0
    let cursor = Number(value) >>> 0
    while (cursor) {
        count += cursor & 1
        cursor >>>= 1
    }
    return count
}

function productOfCandidateLengths(slotCandidates) {
    return slotCandidates.reduce((product, candidates) => product * candidates.length, 1)
}

function buildEnumerationPlans(candidatesBySlot, settings) {
    const plans = []
    const allSlotsMask = (1 << SLOT_NUMBERS.length) - 1
    const extraSetIds = allowedExtraTwoPieceSetIds(settings)
    const autoMatchTwoPiece = !hasTwoPieceLimit(settings)

    function appendPlan(mask, extraSetId, freeTwoPieceMode = null) {
        const slotCandidates = SLOT_NUMBERS.map((slot, index) => {
            const requiredSetId = mask & (1 << index) ? settings.fourPieceSetId : extraSetId
            return (candidatesBySlot[String(slot)] ?? []).filter(disc => disc.setId === requiredSetId)
        })
        if (!slotCandidates.every(candidates => candidates.length > 0)) {
            return
        }
        plans.push({
            mask,
            extraSetId,
            slotCandidates,
            combinationCount: productOfCandidateLengths(slotCandidates),
            freeTwoPieceMode,
        })
    }

    if (autoMatchTwoPiece || allowsSixPieceSameSet(settings)) {
        appendPlan(allSlotsMask, settings.fourPieceSetId, autoMatchTwoPiece ? "6-piece" : null)
    }

    if (autoMatchTwoPiece) {
        for (let mask = 0; mask <= allSlotsMask; mask += 1) {
            if (bitCount(mask) !== 4) {
                continue
            }
            const freeSlotIndexes = SLOT_NUMBERS
                .map((_, index) => index)
                .filter(index => !(mask & (1 << index)))
            const [leftIndex, rightIndex] = freeSlotIndexes
            const leftSetIds = new Set((candidatesBySlot[String(SLOT_NUMBERS[leftIndex])] ?? [])
                .map(disc => disc.setId)
                .filter(setId => setId && setId !== settings.fourPieceSetId))
            const rightSetIds = new Set((candidatesBySlot[String(SLOT_NUMBERS[rightIndex])] ?? [])
                .map(disc => disc.setId)
                .filter(setId => setId && setId !== settings.fourPieceSetId))
            const matchingSetIds = [...leftSetIds]
                .filter(setId => rightSetIds.has(setId))
                .sort((left, right) => String(left).localeCompare(String(right)))
            for (const extraSetId of matchingSetIds) {
                appendPlan(mask, extraSetId, "4+2")
            }
        }
        return plans
    }

    for (let mask = 0; mask <= allSlotsMask; mask += 1) {
        if (bitCount(mask) !== 4) {
            continue
        }
        for (const extraSetId of extraSetIds) {
            appendPlan(mask, extraSetId)
        }
    }

    return plans
}

function freeTwoPiecePlanMetrics(plans, settings) {
    if (hasTwoPieceLimit(settings)) {
        return {
            freeTwoPieceAutoSetCount: 0,
            freeFourTwoPlanCount: 0,
            freeSixPiecePlanCount: 0,
            freeFourTwoCombinationCount: 0,
            freeSixPieceCombinationCount: 0,
        }
    }
    const fourTwoPlans = plans.filter(plan => plan.freeTwoPieceMode === "4+2")
    const sixPiecePlans = plans.filter(plan => plan.freeTwoPieceMode === "6-piece")
    return {
        freeTwoPieceAutoSetCount: new Set(fourTwoPlans.map(plan => plan.extraSetId)).size,
        freeFourTwoPlanCount: fourTwoPlans.length,
        freeSixPiecePlanCount: sixPiecePlans.length,
        freeFourTwoCombinationCount: fourTwoPlans.reduce((total, plan) => total + Number(plan.combinationCount ?? 0), 0),
        freeSixPieceCombinationCount: sixPiecePlans.reduce((total, plan) => total + Number(plan.combinationCount ?? 0), 0),
    }
}

function hasEffectRules(effect) {
    return Array.isArray(effect?.effects) && effect.effects.length > 0
        || Array.isArray(effect?.stats) && effect.stats.length > 0
        || Boolean(effect?.statsByPhase)
}

function fourPieceBuffIds(catalog, setId) {
    const set = catalog.driveDiscSetsMap?.get(setId)
        ?? catalog.driveDiscSets?.find(item => item.id === setId)
    const result = []
    if (!set?.fourPiece) {
        return result
    }

    if (hasEffectRules(set.fourPiece.selfBuff) || (!set.fourPiece.selfBuff && hasEffectRules(set.fourPiece))) {
        result.push(`driveDisc4pc:${setId}.self`)
    }
    if (hasEffectRules(set.fourPiece.teamBuff)) {
        result.push(`driveDisc4pc:${setId}.team`)
    }
    return result
}

function combatBuffsForCandidate(catalog, input, settings) {
    const source = input.combatBuffs ?? input.combat ?? {}
    const fourPieceIds = fourPieceBuffIds(catalog, settings.fourPieceSetId)
    const activeBuffIds = [
        ...(Array.isArray(source.activeBuffIds) ? source.activeBuffIds : [])
            .filter(id => !String(id).startsWith("driveDisc4pc:")),
        ...fourPieceIds,
    ]
    const runtimeInputs = source.runtimeInputs && typeof source.runtimeInputs === "object"
        ? Object.fromEntries(
            Object.entries(source.runtimeInputs)
                .filter(([key]) => !String(key).startsWith("driveDisc4pc:"))
        )
        : {}
    if (settings.fourPieceBuffMode === "manual") {
        const optimizerRuntimeInputs = settings.fourPieceBuffRuntimeInputs ?? {}
        for (const id of fourPieceIds) {
            const runtime = optimizerRuntimeInputs[id]
            if (runtime && typeof runtime === "object" && !Array.isArray(runtime)) {
                runtimeInputs[id] = runtime
            }
        }
    }

    return {
        ...source,
        activeBuffIds: [...new Set(activeBuffIds)],
        teammateDriveDiscSetIds: Array.isArray(source.teammateDriveDiscSetIds)
            ? source.teammateDriveDiscSetIds
            : [],
        manualStats: Array.isArray(source.manualStats) ? source.manualStats : [],
        runtimeInputs,
    }
}

function normalizedMinimumValue(stat, value, percentUnit) {
    if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
        return null
    }
    const numeric = Number(value)
    if (!Number.isFinite(numeric)) {
        return null
    }

    // Browser fields use percentage points, including 0.1% and 1%. Unmarked
    // callers retain the historical ratio-or-points convention.
    return isPercentPanelStat(stat) && (percentUnit === "percent" || Math.abs(numeric) > 1)
        ? numeric / 100
        : numeric
}

// Decimal percentage inputs and accumulated panel values can differ by a
// floating-point tail. Keep final checks as tolerant as the search bounds.
function meetsPanelMinimum(value, minimum) {
    return Number.isFinite(value) && value + 1e-11 >= minimum
}

const CONSERVATIVE_INTEGER_MINIMUM_STATS = new Set(["hp", "atk", "sheerForce"])

function meetsConservativeMinimum(value, minimum, discreteInteger = false, stat = "") {
    if (!Number.isFinite(value)) return true
    if (discreteInteger) {
        return meetsPanelMinimum(value, minimum)
    }
    if (CONSERVATIVE_INTEGER_MINIMUM_STATS.has(stat)) {
        return meetsPanelMinimum(value + 1, minimum)
    }
    // Add floating-point associativity cushion on top of the final 1e-11 business tolerance
    // so differing slot vs. super-vector accumulation orders can never falsely prune a feasible loadout.
    const floatMargin = Math.max(1e-9, Math.abs(value) * 1e-10, Math.abs(minimum) * 1e-10)
    return value + 1e-11 + floatMargin >= minimum
}

function passesConservativeMinimums(state, summary, superPlan = null, statValues = null) {
    if (!state.minimumPanelChecks?.length) {
        return true
    }
    const isStrictIntegerStat = superPlan?.specializedScoreKernel?.isStrictIntegerOutOfCombatStat
    const readUpper = superPlan?.specializedScoreKernel?.outOfCombatPanelUpperBoundValue
    const hasUpper = Boolean(statValues && typeof readUpper === "function")
    for (let index = 0; index < state.minimumPanelChecks.length; index += 1) {
        const { stat, index: statIndex, minimum } = state.minimumPanelChecks[index]
        const useIntegerUpper = Boolean(
            hasUpper
            && typeof isStrictIntegerStat === "function"
            && isStrictIntegerStat(stat) === true,
        )
        const val = hasUpper
            ? finiteScalarOrFallback(readUpper(stat, statValues), Number.POSITIVE_INFINITY)
            : readOutOfCombatUpperStatFromSummary(summary, stat, statIndex)
        if (!meetsConservativeMinimum(val, minimum, useIntegerUpper, stat)) {
            return false
        }
    }
    return true
}

function setSummary(discs, catalog) {
    const counts = new Map()
    for (const disc of discs) {
        counts.set(disc.setId, (counts.get(disc.setId) ?? 0) + 1)
    }

    return [...counts.entries()]
        .sort((left, right) => right[1] - left[1] || nameOf(catalog.driveDiscSetsMap?.get(left[0])).localeCompare(nameOf(catalog.driveDiscSetsMap?.get(right[0])), "zh-CN"))
        .map(([setId, count]) => ({
            setId,
            name: nameOf(catalog.driveDiscSetsMap?.get(setId)),
            count,
            twoPieceActive: count >= 2,
            fourPieceActive: count >= 4,
        }))
}

function insertTopResult(results, candidate, limit = RESULT_LIMIT) {
    results.push(candidate)
    results.sort(compareTopResult)
    if (results.length > limit) {
        results.length = limit
    }
}

function shouldKeepTopCandidate(results, score, driveDiscs, limit = RESULT_LIMIT, rankingValues = null) {
    if (results.length < limit) {
        return true
    }

    const cutoff = results.at(-1)
    if (Array.isArray(rankingValues) && rankingValues.length) {
        return compareTopResult({ score, driveDiscs, rankingValues }, cutoff) < 0
    }
    const tieEpsilon = scoreTieEpsilon(score, cutoff.score)
    if (Number(score) > Number(cutoff.score) + tieEpsilon) {
        return true
    }
    if (Number(score) + tieEpsilon < Number(cutoff.score)) {
        return false
    }

    return compareTopResult({ score, driveDiscs }, cutoff) < 0
}

function defaultYieldControl() {
    return new Promise(resolve => {
        if (typeof setImmediate === "function") {
            setImmediate(resolve)
            return
        }
        setTimeout(resolve, 0)
    })
}

function processedCombinationCount(metrics = {}) {
    return Number(metrics?.evaluated ?? 0) + Number(metrics?.prunedBySuperBound ?? 0)
}

function percentForMetrics(metrics, status = "running") {
    if (status === "complete") {
        return 100
    }
    const estimated = Number(metrics?.estimatedCombinationCount ?? 0)
    if (estimated <= 0) {
        return 0
    }
    const completed = processedCombinationCount(metrics)
    return Math.min(99.9, (completed / estimated) * 100)
}

function candidateCountsBySlot(candidatesBySlot) {
    return Object.fromEntries(SLOT_NUMBERS.map(slot => [slot, candidatesBySlot[String(slot)]?.length ?? 0]))
}

function complexityForEstimate(estimatedCombinationCount) {
    const numeric = Number(estimatedCombinationCount ?? 0)
    const match = COMPLEXITY_LEVELS.find(item => numeric <= item.max) ?? COMPLEXITY_LEVELS.at(-1)
    return {
        level: match.level,
        label: match.label,
    }
}

function appliedPreferredSlots(settings = {}) {
    return Object.entries(settings.appliedPreferredMainStatLimits ?? {})
        .filter(([, values]) => Array.isArray(values) && values.length > 0)
        .map(([slot]) => slot)
}

function createEmptySlotResult(settings, candidatesBySlot, emptySlots, reason = null, extraMetrics = {}) {
    const estimatedCombinationCount = 0
    return {
        results: [],
        settings,
        metrics: {
            ...algorithmMetricFields(settings.algorithm),
            ...extraMetrics,
            emptySlots,
            candidateCountsBySlot: candidateCountsBySlot(candidatesBySlot),
            estimatedCombinationCount,
            enumerationPlanCount: 0,
            groupPlanCount: 0,
            evaluated: 0,
            scoredCombinationCount: 0,
            processedCombinationCount: 0,
            planBuildMs: 0,
            boundCheckMs: 0,
            scoreOnlyMs: 0,
            fullResultMs: 0,
            warmupMs: 0,
            seededTopKCount: 0,
            seededTopKAttempts: 0,
            seedBudgetUsed: 0,
            seedPlanCount: 0,
            seedBeamWidth: 0,
            skippedDiscBoundChecks: 0,
            skippedDiscBoundChecksByPolicy: 0,
            groupBoundChecks: 0,
            chunkBoundChecks: 0,
            discBoundChecks: 0,
            suffixTopKBoundChecks: 0,
            boundOracleChecks: 0,
            safeBoundFallbacks: 0,
            avgBoundCheckMs: 0,
            boundChecksPerSecond: 0,
            indexedScoreEnabled: false,
            scoreKernel: "map",
            scoreKernelProbeMs: 0,
            scoreKernelMapProbeMs: 0,
            scoreKernelDenseProbeMs: 0,
            scoreKernelProbeCount: 0,
            scoreKernelFallbackReason: null,
            avgScoreKernelMs: 0,
            denseScoreCalls: 0,
            denseScoreMs: 0,
            denseScoreMsSamples: 0,
            specializedScoreCalls: 0,
            specializedScorePlanCount: 0,
            specializedScoreKernelCount: 0,
            specializedScoreKernelCacheHits: 0,
            specializedScoreFallbacks: 0,
            specializedScoreFallbackReason: null,
            objectiveScalarCalls: 0,
            objectiveScalarPlanCount: 0,
            objectiveScalarFallbacks: 0,
            objectiveScalarFallbackReason: null,
            boundCheckMsSamples: 0,
            suffixFrontierBuildMs: 0,
            suffixFrontierRawCount: 0,
            suffixFrontierCompressedCount: 0,
            suffixFrontierScoreCalls: 0,
            freeTwoPieceAutoSetCount: 0,
            freeFourTwoPlanCount: 0,
            freeSixPiecePlanCount: 0,
            freeFourTwoCombinationCount: 0,
            freeSixPieceCombinationCount: 0,
            freeSpecializedScorePlanCount: 0,
            scratchBufferReuses: 0,
            vectorScoreCalls: 0,
            vectorScoreFallbacks: 0,
            vectorScoreMs: 0,
            rejectedByMinimums: 0,
            prunedBySetFeasibility: 0,
            prunedByUpperBound: 0,
            upperBoundChecks: 0,
            prunedBySuperBound: 0,
            prunedByChunkBound: 0,
            prunedBySuffixTopKBound: 0,
            prunedByGlobalCutoff: 0,
            superBoundChecks: 0,
            parallelTaskCount: 0,
            browserWorkerCount: 0,
            parallelFallbackReason: null,
            completedTaskCount: 0,
            taskStealCount: 0,
            workerIdleMs: 0,
            workerIdleRatio: 0,
            slowestWorkerMs: 0,
            workerStartupMs: 0,
            taskDispatchMs: 0,
            globalCutoffUpdates: 0,
            appliedPreferredSlots: appliedPreferredSlots(settings),
            complexity: complexityForEstimate(estimatedCombinationCount),
        },
        error: {
            isError: true,
            reason: reason ?? `没有符合筛选条件的 ${emptySlots.join(", ")} 号位驱动盘。`,
        },
    }
}

function candidatePotential(disc, vector, weights = DEFAULT_POTENTIAL_WEIGHTS) {
    let score = disc.setId ? 1 : 0
    for (const [stat, value] of vector.entries()) {
        score += Number(value) * (weights[stat] ?? 0)
    }
    return score
}

function probeValueForStat(stat) {
    if (stat === "atkFlat" || stat === "penFlat" || stat === "sheerForceFlat") {
        return 100
    }
    if (stat === "hpFlat") {
        return 1000
    }
    if (stat === "anomalyProficiency") {
        return 30
    }
    if (stat === "energyRegen" || stat === "energyRegenPct") {
        return 10
    }
    if (stat === "impact" || stat === "impactPct" || stat === "anomalyMastery") {
        return 10
    }
    return 1
}

function inferPotentialWeights(panelCalculator, relevantStatIds = null, useHeuristicRelevance = false) {
    const weights = { ...DEFAULT_POTENTIAL_WEIGHTS }
    const hasRelevantStatFilter = useHeuristicRelevance && Array.isArray(relevantStatIds)
    const relevantSet = Array.isArray(relevantStatIds) && relevantStatIds.length > 0
        ? new Set(relevantStatIds)
        : null
    const relevantStats = new Set(
        hasRelevantStatFilter
            ? (relevantStatIds ?? [])
            : [],
    )
    if (hasRelevantStatFilter) {
        for (const stat of relevantStats) {
            if (!Object.prototype.hasOwnProperty.call(weights, stat)) {
                weights[stat] = 0
            }
        }
        for (const stat of Object.keys(weights)) {
            if (!relevantStats.has(stat)) {
                weights[stat] = 0
            }
        }
    }
    const scoreOnly = panelCalculator.scoreOnlyFromSummary ?? panelCalculator.scoreFromSummary
    if (typeof scoreOnly !== "function") {
        return weights
    }

    let baseScore = 0
    try {
        const base = scoreOnly.call(panelCalculator, new Map(), new Map())
        baseScore = Number(base?.finalDamage ?? 0)
    } catch {
        return weights
    }

    const statsToProbe = new Set(Object.keys(DEFAULT_POTENTIAL_WEIGHTS))
    if (hasRelevantStatFilter) {
        for (const stat of relevantStats) {
            statsToProbe.add(stat)
        }
    }
    for (const stat of statsToProbe) {
        if (hasRelevantStatFilter && !relevantStats.has(stat)) {
            continue
        }
        const probeValue = probeValueForStat(stat)
        try {
            const probe = scoreOnly.call(panelCalculator, new Map([[stat, probeValue]]), new Map())
            const delta = (Number(probe?.finalDamage ?? 0) - baseScore) / probeValue
            if (Number.isFinite(delta)) {
                if (useHeuristicRelevance) {
                    weights[stat] = Math.max(0, delta)
                } else if (delta > 0) {
                    weights[stat] = delta
                } else if (delta === 0 && relevantSet && !relevantSet.has(stat)) {
                    weights[stat] = 0
                }
            }
        } catch {
            // Keep the static fallback weight for stats that the current target cannot probe.
        }
    }
    return weights
}

function sortCandidatesByPotential(candidatesBySlot, vectorById, weights) {
    for (const slot of SLOT_NUMBERS) {
        const key = String(slot)
        candidatesBySlot[key]?.sort((left, right) =>
            candidatePotential(right, vectorById.get(right.id) ?? new Map(), weights)
            - candidatePotential(left, vectorById.get(left.id) ?? new Map(), weights)
            || sourceOrder(left) - sourceOrder(right)
            || String(left.id).localeCompare(String(right.id))
        )
    }
}

function filterCandidatesByPotential(candidatesBySlot, vectorById, weights, settings) {
    if (normalizeAlgorithm(settings.algorithm) !== "heuristic-potential") {
        return candidatesBySlot
    }

    const filtered = {}
    for (const slot of SLOT_NUMBERS) {
        const key = String(slot)
        const groups = new Map()
        for (const disc of candidatesBySlot[key] ?? []) {
            const groupKey = `${disc.setId}::${disc.mainStat?.stat ?? ""}`
            if (!groups.has(groupKey)) {
                groups.set(groupKey, [])
            }
            groups.get(groupKey).push(disc)
        }

        const kept = []
        for (const group of groups.values()) {
            const sorted = [...group].sort((left, right) =>
                candidatePotential(right, vectorById.get(right.id) ?? new Map(), weights)
                - candidatePotential(left, vectorById.get(left.id) ?? new Map(), weights)
                || sourceOrder(left) - sourceOrder(right)
                || String(left.id).localeCompare(String(right.id))
            )
            const targetRelated = sorted.some(disc =>
                disc.setId === settings.fourPieceSetId || limitedTwoPieceSetIds(settings).includes(disc.setId)
            )
            const keepRatio = targetRelated ? 0.5 : 0.75
            const keepCount = Math.max(1, Math.ceil(sorted.length * keepRatio))
            kept.push(...sorted.slice(0, keepCount))
        }
        kept.sort((left, right) =>
            candidatePotential(right, vectorById.get(right.id) ?? new Map(), weights)
            - candidatePotential(left, vectorById.get(left.id) ?? new Map(), weights)
            || sourceOrder(left) - sourceOrder(right)
            || String(left.id).localeCompare(String(right.id))
        )
        filtered[key] = kept
    }
    return filtered
}

function prepareCandidateData(candidatesBySlot) {
    const calcDiscById = new Map()
    const vectorById = new Map()
    for (const slot of SLOT_NUMBERS) {
        const key = String(slot)
        for (const disc of candidatesBySlot[key] ?? []) {
            const vector = statVector(disc)
            calcDiscById.set(disc.id, toCalculatorDriveDisc(disc))
            vectorById.set(disc.id, vector)
        }
    }
    return {
        calcDiscById,
        vectorById,
    }
}

function optimisticEffectStatEntries(effect) {
    const rules = Array.isArray(effect?.effects)
        ? effect.effects
        : Array.isArray(effect?.stats)
            ? effect.stats.map(stat => ({ type: "fixed", ...stat }))
            : []
    const entries = []
    for (const rule of rules) {
        const type = rule.type ?? "fixed"
        if (!rule.stat) {
            continue
        }
        if (type === "fixed") {
            const value = Number(rule.value ?? 0)
            if (Number.isFinite(value) && value > 0) {
                entries.push({ stat: rule.stat, value })
            }
            continue
        }
        if (type === "stacked") {
            const value = Number(rule.valuePerStack ?? rule.value ?? 0) * Number(rule.maxStacks ?? rule.defaultStacks ?? 1)
            if (Number.isFinite(value) && value > 0) {
                entries.push({ stat: rule.stat, value })
            }
            continue
        }
        return null
    }
    return entries
}

function optimisticTwoPieceStatEntries(catalog) {
    const totals = new Map()
    for (const set of catalog.driveDiscSets ?? []) {
        const entries = optimisticEffectStatEntries(set.twoPiece)
        if (entries === null) {
            return null
        }
        for (const { stat, value } of entries) {
            addToVector(totals, stat, value)
        }
    }
    return [...totals.entries()].map(([stat, value]) => ({ stat, value }))
}

function optimisticTwoPieceVectors(catalog) {
    const vectors = []
    for (const set of catalog.driveDiscSets ?? []) {
        const entries = optimisticEffectStatEntries(set.twoPiece)
        if (entries === null) {
            return null
        }
        const vector = new Map()
        for (const { stat, value } of entries) {
            addToVector(vector, stat, value)
        }
        if (vector.size) {
            vectors.push({
                setId: set.id,
                vector,
                potential: [...vector.entries()].reduce(
                    (total, [stat, value]) => total + Number(value) * (DEFAULT_POTENTIAL_WEIGHTS[stat] ?? 0),
                    0,
                ),
            })
        }
    }
    return vectors
}

function optimisticTwoPieceStatEntriesForSlots(catalog, maxActiveSetCount = 0) {
    const vectors = optimisticTwoPieceVectors(catalog)
    if (vectors === null) {
        return null
    }
    const count = Math.max(0, Math.floor(Number(maxActiveSetCount ?? 0)))
    if (count <= 0 || !vectors.length) {
        return []
    }

    const valuesByStat = new Map()
    for (const item of vectors) {
        for (const [stat, value] of item.vector.entries()) {
            if (!valuesByStat.has(stat)) {
                valuesByStat.set(stat, [])
            }
            valuesByStat.get(stat).push(Number(value))
        }
    }
    return [...valuesByStat.entries()].map(([stat, values]) => ({
        stat,
        value: values
            .filter(value => Number.isFinite(value) && value > 0)
            .sort((left, right) => right - left)
            .slice(0, count)
            .reduce((total, value) => total + value, 0),
    })).filter(item => item.value > 0)
}

function optimisticTwoPieceStatEntriesByActiveCount(catalog) {
    const result = {}
    for (let count = 0; count <= 3; count += 1) {
        const entries = optimisticTwoPieceStatEntriesForSlots(catalog, count)
        if (entries === null) {
            return null
        }
        result[String(count)] = entries
    }
    return result
}

function addVectorEntriesToTotals(totals, entries) {
    for (const { stat, value } of entries ?? []) {
        addToVector(totals, stat, value)
    }
}

function maxVectorForDiscs(discs, vectorById) {
    const max = new Map()
    for (const disc of discs) {
        for (const [stat, value] of (vectorById.get(disc.id) ?? new Map()).entries()) {
            const numeric = Number(value)
            if (numeric > 0 && numeric > (max.get(stat) ?? 0)) {
                max.set(stat, numeric)
            }
        }
    }
    return max
}

function superVectorBloat(chunkMax, discVec, weights) {
    let bloat = 0
    for (const [stat, value] of discVec.entries()) {
        const numeric = Number(value)
        if (numeric <= 0) continue
        const prev = chunkMax.get(stat) ?? 0
        if (numeric > prev) {
            const w = Number(weights?.[stat] ?? 0)
            if (w > 0) bloat += (numeric - prev) * w
        }
    }
    return bloat
}

function buildSuperBoundChunks(discs, state, chunkSize = SUPER_BOUND_CHUNK_SIZE) {
    if (!Array.isArray(discs) || discs.length <= chunkSize) {
        return []
    }
    const weights = state.potentialWeights ?? DEFAULT_POTENTIAL_WEIGHTS
    const makeChunk = (chunkDiscs, start) => {
        const superVector = maxVectorForDiscs(chunkDiscs, state.vectorById)
        return {
            start,
            end: start + chunkDiscs.length,
            discs: chunkDiscs,
            discVectors: chunkDiscs.map(disc => state.indexedVectorById?.get(disc.id) ?? null),
            discSetIndexes: chunkDiscs.map(disc => state.setIndexById?.get(disc.setId) ?? -1),
            superVector,
            indexedSuperVector: mapToIndexedVector(superVector, state.statIndexById ?? new Map()),
        }
    }
    // For moderate-to-large slots, keep top chunkSize discs first for rapid cutoff tightening,
    // then greedily cluster remaining discs to minimize weighted super-vector bloat (100% exact).
    if (discs.length <= chunkSize * 2 || discs.length > 256) {
        const chunks = []
        for (let start = 0; start < discs.length; start += chunkSize) {
            chunks.push(makeChunk(discs.slice(start, start + chunkSize), start))
        }
        return chunks
    }
    const chunks = []
    chunks.push(makeChunk(discs.slice(0, chunkSize), 0))
    const remainingCount = discs.length - chunkSize
    const used = new Uint8Array(remainingCount)
    const remDiscs = discs.slice(chunkSize)
    const remVecs = remDiscs.map(disc => state.vectorById.get(disc.id) ?? new Map())
    let cursor = 0
    let emitted = chunkSize
    while (emitted < discs.length) {
        while (cursor < remainingCount && used[cursor]) cursor += 1
        if (cursor >= remainingCount) break
        used[cursor] = 1
        const chunkDiscs = [remDiscs[cursor]]
        const chunkMax = new Map(remVecs[cursor])
        while (chunkDiscs.length < chunkSize && emitted + chunkDiscs.length < discs.length) {
            let bestIdx = -1
            let bestBloat = Number.POSITIVE_INFINITY
            for (let i = cursor + 1; i < remainingCount; i += 1) {
                if (used[i]) continue
                const bloat = superVectorBloat(chunkMax, remVecs[i], weights)
                if (bloat < bestBloat) {
                    bestBloat = bloat
                    bestIdx = i
                    if (bloat === 0) break
                }
            }
            if (bestIdx < 0) break
            used[bestIdx] = 1
            chunkDiscs.push(remDiscs[bestIdx])
            for (const [stat, value] of remVecs[bestIdx].entries()) {
                const numeric = Number(value)
                if (numeric > 0 && numeric > (chunkMax.get(stat) ?? 0)) {
                    chunkMax.set(stat, numeric)
                }
            }
        }
        chunks.push(makeChunk(chunkDiscs, emitted))
        emitted += chunkDiscs.length
    }
    return chunks
}

function adaptiveSuperBoundChunkSize(discs) {
    const count = Number(discs?.length ?? 0)
    if (count <= SUPER_BOUND_CHUNK_SIZE) {
        return SUPER_BOUND_CHUNK_SIZE
    }
    if (count <= 64) {
        return 4
    }
    if (count >= 128) {
        return 16
    }
    return SUPER_BOUND_CHUNK_SIZE
}

function addVectorToTotals(totals, vector) {
    for (const [stat, value] of vector?.entries?.() ?? []) {
        addToVector(totals, stat, value)
    }
}

function superPlanSetCounts(plan, settings) {
    const counts = new Map()
    for (let index = 0; index < SLOT_NUMBERS.length; index += 1) {
        const setId = plan.mask & (1 << index)
            ? settings.fourPieceSetId
            : plan.extraSetId
        if (setId) {
            counts.set(setId, (counts.get(setId) ?? 0) + 1)
        }
    }
    return counts
}

function needsOptimisticFreeTwoPiece(plan, settings) {
    return !plan.extraSetId && !hasTwoPieceLimit(settings) && (SLOT_NUMBERS.length - bitCount(plan.mask)) >= 2
}

function maxOptimisticFreeTwoPieceCount(plan, settings) {
    if (!needsOptimisticFreeTwoPiece(plan, settings)) {
        return 0
    }
    return Math.floor((SLOT_NUMBERS.length - bitCount(plan.mask)) / 2)
}

function suffixSuperVectors(orderedSlots) {
    const suffix = Array.from({ length: orderedSlots.length + 1 }, () => new Map())
    for (let index = orderedSlots.length - 1; index >= 0; index -= 1) {
        suffix[index] = new Map(suffix[index + 1])
        addVectorToTotals(suffix[index], orderedSlots[index].superVector)
    }
    return suffix
}

function suffixIndexedSuperVectors(orderedSlots, statCount) {
    const suffix = Array.from({ length: orderedSlots.length + 1 }, () => new Float64Array(statCount))
    for (let index = orderedSlots.length - 1; index >= 0; index -= 1) {
        suffix[index] = new Float64Array(suffix[index + 1])
        addIndexedVectorToTotals(suffix[index], orderedSlots[index].indexedSuperVector, 1)
    }
    return suffix
}

function suffixCandidateProducts(orderedSlots) {
    const suffix = Array.from({ length: orderedSlots.length + 1 }, () => 1)
    for (let index = orderedSlots.length - 1; index >= 0; index -= 1) {
        suffix[index] = suffix[index + 1] * Math.max(1, Number(orderedSlots[index].candidateCount ?? 0))
    }
    return suffix
}

export function compileSpecializedPlanScoreKernel(state, setCountValues, orderedSlots) {
    const target = state.densePanelScoreTarget
    const requiresReleaseBound = state.optimizerStatMetadata?.requiresReleaseIntervalBound
    if (!state.settings.enableSpecializedScoreKernel || !state.useCompiledDenseScore || typeof target?.compileForSetCounts !== "function") {
        if (requiresReleaseBound) state.metrics.releaseBoundFallbackReason ??= "fixed-kernel-unavailable"
        return null
    }
    const cacheKey = Array.from(setCountValues ?? [])
        .map((count, index) => Number(count) > 0 ? `${index}:${Number(count)}` : "")
        .filter(Boolean)
        .join("|")
    if (state.specializedScoreKernelCache?.has(cacheKey)) {
        state.metrics.specializedScoreKernelCacheHits += 1
        const cached = state.specializedScoreKernelCache.get(cacheKey)
        if (cached) {
            state.metrics.specializedScorePlanCount += 1
        }
        return cached
    }
    function rejectKernel(reason, probeFailure = null) {
        if (probeFailure !== null) {
            state.metrics.specializedScoreFallbacks += 1
            state.metrics.specializedScoreFallbackReason = probeFailure
        }
        if (requiresReleaseBound) state.metrics.releaseBoundFallbackReason ??= reason
        state.specializedScoreKernelCache?.set(cacheKey, null)
        return null
    }
    try {
        const baseCompiled = target.compileForSetCounts(setCountValues)
        const panelChecksNeeded = (state.minimumPanelChecks?.length ?? 0) + (state.hasPriorityObjectives ? 1 : 0)
        const capabilities = fixedScoreCapabilities(baseCompiled, state.settings.enableObjectiveScalarKernel, panelChecksNeeded)
        if (!capabilities) return rejectKernel(baseCompiled?.releaseIntervalBoundReason ?? "fixed-kernel-unavailable")
        const { compiled, useObjectiveScalar } = capabilities
        if (state.settings.enableObjectiveScalarKernel && !useObjectiveScalar) {
            state.metrics.objectiveScalarFallbacks += 1
            state.metrics.objectiveScalarFallbackReason = panelChecksNeeded > 0
                ? (state.hasPriorityObjectives ? "priority-objectives" : "minimum-panel")
                : (baseCompiled?.releaseIntervalBoundReason ?? "unsupported-objective")
        }
        const probes = [new Float64Array(state.statIds?.length ?? 0)]
        const representative = new Float64Array(state.statIds?.length ?? 0)
        for (const slotEntry of orderedSlots ?? []) {
            const disc = slotEntry.groups?.[0]?.discs?.[0]
            if (disc) {
                addIndexedVectorToTotals(representative, state.indexedVectorById?.get(disc.id), 1)
            }
        }
        probes.push(representative)
        const outOfCombatProbeChecks = [
            ...(state.minimumPanelChecks ?? []),
            ...((state.priorityPanelChecks ?? []).filter(item => item.stat)),
        ]
        for (const statValues of probes) {
            const genericSummary = target.scoreDense(statValues, setCountValues)
            const specializedSummary = compiled.scoreScalar(statValues)
            if (!scoreOnlySummariesMatch(
                genericSummary,
                specializedSummary,
                target.panelStatIds ?? [],
                panelChecksNeeded > 0,
            )) {
                return rejectKernel("mismatch", "mismatch")
            }
            if (typeof compiled.scoreCombinedScalar === "function" && compiled.scoreCombinedScalar !== compiled.scoreScalar) {
                const combinedSummary = compiled.scoreCombinedScalar(statValues, null, null, null)
                if (!scoreOnlySummariesMatch(genericSummary, combinedSummary, target.panelStatIds ?? [], false)) {
                    return rejectKernel("combined-mismatch", "combined-mismatch")
                }
            }
            if (outOfCombatProbeChecks.length > 0 && typeof compiled.outOfCombatPanelValue === "function") {
                const refPanel = genericSummary.outOfCombatPanelValues ?? []
                for (let idx = 0; idx < outOfCombatProbeChecks.length; idx += 1) {
                    const { stat, index } = outOfCombatProbeChecks[idx]
                    if (index === undefined) continue
                    const expected = Number(refPanel[index] ?? 0)
                    const actual = Number(compiled.outOfCombatPanelValue(stat, statValues, null, null, null))
                    const tol = 1e-8 * Math.max(1, Math.abs(expected), Math.abs(actual))
                    if (!Number.isFinite(actual) || Math.abs(actual - expected) > tol) {
                        return rejectKernel("minimum-panel-mismatch", "minimum-panel-mismatch")
                    }
                }
            }
        }
        // Match worker aggregation: any verified plan can enable bounds, while
        // a fallback on another set combination must remain visible.
        if (requiresReleaseBound) {
            if (compiled.releaseIntervalBound === true) state.metrics.releaseIntervalBoundEnabled = true
            else state.metrics.releaseBoundFallbackReason ??= compiled.releaseIntervalBoundReason ?? "fixed-kernel-unavailable"
        }
        state.metrics.specializedScorePlanCount += 1
        state.metrics.specializedScoreKernelCount += 1
        if (useObjectiveScalar) {
            state.metrics.objectiveScalarPlanCount += 1
        }
        state.specializedScoreKernelCache?.set(cacheKey, compiled)
        return compiled
    } catch (error) {
        return rejectKernel("fixed-kernel-error", error?.message || "error")
    }
}

function buildSuperBoundPlan(plan, state) {
    const slotEntries = SLOT_NUMBERS.map((slot, slotIndex) => {
        const groupsByMainStat = new Map()
        for (const disc of plan.slotCandidates[slotIndex] ?? []) {
            const mainStat = String(disc.mainStat?.stat ?? "")
            if (!groupsByMainStat.has(mainStat)) {
                groupsByMainStat.set(mainStat, [])
            }
            groupsByMainStat.get(mainStat).push(disc)
        }

        const groups = [...groupsByMainStat.entries()].map(([mainStat, discs]) => {
            const sortedDiscs = [...discs].sort((left, right) =>
                candidatePotential(right, state.vectorById.get(right.id) ?? new Map(), state.potentialWeights)
                - candidatePotential(left, state.vectorById.get(left.id) ?? new Map(), state.potentialWeights)
                || sourceOrder(left) - sourceOrder(right)
                || String(left.id).localeCompare(String(right.id))
            )
            const superVector = maxVectorForDiscs(sortedDiscs, state.vectorById)
            const potentials = sortedDiscs.map(disc =>
                candidatePotential(disc, state.vectorById.get(disc.id) ?? new Map(), state.potentialWeights)
            )
            const bestPotentialScore = Math.max(0, ...potentials)
            const worstPotentialScore = Math.min(bestPotentialScore, ...potentials)
            return {
                mainStat,
                discs: sortedDiscs,
                discVectors: sortedDiscs.map(disc => state.indexedVectorById?.get(disc.id) ?? null),
                discSetIndexes: sortedDiscs.map(disc => state.setIndexById?.get(disc.setId) ?? -1),
                superVector,
                indexedSuperVector: mapToIndexedVector(superVector, state.statIndexById ?? new Map()),
                chunks: buildSuperBoundChunks(sortedDiscs, state, adaptiveSuperBoundChunkSize(sortedDiscs)),
                bestPotentialScore,
                potentialSpread: bestPotentialScore - worstPotentialScore,
            }
        }).sort((left, right) =>
            right.bestPotentialScore - left.bestPotentialScore
            || right.potentialSpread - left.potentialSpread
            || String(left.mainStat).localeCompare(String(right.mainStat))
        )

        const superVector = new Map()
        for (const group of groups) {
            for (const [stat, value] of group.superVector.entries()) {
                if (Number(value) > (superVector.get(stat) ?? 0)) {
                    superVector.set(stat, Number(value))
                }
            }
        }

        return {
            slot,
            slotIndex,
            groups,
            candidateCount: groups.reduce((total, group) => total + group.discs.length, 0),
            groupCount: groups.length,
            superVector,
            indexedSuperVector: mapToIndexedVector(superVector, state.statIndexById ?? new Map()),
            bestPotentialScore: Math.max(0, ...groups.map(group => Number(group.bestPotentialScore ?? 0))),
            potentialSpread: Math.max(0, ...groups.map(group => group.potentialSpread ?? 0)),
        }
    })

    // Place multi-main-stat slots (typically slots 4/5/6) in shallow depths so each
    // branch fixes one concrete main stat immediately instead of merging incompatible
    // main stats into loose suffix super-vectors across depths 0..2.
    const orderedSlots = [...slotEntries].sort((left, right) =>
        (right.groupCount > 1 ? 1 : 0) - (left.groupCount > 1 ? 1 : 0)
        || left.candidateCount - right.candidateCount
        || right.potentialSpread - left.potentialSpread
        || right.bestPotentialScore - left.bestPotentialScore
        || left.slot - right.slot
    )

    const maxFreeTwoPieceCount = maxOptimisticFreeTwoPieceCount(plan, state.settings)
    const completeSetCounts = superPlanSetCounts(plan, state.settings)
    const freeTwoPieceOptimisticEntries = maxFreeTwoPieceCount > 0
        ? state.optimisticTwoPieceStatEntriesByActiveCount?.[String(maxFreeTwoPieceCount)] ?? null
        : []
    const completeSetCountsArray = setCountsMapToArray(completeSetCounts, state.setIndexById ?? new Map(), state.setIds?.length ?? 0)
    const specializedScoreKernel = maxFreeTwoPieceCount === 0
        ? compileSpecializedPlanScoreKernel(state, completeSetCountsArray, orderedSlots)
        : null
    if (plan.freeTwoPieceMode && specializedScoreKernel) {
        state.metrics.freeSpecializedScorePlanCount += 1
    }
    const extraTwoPieceBonusPotential = plan.extraSetId && plan.extraSetId !== state.settings.fourPieceSetId
        ? Number(state.twoPiecePotentialBySetId?.get(plan.extraSetId) ?? 0)
        : 0
    return {
        ...plan,
        completeSetCounts,
        completeSetCountsArray,
        specializedScoreKernel,
        needsOptimisticFreeTwoPiece: maxFreeTwoPieceCount > 0,
        maxFreeTwoPieceCount,
        freeTwoPieceOptimisticEntries,
        indexedFreeTwoPieceOptimisticEntries: entriesToIndexedVector(freeTwoPieceOptimisticEntries ?? [], state.statIndexById ?? new Map()),
        orderedSlots,
        suffixSuperVectors: suffixSuperVectors(orderedSlots),
        suffixIndexedSuperVectors: suffixIndexedSuperVectors(orderedSlots, state.statIds?.length ?? 0),
        suffixCandidateProducts: suffixCandidateProducts(orderedSlots),
        groupCombinationCount: slotEntries.reduce((product, entry) => product * Math.max(1, entry.groupCount), 1),
        bestPotentialScore: slotEntries.reduce((total, entry) => total + entry.bestPotentialScore, 0) + extraTwoPieceBonusPotential,
    }
}

function buildSuperBoundPlans(state) {
    return state.enumerationPlans
        .map(plan => buildSuperBoundPlan(plan, state))
        .sort((left, right) =>
            right.bestPotentialScore - left.bestPotentialScore
            || left.combinationCount - right.combinationCount
            || bitCount(left.mask) - bitCount(right.mask)
            || String(left.extraSetId).localeCompare(String(right.extraSetId))
        )
}

function restrictedSlotEntryForGroup(slotEntry, groupIndex, state, discSlice = null) {
    const index = Number(groupIndex)
    if (!Number.isInteger(index) || index < 0 || index >= (slotEntry.groups?.length ?? 0)) {
        return null
    }
    const sourceGroup = slotEntry.groups[index]
    const totalDiscs = sourceGroup.discs?.length ?? 0
    const start = Math.max(0, Number(discSlice?.start ?? 0))
    const end = Math.min(totalDiscs, Number(discSlice?.end ?? totalDiscs))
    const discs = discSlice
        ? (sourceGroup.discs ?? []).slice(start, Math.max(start, end))
        : sourceGroup.discs
    if (!discs?.length) {
        return null
    }
    const superVector = discSlice
        ? maxVectorForDiscs(discs, state.vectorById)
        : sourceGroup.superVector
    const group = {
        ...sourceGroup,
        discs,
        discVectors: discSlice
            ? discs.map(disc => state.indexedVectorById?.get(disc.id) ?? null)
            : sourceGroup.discVectors,
        discSetIndexes: discSlice
            ? discs.map(disc => state.setIndexById?.get(disc.setId) ?? -1)
            : sourceGroup.discSetIndexes,
        superVector,
        indexedSuperVector: discSlice
            ? mapToIndexedVector(superVector, state.statIndexById ?? new Map())
            : sourceGroup.indexedSuperVector,
        chunks: discSlice
            ? buildSuperBoundChunks(discs, state, adaptiveSuperBoundChunkSize(discs))
            : sourceGroup.chunks,
    }
    return {
        ...slotEntry,
        groups: [group],
        candidateCount: group.discs?.length ?? 0,
        groupCount: 1,
        superVector: group.superVector,
        indexedSuperVector: group.indexedSuperVector,
        bestPotentialScore: group.bestPotentialScore ?? slotEntry.bestPotentialScore ?? 0,
    }
}

function rebuildSuperPlanDerivedFields(plan, orderedSlots, state) {
    return {
        ...plan,
        orderedSlots,
        suffixSuperVectors: suffixSuperVectors(orderedSlots),
        suffixIndexedSuperVectors: suffixIndexedSuperVectors(orderedSlots, state.statIds?.length ?? 0),
        suffixCandidateProducts: suffixCandidateProducts(orderedSlots),
        groupCombinationCount: orderedSlots.reduce((product, entry) => product * Math.max(1, Number(entry.groupCount ?? 0)), 1),
        combinationCount: orderedSlots.reduce((product, entry) => product * Math.max(1, Number(entry.candidateCount ?? 0)), 1),
        bestPotentialScore: orderedSlots.reduce((total, entry) => total + Number(entry.bestPotentialScore ?? 0), 0),
    }
}

function restrictSuperPlanForTask(plan, task = {}, state) {
    const groupPath = Array.isArray(task.groupPath) ? task.groupPath : []
    const discSlices = task.discSlices && typeof task.discSlices === "object" ? task.discSlices : {}
    if (!groupPath.length && !Object.keys(discSlices).length) {
        return plan
    }

    const orderedSlots = []
    for (let index = 0; index < (plan.orderedSlots?.length ?? 0); index += 1) {
        const slotEntry = plan.orderedSlots[index]
        const discSlice = discSlices[String(index)] ?? null
        if (index < groupPath.length || discSlice) {
            const groupIndex = index < groupPath.length
                ? groupPath[index]
                : discSlice?.groupIndex
            const restricted = restrictedSlotEntryForGroup(slotEntry, groupIndex, state, discSlice)
            if (!restricted) {
                return null
            }
            orderedSlots.push(restricted)
        } else {
            orderedSlots.push(slotEntry)
        }
    }
    return rebuildSuperPlanDerivedFields(plan, orderedSlots, state)
}

function taskDiscSlice(task, orderIndex) {
    return task?.discSlices?.[String(orderIndex)] ?? null
}

function taskGroupForOrderIndex(plan, task, orderIndex) {
    const slotEntry = plan?.orderedSlots?.[orderIndex]
    if (!slotEntry?.groups?.length) {
        return null
    }
    const slice = taskDiscSlice(task, orderIndex)
    const groupIndex = Number.isInteger(Number(task.groupPath?.[orderIndex]))
        ? Number(task.groupPath[orderIndex])
        : Number.isInteger(Number(slice?.groupIndex))
            ? Number(slice.groupIndex)
            : slotEntry.groups.length === 1
                ? 0
                : null
    if (groupIndex === null || groupIndex < 0 || groupIndex >= slotEntry.groups.length) {
        return null
    }
    return {
        slotEntry,
        groupIndex,
        group: slotEntry.groups[groupIndex],
        slice,
    }
}

function taskDiscCountForOrderIndex(plan, task, orderIndex) {
    const info = taskGroupForOrderIndex(plan, task, orderIndex)
    if (!info) {
        return 0
    }
    const total = info.group.discs?.length ?? 0
    const start = Math.max(0, Number(info.slice?.start ?? 0))
    const end = Math.min(total, Number(info.slice?.end ?? total))
    return Math.max(0, end - start)
}

function estimateTaskLeafCount(plan, taskOrGroupPath = []) {
    if (!plan?.orderedSlots?.length) {
        return 0
    }
    const task = Array.isArray(taskOrGroupPath) ? { groupPath: taskOrGroupPath } : taskOrGroupPath
    return plan.orderedSlots.reduce((product, slotEntry, index) => {
        const groupIndex = task.groupPath?.[index]
        if (Number.isInteger(Number(groupIndex))) {
            return product * taskDiscCountForOrderIndex(plan, task, index)
        }
        if (taskDiscSlice(task, index)) {
            return product * taskDiscCountForOrderIndex(plan, task, index)
        }
        return product * Math.max(1, Number(slotEntry.candidateCount ?? 0))
    }, 1)
}

function splitParallelTaskOnce(plan, task) {
    const nextSlot = plan?.orderedSlots?.[task.groupPath?.length ?? 0]
    if (!nextSlot?.groups?.length || nextSlot.groups.length <= 1) {
        return null
    }
    return nextSlot.groups.map((group, groupIndex) => {
        const groupPath = [...(task.groupPath ?? []), groupIndex]
        return {
            ...task,
            groupPath,
            estimatedLeafCount: estimateTaskLeafCount(plan, { ...task, groupPath }),
            bestPotentialScore: Number(task.bestPotentialScore ?? 0)
                + Number(group.bestPotentialScore ?? 0),
        }
    }).filter(item => Number(item.estimatedLeafCount ?? 0) > 0)
}

function splitParallelTaskByDisc(plan, task, targetLeafCount) {
    let splitOrderIndex = -1
    let splitCount = 0
    let splitInfo = null
    for (let orderIndex = 0; orderIndex < (plan?.orderedSlots?.length ?? 0); orderIndex += 1) {
        const info = taskGroupForOrderIndex(plan, task, orderIndex)
        if (!info) {
            continue
        }
        const count = taskDiscCountForOrderIndex(plan, task, orderIndex)
        if (count > splitCount) {
            splitCount = count
            splitOrderIndex = orderIndex
            splitInfo = info
        }
    }
    if (!splitInfo || splitOrderIndex < 0 || splitCount <= 1) {
        return null
    }

    const total = splitInfo.group.discs?.length ?? 0
    const currentStart = Math.max(0, Number(splitInfo.slice?.start ?? 0))
    const currentEnd = Math.min(total, Number(splitInfo.slice?.end ?? total))
    const desiredChunks = Math.max(2, Math.min(16, Math.ceil(Number(task.estimatedLeafCount ?? 0) / Math.max(1, targetLeafCount))))
    const chunkSize = Math.max(1, Math.ceil(splitCount / desiredChunks))
    const children = []
    for (let start = currentStart; start < currentEnd; start += chunkSize) {
        const end = Math.min(currentEnd, start + chunkSize)
        const discSlices = {
            ...(task.discSlices ?? {}),
            [String(splitOrderIndex)]: {
                groupIndex: splitInfo.groupIndex,
                start,
                end,
            },
        }
        children.push({
            ...task,
            discSlices,
            estimatedLeafCount: estimateTaskLeafCount(plan, { ...task, discSlices }),
        })
    }
    return children.filter(item => Number(item.estimatedLeafCount ?? 0) > 0)
}

function isSplittableParallelTask(plansByIndex, task, maxDepth) {
    if ((task.groupPath?.length ?? 0) >= maxDepth) {
        return false
    }
    const plan = plansByIndex.get(Number(task.superPlanIndex))
    const nextSlot = plan?.orderedSlots?.[task.groupPath?.length ?? 0]
    return (nextSlot?.groups?.length ?? 0) > 1
}

function parallelTaskScheduleScore(task) {
    const potential = Math.max(0, Number(task.bestPotentialScore ?? 0))
    const leafCount = Math.max(1, Number(task.estimatedLeafCount ?? 1))
    return potential / (Math.log2(leafCount + 2) + 1)
}

function buildParallelTasks(state, workerCount = 1) {
    const plans = state.superBoundPlans ?? []
    if (!plans.length) {
        return []
    }

    const totalEstimate = Number(state.metrics?.estimatedCombinationCount ?? 0)
    const targetTaskCount = Math.max(16, Number(workerCount ?? 1) * 32)
    const maxTaskCount = Math.max(targetTaskCount, Math.min(1024, Number(workerCount ?? 1) * 96))
    const targetLeafCount = Math.max(10_000, Math.ceil(totalEstimate / Math.max(1, Number(workerCount ?? 1) * 64)))
    const maxDepth = 3
    const plansByIndex = new Map(plans.map((plan, index) => [Number(plan.parallelPlanIndex ?? index), plan]))
    let tasks = []
    for (const [planIndex, plan] of plans.entries()) {
        const firstSlot = plan.orderedSlots?.[0]
        if (!firstSlot?.groups?.length) {
            tasks.push({
                superPlanIndex: plan.parallelPlanIndex ?? planIndex,
                groupPath: [],
                estimatedLeafCount: Number(plan.combinationCount ?? 0),
                bestPotentialScore: Number(plan.bestPotentialScore ?? 0),
            })
            continue
        }
        for (let groupIndex = 0; groupIndex < firstSlot.groups.length; groupIndex += 1) {
            const group = firstSlot.groups[groupIndex]
            tasks.push({
                superPlanIndex: plan.parallelPlanIndex ?? planIndex,
                groupPath: [groupIndex],
                estimatedLeafCount: estimateTaskLeafCount(plan, { groupPath: [groupIndex] }),
                bestPotentialScore: Number(group.bestPotentialScore ?? 0) + Number(plan.bestPotentialScore ?? 0),
            })
        }
    }

    while (tasks.length < maxTaskCount) {
        let splitIndex = -1
        let splitScore = Number.NEGATIVE_INFINITY
        let splitKind = ""
        for (let index = 0; index < tasks.length; index += 1) {
            const task = tasks[index]
            const leafCount = Number(task.estimatedLeafCount ?? 0)
            const shouldSplit = leafCount > targetLeafCount || tasks.length < targetTaskCount
            if (!shouldSplit) {
                continue
            }
            const plan = plansByIndex.get(Number(task.superPlanIndex))
            const canSplitByGroup = isSplittableParallelTask(plansByIndex, task, maxDepth)
            const canSplitByDisc = Boolean(splitParallelTaskByDisc(plan, task, targetLeafCount)?.length)
            if (!canSplitByGroup && !canSplitByDisc) {
                continue
            }
            if (leafCount > splitScore) {
                splitScore = leafCount
                splitIndex = index
                splitKind = canSplitByGroup ? "group" : "disc"
            }
        }
        if (splitIndex < 0) {
            break
        }
        const task = tasks[splitIndex]
        const plan = plansByIndex.get(Number(task.superPlanIndex))
        const children = splitKind === "group"
            ? splitParallelTaskOnce(plan, task)
            : splitParallelTaskByDisc(plan, task, targetLeafCount)
        if (!children?.length) {
            break
        }
        tasks.splice(splitIndex, 1, ...children)
    }

    return tasks
        .filter(task => Number(task.estimatedLeafCount ?? 0) > 0)
        .sort((left, right) =>
            parallelTaskScheduleScore(right) - parallelTaskScheduleScore(left)
            || Number(left.estimatedLeafCount ?? 0) - Number(right.estimatedLeafCount ?? 0)
            || Number(right.bestPotentialScore ?? 0) - Number(left.bestPotentialScore ?? 0)
            || Number(left.superPlanIndex ?? 0) - Number(right.superPlanIndex ?? 0)
            || JSON.stringify(left.groupPath ?? []).localeCompare(JSON.stringify(right.groupPath ?? []))
        )
        .map((task, taskId) => ({ ...task, taskId }))
}

function scoreOnlyFromMaps(state, statTotals, setCounts, options = null) {
    return (state.panelCalculator.scoreOnlyFromSummary ?? state.panelCalculator.scoreFromSummary)
        .call(state.panelCalculator, statTotals, setCounts, options)
}

function scoreOnlyFromIndexedState(state, statValues, setCountValues, options = null) {
    const startedAt = nowMs()
    state.metrics.vectorScoreCalls += 1
    try {
        if (typeof state.panelCalculator.scoreOnlyFromIndexedSummary === "function") {
            return state.panelCalculator.scoreOnlyFromIndexedSummary(
                statValues,
                state.statIds,
                setCountValues,
                state.setIds,
                state.setIndexById,
                options,
            )
        }
        state.metrics.vectorScoreFallbacks += 1
        return scoreOnlyFromMaps(
            state,
            indexedStatTotalsToMap(statValues, state.statIds ?? []),
            indexedSetCountsToMap(setCountValues, state.setIds ?? []),
            options,
        )
    } finally {
        addMetricTime(state.metrics, "vectorScoreMs", startedAt)
    }
}

function scoreOnlyFromDenseState(state, statValues, setCountValues, specializedScoreKernel = null, options = null) {
    const upperBoundRounding = options?.upperBoundRounding === true
    const callCount = Number(state.metrics.denseScoreCalls ?? 0) + 1
    state.metrics.denseScoreCalls = callCount
    const sample = hotMetricSample(state.metrics, "denseScoreMs", callCount)
    try {
        if (typeof specializedScoreKernel?.scoreScalar === "function") {
            state.metrics.specializedScoreCalls += 1
            if (specializedScoreKernel.scoreKernel === "objective-scalar") {
                state.metrics.objectiveScalarCalls += 1
            }
            return specializedScoreKernel.scoreScalar(statValues, upperBoundRounding)
        }
        if (state.densePanelScoreTarget && typeof state.densePanelScoreTarget.scoreDense === "function") {
            return state.densePanelScoreTarget.scoreDense(
                statValues,
                setCountValues,
                true,
                null,
                null,
                null,
                null,
                upperBoundRounding,
            )
        }
        return scoreOnlyFromMaps(
            state,
            indexedStatTotalsToMap(statValues, state.statIds ?? []),
            indexedSetCountsToMap(setCountValues, state.setIds ?? []),
            options,
        )
    } finally {
        finishHotMetricSample(state.metrics, "denseScoreMs", sample)
    }
}

function discsInSlotOrder(discs) {
    return [...discs].sort((left, right) =>
        Number(left.partition) - Number(right.partition)
        || sourceOrder(left) - sourceOrder(right)
        || String(left.id).localeCompare(String(right.id))
    )
}

function selectedDiscsInSlotOrder(state) {
    return discsInSlotOrder(state.selected)
}

// Rebuild short prefixes as well: a Map bound must not inherit subtraction
// error from siblings. Indexed searches already use a separate buffer per depth.
function selectedStatTotals(state) {
    const totals = new Map()
    for (const disc of state.selected) addVectorToTotals(totals, state.vectorById.get(disc.id))
    return totals
}

function scoreDiscsInSlotOrder(state, discs) {
    const ordered = discsInSlotOrder(discs).map(disc => state.calcDiscById.get(disc.id))
    return state.panelCalculator.scoreOnlyFromDiscs(ordered)
}

function selectedScoreOnlySummary(state) {
    // Every exact leaf starts from zero. Subtraction on backtracking is not
    // the inverse of floating-point addition at a formula threshold.
    return scoreDiscsInSlotOrder(state, state.selected)
}

function denseBoundScratch(state, nextOrderIndex) {
    const source = state.selectedStatValues
    if (!source) {
        return null
    }
    const index = Math.max(0, Math.min(6, Number(nextOrderIndex ?? 0)))
    if (!state.boundScratchBuffers) {
        state.boundScratchBuffers = []
    }
    let scratch = state.boundScratchBuffers[index]
    if (!scratch || scratch.length !== source.length) {
        scratch = new Float64Array(source.length)
        state.boundScratchBuffers[index] = scratch
    } else {
        state.metrics.scratchBufferReuses += 1
    }
    scratch.set(source)
    return scratch
}

function canBranchMeetMinimums(state, superPlan, nextOrderIndex, branchSuperVector = null, options = null) {
    if (!state.minimumPanelChecks?.length) {
        return true
    }
    if (superPlan.needsOptimisticFreeTwoPiece && !superPlan.freeTwoPieceOptimisticEntries) {
        return true
    }
    const allowFallback = options?.allowFallback !== false
    const readOutPanel = superPlan.specializedScoreKernel?.outOfCombatPanelValue
    const readOutPanelUpper = superPlan.specializedScoreKernel?.outOfCombatPanelUpperBoundValue
    const readOutPanelForBound = typeof readOutPanelUpper === "function" ? readOutPanelUpper : readOutPanel
    if (state.selectedStatValues && typeof readOutPanelForBound === "function") {
        const indexedBranch = branchSuperVector
            ? (branchSuperVector.indexes ? branchSuperVector : mapToIndexedVector(branchSuperVector, state.statIndexById ?? new Map()))
            : null
        const suffixDenseVector = superPlan.suffixIndexedSuperVectors?.[nextOrderIndex]
        const optimisticIndexedVector = superPlan.needsOptimisticFreeTwoPiece
            ? superPlan.indexedFreeTwoPieceOptimisticEntries
            : null
        const isStrictIntegerStat = superPlan.specializedScoreKernel?.isStrictIntegerOutOfCombatStat
        for (let index = 0; index < state.minimumPanelChecks.length; index += 1) {
            const { stat, minimum } = state.minimumPanelChecks[index]
            const useIntegerUpper = typeof isStrictIntegerStat === "function"
                && isStrictIntegerStat(stat) === true
                && typeof readOutPanelUpper === "function"
            const panelVal = finiteScalarOrFallback(readOutPanelForBound(
                stat,
                state.selectedStatValues,
                suffixDenseVector,
                indexedBranch,
                optimisticIndexedVector,
            ), Number.POSITIVE_INFINITY)
            if (!meetsConservativeMinimum(panelVal, minimum, useIntegerUpper, stat)) {
                return false
            }
        }
        return true
    }
    if (!allowFallback) {
        return true
    }
    try {
        if (state.useDenseSearchState && state.selectedStatValues && superPlan.completeSetCountsArray) {
            const statTotals = denseBoundScratch(state, nextOrderIndex)
            if (!statTotals) {
                return true
            }
            const indexedBranch = branchSuperVector
                ? (branchSuperVector.indexes ? branchSuperVector : mapToIndexedVector(branchSuperVector, state.statIndexById ?? new Map()))
                : null
            if (indexedBranch) {
                addIndexedVectorToTotals(statTotals, indexedBranch, 1)
            }
            addDenseVectorToTotals(statTotals, superPlan.suffixIndexedSuperVectors?.[nextOrderIndex], 1)
            if (superPlan.needsOptimisticFreeTwoPiece) {
                addIndexedVectorToTotals(statTotals, superPlan.indexedFreeTwoPieceOptimisticEntries, 1)
            }
            const summary = state.useCompiledDenseScore
                ? scoreOnlyFromDenseState(state, statTotals, superPlan.completeSetCountsArray, superPlan.specializedScoreKernel, { upperBoundRounding: true })
                : scoreOnlyFromIndexedState(state, statTotals, superPlan.completeSetCountsArray, { upperBoundRounding: true })
            return passesConservativeMinimums(state, summary, superPlan, statTotals)
        }
        const statTotals = selectedStatTotals(state)
        if (branchSuperVector) {
            addVectorToTotals(statTotals, branchSuperVector)
        }
        addVectorToTotals(statTotals, superPlan.suffixSuperVectors[nextOrderIndex] ?? new Map())
        if (superPlan.needsOptimisticFreeTwoPiece) {
            addVectorEntriesToTotals(statTotals, superPlan.freeTwoPieceOptimisticEntries)
        }
        const summary = scoreOnlyFromMaps(state, statTotals, superPlan.completeSetCounts, { upperBoundRounding: true })
        return passesConservativeMinimums(state, summary, null, null)
    } catch {
        state.metrics.safeBoundFallbacks += 1
        return true
    }
}

export function superBoundScoreDense(state, superPlan, nextOrderIndex, branchIndexedSuperVector = null, scoreFn = scoreOnlyFromDenseState) {
    if (superPlan.needsOptimisticFreeTwoPiece && !superPlan.freeTwoPieceOptimisticEntries) {
        return Number.POSITIVE_INFINITY
    }
    if (state.optimizerStatMetadata?.safeForSuperBound === false) {
        return Number.POSITIVE_INFINITY
    }
    if (state.optimizerStatMetadata?.requiresReleaseIntervalBound
        && (superPlan.specializedScoreKernel?.releaseIntervalBound !== true
            || typeof superPlan.specializedScoreKernel?.scoreCombinedScalar !== "function")) {
        return Number.POSITIVE_INFINITY
    }

    const boundCallCount = Number(state.metrics.superBoundChecks ?? 0) + 1
    const sample = hotMetricSample(state.metrics, "boundCheckMs", boundCallCount)
    try {
        if (scoreFn === scoreOnlyFromDenseState && typeof superPlan.specializedScoreKernel?.scoreCombinedScalar === "function") {
            const suffixDenseVector = superPlan.suffixIndexedSuperVectors?.[nextOrderIndex]
            const optimisticIndexedVector = superPlan.needsOptimisticFreeTwoPiece
                ? superPlan.indexedFreeTwoPieceOptimisticEntries
                : null
            if (state.minimumPanelChecks?.length > 0) {
                const readOutPanel = superPlan.specializedScoreKernel.outOfCombatPanelValue
                const readOutPanelUpper = superPlan.specializedScoreKernel.outOfCombatPanelUpperBoundValue
                const readOutPanelForBound = typeof readOutPanelUpper === "function" ? readOutPanelUpper : readOutPanel
                if (typeof readOutPanelForBound !== "function") {
                    return Number.POSITIVE_INFINITY
                }
                if (!canBranchMeetMinimums(state, superPlan, nextOrderIndex, branchIndexedSuperVector, { allowFallback: false })) {
                    state.metrics.superBoundChecks += 1
                    state.metrics.upperBoundChecks += 1
                    return Number.NEGATIVE_INFINITY
                }
            }
            state.metrics.superBoundChecks += 1
            state.metrics.upperBoundChecks += 1
            const scoreCallCount = Number(state.metrics.denseScoreCalls ?? 0) + 1
            state.metrics.denseScoreCalls = scoreCallCount
            state.metrics.specializedScoreCalls += 1
            if (superPlan.specializedScoreKernel.scoreKernel === "objective-scalar") {
                state.metrics.objectiveScalarCalls += 1
            }
            const scoreSample = hotMetricSample(state.metrics, "denseScoreMs", scoreCallCount)
            const combinedUpperFn = superPlan.specializedScoreKernel.scoreUpperBoundScalar
                ?? superPlan.specializedScoreKernel.scoreCombinedScalar
            let summary
            try {
                summary = combinedUpperFn(
                    state.selectedStatValues,
                    branchIndexedSuperVector,
                    suffixDenseVector,
                    optimisticIndexedVector,
                )
            } finally {
                finishHotMetricSample(state.metrics, "denseScoreMs", scoreSample)
            }
            return finiteUpperBoundOrAbandon(summary)
        }

        const statTotals = denseBoundScratch(state, nextOrderIndex)
        if (!statTotals) {
            return Number.POSITIVE_INFINITY
        }
        if (branchIndexedSuperVector) {
            addIndexedVectorToTotals(statTotals, branchIndexedSuperVector, 1)
        }
        addDenseVectorToTotals(statTotals, superPlan.suffixIndexedSuperVectors?.[nextOrderIndex], 1)
        if (superPlan.needsOptimisticFreeTwoPiece) {
            addIndexedVectorToTotals(statTotals, superPlan.indexedFreeTwoPieceOptimisticEntries, 1)
        }

        state.metrics.superBoundChecks += 1
        state.metrics.upperBoundChecks += 1
        const summary = scoreFn === scoreOnlyFromDenseState
            ? scoreOnlyFromDenseState(
                state,
                statTotals,
                superPlan.completeSetCountsArray ?? new Int16Array(),
                superPlan.specializedScoreKernel,
                { upperBoundRounding: true },
            )
            : scoreFn(state, statTotals, superPlan.completeSetCountsArray ?? new Int16Array(), { upperBoundRounding: true })
        if (!passesConservativeMinimums(state, summary, superPlan, statTotals)) {
            return Number.NEGATIVE_INFINITY
        }
        return finiteUpperBoundOrAbandon(summary)
    } finally {
        finishHotMetricSample(state.metrics, "boundCheckMs", sample)
    }
}

function finiteScalarOrFallback(value, fallback) {
    return typeof value === "number" && Number.isFinite(value) ? value : fallback
}

function finiteUpperBoundOrAbandon(summary) {
    return finiteScalarOrFallback(summary?.finalDamage, Number.POSITIVE_INFINITY)
}

function superBoundScoreIndexed(state, superPlan, nextOrderIndex, branchIndexedSuperVector = null) {
    return superBoundScoreDense(state, superPlan, nextOrderIndex, branchIndexedSuperVector, scoreOnlyFromIndexedState)
}

export function superBoundScore(state, superPlan, nextOrderIndex, branchSuperVector = null) {
    if (state.optimizerStatMetadata?.safeForSuperBound === false) {
        return Number.POSITIVE_INFINITY
    }
    if (state.useCompiledDenseScore && state.selectedStatValues && superPlan.completeSetCountsArray) {
        return superBoundScoreDense(
            state,
            superPlan,
            nextOrderIndex,
            branchSuperVector?.indexes ? branchSuperVector : mapToIndexedVector(branchSuperVector, state.statIndexById ?? new Map()),
            scoreOnlyFromDenseState,
        )
    }

    if (state.optimizerStatMetadata?.requiresReleaseIntervalBound) {
        return Number.POSITIVE_INFINITY
    }

    if (state.useIndexedSearch && state.selectedStatValues && superPlan.completeSetCountsArray) {
        return superBoundScoreIndexed(
            state,
            superPlan,
            nextOrderIndex,
            branchSuperVector?.indexes ? branchSuperVector : mapToIndexedVector(branchSuperVector, state.statIndexById ?? new Map()),
        )
    }

    if (superPlan.needsOptimisticFreeTwoPiece && !superPlan.freeTwoPieceOptimisticEntries) {
        return Number.POSITIVE_INFINITY
    }

    const startedAt = nowMs()
    const statTotals = selectedStatTotals(state)
    try {
        if (branchSuperVector) {
            addVectorToTotals(statTotals, branchSuperVector)
        }
        addVectorToTotals(statTotals, superPlan.suffixSuperVectors[nextOrderIndex] ?? new Map())
        if (superPlan.needsOptimisticFreeTwoPiece) {
            addVectorEntriesToTotals(statTotals, superPlan.freeTwoPieceOptimisticEntries)
        }

        state.metrics.superBoundChecks += 1
        state.metrics.upperBoundChecks += 1
        const summary = scoreOnlyFromMaps(state, statTotals, superPlan.completeSetCounts, { upperBoundRounding: true })
        if (!passesConservativeMinimums(state, summary, null, null)) {
            return Number.NEGATIVE_INFINITY
        }
        return finiteUpperBoundOrAbandon(summary)
    } finally {
        addMetricTime(state.metrics, "boundCheckMs", startedAt)
    }
}

function usableBoundScore(value) {
    return Number.isFinite(Number(value)) || Number(value) === Number.NEGATIVE_INFINITY
}

function shouldRunSuffixTopKBound(state, superPlan, nextOrderIndex, kind, prunedLeafCount, upperBound, cutoff) {
    if (kind !== "disc" || !state.useDenseSearchState || !state.settings.enableSuffixFrontierCache) {
        return false
    }
    if (!state.settings.enableSuffixFrontierDominance || !state.optimizerStatMetadata?.strictMonotonic) {
        return false
    }
    const leafCount = Number(prunedLeafCount ?? 0)
    if (!Number.isFinite(leafCount) || leafCount < 4 || leafCount > SUFFIX_TOPK_BOUND_MAX_LEAVES) {
        return false
    }
    if (!Number.isFinite(upperBound) || !Number.isFinite(cutoff) || cutoff <= 0) {
        return false
    }
    if (upperBound > cutoff * 1.5) {
        return false
    }
    // Only invoke suffix frontier bound when dominance compression genuinely cuts work
    // (at least 2x fewer evaluations than walking the subtree with normal super-bound).
    const suffixFrontier = suffixFrontierForPlan(state, superPlan, nextOrderIndex, leafCount)
    return Boolean(suffixFrontier && suffixFrontier.length <= 16 && suffixFrontier.length * 2 <= leafCount)
}

function denseVectorDominates(left, right, relevantIndexes) {
    let strictlyBetter = false
    for (const index of relevantIndexes) {
        const leftValue = Number(left[index] ?? 0)
        const rightValue = Number(right[index] ?? 0)
        if (leftValue < rightValue) {
            return false
        }
        if (leftValue > rightValue) {
            strictlyBetter = true
        }
    }
    return strictlyBetter
}

function compressSuffixFrontier(vectors, relevantIndexes) {
    if (!relevantIndexes?.length || vectors.length < 2) {
        return vectors
    }
    const unique = []
    const signatures = new Set()
    for (const vector of vectors) {
        const signature = relevantIndexes.map(index => Number(vector[index] ?? 0)).join("|")
        if (!signatures.has(signature)) {
            signatures.add(signature)
            unique.push(vector)
        }
    }
    return unique.filter((vector, index) =>
        !unique.some((candidate, candidateIndex) =>
            candidateIndex !== index && denseVectorDominates(candidate, vector, relevantIndexes)
        )
    )
}

function suffixFrontierForPlan(state, superPlan, nextOrderIndex, maxLeaves) {
    const leafCount = Number(superPlan.suffixCandidateProducts?.[nextOrderIndex] ?? 0)
    if (
        !state.settings.enableSuffixFrontierCache
        || superPlan.needsOptimisticFreeTwoPiece
        || !state.useDenseSearchState
        || leafCount < 1
        || leafCount > maxLeaves
    ) {
        return null
    }
    if (!superPlan.suffixFrontierCache) {
        superPlan.suffixFrontierCache = new Map()
    }
    if (superPlan.suffixFrontierCache.has(nextOrderIndex)) {
        return superPlan.suffixFrontierCache.get(nextOrderIndex)
    }

    const startedAt = nowMs()
    const scratch = new Float64Array(state.statIds?.length ?? 0)
    const vectors = []
    function walk(orderIndex) {
        if (orderIndex >= superPlan.orderedSlots.length) {
            vectors.push(new Float64Array(scratch))
            return
        }
        const slotEntry = superPlan.orderedSlots[orderIndex]
        for (const group of slotEntry.groups) {
            for (const disc of group.discs) {
                const indexedVector = state.indexedVectorById?.get(disc.id)
                addIndexedVectorToTotals(scratch, indexedVector, 1)
                walk(orderIndex + 1)
                addIndexedVectorToTotals(scratch, indexedVector, -1)
            }
        }
    }
    walk(nextOrderIndex)
    const frontier = state.settings.enableSuffixFrontierDominance && state.optimizerStatMetadata?.strictMonotonic
        ? compressSuffixFrontier(vectors, state.relevantStatIndexes)
        : vectors
    state.metrics.suffixFrontierRawCount += vectors.length
    state.metrics.suffixFrontierCompressedCount += frontier.length
    addMetricTime(state.metrics, "suffixFrontierBuildMs", startedAt)
    superPlan.suffixFrontierCache.set(nextOrderIndex, frontier)
    return frontier
}

export function suffixTopKReachableBoundScore(state, superPlan, nextOrderIndex, maxLeaves = SUFFIX_TOPK_BOUND_MAX_LEAVES) {
    const leafBudget = Math.max(1, Number(maxLeaves ?? SUFFIX_TOPK_BOUND_MAX_LEAVES))
    let leaves = 0
    let best = Number.NEGATIVE_INFINITY
    state.metrics.suffixTopKBoundChecks += 1

    const suffixFrontier = suffixFrontierForPlan(state, superPlan, nextOrderIndex, leafBudget)
    if (suffixFrontier) {
        const directUpperFn = superPlan.specializedScoreKernel?.scoreUpperBoundScalar
            ?? superPlan.specializedScoreKernel?.scoreCombinedScalar
        if (typeof directUpperFn === "function" && state.selectedStatValues) {
            for (let i = 0; i < suffixFrontier.length; i += 1) {
                state.metrics.boundOracleChecks += 1
                state.metrics.suffixFrontierScoreCalls += 1
                const scoreCallCount = Number(state.metrics.denseScoreCalls ?? 0) + 1
                state.metrics.denseScoreCalls = scoreCallCount
                state.metrics.specializedScoreCalls += 1
                const summary = directUpperFn(state.selectedStatValues, null, suffixFrontier[i], null)
                const rawScore = finiteUpperBoundOrAbandon(summary)
                if (!Number.isFinite(rawScore)) {
                    state.metrics.safeBoundFallbacks += 1
                    return null
                }
                const score = Number(rawScore.toFixed(12)) + SUFFIX_TOPK_SCORE_SAFETY_EPSILON
                if (score > best) {
                    best = score
                }
            }
            return best
        }
        if (!state.suffixScoreScratchBuffers) {
            state.suffixScoreScratchBuffers = []
        }
        let scratch = state.suffixScoreScratchBuffers[nextOrderIndex]
        if (!scratch || scratch.length !== state.selectedStatValues.length) {
            scratch = new Float64Array(state.selectedStatValues.length)
            state.suffixScoreScratchBuffers[nextOrderIndex] = scratch
        }
        for (const suffixVector of suffixFrontier) {
            scratch.set(state.selectedStatValues)
            addDenseVectorToTotals(scratch, suffixVector, 1)
            state.metrics.boundOracleChecks += 1
            state.metrics.suffixFrontierScoreCalls += 1
            const summary = scoreOnlyFromDenseState(
                state,
                scratch,
                superPlan.completeSetCountsArray,
                superPlan.specializedScoreKernel,
                { upperBoundRounding: true },
            )
            const rawScore = finiteUpperBoundOrAbandon(summary)
            if (!Number.isFinite(rawScore)) {
                state.metrics.safeBoundFallbacks += 1
                return null
            }
            const score = Number(rawScore.toFixed(12)) + SUFFIX_TOPK_SCORE_SAFETY_EPSILON
            if (score > best) {
                best = score
            }
        }
        return best
    }

    function walk(orderIndex) {
        if (leaves > leafBudget) {
            return false
        }
        if (orderIndex >= superPlan.orderedSlots.length) {
            leaves += 1
            state.metrics.boundOracleChecks += 1
            const summary = state.useDenseSearchState && state.selectedStatValues && state.selectedSetCountValues
                ? scoreOnlyFromDenseState(
                    state,
                    state.selectedStatValues,
                    state.selectedSetCountValues,
                    superPlan.specializedScoreKernel,
                    { upperBoundRounding: true },
                )
                : selectedScoreOnlySummary(state)
            const rawScore = finiteUpperBoundOrAbandon(summary)
            if (!Number.isFinite(rawScore)) {
                return false
            }
            const score = Number(rawScore.toFixed(12)) + SUFFIX_TOPK_SCORE_SAFETY_EPSILON
            if (score > best) {
                best = score
            }
            return leaves <= leafBudget
        }

        const slotEntry = superPlan.orderedSlots[orderIndex]
        for (const group of slotEntry.groups) {
            for (const disc of group.discs) {
                pushSelectedDisc(state, disc)
                const completed = walk(orderIndex + 1)
                popSelectedDisc(state)
                if (!completed) {
                    return false
                }
            }
        }
        return true
    }

    try {
        if (!walk(nextOrderIndex)) {
            state.metrics.safeBoundFallbacks += 1
            return null
        }
        return best
    } catch {
        state.metrics.safeBoundFallbacks += 1
        return null
    }
}

function finiteScoreOrNegativeInfinity(value) {
    const numeric = Number(value)
    return Number.isFinite(numeric) ? numeric : Number.NEGATIVE_INFINITY
}

function resultCutoffScore(state) {
    return state.results.length >= RESULT_LIMIT
        ? Number(state.results.at(-1)?.score ?? Number.NEGATIVE_INFINITY)
        : Number.NEGATIVE_INFINITY
}

function pruningCutoffScoreParts(state) {
    return {
        resultCutoff: resultCutoffScore(state),
        seedCutoff: finiteScoreOrNegativeInfinity(state.seedCutoffScore),
        globalCutoff: finiteScoreOrNegativeInfinity(state.globalCutoffScore),
    }
}

function pruningCutoffScore(state) {
    const parts = pruningCutoffScoreParts(state)
    return Math.max(parts.resultCutoff, parts.seedCutoff, parts.globalCutoff)
}

function refreshGlobalCutoffScore(state, options = {}) {
    if (typeof options.getGlobalCutoffScore !== "function") {
        return
    }
    const next = finiteScoreOrNegativeInfinity(options.getGlobalCutoffScore())
    if (next > finiteScoreOrNegativeInfinity(state.globalCutoffScore)) {
        state.globalCutoffScore = next
    }
}

function recordBoundCheckKind(state, kind, beforeChecks) {
    const afterChecks = Number(state.metrics.superBoundChecks ?? 0)
    if (afterChecks <= beforeChecks) {
        return
    }
    if (kind === "group") {
        state.metrics.groupBoundChecks += afterChecks - beforeChecks
    } else if (kind === "chunk") {
        state.metrics.chunkBoundChecks += afterChecks - beforeChecks
    } else if (kind === "disc") {
        state.metrics.discBoundChecks += afterChecks - beforeChecks
    }
}

const PRIORITY_PANEL_TO_DISC_STATS = Object.freeze({
    hp: ["hpFlat", "hpPct"],
    atk: ["atkFlat", "atkPct"],
    def: ["defFlat", "defPct"],
    impact: ["impact", "impactPct"],
    critRate: ["critRate"],
    critDmg: ["critDmg"],
    penFlat: ["penFlat"],
    penRatio: ["penRatio"],
    anomalyProficiency: ["anomalyProficiency"],
    anomalyMastery: ["anomalyMastery", "anomalyMasteryFlat"],
    energyRegen: ["energyRegen", "energyRegenPct"],
    sheerForce: ["sheerForceFlat", "hpFlat", "hpPct", "atkFlat", "atkPct"],
    lacerationDmg: ["lacerationDmg", "defFlat", "defPct", "critDmg"],
})

const PRIORITY_POTENTIAL_BOOST_MAP = Object.freeze({
    hp: [["hpPct", 24], ["hpFlat", 0.08]],
    atk: [["atkPct", 24], ["atkFlat", 0.15]],
    def: [["defPct", 24], ["defFlat", 0.15]],
    energyRegen: [["energyRegen", 60], ["energyRegenPct", 60]],
    impact: [["impact", 40], ["impactPct", 40]],
    critRate: [["critRate", 40]],
    critDmg: [["critDmg", 24]],
    penFlat: [["penFlat", 0.2]],
    penRatio: [["penRatio", 35]],
    anomalyProficiency: [["anomalyProficiency", 0.5]],
    anomalyMastery: [["anomalyMastery", 40]],
    sheerForce: [["sheerForceFlat", 0.5], ["hpPct", 16], ["atkPct", 16]],
    lacerationDmg: [["lacerationDmg", 24]],
})

function expandPriorityPanelStatsToDiscStats(panelStatIds = []) {
    const out = []
    for (const stat of panelStatIds ?? []) {
        for (const discStat of PRIORITY_PANEL_TO_DISC_STATS[stat] ?? [stat]) {
            out.push(discStat)
        }
    }
    return out
}

function normalizeRankingVector(vec, expectedLength = 0) {
    if (!Array.isArray(vec) || !vec.length) return null
    if (expectedLength > 0 && vec.length !== expectedLength) return null
    const copy = vec.map(Number)
    return copy.every(Number.isFinite) ? copy : null
}

function betterRankingVector(left, right) {
    if (!left) return right
    if (!right) return left
    return compareRankingVectors(left, right) < 0 ? left : right
}

function effectivePriorityCutoffVector(state) {
    const expectedLength = state.rankingVectorLength ?? 0
    if (!expectedLength) return null
    let best = null
    if (state.results.length >= RESULT_LIMIT) {
        best = betterRankingVector(best, normalizeRankingVector(state.results.at(-1)?.rankingValues, expectedLength))
    }
    best = betterRankingVector(best, normalizeRankingVector(state.seedCutoffRankingValues, expectedLength))
    best = betterRankingVector(best, normalizeRankingVector(state.globalCutoffRankingValues, expectedLength))
    return best
}

function updateGlobalCutoffRankingValues(state, incoming) {
    const expectedLength = state.rankingVectorLength ?? 0
    const normalized = normalizeRankingVector(incoming, expectedLength)
    if (!normalized) return
    state.globalCutoffRankingValues = betterRankingVector(state.globalCutoffRankingValues, normalized)
}

function readOutOfCombatStatFromSummary(summary, stat, index) {
    if (summary?.outOfCombatPanel && Object.prototype.hasOwnProperty.call(summary.outOfCombatPanel, stat)) {
        return Number(summary.outOfCombatPanel[stat] ?? 0)
    }
    if (summary?.outOfCombatPanelValues && index !== undefined) {
        return Number(summary.outOfCombatPanelValues[index] ?? 0)
    }
    return 0
}

function readStrictOutOfCombatStatFromSummary(summary, stat, index) {
    if (summary?.outOfCombatPanel && Object.prototype.hasOwnProperty.call(summary.outOfCombatPanel, stat)) {
        const raw = summary.outOfCombatPanel[stat]
        return typeof raw === "number" && Number.isFinite(raw) ? raw : Number.NaN
    }
    if (summary?.outOfCombatPanelValues && index !== undefined && index < summary.outOfCombatPanelValues.length) {
        const raw = summary.outOfCombatPanelValues[index]
        return typeof raw === "number" && Number.isFinite(raw) ? raw : Number.NaN
    }
    return Number.NaN
}

function readOutOfCombatUpperStatFromSummary(summary, stat, index) {
    const strict = readStrictOutOfCombatStatFromSummary(summary, stat, index)
    return Number.isFinite(strict) ? strict : Number.POSITIVE_INFINITY
}

function rankingFromSummary(summary, state) {
    const finalDamage = Number(Number(summary?.finalDamage ?? Number.NEGATIVE_INFINITY).toFixed(12))
    const panelIndexMap = state.panelStatIndexById
    return buildRankingFromPanel(
        state.resolvedPriorities,
        stat => readOutOfCombatStatFromSummary(summary, stat, panelIndexMap?.get(stat)),
        finalDamage,
    )
}

function strictRankingValuesFromSummary(summary, state) {
    const panelIndexMap = state.panelStatIndexById
    for (let idx = 0; idx < (state.priorityPanelChecks?.length ?? 0); idx += 1) {
        const rule = state.priorityPanelChecks[idx]
        if (rule?.type === "output" || !rule?.stat) continue
        const strictVal = readStrictOutOfCombatStatFromSummary(summary, rule.stat, panelIndexMap?.get(rule.stat))
        if (!Number.isFinite(strictVal)) {
            return null
        }
    }
    const finalDamage = Number(Number(summary?.finalDamage ?? Number.NEGATIVE_INFINITY).toFixed(12))
    return buildRankingFromPanel(
        state.resolvedPriorities,
        stat => readStrictOutOfCombatStatFromSummary(summary, stat, panelIndexMap?.get(stat)),
        finalDamage,
    ).rankingValues
}

function checkPrioritySuperBoundPrune(state, superPlan, nextOrderIndex, branchSuperVector, prunedLeafCount, kind = "unknown") {
    if (superPlan.needsOptimisticFreeTwoPiece && !superPlan.freeTwoPieceOptimisticEntries) {
        return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
    }
    const cutoffVec = effectivePriorityCutoffVector(state)
    const hasMinimumChecks = Boolean(state.minimumPanelChecks?.length)
    if (!cutoffVec && !hasMinimumChecks) {
        return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
    }

    const beforeChecks = Number(state.metrics.superBoundChecks ?? 0)
    const startedAt = nowMs()
    try {
        if (!cutoffVec) {
            state.metrics.superBoundChecks += 1
            state.metrics.upperBoundChecks += 1
            const meetsMinimums = canBranchMeetMinimums(state, superPlan, nextOrderIndex, branchSuperVector)
            recordBoundCheckKind(state, kind, beforeChecks)
            if (!meetsMinimums) {
                const count = Math.max(1, Number(prunedLeafCount ?? 1))
                state.metrics.prunedBySuperBound += count
                state.metrics.prunedByUpperBound += count
                if (kind === "chunk") state.metrics.prunedByChunkBound += count
                return { pruned: true, upperBound: Number.NEGATIVE_INFINITY }
            }
            return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
        }

        const readOutPanel = state.useCompiledDenseScore
            ? superPlan.specializedScoreKernel?.outOfCombatPanelValue
            : null
        const readOutPanelUpper = state.useCompiledDenseScore
            ? superPlan.specializedScoreKernel?.outOfCombatPanelUpperBoundValue
            : null
        const readOutPanelForUpper = typeof readOutPanelUpper === "function" ? readOutPanelUpper : readOutPanel
        const indexedBranch = branchSuperVector
            ? (branchSuperVector.indexes ? branchSuperVector : mapToIndexedVector(branchSuperVector, state.statIndexById ?? new Map()))
            : null
        const suffixDenseVector = superPlan.suffixIndexedSuperVectors?.[nextOrderIndex]
        const optimisticIndexedVector = superPlan.needsOptimisticFreeTwoPiece
            ? superPlan.indexedFreeTwoPieceOptimisticEntries
            : null

        let fallbackSummary = null
        const getFallbackSummary = () => {
            if (fallbackSummary) return fallbackSummary
            if (state.useDenseSearchState && state.selectedStatValues && superPlan.completeSetCountsArray) {
                const statTotals = denseBoundScratch(state, nextOrderIndex)
                if (!statTotals) return null
                if (indexedBranch) addIndexedVectorToTotals(statTotals, indexedBranch, 1)
                addDenseVectorToTotals(statTotals, suffixDenseVector, 1)
                if (optimisticIndexedVector) addIndexedVectorToTotals(statTotals, optimisticIndexedVector, 1)
                fallbackSummary = state.useCompiledDenseScore
                    ? scoreOnlyFromDenseState(state, statTotals, superPlan.completeSetCountsArray, superPlan.specializedScoreKernel, { upperBoundRounding: true })
                    : scoreOnlyFromIndexedState(state, statTotals, superPlan.completeSetCountsArray, { upperBoundRounding: true })
                return fallbackSummary
            }
            const statTotals = selectedStatTotals(state)
            if (branchSuperVector) addVectorToTotals(statTotals, branchSuperVector)
            addVectorToTotals(statTotals, superPlan.suffixSuperVectors[nextOrderIndex] ?? new Map())
            if (superPlan.needsOptimisticFreeTwoPiece) {
                addVectorEntriesToTotals(statTotals, superPlan.freeTwoPieceOptimisticEntries)
            }
            fallbackSummary = scoreOnlyFromMaps(state, statTotals, superPlan.completeSetCounts, { upperBoundRounding: true })
            return fallbackSummary
        }

        const readOptimisticOutStat = (stat, index) => {
            if (typeof readOutPanelForUpper === "function" && state.selectedStatValues) {
                return finiteScalarOrFallback(
                    readOutPanelForUpper(stat, state.selectedStatValues, suffixDenseVector, indexedBranch, optimisticIndexedVector),
                    Number.POSITIVE_INFINITY,
                )
            }
            const summary = getFallbackSummary()
            return summary ? readOutOfCombatUpperStatFromSummary(summary, stat, index) : Number.POSITIVE_INFINITY
        }

        const isStrictIntegerStat = state.useCompiledDenseScore
            ? superPlan.specializedScoreKernel?.isStrictIntegerOutOfCombatStat
            : null
        const readOptimisticPriorityOutStat = (stat, index) => {
            const usedUpperBound = Boolean(
                typeof readOutPanelUpper === "function"
                && state.selectedStatValues,
            )
            const discreteInteger = Boolean(
                typeof isStrictIntegerStat === "function"
                && isStrictIntegerStat(stat) === true
                && usedUpperBound,
            )
            return {
                value: readOptimisticOutStat(stat, index),
                discreteInteger,
                usedUpperBound,
            }
        }

        state.metrics.superBoundChecks += 1
        state.metrics.upperBoundChecks += 1

        // 1. Check hard minimums on conservative optimistic panel first
        for (let idx = 0; idx < (state.minimumPanelChecks?.length ?? 0); idx += 1) {
            const { stat, index, minimum } = state.minimumPanelChecks[idx]
            const { value: optVal, discreteInteger } = readOptimisticPriorityOutStat(stat, index)
            if (!meetsConservativeMinimum(optVal, minimum, discreteInteger, stat)) {
                const count = Math.max(1, Number(prunedLeafCount ?? 1))
                state.metrics.prunedBySuperBound += count
                state.metrics.prunedByUpperBound += count
                if (kind === "chunk") state.metrics.prunedByChunkBound += count
                recordBoundCheckKind(state, kind, beforeChecks)
                return { pruned: true, upperBound: Number.NEGATIVE_INFINITY }
            }
        }

        // 2. Lexicographic tier-by-tier upper-bound check against cutoffVec.
        // Out-of-combat stat tiers are always linear/monotone and can prune even if
        // the final damage tier has safeForSuperBound === false.
        let slotOffset = 0
        for (let tier = 0; tier < state.priorityPanelChecks.length; tier += 1) {
            const rule = state.priorityPanelChecks[tier]
            if (rule.type === "reach") {
                const cutoffMet = Number(cutoffVec[slotOffset])
                const cutoffVal = Number(cutoffVec[slotOffset + 1])
                slotOffset += 2
                if (!Number.isFinite(cutoffMet) || !Number.isFinite(cutoffVal)) {
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
                }
                const { value: rawStat, discreteInteger, usedUpperBound } = readOptimisticPriorityOutStat(rule.stat, rule.index)
                if (!Number.isFinite(rawStat)) {
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
                }
                const roundedPanelFallback = !discreteInteger
                    && !usedUpperBound
                    && CONSERVATIVE_INTEGER_MINIMUM_STATS.has(rule.stat)
                const reachErr = discreteInteger
                    ? 0
                    : roundedPanelFallback
                        ? Math.max(1, Math.abs(rawStat) * 1e-12)
                        : Math.max(1e-12, Math.abs(rawStat) * 1e-12)
                const optimisticReach = rawStat + reachErr
                if (!Number.isFinite(optimisticReach)) {
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
                }
                const upperMet = meetsReachTarget(optimisticReach, rule.targetValue) ? 1 : 0
                if (upperMet < cutoffMet) {
                    const count = Math.max(1, Number(prunedLeafCount ?? 1))
                    state.metrics.prunedBySuperBound += count
                    state.metrics.prunedByUpperBound += count
                    if (kind === "chunk") state.metrics.prunedByChunkBound += count
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: true, upperBound: rawStat }
                }
                if (upperMet > cutoffMet) {
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
                }
                if (upperMet === 1 && cutoffMet === 1) {
                    // Both met: exact [1, 0] === [1, 0], zero error -> proceed to next tier.
                    continue
                }
                const compareErr = discreteInteger
                    ? 0
                    : roundedPanelFallback
                        ? Math.max(1, Math.max(Math.abs(rawStat), Math.abs(cutoffVal)) * 1e-12)
                        : Math.max(1e-12, Math.max(Math.abs(rawStat), Math.abs(cutoffVal)) * 1e-12)
                const cmp = compareUpperBoundScalar(rawStat, cutoffVal, compareErr)
                if (cmp === "prune") {
                    const count = Math.max(1, Number(prunedLeafCount ?? 1))
                    state.metrics.prunedBySuperBound += count
                    state.metrics.prunedByUpperBound += count
                    if (kind === "chunk") state.metrics.prunedByChunkBound += count
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: true, upperBound: rawStat }
                }
                if (cmp === "explore") {
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
                }
                continue
            }

            const cutoffVal = Number(cutoffVec[slotOffset])
            slotOffset += 1
            if (!Number.isFinite(cutoffVal)) {
                recordBoundCheckKind(state, kind, beforeChecks)
                return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
            }
            if (rule.type === "output") {
                if (state.optimizerStatMetadata?.safeForSuperBound === false) {
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
                }
                if (state.optimizerStatMetadata?.requiresReleaseIntervalBound
                    && superPlan.specializedScoreKernel?.releaseIntervalBound !== true) {
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
                }
                let upperVal
                if (fallbackSummary) {
                    upperVal = finiteUpperBoundOrAbandon(fallbackSummary)
                } else if (typeof (superPlan.specializedScoreKernel?.scoreUpperBoundScalar ?? superPlan.specializedScoreKernel?.scoreCombinedScalar) === "function" && state.selectedStatValues) {
                    const upperFn = superPlan.specializedScoreKernel.scoreUpperBoundScalar
                        ?? superPlan.specializedScoreKernel.scoreCombinedScalar
                    const summary = upperFn(
                        state.selectedStatValues,
                        indexedBranch,
                        suffixDenseVector,
                        optimisticIndexedVector,
                    )
                    upperVal = finiteUpperBoundOrAbandon(summary)
                } else {
                    const summary = getFallbackSummary()
                    upperVal = finiteUpperBoundOrAbandon(summary)
                }
                if (!Number.isFinite(upperVal)) {
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
                }
                const dmgErr = scoreTieEpsilon(upperVal, cutoffVal)
                const cmp = compareUpperBoundScalar(upperVal, cutoffVal, dmgErr)
                if (cmp === "prune") {
                    const count = Math.max(1, Number(prunedLeafCount ?? 1))
                    state.metrics.prunedBySuperBound += count
                    state.metrics.prunedByUpperBound += count
                    if (kind === "chunk") state.metrics.prunedByChunkBound += count
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: true, upperBound: upperVal }
                }
                if (cmp === "explore") {
                    recordBoundCheckKind(state, kind, beforeChecks)
                    return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
                }
                continue
            }

            const { value: rawStat, discreteInteger, usedUpperBound } = readOptimisticPriorityOutStat(rule.stat, rule.index)
            if (!Number.isFinite(rawStat)) {
                recordBoundCheckKind(state, kind, beforeChecks)
                return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
            }
            const roundedPanelFallback = !discreteInteger
                && !usedUpperBound
                && CONSERVATIVE_INTEGER_MINIMUM_STATS.has(rule.stat)
            const statErr = discreteInteger
                ? 0
                : roundedPanelFallback
                    ? Math.max(1, Math.max(Math.abs(rawStat), Math.abs(cutoffVal)) * 1e-12)
                    : Math.max(1e-12, Math.max(Math.abs(rawStat), Math.abs(cutoffVal)) * 1e-12)
            const cmp = compareUpperBoundScalar(rawStat, cutoffVal, statErr)
            if (cmp === "prune") {
                const count = Math.max(1, Number(prunedLeafCount ?? 1))
                state.metrics.prunedBySuperBound += count
                state.metrics.prunedByUpperBound += count
                if (kind === "chunk") state.metrics.prunedByChunkBound += count
                recordBoundCheckKind(state, kind, beforeChecks)
                return { pruned: true, upperBound: rawStat }
            }
            if (cmp === "explore") {
                recordBoundCheckKind(state, kind, beforeChecks)
                return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
            }
        }
        recordBoundCheckKind(state, kind, beforeChecks)
        return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
    } catch {
        state.metrics.safeBoundFallbacks += 1
        return { pruned: false, upperBound: Number.POSITIVE_INFINITY }
    } finally {
        addMetricTime(state.metrics, "boundCheckMs", startedAt)
    }
}

const reusableBoundPruneResult = { pruned: false, upperBound: Number.POSITIVE_INFINITY }

function checkSuperBoundPrune(state, superPlan, nextOrderIndex, branchSuperVector, prunedLeafCount, kind = "unknown") {
    if (!state.pruningEnabled) {
        reusableBoundPruneResult.pruned = false
        reusableBoundPruneResult.upperBound = Number.POSITIVE_INFINITY
        return reusableBoundPruneResult
    }
    if (state.hasPriorityObjectives) {
        return checkPrioritySuperBoundPrune(state, superPlan, nextOrderIndex, branchSuperVector, prunedLeafCount, kind)
    }
    const resultCutoff = state.results.length >= RESULT_LIMIT
        ? Number(state.results[state.results.length - 1]?.score ?? Number.NEGATIVE_INFINITY)
        : Number.NEGATIVE_INFINITY
    const seedCutoff = finiteScoreOrNegativeInfinity(state.seedCutoffScore)
    const globalCutoff = finiteScoreOrNegativeInfinity(state.globalCutoffScore)
    const localMax = resultCutoff >= seedCutoff ? resultCutoff : seedCutoff
    const cutoff = localMax >= globalCutoff ? localMax : globalCutoff
    if (!Number.isFinite(cutoff)) {
        if (!state.minimumPanelChecks?.length
            || (superPlan.needsOptimisticFreeTwoPiece && !superPlan.freeTwoPieceOptimisticEntries)) {
            reusableBoundPruneResult.pruned = false
            reusableBoundPruneResult.upperBound = Number.POSITIVE_INFINITY
            return reusableBoundPruneResult
        }
        const beforeChecks = Number(state.metrics.superBoundChecks ?? 0)
        const sample = hotMetricSample(state.metrics, "boundCheckMs", beforeChecks + 1)
        let meetsMinimums = true
        try {
            state.metrics.superBoundChecks += 1
            state.metrics.upperBoundChecks += 1
            meetsMinimums = canBranchMeetMinimums(state, superPlan, nextOrderIndex, branchSuperVector)
        } catch {
            state.metrics.safeBoundFallbacks += 1
            meetsMinimums = true
        } finally {
            finishHotMetricSample(state.metrics, "boundCheckMs", sample)
        }
        recordBoundCheckKind(state, kind, beforeChecks)
        if (!meetsMinimums) {
            const count = Math.max(1, Number(prunedLeafCount ?? 1))
            state.metrics.prunedBySuperBound += count
            state.metrics.prunedByUpperBound += count
            if (kind === "chunk") {
                state.metrics.prunedByChunkBound += count
            }
            reusableBoundPruneResult.pruned = true
            reusableBoundPruneResult.upperBound = Number.NEGATIVE_INFINITY
            return reusableBoundPruneResult
        }
        reusableBoundPruneResult.pruned = false
        reusableBoundPruneResult.upperBound = Number.POSITIVE_INFINITY
        return reusableBoundPruneResult
    }

    let upperBound = Number.POSITIVE_INFINITY
    const beforeChecks = Number(state.metrics.superBoundChecks ?? 0)
    try {
        upperBound = superBoundScore(state, superPlan, nextOrderIndex, branchSuperVector)
    } catch {
        state.metrics.safeBoundFallbacks += 1
        reusableBoundPruneResult.pruned = false
        reusableBoundPruneResult.upperBound = Number.POSITIVE_INFINITY
        return reusableBoundPruneResult
    }
    recordBoundCheckKind(state, kind, beforeChecks)
    let prunedBySuffixTopK = false
    const boundEpsilon = scoreTieEpsilon(upperBound, cutoff)
    if (
        !(usableBoundScore(upperBound) && upperBound + boundEpsilon < cutoff)
        && shouldRunSuffixTopKBound(state, superPlan, nextOrderIndex, kind, prunedLeafCount, upperBound, cutoff)
    ) {
        const suffixBound = suffixTopKReachableBoundScore(state, superPlan, nextOrderIndex, prunedLeafCount)
        const suffixEpsilon = Math.max(SUFFIX_TOPK_PRUNE_EPSILON, scoreTieEpsilon(suffixBound, cutoff))
        if (
            suffixBound !== null
            && usableBoundScore(suffixBound)
            && suffixBound < upperBound
            && suffixBound + suffixEpsilon < cutoff
        ) {
            upperBound = suffixBound
            prunedBySuffixTopK = true
        }
    }
    const finalEpsilon = scoreTieEpsilon(upperBound, cutoff)
    if (usableBoundScore(upperBound) && upperBound + finalEpsilon < cutoff) {
        const count = Math.max(1, Number(prunedLeafCount ?? 1))
        state.metrics.prunedBySuperBound += count
        state.metrics.prunedByUpperBound += count
        if (kind === "chunk") {
            state.metrics.prunedByChunkBound += count
        }
        if (prunedBySuffixTopK) {
            state.metrics.prunedBySuffixTopKBound += count
        }
        if (
            Number.isFinite(globalCutoff)
            && globalCutoff >= localMax
            && upperBound + scoreTieEpsilon(upperBound, globalCutoff) < globalCutoff
        ) {
            state.metrics.prunedByGlobalCutoff += count
        }
        reusableBoundPruneResult.pruned = true
        reusableBoundPruneResult.upperBound = upperBound
        return reusableBoundPruneResult
    }
    reusableBoundPruneResult.pruned = false
    reusableBoundPruneResult.upperBound = upperBound
    return reusableBoundPruneResult
}

// Both traversals call this after pushing the candidate. They still own
// recursion, cancellation, yielding and restoring the selection stack.
function pruneSelectedDisc(state, superPlan, nextOrderIndex, chunkSize, remainingProduct, branchUpperBound) {
    state._lastDiscBoundChecked = false
    state._lastDiscBoundUpper = Number.POSITIVE_INFINITY
    const skipDiscBoundCheck = chunkSize === 1
    if (skipDiscBoundCheck) {
        state.metrics.skippedDiscBoundChecks += 1
    }
    if (state.hasPriorityObjectives) {
        if (skipDiscBoundCheck || Number(remainingProduct ?? 0) < 4) {
            if (!skipDiscBoundCheck) state.metrics.skippedDiscBoundChecksByPolicy += 1
            return false
        }
        const res = checkSuperBoundPrune(state, superPlan, nextOrderIndex, null, remainingProduct, "disc")
        state._lastDiscBoundChecked = !res.pruned
        state._lastDiscBoundUpper = res.upperBound
        return res.pruned
    }
    const allowSuffixTopKBound = remainingProduct >= 4
        && remainingProduct <= SUFFIX_TOPK_BOUND_MAX_LEAVES
        && state.useDenseSearchState
        && state.settings.enableSuffixFrontierCache
        && state.settings.enableSuffixFrontierDominance
        && state.optimizerStatMetadata?.strictMonotonic === true
    const skipDiscBoundCheckByPolicy = !skipDiscBoundCheck
        && !allowSuffixTopKBound
        && !shouldRunDiscBoundCheck(state, branchUpperBound, remainingProduct)
    if (skipDiscBoundCheckByPolicy) {
        state.metrics.skippedDiscBoundChecksByPolicy += 1
    }
    if (skipDiscBoundCheck || skipDiscBoundCheckByPolicy) {
        return false
    }
    const res = checkSuperBoundPrune(state, superPlan, nextOrderIndex, null, remainingProduct, "disc")
    state._lastDiscBoundChecked = !res.pruned
    state._lastDiscBoundUpper = res.upperBound
    return res.pruned
}

function shouldRunDiscBoundCheck(state, groupUpperBound, remainingProduct) {
    if (Number(remainingProduct ?? 0) < 4) {
        return false
    }
    const cutoff = pruningCutoffScore(state)
    if (!Number.isFinite(cutoff) || cutoff <= 0 || !Number.isFinite(groupUpperBound)) {
        return true
    }
    return groupUpperBound <= cutoff * 2.0
}

function createOptimizerState(catalog, store, input = {}, options = {}) {
    const prepareStartedAt = nowMs()
    function reportPrepare(stage, label, settings = null, metrics = {}) {
        if (typeof options.onPrepareProgress !== "function") {
            return
        }
        try {
            options.onPrepareProgress({
                status: "preparing",
                settings,
                metrics: {
                    ...metrics,
                    prepareStage: stage,
                    prepareStageLabel: label,
                    prepareMs: elapsedMsSince(prepareStartedAt),
                },
                evaluated: Number(metrics.processedCombinationCount ?? metrics.evaluated ?? 0),
                estimatedCombinationCount: Number(metrics.estimatedCombinationCount ?? 0),
                percent: 0,
                elapsedMs: elapsedMsSince(prepareStartedAt),
                prepareStage: stage,
                prepareStageLabel: label,
            })
        } catch {
            // Progress reporting should never break optimizer setup.
        }
    }

    const agent = catalog.agentsMap?.get(input.agentId)
        ?? catalog.agents?.find(item => item.id === input.agentId)
    const rawSettings = normalizeSettings(input, agent)
    const settings = applyPreferredMainStatLimits(rawSettings, agent)
    reportPrepare("settings", "正在读取优化设置", settings)
    if (settings.objective !== "damage") {
        throw new Error(`Unsupported objective: ${settings.objective}`)
    }

    const combatBuffs = combatBuffsForCandidate(catalog, input, settings)
    const scoreInputBase = {
        agentId: input.agentId,
        coreSkillLevel: input.coreSkillLevel,
        cinemaLevel: input.cinemaLevel,
        potentialLevel: input.potentialLevel,
        wEngineId: input.wEngineId,
        wEngineModificationLevel: input.wEngineModificationLevel,
        combatBuffs,
        damage: input.damage,
    }
    const panelCalculator = createInCombatPanelCalculator(catalog, scoreInputBase)
    const rawCombatInput = input.combatBuffs ?? input.combat ?? null
    const priorityResolveOptions = {
        agent,
        percentUnit: settings.minimumPercentUnit ?? "percent",
        coreSkillLevel: input.coreSkillLevel,
        cinemaLevel: input.cinemaLevel,
        potentialLevel: input.potentialLevel,
        skillLevelsByCategory: input.damage?.skillLevelsByCategory ?? input.skillLevelsByCategory,
        ...(Array.isArray(rawCombatInput?.activeBuffIds) ? { activeBuffIds: combatBuffs.activeBuffIds } : {}),
        runtimeInputs: combatBuffs?.runtimeInputs,
    }
    if (hasActivePriorityObjectives(settings.objectiveMode, settings.optimizationPriorities)) {
        const unresolvedPriorities = findUnresolvedPriorityRules(settings.optimizationPriorities, priorityResolveOptions)
        if (unresolvedPriorities.length > 0) {
            throw new Error("存在已失效的动态优化目标，无法执行优化。请修正或恢复推荐，或切换为伤害优先模式。")
        }
    }
    const resolvedPriorities = hasActivePriorityObjectives(settings.objectiveMode, settings.optimizationPriorities)
        ? resolveOptimizationPriorities(settings.optimizationPriorities, priorityResolveOptions)
        : []
    const hasPriorityObjectives = resolvedPriorities.some(item => item.type !== "output")
    const priorityStatIds = priorityStatKeys(resolvedPriorities)
    const priorityDiscStatIds = expandPriorityPanelStatsToDiscStats(priorityStatIds)
    const wantsBounds = settings.enableUpperBoundPruning && usesSuperBoundAlgorithm(settings.algorithm)
    const optimizerStatMetadata = (wantsBounds || settings.algorithm === "heuristic-potential")
        && typeof panelCalculator.optimizerStatMetadata === "function"
        ? panelCalculator.optimizerStatMetadata({
            minimums: settings.minimums,
            candidateSetIds: collectPossibleTwoPieceSetIds(store, settings),
        })
        : null
    // All cutoffs (including minimums, priority tiers, seed and leaf checks)
    // need a supported bound. A probe can disprove safety, never establish it.
    const pruningEnabled = wantsBounds && optimizerStatMetadata?.safeForSuperBound === true
    const relevantStatIds = settings.enableObjectiveRelevantDominance && optimizerStatMetadata?.strictMonotonic
        ? new Set([
            ...(optimizerStatMetadata.relevantStatIds ?? []),
            ...priorityDiscStatIds,
        ])
        : null

    const reservationMetrics = {
        excludedByReservation: 0,
        excludedByReservationBySlot: Object.fromEntries(SLOT_NUMBERS.map(slot => [slot, 0])),
        excludedByExclusion: 0,
        excludedByExclusionBySlot: Object.fromEntries(SLOT_NUMBERS.map(slot => [slot, 0])),
    }
    let candidatesBySlot = groupCandidatesBySlot(store, settings, relevantStatIds, reservationMetrics)
    const emptySlots = SLOT_NUMBERS.filter(slot => !candidatesBySlot[String(slot)]?.length)
    reportPrepare("candidates", "正在筛选候选驱动盘", settings, {
        ...reservationMetrics,
        emptySlots,
        candidateCountsBySlot: candidateCountsBySlot(candidatesBySlot),
        estimatedCombinationCount: 0,
        evaluated: 0,
        processedCombinationCount: 0,
    })
    if (emptySlots.length) {
        const reservationEmptySlots = emptySlots.filter(slot => Number(reservationMetrics.excludedByReservationBySlot[slot] ?? 0) > 0)
        const exclusionEmptySlots = emptySlots.filter(slot => Number(reservationMetrics.excludedByExclusionBySlot[slot] ?? 0) > 0)
        const restrictionEmptySlots = [...new Set([...reservationEmptySlots, ...exclusionEmptySlots])].sort((a, b) => a - b)
        const reason = reservationEmptySlots.length && exclusionEmptySlots.length
            ? `${restrictionEmptySlots.join("、")} 号位符合当前约束的驱动盘均因其他角色专属或当前角色主动排除而不可用。`
            : reservationEmptySlots.length
                ? `${reservationEmptySlots.join("、")} 号位符合当前约束的驱动盘均已专属其他角色。`
                : exclusionEmptySlots.length
                    ? `${exclusionEmptySlots.join("、")} 号位符合当前约束的驱动盘均已被当前角色排除。`
            : hasTwoPieceLimit(settings) ? null : FREE_TWO_PIECE_INSUFFICIENT_REASON
        return {
            isEmpty: true,
            result: createEmptySlotResult(settings, candidatesBySlot, emptySlots, reason, reservationMetrics),
            settings,
        }
    }

    const candidateData = prepareCandidateData(candidatesBySlot)
    reportPrepare("candidate-vectors", "正在整理候选词条向量", settings, {
        candidateCountsBySlot: candidateCountsBySlot(candidatesBySlot),
        estimatedCombinationCount: 0,
        evaluated: 0,
        processedCombinationCount: 0,
    })
    // Declared dependencies are useful for approximate ranking even when they
    // are not monotonic enough for exact dominance pruning.
    const useHeuristicRelevance = normalizeAlgorithm(settings.algorithm) === "heuristic-potential"
    const potentialWeights = inferPotentialWeights(
        panelCalculator,
        optimizerStatMetadata?.relevantStatIds ?? null,
        useHeuristicRelevance,
    )
    if (hasPriorityObjectives) {
        const scaleBase = Math.max(1, ...Object.values(potentialWeights).map(v => Math.abs(Number(v) || 0)))
        resolvedPriorities.forEach((rule, index) => {
            if (!rule.stat) return
            const tierFactor = Math.pow(4, Math.max(0, 3 - index))
            for (const [discStat, baseBoost] of PRIORITY_POTENTIAL_BOOST_MAP[rule.stat] ?? [[rule.stat, 20]]) {
                potentialWeights[discStat] = Number(potentialWeights[discStat] ?? 0) + scaleBase * baseBoost * tierFactor
            }
        })
    }
    sortCandidatesByPotential(candidatesBySlot, candidateData.vectorById, potentialWeights)
    candidatesBySlot = filterCandidatesByPotential(candidatesBySlot, candidateData.vectorById, potentialWeights, settings)
    reportPrepare("potential", "正在排序候选评分潜力", settings, {
        candidateCountsBySlot: candidateCountsBySlot(candidatesBySlot),
        estimatedCombinationCount: 0,
        evaluated: 0,
        processedCombinationCount: 0,
    })
    const planBuildStartedAt = nowMs()
    const enumerationPlans = buildEnumerationPlans(candidatesBySlot, settings)
    const planBuildMs = elapsedMsSince(planBuildStartedAt)
    const freePlanMetrics = freeTwoPiecePlanMetrics(enumerationPlans, settings)
    const estimatedCombinationCount = enumerationPlans.reduce(
        (total, plan) => total + Number(plan.combinationCount ?? 0),
        0,
    )
    reportPrepare("enumeration-plans", "正在构建枚举计划", settings, {
        candidateCountsBySlot: candidateCountsBySlot(candidatesBySlot),
        estimatedCombinationCount,
        enumerationPlanCount: enumerationPlans.length,
        evaluated: 0,
        processedCombinationCount: 0,
        planBuildMs,
        ...freePlanMetrics,
        complexity: complexityForEstimate(estimatedCombinationCount),
    })
    if (!enumerationPlans.length && !hasTwoPieceLimit(settings)) {
        const result = createEmptySlotResult(
            settings,
            candidatesBySlot,
            [],
            FREE_TWO_PIECE_INSUFFICIENT_REASON,
            reservationMetrics,
        )
        Object.assign(result.metrics, freePlanMetrics, { planBuildMs })
        return {
            isEmpty: true,
            result,
            settings,
        }
    }
    const optimisticTwoPieceEntries = pruningEnabled ? optimisticTwoPieceStatEntries(catalog) : null
    const optimisticTwoPieceEntriesByActiveCount = pruningEnabled ? optimisticTwoPieceStatEntriesByActiveCount(catalog) : null
    const forceIndexedSearch = String(settings.useIndexedScoreOnly ?? "").trim().toLowerCase() === "force"
    const explicitIndexedSearch = booleanSetting(settings.useIndexedScoreOnly, null)
    const canCompileDenseScore = pruningEnabled
        && typeof panelCalculator.compileDensePanelScoreTarget === "function"
    const canPrepareIndexedSearch = pruningEnabled
        && (
            canCompileDenseScore
            || forceIndexedSearch
            || explicitIndexedSearch === true
        )
    const indexedRelevantStats = [...new Set([
        ...(optimizerStatMetadata?.relevantStatIds ?? []),
        ...priorityDiscStatIds,
    ])]
    const indexedCandidateData = canPrepareIndexedSearch
        ? prepareIndexedCandidateData(
            candidatesBySlot,
            candidateData,
            settings,
            optimisticTwoPieceEntries,
            optimisticTwoPieceEntriesByActiveCount,
            indexedRelevantStats,
        )
        : {}
    reportPrepare("indexed-data", "正在准备评分索引", settings, {
        candidateCountsBySlot: candidateCountsBySlot(candidatesBySlot),
        estimatedCombinationCount,
        enumerationPlanCount: enumerationPlans.length,
        evaluated: 0,
        processedCombinationCount: 0,
        planBuildMs,
        complexity: complexityForEstimate(estimatedCombinationCount),
    })
    const densePanelScoreTarget = canCompileDenseScore
        ? panelCalculator.compileDensePanelScoreTarget({
            statIds: indexedCandidateData.statIds ?? [],
            setIds: indexedCandidateData.setIds ?? [],
            setIndexById: indexedCandidateData.setIndexById,
            candidateStatIndexes: indexedCandidateData.candidateStatIndexes ?? [],
        })
        : null
    const denseProbe = canCompileDenseScore
        ? probeCompiledDenseScoreKernel(panelCalculator, indexedCandidateData, densePanelScoreTarget, candidatesBySlot)
        : {
            enabled: false,
            scoreKernel: "map",
            scoreKernelProbeMs: 0,
            scoreKernelMapProbeMs: 0,
            scoreKernelDenseProbeMs: 0,
            scoreKernelProbeCount: 0,
            avgScoreKernelMs: 0,
            scoreKernelFallbackReason: !wantsBounds ? "pruning-disabled"
                : !pruningEnabled ? "unproven-bound" : "unsupported",
        }
    reportPrepare("score-kernel", "正在探测评分内核", settings, {
        candidateCountsBySlot: candidateCountsBySlot(candidatesBySlot),
        estimatedCombinationCount,
        enumerationPlanCount: enumerationPlans.length,
        evaluated: 0,
        processedCombinationCount: 0,
        planBuildMs,
        scoreKernel: denseProbe.enabled ? "compiled-dense" : "map",
        scoreKernelProbeMs: denseProbe.scoreKernelProbeMs,
        scoreKernelMapProbeMs: denseProbe.scoreKernelMapProbeMs,
        scoreKernelDenseProbeMs: denseProbe.scoreKernelDenseProbeMs,
        scoreKernelProbeCount: denseProbe.scoreKernelProbeCount,
        scoreKernelFallbackReason: denseProbe.scoreKernelFallbackReason,
        avgScoreKernelMs: Number(denseProbe.avgScoreKernelMs ?? 0),
        complexity: complexityForEstimate(estimatedCombinationCount),
    })
    const useCompiledDenseScore = Boolean(denseProbe.enabled)
    const canUseIndexedScore = canPrepareIndexedSearch
        && typeof panelCalculator.scoreOnlyFromIndexedSummary === "function"
    const useIndexedSearch = canUseIndexedScore
        ? shouldUseIndexedScoreOnly(panelCalculator, indexedCandidateData, settings)
        : false
    const useDenseSearchState = useCompiledDenseScore || useIndexedSearch
    const panelStatIndexById = new Map(
        (densePanelScoreTarget?.panelStatIds ?? []).map((stat, index) => [stat, index]),
    )
    const minimumPanelChecks = Object.entries(settings.minimums ?? {})
        .map(([stat, value]) => ({
            stat,
            index: panelStatIndexById.get(stat),
            minimum: normalizedMinimumValue(stat, value, settings.minimumPercentUnit),
        }))
        .filter(item => item.minimum !== null)
    const priorityPanelChecks = resolvedPriorities.map(rule => ({
        ...rule,
        index: rule.stat ? panelStatIndexById.get(rule.stat) : undefined,
    }))
    const priorityVectorLength = rankingVectorLength(resolvedPriorities)
    const selectedStatValuesStack = useDenseSearchState
        ? Array.from({ length: SLOT_NUMBERS.length + 2 }, () => new Float64Array(indexedCandidateData.statIds.length))
        : null
    const twoPiecePotentialBySetId = new Map()
    for (const set of catalog.driveDiscSets ?? []) {
        const entries = optimisticEffectStatEntries(set?.twoPiece)
        if (!entries?.length) continue
        let bonus = 0
        for (const { stat, value } of entries) {
            bonus += Number(value) * Number(potentialWeights[stat] ?? 0)
        }
        if (bonus > 0) twoPiecePotentialBySetId.set(set.id, bonus)
    }
    const state = {
        isEmpty: false,
        twoPiecePotentialBySetId,
        startedAtMs: Date.now(),
        settings,
        hasPriorityObjectives,
        resolvedPriorities,
        priorityPanelChecks,
        rankingVectorLength: priorityVectorLength,
        panelStatIndexById,
        candidatesBySlot,
        enumerationPlans,
        ...candidateData,
        ...indexedCandidateData,
        useIndexedSearch,
        useCompiledDenseScore,
        useDenseSearchState,
        densePanelScoreTarget: useCompiledDenseScore ? densePanelScoreTarget : null,
        pruningEnabled,
        minimumPanelChecks,
        optimizerStatMetadata,
        relevantStatIds,
        relevantStatIndexes: relevantStatIds
            ? [...relevantStatIds].map(stat => indexedCandidateData.statIndexById?.get(stat)).filter(index => index !== undefined)
            : null,
        potentialWeights,
        results: [],
        seedScores: [],
        seedCutoffScore: Number.NEGATIVE_INFINITY,
        seedRankingVectors: [],
        seedCutoffRankingValues: null,
        globalCutoffScore: finiteScoreOrNegativeInfinity(input._globalCutoffScore),
        globalCutoffRankingValues: normalizeRankingVector(input._globalCutoffRankingValues, priorityVectorLength),
        deferFullResultHydration: Boolean(input._optimizerTask),
        selected: [],
        selectedStatValuesStack,
        selectedStatValues: selectedStatValuesStack ? selectedStatValuesStack[0] : null,
        selectedSetCountValues: useDenseSearchState ? new Int16Array(indexedCandidateData.setIds.length) : null,
        combatBuffs,
        optimisticTwoPieceStatEntriesByActiveCount: optimisticTwoPieceEntriesByActiveCount,
        scoreInputBase,
        panelCalculator,
        specializedScoreKernelCache: new Map(),
        metrics: {
            ...algorithmMetricFields(settings.algorithm),
            ...reservationMetrics,
            emptySlots: [],
            candidateCountsBySlot: candidateCountsBySlot(candidatesBySlot),
            estimatedCombinationCount,
            enumerationPlanCount: enumerationPlans.length,
            ...freePlanMetrics,
            groupPlanCount: 0,
            evaluated: 0,
            scoredCombinationCount: 0,
            processedCombinationCount: 0,
            planBuildMs,
            boundCheckMs: 0,
            scoreOnlyMs: 0,
            fullResultMs: 0,
            warmupMs: 0,
            seededTopKCount: 0,
            seededTopKAttempts: 0,
            seedBudgetUsed: 0,
            seedPlanCount: 0,
            seedBeamWidth: 0,
            skippedDiscBoundChecks: 0,
            skippedDiscBoundChecksByPolicy: 0,
            groupBoundChecks: 0,
            chunkBoundChecks: 0,
            discBoundChecks: 0,
            suffixTopKBoundChecks: 0,
            boundOracleChecks: 0,
            safeBoundFallbacks: 0,
            avgBoundCheckMs: 0,
            boundChecksPerSecond: 0,
            indexedScoreEnabled: useIndexedSearch,
            scoreKernel: useCompiledDenseScore ? "compiled-dense" : "map",
            scoreKernelProbeMs: denseProbe.scoreKernelProbeMs,
            scoreKernelMapProbeMs: denseProbe.scoreKernelMapProbeMs,
            scoreKernelDenseProbeMs: denseProbe.scoreKernelDenseProbeMs,
            scoreKernelProbeCount: denseProbe.scoreKernelProbeCount,
            scoreKernelFallbackReason: denseProbe.scoreKernelFallbackReason,
            ...(optimizerStatMetadata?.requiresReleaseIntervalBound
                ? {
                    releaseIntervalBoundEnabled: false,
                    releaseBoundFallbackReason: useCompiledDenseScore
                        ? null
                        : (denseProbe.scoreKernelFallbackReason ?? "dense-kernel-unavailable"),
                }
                : {}),
            relevantStatCount: relevantStatIds?.size ?? 0,
            dominanceMode: relevantStatIds ? "objective-relevant" : "all-stats",
            avgScoreKernelMs: Number(denseProbe.avgScoreKernelMs ?? 0),
            denseScoreCalls: 0,
            denseScoreMs: 0,
            denseScoreMsSamples: 0,
            specializedScoreCalls: 0,
            specializedScorePlanCount: 0,
            specializedScoreKernelCount: 0,
            specializedScoreKernelCacheHits: 0,
            specializedScoreFallbacks: 0,
            specializedScoreFallbackReason: null,
            objectiveScalarCalls: 0,
            objectiveScalarPlanCount: 0,
            objectiveScalarFallbacks: 0,
            objectiveScalarFallbackReason: null,
            boundCheckMsSamples: 0,
            suffixFrontierBuildMs: 0,
            suffixFrontierRawCount: 0,
            suffixFrontierCompressedCount: 0,
            suffixFrontierScoreCalls: 0,
            freeSpecializedScorePlanCount: 0,
            scratchBufferReuses: 0,
            vectorScoreCalls: 0,
            vectorScoreFallbacks: 0,
            vectorScoreMs: 0,
            rejectedByMinimums: 0,
            prunedBySetFeasibility: 0,
            prunedByUpperBound: 0,
            upperBoundChecks: 0,
            prunedBySuperBound: 0,
            prunedByChunkBound: 0,
            prunedBySuffixTopKBound: 0,
            prunedByGlobalCutoff: 0,
            superBoundChecks: 0,
            parallelTaskCount: 0,
            browserWorkerCount: 0,
            parallelFallbackReason: null,
            completedTaskCount: 0,
            taskStealCount: 0,
            workerIdleMs: 0,
            workerIdleRatio: 0,
            slowestWorkerMs: 0,
            workerStartupMs: 0,
            taskDispatchMs: 0,
            globalCutoffUpdates: 0,
            appliedPreferredSlots: appliedPreferredSlots(settings),
            complexity: complexityForEstimate(estimatedCombinationCount),
        },
    }
    if (usesSuperBoundAlgorithm(settings.algorithm)) {
        const superPlanBuildStartedAt = nowMs()
        state.superBoundPlans = buildSuperBoundPlans(state)
            .map((plan, index) => ({ ...plan, parallelPlanIndex: index }))
        const shard = input._optimizerShard
        if (shard && Number(shard.total) > 1) {
            const shardIndex = Number(shard.index ?? 0)
            const shardTotal = Number(shard.total)
            state.superBoundPlans = state.superBoundPlans.filter((_, index) => index % shardTotal === shardIndex)
            state.metrics.workerShardIndex = shardIndex
            state.metrics.workerShardTotal = shardTotal
            state.metrics.estimatedCombinationCount = state.superBoundPlans.reduce(
                (total, plan) => total + Number(plan.combinationCount ?? 0),
                0,
            )
            state.metrics.enumerationPlanCount = state.superBoundPlans.length
        }
        const task = input._optimizerTask
        if (task && Number.isInteger(Number(task.superPlanIndex))) {
            const planIndex = Number(task.superPlanIndex)
            const plan = state.superBoundPlans.find(item => Number(item.parallelPlanIndex) === planIndex)
            const restrictedPlan = plan ? restrictSuperPlanForTask(plan, task, state) : null
            state.superBoundPlans = restrictedPlan ? [restrictedPlan] : []
            state.metrics.parallelTaskId = Number(task.taskId ?? -1)
            state.metrics.parallelTaskSuperPlanIndex = planIndex
            state.metrics.estimatedCombinationCount = Number(task.estimatedLeafCount ?? restrictedPlan?.combinationCount ?? 0)
            state.metrics.enumerationPlanCount = state.superBoundPlans.length
        }
        addMetricTime(state.metrics, "planBuildMs", superPlanBuildStartedAt)
        state.metrics.groupPlanCount = state.superBoundPlans.reduce(
            (total, plan) => total + Number(plan.groupCombinationCount ?? 0),
            0,
        )
        reportPrepare("super-bound-plans", "正在构建超级上界剪枝计划", settings, {
            ...state.metrics,
        })
    }
    return state
}

function createTaskOptimizerStateFromBase(baseState, task = {}, input = {}) {
    const startedAt = nowMs()
    const planIndex = Number(task.superPlanIndex)
    const sourcePlan = baseState.superBoundPlans?.find(item => Number(item.parallelPlanIndex) === planIndex)
    const restrictedPlan = sourcePlan ? restrictSuperPlanForTask(sourcePlan, task, baseState) : null
    const useIndexedSearch = Boolean(baseState.useIndexedSearch)
    const useCompiledDenseScore = Boolean(baseState.useCompiledDenseScore)
    const useDenseSearchState = Boolean(baseState.useDenseSearchState)
    const estimatedCombinationCount = Number(task.estimatedLeafCount ?? restrictedPlan?.combinationCount ?? 0)
    const metrics = {
        ...algorithmMetricFields("exact-super-bound"),
        excludedByReservation: Number(baseState.metrics?.excludedByReservation ?? 0),
        excludedByReservationBySlot: baseState.metrics?.excludedByReservationBySlot ?? {},
        excludedByExclusion: Number(baseState.metrics?.excludedByExclusion ?? 0),
        excludedByExclusionBySlot: baseState.metrics?.excludedByExclusionBySlot ?? {},
        emptySlots: [],
        candidateCountsBySlot: baseState.metrics?.candidateCountsBySlot ?? candidateCountsBySlot(baseState.candidatesBySlot),
        estimatedCombinationCount,
        enumerationPlanCount: restrictedPlan ? 1 : 0,
        groupPlanCount: restrictedPlan ? Number(restrictedPlan.groupCombinationCount ?? 0) : 0,
        evaluated: 0,
        scoredCombinationCount: 0,
        processedCombinationCount: 0,
        planBuildMs: 0,
        taskStateBuildMs: 0,
        workerStateReused: true,
        boundCheckMs: 0,
        scoreOnlyMs: 0,
        fullResultMs: 0,
        warmupMs: 0,
        seededTopKCount: 0,
        seededTopKAttempts: 0,
        seedBudgetUsed: 0,
        seedPlanCount: 0,
        seedBeamWidth: 0,
        skippedDiscBoundChecks: 0,
        skippedDiscBoundChecksByPolicy: 0,
        groupBoundChecks: 0,
        chunkBoundChecks: 0,
        discBoundChecks: 0,
        suffixTopKBoundChecks: 0,
        boundOracleChecks: 0,
        safeBoundFallbacks: 0,
        avgBoundCheckMs: 0,
        boundChecksPerSecond: 0,
        indexedScoreEnabled: useIndexedSearch,
        scoreKernel: useCompiledDenseScore ? "compiled-dense" : "map",
        scoreKernelProbeMs: 0,
        scoreKernelMapProbeMs: 0,
        scoreKernelDenseProbeMs: 0,
        scoreKernelProbeCount: 0,
        scoreKernelFallbackReason: baseState.metrics?.scoreKernelFallbackReason ?? null,
        avgScoreKernelMs: 0,
        denseScoreCalls: 0,
        denseScoreMs: 0,
        denseScoreMsSamples: 0,
        specializedScoreCalls: 0,
        specializedScorePlanCount: Number(baseState.metrics?.specializedScorePlanCount ?? 0),
        specializedScoreKernelCount: 0,
        specializedScoreKernelCacheHits: 0,
        specializedScoreFallbacks: 0,
        specializedScoreFallbackReason: baseState.metrics?.specializedScoreFallbackReason ?? null,
        objectiveScalarCalls: 0,
        objectiveScalarPlanCount: 0,
        objectiveScalarFallbacks: 0,
        objectiveScalarFallbackReason: baseState.metrics?.objectiveScalarFallbackReason ?? null,
        boundCheckMsSamples: 0,
        suffixFrontierBuildMs: 0,
        suffixFrontierRawCount: 0,
        suffixFrontierCompressedCount: 0,
        suffixFrontierScoreCalls: 0,
        freeSpecializedScorePlanCount: 0,
        scratchBufferReuses: 0,
        vectorScoreCalls: 0,
        vectorScoreFallbacks: 0,
        vectorScoreMs: 0,
        rejectedByMinimums: 0,
        prunedBySetFeasibility: 0,
        prunedByUpperBound: 0,
        upperBoundChecks: 0,
        prunedBySuperBound: 0,
        prunedByChunkBound: 0,
        prunedBySuffixTopKBound: 0,
        prunedByGlobalCutoff: 0,
        superBoundChecks: 0,
        parallelTaskCount: 0,
        browserWorkerCount: 0,
        parallelFallbackReason: null,
        completedTaskCount: 0,
        taskStealCount: 0,
        workerIdleMs: 0,
        workerIdleRatio: 0,
        slowestWorkerMs: 0,
        workerStartupMs: 0,
        taskDispatchMs: 0,
        globalCutoffUpdates: 0,
        appliedPreferredSlots: baseState.metrics?.appliedPreferredSlots ?? appliedPreferredSlots(baseState.settings),
        complexity: complexityForEstimate(estimatedCombinationCount),
        parallelTaskId: Number(task.taskId ?? -1),
        parallelTaskSuperPlanIndex: planIndex,
    }
    const selectedStatValuesStack = useDenseSearchState
        ? Array.from({ length: SLOT_NUMBERS.length + 2 }, () => new Float64Array(baseState.statIds?.length ?? 0))
        : null
    const state = {
        ...baseState,
        startedAtMs: Date.now(),
        results: [],
        seedScores: [],
        seedCutoffScore: Number.NEGATIVE_INFINITY,
        seedRankingVectors: [],
        seedCutoffRankingValues: null,
        globalCutoffScore: finiteScoreOrNegativeInfinity(input._globalCutoffScore),
        globalCutoffRankingValues: normalizeRankingVector(input._globalCutoffRankingValues, baseState.rankingVectorLength ?? 0),
        deferFullResultHydration: true,
        selected: [],
        selectedStatValuesStack,
        selectedStatValues: selectedStatValuesStack ? selectedStatValuesStack[0] : null,
        selectedSetCountValues: useDenseSearchState ? new Int16Array(baseState.setIds?.length ?? 0) : null,
        superBoundPlans: restrictedPlan ? [restrictedPlan] : [],
        metrics,
    }
    metrics.taskStateBuildMs = elapsedMsSince(startedAt)
    return state
}

function updateEvaluationRate(state) {
    const metrics = state.result?.metrics ?? state.metrics
    if (!metrics) {
        return 0
    }
    const elapsedMs = Math.max(1, Date.now() - Number(state.startedAtMs ?? Date.now()))
    const processed = processedCombinationCount(metrics)
    const scored = Number(metrics.evaluated ?? 0)
    const boundChecks = Number(metrics.superBoundChecks ?? 0)
    const rate = processed / (elapsedMs / 1000)
    const scoredRate = scored / (elapsedMs / 1000)
    metrics.scoredCombinationCount = scored
    metrics.processedCombinationCount = processed
    metrics.evaluationsPerSecond = Number.isFinite(rate) ? rate : 0
    metrics.scoredCombinationsPerSecond = Number.isFinite(scoredRate) ? scoredRate : 0
    metrics.boundChecksPerSecond = boundChecks / (elapsedMs / 1000)
    metrics.avgBoundCheckMs = boundChecks > 0
        ? Number(metrics.boundCheckMs ?? 0) / boundChecks
        : 0
    metrics.avgScoreKernelMs = Number(metrics.denseScoreCalls ?? 0) > 0
        ? Number(metrics.denseScoreMs ?? 0) / Number(metrics.denseScoreCalls ?? 1)
        : Number(metrics.avgScoreKernelMs ?? 0)
    return metrics.evaluationsPerSecond
}

function updateCutoffMetrics(state) {
    const metrics = state.result?.metrics ?? state.metrics
    if (!metrics || state.isEmpty || state.hasPriorityObjectives) {
        return
    }
    const localCutoff = Math.max(
        resultCutoffScore(state),
        finiteScoreOrNegativeInfinity(state.seedCutoffScore),
    )
    const globalCutoff = finiteScoreOrNegativeInfinity(state.globalCutoffScore)
    const pruningCutoff = Math.max(localCutoff, globalCutoff)
    if (Number.isFinite(localCutoff)) {
        metrics.localCutoffScore = localCutoff
    }
    if (Number.isFinite(globalCutoff)) {
        metrics.globalCutoffScore = globalCutoff
    }
    if (Number.isFinite(pruningCutoff)) {
        metrics.pruningCutoffScore = pruningCutoff
    }
}

function progressFromState(state, status = "running") {
    updateEvaluationRate(state)
    updateCutoffMetrics(state)
    const metrics = { ...(state.result?.metrics ?? state.metrics) }
    if (!state.deferFullResultHydration && metrics._seededPlanKeys !== undefined) {
        delete metrics._seededPlanKeys
    }
    return {
        status,
        settings: state.settings,
        metrics,
        evaluated: processedCombinationCount(metrics),
        estimatedCombinationCount: Number(metrics?.estimatedCombinationCount ?? 0),
        percent: percentForMetrics(metrics, status),
        // Provisional top results let the browser show "read-only" candidates
        // while the search is still running; full results still replace them.
        currentResults: (state.results ?? [])
            .filter(isValidProvisionalResultRow)
            .slice(0, RESULT_LIMIT)
            .map((result, index) => ({
                rank: index + 1,
                score: result?.score,
                ...(Array.isArray(result?.rankingValues) ? { rankingValues: [...result.rankingValues] } : {}),
                ...(result?.objectiveValues ? { objectiveValues: { ...result.objectiveValues } } : {}),
                fourPieceSetId: result?.fourPieceSetId,
                driveDiscs: result?.driveDiscs ?? [],
            })),
    }
}

function previewFromOptimizerState(state) {
    const result = state.isEmpty ? state.result : null
    const metrics = result?.metrics ?? state.metrics
    return {
        settings: state.settings,
        metrics,
        error: result?.error ?? {
            isError: false,
            reason: null,
        },
    }
}

export function shouldPruneLeafPriority(
    priorityPanelChecks,
    fastRanking,
    cutoffVec,
    useUpperBoundLeaf,
    readLeafUpper,
    isStrictIntegerStat,
    statValues,
    rawFastDamage,
) {
    if (!Array.isArray(cutoffVec) || !Array.isArray(fastRanking) || cutoffVec.length !== fastRanking.length) {
        return false
    }
    const hasRawFastDamage = arguments.length >= 8
    let slotOffset = 0
    for (let tier = 0; tier < priorityPanelChecks.length; tier += 1) {
        const rule = priorityPanelChecks[tier]
        if (rule?.type === "reach") {
            const aMet = finiteScalarOrFallback(fastRanking[slotOffset], Number.NaN)
            const aVal = finiteScalarOrFallback(fastRanking[slotOffset + 1], Number.NaN)
            const bMet = finiteScalarOrFallback(cutoffVec[slotOffset], Number.NaN)
            const bVal = finiteScalarOrFallback(cutoffVec[slotOffset + 1], Number.NaN)
            slotOffset += 2
            const discreteInteger = typeof isStrictIntegerStat === "function"
                && isStrictIntegerStat(rule.stat) === true
                && typeof readLeafUpper === "function"
            const upperVal = typeof readLeafUpper === "function"
                ? finiteScalarOrFallback(readLeafUpper(rule.stat, statValues), Number.NaN)
                : aVal
            if (!Number.isFinite(upperVal)
                || !Number.isFinite(aMet)
                || !Number.isFinite(aVal)
                || !Number.isFinite(bMet)
                || !Number.isFinite(bVal)) {
                return false
            }
            const roundedPanelFallback = typeof readLeafUpper !== "function"
                && CONSERVATIVE_INTEGER_MINIMUM_STATS.has(rule?.stat)
            const statErr = discreteInteger
                ? 0
                : roundedPanelFallback
                    ? Math.max(1, Math.max(Math.abs(aVal), Math.abs(bVal)) * 1e-12)
                    : Math.max(1e-12, Math.max(Math.abs(aVal), Math.abs(bVal)) * 1e-12)
            const optimisticReach = upperVal + statErr
            if (!Number.isFinite(optimisticReach)) {
                return false
            }
            const upperMet = (aMet === 1 || meetsReachTarget(optimisticReach, rule.targetValue)) ? 1 : 0
            if (upperMet < bMet) {
                return true
            }
            if (upperMet > bMet) {
                return false
            }
            if (upperMet === 1 && bMet === 1) {
                continue
            }
            const cmp = compareUpperBoundScalar(upperVal, bVal, statErr)
            if (cmp === "prune") {
                return true
            }
            if (cmp === "explore") {
                return false
            }
            continue
        }
        const rawA = fastRanking[slotOffset]
        const rawB = cutoffVec[slotOffset]
        slotOffset += 1
        if (rule?.type === "output") {
            const effectiveRawA = hasRawFastDamage ? rawFastDamage : rawA
            const a = finiteScalarOrFallback(effectiveRawA, Number.NaN)
            const b = finiteScalarOrFallback(rawB, Number.NaN)
            if (!useUpperBoundLeaf || !Number.isFinite(a) || !Number.isFinite(b)) {
                return false
            }
            const dmgErr = Math.max(1e-4, scoreTieEpsilon(a, b) * 1000)
            const cmp = compareUpperBoundScalar(a, b, dmgErr)
            if (cmp === "prune") {
                return true
            }
            if (cmp === "explore") {
                return false
            }
            continue
        }
        const a = finiteScalarOrFallback(rawA, Number.NaN)
        const b = finiteScalarOrFallback(rawB, Number.NaN)
        const discreteInteger = typeof isStrictIntegerStat === "function"
            && isStrictIntegerStat(rule?.stat) === true
            && typeof readLeafUpper === "function"
        const upperVal = typeof readLeafUpper === "function"
            ? finiteScalarOrFallback(readLeafUpper(rule.stat, statValues), Number.NaN)
            : a
        const roundedPanelFallback = typeof readLeafUpper !== "function"
            && CONSERVATIVE_INTEGER_MINIMUM_STATS.has(rule?.stat)
        const statErr = discreteInteger
            ? 0
            : roundedPanelFallback
                ? Math.max(1, Math.max(Math.abs(a), Math.abs(b)) * 1e-12)
                : Math.max(1e-12, Math.max(Math.abs(a), Math.abs(b)) * 1e-12)
        const cmp = compareUpperBoundScalar(upperVal, b, statErr)
        if (cmp === "prune") {
            return true
        }
        if (cmp === "explore") {
            return false
        }
    }
    return false
}

export function shouldPruneLeafDamage(fastScore, cutoff) {
    const score = finiteScalarOrFallback(fastScore, Number.NaN)
    const threshold = finiteScalarOrFallback(cutoff, Number.NaN)
    if (!Number.isFinite(score) || !Number.isFinite(threshold)) {
        return false
    }
    const margin = Math.max(1e-4, scoreTieEpsilon(score, threshold) * 1000)
    return score + margin < threshold
}

function evaluateSelected(catalog, input, state, superPlan = null) {
    if (state.pruningEnabled
        && usesSuperBoundAlgorithm(state.settings.algorithm)
        && state.useCompiledDenseScore
        && state.selectedStatValues
        && superPlan?.completeSetCountsArray) {
        let leafStatValues = state.selectedStatValues
        if (!state.optimizerStatMetadata?.strictMonotonic && state.selected?.length === SLOT_NUMBERS.length) {
            if (!state.canonicalLeafStatValues || state.canonicalLeafStatValues.length !== state.selectedStatValues.length) {
                state.canonicalLeafStatValues = new Float64Array(state.selectedStatValues.length)
                state.canonicalSlotDiscs = new Array(SLOT_NUMBERS.length)
            }
            const slotDiscs = state.canonicalSlotDiscs
            for (let i = 0; i < state.selected.length; i += 1) {
                const disc = state.selected[i]
                slotDiscs[Number(disc.partition) - 1] = disc
            }
            leafStatValues = state.canonicalLeafStatValues
            leafStatValues.fill(0)
            for (let slotIndex = 0; slotIndex < SLOT_NUMBERS.length; slotIndex += 1) {
                const disc = slotDiscs[slotIndex]
                if (disc) {
                    addIndexedVectorToTotals(leafStatValues, state.indexedVectorById?.get(disc.id), 1)
                }
            }
        }
        const useUpperBoundLeaf = state.optimizerStatMetadata?.safeForSuperBound !== false
        const specKernel = superPlan.specializedScoreKernel
        const fastScalarUpperFn = typeof specKernel?.scoreUpperBoundScalar === "function"
            ? specKernel.scoreUpperBoundScalar
            : null
        if (!state.hasPriorityObjectives
            && state.minimumPanelChecks?.length > 0
            && typeof specKernel?.outOfCombatPanelValue === "function"
            && typeof fastScalarUpperFn === "function") {
            const readOut = specKernel.outOfCombatPanelValue
            const readOutUpper = typeof specKernel.outOfCombatPanelUpperBoundValue === "function"
                ? specKernel.outOfCombatPanelUpperBoundValue
                : readOut
            const isStrictInt = specKernel.isStrictIntegerOutOfCombatStat
            let allPassed = true
            let conservativeFailed = false
            for (let idx = 0; idx < state.minimumPanelChecks.length; idx += 1) {
                const { stat, minimum } = state.minimumPanelChecks[idx]
                const val = Number(readOut(stat, leafStatValues))
                if (!meetsPanelMinimum(val, minimum)) {
                    allPassed = false
                    const useIntUpper = typeof isStrictInt === "function"
                        && isStrictInt(stat) === true
                        && typeof specKernel.outOfCombatPanelUpperBoundValue === "function"
                    const upperVal = finiteScalarOrFallback(readOutUpper(stat, leafStatValues), Number.POSITIVE_INFINITY)
                    if (!meetsConservativeMinimum(upperVal, minimum, useIntUpper, stat)) {
                        conservativeFailed = true
                        break
                    }
                }
            }
            if (!allPassed) {
                if (conservativeFailed) {
                    state.metrics.evaluated += 1
                    state.metrics.rejectedByMinimums += 1
                    return
                }
                // Borderline loadout: fall through to exact slot-order scoring.
            } else if (useUpperBoundLeaf) {
                const cutoff = pruningCutoffScore(state)
                if (Number.isFinite(cutoff)) {
                    const scoreCallCount = Number(state.metrics.denseScoreCalls ?? 0) + 1
                    state.metrics.denseScoreCalls = scoreCallCount
                    state.metrics.specializedScoreCalls += 1
                    const sample = hotMetricSample(state.metrics, "denseScoreMs", scoreCallCount)
                    let fastSummary
                    try {
                        fastSummary = fastScalarUpperFn(leafStatValues, null, null, null)
                    } finally {
                        finishHotMetricSample(state.metrics, "denseScoreMs", sample)
                    }
                    if (shouldPruneLeafDamage(fastSummary?.finalDamage, cutoff)) {
                        state.metrics.evaluated += 1
                        return
                    }
                }
            }
        } else if (state.hasPriorityObjectives
            && typeof specKernel?.outOfCombatPanelValue === "function"
            && typeof fastScalarUpperFn === "function") {
            const readOut = specKernel.outOfCombatPanelValue
            const readOutUpper = typeof specKernel.outOfCombatPanelUpperBoundValue === "function"
                ? specKernel.outOfCombatPanelUpperBoundValue
                : readOut
            const isStrictInt = specKernel.isStrictIntegerOutOfCombatStat
            let allPassed = true
            let conservativeFailed = false
            for (let idx = 0; idx < (state.minimumPanelChecks?.length ?? 0); idx += 1) {
                const { stat, minimum } = state.minimumPanelChecks[idx]
                const val = Number(readOut(stat, leafStatValues))
                if (!meetsPanelMinimum(val, minimum)) {
                    allPassed = false
                    const useIntUpper = typeof isStrictInt === "function"
                        && isStrictInt(stat) === true
                        && typeof specKernel.outOfCombatPanelUpperBoundValue === "function"
                    const upperVal = finiteScalarOrFallback(readOutUpper(stat, leafStatValues), Number.POSITIVE_INFINITY)
                    if (!meetsConservativeMinimum(upperVal, minimum, useIntUpper, stat)) {
                        conservativeFailed = true
                        break
                    }
                }
            }
            if (!allPassed) {
                if (conservativeFailed) {
                    state.metrics.evaluated += 1
                    state.metrics.rejectedByMinimums += 1
                    return
                }
                // Borderline loadout: fall through to exact slot-order scoring.
            } else {
                const cutoffVec = effectivePriorityCutoffVector(state)
                if (cutoffVec) {
                    const needsOutput = state.priorityPanelChecks.some(rule => rule?.type === "output")
                    let fastDamage = Number.NaN
                    if (needsOutput && useUpperBoundLeaf) {
                        const scoreCallCount = Number(state.metrics.denseScoreCalls ?? 0) + 1
                        state.metrics.denseScoreCalls = scoreCallCount
                        state.metrics.specializedScoreCalls += 1
                        if (specKernel.scoreKernel === "objective-scalar") {
                            state.metrics.objectiveScalarCalls += 1
                        }
                        const sample = hotMetricSample(state.metrics, "denseScoreMs", scoreCallCount)
                        let fastSummary
                        try {
                            fastSummary = fastScalarUpperFn(leafStatValues, null, null, null)
                        } finally {
                            finishHotMetricSample(state.metrics, "denseScoreMs", sample)
                        }
                        fastDamage = finiteScalarOrFallback(fastSummary?.finalDamage, Number.NaN)
                    }
                    const fastRanking = buildRankingFromPanel(
                        state.resolvedPriorities,
                        stat => Number(readOut(stat, leafStatValues) ?? 0),
                        fastDamage,
                    ).rankingValues
                    if (shouldPruneLeafPriority(
                        state.priorityPanelChecks,
                        fastRanking,
                        cutoffVec,
                        useUpperBoundLeaf,
                        specKernel?.outOfCombatPanelUpperBoundValue,
                        specKernel?.isStrictIntegerOutOfCombatStat,
                        leafStatValues,
                        fastDamage,
                    )) {
                        state.metrics.evaluated += 1
                        return
                    }
                }
            }
        } else {
            const fastSummary = scoreOnlyFromDenseState(
                state,
                leafStatValues,
                specKernel
                    ? superPlan.completeSetCountsArray
                    : (state.selectedSetCountValues ?? superPlan.completeSetCountsArray),
                specKernel,
                { upperBoundRounding: true },
            )
            const fastPassesMinimums = passesMinimumScoreSummary(fastSummary, state)
            if (!fastPassesMinimums) {
                if (!passesConservativeMinimums(state, fastSummary, superPlan, leafStatValues)) {
                    state.metrics.evaluated += 1
                    state.metrics.rejectedByMinimums += 1
                    return
                }
                // Borderline loadout: fast path missed minimums while conservative upper bound passed.
                // Skip fast-cutoff elimination and fall straight through to exact slot-order scoring.
            } else if (state.hasPriorityObjectives) {
                const cutoffVec = effectivePriorityCutoffVector(state)
                if (cutoffVec) {
                    const fastRanking = strictRankingValuesFromSummary(fastSummary, state)
                    if (fastRanking && shouldPruneLeafPriority(
                        state.priorityPanelChecks,
                        fastRanking,
                        cutoffVec,
                        useUpperBoundLeaf,
                        specKernel?.outOfCombatPanelUpperBoundValue,
                        specKernel?.isStrictIntegerOutOfCombatStat,
                        leafStatValues,
                        fastSummary?.finalDamage,
                    )) {
                        state.metrics.evaluated += 1
                        return
                    }
                }
            } else if (useUpperBoundLeaf) {
                const cutoff = pruningCutoffScore(state)
                if (Number.isFinite(cutoff) && shouldPruneLeafDamage(fastSummary?.finalDamage, cutoff)) {
                    state.metrics.evaluated += 1
                    return
                }
            }
        }
    }

    const scoreStartedAt = nowMs()
    let summary
    try {
        summary = selectedScoreOnlySummary(state)
    } finally {
        addMetricTime(state.metrics, "scoreOnlyMs", scoreStartedAt)
    }
    state.metrics.evaluated += 1
    if (!passesMinimumScoreSummary(summary, state)) {
        state.metrics.rejectedByMinimums += 1
        return
    }

    const score = Number(Number(summary.finalDamage ?? Number.NEGATIVE_INFINITY).toFixed(12))
    if (!Number.isFinite(score)) {
        return
    }
    const rankingMeta = state.hasPriorityObjectives ? rankingFromSummary(summary, state) : null
    const inventoryDiscs = selectedDiscsInSlotOrder(state)
    if (!shouldKeepTopCandidate(state.results, score, inventoryDiscs, RESULT_LIMIT, rankingMeta?.rankingValues ?? null)) {
        return
    }

    insertTopResult(state.results, {
        rank: 0,
        score,
        ...(rankingMeta ? { rankingValues: rankingMeta.rankingValues, objectiveValues: rankingMeta.objectiveValues } : {}),
        driveDiscIdsBySlot: Object.fromEntries(inventoryDiscs.map(disc => [String(disc.partition), disc.id])),
        driveDiscs: inventoryDiscs,
        setSummary: setSummary(inventoryDiscs, catalog),
        data: null,
    })
}

function hydrateOptimizerResults(catalog, state, results = state.results, metrics = state.metrics) {
    if (state.deferFullResultHydration) {
        return
    }
    for (const result of results ?? []) {
        if (result?.data) {
            continue
        }
        const calcDiscs = (result.driveDiscs ?? []).map(disc =>
            state.calcDiscById?.get(disc.id) ?? toCalculatorDriveDisc(disc)
        )
        const fullResultStartedAt = nowMs()
        result.data = state.panelCalculator.calculate(calcDiscs)
        addMetricTime(metrics, "fullResultMs", fullResultStartedAt)
        if (!result.setSummary && catalog) {
            result.setSummary = setSummary(result.driveDiscs ?? [], catalog)
        }
    }
}

function finalizeOptimizerResult(state) {
    if (state.isEmpty) {
        return state.result
    }
    updateEvaluationRate(state)
    updateCutoffMetrics(state)
    hydrateOptimizerResults(null, state)
    if (!state.deferFullResultHydration && state.metrics?._seededPlanKeys !== undefined) {
        delete state.metrics._seededPlanKeys
    }

    state.results.forEach((result, index) => {
        result.rank = index + 1
    })

    return {
        results: state.results,
        settings: state.settings,
        metrics: state.metrics,
        error: {
            isError: state.results.length === 0,
            reason: state.results.length === 0 ? "没有符合限定条件和最小面板要求的驱动盘套装。" : null,
        },
    }
}

export class OptimizerCancelledError extends Error {
    constructor(message = "计算已取消。") {
        super(message)
        this.name = "OptimizerCancelledError"
    }
}

function pushSelectedDiscFast(state, disc, indexedVector, setIndex) {
    const prevDepth = state.selected.length
    state.selected.push(disc)
    if (state.useDenseSearchState) {
        if (state.selectedStatValuesStack) {
            const nextDepth = prevDepth + 1
            while (state.selectedStatValuesStack.length <= nextDepth) {
                state.selectedStatValuesStack.push(new Float64Array(state.statIds?.length ?? 0))
            }
            const prevBuffer = state.selectedStatValuesStack[prevDepth]
            const nextBuffer = state.selectedStatValuesStack[nextDepth]
            nextBuffer.set(prevBuffer)
            addIndexedVectorToTotals(nextBuffer, indexedVector, 1)
            state.selectedStatValues = nextBuffer
        } else {
            addIndexedVectorToTotals(state.selectedStatValues, indexedVector, 1)
        }
        if (setIndex >= 0) {
            state.selectedSetCountValues[setIndex] += 1
        }
    }
}

function popSelectedDiscFast(state, indexedVector, setIndex) {
    const disc = state.selected.pop()
    if (disc && state.useDenseSearchState) {
        if (state.selectedStatValuesStack) {
            state.selectedStatValues = state.selectedStatValuesStack[state.selected.length]
        } else {
            addIndexedVectorToTotals(state.selectedStatValues, indexedVector, -1)
        }
        if (setIndex >= 0) {
            state.selectedSetCountValues[setIndex] -= 1
        }
    }
}

function pushSelectedDisc(state, disc) {
    pushSelectedDiscFast(
        state,
        disc,
        state.useDenseSearchState ? state.indexedVectorById?.get(disc.id) ?? null : null,
        state.useDenseSearchState ? (state.setIndexById?.get(disc.setId) ?? -1) : -1,
    )
}

function popSelectedDisc(state) {
    const disc = state.selected.pop()
    if (disc) {
        if (state.useDenseSearchState) {
            if (state.selectedStatValuesStack) {
                state.selectedStatValues = state.selectedStatValuesStack[state.selected.length]
            } else {
                addIndexedVectorToTotals(state.selectedStatValues, state.indexedVectorById?.get(disc.id), -1)
            }
            const setIndex = state.setIndexById?.get(disc.setId)
            if (setIndex !== undefined) {
                state.selectedSetCountValues[setIndex] -= 1
            }
        }
    }
}

function insertSeedScore(state, score) {
    if (!Number.isFinite(Number(score))) {
        return
    }
    state.seedScores.push(Number(score))
    state.seedScores.sort((left, right) => right - left)
    if (state.seedScores.length > RESULT_LIMIT) {
        state.seedScores.length = RESULT_LIMIT
    }
    state.seedCutoffScore = state.seedScores.length >= RESULT_LIMIT
        ? Number(state.seedScores.at(-1))
        : Number.NEGATIVE_INFINITY
}

function insertSeedRankingVector(state, rankingValues) {
    const normalized = normalizeRankingVector(rankingValues, state.rankingVectorLength ?? 0)
    if (!normalized) return
    state.seedRankingVectors.push(normalized)
    state.seedRankingVectors.sort((left, right) => compareRankingVectors(left, right))
    if (state.seedRankingVectors.length > RESULT_LIMIT) {
        state.seedRankingVectors.length = RESULT_LIMIT
    }
    state.seedCutoffRankingValues = state.seedRankingVectors.length >= RESULT_LIMIT
        ? state.seedRankingVectors.at(-1)
        : null
}

function commitExactSeedSummary(state, summary) {
    if (!passesMinimumScoreSummary(summary, state)) {
        return false
    }
    if (state.hasPriorityObjectives) {
        const normalized = normalizeRankingVector(
            rankingFromSummary(summary, state).rankingValues,
            state.rankingVectorLength ?? 0,
        )
        if (!normalized) return false
        insertSeedRankingVector(state, normalized)
        return true
    }
    const exactScore = Number(Number(summary.finalDamage ?? Number.NEGATIVE_INFINITY).toFixed(12))
    if (!Number.isFinite(exactScore)) return false
    insertSeedScore(state, exactScore)
    return true
}

function buildMaximizeBiasedWeights(state) {
    const base = { ...(state.potentialWeights ?? {}) }
    const maxWeight = Math.max(1, ...Object.values(base).map(v => Math.abs(Number(v) || 0)))
    let added = false
    for (const rule of state.resolvedPriorities ?? []) {
        if (rule.type !== "maximize" || !rule.stat) continue
        added = true
        for (const [discStat, baseBoost] of PRIORITY_POTENTIAL_BOOST_MAP[rule.stat] ?? [[rule.stat, 20]]) {
            base[discStat] = Number(base[discStat] ?? 0) + maxWeight * baseBoost * 8
        }
    }
    return added ? base : null
}

function buildMinimumBiasedWeights(state) {
    if (!state.minimumPanelChecks?.length) {
        return null
    }
    const base = { ...(state.potentialWeights ?? {}) }
    const maxWeight = Math.max(1, ...Object.values(base).map(v => Math.abs(Number(v) || 0)))
    let added = false
    for (const check of state.minimumPanelChecks) {
        const stat = check?.stat
        if (!stat) continue
        added = true
        for (const [discStat, baseBoost] of PRIORITY_POTENTIAL_BOOST_MAP[stat] ?? [[stat, 20]]) {
            base[discStat] = Number(base[discStat] ?? 0) + maxWeight * baseBoost * 8
        }
    }
    return added ? base : null
}

function passesSeedMinimumsConservative(state, statValues, kernel) {
    if (!state.minimumPanelChecks?.length) {
        return true
    }
    const readOutPanel = kernel?.outOfCombatPanelValue
    const readOutPanelUpper = kernel?.outOfCombatPanelUpperBoundValue
    const readOutPanelForBound = typeof readOutPanelUpper === "function" ? readOutPanelUpper : readOutPanel
    if (typeof readOutPanelForBound !== "function") {
        return true
    }
    const isStrictIntegerStat = kernel?.isStrictIntegerOutOfCombatStat
    for (let idx = 0; idx < state.minimumPanelChecks.length; idx += 1) {
        const { stat, minimum } = state.minimumPanelChecks[idx]
        const useIntegerUpper = typeof isStrictIntegerStat === "function"
            && isStrictIntegerStat(stat) === true
            && typeof readOutPanelUpper === "function"
        const val = finiteScalarOrFallback(readOutPanelForBound(stat, statValues), Number.POSITIVE_INFINITY)
        if (!meetsConservativeMinimum(val, minimum, useIntegerUpper, stat)) {
            return false
        }
    }
    return true
}

function seedTopKCutoffForSuperBound(state, maxAttempts = DEFAULT_SEED_CUTOFF_ATTEMPTS, options = {}) {
    if (!["exact-super-bound", "exact-super-bound-parallel"].includes(normalizeAlgorithm(state.settings.algorithm)) || !state.pruningEnabled) {
        return
    }
    const normalizedMaxAttempts = Number(maxAttempts)
    const effectiveMaxAttempts = Number.isFinite(normalizedMaxAttempts) ? Math.floor(normalizedMaxAttempts) : 0
    if (effectiveMaxAttempts <= 0) {
        state.metrics.seededTopKCount = state.hasPriorityObjectives ? state.seedRankingVectors.length : state.seedScores.length
        state.metrics.seededTopKAttempts = 0
        state.metrics.seedBudgetUsed = 0
        state.metrics.seedPlanCount = 0
        state.metrics.seedBeamWidth = 0
        return
    }
    const shouldCancel = typeof options?.shouldCancel === "function" ? options.shouldCancel : null
    const throwIfCancelled = () => {
        if (shouldCancel?.()) {
            throw new OptimizerCancelledError()
        }
    }
    const startedAt = nowMs()
    let totalAttempts = 0
    let confirmedCount = 0
    const seenSeedSignatures = new Set()
    const visitedPlanKeys = new Set()
    const plans = state.superBoundPlans ?? []
    let maxBeamWidth = 0

    const runSeedPass = (weightSets, passBudget) => {
        const fastCandidates = []
        let passAttempts = 0
        const perPassAttempts = Math.max(1, Math.floor(passBudget / weightSets.length))
        const activePlanCount = Math.min(plans.length, Math.max(1, perPassAttempts))
        // When free 2-piece generates hundreds of plans, concentrate 75% of the seed budget
        // into the top 24 highest-potential plans so beam search finds a tight Top-10 cutoff immediately.
        const focusPlanCount = activePlanCount > 24 && perPassAttempts >= 64 ? 24 : activePlanCount
        const focusBudgetTotal = focusPlanCount < activePlanCount
            ? Math.max(focusPlanCount, Math.floor(perPassAttempts * 0.75))
            : perPassAttempts
        const tailPlanCount = activePlanCount - focusPlanCount
        const tailBudgetTotal = Math.max(0, perPassAttempts - focusBudgetTotal)
        const focusBase = Math.floor(focusBudgetTotal / Math.max(1, focusPlanCount))
        const focusRem = focusBudgetTotal % Math.max(1, focusPlanCount)
        const tailBase = tailPlanCount > 0 ? Math.floor(tailBudgetTotal / tailPlanCount) : 0
        const tailRem = tailPlanCount > 0 ? tailBudgetTotal % tailPlanCount : 0

        for (const weights of weightSets) {
            for (let planIndex = 0; planIndex < activePlanCount; planIndex += 1) {
                throwIfCancelled()
                const superPlan = plans[planIndex]
                const planBudget = planIndex < focusPlanCount
                    ? Math.max(1, focusBase + (planIndex < focusRem ? 1 : 0))
                    : tailBase + ((planIndex - focusPlanCount) < tailRem ? 1 : 0)
                if (planBudget <= 0) continue
                const beamWidth = Math.min(96, planBudget)
                maxBeamWidth = Math.max(maxBeamWidth, beamWidth)
                let beam = [{ discs: [], potential: 0 }]
                for (const slotEntry of superPlan.orderedSlots) {
                    const candidates = slotEntry.groups
                        .flatMap(group => group.discs)
                        .map(disc => ({
                            disc,
                            potential: candidatePotential(disc, state.vectorById.get(disc.id) ?? new Map(), weights),
                        }))
                        .sort((left, right) =>
                            right.potential - left.potential
                            || sourceOrder(left.disc) - sourceOrder(right.disc)
                            || String(left.disc.id).localeCompare(String(right.disc.id))
                        )
                        .slice(0, Math.max(beamWidth, RESULT_LIMIT))
                    const expanded = []
                    for (const partial of beam) {
                        for (const candidate of candidates) {
                            expanded.push({
                                discs: [...partial.discs, candidate.disc],
                                potential: partial.potential + candidate.potential,
                            })
                        }
                    }
                    expanded.sort((left, right) =>
                        right.potential - left.potential
                        || compareSignature(stableDiscSignature(left.discs), stableDiscSignature(right.discs))
                    )
                    beam = expanded.slice(0, beamWidth)
                    if (!beam.length) {
                        break
                    }
                }
                const specializedScoreKernel = state.useCompiledDenseScore
                    ? superPlan?.specializedScoreKernel ?? null
                    : null
                for (const candidate of beam.slice(0, planBudget)) {
                    throwIfCancelled()
                    const sig = stableDiscSignature(candidate.discs)
                    if (seenSeedSignatures.has(sig)) continue
                    seenSeedSignatures.add(sig)
                    visitedPlanKeys.add(`${superPlan.mask}:${superPlan.extraSetId ?? ""}`)
                    for (const disc of candidate.discs) {
                        pushSelectedDisc(state, disc)
                    }
                    passAttempts += 1
                    try {
                        if (state.useCompiledDenseScore) {
                            const kernel = specializedScoreKernel
                                ?? compileSpecializedPlanScoreKernel(state, state.selectedSetCountValues, [])
                            const fastUpperFn = state.settings.enableObjectiveScalarKernel && typeof kernel?.scoreUpperBoundScalar === "function"
                                ? kernel.scoreUpperBoundScalar
                                : null
                            const useScalarFastPath = typeof kernel?.outOfCombatPanelValue === "function"
                                && typeof fastUpperFn === "function"
                                && (Boolean(state.minimumPanelChecks?.length) || Boolean(state.hasPriorityObjectives))
                            if (useScalarFastPath) {
                                if (passesSeedMinimumsConservative(state, state.selectedStatValues, kernel)) {
                                    if (state.hasPriorityObjectives) {
                                        const needsOutput = state.priorityPanelChecks.some(rule => rule?.type === "output")
                                        let fastScore = Number.NEGATIVE_INFINITY
                                        if (needsOutput) {
                                            const scoreCallCount = Number(state.metrics.denseScoreCalls ?? 0) + 1
                                            state.metrics.denseScoreCalls = scoreCallCount
                                            state.metrics.specializedScoreCalls += 1
                                            if (kernel.scoreKernel === "objective-scalar") {
                                                state.metrics.objectiveScalarCalls += 1
                                            }
                                            const scoreSample = hotMetricSample(state.metrics, "denseScoreMs", scoreCallCount)
                                            let fastSummary
                                            try {
                                                fastSummary = fastUpperFn(state.selectedStatValues, null, null, null)
                                            } finally {
                                                finishHotMetricSample(state.metrics, "denseScoreMs", scoreSample)
                                            }
                                            fastScore = Number(Number(fastSummary?.finalDamage ?? Number.NEGATIVE_INFINITY).toFixed(12))
                                        }
                                        const readOut = kernel.outOfCombatPanelValue
                                        const rankingValues = normalizeRankingVector(
                                            buildRankingFromPanel(
                                                state.resolvedPriorities,
                                                stat => Number(readOut(stat, state.selectedStatValues) ?? 0),
                                                fastScore,
                                            ).rankingValues,
                                            state.rankingVectorLength ?? 0,
                                        )
                                        if (rankingValues) {
                                            fastCandidates.push({ discs: [...candidate.discs], sig, rankingValues })
                                        }
                                    } else {
                                        const scoreCallCount = Number(state.metrics.denseScoreCalls ?? 0) + 1
                                        state.metrics.denseScoreCalls = scoreCallCount
                                        state.metrics.specializedScoreCalls += 1
                                        if (kernel.scoreKernel === "objective-scalar") {
                                            state.metrics.objectiveScalarCalls += 1
                                        }
                                        const scoreSample = hotMetricSample(state.metrics, "denseScoreMs", scoreCallCount)
                                        let fastSummary
                                        try {
                                            fastSummary = fastUpperFn(state.selectedStatValues, null, null, null)
                                        } finally {
                                            finishHotMetricSample(state.metrics, "denseScoreMs", scoreSample)
                                        }
                                        const fastScore = Number(Number(fastSummary?.finalDamage ?? Number.NEGATIVE_INFINITY).toFixed(12))
                                        if (Number.isFinite(fastScore)) {
                                            fastCandidates.push({ discs: [...candidate.discs], sig, score: fastScore })
                                        }
                                    }
                                }
                            } else {
                                const fastSummary = scoreOnlyFromDenseState(
                                    state,
                                    state.selectedStatValues,
                                    state.selectedSetCountValues,
                                    kernel,
                                    { upperBoundRounding: true },
                                )
                                if (passesConservativeMinimums(state, fastSummary, superPlan, state.selectedStatValues)) {
                                    if (state.hasPriorityObjectives) {
                                        const rankingValues = normalizeRankingVector(
                                            rankingFromSummary(fastSummary, state).rankingValues,
                                            state.rankingVectorLength ?? 0,
                                        )
                                        if (rankingValues) {
                                            fastCandidates.push({ discs: [...candidate.discs], sig, rankingValues })
                                        }
                                    } else {
                                        const fastScore = Number(Number(fastSummary.finalDamage ?? Number.NEGATIVE_INFINITY).toFixed(12))
                                        if (Number.isFinite(fastScore)) {
                                            fastCandidates.push({ discs: [...candidate.discs], sig, score: fastScore })
                                        }
                                    }
                                }
                            }
                        } else if (commitExactSeedSummary(state, selectedScoreOnlySummary(state))) {
                            confirmedCount += 1
                        }
                    } finally {
                        for (let index = candidate.discs.length - 1; index >= 0; index -= 1) {
                            popSelectedDisc(state)
                        }
                    }
                    if (passAttempts >= passBudget) {
                        break
                    }
                }
                if (passAttempts >= passBudget) {
                    break
                }
            }
            if (passAttempts >= passBudget) {
                break
            }
        }

        totalAttempts += passAttempts
        if (state.useCompiledDenseScore && fastCandidates.length) {
            if (state.hasPriorityObjectives) {
                fastCandidates.sort((left, right) =>
                    compareRankingVectors(left.rankingValues, right.rankingValues)
                    || compareSignature(left.sig, right.sig)
                )
            } else {
                fastCandidates.sort((left, right) =>
                    right.score - left.score
                    || compareSignature(left.sig, right.sig)
                )
            }
            const exactVerifyFloor = Math.max(RESULT_LIMIT * 3, 32)
            let verifiedAttempts = 0
            for (const entry of fastCandidates) {
                throwIfCancelled()
                if (verifiedAttempts >= exactVerifyFloor && confirmedCount >= RESULT_LIMIT) {
                    break
                }
                verifiedAttempts += 1
                if (commitExactSeedSummary(state, scoreDiscsInSlotOrder(state, entry.discs))) {
                    confirmedCount += 1
                }
            }
        }
    }

    const weightSets = [state.potentialWeights]
    if (state.hasPriorityObjectives) {
        const maxBiased = buildMaximizeBiasedWeights(state)
        if (maxBiased) weightSets.push(maxBiased)
    }
    runSeedPass(weightSets, effectiveMaxAttempts)

    let totalSeedBudget = effectiveMaxAttempts
    if (state.minimumPanelChecks?.length > 0 && confirmedCount < RESULT_LIMIT) {
        throwIfCancelled()
        const minBiased = buildMinimumBiasedWeights(state)
        if (minBiased) {
            const secondPassBudget = Math.min(256, effectiveMaxAttempts)
            if (secondPassBudget > 0) {
                totalSeedBudget += secondPassBudget
                runSeedPass([minBiased], secondPassBudget)
            }
        }
    }

    state.metrics.seededTopKCount = state.hasPriorityObjectives ? state.seedRankingVectors.length : state.seedScores.length
    state.metrics.seededTopKAttempts = totalAttempts
    state.metrics.seedBudgetUsed = Math.min(totalAttempts, totalSeedBudget)
    state.metrics.seedPlanCount = visitedPlanKeys.size
    if (state.deferFullResultHydration || normalizeAlgorithm(state.settings.algorithm) === "exact-super-bound-parallel") {
        state.metrics._seededPlanKeys = [...visitedPlanKeys]
    }
    state.metrics.seedBeamWidth = maxBeamWidth
    addMetricTime(state.metrics, "warmupMs", startedAt)
}

function optimizeDriveDiscsLegacyExact(catalog, store, input = {}) {
    const state = createOptimizerState(catalog, store, input)
    if (state.isEmpty) {
        return finalizeOptimizerResult(state)
    }

    function walkPlan(slotCandidates, index) {
        if (index >= SLOT_NUMBERS.length) {
            evaluateSelected(catalog, input, state)
            return
        }

        for (const disc of slotCandidates[index]) {
            pushSelectedDisc(state, disc)
            walkPlan(slotCandidates, index + 1)
            popSelectedDisc(state)
        }
    }

    for (const plan of state.enumerationPlans) {
        walkPlan(plan.slotCandidates, 0)
    }
    return finalizeOptimizerResult(state)
}

function resolveSeedAttempts(configured, fallback) {
    return configured !== undefined && configured !== null ? configured : fallback
}

function optimizeDriveDiscsSuperBoundExact(catalog, store, input = {}) {
    const state = createOptimizerState(catalog, store, input)
    if (state.isEmpty) {
        return finalizeOptimizerResult(state)
    }
    const seedAttempts = resolveSeedAttempts(input.settings?.seedAttempts, DEFAULT_SEED_CUTOFF_ATTEMPTS)
    seedTopKCutoffForSuperBound(state, seedAttempts)

    function walkPlan(superPlan, orderIndex, parentDiscBoundChecked = false, parentDiscBoundUpper = Number.POSITIVE_INFINITY) {
        if (orderIndex >= superPlan.orderedSlots.length) {
            evaluateSelected(catalog, input, state, superPlan)
            return
        }

        const slotEntry = superPlan.orderedSlots[orderIndex]
        const remainingProduct = superPlan.suffixCandidateProducts[orderIndex + 1] ?? 1
        const useDense = Boolean(state.useDenseSearchState)
        const skipSingleGroupBound = parentDiscBoundChecked
            && slotEntry.groups.length === 1
            && Number.isFinite(parentDiscBoundUpper)
        for (const group of slotEntry.groups) {
            let groupUpperBound = parentDiscBoundUpper
            if (!skipSingleGroupBound) {
                const groupLeafCount = group.discs.length * remainingProduct
                const branchSuperVector = useDense ? group.indexedSuperVector : group.superVector
                const groupBound = checkSuperBoundPrune(state, superPlan, orderIndex + 1, branchSuperVector, groupLeafCount, "group")
                if (groupBound.pruned) {
                    continue
                }
                groupUpperBound = groupBound.upperBound
            }

            const hasRealChunks = Boolean(group.chunks?.length)
            const chunks = hasRealChunks ? group.chunks : [group]
            for (const chunk of chunks) {
                let branchUpperBound = groupUpperBound
                if (hasRealChunks) {
                    const chunkLeafCount = chunk.discs.length * remainingProduct
                    const chunkSuperVector = useDense ? chunk.indexedSuperVector : chunk.superVector
                    const chunkBound = checkSuperBoundPrune(state, superPlan, orderIndex + 1, chunkSuperVector, chunkLeafCount, "chunk")
                    if (chunkBound.pruned) {
                        continue
                    }
                    branchUpperBound = chunkBound.upperBound
                }

                const discs = chunk.discs
                const discVectors = chunk.discVectors
                const discSetIndexes = chunk.discSetIndexes
                for (let dIdx = 0; dIdx < discs.length; dIdx += 1) {
                    const disc = discs[dIdx]
                    const vec = useDense ? (discVectors ? discVectors[dIdx] : state.indexedVectorById?.get(disc.id) ?? null) : null
                    const sIdx = useDense ? (discSetIndexes ? discSetIndexes[dIdx] : (state.setIndexById?.get(disc.setId) ?? -1)) : -1
                    pushSelectedDiscFast(state, disc, vec, sIdx)
                    if (!pruneSelectedDisc(state, superPlan, orderIndex + 1, discs.length, remainingProduct, branchUpperBound)) {
                        walkPlan(superPlan, orderIndex + 1, state._lastDiscBoundChecked, state._lastDiscBoundUpper)
                    }
                    popSelectedDiscFast(state, vec, sIdx)
                }
            }
        }
    }

    for (const superPlan of state.superBoundPlans ?? []) {
        walkPlan(superPlan, 0)
    }
    return finalizeOptimizerResult(state)
}

function optimizeDriveDiscsSingle(catalog, store, input = {}) {
    const algorithm = normalizeAlgorithm(input.settings?.algorithm ?? input.algorithm ?? "exact-super-bound")
    if (algorithm === "exact-legacy") {
        return optimizeDriveDiscsLegacyExact(catalog, store, {
            ...input,
            settings: {
                ...(input.settings ?? {}),
                algorithm,
            },
        })
    }
    return optimizeDriveDiscsSuperBoundExact(catalog, store, {
        ...input,
        settings: {
            ...(input.settings ?? {}),
            algorithm,
        },
    })
}

function optimizerAgentForInput(catalog, input = {}) {
    return catalog.agentsMap?.get(input.agentId)
        ?? catalog.agents?.find(item => item.id === input.agentId)
        ?? null
}

function fourPieceBranchInput(input = {}, fourPieceSetId, fourPieceSetIds, globalCutoffScore = null, globalCutoffRankingValues = null) {
    return {
        ...input,
        _optimizerFourPieceBranch: true,
        ...(Number.isFinite(globalCutoffScore) ? { _globalCutoffScore: globalCutoffScore } : {}),
        ...(Array.isArray(globalCutoffRankingValues) && globalCutoffRankingValues.length
            ? { _globalCutoffRankingValues: globalCutoffRankingValues }
            : {}),
        settings: {
            ...(input.settings ?? {}),
            fourPieceSetId,
            fourPieceSetIds,
        },
    }
}

const MULTI_SET_SUM_METRIC_KEYS = [
    "estimatedCombinationCount",
    "enumerationPlanCount",
    "evaluated",
    "scoredCombinationCount",
    "processedCombinationCount",
    "rejectedByMinimums",
    "prunedBySetFeasibility",
    "prunedByUpperBound",
    "prunedBySuperBound",
    "prunedByChunkBound",
    "prunedBySuffixTopKBound",
    "prunedByGlobalCutoff",
    "upperBoundChecks",
    "superBoundChecks",
    "seededTopKAttempts",
    "seedBudgetUsed",
    "seedPlanCount",
]

function isValidProvisionalDisc(disc) {
    if (!disc || typeof disc !== "object" || Array.isArray(disc)) {
        return false
    }
    const id = disc.id
    if (typeof id === "string") {
        return id.trim().length > 0
    }
    return Number.isSafeInteger(id)
}

function isValidProvisionalResultRow(item) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
        return false
    }
    if (typeof item.score !== "number" || !Number.isFinite(item.score)) {
        return false
    }
    if (!Array.isArray(item.driveDiscs) || item.driveDiscs.length === 0) {
        return false
    }
    for (const disc of item.driveDiscs) {
        if (!isValidProvisionalDisc(disc)) {
            return false
        }
    }
    return true
}

function mergeReleaseBoundDiagnostics(target, source) {
    if (source?.releaseBoundFallbackReason && !target.releaseBoundFallbackReason) {
        target.releaseBoundFallbackReason = source.releaseBoundFallbackReason
    }
    if (source?.releaseIntervalBoundEnabled === true) {
        target.releaseIntervalBoundEnabled = true
    }
}

function combineFourPieceSetResults(branches = [], fourPieceSetIds = [], startedAtMs = Date.now(), status = "complete", completedBranchCount = null) {
    const results = []
    const metrics = {
        ...(branches[0]?.result?.metrics ?? {}),
        fourPieceSetCount: fourPieceSetIds.length,
        completedFourPieceSetCount: (status === "running" || status === "preparing") && completedBranchCount !== null
            ? completedBranchCount
            : branches.length,
        fourPieceSets: [],
    }
    for (const key of MULTI_SET_SUM_METRIC_KEYS) metrics[key] = 0
    let maxSeededTopKCount = 0
    let maxSeedBeamWidth = 0
    for (const branch of branches) {
        const branchMetrics = branch.result?.metrics ?? {}
        mergeReleaseBoundDiagnostics(metrics, branchMetrics)
        maxSeededTopKCount = Math.max(maxSeededTopKCount, Number(branchMetrics.seededTopKCount ?? 0))
        maxSeedBeamWidth = Math.max(maxSeedBeamWidth, Number(branchMetrics.seedBeamWidth ?? 0))
        for (const key of MULTI_SET_SUM_METRIC_KEYS) {
            metrics[key] += Number(branchMetrics[key] ?? 0)
        }
        const taggedResults = (branch.result?.results ?? []).map(item => ({
            ...item,
            fourPieceSetId: branch.fourPieceSetId,
        }))
        for (const item of taggedResults) insertTopResult(results, item)
        metrics.fourPieceSets.push({
            fourPieceSetId: branch.fourPieceSetId,
            resultCount: taggedResults.length,
            error: branch.result?.error ?? null,
            metrics: branchMetrics,
        })
    }
    metrics.seededTopKCount = Math.min(RESULT_LIMIT, maxSeededTopKCount)
    metrics.seedBeamWidth = maxSeedBeamWidth
    if (metrics._seededPlanKeys !== undefined) {
        delete metrics._seededPlanKeys
    }
    results.forEach((result, index) => { result.rank = index + 1 })
    metrics.elapsedMs = Math.max(0, Date.now() - startedAtMs)
    metrics.percent = status === "complete"
        ? 100
        : metrics.estimatedCombinationCount > 0
            ? Math.max(0, Math.min(100, metrics.processedCombinationCount / metrics.estimatedCombinationCount * 100))
            : 0
    const firstSettings = branches.find(branch => branch.result?.settings)?.result.settings ?? {}
    const noResultReason = branches.length === 1
        ? branches[0]?.result?.error?.reason ?? "没有符合限定条件和最小面板要求的驱动盘套装。"
        : "所有限定 4 件套分支均没有符合条件的驱动盘套装。"
    return {
        results,
        settings: {
            ...firstSettings,
            fourPieceSetId: fourPieceSetIds[0] ?? "",
            fourPieceSetIds,
        },
        metrics,
        error: {
            isError: results.length === 0,
            reason: results.length === 0 ? noResultReason : null,
        },
    }
}

export function optimizeDriveDiscs(catalog, store, input = {}) {
    const agent = optimizerAgentForInput(catalog, input)
    const fourPieceSetIds = requestedFourPieceSetIds(input, agent)
    if (!fourPieceSetIds.length) {
        throw new Error("必须选择限定 4 件套。")
    }
    const startedAtMs = Date.now()
    const branches = []
    const merged = []
    const normalizedCheck = normalizeSettings(input, agent)
    const disableCrossBranchScalarCutoff = hasActivePriorityObjectives(normalizedCheck.objectiveMode, normalizedCheck.optimizationPriorities)
    for (const fourPieceSetId of fourPieceSetIds) {
        const globalCutoffScore = !disableCrossBranchScalarCutoff && merged.length >= RESULT_LIMIT ? Number(merged.at(-1)?.score) : null
        const globalCutoffRankingValues = disableCrossBranchScalarCutoff && merged.length >= RESULT_LIMIT
            ? merged.at(-1)?.rankingValues ?? null
            : null
        const result = optimizeDriveDiscsSingle(
            catalog,
            store,
            fourPieceBranchInput(input, fourPieceSetId, fourPieceSetIds, globalCutoffScore, globalCutoffRankingValues),
        )
        for (const item of result.results ?? []) {
            insertTopResult(merged, { ...item, fourPieceSetId })
        }
        branches.push({ fourPieceSetId, result })
    }
    return combineFourPieceSetResults(branches, fourPieceSetIds, startedAtMs)
}

export function createDriveDiscOptimizerWorkerSession(catalog, store, input = {}) {
    const {
        _optimizerTask,
        _optimizerShard,
        _globalCutoffScore,
        _globalCutoffRankingValues,
        ...restInput
    } = input ?? {}
    const baseInput = {
        ...restInput,
        settings: {
            ...(input.settings ?? {}),
            algorithm: "exact-super-bound",
            disableParallel: true,
        },
    }
    const baseState = createOptimizerState(catalog, store, baseInput)
    return {
        baseState,
        async runTask(task, options = {}) {
            if (baseState.isEmpty) {
                return finalizeOptimizerResult(baseState)
            }
            const taskInput = {
                ...baseInput,
                _optimizerTask: task,
                _globalCutoffScore: options.globalCutoffScore,
                _globalCutoffRankingValues: options.globalCutoffRankingValues,
            }
            const taskState = createTaskOptimizerStateFromBase(baseState, task, taskInput)
            return optimizeDriveDiscsSuperBoundExactAsync(catalog, store, taskInput, options, taskState)
        },
    }
}

async function optimizeDriveDiscsLegacyExactAsync(catalog, store, input = {}, options = {}) {
    const state = createOptimizerState(catalog, store, input, { onPrepareProgress: options.onProgress })
    const chunkSize = Math.max(1, Number(options.chunkSize ?? 10000))
    const progressIntervalMs = Math.max(0, Number(options.progressIntervalMs ?? 250))
    const yieldIntervalMs = Math.max(0, Number(options.yieldIntervalMs ?? 50))
    let lastProgressAt = 0
    let lastYieldAt = 0
    let lastYieldEvaluated = 0

    function throwIfCancelled() {
        if (options.shouldCancel?.()) {
            throw new OptimizerCancelledError()
        }
    }

    async function maybeYield(force = false) {
        const now = Date.now()
        const currentEvaluated = state.metrics?.evaluated ?? 0
        const enoughEvaluated = state.isEmpty
            || currentEvaluated - lastYieldEvaluated >= chunkSize
        const enoughYieldTime = now - lastYieldAt >= yieldIntervalMs
        if (!force && !enoughEvaluated && !enoughYieldTime) {
            return
        }

        throwIfCancelled()
        const enoughProgressTime = now - lastProgressAt >= progressIntervalMs
        if (force || enoughProgressTime) {
            options.onProgress?.(progressFromState(state, "running"))
            lastProgressAt = now
        }

        lastYieldEvaluated = currentEvaluated
        lastYieldAt = now
        await (options.yieldControl ?? defaultYieldControl)()
        throwIfCancelled()
    }

    options.onProgress?.(progressFromState(state, state.isEmpty ? "complete" : "running"))
    if (state.isEmpty) {
        return finalizeOptimizerResult(state)
    }

    await maybeYield(true)

    async function walkPlan(slotCandidates, index) {
        throwIfCancelled()
        if (index >= SLOT_NUMBERS.length) {
            evaluateSelected(catalog, input, state)
            await maybeYield()
            return
        }

        for (const disc of slotCandidates[index]) {
            pushSelectedDisc(state, disc)
            await walkPlan(slotCandidates, index + 1)
            popSelectedDisc(state)
        }
    }

    for (const plan of state.enumerationPlans) {
        await walkPlan(plan.slotCandidates, 0)
    }
    const result = finalizeOptimizerResult(state)
    options.onProgress?.(progressFromState(state, "complete"))
    return result
}

async function optimizeDriveDiscsSuperBoundExactAsync(catalog, store, input = {}, options = {}, prebuiltState = null) {
    const state = prebuiltState ?? createOptimizerState(catalog, store, input, { onPrepareProgress: options.onProgress })
    const chunkSize = Math.max(1, Number(options.chunkSize ?? 10000))
    const progressIntervalMs = Math.max(0, Number(options.progressIntervalMs ?? 250))
    const yieldIntervalMs = Math.max(0, Number(options.yieldIntervalMs ?? 50))
    let lastProgressAt = 0
    let lastYieldAt = 0
    let lastYieldWork = 0

    function throwIfCancelled() {
        if (options.shouldCancel?.()) {
            throw new OptimizerCancelledError()
        }
    }

    function workUnits() {
        return Number(state.metrics?.evaluated ?? 0) + Number(state.metrics?.superBoundChecks ?? 0)
    }

    async function maybeYield(force = false) {
        const now = Date.now()
        const currentWork = workUnits()
        const enoughWork = state.isEmpty || currentWork - lastYieldWork >= chunkSize
        const enoughYieldTime = now - lastYieldAt >= yieldIntervalMs
        if (!force && !enoughWork && !enoughYieldTime) {
            return
        }

        refreshGlobalCutoffScore(state, options)
        throwIfCancelled()
        const enoughProgressTime = now - lastProgressAt >= progressIntervalMs
        if (force || enoughProgressTime) {
            options.onProgress?.(progressFromState(state, "running"))
            lastProgressAt = now
            throwIfCancelled()
        }
        // When yieldIntervalMs > 0, avoid sleeping on setTimeout(0) every 3-5ms after fast chunks;
        // progress and cancellation are still honored above, and event-loop yields run on schedule.
        if (!force && yieldIntervalMs > 0 && !enoughYieldTime) {
            lastYieldWork = currentWork
            return
        }

        lastYieldWork = currentWork
        lastYieldAt = now
        await (options.yieldControl ?? defaultYieldControl)()
        throwIfCancelled()
    }

    options.onProgress?.(progressFromState(state, state.isEmpty ? "complete" : "running"))
    if (state.isEmpty) {
        return finalizeOptimizerResult(state)
    }

    const seedAttempts = resolveSeedAttempts(
        options.seedAttempts ?? input.settings?.seedAttempts,
        input._optimizerTask ? 64 : 512,
    )
    if (!Number.isFinite(finiteScoreOrNegativeInfinity(state.globalCutoffScore))) {
        seedTopKCutoffForSuperBound(state, seedAttempts, { shouldCancel: options.shouldCancel })
    }
    await maybeYield(true)

    const plans = state.superBoundPlans ?? []
    const useDense = Boolean(state.useDenseSearchState)
    const maxDepth = SLOT_NUMBERS.length
    const frames = Array.from({ length: maxDepth }, () => ({
        slotEntry: null,
        remainingProduct: 1,
        groups: null,
        groupIndex: 0,
        chunks: null,
        hasRealChunks: false,
        chunkIndex: 0,
        groupUpperBound: Number.POSITIVE_INFINITY,
        branchUpperBound: Number.POSITIVE_INFINITY,
        discs: null,
        discVectors: null,
        discSetIndexes: null,
        discIndex: 0,
        pushedVector: null,
        pushedSetIndex: -1,
        hasPushed: false,
        skipSingleGroupBound: false,
        parentDiscBoundUpper: Number.POSITIVE_INFINITY,
        stage: 0, // 0: next group, 1: next chunk, 2: next disc
    }))

    function resetFrame(frame, superPlan, orderIndex, parentDiscBoundChecked = false, parentDiscBoundUpper = Number.POSITIVE_INFINITY) {
        const slotEntry = superPlan.orderedSlots[orderIndex]
        frame.slotEntry = slotEntry
        frame.remainingProduct = superPlan.suffixCandidateProducts[orderIndex + 1] ?? 1
        frame.groups = slotEntry.groups
        frame.groupIndex = 0
        frame.chunks = null
        frame.hasRealChunks = false
        frame.chunkIndex = 0
        frame.groupUpperBound = Number.POSITIVE_INFINITY
        frame.branchUpperBound = Number.POSITIVE_INFINITY
        frame.discs = null
        frame.discVectors = null
        frame.discSetIndexes = null
        frame.discIndex = 0
        frame.pushedVector = null
        frame.pushedSetIndex = -1
        frame.hasPushed = false
        frame.skipSingleGroupBound = parentDiscBoundChecked
            && slotEntry.groups.length === 1
            && Number.isFinite(parentDiscBoundUpper)
        frame.parentDiscBoundUpper = parentDiscBoundUpper
        frame.stage = 0
    }

    for (let planIndex = 0; planIndex < plans.length; planIndex += 1) {
        const superPlan = plans[planIndex]
        const slotLen = superPlan.orderedSlots.length
        if (slotLen === 0) {
            evaluateSelected(catalog, input, state, superPlan)
            await maybeYield()
            continue
        }
        let depth = 0
        resetFrame(frames[0], superPlan, 0)
        let stepsSinceClockCheck = 0

        while (depth >= 0) {
            // Pure synchronous hot burst: zero Promises/microtasks until chunkSize or yieldIntervalMs is reached.
            while (depth >= 0) {
                const frame = frames[depth]
                if (frame.hasPushed) {
                    popSelectedDiscFast(state, frame.pushedVector, frame.pushedSetIndex)
                    frame.hasPushed = false
                    frame.discIndex += 1
                }

                if (frame.stage === 0) {
                    if (frame.groupIndex >= frame.groups.length) {
                        depth -= 1
                        continue
                    }
                    const group = frame.groups[frame.groupIndex]
                    let groupUpperBound = frame.parentDiscBoundUpper
                    let groupPruned = false
                    if (!frame.skipSingleGroupBound) {
                        const groupLeafCount = group.discs.length * frame.remainingProduct
                        const branchSuperVector = useDense ? group.indexedSuperVector : group.superVector
                        const groupBound = checkSuperBoundPrune(state, superPlan, depth + 1, branchSuperVector, groupLeafCount, "group")
                        groupPruned = groupBound.pruned
                        groupUpperBound = groupBound.upperBound
                    }
                    if (groupPruned) {
                        frame.groupIndex += 1
                    } else {
                        frame.hasRealChunks = Boolean(group.chunks?.length)
                        frame.chunks = frame.hasRealChunks ? group.chunks : null
                        frame.groupUpperBound = groupUpperBound
                        frame.chunkIndex = 0
                        if (!frame.hasRealChunks) {
                            frame.branchUpperBound = Number(groupUpperBound)
                            frame.discs = group.discs
                            frame.discVectors = group.discVectors ?? null
                            frame.discSetIndexes = group.discSetIndexes ?? null
                            frame.discIndex = 0
                            frame.stage = 2
                        } else {
                            frame.stage = 1
                        }
                    }
                } else if (frame.stage === 1) {
                    if (frame.chunkIndex >= frame.chunks.length) {
                        frame.groupIndex += 1
                        frame.stage = 0
                        continue
                    }
                    const chunk = frame.chunks[frame.chunkIndex]
                    const chunkLeafCount = chunk.discs.length * frame.remainingProduct
                    const chunkSuperVector = useDense ? chunk.indexedSuperVector : chunk.superVector
                    const chunkBound = checkSuperBoundPrune(state, superPlan, depth + 1, chunkSuperVector, chunkLeafCount, "chunk")
                    if (chunkBound.pruned) {
                        frame.chunkIndex += 1
                    } else {
                        frame.branchUpperBound = chunkBound.upperBound
                        frame.discs = chunk.discs
                        frame.discVectors = chunk.discVectors ?? null
                        frame.discSetIndexes = chunk.discSetIndexes ?? null
                        frame.discIndex = 0
                        frame.stage = 2
                    }
                } else {
                    const discs = frame.discs
                    if (frame.discIndex >= discs.length) {
                        if (frame.hasRealChunks) {
                            frame.chunkIndex += 1
                            frame.stage = 1
                        } else {
                            frame.groupIndex += 1
                            frame.stage = 0
                        }
                        continue
                    }
                    const dIdx = frame.discIndex
                    const disc = discs[dIdx]
                    const vec = useDense ? (frame.discVectors ? frame.discVectors[dIdx] : state.indexedVectorById?.get(disc.id) ?? null) : null
                    const sIdx = useDense ? (frame.discSetIndexes ? frame.discSetIndexes[dIdx] : (state.setIndexById?.get(disc.setId) ?? -1)) : -1
                    pushSelectedDiscFast(state, disc, vec, sIdx)
                    if (depth + 1 >= slotLen) {
                        evaluateSelected(catalog, input, state, superPlan)
                        popSelectedDiscFast(state, vec, sIdx)
                        frame.discIndex += 1
                    } else if (pruneSelectedDisc(state, superPlan, depth + 1, discs.length, frame.remainingProduct, frame.branchUpperBound)) {
                        popSelectedDiscFast(state, vec, sIdx)
                        frame.discIndex += 1
                    } else {
                        frame.pushedVector = vec
                        frame.pushedSetIndex = sIdx
                        frame.hasPushed = true
                        depth += 1
                        resetFrame(frames[depth], superPlan, depth, state._lastDiscBoundChecked, state._lastDiscBoundUpper)
                    }
                }

                const currentWork = workUnits()
                if (currentWork - lastYieldWork >= chunkSize) {
                    if (yieldIntervalMs === 0) {
                        break
                    }
                    refreshGlobalCutoffScore(state, options)
                    throwIfCancelled()
                    const now = Date.now()
                    if (now - lastProgressAt >= progressIntervalMs) {
                        options.onProgress?.(progressFromState(state, "running"))
                        lastProgressAt = now
                        throwIfCancelled()
                    }
                    lastYieldWork = currentWork
                    if (now - lastYieldAt >= yieldIntervalMs) {
                        break
                    }
                }
                stepsSinceClockCheck += 1
                if ((stepsSinceClockCheck & 1023) === 0) {
                    if (Date.now() - lastYieldAt >= yieldIntervalMs) {
                        break
                    }
                }
            }

            if (depth >= 0) {
                await maybeYield(false)
            }
        }
        throwIfCancelled()
        if (workUnits() - lastYieldWork >= chunkSize || Date.now() - lastYieldAt >= yieldIntervalMs) {
            await maybeYield(false)
        }
    }
    const result = finalizeOptimizerResult(state)
    options.onProgress?.(progressFromState(state, "complete"))
    return result
}

function configuredWorkerCount(settings = {}, estimatedCombinationCount = Number.POSITIVE_INFINITY, runtime = DEFAULT_OPTIMIZER_RUNTIME) {
    const explicit = Number(settings.workerCount)
    if (Number.isInteger(explicit) && explicit > 0) {
        return Math.max(1, Math.min(8, explicit))
    }
    const available = typeof runtime.availableParallelism === "function" ? runtime.availableParallelism() : 2
    const runtimeMaxWorkerCount = Math.max(1, Number(runtime.maxWorkerCount ?? 6))
    const maxAvailableWorkers = Math.max(1, Math.min(runtimeMaxWorkerCount, available - 1))
    const estimate = Number(estimatedCombinationCount ?? 0)
    if (estimate < 8_000_000) {
        return Math.min(maxAvailableWorkers, 2)
    }
    if (estimate < 25_000_000) {
        return Math.min(maxAvailableWorkers, 4)
    }
    return maxAvailableWorkers
}

function shouldUseParallelSuperBound(state, input = {}, runtime = DEFAULT_OPTIMIZER_RUNTIME) {
    if (typeof runtime.runParallel !== "function") {
        return false
    }
    if (input._optimizerShard || input._optimizerTask) {
        return false
    }
    if (state.settings.disableParallel === true) {
        return false
    }
    const algorithm = normalizeAlgorithm(state.settings.algorithm)
    const workerCount = configuredWorkerCount(state.settings, state.metrics.estimatedCombinationCount, runtime)
    if (algorithm === "exact-super-bound-parallel") {
        return workerCount > 1
    }
    if (algorithm !== "exact-super-bound") {
        return false
    }
    const threshold = Number(state.settings.parallelThreshold ?? 2_000_000)
    return Number(state.metrics.estimatedCombinationCount ?? 0) >= threshold
        && workerCount > 1
}

const PARALLEL_SUM_METRIC_KEYS = [
    "evaluated",
    "scoredCombinationCount",
    "processedCombinationCount",
    "boundCheckMs",
    "scoreOnlyMs",
    "fullResultMs",
    "taskStateBuildMs",
    "warmupMs",
    "seededTopKAttempts",
    "seedBudgetUsed",
    "skippedDiscBoundChecks",
    "skippedDiscBoundChecksByPolicy",
    "groupBoundChecks",
    "chunkBoundChecks",
    "discBoundChecks",
    "suffixTopKBoundChecks",
    "boundOracleChecks",
    "safeBoundFallbacks",
    "rejectedByMinimums",
    "prunedBySetFeasibility",
    "prunedByUpperBound",
    "upperBoundChecks",
    "prunedBySuperBound",
    "prunedByChunkBound",
    "prunedBySuffixTopKBound",
    "prunedByGlobalCutoff",
    "superBoundChecks",
    "denseScoreCalls",
    "denseScoreMs",
    "denseScoreMsSamples",
    "specializedScoreCalls",
    "specializedScoreFallbacks",
    "objectiveScalarCalls",
    "objectiveScalarPlanCount",
    "objectiveScalarFallbacks",
    "boundCheckMsSamples",
    "suffixFrontierBuildMs",
    "suffixFrontierRawCount",
    "suffixFrontierCompressedCount",
    "suffixFrontierScoreCalls",
    "scratchBufferReuses",
    "vectorScoreCalls",
    "vectorScoreFallbacks",
    "vectorScoreMs",
]

function addParallelMetricSnapshot(target, source) {
    if (!source) {
        return target
    }
    for (const key of PARALLEL_SUM_METRIC_KEYS) {
        target[key] = Number(target[key] ?? 0) + Number(source?.[key] ?? 0)
    }
    target.seededTopKCount = Math.min(
        RESULT_LIMIT,
        Math.max(Number(target.seededTopKCount ?? 0), Number(source?.seededTopKCount ?? 0)),
    )
    target.seedBeamWidth = Math.max(Number(target.seedBeamWidth ?? 0), Number(source?.seedBeamWidth ?? 0))
    if (Array.isArray(source?._seededPlanKeys) && source._seededPlanKeys.length) {
        const mergedKeys = new Set(Array.isArray(target._seededPlanKeys) ? target._seededPlanKeys : [])
        for (const key of source._seededPlanKeys) {
            mergedKeys.add(key)
        }
        target._seededPlanKeys = [...mergedKeys]
        target.seedPlanCount = mergedKeys.size
    } else {
        target.seedPlanCount = Math.max(Number(target.seedPlanCount ?? 0), Number(source?.seedPlanCount ?? 0))
    }
    mergeReleaseBoundDiagnostics(target, source)
    return target
}

function mergeParallelMetricSnapshots(...items) {
    const merged = {}
    for (const item of items) {
        addParallelMetricSnapshot(merged, item)
    }
    return merged
}

function combineParallelMetrics(baseMetrics = {}, workerMetricsList = [], startedAtMs = Date.now(), status = "running", parallelStats = {}) {
    const metrics = {
        ...baseMetrics,
        ...algorithmMetricFields("exact-super-bound-parallel"),
        workerCount: workerMetricsList.length,
        browserWorkerCount: Number(parallelStats.browserWorkerCount ?? baseMetrics.browserWorkerCount ?? 0),
        parallelFallbackReason: parallelStats.parallelFallbackReason ?? baseMetrics.parallelFallbackReason ?? null,
        workerMergeMs: Number(baseMetrics.workerMergeMs ?? 0),
        parallelTaskCount: Number(parallelStats.parallelTaskCount ?? baseMetrics.parallelTaskCount ?? 0),
        completedTaskCount: Number(parallelStats.completedTaskCount ?? baseMetrics.completedTaskCount ?? 0),
        taskStealCount: Number(parallelStats.taskStealCount ?? baseMetrics.taskStealCount ?? 0),
        workerIdleMs: Number(parallelStats.workerIdleMs ?? baseMetrics.workerIdleMs ?? 0),
        workerIdleRatio: Number(parallelStats.workerIdleRatio ?? baseMetrics.workerIdleRatio ?? 0),
        slowestWorkerMs: Number(parallelStats.slowestWorkerMs ?? baseMetrics.slowestWorkerMs ?? 0),
        workerStartupMs: Number(parallelStats.workerStartupMs ?? baseMetrics.workerStartupMs ?? 0),
        taskDispatchMs: Number(parallelStats.taskDispatchMs ?? baseMetrics.taskDispatchMs ?? 0),
        globalCutoffUpdates: Number(parallelStats.globalCutoffUpdates ?? baseMetrics.globalCutoffUpdates ?? 0),
        globalCutoffScore: finiteScoreOrNegativeInfinity(parallelStats.globalCutoffScore ?? baseMetrics.globalCutoffScore),
        parallelPrewarmMs: Number(parallelStats.parallelPrewarmMs ?? baseMetrics.parallelPrewarmMs ?? 0),
        parallelPrewarmCutoffScore: finiteScoreOrNegativeInfinity(parallelStats.parallelPrewarmCutoffScore ?? baseMetrics.parallelPrewarmCutoffScore),
        seedBeamWidth: 0,
    }
    for (const key of PARALLEL_SUM_METRIC_KEYS) {
        metrics[key] = 0
    }
    metrics.seededTopKCount = Math.min(RESULT_LIMIT, Number(baseMetrics.seededTopKCount ?? 0))
    metrics.seedPlanCount = Number(baseMetrics.seedPlanCount ?? 0)
    metrics.seedBeamWidth = Number(baseMetrics.seedBeamWidth ?? 0)
    if (Array.isArray(baseMetrics._seededPlanKeys)) {
        metrics._seededPlanKeys = [...baseMetrics._seededPlanKeys]
    }
    for (const workerMetrics of workerMetricsList) {
        addParallelMetricSnapshot(metrics, workerMetrics)
    }
    metrics.warmupMs = Number(metrics.warmupMs ?? 0) + Number(baseMetrics.warmupMs ?? 0)
    metrics.seededTopKAttempts = Number(metrics.seededTopKAttempts ?? 0) + Number(baseMetrics.seededTopKAttempts ?? 0)
    metrics.seedBudgetUsed = Number(metrics.seedBudgetUsed ?? 0) + Number(baseMetrics.seedBudgetUsed ?? 0)
    metrics.estimatedCombinationCount = Number(baseMetrics.estimatedCombinationCount ?? 0)
    metrics.enumerationPlanCount = Number(baseMetrics.enumerationPlanCount ?? 0)
    metrics.seedPlanCount = Math.min(
        Math.max(0, metrics.enumerationPlanCount),
        Number(metrics.seedPlanCount ?? 0),
    )
    if (metrics._seededPlanKeys !== undefined) {
        delete metrics._seededPlanKeys
    }
    metrics.groupPlanCount = Number(baseMetrics.groupPlanCount ?? 0)
    metrics.processedCombinationCount = processedCombinationCount(metrics)
    const elapsedMs = Math.max(1, Date.now() - startedAtMs)
    if (!metrics.workerIdleRatio && metrics.workerCount > 0) {
        metrics.workerIdleRatio = Math.max(0, Math.min(1, Number(metrics.workerIdleMs ?? 0) / (elapsedMs * metrics.workerCount)))
    }
    metrics.evaluationsPerSecond = metrics.processedCombinationCount / (elapsedMs / 1000)
    metrics.scoredCombinationsPerSecond = Number(metrics.evaluated ?? 0) / (elapsedMs / 1000)
    metrics.boundChecksPerSecond = Number(metrics.superBoundChecks ?? 0) / (elapsedMs / 1000)
    metrics.avgBoundCheckMs = Number(metrics.superBoundChecks ?? 0) > 0
        ? Number(metrics.boundCheckMs ?? 0) / Number(metrics.superBoundChecks ?? 0)
        : 0
    metrics.scoreKernel = workerMetricsList.some(item => item?.scoreKernel === "compiled-dense")
        || baseMetrics.scoreKernel === "compiled-dense"
        ? "compiled-dense"
        : "map"
    metrics.scoreKernelProbeMs = Number(baseMetrics.scoreKernelProbeMs ?? 0)
    metrics.scoreKernelMapProbeMs = Number(baseMetrics.scoreKernelMapProbeMs ?? 0)
    metrics.scoreKernelDenseProbeMs = Number(baseMetrics.scoreKernelDenseProbeMs ?? 0)
    metrics.scoreKernelProbeCount = Number(baseMetrics.scoreKernelProbeCount ?? 0)
    metrics.scoreKernelFallbackReason = metrics.scoreKernel === "compiled-dense"
        ? null
        : baseMetrics.scoreKernelFallbackReason ?? workerMetricsList.find(item => item?.scoreKernelFallbackReason)?.scoreKernelFallbackReason ?? null
    metrics.avgScoreKernelMs = Number(metrics.denseScoreCalls ?? 0) > 0
        ? Number(metrics.denseScoreMs ?? 0) / Number(metrics.denseScoreCalls ?? 1)
        : Number(baseMetrics.avgScoreKernelMs ?? 0)
    if (status === "complete") {
        metrics.processedCombinationCount = metrics.estimatedCombinationCount
    }
    return metrics
}

export function mergeCompletedTask(results, taskResult, globalCutoffScore = Number.NEGATIVE_INFINITY) {
    const cutoff = finiteScoreOrNegativeInfinity(globalCutoffScore)
    const before = results.length >= RESULT_LIMIT ? Number(results.at(-1)?.score ?? -Infinity) : -Infinity
    let hasPriorityVectors = results.some(item => Array.isArray(item?.rankingValues) && item.rankingValues.length > 0)
    for (const item of taskResult?.results ?? []) {
        if (Array.isArray(item?.rankingValues) && item.rankingValues.length > 0) hasPriorityVectors = true
        insertTopResult(results, item)
    }
    if (hasPriorityVectors) return null
    const after = results.length >= RESULT_LIMIT ? Number(results.at(-1)?.score ?? -Infinity) : -Infinity
    return Number.isFinite(after) && after > Math.max(before, cutoff) ? after : null
}

function mergeParallelResults(workerResults = [], settings, metrics, baseState = null, catalog = null) {
    const merged = []
    const startedAt = nowMs()
    for (const result of workerResults) {
        for (const item of result?.results ?? []) {
            insertTopResult(merged, item)
        }
    }
    merged.forEach((result, index) => {
        result.rank = index + 1
    })
    metrics.workerMergeMs = elapsedMsSince(startedAt)
    if (baseState) {
        hydrateOptimizerResults(catalog, baseState, merged, metrics)
    }
    return {
        results: merged,
        settings: {
            ...settings,
            algorithm: "exact-super-bound-parallel",
        },
        metrics,
        error: {
            isError: merged.length === 0,
            reason: merged.length === 0 ? "没有符合限定条件和最小面板要求的驱动盘套装。" : null,
        },
    }
}

async function optimizeDriveDiscsSuperBoundParallelExactAsync(catalog, store, input = {}, options = {}, baseState = null, runtime = DEFAULT_OPTIMIZER_RUNTIME) {
    const state = baseState ?? createOptimizerState(catalog, store, input, { onPrepareProgress: options.onProgress })
    if (state.isEmpty) {
        return finalizeOptimizerResult(state)
    }
    if (typeof runtime.runParallel !== "function") {
        return optimizeDriveDiscsSuperBoundExactAsync(catalog, store, {
            ...input,
            settings: {
                ...(input.settings ?? {}),
                algorithm: "exact-super-bound",
                disableParallel: true,
            },
        }, options, state)
    }

    const requestedWorkerCount = configuredWorkerCount(
        state.settings,
        state.metrics.estimatedCombinationCount,
        runtime,
    )
    const parallelTasks = buildParallelTasks(state, requestedWorkerCount)
    const workerCount = Math.min(requestedWorkerCount, parallelTasks.length || 1)
    if (workerCount <= 1) {
        return optimizeDriveDiscsSuperBoundExactAsync(catalog, store, input, options, state)
    }

    const prewarmStartedAt = nowMs()
    seedTopKCutoffForSuperBound(
        state,
        Number(input.settings?.parallelPrewarmAttempts ?? input.parallelPrewarmAttempts ?? 1024),
        { shouldCancel: options.shouldCancel },
    )
    const parallelPrewarmMs = elapsedMsSince(prewarmStartedAt)
    const parallelPrewarmCutoffScore = finiteScoreOrNegativeInfinity(state.seedCutoffScore)

    return runtime.runParallel({
        catalog,
        store,
        input,
        options,
        state,
        parallelTasks,
        workerCount,
        parallelPrewarmMs,
        parallelPrewarmCutoffScore,
        hooks: {
            OptimizerCancelledError,
            addParallelMetricSnapshot,
            combineParallelMetrics,
            elapsedMsSince,
            finiteScoreOrNegativeInfinity,
            mergeCompletedTask,
            mergeParallelMetricSnapshots,
            mergeParallelResults,
            nowMs,
            percentForMetrics,
            processedCombinationCount,
        },
    })
}

function passesMinimumScoreSummary(summary, state) {
    if (!state.minimumPanelChecks?.length) {
        return true
    }
    if (summary?.outOfCombatPanel) {
        return state.minimumPanelChecks.every(({ stat, minimum }) =>
            meetsPanelMinimum(Number(summary.outOfCombatPanel[stat] ?? 0), minimum)
        )
    }
    if (!summary?.outOfCombatPanelValues) {
        return false
    }
    return state.minimumPanelChecks.every(({ index, minimum }) =>
        index === undefined || meetsPanelMinimum(Number(summary.outOfCombatPanelValues[index]), minimum)
    )
}

function normalizedOptimizationInput(input = {}) {
    const algorithm = normalizeAlgorithm(input.settings?.algorithm ?? input.algorithm ?? "exact-super-bound")
    return {
        ...input,
        settings: {
            ...(input.settings ?? {}),
            algorithm,
        },
    }
}

function createDriveDiscOptimizationJobWithRuntimeSingle(runtime, catalog, store, input = {}, options = {}) {
    const runtimeOptions = {
        ...options,
        yieldControl: options.yieldControl ?? runtime.yieldControl,
    }
    const normalizedInput = normalizedOptimizationInput(input)
    const algorithm = normalizedInput.settings.algorithm
    const prepareStartedAt = nowMs()
    const state = createOptimizerState(catalog, store, normalizedInput, { onPrepareProgress: runtimeOptions.onProgress })
    const metrics = state.result?.metrics ?? state.metrics
    metrics.preparationMs = elapsedMsSince(prepareStartedAt)
    let runStarted = false

    return {
        preview() {
            return previewFromOptimizerState(state)
        },
        async run(runOptions = {}) {
            if (runStarted) {
                throw new Error("Optimization job can only be run once.")
            }
            runStarted = true
            if (runOptions.globalCutoffScore !== null
                && runOptions.globalCutoffScore !== undefined
                && runOptions.globalCutoffScore !== ""
                && Number.isFinite(Number(runOptions.globalCutoffScore))) {
                const incomingCutoff = Number(runOptions.globalCutoffScore)
                if (incomingCutoff > finiteScoreOrNegativeInfinity(state.globalCutoffScore)) {
                    state.globalCutoffScore = incomingCutoff
                }
            }
            if (Array.isArray(runOptions.globalCutoffRankingValues)) {
                updateGlobalCutoffRankingValues(state, runOptions.globalCutoffRankingValues)
            }
            const jobOptions = {
                ...runtimeOptions,
                ...runOptions,
                yieldControl: runOptions.yieldControl ?? runtimeOptions.yieldControl,
            }
            if (algorithm === "exact-legacy") {
                return optimizeDriveDiscsLegacyExactAsync(catalog, store, normalizedInput, jobOptions)
            }
            if (state.isEmpty) {
                const result = finalizeOptimizerResult(state)
                jobOptions.onProgress?.(progressFromState(state, "complete"))
                return result
            }
            if (shouldUseParallelSuperBound(state, normalizedInput, runtime)) {
                return optimizeDriveDiscsSuperBoundParallelExactAsync(catalog, store, normalizedInput, jobOptions, state, runtime)
            }
            if (algorithm === "exact-super-bound-parallel") {
                state.metrics.parallelFallbackReason = typeof runtime.runParallel !== "function"
                    ? "worker-unavailable"
                    : configuredWorkerCount(state.settings, state.metrics.estimatedCombinationCount, runtime) <= 1
                        ? "insufficient-parallelism"
                        : state.settings.disableParallel
                            ? "disabled"
                            : "serial-fallback"
            }
            return optimizeDriveDiscsSuperBoundExactAsync(catalog, store, normalizedInput, jobOptions, state)
        },
    }
}

function decorateSingleFourPieceSetResult(result, fourPieceSetId) {
    if (!result) return result
    result.results = (result.results ?? []).map((item, index) => ({
        ...item,
        rank: index + 1,
        fourPieceSetId,
    }))
    result.settings = {
        ...(result.settings ?? {}),
        fourPieceSetId,
        fourPieceSetIds: [fourPieceSetId],
    }
    const metrics = result.metrics ?? {}
    metrics.fourPieceSetCount = 1
    metrics.completedFourPieceSetCount = result.results.length || result.error?.isError ? 1 : 0
    metrics.fourPieceSets = [{
        fourPieceSetId,
        resultCount: result.results.length,
        error: result.error ?? null,
        metrics: {
            estimatedCombinationCount: Number(metrics.estimatedCombinationCount ?? 0),
            processedCombinationCount: Number(metrics.processedCombinationCount ?? 0),
            evaluated: Number(metrics.evaluated ?? 0),
            elapsedMs: Number(metrics.elapsedMs ?? 0),
        },
    }]
    result.metrics = metrics
    return result
}

function createDriveDiscOptimizationJobWithRuntime(runtime, catalog, store, input = {}, options = {}) {
    const agent = optimizerAgentForInput(catalog, input)
    const fourPieceSetIds = requestedFourPieceSetIds(input, agent)
    if (!fourPieceSetIds.length) {
        throw new Error("必须选择限定 4 件套。")
    }
    if (fourPieceSetIds.length === 1) {
        const fourPieceSetId = fourPieceSetIds[0]
        const childJob = createDriveDiscOptimizationJobWithRuntimeSingle(
            runtime,
            catalog,
            store,
            fourPieceBranchInput(input, fourPieceSetId, fourPieceSetIds),
            options,
        )
        return {
            preview() {
                return decorateSingleFourPieceSetResult(childJob.preview(), fourPieceSetId)
            },
            async run(runOptions = {}) {
                return decorateSingleFourPieceSetResult(await childJob.run(runOptions), fourPieceSetId)
            },
        }
    }
    const startedAtMs = Date.now()
    const preparedBranches = fourPieceSetIds.map(fourPieceSetId => {
        if (options.shouldCancel?.()) {
            throw new OptimizerCancelledError()
        }
        const branchSet = catalog?.driveDiscSetsMap?.get(fourPieceSetId)
        const branchLabel = branchSet ? nameOf(branchSet) : fourPieceSetId
        const prepareStageLabel = `正在准备 ${branchLabel} 分支`
        options.onProgress?.({
            status: "preparing",
            prepareStage: "four-piece-branch",
            prepareStageLabel,
            stage: "four-piece-branch",
            label: prepareStageLabel,
            fourPieceSetId,
            metrics: {
                prepareStage: "four-piece-branch",
                prepareStageLabel,
            },
            percent: 0,
            elapsedMs: Math.max(0, Date.now() - startedAtMs),
            evaluated: 0,
            estimatedCombinationCount: 0,
        })
        const branchInput = fourPieceBranchInput(input, fourPieceSetId, fourPieceSetIds)
        const childJob = createDriveDiscOptimizationJobWithRuntimeSingle(runtime, catalog, store, branchInput, {
            ...options,
            onProgress: undefined,
        })
        return { fourPieceSetId, childJob, result: childJob.preview() }
    })
    const totalEstimatedCombinationCount = preparedBranches.reduce(
        (total, branch) => total + Number(branch.result?.metrics?.estimatedCombinationCount ?? 0),
        0,
    )
    let runStarted = false

    return {
        preview() {
            const combined = combineFourPieceSetResults(preparedBranches, fourPieceSetIds, startedAtMs, "preparing", 0)
            combined.metrics.estimatedCombinationCount = totalEstimatedCombinationCount
            combined.metrics.percent = 0
            combined.results = []
            combined.error = { isError: false, reason: null }
            return combined
        },
        async run(runOptions = {}) {
            if (runStarted) {
                throw new Error("Optimization job can only be run once.")
            }
            runStarted = true
            const combinedOptions = { ...options, ...runOptions }
            const completedBranches = []
            const merged = []
            const disableCrossBranchScalarCutoff = preparedBranches.some(branch =>
                hasActivePriorityObjectives(branch.result?.settings?.objectiveMode, branch.result?.settings?.optimizationPriorities),
            )
            for (const { fourPieceSetId, childJob } of preparedBranches) {
                if (combinedOptions.shouldCancel?.()) {
                    throw new OptimizerCancelledError()
                }
                const globalCutoffScore = !disableCrossBranchScalarCutoff && merged.length >= RESULT_LIMIT ? Number(merged.at(-1)?.score) : null
                const globalCutoffRankingValues = disableCrossBranchScalarCutoff && merged.length >= RESULT_LIMIT
                    ? merged.at(-1)?.rankingValues ?? null
                    : null
                const result = await childJob.run({
                    ...combinedOptions,
                    ...(Number.isFinite(globalCutoffScore) ? { globalCutoffScore } : {}),
                    ...(Array.isArray(globalCutoffRankingValues) ? { globalCutoffRankingValues } : {}),
                    onProgress: progress => {
                        const validProgressResults = (Array.isArray(progress.currentResults) ? progress.currentResults : [])
                            .filter(isValidProvisionalResultRow)
                        const provisionalCompletedBranches = completedBranches.map(branch => ({
                            ...branch,
                            result: {
                                ...(branch.result ?? {}),
                                results: (branch.result?.results ?? []).filter(isValidProvisionalResultRow),
                            },
                        }))
                        const progressBranch = {
                            fourPieceSetId,
                            result: {
                                results: validProgressResults,
                                settings: progress.settings,
                                metrics: progress.metrics,
                                error: { isError: false, reason: null },
                            },
                        }
                        const snapshot = combineFourPieceSetResults(
                            [...provisionalCompletedBranches, progressBranch],
                            fourPieceSetIds,
                            startedAtMs,
                            "running",
                            completedBranches.length,
                        )
                        snapshot.metrics.estimatedCombinationCount = totalEstimatedCombinationCount
                        snapshot.metrics.percent = totalEstimatedCombinationCount > 0
                            ? Math.max(0, Math.min(100,
                                Number(snapshot.metrics.processedCombinationCount ?? 0) / totalEstimatedCombinationCount * 100,
                            ))
                            : 0
                        const currentResults = (snapshot.results ?? [])
                            .filter(isValidProvisionalResultRow)
                            .slice(0, RESULT_LIMIT)
                            .map((item, index) => ({
                                rank: index + 1,
                                score: item.score,
                                ...(Array.isArray(item?.rankingValues) ? { rankingValues: [...item.rankingValues] } : {}),
                                ...(item?.objectiveValues ? { objectiveValues: { ...item.objectiveValues } } : {}),
                                fourPieceSetId: item.fourPieceSetId,
                                driveDiscs: item.driveDiscs ?? [],
                            }))
                        combinedOptions.onProgress?.({
                            status: progress.status === "preparing" ? "preparing" : "running",
                            settings: snapshot.settings,
                            metrics: snapshot.metrics,
                            evaluated: snapshot.metrics.processedCombinationCount,
                            estimatedCombinationCount: totalEstimatedCombinationCount,
                            percent: snapshot.metrics.percent,
                            elapsedMs: snapshot.metrics.elapsedMs,
                            fourPieceSetId,
                            currentResults,
                        })
                    },
                })
                for (const item of result.results ?? []) {
                    insertTopResult(merged, { ...item, fourPieceSetId })
                }
                completedBranches.push({ fourPieceSetId, result })
            }
            // The final branch can request cancellation in its last progress callback.
            if (combinedOptions.shouldCancel?.()) throw new OptimizerCancelledError()
            const combined = combineFourPieceSetResults(completedBranches, fourPieceSetIds, startedAtMs)
            combinedOptions.onProgress?.({
                status: "complete",
                settings: combined.settings,
                metrics: combined.metrics,
                evaluated: combined.metrics.processedCombinationCount,
                estimatedCombinationCount: combined.metrics.estimatedCombinationCount,
                percent: 100,
                elapsedMs: combined.metrics.elapsedMs,
            })
            return combined
        },
    }
}

async function optimizeDriveDiscsAsyncWithRuntime(runtime, catalog, store, input = {}, options = {}) {
    return createDriveDiscOptimizationJobWithRuntime(runtime, catalog, store, input, options).run()
}

export function createDriveDiscOptimizerRuntime(runtime = {}) {
    const configuredRuntime = {
        ...DEFAULT_OPTIMIZER_RUNTIME,
        ...runtime,
    }
    return {
        createJob(catalog, store, input = {}, options = {}) {
            return createDriveDiscOptimizationJobWithRuntime(configuredRuntime, catalog, store, input, options)
        },
        optimizeDriveDiscsAsync(catalog, store, input = {}, options = {}) {
            return optimizeDriveDiscsAsyncWithRuntime(configuredRuntime, catalog, store, input, options)
        },
    }
}

export function previewDriveDiscOptimization(catalog, store, input = {}, options = {}) {
    return createDriveDiscOptimizationJobWithRuntime(DEFAULT_OPTIMIZER_RUNTIME, catalog, store, input, options).preview()
}

export async function optimizeDriveDiscsAsync(catalog, store, input = {}, options = {}) {
    return optimizeDriveDiscsAsyncWithRuntime(DEFAULT_OPTIMIZER_RUNTIME, catalog, store, input, options)
}
