import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("rina")
const skills = catalog.agentSkillsMap.get("rina")
const signature = catalog.wEnginesMap.get("zzz_wiki_218")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/rina-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const selfIds = [
    "agent:rina.corePassive",
    "agent:rina.additionalAbility",
    "wEngine:zzz_wiki_218.self",
    "wEngine:zzz_wiki_218.team",
]
const target = {
    defense: 952.8,
    levelCoefficient: 794,
    stunMultiplierPercent: 150,
    resistanceByElement: { physical: 0, ether: 0, fire: 0, ice: 0, electric: 20, wind: 0 },
}
const levels = value => ({ basic: value, dodge: value, assist: value, special: value, chain: value })

function buildInput(overrides = {}) {
    const { ids = selfIds, events, skillLevel = 12, stunMultiplierPercent = 150, ...rest } = overrides
    const cinemaLevel = rest.cinemaLevel ?? 0
    return {
        agentId: "rina",
        coreSkillLevel: "F",
        cinemaLevel,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_218",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [...ids], runtimeInputs: {} },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: levels(skillLevel),
            target: { ...target, stunMultiplierPercent },
            events: events ?? resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, rest.potentialLevel ?? 0).events,
        },
        ...rest,
    }
}
const calc = overrides => calculateInCombatPanel(catalog, buildInput(overrides))
const disc = (partition, stat, value, setId = "none", subStats = []) => ({ setId, partition, mainStat: { stat, value }, subStats })
const direct = (categoryId, moveId, rowId = "damage", extra = {}) => ({
    id: `${moveId}_${rowId}`, kind: "direct", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "rina", categoryId, moveId, rowId }, ...extra,
})
const anomaly = (settlementType, anomalyEffect, extra = {}) => ({
    id: `${settlementType}_${anomalyEffect}`, kind: "anomaly", settlementType, anomalyEffect,
    ...(settlementType === "attribute" ? { anomalyVariant: "normal" } : { elapsedSeconds: 0 }),
    count: 1, stunned: true, critMode: "expected", ...extra,
})

// 1. Catalogue, maintenance round-trip, signature link and teammate preservation.
assert.ok(agent && skills && signature)
assert.notEqual(agent.hidden, true)
assert.equal(agent.attribute, "electric")
assert.equal(agent.specialty, "support")
assert.deepEqual(agent.attackTypes, ["strike"])
assert.equal(agent.images.portrait, "/assets/agents/rina-8810b18a.webp")
assert.equal(agent.defaultTeammates, undefined)
assert.equal(agent.skillGroups, undefined)
assert.equal(signature.relatedAgentId, "rina")
assert.equal(catalog.wEngines.filter(item => item.relatedAgentId === "rina").length, 1)
for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}
const cleanedAgent = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
assert.deepEqual(cleanedAgent.defaultCalculationConfig, agent.defaultCalculationConfig, "saving must keep the default objective")
{
    const stripCinDefault = list => list.map(({ defaultChecked, ...rest }) => rest)
    const rawDisk = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8")).agents.find(item => item.id === "rina")
    const rawCleaned = cleanMaintenanceItem("agents", structuredClone(rawDisk), catalog)
    assert.deepEqual(
        { ...rawCleaned.combatBuffs, cinemaBuffs: stripCinDefault(rawCleaned.combatBuffs.cinemaBuffs) },
        { ...rawDisk.combatBuffs, cinemaBuffs: stripCinDefault(rawDisk.combatBuffs.cinemaBuffs) },
        "raw combat buffs (linked refs plus inline potential rules) round-trip cleanly",
    )
    assert.deepEqual(cleanedAgent.combatBuffs.corePassive, agent.combatBuffs.corePassive, "inline corePassive keeps every potential rule and sync modifier")
    assert.deepEqual(cleanedAgent.combatBuffs.additionalAbility.effects, [], "linked additionalAbility cleans derived effects away")
    assert.equal(cleanedAgent.combatBuffs.additionalAbility.mechanismRef.mechanismId, "perfect_waltz")
    assert.deepEqual(cleanedAgent.combatBuffs.additionalAbility.effectIds, agent.combatBuffs.additionalAbility.effectIds)
}
assert.deepEqual(cleanedAgent.potentialVision, agent.potentialVision, "saving must keep the potential levels")

const teammate = catalog.teammateCombatBuffGroups.find(group => group.id === "rina")
const teammateIds = teammate.buffs.map(buff => buff.id)
assert.deepEqual(teammateIds, ["rina.core_pen_ratio","rina.additional_electric_damage","rina.cinema_1.core_pen_ratio_amplify","rina.cinema_6.electric_damage_bonus","rina.potential.perfect_service"])
assert.equal(teammate.images.icon, agent.images.portrait)
for (const buff of teammate.buffs) for (const effect of buff.effects) {
    assert.ok(effect.requirement?.excludedAgentIds?.includes("rina"), `${buff.id}/${effect.id} must exclude its owner`)
}

