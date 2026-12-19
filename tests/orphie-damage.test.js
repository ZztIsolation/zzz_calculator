import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { optimizeDriveDiscs } from "../core/driveDiscOptimizer-core.js"
import { mapShowcaseToCatalog } from "../core/enka-import/entity-mapping.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const agent = catalog.agentsMap.get("orphie_magusa")
const signature = catalog.wEnginesMap.get("zzz_wiki_1586")
const skills = catalog.agentSkillsMap.get("orphie_magusa")
const fixture = JSON.parse(fs.readFileSync(path.join(rootDir, "tests/fixtures/orphie-source-values.json"), "utf8"))

function approx(actual, expected, message, epsilon = 1e-6) {
    assert.ok(Math.abs(Number(actual) - Number(expected)) <= epsilon, `${message}: expected ${expected}, got ${actual}`)
}

assert.ok(agent, "orphie_magusa must exist in catalog")
assert.equal(agent.hidden, false)
assert.equal(signature?.relatedAgentId, "orphie_magusa")
const enkaMapping = JSON.parse(fs.readFileSync(path.join(rootDir, "data/enka_zzz_mapping.json"), "utf8"))
assert.equal(enkaMapping?.agents?.["1301"]?.id, "orphie_magusa")
assert.equal(enkaMapping?.wEngines?.["14130"]?.id, "zzz_wiki_1586")
const mappedShowcase = mapShowcaseToCatalog(
    { agents: [{ enkaId: "1301", level: 60, cinemaLevel: 0, coreSkillLevel: "F", wEngine: { enkaId: "14130", level: 60, modificationLevel: 1 }, driveDiscs: [] }] },
    catalog,
    enkaMapping,
)
assert.equal(mappedShowcase.mappedAgents.length, 1)
assert.equal(mappedShowcase.mappedAgents[0].agentId, "orphie_magusa")
assert.equal(mappedShowcase.mappedAgents[0].wEngine?.id, "zzz_wiki_1586")
assert.equal(Boolean(mappedShowcase.mappedAgents[0].teammateOnly), false, "1301 must resolve as full playable agent, not teammateOnly")

// Source fixture verification (43 standard rows + cinema6 extra hit)
assert.equal(fixture.rows.length, 43)
const basicCat = skills.categories.find(c => c.id === "basic")
assert.equal(basicCat.moves.length, 2, "High-Pressure Flamethrower must split 1-5 hits and Flame Blade")
assert.deepEqual(basicCat.moves[0].skillTags, [])
assert.deepEqual(basicCat.moves[1].skillTags, ["followUp"])
assert.equal(basicCat.moves[1].rows[0].values[11], 316.8)
const specialCat = skills.categories.find(c => c.id === "special")
assert.equal(specialCat.moves.find(m => m.id === "ex_crimson_vortex").rows[0].values[11], 1357.1)
const chainCat = skills.categories.find(c => c.id === "chain")
const ultMove = chainCat.moves.find(m => m.id === "ultimate_dance_with_fire")
assert.equal(ultMove.rows.find(r => r.id === "damage").values[11], 1398.3)
assert.equal(ultMove.rows.find(r => r.id === "extended_damage").values[11], 932.2)

const target = {
    defense: 952.8,
    levelCoefficient: 794,
    stunMultiplierPercent: 150,
    resistanceByElement: { physical: 0, fire: 20, ice: 0, electric: 0, ether: 0, wind: 0 },
}

function calc({
    coreSkillLevel = "F",
    cinemaLevel = 0,
    wEngineId = "zzz_wiki_1586",
    drives = [],
    buffs = ["agent:orphie_magusa.corePassive", "agent:orphie_magusa.additionalAbility"],
    event,
}) {
    return calculateInCombatPanel(catalog, {
        agentId: "orphie_magusa",
        coreSkillLevel,
        cinemaLevel,
        wEngineId,
        wEngineModificationLevel: 1,
        driveDiscs: drives,
        combatBuffs: { activeBuffIds: buffs },
        damage: {
            agentLevel: 60,
            selectedEventId: event.id,
            events: [event],
            target,
        },
    })
}

