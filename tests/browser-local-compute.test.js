import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"

import { calculateInCombatPanel as backendCalculateInCombatPanel, loadCalculatorContext } from "../backend/calculator.js"
import { optimizeDriveDiscsAsync as backendOptimizeDriveDiscsAsync, previewDriveDiscOptimization as backendPreviewDriveDiscOptimization } from "../backend/driveDiscOptimizer.js"
import { calculateInCombatPanel as browserCalculateInCombatPanel, normalizeCatalog, toWireCatalog } from "../core/calculator-core.js"
import { analyzeDriveDiscStatDiffs, analyzeDriveDiscStatGains, analyzeDriveDiscSubstats } from "../core/driveDiscAnalysis-core.js"
import { createDriveDiscOptimizerRuntime, previewDriveDiscOptimization as browserPreviewDriveDiscOptimization } from "../core/driveDiscOptimizer-core.js"
import { evaluateLuminescence } from "../core/luminescence.js"
import {
    FROZEN_DAN_LUMINESCENCE_DAMAGE_SHARE_PCT,
    FROZEN_DAN_LUMINESCENCE_EVENT,
    FROZEN_DAN_TEAMMATE_ATTACK,
    fixedDanLuminescenceInput,
} from "./luminescence-cross-path-fixture.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
// Node uses the loaded catalog. The browser receives JSON without indexes,
// then reconstructs them. Compare the boundary, not two aliases of one function.
const serverCatalog = await loadCalculatorContext(rootDir)
const wire = JSON.parse(JSON.stringify(toWireCatalog(serverCatalog)))
assert.ok(!("agentsMap" in wire))
const catalog = normalizeCatalog(wire)
assert.notEqual(catalog.agentsMap, serverCatalog.agentsMap)
assert.deepEqual([...catalog.agentsMap.keys()], [...serverCatalog.agentsMap.keys()])
const exampleInput = catalog.examples.yeShunguang.input

function disc(id, setId, partition, mainStat, subStats = []) {
    return {
        id,
        ownerId: "default",
        setId,
        setName: catalog.driveDiscSetsMap.get(setId)?.name?.zhCN ?? setId,
        partition,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        locked: false,
        equippedBy: null,
        mainStat: {
            ...mainStat,
            mode: mainStat.mode ?? "flat",
            label: mainStat.stat,
        },
        subStats: subStats.map(stat => ({
            ...stat,
            mode: stat.mode ?? "flat",
            label: stat.stat,
        })),
        source: {
            type: "test",
            sequence: Number(id.replace(/\D/g, "")) || 999,
        },
    }
}

const fourSet = "woodpecker_electro"
const twoSet = "hormone_punk"
const slotMain = {
    1: { stat: "hpFlat", value: 2200 },
    2: { stat: "atkFlat", value: 316 },
    3: { stat: "defFlat", value: 184 },
    4: { stat: "critRate", value: 24, mode: "pct" },
    5: { stat: "physicalDmg", value: 30, mode: "pct" },
    6: { stat: "atkPct", value: 30, mode: "pct" },
}
const store = {
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "默认用户" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: [
        ...[1, 2, 3, 4, 5, 6].map(slot => disc(`f${slot}`, fourSet, slot, slotMain[slot], [
            { stat: "critRate", value: slot === 4 ? 2.4 : 4.8, mode: "pct" },
            { stat: "critDmg", value: 9.6 + slot, mode: "pct" },
            { stat: "atkPct", value: 3 + slot, mode: "pct" },
        ])),
        ...[1, 2, 3, 4, 5, 6].map(slot => disc(`h${slot}`, twoSet, slot, slotMain[slot], [
            { stat: "critRate", value: 2.4, mode: "pct" },
            { stat: "critDmg", value: 4.8 + slot, mode: "pct" },
            { stat: "atkPct", value: 6, mode: "pct" },
        ])),
    ],
}

const payload = {
    ...exampleInput,
    driveDiscs: store.driveDiscs.slice(0, 6),
    combatBuffs: {
        activeBuffIds: ["buff_h2r7x5p1kd"],
    },
    damage: {
        selectedEventId: "direct-hit",
        events: [
            {
                id: "direct-hit",
                kind: "direct",
                label: "Direct Hit",
                skillMultiplier: 100,
                critMode: "expected",
                count: 1,
            },
        ],
    },
}
const optimizerInput = {
    ...payload,
    driveDiscs: [],
    settings: {
        objective: "damage",
        fourPieceSetId: fourSet,
        twoPieceSetId: twoSet,
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
    },
}

