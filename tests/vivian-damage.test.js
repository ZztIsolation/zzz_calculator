import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import { optimizeDriveDiscs } from "../core/driveDiscOptimizer-core.js"
import {
    anomalyReleaseProfiles,
    createAnomalySourceSnapshot,
    evaluateAnomalyReleaseProfile,
    evaluateAnomalyReleaseProfileInterval,
    validateAnomalyReleaseProfile,
} from "../core/anomalyRelease.js"
import { expandCalculationEvents } from "../core/calculationSkillGroups.js"
import { corePassiveScalingRow } from "../core/corePassiveScaling.js"
import { resolveDamageEventMultiplier } from "../core/damageEventMultipliers.js"
import { defaultWEngineIdForAgent } from "../core/shared-combat.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const agent = catalog.agentsMap.get("vivian")
const signature = catalog.wEnginesMap.get("zzz_wiki_1277")
const skillCatalog = catalog.agentSkillsByAgentMap.get("vivian")
const sourceFixture = JSON.parse(
    fs.readFileSync(path.join(rootDir, "tests/fixtures/vivian-source-values.json"), "utf8"),
)

function approx(actual, expected, message, epsilon = 1e-8) {
    assert.ok(
        Math.abs(Number(actual) - Number(expected)) <= epsilon * Math.max(1, Math.abs(Number(expected))),
        `${message}: expected ${expected}, got ${actual}`,
    )
}

function releaseEvent(overrides = {}) {
    return {
        id: "vivian-self-corruption-release",
        kind: "anomaly",
        settlementType: "release",
        anomalyEffect: "corruption",
        count: 1,
        stunned: true,
        triggerActorRef: { agentId: "vivian", profileId: overrides.profileId ?? "core_passive" },
        anomalySource: { actorRef: { agentId: "vivian" } },
        ...overrides,
    }
}

