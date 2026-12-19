import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { calculateInCombatPanel, createInCombatPanelCalculator, loadCalculatorContext } from "../backend/calculator.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { anomalyReleaseProfiles, evaluateReleaseExpression, evaluateReleaseExpressionInterval, evaluateAnomalyReleaseProfileInterval, createAnomalySourceSnapshot } from "../core/anomalyRelease.js"
import { corePassiveScalingRow } from "../core/corePassiveScaling.js"
import { resolveDamageEventMultiplier } from "../core/damageEventMultipliers.js"
import { nangongyuReleaseInput, nangongyuReleaseStore } from "./fixtures/nangongyu-release.js"

const catalog = await loadCalculatorContext(fileURLToPath(new URL("../", import.meta.url)))
const agent = catalog.agentsMap.get("nangongyu")
const near = (a, b, label = "value") => assert.ok(Math.abs(a - b) <= 1e-8 * Math.max(1, Math.abs(b)), `${label}: ${a} != ${b}`)
const coreProfile = agent.anomalyReleaseProfiles.find(p => p.id === "core_tremolo_4")
const legacy = structuredClone(agent)
for (const profile of legacy.anomalyReleaseProfiles) {
    profile.minCinemaLevel = profile.minimumCinemaLevel
    delete profile.minimumCinemaLevel
}
for (const cinema of [0, 1, 2, 5, 6]) {
    const profiles = anomalyReleaseProfiles(agent, cinema)
    assert.equal(profiles.length, cinema === 6 ? 8 : 4)
    assert.deepEqual(anomalyReleaseProfiles(legacy, cinema).map(p => p.id), profiles.map(p => p.id))
}
for (const cinema of [0, 1, 2, 5]) {
    assert.throws(() => calculateInCombatPanel(catalog, nangongyuReleaseInput(cinema, "cinema6_tremolo_4")), /暂不支持/)
}
const factor = coreProfile.expression.args[1]
for (const [cinema, expectedFactor] of [[0, 2], [1, 2], [2, 2.4], [3, 2.4], [4, 2.4], [5, 2.4], [6, 2.4]]) {
    near(evaluateReleaseExpression(factor, { cinemaLevel: cinema }).value, expectedFactor)
    const interval = evaluateReleaseExpressionInterval(factor, { cinemaLevel: cinema })
    near(interval.min, expectedFactor)
    near(interval.max, expectedFactor)
    const expectedBase = cinema < 2 ? 9 : 10.8 // 0.625 × 7.2 × (1 + 4 × 25%/35%)
    const request = nangongyuReleaseInput(cinema)
    request.damage.events[0].cinemaLevel = cinema === 0 ? 6 : 0 // current build overrides stale event snapshots
    const full = calculateInCombatPanel(catalog, request)
    const event = full.damage.events[0]
    assert.equal(event.input.cinemaLevel, cinema)
    near(event.multipliers.anomaly, expectedBase)
    assert.ok(event.whiteBoxRows.some(row => row.formula?.includes(cinema < 2 ? "25%" : "35%")))
    near(resolveDamageEventMultiplier(request.damage.events[0], catalog, { agent, cinemaLevel: cinema, coreSkillLevel: "F" }), expectedBase)
    const bounds = evaluateAnomalyReleaseProfileInterval(coreProfile, { cinemaLevel: cinema, originalBaseMultiplier: 0.625,
        eventElement: "ether", coreScalingRow: corePassiveScalingRow(agent, "F") })
    near(bounds.finalBaseMultiplier.min, expectedBase)
    near(bounds.finalBaseMultiplier.max, expectedBase)
    const calc = createInCombatPanelCalculator(catalog, request)
    const dense = calc.compileDensePanelScoreTarget({ statIds: ["atkFlat"], setIds: [], setIndexById: new Map() })
    assert.ok(dense)
    const fixed = dense.compileForSetCounts([])
    assert.equal(fixed.releaseIntervalBound, true)
    for (const result of [calc.calculate([], { round: false }).damage.totalFinalDamage,
        calc.scoreOnlyFromSummary(new Map(), new Map()).finalDamage,
        calc.scoreOnlyFromSummaryLegacy(new Map(), new Map()).finalDamage,
        calc.scoreOnlyFromIndexedSummary([], [], [], [], new Map()).finalDamage,
        dense.scoreDense([0], []).finalDamage, fixed.scoreScalar([0]).finalDamage,
        fixed.scoreObjectiveScalar([0]).finalDamage, fixed.scoreCombinedScalar([0]).finalDamage]) {
        near(result, full.damage.totalFinalDamage, `C${cinema} score path`)
    }
    const upper = fixed.scoreCombinedScalar([0], null, [63]).finalDamage
    for (let attack = 0; attack <= 63; attack++) {
        const exact = calc.scoreOnlyFromSummaryLegacy(new Map([["atkFlat", attack]]), new Map()).finalDamage
        assert.ok(upper + 1e-7 >= exact, `C${cinema} interval must bound every candidate`)
    }
}
near(calculateInCombatPanel(catalog, nangongyuReleaseInput(6, "cinema6_tremolo_4")).damage.events[0].multipliers.anomaly, 10,
    "C6 alternate tremolo retains 25% per stack: 0.625 × 8 × 2")
