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
const agent = catalog.agentsMap.get("youye")
const skills = catalog.agentSkillsMap.get("youye")
const signature = catalog.wEnginesMap.get("zzz_wiki_1463")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/youye-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
const defaultActiveBuffIds = [
    "agent:youye.corePassive",
    "agent:youye.additionalAbility",
    "wEngine:zzz_wiki_1463.self",
    "wEngine:zzz_wiki_1463.team",
]

const defaultTarget = {
    defense: 952.8,
    levelCoefficient: 794,
    stunMultiplierPercent: 150,
    resistanceByElement: { physical: 20, ether: 20, fire: 0, ice: 0, electric: 0, wind: 0 },
}

function buildInput(overrides = {}) {
    const base = {
        agentId: "youye",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1463",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            runtimeInputs: {},
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { ...baseSkillLevels },
            target: defaultTarget,
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, overrides.cinemaLevel ?? 0, overrides.potentialLevel ?? 0).events,
        },
    }
    return {
        ...base,
        ...overrides,
        combatBuffs: {
            ...base.combatBuffs,
            ...(overrides.combatBuffs ?? {}),
        },
        damage: {
            ...base.damage,
            ...(overrides.damage ?? {}),
        },
    }
}

function calc(overrides = {}) {
    return calculateInCombatPanel(catalog, buildInput(overrides))
}

function skillEvent(categoryId, moveId, rowId = "damage", extra = {}) {
    return {
        id: `${moveId}_${rowId}_${extra.stunned === false ? "out" : "stun"}`,
        kind: "direct",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "youye", categoryId, moveId, rowId },
        ...extra,
    }
}

function anomalyEvent(extra = {}) {
    return {
        id: extra.id ?? "anomaly_event",
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "assault",
        anomalyVariant: "normal",
        procCount: 1,
        count: 1,
        stunned: true,
        critMode: "expected",
        damageElement: "physical",
        ...extra,
    }
}

// 1. Catalog presence, visibility, recommendations, signature link, preserved teammate IDs & maintenance validation roundtrip
assert.ok(agent, "youye must exist in agents catalog")
assert.ok(skills, "youye must exist in agent skills catalog")
assert.ok(signature, "Metanukimorphosis (zzz_wiki_1463) must exist in w-engines catalog")
assert.ok(agent.hidden !== true, "youye must be visible in workbench and optimizer")
assert.equal(agent.specialty, "support", "youye specialty must be support")
assert.equal(agent.attribute, "physical", "youye attribute must be physical")
assert.equal(agent.images.portrait, "/assets/agents/youye-17d6b3fb.webp", "youye portrait path must match generated webp asset")
assert.equal(agent.images.icon, undefined, "youye agent entry must not duplicate images.icon")
assert.equal(agent.defaultTeammates, undefined, "youye must not preset default teammates")
assert.equal(agent.skillGroups, undefined, "youye default custom axis omits agent-level skillGroups")
assert.deepEqual(
    agent.preferredDriveDiscs.defaultSetIds,
    ["moonlight_lullaby"],
    "youye recommended 4pc set is Moonlight Lullaby",
)
assert.deepEqual(
    agent.preferredDriveDiscs.defaultTwoPieceSetIds,
    ["phaethons_melody"],
    "youye recommended 2pc set is Phaethon's Melody",
)
assert.deepEqual(
    agent.preferredDriveDiscs.mainStatLimits,
    {
        4: [],
        5: [],
        6: ["anomalyMastery"],
    },
    "youye only restricts slot 6 to anomaly mastery",
)
assert.deepEqual(
    agent.preferredDriveDiscs.optimizationPriorities,
    [
        {
            type: "reach",
            stat: "atk",
            targetSource: { kind: "mechanismCap", mechanismId: "tanuki_wish" },
        },
        { type: "output" },
    ],
    "youye recommended optimizationPriorities reach Tanuki Wish ATK cap then maximize output",
)
assert.equal(signature.relatedAgentId, "youye", "Metanukimorphosis (zzz_wiki_1463) must link relatedAgentId to youye")
for (const buff of agent.combatBuffs.cinemaBuffs ?? []) {
    assert.notEqual(buff.defaultChecked, true, `cinema ${buff.cinemaLevel} buff must not set defaultChecked: true`)
}

const youyeTeammateBuffIds = [
    "buff_883a921c63",
    "youye.additional_ability.anomaly_damage_bonus",
    "youye.cinema_1.amplify_additional_ability",
    "buff_8857e98214",
    "youye.cinema_6.disorder_multiplier_bonus",
]
const youyeTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "youye")
assert.ok(youyeTeammateGroup, "youye teammate group must exist")
assert.deepEqual(
    youyeTeammateGroup.buffs.map(buff => buff.id),
    youyeTeammateBuffIds,
    "Existing Youye teammate buff IDs (including legacy hash IDs) must remain intact",
)
assert.equal(youyeTeammateGroup.images.icon, agent.images.portrait, "Youye teammate icon must reuse the agent portrait")
for (const buff of youyeTeammateGroup.buffs) {
    for (const effect of buff.effects) {
        assert.deepEqual(effect.requirement?.excludedAgentIds, ["youye"], `${buff.id}/${effect.id} must exclude youye as main agent`)
    }
}

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}
assert.deepEqual(
    cleanMaintenanceItem("agents", structuredClone(agent), catalog).defaultCalculationConfig,
    agent.defaultCalculationConfig,
    "maintenance save roundtrip must preserve youye defaultCalculationConfig",
)

// 2. Verify all 17 moves / 42 rows / 16 levels match pinned source fixture verbatim + 4 HoYoWiki diffs + followUp tag + no {CAL:...}
assert.equal(fixture.corePassiveScaling.length, 7, "fixture corePassiveScaling must cover levels 1..7")
assert.equal(fixture.hoYoWikiKnownTypos.length, 4, "fixture must record all 4 HoYoWiki substantial diffs/typos")
assert.equal(fixture.hoYoWikiDisplayTruncations.length, 0, "fixture has 0 display truncations")

