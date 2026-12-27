import assert from "node:assert/strict"
import { fileURLToPath } from "node:url"
import { calculateInCombatPanel, createInCombatPanelCalculator, loadCalculatorContext } from "../backend/calculator.js"
import { optimizeDriveDiscs } from "../core/driveDiscOptimizer-core.js"
import { defaultRuntimeForBuff, normalizeRuntimeForBuff, runtimeSourceGroups } from "../core/shared-combat.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"

// Team-wide effects of Fioni, Vivian and Claret exposed as teammate entries.
// Expected values are derived independently from the source text, not from the model code.

const catalog = await loadCalculatorContext(fileURLToPath(new URL("../", import.meta.url)))

const FIONI = { core: "fioni.core.sear", additional: "fioni.additional.sear_crit_dmg", c1: "fioni.cinema_1.sear_crit_dmg" }
const VIVIAN = {
    additional: "vivian.additional.corruption_damage",
    c1: "vivian.cinema_1.prophecy_vulnerability",
    potential: "vivian.potential.starlight_poem",
}
const CLARET = { additional: "claret.additional.remnant_edge" }

function approx(actual, expected, label) {
    assert.ok(Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)), `${label}: ${actual} != ${expected}`)
}

// Catalog shape: every entry mirrors the agent identity and validates as a teammate Buff.
for (const [agentId, ids] of [["fioni", Object.values(FIONI)], ["vivian", Object.values(VIVIAN)], ["claret", Object.values(CLARET)]]) {
    const agent = catalog.agentsMap.get(agentId)
    const group = catalog.teammateCombatBuffGroups.find(item => item.id === agentId)
    assert.ok(group, `${agentId} must have a teammate entry`)
    assert.equal(group.attribute, agent.attribute)
    assert.equal(group.specialty, agent.specialty)
    assert.equal(group.images.icon, agent.images.portrait ?? agent.images.icon)
    assert.deepEqual(group.buffs.map(buff => buff.id), ids)
    for (const buff of group.buffs) {
        assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: group, buff }, {
            ...catalog, teammates: catalog.teammateCombatBuffGroups, currentBuffId: buff.id,
        }), { ok: true, errors: [] }, buff.id)
        assert.ok(buff.effects.every(effect => effect.coverage?.default === 1), `${buff.id} defaults to full coverage`)
    }
}
// Cinema gating reads the level from the Buff source text and ID.
for (const id of [FIONI.c1, VIVIAN.c1]) {
    const buff = catalog.combatBuffsMap.get(id)
    assert.match(buff.source.zhCN, /^影画一：/)
    assert.match(id, /\.cinema_1\./)
}

function input(agentId, events, activeBuffIds = [], runtimeInputs = {}) {
    const agent = catalog.agentsMap.get(agentId)
    return {
        agentId, coreSkillLevel: "F", cinemaLevel: 0,
        wEngineId: catalog.wEngines.find(item => item.specialty === agent.specialty).id,
        driveDiscs: [], combatBuffs: { activeBuffIds, runtimeInputs },
        damage: {
            mode: "custom", agentLevel: 60, events, selectedEventId: events[0].id,
            target: { defense: 953, levelCoefficient: 794, stunMultiplierPercent: 150 },
        },
    }
}
const total = result => result.damage.totalFinalDamage
const run = (agentId, events, ids, runtime) => calculateInCombatPanel(catalog, input(agentId, events, ids, runtime))
const anomalyEvent = (rest = {}) => ({
    id: "anomaly", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", anomalyVariant: "normal",
    procCount: 1, count: 1, stunned: true, critMode: "expected", damageElement: "physical", ...rest,
})

// ---- Fioni: Sear anomaly CRIT. Main agent Alice has no anomaly CRIT of her own (baseline multiplier 1).
const fioniCore = catalog.combatBuffsMap.get(FIONI.core)
const fioniRuntime = mastery => ({
    [FIONI.core]: normalizeRuntimeForBuff(fioniCore, {
        effects: { fioni_core_sear_crit_rate: { sourceValue: mastery, coverage: 1 }, fioni_core_sear_crit_dmg: { coverage: 1 } },
    }),
})
assert.equal(defaultRuntimeForBuff(fioniCore).effects.fioni_core_sear_crit_rate.sourceValue, 255, "default mastery reaches the CRIT Rate cap")

const alice = [anomalyEvent()]
const baseline = run("alice_thymefield", alice, [])
assert.equal(baseline.damage.multipliers.anomalyCrit, 1)
const critRate = mastery => Math.min(1, 0.30 + Math.max(mastery - 155, 0) * 0.007)
for (const mastery of [0, 100, 155, 156, 205, 254, 255, 400]) {
    const result = run("alice_thymefield", alice, [FIONI.core], fioniRuntime(mastery))
    // CRIT DMG 25% (Core F); expected multiplier is 1 + rate * dmg.
    approx(total(result) / total(baseline), 1 + critRate(mastery) * 0.25, `Fioni core, mastery ${mastery}`)
}
// Missing runtime input falls back to the default 255 (CRIT Rate 100%).
approx(total(run("alice_thymefield", alice, [FIONI.core])) / total(baseline), 1.25, "Fioni core default runtime")

