import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { calculateInCombatPanel, loadCalculatorContext } from "../backend/calculator.js"
import { analyzeDriveDiscStatDiffs, analyzeDriveDiscStatGains, analyzeDriveDiscSubstats } from "../core/driveDiscAnalysis-core.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const exampleInput = catalog.examples.yeShunguang.input

function approx(actual, expected, message, epsilon = 1e-6) {
    assert.ok(
        Math.abs(Number(actual) - Number(expected)) < epsilon,
        `${message}: expected ${expected}, got ${actual}`,
    )
}

function finalDamage(result) {
    return Number(result.damage?.totalFinalDamage ?? result.damage?.finalDamage ?? 0)
}

function disc(id, partition, mainStat, subStats = []) {
    return {
        id,
        setId: "woodpecker_electro",
        partition,
        rarity: "S",
        level: 15,
        mainStat,
        subStats,
    }
}

const driveDiscs = [
    disc("d1", 1, { stat: "hpFlat", value: 2200 }, [
        { stat: "atkPct", value: 6 },
        { stat: "critDmg", value: 9.6 },
    ]),
    disc("d2", 2, { stat: "atkFlat", value: 316 }, [
        { stat: "atkPct", value: 3 },
        { stat: "critRate", value: 2.4 },
    ]),
    disc("d3", 3, { stat: "defFlat", value: 184 }, [
        { stat: "penFlat", value: 18 },
    ]),
    disc("d4", 4, { stat: "critRate", value: 24 }, [
        { stat: "critRate", value: 4.8 },
    ]),
    disc("d5", 5, { stat: "physicalDmg", value: 30 }, [
        { stat: "anomalyProficiency", value: 18 },
    ]),
    disc("d6", 6, { stat: "atkPct", value: 30 }, [
        { stat: "hpFlat", value: 224 },
    ]),
]

const payload = {
    ...exampleInput,
    driveDiscs,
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
    objective: "damage",
}

const substats = analyzeDriveDiscSubstats(catalog, payload)
const statsByName = new Map(substats.stats.map(item => [item.stat, item]))

approx(statsByName.get("atkPct").effectiveRolls, 3, "ATK% effective rolls should use drive disc substat step")
approx(statsByName.get("critDmg").effectiveRolls, 2, "CRIT DMG effective rolls should use drive disc substat step")
approx(statsByName.get("penFlat").effectiveRolls, 2, "PEN effective rolls should use drive disc substat step")
assert.equal(statsByName.has("atkFlat"), false, "main stat ATK should not enter substat analysis")

const gains = analyzeDriveDiscStatGains(catalog, payload)
const gainByStat = new Map(gains.stats.map(item => [item.stat, item]))
const baseline = calculateInCombatPanel(catalog, payload)
approx(gains.baseline.finalDamage, finalDamage(baseline), "Gain baseline should match full whitebox damage")

const diffs = analyzeDriveDiscStatDiffs(catalog, payload)
approx(diffs.baseline.finalDamage, finalDamage(baseline), "Diff baseline should match full whitebox damage")

const skillLevelPayload = {
    ...payload,
    damage: {
        skillLevelsByCategory: { basic: 1 },
        selectedEventId: "skill-hit",
        events: [{
            id: "skill-hit",
            kind: "direct",
            critMode: "expected",
            count: 1,
            skillRef: {
                agentSkillId: "ye_shunguang",
                categoryId: "basic",
                moveId: "quick_sword",
                rowId: "hit_1",
                level: 12,
            },
        }],
    },
}
const skillLevelOneBaseline = calculateInCombatPanel(catalog, skillLevelPayload)
const skillLevelOneGains = analyzeDriveDiscStatGains(catalog, skillLevelPayload)
approx(skillLevelOneGains.baseline.finalDamage, finalDamage(skillLevelOneBaseline), "Drive Disc analysis should use the current LV1 skill multiplier")
const skillLevelTwelveBaseline = calculateInCombatPanel(catalog, {
    ...skillLevelPayload,
    damage: {
        ...skillLevelPayload.damage,
        skillLevelsByCategory: { basic: 12 },
    },
})
assert.ok(finalDamage(skillLevelTwelveBaseline) > finalDamage(skillLevelOneBaseline), "Drive Disc analysis fixture should distinguish current LV1 and LV12 damage")
assert.deepEqual(
    diffs.substatDiffs.map(item => item.stat),
    [...diffs.substatDiffs].sort((left, right) =>
        Number(right.absoluteDiff) - Number(left.absoluteDiff)
        || String(left.stat).localeCompare(String(right.stat))
    ).map(item => item.stat),
    "Substat diffs should be sorted by current marginal damage gain.",
)
assert.ok(
    diffs.substatDiffs.every(item => Number(item.absoluteDiff) !== 0),
    "Substat diffs should hide stats with no current target relevance.",
)