let checkedMoves = 0
let checkedRows = 0
for (const [moveId, moveFixture] of Object.entries(fixture.skills)) {
    const category = skills.categories.find(item => item.id === moveFixture.categoryId)
    assert.ok(category, `missing category ${moveFixture.categoryId}`)
    const move = category.moves.find(item => item.id === moveId)
    assert.ok(move, `missing move ${moveFixture.categoryId}.${moveId}`)
    assert.equal(move.skillType, moveFixture.skillType, `${moveId} skillType`)
    assert.deepEqual(move.skillTags ?? [], moveFixture.skillTags, `${moveId} skillTags`)
    assert.equal(move.damageElement, moveFixture.damageElement, `${moveId} damageElement`)
    assert.doesNotMatch(move.description?.zhCN ?? "", /\{CAL:/, `${moveId} description must not keep {CAL:...} placeholder`)
    checkedMoves += 1
    for (const [rowId, rowFixture] of Object.entries(moveFixture.rows)) {
        const row = move.rows.find(item => item.id === rowId)
        assert.ok(row, `missing row ${moveId}.${rowId}`)
        assert.equal(row.kind, rowFixture.kind, `${moveId}.${rowId} kind`)
        assert.deepEqual(row.values, rowFixture.values, `${moveId}.${rowId} values`)
        checkedRows += 1
    }
}
assert.equal(checkedMoves, 17, "Youye skill catalog must contain 17 moves")
assert.equal(checkedRows, 42, "Youye skill catalog must contain 42 rows")

const moveOf = (categoryId, moveId) => skills.categories
    .find(c => c.id === categoryId).moves
    .find(m => m.id === moveId)
const moveRow = (categoryId, moveId, rowId) => moveOf(categoryId, moveId).rows.find(r => r.id === rowId)

assert.equal(moveRow("dodge", "dodge_counter_payback_time", "damage").values[5], 402.9, "Dodge Counter damage L6 uses Nanoka 402.9% over wiki 402.8%")
assert.equal(moveRow("assist", "assist_followup_have_a_cookie", "damage").values[4], 401.5, "Assist follow-up damage L5 uses Nanoka 401.5% over wiki 401.4%")
assert.equal(moveRow("assist", "assist_followup_have_a_cookie", "daze").values[5], 308.9, "Assist follow-up daze L6 uses Nanoka 308.9% over wiki 320.4%")
assert.equal(moveRow("assist", "assist_followup_have_a_cookie", "daze").values[13], 400.9, "Assist follow-up daze L14 uses Nanoka 400.9% over wiki 400.8%")
assert.deepEqual(moveOf("basic", "basic_hard_candy_shot").skillTags, ["followUp"], "basic_hard_candy_shot must carry followUp tag")

// 3. Core skill none..F 7-step scaling (anomalyMasteryFlat base panel addition + atkBase + tanukiWishAtkCap)
const coreExpected = [
    ["none", 683, 88, 600],
    ["A", 683, 100, 700],
    ["B", 708, 100, 800],
    ["C", 708, 112, 900],
    ["D", 733, 112, 1000],
    ["E", 733, 124, 1100],
    ["F", 758, 124, 1200],
]
for (const [coreLevel, agentAtkBase, baseAm, atkCap] of coreExpected) {
    const outOnly = calc({
        coreSkillLevel: coreLevel,
        combatBuffs: { activeBuffIds: [] },
        damage: { events: [] },
    })
    approx(outOnly.outOfCombat.panel.hp, 8829, `Core ${coreLevel} HP`)
    approx(outOnly.outOfCombat.panel.def, 612, `Core ${coreLevel} DEF`)
    approx(outOnly.outOfCombat.panel.atk, agentAtkBase + 713, `Core ${coreLevel} ATK (+713 R1 sig)`)
    approx(outOnly.outOfCombat.panel.anomalyMastery, baseAm, `Core ${coreLevel} AM (base + core anomalyMasteryFlat)`)
    approx(outOnly.outOfCombat.panel.anomalyProficiency, 93, `Core ${coreLevel} AP`)
    approx(outOnly.outOfCombat.panel.critRate, 0.05, `Core ${coreLevel} CRIT Rate`)
    approx(outOnly.outOfCombat.panel.critDmg, 0.50, `Core ${coreLevel} CRIT DMG`)
    approx(outOnly.outOfCombat.panel.energyRegen, 1.2 * 1.6, `Core ${coreLevel} ER (+60% from R1 sig)`)

    // Verify core scaling cap using high flat ATK disc (+1600 -> > 3000 initial ATK)
    const capRes = calc({
        coreSkillLevel: coreLevel,
        driveDiscs: [{ setId: "none", partition: 2, mainStat: { stat: "atkFlat", value: 1600, mode: "flat" } }],
        combatBuffs: { activeBuffIds: ["agent:youye.corePassive"] },
        damage: { events: [] },
    })
    approx(capRes.inCombat.panel.atk, capRes.outOfCombat.panel.atk + atkCap, `Core ${coreLevel} Tanuki Wish cap = ${atkCap}`)
    approx(capRes.inCombat.panel.dmgBonus, 0.15, `Core ${coreLevel} Tanuki Wish dmgBonus = 15%`)
}

// Verify core anomalyMasteryFlat enters base AM BEFORE AM% multiplication (slot-6 30% + Phaethon's Melody 2pc 8% = 38%)
{
    const amDiscs = [
        { setId: "phaethons_melody", partition: 1, mainStat: { stat: "hpFlat", value: 2200, mode: "flat" } },
        { setId: "phaethons_melody", partition: 6, mainStat: { stat: "anomalyMastery", value: 30, mode: "pct" } },
    ]
    const amNoBuff = calc({ driveDiscs: amDiscs, combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(amNoBuff.outOfCombat.panel.anomalyMastery, 124 * 1.38, "Core F AM * (1 + 30% + 8%) = 171.12")
    approx(amNoBuff.outOfCombat.panel.anomalyMastery, 171.12, "Core F AM exact 171.12")

    // With R1 sig selfBuff (+30 flat AM in combat), in-combat AM reaches 201.12 while out-of-combat remains 171.12
    const amWithSigAndAdditional = calc({
        driveDiscs: amDiscs,
        combatBuffs: { activeBuffIds: ["agent:youye.additionalAbility", "wEngine:zzz_wiki_1463.self"] },
        damage: {
            events: [
                anomalyEvent({ id: "assault_am", settlementType: "attribute", anomalyEffect: "assault", damageElement: "physical" }),
                anomalyEvent({ id: "burn_disorder_am", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", damageElement: "fire", elapsedSeconds: 4 }),
            ],
        },
    })
    approx(amWithSigAndAdditional.outOfCombat.panel.anomalyMastery, 171.12, "out-of-combat AM excludes sig in-combat +30")
    approx(amWithSigAndAdditional.inCombat.panel.anomalyMastery, 201.12, "in-combat AM includes sig +30")
    // Current model reads outOfCombatStat anomalyMastery -> clamp((171.12 - 100) * 0.2, 0, 20) = 14.224%
    approx(amWithSigAndAdditional.damage.events[0].multipliers.anomalyDamage, 1 + 0.14224, "Additional ability assault bonus from out-of-combat AM 171.12")
    approx(amWithSigAndAdditional.damage.events[1].multipliers.disorderDamage, 1 + 0.14224, "Additional ability disorder bonus from out-of-combat AM 171.12")
}

// Verify Core F Tanuki Wish ATK boundaries (2999 -> +1199.6, 3000 -> +1200, 3050 -> +1200)
// and in-combat atkPct (Hormone Punk 4pc +25%) does NOT feed back into Tanuki Wish.
for (const [flatAtk, expectedOutAtk, expectedBonus] of [
    [1528, 2999, 1199.6],
    [1529, 3000, 1200],
    [1579, 3050, 1200],
]) {
    const res = calc({
        driveDiscs: [{ setId: "none", partition: 2, mainStat: { stat: "atkFlat", value: flatAtk, mode: "flat" } }],
        combatBuffs: { activeBuffIds: ["agent:youye.corePassive"] },
        damage: { events: [] },
    })
    approx(res.outOfCombat.panel.atk, expectedOutAtk, `Out-of-combat ATK flat=${flatAtk}`)
    approx(res.inCombat.panel.atk, expectedOutAtk + expectedBonus, `Tanuki Wish bonus at ATK=${expectedOutAtk}`)
}
{
    const hpDiscs = [
        { setId: "hormone_punk", partition: 1, mainStat: { stat: "hpFlat", value: 2200, mode: "flat" } },
        { setId: "hormone_punk", partition: 2, mainStat: { stat: "atkFlat", value: 316, mode: "flat" } },
        { setId: "hormone_punk", partition: 3, mainStat: { stat: "defFlat", value: 184, mode: "flat" } },
        { setId: "hormone_punk", partition: 4, mainStat: { stat: "atkPct", value: 30, mode: "pct" } },
    ]
    const withHormone = calc({
        driveDiscs: hpDiscs,
        combatBuffs: { activeBuffIds: ["agent:youye.corePassive", "driveDisc4pc:hormone_punk.self"] },
        damage: { events: [] },
    })
    // Out-of-combat: base 1471 * (1 + 0.10(2pc) + 0.30(slot4)) + 316 = 2375.4 -> floor 2375
    const outAtk = Math.floor(1471 * 1.4 + 316 + 1e-9)
    approx(withHormone.outOfCombat.panel.atk, outAtk, "Hormone Punk out-of-combat ATK floored")
    // In-combat: outAtk + 25% * outAtk (Hormone 4pc) + 0.4 * outAtk (Tanuki Wish reading outOfCombat ATK only)
    approx(withHormone.inCombat.panel.atk, outAtk + outAtk * 0.25 + outAtk * 0.4, "In-combat atkPct does not feed back into Tanuki Wish")
}

// 4. Independent hand-calculated default damage oracle, PR #159 rounding, Additional ability boundaries, Cinema 1/2/4/6 & followUp tag
{
    const baseOutAtk = 758 + 713 // 1471
    const tanukiAtk = baseOutAtk * 0.4 // 588.4
    const inAtk = baseOutAtk + tanukiAtk // 2059.4
    const critMult = 1 + 0.05 * 0.50 // 1.025
    const dmgMult0 = 1 + 0.15 // 1.15
    const defMult = 794 / (794 + 952.8)
    const resMult0 = 0.8
    const resMultC1 = 0.9

    const ultRes = calc({
        includeWhiteBox: true,
        damage: {
            events: [skillEvent("chain", "ultimate_surrender_or_prank", "damage")],
        },
    })
    assert.equal(ultRes.damage.events.length, 1, "explicit Ultimate calculation has exactly 1 event")
    const expectedDefault = inAtk * 28.864 * dmgMult0 * critMult * defMult * resMult0 * 1.5
    approx(ultRes.damage.events[0].finalDamage, expectedDefault, "Ultimate L12 at C0")
    assert.ok(Array.isArray(ultRes.damage.whiteBoxRows) && ultRes.damage.whiteBoxRows.length > 0, "ultRes must include whiteBoxRows")
    const whiteSkillRow = ultRes.damage.whiteBoxRows.find(row => row.label === "技能倍率")
    assert.ok(whiteSkillRow, "whiteBoxRows must include 技能倍率")
    assert.match(whiteSkillRow.formula ?? "", /LV12/, "技能倍率 whitebox row should reference LV12")

    // PR #159 deterministic rounding (crit vs expected display fields)
    const ev = ultRes.damage.events[0]
    assert.equal(ev.damageVariants.crit.displaySingleDamage, Math.ceil(ev.damageVariants.crit.singleDamage - 1e-9), "crit displaySingleDamage ceils")
    assert.equal(ev.damageVariants.nonCrit.displaySingleDamage, Math.ceil(ev.damageVariants.nonCrit.singleDamage - 1e-9), "nonCrit displaySingleDamage ceils")
    const critRes = calc({
        damage: {
            events: [skillEvent("chain", "ultimate_surrender_or_prank", "damage", { critMode: "crit" })],
        },
    })
    assert.equal(critRes.damage.events[0].displaySingleDamage, Math.ceil(critRes.damage.events[0].singleDamage - 1e-9), "direct crit mode displaySingleDamage")
    assert.equal(critRes.damage.displayTotalDamage, critRes.damage.events[0].displaySingleDamage, "single event displayTotalDamage matches displaySingleDamage")

    // Additional ability boundary at Core none (AM=88 -> 0%) and Core F (AM=124 -> +4.8%)
    const coreNoneAnomaly = calc({
        coreSkillLevel: "none",
        combatBuffs: { activeBuffIds: ["agent:youye.additionalAbility"] },
        damage: {
            events: [
                anomalyEvent({ id: "assault_none", settlementType: "attribute", anomalyEffect: "assault", damageElement: "physical" }),
                anomalyEvent({ id: "disorder_none", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", damageElement: "fire", elapsedSeconds: 4 }),
            ],
        },
    })
    approx(coreNoneAnomaly.damage.events[0].multipliers.anomalyDamage, 1, "AM=88 gives 0% assault bonus")
    approx(coreNoneAnomaly.damage.events[1].multipliers.disorderDamage, 1, "AM=88 gives 0% disorder bonus")

    // Cinema matrix: C1 (-10% RES + 1.3x additional ability), C2 (+15% dmgBonus), C4 (+30% ONLY on 2 assist follow-ups), C6 (+315% disorderBaseMultiplierBonus on disorder only)
    const matrixEvents = [
        skillEvent("chain", "ultimate_surrender_or_prank", "damage"),                 // 0: Ult
        skillEvent("assist", "assist_followup_have_a_cookie", "damage"),              // 1: C4 target 1
        skillEvent("assist", "assist_followup_stuffed_candy_shot", "damage"),         // 2: C4 target 2
        skillEvent("assist", "assist_quick_dessert_time", "damage"),                  // 3: Quick assist (NOT C4)
        skillEvent("basic", "basic_hard_candy_shot", "damage"),                       // 4: Follow-up basic (NOT C4, YES Shadow Harmony 2pc)
        anomalyEvent({ id: "assault", settlementType: "attribute", anomalyEffect: "assault", damageElement: "physical" }), // 5: Attribute anomaly
        anomalyEvent({ id: "burn_disorder", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", damageElement: "fire", elapsedSeconds: 4 }), // 6: Disorder
    ]
    const c6Ids = [
        ...defaultActiveBuffIds,
        "agent:youye.cinema.1",
        "agent:youye.cinema.2",
        "agent:youye.cinema.4",
        "agent:youye.cinema.6",
    ]
    const c6Res = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: c6Ids }, damage: { events: matrixEvents } })
    const c6NoAdditional = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: c6Ids.filter(id => id !== "agent:youye.additionalAbility") },
        damage: { events: matrixEvents },
    })
    const dmgMultC2 = 1 + 0.15 + 0.15 // 1.30
    approx(c6Res.damage.events[0].finalDamage, inAtk * 28.864 * dmgMultC2 * critMult * defMult * resMultC1 * 1.5, "0: C6 Ult")
    approx(c6Res.damage.events[1].multipliers.dmg, dmgMultC2 + 0.30, "1: C4 buffs assist_followup_have_a_cookie (+30%)")
    approx(c6Res.damage.events[2].multipliers.dmg, dmgMultC2 + 0.30, "2: C4 buffs assist_followup_stuffed_candy_shot (+30%)")
    approx(c6Res.damage.events[3].multipliers.dmg, dmgMultC2, "3: C4 excludes assist_quick_dessert_time")
    approx(c6Res.damage.events[4].multipliers.dmg, dmgMultC2, "4: C4 excludes basic_hard_candy_shot")
    // Additional ability at AM=124 -> 4.8%; with C1 1.3x -> 6.24% (and turning additional OFF leaves 0% extra!)
    approx(c6Res.damage.events[5].multipliers.anomalyDamage, 1 + 0.048 * 1.3, "5: C1 amplifies additional ability assault bonus (4.8% * 1.3 = 6.24%)")
    approx(c6Res.damage.events[5].multipliers.disorderBaseMultiplierBonus, 0, "5: C6 disorderBaseMultiplierBonus excludes attribute anomaly")
    approx(c6Res.damage.events[6].multipliers.disorderDamage, 1 + 0.048 * 1.3, "6: C1 amplifies additional ability disorder bonus (4.8% * 1.3 = 6.24%)")
    approx(c6Res.damage.events[6].multipliers.disorderBaseMultiplierBonus, 3.15, "6: C6 disorderBaseMultiplierBonus default 3 stacks = +315%")
    approx(c6NoAdditional.damage.events[5].multipliers.anomalyDamage, 1, "C1 amplify has no effect when additionalAbility is disabled")
    approx(c6NoAdditional.damage.events[6].multipliers.disorderDamage, 1, "C1 amplify has no effect on disorder when additionalAbility is disabled")

    // Verify C6 stack count control (0 / 1 / 3 stacks)
    for (const stacks of [0, 1, 3]) {
        const res = calc({
            cinemaLevel: 6,
            combatBuffs: {
                activeBuffIds: c6Ids,
                runtimeInputs: {
                    "agent:youye.cinema.6": {
                        effects: { "youye-c6-disorder-mult-bonus": { stacks, coverage: 1 } },
                    },
                },
            },
            damage: { events: [matrixEvents[6]] },
        })
        approx(res.damage.events[0].multipliers.disorderBaseMultiplierBonus, stacks * 1.05, `C6 ${stacks} stacks = +${stacks * 105}%`)
    }

    // Shadow Harmony 2pc (+15% followUp & dashAttack DMG) hits basic_hard_candy_shot ONLY, not Ult or assist follow-ups
    const shRes = calc({
        driveDiscs: [
            { setId: "shadow_harmony", partition: 1, mainStat: { stat: "hpFlat", value: 0, mode: "flat" } },
            { setId: "shadow_harmony", partition: 3, mainStat: { stat: "defFlat", value: 0, mode: "flat" } },
        ],
        damage: { events: matrixEvents.slice(0, 5) },
    })
    approx(shRes.damage.events[0].multipliers.dmg, 1.15, "Ult excludes Shadow Harmony 2pc")
    approx(shRes.damage.events[1].multipliers.dmg, 1.15, "assist_followup_have_a_cookie excludes Shadow Harmony 2pc")
    approx(shRes.damage.events[2].multipliers.dmg, 1.15, "assist_followup_stuffed_candy_shot excludes Shadow Harmony 2pc")
    approx(shRes.damage.events[3].multipliers.dmg, 1.15, "assist_quick_dessert_time excludes Shadow Harmony 2pc")
    approx(shRes.damage.events[4].multipliers.dmg, 1.30, "basic_hard_candy_shot receives Shadow Harmony 2pc followUp (+15%)")
}

// 5. Coexistence & anti-double-dip with Youye's existing teammate entry (compare panel/multipliers/damage, NOT activeEffects)
{
    const selfIds = [
        ...defaultActiveBuffIds,
        "agent:youye.cinema.1",
        "agent:youye.cinema.2",
        "agent:youye.cinema.6",
    ]
    const mixedEvents = [
        skillEvent("chain", "ultimate_surrender_or_prank", "damage"),
        anomalyEvent({ id: "assault", settlementType: "attribute", anomalyEffect: "assault", damageElement: "physical" }),
        anomalyEvent({ id: "burn_disorder", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", damageElement: "fire", elapsedSeconds: 4 }),
    ]
    const selfOnly = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: selfIds }, damage: { events: mixedEvents } })
    const selfPlusTeammate = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...selfIds, ...youyeTeammateBuffIds] },
        damage: { events: mixedEvents },
    })
    approx(selfPlusTeammate.inCombat.panel.atk, selfOnly.inCombat.panel.atk, "Youye main must not double-dip teammate ATK")
    approx(selfPlusTeammate.inCombat.panel.dmgBonus, selfOnly.inCombat.panel.dmgBonus, "Youye main must not double-dip teammate dmgBonus")
    approx(selfPlusTeammate.damage.events[0].multipliers.resistance, selfOnly.damage.events[0].multipliers.resistance, "Youye main must not double-dip teammate RES reduction")
    approx(selfPlusTeammate.damage.events[1].multipliers.anomalyDamage, selfOnly.damage.events[1].multipliers.anomalyDamage, "Youye main must not double-dip teammate anomaly dmg bonus")
    approx(selfPlusTeammate.damage.events[2].multipliers.disorderDamage, selfOnly.damage.events[2].multipliers.disorderDamage, "Youye main must not double-dip teammate disorder dmg bonus")
    approx(selfPlusTeammate.damage.events[2].multipliers.disorderBaseMultiplierBonus, selfOnly.damage.events[2].multipliers.disorderBaseMultiplierBonus, "Youye main must not double-dip teammate C6 disorder multiplier")
    approx(selfPlusTeammate.damage.totalFinalDamage, selfOnly.damage.totalFinalDamage, "Youye main total damage unchanged when own teammate buffs are enabled")

    // Another Anomaly main (Alice Thymefield) STILL receives all Youye teammate buffs
    const anomalyWEngineId = catalog.wEngines.find(item => item.specialty === "anomaly").id
    const aliceEvents = [
        anomalyEvent({ id: "alice_assault", settlementType: "attribute", anomalyEffect: "assault", damageElement: "physical" }),
        anomalyEvent({ id: "alice_disorder", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", damageElement: "fire", elapsedSeconds: 4 }),
    ]
    const aliceCalc = activeBuffIds => calculateInCombatPanel(catalog, {
        agentId: "alice_thymefield",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: anomalyWEngineId,
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs: {} },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, target: defaultTarget, events: aliceEvents },
    })
    const aliceBase = aliceCalc([])
    const aliceWithYouye = aliceCalc(youyeTeammateBuffIds)
    approx(aliceWithYouye.inCombat.panel.atk - aliceBase.inCombat.panel.atk, 1200, "Alice receives +1200 ATK from Youye teammate core (default 3000)")
    approx(aliceWithYouye.inCombat.panel.dmgBonus - aliceBase.inCombat.panel.dmgBonus, 0.30, "Alice receives +30% dmgBonus (+15% core +15% C2)")
    approx(aliceWithYouye.damage.events[0].multipliers.anomalyDamage - aliceBase.damage.events[0].multipliers.anomalyDamage, 0.26, "Alice receives +26% assault anomaly dmg (+20% * 1.3)")
    approx(aliceWithYouye.damage.events[1].multipliers.disorderDamage - aliceBase.damage.events[1].multipliers.disorderDamage, 0.26, "Alice receives +26% disorder dmg (+20% * 1.3)")
    approx(aliceWithYouye.damage.events[1].multipliers.disorderBaseMultiplierBonus - aliceBase.damage.events[1].multipliers.disorderBaseMultiplierBonus, 3.15, "Alice receives +315% C6 disorderBaseMultiplierBonus")
    approx(aliceWithYouye.damage.events[0].multipliers.resistance - aliceBase.damage.events[0].multipliers.resistance, 0.10, "Alice receives 10% enemyResReduction from Youye teammate C1")
}

