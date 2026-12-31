import assert from "node:assert/strict"
import path from "node:path"
import { readFile } from "node:fs/promises"
import { fileURLToPath } from "node:url"

import { buildMeta, calculateInCombatPanel, loadCalculatorContext } from "../backend/calculator.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { storedEffectRuleText } from "../core/shared-combat.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const meta = buildMeta(catalog)
const source = JSON.parse(await readFile(path.join(rootDir, "data", "bosses.json"), "utf8"))

assert.equal(source.version, 2)
assert.equal(source.bosses.length, 29)
assert.equal(meta.bosses.length, 29)
assert.equal(meta.bossCombatBuffs.length, 50)

for (const boss of source.bosses) {
    assert.ok(boss.images.icon.startsWith("/assets/bosses/"))
    assert.match(boss.images.source, /^https:\/\//)
    const image = await readFile(path.join(rootDir, "webapp", "public", ...boss.images.icon.split("/").filter(Boolean)))
    assert.ok(image.length > 0, `${boss.id} should have a non-empty local image`)
    for (const encounter of boss.encounters) {
        assert.deepEqual(Object.keys(encounter), [
            "id",
            "appearances",
            "enemyIntel",
            "recommendedSpecialties",
            "playerBuffs",
            "playerDebuffs",
            "sources",
            "hidden",
        ])
        const validation = validateMaintenanceItem("boss-buffs", { boss, encounter }, {
            bosses: source.bosses,
            currentBossId: boss.id,
            currentEncounterId: encounter.id,
        })
        assert.deepEqual(validation.errors, [], `${boss.id} should satisfy the Boss maintenance contract`)
    }
}

const bossEntries = source.bosses.flatMap(boss =>
    boss.encounters.flatMap(encounter => [
        ...(encounter.playerBuffs ?? []),
        ...(encounter.playerDebuffs ?? []),
    ]))
const bossEffects = bossEntries.flatMap(entry => entry.effects ?? [])
assert.equal(bossEntries.length, 94)
assert.equal(bossEffects.length, 113)
for (const effect of bossEffects) {
    assert.deepEqual(
        effect.coverage,
        { default: 1, min: 0, max: 1, step: 0.1 },
        `${effect.id} should expose standard independent coverage`,
    )
}

const exampleInput = catalog.examples.yeShunguang.input
function resultFor(encounterId, runtimeInputs = {}) {
    const input = structuredClone(exampleInput)
    input.combatBuffs = { activeBuffIds: [encounterId], runtimeInputs }
    return calculateInCombatPanel(catalog, input)
}

const scorchedId = "boss_encounter.scorched_horizon_phaethon.v3_0.p3"
const scorched = resultFor(scorchedId, {
    [scorchedId]: { effects: { scorched_departing_flame_crit_dmg: { stacks: 5 } } },
})
assert.equal(scorched.inCombat.buffTotals.critDmg, -1.25)

const pompey = resultFor("boss_encounter.notorious_pompey.v3_0.p3")
assert.equal(pompey.inCombat.buffTotals.critDmg, 0.6)

const miasma = resultFor("boss_encounter.miasma_fiend_named.v3_0.p3")
const miasmaModifier = miasma.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
    .find(effect => effect.stat === "anomalyDamageBonus")
assert.equal(miasmaModifier?.value, 0.48)

const stagnantId = "boss_encounter.girtablullu_stagnant_aberrant.v3_1.p1"
const stagnantMarkBuff = source.bosses
    .find(boss => boss.id === "boss.girtablullu_stagnant_aberrant")
    ?.encounters.find(encounter => encounter.id === stagnantId)
    ?.playerBuffs.find(buff => buff.id === "girtablullu_blight_marks")
const stagnantAnomalyRule = stagnantMarkBuff?.effects
    .find(effect => effect.id === "girtablullu_blight_anomaly_damage")
assert.equal(stagnantAnomalyRule?.stat, "anomalyDamageBonus")
assert.equal(
    storedEffectRuleText(stagnantAnomalyRule, {}, {}, meta),
    "属性异常增伤% +16%（2/2 层，覆盖率 1）",
)
assert.equal(stagnantMarkBuff?.effects.some(effect => effect.id === "girtablullu_blight_damage_taken"), false)
assert.equal(stagnantMarkBuff?.description?.zhCN.includes("所有伤害"), false)
const withoutBoss = (() => {
    const input = structuredClone(exampleInput)
    input.combatBuffs = { activeBuffIds: [], runtimeInputs: {} }
    return calculateInCombatPanel(catalog, input)
})()
const stagnant = resultFor(stagnantId)
const stagnantModifiers = stagnant.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(stagnant.inCombat.buffTotals.anomalyProficiencyFlat, 60)
assert.equal(stagnantModifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.16)
assert.equal(stagnantModifiers.some(effect => effect.stat === "enemyDamageTakenBonus"), false)
assert.equal(stagnant.inCombat.buffTotals.dmgBonus, withoutBoss.inCombat.buffTotals.dmgBonus)
assert.equal(stagnant.damage.multipliers.dmg, withoutBoss.damage.multipliers.dmg)
assert.equal(Object.hasOwn(stagnant.damage.multipliers, "enemyDamageTaken"), false)
assert.equal(
    stagnant.damage.whiteBoxRows.find(row => row.label === "增伤乘区")?.value,
    stagnant.damage.multipliers.dmg,
)
assert.equal(stagnant.damage.whiteBoxRows.some(row => row.label === "敌方承伤乘区"), false)
assert.equal(stagnant.damage.finalDamage, withoutBoss.damage.finalDamage)

const stagnantPhase2Id = "boss_encounter.girtablullu_stagnant_aberrant.v3_1.p2"
const stagnantPhase2 = resultFor(stagnantPhase2Id)
const stagnantPhase2Modifiers = stagnantPhase2.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(stagnantPhase2.inCombat.buffTotals.anomalyProficiencyFlat, 60)
assert.equal(stagnantPhase2Modifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.36)
assert.equal(source.bosses.find(boss => boss.id === "boss.girtablullu_stagnant_aberrant")?.encounters.length, 3)

const stagnantOneStack = resultFor(stagnantId, {
    [stagnantId]: {
        effects: {
            girtablullu_blight_anomaly_damage: { stacks: 1 },
            girtablullu_blight_damage_taken: { stacks: 1 },
        },
    },
})
const stagnantOneStackModifiers = stagnantOneStack.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(stagnantOneStackModifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.08)
assert.equal(stagnantOneStackModifiers.some(effect => effect.stat === "enemyDamageTakenBonus"), false)
assert.equal(stagnantOneStack.inCombat.buffTotals.dmgBonus, withoutBoss.inCombat.buffTotals.dmgBonus)
assert.equal(stagnantOneStack.damage.multipliers.dmg, withoutBoss.damage.multipliers.dmg)
assert.equal(Object.hasOwn(stagnantOneStack.damage.multipliers, "enemyDamageTaken"), false)

const configuredStagnant = resultFor(stagnantId, {
    [stagnantId]: {
        effects: {
            girtablullu_blight_anomaly_damage: { enabled: false, coverage: 0.25, stacks: 2 },
            girtablullu_blight_damage_taken: { coverage: 0.5, stacks: 2 },
        },
    },
})
const configuredStagnantModifiers = configuredStagnant.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(configuredStagnantModifiers.some(effect => effect.stat === "anomalyDamageBonus"), false)
assert.equal(configuredStagnantModifiers.some(effect => effect.stat === "enemyDamageTakenBonus"), false)
assert.equal(configuredStagnant.inCombat.buffTotals.anomalyProficiencyFlat, 60)
assert.equal(configuredStagnant.inCombat.buffTotals.dmgBonus, withoutBoss.inCombat.buffTotals.dmgBonus)
assert.equal(configuredStagnant.damage.multipliers.dmg, withoutBoss.damage.multipliers.dmg)
assert.equal(Object.hasOwn(configuredStagnant.damage.multipliers, "enemyDamageTaken"), false)

const deadEndId = "boss_encounter.notorious_dead_end_butcher.v3_1.p1"
const deadEndBoss = source.bosses.find(boss => boss.id === "boss.notorious_dead_end_butcher")
const deadEnd = resultFor(deadEndId)
const deadEndModifiers = deadEnd.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(deadEndModifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.5)
assert.equal(deadEndModifiers.some(effect => effect.stat === "enemyDamageTakenBonus"), false)
assert.equal(JSON.stringify(deadEndBoss).includes("以太强化"), false)
assert.deepEqual(deadEndBoss.target.weaknessElements, ["ice", "ether"])

const unknown = resultFor("boss_encounter.unknown_corruption_complex.v3_1.p1")
assert.equal(unknown.inCombat.buffTotals.critDmg, 1)

const integrated = resultFor("boss_encounter.integrated_girtablullu.v3_1.p1")
const integratedModifiers = integrated.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(integrated.inCombat.buffTotals.dmgBonus, 0.15)
assert.equal(integrated.inCombat.buffTotals.anomalyProficiencyFlat, 20)
assert.equal(integratedModifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.4)

const dreamBound = resultFor("boss_encounter.dream_bound_ye_shiyuan.v3_1.p2")
const dreamBoundCritMod = dreamBound.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
    .find(effect => effect.stat === "critDmg")
assert.equal(dreamBoundCritMod?.value, 0.5)
assert.equal(dreamBound.inCombat.buffTotals.critDmg, 0)
assert.equal(dreamBound.damage.targetBreakdown.enemyDefReduction, 0.24)

const miasmaPriest = resultFor("boss_encounter.miasma_priest.v3_1.p2")
assert.equal(miasmaPriest.inCombat.buffTotals.critDmg, 0.6)

const bloodHunter = resultFor("boss_encounter.replica_blood_hunter_janitor.v3_1.p2")
const bloodHunterModifiers = bloodHunter.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.ok(
    Math.abs(
        bloodHunter.inCombat.panel.atk - bloodHunter.outOfCombat.panel.atk
        - bloodHunter.outOfCombat.panel.atk * 0.2,
    ) < 1e-6,
)
assert.equal(bloodHunter.inCombat.panel.penRatio - bloodHunter.outOfCombat.panel.penRatio, 0.25)
assert.equal(bloodHunter.inCombat.buffTotals.anomalyProficiencyFlat, 40)
assert.equal(bloodHunterModifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.3)
assert.equal(bloodHunterModifiers.find(effect => effect.stat === "iceCritDmg")?.value, 0.6)
assert.equal(bloodHunterModifiers.find(effect => effect.stat === "etherCritDmg")?.value, 0.6)

const initialDeadEnd = resultFor("boss_encounter.initial_dead_end_butcher.v3_1.p3")
const initialDeadEndModifiers = initialDeadEnd.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(initialDeadEnd.inCombat.buffTotals.critDmg, 0.75)
assert.equal(initialDeadEndModifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, -0.45)

const girtablullu = resultFor("boss_encounter.girtablullu.v3_1.p3")
const girtablulluModifiers = girtablullu.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(girtablulluModifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.225)
assert.equal(girtablullu.damage.multipliers.stun, 1.8)

const primordialNightmare = resultFor("boss_encounter.primordial_nightmare_creator.v3_1.p3")
const primordialNightmareModifiers = primordialNightmare.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(primordialNightmare.inCombat.buffTotals.critDmg, 0.6)
assert.equal(primordialNightmareModifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, -0.3)

const kusarikuId = "boss_encounter.kusariku.v3_2.p1"
const kusarikuBoss = source.bosses.find(boss => boss.id === "boss.kusariku")
assert.deepEqual(kusarikuBoss?.target.weaknessElements, ["electric", "fire"])
assert.deepEqual(kusarikuBoss?.target.resistanceElements, ["ice"])
const kusariku = resultFor(kusarikuId)
const kusarikuModifiers = kusariku.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(kusarikuModifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, -0.4)
assert.equal(kusarikuModifiers.find(effect => effect.stat === "lacerationDmg"), undefined)
assert.equal(kusariku.inCombat.buffTotals.lacerationDmg, 0.4)
assert.equal(kusariku.inCombat.panel.lacerationDmg, 0.4)
const kusarikuOneStack = resultFor(kusarikuId, {
    [kusarikuId]: { effects: { kusariku_see_through_laceration_dmg: { stacks: 1 } } },
})
assert.equal(kusarikuOneStack.inCombat.buffTotals.lacerationDmg, 0.1)
assert.equal(kusarikuOneStack.inCombat.panel.lacerationDmg, 0.1)

const integratedScorchedId = "boss_encounter.integrated_scorched_horizon_phaethon.v3_2.p1"
const integratedScorchedBoss = source.bosses.find(boss => boss.id === "boss.integrated_scorched_horizon_phaethon")
assert.deepEqual(integratedScorchedBoss?.target.weaknessElements, ["electric"])
assert.deepEqual(integratedScorchedBoss?.target.resistanceElements, ["physical"])
const integratedScorched = resultFor(integratedScorchedId)
const integratedScorchedModifiers = integratedScorched.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(integratedScorchedModifiers.find(effect => effect.stat === "sharpDmgBonus")?.value, 0.4)
assert.equal(integratedScorched.damage.multipliers.stun, 1.7)
const integratedScorchedPhase32P2 = resultFor("boss_encounter.integrated_scorched_horizon_phaethon.v3_2.p2")
const integratedScorchedPhase32P2Modifiers = integratedScorchedPhase32P2.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(integratedScorchedPhase32P2Modifiers.find(effect => effect.stat === "sharpDmgBonus")?.value, 0.4)
assert.equal(integratedScorchedPhase32P2.damage.multipliers.stun, 1.7)
const integratedScorchedPhase32P2Encounter = integratedScorchedBoss?.encounters
    .find(encounter => encounter.id === "boss_encounter.integrated_scorched_horizon_phaethon.v3_2.p2")
const integratedScorchedDaze = integratedScorchedPhase32P2Encounter?.playerBuffs
    .find(entry => entry.id === "integrated_scorched_v3_2_p2_daze_bonus")
assert.equal(integratedScorchedDaze?.calculationStatus, "descriptiveOnly")
assert.equal(integratedScorchedDaze?.effects.length, 0)

const stagnantPhase32Id = "boss_encounter.girtablullu_stagnant_aberrant.v3_2.p1"
const stagnantPhase32 = resultFor(stagnantPhase32Id)
const stagnantPhase32Modifiers = stagnantPhase32.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(stagnantPhase32.inCombat.buffTotals.anomalyProficiencyFlat, 60)
assert.equal(stagnantPhase32Modifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.16)

const dreamBoundPhase32 = resultFor("boss_encounter.dream_bound_ye_shiyuan.v3_2.p1")
assert.equal(
    dreamBoundPhase32.inCombat.activeEffects
        .flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "critDmg")?.value,
    0.5,
)
assert.equal(dreamBoundPhase32.damage.targetBreakdown.enemyDefReduction, 0.24)
const dreamBoundPhase32Encounter = source.bosses
    .find(boss => boss.id === "boss.dream_bound_ye_shiyuan")
    ?.encounters.find(encounter => encounter.id === "boss_encounter.dream_bound_ye_shiyuan.v3_2.p1")
