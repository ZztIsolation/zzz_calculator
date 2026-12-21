import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import { optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime, optimizeDriveDiscs } from "../core/driveDiscOptimizer-core.js"
import { mapShowcaseToCatalog } from "../core/enka-import/entity-mapping.js"
import { applySystemManagedMaintenanceFields, validateMaintenanceItem } from "../core/maintenanceValidation.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const agent = catalog.agentsMap.get("hugo_vlad")
const signature = catalog.wEnginesMap.get("zzz_wiki_1305")
const skills = catalog.agentSkillsMap.get("hugo_vlad")
const enkaMapping = JSON.parse(fs.readFileSync(path.join(rootDir, "data/enka_zzz_mapping.json"), "utf8"))

function approx(actual, expected, message, epsilon = 1e-6) {
    assert.ok(Math.abs(Number(actual) - Number(expected)) <= epsilon, `${message}: expected ${expected}, got ${actual}`)
}

// 1. Catalog, W-Engine binding, Enka non-teammateOnly mapping, and maintenance round-trip
assert.ok(agent, "hugo_vlad must exist in catalog")
assert.equal(agent.hidden, false)
assert.equal(agent.faction, "反舌鸟", "faction must be a plain string")
assert.deepEqual(agent.attackTypes, ["slash"])
assert.equal(signature?.relatedAgentId, "hugo_vlad")
assert.equal(enkaMapping?.agents?.["1291"]?.id, "hugo_vlad")
assert.equal(enkaMapping?.wEngines?.["14129"]?.id, "zzz_wiki_1305")
assert.deepEqual(validateMaintenanceItem("agents", applySystemManagedMaintenanceFields(structuredClone(agent)), catalog), { ok: true, errors: [] })
assert.deepEqual(validateMaintenanceItem("agent-skills", applySystemManagedMaintenanceFields(structuredClone(skills)), catalog), { ok: true, errors: [] })
assert.equal(agent.cinemaDescriptions?.length, 6, "6 cinemaDescriptions required")
assert.deepEqual(Object.keys(agent.preferredDriveDiscs?.mainStatLimits ?? {}).sort(), ["4", "5", "6"])

const mappedShowcase = mapShowcaseToCatalog(
    { agents: [{ enkaId: "1291", level: 60, cinemaLevel: 0, coreSkillLevel: "F", wEngine: { enkaId: "14129", level: 60, modificationLevel: 1 }, driveDiscs: [] }] },
    catalog,
    enkaMapping,
)
assert.equal(mappedShowcase.mappedAgents.length, 1)
assert.equal(mappedShowcase.mappedAgents[0].agentId, "hugo_vlad")
assert.equal(mappedShowcase.mappedAgents[0].wEngine?.id, "zzz_wiki_1305")
assert.equal(Boolean(mappedShowcase.mappedAgents[0].teammateOnly), false, "1291 must resolve as playable agent")

// Compare the original 46 level series, recombining split hits once.
const source = JSON.parse(fs.readFileSync(new URL("./fixtures/hugo-source-values.json", import.meta.url), "utf8"))
const moves = skills.categories.flatMap(category => category.moves)
assert.equal(source.rows.length, 46)
const verified = new Set()
for (const { moveId, label, base, step } of source.rows) {
    const move = moves.find(m => m.id === moveId)
    const split = label === "伤害倍率" && ["move_1291005", "move_1291010"].includes(moveId)
    const rows = move.rows.filter(r => split ? r.kind === "damageMultiplier" : r.label.zhCN === label)
    assert.equal(rows.length, split ? 2 : 1)
    for (const row of rows) verified.add(row)
    for (let i = 0; i < 16; i++) {
        approx(rows.reduce((sum, r) => sum + r.values[i], 0), base + step * i, moveId + label + (i + 1))
    }
}
assert.equal(verified.size, moves.flatMap(m => m.rows).length)

const target = {
    defense: 952.8,
    levelCoefficient: 794,
    stunMultiplierPercent: 150,
    resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 20, ether: 0, wind: 0 },
}