const flameBladeEv = {
    id: "ev-blade", kind: "direct", damageElement: "fire", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "orphie_magusa", categoryId: "basic", moveId: "basic_flame_blade", rowId: "damage", level: 12 },
}
const basicHit5Ev = {
    id: "ev-hit5", kind: "direct", damageElement: "fire", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "orphie_magusa", categoryId: "basic", moveId: "basic_high_pressure_flamethrower", rowId: "hit_5", level: 12 },
}
const vortexEv = {
    id: "ev-vortex", kind: "direct", damageElement: "fire", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "orphie_magusa", categoryId: "special", moveId: "ex_crimson_vortex", rowId: "damage", level: 12 },
}
const chargeEv = {
    id: "ev-charge", kind: "direct", damageElement: "fire", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "orphie_magusa", categoryId: "special", moveId: "ex_heat_charge", rowId: "damage", level: 12 },
}
const burstEv = {
    id: "ev-burst", kind: "direct", damageElement: "fire", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "orphie_magusa", categoryId: "special", moveId: "ex_searing_burst", rowId: "damage", level: 12 },
}
const ultBaseEv = {
    id: "ev-ult", kind: "direct", damageElement: "fire", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "orphie_magusa", categoryId: "chain", moveId: "ultimate_dance_with_fire", rowId: "damage", level: 12 },
}
const c6LaserEv = {
    id: "ev-c6", kind: "direct", damageElement: "fire", count: 1, stunned: true, critMode: "expected",
    skillRef: { agentSkillId: "orphie_magusa", categoryId: "cinema", moveId: "cinema6_laser_extra_hit", rowId: "damage", level: 1 },
}

// 1. Base Energy Regen addition & Crosshair Focus ATK scaling across 4 real breakpoints
const erSlot6 = [{ id: "d6", setId: "shadow_harmony", partition: 6, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "energyRegen", value: 60 }, subStats: [] }]
const erFull = [
    { id: "d5", setId: "swing_jazz", partition: 5, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "fireDmg", value: 30 }, subStats: [] },
    { id: "d6", setId: "swing_jazz", partition: 6, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "energyRegen", value: 60 }, subStats: [] },
]
// Bare core F + non-ER weapon (1.56 -> base 280 ATK)
const bareNoEr = calc({ wEngineId: "zzz_wiki_1553", event: flameBladeEv })
approx(bareNoEr.outOfCombat.panel.energyRegen, 1.56, "bare core F ER = 1.56")
approx(bareNoEr.inCombat.panel.atk - bareNoEr.outOfCombat.panel.atk, 280, "ER 1.56 -> base 280 ATK")
// Core F + 60% sig + 60% slot6 = 1.56 * 2.2 = 3.432 (18 steps -> 280 + 360 = 640 ATK)
const er120 = calc({ drives: erSlot6, event: flameBladeEv })
approx(er120.outOfCombat.panel.energyRegen, 3.432, "core F + 120% ER = 3.432")
approx(er120.inCombat.panel.atk - er120.outOfCombat.panel.atk, 640, "ER 3.432 -> 640 ATK")
// Core F + 60% sig + 60% slot6 + 20% Swing Jazz = 1.56 * 2.4 = 3.744 (>= 3.70 -> capped 700 ATK)
const er140 = calc({ drives: erFull, event: flameBladeEv })
approx(er140.outOfCombat.panel.energyRegen, 3.744, "core F + 140% ER = 3.744")
approx(er140.inCombat.panel.atk - er140.outOfCombat.panel.atk, 700, "ER 3.744 -> capped 700 ATK")
// Core 0 (initial): base 130, cap 340, crit 12.5%, followUp dmg 42.5%
const core0 = calc({ coreSkillLevel: "none", drives: erFull, event: flameBladeEv })
approx(core0.outOfCombat.panel.energyRegen, 1.2 * 2.4, "core 0 + 140% ER = 2.88")
approx(core0.inCombat.panel.atk - core0.outOfCombat.panel.atk, 340, "core 0 capped at 340 ATK")
approx(core0.inCombat.panel.critRate, 0.05 + 0.125, "core 0 crit rate = 17.5%")
approx(core0.damage.multipliers.dmg, 1 + 0.30 + 0.425, "core 0 followUp dmg = +42.5%")