const at255 = fioniRuntime(255)
approx(total(run("alice_thymefield", alice, [FIONI.core, FIONI.additional], at255)) / total(baseline), 1 + 1 * (0.25 + 0.15), "Core + additional CRIT DMG")
approx(total(run("alice_thymefield", alice, [FIONI.core, FIONI.additional, FIONI.c1], at255)) / total(baseline), 1 + 1 * (0.25 + 0.15 + 0.25), "Core + additional + Cinema 1")
// CRIT DMG buffs alone do nothing without a CRIT Rate source.
approx(total(run("alice_thymefield", alice, [FIONI.additional, FIONI.c1])) / total(baseline), 1, "CRIT DMG without rate")
// Coverage scales the CRIT Rate effect.
const halfCoverage = { [FIONI.core]: normalizeRuntimeForBuff(fioniCore, { effects: { fioni_core_sear_crit_rate: { sourceValue: 255, coverage: 0.5 }, fioni_core_sear_crit_dmg: { coverage: 1 } } }) }
const halfRate = total(run("alice_thymefield", alice, [FIONI.core], halfCoverage)) / total(baseline)
assert.ok(halfRate > 1 && halfRate < 1.25, "Partial coverage lies between none and full")
// Turbulence is part of the anomaly CRIT target and uses the same anomaly CRIT zones.
const turbulence = [anomalyEvent({ id: "turbulence", settlementType: "turbulence", anomalyEffect: "assault", elapsedSeconds: 0 })]
const turbulenceBaseline = run("alice_thymefield", turbulence, [])
approx(total(run("alice_thymefield", turbulence, [FIONI.core], at255)) / total(turbulenceBaseline), 1.25, "Fioni core on Turbulence")
// Disorder is excluded from the anomaly CRIT target.
const disorder = [anomalyEvent({ id: "disorder", settlementType: "disorder", anomalyEffect: "flinch", disorderType: "normal", elapsedSeconds: 4 })]
const disorderBaseline = run("alice_thymefield", disorder, [])
approx(total(run("alice_thymefield", disorder, [FIONI.core, FIONI.additional, FIONI.c1], at255)) / total(disorderBaseline), 1, "Fioni CRIT must not touch Disorder")

// ---- Vivian: Corruption damage (Ether). Main agent Aria uses Ether Corruption.
const corruption = [anomalyEvent({ id: "corruption", anomalyEffect: "corruption", damageElement: "ether" })]
const corruptionDisorder = [anomalyEvent({ id: "corruption-disorder", anomalyEffect: "corruption", damageElement: "ether", settlementType: "disorder", disorderType: "normal", elapsedSeconds: 4 })]
const burn = [anomalyEvent({ id: "burn", anomalyEffect: "burn", damageElement: "fire" })]
const ariaBase = run("aria", corruption, [])
const ariaDisorderBase = run("aria", corruptionDisorder, [])
const ariaBurnBase = run("aria", burn, [])
const anomalyZone = result => result.damage.multipliers.anomalyDamage
const disorderZone = result => result.damage.multipliers.disorderDamage
const additional = run("aria", corruption, [VIVIAN.additional])
approx(anomalyZone(additional), anomalyZone(ariaBase) + 0.12, "Vivian additional Corruption zone")
approx(total(additional) / total(ariaBase), (anomalyZone(ariaBase) + 0.12) / anomalyZone(ariaBase), "Vivian additional Corruption total")
const additionalDisorder = run("aria", corruptionDisorder, [VIVIAN.additional])
approx(disorderZone(additionalDisorder), disorderZone(ariaDisorderBase) + 0.12, "Vivian additional Corruption Disorder zone")
approx(total(run("aria", burn, [VIVIAN.additional])) / total(ariaBurnBase), 1, "Vivian additional ignores other anomalies")
const c1 = run("aria", corruption, [VIVIAN.c1])
approx(anomalyZone(c1), anomalyZone(ariaBase) + 0.16, "Vivian Cinema 1 attribute anomaly zone")
approx(total(c1) / total(ariaBase), (anomalyZone(ariaBase) + 0.16) / anomalyZone(ariaBase), "Vivian Cinema 1 total")
approx(disorderZone(run("aria", corruptionDisorder, [VIVIAN.c1])), disorderZone(ariaDisorderBase) + 0.16, "Vivian Cinema 1 Disorder zone")
const burnC1 = run("aria", burn, [VIVIAN.c1])
approx(anomalyZone(burnC1), anomalyZone(ariaBurnBase) + 0.16, "Vivian Cinema 1 applies to every attribute anomaly")
approx(anomalyZone(run("aria", corruption, [VIVIAN.additional, VIVIAN.c1])), anomalyZone(ariaBase) + 0.12 + 0.16, "Vivian Buffs add in the same zone")
// Vivian Potential (Starlight Poem, P2-P6): team +7% dmgBonus × 0..3 stacks + team +15% disorderDamageBonus ONLY (zero self mastery or releaseMultiplierBonus leakage)
for (const stacks of [0, 1, 2, 3]) {
    const potRuntime = { [VIVIAN.potential]: { effects: { vivian_potential_featherbloom_team_dmg: { stacks } } } }
    const potCorr = run("aria", corruption, [VIVIAN.potential], potRuntime)
    approx(potCorr.inCombat.panel.dmgBonus - ariaBase.inCombat.panel.dmgBonus, stacks * 0.07, `Vivian teammate potential ${stacks} stacks dmgBonus`)
    approx(potCorr.inCombat.panel.anomalyMastery, ariaBase.inCombat.panel.anomalyMastery, "Vivian teammate potential must NOT grant self mastery to teammates")
    approx(anomalyZone(potCorr), anomalyZone(ariaBase), "Vivian teammate potential +15% disorder must NOT leak to attribute anomaly")
    const potDisorder = run("aria", corruptionDisorder, [VIVIAN.potential], potRuntime)
    approx(disorderZone(potDisorder), disorderZone(ariaDisorderBase) + 0.15, `Vivian teammate potential ${stacks} stacks disorderDamageBonus = +15%`)
}
const potAllDisorder = run("aria", corruptionDisorder, [VIVIAN.additional, VIVIAN.c1, VIVIAN.potential])
approx(disorderZone(potAllDisorder), disorderZone(ariaDisorderBase) + 0.12 + 0.16 + 0.15, "Vivian additional + C1 + potential Disorder bonuses stack additively")

