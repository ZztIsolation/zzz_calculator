import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { calculateInCombatPanel, createInCombatPanelCalculator, loadCalculatorContext } from "../backend/calculator.js"
import { expandCalculationEvents } from "../core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { optimizeDriveDiscs } from "../core/driveDiscOptimizer-core.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"

const catalog = await loadCalculatorContext(fileURLToPath(new URL("../", import.meta.url)))
const agentId = "sunbringer"
const moves = {
    spear: ["basic", "1601004", "damage"],
    maim: ["basic", "1601001", "maim"],
    ordinary: ["basic", "1601001", "damage_1"],
    red: ["special", "1601012", "damage"],
    wish: ["chain", "1601021", "damage"],
}

function close(actual, expected, label) {
    assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
        `${label}: expected ${expected}, got ${actual}`)
}

function hit(name, options = {}) {
    const [categoryId, move, rowId] = moves[name]
    return {
        id: name, kind: "sharp", critMode: "nonCrit", count: 1, stunned: false,
        skillRef: { agentSkillId: agentId, categoryId, moveId: "move_" + move, rowId },
        ...options,
    }
}

function input(cinemaLevel, events) {
    return {
        agentId, wEngineId: "demara_battery_mark_ii", cinemaLevel, coreSkillLevel: "F", driveDiscs: [],
        skillLevelsByCategory: { basic: 12, special: 12, chain: 12 },
        combatBuffs: { activeBuffIds: [1, 2, 4, 6]
            .filter(level => level <= cinemaLevel).map(level => `agent:${agentId}.cinema.${level}`) },
        damage: {
            mode: "custom", agentLevel: 60, selectedEventId: events[0].id, events,
            target: { defense: 0, levelCoefficient: 794, resistance: 0, stunMultiplierPercent: 150 },
        },
    }
}

const assists = ["1601025", "1601026", "1601028"].map(id =>
    hit("ordinary", { id, skillRef: { agentSkillId: agentId, categoryId: "assist", moveId: "move_" + id, rowId: "damage" } }))
const fighter = input(0, assists)
fighter.damage.target.defense = 953
fighter.combatBuffs.activeBuffIds = ["agent:sunbringer.corePassive"]
for (const [coreSkillLevel, critRate, ignore] of [["none", .22, .11], ["F", .40, .20]]) {
    const build = calculateInCombatPanel(catalog, { ...fighter, coreSkillLevel })
    const baseRate = .05 + (coreSkillLevel === "F" ? .288 : 0) + .50 * .35
    close(build.outOfCombat.panel.critRate, baseRate, "initial CRIT conversion " + coreSkillLevel)
    close(build.inCombat.panel.critRate, baseRate + critRate, "polar state CRIT " + coreSkillLevel)
    close(build.inCombat.panel.lacerationDmg, 1.50, "unaccompanied laceration damage")
    const hits = build.damage.events.filter(event => event.kind === "sharp")
    assert.deepEqual(hits.map(event => event.multipliers.damage), [1.2, 1.2, 1],
        "only the two named assist follow-ups receive +20%")
    close(hits[0].multipliers.defense, 794 / (794 + 953 * (1 - ignore)), "polar defense ignore " + coreSkillLevel)
}

// Fire and variant requirements both apply to Sunbringer, but not unrelated attributes.
for (const [attribute, expected] of [["fire", 1.25], ["liaoyuan", 1.25], ["ice", 1]]) {
    const field = {
        id: "test.field." + attribute, sourceType: "field", scope: "inCombat",
        effects: [{
            id: "test-damage", type: "fixed", target: { kind: "default" },
            requirement: { attribute }, stat: "fireDmg", mode: "flat", value: 25,
        }],
    }
    const request = input(0, [hit("spear")])
    request.combatBuffs.activeBuffIds = [field.id]
    const result = calculateInCombatPanel({ ...catalog, combatBuffs: [...catalog.combatBuffs, field] }, request)
    close(result.damage.events[0].multipliers.damage, expected, attribute + " requirement")
}