function active(level) {
    return ["corePassive", "additionalAbility", "skill.echo",
        ...[1, 2, 4, 6].filter(n => n <= level).map(n => "cinema." + n)]
        .map(key => "agent:hugo_vlad." + key)
}
function calc({ level = 0, move = 1, row = "hit_2", stunned = true, core = "F",
    seconds = 10, teammates = 2, omit = "", skillLevel = 12 } = {}) {
    const event = structuredClone(agent.defaultCalculationConfig.events[move])
    event.skillRef.rowId = row
    event.stunned = stunned
    event.skillRef.level = skillLevel
    return calculateInCombatPanel(catalog, {
        agentId: agent.id, coreSkillLevel: core, cinemaLevel: level,
        wEngineId: signature.id, driveDiscs: [],
        combatBuffs: {
            activeBuffIds: active(level).filter(id => !omit || !id.endsWith(omit)),
            runtimeInputs: { "agent:hugo_vlad.corePassive": { effects: {
                stunners: { sourceValue: teammates }, totalize: { sourceValue: seconds },
            } } },
        },
        damage: { events: [event], selectedEventId: event.id, target },
    }).damage
}
for (const [seconds, bonus] of [[0,10],[4.5,22.6],[5,24],[5.5,24.5],[10,29],[15,34],[18,34]]) {
    approx(calc({ seconds }).multipliers.skill, 7.098 + bonus, "F totalize " + seconds)
}
for (const [i,core] of ["none","A","B","C","D","E","F"].entries()) {
    approx(calc({ core, seconds: 15 }).multipliers.skill, 7.098 + [17,19.78,22.72,25.5,28.28,31.22,34][i], core)
}
for (const [teammates, bonus] of [0,300,900].entries()) {
    assert.equal(calc({ teammates }).multipliers.atk, 1632 + bonus)
}
approx(calc({ level: 1 }).multipliers.critRate, .674, "echo C1")
approx(calc({ level: 1, omit: "skill.echo" }).multipliers.critRate, .434, "echo disabled")
approx(calc({ level: 1, row: "hit_1" }).multipliers.critRate, .554, "opening hit")
approx(calc({ level: 2 }).multipliers.defense, 794/(794+952.8*.85), "C2")
approx(calc({ level: 4 }).multipliers.resistance, 1.12, "C4")
approx(calc({ level: 6, stunned: false }).multipliers.skill, 17.098, "C6 EX")
approx(calc({ level: 6, stunned: false }).multipliers.dmg, 2, "C6 EX bonus")
approx(calc({ level: 6, stunned: false, omit: "additionalAbility" }).multipliers.dmg, 1.6, "extra disabled")
approx(calc({ level: 6, stunned: false, move: 2 }).multipliers.skill, 30.55*4/15, "C6 ult excluded")
approx(calc({ level: 2, stunned: false }).multipliers.skill, 7.098, "unstunned")
for (const move of [1, 2]) {
    const total = calc({ move, row: "__generated_hit_total" }).totalFinalDamage
    approx(total, calc({ move, row: "hit_1" }).totalFinalDamage + calc({ move }).totalFinalDamage, "split hits")
    const end = move === 1 ? 7.098 : 30.55 * 4/15
    const start = move === 1 ? .374 : 30.55 - end
    const expected = 2532 * (start + (end + 29) * 1.4) * (1 + .554 * .75) * 1.5 * 794 / (794 + 952.8)
    approx(total, expected, "independent expected damage")
}
// Hold the global attack bonus constant when isolating the last-hit effect.
for (const skillLevel of [1, 12, 16]) for (const stunned of [true, false]) for (const move of [1, 2]) {
    const probe = { skillLevel, stunned, move, teammates: 0, row: "hit_1" }
    const start = calc(probe)
    approx(start.totalFinalDamage, calc({ ...probe, omit: "corePassive" }).totalFinalDamage, "opening unaffected")
    approx(start.totalFinalDamage, calc({ ...probe, seconds: 15 }).totalFinalDamage, "seconds affect only last hit")
    const full = calc({ ...probe, row: "__generated_hit_total" })
    approx(full.totalFinalDamage, start.totalFinalDamage + calc({ ...probe, row: "hit_2" }).totalFinalDamage, "all levels")
}
assert.ok(calc().whiteBoxRows.length > 0)
assert.equal(calc({ level: 6, stunned: false, omit: "skill.echo" }).multipliers.critRate, .434)
approx(calc({ level: 1, omit: "corePassive" }).multipliers.skill, 7.098, "core disabled")
const invalid = structuredClone(agent)
invalid.combatBuffs.additionalAbility.effects[1].requirement.selfBuffs = ["skill.unknown"]
assert.equal(validateMaintenanceItem("agents", invalid, catalog).ok, false)

