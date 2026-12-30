import assert from "node:assert/strict"
import { existsSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import { optimizeDriveDiscs } from "../backend/driveDiscOptimizer.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const wEngineId = catalog.examples.yeShunguang.input.wEngineId

function approx(actual, expected, label) {
    assert.ok(Math.abs(Number(actual) - Number(expected)) < 1e-8, `${label}: expected ${expected}, got ${actual}`)
}

function discs(setId, count) {
    return Array.from({ length: count }, (_, index) => ({
        id: `${setId}-${index + 1}`,
        setId,
        partition: index + 1,
        mainStat: { stat: "atkFlat", value: 0, mode: "flat" },
        subStats: [],
    }))
}

function skillDamage(categoryId, moveId, rowId) {
    return {
        skillRef: {
            agentSkillId: "ye_shunguang",
            categoryId,
            moveId,
            rowId,
            level: 12,
        },
        target: { defense: 953 },
    }
}

function calculate({ setId, count, activeBuffIds = [], teammateDriveDiscSetIds = [], runtimeInputs = {}, damage }) {
    return calculateInCombatPanel(catalog, {
        agentId: "ye_shunguang",
        wEngineId,
        driveDiscs: discs(setId, count),
        combatBuffs: { activeBuffIds, teammateDriveDiscSetIds, runtimeInputs },
        damage,
    }, { round: false })
}

const dawnSet = catalog.driveDiscSetsMap.get("zzz_wiki_1552")
assert.equal(dawnSet.twoPiece.effects[0].value, 15)
assert.deepEqual(dawnSet.twoPiece.effects[0].target.skillTargets, [{ kind: "skillType", skillType: "basic" }])

const basicDamage = skillDamage("basic", "quick_sword", "hit_1")
const ultimateDamage = skillDamage("chain", "ultimate_cut_delusion_open_heaven", "damage")
const dashDamage = skillDamage("dodge", "dash_shadow_rush", "damage")
const dodgeCounterDamage = skillDamage("dodge", "dodge_counter_swallow", "damage")
const onePieceBasic = calculate({ setId: dawnSet.id, count: 1, damage: basicDamage })
const twoPieceBasic = calculate({ setId: dawnSet.id, count: 2, damage: basicDamage })
const twoPieceUltimate = calculate({ setId: dawnSet.id, count: 2, damage: ultimateDamage })
const twoPieceManual = calculate({
    setId: dawnSet.id,
    count: 2,
    damage: { skillMultiplier: 100, damageElement: "physical", target: { defense: 953 } },
})
approx(onePieceBasic.damage.multipliers.directDamageBonus, 0, "one Dawn Blossom piece")
approx(twoPieceBasic.damage.multipliers.directDamageBonus, 0.15, "two Dawn Blossom pieces on Basic Attack")
approx(twoPieceUltimate.damage.multipliers.directDamageBonus, 0, "Dawn Blossom two-piece on Ultimate")
approx(twoPieceManual.damage.multipliers.directDamageBonus, 0, "Dawn Blossom two-piece on manual multiplier")
assert.ok(twoPieceBasic.inCombat.activeEffects.some(effect => effect.key === `driveDisc2pc:${dawnSet.id}`))

const prepared = createInCombatPanelCalculator(catalog, {
    agentId: "ye_shunguang",
    wEngineId,
    driveDiscs: [],
    damage: basicDamage,
})
const preparedSummary = prepared.scoreOnlyFromSummary(new Map(), new Map([[dawnSet.id, 2]]))
approx(preparedSummary.finalDamage, twoPieceBasic.damage.finalDamage, "prepared Dawn Blossom two-piece score")
const dense = prepared.compileDensePanelScoreTarget({
    statIds: [],
    setIds: [dawnSet.id],
    setIndexById: new Map([[dawnSet.id, 0]]),
})
assert.ok(dense)
const denseSummary = dense.scoreDense([], Int16Array.from([2]))
approx(denseSummary.finalDamage, twoPieceBasic.damage.finalDamage, "dense Dawn Blossom two-piece score")
const denseFixed = dense.compileForSetCounts(Int16Array.from([2])).scoreScalar([])
approx(denseFixed.finalDamage, twoPieceBasic.damage.finalDamage, "fixed dense Dawn Blossom two-piece score")

function optimizerDisc(id, setId, partition) {
    const mainStats = {
        1: { stat: "hpFlat", value: 2200, mode: "flat", label: "生命值" },
        2: { stat: "atkFlat", value: 316, mode: "flat", label: "攻击力" },
        3: { stat: "defFlat", value: 184, mode: "flat", label: "防御力" },
        4: { stat: "critRate", value: 24, mode: "pct", label: "暴击率" },
        5: { stat: "physicalDmg", value: 30, mode: "pct", label: "物理伤害加成" },
        6: { stat: "atkPct", value: 30, mode: "pct", label: "攻击力百分比" },
    }
    return {
        id,
        ownerId: "default",
        setId,
        setName: catalog.driveDiscSetsMap.get(setId)?.name?.zhCN ?? setId,
        partition,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        locked: false,
        equippedBy: null,
        mainStat: mainStats[partition],
        subStats: [],
        source: { type: "test", sequence: partition },
    }
}

const optimizerFourSetId = "woodpecker_electro"
const optimizerStore = {
    version: 1,
    owners: [{ id: "default", label: "默认用户" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: [optimizerFourSetId, dawnSet.id].flatMap(setId => (
        Array.from({ length: 6 }, (_, index) => optimizerDisc(`${setId}-${index + 1}`, setId, index + 1))
    )),
}
function optimizeDawn(damage, algorithm = "exact-super-bound") {
    return optimizeDriveDiscs(catalog, optimizerStore, {
        agentId: "ye_shunguang",
        wEngineId,
        combatBuffs: { activeBuffIds: [] },
        damage,
        settings: {
            algorithm,
            objective: "damage",
            fourPieceSetId: optimizerFourSetId,
            twoPieceSetId: dawnSet.id,
        },
    })
}
const optimizedBasic = optimizeDawn(basicDamage)
const optimizedBasicLegacy = optimizeDawn(basicDamage, "exact-legacy")
const optimizedUltimate = optimizeDawn(ultimateDamage)
assert.ok(optimizedBasic.results.length > 0, "Dawn Blossom optimizer fixture should produce results")
assert.deepEqual(
    optimizedBasic.results.map(result => result.driveDiscs.map(item => item.id).join("|")),
    optimizedBasicLegacy.results.map(result => result.driveDiscs.map(item => item.id).join("|")),
)
approx(optimizedBasic.results[0].data.damage.multipliers.directDamageBonus, 0.15, "optimizer Dawn Blossom Basic Attack bonus")
approx(optimizedUltimate.results[0].data.damage.multipliers.directDamageBonus, 0, "optimizer Dawn Blossom Ultimate exclusion")

const dawnFourPieceIds = [`driveDisc4pc:${dawnSet.id}.self`]
const dawnAttack = calculate({ setId: dawnSet.id, count: 4, activeBuffIds: dawnFourPieceIds, damage: basicDamage })
approx(dawnAttack.damage.multipliers.directDamageBonus, 0.55, "Dawn Blossom full Basic Attack bonus")
const originalSpecialty = catalog.agentsMap.get("ye_shunguang").specialty
catalog.agentsMap.get("ye_shunguang").specialty = "support"
const dawnWrongSpecialty = calculate({ setId: dawnSet.id, count: 4, activeBuffIds: dawnFourPieceIds, damage: basicDamage })
catalog.agentsMap.get("ye_shunguang").specialty = originalSpecialty
approx(dawnWrongSpecialty.damage.multipliers.directDamageBonus, 0.35, "Dawn Blossom specialty-gated bonus")

const chaosId = "chaos_jazz"
const chaosBuffIds = [`driveDisc4pc:${chaosId}.self`]
const chaosEx = calculate({ setId: chaosId, count: 4, activeBuffIds: chaosBuffIds, damage: skillDamage("special", "ex_calm_waves", "damage") })
const chaosNormal = calculate({ setId: chaosId, count: 4, activeBuffIds: chaosBuffIds, damage: skillDamage("special", "draw_blue_waves", "damage") })
approx(chaosEx.damage.multipliers.directDamageBonus, 0.2, "Chaos Jazz EX Special bonus")
approx(chaosNormal.damage.multipliers.directDamageBonus, 0, "Chaos Jazz normal Special exclusion")
approx(chaosEx.inCombat.panel.fireDmg, chaosEx.outOfCombat.panel.fireDmg + 0.15, "Chaos Jazz Fire DMG")
approx(chaosEx.inCombat.panel.electricDmg, chaosEx.outOfCombat.panel.electricDmg + 0.15, "Chaos Jazz Electric DMG")

const protoId = "proto_punk"
const proto = calculate({
    setId: protoId,
    count: 4,
    activeBuffIds: [`driveDisc4pc:${protoId}.team`],
    teammateDriveDiscSetIds: [protoId],
})
approx(proto.inCombat.buffTotals.dmgBonus, 0.15, "Proto Punk exclusive team bonus")
assert.ok(proto.inCombat.ignoredEffects.some(effect => effect.reason === "exclusiveGroup" && effect.exclusiveGroup === "proto_punk_4pc_team_dmg"))

// Give the real four-piece effect a synthetic wearer restriction without changing the catalog.
for (const [agentId, attribute, expected] of [
    ["sunbringer", "fire", 0.15],
    ["sunbringer", "ice", 0],
    ["lucy", "liaoyuan", 0],
]) {
    const set = structuredClone(catalog.driveDiscSetsMap.get(protoId))
    set.fourPiece.teamBuff.wearerRequirement = { attribute }
    const driveDiscSetsMap = new Map(catalog.driveDiscSetsMap).set(protoId, set)
    const result = calculateInCombatPanel({ ...catalog, driveDiscSetsMap }, {
        agentId,
        wEngineId,
        driveDiscs: discs(protoId, 4),
        combatBuffs: { activeBuffIds: ["driveDisc4pc:proto_punk.team"] },
    })
    approx(result.inCombat.buffTotals.dmgBonus ?? 0, expected, agentId + " wearing " + attribute + " set")
}

const astralId = "astral_voice"
const astral = calculate({
    setId: astralId,
    count: 4,
    activeBuffIds: [`driveDisc4pc:${astralId}.self`],
    runtimeInputs: {
        [`driveDisc4pc:${astralId}.self`]: {
            effects: {
                effect_astral_voice_4pc_anomaly_proficiency: { coverage: 0 },
            },
        },
    },
})
approx(astral.inCombat.panel.anomalyProficiency, astral.outOfCombat.panel.anomalyProficiency, "Astral Voice per-rule coverage")
approx(astral.inCombat.buffTotals.dmgBonus, 0.25, "Astral Voice independent DMG coverage")
const astralPartial = calculate({
    setId: astralId,
    count: 4,
    activeBuffIds: [`driveDisc4pc:${astralId}.self`],
    runtimeInputs: {
        [`driveDisc4pc:${astralId}.self`]: {
            effects: {
                effect_astral_voice_4pc_anomaly_proficiency: { coverage: 0.4 },
            },
        },
    },
})
approx(
    astralPartial.inCombat.panel.anomalyProficiency - astralPartial.outOfCombat.panel.anomalyProficiency,
    14.4,
    "Astral Voice partial per-rule coverage",
)

const shadowId = "shadow_harmony"
const shadow = calculate({
    setId: shadowId,
    count: 4,
    activeBuffIds: [`driveDisc4pc:${shadowId}.self`],
    runtimeInputs: {
        [`driveDisc4pc:${shadowId}.self`]: {
            effects: { effect_shadow_harmony_4pc_atk_pct: { stacks: 1 } },
        },
    },
})
approx(shadow.inCombat.panel.critRate - shadow.outOfCombat.panel.critRate, 0.04, "Shadow Harmony shared stacks")
approx(shadow.inCombat.panel.atk - shadow.outOfCombat.panel.atk, shadow.outOfCombat.base.atk * 0.04, "Shadow Harmony shared ATK stacks")

const expectedFourPieceRules = {
    astral_voice: 2,
    zzz_wiki_1552: 2,
    shadow_harmony: 2,
    chaos_jazz: 3,
    proto_punk: 1,
    chaotic_metal: 2,
    puffer_electro: 2,
    inferno_metal: 1,
    thunder_metal: 1,
    polar_metal: 2,
}
for (const [setId, expectedCount] of Object.entries(expectedFourPieceRules)) {
    const set = catalog.driveDiscSetsMap.get(setId)
    const rules = [
        ...(set.fourPiece?.selfBuff?.effects ?? []),
        ...(set.fourPiece?.teamBuff?.effects ?? []),
    ]
    assert.equal(rules.length, expectedCount, `${setId} modeled four-piece rule count`)
}

const puffer = catalog.driveDiscSetsMap.get("puffer_electro")
const astralRules = catalog.driveDiscSetsMap.get(astralId).fourPiece.selfBuff.effects
assert.deepEqual(astralRules.map(rule => [rule.stat, rule.value, rule.durationSeconds, rule.coverage.default]), [
    ["anomalyProficiency", 36, 8, 1],
    ["dmgBonus", 25, 18, 1],
])

const dawnRules = dawnSet.fourPiece.selfBuff.effects
assert.deepEqual(dawnRules.map(rule => [rule.stat, rule.value, rule.durationSeconds ?? null]), [
    ["dmgBonus", 20, null],
    ["dmgBonus", 20, 25],
])
assert.deepEqual(dawnRules[0].target.skillTargets, [{ kind: "skillType", skillType: "basic" }])
assert.deepEqual(dawnRules[1].requirement, { specialty: "attack" })

const shadowRules = catalog.driveDiscSetsMap.get(shadowId).fourPiece.selfBuff.effects
assert.deepEqual(shadowRules.map(rule => [
    rule.stat,
    rule.valuePerStack,
    rule.maxStacks,
    rule.defaultStacks,
    rule.durationSeconds,
    rule.stackGroup,
    rule.basis ?? null,
]), [
    ["atkPct", 4, 3, 3, 15, "shadow_harmony_stacks", "outOfCombatAtk"],
    ["critRate", 4, 3, 3, 15, "shadow_harmony_stacks", null],
])

const chaosRules = catalog.driveDiscSetsMap.get(chaosId).fourPiece.selfBuff.effects
assert.deepEqual(chaosRules.slice(0, 2).map(rule => [rule.stat, rule.value]), [["fireDmg", 15], ["electricDmg", 15]])
assert.deepEqual(chaosRules[2].target.skillTargets, [
    { kind: "skillTag", skillTag: "exSpecial" },
    { kind: "skillTag", skillTag: "assistAttack" },
])
assert.deepEqual([chaosRules[2].value, chaosRules[2].durationSeconds, chaosRules[2].cooldownSeconds], [20, 5, 7.5])

const protoSet = catalog.driveDiscSetsMap.get(protoId)
assert.equal(protoSet.fourPiece.selfBuff, null)
assert.deepEqual([
    protoSet.fourPiece.teamBuff.effects[0].stat,
    protoSet.fourPiece.teamBuff.effects[0].value,
    protoSet.fourPiece.teamBuff.effects[0].durationSeconds,
    protoSet.fourPiece.teamBuff.exclusiveGroup,
], ["dmgBonus", 15, 10, "proto_punk_4pc_team_dmg"])

const chaoticRules = catalog.driveDiscSetsMap.get("chaotic_metal").fourPiece.selfBuff.effects
assert.deepEqual([chaoticRules[0].stat, chaoticRules[0].value], ["critDmg", 20])
assert.deepEqual([
    chaoticRules[1].stat,
    chaoticRules[1].valuePerStack,
    chaoticRules[1].maxStacks,
    chaoticRules[1].defaultStacks,
    chaoticRules[1].durationSeconds,
], ["critDmg", 5.5, 6, 6, 8])

assert.deepEqual(puffer.fourPiece.selfBuff.effects[0].target.skillTargets, [{ kind: "skillType", skillType: "ultimate" }])
assert.deepEqual([
    puffer.fourPiece.selfBuff.effects[0].value,
    puffer.fourPiece.selfBuff.effects[1].stat,
    puffer.fourPiece.selfBuff.effects[1].value,
    puffer.fourPiece.selfBuff.effects[1].basis,
    puffer.fourPiece.selfBuff.effects[1].durationSeconds,
], [20, "atkPct", 15, "outOfCombatAtk", 12])

const infernoRule = catalog.driveDiscSetsMap.get("inferno_metal").fourPiece.selfBuff.effects[0]
assert.deepEqual([infernoRule.stat, infernoRule.value, infernoRule.durationSeconds, infernoRule.coverage.default], ["critRate", 28, 8, 1])
const thunderRule = catalog.driveDiscSetsMap.get("thunder_metal").fourPiece.selfBuff.effects[0]
assert.deepEqual([thunderRule.stat, thunderRule.value, thunderRule.basis, thunderRule.coverage.default], ["atkPct", 28, "outOfCombatAtk", 1])

const woodpeckerRule = catalog.driveDiscSetsMap.get("woodpecker_electro").fourPiece.selfBuff.effects[0]
assert.equal(woodpeckerRule.basis, "outOfCombatAtk")
assert.equal(woodpeckerRule.value, undefined)

const swingJazzSet = catalog.driveDiscSetsMap.get("swing_jazz")
assert.equal(swingJazzSet.fourPiece.selfBuff, null)
assert.deepEqual([
    swingJazzSet.fourPiece.teamBuff.effects[0].stat,
    swingJazzSet.fourPiece.teamBuff.effects[0].value,
    swingJazzSet.fourPiece.teamBuff.exclusiveGroup,
], ["dmgBonus", 15, "swing_jazz_4pc_team_dmg"])

const yunkuiRules = catalog.driveDiscSetsMap.get("yunkui_tales").fourPiece.selfBuff.effects
assert.equal(yunkuiRules[0].stackGroup, "yunkui_tales_4pc_stacks")
assert.equal(yunkuiRules[1].type, "stacked")
assert.equal(yunkuiRules[1].activationStacks, 3)
assert.equal(yunkuiRules[1].stackGroup, "yunkui_tales_4pc_stacks")
assert.equal(yunkuiRules[1].value, 10)

assert.deepEqual(catalog.driveDiscSetsMap.get("zzz_wiki_1907").fourPiece.teamBuff.wearerRequirement, { specialty: "defense" })
assert.deepEqual(catalog.driveDiscSetsMap.get("moonlight_lullaby").fourPiece.teamBuff.wearerRequirement, { specialty: "support" })
assert.deepEqual(catalog.driveDiscSetsMap.get("king_of_the_summit").fourPiece.teamBuff.wearerRequirement, { specialty: "stun" })

const polarId = "polar_metal"
const polarSet = catalog.driveDiscSetsMap.get(polarId)
assert.equal(polarSet.fourPiece.teamBuff, null)
assert.deepEqual(polarSet.fourPiece.selfBuff.effects.map(rule => [rule.stat, rule.value, rule.durationSeconds ?? null]), [
    ["dmgBonus", 20, null],
    ["dmgBonus", 20, 12],
])
const polarTargets = polarSet.fourPiece.selfBuff.effects.map(rule => rule.target.skillTargets)
assert.deepEqual(polarTargets[0], [
    { kind: "skillType", skillType: "basic" },
    { kind: "skillTag", skillTag: "dashAttack" },
])
assert.deepEqual(polarTargets[1], polarTargets[0])
assert.deepEqual(polarSet.fourPiece.selfBuff.effects[1].coverage, { default: 1, min: 0, max: 1, step: 0.1 })
assert.match(polarSet.fourPiece.modelingNotes.zhCN, /不由时间轴自动推导/)

const polarBuffId = `driveDisc4pc:${polarId}.self`
const polarBasic = calculate({ setId: polarId, count: 4, activeBuffIds: [polarBuffId], damage: basicDamage })
const polarDash = calculate({ setId: polarId, count: 4, activeBuffIds: [polarBuffId], damage: dashDamage })
const polarCounter = calculate({ setId: polarId, count: 4, activeBuffIds: [polarBuffId], damage: dodgeCounterDamage })
const polarThreePiece = calculate({ setId: polarId, count: 3, activeBuffIds: [polarBuffId], damage: basicDamage })
approx(polarBasic.damage.multipliers.directDamageBonus, 0.4, "Polar Metal Basic Attack full window bonus")
approx(polarDash.damage.multipliers.directDamageBonus, 0.4, "Polar Metal Dash Attack full window bonus")
approx(polarCounter.damage.multipliers.directDamageBonus, 0, "Polar Metal Dodge Counter exclusion")
approx(polarThreePiece.damage.multipliers.directDamageBonus, 0, "Polar Metal requires four pieces")
for (const [coverage, expected] of [[1, 0.4], [0.5, 0.3], [0, 0.2]]) {
    const result = calculate({
        setId: polarId,
        count: 4,
        activeBuffIds: [polarBuffId],
        runtimeInputs: {
            [polarBuffId]: {
                effects: {
                    effect_wiki_189_4pc_frozen_shatter_dmg: { coverage },
                },
            },
        },
        damage: basicDamage,
    })
    approx(result.damage.multipliers.directDamageBonus, expected, `Polar Metal trigger coverage ${coverage}`)
}

for (const setId of Object.keys(expectedFourPieceRules)) {
    const set = catalog.driveDiscSetsMap.get(setId)
    const rules = [...(set.fourPiece?.selfBuff?.effects ?? []), ...(set.fourPiece?.teamBuff?.effects ?? [])]
    for (const rule of rules.filter(item => item.condition)) {
        assert.ok(String(rule.condition).trim(), `${setId}.${rule.id} should preserve its trigger condition`)
    }
}

const thornSet = catalog.driveDiscSetsMap.get("zzz_wiki_2121")
assert.equal(thornSet.name.zhCN, "荆棘玫瑰")
assert.ok(existsSync(path.join(rootDir, "webapp", "public", thornSet.images.icon)), "Thorned Rose local icon should exist")
assert.deepEqual(thornSet.twoPiece.effects.map(rule => [rule.stat, rule.value, rule.mode]), [["defPct", 16, "pct"]])
assert.deepEqual(thornSet.fourPiece.selfBuff.effects.map(rule => [
    rule.stat,
    rule.value,
    rule.requirement?.outOfCombatStat?.min ?? null,
]), [
    ["dmgBonus", 15, null],
    ["critRate", 8, 1000],
    ["critRate", 8, 1800],
])

const thornBuffId = `driveDisc4pc:${thornSet.id}.self`
const thornCalculator = createInCombatPanelCalculator(catalog, {
    agentId: "ye_shunguang",
    wEngineId,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: [thornBuffId] },
    damage: basicDamage,
})
const thornSetCounts = new Map([[thornSet.id, 4]])
const thornBase = thornCalculator.scoreOnlyFromSummary(new Map(), thornSetCounts)
assert.ok(thornCalculator.optimizerStatMetadata().relevantStatIds.includes("defFlat"), "Thorned Rose threshold should keep flat DEF relevant")
assert.ok(thornCalculator.optimizerStatMetadata().relevantStatIds.includes("defPct"), "Thorned Rose threshold should keep percent DEF relevant")
assert.equal(thornCalculator.optimizerStatMetadata().strictMonotonic, false, "Thorned Rose threshold should disable monotonic dominance pruning")
const thornDense = thornCalculator.compileDensePanelScoreTarget({
    statIds: ["defFlat"],
    setIds: [thornSet.id],
    setIndexById: new Map([[thornSet.id, 0]]),
})
assert.ok(thornDense, "Thorned Rose should compile a dense score target")

for (const [targetDef, expectedCritRate] of [[999, 0], [1000, 0.08], [1799, 0.08], [1800, 0.16]]) {
    const defFlat = targetDef - thornBase.outOfCombatPanel.def
    const statTotals = new Map([["defFlat", defFlat]])
    const summary = thornCalculator.scoreOnlyFromSummary(statTotals, thornSetCounts)
    approx(summary.outOfCombatPanel.def, targetDef, `Thorned Rose ${targetDef} out-of-combat DEF`)
    approx(summary.panel.critRate - summary.outOfCombatPanel.critRate, expectedCritRate, `Thorned Rose ${targetDef} CRIT threshold`)

    const fullDiscs = discs(thornSet.id, 4)
    fullDiscs[0].mainStat = { stat: "defFlat", value: defFlat, mode: "flat" }
    const full = calculateInCombatPanel(catalog, {
        agentId: "ye_shunguang",
        wEngineId,
        driveDiscs: fullDiscs,
        combatBuffs: { activeBuffIds: [thornBuffId] },
        damage: basicDamage,
    }, { round: false })
    approx(full.outOfCombat.panel.def, targetDef, `Thorned Rose ${targetDef} full out-of-combat DEF`)
    approx(full.inCombat.panel.critRate - full.outOfCombat.panel.critRate, expectedCritRate, `Thorned Rose ${targetDef} full CRIT threshold`)
    approx(full.inCombat.buffTotals.dmgBonus, 0.15, `Thorned Rose ${targetDef} permanent damage bonus`)
    approx(summary.finalDamage, full.damage.finalDamage, `Thorned Rose ${targetDef} prepared score`)

    const denseSummary = thornDense.scoreDense(Float64Array.of(defFlat), Int16Array.of(4))
    approx(denseSummary.panel.critRate - summary.outOfCombatPanel.critRate, expectedCritRate, `Thorned Rose ${targetDef} dense CRIT threshold`)
    approx(denseSummary.finalDamage, full.damage.finalDamage, `Thorned Rose ${targetDef} dense score`)
    const fixedSummary = thornDense.compileForSetCounts(Int16Array.of(4)).scoreScalar(Float64Array.of(defFlat))
    approx(fixedSummary.finalDamage, full.damage.finalDamage, `Thorned Rose ${targetDef} fixed-set score`)
}

const vowSet = catalog.driveDiscSetsMap.get("zzz_wiki_2116")
assert.equal(vowSet.name.zhCN, "谶羽之誓")
assert.ok(existsSync(path.join(rootDir, "webapp", "public", vowSet.images.icon)), "Vow of the Prophetic Feather local icon should exist")
assert.deepEqual(vowSet.twoPiece.effects.map(rule => [rule.stat, rule.value]), [["anomalyProficiency", 30]])
assert.deepEqual(vowSet.fourPiece.selfBuff.effects.map(rule => [rule.stat, rule.value]), [
    ["anomalyProficiency", 50],
    ["anomalyDamageBonus", 15],
])
const vowAnomalyBonus = vowSet.fourPiece.selfBuff.effects.find(rule => rule.stat === "anomalyDamageBonus")
assert.deepEqual(vowAnomalyBonus.target, { kind: "default" })
assert.deepEqual(vowAnomalyBonus.requirement, { attribute: "lumiflux" })
assert.match(vowSet.fourPiece.effectText.zhCN, /属性异常伤害提升15%/)
assert.match(vowSet.fourPiece.modelingNotes.zhCN, /默认属性异常增伤作用域.*属性异常、异放和耀变.*队伍异常评分/)
const vowTwoPiece = calculate({ setId: vowSet.id, count: 2 })
const vowFourPiece = calculate({
    setId: vowSet.id,
    count: 4,
    activeBuffIds: [`driveDisc4pc:${vowSet.id}.self`],
    damage: {
        selectedEventId: "vow-assault",
        events: [{ id: "vow-assault", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault" }],
        target: { defense: 953, levelCoefficient: 794 },
    },
})
const vowNoSet = calculate({ setId: vowSet.id, count: 0 })
approx(vowTwoPiece.outOfCombat.panel.anomalyProficiency - vowNoSet.outOfCombat.panel.anomalyProficiency, 30, "Vow two-piece Anomaly Proficiency")
approx(vowFourPiece.inCombat.panel.anomalyProficiency - vowFourPiece.outOfCombat.panel.anomalyProficiency, 50, "Vow four-piece Anomaly Proficiency")
approx(vowFourPiece.damage.multipliers.attributeAnomalyDamage, 1, "Vow anomaly bonus must reject non-Lumiflux wearers")

// Monument of the Star (3.4): 2pc DEF +16%; 4pc CRIT Rate +12%, Fire Sharp DMG ignores 20% DEF.
const monumentId = "monument_of_the_star"
const monumentSet = catalog.driveDiscSetsMap.get(monumentId)
assert.equal(monumentSet.name.zhCN, "星之碑")
assert.ok(existsSync(path.join(rootDir, "webapp", "public", monumentSet.images.icon)), "Monument of the Star local icon should exist")
const monumentInput = {
    agentId: "sunbringer",
    wEngineId,
    coreSkillLevel: "none",
    combatBuffs: { activeBuffIds: [`driveDisc4pc:${monumentId}.self`] },
    damage: {
        target: { defense: 953, levelCoefficient: 794, resistance: 0 },
        events: [["sharp", "fire"], ["direct", "fire"], ["sharp", "electric"]]
            .map(([kind, damageElement]) => ({
                id: `${kind}-${damageElement}`,
                kind,
                damageElement,
                skillMultiplier: 100,
                critMode: "nonCrit",
            })),
    },
}
for (const pieces of [0, 2, 3, 4]) {
    const build = calculateInCombatPanel(catalog, { ...monumentInput, driveDiscs: discs(monumentId, pieces) }, { round: false })
    const initialDefense = build.outOfCombat.baseBreakdown.agent.def + build.outOfCombat.baseBreakdown.wEngine.def
    approx(build.outOfCombat.panel.def, initialDefense * (pieces >= 2 ? 1.16 : 1), `Monument of the Star DEF at ${pieces} pieces`)
    approx(build.inCombat.panel.critRate - build.outOfCombat.panel.critRate, pieces === 4 ? 0.12 : 0, `Monument of the Star CRIT Rate at ${pieces} pieces`)
    for (const event of build.damage.events) {
        const ignore = pieces === 4 && event.id === "sharp-fire" ? 0.20 : 0
        approx(event.multipliers.defense, 794 / (794 + 953 * (1 - ignore)), `Monument of the Star DEF gate: ${event.id} @ ${pieces}pc`)
    }
    const prepared = createInCombatPanelCalculator(catalog, { ...monumentInput, driveDiscs: [] })
    const fixed = prepared.compileDensePanelScoreTarget({ statIds: [], setIds: [monumentId] })
        .compileForSetCounts(Int16Array.of(pieces))
    approx(fixed.scoreScalar([]).finalDamage, build.damage.totalFinalDamage, `Monument of the Star dense score parity @ ${pieces}pc`)
}

// Bloodwing Nocturne (3.4): 2pc Energy Regen +20%, 4pc self CRIT DMG +30%, 4pc Stun team Sharp DMG +8% (exclusiveGroup).
const bloodwingId = "bloodwing_nocturne"
const bloodwingSet = catalog.driveDiscSetsMap.get(bloodwingId)
assert.equal(bloodwingSet.name.zhCN, "赤翼夜曲")
assert.ok(existsSync(path.join(rootDir, "webapp", "public", bloodwingSet.images.icon)), "Bloodwing Nocturne local icon should exist")
const bloodwingEvents = {
    target: { defense: 0, levelCoefficient: 794, resistance: 0 },
    events: [
        { id: "sharp-fire", kind: "sharp", damageElement: "fire", skillMultiplier: 100, critMode: "nonCrit" },
        { id: "direct-fire", kind: "direct", damageElement: "fire", skillMultiplier: 100, critMode: "nonCrit" },
    ],
}
const bloodwingNone = calculateInCombatPanel(catalog, {
    agentId: "sunbringer", wEngineId, coreSkillLevel: "none", driveDiscs: [],
    combatBuffs: { activeBuffIds: [] }, damage: bloodwingEvents,
}, { round: false })
const bloodwingTwo = calculateInCombatPanel(catalog, {
    agentId: "sunbringer", wEngineId, coreSkillLevel: "none", driveDiscs: discs(bloodwingId, 2),
    combatBuffs: { activeBuffIds: [] }, damage: bloodwingEvents,
}, { round: false })
approx(bloodwingTwo.outOfCombat.panel.energyRegen, bloodwingNone.outOfCombat.panel.energyRegen * 1.2, "Bloodwing Nocturne 2pc Energy Regen +20%")
approx(bloodwingTwo.inCombat.panel.energyRegen, bloodwingNone.inCombat.panel.energyRegen * 1.2, "Bloodwing Nocturne 2pc in-combat Energy Regen +20%")

// Non-stun wearer (Sunbringer) receives 4pc self CRIT DMG +30%, but does not trigger the stun-only 4pc team Sharp DMG +8%.
const bloodwingFourArmorer = calculateInCombatPanel(catalog, {
    agentId: "sunbringer", wEngineId, coreSkillLevel: "none", driveDiscs: discs(bloodwingId, 4),
    combatBuffs: { activeBuffIds: [`driveDisc4pc:${bloodwingId}.self`, `driveDisc4pc:${bloodwingId}.team`] },
    damage: bloodwingEvents,
}, { round: false })
approx(bloodwingFourArmorer.inCombat.panel.critDmg - bloodwingFourArmorer.outOfCombat.panel.critDmg, 0.30, "Bloodwing Nocturne 4pc self CRIT DMG +30%")
approx(bloodwingFourArmorer.damage.events[0].multipliers.sharpDmg, 1, "Non-stun wearer does not trigger Bloodwing Nocturne 4pc team Sharp DMG")
assert.ok(bloodwingFourArmorer.inCombat.ignoredEffects.some(effect => effect.key === `driveDisc4pc:${bloodwingId}.team` && effect.reason === "specialtyMismatch"))

// Stun wearer (Nangongyu) triggers Bloodwing Nocturne 4pc team Sharp DMG +8% on sharp events only.
const bloodwingFourStun = calculateInCombatPanel(catalog, {
    agentId: "nangongyu", wEngineId, coreSkillLevel: "none", driveDiscs: discs(bloodwingId, 4),
    combatBuffs: { activeBuffIds: [`driveDisc4pc:${bloodwingId}.self`, `driveDisc4pc:${bloodwingId}.team`] },
    damage: bloodwingEvents,
}, { round: false })
approx(bloodwingFourStun.inCombat.panel.critDmg - bloodwingFourStun.outOfCombat.panel.critDmg, 0.30, "Stun wearer receives Bloodwing Nocturne 4pc self CRIT DMG +30%")
approx(bloodwingFourStun.damage.events[0].multipliers.sharpDmg, 1.08, "Bloodwing Nocturne 4pc team Sharp DMG +8% applies to sharp event for stun wearer")
approx(bloodwingFourStun.damage.events[1].multipliers.dmg, 1, "Bloodwing Nocturne 4pc team Sharp DMG does not apply to direct event")

// External teammate wearing Bloodwing Nocturne 4pc grants +8% Sharp DMG without self CRIT DMG.
const bloodwingExternalTeam = calculateInCombatPanel(catalog, {
    agentId: "sunbringer", wEngineId, coreSkillLevel: "none", driveDiscs: [],
    combatBuffs: { activeBuffIds: [], teammateDriveDiscSetIds: [bloodwingId] },
    damage: bloodwingEvents,
}, { round: false })
approx(bloodwingExternalTeam.inCombat.panel.critDmg - bloodwingExternalTeam.outOfCombat.panel.critDmg, 0, "External Bloodwing Nocturne team buff does not grant self CRIT DMG")
approx(bloodwingExternalTeam.damage.events[0].multipliers.sharpDmg, 1.08, "External Bloodwing Nocturne team buff grants +8% Sharp DMG")

// exclusiveGroup prevents double-counting when both a stun wearer and external teammate activate Bloodwing Nocturne 4pc team buff.
const bloodwingDedup = calculateInCombatPanel(catalog, {
    agentId: "nangongyu", wEngineId, coreSkillLevel: "none", driveDiscs: discs(bloodwingId, 4),
    combatBuffs: { activeBuffIds: [`driveDisc4pc:${bloodwingId}.team`], teammateDriveDiscSetIds: [bloodwingId] },
    damage: bloodwingEvents,
}, { round: false })
approx(bloodwingDedup.damage.events[0].multipliers.sharpDmg, 1.08, "Bloodwing Nocturne 4pc exclusiveGroup deduplicates stun wearer and teammate copies")
assert.ok(bloodwingDedup.inCombat.ignoredEffects.some(effect => effect.reason === "exclusiveGroup" && effect.exclusiveGroup === "bloodwing_nocturne_4pc_team_sharp_dmg"))

// Dense optimizer parity for Bloodwing Nocturne 4pc selfBuff and teammate 4pc teamBuff.
const bloodwingBaseInput = {
    agentId: "claret",
    wEngineId,
    coreSkillLevel: "none",
    combatBuffs: { activeBuffIds: [`driveDisc4pc:${bloodwingId}.self`] },
    damage: {
        target: { defense: 953, levelCoefficient: 794, resistance: 0 },
        events: [
            { id: "sharp-electric", kind: "sharp", damageElement: "electric", skillMultiplier: 100, critMode: "crit" },
            { id: "direct-electric", kind: "direct", damageElement: "electric", skillMultiplier: 100, critMode: "crit" },
        ],
    },
}
const bloodwingNoSet = calculateInCombatPanel(catalog, { ...bloodwingBaseInput, driveDiscs: [] }, { round: false })
for (const pieces of [0, 2, 3, 4]) {
    const build = calculateInCombatPanel(catalog, { ...bloodwingBaseInput, driveDiscs: discs(bloodwingId, pieces) }, { round: false })
    approx(
        build.outOfCombat.panel.energyRegen,
        bloodwingNoSet.outOfCombat.panel.energyRegen * (pieces >= 2 ? 1.2 : 1),
        `Bloodwing Nocturne Energy Regen at ${pieces} pieces`,
    )
    approx(
        build.inCombat.panel.critDmg - build.outOfCombat.panel.critDmg,
        pieces === 4 ? 0.30 : 0,
        `Bloodwing Nocturne 4pc CRIT DMG at ${pieces} pieces`,
    )
    const prepared = createInCombatPanelCalculator(catalog, { ...bloodwingBaseInput, driveDiscs: [] })
    const fixed = prepared.compileDensePanelScoreTarget({ statIds: [], setIds: [bloodwingId] })
        .compileForSetCounts(Int16Array.of(pieces))
    approx(fixed.scoreScalar([]).finalDamage, build.damage.totalFinalDamage, `Bloodwing Nocturne self dense score parity @ ${pieces}pc`)
}
const bloodwingTeamBuild = calculateInCombatPanel(catalog, {
    ...bloodwingBaseInput,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: [], teammateDriveDiscSetIds: [bloodwingId] },
}, { round: false })
const sharpNoTeam = bloodwingNoSet.damage.events.find(event => event.id === "sharp-electric")
const sharpWithTeam = bloodwingTeamBuild.damage.events.find(event => event.id === "sharp-electric")
const directNoTeam = bloodwingNoSet.damage.events.find(event => event.id === "direct-electric")
const directWithTeam = bloodwingTeamBuild.damage.events.find(event => event.id === "direct-electric")
approx(sharpWithTeam.finalDamage / sharpNoTeam.finalDamage, 1.08, "Bloodwing Nocturne teammate 4pc Sharp DMG +8%")
approx(directWithTeam.finalDamage, directNoTeam.finalDamage, "Bloodwing Nocturne teammate 4pc must not boost direct DMG")
const bloodwingTeamPrepared = createInCombatPanelCalculator(catalog, {
    ...bloodwingBaseInput,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: [], teammateDriveDiscSetIds: [bloodwingId] },
})
const bloodwingTeamFixed = bloodwingTeamPrepared.compileDensePanelScoreTarget({ statIds: [], setIds: [] })
    .compileForSetCounts(Int16Array.of())
approx(bloodwingTeamFixed.scoreScalar([]).finalDamage, bloodwingTeamBuild.damage.totalFinalDamage, "Bloodwing Nocturne teamBuff dense score parity")

console.log("drive disc set effect tests passed")