// Build an independent oracle from the level-12 Nanoka multipliers.
// No skippable live-state buffs, enemy defense or teammate multipliers enter these examples.
function directValues(cinema, defense = 441) {
    const unit = defense * (cinema >= 1 ? 1.15 : 1) * (cinema >= 4 ? 1.1 : 1)
    return {
        spear: unit * 19.618, maim: unit * 1.619, ordinary: unit * 1.667,
        red: unit * 16.83, wish: unit * 23.076,
    }
}

function verify(cinema, events, expected, label) {
    const request = input(cinema, events)
    const result = calculateInCombatPanel(catalog, request).damage
    const [direct, settled, pending] = expected(directValues(cinema))
    assert.ok(result.ember, `${label}: missing ember breakdown`)
    close(result.ember.directDamage, direct, label + " direct")
    close(result.ember.settledDamage, settled, label + " settled")
    close(result.ember.pendingDamage, pending, label + " pending")
    close(result.totalFinalDamage, direct + settled, label + " total")
    const settlements = result.events.filter(event => event.kind === "emberSettlement")
    close(settlements.reduce((sum, event) => sum + event.finalDamage, 0), settled, label + " settlement rows")
    if (!settled) assert.equal(settlements.length, 0, label + " no premature settlement")

    // Compare each scoring entry point to the external oracle with two real stat candidates.
    const calculator = createInCombatPanelCalculator(catalog, request)
    const statIds = ["defFlat"]
    const setCounts = new Int16Array(0)
    const dense = calculator.compileDensePanelScoreTarget({ statIds, setIds: [] })
    const fixed = dense.compileForSetCounts(setCounts)
    for (const extra of [0, 83]) {
        const values = Float64Array.of(extra), totals = new Map([["defFlat", extra]])
        const [base, release] = expected(directValues(cinema, 441 + extra))
        const wanted = base + release
        const scores = {
            prepared: calculator.scoreOnlyFromSummaryLegacy(totals, new Map()),
            compiled: calculator.scoreOnlyFromSummary(totals, new Map()),
            indexed: calculator.scoreOnlyFromIndexedSummary(values, statIds, setCounts, [], new Map()),
            dense: dense.scoreDense(values, setCounts),
            fixed: fixed.scoreScalar(values),
            objective: fixed.scoreObjectiveScalar(values),
            combined: fixed.scoreCombinedScalar(values, null, null, null),
        }
        for (const [path, summary] of Object.entries(scores))
            close(summary.finalDamage, wanted, `${label} ${path} DEF+${extra}`)
    }
}

verify(0, [hit("spear"), hit("maim", { count: 3 }), hit("ordinary")], d =>
    [d.spear + 3 * d.maim + d.ordinary, 0, .60 * d.spear + .40 * 3 * d.maim],
"an unfinished sequence retains its ember")

for (const cinema of [0, 2]) {
    const featured = cinema === 2 ? .81 : .60
    const maim = cinema === 2 ? .54 : .40
    const ordinary = cinema === 2 ? .405 : 0
    verify(cinema, [hit("spear", { stunned: true }), hit("maim", { count: 3 }), hit("red"), hit("ordinary")], d =>
        [1.5 * d.spear + 3 * d.maim + d.red + d.ordinary,
            featured * (1.5 * d.spear + d.red) + maim * 3 * d.maim, ordinary * d.ordinary],
    "red settles the actual prior hit values at M" + cinema)
}

verify(4, [hit("red"), hit("spear"), hit("wish"), hit("red", { id: "red-again" })], d =>
    [2 * d.red + d.spear + d.wish, .81 * (2 * d.red + d.spear) + 1.6875 * d.wish, 0],
"the one-time M4 bonus is armed by the first spear and consumed by the next qualifying finisher")

verify(4, [hit("spear"), hit("wish", { count: 2 })], d =>
    [d.spear + 2 * d.wish, .81 * d.spear + (1.6875 + .81) * d.wish, 0],
"two casts in one row consume the M4 bonus once")

