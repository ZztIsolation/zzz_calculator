import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { readFileSync } from "node:fs"
import { calculateInCombatPanel, createInCombatPanelCalculator, loadCalculatorContext } from "../backend/calculator.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { expandCalculationConfigSkillGroups } from "../core/calculationSkillGroups.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { AGENT_ID_OVERRIDES } from "../core/enka-import/aliases.js"
import { parseEnkaShowcase } from "../core/enka-import/parse-enka.js"
import { mapShowcaseToCatalog } from "../core/enka-import/entity-mapping.js"
import { characterIds, characterInput, characterStore } from "./fixtures/pr81-characters.js"

const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."))
const approx = (a, b, label) => assert.ok(Math.abs(a - b) <= Math.max(1e-7, Math.abs(b) * 1e-11), `${label}: ${a} != ${b}`)
function input(id, potential = 6) {
    const agent = catalog.agentsMap.get(id)
    const request = characterInput(catalog, id, potential)
    const config = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 0, potential)
    return { ...request, damage: { ...request.damage, ...expandCalculationConfigSkillGroups(config, agent) } }
}
function event(id, categoryId, moveId, rowId = "damage") {
    return { id: moveId, kind: "direct", count: 1, stunned: true, critMode: "expected",
        skillRef: { agentSkillId: id, categoryId, moveId, rowId } }
}
function calculateEvent(id, potential, e, extra = {}) {
    const request = input(id, potential)
    return calculateInCombatPanel(catalog, { ...request, ...extra, damage: { ...request.damage, events: [e], selectedEventId: e.id } })
}

for (const [index, id] of characterIds.entries()) {
    const agent = catalog.agentsMap.get(id)
    const cleaned = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
    assert.deepEqual(validateMaintenanceItem("agents", cleaned, catalog), { ok: true, errors: [] }, id)
    for (const field of ["defaultCalculationConfig", "skillGroups", "preferredDriveDiscs", "potentialVision"]) {
        assert.deepEqual(cleaned[field], agent[field], `${id} maintenance preserves ${field}`)
    }
    assert.equal(AGENT_ID_OVERRIDES[["1021", "1201", "1321"][index]], id)
    assert.equal(catalog.wEnginesMap.get(input(id).wEngineId).relatedAgentId, id)
    assert.equal(agent.hidden, false, `${id} is visible on the workbench`)
    assert.ok(catalog.displayAgents.some(item => item.id === id))
}

assert.equal(catalog.wEnginesMap.get("zzz_wiki_224").hidden, undefined)
assert.equal(catalog.wEnginesMap.get("zzz_wiki_991").hidden, undefined)
assert.ok(catalog.displayWEngines.some(item => item.id === "zzz_wiki_224"), "Nekomata signature stays visible")
assert.ok(catalog.displayWEngines.some(item => item.id === "zzz_wiki_991"), "Harumasa signature stays visible")

const mapping = JSON.parse(readFileSync(new URL("../data/enka_zzz_mapping.json", import.meta.url), "utf8"))
const showcase = parseEnkaShowcase({ PlayerInfo: { ShowcaseDetail: {
    AvatarList: [1021, 1201, 1321].map((Id, i) => ({ Id, Level: 60, TalentLevel: 0, CoreSkillEnhancement: 6,
        SkillLevelList: [0, 1, 2, 3, 6].map(Index => ({ Index, Level: 12 })),
        Weapon: { Id: [14102, 14120, 14132][i], Level: 60, UpgradeLevel: 1 }, EquippedList: [] })),
} } })
const imported = mapShowcaseToCatalog(showcase, catalog, mapping, { uid: "100000001" })
assert.deepEqual(imported.skippedAgents, [])
assert.deepEqual(imported.mappedAgents.map(a => a.agentId), ["nekomata", "asaba_harumasa", "evelyn_chevalier"])
assert.deepEqual(imported.mappedAgents.map(a => a.wEngine.id), ["zzz_wiki_224", "zzz_wiki_991", "zzz_wiki_1159"])
assert.ok(imported.mappedAgents.every(a => a.coreSkillLevel === "F" && a.skillLevels.chain === 12))
// A maintained hide should still suppress the character without removing the mapping.
const restricted = mapShowcaseToCatalog(showcase, {
    ...catalog, displayAgents: catalog.displayAgents.filter(a => a.id !== "asaba_harumasa"),
}, mapping, { uid: "100000001" })
assert.deepEqual(restricted.skippedAgents.map(a => a.enkaId), ["1201"])
assert.equal(restricted.skippedAgents[0].reason, "Calculator 当前目录未开放")