const dreamBoundPact = dreamBoundPhase32Encounter?.playerDebuffs.find(entry => entry.id === "dream_bound_ye_shiyuan_v3_2_p1_pact")
assert.equal(dreamBoundPact?.calculationStatus, "descriptiveOnly")
assert.equal(dreamBoundPact?.effects.length, 0)

const miasmaPhase32P2 = resultFor("boss_encounter.miasma_fiend_named.v3_2.p2")
assert.equal(
    miasmaPhase32P2.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "anomalyDamageBonus")?.value,
    0.48,
    "Miasma Fiend phase 2 should expose six 8% anomaly damage stacks",
)
const kusarikuPhase32P2 = resultFor("boss_encounter.kusariku.v3_2.p2")
assert.equal(kusarikuPhase32P2.inCombat.buffTotals.lacerationDmg, 0.8)
assert.equal(
    kusarikuPhase32P2.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "anomalyDamageBonus")?.value,
    -0.4,
)
const dreamBoundPhase32P2 = resultFor("boss_encounter.dream_bound_ye_shiyuan.v3_2.p2")
assert.equal(
    dreamBoundPhase32P2.inCombat.activeEffects
        .flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "critDmg")?.value,
    0.5,
)
assert.equal(dreamBoundPhase32P2.damage.targetBreakdown.enemyDefReduction, 0.24)
const dreamBoundPhase32P2Encounter = source.bosses
    .find(boss => boss.id === "boss.dream_bound_ye_shiyuan")
    ?.encounters.find(encounter => encounter.id === "boss_encounter.dream_bound_ye_shiyuan.v3_2.p2")