const browserPayloadResult = browserCalculateInCombatPanel(catalog, payload)
const backendPayloadResult = backendCalculateInCombatPanel(serverCatalog, payload)
assert.deepEqual(
    browserPayloadResult,
    backendPayloadResult,
    "Browser damage core should match backend damage calculation.",
)
const lingduPayload = {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: ["field.defense_v5.v3_0.p3.lingdu_xingdong"] },
    damage: {
        selectedEventId: "lingdu-basic",
        events: [{
            id: "lingdu-basic",
            kind: "direct",
            critMode: "expected",
            count: 1,
            skillRef: {
                agentSkillId: "hoshimi_miyabi",
                categoryId: "basic",
                moveId: "frost_moon",
                rowId: "charge_3",
                level: 12,
            },
        }],
    },
}
const browserLingduResult = browserCalculateInCombatPanel(catalog, lingduPayload)
const backendLingduResult = backendCalculateInCombatPanel(serverCatalog, lingduPayload)
assert.deepEqual(browserLingduResult, backendLingduResult, "Browser targeted CRIT DMG should match backend calculation.")
const currentSkillLevelPayload = {
    ...lingduPayload,
    damage: {
        ...lingduPayload.damage,
        skillLevelsByCategory: { basic: 1 },
    },
}
const browserCurrentSkillLevel = browserCalculateInCombatPanel(catalog, currentSkillLevelPayload)
const backendCurrentSkillLevel = backendCalculateInCombatPanel(serverCatalog, currentSkillLevelPayload)
assert.deepEqual(browserCurrentSkillLevel, backendCurrentSkillLevel, "Browser current skill levels should match backend calculation.")
assert.equal(browserCurrentSkillLevel.damage.input.skillSource?.level, 1, "Browser calculation should override the stored skill level snapshot.")
assert.ok(browserLingduResult.damage.finalDamage > browserCurrentSkillLevel.damage.finalDamage, "A higher current skill level should produce higher browser-local damage.")
const browserPayloadWithoutLingdu = browserCalculateInCombatPanel(catalog, {
    ...lingduPayload,
    combatBuffs: { activeBuffIds: [] },
})
assert.ok(
    Math.abs(
        browserLingduResult.damage.multipliers.critDmg
            - browserPayloadWithoutLingdu.damage.multipliers.critDmg
            - 0.35
    ) < 1e-9,
    "Browser calculation should add 35% skill-targeted CRIT DMG",
)

const aliceMasteryDiscs = [
    disc("alice-p1", "phaethons_melody", 1, { stat: "hpFlat", value: 0 }),
    disc("alice-p2", "phaethons_melody", 2, { stat: "atkFlat", value: 0 }),
    disc("alice-f3", "fanged_metal", 3, { stat: "defFlat", value: 0 }),
    disc("alice-f4", "fanged_metal", 4, { stat: "anomalyProficiency", value: 0 }),
    disc("alice-f5", "fanged_metal", 5, { stat: "physicalDmg", value: 0, mode: "pct" }),
    disc("alice-f6", "fanged_metal", 6, { stat: "anomalyMastery", value: 30, mode: "pct" }),
]
const alicePayload = {
    agentId: "alice_thymefield",
    coreSkillLevel: "F",
    wEngineId: "tenfold_starforge",
    wEngineModificationLevel: 1,
    driveDiscs: aliceMasteryDiscs,
    combatBuffs: { activeBuffIds: ["agent:alice_thymefield.additionalAbility"] },
    damage: catalog.agentsMap.get("alice_thymefield").defaultCalculationConfig,
}
const browserAlice = browserCalculateInCombatPanel(catalog, alicePayload)
const backendAlice = backendCalculateInCombatPanel(serverCatalog, alicePayload)
assert.deepEqual(browserAlice, backendAlice, "Browser Alice mastery calculation should match backend.")
assert.equal(browserAlice.outOfCombat.panel.anomalyMastery, 195.96)
assert.equal(browserAlice.inCombat.panel.anomalyProficiency, 206)

const remielleTeammatePayload = {
    ...alicePayload,
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: ["remielle_dan.core_passive.alienation"],
        runtimeInputs: {
            "remielle_dan.core_passive.alienation": {
                parameters: { anomalyAgentCount: 2 },
                effects: { remielle_dan_core_ap_alienation: { sourceValue: 450 } },
            },
        },
    },
    damage: {
        selectedEventId: "remielle-assault",
        events: [{ id: "remielle-assault", kind: "anomaly", anomalyEffect: "assault", stunned: false }],
    },
}
const browserRemielleTeammate = browserCalculateInCombatPanel(catalog, remielleTeammatePayload)
const backendRemielleTeammate = backendCalculateInCombatPanel(serverCatalog, remielleTeammatePayload)
assert.deepEqual(browserRemielleTeammate, backendRemielleTeammate,
    "Browser-local Remielle teammate runtime should match the backend wrapper.")
assert.equal(browserRemielleTeammate.damage.multipliers.alienation, 1.09)