verify(6, [hit("spear"), hit("ordinary"), hit("maim", { count: 3 }), hit("wish"), hit("red")], d =>
    [d.spear + d.ordinary + 3 * d.maim + d.wish + d.red,
        .81 * (d.spear + d.red) + .405 * d.ordinary + .54 * 3 * d.maim + 1.6875 * d.wish * 1.80, 0],
"M6 echoes only the local deposit from this wish")

// Both M6 finishers echo only their own deposit. M4 belongs to the first one.
const twoWishes = [hit("spear"), hit("wish"), hit("maim", { count: 3 }), hit("spear", { id: "second-spear" }), hit("wish", { id: "second-wish" })]
verify(6, twoWishes, d => [2 * d.spear + 2 * d.wish + 3 * d.maim,
    .81 * 2 * d.spear + .54 * 3 * d.maim + (1.6875 + .81) * 1.80 * d.wish, 0], "both M6 finishers echo")
const twoWishResult = calculateInCombatPanel(catalog, input(6, twoWishes)).damage
const echoRows = twoWishResult.events.filter(event => event.kind === "emberSettlement")
assert.deepEqual(echoRows.map(event => event.id), ["wish::ember", "wish::echo", "second-wish::ember", "second-wish::echo"])
const wishDamage = directValues(6).wish
close(echoRows[1].finalDamage, .80 * 1.6875 * wishDamage, "first echo includes M4")
close(echoRows[3].finalDamage, .80 * .81 * wishDamage, "second echo uses the second wish deposit")

// Unchecking M2/M4/M6 cinema buffs in activeBuffIds disables their ember settlement rules across normal and optimizer paths.
{
    const baseReq = input(6, [hit("spear"), hit("ordinary"), hit("wish")])
    const dAll = directValues(6)
    const noM4Req = {
        ...baseReq,
        combatBuffs: { activeBuffIds: ["agent:sunbringer.cinema.1", "agent:sunbringer.cinema.2", "agent:sunbringer.cinema.6"] },
    }
    const noM4Res = calculateInCombatPanel(catalog, noM4Req).damage
    const dNoM4 = directValues(2) // M1 +15% resIgnore only (M4 +10% dmg off; target defense=0 so M6 defIgnore=0 effect)
    close(noM4Res.ember.settledDamage, .81 * dNoM4.spear + .405 * dNoM4.ordinary + .81 * 1.80 * dNoM4.wish, "unchecking M4 removes +65% ember boost")
    const noM4Calc = createInCombatPanelCalculator(catalog, noM4Req)
    close(noM4Calc.scoreOnlyFromSummary(new Map(), new Map()).finalDamage, noM4Res.totalFinalDamage, "unchecking M4 matches compiled score")

    const noM6Req = {
        ...baseReq,
        combatBuffs: { activeBuffIds: ["agent:sunbringer.cinema.1", "agent:sunbringer.cinema.2", "agent:sunbringer.cinema.4"] },
    }
    const noM6Res = calculateInCombatPanel(catalog, noM6Req).damage
    assert.equal(noM6Res.events.some(event => event.id.endsWith("::echo")), false, "unchecking M6 disables 80% echo settlement")
    close(noM6Res.ember.settledDamage, .81 * dAll.spear + .405 * dAll.ordinary + 1.6875 * dAll.wish, "unchecking M6 keeps M2/M4 ember without echo")

    const noM2Req = {
        ...baseReq,
        combatBuffs: { activeBuffIds: ["agent:sunbringer.cinema.1", "agent:sunbringer.cinema.4", "agent:sunbringer.cinema.6"] },
    }
    const noM2Res = calculateInCombatPanel(catalog, noM2Req).damage
    close(noM2Res.ember.settledDamage, .60 * dAll.spear + (1.25 * 1.80) * dAll.wish, "unchecking M2 removes 30% other-move ember and +35% scaling")
}

