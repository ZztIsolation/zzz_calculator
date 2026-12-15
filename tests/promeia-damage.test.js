import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext, calculateInCombatPanel, createInCombatPanelCalculator } from "../backend/calculator.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { anomalyReleaseProfiles } from "../core/anomalyRelease.js"
import { defaultRuntimeForBuff, normalizeRuntimeForBuff } from "../core/shared-combat.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { promeiaOptimizerInput, promeiaOptimizerStore } from "./fixtures/promeia-optimizer.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("promeia")
const skills = catalog.agentSkillsMap.get("promeia")
const sigWEngine = catalog.wEnginesMap.get("zzz_wiki_1964")
const teammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "promeia")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/promeia-source-values.json", import.meta.url), "utf8"))
const approx = (a, b, label = "value") => assert.ok(
    Math.abs(a - b) < 1e-8 * Math.max(1, Math.abs(b)),
    `${label}: ${a} != ${b}`,
)

// 1. Catalog presence, links, Strategy A omission, and validation
assert.ok(agent && skills && sigWEngine && teammateGroup, "Promeia catalog entries must exist")
assert.equal(agent.hidden, false)
assert.equal(sigWEngine.relatedAgentId, "promeia")
assert.equal(agent.defaultCalculationConfig, undefined, "Strategy A intentionally omits defaultCalculationConfig")
assert.equal(agent.skillGroups, undefined, "Strategy A intentionally omits skillGroups")
for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["wEngines", sigWEngine]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
}
assert.deepEqual(
    teammateGroup.buffs.map(buff => buff.id),
    ["promeia.core.release_damage", "promeia.additional.drink_ice", "promeia.cinema_1.presumption_of_guilt"],
)
for (const buff of teammateGroup.buffs) {
    assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: teammateGroup, buff }, {
        ...catalog,
        teammates: catalog.teammateCombatBuffGroups,
        currentBuffId: buff.id,
    }), { ok: true, errors: [] }, `teammate buff ${buff.id}`)
}

// 2. Official HoYoWiki 1926 (rev 1794576043) 14 moves x 16 levels exact verification
for (const category of skills.categories) {
    for (const move of category.moves) {
        const source = fixture.officialSkillTabs.flatMap(tab => tab.children).find(child => child.title === move.name.zhCN)
        assert.ok(source, `Official source missing move ${move.name.zhCN}`)
        for (let i = 0; i < 16; i++) {
            const text = source.growth[i].children
                .flatMap(sec => sec.row.flat())
                .join("\n")
                .replace(/<\/p>/gi, "\n")
                .replace(/<[^>]*>/g, "")
            for (const row of move.rows) {
                const label = row.label.zhCN.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
                const match = text.match(new RegExp(`(?:^|\\n)\\s*${label}[：:]\\s*([\\d.]+)`))
                assert.ok(match, `${move.id}/${row.label.zhCN}/Lv${i + 1}`)
                assert.equal(row.values[i], Number(match[1]), `${move.id}/${row.label.zhCN}/Lv${i + 1}`)
            }
        }
    }
}

// Helpers for independent damage calculation
const base = promeiaOptimizerInput()
const releaseEvent = base.damage.events[0]
function input(overrides = {}) {
    return {
        ...structuredClone(base),
        ...overrides,
        damage: { ...structuredClone(base.damage), ...(overrides.damage ?? {}) },
        combatBuffs: { ...structuredClone(base.combatBuffs), ...(overrides.combatBuffs ?? {}) },
    }
}
function calc(overrides = {}) {
    return calculateInCombatPanel(catalog, input(overrides))
}
const bareBuffs = ["agent:promeia.corePassive", "agent:promeia.additionalAbility"]
function atMastery(targetMastery, core = "F", extra = {}) {
    const coreAm = core === "none" ? 112 : 112 + 12 * Math.ceil(("ABCDEF".indexOf(core) + 1) / 2)
    // Use an anomaly W-Engine without mastery% (zzz_wiki_154, atkBase 624, atkPct 25%) so flat AM sets exact mastery.
    return calc({
        coreSkillLevel: core,
        wEngineId: "zzz_wiki_154",
        combatBuffs: { activeBuffIds: bareBuffs, ...(extra.combatBuffs ?? {}) },
        driveDiscs: [{ setId: "none", mainStat: { stat: "anomalyMasteryFlat", value: targetMastery - coreAm } }],
        ...extra,
    })
}