for (const event of [
    { kind: "direct", skillMultiplier: 100, damageElement: "ether" },
    { kind: "anomaly", settlementType: "attribute", anomalyEffect: "corruption", procCount: 1 },
    { kind: "anomaly", settlementType: "disorder", anomalyEffect: "corruption", elapsedSeconds: 0 },
]) {
    const at = cinema => {
        const request = nangongyuReleaseInput(cinema)
        request.damage.events = [{ ...event, id: "release", count: 1, stunned: false }]
        return calculateInCombatPanel(catalog, request).damage.totalFinalDamage
    }
    near(at(0), at(2), "cinema constants must not leak into other settlements")
}
const source = calculateInCombatPanel(catalog, nangongyuReleaseInput(0))
const snapshot = createAnomalySourceSnapshot({ agentId: "vivian", outOfCombatPanel: source.outOfCombat.panel, inCombatPanel: source.inCombat.panel })
const external = cinema => {
    const request = nangongyuReleaseInput(cinema)
    request.damage.events[0].anomalySource = { actorRef: { agentId: "vivian" }, snapshot }
    return calculateInCombatPanel(catalog, request).damage.totalFinalDamage
}
near(external(2) / external(0), 1.2, "trigger cinema changes ratio with a frozen external source")

const request = nangongyuReleaseInput(2)
const store = nangongyuReleaseStore()
// Independent enumeration of all 64 legal 4+2 combinations, using full calculation.
const oracle = []
for (let mask = 0; mask < 64; mask++) {
    const discs = Array.from({ length: 6 }, (_, i) => store.driveDiscs[i * 2 + ((mask >> i) & 1)])
    const result = calculateInCombatPanel(catalog, { ...request, driveDiscs: discs.map(d => ({ ...d, slot: d.partition })),
        combatBuffs: { activeBuffIds: ["driveDisc4pc:woodpecker_electro.self", "driveDisc4pc:woodpecker_electro.team"] } })
    oracle.push({ ids: Object.fromEntries(discs.map(d => [d.partition, d.id])), score: result.damage.totalFinalDamage })
}
oracle.sort((a, b) => b.score - a.score)
for (const result of [
    optimizeDriveDiscs(catalog, store, request),
    optimizeDriveDiscs(catalog, store, { ...request, settings: { ...request.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } }),
    await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, request),
    await optimizeDriveDiscsAsync(catalog, store, { ...request, settings: { ...request.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } }),
]) {
    assert.equal(result.results.length, 10)
    assert.deepEqual(result.results.map(row => row.driveDiscIdsBySlot), oracle.slice(0, 10).map(row => row.ids))
    result.results.forEach((row, i) => near(row.score, oracle[i].score, "optimizer oracle"))
}

