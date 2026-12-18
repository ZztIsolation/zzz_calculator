import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { calculateInCombatPanel, createInCombatPanelCalculator, loadCalculatorContext } from "../backend/calculator.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { expandCalculationConfigSkillGroups } from "../core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { damageSkillRowsWithGeneratedTotals, GENERATED_HIT_TOTAL_ROW_ID } from "../core/skillMultiplierCandidates.js"
import { characterInput } from "./fixtures/pr81-characters.js"

const catalog = await loadCalculatorContext(fileURLToPath(new URL("../", import.meta.url)))
const id = "asaba_harumasa"
const agent = catalog.agentsMap.get(id)
const skills = catalog.agentSkillsMap.get(id)
const fixture = JSON.parse(readFileSync(new URL("./fixtures/harumasa-source-values.json", import.meta.url), "utf8"))
const core = "agent:asaba_harumasa.corePassive"
const extra = "agent:asaba_harumasa.additionalAbility"
const slash = "dash_flying_string_slash"
const thunder = "dodge_thunder_pursuit"
const approx = (actual, expected, label) => assert.ok(
    Math.abs(actual - expected) < Math.max(1e-8, Math.abs(expected) * 1e-10),
    label + " expected " + expected + ", got " + actual,
)

function direct(categoryId, moveId, rowId = "damage", count = 1, stunned = true) {
    return { id: moveId + "_" + rowId, kind: "direct", count, stunned, critMode: "expected",
        skillRef: { agentSkillId: id, categoryId, moveId, rowId } }
}

function group(skillGroupId, count = 1, stunned = true) {
    return { id: skillGroupId, kind: "skillGroup", skillGroupId, count, stunned }
}

function request(level = 6, cinema = 0, events) {
    const input = characterInput(catalog, id, level)
    input.cinemaLevel = cinema
    const active = [core, extra, "wEngine:zzz_wiki_991.self"]
    if (cinema >= 2) active.push("agent:asaba_harumasa.cinema.2")
    if (cinema >= 6) active.push("agent:asaba_harumasa.cinema.6")
    input.combatBuffs = { activeBuffIds: active }
    const config = events ? { events, selectedEventId: events[0].id }
        : resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema, level)
    input.damage = { ...input.damage, ...expandCalculationConfigSkillGroups(config, agent, { strict: true }) }
    return input
}

const calculate = input => calculateInCombatPanel(catalog, input)
const total = events => calculate(request(6, 0, events)).damage.totalFinalDamage