const fixedDanInput = fixedDanLuminescenceInput()
const browserFixedDan = browserCalculateInCombatPanel(catalog, fixedDanInput)
const backendFixedDan = backendCalculateInCombatPanel(serverCatalog, fixedDanInput)
assert.deepEqual(browserFixedDan, backendFixedDan, "Browser-local Dan Luminescence should match the backend core wrapper.")
const browserFixedDanEvent = browserFixedDan.damage.events[0]
const fixedDanCoreEvaluation = evaluateLuminescence(browserFixedDanEvent.input)
assert.ok(
    Math.abs(browserFixedDanEvent.finalDamage - fixedDanCoreEvaluation.score) <= 1e-9,
    "Browser-local Dan Luminescence should equal the shared formula core within floating-point tolerance.",
)
assert.equal(browserFixedDanEvent.objectiveKind, "luminescenceTeamScore")
assert.equal(browserFixedDanEvent.scoreSuffix, "× k")
assert.equal(browserFixedDan.damage.objectiveKind, "luminescenceTeamScore")
assert.equal(browserFixedDan.damage.scoreSuffix, "× k")
assert.equal(browserFixedDanEvent.input.teammateAttack, FROZEN_DAN_TEAMMATE_ATTACK)
assert.equal(browserFixedDanEvent.input.luminescenceDamageSharePct, FROZEN_DAN_LUMINESCENCE_DAMAGE_SHARE_PCT)
for (const legacyKey of [
    "records",
    "T",
    "B",
    "k",
    "moveRef",
    "resistanceMode",
    "referenceAnomalyProficiency",
    "referenceLuminescenceDamageMultiplier",
]) {
    assert.equal(
        legacyKey in browserFixedDanEvent.input,
        false,
        `Browser-local score input must not retain ${legacyKey}.`,
    )
}
assert.deepEqual(FROZEN_DAN_LUMINESCENCE_EVENT, {
    id: "remielle-fixed-cross-path-luminescence",
    kind: "anomaly",
    settlementType: "luminescence",
    triggerActorRef: { agentId: "remielle_dan" },
    teammateAttack: 2345,
    luminescenceDamageSharePct: 50,
})

const danWorkerRuntime = createDriveDiscOptimizerRuntime({
    availableParallelism: () => 1,
    yieldControl: async () => {},
})
const danWorkerInput = structuredClone({
    ...fixedDanInput,
    settings: {
        objective: "damage",
        fourPieceSetId: fourSet,
        twoPieceSetId: twoSet,
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
        mainStatLimits: {
            4: ["critRate"],
            5: ["physicalDmg"],
            6: ["atkPct"],
        },
    },
})
const danWorkerResult = await danWorkerRuntime.optimizeDriveDiscsAsync(catalog, store, danWorkerInput)
assert.ok(danWorkerResult.results.length > 0, "Browser Worker runtime should produce a Dan Luminescence result.")
const danWorkerWinner = danWorkerResult.results[0]
const danWorkerCoreResult = browserCalculateInCombatPanel(catalog, {
    ...fixedDanInput,
    driveDiscs: danWorkerWinner.driveDiscs,
})
assert.equal(
    danWorkerWinner.data.damage.finalDamage,
    danWorkerCoreResult.damage.finalDamage,
    "Browser Worker Dan Luminescence score should equal direct shared-core calculation exactly.",
)
assert.equal(danWorkerWinner.data.damage.objectiveKind, "luminescenceTeamScore")
assert.equal(danWorkerWinner.data.damage.scoreSuffix, "× k")
const danWorkerEventInput = danWorkerWinner.data.damage.events[0].input
assert.equal(danWorkerEventInput.teammateAttack, FROZEN_DAN_TEAMMATE_ATTACK)
assert.equal(danWorkerEventInput.luminescenceDamageSharePct, FROZEN_DAN_LUMINESCENCE_DAMAGE_SHARE_PCT)
assert.equal("records" in danWorkerEventInput, false)
assert.equal("B" in danWorkerEventInput, false)
assert.equal("k" in danWorkerEventInput, false)
assert.equal("referenceAnomalyProficiency" in danWorkerEventInput, false)
assert.equal("referenceLuminescenceDamageMultiplier" in danWorkerEventInput, false)