const yePreferredSlot5 = catalog.agentsMap.get(payload.agentId)?.preferredDriveDiscs?.mainStatLimits?.["5"] ?? []
const slot5Diffs = diffs.mainStatDiffsBySlot["5"]
assert.equal(slot5Diffs.current.stat, "physicalDmg", "Fixture should keep the physical DMG slot-5 main stat.")
assert.equal(slot5Diffs.source, "preferredDriveDiscs", "Main stat candidates should reuse the agent preferred drive-disc config.")
assert.deepEqual(
    slot5Diffs.candidates.map(item => item.stat).sort(),
    yePreferredSlot5.filter(stat => stat !== "physicalDmg").sort(),
    "Slot-5 main stat diffs should include only preferred alternatives except the current main stat.",
)
assert.equal(
    slot5Diffs.candidates.some(item => item.stat === "physicalDmg"),
    false,
    "Slot-5 main stat diffs should not generate a fake -30 physical DMG row for the current physical disc.",
)

function catalogWithPreferredDriveDiscs(preferredDriveDiscs) {
    const baseAgent = catalog.agentsMap.get(payload.agentId)
    const agent = { ...baseAgent, preferredDriveDiscs }
    const agentsMap = new Map(catalog.agentsMap)
    agentsMap.set(agent.id, agent)
    return { ...catalog, agentsMap }
}
const slot4PreferredStats = ["hpPct", "atkPct"].sort()
const slot4PoolAlternatives = catalog.statRules.driveDisc.mainStatPools["4"]
    .filter(stat => stat !== diffs.mainStatDiffsBySlot["4"].current.stat)
    .sort()
for (const equivalentPreferred of [
    { mainStatLimits: { 4: ["hpPct", "atkPct"] } },
    { mainStats: { 4: ["hpPct", "atkPct"] } },
    { 4: ["hpPct", "atkPct"] },
]) {
    const slot4 = analyzeDriveDiscStatDiffs(catalogWithPreferredDriveDiscs(equivalentPreferred), payload).mainStatDiffsBySlot["4"]
    assert.equal(slot4.source, "preferredDriveDiscs")
    assert.deepEqual(slot4.candidates.map(item => item.stat).sort(), slot4PreferredStats)
}
for (const poolFallbackPreferred of [{ mainStatLimits: { 4: [] } }, { mainStatLimits: { 5: ["penRatio"] } }]) {
    const slot4 = analyzeDriveDiscStatDiffs(catalogWithPreferredDriveDiscs(poolFallbackPreferred), payload).mainStatDiffsBySlot["4"]
    assert.equal(slot4.source, "slotPool")
    assert.deepEqual(slot4.candidates.map(item => item.stat).sort(), slot4PoolAlternatives)
}

const firstSlot5Candidate = slot5Diffs.candidates[0]
if (firstSlot5Candidate) {
    const swappedMainStatDiscs = JSON.parse(JSON.stringify(driveDiscs))
    swappedMainStatDiscs[4].mainStat = {
        stat: firstSlot5Candidate.stat,
        value: firstSlot5Candidate.value,
    }
    const fullSwapRecalc = calculateInCombatPanel(catalog, {
        ...payload,
        driveDiscs: swappedMainStatDiscs,
    })
    approx(
        firstSlot5Candidate.finalDamage,
        finalDamage(fullSwapRecalc),
        "Main stat diff should match full recomputation with the replacement main stat.",
    )
}

