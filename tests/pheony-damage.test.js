import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext, calculateInCombatPanel, createInCombatPanelCalculator } from "../backend/calculator.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { anomalyReleaseProfile, validateAnomalyReleaseProfile } from "../core/anomalyRelease.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { defaultWEngineIdForAgent } from "../core/shared-combat.js"

const catalog = await loadCalculatorContext(fileURLToPath(new URL("..", import.meta.url)))
const agent = catalog.agentsMap.get("pheony")
const approx = (a, b, label) => assert.ok(Math.abs(a - b) < 1e-7, `${label}: ${a} != ${b}`)
const context = { agents: catalog.agents, currentAgentId: "pheony", agentSkills: catalog.agentSkills,
    driveDiscSets: catalog.driveDiscSets, anomalyEffects: catalog.anomalyEffects, disorderEffects: catalog.disorderEffects }
assert.equal(validateMaintenanceItem("agents", agent, context).ok, true)
assert.deepEqual(cleanMaintenanceItem("agents", agent, context).anomalyReleaseProfiles, agent.anomalyReleaseProfiles)
assert.equal(agent.potentialVision, undefined)
for (const cinema of [0, 1, 2, 3, 4, 5, 6]) {
    const config = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(config.skillLevelsByCategory.basic, cinema >= 5 ? 16 : cinema >= 3 ? 14 : 12)
    assert.equal(config.events.length, cinema >= 4 ? 3 : 2)
}
for (const profile of agent.anomalyReleaseProfiles) assert.deepEqual(validateAnomalyReleaseProfile(profile), [])
assert.ok(validateAnomalyReleaseProfile({ ...agent.anomalyReleaseProfiles[0], critDmgBonusPct: -1 }).length)

function input({ cinema = 0, profile = "basic_final_release", level = 12, event, buffs, manualStats = [], core = "F" } = {}) {
    event ??= { id: "release", kind: "anomaly", settlementType: "release", anomalyEffect: "burn", count: 1,
        stunned: false, critMode: "expected", triggerActorRef: { agentId: "pheony", profileId: profile },
        anomalySource: { actorRef: { agentId: "pheony" } } }
    return { agentId: "pheony", coreSkillLevel: core, cinemaLevel: cinema, wEngineId: "zzz_wiki_212", driveDiscs: [],
        combatBuffs: { activeBuffIds: buffs ?? ["agent:pheony.corePassive", "agent:pheony.additionalAbility",
            ...[1, 2, 4, 6].filter(c => c <= cinema).map(c => `agent:pheony.cinema.${c}`)], manualStats },
        damage: { mode: "custom", events: [event], selectedEventId: event.id,
            skillLevelsByCategory: { basic: level, chain: level },
            target: { defense: 953, levelCoefficient: 794, resistanceByElement: { fire: 0 } } } }
}
const calc = (options, source = catalog) => calculateInCombatPanel(source, input(options))
const base = calc()
const signature = catalog.wEnginesMap.get("nanoka_14164")
assert.equal(defaultWEngineIdForAgent(catalog.wEngines, "pheony"), signature.id)
assert.equal(validateMaintenanceItem("wEngines", signature).ok, true)
assert.deepEqual(cleanMaintenanceItem("wEngines", signature).effect, signature.effect)
for (let rank = 1; rank <= 5; rank++) {
    const request = input()
    request.wEngineId = signature.id
    request.wEngineModificationLevel = rank
    request.combatBuffs.activeBuffIds.push(`wEngine:${signature.id}.self`)
    const full = calculateInCombatPanel(catalog, request)
    approx(full.outOfCombat.base.atk, 797 + 75 + 713, "signature base attack")
    approx(full.outOfCombat.panel.anomalyMastery, 154 * 1.3, "signature initial mastery")
    approx(full.inCombat.panel.anomalyProficiency, 201 + [90, 99, 108, 117, 126][rank - 1], "signature rank proficiency")
    approx(full.inCombat.panel.fireDmg, [40, 44, 48, 52, 56][rank - 1] / 100, "signature rank fire damage")
    const prepared = createInCombatPanelCalculator(catalog, request)
    approx(prepared.scoreOnlyFromSummary(new Map(), new Map()).finalDamage, full.damage.totalFinalDamage, "signature score parity")
    request.combatBuffs.runtimeInputs = { [`wEngine:${signature.id}.self`]: {
        effects: { "pheony-engine-fire-damage": { coverage: 0 } },
    } }
    const inactive = calculateInCombatPanel(catalog, request)
    approx(inactive.inCombat.panel.fireDmg, 0, "signature conditional fire bonus disabled")
    approx(inactive.inCombat.panel.anomalyProficiency, full.inCombat.panel.anomalyProficiency, "signature unconditional proficiency retained")
}
approx(base.inCombat.panel.anomalyProficiency, 201, "F core proficiency")
approx(calc({ core: "none" }).inCombat.panel.anomalyProficiency, 159, "unupgraded core proficiency")
approx(calc({ buffs: [] }).inCombat.panel.anomalyProficiency, 116, "disabled core proficiency")
approx(base.damage.events[0].multipliers.anomalyCritRate, .3, "base anomaly crit rate")
approx(base.damage.events[0].multipliers.anomalyCritDmg, .8, "core + additional + main release crit damage")
approx(base.damage.totalFinalDamage, base.inCombat.panel.atk * 2.225 * 2.01 * 2 * 794 / (794 + 953) * 1.24,
    "independent self burn release formula")