const dreamBoundPhase32P2Pact = dreamBoundPhase32P2Encounter?.playerDebuffs.find(entry => entry.id === "dream_bound_ye_shiyuan_v3_2_p2_pact")
assert.equal(dreamBoundPhase32P2Pact?.calculationStatus, "descriptiveOnly")
assert.equal(dreamBoundPhase32P2Pact?.effects.length, 0)

const phase32PhaseOneBossIds = source.bosses
    .filter(boss => boss.encounters.some(encounter => encounter.appearances.some(appearance =>
        appearance.gameVersion === "3.2" && appearance.phaseNo === 1)))
    .map(boss => boss.id)
assert.deepEqual(phase32PhaseOneBossIds, [
    "boss.girtablullu_stagnant_aberrant",
    "boss.dream_bound_ye_shiyuan",
    "boss.kusariku",
    "boss.integrated_scorched_horizon_phaethon",
])

const phase32PhaseTwoBossIds = source.bosses
    .filter(boss => boss.encounters.some(encounter => encounter.appearances.some(appearance =>
        appearance.gameVersion === "3.2" && appearance.phaseNo === 2)))
    .map(boss => boss.id)
assert.deepEqual(phase32PhaseTwoBossIds, [
    "boss.miasma_fiend_named",
    "boss.dream_bound_ye_shiyuan",
    "boss.kusariku",
    "boss.integrated_scorched_horizon_phaethon",
])

const phase32PhaseThreeBossIds = source.bosses
    .filter(boss => boss.encounters.some(encounter => encounter.appearances.some(appearance =>
        appearance.gameVersion === "3.2" && appearance.phaseNo === 3)))
    .map(boss => boss.id)
    .sort()
assert.deepEqual(phase32PhaseThreeBossIds, [
    "boss.integrated_girtablullu.v3_2",
    "boss.kusariku",
    "boss.molten_hunt",
    "boss.scorched_horizon_phaethon.v3_2",
].sort())
assert.equal(source.bosses.find(boss => boss.id === "boss.integrated_girtablullu.v3_2")?.target.defense, 952.8)
assert.deepEqual(source.bosses.find(boss => boss.id === "boss.scorched_horizon_phaethon.v3_2")?.target.weaknessElements, ["ice", "wind"])
assert.deepEqual(source.bosses.find(boss => boss.id === "boss.molten_hunt")?.target.resistanceElements, ["physical"])