// 2. followUp isolation: Flame Blade gets +85% dmg & 25% def ignore; Basic Hit 5 gets neither
const hit5Res = calc({ drives: erFull, event: basicHit5Ev })
approx(er140.damage.multipliers.dmg, 1 + 0.30 + 0.85, "Flame Blade gets core 85% followUp dmg")
approx(er140.damage.multipliers.defense, 794 / (794 + 952.8 * (1 - 0.25)), "Flame Blade gets 25% followUp def ignore")
approx(hit5Res.damage.multipliers.dmg, 1 + 0.30, "Basic Hit 5 excluded from 85% followUp dmg")
approx(hit5Res.damage.multipliers.defense, 794 / (794 + 952.8), "Basic Hit 5 excluded from 25% followUp def ignore")

// 3. Cinema 1/2/4/6 strict targeting isolation
const c6Buffs = [
    "agent:orphie_magusa.corePassive",
    "agent:orphie_magusa.additionalAbility",
    "agent:orphie_magusa.cinema.1",
    "agent:orphie_magusa.cinema.2",
    "agent:orphie_magusa.cinema.4",
]
// C1 15% fireResIgnore hits vortex/charge/burst, NOT flameBlade/ult/c6Laser (target fire res = 0.2 -> 0.95 vs 0.80)
approx(calc({ cinemaLevel: 6, buffs: c6Buffs, event: vortexEv }).damage.multipliers.resistance, 0.95, "C1 fireResIgnore hits Crimson Vortex")
approx(calc({ cinemaLevel: 6, buffs: c6Buffs, event: chargeEv }).damage.multipliers.resistance, 0.95, "C1 fireResIgnore hits Heat Charge")
approx(calc({ cinemaLevel: 6, buffs: c6Buffs, event: burstEv }).damage.multipliers.resistance, 0.95, "C1 fireResIgnore hits Searing Burst")
approx(calc({ cinemaLevel: 6, buffs: c6Buffs, event: flameBladeEv }).damage.multipliers.resistance, 0.80, "C1 fireResIgnore excludes Flame Blade")
approx(calc({ cinemaLevel: 6, buffs: c6Buffs, event: ultBaseEv }).damage.multipliers.resistance, 0.80, "C1 fireResIgnore excludes Ultimate")
approx(calc({ cinemaLevel: 6, buffs: c6Buffs, event: c6LaserEv }).damage.multipliers.resistance, 0.80, "C1 fireResIgnore excludes C6 laser extra hit")

// C4 40% dmg hits Heat Charge & Ultimate, NOT Searing Burst or C6 laser extra hit (all get core 85% + C1 20% = 1.05)
approx(calc({ cinemaLevel: 6, buffs: c6Buffs, event: chargeEv }).damage.multipliers.dmg, 1 + 0.85 + 0.20 + 0.40, "C4 40% dmg hits Heat Charge")
approx(calc({ cinemaLevel: 6, buffs: c6Buffs, event: ultBaseEv }).damage.multipliers.dmg, 1 + 0.85 + 0.20 + 0.40, "C4 40% dmg hits Ultimate")
approx(calc({ cinemaLevel: 6, buffs: c6Buffs, event: burstEv }).damage.multipliers.dmg, 1 + 0.85 + 0.20, "C4 40% dmg excludes Searing Burst")
const c6LaserRes = calc({ cinemaLevel: 6, buffs: c6Buffs, event: c6LaserEv })
approx(c6LaserRes.damage.multipliers.dmg, 1 + 0.85 + 0.20, "C6 laser gets followUp 85% + C1 20%, excludes C4 40%")
approx(c6LaserRes.damage.multipliers.defense, 794 / (794 + 952.8 * (1 - 0.25)), "C6 laser gets 25% followUp def ignore")

// 4. Exact optimizer vs unpruned brute-force across C0 and C6 default rotations (Slot 6 ER% vs ATK%, Shadow Harmony + Swing Jazz / Branch)
const optStore = { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "Syn" }], imports: [], driveDiscLoadouts: [], driveDiscs: [] }
const slotMains = [null, ["hpFlat", 2200], ["atkFlat", 316], ["defFlat", 184], ["critDmg", 48], ["fireDmg", 30], ["energyRegen", 60]]
for (let slot = 1; slot <= 6; slot += 1) {
    for (let v = 0; v < 2; v += 1) {
        const [stat, value] = slot === 6 && v === 1 ? ["atkPct", 30] : slotMains[slot]
        const setId = slot <= 4 ? "shadow_harmony" : (v === 0 ? "swing_jazz" : "woodpecker_electro")
        optStore.driveDiscs.push({
            id: `o-${slot}-${v}`, ownerId: "default", partition: slot, setId, rarity: "S", level: 15, maxLevel: 15,
            mainStat: { stat, value },
            subStats: [{ stat: "critRate", value: 4.8 + v * 4.8 }, { stat: "critDmg", value: 9.6 + (1 - v) * 9.6 }, { stat: "atkPct", value: 3 + v * 6 }].filter(s => s.stat !== stat),
            source: { type: "test", sequence: slot * 10 + v },
        })
    }
}