// Keep the same two stun windows when comparing Mindscapes, including at short stun times.
const defaultRotation = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 0)
assert.deepEqual(defaultRotation.events.map(e => [e.skillRef.moveId, e.count]), [
    ["move_1291009", 4], ["move_1291005", 1], ["move_1291010", 1],
])
assert.equal(agent.combatBuffs.corePassive.effects.find(e => e.id === "totalize").source.defaultValue, 10)
let previousDamage = 0
for (let level = 0; level <= 6; level++) {
    const damage = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, level)
    assert.deepEqual(damage.events, defaultRotation.events, `Hugo C${level} default rotation`)
    assert.equal(damage.selectedEventId, defaultRotation.selectedEventId)
    const payload = {
        agentId: agent.id, coreSkillLevel: "F", cinemaLevel: level, wEngineId: signature.id,
        combatBuffs: { activeBuffIds: [...active(level), "wEngine:zzz_wiki_1305.self"],
            runtimeInputs: { "agent:hugo_vlad.corePassive": { effects: { totalize: { sourceValue: 4.5 } } } } },
        damage: { ...damage, target, agentLevel: 60 },
    }
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const statIds = ["critRate", "critDmg", "atkPct", "penRatio"]
    const values = [24, 48, 30, 24]
    const summary = new Map(statIds.map((key, index) => [key, values[index]]))
    const discs = [...summary].map(([stat, value]) => ({ mainStat: { stat, value } }))
    const truth = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs }).damage.totalFinalDamage
    assert.ok(truth >= previousDamage, `Hugo C${level} must not lose damage at 4.5s`)
    if (level === 2) assert.ok(truth > previousDamage, "C2 DEF ignore must improve on C1")
    previousDamage = truth
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, "prepared")
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, new Map()).finalDamage, truth, "legacy")
    approx(prepared.scoreOnlyFromSummary(summary, new Map()).finalDamage, truth, "compiled")
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, [], [], new Map()).finalDamage, truth, "indexed")
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds: [], setIndexById: new Map() })
    approx(dense.scoreDense(values, []).finalDamage, truth, "dense")
    const fixed = dense.compileForSetCounts([])
    approx(fixed.scoreScalar(values).finalDamage, truth, "fixed")
    approx(fixed.scoreCombinedScalar(values).finalDamage, truth, "combined")
}
const optStore = { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "Hugo" }], imports: [], driveDiscLoadouts: [], driveDiscs: [] }
const slotMains = [null, ["hpFlat", 2200], ["atkFlat", 316], ["defFlat", 184], ["critDmg", 48], ["iceDmg", 30], ["atkPct", 30]]
let seq = 1
const BRANCH_SET = "scanner-set-48ee0a14625f"
for (let slot = 1; slot <= 3; slot += 1) {
    for (const [v, setId] of ["hormone_punk", BRANCH_SET].entries()) {
        const [stat, value] = slotMains[slot]
        optStore.driveDiscs.push({
            id: `hugo-${slot}-${v}`, ownerId: "default", partition: slot, setId, rarity: "S", level: 15, maxLevel: 15,
            mainStat: { stat, value },
            subStats: [
                { stat: "critRate", value: 2.4 * (1 + (slot + v) % 3) },
                { stat: "critDmg", value: 4.8 * (1 + (v + 1) % 3) },
                { stat: "atkPct", value: 3 * (1 + v) },
            ],
            source: { type: "test", sequence: seq++ },
        })
    }
}
// Slot 4 crosses critDmg vs critRate independently across hormone_punk, branch_and_blade, woodpecker_electro
for (const [stat, value] of [["critDmg", 48], ["critRate", 24]]) {
    for (const [si, setId] of ["hormone_punk", BRANCH_SET, "woodpecker_electro"].entries()) {
        optStore.driveDiscs.push({
            id: `hugo-4-${stat}-${si}`, ownerId: "default", partition: 4, setId, rarity: "S", level: 15, maxLevel: 15,
            mainStat: { stat, value },
            subStats: [
                { stat: stat === "critRate" ? "critDmg" : "critRate", value: stat === "critRate" ? 9.6 + si * 4.8 : 4.8 + si * 2.4 },
                { stat: "atkPct", value: 3 + (2 - si) * 3 },
            ],
            source: { type: "test", sequence: seq++ },
        })
    }
}
for (const [si, setId] of ["hormone_punk", BRANCH_SET, "woodpecker_electro"].entries()) {
    optStore.driveDiscs.push({
        id: `hugo-5-${si}`, ownerId: "default", partition: 5, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: si === 2 ? "penRatio" : "iceDmg", value: si === 2 ? 24 : 30 },
        subStats: [{ stat: "critRate", value: 4.8 + si * 2.4 }, { stat: "critDmg", value: 9.6 + (2 - si) * 4.8 }],
        source: { type: "test", sequence: seq++ },
    })
    optStore.driveDiscs.push({
        id: `hugo-6-${si}`, ownerId: "default", partition: 6, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: "atkPct", value: 30 },
        subStats: [{ stat: "critRate", value: 2.4 + si * 2.4 }, { stat: "critDmg", value: 14.4 - si * 4.8 }],
        source: { type: "test", sequence: seq++ },
    })
}