const integratedGirtablulluPhase32P3 = resultFor("boss_encounter.integrated_girtablullu.v3_2.p3")
const integratedGirtablulluPhase32P3Modifiers = integratedGirtablulluPhase32P3.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(integratedGirtablulluPhase32P3Modifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.4)
assert.equal(integratedGirtablulluPhase32P3Modifiers.find(effect => effect.stat === "sharpDmgBonus")?.value, 0.75)
assert.equal(integratedGirtablulluPhase32P3.inCombat.buffTotals.dmgBonus, 0.15)
assert.equal(integratedGirtablulluPhase32P3.inCombat.buffTotals.anomalyProficiencyFlat, 20)

const scorchedHorizonPhase32P3 = resultFor("boss_encounter.scorched_horizon_phaethon.v3_2.p3")
assert.equal(
    scorchedHorizonPhase32P3.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "anomalyDamageBonus")?.value,
    0.3,
)
assert.equal(scorchedHorizonPhase32P3.inCombat.buffTotals.critDmg, 0)

const moltenHuntPhase32P3 = resultFor("boss_encounter.molten_hunt.v3_2.p3")
assert.equal(moltenHuntPhase32P3.inCombat.buffTotals.critDmg, 0.75)
assert.equal(
    moltenHuntPhase32P3.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "anomalyDamageBonus")?.value,
    -0.3,
)

const kusarikuPhase32P3 = resultFor("boss_encounter.kusariku.v3_2.p3")
assert.equal(kusarikuPhase32P3.inCombat.buffTotals.lacerationDmg, 0.8)
assert.equal(
    kusarikuPhase32P3.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "anomalyDamageBonus")?.value,
    -0.4,
)

const phaseOneBosses = source.bosses.filter(boss => boss.encounters.some(encounter =>
    encounter.appearances.some(appearance => appearance.gameVersion === "3.1" && appearance.phaseNo === 1)))
assert.ok(phaseOneBosses.every(boss => boss.target.defense === 952.8))
assert.deepEqual(source.bosses.find(boss => boss.id === "boss.girtablullu_stagnant_aberrant")?.target.weaknessElements, [])
assert.deepEqual(source.bosses.find(boss => boss.id === "boss.unknown_corruption_complex")?.target.weaknessElements, ["electric", "ether"])
assert.deepEqual(source.bosses.find(boss => boss.id === "boss.integrated_girtablullu")?.target.weaknessElements, [])

const phaseTwoBossIds = source.bosses
    .filter(boss => boss.encounters.some(encounter => encounter.appearances.some(appearance =>
        appearance.gameVersion === "3.1" && appearance.phaseNo === 2)))
    .map(boss => boss.id)
assert.deepEqual(phaseTwoBossIds, [
    "boss.girtablullu_stagnant_aberrant",
    "boss.dream_bound_ye_shiyuan",
    "boss.miasma_priest",
    "boss.replica_blood_hunter_janitor",
])
const phaseTwoText = JSON.stringify(source.bosses
    .filter(boss => phaseTwoBossIds.includes(boss.id))
    .flatMap(boss => boss.encounters
        .filter(encounter => encounter.appearances.some(appearance => appearance.gameVersion === "3.1" && appearance.phaseNo === 2))
        .flatMap(encounter => [encounter.enemyIntel, ...encounter.playerBuffs, ...encounter.playerDebuffs])))
assert.equal(phaseTwoText.includes("操作分"), false)
assert.equal(phaseTwoText.includes("异常积蓄"), false)

const phaseThreeBosses = source.bosses.filter(boss => boss.encounters.some(encounter =>
    encounter.appearances.some(appearance => appearance.gameVersion === "3.1" && appearance.phaseNo === 3)))
assert.deepEqual(phaseThreeBosses.map(boss => boss.id), [
    "boss.initial_dead_end_butcher",
    "boss.girtablullu",
    "boss.primordial_nightmare_creator",
    "boss.replica_blood_hunter_janitor",
])
assert.deepEqual(phaseThreeBosses.map(boss => boss.name.zhCN), [
    "初生死路屠夫",
    "基塔布鲁",
    "太初梦魇·「始主」",
    "复写体·猎血清道夫",
])
const phaseThreeEntriesText = JSON.stringify(phaseThreeBosses.flatMap(boss => boss.encounters
    .filter(encounter => encounter.appearances.some(appearance => appearance.gameVersion === "3.1" && appearance.phaseNo === 3))
    .flatMap(encounter => [...encounter.playerBuffs, ...encounter.playerDebuffs])))
assert.equal(phaseThreeEntriesText.includes("操作得分"), false)
assert.equal(phaseThreeEntriesText.includes("乱流"), false)
assert.equal(phaseThreeEntriesText.includes("异常积蓄"), false)
const bloodHunterSource = source.bosses.find(boss => boss.id === "boss.replica_blood_hunter_janitor")
assert.deepEqual(bloodHunterSource.encounters[0].appearances.map(appearance => appearance.phaseNo), [2, 3])
assert.equal(bloodHunterSource.encounters.length, 1, "Phase 3 should reuse the unchanged phase 2 Blood Hunter encounter")

for (const buff of meta.bossCombatBuffs) {
    assert.equal("mechanics" in buff, false)
    assert.equal("scoreRules" in buff, false)
    const modeledEffectIds = new Set((buff.effects ?? []).map(effect => effect.id))
    const descriptiveEntries = [...(buff.playerBuffs ?? []), ...(buff.playerDebuffs ?? [])]
        .filter(entry => entry.calculationStatus === "descriptiveOnly")
    assert.ok(descriptiveEntries.every(entry => (entry.effects ?? []).length === 0))
    assert.ok(descriptiveEntries.every(entry => !modeledEffectIds.has(entry.id)))
}

const overlapBoss = structuredClone(source.bosses[0])
overlapBoss.target.resistanceElements.push(overlapBoss.target.weaknessElements[0])
assert.equal(validateMaintenanceItem("boss-buffs", { boss: overlapBoss, encounter: overlapBoss.encounters[0] }, {
    bosses: source.bosses,
    currentBossId: overlapBoss.id,
    currentEncounterId: overlapBoss.encounters[0].id,
}).ok, false)

const descriptiveWithRule = structuredClone(source.bosses[1])
const entry = descriptiveWithRule.encounters[0].playerBuffs[0]
entry.calculationStatus = "descriptiveOnly"
entry.unmodeledReason = { zhCN: "测试" }
assert.equal(validateMaintenanceItem("boss-buffs", { boss: descriptiveWithRule, encounter: descriptiveWithRule.encounters[0] }, {
    bosses: source.bosses,
    currentBossId: descriptiveWithRule.id,
    currentEncounterId: descriptiveWithRule.encounters[0].id,
}).ok, false)

