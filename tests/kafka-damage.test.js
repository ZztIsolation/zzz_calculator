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
{
    const stripCinDefault = list => list.map(({ defaultChecked, ...rest }) => rest)
    const rawDisk = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8")).agents.find(item => item.id === "kafka")
    const rawCleaned = cleanMaintenanceItem("agents", structuredClone(rawDisk), catalog)
    assert.deepEqual(
        { ...rawCleaned.combatBuffs, cinemaBuffs: stripCinDefault(rawCleaned.combatBuffs.cinemaBuffs) },
        { ...rawDisk.combatBuffs, cinemaBuffs: stripCinDefault(rawDisk.combatBuffs.cinemaBuffs) },
        "raw combat buffs (inline core/additional + linked C1) round-trip cleanly",
    )
    assert.deepEqual(cleanedAgent.combatBuffs.corePassive, agent.combatBuffs.corePassive, "inline corePassive keeps AP and disorder floor rules")
    assert.deepEqual(cleanedAgent.combatBuffs.additionalAbility, agent.combatBuffs.additionalAbility, "inline additionalAbility unchanged")
    assert.deepEqual(cleanedAgent.combatBuffs.cinemaBuffs[0].effects, [], "linked C1 cleans derived effects away")
    assert.deepEqual(cleanedAgent.combatBuffs.cinemaBuffs[0].effectIds, { cinema_1_disorder_dmg: "kafka-c1-disorder-dmg" })
}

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