// ---- Claret: Remnant Edge, Laceration DMG +25 for armorer mains only.
const sharpEvent = mode => ({
    id: "sharp", kind: "sharp", skillMultiplier: 1, damageElement: "electric", critMode: mode, stunned: false, count: 1,
    sharpScenario: { crimsonInscription: false, gashStacks: 3 },
})
const claretBase = run("claret", [sharpEvent("lacerationCrit")], [])
const claretBuffed = run("claret", [sharpEvent("lacerationCrit")], [CLARET.additional])
const laceration = claretBase.damage.multipliers.lacerationDmg
approx(claretBuffed.damage.multipliers.lacerationDmg, laceration + 0.25, "Laceration DMG +25")
// A Laceration crit applies the Laceration multiplier twice in the current model: ((1 + L + 0.25) / (1 + L)) squared.
approx(total(claretBuffed) / total(claretBase), ((1 + laceration + 0.25) / (1 + laceration)) ** 2, "Remnant Edge on Laceration crit")
approx(total(run("claret", [sharpEvent("nonCrit")], [CLARET.additional])) / total(run("claret", [sharpEvent("nonCrit")], [])), 1, "No crit, no Laceration")
const direct = [{ id: "direct", kind: "direct", damageElement: "electric", skillMultiplier: 100, critMode: "crit", stunned: false, count: 1 }]
approx(total(run("pyrois", direct, [CLARET.additional])) / total(run("pyrois", direct, [])), 1, "Non-armorer mains ignore Remnant Edge")

// ---- Ju Fufu 3.4 Potential Awakening: P1 stun multiplier + P2-P6 independent finalDmgBonus on chain/ultimate.
{
    const juhufuGroup = catalog.teammateCombatBuffGroups.find(item => item.id === "juhufu")
    assert.ok(juhufuGroup, "Ju Fufu teammate group must exist")
    for (const buff of juhufuGroup.buffs) {
        assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: juhufuGroup, buff }, {
            ...catalog, teammates: catalog.teammateCombatBuffGroups, currentBuffId: buff.id,
        }), { ok: true, errors: [] }, buff.id)
    }
    const juhufuCore = catalog.combatBuffsMap.get("juhufu.core_tiger_roar_crit_dmg")
    assert.equal(runtimeSourceGroups(juhufuCore).length, 1, "Ju Fufu core passive must expose a single initial ATK input")

    const potentialId = "juhufu.potential.fierce_tiger"
    const potentialRuntime = level => ({ [potentialId]: { parameters: { potentialLevel: level } } })
    const makeSkillEvent = (agentId, categoryId, skillType, kind = "direct", damageElement = "fire") => {
        const skill = catalog.agentSkillsByAgentMap.get(agentId)
        const category = skill.categories.find(item => item.id === categoryId)
        const move = category.moves.find(item => item.skillType === skillType && item.rows.some(r => r.kind === "damageMultiplier"))
        const row = move.rows.find(item => item.kind === "damageMultiplier")
        return {
            id: `${agentId}-${move.id}`,
            kind,
            damageElement,
            critMode: "expected",
            stunned: true,
            count: 1,
            skillRef: { agentSkillId: skill.id, categoryId, moveId: move.id, rowId: row.id },
        }
    }

    // Direct: Pyrois basic vs chain vs ultimate (verifies independent finalDmgBonus vs dmgBonus + whitebox).
    const pyroisBasic = makeSkillEvent("pyrois", "basic", "basic")
    const pyroisChain = makeSkillEvent("pyrois", "chain", "chain")
    const pyroisUlt = makeSkillEvent("pyrois", "chain", "ultimate")
    const pyroisBaseBasic = run("pyrois", [pyroisBasic], [])
    const pyroisBaseChain = run("pyrois", [pyroisChain], [])
    const pyroisBaseUlt = run("pyrois", [pyroisUlt], [])
    assert.equal(
        pyroisBaseUlt.damage.whiteBoxRows.some(row => row.label === "最终伤害乘区"),
        false,
        "Whitebox omits final damage multiplier row when finalDmgBonus is 0",
    )

    const stunRatio = 1.7 / 1.5
    const expectedPotentialTiers = [
        ["P1", 0, 0],
        ["P2", 0.03, 0.08],
        ["P3", 0.047, 0.12],
        ["P4", 0.064, 0.16],
        ["P5", 0.081, 0.20],
        ["P6", 0.10, 0.25],
    ]
    for (const [level, chainFinal, ultFinal] of expectedPotentialTiers) {
        const basicRes = run("pyrois", [pyroisBasic], [potentialId], potentialRuntime(level))
        const chainRes = run("pyrois", [pyroisChain], [potentialId], potentialRuntime(level))
        const ultRes = run("pyrois", [pyroisUlt], [potentialId], potentialRuntime(level))
        approx(total(basicRes) / total(pyroisBaseBasic), stunRatio, `Ju Fufu ${level} basic gets P1 stun only`)
        approx(total(chainRes) / total(pyroisBaseChain), stunRatio * (1 + chainFinal), `Ju Fufu ${level} chain independent finalDmgBonus`)
        approx(total(ultRes) / total(pyroisBaseUlt), stunRatio * (1 + ultFinal), `Ju Fufu ${level} ultimate independent finalDmgBonus`)
        if (ultFinal > 0) {
            approx(ultRes.damage.multipliers.finalDmg, 1 + ultFinal, `Ju Fufu ${level} ultimate multiplier snapshot`)
            assert.ok(
                ultRes.damage.whiteBoxRows.some(row => row.label === "最终伤害乘区"),
                `Ju Fufu ${level} whitebox shows final damage multiplier row`,
            )
        }
    }

    // Verify independent multiplication when stacked with Ju Fufu core (+40% ult dmgBonus) on direct, sheer, and sharp.
    const pyroisCoreUlt = run("pyrois", [pyroisUlt], ["juhufu.core_tiger_roar_crit_dmg"])
    const pyroisCoreP6Ult = run("pyrois", [pyroisUlt], ["juhufu.core_tiger_roar_crit_dmg", potentialId], potentialRuntime("P6"))
    approx(total(pyroisCoreP6Ult) / total(pyroisCoreUlt), stunRatio * 1.25, "Ju Fufu P6 finalDmgBonus multiplies independently on top of core +40% dmgBonus")

    const yixuanUlt = makeSkillEvent("yixuan", "chain", "ultimate", "sheer", "ether")
    const yixuanBase = run("yixuan", [yixuanUlt], [])
    const yixuanP6 = run("yixuan", [yixuanUlt], [potentialId], potentialRuntime("P6"))
    approx(total(yixuanP6) / total(yixuanBase), stunRatio * 1.25, "Ju Fufu P6 finalDmgBonus applies independently to Sheer ultimate")

    const claretUlt = makeSkillEvent("claret", "chain", "ultimate", "sharp", "electric")
    const claretBase = run("claret", [claretUlt], [])
    const claretP6 = run("claret", [claretUlt], [potentialId], potentialRuntime("P6"))
    approx(total(claretP6) / total(claretBase), stunRatio * 1.25, "Ju Fufu P6 finalDmgBonus applies independently to Sharp ultimate")

    // Verify compiled, dense, fixed-set scalar, and optimizer paths match calculateInCombatPanel with finalDmgBonus.
    for (const [agentId, event] of [["pyrois", pyroisUlt], ["yixuan", yixuanUlt], ["claret", claretUlt]]) {
        const req = input(agentId, [event], [potentialId], potentialRuntime("P6"))
        const expected = calculateInCombatPanel(catalog, req).damage.totalFinalDamage
        const calc = createInCombatPanelCalculator(catalog, req)
        const emptyStats = new Map()
        const emptySets = new Map()
        approx(calc.scoreOnlyFromSummary(emptyStats, emptySets).finalDamage, expected, `Compiled dense parity with finalDmgBonus (${agentId})`)
        approx(calc.scoreOnlyFromSummaryLegacy(emptyStats, emptySets).finalDamage, expected, `Compiled legacy parity with finalDmgBonus (${agentId})`)
        const fixed = calc.compileForSetCounts?.(emptySets)
        if (fixed?.scoreObjectiveScalar) {
            approx(fixed.scoreObjectiveScalar(new Float64Array(calc.statOrder?.length ?? 64)).finalDamage, expected, `Fixed-set scalar parity with finalDmgBonus (${agentId})`)
        }
    }
    const sampleDiscs = [1, 2, 3, 4, 5, 6].map(partition => ({
        id: `disc-f-${partition}`,
        ownerId: "default",
        setId: partition <= 4 ? "woodpecker_electro" : "hormone_punk",
        partition,
        level: 15,
        maxLevel: 15,
        rarity: "S",
        mainStat: partition === 1 ? { stat: "hpFlat", value: 2200, mode: "flat" }
            : partition === 2 ? { stat: "atkFlat", value: 316, mode: "flat" }
                : partition === 3 ? { stat: "defFlat", value: 184, mode: "flat" }
                    : partition === 4 ? { stat: "critRate", value: 24, mode: "flat" }
                        : partition === 5 ? { stat: "fireDmg", value: 30, mode: "flat" }
                            : { stat: "atkPct", value: 30, mode: "pct" },
        subStats: [{ stat: "critDmg", value: 9.6, mode: "flat" }, { stat: "atkPct", value: 6, mode: "pct" }],
        source: { type: "test", sequence: partition },
    }))
    const optReq = input("pyrois", [pyroisUlt], [potentialId], potentialRuntime("P6"))
    const optResult = optimizeDriveDiscs(catalog, { activeAccountId: "default", driveDiscs: sampleDiscs }, {
        ...optReq,
        settings: {
            fourPieceSetIds: ["woodpecker_electro"],
            twoPieceSetIds: [],
            mainStats: { 4: [], 5: [], 6: [] },
            algorithm: "exact-super-bound",
        },
    })
    const directWithDiscs = calculateInCombatPanel(catalog, {
        ...optReq,
        driveDiscs: sampleDiscs,
        combatBuffs: {
            ...optReq.combatBuffs,
            activeBuffIds: [...optReq.combatBuffs.activeBuffIds, "driveDisc4pc:woodpecker_electro.self"],
        },
    })
    approx(optResult.results[0].score, directWithDiscs.damage.totalFinalDamage, "Strict optimizer parity with finalDmgBonus")
    const optBase = optimizeDriveDiscs(catalog, { activeAccountId: "default", driveDiscs: sampleDiscs }, {
        ...input("pyrois", [pyroisUlt], []),
        settings: {
            fourPieceSetIds: ["woodpecker_electro"],
            twoPieceSetIds: [],
            mainStats: { 4: [], 5: [], 6: [] },
            algorithm: "exact-super-bound",
        },
    })
    approx(optResult.results[0].score / optBase.results[0].score, stunRatio * 1.25, "Strict optimizer applies Ju Fufu P6 stun + independent finalDmgBonus ratio")
}