const duplicateAppearance = structuredClone(source.bosses[2])
duplicateAppearance.encounters[0].appearances.push(structuredClone(duplicateAppearance.encounters[0].appearances[0]))
assert.equal(validateMaintenanceItem("boss-buffs", { boss: duplicateAppearance, encounter: duplicateAppearance.encounters[0] }, {
    bosses: source.bosses,
    currentBossId: duplicateAppearance.id,
    currentEncounterId: duplicateAppearance.encounters[0].id,
}).ok, false)

// Source text specifies Release, so ordinary anomaly/Disorder damage must stay unchanged.
const phase3PhaethonId = "boss_encounter.scorched_horizon_phaethon.v3_2.p3"
for (const settlementType of ["attribute", "release", "disorder"]) {
    const input = {
        agentId: settlementType === "disorder" ? "hoshimi_miyabi" : "velina",
        coreSkillLevel: "F", driveDiscs: [], wEngineId: catalog.wEngines[0].id,
        combatBuffs: { activeBuffIds: [] },
        damage: { mode: "custom", selectedEventId: "phase3-release", events: [{
            id: "phase3-release", kind: "anomaly", settlementType,
            anomalyEffect: settlementType === "disorder" ? "burn" : "wind_corrosion",
            ...(settlementType === "release" ? { releaseSource: "broad_vortex" } : {}), count: 1, stunned: false,
        }], target: { defense: 952, levelCoefficient: 794 } },
    }
    const base = calculateInCombatPanel(catalog, input)
    input.combatBuffs.activeBuffIds = [phase3PhaethonId]
    const buffed = calculateInCombatPanel(catalog, input)
    const expectedRatio = settlementType === "release" ? 1.3 : 1
    assert.ok(Math.abs(buffed.damage.events[0].multipliers.attributeAnomalyDamage
        / base.damage.events[0].multipliers.attributeAnomalyDamage - expectedRatio) < 1e-9,
        `Phaethon must only amplify Release: ${settlementType}`)
}
for (const stacks of [0, 1, 4]) {
    const id = "boss_encounter.kusariku.v3_2.p3"
    const result = resultFor(id, { [id]: { effects: { kusariku_v3_2_p3_see_through_laceration_dmg: { stacks } } } })
    assert.equal(result.inCombat.buffTotals.lacerationDmg, stacks * 0.2)
}
for (const stacks of [0, 1, 3]) {
    const id = "boss_encounter.molten_hunt.v3_2.p3"
    const result = resultFor(id, { [id]: { effects: { molten_hunt_v3_2_overheat_crit_dmg: { stacks } } } })
    assert.equal(result.inCombat.buffTotals.critDmg, stacks * 0.25)
}
console.log("boss catalog tests passed")

for (const stacks of [0,1,3]) {
    const id='boss_encounter.integrated_girtablullu_stagnant_aberrant.v3_3.p1'
    const result=resultFor(id,{[id]:{effects:{integrated_stagnant_v3_3_p1_anomaly:{stacks},integrated_stagnant_v3_3_p1_sharp:{stacks}}}})
    const mods=result.inCombat.activeEffects.flatMap(e=>e.resolvedDamageModifiers??[])
    for (const [stat,perStack] of [['anomalyDamageBonus',0.15],['sharpDmgBonus',0.35]]) {
        assert.ok(Math.abs(mods.find(e=>e.stat===stat).value-stacks*perStack)<1e-9)
    }
    assert.equal(result.inCombat.panel.anomalyProficiency-result.outOfCombat.panel.anomalyProficiency,50)
}
for (const stacks of [0,1,4]) {
    const id='boss_encounter.unknown_corruption_complex.v3_3.p1'
    assert.equal(resultFor(id,{[id]:{effects:{unknown_complex_v3_3_p1_crit:{stacks}}}}).inCombat.buffTotals.critDmg,stacks*0.25)
}
console.log('3.3 phase 1 boss stack checks passed')

const phase33PhaseTwoBossIds = source.bosses
    .filter(boss => boss.encounters.some(encounter => encounter.appearances.some(appearance =>
        appearance.modeId === "critical_assault"
        && appearance.gameVersion === "3.3"
        && appearance.phaseNo === 2)))
    .map(boss => boss.id)
assert.deepEqual(phase33PhaseTwoBossIds, [
    "boss.molten_hunt",
    "boss.hollow_venger",
    "boss.typhon_destroyer",
    "boss.replica_blood_hunter_janitor.v3_3",
])

const hollowVengerBoss = source.bosses.find(boss => boss.id === "boss.hollow_venger")
assert.equal(hollowVengerBoss?.target.defense, 952.8)
assert.deepEqual(hollowVengerBoss?.target.weaknessElements, ["fire"])
assert.deepEqual(hollowVengerBoss?.target.resistanceElements, ["ice"])
const typhonBoss = source.bosses.find(boss => boss.id === "boss.typhon_destroyer")
assert.equal(typhonBoss?.target.defense, 952.8)
assert.deepEqual(typhonBoss?.target.weaknessElements, ["electric", "wind"])
assert.deepEqual(typhonBoss?.target.resistanceElements, ["fire"])
const replicaV33Boss = source.bosses.find(boss => boss.id === "boss.replica_blood_hunter_janitor.v3_3")
assert.equal(replicaV33Boss?.target.defense, 476.4)
assert.deepEqual(replicaV33Boss?.target.weaknessElements, ["fire", "wind"])
assert.deepEqual(replicaV33Boss?.target.resistanceElements, ["physical"])
const replicaV31Boss = source.bosses.find(boss => boss.id === "boss.replica_blood_hunter_janitor")
assert.deepEqual(replicaV31Boss?.target.weaknessElements, ["ice"])
assert.equal(replicaV31Boss?.encounters.length, 1)
assert.equal(replicaV31Boss?.encounters[0].id, "boss_encounter.replica_blood_hunter_janitor.v3_1.p2")

const hollowVengerPhase33P2 = resultFor("boss_encounter.hollow_venger.v3_3.p2")
assert.equal(
    hollowVengerPhase33P2.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "anomalyDamageBonus")?.value,
    0.3,
)

const moltenHuntPhase33P2 = resultFor("boss_encounter.molten_hunt.v3_3.p2")
assert.equal(moltenHuntPhase33P2.inCombat.buffTotals.critDmg, 0.75)
assert.equal(
    moltenHuntPhase33P2.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "anomalyDamageBonus")?.value,
    -0.3,
)
for (const stacks of [0, 1, 3]) {
    const id = "boss_encounter.molten_hunt.v3_3.p2"
    const result = resultFor(id, { [id]: { effects: { molten_hunt_v3_3_p2_overheat_crit_dmg: { stacks } } } })
    assert.equal(result.inCombat.buffTotals.critDmg, stacks * 0.25)
}