// 10. 4D Kafka: linked C1, source-gated shock extension (new default off + explicit declaration + legacy preserved), domain/truncation/scoring/optimizer checks.
{
    const { sharedMechanismCatalogReferenceIssues, usesSharedMechanism } = await import("../core/sharedMechanism.js")
    const { normalizeRuntimeForBuff } = await import("../core/shared-combat.js")
    const { createCustomPanelCalculator, calculateCustomPanelInCombat, customPanelValuesFromOutOfCombatPanel } = await import("../core/customPanel-core.js")

    const rawAgentsDoc = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
    const rawBuffsDoc = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
    const rawKafka = rawAgentsDoc.agents.find(item => item.id === "kafka")
    const rawGroup = rawBuffsDoc.teammates.find(item => item.id === "kafka")
    const rawAddTeam = rawGroup.buffs.find(b => b.id === "kafka.additional.forgiveness_not_mercy")
    const rawCoreTeam = rawGroup.buffs.find(b => b.id === "kafka.core.finale_sonata")
    const rawC1Team = rawGroup.buffs.find(b => b.id === "kafka.cinema_1.disorder_damage")

    assert.equal(rawKafka.combatBuffs.corePassive.mechanismRef, undefined, "Kafka corePassive stays inline (AP + floor mix)")
    assert.equal(rawKafka.combatBuffs.additionalAbility.mechanismRef, undefined, "Kafka additionalAbility stays inline (AM formula + duration rules)")
    assert.equal(rawKafka.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1).mechanismRef.mechanismId, "cinema_1_disorder_damage")
    assert.equal(rawKafka.combatBuffs.sharedMechanisms.length, 1)
    assert.equal(usesSharedMechanism(rawC1Team), true)
    assert.deepEqual(rawC1Team.effectIds, { cinema_1_disorder_dmg: "kafka_cinema_1_disorder_damage" })
    assert.deepEqual(rawC1Team.effects, [])
    assert.equal(rawCoreTeam.mechanismRef, undefined, "team core finale_sonata stays inline independent")
    assert.equal(rawCoreTeam.effects[0].value, 35)

    // Source-gated teammate extension structure: defaultChecked false, runtimeParameter declaration, original IDs & exclusions kept.
    assert.equal(rawAddTeam.defaultChecked, false, "Kafka teammate extension defaults OFF for new picks")
    assert.equal(rawAddTeam.mechanismRef, undefined)
    assert.deepEqual(rawAddTeam.effects.map(r => r.id), ["kafka_additional_shock_duration_disorder", "kafka_additional_shock_duration_turbulence"])
    for (const r of rawAddTeam.effects) {
        assert.equal(r.coverage.default, 1)
        assert.deepEqual(r.requirement.runtimeParameter, { id: "shockSource", oneOf: ["卡芙卡施加"] })
        assert.ok(r.requirement.excludedAgentIds.includes("kafka"))
    }
    assert.deepEqual(rawAddTeam.runtimeParameters, [{
        id: "shockSource", label: { zhCN: "感电来源声明" }, kind: "enum", values: ["卡芙卡施加", "格莉丝或未知来源"], defaultValue: "卡芙卡施加",
    }])
    assert.deepEqual(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents, rawBuffsDoc.teammates), [])
    assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: rawGroup, buff: rawAddTeam }, {
        combatBuffs: rawBuffsDoc, teammates: rawBuffsDoc.teammates, agents: rawAgentsDoc.agents,
        agentSkills: JSON.parse(readFileSync(new URL("../data/agent_skills.json", import.meta.url), "utf8")).agentSkills,
        currentBuffId: rawAddTeam.id,
    }), { ok: true, errors: [] })
    assert.deepEqual(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents.map(a => a.id === "kafka" ? (() => { const c = structuredClone(a); c.combatBuffs.sharedMechanisms = []; return c })() : a), rawBuffsDoc.teammates).length > 0, true, "removing linked Kafka C1 mechanism template is rejected")

    // Teammate extension behavior on Burnice (grace/other shock): default off (not selected) -> 10; legacy selected no params -> 13; declaration other -> 10 even selected.
    const K_ADD = "kafka.additional.forgiveness_not_mercy", K_CORE = "kafka.core.finale_sonata", K_C1 = "kafka.cinema_1.disorder_damage"
    const shockDis = (extra = {}) => anomaly("disorder", "shock", { stunned: false, ...extra })
    const shockTur = (extra = {}) => anomaly("turbulence", "shock", { stunned: false, ...extra })
    const burnDis = (extra = {}) => anomaly("disorder", "burn", { stunned: false, ...extra })
    const runBurnice = (active, events, runtimeInputs = {}) => calculateInCombatPanel(catalog, {
        agentId: "burnice_white", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: "zzz_wiki_214", driveDiscs: [],
        combatBuffs: { activeBuffIds: active, runtimeInputs },
        damage: { agentLevel: 60, skillLevelsByCategory: levels(12), target, events },
    })
    assert.deepEqual(runBurnice([], [shockDis(), shockTur(), burnDis()]).damage.events.map(e => e.multipliers.remainingSeconds), [10, 10, 10], "not selected: no auto extension for other applier's shock")
    assert.deepEqual(runBurnice([K_ADD], [shockDis(), shockTur(), burnDis()]).damage.events.map(e => e.multipliers.remainingSeconds), [13, 13, 10], "legacy selected with no params keeps +3s extension")
    assert.deepEqual(runBurnice([K_ADD], [shockDis(), shockTur()], { [K_ADD]: { parameters: { shockSource: "卡芙卡施加" } } }).damage.events.map(e => e.multipliers.remainingSeconds), [13, 13], "explicit Kafka declaration extends")
    assert.deepEqual(runBurnice([K_ADD], [shockDis(), shockTur()], { [K_ADD]: { parameters: { shockSource: "格莉丝或未知来源" } } }).damage.events.map(e => e.multipliers.remainingSeconds), [10, 10], "declared Grace/unknown source does NOT extend even when buff selected")
    const burnUnaffected = runBurnice([K_ADD], [burnDis(), burnDis()], { [K_ADD]: { parameters: { shockSource: "卡芙卡施加" } } }).damage.events.map(e => e.multipliers.remainingSeconds)
    assert.deepEqual(burnUnaffected, [10, 10], "burn disorder never extended by Kafka shock duration")

    // Rule-level coverage 0/0.5/1 on teammate extension works together with declaration.
    for (const [cov, expectedRem] of [[0, 10], [0.5, 11.5], [1, 13]]) {
        const rt = { [K_ADD]: { parameters: { shockSource: "卡芙卡施加" }, effects: { kafka_additional_shock_duration_disorder: { coverage: cov } } } }
        approx(runBurnice([K_ADD], [shockDis()], rt).damage.events[0].multipliers.remainingSeconds, expectedRem, `team extension cov=${cov}`)
        const norm = normalizeRuntimeForBuff(agent.combatBuffs.additionalAbility, { effects: { "kafka-additional-shock-duration-disorder": { coverage: 0 } } })
        assert.equal(norm.effects["kafka-additional-shock-duration-disorder"].coverage, 0, "explicit 0 coverage normalized preserved")
    }

    // Self Kafka: normal attribute shock stays default 10 procs (no procCount inflation); explicit procCount truncation respected; disorder/turbulence extended.
    const selfShockEvents = [
        anomaly("attribute", "shock", { stunned: true }),
        anomaly("attribute", "shock", { procCount: 4, stunned: true }),
        anomaly("disorder", "shock"),
        anomaly("turbulence", "shock"),
        anomaly("disorder", "burn"),
    ]
    const selfOff = calc({ ids: ["agent:kafka.additionalAbility"].slice(1), events: selfShockEvents })
    const selfOn = calc({ ids: ["agent:kafka.additionalAbility"], events: selfShockEvents })
    assert.equal(selfOff.damage.events[0].input.procCount, 10, "default attribute shock normalizes to 10 procs")
    assert.equal(selfOn.damage.events[0].input.procCount, 10, "default 10 procs not increased by duration bonus")
    approx(selfOff.damage.events[0].finalDamage, selfOn.damage.events[0].finalDamage, "attribute shock default 10 procs unchanged by +3s duration rule")
    approx(selfOn.damage.events[0].multipliers.baseMultiplier ?? selfOn.damage.events[0].multipliers.anomaly, selfOff.damage.events[0].multipliers.baseMultiplier ?? selfOff.damage.events[0].multipliers.anomaly, "attribute shock base multiplier unchanged")
    approx(selfOn.damage.events[1].finalDamage, selfOff.damage.events[1].finalDamage, "explicit procCount=4 truncation unchanged by duration extension")
    assert.deepEqual(selfOn.damage.events.slice(2, 5).map(e => e.multipliers.remainingSeconds), [13, 13, 10], "self disorder/turbulence shock extended, burn not")
    approx(selfOff.damage.events[0].finalDamage, calc({ ids: [], events: [selfShockEvents[0]] }).damage.events[0].finalDamage, "default 10-tick attribute shock baseline untouched")

    // Duration truncation on shock disorder: storage keeps elapsedSeconds input, final clamps to base 10 vs extended 13 (min multiplier floor 4.5).
    const expectedTrunc = [
        [0, 10, 13], [4, 6, 9], [10, 0, 3], [11, 0, 2], [12.5, 0, 0], [13, 0, 0], [14, 0, 0],
    ]
    for (const [elapsed, remOff, remOn] of expectedTrunc) {
        const offR = calc({ ids: [], events: [anomaly("disorder", "shock", { elapsedSeconds: elapsed, stunned: false })] }).damage.events[0]
        const onR = calc({ ids: ["agent:kafka.additionalAbility"], events: [anomaly("disorder", "shock", { elapsedSeconds: elapsed, stunned: false })] }).damage.events[0]
        assert.equal(onR.input.elapsedSeconds, Math.min(13, Math.round(elapsed)), "elapsedSeconds snapped to 1s tick step and clamped to extended 13s (not base 10s) duration")
        approx(offR.multipliers.remainingSeconds, remOff, `off remainingSeconds at elapsed ${elapsed}`)
        approx(onR.multipliers.remainingSeconds, remOn, `on remainingSeconds at elapsed ${elapsed}`)
        approx(onR.multipliers.anomaly, 4.5 + remOn * 1.25, `on disorder base multiplier floor at elapsed ${elapsed}`)
    }

    // 2.88 ER exact step & boundary; AM conversion isolated from direct ATK damage.
    for (const [erPct, bonusAm] of [[79, 130], [80, 140], [100, 140]]) {
        const r = calc({ ids: ["agent:kafka.additionalAbility"], driveDiscs: [disc(6, "energyRegen", erPct)], events: [direct("chain", "ultimate_requiem_for_yesterday")] })
        approx(r.inCombat.panel.anomalyMastery - r.outOfCombat.panel.anomalyMastery, bonusAm, `ER bonus AM at +${erPct}%`)
    }
    {
        const d = [disc(6, "energyRegen", 80)]
        const withAdd = calc({ ids: ["agent:kafka.additionalAbility"], driveDiscs: d, events: [direct("chain", "ultimate_requiem_for_yesterday")] })
        const withoutAdd = calc({ ids: [], driveDiscs: d, events: [direct("chain", "ultimate_requiem_for_yesterday")] })
        approx(withAdd.inCombat.panel.anomalyMastery, 112 + 140, "ER 2.88 gives +140 AM")
        approx(withAdd.damage.events[0].finalDamage, withoutAdd.damage.events[0].finalDamage, "AM gain and shock extension do NOT change direct damage")
    }

    // Disorder stun floor with rule coverage 0/0.5/1 & stunned/unstunned floor semantics; direct damage stun multiplier unaffected.
    for (const [cov, unstunMult, stun120] of [[0, 1, 1.2], [0.5, 1.175, 1.2], [1, 1.35, 1.35]]) {
        const rt = { "agent:kafka.corePassive": { effects: { "kafka-core-disorder-stun-vulnerability": { coverage: cov } } } }
        const r = calc({ ids: ["agent:kafka.corePassive"], stunMultiplierPercent: 120, combatBuffs: { activeBuffIds: ["agent:kafka.corePassive"], runtimeInputs: rt }, events: [burnDis({ stunned: false }), burnDis({ stunned: true }), direct("chain", "ultimate_requiem_for_yesterday")] })
        approx(r.damage.events[0].multipliers.stun, unstunMult, `core floor unstunned cov=${cov}`)
        approx(r.damage.events[1].multipliers.stun, stun120, `core floor stunned120 cov=${cov}`)
        approx(r.damage.events[2].multipliers.stun, 1.2, "direct damage stun multiplier does NOT get disorder floor")
    }

    // Linked C1: self +25% disorderDamage only, team linked C1 on Burnice +25% disorderDamage and excluded on Kafka self (anti-double-dip).
    {
        const evs = [anomaly("disorder", "burn"), anomaly("attribute", "shock"), direct("chain", "ultimate_requiem_for_yesterday")]
        const selfC1 = calc({ cinemaLevel: 1, ids: ["agent:kafka.cinema.1"], events: evs })
        approx(selfC1.damage.events[0].multipliers.disorderDamage, 1.25, "linked self C1 disorderDamage +25%")
        approx(selfC1.damage.events[1].multipliers.anomalyDamage, 1, "linked self C1 excludes attribute anomaly")
        approx(selfC1.damage.events[2].multipliers.dmg, 1, "linked self C1 excludes direct dmg")
        const burnT = calculateInCombatPanel(catalog, {
            agentId: "burnice_white", coreSkillLevel: "F", wEngineId: "zzz_wiki_214", driveDiscs: [],
            combatBuffs: { activeBuffIds: [K_C1], runtimeInputs: {} },
            damage: { agentLevel: 60, events: [anomaly("disorder", "burn")] },
        })
        approx(burnT.damage.events[0].multipliers.disorderDamage, 1.25, "linked team C1 on Burnice disorder +25%")
    }

    // Scoring paths (whitebox, legacy, compiled, indexed, dense if compiled) and custom panel for source-gated extension + linked C1 + core floor.
    {
        const evs = [shockDis(), shockTur(), burnDis(), direct("chain", "ultimate_requiem_for_yesterday")]
        const payloadBase = buildInput({
            ids: [K_ADD, K_CORE, K_C1, "agent:kafka.corePassive", "agent:kafka.additionalAbility", "agent:kafka.cinema.1"],
            events: evs,
        })
        const statIds4D = statIds
        for (const paramVal of ["卡芙卡施加", "格莉丝或未知来源"]) {
            const payload = {
                ...payloadBase,
                combatBuffs: { activeBuffIds: payloadBase.combatBuffs.activeBuffIds, runtimeInputs: { [K_ADD]: { parameters: { shockSource: paramVal } } } },
            }
            const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: sampleDiscs })
            const truth = normal.damage.totalFinalDamage
            approx(calculateInCombatPanel(catalog, { ...payload, driveDiscs: sampleDiscs, includeWhiteBox: true }).damage.totalFinalDamage, truth, `Kafka 4D whitebox ${paramVal}`)
            const prep = createInCombatPanelCalculator(catalog, payload)
            const summary = new Map(statIds4D.map((s, i) => [s, sampleValues[i]]))
            const sets = new Map([[set4, 4], [set2, 2]])
            approx(prep.calculate(sampleDiscs).damage.totalFinalDamage, truth, `prepared ${paramVal}`)
            approx(prep.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `legacy ${paramVal}`)
            approx(prep.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `compiled ${paramVal}`)
            approx(prep.scoreOnlyFromIndexedSummary(sampleValues, statIds4D, [4, 2], [set4, set2], new Map([[set4, 0], [set2, 1]])).finalDamage, truth, `indexed ${paramVal}`)
            const dense = prep.compileDensePanelScoreTarget({ statIds: statIds4D, setIds: [set4, set2], setIndexById: new Map([[set4, 0], [set2, 1]]) })
            if (dense) approx(dense.scoreDense(sampleValues, [4, 2]).finalDamage, truth, `dense ${paramVal}`)

            const baseOut = calculateInCombatPanel(catalog, { ...payload, driveDiscs: [], combatBuffs: { activeBuffIds: [], runtimeInputs: {} } }).outOfCombat.panel
            const customInput = {
                ...payload,
                customPanel: { ...customPanelValuesFromOutOfCombatPanel(baseOut) },
            }
            const cc = createCustomPanelCalculator(catalog, customInput)
            approx(calculateCustomPanelInCombat(catalog, customInput, { round: false }).damage.totalFinalDamage, cc.calculate({ round: false }).damage.totalFinalDamage, `custom panel normal parity ${paramVal}`)
            approx(cc.scoreWithDelta(null).finalDamage, cc.calculate({ round: false }).damage.totalFinalDamage, `custom panel scoreWithDelta parity ${paramVal}`)
        }
    }

    // Exhaustive Top 10 (sync, browser runtime, Node Worker) with source-gated additional buff on Burnice shock disorder + burn disorder events.
    {
        const req4D = {
            ...request,
            agentId: "burnice_white",
            wEngineId: "zzz_wiki_214",
            cinemaLevel: 0,
            potentialLevel: 0,
            combatBuffs: {
                activeBuffIds: [K_ADD, K_CORE, K_C1, fourPieceId],
                runtimeInputs: { [K_ADD]: { parameters: { shockSource: "卡芙卡施加" } } },
            },
            damage: {
                agentLevel: 60,
                skillLevelsByCategory: levels(12),
                target,
                events: [shockDis(), burnDis()],
            },
        }
        for (const declaration of ["卡芙卡施加", "格莉丝或未知来源"]) {
            const req = { ...req4D, combatBuffs: { ...req4D.combatBuffs, runtimeInputs: { [K_ADD]: { parameters: { shockSource: declaration } } } } }
            const slotBuckets = Array.from({ length: 6 }, (_, i) => store.driveDiscs.filter(d => d.partition === i + 1))
            const all = []
            const walk = (chosen, depth) => {
                if (depth === 6) {
                    all.push({ ids: chosen.map(d => d.id), score: calculateInCombatPanel(catalog, { ...req, driveDiscs: chosen }).damage.totalFinalDamage })
                    return
                }
                for (const item of slotBuckets[depth]) walk([...chosen, item], depth + 1)
            }
            walk([], 0)
            all.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
            const check = (res, tag) => {
                assert.equal(res.results.length, 10, `Kafka 4D Top10 ${declaration} ${tag} len`)
                res.results.forEach((entry, i) => {
                    assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), all[i].ids, `Kafka 4D Top10 ${declaration} ${tag} rank ${i + 1} ids`)
                    approx(entry.score, all[i].score, `Kafka 4D Top10 ${declaration} ${tag} rank ${i + 1} score`)
                })
            }
            check(optimizeDriveDiscs(catalog, store, req), "sync")
            check(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, req), "browser-runtime")
            check(await optimizeDriveDiscsAsync(catalog, store, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } }), "node-worker")
        }
    }
}