const atkPctPoint1 = gainByStat.get("atkPct").points[0]
const withOneMoreAtkPctRoll = JSON.parse(JSON.stringify(driveDiscs))
withOneMoreAtkPctRoll[0].subStats.push({ stat: "atkPct", value: 3 })
const fullRecalc = calculateInCombatPanel(catalog, {
    ...payload,
    driveDiscs: withOneMoreAtkPctRoll,
})
approx(
    atkPctPoint1.finalDamage,
    finalDamage(fullRecalc),
    "One ATK% roll gain must match full recomputation through out-of-combat panel",
)
assert.ok(atkPctPoint1.relativeGain > 0, "ATK% should increase direct damage")
assert.ok(gainByStat.get("penFlat"), "PEN flat gain curve should be returned")

const anomalyGain = gainByStat.get("anomalyProficiency")
assert.ok(
    anomalyGain.points.every(point => point.relativeGain === 0),
    "Anomaly Proficiency should have no direct-damage gain for this target",
)

const zeroPayload = {
    ...payload,
    damage: {
        selectedEventId: "zero-hit",
        events: [
            {
                id: "zero-hit",
                kind: "direct",
                label: "Zero Hit",
                skillMultiplier: 0,
                critMode: "expected",
                count: 1,
            },
        ],
    },
}
const zeroGains = analyzeDriveDiscStatGains(catalog, zeroPayload)
assert.equal(zeroGains.baseline.finalDamage, 0)
assert.ok(
    zeroGains.stats.every(stat => stat.points.every(point => point.relativeGain === 0)),
    "Zero baseline should return zero relative gains instead of Infinity or NaN",
)

const highCritPayload = {
    ...payload,
    driveDiscs: driveDiscs.map(item => ({
        ...item,
        subStats: [
            ...(item.subStats ?? []),
            { stat: "critRate", value: 120 },
        ],
    })),
}
const highCritGains = analyzeDriveDiscStatGains(catalog, highCritPayload)
const highCritRateGain = highCritGains.stats.find(item => item.stat === "critRate")
assert.ok(
    highCritRateGain.points.every(point => point.absoluteGain === 0),
    "CRIT Rate should not gain damage after the effective rate is capped",
)

// Sunbringer sharp-damage analysis: CRIT DMG converts at 0.35x (one 4.8% roll = 0.7x of one 2.4% CRIT Rate roll),
// DEF scales sharp damage while ATK does not, and cinemaLevel/levels pass through to baseline scoring.
const sunbringerAgent = catalog.agentsMap.get("sunbringer")
const sunbringerDiscs = [
    disc("sd1", 1, { stat: "hpFlat", value: 2200 }, [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defPct", value: 9.6 }]),
    disc("sd2", 2, { stat: "atkFlat", value: 316 }, [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }]),
    disc("sd3", 3, { stat: "defFlat", value: 184 }, [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }]),
    disc("sd4", 4, { stat: "critDmg", value: 48 }, [{ stat: "critRate", value: 4.8 }, { stat: "defPct", value: 9.6 }]),
    disc("sd5", 5, { stat: "penRatio", value: 24 }, [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }]),
    disc("sd6", 6, { stat: "defPct", value: 48 }, [{ stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }]),
]
const sunbringerBaseInput = {
    agentId: "sunbringer",
    agentLevel: 60,
    coreSkillLevel: "F",
    cinemaLevel: 0,
    wEngineId: "zzz_wiki_2330",
    wEngineLevel: 60,
    wEngineModificationLevel: 1,
    driveDiscs: sunbringerDiscs,
    combatBuffs: {
        activeBuffIds: ["agent:sunbringer.corePassive", "agent:sunbringer.additionalAbility", "wEngine:zzz_wiki_2330.self"],
    },
    damage: {
        ...sunbringerAgent.defaultCalculationConfig,
        target: { presetId: "normal-boss", defense: 953, levelCoefficient: 794, stunMultiplierPercent: 150 },
    },
    objective: "damage",
}
const sunbringerC0Baseline = calculateInCombatPanel(catalog, sunbringerBaseInput)
const sunbringerC0Diffs = analyzeDriveDiscStatDiffs(catalog, sunbringerBaseInput)
approx(sunbringerC0Diffs.baseline.finalDamage, finalDamage(sunbringerC0Baseline), "Sunbringer C0 analysis baseline matches full damage", 1e-3)
const sunbringerCritRate = sunbringerC0Diffs.substatDiffs.find(item => item.stat === "critRate")
const sunbringerCritDmg = sunbringerC0Diffs.substatDiffs.find(item => item.stat === "critDmg")
assert.ok(sunbringerCritRate && sunbringerCritDmg, "Sunbringer sharp analysis should include CRIT Rate and CRIT DMG")
approx(sunbringerCritDmg.absoluteDiff / sunbringerCritRate.absoluteDiff, 0.7, "One CRIT DMG roll must equal exactly 0.7x one CRIT Rate roll for Sunbringer", 1e-5)
assert.equal(sunbringerC0Diffs.substatDiffs.some(item => item.stat === "atkPct" || item.stat === "atkFlat"), false, "ATK must not gain sharp damage for Sunbringer")
assert.ok(sunbringerC0Diffs.substatDiffs.some(item => item.stat === "defPct" && item.absoluteDiff > 0), "DEF% must gain sharp damage for Sunbringer")

