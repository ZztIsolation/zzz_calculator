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
const agent = catalog.agentsMap.get("kafka")
const skills = catalog.agentSkillsMap.get("kafka")
const signature = catalog.wEnginesMap.get("zzz_wiki_14165")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/kafka-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const selfIds = [
    "agent:kafka.corePassive",
    "agent:kafka.additionalAbility",
    "wEngine:zzz_wiki_14165.self",
    "wEngine:zzz_wiki_14165.team",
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
        agentId: "kafka",
        coreSkillLevel: "F",
        cinemaLevel,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_14165",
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
    skillRef: { agentSkillId: "kafka", categoryId, moveId, rowId }, ...extra,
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
assert.equal(agent.specialty, "anomaly")
assert.deepEqual(agent.attackTypes, ["slash"])
assert.equal(agent.images.portrait, "/assets/agents/kafka.webp")
assert.equal(agent.defaultTeammates, undefined)
assert.equal(agent.skillGroups, undefined)
assert.equal(signature.relatedAgentId, "kafka")
assert.equal(catalog.wEngines.filter(item => item.relatedAgentId === "kafka").length, 1)
for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}
const cleanedAgent = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
assert.deepEqual(cleanedAgent.defaultCalculationConfig, agent.defaultCalculationConfig, "saving must keep the default objective")
assert.deepEqual(cleanedAgent.combatBuffs, agent.combatBuffs, "saving must keep every combat effect")