// --- C2 stagger stun-multiplier modifier coupling (self & teammate on Zhu Yuan) ---
{
    const baseTarget = { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { ether: 0 } }
    const selfStaggerRequest = ({ cinemaLevel = 2, activeBuffIds = [], coverage = undefined, stunned = true, extraRuntime = {} } = {}) => ({
        agentId: "nangongyu",
        coreSkillLevel: "F",
        cinemaLevel,
        wEngineId: "zzz_wiki_1908",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds,
            runtimeInputs: {
                ...(coverage !== undefined
                    ? { "agent:nangongyu.additionalAbility": { effects: { "stagger-stun-multiplier": { coverage } } } }
                    : {}),
                ...extraRuntime,
            },
        },
        damage: {
            mode: "anomaly",
            includeWhiteBox: true,
            events: [{
                id: "ng-stagger-release",
                kind: "anomaly",
                settlementType: "release",
                anomalyEffect: "corruption",
                count: 1,
                stunned,
                triggerActorRef: { agentId: "nangongyu", profileId: "core_tremolo_4" },
                anomalySource: { actorRef: { agentId: "nangongyu" } },
            }],
            target: baseTarget,
        },
    })
    const assertAllPathsMatch = (req, label) => {
        const full = calculateInCombatPanel(catalog, req)
        const calc = createInCombatPanelCalculator(catalog, req)
        const dense = calc.compileDensePanelScoreTarget({ statIds: ["atkFlat"], setIds: [], setIndexById: new Map() })
        assert.ok(dense, `${label}: dense target should compile`)
        const fixed = dense.compileForSetCounts([])
        for (const score of [
            calc.calculate([], { round: false }).damage.totalFinalDamage,
            calc.scoreOnlyFromSummary(new Map(), new Map()).finalDamage,
            calc.scoreOnlyFromSummaryLegacy(new Map(), new Map()).finalDamage,
            calc.scoreOnlyFromIndexedSummary([], [], [], [], new Map()).finalDamage,
            dense.scoreDense([0], []).finalDamage,
            fixed.scoreScalar([0]).finalDamage,
        ]) {
            near(score, full.damage.totalFinalDamage, `${label} score path parity`)
        }
        return full
    }

    // Self: C2 ON + Additional OFF / cov 0 / 0.5 / 1 => 150% / 150% / 180% / 210% (old bug gave 180% / 180% / 195% / 210%)
    const selfAddOff = assertAllPathsMatch(selfStaggerRequest({ activeBuffIds: ["agent:nangongyu.cinema.2"] }), "self C2 + add OFF")
    near(selfAddOff.damage.events[0].multipliers.stun, 1.5, "self C2 + add OFF => 150%")
    const selfCov0 = assertAllPathsMatch(selfStaggerRequest({ activeBuffIds: ["agent:nangongyu.additionalAbility", "agent:nangongyu.cinema.2"], coverage: 0 }), "self C2 + cov 0")
    near(selfCov0.damage.events[0].multipliers.stun, 1.5, "self C2 + cov 0 => 150%")
    const selfCov50 = assertAllPathsMatch(selfStaggerRequest({ activeBuffIds: ["agent:nangongyu.additionalAbility", "agent:nangongyu.cinema.2"], coverage: 0.5 }), "self C2 + cov 50%")
    near(selfCov50.damage.events[0].multipliers.stun, 1.8, "self C2 + cov 50% => 180%")
    const selfCov100 = assertAllPathsMatch(selfStaggerRequest({
        activeBuffIds: ["agent:nangongyu.additionalAbility", "agent:nangongyu.cinema.2"],
        coverage: 1,
        extraRuntime: { "agent:nangongyu.cinema.2": { effects: { "cinema2-stagger-stun-multiplier": { coverage: 0.2 } } } },
    }), "self C2 + cov 100% + legacy C2 runtime")
    near(selfCov100.damage.events[0].multipliers.stun, 2.1, "self C2 + cov 100% => 210% (legacy C2 runtime ignored)")
    // Self white-box provenance
    const selfStunRow = selfCov100.damage.events[0].whiteBoxRows.find(r => r.key === "target.stun")
    const selfStunSrc = selfStunRow?.sources?.find(s => s.sourceKey === "agent:nangongyu.additionalAbility")
    assert.ok(selfStunSrc, "Self white-box should attribute stagger stun bonus to Additional Ability")
    near(selfStunSrc.value, 0.6, "Self white-box stagger stun bonus = 60%")
    assert.equal(selfStunSrc.buffModifierAddition, 30, "Self white-box should record C2 +30 buffModifierAddition")
    // Self C2 OFF (C0/C1) => 180%
    const selfC0AddOn = assertAllPathsMatch(selfStaggerRequest({ cinemaLevel: 0, activeBuffIds: ["agent:nangongyu.additionalAbility"], coverage: 1 }), "self C0 + add ON")
    near(selfC0AddOn.damage.events[0].multipliers.stun, 1.8, "self C0 + add ON => 180%")
    // Self non-stunned counterexample => 100%
    const selfUnstunned = assertAllPathsMatch(selfStaggerRequest({ activeBuffIds: ["agent:nangongyu.additionalAbility", "agent:nangongyu.cinema.2"], coverage: 1, stunned: false }), "self non-stunned")
    near(selfUnstunned.damage.events[0].multipliers.stun, 1.0, "self non-stunned => 100%")

    // Teammate Nangongyu on Zhu Yuan (preserving legacy buff_ce11acbda2 / buff_2c59dfda5b IDs)
    const zyWeapon = catalog.wEngines.find(w => w.relatedAgentId === "zhu_yuan")?.id
    assert.ok(zyWeapon, "Zhu Yuan signature W-Engine should exist")
    const zyRequest = ({ activeBuffIds = [], coverage = undefined, stunned = true, extraRuntime = {} } = {}) => ({
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: zyWeapon,
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds,
            runtimeInputs: {
                ...(coverage !== undefined
                    ? { buff_ce11acbda2: { effects: { effect_b37f029a3a: { coverage } } } }
                    : {}),
                ...extraRuntime,
            },
        },
        damage: {
            mode: "single",
            includeWhiteBox: true,
            events: [{ id: "zy-ether-hit", kind: "direct", skillMultiplier: 100, damageElement: "ether", count: 1, stunned, critMode: "expected" }],
            target: baseTarget,
        },
    })
    const zyAddOff = assertAllPathsMatch(zyRequest({ activeBuffIds: ["buff_2c59dfda5b"] }), "Zhu Yuan + Nangongyu C2 only")
    near(zyAddOff.damage.events[0].multipliers.stun, 1.5, "teammate C2 + add OFF => 150%")
    const zyCov0 = assertAllPathsMatch(zyRequest({ activeBuffIds: ["buff_ce11acbda2", "buff_2c59dfda5b"], coverage: 0 }), "Zhu Yuan + Nangongyu cov 0")
    near(zyCov0.damage.events[0].multipliers.stun, 1.5, "teammate C2 + cov 0 => 150%")
    const zyCov50 = assertAllPathsMatch(zyRequest({ activeBuffIds: ["buff_ce11acbda2", "buff_2c59dfda5b"], coverage: 0.5 }), "Zhu Yuan + Nangongyu cov 50%")
    near(zyCov50.damage.events[0].multipliers.stun, 1.8, "teammate C2 + cov 50% => 180%")
    const zyCov100 = assertAllPathsMatch(zyRequest({
        activeBuffIds: ["buff_ce11acbda2", "buff_2c59dfda5b"],
        coverage: 1,
        extraRuntime: { buff_2c59dfda5b: { effects: { effect_4b7e6ff2ed: { coverage: 0.3 } } } },
    }), "Zhu Yuan + Nangongyu cov 100% + legacy C2 runtime")
    near(zyCov100.damage.events[0].multipliers.stun, 2.1, "teammate C2 + cov 100% => 210% (legacy runtime ignored)")
    const zyStunRow = zyCov100.damage.events[0].whiteBoxRows.find(r => r.key === "target.stun")
    const zyStunSrc = zyStunRow?.sources?.find(s => s.sourceKey === "buff_ce11acbda2")
    assert.ok(zyStunSrc, "Teammate white-box should attribute stagger stun bonus to buff_ce11acbda2")
    near(zyStunSrc.value, 0.6, "Teammate white-box stagger stun bonus = 60%")
    assert.equal(zyStunSrc.buffModifierAddition, 30, "Teammate white-box should record C2 +30 buffModifierAddition")
    const zyC2Off = assertAllPathsMatch(zyRequest({ activeBuffIds: ["buff_ce11acbda2"], coverage: 1 }), "Zhu Yuan + Nangongyu add only")
    near(zyC2Off.damage.events[0].multipliers.stun, 1.8, "teammate C2 OFF + add ON => 180%")
    const zyUnstunned = assertAllPathsMatch(zyRequest({ activeBuffIds: ["buff_ce11acbda2", "buff_2c59dfda5b"], coverage: 1, stunned: false }), "Zhu Yuan non-stunned")
    near(zyUnstunned.damage.events[0].multipliers.stun, 1.0, "teammate non-stunned => 100%")
}