// 3. Core Skill A-F node scaling and Core Passive Release fixed multiplier (330..635%)
const expectedCoreMult = [3.3, 3.85, 4.35, 4.85, 5.35, 5.85, 6.35]
for (const [i, level] of ["none", "A", "B", "C", "D", "E", "F"].entries()) {
    const r = calc({
        coreSkillLevel: level,
        wEngineId: "zzz_wiki_154",
        combatBuffs: { activeBuffIds: bareBuffs },
        driveDiscs: [],
    })
    approx(r.outOfCombat.baseBreakdown.agent.atk + r.outOfCombat.baseBreakdown.coreSkill.atk, 797 + 25 * Math.floor(i / 2), `Core ${level} ATK base`)
    approx(r.outOfCombat.panel.anomalyMastery, 112 + 12 * Math.ceil(i / 2), `Core ${level} AM base`)
    approx(r.damage.multipliers.anomaly, expectedCoreMult[i], `Core ${level} release mult`)
}

// 4. Initial Anomaly Mastery floor(x) rounding & combat-only exclusion
for (const mastery of [148, 150, 150.4, 150.9, 151, 151.9, 200.8, 248.64]) {
    const r = atMastery(mastery)
    const steps = Math.max(Math.floor(mastery) - 150, 0)
    approx(r.inCombat.panel.anomalyProficiency - r.outOfCombat.panel.anomalyProficiency, steps * 1.5, `AP conv @ ${mastery}`)
    approx(r.damage.multipliers.anomalyDamage, 1 + steps * 0.0035, `Release dmg bonus @ ${mastery}`)
}
const combatAmOnly = atMastery(200.8, "F", {
    combatBuffs: { activeBuffIds: bareBuffs, manualStats: [{ stat: "anomalyMasteryFlat", value: 100 }] },
})
approx(combatAmOnly.inCombat.panel.anomalyProficiency - combatAmOnly.outOfCombat.panel.anomalyProficiency, 50 * 1.5, "combat AM excluded from AP conv")
approx(combatAmOnly.damage.multipliers.anomalyDamage, 1 + 50 * 0.0035, "combat AM excluded from Release dmg conv")

// 5. Independent damage oracle (including signature W-Engine zzz_wiki_1964 + 4pc zzz_wiki_1906 + 2pc phaethons_melody)
{
    const discs = [
        { setId: "zzz_wiki_1906", mainStat: { stat: "hpFlat", value: 2200 }, subStats: [] },
        { setId: "zzz_wiki_1906", mainStat: { stat: "atkFlat", value: 316 }, subStats: [] },
        { setId: "zzz_wiki_1906", mainStat: { stat: "defFlat", value: 184 }, subStats: [] },
        { setId: "zzz_wiki_1906", mainStat: { stat: "anomalyProficiency", value: 92 }, subStats: [] },
        { setId: "phaethons_melody", mainStat: { stat: "iceDmg", value: 30 }, subStats: [] },
        { setId: "phaethons_melody", mainStat: { stat: "anomalyMastery", value: 30 }, subStats: [] },
    ]
    const res = calc({ driveDiscs: discs, includeWhiteBox: true })
    // Out-of-combat: baseATK = 797 + 75 + 713 = 1585; atk = 1585 + 316 = 1901
    // AM = 148 * (1 + 0.30 [W-Engine] + 0.30 [slot6] + 0.08 [2pc]) = 248.64 => floor = 248 => steps = 98
    // AP = 114 + 92 (slot4) + 48 (4pc) + 98 * 1.5 (core) = 401
    // Ice DMG = 0.10 (2pc) + 0.30 (slot5) + 0.40 (W-Engine 2x20%) = 0.80 => dmg mult = 1.80
    // Release anomaly dmg = 1 + 0.16 (4pc) + 0.35 (W-Engine 2-stack) + 98 * 0.0035 (core = 0.343) = 1.853
    // Defense = 794 / (794 + 952.8 * (1 - 0.40)) = 794 / 1365.68
    // Stun = 1.5, Level = 2, Fixed Release Mult = 6.35
    approx(res.outOfCombat.panel.atk, 1901, "sig outOfCombat ATK")
    approx(res.outOfCombat.panel.anomalyMastery, 148 * 1.68, "sig outOfCombat AM")
    approx(res.inCombat.panel.anomalyProficiency, 401, "sig inCombat AP")
    const expectedDamage = 1901 * 6.35 * 1.80 * (794 / (794 + 952.8 * 0.60)) * 1.5 * (401 / 100) * 2 * 1.853
    approx(res.damage.finalDamage, expectedDamage, "independent full Promeia Release oracle")
    assert.ok(Array.isArray(res.damage.whiteBoxRows) && res.damage.whiteBoxRows.length > 0, "whitebox rows populated")
}