// 2. Every move / row / level equals the pinned source fixture, in both directions.
let moveCount = 0
let rowCount = 0
for (const category of skills.categories) {
    for (const move of category.moves) {
        const expected = fixture.skills[move.id]
        assert.ok(expected, `${move.id} is missing from the source fixture`)
        moveCount += 1
        assert.equal(category.id, expected.categoryId, `${move.id} category`)
        assert.equal(move.name.zhCN, expected.name, `${move.id} name`)
        assert.equal(move.skillType, expected.skillType, `${move.id} skillType`)
        assert.deepEqual(move.skillTags ?? [], expected.skillTags, `${move.id} skillTags`)
        assert.equal(move.damageElement, expected.damageElement, `${move.id} damageElement`)
        assert.doesNotMatch(move.description?.zhCN ?? "", /\{CAL:/, `${move.id} keeps a client placeholder`)
        assert.deepEqual(move.rows.map(row => row.id), Object.keys(expected.rows), `${move.id} rows`)
        for (const row of move.rows) {
            rowCount += 1
            assert.equal(row.kind, expected.rows[row.id].kind, `${move.id}.${row.id} kind`)
            assert.deepEqual(row.values, expected.rows[row.id].values, `${move.id}.${row.id} values`)
        }
    }
}
assert.equal(moveCount, 13)
assert.equal(rowCount, 31)
assert.equal(moveCount, Object.keys(fixture.skills).length)
const rowOf = (categoryId, moveId, rowId) => skills.categories.find(item => item.id === categoryId)
    .moves.find(item => item.id === moveId).rows.find(item => item.id === rowId)
assert.equal(fixture.hoYoWikiKnownTypos.length, 5)
assert.equal(rowOf("chain", "ultimate_queens_attendants", "damage").values[11], 4234.2)

// 3. Core none-F: ATK nodes are base values, PEN ratio nodes are panel values.
for (const [coreSkillLevel, atk, pen] of [["none", 642, 0], ["A", 642, 4.8], ["B", 667, 4.8], ["C", 667, 9.6], ["D", 692, 9.6], ["E", 692, 14.4], ["F", 717, 14.4]]) {
    const { panel } = calc({ coreSkillLevel, ids: [], events: [] }).outOfCombat
    approx(panel.hp, 8609)
    approx(panel.def, 600)
    approx(panel.atk, atk + 684, `Core ${coreSkillLevel} ATK`)
    approx(panel.penRatio, (pen + 24) / 100, `Core ${coreSkillLevel} PEN ratio`)
    approx(panel.impact, 83)
    approx(panel.anomalyProficiency, 92)
    approx(panel.anomalyMastery, 93)
    approx(panel.energyRegen, 1.2)
}

// 4. Default non-stunned EX Special (all potentials, 0-6影) & explicit test-only stunned Ultimate hand calculations.
// Signature R1 gives the squad +10% and +10.2% DMG at full stacks.
const defenseMultiplier = pen => 794 / (794 + 952.8 * (1 - pen))
assert.equal(agent.defaultCalculationConfig.variants, undefined, "rina default extends across 0-6影 without variants")
assert.equal(agent.defaultCalculationConfig.potentialVariants, undefined, "rina default extends across P0-P6 without potentialVariants")
for (const cinemaLevel of [0, 1, 3, 6]) {
    for (let potentialLevel = 0; potentialLevel <= 6; potentialLevel += 1) {
        const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, potentialLevel)
        assert.equal(resolved.mode, "single", `C${cinemaLevel} P${potentialLevel} mode single`)
        assert.equal(resolved.name.zhCN, "0影笨蛋消失魔法", `C${cinemaLevel} P${potentialLevel} name starts with 0影`)
        assert.equal(resolved.selectedEventId, "rina_default_ex_dimwit_disappearing_trick")
        assert.equal(resolved.events.length, 1, `C${cinemaLevel} P${potentialLevel} single event only`)
        const [ev] = resolved.events
        assert.deepEqual(ev.skillRef, { agentSkillId: "rina", categoryId: "special", moveId: "ex_special_dimwit_disappearing_trick", rowId: "damage" })
        assert.equal(ev.count, 1)
        assert.equal(ev.stunned, false)
        assert.equal(ev.critMode, "expected")
    }
}
{
    const result = calc({ includeWhiteBox: true })
    assert.equal(result.damage.events.length, 1)
    assert.equal(result.damage.events[0].multipliers.stun, 1, "default EX Special is non-stunned (stun multiplier 1)")
    approx(result.damage.totalFinalDamage, 1401 * 10.927 * (1 + 0.202 + 0.1) * (1 + 0.05 * 0.5) * defenseMultiplier(0.384) * 0.8 * 1.0, "default non-stunned EX Special L12 hand calc")
    approx(result.inCombat.panel.penRatio, 0.384, "the core PEN buff only reaches other squad members")
    assert.ok(Array.isArray(result.damage.whiteBoxRows) && result.damage.whiteBoxRows.length > 0, "default EX Special includes whiteBoxRows")

    // All-potential default check: P6 adds 1.6% PEN (to 40%) and 40*8=320 ATK via core passive potential scaling
    const p6Calc = calc({ potentialLevel: 6, includeWhiteBox: true })
    approx(p6Calc.inCombat.panel.atk, 1721, "P6 default EX Special in-combat ATK = 1401 + 320")
    approx(p6Calc.damage.totalFinalDamage, 1721 * 10.927 * (1 + 0.202 + 0.1) * (1 + 0.05 * 0.5) * defenseMultiplier(0.4) * 0.8 * 1.0, "P6 default non-stunned EX Special L12 hand calc")

    // Explicit stunned Ultimate keeps Ultimate mechanic coverage independent of the default config
    const ultResult = calc({ events: [direct("chain", "ultimate_queens_attendants", "damage")] })
    approx(ultResult.damage.totalFinalDamage, 1401 * 42.342 * (1 + 0.202 + 0.1) * (1 + 0.05 * 0.5) * defenseMultiplier(0.384) * 0.8 * 1.5, "explicit stunned Ultimate hand calc")
    const crit = calc({ events: [direct("chain", "ultimate_queens_attendants", "damage", { critMode: "crit" })] }).damage
    assert.equal(crit.events[0].displaySingleDamage, Math.ceil(crit.events[0].singleDamage - 1e-9))
}

// 5. Potential P0-P6: PEN +1.6% does not grow, ATK / DEF per 1% PEN do, and both stop at 72% PEN.
for (const [potentialLevel, atkRate, defRate] of [[0, 0, 0], [1, 0, 0], [2, 3, 2.5], [3, 4.2, 3.5], [4, 5.5, 4.5], [5, 6.7, 5.5], [6, 8, 6.5]]) {
    const unlocked = potentialLevel >= 2
    for (const [discPen, ownPen] of [[0, 38.4], [24, 62.4], [32, 70.4], [40, 78.4]]) {
        const result = calc({ potentialLevel, driveDiscs: discPen ? [disc(5, "penRatio", discPen)] : [], events: [] })
        const pen = ownPen + (unlocked ? 1.6 : 0)
        approx(result.outOfCombat.panel.penRatio, ownPen / 100)
        approx(result.inCombat.panel.penRatio, pen / 100, `P${potentialLevel} PEN`)
        approx(result.inCombat.panel.atk - result.outOfCombat.panel.atk, Math.min(576, pen * atkRate), `P${potentialLevel} ATK at ${pen}%`)
        approx(result.inCombat.panel.def - result.outOfCombat.panel.def, Math.min(468, pen * defRate), `P${potentialLevel} DEF at ${pen}%`)
    }
}
{
    // P6 at 72% PEN reaches both caps exactly; combat ATK% must not feed back.
    const capped = calc({ potentialLevel: 6, driveDiscs: [disc(5, "penRatio", 32)], events: [] })
    approx(capped.inCombat.panel.atk, 1401 + 576)
    approx(capped.inCombat.panel.def, 600 + 468)
    assert.equal(calc({ potentialLevel: 6, ids: selfIds.slice(1), events: [] }).inCombat.panel.atk, 1401, "potential follows the core passive switch")
}