// The fixture stores the raw integer coefficients, not the expanded catalog cells.
const moves = skills.categories.flatMap(c => c.moves)
assert.equal(moves.length, 19)
assert.equal(moves.flatMap(m => m.rows).length, 49)
assert.doesNotMatch(JSON.stringify(skills), /Icon_|LAYOUT_/)
let checked = 0
for (const [moveId, source] of Object.entries(fixture.skills)) {
    const category = skills.categories.find(c => c.id === source.category)
    const move = category.moves.find(m => m.id === moveId)
    assert.equal(move.damageElement, source.element)
    assert.equal(move.skillType, source.skillType)
    assert.deepEqual(move.skillTags, source.skillTags)
    assert.equal(move.rows.length, Object.keys(source.rows).length)
    for (const [rowId, param] of Object.entries(source.rows)) {
        const row = move.rows.find(r => r.id === rowId)
        assert.equal(row.label.zhCN, param.label)
        assert.equal(row.kind, param.label === "能量消耗" ? "energyCost"
            : param.label.includes("失衡") ? "dazeMultiplier" : "damageMultiplier")
        assert.deepEqual(row.values, Array.from({ length: 16 }, (_, i) =>
            param.constant ?? (param.main + param.growth * i) / 100), moveId + "/" + rowId)
        checked += row.values.length
    }
    const hits = move.rows.filter(row => row.kind === "damageMultiplier")
    if (hits.length < 2) continue
    const candidate = damageSkillRowsWithGeneratedTotals(category, move).find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.deepEqual(candidate.generatedFromRowIds, hits.map(h => h.id))
    for (let i = 0; i < 16; i++) {
        approx(candidate.values[i], hits.reduce((sum, hit) => sum + hit.values[i], 0), moveId + " total")
    }
    approx(total([direct(category.id, moveId, GENERATED_HIT_TOTAL_ROW_ID)]),
        total(hits.map(hit => direct(category.id, moveId, hit.id))), moveId + " generated damage")
}
assert.equal(checked, 768)
assert.deepEqual(agent.preferredDriveDiscs.defaultSetIds, ["shadow_harmony"])
assert.equal(agent.defaultTeammates, undefined)
assert.equal(agent.combatBuffs.additionalAbility.defaultChecked, true)
assert.deepEqual(agent.cinemaDescriptions.map(c => c.modeled), [false, true, false, false, false, true])
assert.deepEqual(agent.combatBuffs.cinemaBuffs.map(c => c.cinemaLevel), [2, 6])
for (const [resource, item] of [["agents", agent], ["agentSkills", skills]]) {
    const clean = cleanMaintenanceItem(resource, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(resource, clean, catalog), { ok: true, errors: [] })
    const fields = resource === "agents" ? ["skillGroups", "defaultCalculationConfig", "combatBuffs", "cinemaDescriptions"] : ["categories"]
    for (const field of fields) assert.deepEqual(clean[field], item[field], resource + " " + field)
}
const invalidSkills = structuredClone(skills)
invalidSkills.categories.find(c => c.id === "dodge").moves.find(m => m.id === thunder).requiresStun = "true"
assert.equal(validateMaintenanceItem("agentSkills", invalidSkills, catalog).ok, false)

// Independent level-12 formulas with F core, R1 signature, no discs, no team buffs.
// Enemy DEF 953 and 0 electric RES. Overclock is active in the stun window.
for (let level = 0; level <= 6; level++) {
    const input = request(level)
    const result = calculate(input)
    const atk = 1628 * (1 + [0, 0, .04, .06, .08, .10, .12][level])
    const penetration = [0, 0, .05, .075, .10, .125, .15][level]
    const ordinary = 1 + .394 * .98
    const enhanced = 1 + .644 * 1.70
    const ultimate = (level ? 43.816 * enhanced : 39.086 * ordinary) * 1.4
    const chainAndEx = (10.357 + (level ? 10.268 : 8.992)) * ordinary * 1.4
    const slashes = (4 * 3.251 + 3 * 3.338 + 3 * 3.799) * enhanced * 1.8
    const pursuit = level ? 10 * .83 * enhanced * 1.4 : 0
    const expected = atk * (ultimate + chainAndEx + (slashes + pursuit) * (1 + penetration)) * 794 / (794 + 953) * 1.5
    approx(result.damage.totalFinalDamage, expected, "P" + level + " burst")
    const ev = input.damage.events
    assert.ok(ev.every(e => e.stunned))
    assert.deepEqual(ev.filter(e => e.skillRef.moveId === slash).map(e => e.count), [4, 3, 3])
    assert.equal(ev.find(e => e.skillRef.moveId === thunder)?.count ?? 0, level ? 10 : 0)
    assert.equal(ev.filter(e => e.skillRef.moveId === "ultimate_bloom").length, level ? 1 : 0)
    assert.ok(ev.some(e => e.skillRef.moveId === (level ? "ex_patrol" : "ex_ground_net")))
    const slashHit = result.damage.events.find(e => e.input.skillSource.moveId === slash)
    approx(slashHit.multipliers.resistance, 1 + penetration, "slash resistance")
    approx(slashHit.whiteBoxRows.find(r => r.label === "最终伤害").value, slashHit.finalDamage, "white box")
}