// Skill tiers are tied to each teammate, including when a legacy manual level
// disagrees with the slot. Check actual white-box contributions, then scores.
{
    const astra = "yaojiayin.special_aria_buff"
    const lucia = "lucia_elowen.ex_special_darkbreaker_sheer_force"
    const dan = "remielle_dan.special.timeflow_hymn"
    const oldId = "yaojiayin_special_aria_dmg_bonus"
    const oldRuntime = { [oldId]: { sourceValue: 7, coverage: 0 } }
    const migrated = normalizeRuntimeForBuff(catalog.combatBuffsMap.get(astra), oldRuntime)
    assert.ok(!Object.hasOwn(migrated, oldId))
    assert.deepEqual(migrated.effects[oldId], { enabled: true, coverage: 0 })
    assert.equal(oldRuntime[oldId].sourceValue, 7)
    const event = { ...direct[0], damageElement: "ether", kind: "sheer", critMode: "expected" }
    for (const [cinema, level, dmg, crit, sheer, danDmg] of [
        [0, 12, 20, 25, 900, 18], [1, 12, 20, 25, 900, 18], [2, 12, 20, 25, 900, 18],
        [3, 14, 22, 28, 948, 21], [4, 14, 22, 28, 948, 21],
        [5, 16, 24, 31, 996, 24], [6, 16, 24, 31, 996, 24],
    ]) {
        for (const partner of [lucia, dan]) {
            const req = input("yixuan", [event], [astra, partner], {
                [astra]: { effects: {
                    yaojiayin_special_aria_dmg_bonus: { sourceValue: 1, coverage: 0.5 },
                    yaojiayin_special_aria_crit_dmg: { sourceValue: 16, coverage: 1 },
                } },
            })
            req.combatBuffs.teammateCinemaLevels = { yaojiayin: cinema, [partner === lucia ? "lucia_elowen" : "remielle_dan"]: cinema }
            const result = calculateInCombatPanel(catalog, req)
            const sources = result.damage.whiteBoxRows.flatMap(row => row.sources ?? [])
            for (const [id, stat, value] of [
                [astra, "dmgBonus", dmg / 200], [astra, "critDmg", crit / 100],
                partner === lucia ? [lucia, "sheerForceFlat", sheer] : [dan, "dmgBonus", danDmg / 100],
            ]) {
                const source = sources.find(item => item.sourceKey === id && item.stat === stat)
                assert.ok(source?.label.includes(`特殊技（${level}级）`), `${id} ${stat} white box C${cinema}`)
                approx(source.value, value, `${id} ${stat} C${cinema}`)
            }
            const calc = createInCombatPanelCalculator(catalog, req)
            const dense = calc.compileDensePanelScoreTarget({ statIds: ["hpFlat", "atkFlat"], setIds: [], setIndexById: new Map() })
            const stats = new Float64Array(2)
            const sets = new Int16Array()
            approx(total(calc.calculate([])), total(result), "Teammate tiers prepared")
            approx(calc.scoreOnlyFromSummary().finalDamage, total(result), "Teammate tiers compiled")
            approx(dense.scoreDense(stats, sets).finalDamage, total(result), "Teammate tiers dense")
            approx(dense.compileForSetCounts(sets).scoreObjectiveScalar(stats).finalDamage, total(result), "Teammate tiers fixed sets")
        }
    }
    const lucy = run("yixuan", [event], ["lucy.ex_special_cheer_on"])
    approx(lucy.inCombat.panel.atk - lucy.outOfCombat.panel.atk, 600, "Lucy retains the flat ATK assumption")
}