const sunbringerC6Input = {
    ...sunbringerBaseInput,
    cinemaLevel: 6,
    combatBuffs: {
        activeBuffIds: [
            ...sunbringerBaseInput.combatBuffs.activeBuffIds,
            "agent:sunbringer.cinema.1",
            "agent:sunbringer.cinema.4",
            "agent:sunbringer.cinema.6",
        ],
    },
}
const sunbringerC6Baseline = calculateInCombatPanel(catalog, sunbringerC6Input)
const sunbringerC6Diffs = analyzeDriveDiscStatDiffs(catalog, sunbringerC6Input)
approx(sunbringerC6Diffs.baseline.finalDamage, finalDamage(sunbringerC6Baseline), "Sunbringer C6 analysis baseline must include cinemaLevel", 1e-3)
assert.ok(sunbringerC6Diffs.baseline.finalDamage > sunbringerC0Diffs.baseline.finalDamage * 1.2, "Sunbringer C6 analysis baseline should reflect cinema bonuses")

// Last-roll (-1 -> current, positive) vs next-roll (current -> +1) semantics
const atkPctDiff = diffs.substatDiffs.find(item => item.stat === "atkPct")
const atkFlatDiff = diffs.substatDiffs.find(item => item.stat === "atkFlat")
approx(atkPctDiff?.currentRolls, 3, "Equipped ATK% diff should report current substat roll count")
approx(atkFlatDiff?.currentRolls, 0, "Unequipped ATK flat diff should report 0 current substat rolls")
assert.equal(atkPctDiff?.hasLastRoll, true, "Equipped ATK% should expose last-roll gain")
assert.equal(atkFlatDiff?.hasLastRoll, false, "Unequipped ATK flat should not expose last-roll gain")
assert.equal(atkFlatDiff?.lastRollAbsoluteDiff, null)
assert.equal(atkFlatDiff?.lastRollRelativeDiff, null)
const withoutOneAtkPctDiscs = JSON.parse(JSON.stringify(driveDiscs))
withoutOneAtkPctDiscs[1].subStats = withoutOneAtkPctDiscs[1].subStats.filter(item => item.stat !== "atkPct")
const withoutOneAtkPctBaseline = finalDamage(calculateInCombatPanel(catalog, {
    ...payload,
    driveDiscs: withoutOneAtkPctDiscs,
}))
approx(atkPctDiff.lastRollBaselineFinalDamage, withoutOneAtkPctBaseline, "Last-roll baseline matches recomputation without 1 roll", 1e-3)
approx(atkPctDiff.lastRollAbsoluteDiff, diffs.baseline.finalDamage - withoutOneAtkPctBaseline, "Last-roll absolute gain is positive (current - withoutLast)", 1e-3)
approx(atkPctDiff.lastRollRelativeDiff, (diffs.baseline.finalDamage - withoutOneAtkPctBaseline) / withoutOneAtkPctBaseline, "Last-roll relative gain uses withoutLast denominator", 1e-6)

