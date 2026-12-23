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
            events: events ?? resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events,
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
assert.deepEqual(cleanedAgent.combatBuffs, agent.combatBuffs, "saving must keep every combat effect")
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

// 4. Hand-calculated default Ultimate. Signature R1 gives the squad +10% and +10.2% DMG at full stacks.
const defenseMultiplier = pen => 794 / (794 + 952.8 * (1 - pen))
{
    const result = calc()
    assert.equal(result.damage.events.length, 1)
    approx(result.damage.totalFinalDamage, 1401 * 42.342 * (1 + 0.202 + 0.1) * (1 + 0.05 * 0.5) * defenseMultiplier(0.384) * 0.8 * 1.5, "default Ultimate")
    approx(result.inCombat.panel.penRatio, 0.384, "the core PEN buff only reaches other squad members")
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
        mainStatLimits: agent.preferredDriveDiscs.mainStatLimits, topN: 10,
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

console.log("Rina: source tables, core nodes, default Ultimate oracle, potential P0-P6, cinemas, teammate exclusion, scoring paths and optimizer Top 10 passed")