const vivianSet = "phaethons_melody"
const vivianTwoSet = "freedom_blues"
const vivianWorkerMainBySlot = {
    1: { stat: "hpFlat", value: 2200 },
    2: { stat: "atkFlat", value: 316 },
    3: { stat: "defFlat", value: 184 },
    4: { stat: "anomalyProficiency", value: 92 },
    5: { stat: "etherDmg", value: 30, mode: "pct" },
    6: { stat: "anomalyMastery", value: 30, mode: "pct" },
}
const vivianWorkerStore = {
    ...store,
    driveDiscs: [vivianSet, vivianTwoSet].flatMap((setId, setIndex) =>
        [1, 2, 3, 4, 5, 6].flatMap(slot => [
            disc(`vivian-worker-${setIndex}-${slot}-atk`, setId, slot, vivianWorkerMainBySlot[slot], [
                { stat: "atkPct", value: 3 + slot + setIndex, mode: "pct" },
            ]),
            disc(`vivian-worker-${setIndex}-${slot}-release`, setId, slot, vivianWorkerMainBySlot[slot], [
                { stat: "atkPct", value: 3 + slot + setIndex, mode: "pct" },
                slot === 4
                    ? { stat: "penRatio", value: 6 + slot + setIndex, mode: "pct" }
                    : { stat: "anomalyProficiency", value: 9 * (slot + setIndex + 1) },
            ]),
        ]),
    ),
}
const vivianReleaseEvent = {
    id: "vivian-worker-release",
    kind: "anomaly",
    settlementType: "release",
    anomalyEffect: "corruption",
    count: 1,
    stunned: true,
    triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
    anomalySource: { actorRef: { agentId: "vivian" } },
}
const vivianWorkerInput = {
    agentId: "vivian",
    coreSkillLevel: "F",
    cinemaLevel: 2,
    wEngineId: "zzz_wiki_1277",
    wEngineModificationLevel: 1,
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: [
            "agent:vivian.additionalAbility",
            "wEngine:zzz_wiki_1277.self",
            "agent:vivian.cinema.2",
        ],
    },
    damage: {
        mode: "anomaly",
        selectedEventId: vivianReleaseEvent.id,
        events: [vivianReleaseEvent],
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: { ether: 0 },
        },
    },
    settings: {
        objective: "damage",
        algorithm: "exact-super-bound",
        fourPieceSetId: vivianSet,
        twoPieceSetId: vivianTwoSet,
        enableUpperBoundPruning: true,
        disableParallel: true,
        mainStatLimits: catalog.agentsMap.get("vivian").preferredDriveDiscs.mainStatLimits,
    },
}
const vivianWorkerRuntime = createDriveDiscOptimizerRuntime({
    availableParallelism: () => 1,
    yieldControl: async () => {},
})
const vivianWorkerResult = await vivianWorkerRuntime.optimizeDriveDiscsAsync(
    catalog,
    vivianWorkerStore,
    vivianWorkerInput,
)
const vivianWorkerLegacyResult = await vivianWorkerRuntime.optimizeDriveDiscsAsync(
    catalog,
    vivianWorkerStore,
    {
        ...vivianWorkerInput,
        settings: {
            ...vivianWorkerInput.settings,
            algorithm: "exact-legacy",
            enableUpperBoundPruning: false,
        },
    },
)
assert.equal(vivianWorkerResult.results.length, 10,
    "Browser Worker Vivian multi-candidate fixture should produce a full Top 10.")
assert.equal(vivianWorkerResult.metrics.strictExact, true)
assert.deepEqual(vivianWorkerResult.metrics.candidateCountsBySlot,
    { 1: 4, 2: 4, 3: 4, 4: 4, 5: 4, 6: 4 },
    "Browser Worker strict optimization should retain both dominated and dominating legal candidates.")
assert.equal(vivianWorkerResult.metrics.estimatedCombinationCount, 960,
    "Browser Worker estimate should cover the complete legal 4+2 candidate space.")
assert.equal(vivianWorkerLegacyResult.metrics.estimatedCombinationCount, 960,
    "Browser Worker legacy estimate should cover the same complete legal candidate space.")
assert.ok(Number(vivianWorkerResult.metrics.superBoundChecks ?? 0) > 0,
    "Browser Worker Vivian fixture should execute Release interval-bound checks.")
assert.ok(Number(vivianWorkerResult.metrics.prunedBySuperBound ?? 0) > 0,
    "Browser Worker Vivian fixture should prune at least one legal loadout.")
assert.ok(
    Number(vivianWorkerResult.metrics.scoredCombinationCount ?? 0)
        < Number(vivianWorkerResult.metrics.estimatedCombinationCount ?? 0),
    "Browser Worker Vivian fixture should score fewer loadouts than exhaustive enumeration.",
)
assert.equal(
    Number(vivianWorkerResult.metrics.scoredCombinationCount ?? 0)
        + Number(vivianWorkerResult.metrics.prunedBySuperBound ?? 0),
    Number(vivianWorkerResult.metrics.estimatedCombinationCount ?? 0),
    "Browser Worker Vivian scored and pruned loadouts should account for the full search space.",
)
assert.deepEqual(
    vivianWorkerResult.results.map(result => result.driveDiscs.map(item => item.id)),
    vivianWorkerLegacyResult.results.map(result => result.driveDiscs.map(item => item.id)),
    "Browser Worker Vivian Release Top 10 IDs should match exact legacy enumeration.",
)
assert.deepEqual(
    vivianWorkerResult.results.map(result => result.score),
    vivianWorkerLegacyResult.results.map(result => result.score),
    "Browser Worker Vivian Release Top 10 scores should match exact legacy enumeration.",
)
for (const vivianWorkerItem of vivianWorkerResult.results) {
    const vivianWorkerCoreResult = browserCalculateInCombatPanel(catalog, {
        ...vivianWorkerInput,
        driveDiscs: vivianWorkerItem.driveDiscs,
        combatBuffs: {
            ...vivianWorkerInput.combatBuffs,
            activeBuffIds: [
                ...vivianWorkerInput.combatBuffs.activeBuffIds,
                `driveDisc4pc:${vivianWorkerItem.fourPieceSetId}.self`,
            ],
        },
    })
    assert.equal(
        Math.abs(vivianWorkerItem.score - vivianWorkerCoreResult.damage.totalFinalDamage) <= 1e-9,
        true,
        "Every Browser Worker Vivian Top 10 score should equal direct shared-core calculation within floating-point tolerance.",
    )
    assert.equal(vivianWorkerItem.data.damage.events[0].multipliers.releaseProficiencyYieldFactor, 1.3)
    assert.equal(vivianWorkerCoreResult.damage.events[0].multipliers.releaseProficiencyYieldFactor, 1.3)
}
assert.equal(vivianWorkerLegacyResult.metrics.strictExact, true)
assert.equal(
    Number(vivianWorkerLegacyResult.metrics.scoredCombinationCount ?? 0),
    Number(vivianWorkerLegacyResult.metrics.estimatedCombinationCount ?? 0),
    "Vivian exact legacy control should enumerate every legal loadout.",
)