const replicaPhase33P2 = resultFor("boss_encounter.replica_blood_hunter_janitor.v3_3.p2")
const replicaPhase33P2Modifiers = replicaPhase33P2.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(replicaPhase33P2.inCombat.buffTotals.critDmg, 0.75)
assert.ok(Math.abs(
    replicaPhase33P2.inCombat.panel.def - replicaPhase33P2.outOfCombat.panel.def
    - replicaPhase33P2.outOfCombat.panel.def * 0.3,
) < 1e-6)
assert.equal(replicaPhase33P2Modifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.15)
assert.equal(replicaPhase33P2Modifiers.find(effect => effect.stat === "sharpDmgBonus")?.value, 0.6)
assert.equal(replicaPhase33P2Modifiers.find(effect => effect.stat === "windCritDmg")?.value, 0.8)
assert.equal(replicaPhase33P2Modifiers.find(effect => effect.stat === "iceCritDmg")?.value, 0.8)
assert.equal(replicaPhase33P2.damage.targetBreakdown.enemyDefReduction, 0.4)

const typhonPhase33P2Encounter = typhonBoss?.encounters
    .find(encounter => encounter.id === "boss_encounter.typhon_destroyer.v3_3.p2")
const typhonFourHands = typhonPhase33P2Encounter?.playerBuffs
    .find(entry => entry.id === "typhon_destroyer_v3_3_p2_four_hands")
const typhonChainUltimateRule = typhonFourHands?.effects
    .find(effect => effect.id === "typhon_destroyer_v3_3_p2_chain_ultimate")
assert.equal(typhonChainUltimateRule?.type, "stacked")
assert.equal(typhonChainUltimateRule?.stat, "dmgBonus")
assert.equal(typhonChainUltimateRule?.valuePerStack, 10)
assert.equal(typhonChainUltimateRule?.maxStacks, 6)
assert.equal(typhonChainUltimateRule?.defaultStacks, 6)
assert.deepEqual(typhonChainUltimateRule?.target.skillTargets, [
    { kind: "skillType", skillType: "chain" },
    { kind: "skillType", skillType: "ultimate" },
])
assert.equal(typhonChainUltimateRule?.requirement.eventStunned, true)
const typhonPhase33P2 = resultFor("boss_encounter.typhon_destroyer.v3_3.p2")
const typhonPhase33P2Modifiers = typhonPhase33P2.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
const typhonDmgBonusModifier = typhonPhase33P2Modifiers.find(effect => effect.stat === "dmgBonus")
if (typhonDmgBonusModifier) {
    assert.ok(Math.abs(typhonDmgBonusModifier.value - 0.6) < 1e-9)
    assert.equal(typhonPhase33P2.inCombat.buffTotals.dmgBonus, 0)
} else {
    assert.ok(Math.abs(typhonPhase33P2.inCombat.buffTotals.dmgBonus - 0.6) < 1e-9)
}

// Verify scorched v3.0 p3 release buff, girtablullu v3.1 p3 turbulence buff, and dream_bound_ye_shiyuan eventStunned
{
    const sc30 = resultFor("boss_encounter.scorched_horizon_phaethon.v3_0.p3")
    const sc30Mods = sc30.inCombat.activeEffects.flatMap(e => e.resolvedDamageModifiers ?? [])
    assert.ok(Math.abs((sc30Mods.find(m => m.stat === "anomalyDamageBonus")?.value ?? 0) - 0.3) < 1e-9)

    const g31 = resultFor("boss_encounter.girtablullu.v3_1.p3")
    const g31Mods = g31.inCombat.activeEffects.flatMap(e => e.resolvedDamageModifiers ?? [])
    assert.ok(Math.abs((g31Mods.find(m => m.stat === "anomalyDamageBonus")?.value ?? 0) - 0.225) < 1e-9)
    assert.ok(Math.abs((g31Mods.find(m => m.stat === "turbulenceDamageBonus")?.value ?? 0) - 0.15) < 1e-9)

    const ysyBoss = source.bosses.find(b => b.id === "boss.dream_bound_ye_shiyuan")
    for (const enc of ysyBoss.encounters) {
        const critEff = enc.playerBuffs.flatMap(pb => pb.effects).find(e => e.id.endsWith("_stunned_crit_damage_value"))
        assert.deepEqual(critEff?.requirement, { eventStunned: true }, `${enc.id} stunned critDmg should require eventStunned`)
    }
}
console.log('3.3 phase 2 boss checks passed')

const phase33PhaseThreeBossIds = source.bosses
    .filter(boss => boss.encounters.some(encounter => encounter.appearances.some(appearance =>
        appearance.modeId === "critical_assault"
        && appearance.gameVersion === "3.3"
        && appearance.phaseNo === 3)))
    .map(boss => boss.id)
assert.deepEqual(phase33PhaseThreeBossIds, [
    "boss.kusariku",
    "boss.scorched_horizon_phaethon.v3_2",
    "boss.molten_hunt",
    "boss.integrated_girtablullu.v3_3",
])

const integratedGirtablulluV33 = source.bosses.find(boss => boss.id === "boss.integrated_girtablullu.v3_3")
assert.equal(integratedGirtablulluV33?.target.defense, 952.8)
assert.deepEqual(integratedGirtablulluV33?.target.weaknessElements, ["wind", "fire"])
assert.deepEqual(integratedGirtablulluV33?.target.resistanceElements, [])
assert.deepEqual(source.bosses.find(boss => boss.id === "boss.integrated_girtablullu")?.target.weaknessElements, [])
assert.deepEqual(source.bosses.find(boss => boss.id === "boss.integrated_girtablullu.v3_2")?.target.weaknessElements, [])
assert.deepEqual(source.bosses.find(boss => boss.id === "boss.molten_hunt")?.target.weaknessElements, ["ice", "wind"])
assert.deepEqual(source.bosses.find(boss => boss.id === "boss.kusariku")?.target.weaknessElements, ["electric", "fire"])

const moltenHuntPhase33P3 = resultFor("boss_encounter.molten_hunt.v3_3.p3")
assert.equal(moltenHuntPhase33P3.inCombat.buffTotals.critDmg, 0.75)
assert.equal(
    moltenHuntPhase33P3.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "anomalyDamageBonus")?.value,
    -0.3,
)
for (const stacks of [0, 1, 3]) {
    const id = "boss_encounter.molten_hunt.v3_3.p3"
    const result = resultFor(id, { [id]: { effects: { molten_hunt_v3_3_p3_overheat_crit_dmg: { stacks } } } })
    assert.equal(result.inCombat.buffTotals.critDmg, stacks * 0.25)
}