// Explicit default events, integer counts, buff boundaries, and independent
// arithmetic proofs for Nekomata across P0, P1, P6, and C1/C4/C6.
const nekomata = catalog.agentsMap.get("nekomata")
const nekomataSkill = catalog.agentSkillsMap.get("nekomata")
assert.equal(/\[Icon_|\[状态\]/.test(JSON.stringify(nekomataSkill)), false, "Nekomata skill descriptions contain no raw icon/state placeholders")
assert.equal(nekomata.combatBuffs.additionalAbility.defaultChecked, true, "Nekomata Catwalk enabled by default")
assert.deepEqual(nekomata.combatBuffs.cinemaBuffs.map(b => b.cinemaLevel), [1, 4, 6], "only modeled Nekomata cinemas in cinemaBuffs")
assert.deepEqual(nekomata.cinemaDescriptions.map(d => [d.cinemaLevel, d.modeled]),
    [[1, true], [2, false], [3, false], [4, true], [5, false], [6, true]], "full 1-6 Nekomata cinemaDescriptions")
assert.deepEqual(nekomata.preferredDriveDiscs.defaultSetIds,
    ["woodpecker_electro", "fanged_metal", "hormone_punk", "puffer_electro"], "updated Nekomata disc candidates without Shadow Harmony")
for (const group of nekomata.skillGroups) {
    assert.ok(group.events.every(ev => Number.isInteger(ev.count)), `Nekomata skill group ${group.id} uses integer counts`)
}
for (const potential of [0, 1, 6]) {
    const request = input("nekomata", potential)
    const events = request.damage.events
    const count = (move, row) => events.filter(e => e.skillRef?.moveId === move && (!row || e.skillRef.rowId === row)).reduce((n, e) => n + e.count, 0)
    assert.ok(events.every(ev => Number.isInteger(ev.count)), `Nekomata P${potential} expanded events use integer counts`)
    assert.equal(count("basic_claw", "hit_5"), potential ? 9 : 5, "Nekomata fifth hits")
    assert.equal(count("potential_dodge_counter"), potential ? 2 : 0, "Nekomata Fluffy Piercing Claw count")
    assert.equal(count("claw_mark"), potential ? 10 : 0)
    assert.equal(count("ex_ambush"), 2)
    assert.equal(count("ultimate_claw"), 1)
}
const claw = event("nekomata", "core_skill", "claw_mark")
const claw0 = calculateEvent("nekomata", 0, claw)
const claw1 = calculateEvent("nekomata", 1, claw)
const claw2 = calculateEvent("nekomata", 2, claw)
const claw6 = calculateEvent("nekomata", 6, claw)
approx(claw1.inCombat.panel.critDmg, claw0.inCombat.panel.critDmg, "P1 does not grant Meatball CRIT DMG yet")
assert.equal(
    claw1.inCombat.appliedEffects?.some?.(item => item.id === "nekomata-meatball-potential-crit-dmg") ?? false,
    false,
    "P1 filters out P2+ Meatball CRIT DMG rule",
)
approx(claw2.inCombat.panel.critDmg - claw0.inCombat.panel.critDmg, 0.2, "P2 meatball CRIT DMG")
approx(claw6.inCombat.panel.critDmg - claw0.inCombat.panel.critDmg, 0.6, "P6 meatball CRIT DMG")
approx(claw6.damage.events[0].multipliers.skill, 0.3, "claw fixed 30% multiplier")
const shadowDiscs = [1, 2].map(slot => ({ slot, setId: "shadow_harmony", mainStat: { stat: "hpFlat", value: 0 } }))
approx(calculateEvent("nekomata", 6, claw, { driveDiscs: shadowDiscs }).damage.totalFinalDamage,
    claw6.damage.totalFinalDamage, "claw without followUp tag does not receive Shadow Harmony 2pc")
const dash = event("nekomata", "dodge", "dash_attack")
const dashBase = calculateEvent("nekomata", 6, dash)
const dashSet = calculateEvent("nekomata", 6, dash, { driveDiscs: shadowDiscs })
approx(dashSet.damage.events[0].multipliers.directDamageBonus - dashBase.damage.events[0].multipliers.directDamageBonus, .15, "Shadow Harmony dash bonus")

// Independent Nekomata P6 C0 default rotation arithmetic (no discs, R1 Steel Cushion, Core F, Lv12, Catwalk enabled)
{
    const nkP6 = calculateInCombatPanel(catalog, input("nekomata", 6))
    const baseAtk = 835 + 75 + 684
    const critMult = 1 + (0.05 + 0.144 + 0.24) * (0.5 + 0.6)
    const defMult = 794 / (794 + 953)
    const stunMult = 1.5
    const baseDmgMult = 1 + 0.6 + 0.2 + 0.25
    const catwalkDmgMult = baseDmgMult + 0.7 // 2 stacks * 35% * 100% on EX & Dodge Counter
    const basicSetMult = 1.113 + 1.253 + 1.464 + 3.407 + 3 * 2.479
    const expectedTotal = baseAtk * critMult * defMult * stunMult * (
        (31.43 + 3 * basicSetMult + 10 * 0.3) * baseDmgMult
        + (2 * 25.278 + 2 * 10.798) * catwalkDmgMult
    )
    approx(nkP6.damage.totalFinalDamage, expectedTotal, "independent Nekomata C0 P6 default rotation formula")

    // Verify P0 Catwalk: 2 stacks * 35% * 50% coverage = +35% on EX only, +0% on Dodge Counter
    const exEv = event("nekomata", "special", "ex_ambush")
    const pdcEv = event("nekomata", "dodge", "potential_dodge_counter")
    const exP0 = calculateEvent("nekomata", 0, exEv)
    const pdcP0 = calculateEvent("nekomata", 0, pdcEv)
    const pdcP6 = calculateEvent("nekomata", 6, pdcEv)
    approx(exP0.damage.events[0].multipliers.directDamageBonus, 0.35, "P0 Catwalk 50% coverage on EX")
    approx(pdcP0.damage.events[0].multipliers.directDamageBonus, 0, "P0 Catwalk excludes Dodge Counter")
    approx(pdcP6.damage.events[0].multipliers.directDamageBonus, 0.7, "P1+ Catwalk 100% coverage on Fluffy Piercing Claw")

    // Verify C1 (+16% phys RES ignore), C4 (+14% CR), C6 (+54% CD) independent formula on Fluffy Piercing Claw
    const reqC6 = input("nekomata", 6)
    const resC6 = calculateEvent("nekomata", 6, pdcEv, {
        cinemaLevel: 6,
        combatBuffs: {
            activeBuffIds: [
                ...reqC6.combatBuffs.activeBuffIds,
                "agent:nekomata.cinema.1",
                "agent:nekomata.cinema.4",
                "agent:nekomata.cinema.6",
            ],
        },
    })
    const expectedPdcC6 = baseAtk * 25.278 * (1 + (0.434 + 0.14) * (1.1 + 0.54)) * catwalkDmgMult * defMult * 1.16 * stunMult
    approx(resC6.damage.totalFinalDamage, expectedPdcC6, "independent Nekomata C6 P6 Fluffy Piercing Claw formula")
}

for (const potential of [0, 1, 6]) {
    const result = calculateInCombatPanel(catalog, input("asaba_harumasa", potential))
    const ultimates = result.damage.events.filter(e => e.input.skillSource.skillType === "ultimate")
    assert.equal(ultimates.length, potential ? 2 : 1)
    approx(ultimates.reduce((n, e) => n + e.multipliers.skill * e.count, 0), potential ? 43.816 : 39.086, "Harumasa authored ultimate sum")
}
const ult = event("asaba_harumasa", "chain", "ultimate_zanshin")
const ex = event("asaba_harumasa", "special", "ex_ground_net")
const u0 = calculateEvent("asaba_harumasa", 0, ult), u1 = calculateEvent("asaba_harumasa", 1, ult)
approx(u1.damage.events[0].multipliers.critRate - u0.damage.events[0].multipliers.critRate, .25, "potential targeted CRIT")
approx(u1.damage.events[0].multipliers.critDmg - u0.damage.events[0].multipliers.critDmg, .72, "six Edge stacks")
approx(calculateEvent("asaba_harumasa", 1, ex).damage.totalFinalDamage,
    calculateEvent("asaba_harumasa", 0, ex).damage.totalFinalDamage, "EX excludes potential ultimate CRIT")

// Independent Evelyn arithmetic, including an additive multiplier: scaling
// affects the authored multiplier only, never the added 100 percentage points.
const e = event("evelyn_chevalier", "chain", "ultimate_nocturne")
const base = input("evelyn_chevalier", 0)
const modifiers = { activeBuffIds: base.combatBuffs.activeBuffIds, manualStats: [{ stat: "critRate", value: 11.6 }],
    manualEffects: [{ id: "additive-test", effects: [{ id: "additive", type: "fixed", stat: "skillMultiplierBonus", value: 100, mode: "flat", target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "ultimate" }] } }] }] }