function releaseInput(overrides = {}) {
    const cinemaLevel = overrides.cinemaLevel ?? 0
    const defaultCinemaIds = [1, 2, 4, 6].filter(lv => lv <= cinemaLevel).map(lv => `agent:vivian.cinema.${lv}`)
    const activeBuffIds = overrides.activeBuffIds ?? [
        "agent:vivian.corePassive",
        "agent:vivian.additionalAbility",
        "wEngine:zzz_wiki_1277.self",
        ...defaultCinemaIds,
    ]
    const event = overrides.event ?? releaseEvent(overrides.eventOverrides)
    return {
        agentId: "vivian",
        coreSkillLevel: overrides.coreSkillLevel ?? "F",
        cinemaLevel,
        potentialLevel: overrides.potentialLevel ?? 0,
        wEngineId: overrides.wEngineId ?? "zzz_wiki_1277",
        wEngineModificationLevel: overrides.wEngineModificationLevel ?? 1,
        driveDiscs: overrides.driveDiscs ?? [],
        combatBuffs: {
            activeBuffIds,
            manualStats: overrides.manualStats ?? [],
            manualEffects: overrides.manualEffects ?? [],
            runtimeInputs: overrides.runtimeInputs ?? {},
        },
        damage: {
            mode: "anomaly",
            includeWhiteBox: overrides.includeWhiteBox ?? true,
            selectedEventId: event.id,
            skillLevelsByCategory: overrides.skillLevelsByCategory ?? { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
            events: overrides.events ?? [event],
            target: {
                defense: 952.8,
                levelCoefficient: 794,
                stunMultiplierPercent: 150,
                resistanceByElement: { ether: 0, electric: 0, fire: 0, physical: 0, ice: 0, wind: 0 },
            },
            ...(overrides.damage ?? {}),
        },
        ...overrides.input,
    }
}

function assertAllScorePathsMatch(input, label) {
    const full = calculateInCombatPanel(catalog, input)
    const prepared = createInCombatPanelCalculator(catalog, input)
    const fullPrepared = prepared.calculate([], { round: false })
    approx(fullPrepared.damage.totalFinalDamage, full.damage.totalFinalDamage, `${label}: prepared parity`)
    for (const [pathLabel, score] of [
        ["compiled", prepared.scoreOnlyFromSummary(new Map(), new Map()).finalDamage],
        ["legacy", prepared.scoreOnlyFromSummaryLegacy(new Map(), new Map()).finalDamage],
        ["indexed", prepared.scoreOnlyFromIndexedSummary([], [], [], [], new Map()).finalDamage],
    ]) {
        approx(score, full.damage.totalFinalDamage, `${label}: ${pathLabel} parity`)
    }
    const dense = prepared.compileDensePanelScoreTarget({ statIds: ["atkFlat", "anomalyProficiency"], setIds: [], setIndexById: new Map() })
    assert.ok(dense, `${label}: dense target should compile`)
    approx(dense.scoreDense([0, 0], []).finalDamage, full.damage.totalFinalDamage, `${label}: dense parity`)
    const fixed = dense.compileForSetCounts([])
    approx(fixed.scoreScalar([0, 0]).finalDamage, full.damage.totalFinalDamage, `${label}: fixed scalar parity`)
    return { full, prepared, dense, fixed }
}

// 1. Catalog shape, Plan B boundaries (no admin default, no default teammates, full skill catalog & 3 skill groups)
assert.ok(agent, "Vivian should be present in the agent catalog")
assert.equal(agent.hidden, false)
assert.equal(agent.defaultCalculationConfig, undefined, "Vivian Plan B must not define an administrator default rotation")
assert.equal(agent.defaultTeammates, undefined, "Vivian Plan B must not preselect default teammates")
assert.equal(agent.potentialVision?.defaultLevel, 6, "Vivian should default new builds to full Potential P6")
assert.equal(agent.potentialVision?.maxLevel, 6)
assert.equal(agent.cinemaDescriptions?.length, 6, "Vivian should have all 6 cinema descriptions")
assert.equal(agent.skillGroups?.length, 3, "Vivian Plan B should expose 3 reusable 3.4 skillGroups")
assert.deepEqual(agent.level60, sourceFixture.level60)
assert.equal(agent.images.portrait, "/assets/agents/vivian-2afb7fdc.png")
assert.deepEqual(agent.preferredDriveDiscs.defaultSetIds, ["phaethons_melody"])
assert.equal(signature.relatedAgentId, "vivian")
assert.equal(defaultWEngineIdForAgent(catalog.wEngines, "vivian"), "zzz_wiki_1277")

const corePassive = agent.combatBuffs?.corePassive
assert.ok(corePassive, "Vivian should expose Core Passive")
assert.equal(corePassive.scope, "inCombat")
assert.equal(corePassive.name?.zhCN, "核心被动：命运悲歌")
for (const token of ["以太4%", "电4%", "火4%", "物理5.4%", "冰5.4%", "风4%", "潜能觉醒：星月诗篇"]) {
    assert.ok(corePassive.description?.zhCN?.includes(token), `Core passive description should contain ${token}`)
}
assert.equal(corePassive.effects.length, 4)
assert.ok(corePassive.effects.every(e => e.requirement?.minPotentialLevel === 2), "All 4 potential effects must be gated by minPotentialLevel=2")

// Verify all 7 core passive fixed-multiplier levels match official entry 1276 rev 1797609837
for (const [levelKey, expectedRow] of Object.entries(sourceFixture.corePassiveFixedMultipliersPer10ApPct)) {
    const queryLevel = levelKey === "initial" ? "none" : levelKey
    assert.deepEqual(
        corePassiveScalingRow(agent, queryLevel)?.releaseCoefficientPctByElement,
        expectedRow,
        `Core scaling level ${levelKey} should match official wiki 1797609837`,
    )
}

// Verify 15-move, 40-row skill catalog against verified fixture (including 3 wiki typo corrections)
assert.ok(skillCatalog, "Vivian skill catalog should exist")
const allMoves = skillCatalog.categories.flatMap(c => c.moves)
const allRows = allMoves.flatMap(m => m.rows)
assert.equal(allMoves.length, sourceFixture.skillSummary.moveCount)
assert.equal(allRows.length, sourceFixture.skillSummary.rowCount)
const findRow = (catId, moveId, rowId) =>
    skillCatalog.categories.find(c => c.id === catId).moves.find(m => m.id === moveId).rows.find(r => r.id === rowId)
assert.equal(findRow("assist", "defensive_assist_silver_umbrella_formation", "heavy_parry_daze").values[13], 545.6, "Silver Umbrella heavy parry Lv14 must use 545.6% (not wiki typo 5645.6%)")
assert.equal(findRow("basic", "basic_feathered_strike", "hit_2").values[12], 50.6, "Feathered Strike hit 2 Lv13 must use 50.6%")
assert.equal(findRow("assist", "quick_assist_frosty_feather_guard", "damage").values[12], 204.1, "Quick Assist Lv13 must use 204.1%")
assert.equal(skillCatalog.categories.find(c => c.id === "dodge").moves.find(m => m.id === "dash_silver_thorn_melody").damageElement, "physical")
assert.equal(findRow("basic", "basic_featherbloom", "daze").values[11], 0)
assert.equal(findRow("special", "ex_special_fluttering_frock_plunge", "energy_cost").values[11], 20)
assert.equal(findRow("special", "ex_special_noblewoman_twirl", "energy_cost").values[11], 20)
assert.equal(findRow("special", "ex_special_noblewoman_twirl", "daze").values[0], 0)
assert.equal(findRow("special", "ex_special_noblewoman_twirl", "daze").values[11], 213.4)
// Verify skillGroups expand cleanly
for (const group of agent.skillGroups) {
    const expanded = expandCalculationEvents([{ id: `${group.id}-ref`, kind: "skillGroup", skillGroupId: group.id, count: 2, stunned: true }], agent, { strict: true })
    assert.equal(expanded.events.length, group.events.length)
    assert.ok(expanded.events.every(e => e.count === 2 && e.stunned === true))
}

// 2. Release profiles (core_passive + C6 1..5 Guard Feathers) validation & cinema gating
assert.equal(agent.anomalyReleaseProfiles.length, 6)
for (const p of agent.anomalyReleaseProfiles) {
    assert.deepEqual(validateAnomalyReleaseProfile(p), [], `${p.id} should be valid`)
    assert.equal(p.resultMode, "fixedAnomalyMultiplier", `${p.id} must use fixedAnomalyMultiplier`)
}
for (const cinema of [0, 1, 2, 3, 4, 5, 6]) {
    const visible = anomalyReleaseProfiles(agent, cinema)
    assert.equal(visible.length, cinema === 6 ? 6 : 1, `C${cinema} should expose ${cinema === 6 ? 6 : 1} release profiles`)
}
for (const cinema of [0, 1, 2, 5]) {
    assert.throws(
        () => calculateInCombatPanel(catalog, releaseInput({ cinemaLevel: cinema, eventOverrides: { profileId: "cinema6_special_release_5" } })),
        /暂不支持/,
        `C${cinema} must reject C6 special release`,
    )
}

// 3. Independent hand-calculated fixed-multiplier anchors at F-level 600 AP (no other multipliers)
//    - 0影 P0: 600/10 * 4% = 240% (2.4)
//    - 0影 P6: 240% * 1.65 = 396% (3.96)
//    - 2影 P6: 240% * 1.3 * 1.65 = 514.8% (5.148)
//    - 6影 P0 5护羽: 240% * 1.3 * 5 = 1560% (15.6)
//    - 6影 P6 5护羽: 240% * 1.3 * 1.65 * 5 = 2574% (25.74)
//    - 0影 P0 物理底: 600/10 * 5.4% = 324% (3.24)
const coreProfile = agent.anomalyReleaseProfiles.find(p => p.id === "core_passive")
const c6FiveProfile = agent.anomalyReleaseProfiles.find(p => p.id === "cinema6_special_release_5")
const eval600 = (profile, { element = "ether", profYield = 0, relMult = 0, core = "F" } = {}) =>
    evaluateAnomalyReleaseProfile(profile, {
        originalBaseMultiplier: element === "physical" ? 7.13 : 0.625,
        trigger: { inCombatPanel: { anomalyProficiency: 600 } },
        releaseModifiers: { releaseProficiencyYieldBonus: profYield, releaseMultiplierBonus: relMult },
        coreScalingRow: corePassiveScalingRow(agent, core),
        event: releaseEvent({ anomalyEffect: element === "physical" ? "assault" : "corruption" }),
        eventElement: element,
    })
approx(eval600(coreProfile).finalBaseMultiplier, 2.4, "F 600 AP Ether C0 P0 = 240%")
assert.equal(eval600(coreProfile).trace.formula, "600 / 10 × 4%")
approx(eval600(coreProfile, { relMult: 0.65 }).finalBaseMultiplier, 3.96, "F 600 AP Ether C0 P6 = 396%")
assert.equal(eval600(coreProfile, { relMult: 0.65 }).trace.formula, "600 / 10 × 1.65 × 4%")
approx(eval600(coreProfile, { profYield: 0.3, relMult: 0.65 }).finalBaseMultiplier, 5.148, "F 600 AP Ether C2 P6 = 514.8%")
assert.equal(eval600(coreProfile, { profYield: 0.3, relMult: 0.65 }).trace.formula, "600 / 10 × 1.3 × 1.65 × 4%")
approx(eval600(c6FiveProfile, { profYield: 0.3 }).finalBaseMultiplier, 15.6, "F 600 AP Ether C6 P0 5-feather = 1560%")
approx(eval600(c6FiveProfile, { profYield: 0.3, relMult: 0.65 }).finalBaseMultiplier, 25.74, "F 600 AP Ether C6 P6 5-feather = 2574%")
approx(eval600(coreProfile, { element: "physical" }).finalBaseMultiplier, 3.24, "F 600 AP Physical C0 P0 = 324%")

// Verify full engine + all 6 score paths + white-box + preview at exact 600 AP (base 208 + sig 120 + manual 272 = 600)
const manualTo600 = [{ stat: "anomalyProficiencyFlat", value: 272, mode: "flat" }]
for (const [label, cinemaLevel, potentialLevel, profileId, expectedMult, anomalyEffect] of [
    ["C0 P0 Ether", 0, 0, "core_passive", 2.4, "corruption"],
    ["C0 P6 Ether", 0, 6, "core_passive", 3.96, "corruption"],
    ["C2 P6 Ether", 2, 6, "core_passive", 5.148, "corruption"],
    ["C6 P0 5-feather Ether", 6, 0, "cinema6_special_release_5", 15.6, "corruption"],
    ["C6 P6 5-feather Ether", 6, 6, "cinema6_special_release_5", 25.74, "corruption"],
    ["C6 P6 3-feather Ether", 6, 6, "cinema6_special_release_3", 5.148 * 3, "corruption"],
    ["C6 P6 1-feather Ether", 6, 6, "cinema6_special_release_1", 5.148, "corruption"],
    ["C0 P0 Physical", 0, 0, "core_passive", 3.24, "assault"],
]) {
    const req = releaseInput({
        cinemaLevel,
        potentialLevel,
        manualStats: manualTo600,
        eventOverrides: { profileId, anomalyEffect },
    })
    const { full, fixed } = assertAllScorePathsMatch(req, label)
    const ev = full.damage.events[0]
    approx(full.inCombat.panel.anomalyProficiency, 600, `${label}: AP = 600`)
    approx(ev.multipliers.anomaly, expectedMult, `${label}: fixed base multiplier`)
    assert.equal(fixed.releaseIntervalBound, true, `${label}: interval bound enabled`)
    const relRow = ev.whiteBoxRows.find(r => r.key === "skill.releaseMultiplier")
    assert.ok(relRow?.formula.startsWith("固定异放倍率"), `${label}: whitebox displays fixed multiplier`)
    const previewMult = resolveDamageEventMultiplier(req.damage.events[0], catalog, {
        agent,
        cinemaLevel,
        coreSkillLevel: "F",
        inCombatPanel: full.inCombat.panel,
        outOfCombatPanel: full.outOfCombat.panel,
        releaseModifiers: {
            releaseProficiencyYieldBonus: ev.multipliers.releaseProficiencyYieldBonus,
            releaseMultiplierBonus: ev.multipliers.releaseMultiplierBonus,
        },
    })
    approx(previewMult, expectedMult, `${label}: preview multiplier parity`)
}

// 4. Counterexamples for fixedAnomalyMultiplier:
//    4A. Mutating original anomaly baseMultiplier (0.625 -> 1.25) must NOT change Vivian's fixed Release result
{
    const req = releaseInput({ cinemaLevel: 2, potentialLevel: 6, manualStats: manualTo600 })
    const baseline = calculateInCombatPanel(catalog, req)
    const mutatedCatalog = {
        ...catalog,
        anomalyEffects: catalog.anomalyEffects.map(e => e.id === "corruption" ? { ...e, baseMultiplier: 1.25 } : e),
    }
    mutatedCatalog.anomalyEffectsMap = new Map(mutatedCatalog.anomalyEffects.map(e => [e.id, e]))
    const mutated = calculateInCombatPanel(mutatedCatalog, req)
    approx(mutated.damage.totalFinalDamage, baseline.damage.totalFinalDamage, "Fixed Release must ignore original anomaly baseMultiplier change")
    approx(mutated.damage.events[0].multipliers.anomaly, 5.148, "Fixed Release must never multiply 0.625 or 1.25")
}

//    4B. baseMultiplierBonus=20 on attribute / default must NOT apply to or appear in white-box of fixed Release (both Vivian & Promeia);
//        only explicit release target adds +0.20 and displays "+ 倍率修正 20%" in white-box.
{
    const promeia = catalog.agentsMap.get("promeia")
    const promeiaWeapon = catalog.wEngines.find(w => w.relatedAgentId === "promeia") ?? catalog.wEngines.find(w => w.specialty === promeia.specialty)
    for (const [target, expectApplied] of [
        [{ kind: "anomaly", settlementType: "attribute" }, false],
        [{ kind: "default" }, false],
        [{ kind: "anomaly", settlementType: "release" }, true],
    ]) {
        const promeiaReq = {
            agentId: "promeia",
            coreSkillLevel: "F",
            cinemaLevel: 0,
            wEngineId: promeiaWeapon.id,
            wEngineModificationLevel: 1,
            driveDiscs: [],
            combatBuffs: {
                activeBuffIds: [],
                manualEffects: [{
                    id: "bmb-test",
                    label: "baseMultiplierBonus test",
                    effects: [{ id: "e-bmb", type: "fixed", stat: "baseMultiplierBonus", value: 20, mode: "flat", target }],
                }],
            },
            damage: {
                mode: "anomaly",
                includeWhiteBox: true,
                events: [{
                    id: "promeia-shatter",
                    kind: "anomaly",
                    settlementType: "release",
                    anomalyEffect: "shatter",
                    count: 1,
                    stunned: true,
                    triggerActorRef: { agentId: "promeia", profileId: promeia.anomalyReleaseProfiles[0].id },
                    anomalySource: { actorRef: { agentId: "promeia" } },
                }],
                target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { ice: 0 } },
            },
        }
        const { full } = assertAllScorePathsMatch(promeiaReq, `Promeia bmb ${JSON.stringify(target)}`)
        const ev = full.damage.events[0]
        const wbRow = ev.whiteBoxRows.find(r => r.key === "skill.releaseMultiplier")
        approx(ev.multipliers.anomaly, expectApplied ? 6.55 : 6.35, `Promeia bmb ${JSON.stringify(target)} multiplier`)
        approx(ev.multipliers.baseMultiplierBonus, expectApplied ? 0.2 : 0, `Promeia bmb ${JSON.stringify(target)} bonus`)
        assert.equal(wbRow.formula.includes("+ 倍率修正 20%"), expectApplied, `Promeia whitebox formula for ${JSON.stringify(target)}`)

        const vivReq = releaseInput({
            cinemaLevel: 0,
            potentialLevel: 0,
            manualStats: manualTo600,
            manualEffects: [{
                id: "viv-bmb",
                label: "viv bmb test",
                effects: [{ id: "e-bmb", type: "fixed", stat: "baseMultiplierBonus", value: 20, mode: "flat", target }],
            }],
        })
        const { full: vivFull } = assertAllScorePathsMatch(vivReq, `Vivian bmb ${JSON.stringify(target)}`)
        const vivEv = vivFull.damage.events[0]
        const vivWb = vivEv.whiteBoxRows.find(r => r.key === "skill.releaseMultiplier")
        approx(vivEv.multipliers.anomaly, expectApplied ? 2.6 : 2.4, `Vivian bmb ${JSON.stringify(target)} multiplier`)
        assert.equal(vivWb.formula.includes("+ 倍率修正 20%"), expectApplied, `Vivian whitebox formula for ${JSON.stringify(target)}`)
    }
}