// 6. All 4 Release Profiles, 6 elements, and Cinema 2 additive (+120%) isolation
assert.equal(anomalyReleaseProfiles(agent, 0).length, 3)
assert.equal(anomalyReleaseProfiles(agent, 5).length, 3)
assert.equal(anomalyReleaseProfiles(agent, 6).length, 4)
for (const elementEffect of ["shatter", "burn", "shock", "corruption", "assault", "wind_corrosion"]) {
    const r0 = calc({
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_154",
        combatBuffs: { activeBuffIds: bareBuffs },
        damage: { events: [{ ...releaseEvent, anomalyEffect: elementEffect }] },
    })
    approx(r0.damage.multipliers.anomaly, 6.35, `C0 6-element fixed mult (${elementEffect})`)
    const r2 = calc({
        cinemaLevel: 2,
        wEngineId: "zzz_wiki_154",
        combatBuffs: { activeBuffIds: [...bareBuffs, "agent:promeia.cinema.1", "agent:promeia.cinema.2"] },
        damage: { events: [{ ...releaseEvent, anomalyEffect: elementEffect }] },
    })
    approx(r2.damage.multipliers.anomaly, 7.55, `C2 additive +120% mult (${elementEffect})`)
}
for (const [profileId, expectedMult] of [["promeia_chain_release", 1.0], ["promeia_ultimate_release", 2.5]]) {
    const r0 = calc({
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_154",
        combatBuffs: { activeBuffIds: bareBuffs },
        damage: { events: [{ ...releaseEvent, triggerActorRef: { agentId: "promeia", profileId } }] },
    })
    const r2 = calc({
        cinemaLevel: 2,
        wEngineId: "zzz_wiki_154",
        combatBuffs: { activeBuffIds: [...bareBuffs, "agent:promeia.cinema.2"] },
        damage: { events: [{ ...releaseEvent, triggerActorRef: { agentId: "promeia", profileId } }] },
    })
    approx(r0.damage.multipliers.anomaly, expectedMult, `C0 ${profileId}`)
    approx(r2.damage.multipliers.anomaly, expectedMult, `C2 ${profileId} unaffected by +120%`)
}
const c6ExtraEvent = { ...releaseEvent, triggerActorRef: { agentId: "promeia", profileId: "promeia_c6_extra_release" } }
assert.throws(() => calc({ cinemaLevel: 5, damage: { events: [c6ExtraEvent] } }), "C6 extra release blocked below C6")
const rC6Extra = calc({
    cinemaLevel: 6,
    wEngineId: "zzz_wiki_154",
    combatBuffs: { activeBuffIds: [...bareBuffs, "agent:promeia.cinema.1", "agent:promeia.cinema.2", "agent:promeia.cinema.6"] },
    damage: { events: [c6ExtraEvent] },
})
approx(rC6Extra.damage.multipliers.anomaly, 2.0, "C6 extra release fixed 200% unaffected by C2 +120%")