// Bloodwing Nocturne 4pc team buff requires a Stun wearer when self-equipped, but stays active when worn by an external teammate.
{
    const fourBloodwingDiscs = [1, 2, 3, 4].map(partition => ({
        partition,
        setId: "bloodwing_nocturne",
        mainStat: { stat: partition === 3 ? "defFlat" : "hpFlat", value: 0, mode: "flat" },
        subStats: [],
    }))
    const selfWearerReq = {
        ...input(0, [hit("spear")]),
        driveDiscs: fourBloodwingDiscs,
        combatBuffs: { activeBuffIds: ["driveDisc4pc:bloodwing_nocturne.team"] },
    }
    const selfWearerRes = calculateInCombatPanel(catalog, selfWearerReq)
    close(selfWearerRes.damage.events[0].multipliers.sharpDmg, 1, "armorer self-wearing Bloodwing 4pc must not trigger stun-only team sharpDmgBonus")
    assert.ok(
        selfWearerRes.inCombat.ignoredEffects.some(item => item.key === "driveDisc4pc:bloodwing_nocturne.team" && item.reason === "specialtyMismatch"),
        "ignoredEffects should record specialtyMismatch for non-stun Bloodwing wearer",
    )
    const selfWearerCalc = createInCombatPanelCalculator(catalog, selfWearerReq)
    const selfWearerDense = selfWearerCalc.compileDensePanelScoreTarget({ statIds: ["defFlat"], setIds: ["bloodwing_nocturne"] })
    const selfWearerFixed = selfWearerDense.compileForSetCounts(new Int16Array([4]))
    close(selfWearerFixed.scoreObjectiveScalar(Float64Array.of(0)).finalDamage, selfWearerRes.damage.totalFinalDamage, "self-worn Bloodwing mismatch parity in fixed objective")

    const teammateWearerReq = {
        ...input(0, [hit("spear")]),
        combatBuffs: { activeBuffIds: [], teammateDriveDiscSetIds: ["bloodwing_nocturne"] },
    }
    const teammateWearerRes = calculateInCombatPanel(catalog, teammateWearerReq)
    close(teammateWearerRes.damage.events[0].multipliers.sharpDmg, 1.08, "teammate wearing Bloodwing 4pc grants +8% sharpDmgBonus to Sunbringer")
}

// Sunbringer does not preset default teammates, while keeping additional ability checked by default.
assert.equal(catalog.agentsMap.get(agentId).defaultTeammates, undefined)
assert.equal(catalog.agentsMap.get(agentId).combatBuffs.additionalAbility.defaultChecked, true)

// Teammate buff: 额外能力「领袖之证」only buffs armorer teammates (+25% lacerationDmg).
const teammateBuffId = "sunbringer.additional.shared_will"
const claretBase = calculateInCombatPanel(catalog, {
    agentId: "claret", wEngineId: "demara_battery_mark_ii", coreSkillLevel: "none", driveDiscs: [],
    combatBuffs: { activeBuffIds: [] },
})
const claretWithSunbringer = calculateInCombatPanel(catalog, {
    agentId: "claret", wEngineId: "demara_battery_mark_ii", coreSkillLevel: "none", driveDiscs: [],
    combatBuffs: { activeBuffIds: [teammateBuffId] },
})
close(claretWithSunbringer.inCombat.panel.lacerationDmg - claretBase.inCombat.panel.lacerationDmg, 0.25, "teammate buff adds +25% lacerationDmg to armorer")
const evelynBase = calculateInCombatPanel(catalog, {
    agentId: "evelyn_chevalier", wEngineId: "demara_battery_mark_ii", coreSkillLevel: "none", driveDiscs: [],
    combatBuffs: { activeBuffIds: [] },
})
const evelynWithSunbringer = calculateInCombatPanel(catalog, {
    agentId: "evelyn_chevalier", wEngineId: "demara_battery_mark_ii", coreSkillLevel: "none", driveDiscs: [],
    combatBuffs: { activeBuffIds: [teammateBuffId] },
})
close((evelynWithSunbringer.inCombat.buffTotals.lacerationDmg ?? 0) - (evelynBase.inCombat.buffTotals.lacerationDmg ?? 0), 0, "teammate buff does not apply to non-armorer")