// ---- Robin 3.4 Teammate Buffs & Signature W-Engine "星韵流彩" (zzz_wiki_2333).
{
    const robinGroup = catalog.teammateCombatBuffGroups.find(item => item.id === "robin")
    assert.ok(robinGroup, "Robin teammate group must exist")
    for (const buff of robinGroup.buffs) {
        assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: robinGroup, buff }, {
            ...catalog, teammates: catalog.teammateCombatBuffGroups, currentBuffId: buff.id,
        }), { ok: true, errors: [] }, buff.id)
    }

    const robinSpecial = catalog.combatBuffsMap.get("robin.special.guardian_aria")
    const robinHpRuntime = (hp, coverage = 1) => ({
        "robin.special.guardian_aria": normalizeRuntimeForBuff(robinSpecial, {
            effects: { robin_special_guardian_aria_def: { sourceValue: hp, coverage } },
        }),
    })
    const beatId = "robin.core_guardian_aria_beat"
    const robinInput = (cinema, hp, beat, coverage = 1) => {
        const req = input("claret", [sharpEvent("expected")], beat ? [robinSpecial.id, beatId] : [robinSpecial.id], robinHpRuntime(hp, coverage))
        req.combatBuffs.teammateCinemaLevels = { robin: cinema, other: 6 }
        return req
    }
    // Official 2293, Special Lv12/14/16. The test values are independent of
    // the authored formula and its parameters, including the partial HP step.
    for (const [cinema, level, rate, cap, enhanced] of [
        [0, 12, 80, 800, 1000], [1, 12, 80, 800, 1000], [2, 12, 80, 800, 1000],
        [3, 14, 86, 860, 1075], [4, 14, 86, 860, 1075],
        [5, 16, 92, 920, 1150], [6, 16, 92, 920, 1150],
    ]) {
        for (const [hp, expected, expectedBeat] of [
            [16000, 0, 0], [16999, 0, 0], [17000, rate, rate * 1.25],
            [24000, rate * 8, rate * 10], [25999, rate * 9, rate * 11.25],
            [26000, cap, enhanced], [30000, cap, enhanced],
        ]) {
            for (const beat of [false, true]) {
                const result = calculateInCombatPanel(catalog, robinInput(cinema, hp, beat))
                approx(result.inCombat.panel.def - result.outOfCombat.panel.def, beat ? expectedBeat : expected,
                    `Robin C${cinema} Lv${level} HP=${hp} beat=${beat}`)
            }
        }
        const req = robinInput(cinema, 26000, true, 0.5)
        const result = calculateInCombatPanel(catalog, req, { includeWhiteBox: true })
        const source = result.damage.whiteBoxRows.find(row => row.key === "basis.def").sources.find(item => item.sourceKey === robinSpecial.id)
        assert.equal(source.label, `知更鸟｜特殊技（${level}级）`)
        approx(source.value, enhanced / 2, "Robin half coverage in DEF white box")
        const calc = createInCombatPanelCalculator(catalog, req)
        const dense = calc.compileDensePanelScoreTarget({ statIds: ["defFlat", "defPct"], setIds: [], setIndexById: new Map() })
        const stats = new Float64Array(2)
        const sets = new Int16Array()
        const fixed = dense.compileForSetCounts(sets)
        approx(total(calc.calculate([])), total(result), "Robin prepared")
        approx(calc.scoreOnlyFromSummary().finalDamage, total(result), "Robin compiled")
        approx(dense.scoreDense(stats, sets).finalDamage, total(result), "Robin dense")
        approx(fixed.scoreObjectiveScalar(stats).finalDamage, total(result), "Robin fixed sets")
    }
    const disabled = robinInput(6, 26000, true)
    disabled.combatBuffs.activeBuffIds = [beatId]
    const beatOnly = calculateInCombatPanel(catalog, disabled)
    approx(beatOnly.inCombat.panel.def, beatOnly.outOfCombat.panel.def, "Beat cannot grant DEF by itself")
    const zeroCoverage = calculateInCombatPanel(catalog, robinInput(6, 26000, true, 0))
    approx(zeroCoverage.inCombat.panel.def, zeroCoverage.outOfCombat.panel.def, "Zero coverage")
    const manualCinema = robinInput(0, 26000, false)
    manualCinema.cinemaLevel = 6
    manualCinema.combatBuffs.activeBuffIds.push("robin.cinema_6.sky_bird_destination")
    const low = calculateInCombatPanel(catalog, manualCinema)
    approx(low.inCombat.panel.def - low.outOfCombat.panel.def, 800, "Main cinema and manual C6 do not raise teammate skill level")
    assert.deepEqual(robinSpecial.effects[0].formula.parameters, { rate: 80, cap: 800 })
    const invalid = structuredClone(robinSpecial)
    delete invalid.effects[0].formula.parameterSources.rate.level14
    assert.equal(validateMaintenanceItem("teammate-buffs", { teammate: robinGroup, buff: invalid }, {
        ...catalog, teammates: catalog.teammateCombatBuffGroups, currentBuffId: invalid.id,
    }).ok, false)

    // Additional ability: +800 ATK only for Stun agents.
    const stunAgentRes = run("anby_demara", direct, ["robin.additional_accent_resonance"])
    approx(stunAgentRes.inCombat.panel.atk - stunAgentRes.outOfCombat.panel.atk, 800, "Robin additional ability grants +800 ATK to Stun main")
    const nonStunAgentRes = run("pyrois", direct, ["robin.additional_accent_resonance"])
    approx(nonStunAgentRes.inCombat.panel.atk - nonStunAgentRes.outOfCombat.panel.atk, 0, "Robin additional ability ignores non-Stun main")

    // Cinema 1 (20% DEF ignore) & Cinema 2 (15% allResIgnore, audited under resIgnore in whitebox).
    const c1Res = run("pyrois", direct, ["robin.cinema_1.symphonic_blessing"])
    approx(c1Res.damage.targetBreakdown.enemyDefReduction, 0.2, "Robin C1 provides 20% DEF ignore")
    const c2Res = run("pyrois", direct, ["robin.cinema_2.diligent_effort"])
    approx(c2Res.damage.targetBreakdown.resIgnore, 0.15, "Robin C2 provides 15% allResIgnore")
    approx(c2Res.damage.targetBreakdown.enemyResReduction, 0, "Robin C2 must not be recorded as enemyResReduction")

    // Cinema 6 (+15% sharpDmgBonus): affects Sharp events, ignores direct events.
    const claretC6Base = run("claret", [sharpEvent("nonCrit")], [])
    const claretC6 = run("claret", [sharpEvent("nonCrit")], ["robin.cinema_6.sky_bird_destination"])
    approx(claretC6.damage.multipliers.sharpDmg, claretC6Base.damage.multipliers.sharpDmg + 0.15, "Robin C6 adds +15% sharpDmgBonus")
    approx(total(run("pyrois", direct, ["robin.cinema_6.sky_bird_destination"])) / total(run("pyrois", direct, [])), 1, "Robin C6 ignores direct damage")

    // Starry Melody (zzz_wiki_2333): R1-R5 lacerationDmg (15..24%) + 2-stack dmgBonus (8.5..13.6% each).
    const starryMelody = catalog.wEnginesMap.get("zzz_wiki_2333")
    assert.ok(starryMelody, "Starry Melody (zzz_wiki_2333) must exist")
    assert.deepEqual(validateMaintenanceItem("w-engines", starryMelody, catalog), { ok: true, errors: [] }, "Starry Melody validates cleanly")
    const expectedTiers = [
        [1, 0.15, 0.17],
        [2, 0.173, 0.196],
        [3, 0.195, 0.22],
        [4, 0.218, 0.246],
        [5, 0.24, 0.272],
    ]
    const claretWeaponBase = run("claret", [sharpEvent("lacerationCrit")], [])
    for (const [modLevel, expectedLac, expectedDmg] of expectedTiers) {
        const req = input("claret", [sharpEvent("lacerationCrit")], ["wEngine:zzz_wiki_2333.team"])
        req.combatBuffs.wEngineTeamModificationLevels = { "wEngine:zzz_wiki_2333.team": modLevel }
        const res = calculateInCombatPanel(catalog, req)
        approx(
            res.inCombat.panel.lacerationDmg - claretWeaponBase.inCombat.panel.lacerationDmg,
            expectedLac,
            `Starry Melody R${modLevel} team lacerationDmg`,
        )
        approx(
            res.inCombat.panel.dmgBonus - claretWeaponBase.inCombat.panel.dmgBonus,
            expectedDmg,
            `Starry Melody R${modLevel} 2-stack team dmgBonus`,
        )
        approx(
            res.damage.multipliers.sharpDmg,
            claretWeaponBase.damage.multipliers.sharpDmg,
            `Starry Melody R${modLevel} must not add to sharpDmgBonus zone`,
        )
    }
}