// 6. Additional ability, cinemas and the physical / electric split.
{
    const events = [
        direct("chain", "ultimate_queens_attendants"),
        direct("basic", "basic_whack_the_dimwit_physical", "hit_1"),
        direct("basic", "basic_whack_the_dimwit_electric", "hit_4"),
        anomaly("attribute", "shock"), anomaly("disorder", "shock"), anomaly("turbulence", "shock"), anomaly("disorder", "burn"),
    ]
    const at = (cinemaLevel, ids) => calc({ cinemaLevel, ids, events }).damage.events.map(event => event.multipliers)
    const none = at(0, [])
    const additional = at(0, ["agent:rina.additionalAbility"])
    assert.deepEqual(none.slice(0, 3).map(item => item.dmg), [1, 1, 1])
    approx(additional[0].dmg, 1.1)
    approx(additional[1].dmg, 1, "physical hits ignore the electric bonus")
    approx(additional[2].dmg, 1.1)
    approx(none[1].resistance, 1)
    approx(none[2].resistance, 0.8)
    for (const index of [4, 5]) approx(additional[index].remainingSeconds, 13, `shock duration ${index}`)
    approx(additional[6].remainingSeconds, 10, "burn keeps its duration")
    const c2 = at(2, ["agent:rina.cinema.2"])
    approx(c2[0].dmg, 1.15)
    approx(c2[1].dmg, 1.15)
    const c6 = at(6, ["agent:rina.cinema.6"])
    approx(c6[0].dmg, 1.15)
    approx(c6[1].dmg, 1)
    assert.deepEqual(agent.combatBuffs.cinemaBuffs.map(item => item.cinemaLevel), [2, 6])
    assert.deepEqual(agent.cinemaDescriptions.filter(item => item.modeled).map(item => item.cinemaLevel), [2, 6])
}

// 7. Her own teammate entry never stacks on her; another main agent still receives it.
{
    const ids = [...selfIds, "agent:rina.cinema.2", "agent:rina.cinema.6"]
    const own = calc({ cinemaLevel: 6, potentialLevel: 6, ids })
    const both = calc({ cinemaLevel: 6, potentialLevel: 6, ids: [...ids, ...teammateIds] })
    assert.deepEqual(both.inCombat.panel, own.inCombat.panel)
    approx(both.damage.totalFinalDamage, own.damage.totalFinalDamage)
    const other = activeBuffIds => calculateInCombatPanel(catalog, {
        ...buildInput({ events: [] }), agentId: "grace_howard", wEngineId: "zzz_wiki_214", combatBuffs: { activeBuffIds, runtimeInputs: {} },
    }).inCombat.panel
    assert.ok(other(teammateIds).penRatio > other([]).penRatio + 0.2)
    assert.ok(other(teammateIds).atk > other([]).atk)
}