// 6. Default calculation config resolution (0/4/6) & Scoring paths consistency (default 40s axis, standalone assault and explicit direct Ultimate)
for (const cinema of [0, 4, 6]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(resolved.mode, "custom", `C${cinema} default mode must be custom`)
    assert.equal(resolved.cinemaLevel, 0, `C${cinema} resolved base cinemaLevel stays 0`)
    assert.equal(resolved.name.zhCN, "0影甜蜜惊吓40秒＋强击", `C${cinema} default config name`)
    assert.equal(resolved.selectedEventId, "youye_default_assault", `C${cinema} selectedEventId`)
    assert.equal(resolved.events.length, 5, `C${cinema} default config has 5 events (EX, spark, hard candy, spark max, assault)`)
    const expectedRefs = [
        ["special", "ex_special_cavity_alert", "damage", 1],
        ["basic", "basic_sugar_spark", "damage", 40],
        ["basic", "basic_hard_candy_shot", "damage", 5],
        ["basic", "basic_sugar_spark_max", "damage", 5],
    ]
    expectedRefs.forEach(([categoryId, moveId, rowId, count], index) => {
        const ev = resolved.events[index]
        assert.equal(ev.kind, "direct", `C${cinema} direct event ${index} kind`)
        assert.equal(ev.count, count, `C${cinema} direct event ${index} count`)
        assert.equal(ev.stunned, false, `C${cinema} direct event ${index} non-stunned`)
        assert.equal(ev.critMode, "expected", `C${cinema} direct event ${index} critMode expected`)
        assert.deepEqual(ev.skillRef, { agentSkillId: "youye", categoryId, moveId, rowId }, `C${cinema} direct event ${index} skillRef`)
    })
    const assault = resolved.events[4]
    assert.equal(assault.id, "youye_default_assault", `C${cinema} assault event id`)
    assert.equal(assault.kind, "anomaly", `C${cinema} assault event kind`)
    assert.equal(assault.count, 1, `C${cinema} assault event count is independent weight 1`)
    assert.equal(assault.stunned, false, `C${cinema} assault event stunned=false`)
    assert.equal(assault.settlementType, "attribute", `C${cinema} assault settlementType`)
    assert.equal(assault.anomalyEffect, "assault", `C${cinema} assault anomalyEffect`)
    assert.equal(assault.anomalyVariant, "normal", `C${cinema} assault anomalyVariant normal (non-polarized)`)
    assert.equal(assault.procCount, 1, `C${cinema} assault procCount`)
    assert.equal(assault.buildupContributors, undefined, "assault does not use buildupContributors from sugar spark buildup")
}
assert.equal(agent.defaultCalculationConfig.variants, undefined, "0影 default axis extends to 6影 without variants")