// 7. Target & counterexample isolation (Additional Ability + C1 + C2 + C6)
const attrShatter = { id: "attr", kind: "anomaly", settlementType: "attribute", anomalyEffect: "shatter", stunned: true, count: 1 }
const disorderFrozen = { id: "dis-ice", kind: "anomaly", settlementType: "disorder", anomalyEffect: "frozen", elapsedSeconds: 0, stunned: true, count: 1 }
const disorderFrost = { id: "dis-frost", kind: "anomaly", settlementType: "disorder", anomalyEffect: "frost_frozen", elapsedSeconds: 0, stunned: true, count: 1 }
const disorderBurn = { id: "dis-burn", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", elapsedSeconds: 0, stunned: true, count: 1 }
const turbShatter = { id: "turb-ice", kind: "anomaly", settlementType: "turbulence", anomalyEffect: "shatter", elapsedSeconds: 0, stunned: true, count: 1 }
const directSkill = {
    id: "direct",
    kind: "direct",
    count: 1,
    stunned: true,
    critMode: "expected",
    skillRef: { agentSkillId: "promeia", categoryId: "chain", moveId: "ultimate_glaciating_impalement", rowId: "damage" },
}
const c6AllBuffs = [...bareBuffs, "agent:promeia.cinema.1", "agent:promeia.cinema.2", "agent:promeia.cinema.6"]
const runC6 = ev => atMastery(200, "F", { cinemaLevel: 6, combatBuffs: { activeBuffIds: c6AllBuffs }, damage: { events: [ev] } })

// Additional ability Frostbite +3s: frozen disorder (10->13s: 4.5 + 13*0.075 = 5.475) and shatter turbulence (10->13s: 13 + 13*0.075 = 13.975)
approx(runC6(disorderFrozen).damage.multipliers.anomaly, 4.5 + 13 * 0.075, "frozen disorder +3s")
approx(runC6(turbShatter).damage.multipliers.anomaly, 13 + 13 * 0.075, "shatter turbulence +3s")
approx(runC6(disorderFrost).damage.multipliers.anomaly, 6 + 20 * 0.75, "Miyabi frost_frozen not extended")
approx(runC6(disorderBurn).damage.multipliers.anomaly, 4.5 + 20 * 0.5, "burn disorder not extended")

// Presumption of Guilt (40% + C1 20% = 60% defIgnore) & core mastery release dmg bonus (+17.5% @ 200 AM): Release ONLY
approx(runC6(releaseEvent).damage.targetBreakdown.enemyDefReduction, 0.60, "Release gets 40%+20% def ignore")
approx(runC6(releaseEvent).damage.multipliers.anomalyDamage, 1 + 50 * 0.0035, "Release gets mastery release dmg")
approx(runC6(attrShatter).damage.targetBreakdown.enemyDefReduction, 0, "Attribute shatter excluded from Release def ignore")
approx(runC6(attrShatter).damage.multipliers.anomalyDamage, 1, "Attribute shatter excluded from Release dmg bonus")
approx(runC6(disorderFrozen).damage.targetBreakdown.enemyDefReduction, 0, "Disorder excluded from Release def ignore")
approx(runC6(directSkill).damage.targetBreakdown.enemyDefReduction, 0, "Direct excluded from Release def ignore")

// C2 +40 AP applies to panel (200 AM -> outOfCombat AP [114 base + 75 zzz_wiki_154] + 50*1.5 core + 40 C2)
const rC6Release = runC6(releaseEvent)
approx(rC6Release.outOfCombat.panel.anomalyProficiency, 114 + 75, "outOfCombat AP with zzz_wiki_154")
approx(rC6Release.inCombat.panel.anomalyProficiency - rC6Release.outOfCombat.panel.anomalyProficiency, 50 * 1.5 + 40, "C2 +40 AP + core mastery AP")

// C6 15% allResIgnore: hits attribute, disorder, turbulence, self-release (ONCE, not 30%!), external-release (ONCE), NOT direct
approx(runC6(attrShatter).damage.targetBreakdown.resIgnore, 0.15, "C6 resIgnore on attribute")
approx(runC6(disorderFrozen).damage.targetBreakdown.resIgnore, 0.15, "C6 resIgnore on disorder")
approx(runC6(turbShatter).damage.targetBreakdown.resIgnore, 0.15, "C6 resIgnore on turbulence")
approx(runC6(releaseEvent).damage.targetBreakdown.resIgnore, 0.15, "C6 resIgnore on self-release once")
approx(runC6(directSkill).damage.targetBreakdown.resIgnore, 0, "C6 resIgnore excluded from direct")

// External-source Release (e.g. Vivian/Burnice fire source triggered by Promeia)
{
    const extEvent = {
        ...releaseEvent,
        anomalyEffect: "burn",
        anomalySource: {
            actorRef: { agentId: "burnice_white" },
            snapshot: {
                agentId: "burnice_white",
                agentLevel: 60,
                panel: { atk: 3000, anomalyProficiency: 400, fireDmg: 0.5, dmgBonus: 0, penRatio: 0, penFlat: 0 },
                outOfCombatPanel: { atk: 2800, anomalyProficiency: 380, anomalyMastery: 180 },
                bonusTotals: { damageModifiers: [] },
            },
        },
    }
    const extRes = runC6(extEvent)
    approx(extRes.damage.targetBreakdown.enemyDefReduction, 0.60, "External release gets Promeia 60% def ignore")
    approx(extRes.damage.targetBreakdown.resIgnore, 0.15, "External release gets Promeia C6 15% res ignore")
    approx(extRes.damage.multipliers.anomalyDamage, 1 + 50 * 0.0035, "External release gets Promeia mastery release dmg")
    const expectedExt = 3000 * 7.55 * 1.5 * (794 / (794 + 952.8 * 0.40)) * 1.15 * 1.5 * 4.0 * 2 * (1 + 50 * 0.0035)
    approx(extRes.damage.finalDamage, expectedExt, "External-source Release independent oracle")
}

// 8. Teammate Buffs independent verification (on Vivian Release + Ellen/Miyabi Ice Disorder)
{
    const coreBuff = catalog.combatBuffsMap.get("promeia.core.release_damage")
    assert.equal(defaultRuntimeForBuff(coreBuff).effects.promeia_core_team_release_dmg.sourceValue, 248)
    const vivianRelease = [{
        id: "viv-rel",
        kind: "anomaly",
        settlementType: "release",
        anomalyEffect: "corruption",
        count: 1,
        stunned: true,
        triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
        anomalySource: { actorRef: { agentId: "vivian" } },
    }]
    const tmRun = (agentId, events, activeBuffIds, runtimeInputs = {}) => calculateInCombatPanel(catalog, {
        agentId,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: catalog.wEngines.find(w => w.specialty === catalog.agentsMap.get(agentId).specialty).id,
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs },
        damage: { mode: "custom", agentLevel: 60, events, selectedEventId: events[0].id, target: { defense: 953, levelCoefficient: 794, stunMultiplierPercent: 150 } },
    })
    const vivBase = tmRun("vivian", vivianRelease, [])
    const tmRuntime = m => ({
        "promeia.core.release_damage": normalizeRuntimeForBuff(coreBuff, {
            effects: { promeia_core_team_release_dmg: { sourceValue: m, coverage: 1 } },
        }),
    })
    for (const mastery of [0, 150, 150.9, 151, 248, 248.9, 300]) {
        const res = tmRun("vivian", vivianRelease, ["promeia.core.release_damage"], tmRuntime(mastery))
        const expectedBonus = Math.max(Math.floor(mastery) - 150, 0) * 0.0035
        approx(res.damage.multipliers.anomalyDamage, 1 + expectedBonus, `Teammate core release dmg @ ${mastery}`)
    }
    const vivDefault = tmRun("vivian", vivianRelease, ["promeia.core.release_damage"])
    approx(vivDefault.damage.multipliers.anomalyDamage, 1 + 98 * 0.0035, "Teammate core default 248 AM")
    const vivAdd = tmRun("vivian", vivianRelease, ["promeia.additional.drink_ice"])
    approx(vivAdd.damage.targetBreakdown.enemyDefReduction, 0.40, "Teammate additional 40% Release def ignore")
    const vivAddC1 = tmRun("vivian", vivianRelease, ["promeia.additional.drink_ice", "promeia.cinema_1.presumption_of_guilt"])
    approx(vivAddC1.damage.targetBreakdown.enemyDefReduction, 0.60, "Teammate additional + C1 60% Release def ignore")
    // Counterexample: Vivian ordinary corruption attribute anomaly must NOT receive Promeia's Release-only buffs
    const vivAttr = [{ id: "viv-attr", kind: "anomaly", settlementType: "attribute", anomalyEffect: "corruption", count: 1, stunned: true }]
    const vivAttrBuffed = tmRun("vivian", vivAttr, ["promeia.core.release_damage", "promeia.additional.drink_ice", "promeia.cinema_1.presumption_of_guilt"])
    approx(vivAttrBuffed.damage.multipliers.anomalyDamage, 1, "Teammate Release dmg excluded from attribute")
    approx(vivAttrBuffed.damage.targetBreakdown.enemyDefReduction, 0, "Teammate Release def ignore excluded from attribute")
    // Teammate Frostbite +3s on Ice disorder & turbulence
    const ellenFrozen = tmRun("ellen_joe", [disorderFrozen], ["promeia.additional.drink_ice"])
    approx(ellenFrozen.damage.multipliers.anomaly, 4.5 + 13 * 0.075, "Teammate frozen disorder +3s")
    const ellenTurb = tmRun("ellen_joe", [turbShatter], ["promeia.additional.drink_ice"])
    approx(ellenTurb.damage.multipliers.anomaly, 13 + 13 * 0.075, "Teammate shatter turbulence +3s")
}