// 8. All scoring paths agree with the ordinary calculation.
const statIds = ["hpFlat", "atkPct", "atkFlat", "defFlat", "electricDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen", "anomalyMastery", "anomalyProficiency"]
const sampleValues = [2200, 42, 316, 184, 30, 24, 18, 16.8, 9.6, 60, 0, 119]
const [set4, set2] = ["moonlight_lullaby","puffer_electro"]
const sampleDiscs = [
    disc(1, "hpFlat", 2200, set4, [{ stat: "atkPct", value: 12 }]),
    disc(2, "atkFlat", 316, set4, [{ stat: "critRate", value: 16.8 }, { stat: "atkPct", value: 30 }]),
    disc(3, "defFlat", 184, set4, [{ stat: "penFlat", value: 18 }, { stat: "penRatio", value: 24 }]),
    disc(4, "anomalyProficiency", 92, set4, [{ stat: "critDmg", value: 9.6 }]),
    disc(5, "electricDmg", 30, set2, [{ stat: "anomalyProficiency", value: 27 }]),
    disc(6, "energyRegen", 60, set2),
]
const fourPieceId = "driveDisc4pc:moonlight_lullaby.team"
for (const [label, overrides] of [
    ["P0", { ids: [...selfIds, fourPieceId] }],
    ["P6", { potentialLevel: 6, ids: [...selfIds, fourPieceId] }],
    ["P6 C6", { cinemaLevel: 6, potentialLevel: 6, ids: [...selfIds, fourPieceId, "agent:rina.cinema.2", "agent:rina.cinema.6"] }],
]) {
    const payload = buildInput(overrides)
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const setIds = [set4, set2]
    const setCounts = [4, 2]
    const setIndexById = new Map(setIds.map((item, index) => [item, index]))
    const summary = new Map(statIds.map((stat, index) => [stat, sampleValues[index]]))
    const sets = new Map([[set4, 4], [set2, 2]])
    const truth = calculateInCombatPanel(catalog, { ...payload, driveDiscs: sampleDiscs }).damage.totalFinalDamage
    approx(calculateInCombatPanel(catalog, { ...payload, driveDiscs: sampleDiscs, includeWhiteBox: true }).damage.totalFinalDamage, truth, `${label} white box`)
    approx(prepared.calculate(sampleDiscs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(sampleValues, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    if (dense) {
        approx(dense.scoreDense(sampleValues, setCounts).finalDamage, truth, `${label} dense`)
        approx(dense.compileForSetCounts(setCounts).scoreObjectiveScalar(sampleValues).finalDamage, truth, `${label} scalar`)
    }
    if (process.env.SHOW_DENSE) console.log(label, dense ? "dense" : "fallback", truth)
}

// 9. Exhaustive Top 10 oracle against every optimizer runtime, then the minimum-stat filters.
const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat
const mains = {"1":["hpFlat","hpFlat"],"2":["atkFlat","atkFlat"],"3":["defFlat"],"4":["atkPct","critDmg","anomalyProficiency"],"5":["penRatio","electricDmg"],"6":["energyRegen","atkPct"]}
const store = { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "Test" }], imports: [], driveDiscLoadouts: [], driveDiscs: [] }
for (const [slot, stats] of Object.entries(mains)) stats.forEach((stat, index) => {
    const partition = Number(slot)
    const subs = [["atkPct", 3 * (index + 1)], ["anomalyProficiency", 9 * (3 - index)], ["critRate", 2.4 * (index + 1)], ["critDmg", 4.8 * (partition % 3 + 1)], ["atkFlat", 19 * (partition % 2 + 1)]]
    store.driveDiscs.push({
        id: `rina_${slot}_${index + 1}`, ownerId: "default", setId: partition <= 4 ? set4 : set2, partition,
        rarity: "S", level: 15, maxLevel: 15, mainStat: { stat, value: maxMain[stat] },
        subStats: subs.filter(([sub]) => sub !== stat).slice(0, 4).map(([sub, value]) => ({ stat: sub, value })),
        source: { type: "test", sequence: store.driveDiscs.length + 1 },
    })
})
const request = {
    ...buildInput({ ids: [...selfIds, fourPieceId], potentialLevel: 6 }),
    settings: {
        algorithm: "exact-super-bound", enableUpperBoundPruning: true, fourPieceSetIds: [set4], twoPieceSetIds: [set2],
        mainStatLimits: { 4: [], 5: [], 6: [] }, topN: 10,
    },
}
const oracle = []
const enumerate = chosen => {
    if (chosen.length === 6) {
        const result = calculateInCombatPanel(catalog, { ...request, driveDiscs: chosen })
        oracle.push({ ids: chosen.map(item => item.id), score: result.damage.totalFinalDamage, panel: result.outOfCombat.panel })
        return
    }
    for (const item of store.driveDiscs.filter(entry => entry.partition === chosen.length + 1)) enumerate([...chosen, item])
}
enumerate([])
oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
assert.ok(oracle.length > 10)
const matches = (result, expected, label) => {
    assert.equal(result.results.length, Math.min(10, expected.length), `${label} length`)
    result.results.forEach((entry, index) => {
        approx(entry.score, expected[index].score, `${label} rank ${index + 1} score`)
        assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), expected[index].ids, `${label} rank ${index + 1}`)
    })
}
// Defaults only accept PEN. Explicit empty lists also admit electric damage.
const penDiscIds = new Set(store.driveDiscs.filter(d => d.partition === 5 && d.mainStat.stat === "penRatio").map(d => d.id))
const penOracle = oracle.filter(entry => penDiscIds.has(entry.ids[4]))
assert.equal(penOracle.length, 24)
matches(optimizeDriveDiscs(catalog, store, {
    ...request, settings: { ...request.settings, mainStatLimits: {} },
}), penOracle, "recommended PEN")
matches(optimizeDriveDiscs(catalog, store, request), oracle, "sync")
matches(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, request), oracle, "browser runtime")
matches(await optimizeDriveDiscsAsync(catalog, store, {
    ...request, settings: { ...request.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
}), oracle, "node workers")
for (const [minimums, passes] of [
    [{ penRatio: 70 }, panel => panel.penRatio >= 0.7 - 1e-9],
    [{ energyRegen: 1.9 }, panel => panel.energyRegen >= 1.9 - 1e-9],
]) {
    const expected = oracle.filter(entry => passes(entry.panel))
    assert.ok(expected.length > 0 && expected.length < oracle.length, `${JSON.stringify(minimums)} must filter some combinations`)
    matches(optimizeDriveDiscs(catalog, store, { ...request, settings: { ...request.settings, minimums } }), expected, JSON.stringify(minimums))
}

console.log("Rina: source tables, core nodes, default non-stunned EX Special oracle across P0-P6/0-6影 and explicit Ultimate oracle, potential P0-P6, cinemas, teammate exclusion, scoring paths and optimizer Top 10 passed")


// 10. 4D Rina: shared links, team-only core PEN & C1 isolation, linked potential pen/ATK/DEF effective-value sync, runtime param op validation & Top 10.
{
    const { sharedMechanismCatalogReferenceIssues, usesSharedMechanism, applySharedMechanismFormulaModifiers } = await import("../core/sharedMechanism.js")
    const { calculateCustomPanelInCombat, createCustomPanelCalculator, customPanelValuesFromOutOfCombatPanel } = await import("../core/customPanel-core.js")

    const rawAgentsDoc = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
    const rawBuffsDoc = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
    const rawRina = rawAgentsDoc.agents.find(item => item.id === "rina")
    const rawRinaGroup = rawBuffsDoc.teammates.find(item => item.id === "rina")

    assert.equal(rawRina.combatBuffs.corePassive.mechanismRef, undefined, "Rina self corePassive stays inline")
    assert.equal(rawRina.combatBuffs.corePassive.effects.length, 3, "self corePassive keeps 3 potential rules inline")
    assert.equal(rawRina.combatBuffs.additionalAbility.mechanismRef.mechanismId, "perfect_waltz")
    assert.deepEqual(rawRina.combatBuffs.additionalAbility.effects, [])
    assert.equal(rawRina.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6).mechanismRef.mechanismId, "cinema_6_electric_dmg")
    assert.equal(rawRina.combatBuffs.sharedMechanisms.length, 4)

    assert.deepEqual(rawRinaGroup.buffs.map(b => b.id), teammateIds)
    const waltzTeamEffectIdsExpected = {
        electric_dmg_bonus: "rina_additional_electric_damage",
        shock_duration_attribute: "rina_additional_shock_duration_attribute",
        shock_duration_disorder: "rina_additional_shock_duration_disorder",
        shock_duration_turbulence: "rina_additional_shock_duration_turbulence",
    }
    const linkedTeamRefs = {
        "rina.core_pen_ratio": { mechanismId: "core_pen_ratio_to_others", effectIds: { core_pen_ratio: "rina_core_pen_ratio" } },
        "rina.additional_electric_damage": { mechanismId: "perfect_waltz", effectIds: waltzTeamEffectIdsExpected },
        "rina.cinema_1.core_pen_ratio_amplify": { mechanismId: "cinema_1_core_pen_amplify", effectIds: {}, modifierIds: { c1_pen_amplify_modifier: "rina_cinema_1_amplify_core_pen_ratio" } },
        "rina.cinema_6.electric_damage_bonus": { mechanismId: "cinema_6_electric_dmg", effectIds: { electric_dmg_c6: "rina_cinema_6_electric_damage_bonus" } },
    }
    for (const [buffId, expected] of Object.entries(linkedTeamRefs)) {
        const rawBuff = rawRinaGroup.buffs.find(b => b.id === buffId)
        assert.equal(usesSharedMechanism(rawBuff), true, `${buffId} uses shared mechanism`)
        assert.deepEqual(rawBuff.mechanismRef, { agentId: "rina", mechanismId: expected.mechanismId })
        assert.deepEqual(rawBuff.effects, [])
        assert.deepEqual(rawBuff.buffModifiers, [])
        if (expected.modifierIds) assert.deepEqual(rawBuff.modifierIds, expected.modifierIds)
        if (expected.effectIds !== undefined) assert.deepEqual(rawBuff.effectIds, expected.effectIds)
    }
    assert.deepEqual(rawRina.combatBuffs.additionalAbility.effectIds, {
        electric_dmg_bonus: "rina-additional-electric-dmg",
        shock_duration_attribute: "rina-additional-shock-duration-attribute",
        shock_duration_disorder: "rina-additional-shock-duration-disorder",
        shock_duration_turbulence: "rina-additional-shock-duration-turbulence",
    })
    const teamPotential = rawRinaGroup.buffs.find(b => b.id === "rina.potential.perfect_service")
    assert.equal(teamPotential.mechanismRef, undefined, "team potential perfect_service stays independent inline")
    assert.equal(teamPotential.effects.length, 10)
    assert.equal(teamPotential.runtimeParameters[0].id, "potentialLevel")
    assert.deepEqual(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents, rawBuffsDoc.teammates), [])

    // Core passive PEN is strictly other-character only: Rina never receives 25%*pen + 12 core pen or its C1 boost on herself.
    for (const potentialLevel of [0, 2, 6]) {
        const r = calc({ potentialLevel, ids: ["agent:rina.corePassive"], events: [] })
        approx(r.inCombat.panel.penRatio, r.outOfCombat.panel.penRatio + (potentialLevel >= 2 ? 0.016 : 0), `Rina own PEN excludes team core PEN at P${potentialLevel}`)
        const rBoth = calc({ potentialLevel, ids: ["agent:rina.corePassive", ...teammateIds], events: [] })
        approx(rBoth.inCombat.panel.penRatio, r.inCombat.panel.penRatio, `Rina self + all team entries PEN unchanged at P${potentialLevel}`)
    }

    // Team core pen linked formula on Grace: source 50 -> +24.5%, C1 -> x1.3 = +31.85%; source 72 -> +30%, C1 -> +39%; C1 alone -> 0; explicit coverage 0 -> 0.
    const gracePenDelta = (ids, rt = {}) => {
        const r = calculateInCombatPanel(catalog, {
            agentId: "grace_howard", coreSkillLevel: "F", wEngineId: "zzz_wiki_214", driveDiscs: [],
            combatBuffs: { activeBuffIds: ids, runtimeInputs: rt },
            damage: { agentLevel: 60, skillLevelsByCategory: levels(12), events: [] },
        })
        return (r.inCombat.panel.penRatio - r.outOfCombat.panel.penRatio) * 100
    }
    const TC = "rina.core_pen_ratio", TC1 = "rina.cinema_1.core_pen_ratio_amplify"
    const srcRt = (sv, cov = 1) => ({ [TC]: { effects: { rina_core_pen_ratio: { sourceValue: sv, sourceManual: true, coverage: cov } } } })
    approx(gracePenDelta([TC], srcRt(50)), 24.5, "linked team core pen sv=50 -> 24.5%")
    approx(gracePenDelta([TC, TC1], srcRt(50)), 31.85, "linked team core pen + linked C1 sv=50 -> 31.85%")
    approx(gracePenDelta([TC, TC1], srcRt(72)), 39, "linked team core pen + linked C1 sv=72 -> 39% (cap 30 before x1.3)")
    approx(gracePenDelta([TC1], srcRt(50)), 0, "linked C1 alone grants 0 without base core pen")
    approx(gracePenDelta([TC, TC1], srcRt(50, 0)), 0, "team core coverage 0 zeroes both base and C1")
    approx(gracePenDelta([TC, TC1], srcRt(50, 0.5)), 15.925, "team core coverage 0.5 -> base 12.25 x1.3 = 15.925")
    // Runtime preprocessed helper strips our op from active buffs and never mutates input runtimeInputs or catalog rules.
    {
        const deepFrozenInput = JSON.parse(JSON.stringify(srcRt(50, 0.5)))
        const snapshot = JSON.stringify(deepFrozenInput)
        applySharedMechanismFormulaModifiers({ activeCatalogBuffs: [], activeAgentBuffs: [], runtimeInputs: deepFrozenInput })
        assert.equal(JSON.stringify(deepFrozenInput), snapshot, "runtime input object not mutated by preprocessed modifier pass")
    }

    // P2/P5/P6 pen rule coverage 0/0.5/1 -> effective pen matches panel inCombat penRatio and drives ATK & DEF together.
    for (const [potentialLevel, atkRate, defRate] of [[2, 3, 2.5], [5, 6.7, 5.5], [6, 8, 6.5]]) {
        for (const discPen of [0, 32, 40]) {
            for (const cov of [0, 0.5, 1]) {
                const rt = { "agent:rina.corePassive": { effects: { "rina-potential-pen-ratio": { coverage: cov } } } }
                const r = calc({ potentialLevel, driveDiscs: discPen ? [disc(5, "penRatio", discPen)] : [], combatBuffs: { activeBuffIds: ["agent:rina.corePassive"], runtimeInputs: rt }, events: [] })
                const effPenPct = r.outOfCombat.panel.penRatio * 100 + 1.6 * cov
                approx(r.inCombat.panel.penRatio * 100, effPenPct, `P${potentialLevel} effPen at cov=${cov} discPen=${discPen}`)
                approx(r.inCombat.panel.atk - r.outOfCombat.panel.atk, Math.min(576, effPenPct * atkRate), `P${potentialLevel} ATK reads same effective pen cov=${cov} discPen=${discPen}`)
                approx(r.inCombat.panel.def - r.outOfCombat.panel.def, Math.min(468, effPenPct * defRate), `P${potentialLevel} DEF reads same effective pen cov=${cov} discPen=${discPen}`)
            }
        }
    }
    // P0/P1 remain unaffected even if coverage 1 is injected.
    for (const potentialLevel of [0, 1]) {
        const r = calc({ potentialLevel, combatBuffs: { activeBuffIds: ["agent:rina.corePassive"], runtimeInputs: { "agent:rina.corePassive": { effects: { "rina-potential-pen-ratio": { coverage: 1 } } } } }, events: [] })
        approx(r.inCombat.panel.penRatio, r.outOfCombat.panel.penRatio, `P${potentialLevel} minPotentialLevel blocks potential pen`)
        approx(r.inCombat.panel.atk - r.outOfCombat.panel.atk, 0, `P${potentialLevel} no potential atk bonus`)
    }
    // Individual ATK rule own coverage still independent: setting ATK formula rule coverage 0 zeroes ATK conversion only.
    {
        const rt = { "agent:rina.corePassive": { effects: { "rina-potential-pen-ratio": { coverage: 1 }, "rina-potential-atk": { coverage: 0 } } } }
        const r = calc({ potentialLevel: 6, combatBuffs: { activeBuffIds: ["agent:rina.corePassive"], runtimeInputs: rt }, events: [] })
        approx(r.inCombat.panel.atk - r.outOfCombat.panel.atk, 0, "ATK rule own coverage 0 respected")
        approx(r.inCombat.panel.def - r.outOfCombat.panel.def, 260, "DEF conversion unaffected by ATK rule coverage")
    }

    // Linked additionalAbility (4 rules) and C6 rules preserve per-rule coverage and effect IDs; Rina additional extends any shock applier.
    {
        const events = [anomaly("disorder", "shock"), anomaly("turbulence", "shock"), anomaly("disorder", "burn")]
        const rt = { "agent:rina.additionalAbility": { effects: {
            "rina-additional-electric-dmg": { coverage: 0 },
            "rina-additional-shock-duration-attribute": { coverage: 0 },
            "rina-additional-shock-duration-disorder": { coverage: 0.5 },
            "rina-additional-shock-duration-turbulence": { coverage: 0 },
        } } }
        const r = calc({ ids: ["agent:rina.additionalAbility"], combatBuffs: { activeBuffIds: ["agent:rina.additionalAbility"], runtimeInputs: rt }, events })
        approx(r.damage.events[0].multipliers.remainingSeconds, 11.5, "linked Rina additional shock disorder cov 0.5 -> 11.5s")
        approx(r.damage.events[1].multipliers.remainingSeconds, 10, "linked Rina additional turbulence cov 0 -> 10s")
        approx(r.damage.events[2].multipliers.remainingSeconds, 10, "burn duration untouched by Rina additional")
        // Team linked additional + C6 on Grace: shock disorder gets +3s, electric dmg +10% from additional even when C6 off.
        const zy = calculateInCombatPanel(catalog, {
            agentId: "grace_howard", coreSkillLevel: "F", wEngineId: "zzz_wiki_214", driveDiscs: [],
            combatBuffs: { activeBuffIds: ["rina.additional_electric_damage", "rina.cinema_6.electric_damage_bonus"], runtimeInputs: {} },
            damage: { agentLevel: 60, skillLevelsByCategory: levels(12), target, events: [...events, direct("chain", "ultimate_queens_attendants").skillRef ? { ...events[2] } : events[0]] },
        })
        approx(zy.damage.events[0].multipliers.remainingSeconds, 13, "Grace gets linked team Rina additional +3s shock disorder")
    }

    // Scoring parity for P6 partial pen coverage and linked self buffs (compiled paths & safe dense fallback).
    {
        const statIdsLocal = ["atkPct", "atkFlat", "penRatio", "critRate", "critDmg", "energyRegen"]
        const discsLocal = [
            disc(1, "hpFlat", 0, set4, [{ stat: "critRate", value: 16.8 }]),
            disc(2, "atkFlat", 316, set4, [{ stat: "critDmg", value: 48 }]),
            disc(3, "defFlat", 0, set4, [{ stat: "atkPct", value: 12 }]),
            disc(4, "atkPct", 30, set4, []),
            disc(5, "penRatio", 24, set2, []),
            disc(6, "energyRegen", 60, set2, []),
        ]
        const valsLocal = statIdsLocal.map(stat => discsLocal.reduce((sum, d) => sum + (d.mainStat.stat === stat ? d.mainStat.value : 0) + (d.subStats ?? []).filter(s => s.stat === stat).reduce((a, b) => a + b.value, 0), 0))
        for (const cov of [0, 0.5, 1]) {
            const payload = buildInput({
                potentialLevel: 6, cinemaLevel: 6,
                ids: [...selfIds, "agent:rina.cinema.2", "agent:rina.cinema.6", "driveDisc4pc:moonlight_lullaby.team"],
                combatBuffs: { activeBuffIds: [...selfIds, "agent:rina.cinema.2", "agent:rina.cinema.6", "driveDisc4pc:moonlight_lullaby.team"], runtimeInputs: { "agent:rina.corePassive": { effects: { "rina-potential-pen-ratio": { coverage: cov } } } } },
            })
            const truth = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discsLocal }).damage.totalFinalDamage
            approx(calculateInCombatPanel(catalog, { ...payload, driveDiscs: discsLocal, includeWhiteBox: true }).damage.totalFinalDamage, truth, `Rina 4C/D whitebox cov=${cov}`)
            const prep = createInCombatPanelCalculator(catalog, payload)
            const summary = new Map(statIdsLocal.map((s, i) => [s, valsLocal[i]]))
            const sets = new Map([[set4, 4], [set2, 2]])
            approx(prep.calculate(discsLocal).damage.totalFinalDamage, truth, "Rina prepared parity")
            approx(prep.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, "Rina legacy parity")
            approx(prep.scoreOnlyFromSummary(summary, sets).finalDamage, truth, "Rina compiled parity")
            approx(prep.scoreOnlyFromIndexedSummary(valsLocal, statIdsLocal, [4, 2], [set4, set2], new Map([[set4, 0], [set2, 1]])).finalDamage, truth, "Rina indexed parity")
            const dense = prep.compileDensePanelScoreTarget({ statIds: statIdsLocal, setIds: [set4, set2], setIndexById: new Map([[set4, 0], [set2, 1]]) })
            if (dense) approx(dense.scoreDense(valsLocal, [4, 2]).finalDamage, truth, "Rina dense parity")

            const baseOut = calculateInCombatPanel(catalog, { ...payload, driveDiscs: [], combatBuffs: { activeBuffIds: [], runtimeInputs: {} } }).outOfCombat.panel
            const cInput = { ...payload, customPanel: { ...customPanelValuesFromOutOfCombatPanel(baseOut), penRatio: baseOut.penRatio * 100 } }
            const cc = createCustomPanelCalculator(catalog, cInput)
            approx(calculateCustomPanelInCombat(catalog, cInput, { round: false }).damage.totalFinalDamage, cc.calculate({ round: false }).damage.totalFinalDamage, "custom panel normal parity")
        }
    }

    // Maintenance validation negatives for scaleFormulaParameterByCoverage and reverse-reference checks.
    {
        const invalidCases = [
            m => { m.factor = 1.2 },
            m => { m.parameter = "x" },
            m => { m.parameter = "" },
            m => { m.baseValue = "bad" },
            m => { m.sourceEffectId = "" },
            m => { m.targetBuffIds = ["skill:kafka:special:x"] },
            m => { m.value = 3 },
            m => { m.parameterDeltas = { penBonus: 1 } },
        ]
        for (const [i, mutate] of invalidCases.entries()) {
            const draft = structuredClone(rawRina)
            mutate(draft.combatBuffs.corePassive.buffModifiers[0])
            assert.equal(validateMaintenanceItem("agents", draft, { combatBuffs: rawBuffsDoc, agentSkills: skills }).ok, false, `sync modifier invalid case ${i} rejected`)
        }

        const groupNoCore = { ...structuredClone(rawRinaGroup), buffs: rawRinaGroup.buffs.filter(b => b.id !== TC) }
        assert.ok(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents, rawBuffsDoc.teammates.map(g => g.id === "rina" ? groupNoCore : g)).length > 0, "deleting team core while team C1 links it is rejected")

        const agentNoCoreMech = structuredClone(rawRina)
        agentNoCoreMech.combatBuffs.sharedMechanisms = agentNoCoreMech.combatBuffs.sharedMechanisms.filter(m => m.id !== "core_pen_ratio_to_others")
        assert.ok(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents.map(a => a.id === "rina" ? agentNoCoreMech : a), rawBuffsDoc.teammates).length > 0, "deleting team-only core mechanism while team consumers reference it is rejected")

        const agentNoWaltz = structuredClone(rawRina)
        agentNoWaltz.combatBuffs.sharedMechanisms = agentNoWaltz.combatBuffs.sharedMechanisms.filter(m => m.id !== "perfect_waltz")
        assert.ok(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents.map(a => a.id === "rina" ? agentNoWaltz : a), rawBuffsDoc.teammates).length > 0, "deleting linked waltz mechanism is rejected")

        const groupNoC1 = { ...structuredClone(rawRinaGroup), buffs: rawRinaGroup.buffs.filter(b => b.id !== TC1) }
        assert.deepEqual(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents, rawBuffsDoc.teammates.map(g => g.id === "rina" ? groupNoC1 : g)), [], "deleting dependent team C1 itself is allowed")
    }

    // Exhaustive Top 10 (sync + browser runtime + Node Worker) for P6 pen coverage 0.5 self build AND cross-character linked team buffs on Zhu Yuan.
    const runTop10Oracle = async (label, baseReq, reqSettings) => {
        const fullReq = { ...baseReq, settings: { ...baseReq.settings, ...reqSettings } }
        const slotBuckets = Array.from({ length: 6 }, (_, i) => store.driveDiscs.filter(d => d.partition === i + 1))
        const all = []
        const walk = (chosen, depth) => {
            if (depth === 6) {
                all.push({ ids: chosen.map(d => d.id), score: calculateInCombatPanel(catalog, { ...fullReq, driveDiscs: chosen }).damage.totalFinalDamage })
                return
            }
            for (const item of slotBuckets[depth]) walk([...chosen, item], depth + 1)
        }
        walk([], 0)
        all.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
        const expected = all.slice(0, 10)
        const check = (res, tag) => {
            assert.equal(res.results.length, 10, `${label} ${tag} length`)
            res.results.forEach((entry, i) => {
                assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), expected[i].ids, `${label} ${tag} rank ${i + 1} ids`)
                approx(entry.score, expected[i].score, `${label} ${tag} rank ${i + 1} score`)
            })
        }
        check(optimizeDriveDiscs(catalog, store, fullReq), "sync")
        check(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, fullReq), "browser-runtime")
        check(await optimizeDriveDiscsAsync(catalog, store, { ...fullReq, settings: { ...fullReq.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } }), "node-worker")
    }

    await runTop10Oracle("Rina P6 pen coverage 0.5", {
        ...request,
        cinemaLevel: 6,
        potentialLevel: 6,
        combatBuffs: {
            activeBuffIds: [...selfIds, "agent:rina.cinema.2", "agent:rina.cinema.6", fourPieceId],
            runtimeInputs: { "agent:rina.corePassive": { effects: { "rina-potential-pen-ratio": { coverage: 0.5 } } } },
        },
    })

    const zyMove = { id: "zy4d", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }
    await runTop10Oracle("Cross-character 4D linked team buffs on Zhu Yuan", {
        ...request,
        agentId: "zhu_yuan",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_211",
        combatBuffs: {
            activeBuffIds: [
                TC, TC1,
                "rina.additional_electric_damage",
                "nicole.core_def_reduction",
                "nicole.cinema_6.energy_field_crit_rate",
                "kafka.cinema_1.disorder_damage",
                fourPieceId,
            ],
            runtimeInputs: {
                [TC]: { effects: { rina_core_pen_ratio: { sourceValue: 60, sourceManual: true, coverage: 0.5 } } },
                "nicole.cinema_6.energy_field_crit_rate": { effects: { nicole_cinema_6_crit_rate: { stacks: 4, coverage: 0.5 } } },
            },
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: levels(12),
            target,
            events: [zyMove, anomaly("disorder", "burn", { stunned: false })],
        },
    })
}