// Independent hand calculation of the default 12-level 40s first-rotation fixed counts (all non-stunned)
{
    const defaultRes = calc({ includeWhiteBox: true })
    assert.equal(defaultRes.damage.events.length, 5, "default rotation has 5 events")
    const inAtk = 2059.4
    const defMult = 794 / (794 + 952.8)
    const directHand = [
        [8.423, 1],   // EX Special 小心蛀牙 L12 842.3% x1
        [0.55, 40],   // 彩糖花火 L12 55% x40
        [2.64, 5],    // 硬糖射击 L12 264% x5
        [6.16, 5],    // 彩糖花火·极 L12 616% x5
    ]
    directHand.forEach(([mult, count], index) => {
        approx(defaultRes.damage.events[index].finalDamage, inAtk * mult * 1.15 * 1.025 * defMult * 0.8 * 1.0 * count, `default direct event ${index} hand calc (unstunned)`)
    })
    const assaultEv = defaultRes.damage.events[4]
    approx(assaultEv.multipliers.stun, 1, "assault settlement ignores stun multiplier")
    approx(assaultEv.multipliers.anomalyDamage, 1.048, "assault anomalyDamage mult uses additional ability from out-of-combat AM 124 -> +4.8%")
    assert.ok(assaultEv.finalDamage > 0, "default assault deals positive damage")
    approx(
        defaultRes.damage.totalFinalDamage,
        defaultRes.damage.events.reduce((sum, ev) => sum + ev.finalDamage, 0),
        "default rotation totalFinalDamage equals sum of event finalDamage",
    )
    assert.ok(Number.isFinite(defaultRes.damage.totalFinalDamage) && defaultRes.damage.totalFinalDamage > 0, "default rotation damage is positive and finite")
    assert.ok(Array.isArray(defaultRes.damage.whiteBoxRows) && defaultRes.damage.whiteBoxRows.length > 0, "default rotation includes whiteBoxRows")

    // Explicit single-assault-only check preserves the prior single Physical Assault mechanic coverage
    const explicitSingleAssault = calc({
        includeWhiteBox: true,
        damage: { events: [anomalyEvent({ id: "explicit_single_assault", stunned: false })] },
    })
    assert.equal(explicitSingleAssault.damage.events.length, 1, "explicit single assault has 1 event")
    approx(explicitSingleAssault.damage.events[0].finalDamage, assaultEv.finalDamage, "default assault event matches standalone non-stunned assault settlement")
    assert.ok(Array.isArray(explicitSingleAssault.damage.whiteBoxRows) && explicitSingleAssault.damage.whiteBoxRows.length > 0, "explicit single assault includes whiteBoxRows")
}