for (const cinemaLevel of [0, 6]) {
    const defDamage = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, 0)
    const activeBuffIds = [
        "agent:orphie_magusa.corePassive",
        "agent:orphie_magusa.additionalAbility",
        "wEngine:zzz_wiki_1586.self",
        ...(cinemaLevel >= 1 ? ["agent:orphie_magusa.cinema.1"] : []),
        ...(cinemaLevel >= 2 ? ["agent:orphie_magusa.cinema.2"] : []),
        ...(cinemaLevel >= 4 ? ["agent:orphie_magusa.cinema.4"] : []),
    ]
    const optInput = {
        agentId: "orphie_magusa",
        coreSkillLevel: "F",
        cinemaLevel,
        wEngineId: "zzz_wiki_1586",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds },
        damage: { agentLevel: 60, ...defDamage, target },
        settings: {
            fourPieceSetId: "shadow_harmony",
            twoPieceSetId: "",
            mainStatLimits: { 4: ["critDmg"], 5: ["fireDmg"], 6: ["energyRegen", "atkPct"] },
            objective: "damage",
            topN: 10,
            disableParallel: true,
        },
    }
    const exact = optimizeDriveDiscs(catalog, optStore, { ...optInput, settings: { ...optInput.settings, algorithm: "exact-super-bound" } })
    const brute = optimizeDriveDiscs(catalog, optStore, { ...optInput, settings: { ...optInput.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
    assert.equal(exact.metrics.strictExact, true, `Orphie C${cinemaLevel} strictExact`)
    assert.deepEqual(
        exact.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        brute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        `Orphie C${cinemaLevel} Top-10 exact vs brute`,
    )
    exact.results.forEach((entry, idx) => approx(entry.score, brute.results[idx].score, `Orphie C${cinemaLevel} rank ${idx + 1} score`))

    // Direct scoreObjectiveScalar / scoreCombinedScalar parity on top build
    const best = exact.results[0]
    const bestInput = {
        ...optInput,
        driveDiscs: best.driveDiscs,
        combatBuffs: { activeBuffIds: [...activeBuffIds, "driveDisc4pc:shadow_harmony.self"] },
    }
    const full = calculateInCombatPanel(catalog, bestInput)
    const prepared = createInCombatPanelCalculator(catalog, bestInput)
    const statTotals = new Map()
    const setCounts = new Map()
    for (const d of best.driveDiscs) {
        statTotals.set(d.mainStat.stat, (statTotals.get(d.mainStat.stat) ?? 0) + Number(d.mainStat.value))
        for (const s of d.subStats) statTotals.set(s.stat, (statTotals.get(s.stat) ?? 0) + Number(s.value))
        setCounts.set(d.setId, (setCounts.get(d.setId) ?? 0) + 1)
    }
    const statIds = [...statTotals.keys()]
    const statValues = Float64Array.from(statIds, k => statTotals.get(k))
    const setIds = [...setCounts.keys()]
    const setIndexById = new Map(setIds.map((id, i) => [id, i]))
    const setCountValues = Int16Array.from(setIds, id => setCounts.get(id))
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    const fixed = dense.compileForSetCounts(setCountValues)
    approx(full.damage.totalFinalDamage, best.score, `Orphie C${cinemaLevel} full vs opt`)
    approx(dense.scoreDense(statValues, setCountValues).finalDamage, best.score, `Orphie C${cinemaLevel} dense vs opt`)
    approx(fixed.scoreObjectiveScalar(statValues).finalDamage, best.score, `Orphie C${cinemaLevel} scoreObjectiveScalar vs opt`)
    approx(fixed.scoreCombinedScalar(statValues).finalDamage, best.score, `Orphie C${cinemaLevel} scoreCombinedScalar vs opt`)
}

console.log("orphie damage tests passed")