// Maintenance validation covers sharpProfile.ember and skillGroups[].orderSensitive.
const sunbringerEntry = structuredClone(catalog.agentsMap.get(agentId))
assert.equal(sunbringerEntry.hidden, false)
assert.equal(sunbringerEntry.attribute, "liaoyuan")
assert.equal(sunbringerEntry.damageElement, "fire")
assert.equal(catalog.teammateCombatBuffGroups.find(item => item.id === agentId).attribute, "liaoyuan")
const validationContext = {
    agents: catalog.agents,
    agentSkills: catalog.agentSkills,
    wEngines: catalog.wEngines,
    driveDiscSets: catalog.driveDiscSets,
    anomalyEffects: catalog.anomalyEffects,
    teammates: catalog.combatBuffs?.teammates ?? [],
    currentId: agentId,
}
assert.deepEqual(validateMaintenanceItem("agents", sunbringerEntry, validationContext), { ok: true, errors: [] })
const invalidEmber = structuredClone(sunbringerEntry)
invalidEmber.sharpProfile.ember.primaryPct = -5
invalidEmber.sharpProfile.ember.primaryMoves.push("move_nonexistent")
invalidEmber.sharpProfile.ember.maimRow = "missing_row"
invalidEmber.skillGroups[0].orderSensitive = "yes"
const invalidResult = validateMaintenanceItem("agents", invalidEmber, validationContext)
assert.equal(invalidResult.ok, false)
assert.ok(invalidResult.errors.some(err => err.includes("sharpProfile.ember.primaryPct")))
assert.ok(invalidResult.errors.some(err => err.includes("sharpProfile.ember.primaryMoves")))
assert.ok(invalidResult.errors.some(err => err.includes("sharpProfile.ember.maimRow")))
assert.ok(invalidResult.errors.some(err => err.includes("skillGroups[0].orderSensitive")))

// Polar Day (极昼) and Additional Ability (众愿一心) coverage controls work cleanly.
const halfCoverage = calculateInCombatPanel(catalog, {
    ...fighter,
    coreSkillLevel: "F",
    combatBuffs: {
        activeBuffIds: ["agent:sunbringer.corePassive", "agent:sunbringer.additionalAbility"],
        runtimeInputs: {
            "agent:sunbringer.corePassive": {
                effects: {
                    "sunbringer-polar-critRate": { coverage: 0.5 },
                    "sunbringer-polar-enemyDefIgnore": { coverage: 0.5 },
                },
            },
            "agent:sunbringer.additionalAbility": {
                effects: {
                    "sunbringer-shared-will": { coverage: 0.5 },
                },
            },
        },
    },
})
const baseRateF = .05 + .288 + .50 * .35
close(halfCoverage.inCombat.panel.critRate, baseRateF + 0.20, "polar CRIT rate at 50% coverage")
close(halfCoverage.inCombat.panel.lacerationDmg, 1.50 + 0.125, "shared will laceration at 50% coverage")
close(halfCoverage.damage.events[0].multipliers.defense, 794 / (794 + 953 * (1 - 0.10)), "polar DEF ignore at 50% coverage")