const teammate = catalog.teammateCombatBuffGroups.find(group => group.id === "kafka")
const teammateIds = teammate.buffs.map(buff => buff.id)
assert.deepEqual(teammateIds, ["kafka.core.finale_sonata","kafka.additional.forgiveness_not_mercy","kafka.cinema_1.disorder_damage"])
assert.equal(teammate.images.icon, agent.images.portrait)
for (const buff of teammate.buffs) for (const effect of buff.effects) {
    assert.ok(effect.requirement?.excludedAgentIds?.includes("kafka"), `${buff.id}/${effect.id} must exclude its owner`)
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
assert.equal(moveCount, 14)
assert.equal(rowCount, 44)
assert.equal(moveCount, Object.keys(fixture.skills).length)
const rowOf = (categoryId, moveId, rowId) => skills.categories.find(item => item.id === categoryId)
    .moves.find(item => item.id === moveId).rows.find(item => item.id === rowId)
assert.equal(rowOf("chain", "ultimate_requiem_for_yesterday", "damage").values[11], 3990.5)
// The wiki publishes level-10 tables only; its additional multipliers pin the client formulas.
assert.equal(rowOf("basic", "basic_torture", "discharge_ap_bonus").values[9], 210)
assert.equal(rowOf("basic", "basic_discordant_echo", "polarized_ap_bonus").values[9], 2570)
assert.equal(rowOf("special", "ex_special_nocturne_hunt_recitative", "discharge_ap_bonus").values[9], 1840)
assert.equal(rowOf("chain", "ultimate_requiem_for_yesterday", "polarized_ap_bonus").values[9], 2570)
assert.deepEqual(rowOf("core_skill", "core_discharge", "discharge_ap_bonus").values, [232, 270, 308, 346, 384, 422, 460])

// 3. Core none-F: panel, AP passive and the disorder stun vulnerability at every level.
const polarized = (polarizedRatioPct, ref, extra = {}) => anomaly("disorder", "shock", {
    id: `polarized_${polarizedRatioPct}_${ref?.moveId ?? "none"}`, disorderType: "polarized", polarizedRatioPct,
    ...(ref ? { additionalProficiencySkillRef: { agentSkillId: "kafka", ...ref } } : {}), ...extra,
})
const coreRef = { categoryId: "core_skill", moveId: "core_discharge", rowId: "discharge_ap_bonus" }
for (const [coreSkillLevel, atk, ap, passive, discharge, stun] of [
    ["none", 797, 114, 45, 232, 18], ["A", 797, 132, 53, 270, 20], ["B", 822, 132, 60, 308, 23], ["C", 822, 150, 68, 346, 26],
    ["D", 847, 150, 75, 384, 29], ["E", 847, 168, 83, 422, 32], ["F", 872, 168, 90, 460, 35],
]) {
    const ids = ["agent:kafka.corePassive"]
    const events = [polarized(3, coreRef), polarized(3, coreRef, { id: "unstunned", stunned: false }), anomaly("attribute", "shock", { stunned: false })]
    const result = calc({ coreSkillLevel, ids, events })
    const { panel } = result.outOfCombat
    approx(panel.hp, 7788)
    approx(panel.def, 612)
    approx(panel.atk, atk + 713, `Core ${coreSkillLevel} ATK`)
    approx(panel.anomalyProficiency, ap, `Core ${coreSkillLevel} AP`)
    approx(panel.anomalyMastery, 112)
    approx(panel.energyRegen, 1.92)
    approx(result.inCombat.panel.anomalyProficiency, ap + passive, `Core ${coreSkillLevel} passive AP`)
    approx(result.damage.events[0].multipliers.additionalProficiencyMultiplier, discharge / 100, `Core ${coreSkillLevel} [掣电]`)
    approx(result.damage.events[0].multipliers.stun, 1.5, "150% is already above the floor")
    approx(result.damage.events[1].multipliers.stun, 1 + stun / 100, `Core ${coreSkillLevel} unstunned disorder`)
    approx(result.damage.events[2].multipliers.stun, 1, "attribute anomaly gets no vulnerability")
    approx(calc({ coreSkillLevel, ids, events: events.slice(0, 1), stunMultiplierPercent: 110 }).damage.events[0].multipliers.stun, 1 + stun / 100, "stunned floor")
}

// 4. Additional ability: +10 AM for every full 0.12 energy/s above 1.2, capped at +140.
for (const [erPct, mastery] of [[0, 60], [4, 60], [9, 60], [10, 70], [60, 120], [80, 140], [100, 140]]) {
    const result = calc({ ids: ["agent:kafka.additionalAbility"], driveDiscs: erPct ? [disc(6, "energyRegen", erPct)] : [], events: [] })
    approx(result.outOfCombat.panel.energyRegen, 1.2 * (1.6 + erPct / 100))
    approx(result.inCombat.panel.anomalyMastery - 112, mastery, `ER +${60 + erPct}%`)
}

// 5. Hand-calculated default: one stunned Ultimate and the polarized disorder it triggers.
{
    const result = calc()
    const [ultimate, disorder] = result.damage.events
    assert.equal(result.damage.events.length, 2)
    const atk = 872 + 713
    const defense = 794 / (794 + 952.8)
    const ap = 168 + 90 + 90
    approx(ultimate.finalDamage, atk * 39.905 * 1.35 * 1.025 * defense * 0.8 * 1.5, "default Ultimate")
    // Shock lasts 10 + 3 s: (4.5 + 13 * 1.25) * 25%, plus 2800% AP at chain level 12.
    const base = atk * (4.5 + 13 * 1.25) * 0.25 + ap * 28
    approx(disorder.finalDamage, base * 1.35 * defense * 0.8 * 1.5 * (ap / 100) * 2 * 1.15, "default polarized disorder")
    approx(result.damage.totalFinalDamage, ultimate.finalDamage + disorder.finalDamage)
    for (const cinema of [0, 3, 6]) assert.deepEqual(resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema).events.length, 2)
}
// The additional AP multiplier follows the level of the skill that triggers it.
for (const [skillLevel, values] of [[12, [230, 2800, 2000, 2800]], [16, [270, 3260, 2320, 3260]]]) {
    const refs = [
        [1, { categoryId: "basic", moveId: "basic_torture", rowId: "discharge_ap_bonus" }],
        [25, { categoryId: "basic", moveId: "basic_discordant_echo", rowId: "polarized_ap_bonus" }],
        [15, { categoryId: "special", moveId: "ex_special_nocturne_hunt_recitative", rowId: "discharge_ap_bonus" }],
        [25, { categoryId: "chain", moveId: "ultimate_requiem_for_yesterday", rowId: "polarized_ap_bonus" }],
    ]
    calc({ skillLevel, events: refs.map(([ratio, ref]) => polarized(ratio, ref)) }).damage.events.forEach((event, index) => {
        approx(event.multipliers.additionalProficiencyMultiplier, values[index] / 100, `Lv${skillLevel} ${refs[index][1].moveId}`)
        approx(event.multipliers.baseMultiplierScale, refs[index][0] / 100)
    })
}