// The no-disc case alone cannot distinguish the two attack bases.
const panel = request()
panel.driveDiscs = [{ mainStat: { stat: "atkPct", value: 30 } }, { mainStat: { stat: "atkFlat", value: 316 } }]
panel.combatBuffs.manualStats = [{ stat: "atkFlat", value: 213 }]
const rawOutside = 1628 * 1.30 + 316
const outside = Math.floor(rawOutside)
const equipped = calculate(panel)
approx(equipped.outOfCombat.rawPanel.atk, rawOutside, "raw ATK before out-of-combat floor")
approx(equipped.outOfCombat.panel.atk, outside, "ATK before entering battle")
approx(equipped.inCombat.panel.atk, outside * 1.12 + 213, "potential scales from initial ATK")
for (const [coreLevel, bonus, edge] of [["none", .106, .06], ["A", .13, .07], ["D", .202, .10], ["F", .25, .12]]) {
    for (const stacks of [0, 2, 6]) {
        const r = request()
        r.coreSkillLevel = coreLevel
        r.combatBuffs.runtimeInputs = { [core]: { effects: { "harumasa-edge-ultimate-crit-dmg": { stacks } } } }
        const result = calculate(r)
        for (const e of result.damage.events) {
            const eligible = !["chain_hui_li", "ex_patrol"].includes(e.input.skillSource.moveId)
            approx(e.multipliers.critRate, result.inCombat.panel.critRate + (eligible ? bonus : 0), "core CR " + e.id)
            approx(e.multipliers.critDmg, .98 + (eligible ? edge * stacks : 0), "Edge CD " + e.id)
        }
    }
}

// 4pc stats increase the panel. The 2pc bonus and signature dash damage
// only add to matching events, independently of the potential targets.
const equippedInput = request()
equippedInput.driveDiscs = Array.from({ length: 4 }, (_, i) => ({
    slot: i + 1, setId: "shadow_harmony", mainStat: { stat: "atkFlat", value: 0 },
}))
equippedInput.combatBuffs.activeBuffIds.push("driveDisc4pc:shadow_harmony.self")
const shadow = calculate(equippedInput)
approx(shadow.inCombat.panel.atk, 1628 * 1.24, "Shadow and potential ATK add")
approx(shadow.inCombat.panel.critRate, .514, "Shadow three stacks")
for (const hit of shadow.damage.events) {
    approx(hit.multipliers.dmg, hit.input.skillSource.moveId === slash ? 1.95 : 1.4, hit.id)
}
const basicDash = direct("dodge", "dash_flying_string")
const physical = calculate(request(6, 0, [basicDash])).damage.events[0]
approx(physical.multipliers.dmg, 1.4, "plain physical dash excludes electric signature bonus")
approx(physical.multipliers.resistance, 1, "plain physical dash excludes penetration")
const patrol = direct("special", "ex_patrol")
const noOverclock = request(6, 0, [patrol])
noOverclock.combatBuffs.activeBuffIds = [core]
approx(calculate(noOverclock).damage.events[0].multipliers.dmg, 1, "manual opt-out")

const comboId = "dash_slash_combo_stunned"
const groupHits = [direct("dodge", slash, GENERATED_HIT_TOTAL_ROW_ID), direct("dodge", thunder, "damage", 3)]
approx(total([group(comboId, 3)]), 3 * total(groupHits), "three repeated slash groups")
approx(total([group("ultimate_full")]), total([direct("chain", "ultimate_zanshin"), direct("chain", "ultimate_bloom")]), "old saved group")
const dual = [
    ...groupHits.map(e => ({ ...e, count: e.count * 4 })),
    direct("chain", "chain_hui_li"), direct("special", "ex_patrol", "damage", 2),
    direct("chain", "ultimate_zanshin", "damage", 2), direct("chain", "ultimate_bloom", "damage", 2),
]
approx(total([group("stun_burst_dialyn_2ult")]), total(dual), "Dialyn double ultimate")