// Strict optimizer exact-super-bound matches brute-force exact-legacy and full calculation with Monument of the Star + Bloodwing Nocturne.
const optimizerDiscs = []
let discSeq = 1
for (const partition of [1, 2, 3, 4, 5, 6]) {
    for (const setId of ["monument_of_the_star", "inferno_metal", "woodpecker_electro"]) {
        const mainChoices = partition === 1 ? [{ stat: "hpFlat", value: 2200, mode: "flat" }]
            : partition === 2 ? [{ stat: "atkFlat", value: 316, mode: "flat" }]
            : partition === 3 ? [{ stat: "defFlat", value: 184, mode: "flat" }]
            : partition === 4 ? [{ stat: "critRate", value: 24, mode: "flat" }, { stat: "critDmg", value: 48, mode: "flat" }]
            : partition === 5 ? [{ stat: "fireDmg", value: 30, mode: "flat" }, { stat: "defPct", value: 48, mode: "pct" }]
            : [{ stat: "defPct", value: 48, mode: "pct" }]
        for (const mainStat of mainChoices) {
            optimizerDiscs.push({
                id: `sb-disc-${discSeq}`,
                ownerId: "default",
                partition,
                setId,
                setName: catalog.driveDiscSetsMap.get(setId)?.name?.zhCN ?? setId,
                level: 15,
                maxLevel: 15,
                rarity: "S",
                locked: false,
                equippedBy: null,
                mainStat: { ...mainStat, label: mainStat.stat },
                subStats: [
                    { stat: "defPct", value: 4.8 * ((discSeq % 3) + 1), mode: "pct", label: "defPct" },
                    { stat: "critRate", value: 2.4 * (((discSeq + 1) % 3) + 1), mode: "flat", label: "critRate" },
                    { stat: "critDmg", value: 4.8 * (((discSeq + 2) % 3) + 1), mode: "flat", label: "critDmg" },
                ],
            })
            discSeq += 1
        }
    }
}
const optimizerStore = {
    version: 1,
    owners: [{ id: "default", label: "默认用户" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: optimizerDiscs,
}
for (const cinemaLevel of [0, 6]) {
    const defaultCfg = resolveDefaultCalculationConfig(sunbringerEntry.defaultCalculationConfig, cinemaLevel)
    const expanded = expandCalculationEvents(defaultCfg.events, sunbringerEntry, { strict: true }).events
    const optInput = {
        ownerId: "default",
        agentId,
        wEngineId: "zzz_wiki_2330",
        wEngineModificationLevel: 1,
        coreSkillLevel: "F",
        cinemaLevel,
        skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
        combatBuffs: {
            activeBuffIds: [
                "agent:sunbringer.corePassive",
                "agent:sunbringer.additionalAbility",
                "wEngine:zzz_wiki_2330.self",
                "driveDisc4pc:monument_of_the_star.self",
                ...[1, 2, 4, 6].filter(level => level <= cinemaLevel).map(level => `agent:${agentId}.cinema.${level}`),
            ],
            teammateDriveDiscSetIds: ["bloodwing_nocturne"],
        },
        damage: {
            mode: "custom",
            agentLevel: 60,
            selectedEventId: expanded[0].id,
            events: expanded,
            target: { defense: 953, levelCoefficient: 794, resistance: 0, stunMultiplierPercent: 150 },
        },
    }
    const settings = {
        fourPieceSetIds: ["monument_of_the_star"],
        twoPieceSetIds: ["inferno_metal", "woodpecker_electro"],
    }
    const exact = optimizeDriveDiscs(catalog, optimizerStore, { ...optInput, settings: { ...settings, algorithm: "exact-super-bound" } })
    const brute = optimizeDriveDiscs(catalog, optimizerStore, { ...optInput, settings: { ...settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
    assert.equal(exact.error?.isError, false)
    assert.equal(brute.error?.isError, false)
    assert.equal(exact.results.length, brute.results.length)
    for (let i = 0; i < exact.results.length; i += 1) {
        close(exact.results[i].score, brute.results[i].score, `M${cinemaLevel} optimizer rank #${i + 1} score parity`)
    }
    const topFull = calculateInCombatPanel(catalog, { ...optInput, driveDiscs: exact.results[0].driveDiscs })
    close(exact.results[0].score, topFull.damage.totalFinalDamage, `M${cinemaLevel} optimizer top1 matches full calculation`)
}

console.log("sunbringer damage and optimizer scoring passed")