assert.deepEqual(
    analyzeDriveDiscSubstats(catalog, payload),
    analyzeDriveDiscSubstats(serverCatalog, payload),
    "Browser drive-disc substat analysis should survive catalog serialization.",
)

assert.deepEqual(
    analyzeDriveDiscStatGains(catalog, payload),
    analyzeDriveDiscStatGains(serverCatalog, payload),
    "Browser drive-disc gain analysis should survive catalog serialization.",
)

assert.deepEqual(
    analyzeDriveDiscStatDiffs(catalog, payload),
    analyzeDriveDiscStatDiffs(serverCatalog, payload),
    "Browser drive-disc difference analysis should survive catalog serialization.",
)

const browserPreview = browserPreviewDriveDiscOptimization(catalog, store, optimizerInput)
const backendPreview = backendPreviewDriveDiscOptimization(serverCatalog, store, optimizerInput)
assert.equal(browserPreview.metrics.algorithmId, backendPreview.metrics.algorithmId)
assert.equal(browserPreview.metrics.estimatedCombinationCount, backendPreview.metrics.estimatedCombinationCount)
assert.deepEqual(browserPreview.metrics.candidateCountsBySlot, backendPreview.metrics.candidateCountsBySlot)
assert.deepEqual(browserPreview.settings.mainStatLimits, backendPreview.settings.mainStatLimits)

const backendOptimized = await backendOptimizeDriveDiscsAsync(serverCatalog, store, optimizerInput, {
    chunkSize: 2,
    progressIntervalMs: 0,
    yieldIntervalMs: 0,
})
const originalSetImmediate = globalThis.setImmediate
let browserOptimized
let browserYieldCount = 0
try {
    globalThis.setImmediate = undefined
    const browserRuntime = createDriveDiscOptimizerRuntime({
        availableParallelism: () => 1,
        yieldControl: async () => {
            browserYieldCount += 1
        },
    })
    const preparedJob = browserRuntime.createJob(catalog, store, optimizerInput)
    const preparedPreview = preparedJob.preview()
    assert.equal(preparedPreview.metrics.estimatedCombinationCount, browserPreview.metrics.estimatedCombinationCount)
    browserOptimized = await preparedJob.run({
        chunkSize: 2,
        progressIntervalMs: 0,
        yieldIntervalMs: 0,
    })
    assert.equal(browserOptimized.metrics, preparedPreview.metrics, "Prepared preview and run should share one metrics object.")
    await assert.rejects(() => preparedJob.run(), /only be run once/)
} finally {
    globalThis.setImmediate = originalSetImmediate
}

assert.ok(browserYieldCount > 0, "Browser optimizer should use the injected event-loop yield adapter.")
assert.equal(browserOptimized.results.length, 10)
assert.equal(backendOptimized.results.length, 10)

assert.deepEqual(
    browserOptimized.results.slice(0, 10).map(result => result.driveDiscs.map(disc => disc.id)),
    backendOptimized.results.slice(0, 10).map(result => result.driveDiscs.map(disc => disc.id)),
    "Browser optimizer top 10 drive-disc IDs should match backend.",
)
assert.deepEqual(
    browserOptimized.results.slice(0, 10).map(result => result.score),
    backendOptimized.results.slice(0, 10).map(result => result.score),
    "Browser optimizer top 10 scores should match backend.",
)

const fallbackRuntime = createDriveDiscOptimizerRuntime({
    availableParallelism: () => 1,
    yieldControl: async () => {},
    runParallel: null,
})
const fallbackOptimized = await fallbackRuntime.optimizeDriveDiscsAsync(catalog, store, {
    ...optimizerInput,
    settings: {
        ...optimizerInput.settings,
        algorithm: "exact-super-bound-parallel",
    },
}, {
    chunkSize: 2,
    progressIntervalMs: 0,
    yieldIntervalMs: 0,
})
assert.equal(fallbackOptimized.metrics.parallelFallbackReason, "worker-unavailable")
assert.deepEqual(
    fallbackOptimized.results.slice(0, 10).map(result => result.driveDiscs.map(disc => disc.id)),
    browserOptimized.results.slice(0, 10).map(result => result.driveDiscs.map(disc => disc.id)),
    "Browser optimizer should preserve exact results when parallel workers are unavailable.",
)