// 6. Cinemas stay inside their targets.
{
    const events = [
        direct("chain", "ultimate_requiem_for_yesterday"),
        direct("special", "ex_special_nocturne_hunt_recitative"),
        direct("special", "ex_special_nocturne_hunt_aria"),
        polarized(3, coreRef), anomaly("disorder", "burn"), anomaly("attribute", "shock"),
        polarized(60, null, { id: "cinema_4_manual" }),
    ]
    const at = (cinemaLevel, ids) => calc({ cinemaLevel, ids, events })
    const base = at(0, []).damage.events.map(event => event.multipliers)
    const c1 = at(1, ["agent:kafka.cinema.1"]).damage.events.map(event => event.multipliers)
    approx(c1[3].disorderDamage, 1.25)
    approx(c1[4].disorderDamage, 1.25)
    approx(c1[5].anomalyDamage, 1)
    approx(c1[0].dmg, 1)
    const c2 = at(2, ["agent:kafka.cinema.2"])
    approx(c2.inCombat.panel.anomalyProficiency, 168 + 35)
    approx(c2.damage.events[0].multipliers.dmg, 1.25)
    approx(c2.damage.events[3].multipliers.dmg, 1.25)
    const c6 = at(6, ["agent:kafka.cinema.6"]).damage.events.map(event => event.multipliers)
    approx(c6[1].defense, 794 / (794 + 952.8 * 0.7))
    for (const index of [0, 2, 3, 4, 5]) approx(c6[index].defense, base[index].defense, `C6 must not reach event ${index}`)
    approx(base[6].baseMultiplierScale, 0.6)
    approx(base[6].additionalProficiencyMultiplier, 0)
    assert.deepEqual(agent.combatBuffs.cinemaBuffs.map(item => item.cinemaLevel), [1, 2, 6])
    assert.deepEqual(agent.cinemaDescriptions.filter(item => item.modeled).map(item => item.cinemaLevel), [1, 2, 6])

    const duration = calc({ ids: ["agent:kafka.additionalAbility"], events: [anomaly("disorder", "shock"), anomaly("turbulence", "shock"), anomaly("disorder", "burn")] })
        .damage.events.map(event => event.multipliers.remainingSeconds)
    assert.deepEqual(duration, [13, 13, 10])
}

// 7. Her own teammate entry never stacks on her; another anomaly agent still receives it.
{
    const ids = [...selfIds, "agent:kafka.cinema.1", "agent:kafka.cinema.2", "agent:kafka.cinema.6"]
    const events = [...agent.defaultCalculationConfig.events, polarized(3, coreRef, { id: "unstunned", stunned: false })]
    const own = calc({ cinemaLevel: 6, ids, events })
    const both = calc({ cinemaLevel: 6, ids: [...ids, ...teammateIds], events })
    assert.deepEqual(both.inCombat.panel, own.inCombat.panel)
    both.damage.events.forEach((event, index) => approx(event.finalDamage, own.damage.events[index].finalDamage, `self + teammate event ${index}`))
    const other = activeBuffIds => calculateInCombatPanel(catalog, {
        ...buildInput({ events: [anomaly("disorder", "burn", { stunned: false })] }), agentId: "burnice_white", combatBuffs: { activeBuffIds, runtimeInputs: {} },
    }).damage.totalFinalDamage
    approx(other(teammateIds) / other([]), 1.35 * 1.25, "Burnice still gets +35% vulnerability and +25% disorder DMG")
}