// 11. 4D shared template scaleFormulaParameterByCoverage sourceEffectId projection mapping (self & team) + runtime penBonus values.
{
    const { projectAgentSelfMechanismBuffs, projectTeammateGroupMechanismBuffs, applySharedMechanismFormulaModifiers } = await import("../core/sharedMechanism.js")

    const srcMech = {
        id: "fixture_src_mech",
        name: { zhCN: "测试参数缩放来源机制" },
        effects: [{
            id: "tpl_src_pen",
            type: "fixed",
            stat: "penRatio",
            mode: "flat",
            value: 1.6,
            target: { kind: "default" },
            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        }],
        buffModifiers: [{
            id: "tpl_scale_mod",
            operation: "scaleFormulaParameterByCoverage",
            parameter: "penBonus",
            baseValue: 1.6,
            sourceEffectId: "tpl_src_pen",
            targetMechanismId: "fixture_formula_mech",
            targetEffectIds: ["tpl_formula_target"],
            label: { zhCN: "参数随来源覆盖率折算" },
        }],
    }
    const formulaMech = {
        id: "fixture_formula_mech",
        name: { zhCN: "测试参数缩放目标公式机制" },
        effects: [{
            id: "tpl_formula_target",
            type: "formula",
            stat: "electricDmg",
            mode: "flat",
            target: { kind: "default" },
            source: { kind: "runtime", variable: "x", defaultValue: 0, label: { zhCN: "测试基准" } },
            formula: { expression: "x + penBonus", valueUnit: "storedPercent", parameters: { penBonus: 1.6 } },
            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        }],
        buffModifiers: [],
    }

    // 1. Self: source rule in owner mechanism (corePassive), target formula in a DIFFERENT mechanism (additionalAbility).
    // Owner effectIds and target effectIds maps deliberately differ so using target's map for sourceEffectId would fail.
    const rawSelfAgent = {
        id: "rina",
        combatBuffs: {
            sharedMechanisms: [srcMech, formulaMech],
            corePassive: {
                scope: "inCombat",
                name: { zhCN: "来源链接" },
                mechanismRef: { mechanismId: "fixture_src_mech" },
                effectIds: { tpl_src_pen: "selfLegacySrcPenId" },
                modifierIds: { tpl_scale_mod: "selfLegacyScaleModId" },
                effects: [],
                buffModifiers: [],
            },
            additionalAbility: {
                scope: "inCombat",
                name: { zhCN: "公式链接" },
                mechanismRef: { mechanismId: "fixture_formula_mech" },
                effectIds: { tpl_formula_target: "selfLegacyTargetFormulaId" },
                effects: [],
                buffModifiers: [],
            },
            cinemaBuffs: [],
            skillBuffs: [],
        },
    }
    const projectedSelf = projectAgentSelfMechanismBuffs(structuredClone(rawSelfAgent))
    const projCore = projectedSelf.combatBuffs.corePassive
    const projAdd = projectedSelf.combatBuffs.additionalAbility
    assert.equal(projCore.effects[0].id, "selfLegacySrcPenId")
    assert.equal(projAdd.effects[0].id, "selfLegacyTargetFormulaId")
    assert.equal(projCore.buffModifiers[0].id, "selfLegacyScaleModId")
    assert.equal(projCore.buffModifiers[0].sourceEffectId, "selfLegacySrcPenId", "projected modifier sourceEffectId uses owner consumer.effectIds, not template ID")
    assert.deepEqual(projCore.buffModifiers[0].targetBuffIds, ["agent:rina.additionalAbility"])
    assert.deepEqual(projCore.buffModifiers[0].targetEffectIds, ["selfLegacyTargetFormulaId"])
    assert.equal(projCore.buffModifiers[0].sourceBuffId, undefined)

    const selfBuffId = "agent:rina.corePassive", selfTargetBuffId = "agent:rina.additionalAbility"
    const projectedSelfAgentForCalc = {
        ...catalog.agentsMap.get("rina"),
        combatBuffs: {
            ...projectedSelf.combatBuffs,
            skillBuffs: [],
            cinemaBuffs: [],
        },
    }
    const testCatalog = {
        ...catalog,
        agentsMap: new Map([...catalog.agentsMap.entries()].map(([k, v]) => [k, k === "rina" ? projectedSelfAgentForCalc : v])),
    }

    for (const [cov, expectedParam, expectedElectricDmg] of [[0, 0, 0], [0.5, 0.8, 0.008], [1, 1.6, 0.016]]) {
        const rt = { [selfBuffId]: { effects: { selfLegacySrcPenId: { coverage: cov } } } }
        const rtSnapshot = JSON.stringify(rt)
        const next = applySharedMechanismFormulaModifiers({
            activeAgentBuffs: [
                { id: selfBuffId, buff: projCore },
                { id: selfTargetBuffId, buff: projAdd },
            ],
            activeCatalogBuffs: [],
            runtimeInputs: rt,
        })
        const nextTargetRule = next.activeAgentBuffs.find(e => e.id === selfTargetBuffId).buff.effects[0]
        approx(nextTargetRule.formula.parameters.penBonus, expectedParam, `self projected formula penBonus at source coverage ${cov}`)
        assert.equal(next.activeAgentBuffs.find(e => e.id === selfBuffId).buff.buffModifiers.length, 0, "preprocessed modifier stripped from active self buff")
        assert.equal(JSON.stringify(rt), rtSnapshot, "user runtimeInputs coverage not rewritten")
        assert.equal(projAdd.effects[0].formula.parameters.penBonus, 1.6, "projected catalog template parameters not mutated")

        // Full calculateInCombatPanel on in-memory catalog with projected self buffs active.
        const rOn = calculateInCombatPanel(testCatalog, {
            agentId: "rina", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0, wEngineId: "zzz_wiki_218", driveDiscs: [],
            combatBuffs: { activeBuffIds: [selfBuffId, selfTargetBuffId], runtimeInputs: rt },
            damage: { agentLevel: 60, events: [] },
        })
        const rOff = calculateInCombatPanel(testCatalog, {
            agentId: "rina", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0, wEngineId: "zzz_wiki_218", driveDiscs: [],
            combatBuffs: { activeBuffIds: [selfBuffId], runtimeInputs: {} },
            damage: { agentLevel: 60, events: [] },
        })
        // Source pen rule itself is a real fixed penRatio +1.6*cov rule; isolate target formula's electricDmg output:
        approx(rOn.inCombat.panel.electricDmg - rOff.inCombat.panel.electricDmg, expectedElectricDmg, `end-to-end electricDmg from mapped penBonus at cov=${cov}`)
    }

    // Fallback: when consumer.effectIds omits source rule mapping, template source ID is used and matches projected rule ID.
    {
        const noMapAgent = structuredClone(rawSelfAgent)
        delete noMapAgent.combatBuffs.corePassive.effectIds
        const projNoMap = projectAgentSelfMechanismBuffs(noMapAgent)
        assert.equal(projNoMap.combatBuffs.corePassive.buffModifiers[0].sourceEffectId, "tpl_src_pen")
        assert.equal(projNoMap.combatBuffs.corePassive.effects[0].id, "tpl_src_pen")
        const next = applySharedMechanismFormulaModifiers({
            activeAgentBuffs: [
                { id: selfBuffId, buff: projNoMap.combatBuffs.corePassive },
                { id: selfTargetBuffId, buff: projNoMap.combatBuffs.additionalAbility },
            ],
            activeCatalogBuffs: [],
            runtimeInputs: { [selfBuffId]: { effects: { tpl_src_pen: { coverage: 0.5 } } } },
        })
        approx(next.activeAgentBuffs.find(e => e.id === selfTargetBuffId).buff.effects[0].formula.parameters.penBonus, 0.8, "fallback unmapped sourceEffectId still resolves")
    }

    // 2. Team consumers via projectTeammateGroupMechanismBuffs with legacy effectIds distinct from template IDs.
    {
        const ownerAgent = { id: "fixtureOwner", combatBuffs: { sharedMechanisms: [srcMech, formulaMech] } }
        const group = {
            id: "fixtureOwner",
            buffs: [
                {
                    id: "fixture.team.src",
                    mechanismRef: { agentId: "fixtureOwner", mechanismId: "fixture_src_mech" },
                    effectIds: { tpl_src_pen: "teamLegacySrcPenId" },
                    modifierIds: { tpl_scale_mod: "teamLegacyScaleModId" },
                    effects: [],
                    buffModifiers: [],
                },
                {
                    id: "fixture.team.tgt",
                    mechanismRef: { agentId: "fixtureOwner", mechanismId: "fixture_formula_mech" },
                    effectIds: { tpl_formula_target: "teamLegacyTargetFormulaId" },
                    effects: [],
                    buffModifiers: [],
                },
            ],
        }
        const projGroup = projectTeammateGroupMechanismBuffs(structuredClone(group), [ownerAgent])
        const teamMod = projGroup.buffs[0].buffModifiers[0]
        assert.equal(teamMod.id, "teamLegacyScaleModId")
        assert.equal(teamMod.sourceEffectId, "teamLegacySrcPenId")
        assert.deepEqual(teamMod.targetBuffIds, ["fixture.team.tgt"])
        assert.deepEqual(teamMod.targetEffectIds, ["teamLegacyTargetFormulaId"])
        for (const [cov, expected] of [[0, 0], [0.5, 0.8], [1, 1.6]]) {
            const next = applySharedMechanismFormulaModifiers({
                activeCatalogBuffs: projGroup.buffs,
                activeAgentBuffs: [],
                runtimeInputs: { "fixture.team.src": { effects: { teamLegacySrcPenId: { coverage: cov } } } },
            })
            approx(next.activeCatalogBuffs[1].effects[0].formula.parameters.penBonus, expected, `team projected penBonus at coverage ${cov}`)
        }
    }
}