for (const [profile, category, values] of [["basic_final_release", "basic", [225, 445, 525]], ["soul_fire_release", "chain", [300, 597, 705]]]) {
    for (const [i, level] of [1, 12, 16].entries()) {
        const resolved = anomalyReleaseProfile(agent, profile, "fire", { skillLevelsByCategory: { [category]: level } })
        assert.equal(resolved.expression.value, values[i])
        approx(calc({ profile, level }).damage.events[0].multipliers.baseMultiplier, .5 * values[i] / 100, `${profile} level ${level}`)
    }
}
assert.equal(anomalyReleaseProfile(agent, "potential_fixed_release", "fire", { cinemaLevel: 0 }), null)
assert.equal(anomalyReleaseProfile(agent, "potential_fixed_release", "fire", { cinemaLevel: 4 }).expression.value, 600)
assert.throws(() => anomalyReleaseProfile(agent, "basic_final_release", "fire", { skillLevelsByCategory: { basic: 17 } }))
approx(calc({ cinema: 1 }).damage.events[0].multipliers.anomalyCritDmg, 1.05, "C1 main release crit damage")
const extra = calc({ cinema: 4, profile: "potential_fixed_release" })
approx(extra.damage.events[0].multipliers.baseMultiplier, 6, "C4 fixed release multiplier")
approx(extra.damage.events[0].multipliers.anomalyCritDmg, .65, "C4 excludes main release 40%")

const burnEvent = { id: "burn", kind: "anomaly", settlementType: "attribute", anomalyEffect: "burn", count: 1, stunned: false }
approx(calc({ event: burnEvent }).damage.events[0].multipliers.anomalyCritDmg, .4, "ordinary burn excludes main release crit damage")
approx(calc({ cinema: 2, event: burnEvent }).damage.events[0].multipliers.baseMultiplier, 12, "C2 full burn has 24 ticks")
approx(calc({ cinema: 2, event: { ...burnEvent, procCount: 1 } }).damage.events[0].multipliers.baseMultiplier, .5, "C2 preserves manual one tick")
const disorder = calc({ cinema: 2, event: { id: "disorder", kind: "disorder", previousAnomalyEffect: "burn", elapsedSeconds: 0, stunned: false } })
approx(disorder.damage.events[0].multipliers.baseMultiplier, 16.5, "C2 burn disorder 450% + 24 * 50%")
approx(disorder.damage.events[0].multipliers.anomalyCrit, 1, "disorder cannot crit")
approx(calc({ cinema: 2 }).damage.events[0].multipliers.baseMultiplier, 2.225, "C2 must not extend release ticks")
approx(calc({ cinema: 6 }).damage.events[0].multipliers.defense, 794 / (794 + 953 * .6), "C6 release ignores 40% defense")
approx(calc({ cinema: 6, event: burnEvent }).damage.events[0].multipliers.defense, 794 / (794 + 953), "C6 burn does not ignore defense")
approx(calc({ cinema: 6 }).damage.events[0].multipliers.resistance, 1.15, "C6 resistance ignored once")
for (const mastery of [155, 205, 255, 300]) {
    const changed = structuredClone(catalog)
    changed.agentsMap.get("pheony").level60.anomalyMastery = mastery - 36 // F nodes add 36.
    const result = calc({}, changed)
    approx(result.outOfCombat.panel.anomalyMastery, mastery, "test initial mastery")
    approx(result.damage.events[0].multipliers.anomalyCritRate, Math.min(1, .3 + (mastery - 155) * .007), "initial mastery conversion")
    const withCombatMastery = calc({ manualStats: [{ stat: "anomalyMastery", value: 100, mode: "flat" }] }, changed)
    approx(withCombatMastery.damage.events[0].multipliers.anomalyCritRate, result.damage.events[0].multipliers.anomalyCritRate,
        "in-combat mastery must not raise anomaly crit")
    approx(calc({ buffs: [] }, changed).damage.events[0].multipliers.anomalyCritRate, 0, "disabled core removes mastery conversion")
}