// 5. Potential Vision P0-P6 full progression, shared stackGroup, P0 isolation & P0 move accessibility
{
    // P0 & P1: zero potential values, toggling corePassive OFF at P0 changes nothing
    const p0On = calculateInCombatPanel(catalog, releaseInput({ potentialLevel: 0 }))
    const p0Off = calculateInCombatPanel(catalog, releaseInput({
        potentialLevel: 0,
        activeBuffIds: ["agent:vivian.additionalAbility", "wEngine:zzz_wiki_1277.self"],
    }))
    const p1On = calculateInCombatPanel(catalog, releaseInput({ potentialLevel: 1 }))
    approx(p0Off.damage.totalFinalDamage, p0On.damage.totalFinalDamage, "P0 description-only corePassive toggle does not change damage")
    approx(p1On.damage.totalFinalDamage, p0On.damage.totalFinalDamage, "P1 adds no numeric damage bonus over P0")
    approx(p0On.inCombat.panel.anomalyMastery, p0On.outOfCombat.panel.anomalyMastery, "P0 adds 0 in-combat mastery")
    approx(p0On.inCombat.panel.dmgBonus, 0, "P0 adds 0 team dmgBonus")

    // P0 can still manually choose P1 moves (ex_special_fluttering_frock_plunge & ex_special_noblewoman_twirl)
    for (const moveId of ["ex_special_fluttering_frock_plunge", "ex_special_noblewoman_twirl"]) {
        const p0Move = calculateInCombatPanel(catalog, releaseInput({
            potentialLevel: 0,
            event: {
                id: `p0-${moveId}`,
                kind: "direct",
                count: 1,
                stunned: true,
                critMode: "expected",
                skillRef: { agentSkillId: "vivian", categoryId: "special", moveId, rowId: "damage" },
            },
        }))
        assert.ok(p0Move.damage.totalFinalDamage > 0, `P0 should still be able to evaluate ${moveId}`)
    }

    // P2-P6 scaling verification
    const expectedMasteryPerStack = { 2: 2, 3: 3, 4: 4, 5: 5, 6: 6 }
    const expectedRelBonus = { 2: 0.20, 3: 0.31, 4: 0.42, 5: 0.53, 6: 0.65 }
    for (const pLevel of [2, 3, 4, 5, 6]) {
        const res = calculateInCombatPanel(catalog, releaseInput({ potentialLevel: pLevel, manualStats: manualTo600 }))
        approx(res.inCombat.panel.dmgBonus, 0.21, `P${pLevel} 3-stack dmgBonus = 21%`)
        approx(
            res.inCombat.panel.anomalyMastery - res.outOfCombat.panel.anomalyMastery,
            expectedMasteryPerStack[pLevel] * 3,
            `P${pLevel} 3-stack in-combat mastery = ${expectedMasteryPerStack[pLevel] * 3}`,
        )
        approx(res.outOfCombat.panel.anomalyMastery, 144, `P${pLevel} out-of-combat mastery remains 144`)
        approx(res.damage.events[0].multipliers.releaseMultiplierBonus, expectedRelBonus[pLevel], `P${pLevel} releaseMultiplierBonus`)
        approx(res.damage.events[0].multipliers.anomaly, 2.4 * (1 + expectedRelBonus[pLevel]), `P${pLevel} F 600 AP Ether multiplier`)
    }

    // Shared stackGroup synchronization at P6 (0..3 stacks)
    for (const stacks of [0, 1, 2, 3]) {
        const res = calculateInCombatPanel(catalog, releaseInput({
            potentialLevel: 6,
            runtimeInputs: {
                "agent:vivian.corePassive": {
                    effects: { "vivian-potential-featherbloom-team-dmg": { stacks } },
                },
            },
        }))
        approx(res.inCombat.panel.dmgBonus, stacks * 0.07, `P6 shared stackGroup ${stacks} stacks dmgBonus`)
        approx(res.inCombat.panel.anomalyMastery - res.outOfCombat.panel.anomalyMastery, stacks * 6, `P6 shared stackGroup ${stacks} stacks mastery`)
    }

    // P6 +15% Disorder bonus ONLY hits Disorder (not attribute anomaly, not release, not direct)
    const p0Disorder = calculateInCombatPanel(catalog, releaseInput({
        potentialLevel: 0,
        event: { id: "d1", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", elapsedSeconds: 1, count: 1, stunned: false },
    }))
    const p6Disorder = calculateInCombatPanel(catalog, releaseInput({
        potentialLevel: 6,
        runtimeInputs: { "agent:vivian.corePassive": { effects: { "vivian-potential-featherbloom-team-dmg": { stacks: 0 } } } },
        event: { id: "d1", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", elapsedSeconds: 1, count: 1, stunned: false },
    }))
    approx(p6Disorder.damage.events[0].multipliers.disorderDamage - p0Disorder.damage.events[0].multipliers.disorderDamage, 0.15, "P6 adds +15% disorderDamageBonus")
    const p6Attr = calculateInCombatPanel(catalog, releaseInput({
        potentialLevel: 6,
        runtimeInputs: { "agent:vivian.corePassive": { effects: { "vivian-potential-featherbloom-team-dmg": { stacks: 0 } } } },
        event: { id: "a1", kind: "anomaly", settlementType: "attribute", anomalyEffect: "corruption", count: 1, stunned: false },
    }))
    approx(p6Attr.damage.events[0].multipliers.attributeAnomalyDamage, 1.12, "P6 must NOT add +15% disorder bonus or +65% release bonus to attribute anomaly")
    assert.equal(p6Attr.damage.events[0].multipliers.releaseMultiplierBonus, undefined)
}

// 6. C2 & Potential isolation on non-release events; C4 guaranteed crit ONLY on 悬落/坠袭/落羽生花 direct hits
{
    for (const event of [
        { id: "norm-corr", kind: "anomaly", settlementType: "attribute", anomalyEffect: "corruption", count: 1, stunned: false },
        { id: "norm-dis", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", elapsedSeconds: 1, count: 1, stunned: false },
    ]) {
        const withoutC2 = calculateInCombatPanel(catalog, releaseInput({
            cinemaLevel: 2,
            potentialLevel: 0,
            activeBuffIds: ["agent:vivian.additionalAbility", "wEngine:zzz_wiki_1277.self"],
            event,
        }))
        const withC2 = calculateInCombatPanel(catalog, releaseInput({
            cinemaLevel: 2,
            potentialLevel: 0,
            activeBuffIds: ["agent:vivian.additionalAbility", "wEngine:zzz_wiki_1277.self", "agent:vivian.cinema.2"],
            event,
        }))
        approx(withC2.damage.totalFinalDamage, withoutC2.damage.totalFinalDamage, `C2 release buffs must not leak into ${event.settlementType}`)
    }

    // C4 guaranteed crit: 悬落 / 坠袭 / 落羽生花 => expected === crit; 堇花悼亡 / 飞鸟鸣颂 / 面板暴击 => unchanged (5%)
    const directMove = (categoryId, moveId, critMode) => ({
        id: `${moveId}-${critMode}`,
        kind: "direct",
        count: 1,
        stunned: true,
        critMode,
        skillRef: { agentSkillId: "vivian", categoryId, moveId, rowId: "damage" },
    })
    for (const [catId, moveId] of [
        ["basic", "basic_fluttering_frock_suspension"],
        ["special", "ex_special_fluttering_frock_plunge"],
        ["basic", "basic_featherbloom"],
    ]) {
        const expRes = calculateInCombatPanel(catalog, releaseInput({
            cinemaLevel: 4,
            potentialLevel: 6,
            event: directMove(catId, moveId, "expected"),
        }))
        const critRes = calculateInCombatPanel(catalog, releaseInput({
            cinemaLevel: 4,
            potentialLevel: 6,
            event: directMove(catId, moveId, "crit"),
        }))
        approx(expRes.inCombat.panel.critRate, 0.05, `C4 must not raise panel critRate (${moveId})`)
        approx(expRes.damage.totalFinalDamage, critRes.damage.totalFinalDamage, `C4 ${moveId} expected must equal guaranteed crit`)
    }
    for (const [catId, moveId] of [
        ["special", "ex_special_violet_requiem"],
        ["chain", "ultimate_soaring_birds_song"],
    ]) {
        const expRes = calculateInCombatPanel(catalog, releaseInput({
            cinemaLevel: 4,
            potentialLevel: 6,
            event: directMove(catId, moveId, "expected"),
        }))
        const critRes = calculateInCombatPanel(catalog, releaseInput({
            cinemaLevel: 4,
            potentialLevel: 6,
            event: directMove(catId, moveId, "crit"),
        }))
        assert.ok(expRes.damage.totalFinalDamage < critRes.damage.totalFinalDamage * 0.8, `C4 guaranteed crit must NOT apply to ${moveId}`)
    }
    const c4Atk = calculateInCombatPanel(catalog, releaseInput({
        cinemaLevel: 4,
        potentialLevel: 0,
        activeBuffIds: ["agent:vivian.additionalAbility", "wEngine:zzz_wiki_1277.self", "agent:vivian.cinema.4"],
    }))
    approx(c4Atk.inCombat.panel.atk, c4Atk.outOfCombat.panel.atk * 1.12, "C4 +12% outOfCombat ATK")
    const c6Ether = calculateInCombatPanel(catalog, releaseInput({
        cinemaLevel: 6,
        potentialLevel: 0,
        activeBuffIds: ["agent:vivian.additionalAbility", "wEngine:zzz_wiki_1277.self", "agent:vivian.cinema.6"],
    }))
    approx(c6Ether.damage.events[0].multipliers.dmg, 1.4, "C6 +40% Ether DMG")
}

// 7. Frozen external anomaly source (e.g., Jane Doe Physical) with C0/C2/C6 + P0/P6
{
    const extSourcePanel = { atk: 2600, anomalyProficiency: 420, penRatio: 0, penFlat: 0, dmgBonus: 0.3, physicalDmg: 0.3 }
    const snapshot = createAnomalySourceSnapshot({
        agentId: "jane_doe",
        outOfCombatPanel: extSourcePanel,
        inCombatPanel: extSourcePanel,
    })
    const runExt = (cinemaLevel, potentialLevel, profileId) => calculateInCombatPanel(catalog, releaseInput({
        cinemaLevel,
        potentialLevel,
        manualStats: manualTo600,
        event: {
            id: "ext-phys-release",
            kind: "anomaly",
            settlementType: "release",
            anomalyEffect: "assault",
            count: 1,
            stunned: true,
            triggerActorRef: { agentId: "vivian", profileId },
            anomalySource: { actorRef: { agentId: "jane_doe" }, snapshot },
        },
    }))
    const extC0P0 = runExt(0, 0, "core_passive")
    const extC0P6 = runExt(0, 6, "core_passive")
    const extC6P6Five = runExt(6, 6, "cinema6_special_release_5")
    approx(extC0P0.damage.events[0].multipliers.anomaly, 3.24, "External Physical C0 P0 = 324%")
    approx(extC0P6.damage.events[0].multipliers.anomaly, 3.24 * 1.65, "External Physical C0 P6 = 534.6%")
    approx(extC6P6Five.damage.events[0].multipliers.anomaly, 3.24 * 1.3 * 1.65 * 5, "External Physical C6 P6 5-feather = 3474.9%")
    approx(extC0P6.damage.totalFinalDamage / extC0P0.damage.totalFinalDamage, 1.65, "External Physical P6/P0 = 1.65x (frozen source keeps its own dmgBonus)")
    approx(extC0P0.damage.events[0].panelSnapshot.atk, 2600, "External source ATK remains frozen")
}

// 8. Dynamic out-of-combat requirement fallback safety check & optimizer metadata
{
    const conditionalInput = releaseInput({
        cinemaLevel: 2,
        potentialLevel: 6,
        manualEffects: [{
            id: "vivian-release-dynamic-out-of-combat-requirement",
            label: "Dynamic out-of-combat requirement regression",
            effects: [{
                id: "vivian-release-dynamic-out-of-combat-dmg",
                type: "fixed",
                stat: "dmgBonus",
                value: 10,
                mode: "flat",
                requirement: { outOfCombatStat: { stat: "atk", min: 0 } },
            }],
        }],
    })
    const conditionalFull = calculateInCombatPanel(catalog, conditionalInput)
    const conditionalDense = createInCombatPanelCalculator(catalog, conditionalInput).compileDensePanelScoreTarget({
        statIds: [],
        setIds: [],
        setIndexById: new Map(),
    })
    assert.ok(conditionalDense)
    const conditionalFixed = conditionalDense.compileForSetCounts(new Int16Array())
    assert.equal(conditionalFixed.releaseIntervalBound, false)
    approx(conditionalFixed.scoreScalar(new Float64Array()).finalDamage, conditionalFull.damage.totalFinalDamage, "Dense fallback preserves Vivian damage")

    const meta = createInCombatPanelCalculator(catalog, releaseInput({ cinemaLevel: 2, potentialLevel: 6 })).optimizerStatMetadata()
    assert.equal(meta.requiresReleaseIntervalBound, true)
    assert.equal(meta.strictMonotonic, false)
    for (const stat of ["anomalyProficiency", "anomalyProficiencyFlat", "atkFlat", "atkPct", "etherDmg", "penRatio"]) {
        assert.ok(meta.relevantStatIds.includes(stat), `optimizer should retain ${stat}`)
    }
}

// 9. Strict optimizer Top 10 parity against independent exhaustive enumeration (C0 P0, C0 P6, C2 P6, C6 P6 5-feather)
function optimizerDisc(id, partition, mainStat, { setId = "phaethons_melody", subStats = [] } = {}) {
    return {
        id,
        ownerId: "default",
        setId,
        partition,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat,
        subStats,
        source: { type: "test", sequence: partition },
    }
}

const optimizerMainStatBySlot = {
    1: { stat: "hpFlat", value: 2200, mode: "flat" },
    2: { stat: "atkFlat", value: 316, mode: "flat" },
    3: { stat: "defFlat", value: 184, mode: "flat" },
    4: { stat: "anomalyProficiency", value: 92, mode: "flat" },
    5: { stat: "etherDmg", value: 30, mode: "flat" },
    6: { stat: "anomalyMastery", value: 30, mode: "pct" },
}
const strictOptimizerStore = {
    currentOwnerId: "default",
    driveDiscs: ["phaethons_melody", "swing_jazz"].flatMap((setId, setIndex) =>
        Array.from({ length: 6 }, (_, slotIndex) => {
            const slot = slotIndex + 1
            return [
                optimizerDisc(`${setId}-${slot}-strong`, slot, optimizerMainStatBySlot[slot], {
                    setId,
                    subStats: slot === 4
                        ? [
                            { stat: "atkPct", value: 8.4 + setIndex + slot / 10, mode: "pct" },
                            { stat: "penFlat", value: 9 + slot, mode: "flat" },
                        ]
                        : [
                            { stat: "anomalyProficiency", value: 18 + setIndex + slot, mode: "flat" },
                            { stat: "atkPct", value: 5.4 + slot / 10, mode: "pct" },
                        ],
                }),
                optimizerDisc(`${setId}-${slot}-weak`, slot, optimizerMainStatBySlot[slot], {
                    setId,
                    subStats: [
                        { stat: "defPct", value: 4.8 + slot / 10, mode: "pct" },
                        { stat: "hpPct", value: 4.8 + setIndex, mode: "pct" },
                    ],
                }),
            ]
        }).flat(),
    ),
}

function strictResultIds(result) {
    return result.results.map(item => ({
        fourPieceSetId: item.fourPieceSetId,
        driveDiscIds: item.driveDiscs.map(disc => disc.id),
    }))
}

for (const scenario of [
    { label: "C0 P0 fixed 4+2", cinemaLevel: 0, potentialLevel: 0, profileId: "core_passive", autoTwoPiece: false },
    { label: "C0 P6 fixed 4+2", cinemaLevel: 0, potentialLevel: 6, profileId: "core_passive", autoTwoPiece: false },
    { label: "C2 P6 auto extra 2pc", cinemaLevel: 2, potentialLevel: 6, profileId: "core_passive", autoTwoPiece: true },
    { label: "C6 P6 5-feather auto extra 2pc", cinemaLevel: 6, potentialLevel: 6, profileId: "cinema6_special_release_5", autoTwoPiece: true },
]) {
    const buildOptReq = algorithm => ({
        ...releaseInput({
            cinemaLevel: scenario.cinemaLevel,
            potentialLevel: scenario.potentialLevel,
            eventOverrides: { profileId: scenario.profileId },
        }),
        settings: {
            objective: "damage",
            algorithm,
            fourPieceSetIds: ["phaethons_melody"],
            twoPieceSetIds: scenario.autoTwoPiece ? [] : ["swing_jazz"],
            mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
            minimums: {},
            disableParallel: true,
        },
    })
    const superBound = optimizeDriveDiscs(catalog, strictOptimizerStore, buildOptReq("exact-super-bound"))
    const legacy = optimizeDriveDiscs(catalog, strictOptimizerStore, buildOptReq("exact-legacy"))
    assert.equal(superBound.results.length, 10, `${scenario.label}: Top 10`)
    assert.deepEqual(strictResultIds(superBound), strictResultIds(legacy), `${scenario.label}: Top 10 IDs/order match legacy`)
    assert.deepEqual(
        superBound.results.map(item => Number(item.score.toFixed(6))),
        legacy.results.map(item => Number(item.score.toFixed(6))),
        `${scenario.label}: Top 10 scores match legacy`,
    )
    assert.equal(superBound.metrics.strictExact, true)
    assert.equal(superBound.metrics.releaseIntervalBoundEnabled, true)
    assert.ok(Number(superBound.metrics.prunedBySuperBound ?? 0) > 0, `${scenario.label}: prunes combinations`)
    assert.equal(
        Number(superBound.metrics.scoredCombinationCount ?? 0) + Number(superBound.metrics.prunedBySuperBound ?? 0),
        Number(superBound.metrics.estimatedCombinationCount ?? 0),
        `${scenario.label}: scored + pruned === estimated`,
    )
    // Verify Top 1 score against independent full calculateInCombatPanel
    const top1 = superBound.results[0]
    const baseReq = buildOptReq("exact-super-bound")
    const fullTop1 = calculateInCombatPanel(catalog, {
        ...baseReq,
        combatBuffs: {
            ...baseReq.combatBuffs,
            activeBuffIds: [...baseReq.combatBuffs.activeBuffIds, `driveDisc4pc:${top1.fourPieceSetId}.self`],
        },
        driveDiscs: top1.driveDiscs,
    })
    approx(top1.score, fullTop1.damage.totalFinalDamage, `${scenario.label}: Top 1 full parity`, 1e-7)
}

console.log("Vivian Plan B (fixed multiplier, P0-P6, C4/C6, skills, whitebox counterexamples & strict optimizer) tests passed")