const outsideStun = request(6, 0, [group(comboId, 2, false)])
const outsideHits = calculate(outsideStun).damage.events
assert.equal(outsideHits.length, 4)
assert.ok(outsideHits.slice(0, 3).every(h => h.finalDamage > 0))
assert.equal(outsideHits[3].finalDamage, 0)
assert.match(outsideHits[3].whiteBoxRows.find(r => r.label === "伤害比例").formula, /未失衡/)
approx(outsideHits.reduce((sum, h) => sum + h.finalDamage, 0),
    total([direct("dodge", slash, GENERATED_HIT_TOTAL_ROW_ID, 2, false)]), "unstunned slash group")
assert.equal(total([direct("dodge", thunder, "damage", 2, false)]), 0)
const mixed = [group(comboId, 1, false), { ...group(comboId), id: "second" }]
approx(total(mixed), total([mixed[0]]) + total([mixed[1]]), "per-event stun condition")

for (const coverage of [0, .7, 1]) {
    const r = request(6, 2)
    if (coverage !== .7) {
        r.combatBuffs.runtimeInputs = {
            "agent:asaba_harumasa.cinema.2": { effects: { "harumasa-c2-dash-dmg": { coverage } } },
        }
    }
    for (const e of calculate(r).damage.events) {
        approx(e.multipliers.dmg, e.input.skillSource.moveId === slash ? 1.8 + .5 * coverage : 1.4, "C2 " + e.id)
    }
}
const explosion = direct("cinema", "cinema_6_electromagnetic_explosion")
const m6 = calculate(request(6, 6, [direct("dodge", thunder), direct("basic", "basic_ha_oto_arrow"), explosion]))
const [bonus, arrow, blast] = m6.damage.events
approx(bonus.multipliers.resistance, 1.30, "C6 and potential")
approx(arrow.multipliers.resistance, 1.15, "C6 only")
approx(arrow.multipliers.skill, .324, "one arrow")
approx(blast.multipliers.skill, 15, "one C6 explosion")
approx(blast.multipliers.dmg, 1.4, "no dash bonus for C6")
approx(blast.multipliers.critRate, .394, "no targeted CR for C6")

// PR81 also checks small-inventory exhaustive top 10 and Node workers for the
// actual default. Include the non-stunned group in compiled and fixed scoring.
for (const r of [outsideStun, request(6, 6, mixed), request(2, 2, [group("stun_burst_dialyn_2ult")])]) {
    const p = createInCombatPanelCalculator(catalog, r)
    const statIds = ["critRate", "critDmg", "atkPct", "atkFlat", "electricDmg", "penRatio"]
    const values = [20, 48, 54, 316, 30, 24]
    const stats = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const discs = statIds.map((stat, i) => ({ mainStat: { stat, value: values[i] } }))
    const truth = calculate({ ...r, driveDiscs: discs }).damage.totalFinalDamage
    const sets = new Map()
    approx(p.calculate(discs).damage.totalFinalDamage, truth, "prepared")
    approx(p.scoreOnlyFromSummaryLegacy(stats, sets).finalDamage, truth, "legacy")
    approx(p.scoreOnlyFromSummary(stats, sets).finalDamage, truth, "compiled")
    approx(p.scoreOnlyFromIndexedSummary(values, statIds, [], [], sets).finalDamage, truth, "indexed")
    const dense = p.compileDensePanelScoreTarget({ statIds, setIds: [], setIndexById: sets })
    approx(dense.scoreDense(values, []).finalDamage, truth, "dense")
    const fixed = dense.compileForSetCounts([])
    approx(fixed.scoreScalar(values).finalDamage, truth, "fixed")
    if (fixed.scoreObjectiveScalar) approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, "objective")
}
console.log("Harumasa: 768 source cells, P0–P6 burst, C2/C6, skill targets, stun gates, groups and scoring passed")