for (const group of agent.skillGroups) {
    const request = input()
    request.damage.events = group.events
    request.damage.selectedEventId = group.events[0].id
    const result = calculateInCombatPanel(catalog, request)
    assert.equal(result.damage.events.length, group.events.length)
    assert.ok(result.damage.events.every(event => event.finalDamage > 0), `${group.id} rows must resolve`)
}

for (const options of [{}, { cinema: 1 }, { cinema: 2 }, { cinema: 4, profile: "potential_fixed_release" }, { cinema: 6 }, { event: burnEvent }]) {
    const request = input(options)
    const prepared = createInCombatPanelCalculator(catalog, request)
    const expected = prepared.calculate([], { round: false }).damage.totalFinalDamage
    approx(calculateInCombatPanel(catalog, request).damage.totalFinalDamage, expected, "prepared parity")
    const dense = prepared.compileDensePanelScoreTarget({ statIds: [], setIds: [], setIndexById: new Map() })
    const scores = [prepared.scoreOnlyFromSummary(new Map(), new Map()), prepared.scoreOnlyFromSummaryLegacy(new Map(), new Map()),
        prepared.scoreOnlyFromIndexedSummary([], [], [], [], new Map())]
    // General initial-stat formulas use the existing non-dense optimizer fallback.
    assert.equal(dense, null)
    scores.forEach((score, i) => approx(score.finalDamage, expected, `score path ${i}: ${JSON.stringify(options)}`))
}

// Replace the initial-stat formulas with their known value at the fixture's
// 154 mastery to isolate dense/fixed kernels without broadening formula support.
const denseCatalog = structuredClone(catalog)
denseCatalog.agentsMap.get("pheony").combatBuffs.corePassive.effects = agent.combatBuffs.corePassive.effects
    .map(rule => rule.type === "formula" ? { id: rule.id, type: "fixed", stat: rule.stat,
        value: 30, mode: "flat", target: rule.target } : rule)
for (const options of [{}, { cinema: 6 }, { cinema: 4, profile: "potential_fixed_release" }]) {
    const request = input(options)
    const expected = calculateInCombatPanel(catalog, request).damage.totalFinalDamage
    const prepared = createInCombatPanelCalculator(denseCatalog, request)
    const dense = prepared.compileDensePanelScoreTarget({ statIds: [], setIds: [], setIndexById: new Map() })
    assert.ok(dense)
    approx(dense.scoreDense(new Float64Array(), new Int16Array()).finalDamage, expected, "isolated dense release")
    approx(dense.compileForSetCounts(new Int16Array()).scoreScalar(new Float64Array()).finalDamage, expected, "isolated fixed release")
}

const mainStats = [
    { stat: "hpFlat", value: 2200, mode: "flat" }, { stat: "atkFlat", value: 316, mode: "flat" },
    { stat: "defFlat", value: 184, mode: "flat" }, { stat: "anomalyProficiency", value: 92, mode: "flat" },
    { stat: "fireDmg", value: 30, mode: "flat" }, { stat: "anomalyMastery", value: 30, mode: "pct" },
]
const store = { currentOwnerId: "default", driveDiscs: mainStats.flatMap((mainStat, i) => [0, 1].map(variant => ({
    id: `pheony-${i}-${variant}`, ownerId: "default", setId: "swing_jazz", partition: i + 1, rarity: "S", level: 15,
    maxLevel: 15, mainStat, subStats: [{ stat: "anomalyProficiency", value: variant * 9, mode: "flat" }],
}))) }
const request = { ...input({ cinema: 6 }), settings: { objective: "damage", algorithm: "exact-super-bound",
    fourPieceSetIds: ["swing_jazz"], twoPieceSetIds: ["swing_jazz"], minimums: {}, disableParallel: true } }
const optimized = optimizeDriveDiscs(catalog, store, request)
assert.ok(optimized.results.length > 0)
for (const row of optimized.results) {
    const full = calculateInCombatPanel(catalog, { ...request, driveDiscs: row.driveDiscs,
        combatBuffs: { ...request.combatBuffs, activeBuffIds: [...request.combatBuffs.activeBuffIds, "driveDisc4pc:swing_jazz.self"] } })
    approx(row.score, full.damage.totalFinalDamage, "optimizer fallback full parity")
}
const worker = await optimizeDriveDiscsAsync(catalog, store, { ...request,
    settings: { ...request.settings, disableParallel: false, algorithm: "exact-super-bound-parallel", workerCount: 2 } })
assert.deepEqual(worker.results.map(row => row.driveDiscs.map(disc => disc.id)), optimized.results.map(row => row.driveDiscs.map(disc => disc.id)))
worker.results.forEach((row, i) => approx(row.score, optimized.results[i].score, "worker score parity"))
console.log("Pheony maintenance, skill scaling, cinema, crit, scoring and optimizer/worker tests passed.")
