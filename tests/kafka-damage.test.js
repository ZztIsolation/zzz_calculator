import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
    normalizeCatalog,
    toWireCatalog,
} from "../backend/calculator.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { damageModifierAppliesTo } from "../core/calculator-core.js"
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
    assert.deepEqual(cleanedAgent.combatBuffs.cinemaBuffs[0].effectIds, {
        cinema_1_disorder_dmg: "kafka-c1-disorder-dmg",
        cinema_1_discharge_res_ignore: "kafka-c1-discharge-res-ignore",
    })
    assert.deepEqual(cleanedAgent.combatBuffs.sharedMechanisms, rawDisk.combatBuffs.sharedMechanisms, "shared mechanism selfOnly template round-trips cleanly")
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

// 5. Two Hunter's Overtures, six discharges, one Echo and one ordinary Shock Disorder.
{
    const ultimateEvents = [
        direct("chain", "ultimate_requiem_for_yesterday"),
        polarized(25, { categoryId: "chain", moveId: "ultimate_requiem_for_yesterday", rowId: "polarized_ap_bonus" }, { id: "ult_polarized_oracle" }),
    ]
    const ultResult = calc({ events: ultimateEvents })
    const [ultimate, disorder] = ultResult.damage.events
    const atk = 872 + 713
    const defense = 794 / (794 + 952.8)
    const ap = 168 + 90 + 90
    approx(ultimate.finalDamage, atk * 39.905 * 1.35 * 1.025 * defense * 0.8 * 1.5, "independent Ultimate")
    // Shock lasts 10 + 3 s: (4.5 + 13 * 1.25) * 25%, plus 2800% AP at chain level 12.
    const ultBase = atk * (4.5 + 13 * 1.25) * 0.25 + ap * 28
    approx(disorder.finalDamage, ultBase * 1.35 * defense * 0.8 * 1.5 * (ap / 100) * 2 * 1.15, "independent Ultimate polarized disorder")
    approx(ultResult.damage.totalFinalDamage, ultimate.finalDamage + disorder.finalDamage)

    const expectedMoves = [
        ["special", "special_nocturne_hunt_delirium", "damage", 2],
        ["special", "ex_special_nocturne_hunt_recitative", "damage", 4],
        ["special", "ex_special_nocturne_hunt_recitative", "final_round_damage", 2],
        [null, null, null, 4],
        [null, null, null, 1],
        [null, null, null, 1],
        ["basic", "basic_discordant_echo", "damage", 1],
        [null, null, null, 1],
        [null, null, null, 1],
    ]
    for (let cinema = 0; cinema <= 6; cinema += 1) {
        const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
        assert.equal(resolved.events.length, expectedMoves.length, `C${cinema} default event count`)
        assert.ok(!agent.defaultCalculationConfig.variants, "one shared default rotation across 0-6")
        resolved.events.forEach((event, index) => {
            assert.equal(event.stunned, false, `event ${index} unstunned`)
            assert.equal(event.count, expectedMoves[index][3], `event ${index} count`)
            if (expectedMoves[index][0]) {
                assert.deepEqual(event.skillRef, { agentSkillId: "kafka", categoryId: expectedMoves[index][0], moveId: expectedMoves[index][1], rowId: expectedMoves[index][2] })
            }
        })
    }
    const defaultEvents = agent.defaultCalculationConfig.events
    assert.equal(agent.defaultCalculationConfig.name.zhCN, "0影两轮狩猎＋失序回响")
    assert.equal(agent.defaultCalculationConfig.selectedEventId, defaultEvents[7].id)
    assert.deepEqual(defaultEvents.filter(e => e.kind === "anomaly").map(e => [
        e.settlementType, e.anomalyEffect, e.disorderType, e.polarizedRatioPct, e.elapsedSeconds,
    ]), [
        ["disorder", "shock", "polarized", 15, 0],
        ["disorder", "corruption", "polarized", 15, 0],
        ["disorder", "burn", "polarized", 15, 0],
        ["disorder", "shock", "polarized", 25, 0],
        ["disorder", "shock", "normal", undefined, 0],
    ])
    for (const event of defaultEvents.slice(3, 6)) {
        assert.deepEqual(event.additionalProficiencySkillRef, { agentSkillId: "kafka", categoryId: "special", moveId: "ex_special_nocturne_hunt_recitative", rowId: "discharge_ap_bonus" })
    }
    assert.deepEqual(defaultEvents[7].additionalProficiencySkillRef, { agentSkillId: "kafka", categoryId: "basic", moveId: "basic_discordant_echo", rowId: "polarized_ap_bonus" })
    assert.equal(defaultEvents[8].additionalProficiencySkillRef, undefined)

    const result = calc()
    const directFactor = atk * 1.35 * 1.025 * defense * 0.8
    const disorderFactor = 1.35 * defense * 1.35 * (ap / 100) * 2 * 1.15
    const shock = 4.5 + 13 * 1.25
    const expected = [
        directFactor * 2.061 * 2,
        directFactor * 8.381 * 4,
        directFactor * 11.24 * 2,
        (atk * shock * 0.15 + ap * 20) * disorderFactor * 0.8 * 4,
        (atk * (4.5 + 20 * 0.625) * 0.15 + ap * 20) * disorderFactor,
        (atk * (4.5 + 20 * 0.5) * 0.15 + ap * 20) * disorderFactor,
        directFactor * 21.47,
        (atk * shock * 0.25 + ap * 28) * disorderFactor * 0.8,
        atk * shock * disorderFactor * 0.8,
    ]
    assert.equal(result.damage.events.length, expected.length)
    result.damage.events.forEach((event, i) => approx(event.finalDamage, expected[i], event.id))
    approx(result.damage.totalFinalDamage, expected.reduce((sum, value) => sum + value, 0))

    const c6 = calc({ cinemaLevel: 6, ids: [...selfIds, "agent:kafka.cinema.1", "agent:kafka.cinema.6"] })
    for (const i of [3, 4, 5, 7, 8]) {
        const m = c6.damage.events[i].multipliers
        approx(m.disorderDamage, 1.4)
        approx(m.resistance, i < 6 ? (i === 3 ? 0.95 : 1.15) : 0.8)
        approx(m.defense, i < 6 ? 794 / (794 + 952.8 * 0.7) : defense)
    }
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

// 6. Cinemas stay inside their targets, including source-identity discharge res/def ignore.
{
    const recRef = { categoryId: "special", moveId: "ex_special_nocturne_hunt_recitative", rowId: "discharge_ap_bonus" }
    const tortureRef = { categoryId: "basic", moveId: "basic_torture", rowId: "discharge_ap_bonus" }
    const echoRef = { categoryId: "basic", moveId: "basic_discordant_echo", rowId: "polarized_ap_bonus" }
    const ultRef = { categoryId: "chain", moveId: "ultimate_requiem_for_yesterday", rowId: "polarized_ap_bonus" }
    const events = [
        direct("chain", "ultimate_requiem_for_yesterday"),            // 0
        direct("special", "ex_special_nocturne_hunt_recitative"),      // 1
        direct("special", "ex_special_nocturne_hunt_aria"),            // 2
        polarized(3, coreRef),                                        // 3 core discharge (掣电)
        anomaly("disorder", "burn"),                                  // 4 normal disorder
        anomaly("attribute", "shock"),                                // 5 attribute anomaly
        polarized(60, null, { id: "cinema_4_manual" }),               // 6 C4 manual polarized without row ref
        polarized(15, recRef, { id: "recitative_discharge" }),        // 7 recitative 掣电
        polarized(1, tortureRef, { id: "torture_discharge" }),        // 8 basic 掣电
        polarized(25, echoRef, { id: "echo_polarized" }),             // 9 echo polarized disorder
        polarized(25, ultRef, { id: "ult_polarized" }),               // 10 ultimate polarized disorder
        direct("special", "ex_special_nocturne_hunt_recitative", "final_round_damage"), // 11 recitative final direct
        polarized(15, echoRef, { id: "spoof_ratio_echo_source" }),    // 12 ratio 15% but echo source identity
        polarized(25, recRef, { id: "rec_source_ratio25" }),          // 13 recitative 掣电 source identity at ratio 25%
    ]
    const at = (cinemaLevel, ids, extra = {}) => calc({ cinemaLevel, ids, events, ...extra })
    const base = at(0, []).damage.events.map(event => event.multipliers)
    const def0 = 794 / (794 + 952.8)
    const defC6 = 794 / (794 + 952.8 * 0.7)
    const c1 = at(1, ["agent:kafka.cinema.1"]).damage.events.map(event => event.multipliers)
    approx(c1[3].disorderDamage, 1.25)
    approx(c1[4].disorderDamage, 1.25)
    approx(c1[9].disorderDamage, 1.25)
    approx(c1[5].anomalyDamage, 1)
    approx(c1[0].dmg, 1)
    const c1DischargeHits = new Set([3, 7, 8, 13])
    for (let index = 0; index < events.length; index += 1) {
        const expectedRes = c1DischargeHits.has(index) ? 0.95 : base[index].resistance
        approx(c1[index].resistance, expectedRes, `C1 res ignore target ${index}`)
        approx(c1[index].defense, base[index].defense, `C1 def unchanged ${index}`)
    }

    for (const [cov, expectedRes] of [[0, 0.8], [0.5, 0.875], [1, 0.95]]) {
        const r = at(1, ["agent:kafka.cinema.1"], {
            combatBuffs: { activeBuffIds: ["agent:kafka.cinema.1"], runtimeInputs: { "agent:kafka.cinema.1": { effects: { "kafka-c1-discharge-res-ignore": { coverage: cov } } } } },
        })
        approx(r.damage.events[7].multipliers.resistance, expectedRes, `C1 discharge res ignore rule coverage ${cov}`)
        approx(r.damage.events[7].multipliers.disorderDamage, 1.25, "C1 linked disorder damage bonus unaffected by res rule coverage")
    }

    const c2 = at(2, ["agent:kafka.cinema.2"])
    approx(c2.inCombat.panel.anomalyProficiency, 168 + 35)
    approx(c2.damage.events[0].multipliers.dmg, 1.25)
    approx(c2.damage.events[3].multipliers.dmg, 1.25)

    const c6 = at(6, ["agent:kafka.cinema.6"]).damage.events.map(event => event.multipliers)
    const c6DefHits = new Set([1, 7, 11, 13])
    for (let index = 0; index < events.length; index += 1) {
        approx(c6[index].defense, c6DefHits.has(index) ? defC6 : def0, `C6 def ignore target ${index}`)
        approx(c6[index].resistance, base[index].resistance, `C6 alone gives no res ignore ${index}`)
    }
    approx(base[6].baseMultiplierScale, 0.6)
    approx(base[6].additionalProficiencyMultiplier, 0)

    const both = at(6, ["agent:kafka.cinema.1", "agent:kafka.cinema.6"]).damage.events.map(event => event.multipliers)
    approx(both[7].resistance, 0.95)
    approx(both[7].defense, defC6)
    approx(both[7].disorderDamage, 1.25)
    for (const index of [3, 8]) {
        approx(both[index].resistance, 0.95, `C1 reaches other discharge source ${index}`)
        approx(both[index].defense, def0, `C6 must not reach non-recitative discharge ${index}`)
    }
    for (const index of [6, 9, 10, 12]) {
        approx(both[index].resistance, base[index].resistance, `non-discharge source keeps base res ${index}`)
        approx(both[index].defense, base[index].defense, `non-target keeps base def ${index}`)
    }

    // Whitebox exposes the targeted sources on discharge only.
    const wbInput = { cinemaLevel: 6, ids: ["agent:kafka.cinema.1", "agent:kafka.cinema.6"], events }
    const wb = calc({ ...wbInput, includeWhiteBox: true })
    const plainBothTotal = calc(wbInput).damage.totalFinalDamage
    const resSources = row => row.sources.map(source => source.id).join("|")
    const resRow7 = wb.damage.events[7].whiteBoxRows.find(row => row.key === "target.resistance")
    const resRow9 = wb.damage.events[9].whiteBoxRows.find(row => row.key === "target.resistance")
    assert.ok(resSources(resRow7).includes("kafka-c1-discharge-res-ignore"), "whitebox discharge res row cites C1 rule")
    assert.ok(!resSources(resRow9).includes("kafka-c1-discharge-res-ignore"), "whitebox echo polarized res row excludes C1 rule")
    const defRow7 = wb.damage.events[7].whiteBoxRows.find(row => row.key === "target.defense")
    const defRow9 = wb.damage.events[9].whiteBoxRows.find(row => row.key === "target.defense")
    assert.ok(resSources(defRow7).includes("kafka-c6-recitative-def-ignore"), "whitebox discharge def row cites C6 rule")
    assert.ok(!resSources(defRow9).includes("kafka-c6-recitative-def-ignore"), "whitebox echo polarized def row excludes C6 rule")
    approx(wb.damage.totalFinalDamage, plainBothTotal, "whitebox flag does not alter result")

    // Only target res/def ignore kinds bridge to polarized source identity; skill dmg bonuses must not spill.
    const polarizedEvent = wb.damage.events[7].input
    const move = { kind: "specific", agentSkillId: "kafka", categoryId: "special", skillType: "special", moveId: "ex_special_nocturne_hunt_recitative" }
    const row = { ...move, rowId: "discharge_ap_bonus" }
    const matches = (kind, target, event = polarizedEvent) => damageModifierAppliesTo({
        kind, target: { kind: "skill", skillTargets: [target] }, appliesTo: { skillTargets: [target] },
    }, event)
    for (const kind of ["allResIgnore", "enemyDefReduction"]) {
        assert.equal(matches(kind, row), true)
        assert.equal(matches(kind, move), false, "whole-move modifiers do not apply to disorder")
        assert.equal(matches(kind, { kind: "skillTag", skillTag: "exSpecial" }), false)
        assert.equal(matches(kind, { kind: "skillType", skillType: "special" }), false)
        assert.equal(matches(kind, row, { ...polarizedEvent, additionalProficiencySkillRef: undefined }), false)
    }
    assert.equal(matches("dmgBonus", row), false)
    assert.equal(matches("skillMultiplierBonus", row), false)

    // Maintenance cleaning + validation: discharge rows allowed as skill targets; daze rows and invalid selfOnly rejected.
    const c1Rule = agent.combatBuffs.sharedMechanisms[0].effects.find(rule => rule.id === "cinema_1_discharge_res_ignore")
    assert.equal(c1Rule.selfOnly, true)
    const cleanMech = cleanMaintenanceItem("agents", structuredClone(agent), catalog).combatBuffs.sharedMechanisms[0]
    assert.deepEqual(cleanMech, agent.combatBuffs.sharedMechanisms[0], "selfOnly mechanism cleans losslessly")
    const badDaze = structuredClone(agent)
    badDaze.combatBuffs.sharedMechanisms[0].effects[1].target.skillTargets[0] = { kind: "specific", agentSkillId: "kafka", categoryId: "special", skillType: "special", moveId: "ex_special_nocturne_hunt_recitative", rowId: "daze" }
    assert.equal(validateMaintenanceItem("agents", badDaze, catalog).ok, false, "daze row still rejected as skill target")
    const badSelfOnly = structuredClone(agent)
    badSelfOnly.combatBuffs.sharedMechanisms[0].effects[1].selfOnly = "yes"
    assert.equal(validateMaintenanceItem("agents", badSelfOnly, catalog).ok, false, "non-boolean selfOnly rejected")
    const badTeamValue = structuredClone(agent)
    badTeamValue.combatBuffs.sharedMechanisms[0].effects[1].teamValue = 10
    assert.equal(validateMaintenanceItem("agents", badTeamValue, catalog).ok, false, "selfOnly rule rejects teamValue")

    // Team C1 on Burnice keeps +25% disorder damage only and never projects Kafka's selfOnly rule.
    const burnC1 = calculateInCombatPanel(catalog, {
        agentId: "burnice_white", coreSkillLevel: "F", cinemaLevel: 1, wEngineId: "zzz_wiki_214", driveDiscs: [],
        combatBuffs: { activeBuffIds: [teammateIds.find(id => id.includes("cinema_1"))], runtimeInputs: {} },
        damage: { agentLevel: 60, target, events: [anomaly("disorder", "burn")] },
    })
    approx(burnC1.damage.events[0].multipliers.disorderDamage, 1.25)
    approx(burnC1.damage.events[0].multipliers.resistance, 1, "Burnice gets no allResIgnore from Kafka team C1")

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
    ["C1", { cinemaLevel: 1, ids: [...selfIds, fourPieceId, "agent:kafka.cinema.1"] }],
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

// 8b. Browser wire catalog roundtrip and multi-level compiled parity for C0/C1/C6 default rotation.
{
    const wireCatalog = normalizeCatalog(toWireCatalog(catalog))
    const defaultEvents = agent.defaultCalculationConfig.events
    for (const [cinemaLevel, ids] of [
        [0, [...selfIds]],
        [1, [...selfIds, "agent:kafka.cinema.1"]],
        [6, [...selfIds, "agent:kafka.cinema.1", "agent:kafka.cinema.6"]],
    ]) {
        for (const skillLevel of [1, 12, 16]) {
            const payload = buildInput({ cinemaLevel, ids, skillLevel, events: defaultEvents })
            const expected = calculateInCombatPanel(catalog, { ...payload, driveDiscs: sampleDiscs }).damage.totalFinalDamage
            const prep = createInCombatPanelCalculator(wireCatalog, payload)
            approx(calculateInCombatPanel(wireCatalog, { ...payload, driveDiscs: sampleDiscs }).damage.totalFinalDamage, expected, `wire normal C${cinemaLevel} L${skillLevel}`)
            approx(prep.calculate(sampleDiscs).damage.totalFinalDamage, expected, `wire prepared C${cinemaLevel} L${skillLevel}`)
            approx(prep.scoreOnlyFromSummary(new Map(statIds.map((s, i) => [s, sampleValues[i]])), new Map([[set4, 4], [set2, 2]])).finalDamage, expected, `wire compiled C${cinemaLevel} L${skillLevel}`)
        }
    }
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
        mainStatLimits: { 4: mains[4], 5: mains[5], 6: [] }, topN: 10,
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
// Manual sets can inherit the recommended AP and ER main stats or override both.
const recommended = { ...request, settings: { ...request.settings, mainStatLimits: {} } }
const apAndEr = oracle.filter(entry => entry.ids[3] === "kafka_4_1" && entry.ids[5] === "kafka_6_1")
assert.equal(apAndEr.length, 12)
matches(optimizeDriveDiscs(catalog, store, recommended), apAndEr, "recommended AP and ER")
matches(optimizeDriveDiscs(catalog, store, request), oracle, "sync")
matches(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, request), oracle, "browser runtime")
matches(await optimizeDriveDiscsAsync(catalog, store, {
    ...request, settings: { ...request.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
}), oracle, "node workers")

// C1 + C6 directional res/def ignore on the default rotation across every optimizer runtime.
{
    const c6Request = {
        ...request,
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...selfIds, fourPieceId, "agent:kafka.cinema.1", "agent:kafka.cinema.6"], runtimeInputs: {} },
    }
    const c6Oracle = []
    const walk = chosen => {
        if (chosen.length === 6) {
            const result = calculateInCombatPanel(catalog, { ...c6Request, driveDiscs: chosen })
            c6Oracle.push({ ids: chosen.map(item => item.id), score: result.damage.totalFinalDamage })
            return
        }
        for (const item of store.driveDiscs.filter(entry => entry.partition === chosen.length + 1)) walk([...chosen, item])
    }
    walk([])
    c6Oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    matches(optimizeDriveDiscs(catalog, store, c6Request), c6Oracle, "C1+C6 sync")
    matches(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, c6Request), c6Oracle, "C1+C6 browser runtime")
    matches(await optimizeDriveDiscsAsync(catalog, store, {
        ...c6Request, settings: { ...c6Request.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    }), c6Oracle, "C1+C6 node workers")
}
for (const [minimums, passes] of [
    [{ energyRegen: 2.6 }, panel => panel.energyRegen >= 2.6 - 1e-9],
    [{ anomalyProficiency: 400 }, panel => panel.anomalyProficiency >= 400 - 1e-9],
]) {
    const expected = oracle.filter(entry => passes(entry.panel))
    assert.ok(expected.length > 0 && expected.length < oracle.length, `${JSON.stringify(minimums)} must filter some combinations`)
    matches(optimizeDriveDiscs(catalog, store, { ...request, settings: { ...request.settings, minimums } }), expected, JSON.stringify(minimums))
}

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
        const evs = [shockDis(), shockTur(), burnDis(), direct("chain", "ultimate_requiem_for_yesterday"), polarized(15, { categoryId: "special", moveId: "ex_special_nocturne_hunt_recitative", rowId: "discharge_ap_bonus" })]
        const payloadBase = buildInput({
            cinemaLevel: 6,
            ids: [K_ADD, K_CORE, K_C1, "agent:kafka.corePassive", "agent:kafka.additionalAbility", "agent:kafka.cinema.1", "agent:kafka.cinema.6"],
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

console.log("Kafka: source tables, core none-F, AM conversion, two-round default rotation + independent Ultimate oracles, C1/C6 discharge-only res/def ignore, teammate exclusion, scoring paths and optimizer Top 10 passed")