const statIds = [
    "hpFlat",
    "atkPct",
    "atkFlat",
    "defFlat",
    "physicalDmg",
    "penRatio",
    "penFlat",
    "critRate",
    "critDmg",
    "energyRegen",
    "anomalyMastery",
    "anomalyProficiency",
]
const sampleValues = [2200, 12, 316, 184, 30, 0, 18, 16.8, 48, 0, 30, 27]
const sampleDiscs = [
    { partition: 1, setId: "moonlight_lullaby", mainStat: { stat: "hpFlat", value: 2200, mode: "flat" }, subStats: [{ stat: "atkPct", value: 12, mode: "pct" }] },
    { partition: 2, setId: "moonlight_lullaby", mainStat: { stat: "atkFlat", value: 316, mode: "flat" }, subStats: [{ stat: "critRate", value: 16.8, mode: "flat" }] },
    { partition: 3, setId: "moonlight_lullaby", mainStat: { stat: "defFlat", value: 184, mode: "flat" }, subStats: [{ stat: "penFlat", value: 18, mode: "flat" }] },
    { partition: 4, setId: "moonlight_lullaby", mainStat: { stat: "critDmg", value: 48, mode: "flat" } },
    { partition: 5, setId: "phaethons_melody", mainStat: { stat: "physicalDmg", value: 30, mode: "flat" } },
    { partition: 6, setId: "phaethons_melody", mainStat: { stat: "anomalyMastery", value: 30, mode: "pct" }, subStats: [{ stat: "anomalyProficiency", value: 27, mode: "flat" }] },
]
for (const [label, cinemaLevel, coreOn, additionalOn, extraBuffs] of [
    ["C0 core+additional ON", 0, true, true, []],
    ["C0 core OFF + additional ON", 0, false, true, []],
    ["C6 core+additional ON", 6, true, true, ["agent:youye.cinema.1", "agent:youye.cinema.2", "agent:youye.cinema.6"]],
    ["C0 core+additional OFF (dense-ready)", 0, false, false, []],
    ["C6 core+additional OFF (dense-ready)", 6, false, false, ["agent:youye.cinema.1", "agent:youye.cinema.2", "agent:youye.cinema.6"]],
]) {
    const activeBuffIds = [
        ...(coreOn ? ["agent:youye.corePassive"] : []),
        ...(additionalOn ? ["agent:youye.additionalAbility"] : []),
        "wEngine:zzz_wiki_1463.self",
        "wEngine:zzz_wiki_1463.team",
        ...extraBuffs,
        "driveDisc4pc:moonlight_lullaby.team",
    ]
    for (const [eventLabel, events] of [
        ["default 40s rotation", resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events],
        ["explicit single assault", [anomalyEvent({ id: "score_single_assault", stunned: false })]],
        ["direct Ultimate", [skillEvent("chain", "ultimate_surrender_or_prank", "damage")]],
    ]) {
        const caseLabel = `${label} [${eventLabel}]`
        const payload = buildInput({ cinemaLevel, combatBuffs: { activeBuffIds }, damage: { events } })
        const prepared = createInCombatPanelCalculator(catalog, payload)
        const summary = new Map(statIds.map((stat, i) => [stat, sampleValues[i]]))
        const setIds = ["moonlight_lullaby", "phaethons_melody"]
        const setCounts = [4, 2]
        const sets = new Map([["moonlight_lullaby", 4], ["phaethons_melody", 2]])
        const setIndexById = new Map([["moonlight_lullaby", 0], ["phaethons_melody", 1]])

        const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: sampleDiscs })
        const truth = normal.damage.totalFinalDamage
        const white = calculateInCombatPanel(catalog, { ...payload, driveDiscs: sampleDiscs, includeWhiteBox: true })
        approx(white.damage.totalFinalDamage, truth, `${caseLabel} whiteBox`)
        approx(prepared.calculate(sampleDiscs).damage.totalFinalDamage, truth, `${caseLabel} prepared`)
        approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${caseLabel} legacy`)
        approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${caseLabel} compiled`)
        approx(prepared.scoreOnlyFromIndexedSummary(sampleValues, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${caseLabel} indexed`)

        const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
        assert.ok(dense, `${caseLabel} dense kernel compiles with monotone core/additional formulas`)
        approx(dense.scoreDense(sampleValues, setCounts).finalDamage, truth, `${caseLabel} dense`)
        const fixed = dense.compileForSetCounts(setCounts)
        approx(fixed.scoreScalar(sampleValues).finalDamage, truth, `${caseLabel} fixed`)
        approx(fixed.scoreObjectiveScalar(sampleValues).finalDamage, truth, `${caseLabel} objectiveScalar`)
        approx(fixed.scoreCombinedScalar(sampleValues).finalDamage, truth, `${caseLabel} combinedScalar`)
    }
}

// 7. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + minimums thresholds (atk: 3000, anomalyMastery: 160)
function makeYouyeInventory({ includeSlot6AtkPct = false } = {}) {
    const set4 = "moonlight_lullaby"
    const set2 = "phaethons_melody"
    const slotMains = {
        1: ["hpFlat", "hpFlat"],
        2: ["atkFlat", "atkFlat"],
        3: ["defFlat", "defFlat"],
        4: ["atkPct", "anomalyProficiency"],
        5: ["atkPct", "physicalDmg"],
        6: includeSlot6AtkPct ? ["atkPct", "anomalyMastery"] : ["anomalyMastery", "anomalyMastery"],
    }
    const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat
    const discs = []
    let seq = 1
    for (let slot = 1; slot <= 6; slot++) {
        const setId = slot <= 4 ? set4 : set2
        for (let v = 0; v < 2; v++) {
            const main = slotMains[slot][v]
            let subStats
            if (slot === 1) {
                subStats = [
                    { stat: "atkPct", value: v === 0 ? 9 : 3 },
                    { stat: "atkFlat", value: v === 0 ? 38 : 19 },
                    { stat: "anomalyProficiency", value: v === 0 ? 9 : 27 },
                ]
            } else if (slot === 2) {
                subStats = [
                    { stat: "atkPct", value: v === 0 ? 9 : 3 },
                    { stat: "hpFlat", value: 112 },
                    { stat: "anomalyProficiency", value: v === 0 ? 18 : 9 },
                ]
            } else if (slot === 3) {
                subStats = [
                    { stat: "atkPct", value: v === 0 ? 9 : 3 },
                    { stat: "atkFlat", value: v === 0 ? 38 : 19 },
                    { stat: "anomalyProficiency", value: v === 0 ? 9 : 18 },
                ]
            } else if (slot === 4) {
                subStats = main === "atkPct"
                    ? [
                        { stat: "atkFlat", value: 19 },
                        { stat: "anomalyProficiency", value: 18 },
                        { stat: "critRate", value: 2.4 },
                    ]
                    : [
                        { stat: "atkPct", value: 6 },
                        { stat: "atkFlat", value: 19 },
                        { stat: "critRate", value: 4.8 },
                    ]
            } else if (slot === 5) {
                subStats = main === "atkPct"
                    ? [
                        { stat: "atkFlat", value: 19 },
                        { stat: "anomalyProficiency", value: 18 },
                        { stat: "critDmg", value: 4.8 },
                    ]
                    : [
                        { stat: "atkPct", value: 6 },
                        { stat: "atkFlat", value: 19 },
                        { stat: "anomalyProficiency", value: 9 },
                    ]
            } else {
                subStats = [
                    { stat: main === "atkPct" ? "hpFlat" : "atkPct", value: main === "atkPct" ? 112 : (v === 0 ? 3 : 6) },
                    { stat: "atkFlat", value: v === 0 ? 19 : 38 },
                    { stat: "anomalyProficiency", value: v === 0 ? 18 : 9 },
                ]
            }
            discs.push({
                id: `yy_disc_${slot}_${v + 1}`,
                ownerId: "default",
                setId,
                partition: slot,
                rarity: "S",
                level: 15,
                maxLevel: 15,
                mainStat: { stat: main, value: maxMain[main] },
                subStats,
                source: { type: "test", sequence: seq++ },
            })
        }
    }
    return {
        version: 1,
        currentOwnerId: "default",
        owners: [{ id: "default", label: "Test" }],
        imports: [],
        driveDiscLoadouts: [],
        driveDiscs: discs,
    }
}

const smallStore = makeYouyeInventory()
const smallReq = {
    ...buildInput({
        cinemaLevel: 0,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "driveDisc4pc:moonlight_lullaby.team"],
        },
    }),
    settings: {
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
        fourPieceSetIds: agent.preferredDriveDiscs.defaultSetIds,
        twoPieceSetIds: agent.preferredDriveDiscs.defaultTwoPieceSetIds,
        mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
        topN: 10,
    },
}
function buildOracle(store, req) {
    const buckets = Array.from({ length: 6 }, (_, i) => store.driveDiscs.filter(d => d.partition === i + 1))
    const rows = []
    function enumerate(chosen) {
        if (chosen.length === 6) {
            rows.push({
                ids: chosen.map(d => d.id),
                score: calculateInCombatPanel(catalog, { ...req, driveDiscs: chosen }).damage.totalFinalDamage,
            })
            return
        }
        for (const d of buckets[chosen.length]) enumerate([...chosen, d])
    }
    enumerate([])
    rows.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    return rows
}
const oracle = buildOracle(smallStore, smallReq)

function assertMatchesOracle(result, expectedOracle, label) {
    assert.equal(result.results.length, 10, `${label}: Top 10 length`)
    result.results.forEach((entry, idx) => {
        assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), expectedOracle[idx].ids, `${label}: rank ${idx + 1} ids`)
        approx(entry.score, expectedOracle[idx].score, `${label}: rank ${idx + 1} score`)
    })
}
assertMatchesOracle(optimizeDriveDiscs(catalog, smallStore, smallReq), oracle, "default 40s axis sync exact-super-bound")
assertMatchesOracle(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, smallStore, smallReq), oracle, "default 40s axis browser-core runtime")
assertMatchesOracle(
    await optimizeDriveDiscsAsync(catalog, smallStore, {
        ...smallReq,
        settings: { ...smallReq.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    }),
    oracle,
    "default 40s axis node worker parallel",
)

// Also verify direct Ultimate objective through the optimizer
const ultReq = {
    ...smallReq,
    damage: {
        ...smallReq.damage,
        events: [skillEvent("chain", "ultimate_surrender_or_prank", "damage")],
    },
}
const ultOracle = buildOracle(smallStore, ultReq)
assertMatchesOracle(optimizeDriveDiscs(catalog, smallStore, ultReq), ultOracle, "direct Ultimate sync exact-super-bound")

// Threshold filter 1: minimums.atk = 3000 (maxes Tanuki Wish +1200 ATK at Core F)
const atkCappedResult = optimizeDriveDiscs(catalog, smallStore, {
    ...smallReq,
    settings: { ...smallReq.settings, minimums: { atk: 3000 }, topN: oracle.length },
})
assert.ok(atkCappedResult.results.length > 0 && atkCappedResult.results.length < oracle.length, "minimums.atk=3000 must filter non-trivially")
for (const entry of atkCappedResult.results) {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: discs })
    assert.ok(panel.outOfCombat.panel.atk >= 3000, `Expected out-of-combat ATK >= 3000, got ${panel.outOfCombat.panel.atk}`)
    approx(panel.inCombat.panel.atk, panel.outOfCombat.panel.atk + 1200, "Passing ATK >= 3000 maxes Tanuki Wish (+1200 ATK)")
}

// Threshold filter 2: minimums.anomalyMastery = 160 (requires slot-6 AM 30% + Phaethon's Melody 2pc 8% -> 171.12)
const amFilterStore = makeYouyeInventory({ includeSlot6AtkPct: true })
const amFilterReq = {
    ...smallReq,
    settings: {
        ...smallReq.settings,
        mainStatLimits: { 4: ["atkPct", "anomalyProficiency"], 5: ["atkPct", "physicalDmg"], 6: ["atkPct", "anomalyMastery"] },
        minimums: { anomalyMastery: 160 },
        topN: oracle.length,
    },
}
const amCappedResult = optimizeDriveDiscs(catalog, amFilterStore, amFilterReq)
assert.ok(amCappedResult.results.length > 0 && amCappedResult.results.length < oracle.length, "minimums.anomalyMastery=160 must filter non-trivially")
for (const entry of amCappedResult.results) {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => amFilterStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...amFilterReq, driveDiscs: discs })
    approx(panel.outOfCombat.panel.anomalyMastery, 171.12, "Passing anomalyMastery >= 160 keeps slot-6 AM discs (171.12)")
}

console.log("Youye: 17 moves/42 rows source check, teammate icon & exclusions, Core none-F anomalyMasteryFlat/atkBase & Tanuki Wish cap, additionalAbility AM scaling, C1/C2/C4/C6 & followUp tags, whiteBox & PR #159 rounding, anti-double-dip & Alice teammate check, default 40s non-stunned axis (EX1+spark40+hardCandy5+sparkMax5+assault1) + standalone assault & direct Ultimate scoring paths (dense compiles cleanly), and exhaustive/Node Worker/minimums (atk=3000, am=160) passed")

// 8. 4C shared mechanism links, Core level threshold fix and no 200 anomalyMastery hard gate
{
    assert.equal(agent.combatBuffs.sharedMechanisms.length, 5)
    assert.ok(agent.combatBuffs.corePassive.description.zhCN.includes("核心F需3000"), "core description distinguishes Lv1 1500 vs Core F 3000")
    assert.ok(agent.combatBuffs.additionalAbility.description.zhCN.includes("局外") && agent.combatBuffs.additionalAbility.description.zhCN.includes("待实测"), "additional ability marks out-of-combat AM convention as unverified")

    const rawCb = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
    const rawGroup = rawCb.teammates.find(g => g.id === "youye")
    assert.deepEqual(rawGroup.buffs.map(b => b.id), youyeTeammateBuffIds)
    for (const rawBuff of rawGroup.buffs) {
        assert.deepEqual(rawBuff.effects, [], `${rawBuff.id} raw effects empty (linked)`)
        assert.equal(rawBuff.mechanismRef.agentId, "youye")
    }

    // Core level 1 threshold 1500 vs Core F threshold 3000 (all seven levels verified in shared-mechanism.test.js).
    for (const [coreSkillLevel, targetOutAtk, expectedCap] of [["none", 1500, 600], ["F", 1500, 600], ["F", 3000, 1200]]) {
        const baseOut = calc({ coreSkillLevel, combatBuffs: { activeBuffIds: [] }, damage: { events: [] } }).outOfCombat.panel.atk
        const res = calc({
            coreSkillLevel,
            driveDiscs: [{ setId: "none", partition: 2, mainStat: { stat: "atkFlat", value: targetOutAtk - baseOut } }],
            combatBuffs: { activeBuffIds: ["agent:youye.corePassive"] },
            damage: { events: [] },
        })
        assert.equal(res.outOfCombat.panel.atk, targetOutAtk)
        approx(res.inCombat.panel.atk - res.outOfCombat.panel.atk, expectedCap, `Tanuki Wish at core ${coreSkillLevel} ATK ${targetOutAtk}`)
    }

    // Optimizer minimums: 160 and 171 both work (171.12 AM build passes), and default minimums never force AM >= 200.
    for (const minAm of [0, 160, 171]) {
        const filtered = optimizeDriveDiscs(catalog, smallStore, {
            ...smallReq,
            settings: { ...smallReq.settings, minimums: minAm ? { anomalyMastery: minAm } : {} },
        })
        assert.ok(filtered.results.length > 0, `minimums.anomalyMastery=${minAm} returns results without a 200 hard gate`)
        for (const entry of filtered.results) {
            const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
            const panel = calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: discs })
            assert.ok(panel.outOfCombat.panel.anomalyMastery >= minAm - 1e-9)
            assert.ok(panel.outOfCombat.panel.anomalyMastery < 200, "model never requires >=200 out-of-combat AM (171.12 max from core F + discs)")
        }
    }
    assert.equal(agent.defaultCalculationConfig.minimums?.anomalyMastery, undefined, "no default anomalyMastery minimum on calculation config")
    assert.equal(agent.preferredDriveDiscs.minimums?.anomalyMastery, undefined, "no preferredDriveDiscs anomalyMastery hard minimum")
}