const independent = calculateEvent("evelyn_chevalier", 0, e, { combatBuffs: modifiers })
// Base ATK 854 + core 75 + engine 713; no discs. CRIT 80%, CD 100%
// (base 50 + engine 50), 30% damage, 25% RES ignore, 150% stun.
const expected = (854 + 75 + 713) * (39.773 * 1.25 + 1) * (1 + .8 * 1) * 1.3 * (794 / (794 + 953)) * 1.25 * 1.5
approx(independent.damage.totalFinalDamage, expected, "independent Evelyn formula")

// All scoring entry points must reevaluate candidate stats, especially CRIT
// values immediately below/at/above the discontinuity.
for (const id of characterIds) for (const critRate of [0, 11.59, 11.6, 11.61, 50]) {
    const request = input(id), p = createInCombatPanelCalculator(catalog, request)
    const statIds = ["critRate", "critDmg", "atkPct"], values = [critRate, 9.6, 30]
    const stats = new Map(statIds.map((s, i) => [s, values[i]])), sets = new Map()
    const discs = statIds.map((stat, i) => ({ mainStat: { stat, value: values[i] } }))
    const truth = calculateInCombatPanel(catalog, { ...request, driveDiscs: discs }).damage.totalFinalDamage
    approx(p.calculate(discs).damage.totalFinalDamage, truth, `${id} prepared`)
    approx(p.scoreOnlyFromSummaryLegacy(stats, sets).finalDamage, truth, `${id} legacy`)
    approx(p.scoreOnlyFromSummary(stats, sets).finalDamage, truth, `${id} compiled`)
    approx(p.scoreOnlyFromIndexedSummary(values, statIds, [], [], sets).finalDamage, truth, `${id} indexed`)
    const dense = p.compileDensePanelScoreTarget({ statIds, setIds: [], setIndexById: sets })
    assert.ok(dense, `${id} dense target`)
    approx(dense.scoreDense(values, []).finalDamage, truth, `${id} dense`)
    const fixed = dense.compileForSetCounts([])
    approx(fixed.scoreScalar(values).finalDamage, truth, `${id} fixed`)
    if (fixed.scoreObjectiveScalar) approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${id} objective`)
    if (id === "evelyn_chevalier") {
        assert.equal(p.optimizerStatMetadata().strictMonotonic, false, "unproven dynamic formula must retain safe fallback")
        assert.ok(p.optimizerStatMetadata().relevantStatIds.includes("critRate"))
    }
}

// Exhaustive ordinary-calculator oracle (64 combinations), not an alternate
// optimizer kernel. Also cover fewer than 10 legal builds and Node workers.
for (const id of characterIds) for (const variants of [1, 2]) {
    const request = input(id), store = characterStore(variants, request.settings.fourPieceSetId)
    const buckets = Array.from({ length: 6 }, (_, i) => store.driveDiscs.filter(d => d.partition === i + 1))
    const oracle = []
    function enumerate(discs) {
        if (discs.length === 6) {
            oracle.push({ ids: discs.map(d => d.id), score: calculateInCombatPanel(catalog, { ...request, driveDiscs: discs }).damage.totalFinalDamage })
            return
        }
        for (const disc of buckets[discs.length]) enumerate([...discs, disc])
    }
    enumerate([])
    oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    function check(result) {
        assert.equal(result.results.length, Math.min(10, oracle.length))
        result.results.forEach((r, i) => {
            assert.deepEqual(Object.values(r.driveDiscIdsBySlot), oracle[i].ids, `${id} Top ${i + 1}`)
            approx(r.score, oracle[i].score, `${id} exhaustive score`)
        })
    }
    check(optimizeDriveDiscs(catalog, store, request))
    check(optimizeDriveDiscs(catalog, store, { ...request, settings: { ...request.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } }))
    check(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, request))
    if (variants === 2) check(await optimizeDriveDiscsAsync(catalog, store, { ...request, settings: { ...request.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } }))
}
console.log("PR81 characters: defaults, independent formula, exclusions, maintenance, scoring paths and exhaustive/Node Worker Top 10 passed")