// --- 2026-12-18 official wiki 1852 rev 1797609880 fixedAnomalyMultiplier (450% / 500%) verification ---
{
    for (const profile of agent.anomalyReleaseProfiles) {
        assert.equal(profile.resultMode, "fixedAnomalyMultiplier", `${profile.id} must use fixedAnomalyMultiplier`)
    }
    // Verify all 1-4 stacks for core tremolo (C0 & C2) and C6 alternate tremolo across Ether & Physical
    for (const [anomalyEffect, element] of [["corruption", "ether"], ["assault", "physical"]]) {
        for (const stacks of [1, 2, 3, 4]) {
            for (const [cinema, profileId, expectedMult] of [
                [0, `core_tremolo_${stacks}`, 4.5 * (1 + stacks * 0.25)],
                [2, `core_tremolo_${stacks}`, 4.5 * (1 + stacks * 0.35)],
                [6, `cinema6_tremolo_${stacks}`, 5.0 * (1 + stacks * 0.25)],
            ]) {
                const req = nangongyuReleaseInput(cinema, profileId)
                req.damage.events[0].anomalyEffect = anomalyEffect
                const res = calculateInCombatPanel(catalog, req)
                near(res.damage.events[0].multipliers.anomaly, expectedMult, `Nangongyu ${element} C${cinema} ${profileId}`)
                near(
                    resolveDamageEventMultiplier(req.damage.events[0], catalog, { agent, cinemaLevel: cinema, coreSkillLevel: "F" }),
                    expectedMult,
                    `Nangongyu preview ${element} C${cinema} ${profileId}`,
                )
            }
        }
    }
    // Physical bottom specifically: 9.0 (C0), 10.8 (C2), 10.0 (C6 alt) instead of legacy 8.9838 / 10.78056 / 9.982
    const physC0Req = nangongyuReleaseInput(0, "core_tremolo_4")
    physC0Req.damage.events[0].anomalyEffect = "assault"
    near(calculateInCombatPanel(catalog, physC0Req).damage.events[0].multipliers.anomaly, 9.0, "Physical C0 4-stack fixed = 900%")
    const physC2Req = nangongyuReleaseInput(2, "core_tremolo_4")
    physC2Req.damage.events[0].anomalyEffect = "assault"
    near(calculateInCombatPanel(catalog, physC2Req).damage.events[0].multipliers.anomaly, 10.8, "Physical C2 4-stack fixed = 1080%")
    const physC6Req = nangongyuReleaseInput(6, "cinema6_tremolo_4")
    physC6Req.damage.events[0].anomalyEffect = "assault"
    near(calculateInCombatPanel(catalog, physC6Req).damage.events[0].multipliers.anomaly, 10.0, "Physical C6 alt 4-stack fixed = 1000%")

    // Counterexample: mutating original anomaly baseMultiplier must NOT change fixed-multiplier Release damage
    const mutatedCatalog = {
        ...catalog,
        anomalyEffects: catalog.anomalyEffects.map(effect =>
            effect.id === "corruption" || effect.id === "assault"
                ? { ...effect, baseMultiplier: effect.baseMultiplier * 2 }
                : effect),
    }
    mutatedCatalog.anomalyEffectsMap = new Map(mutatedCatalog.anomalyEffects.map(e => [e.id, e]))
    for (const req of [nangongyuReleaseInput(0, "core_tremolo_4"), nangongyuReleaseInput(2, "core_tremolo_4"), physC2Req, physC6Req]) {
        const baseline = calculateInCombatPanel(catalog, req)
        const mutated = calculateInCombatPanel(mutatedCatalog, req)
        near(mutated.damage.totalFinalDamage, baseline.damage.totalFinalDamage, "Fixed-multiplier Release must ignore original anomaly baseMultiplier changes")
        near(mutated.damage.events[0].multipliers.anomaly, baseline.damage.events[0].multipliers.anomaly, "Fixed-multiplier base must remain unchanged")
    }

    // Frozen external Physical source (Jane Doe) respects C0/C2/C6 fixed multipliers
    const extJaneSnapshot = createAnomalySourceSnapshot({
        agentId: "jane_doe",
        outOfCombatPanel: source.outOfCombat.panel,
        inCombatPanel: source.inCombat.panel,
    })
    const extPhys = (cinema, profileId) => {
        const req = nangongyuReleaseInput(cinema, profileId)
        req.damage.events[0].anomalyEffect = "assault"
        req.damage.events[0].anomalySource = { actorRef: { agentId: "jane_doe" }, snapshot: extJaneSnapshot }
        return calculateInCombatPanel(catalog, req)
    }
    near(extPhys(0, "core_tremolo_4").damage.events[0].multipliers.anomaly, 9.0, "External frozen Physical C0 = 900%")
    near(extPhys(2, "core_tremolo_4").damage.events[0].multipliers.anomaly, 10.8, "External frozen Physical C2 = 1080%")
    near(extPhys(2, "core_tremolo_4").damage.totalFinalDamage / extPhys(0, "core_tremolo_4").damage.totalFinalDamage, 1.2, "External frozen Physical C2/C0 = 1.2x")
    near(extPhys(6, "cinema6_tremolo_4").damage.events[0].multipliers.anomaly, 10.0, "External frozen Physical C6 alt = 1000%")
}

console.log("Nangongyu release (fixed 450%/500%) & C2 stagger modifier: cinema gates, independent factors, score paths, bounds and exhaustive Top 10 passed")