// Compare the browser optimizer against exhaustive scoring with independent
// flat DEF values. Reuse the catalog while increasing and then lowering cinema.
for (const [cinema, defense] of [[3, 1075], [6, 1150], [2, 1000]]) {
    const robinInput = {
        agentId: "claret", agentLevel: 60, coreSkillLevel: "F", cinemaLevel: 0,
        wEngineId: "zzz_wiki_2188", driveDiscs: [],
        combatBuffs: {
            activeBuffIds: ["robin.special.guardian_aria", "robin.core_guardian_aria_beat"],
            teammateCinemaLevels: { robin: cinema },
        },
        damage: {
            selectedEventId: "sharp",
            events: [{ id: "sharp", kind: "sharp", damageElement: "electric", skillMultiplier: 500, critMode: "expected", count: 1 }],
        },
        settings: { ...optimizerInput.settings, mainStatLimits: { 4: [], 5: [], 6: [] } },
    }
    const actual = await fallbackRuntime.optimizeDriveDiscsAsync(catalog, store, robinInput)
    const reference = await backendOptimizeDriveDiscsAsync(serverCatalog, store, {
        ...robinInput,
        combatBuffs: { activeBuffIds: [], manualStats: [{ stat: "defFlat", value: defense, mode: "flat" }] },
        settings: { ...robinInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    assert.equal(actual.results.length, 10)
    assert.deepEqual(actual.results.map(row => row.driveDiscIdsBySlot), reference.results.map(row => row.driveDiscIdsBySlot))
    actual.results.forEach((row, index) => {
        assert.ok(Math.abs(row.score - reference.results[index].score) < 1e-6, `Robin C${cinema} rank ${index + 1} DEF +${defense}`)
    })
}

// Independent maxed-skill snapshots for the browser worker. Mix tiers and
// compare the exact ranking against exhaustive search with manual stats.
for (const [astraCinema, partner, partnerCinema, dmg, crit, sheer] of [
    [3, "lucia_elowen", 6, 22, 28, 996],
    [6, "remielle_dan", 3, 24 + 21, 31, 0],
    [0, "lucia_elowen", 0, 20, 25, 900],
]) {
    const req = {
        agentId: "yixuan", agentLevel: 60, coreSkillLevel: "F", cinemaLevel: 0,
        wEngineId: "zzz_wiki_1342", driveDiscs: [],
        combatBuffs: {
            activeBuffIds: ["yaojiayin.special_aria_buff", partner === "lucia_elowen"
                ? "lucia_elowen.ex_special_darkbreaker_sheer_force" : "remielle_dan.special.timeflow_hymn"],
            teammateCinemaLevels: { yaojiayin: astraCinema, [partner]: partnerCinema },
        },
        damage: {
            selectedEventId: "sheer",
            events: [{ id: "sheer", kind: "sheer", damageElement: "ether", skillMultiplier: 500, critMode: "expected", count: 1 }],
        },
        settings: { ...optimizerInput.settings, mainStatLimits: { 4: [], 5: [], 6: [] } },
    }
    const actual = await fallbackRuntime.optimizeDriveDiscsAsync(catalog, store, req)
    const reference = await backendOptimizeDriveDiscsAsync(serverCatalog, store, {
        ...req,
        combatBuffs: { activeBuffIds: [], manualStats: [
            { stat: "dmgBonus", value: dmg, mode: "flat" },
            { stat: "critDmg", value: crit, mode: "flat" },
            { stat: "sheerForceFlat", value: sheer, mode: "flat" },
        ] },
        settings: { ...req.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    assert.equal(actual.results.length, 10)
    assert.deepEqual(actual.results.map(row => row.driveDiscIdsBySlot), reference.results.map(row => row.driveDiscIdsBySlot))
    actual.results.forEach((row, i) => assert.ok(Math.abs(row.score - reference.results[i].score) < 1e-6,
        `Astra C${astraCinema} and ${partner} C${partnerCinema}, rank ${i + 1}`))
}

const lingduOptimizerInput = {
    ...lingduPayload,
    driveDiscs: [],
    settings: {
        objective: "damage",
        fourPieceSetId: fourSet,
        twoPieceSetId: twoSet,
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
    },
}
const backendLingduOptimized = await backendOptimizeDriveDiscsAsync(serverCatalog, store, lingduOptimizerInput)
const browserLingduRuntime = createDriveDiscOptimizerRuntime({
    availableParallelism: () => 1,
    yieldControl: async () => {},
})
const browserLingduOptimized = await browserLingduRuntime.optimizeDriveDiscsAsync(catalog, store, lingduOptimizerInput)
assert.deepEqual(
    browserLingduOptimized.results.map(result => result.driveDiscs.map(item => item.id)),
    backendLingduOptimized.results.map(result => result.driveDiscs.map(item => item.id)),
    "Browser and backend optimizers should rank the same discs with skill-targeted CRIT DMG.",
)
assert.deepEqual(
    browserLingduOptimized.results.map(result => result.score),
    backendLingduOptimized.results.map(result => result.score),
    "Browser and backend optimizer scores should match with skill-targeted CRIT DMG.",
)

const aliceFourSet = "fanged_metal"
const aliceTwoSet = "phaethons_melody"
const aliceOptimizerSlotMain = {
    1: { stat: "hpFlat", value: 2200 },
    2: { stat: "atkFlat", value: 316 },
    3: { stat: "defFlat", value: 184 },
    4: { stat: "anomalyProficiency", value: 92 },
}
const aliceOptimizerStore = {
    ...store,
    driveDiscs: [
        ...[1, 2, 3, 4].flatMap(slot => [
            disc(`browser-alice-ap-${slot}`, aliceFourSet, slot, aliceOptimizerSlotMain[slot], [
                { stat: "anomalyProficiency", value: 9 },
            ]),
            disc(`browser-alice-atk-${slot}`, aliceFourSet, slot, aliceOptimizerSlotMain[slot], [
                { stat: "atkPct", value: 6, mode: "pct" },
            ]),
        ]),
        disc("browser-alice-physical-5", aliceTwoSet, 5, { stat: "physicalDmg", value: 30, mode: "pct" }),
        disc("browser-alice-mastery-6", aliceTwoSet, 6, { stat: "anomalyMastery", value: 30, mode: "pct" }),
        disc("browser-alice-atk-6", aliceTwoSet, 6, { stat: "atkPct", value: 30, mode: "pct" }),
    ],
}
const aliceOptimizerInput = {
    agentId: "alice_thymefield",
    coreSkillLevel: "F",
    wEngineId: "tenfold_starforge",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: [
            "agent:alice_thymefield.corePassive",
            "agent:alice_thymefield.additionalAbility",
            "remielle_dan.core_passive.alienation",
        ],
        runtimeInputs: {
            "remielle_dan.core_passive.alienation": {
                parameters: { anomalyAgentCount: 3 },
                effects: { remielle_dan_core_ap_alienation: { sourceValue: 450 } },
            },
        },
    },
    damage: catalog.agentsMap.get("alice_thymefield").defaultCalculationConfig,
    settings: {
        objective: "damage",
        fourPieceSetId: aliceFourSet,
        twoPieceSetId: aliceTwoSet,
        mainStatLimits: { 6: ["anomalyMastery", "atkPct"] },
        algorithm: "exact-super-bound",
    },
}
const backendAliceOptimized = await backendOptimizeDriveDiscsAsync(serverCatalog, aliceOptimizerStore, aliceOptimizerInput)
const aliceBrowserRuntime = createDriveDiscOptimizerRuntime({
    availableParallelism: () => 1,
    yieldControl: async () => {},
})
const browserAliceOptimized = await aliceBrowserRuntime.optimizeDriveDiscsAsync(catalog, aliceOptimizerStore, aliceOptimizerInput)
assert.equal(browserAliceOptimized.results.length, 10, "Browser Alice optimizer fixture should return a full Top 10.")
assert.deepEqual(
    browserAliceOptimized.results.map(result => result.driveDiscs.map(item => item.id)),
    backendAliceOptimized.results.map(result => result.driveDiscs.map(item => item.id)),
    "Browser Alice optimizer Top 10 IDs should match backend.",
)
assert.deepEqual(
    browserAliceOptimized.results.map(result => result.score),
    backendAliceOptimized.results.map(result => result.score),
    "Browser Alice optimizer Top 10 scores should match backend.",
)
assert.equal(
    browserAliceOptimized.results[0].driveDiscs.find(item => Number(item.partition) === 6)?.mainStat?.stat,
    "anomalyMastery",
)
assert.equal(browserAliceOptimized.results[0].data.outOfCombat.panel.anomalyMastery, 195.96)

const fioniAgent = catalog.agentsMap.get("fioni")
const fioniFourSet = "freedom_blues"
const fioniTwoSet = "phaethons_melody"
const fioniOptimizerSlotMain = {
    1: { stat: "hpFlat", value: 2200 },
    2: { stat: "atkFlat", value: 316 },
    3: { stat: "defFlat", value: 184 },
    4: { stat: "anomalyProficiency", value: 92 },
    5: { stat: "fireDmg", value: 30, mode: "pct" },
    6: { stat: "atkPct", value: 30, mode: "pct" },
}
const fioniWorkerStore = {
    ...store,
    driveDiscs: [fioniFourSet, fioniTwoSet].flatMap((setId, setIndex) =>
        [1, 2, 3, 4, 5, 6].flatMap(slot => [0, 1].map(variant => {
            const mainStat = slot === 6 && variant
                ? { stat: "anomalyMastery", value: 30, mode: "pct" }
                : fioniOptimizerSlotMain[slot]
            return disc(
                `browser-fioni-${setIndex}-${slot}-${variant}`,
                setId,
                slot,
                mainStat,
                [
                    { stat: "atkPct", value: 3 + slot + setIndex, mode: "pct" },
                    { stat: "penFlat", value: 6 + slot },
                    { stat: "anomalyProficiency", value: 9 + slot },
                ].filter(stat => stat.stat !== mainStat.stat),
            )
        })),
    ),
}
const fioniReleaseEvent = structuredClone(fioniAgent.defaultCalculationConfig.events[0])
const fioniWorkerInput = {
    agentId: "fioni",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    wEngineId: "zzz_wiki_154",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: [
            "agent:fioni.corePassive",
            "agent:fioni.additionalAbility",
            "agent:fioni.skill.release_crit_dmg",
            `driveDisc4pc:${fioniFourSet}.self`,
        ],
    },
    damage: {
        mode: "anomaly",
        selectedEventId: fioniReleaseEvent.id,
        events: [fioniReleaseEvent],
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: { fire: 0 },
        },
    },
    settings: {
        objective: "damage",
        algorithm: "exact-super-bound",
        fourPieceSetId: fioniFourSet,
        twoPieceSetId: fioniTwoSet,
        mainStatLimits: fioniAgent.preferredDriveDiscs.mainStatLimits,
        enableUpperBoundPruning: true,
        disableParallel: true,
    },
}
const fioniWorkerRuntime = createDriveDiscOptimizerRuntime({
    availableParallelism: () => 1,
    yieldControl: async () => {},
})
const fioniWorkerResult = await fioniWorkerRuntime.optimizeDriveDiscsAsync(catalog, fioniWorkerStore, fioniWorkerInput)
const fioniWorkerLegacyResult = await fioniWorkerRuntime.optimizeDriveDiscsAsync(catalog, fioniWorkerStore, {
    ...fioniWorkerInput,
    settings: {
        ...fioniWorkerInput.settings,
        algorithm: "exact-legacy",
        enableUpperBoundPruning: false,
    },
})
assert.equal(fioniWorkerResult.results.length, 10,
    "Browser Worker Fioni Release fixture should produce a full Top 10.")
assert.equal(fioniWorkerResult.metrics.strictExact, true)
assert.equal(fioniWorkerResult.metrics.estimatedCombinationCount, 960,
    "Browser Worker Fioni estimate should cover the complete legal 4+2 candidate space.")
assert.ok(Number(fioniWorkerResult.metrics.superBoundChecks ?? 0) > 0,
    "Browser Worker Fioni Release fixture should execute interval-bound checks.")
assert.ok(Number(fioniWorkerResult.metrics.prunedBySuperBound ?? 0) > 0,
    "Browser Worker Fioni Release fixture should prune at least one legal loadout.")
assert.ok(
    Number(fioniWorkerResult.metrics.scoredCombinationCount ?? 0)
        < Number(fioniWorkerResult.metrics.estimatedCombinationCount ?? 0),
    "Browser Worker Fioni Release fixture should score fewer loadouts than exhaustive enumeration.",
)
assert.equal(
    Number(fioniWorkerResult.metrics.scoredCombinationCount ?? 0)
        + Number(fioniWorkerResult.metrics.prunedBySuperBound ?? 0),
    Number(fioniWorkerResult.metrics.estimatedCombinationCount ?? 0),
    "Browser Worker Fioni scored and pruned loadouts should account for the full search space.",
)
assert.equal(fioniWorkerResult.metrics.releaseIntervalBoundEnabled, true,
    "Browser Worker Fioni Release kernel should declare a provable interval upper bound.")
assert.equal(fioniWorkerResult.metrics.releaseBoundFallbackReason, null,
    "Browser Worker Fioni Release kernel should not report an interval-bound fallback.")
assert.deepEqual(
    fioniWorkerResult.results.map(result => result.driveDiscIdsBySlot),
    fioniWorkerLegacyResult.results.map(result => result.driveDiscIdsBySlot),
    "Browser Worker Fioni Release Top 10 IDs should match exact legacy enumeration.",
)
assert.deepEqual(
    fioniWorkerResult.results.map(result => result.score),
    fioniWorkerLegacyResult.results.map(result => result.score),
    "Browser Worker Fioni Release Top 10 scores should match exact legacy enumeration.",
)
for (const fioniWorkerItem of fioniWorkerResult.results) {
    const fioniWorkerCoreResult = browserCalculateInCombatPanel(catalog, {
        ...fioniWorkerInput,
        driveDiscs: fioniWorkerItem.driveDiscs,
    })
    assert.ok(
        Math.abs(fioniWorkerItem.score - fioniWorkerCoreResult.damage.totalFinalDamage) <= 1e-9,
        "Every Browser Worker Fioni Top 10 score should equal direct shared-core calculation.",
    )
}