const kusarikuPhase33P3 = resultFor("boss_encounter.kusariku.v3_3.p3")
assert.equal(kusarikuPhase33P3.inCombat.buffTotals.lacerationDmg, 0.8)
assert.equal(
    kusarikuPhase33P3.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "anomalyDamageBonus")?.value,
    -0.4,
)
for (const stacks of [0, 1, 4]) {
    const id = "boss_encounter.kusariku.v3_3.p3"
    const result = resultFor(id, { [id]: { effects: { kusariku_v3_3_p3_see_through_laceration_dmg: { stacks } } } })
    assert.equal(result.inCombat.buffTotals.lacerationDmg, stacks * 0.2)
}

const scorchedPhase33P3 = resultFor("boss_encounter.scorched_horizon_phaethon.v3_3.p3")
assert.equal(scorchedPhase33P3.inCombat.buffTotals.critDmg, 0)
assert.equal(
    scorchedPhase33P3.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .find(effect => effect.stat === "anomalyDamageBonus")?.value,
    0.3,
)
for (const stacks of [0, 1, 5]) {
    const id = "boss_encounter.scorched_horizon_phaethon.v3_3.p3"
    const result = resultFor(id, { [id]: { effects: { scorched_horizon_phaethon_v3_3_departing_flame_crit_dmg: { stacks } } } })
    assert.ok(Math.abs(result.inCombat.buffTotals.critDmg - stacks * -0.25) < 1e-9)
}

const integratedGirtablulluPhase33P3 = resultFor("boss_encounter.integrated_girtablullu.v3_3.p3")
const integratedGirtablulluPhase33P3Modifiers = integratedGirtablulluPhase33P3.inCombat.activeEffects
    .flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(integratedGirtablulluPhase33P3.inCombat.buffTotals.critDmg, 1.2)
assert.equal(integratedGirtablulluPhase33P3Modifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.2)
assert.equal(integratedGirtablulluPhase33P3Modifiers.find(effect => effect.stat === "sharpDmgBonus")?.value, 0.65)
assert.equal(integratedGirtablulluPhase33P3.inCombat.buffTotals.lacerationDmg, 0.25)
assert.equal(
    integratedGirtablulluPhase33P3.inCombat.panel.anomalyProficiency
    - integratedGirtablulluPhase33P3.outOfCombat.panel.anomalyProficiency,
    20,
)

const phase33PhaseThreeEncounters = {
    "boss.molten_hunt": "boss_encounter.molten_hunt.v3_3.p3",
    "boss.kusariku": "boss_encounter.kusariku.v3_3.p3",
    "boss.scorched_horizon_phaethon.v3_2": "boss_encounter.scorched_horizon_phaethon.v3_3.p3",
    "boss.integrated_girtablullu.v3_3": "boss_encounter.integrated_girtablullu.v3_3.p3",
}
for (const [bossId, encounterId] of Object.entries(phase33PhaseThreeEncounters)) {
    const encounter = source.bosses.find(boss => boss.id === bossId)?.encounters
        .find(candidate => candidate.id === encounterId)
    assert.ok(encounter, `${bossId} should keep the 3.3 phase 3 encounter`)
    assert.deepEqual(encounter.appearances, [{
        modeId: "critical_assault",
        gameVersion: "3.3",
        phaseNo: 3,
        startDate: "2026-11-20",
        endDate: "2026-12-02",
    }])
    assert.equal(encounter.sources[0]?.url, "https://zzz.nanoka.cc/boss/690501")
}
assert.deepEqual(
    source.bosses.find(boss => boss.id === "boss.molten_hunt")?.encounters
        .find(candidate => candidate.id === "boss_encounter.molten_hunt.v3_3.p3")?.recommendedSpecialties,
    [],
)
assert.deepEqual(
    source.bosses.find(boss => boss.id === "boss.kusariku")?.encounters
        .find(candidate => candidate.id === "boss_encounter.kusariku.v3_3.p3")?.recommendedSpecialties,
    ["armorer"],
)
assert.deepEqual(
    source.bosses.find(boss => boss.id === "boss.scorched_horizon_phaethon.v3_2")?.encounters
        .find(candidate => candidate.id === "boss_encounter.scorched_horizon_phaethon.v3_3.p3")?.recommendedSpecialties,
    ["anomaly"],
)
console.log('3.3 phase 3 boss checks passed')

const phase34PhaseOneBossIds = source.bosses
    .filter(boss => boss.encounters.some(encounter => encounter.appearances.some(appearance =>
        appearance.modeId === "critical_assault"
        && appearance.gameVersion === "3.4"
        && appearance.phaseNo === 1)))
    .map(boss => boss.id)
assert.deepEqual(phase34PhaseOneBossIds, [
    "boss.scorched_horizon_phaethon.v3_2",
    "boss.ether_mutant_trivia",
    "boss.newborn_knot_nameless_vessel",
    "boss.integrated_kusariku",
])

const visibleBossEncounterIdSet = new Set(meta.bossCombatBuffs.map(buff => buff.id))
for (const visibleId of [
    "boss_encounter.newborn_knot_nameless_vessel.v3_4.p1",
    "boss_encounter.integrated_kusariku.v3_4.p1",
    "boss_encounter.scorched_horizon_phaethon.v3_4.p1",
    "boss_encounter.ether_mutant_trivia.v3_4.p1",
    "boss_encounter.integrated_girtablullu_stagnant_aberrant.v3_4.p2",
    "boss_encounter.newborn_knot_nameless_vessel.v3_4.p2",
    "boss_encounter.dream_bound_ye_shiyuan.v3_4.p2",
    "boss_encounter.girtablullu.v3_4.p2",
    "boss_encounter.integrated_girtablullu_stagnant_aberrant.v3_4.p3",
    "boss_encounter.kusariku.v3_4.p3",
    "boss_encounter.typhon_destroyer.v3_4.p3",
    "boss_encounter.ether_mutant_trivia.v3_4.p3",
]) {
    assert.equal(visibleBossEncounterIdSet.has(visibleId), true, `${visibleId} should be visible in meta`)
}
assert.equal(
    meta.bosses.some(boss => boss.id === "boss.integrated_girtablullu_stagnant_aberrant.v3_4"),
    true,
    "Released 3.4 phase 2 boss variant must be visible in meta.bosses",
)