// 8. All scoring paths agree with the ordinary calculation.
const statIds = ["hpFlat", "atkPct", "atkFlat", "defFlat", "electricDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen", "anomalyMastery", "anomalyProficiency"]
const sampleValues = [2200, 42, 316, 184, 30, 24, 18, 16.8, 9.6, 60, 0, 119]
const [set4, set2] = ["chaos_jazz","freedom_blues"]
const sampleDiscs = [
    disc(1, "hpFlat", 2200, set4, [{ stat: "atkPct", value: 12 }]),
    disc(2, "atkFlat", 316, set4, [{ stat: "critRate", value: 16.8 }, { stat: "atkPct", value: 30 }]),
    disc(3, "defFlat", 184, set4, [{ stat: "penFlat", value: 18 }, { stat: "penRatio", value: 24 }]),
    disc(4, "anomalyProficiency", 92, set4, [{ stat: "critDmg", value: 9.6 }]),
    disc(5, "electricDmg", 30, set2, [{ stat: "anomalyProficiency", value: 27 }]),
    disc(6, "energyRegen", 60, set2),
]
const fourPieceId = "driveDisc4pc:chaos_jazz.self"
for (const [label, overrides] of [
    ["C0", { ids: [...selfIds, fourPieceId] }],
    ["C6", { cinemaLevel: 6, ids: [...selfIds, fourPieceId, "agent:kafka.cinema.1", "agent:kafka.cinema.2", "agent:kafka.cinema.6"] }],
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
const mains = {"1":["hpFlat","hpFlat"],"2":["atkFlat","atkFlat"],"3":["defFlat"],"4":["anomalyProficiency","atkPct"],"5":["electricDmg","penRatio","atkPct"],"6":["energyRegen","anomalyMastery","atkPct"]}
const store = { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "Test" }], imports: [], driveDiscLoadouts: [], driveDiscs: [] }
for (const [slot, stats] of Object.entries(mains)) stats.forEach((stat, index) => {
    const partition = Number(slot)
    const subs = [["atkPct", 3 * (index + 1)], ["anomalyProficiency", 9 * (3 - index)], ["critRate", 2.4 * (index + 1)], ["critDmg", 4.8 * (partition % 3 + 1)], ["atkFlat", 19 * (partition % 2 + 1)]]
    store.driveDiscs.push({
        id: `kafka_${slot}_${index + 1}`, ownerId: "default", setId: partition <= 4 ? set4 : set2, partition,
        rarity: "S", level: 15, maxLevel: 15, mainStat: { stat, value: maxMain[stat] },
        subStats: subs.filter(([sub]) => sub !== stat).slice(0, 4).map(([sub, value]) => ({ stat: sub, value })),
        source: { type: "test", sequence: store.driveDiscs.length + 1 },
    })
})
const request = {
    ...buildInput({ ids: [...selfIds, fourPieceId] }),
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
    [{ energyRegen: 2.6 }, panel => panel.energyRegen >= 2.6 - 1e-9],
    [{ anomalyProficiency: 400 }, panel => panel.anomalyProficiency >= 400 - 1e-9],
]) {
    const expected = oracle.filter(entry => passes(entry.panel))
    assert.ok(expected.length > 0 && expected.length < oracle.length, `${JSON.stringify(minimums)} must filter some combinations`)
    matches(optimizeDriveDiscs(catalog, store, { ...request, settings: { ...request.settings, minimums } }), expected, JSON.stringify(minimums))
}

console.log("Kafka: source tables, core none-F, AM conversion, default Ultimate + polarized disorder oracle, cinemas, teammate exclusion, scoring paths and optimizer Top 10 passed")