// 9. Maintenance sanitizer roundtrip preserves outOfCombatStat anomaly formula and release profiles
{
    const cleaned = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
    assert.deepEqual(cleaned.anomalyReleaseProfiles, agent.anomalyReleaseProfiles)
    assert.deepEqual(cleaned.combatBuffs.corePassive.effects, agent.combatBuffs.corePassive.effects)
    assert.deepEqual(validateMaintenanceItem("agents", cleaned, catalog), { ok: true, errors: [] })
}

// 10. All scoring paths parity (prepared, legacy, compiled, indexed, dense, fixed, objectiveScalar, combinedScalar)
const statIds = ["atkPct", "anomalyProficiency", "anomalyMastery", "iceDmg", "penRatio"]
for (const events of [[releaseEvent], [attrShatter], [disorderFrozen], [directSkill], [releaseEvent, attrShatter, disorderFrozen, directSkill]]) {
    for (const masteryPct of [0, 2, 8, 30, 38]) {
        const payload = input({ damage: { events } })
        const p = createInCombatPanelCalculator(catalog, payload)
        const values = [30, 92, masteryPct, 30, 12]
        const summary = new Map(statIds.map((s, i) => [s, values[i]]))
        const sets = new Map()
        const discs = statIds.map((stat, i) => ({ setId: "none", mainStat: { stat, value: values[i] } }))
        const truth = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs }).damage.totalFinalDamage
        approx(p.calculate(discs).damage.totalFinalDamage, truth, "prepared")
        approx(p.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, "legacy")
        approx(p.scoreOnlyFromSummary(summary, sets).finalDamage, truth, "compiled")
        approx(p.scoreOnlyFromIndexedSummary(values, statIds, [], [], sets).finalDamage, truth, "indexed")
        const dense = p.compileDensePanelScoreTarget({ statIds, setIds: [], setIndexById: sets })
        assert.ok(dense, "dense target available")
        approx(dense.scoreDense(values, []).finalDamage, truth, "dense")
        const fixed = dense.compileForSetCounts([])
        approx(fixed.scoreScalar(values).finalDamage, truth, "fixed")
        const hasRelease = events.some(e => (e.settlementType ?? "") === "release")
        assert.equal(fixed.releaseIntervalBound, hasRelease, "releaseIntervalBound flag")
        if (hasRelease) {
            assert.equal(fixed.scoreKernel, "compiled-objective-fixed-sets", "release objective kernel")
            approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, "objectiveScalar")
            approx(fixed.scoreCombinedScalar(values).finalDamage, truth, "combinedScalar")
        }
        assert.ok(p.optimizerStatMetadata().relevantStatIds.includes("anomalyMastery"), "anomalyMastery relevant")
    }
}