const newbornKnotP1 = resultFor("boss_encounter.newborn_knot_nameless_vessel.v3_4.p1")
const newbornKnotP1Mods = newbornKnotP1.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(newbornKnotP1.damage.multipliers.stun, 1.7)
assert.equal(newbornKnotP1Mods.find(effect => effect.stat === "sharpDmgBonus")?.value, 0.3)
assert.equal(newbornKnotP1Mods.find(effect => effect.stat === "anomalyDamageBonus")?.value, -0.4)

// 3.4 p2 新生之结·无名容盏 (official wiki 2392): Perfect Counter +35% Stun DMG Multiplier & +30% Laceration DMG; Stunned +15% Laceration DMG; Anomaly DMG -40%
const newbornKnotP2Base = calculateInCombatPanel(catalog, {
    agentId: "sunbringer",
    wEngineId: "zzz_wiki_2330",
    wEngineModificationLevel: 1,
    coreSkillLevel: "F",
    driveDiscs: [],
    combatBuffs: { activeBuffIds: ["boss_encounter.newborn_knot_nameless_vessel.v3_4.p2"], runtimeInputs: {} },
    damage: {
        selectedEventId: "nk-p2-stunned",
        events: [
            {
                id: "nk-p2-stunned",
                kind: "sharp",
                damageElement: "fire",
                skillMultiplier: 100,
                critMode: "lacerationCrit",
                count: 1,
                stunned: true,
            },
            {
                id: "nk-p2-unstunned",
                kind: "sharp",
                damageElement: "fire",
                skillMultiplier: 100,
                critMode: "lacerationCrit",
                count: 1,
                stunned: false,
            },
        ],
        target: { defense: 952.8, levelCoefficient: 794, stunMultiplier: 1.5 },
    },
})
const newbornKnotP2Mods = newbornKnotP2Base.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.ok(Math.abs(newbornKnotP2Base.inCombat.buffTotals.lacerationDmg - 0.3) < 1e-9)
assert.ok(Math.abs(newbornKnotP2Base.damage.events[0].multipliers.stun - 1.85) < 1e-9)
assert.ok(
    Math.abs(
        newbornKnotP2Base.damage.events[0].multipliers.lacerationDmg
        - (newbornKnotP2Base.outOfCombat.panel.lacerationDmg + 0.45),
    ) < 1e-9,
    "新生之结 3.4 p2 stunned event should receive +30% counter +15% stunned lacerationDmg",
)
assert.ok(
    Math.abs(
        newbornKnotP2Base.damage.events[1].multipliers.lacerationDmg
        - (newbornKnotP2Base.outOfCombat.panel.lacerationDmg + 0.3),
    ) < 1e-9,
    "新生之结 3.4 p2 unstunned event should receive only +30% counter lacerationDmg",
)
assert.equal(newbornKnotP2Mods.find(effect => effect.stat === "anomalyDamageBonus")?.value, -0.4)
assert.equal(newbornKnotP2Mods.find(effect => effect.stat === "sharpDmgBonus"), undefined)

const integratedKusarikuP1 = resultFor("boss_encounter.integrated_kusariku.v3_4.p1")
const integratedKusarikuP1Mods = integratedKusarikuP1.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(integratedKusarikuP1.inCombat.buffTotals.lacerationDmg, 0.2)
assert.equal(integratedKusarikuP1Mods.find(effect => effect.stat === "sharpDmgBonus")?.value, 0.6)
assert.equal(integratedKusarikuP1Mods.find(effect => effect.stat === "anomalyDamageBonus"), undefined)

for (const phase of [2, 3]) {
    const result = resultFor(`boss_encounter.integrated_girtablullu_stagnant_aberrant.v3_4.p${phase}`)
    const modifiers = result.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
    assert.equal(modifiers.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.3)
    assert.equal(modifiers.find(effect => effect.stat === "sharpDmgBonus")?.value, 0.8)
    assert.equal(result.inCombat.buffTotals.lacerationDmg, 0.15)
    assert.equal(result.inCombat.buffTotals.anomalyProficiencyFlat, 40)
    assert.equal(result.inCombat.buffTotals.dmgBonus, withoutBoss.inCombat.buffTotals.dmgBonus)
}

const girtablulluV34P2 = resultFor("boss_encounter.girtablullu.v3_4.p2")
const girtablulluV34P2Mods = girtablulluV34P2.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(girtablulluV34P2Mods.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.225)
assert.equal(girtablulluV34P2Mods.find(effect => effect.stat === "turbulenceDamageBonus")?.value, 0.15)
assert.equal(girtablulluV34P2.damage.multipliers.stun, 1.8)

const kusarikuV34P3 = resultFor("boss_encounter.kusariku.v3_4.p3")
const kusarikuV34P3Mods = kusarikuV34P3.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(kusarikuV34P3.inCombat.buffTotals.lacerationDmg, 0.6)
assert.equal(kusarikuV34P3Mods.find(effect => effect.stat === "anomalyDamageBonus")?.value, -0.4)

const triviaV34P3 = resultFor("boss_encounter.ether_mutant_trivia.v3_4.p3")
const waxWing = triviaV34P3.inCombat.activeEffects.flatMap(effect => effect.resolvedDamageModifiers ?? [])
assert.equal(waxWing.find(effect => effect.stat === "anomalyDamageBonus")?.value, 0.3)

for (const [categoryId, moveId, rowId] of [
    ["basic", "quick_sword", "hit_1"],
    ["chain", "chain_cut_evil", "damage"],
    ["chain", "ultimate_chase_cloud_thunder", "damage"],
]) {
    const events = [false, true].map(stunned => ({
        id: `${moveId}-${stunned}`, kind: "direct", count: 1, stunned,
        skillRef: { agentSkillId: "ye_shunguang", categoryId, moveId, rowId, level: 12 },
    }))
    const typhon = calculateInCombatPanel(catalog, {
        ...exampleInput,
        combatBuffs: { activeBuffIds: ["boss_encounter.typhon_destroyer.v3_4.p3"], runtimeInputs: {} },
        damage: { events, selectedEventId: events[0].id, target: { defense: 952.8, levelCoefficient: 794 } },
    })
    assert.deepEqual(typhon.damage.events.map(event => event.multipliers.directDamageBonus),
        [0, categoryId === "chain" ? 0.6 : 0], `提丰满层只加成失衡期的连携技与终结技：${moveId}`)
}

console.log('3.4 phases 1-3 boss checks passed')