// ---- Kafka 3.4 Teammate Buffs: Finale Sonata (floor/always), Forgiveness Not Mercy (+3s shock), Cinema 1 (+25% disorder).
{
    const KAFKA = {
        core: "kafka.core.finale_sonata",
        additional: "kafka.additional.forgiveness_not_mercy",
        c1: "kafka.cinema_1.disorder_damage",
    }
    const kafkaIds = Object.values(KAFKA)
    assert.ok(catalog.agentsMap.has("kafka"), "Kafka is selectable as a main agent and as a teammate")
    const kafkaGroup = catalog.teammateCombatBuffGroups.find(item => item.id === "kafka")
    assert.ok(kafkaGroup, "Kafka teammate group must exist")
    assert.equal(kafkaGroup.attribute, "electric")
    assert.equal(kafkaGroup.specialty, "anomaly")
    assert.deepEqual(kafkaGroup.buffs.map(buff => buff.id), kafkaIds)
    for (const buff of kafkaGroup.buffs) {
        assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: kafkaGroup, buff }, {
            ...catalog, teammates: catalog.teammateCombatBuffGroups, currentBuffId: buff.id,
        }), { ok: true, errors: [] }, buff.id)
        assert.ok(buff.effects.every(effect => effect.coverage?.default === 1), `${buff.id} defaults to full coverage`)
    }
    const kafkaC1 = catalog.combatBuffsMap.get(KAFKA.c1)
    assert.match(kafkaC1.source.zhCN, /^影画一：/)
    assert.match(KAFKA.c1, /\.cinema_1\./)

    const burnDisorder = stunned => ({
        id: `kafka-burn-disorder-${stunned ? "stunned" : "unstunned"}`,
        kind: "anomaly",
        settlementType: "disorder",
        anomalyEffect: "burn",
        elapsedSeconds: 0,
        count: 1,
        stunned,
        critMode: "expected",
    })
    const shockDisorder = {
        id: "kafka-shock-disorder",
        kind: "anomaly",
        settlementType: "disorder",
        anomalyEffect: "shock",
        elapsedSeconds: 0,
        count: 1,
        stunned: false,
        critMode: "expected",
    }
    const shockTurbulence = {
        id: "kafka-shock-turbulence",
        kind: "anomaly",
        settlementType: "turbulence",
        anomalyEffect: "shock",
        elapsedSeconds: 0,
        count: 1,
        stunned: false,
        critMode: "expected",
    }
    const burnAttribute = {
        id: "kafka-burn-attribute",
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "burn",
        anomalyVariant: "normal",
        count: 1,
        stunned: false,
        critMode: "expected",
        damageElement: "fire",
    }

    // Core passive: unstunned disorder +35% special stun multiplier; stunned at 150% unchanged; stunned at 120% floored to 135%.
    const baseUnstunned = run("burnice_white", [burnDisorder(false)], [])
    const coreUnstunned = run("burnice_white", [burnDisorder(false)], [KAFKA.core])
    approx(total(coreUnstunned) / total(baseUnstunned), 1.35, "Kafka core unstunned disorder ratio")

    const baseStunned150 = run("burnice_white", [burnDisorder(true)], [])
    const coreStunned150 = run("burnice_white", [burnDisorder(true)], [KAFKA.core])
    approx(total(coreStunned150) / total(baseStunned150), 1, "Kafka core stunned 150% disorder ratio")

    const baseReq120 = input("burnice_white", [burnDisorder(true)], [])
    baseReq120.damage.target.stunMultiplierPercent = 120
    const coreReq120 = input("burnice_white", [burnDisorder(true)], [KAFKA.core])
    coreReq120.damage.target.stunMultiplierPercent = 120
    approx(
        total(calculateInCombatPanel(catalog, coreReq120)) / total(calculateInCombatPanel(catalog, baseReq120)),
        1.35 / 1.2,
        "Kafka core stunned 120% disorder floored to 135%",
    )

    // Direct and attribute burn events are unaffected by all Kafka buffs.
    approx(total(run("burnice_white", direct, kafkaIds)) / total(run("burnice_white", direct, [])), 1, "All Kafka buffs ignore direct damage")
    approx(total(run("burnice_white", [burnAttribute], kafkaIds)) / total(run("burnice_white", [burnAttribute], [])), 1, "All Kafka buffs ignore attribute burn")

    // Cinema 1: disorder +25%, direct unchanged.
    approx(total(run("burnice_white", [burnDisorder(false)], [KAFKA.c1])) / total(baseUnstunned), 1.25, "Kafka C1 disorder ratio")
    approx(total(run("burnice_white", direct, [KAFKA.c1])) / total(run("burnice_white", direct, [])), 1, "Kafka C1 ignores direct damage")

    // Additional ability: shock disorder duration 10s -> 13s (fixed 4.5 + T * 1.25); burn disorder unchanged.
    const shockBase = run("burnice_white", [shockDisorder], [])
    const shockBuffed = run("burnice_white", [shockDisorder], [KAFKA.additional])
    approx(
        total(shockBuffed) / total(shockBase),
        (4.5 + 13 * 1.25) / (4.5 + 10 * 1.25),
        "Kafka additional shock disorder +3s duration ratio",
    )
    approx(
        total(run("burnice_white", [burnDisorder(false)], [KAFKA.additional])) / total(baseUnstunned),
        1,
        "Kafka additional ignores burn disorder",
    )

    // Additional ability: shock turbulence duration 10s -> 13s.
    // Parameters from data/anomaly_effects.json (id: "shock", settlementType: "turbulence"):
    // fixedMultiplier = 6.5, tickMultiplier = 1.25, tickIntervalSeconds = 1, defaultDurationSeconds = 10.
    const shockTurbulenceBase = run("burnice_white", [shockTurbulence], [])
    const shockTurbulenceBuffed = run("burnice_white", [shockTurbulence], [KAFKA.additional])
    approx(
        total(shockTurbulenceBuffed) / total(shockTurbulenceBase),
        (6.5 + 13 * 1.25) / (6.5 + 10 * 1.25),
        "Kafka additional shock turbulence +3s duration ratio",
    )
    approx(
        total(run("burnice_white", [shockTurbulence], [KAFKA.core])) / total(shockTurbulenceBase),
        1,
        "Kafka core ignores shock turbulence",
    )
    approx(
        total(run("burnice_white", [shockTurbulence], [KAFKA.c1])) / total(shockTurbulenceBase),
        1,
        "Kafka C1 ignores shock turbulence",
    )

    // Compiled map, legacy, dense, and fixed scalar/objective/combined parity with all Kafka buffs enabled.
    const statIds = ["atkFlat", "atkPct", "anomalyProficiency", "anomalyMastery", "penRatio", "penFlat"]
    const setIds = ["chaos_jazz"]
    const setIndexById = new Map(setIds.map((id, index) => [id, index]))
    const emptyStatValues = new Float64Array(statIds.length)
    const emptySelectedValues = new Float64Array(statIds.length)
    const emptySuffixValues = new Float64Array(statIds.length)
    const emptySetCountValues = new Int16Array(setIds.length)
    for (const [label, req] of [
        ["burn disorder unstunned", input("burnice_white", [burnDisorder(false)], kafkaIds)],
        ["burn disorder stunned 150%", input("burnice_white", [burnDisorder(true)], kafkaIds)],
        ["burn disorder stunned 120%", (() => {
            const r = input("burnice_white", [burnDisorder(true)], kafkaIds)
            r.damage.target.stunMultiplierPercent = 120
            return r
        })()],
        ["shock disorder unstunned", input("burnice_white", [shockDisorder], kafkaIds)],
    ]) {
        const expected = calculateInCombatPanel(catalog, req).damage.totalFinalDamage
        const calc = createInCombatPanelCalculator(catalog, req)
        const emptyStats = new Map()
        const emptySets = new Map()
        approx(calc.scoreOnlyFromSummary(emptyStats, emptySets).finalDamage, expected, `Kafka compiled map parity (${label})`)
        approx(calc.scoreOnlyFromSummaryLegacy(emptyStats, emptySets).finalDamage, expected, `Kafka compiled legacy parity (${label})`)
        const denseTarget = calc.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
        assert.ok(denseTarget, `Kafka should compile dense panel score target (${label})`)
        const denseSummary = denseTarget.scoreDense(emptyStatValues, emptySetCountValues)
        approx(denseSummary.finalDamage, expected, `Kafka dense parity (${label})`)
        const fixedTarget = denseTarget.compileForSetCounts(emptySetCountValues)
        approx(fixedTarget.scoreScalar(emptyStatValues).finalDamage, denseSummary.finalDamage, `Kafka fixed scalar parity (${label})`)
        assert.equal(typeof fixedTarget.scoreObjectiveScalar, "function", `Kafka should compile objective scalar target (${label})`)
        approx(fixedTarget.scoreObjectiveScalar(emptyStatValues).finalDamage, denseSummary.finalDamage, `Kafka fixed objective parity (${label})`)
        approx(
            fixedTarget.scoreCombinedScalar(emptySelectedValues, null, emptySuffixValues, null).finalDamage,
            denseSummary.finalDamage,
            `Kafka fixed combined parity (${label})`,
        )
    }
}