let totalPruned = 0
for (const cinemaLevel of [0, 1, 2, 6]) {
    const defDamage = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel)
    const activeBuffIds = [...active(cinemaLevel), "wEngine:zzz_wiki_1305.self"]
    const optInput = {
        agentId: "hugo_vlad",
        coreSkillLevel: "F",
        cinemaLevel,
        wEngineId: "zzz_wiki_1305",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds },
        damage: { agentLevel: 60, ...defDamage, target },
        settings: {
            fourPieceSetId: "hormone_punk",
            twoPieceSetId: "",
            mainStatLimits: { 4: ["critDmg", "critRate"], 5: ["iceDmg", "penRatio"], 6: ["atkPct"] },
            objective: "damage",
            topN: 10,
            disableParallel: true,
        },
    }
    const exact = optimizeDriveDiscs(catalog, optStore, { ...optInput, settings: { ...optInput.settings, algorithm: "exact-super-bound" } })
    const brute = optimizeDriveDiscs(catalog, optStore, { ...optInput, settings: { ...optInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
    assert.equal(exact.metrics.strictExact, true, `Hugo C${cinemaLevel} strictExact`)
    assert.equal(exact.results.length, 10, `Hugo C${cinemaLevel} full Top-10`)
    totalPruned += exact.metrics.prunedBySuperBound ?? 0
    assert.deepEqual(
        exact.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        `Hugo C${cinemaLevel} Top-10 exact vs brute`,
    )
    exact.results.forEach((entry, idx) => {
        approx(entry.score, brute.results[idx].score, `Hugo C${cinemaLevel} rank ${idx + 1} score`)
        const fullRank = calculateInCombatPanel(catalog, {
            ...optInput,
            driveDiscs: entry.driveDiscs,
            combatBuffs: { activeBuffIds: [...activeBuffIds, "driveDisc4pc:hormone_punk.self"] },
        })
        approx(fullRank.damage.totalFinalDamage, entry.score, `Hugo C${cinemaLevel} rank ${idx + 1} full oracle`)
    })

    if (cinemaLevel === 6) {
        const nodeWorker = await optimizeDriveDiscsAsync(catalog, optStore, {
            ...optInput,
            settings: { ...optInput.settings, disableParallel: false, algorithm: "exact-super-bound-parallel", workerCount: 2 },
        })
        assert.deepEqual(
            nodeWorker.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            "Hugo C6 Node worker Top-10 parity",
        )
        const browserRuntime = createDriveDiscOptimizerRuntime({ yieldControl: () => Promise.resolve() })
        const browserRes = await browserRuntime.optimizeDriveDiscsAsync(catalog, optStore, optInput, { chunkSize: 16, yieldIntervalMs: 0, progressIntervalMs: 0 })
        assert.deepEqual(
            browserRes.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
            "Hugo C6 browser runtime Top-10 parity",
        )
    }
}
assert.ok(totalPruned > 0)
console.log("Hugo tests passed, pruned", totalPruned)