// Exactly capped CRIT Rate (100%): +1 is 0%, yet last roll (-1 -> current) stays positive and visible
const neededTo100Crit = (1 - Number(diffs.baseline.panel.critRate)) * 100
const exactCapDiscs = JSON.parse(JSON.stringify(driveDiscs))
exactCapDiscs[3].subStats[0].value += Math.max(0, neededTo100Crit)
const exactCapDiffs = analyzeDriveDiscStatDiffs(catalog, {
    ...payload,
    driveDiscs: exactCapDiscs,
})
const cappedCritDiff = exactCapDiffs.substatDiffs.find(item => item.stat === "critRate")
assert.ok(cappedCritDiff, "100%-capped CRIT Rate must remain visible in substatDiffs")
assert.equal(cappedCritDiff.absoluteDiff, 0, "+1 CRIT Rate at 100% cap gives 0 gain")
assert.equal(cappedCritDiff.relativeDiff, 0)
assert.equal(cappedCritDiff.hasLastRoll, true)
assert.ok(cappedCritDiff.lastRollAbsoluteDiff > 0, "Last roll of 100%-capped CRIT Rate still shows positive gain")
assert.ok(cappedCritDiff.lastRollRelativeDiff > 0, "Last roll relative gain of 100%-capped CRIT Rate is positive")

// Overcapped by >1 full roll CRIT Rate: both last roll and +1 are 0%, yet CRIT Rate remains visible while unused stats stay hidden
const overCapDiscs = JSON.parse(JSON.stringify(exactCapDiscs))
overCapDiscs[3].subStats[0].value += 7.2
overCapDiscs[0].subStats.push({ stat: "defFlat", value: 30 })
const overCapDiffs = analyzeDriveDiscStatDiffs(catalog, {
    ...payload,
    driveDiscs: overCapDiscs,
})
const overCapCritDiff = overCapDiffs.substatDiffs.find(item => item.stat === "critRate")
assert.ok(overCapCritDiff, "Overcapped CRIT Rate (>1 roll over cap) must remain visible with 0% / 0%")
assert.equal(overCapCritDiff.absoluteDiff, 0)
assert.equal(overCapCritDiff.lastRollAbsoluteDiff, 0)
assert.equal(overCapCritDiff.lastRollRelativeDiff, 0)
assert.equal(overCapDiffs.substatDiffs.some(item => item.stat === "defFlat"), false, "Irrelevant DEF flat must remain hidden")

// Sunbringer near-200% sharp cap: +1 CR and +1 CD clip identically, while last-roll preserves true CR > CD ordering
const sunNearCapDiscs = JSON.parse(JSON.stringify(sunbringerDiscs))
const needSharpCR = (1.9858 - Number(sunbringerC0Diffs.baseline.panel.critRate)) * 100
sunNearCapDiscs[0].subStats[0].value += Math.max(0, needSharpCR)
const sunNearCapDiffs = analyzeDriveDiscStatDiffs(catalog, {
    ...sunbringerBaseInput,
    driveDiscs: sunNearCapDiscs,
})
const sunNearCR = sunNearCapDiffs.substatDiffs.find(item => item.stat === "critRate")
const sunNearCD = sunNearCapDiffs.substatDiffs.find(item => item.stat === "critDmg")
assert.ok(sunNearCR && sunNearCD, "Sunbringer near-cap diffs should keep CR and CD")
approx(sunNearCR.relativeDiff, sunNearCD.relativeDiff, "+1 CR and +1 CD clip identically at 200% cap", 1e-6)
assert.ok(sunNearCR.lastRollRelativeDiff > sunNearCD.lastRollRelativeDiff, "Last-roll gain restores CR > CD before 200% cap")
approx(sunNearCD.lastRollAbsoluteDiff / sunNearCR.lastRollAbsoluteDiff, 0.7, "Last-roll absolute gain ratio CD/CR stays exact 0.7", 1e-4)