// 11. Independent exhaustive Top-10 oracle + Node Worker + 10,935 dual-set interval-bound pruning
{
    const store = promeiaOptimizerStore()
    const request = promeiaOptimizerInput()
    const buckets = Array.from({ length: 6 }, (_, i) => store.driveDiscs.filter(d => d.partition === i + 1))
    const oracle = []
    function enumerate(discs) {
        if (discs.length === 6) {
            oracle.push({
                ids: discs.map(d => d.id),
                score: calculateInCombatPanel(catalog, { ...request, driveDiscs: discs }).damage.totalFinalDamage,
            })
            return
        }
        for (const d of buckets[discs.length]) enumerate([...discs, d])
    }
    enumerate([])
    oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    const checkTop10 = result => {
        assert.equal(result.results.length, 10)
        result.results.forEach((r, i) => {
            assert.deepEqual(Object.values(r.driveDiscIdsBySlot), oracle[i].ids)
            approx(r.score, oracle[i].score, `Top 10 #${i + 1}`)
        })
    }
    checkTop10(optimizeDriveDiscs(catalog, store, request))
    checkTop10(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, request))
    checkTop10(await optimizeDriveDiscsAsync(catalog, store, {
        ...request,
        settings: { ...request.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    }))
}
{
    const topSig = res => res.results.map(r => ({ ids: Object.values(r.driveDiscIdsBySlot), score: Number(r.score.toFixed(6)) }))
    const pruneStore = promeiaOptimizerStore({ variants: 3, dualSets: true })
    const pruneReq = promeiaOptimizerInput()
    const legacy = optimizeDriveDiscs(catalog, pruneStore, {
        ...pruneReq,
        settings: { ...pruneReq.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    const superBound = optimizeDriveDiscs(catalog, pruneStore, pruneReq)
    assert.equal(superBound.metrics.estimatedCombinationCount, 10935)
    assert.deepEqual(topSig(superBound), topSig(legacy), "10935 Top 10 exact parity")
    assert.equal(superBound.metrics.strictExact, true)
    assert.equal(superBound.metrics.releaseIntervalBoundEnabled, true)
    assert.equal(superBound.metrics.releaseBoundFallbackReason, null)
    assert.ok(superBound.metrics.superBoundChecks > 0, "superBoundChecks > 0")
    assert.ok(superBound.metrics.prunedBySuperBound > 0, "prunedBySuperBound > 0")
    assert.equal(
        superBound.metrics.scoredCombinationCount + superBound.metrics.prunedBySuperBound,
        superBound.metrics.estimatedCombinationCount,
    )
    // Minimum-panel constraint parity
    const minStore = promeiaOptimizerStore({ variants: 2, dualSets: true })
    const minReq = { ...pruneReq, settings: { ...pruneReq.settings, minimums: { anomalyMastery: 190 } } }
    const minLegacy = optimizeDriveDiscs(catalog, minStore, {
        ...minReq,
        settings: { ...minReq.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    const minSuper = optimizeDriveDiscs(catalog, minStore, minReq)
    assert.ok(minSuper.results.length > 0)
    assert.deepEqual(topSig(minSuper), topSig(minLegacy), "minimums Top 10 exact parity")
}

console.log("Promeia: official 14-move rows, floor(AM) formulas, 4 release profiles, C1/C2/C6 isolation, teammate buffs, all scoring paths, and exhaustive/Node Worker Top 10 passed")