// ---- Lucy: EX Special Cheer On follows teammate cinema skill tiers (L12/L14/L16) & anti-double-count guard.
{
    const lucyGroup = catalog.teammateCombatBuffGroups.find(item => item.id === "lucy")
    assert.ok(lucyGroup, "Lucy teammate group must exist")
    const cheerOn = catalog.combatBuffsMap.get("lucy.ex_special_cheer_on")
    assert.ok(cheerOn, "lucy.ex_special_cheer_on must exist")
    assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: lucyGroup, buff: cheerOn }, {
        ...catalog, teammates: catalog.teammateCombatBuffGroups, currentBuffId: cheerOn.id,
    }), { ok: true, errors: [] }, "lucy.ex_special_cheer_on validates cleanly")
    assert.deepEqual(cheerOn.effects[0].requirement?.excludedAgentIds, ["lucy"], "lucy.ex_special_cheer_on excludes Lucy main to avoid double-counting")
    assert.equal(defaultRuntimeForBuff(cheerOn).effects.lucy_ex_special_cheer_on_atk.sourceValue, 2266, "new-select default initial ATK 2266 reaches the +600 cap at all tiers")

    const defaultRes = run("burnice_white", direct, ["lucy.ex_special_cheer_on"])
    approx(defaultRes.inCombat.panel.atk - defaultRes.outOfCombat.panel.atk, 600, "Lucy Cheer On default runtime yields +600 ATK")

    for (const [cinema, rate, flat, belowCapAtk, capAtk] of [
        [0, 0.226, 88, 2265, 2266],
        [2, 0.226, 88, 2265, 2266],
        [3, 0.242, 96, 2082, 2083],
        [4, 0.242, 96, 2082, 2083],
        [5, 0.258, 104, 1922, 1923],
        [6, 0.258, 104, 1922, 1923],
    ]) {
        for (const [initialAtk, expectedAtk] of [
            [0, flat],
            [1000, 1000 * rate + flat],
            [belowCapAtk, belowCapAtk * rate + flat],
            [capAtk, 600],
            [3000, 600],
        ]) {
            const req = input("burnice_white", direct, ["lucy.ex_special_cheer_on"], {
                "lucy.ex_special_cheer_on": normalizeRuntimeForBuff(cheerOn, {
                    effects: { lucy_ex_special_cheer_on_atk: { sourceValue: initialAtk, coverage: 1 } },
                }),
            })
            req.combatBuffs.teammateCinemaLevels = { lucy: cinema }
            const res = calculateInCombatPanel(catalog, req)
            approx(res.inCombat.panel.atk - res.outOfCombat.panel.atk, expectedAtk, `Lucy Cheer On C${cinema} at initial ATK=${initialAtk}`)
        }
    }
    for (const [coverage, expectedFactor] of [[0, 0], [0.5, 0.5], [1, 1]]) {
        const req = input("burnice_white", direct, ["lucy.ex_special_cheer_on"], {
            "lucy.ex_special_cheer_on": { effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 1923, coverage } } },
        })
        req.combatBuffs.teammateCinemaLevels = { lucy: 0 }
        const res = calculateInCombatPanel(catalog, req)
        approx(res.inCombat.panel.atk - res.outOfCombat.panel.atk, (1923 * 0.226 + 88) * expectedFactor, `Lucy Cheer On L12 manual 1923 coverage=${coverage}`)
    }
}

console.log("teammate team effect tests passed")
