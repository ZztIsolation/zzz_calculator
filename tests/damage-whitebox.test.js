import { ceilPanelStatInteger, floorPanelStatInteger, ceilDamageDisplayInteger } from "../core/calculator-core.js"
import { attachDeterministicDamageDisplay, sheerForceBreakdown } from "../core/panelNumbers.js"
import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    buildMeta,
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import {
    GENERATED_HIT_TOTAL_ROW_ID,
    damageSkillRowsWithGeneratedTotals,
    skillRowValue,
} from "../core/skillMultiplierCandidates.js"
import { expandCalculationConfigSkillGroups } from "../core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const exampleInput = catalog.examples.yeShunguang.input
const meta = buildMeta(catalog)
assert.ok(meta.agentSkills.some(item => item.id === "ye_shunguang"), "Meta should expose agent skill catalogs")
assert.deepEqual(
    meta.agents.find(item => item.id === "ye_shunguang")?.importantPanelStats,
    ["atk", "critRate", "critDmg", "penFlat"],
    "Meta should expose the maintained important panel stats",
)
const miyabiSkillCatalog = meta.agentSkills.find(item => item.id === "hoshimi_miyabi")
assert.ok(miyabiSkillCatalog, "Meta should expose Miyabi skill catalog")
assert.ok(
    miyabiSkillCatalog.categories.every(category =>
        category.moves.every(move => move.damageElement === "ice")
    ),
    "Every stored Miyabi skill row should settle as ice",
)
const yixuan = meta.agents.find(item => item.id === "yixuan")
assert.ok(yixuan, "Meta should expose Yixuan")
assert.equal(yixuan.attribute, "xuanmo", "Yixuan should use Xuanmo as the display attribute")
assert.equal(yixuan.damageElement, "ether", "Yixuan Xuanmo damage should settle as ether")
assert.equal(yixuan.specialty, "rupture", "Yixuan should use rupture specialty")
assert.equal(yixuan.defaultCalculationConfig?.mode, "custom", "Yixuan should use the maintained custom default calculation")
const yixuanSkillCatalog = meta.agentSkills.find(item => item.id === "yixuan")
assert.ok(yixuanSkillCatalog, "Meta should expose Yixuan skill catalog")
assert.ok(
    yixuanSkillCatalog.categories.every(category =>
        category.moves.every(move => move.damageElement === "ether"
            && move.rows.every(row => row.kind !== "damageMultiplier" || row.damageBasis === "sheerForce"))
    ),
    "Every stored Yixuan damage row should settle as ether and use sheer force",
)

function clone(value) {
    return JSON.parse(JSON.stringify(value))
}

function cloneCatalog(value) {
    const next = clone(value)
    delete next.agentsMap
    delete next.wEnginesMap
    delete next.driveDiscSetsMap
    return next
}

function minimalInput(overrides = {}) {
    return {
        agentId: exampleInput.agentId,
        wEngineId: exampleInput.wEngineId,
        driveDiscs: [],
        ...overrides,
    }
}

function approx(actual, expected, message) {
    assert.ok(
        Math.abs(actual - expected) < 1e-6,
        `${message}: expected ${expected}, got ${actual}`,
    )
}

function zeroResistanceTarget(overrides = {}) {
    return {
        defense: 953,
        levelCoefficient: 794,
        resistanceByElement: {
            physical: 0,
            fire: 0,
            ice: 0,
            electric: 0,
            ether: 0,
        },
        ...overrides,
    }
}

function calculateStunEvent(event, { targetOverrides = {}, inputOverrides = {} } = {}) {
    return calculateInCombatPanel(catalog, minimalInput({
        ...inputOverrides,
        damage: {
            agentLevel: 60,
            selectedEventId: event.id,
            events: [event],
            target: zeroResistanceTarget(targetOverrides),
        },
    }))
}

function assertStunMultiplierScales({ label, event, inputOverrides = {} }) {
    const base = calculateStunEvent({ ...event, stunned: false }, {
        inputOverrides,
        targetOverrides: {
            stunned: true,
            stunMultiplierPercent: 150,
        },
    })
    const stunned = calculateStunEvent({ ...event, stunned: true }, {
        inputOverrides,
        targetOverrides: {
            stunned: false,
            stunMultiplierPercent: 150,
        },
    })

    assert.ok(base.damage.finalDamage > 0, `${label} baseline damage should be positive`)
    approx(base.damage.multipliers.stun, 1, `${label} unstunned multiplier`)
    approx(stunned.damage.multipliers.stun, 1.5, `${label} stunned multiplier`)
    approx(stunned.damage.finalDamage, base.damage.finalDamage * 1.5, `${label} stunned damage`)
    assert.ok(
        stunned.damage.whiteBoxRows.some(row => row.label === "失衡乘区" && Number(row.value) === 1.5),
        `${label} whitebox should expose the stun multiplier`,
    )
}

function skillMove(skillId, categoryId, moveId) {
    const skill = catalog.agentSkills.find(item => item.id === skillId)
    assert.ok(skill, `Missing skill catalog ${skillId}`)
    const category = (skill.categories ?? []).find(item => item.id === categoryId)
    assert.ok(category, `Missing skill category ${skillId}.${categoryId}`)
    const move = (category.moves ?? []).find(item => item.id === moveId)
    assert.ok(move, `Missing skill move ${skillId}.${categoryId}.${moveId}`)
    return { category, move }
}

function generatedTotalRow(skillId, categoryId, moveId) {
    const { category, move } = skillMove(skillId, categoryId, moveId)
    const row = damageSkillRowsWithGeneratedTotals(category, move)
        .find(item => item.id === GENERATED_HIT_TOTAL_ROW_ID)
    return { category, move, row }
}

function sourceRowTotal(category, move, rowIds, level) {
    return rowIds.reduce((total, rowId) => {
        const row = (move.rows ?? []).find(item => item.id === rowId)
        assert.ok(row, `Missing source row ${rowId}`)
        return total + skillRowValue(category, move, row, level)
    }, 0)
}

const exampleResult = calculateInCombatPanel(catalog, exampleInput)
assert.deepEqual(
    exampleResult.outOfCombat.ignoredEffects,
    [],
    "Out-of-combat ignored effects should not include in-combat-only W-Engine or Drive Disc 4-piece Buffs",
)

const normalBoss = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        target: {
            presetId: "normal-boss",
            levelCoefficient: 794,
        },
    },
}))
approx(
    normalBoss.damage.multipliers.defense,
    794 / (794 + 952.8),
    "Normal Boss defense multiplier should match 794 / (794 + 952.8)",
)
assert.equal(normalBoss.damage.multipliers.resistance, 1)

const directStunEvent = {
    id: "direct-stun",
    kind: "direct",
    damageElement: "physical",
    skillMultiplier: 100,
    critMode: "nonCrit",
}
assertStunMultiplierScales({
    label: "Direct damage",
    event: directStunEvent,
})
const defaultStunnedDirect = calculateStunEvent(directStunEvent)
approx(defaultStunnedDirect.damage.multipliers.stun, 1.5, "Events without an explicit stun state should default to stunned")
const explicitUnstunnedDirect = calculateStunEvent({ ...directStunEvent, stunned: false })
const configuredUnstunnedDirect = calculateStunEvent(directStunEvent, {
    targetOverrides: {
        stunned: false,
        stunMultiplierPercent: 200,
    },
})
approx(
    explicitUnstunnedDirect.damage.finalDamage,
    configuredUnstunnedDirect.damage.finalDamage,
    "Explicit event stun state and migrated legacy target state should agree",
)

const stunMultiplierBonusCatalog = cloneCatalog(catalog)
stunMultiplierBonusCatalog.combatBuffs.push({
    id: "test.damage.stun_multiplier_bonus",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "stun_multiplier_bonus",
            type: "fixed",
            stat: "stunDmgMultiplierBonus",
            value: 20,
            mode: "flat",
        },
    ],
})
const directStunnedNoBonus = calculateStunEvent(directStunEvent, {
    targetOverrides: {
        stunned: true,
        stunMultiplierPercent: 150,
    },
})
const directStunnedWithBonus = calculateInCombatPanel(stunMultiplierBonusCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.stun_multiplier_bonus"],
    },
    damage: {
        agentLevel: 60,
        selectedEventId: directStunEvent.id,
        events: [directStunEvent],
        target: zeroResistanceTarget({
            stunned: true,
            stunMultiplierPercent: 150,
        }),
    },
}))
approx(directStunnedWithBonus.damage.multipliers.stun, 1.7, "Stun multiplier bonus should add to active stun multiplier")
approx(
    directStunnedWithBonus.damage.finalDamage,
    directStunnedNoBonus.damage.finalDamage * (1.7 / 1.5),
    "Stun multiplier bonus should scale stunned direct damage",
)
assert.match(
    directStunnedWithBonus.damage.whiteBoxRows.find(row => row.label === "失衡乘区")?.formula ?? "",
    /失衡易伤倍率加算 20%/,
)
const directUnstunnedWithBonus = calculateInCombatPanel(stunMultiplierBonusCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.stun_multiplier_bonus"],
    },
    damage: {
        agentLevel: 60,
        selectedEventId: directStunEvent.id,
        events: [directStunEvent],
        target: zeroResistanceTarget({
            stunned: false,
            stunMultiplierPercent: 150,
        }),
    },
}))
approx(directUnstunnedWithBonus.damage.multipliers.stun, 1, "Stun multiplier bonus should stay inactive while target is unstunned")

const directStunnedWithLiuyinCinemaTwo = calculateInCombatPanel(catalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["liuyin.cinema_2.complaint_damage_bonus"],
    },
    damage: {
        agentLevel: 60,
        selectedEventId: directStunEvent.id,
        events: [{ ...directStunEvent, stunned: true }],
        target: zeroResistanceTarget({
            stunMultiplierPercent: 150,
        }),
    },
}))
approx(directStunnedWithLiuyinCinemaTwo.damage.multipliers.dmg, 1.15, "Liuyin Cinema 2 team damage multiplier")
approx(directStunnedWithLiuyinCinemaTwo.damage.multipliers.stun, 1.7, "Liuyin Cinema 2 stun multiplier")
approx(
    directStunnedWithLiuyinCinemaTwo.damage.finalDamage,
    directStunnedNoBonus.damage.finalDamage * 1.15 * (1.7 / 1.5),
    "Liuyin Cinema 2 should apply team damage and stun multiplier bonuses together",
)

stunMultiplierBonusCatalog.combatBuffs.push({
    id: "test.damage.stun_multiplier_bonus_always",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "stun_multiplier_bonus_always",
            type: "fixed",
            stat: "stunDmgMultiplierBonusAlways",
            value: 20,
            mode: "flat",
        },
    ],
})
const directUnstunnedWithAlwaysBonus = calculateInCombatPanel(stunMultiplierBonusCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.stun_multiplier_bonus_always"],
    },
    damage: {
        agentLevel: 60,
        selectedEventId: directStunEvent.id,
        events: [directStunEvent],
        target: zeroResistanceTarget({
            stunned: false,
            stunMultiplierPercent: 150,
        }),
    },
}))
approx(directUnstunnedWithAlwaysBonus.damage.multipliers.stun, 1.2, "Always-active stun multiplier bonus should affect unstunned targets")

const elementalTargetModifierCatalog = cloneCatalog(catalog)
elementalTargetModifierCatalog.combatBuffs.push({
    id: "test.damage.electric_only_def_ignore",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "electric_only_def_ignore",
            type: "fixed",
            stat: "enemyDefIgnore",
            value: 20,
            mode: "flat",
            appliesTo: {
                elements: ["electric"],
            },
        },
    ],
})
const electricOnlyDefIgnoreTarget = zeroResistanceTarget({
    defense: 1000,
    levelCoefficient: 1000,
})
function calculateElectricOnlyDefIgnore(element, activeBuffIds = []) {
    return calculateInCombatPanel(elementalTargetModifierCatalog, minimalInput({
        combatBuffs: {
            activeBuffIds,
        },
        damage: {
            agentLevel: 60,
            selectedEventId: `electric-only-def-ignore-${element}`,
            events: [{
                ...directStunEvent,
                id: `electric-only-def-ignore-${element}`,
                damageElement: element,
            }],
            target: electricOnlyDefIgnoreTarget,
        },
    }))
}
const electricOnlyDefIgnoreElectricBase = calculateElectricOnlyDefIgnore("electric")
const electricOnlyDefIgnoreElectric = calculateElectricOnlyDefIgnore("electric", ["test.damage.electric_only_def_ignore"])
const electricOnlyDefIgnoreFireBase = calculateElectricOnlyDefIgnore("fire")
const electricOnlyDefIgnoreFire = calculateElectricOnlyDefIgnore("fire", ["test.damage.electric_only_def_ignore"])
assert.ok(
    electricOnlyDefIgnoreElectric.damage.multipliers.defense > electricOnlyDefIgnoreElectricBase.damage.multipliers.defense,
    "Element-filtered target modifier should affect matching damage element",
)
approx(
    electricOnlyDefIgnoreFire.damage.multipliers.defense,
    electricOnlyDefIgnoreFireBase.damage.multipliers.defense,
    "Element-filtered target modifier should not affect other damage elements",
)

const anomalyStunInput = {
    combatBuffs: {
        manualStats: [
            {
                id: "test-stun-anomaly-proficiency",
                stat: "anomalyProficiency",
                value: 100,
                mode: "flat",
            },
        ],
    },
}

// Legacy saved Buffs may still contain the retired enemy-damage-taken field.
// They must be inert in both the result and the white-box contract.
const legacyEnemyDamageTakenCatalog = cloneCatalog(catalog)
legacyEnemyDamageTakenCatalog.combatBuffs.push({
    id: "test.legacy.enemy_damage_taken",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "legacy_enemy_damage_taken",
            type: "damageModifier",
            kind: "enemyDamageTakenBonus",
            value: 300,
        },
        {
            id: "legacy_enemy_damage_taken_stat",
            type: "fixed",
            stat: "enemyDamageTakenBonus",
            value: 300,
        },
    ],
})
const legacyDirectInput = minimalInput({
    combatBuffs: { activeBuffIds: ["test.legacy.enemy_damage_taken"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "legacy-direct",
        events: [{ ...directStunEvent, id: "legacy-direct" }],
        target: zeroResistanceTarget(),
    },
})
const legacyDirect = calculateInCombatPanel(legacyEnemyDamageTakenCatalog, legacyDirectInput)
const baselineDirect = calculateInCombatPanel(catalog, legacyDirectInput)
approx(legacyDirect.damage.finalDamage, baselineDirect.damage.finalDamage, "Legacy enemy damage taken must not change direct damage")
assert.equal(Object.hasOwn(legacyDirect.damage.multipliers, "enemyDamageTaken"), false)
assert.equal(Object.hasOwn(legacyDirect.damage.targetBreakdown, "enemyDamageTakenMultiplier"), false)
assert.equal(
    legacyDirect.damage.events.every(event => !Object.hasOwn(event.multipliers ?? {}, "enemyDamageTaken")),
    true,
)
assert.equal(legacyDirect.damage.whiteBoxRows.some(row => row.label === "敌方承伤乘区"), false)
assert.equal(
    legacyDirect.inCombat.activeEffects
        .flatMap(effect => effect.resolvedDamageModifiers ?? [])
        .some(effect => effect.stat === "enemyDamageTakenBonus" || effect.kind === "enemyDamageTakenBonus"),
    false,
)

const legacyAnomalyInput = minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.legacy.enemy_damage_taken"],
        manualStats: [{ id: "legacy-anomaly-proficiency", stat: "anomalyProficiency", value: 100, mode: "flat" }],
    },
    damage: {
        agentLevel: 60,
        selectedEventId: "legacy-anomaly",
        events: [{ id: "legacy-anomaly", kind: "anomaly", anomalyEffect: "assault" }],
        target: zeroResistanceTarget(),
    },
})
const legacyAnomaly = calculateInCombatPanel(legacyEnemyDamageTakenCatalog, legacyAnomalyInput)
const baselineAnomaly = calculateInCombatPanel(catalog, legacyAnomalyInput)
approx(legacyAnomaly.damage.finalDamage, baselineAnomaly.damage.finalDamage, "Legacy enemy damage taken must not change anomaly damage")
assert.equal(legacyAnomaly.damage.whiteBoxRows.some(row => row.label === "敌方承伤乘区"), false)

assertStunMultiplierScales({
    label: "Attribute anomaly damage",
    event: {
        id: "assault-stun",
        kind: "anomaly",
        anomalyEffect: "assault",
    },
    inputOverrides: anomalyStunInput,
})
assertStunMultiplierScales({
    label: "Disorder damage",
    event: {
        id: "burn-disorder-stun",
        kind: "disorder",
        previousAnomalyEffect: "burn",
        elapsedSeconds: 0,
    },
    inputOverrides: anomalyStunInput,
})

for (const [level, expectedPercent] of [
    [1, 79.4],
    [12, 159.7],
    [16, 188.9],
]) {
    const skillResult = calculateInCombatPanel(catalog, minimalInput({
        damage: {
            skillMultiplier: 1,
            skillRef: {
                agentSkillId: "ye_shunguang",
                categoryId: "basic",
                moveId: "quick_sword",
                rowId: "hit_1",
                level,
            },
            target: {
                defense: 953,
                levelCoefficient: 794,
            },
        },
    }))
    approx(skillResult.damage.input.skillMultiplier, expectedPercent / 100, `Skill ref LV${level} multiplier`)
    assert.match(
        skillResult.damage.whiteBoxRows.find(row => row.label === "技能倍率")?.formula ?? "",
        new RegExp(`LV${level}$`),
    )
}

const currentLevelSkillRef = {
    agentSkillId: "ye_shunguang",
    categoryId: "basic",
    moveId: "quick_sword",
    rowId: "hit_1",
    level: 12,
}
const currentLevelOne = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        skillLevelsByCategory: { basic: 1 },
        skillRef: currentLevelSkillRef,
    },
}))
const currentLevelTwelve = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        skillLevelsByCategory: { basic: 12 },
        skillRef: { ...currentLevelSkillRef, level: 1 },
    },
}))
approx(currentLevelOne.damage.input.skillMultiplier, 0.794, "Current Basic Attack LV1 should override the stored LV12 snapshot")
approx(currentLevelTwelve.damage.input.skillMultiplier, 1.597, "Current Basic Attack LV12 should override the stored LV1 snapshot")
assert.match(currentLevelOne.damage.whiteBoxRows.find(row => row.label === "技能倍率")?.formula ?? "", /LV1$/)
assert.match(currentLevelTwelve.damage.whiteBoxRows.find(row => row.label === "技能倍率")?.formula ?? "", /LV12$/)
assert.ok(currentLevelTwelve.damage.finalDamage > currentLevelOne.damage.finalDamage, "Changing the current skill level should change white-box damage")

const explicitLegacyLevel = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        skillRef: { ...currentLevelSkillRef, level: 1 },
    },
}))
const defaultCatalogLevel = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        skillRef: { ...currentLevelSkillRef, level: undefined },
    },
}))
approx(explicitLegacyLevel.damage.input.skillMultiplier, 0.794, "Legacy explicit skill level should remain supported without a current-level map")
approx(defaultCatalogLevel.damage.input.skillMultiplier, 1.597, "Missing current and explicit levels should use the catalog default")

assert.throws(
    () => calculateInCombatPanel(catalog, minimalInput({
        damage: {
            skillLevelsByCategory: { basic: 99 },
            skillRef: currentLevelSkillRef,
        },
    })),
    /Skill level out of range.*: 99/,
)

for (const event of [
    { id: "manual", kind: "direct", skillMultiplier: 100, critMode: "expected" },
    { id: "anomaly", kind: "anomaly", anomalyEffect: "assault", procCount: 1 },
]) {
    const atLevelOne = calculateInCombatPanel(catalog, minimalInput({
        damage: { skillLevelsByCategory: { basic: 1 }, selectedEventId: event.id, events: [event] },
    }))
    const atLevelTwelve = calculateInCombatPanel(catalog, minimalInput({
        damage: { skillLevelsByCategory: { basic: 12 }, selectedEventId: event.id, events: [event] },
    }))
    approx(atLevelOne.damage.finalDamage, atLevelTwelve.damage.finalDamage, `${event.kind} damage without a skill ref should ignore ordinary skill levels`)
}

for (const coreSkillLevel of ["none", "A", "F"]) {
    const expectedMultiplier = { none: 7.5, A: 8.75, F: 15 }[coreSkillLevel]
    const coreSkillResult = calculateInCombatPanel(catalog, minimalInput({
        agentId: "hoshimi_miyabi",
        wEngineId: "hailfall_star_palace",
        coreSkillLevel,
        damage: {
            skillLevelsByCategory: { core_skill: "A" },
            skillRef: {
                agentSkillId: "hoshimi_miyabi",
                categoryId: "core_skill",
                moveId: "frostburn_break",
                rowId: "damage",
                level: coreSkillLevel === "F" ? "A" : "F",
            },
        },
    }))
    approx(coreSkillResult.damage.input.skillMultiplier, expectedMultiplier, `Current Core Skill ${coreSkillLevel} should override event snapshots and category maps`)
}

assert.throws(
    () => calculateInCombatPanel(catalog, minimalInput({
        damage: {
            skillRef: {
                agentSkillId: "ye_shunguang",
                categoryId: "basic",
                moveId: "quick_sword",
                rowId: "missing",
                level: 1,
            },
        },
    })),
    /Unknown skill multiplier row/,
)

{
    const { category, move, row } = generatedTotalRow("ye_shunguang", "basic", "quick_sword")
    assert.ok(row, "Ye Shunguang quick_sword should expose generated total")
    assert.deepEqual(row.generatedFromRowIds, ["hit_1", "hit_2", "hit_3", "hit_4"])
    approx(skillRowValue(category, move, row, 12), sourceRowTotal(category, move, row.generatedFromRowIds, 12), "Ye Shunguang generated total LV12")
}

{
    const { row } = generatedTotalRow("hoshimi_miyabi", "basic", "windflower_frost")
    assert.ok(row, "Miyabi windflower_frost should expose generated total")
    assert.deepEqual(row.generatedFromRowIds, ["hit_3", "hit_4", "hit_5"])
}

{
    const { row } = generatedTotalRow("alice_thymefield", "basic", "star_rite_overture")
    assert.ok(row, "Alice star_rite_overture should expose generated total")
    assert.deepEqual(row.generatedFromRowIds, ["hit_1", "hit_2", "hit_3", "hit_4", "hit_5"])
    assert.equal(row.generatedFromRowIds.includes("hit_5_enhanced"), false)
}

for (const [skillId, categoryId, moveId] of [
    ["ye_shunguang", "basic", "clarity_cut_light_annihilation"],
    ["ye_shunguang", "special", "ex_clarity_flying_light"],
    ["hoshimi_miyabi", "special", "ex_flying_snow"],
]) {
    const { category, move } = skillMove(skillId, categoryId, moveId)
    assert.equal(
        damageSkillRowsWithGeneratedTotals(category, move).some(row => row.id === GENERATED_HIT_TOTAL_ROW_ID),
        false,
        `${skillId}.${categoryId}.${moveId} should not expose generated total`,
    )
}

{
    const level = 12
    const { category, move, row } = generatedTotalRow("ye_shunguang", "basic", "quick_sword")
    const expectedPercent = sourceRowTotal(category, move, row.generatedFromRowIds, level)
    const skillResult = calculateInCombatPanel(catalog, minimalInput({
        damage: {
            skillRef: {
                agentSkillId: "ye_shunguang",
                categoryId: "basic",
                moveId: "quick_sword",
                rowId: GENERATED_HIT_TOTAL_ROW_ID,
                level,
            },
            target: {
                defense: 953,
                levelCoefficient: 794,
            },
        },
    }))
    approx(skillResult.damage.input.skillMultiplier, expectedPercent / 100, "Generated skill ref multiplier")
    assert.match(
        skillResult.damage.whiteBoxRows.find(row => row.label === "技能倍率")?.formula ?? "",
        /总伤害倍率 LV12$/,
    )
}

const physicalResisted = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        target: {
            defense: 952.8,
            levelCoefficient: 794,
            resistanceByElement: {
                physical: 20,
            },
        },
    },
}))
approx(physicalResisted.damage.multipliers.resistance, 0.8, "20% physical RES should be a 0.8 multiplier")
approx(
    physicalResisted.damage.finalDamage,
    normalBoss.damage.finalDamage * 0.8,
    "20% physical RES should scale final damage",
)

const physicalWeakness = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        target: {
            defense: 952.8,
            levelCoefficient: 794,
            resistanceByElement: {
                physical: -20,
            },
        },
    },
}))
approx(physicalWeakness.damage.multipliers.resistance, 1.2, "-20% physical RES should be a 1.2 multiplier")

for (const [presetId, defense] of [
    ["taichu-nightmare", 476.4],
    ["normal-boss", 952.8],
    ["wandering-hunter", 1588],
]) {
    const result = calculateInCombatPanel(catalog, minimalInput({
        damage: {
            target: {
                presetId,
                levelCoefficient: 794,
            },
        },
    }))
    approx(
        result.damage.multipliers.defense,
        794 / (794 + defense),
        `${presetId} defense preset should use expected defense`,
    )
}

const comboCatalog = cloneCatalog(catalog)
comboCatalog.combatBuffs.push({
    id: "test.damage.defense_combo",
    sourceType: "boss",
    scope: "inCombat",
    effects: [
        {
            id: "def_reduction",
            type: "fixed",
            stat: "enemyDefReduction",
            value: 20,
            mode: "flat",
        },
        {
            id: "flat_def_reduction",
            type: "fixed",
            stat: "enemyDefFlatReduction",
            value: 10,
            mode: "flat",
        },
        {
            id: "pen_ratio",
            type: "fixed",
            stat: "penRatio",
            value: 10,
            mode: "flat",
        },
        {
            id: "pen_flat",
            type: "fixed",
            stat: "penFlat",
            value: 20,
            mode: "flat",
        },
    ],
})
const combo = calculateInCombatPanel(comboCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.defense_combo"],
    },
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
const reducedDefense = 953 * (1 - 0.2) - 10
const effectiveDefense = reducedDefense * (1 - 0.1) - 20
approx(combo.damage.targetBreakdown.targetDefenseAfterReduction, reducedDefense, "Reduced defense")
approx(combo.damage.targetBreakdown.effectiveDefense, effectiveDefense, "Effective defense")
approx(combo.damage.multipliers.defense, 794 / (794 + effectiveDefense), "Combined defense multiplier")
const comboDefenseRows = combo.damage.whiteBoxRows.filter(row => row.label === "防御乘区")
assert.equal(comboDefenseRows.length, 1, "Direct whitebox should expose one defense multiplier row")
assert.deepEqual(
    comboDefenseRows[0].formulaLines.map(line => line.split("=")[0].trim()),
    ["减防后防御（减防/无视防御）", "有效防御（穿透率）", "防御乘区"],
    "Defense multiplier row should include the three-step defense route",
)

const fieldCatalog = cloneCatalog(catalog)
fieldCatalog.combatBuffs.push({
    id: "test.damage.field_dmg_coverage",
    sourceType: "field",
    scope: "inCombat",
    effects: [
        {
            id: "field_dmg",
            type: "fixed",
            stat: "dmgBonus",
            value: 20,
            mode: "flat",
            coverage: { default: 0.5, min: 0, max: 1, step: 0.1 },
        },
    ],
})
const withoutField = calculateInCombatPanel(fieldCatalog, minimalInput({
    combatBuffs: { activeBuffIds: [] },
}))
const withField = calculateInCombatPanel(fieldCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.field_dmg_coverage"],
        runtimeInputs: {
            "test.damage.field_dmg_coverage": { effects: { field_dmg: { coverage: 0.75 } } },
        },
    },
}))
approx(
    withField.inCombat.panel.dmgBonus - withoutField.inCombat.panel.dmgBonus,
    0.15,
    "Field Buff runtime coverage should scale in-combat damage bonus",
)
assert.ok(withField.damage.finalDamage > withoutField.damage.finalDamage, "Field Buff should increase final damage")

const independentCoverageCatalog = cloneCatalog(catalog)
independentCoverageCatalog.combatBuffs.push({
    id: "test.damage.independent_rule_coverage",
    sourceType: "field",
    scope: "inCombat",
    effects: [
        { id: "covered_dmg", type: "fixed", stat: "dmgBonus", value: 20, mode: "flat", coverage: { default: 1, min: 0, max: 1, step: 0.1 } },
        { id: "fixed_crit", type: "fixed", stat: "critRate", value: 10, mode: "flat" },
    ],
})
const independentCoverageBaseline = calculateInCombatPanel(independentCoverageCatalog, minimalInput({
    combatBuffs: { activeBuffIds: [] },
}))
const independentCoverageResult = calculateInCombatPanel(independentCoverageCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.independent_rule_coverage"],
        runtimeInputs: {
            "test.damage.independent_rule_coverage": {
                effects: {
                    covered_dmg: { coverage: 0.5 },
                    fixed_crit: { coverage: 0 },
                },
            },
        },
    },
}))
approx(independentCoverageResult.inCombat.panel.dmgBonus - independentCoverageBaseline.inCombat.panel.dmgBonus, 0.1, "Covered child rule")
approx(independentCoverageResult.inCombat.panel.critRate - independentCoverageBaseline.inCombat.panel.critRate, 0.1, "Unauthorized sibling coverage must be ignored")

const bossRuntimeCatalog = cloneCatalog(catalog)
bossRuntimeCatalog.combatBuffs.push({
    id: "test.damage.boss_runtime_def",
    sourceType: "boss",
    scope: "inCombat",
    effects: [
        {
            id: "boss_def_runtime",
            type: "fixed",
            stat: "enemyDefReduction",
            value: 20,
            mode: "flat",
            coverage: { default: 0.5, min: 0, max: 1, step: 0.1 },
        },
    ],
})
const withBossDefaultCoverage = calculateInCombatPanel(bossRuntimeCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.boss_runtime_def"],
    },
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
const withBossFullCoverage = calculateInCombatPanel(bossRuntimeCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.boss_runtime_def"],
        runtimeInputs: {
            "test.damage.boss_runtime_def": { effects: { boss_def_runtime: { coverage: 1 } } },
        },
    },
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
approx(
    withBossDefaultCoverage.damage.targetBreakdown.targetDefenseAfterReduction,
    953 * 0.9,
    "Boss Buff default coverage should reduce defense by default coverage",
)
approx(
    withBossFullCoverage.damage.targetBreakdown.targetDefenseAfterReduction,
    953 * 0.8,
    "Boss Buff runtime coverage should override default coverage",
)
assert.ok(
    withBossFullCoverage.damage.finalDamage > withBossDefaultCoverage.damage.finalDamage,
    "Higher Boss Buff coverage should increase final damage",
)

const anomalyCombo = calculateInCombatPanel(comboCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.defense_combo"],
    },
    damage: {
        selectedEventId: "assault",
        events: [
            {
                id: "assault",
                kind: "anomaly",
                anomalyEffect: "assault",
            },
        ],
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                physical: 0,
            },
        },
    },
}))
approx(anomalyCombo.damage.targetBreakdown.targetDefenseAfterReduction, combo.damage.targetBreakdown.targetDefenseAfterReduction, "Anomaly reduced defense route should match direct")
approx(anomalyCombo.damage.targetBreakdown.effectiveDefense, combo.damage.targetBreakdown.effectiveDefense, "Anomaly effective defense route should match direct")
approx(anomalyCombo.damage.multipliers.defense, combo.damage.multipliers.defense, "Anomaly defense multiplier route should match direct")
const anomalyDefenseRows = anomalyCombo.damage.whiteBoxRows.filter(row => row.label === "防御乘区")
assert.equal(anomalyDefenseRows.length, 1, "Anomaly whitebox should expose one defense multiplier row")
assert.deepEqual(anomalyDefenseRows[0].formulaLines, comboDefenseRows[0].formulaLines)

const anomalyBonusSplitCatalog = cloneCatalog(catalog)
anomalyBonusSplitCatalog.combatBuffs.push({
    id: "test.damage.anomaly_bonus_split",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "attribute_anomaly_bonus",
            type: "damageModifier",
            kind: "anomalyDamageBonus",
            value: 25,
        },
        {
            id: "disorder_bonus",
            type: "damageModifier",
            kind: "disorderDamageBonus",
            value: 40,
        },
        {
            id: "disorder_multiplier_bonus",
            type: "damageModifier",
            kind: "disorderBaseMultiplierBonus",
            value: 25,
        },
        {
            id: "anomaly_crit_rate",
            type: "damageModifier",
            kind: "anomalyCritRate",
            value: 50,
        },
        {
            id: "anomaly_crit_dmg",
            type: "damageModifier",
            kind: "anomalyCritDmg",
            value: 100,
        },
    ],
})
const attributeAnomalyWhiteBox = calculateInCombatPanel(anomalyBonusSplitCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.anomaly_bonus_split"],
    },
    damage: {
        selectedEventId: "assault-whitebox",
        events: [
            {
                id: "assault-whitebox",
                kind: "anomaly",
                anomalyEffect: "assault",
            },
        ],
    },
}))
approx(attributeAnomalyWhiteBox.damage.multipliers.attributeAnomalyDamage, 1.25, "Attribute anomaly whitebox multiplier")
approx(attributeAnomalyWhiteBox.damage.multipliers.disorderDamage, 1, "Disorder bonus should not affect attribute anomaly whitebox")
approx(attributeAnomalyWhiteBox.damage.multipliers.anomalyCrit, 1.5, "Attribute anomaly should use anomaly crit")
assert.equal(
    attributeAnomalyWhiteBox.damage.whiteBoxRows.find(row => row.label === "属性异常增伤区")?.formula,
    "1 + 属性异常增伤 25%",
    "Attribute anomaly whitebox should expose attribute anomaly bonus row",
)
assert.ok(
    attributeAnomalyWhiteBox.damage.whiteBoxRows.some(row => row.label === "异常暴击区"),
    "Attribute anomaly whitebox should expose anomaly crit row",
)
assert.equal(
    attributeAnomalyWhiteBox.damage.whiteBoxRows.some(row => row.label === "紊乱增伤区"),
    false,
    "Attribute anomaly whitebox should not expose disorder bonus row",
)

const disorderBonusWhiteBox = calculateInCombatPanel(anomalyBonusSplitCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.anomaly_bonus_split"],
    },
    damage: {
        selectedEventId: "burn-disorder-whitebox",
        events: [
            {
                id: "burn-disorder-whitebox",
                kind: "disorder",
                previousAnomalyEffect: "burn",
                elapsedSeconds: 10,
            },
        ],
    },
}))
approx(disorderBonusWhiteBox.damage.multipliers.attributeAnomalyDamage, 1, "Attribute anomaly bonus should not affect disorder whitebox")
approx(disorderBonusWhiteBox.damage.multipliers.disorderDamage, 1.4, "Disorder whitebox multiplier")
approx(disorderBonusWhiteBox.damage.multipliers.disorderBaseMultiplierBonus, 0.25, "Disorder whitebox multiplier bonus")
approx(disorderBonusWhiteBox.damage.multipliers.anomalyCrit, 1, "Disorder should not use anomaly crit")
assert.equal(
    disorderBonusWhiteBox.damage.whiteBoxRows.find(row => row.label === "紊乱倍率")?.formula,
    "灼烧紊乱：450% + 0 × 50% + 倍率修正 25%",
    "Disorder whitebox should expose disorder multiplier bonus in the multiplier row",
)
assert.equal(
    disorderBonusWhiteBox.damage.whiteBoxRows.find(row => row.label === "紊乱增伤区")?.formula,
    "1 + 紊乱增伤 40%",
    "Disorder whitebox should expose disorder bonus row",
)
assert.equal(
    disorderBonusWhiteBox.damage.whiteBoxRows.some(row => row.label === "属性异常增伤区"),
    false,
    "Disorder whitebox should not expose attribute anomaly bonus row",
)
assert.equal(
    disorderBonusWhiteBox.damage.whiteBoxRows.some(row => row.label === "异常暴击区"),
    false,
    "Disorder whitebox should not expose anomaly crit row",
)

const frozenDisorderWhiteBox = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        selectedEventId: "frozen-disorder",
        events: [
            {
                id: "frozen-disorder",
                kind: "disorder",
                previousAnomalyEffect: "frozen",
                elapsedSeconds: 0,
                durationSeconds: 10,
            },
        ],
    },
}))
assert.equal(
    frozenDisorderWhiteBox.damage.whiteBoxRows.find(row => row.label === "紊乱倍率")?.formula,
    "霜寒紊乱：450% + 10 × 7.5%",
    "Frozen disorder whitebox should keep normal frozen formula",
)

const frostFrozenDisorderWhiteBox = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        selectedEventId: "frost-frozen-disorder",
        events: [
            {
                id: "frost-frozen-disorder",
                kind: "disorder",
                previousAnomalyEffect: "frost_frozen",
                elapsedSeconds: 3,
                durationSeconds: 20,
            },
        ],
    },
}))
assert.equal(
    frostFrozenDisorderWhiteBox.damage.whiteBoxRows.find(row => row.label === "紊乱倍率")?.formula,
    "烈霜霜寒紊乱（星见雅）：600% + 17 × 75%",
    "Miyabi frost disorder whitebox should use frost fixed multiplier",
)

const resistanceCatalog = cloneCatalog(catalog)
resistanceCatalog.combatBuffs.push({
    id: "test.damage.resistance_combo",
    sourceType: "boss",
    scope: "inCombat",
    effects: [
        {
            id: "current_res_reduction",
            type: "fixed",
            stat: "enemyResReduction",
            value: 10,
            mode: "flat",
        },
        {
            id: "physical_res_reduction",
            type: "fixed",
            stat: "enemyPhysicalResReduction",
            value: 5,
            mode: "flat",
        },
    ],
})
const withoutResistanceDebuff = calculateInCombatPanel(resistanceCatalog, minimalInput({
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                physical: 20,
            },
        },
    },
}))
const withResistanceDebuff = calculateInCombatPanel(resistanceCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.resistance_combo"],
    },
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                physical: 20,
            },
        },
    },
}))
assert.deepEqual(withResistanceDebuff.inCombat.panel, withoutResistanceDebuff.inCombat.panel)
approx(withResistanceDebuff.damage.targetBreakdown.effectiveResistance, 0.05, "Resistance reduction should lower effective resistance")
approx(withResistanceDebuff.damage.multipliers.resistance, 0.95, "Resistance reductions should increase resistance multiplier")

const resIgnoreCatalog = cloneCatalog(catalog)
resIgnoreCatalog.combatBuffs.push({
    id: "test.damage.physical_res_ignore",
    sourceType: "self",
    scope: "inCombat",
    effects: [
        {
            id: "physical_res_ignore",
            type: "fixed",
            stat: "physicalResIgnore",
            value: 20,
            mode: "flat",
        },
    ],
})
const withPhysicalIgnore = calculateInCombatPanel(resIgnoreCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.physical_res_ignore"],
    },
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                physical: 20,
            },
        },
    },
}))
approx(withPhysicalIgnore.damage.multipliers.resistance, 1, "Physical RES ignore should offset physical RES")

const allResIgnoreCatalog = cloneCatalog(catalog)
allResIgnoreCatalog.combatBuffs.push({
    id: "test.damage.all_res_ignore",
    sourceType: "self",
    scope: "inCombat",
    effects: [
        {
            id: "all_res_ignore",
            type: "fixed",
            stat: "allResIgnore",
            value: 10,
            mode: "flat",
        },
        {
            id: "physical_res_ignore_addition",
            type: "fixed",
            stat: "physicalResIgnore",
            value: 5,
            mode: "flat",
        },
    ],
})

function calculateAllResIgnoreEvent(damageElement) {
    return calculateInCombatPanel(allResIgnoreCatalog, minimalInput({
        combatBuffs: {
            activeBuffIds: ["test.damage.all_res_ignore"],
        },
        damage: {
            selectedEventId: `all-res-ignore-${damageElement}`,
            events: [{
                id: `all-res-ignore-${damageElement}`,
                kind: "direct",
                damageElement,
                skillMultiplier: 100,
                critMode: "nonCrit",
            }],
            target: {
                defense: 953,
                levelCoefficient: 794,
                resistanceByElement: {
                    [damageElement]: 20,
                },
            },
        },
    }))
}

const physicalAllResIgnore = calculateAllResIgnoreEvent("physical")
approx(physicalAllResIgnore.inCombat.panel.allResIgnore, 0.1, "All-attribute RES ignore should use stored-percent conversion")
approx(physicalAllResIgnore.damage.targetBreakdown.resIgnore, 0.15, "All and physical RES ignore should stack")
approx(physicalAllResIgnore.damage.multipliers.resistance, 0.95, "Stacked physical RES ignore should lower effective resistance")

const etherAllResIgnore = calculateAllResIgnoreEvent("ether")
approx(etherAllResIgnore.damage.targetBreakdown.resIgnore, 0.1, "All-attribute RES ignore should apply to ether damage")
approx(etherAllResIgnore.damage.multipliers.resistance, 0.9, "All-attribute RES ignore should affect a second damage element")

function calculateGlobalCurrentAttributeResistance(stats) {
    return calculateInCombatPanel(catalog, minimalInput({
        agentId: "hoshimi_miyabi",
        wEngineId: "hailfall_star_palace",
        coreSkillLevel: "F",
        combatBuffs: {
            manualStats: stats.map((stat, index) => ({ id: `current-res-${index}`, value: 10, mode: "flat", stat })),
        },
        damage: {
            selectedEventId: "current-attribute-resistance",
            events: [{
                id: "current-attribute-resistance",
                kind: "direct",
                damageElement: "ice",
                skillMultiplier: 100,
                critMode: "nonCrit",
            }],
            target: {
                defense: 953,
                levelCoefficient: 794,
                resistanceByElement: { ice: 30 },
            },
        },
    }))
}

const currentAttributeResistanceAliases = calculateGlobalCurrentAttributeResistance(["enemyResReduction", "iceResIgnore"])
const explicitIceResistanceStats = calculateGlobalCurrentAttributeResistance(["enemyIceResReduction", "iceResIgnore"])
approx(currentAttributeResistanceAliases.damage.targetBreakdown.enemyResReduction, 0.1, "Current-attribute reduction alias should reduce matching resistance")
approx(currentAttributeResistanceAliases.damage.targetBreakdown.resIgnore, 0.1, "Resolved current-attribute resistance ignore should affect matching resistance")
approx(currentAttributeResistanceAliases.damage.multipliers.resistance, explicitIceResistanceStats.damage.multipliers.resistance, "Current-attribute aliases should preserve the explicit-element resistance multiplier")
approx(currentAttributeResistanceAliases.damage.finalDamage, explicitIceResistanceStats.damage.finalDamage, "Current-attribute aliases should preserve explicit-element final damage")

const highResistanceClamp = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                physical: 150,
            },
        },
    },
}))
approx(highResistanceClamp.damage.multipliers.resistance, 0.01, "Resistance multiplier should not go below 0.01")
approx(highResistanceClamp.damage.targetBreakdown.rawResistanceMultiplier, -0.5, "Raw resistance multiplier should remain available before clamping")

const lowResistanceClamp = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                physical: -150,
            },
        },
    },
}))
approx(lowResistanceClamp.damage.multipliers.resistance, 2, "Resistance multiplier should not go above 2")
approx(lowResistanceClamp.damage.targetBreakdown.rawResistanceMultiplier, 2.5, "Raw high resistance multiplier should remain available before clamping")

const anbyElectric = calculateInCombatPanel(catalog, minimalInput({
    agentId: "anby_demara",
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                physical: 80,
                electric: 20,
            },
        },
    },
}))
assert.equal(anbyElectric.damage.targetBreakdown.damageElement, "electric")
approx(anbyElectric.damage.multipliers.resistance, 0.8, "Anby should use electric RES, not physical RES")

const miyabiIce = calculateInCombatPanel(catalog, minimalInput({
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                ice: 20,
                physical: 80,
            },
        },
    },
}))
assert.equal(miyabiIce.damage.targetBreakdown.damageElement, "ice")
approx(miyabiIce.damage.multipliers.resistance, 0.8, "Miyabi frost attribute should settle as ice damage")

const miyabiWithIceBonus = calculateInCombatPanel(catalog, minimalInput({
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    combatBuffs: {
        manualStats: [
            {
                id: "miyabi-ice-dmg",
                stat: "iceDmg",
                value: 30,
                mode: "flat",
            },
        ],
    },
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                ice: 20,
            },
        },
    },
}))
approx(
    miyabiWithIceBonus.damage.multipliers.dmg,
    miyabiIce.damage.multipliers.dmg + 0.3,
    "Miyabi frost attribute should use ice damage bonus",
)

function elementDamageBuffResult(event, stat, value = 50) {
    return calculateInCombatPanel(catalog, minimalInput({
        combatBuffs: {
            manualStats: [
                {
                    id: `test-${stat}`,
                    stat,
                    value,
                    mode: "flat",
                },
            ],
        },
        damage: {
            agentLevel: 60,
            selectedEventId: event.id,
            events: [event],
            target: {
                defense: 953,
                levelCoefficient: 794,
                resistanceByElement: {
                    physical: 0,
                    fire: 0,
                    ice: 0,
                    electric: 0,
                    ether: 0,
                },
            },
        },
    }))
}

function assertElementDamageBonusGate({ event, matchingStat, offElementStat, label }) {
    const base = elementDamageBuffResult(event, "dmgBonus", 0)
    const matching = elementDamageBuffResult(event, matchingStat)
    const offElement = elementDamageBuffResult(event, offElementStat)

    approx(
        matching.inCombat.panel[matchingStat] - base.inCombat.panel[matchingStat],
        0.5,
        `${label} matching element bonus should appear on the panel`,
    )
    approx(
        offElement.inCombat.panel[offElementStat] - base.inCombat.panel[offElementStat],
        0.5,
        `${label} off-element bonus should appear on the panel`,
    )
    assert.ok(matching.damage.finalDamage > base.damage.finalDamage, `${label} matching element bonus should increase damage`)
    approx(
        offElement.damage.finalDamage,
        base.damage.finalDamage,
        `${label} off-element bonus should not affect final damage`,
    )
    approx(
        offElement.damage.multipliers.dmg,
        base.damage.multipliers.dmg,
        `${label} off-element bonus should not enter the damage multiplier`,
    )
}

assertElementDamageBonusGate({
    label: "Direct physical event",
    matchingStat: "physicalDmg",
    offElementStat: "fireDmg",
    event: {
        id: "direct-physical-element-gate",
        kind: "direct",
        skillMultiplier: 100,
        critMode: "nonCrit",
        damageElement: "physical",
    },
})

assertElementDamageBonusGate({
    label: "Attribute anomaly physical event",
    matchingStat: "physicalDmg",
    offElementStat: "fireDmg",
    event: {
        id: "assault-element-gate",
        kind: "anomaly",
        anomalyEffect: "assault",
    },
})

assertElementDamageBonusGate({
    label: "Disorder fire event",
    matchingStat: "fireDmg",
    offElementStat: "physicalDmg",
    event: {
        id: "burn-disorder-element-gate",
        kind: "disorder",
        previousAnomalyEffect: "burn",
        elapsedSeconds: 0,
    },
})

const targetOnlyCatalog = cloneCatalog(catalog)
targetOnlyCatalog.combatBuffs.push({
    id: "test.damage.target_only",
    sourceType: "boss",
    scope: "inCombat",
    effects: [
        {
            id: "def_reduction",
            type: "fixed",
            stat: "enemyDefReduction",
            value: 20,
            mode: "flat",
        },
    ],
})
const withoutTargetDebuff = calculateInCombatPanel(targetOnlyCatalog, minimalInput({
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
const withTargetDebuff = calculateInCombatPanel(targetOnlyCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.target_only"],
    },
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
assert.deepEqual(withTargetDebuff.inCombat.panel, withoutTargetDebuff.inCombat.panel)
assert.ok(withTargetDebuff.damage.finalDamage > withoutTargetDebuff.damage.finalDamage)

const defenseIgnoreCatalog = cloneCatalog(catalog)
defenseIgnoreCatalog.combatBuffs.push({
    id: "test.damage.defense_ignore",
    sourceType: "boss",
    scope: "inCombat",
    effects: [
        {
            id: "def_ignore",
            type: "fixed",
            stat: "enemyDefIgnore",
            value: 20,
            mode: "flat",
        },
    ],
})
const withDefenseIgnore = calculateInCombatPanel(defenseIgnoreCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.defense_ignore"],
    },
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
assert.deepEqual(withDefenseIgnore.inCombat.panel, withTargetDebuff.inCombat.panel)
approx(withDefenseIgnore.inCombat.buffTotals.enemyDefReduction, withTargetDebuff.inCombat.buffTotals.enemyDefReduction, "Defense ignore should feed the same target stat total")
approx(withDefenseIgnore.damage.targetBreakdown.enemyDefReduction, withTargetDebuff.damage.targetBreakdown.enemyDefReduction, "Defense ignore should feed the same target breakdown")
approx(withDefenseIgnore.damage.multipliers.defense, withTargetDebuff.damage.multipliers.defense, "Defense ignore should match defense reduction multiplier")
approx(withDefenseIgnore.damage.finalDamage, withTargetDebuff.damage.finalDamage, "Defense ignore should match defense reduction damage")

const clampedCatalog = cloneCatalog(catalog)
clampedCatalog.combatBuffs.push({
    id: "test.damage.defense_clamp",
    sourceType: "boss",
    scope: "inCombat",
    effects: [
        {
            id: "def_reduction",
            type: "fixed",
            stat: "enemyDefReduction",
            value: 200,
            mode: "flat",
        },
    ],
})
const clamped = calculateInCombatPanel(clampedCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.defense_clamp"],
    },
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
assert.equal(clamped.damage.targetBreakdown.effectiveDefense, 0)
assert.equal(clamped.damage.multipliers.defense, 1)

const critClampCatalog = cloneCatalog(catalog)
critClampCatalog.combatBuffs.push({
    id: "test.damage.crit_rate_clamp",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "crit_rate_overcap",
            type: "fixed",
            stat: "critRate",
            value: 200,
            mode: "flat",
        },
    ],
})
const critClamped = calculateInCombatPanel(critClampCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.crit_rate_clamp"],
    },
    damage: {
        critMode: "expected",
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
approx(
    critClamped.damage.multipliers.crit,
    1 + critClamped.inCombat.panel.critDmg,
    "Expected crit multiplier should cap crit rate at 100%",
)
assert.equal(critClamped.damage.multipliers.critRate, 1)
assert.ok(critClamped.damage.multipliers.rawCritRate > 1)
assert.match(
    critClamped.damage.whiteBoxRows.find(row => row.label === "暴击乘区")?.formula ?? "",
    /^100% ×/,
)
assert.ok(critClamped.damage.events[0].damageVariants, "Direct event should expose crit damage variants")
approx(
    critClamped.damage.events[0].damageVariants.expected.finalDamage,
    critClamped.damage.finalDamage,
    "Expected variant should match selected direct damage",
)
assert.ok(
    critClamped.damage.events[0].damageVariants.crit.finalDamage >= critClamped.damage.events[0].damageVariants.nonCrit.finalDamage,
    "Crit variant should be at least non-crit damage",
)
assert.equal(critClamped.damage.events[0].panelSnapshot.atk, critClamped.inCombat.panel.atk)

const skillTargetCatalog = cloneCatalog(catalog)
skillTargetCatalog.combatBuffs.push({
    id: "test.damage.skill_target_modifiers",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "miyabi_frost_moon_damage",
            type: "damageModifier",
            kind: "directDamageBonus",
            value: 0.6,
            valueUnit: "decimal",
            appliesTo: {
                damageKinds: ["direct"],
                skillTargets: [
                    {
                        agentSkillId: "hoshimi_miyabi",
                        categoryId: "basic",
                        moveId: "frost_moon",
                    },
                ],
            },
        },
        {
            id: "miyabi_frost_moon_charge_3_multiplier",
            type: "damageModifier",
            kind: "skillMultiplierBonus",
            value: 15,
            valueUnit: "decimal",
            appliesTo: {
                damageKinds: ["direct"],
                skillTargets: [
                    {
                        agentSkillId: "hoshimi_miyabi",
                        categoryId: "basic",
                        moveId: "frost_moon",
                        rowId: "charge_3",
                    },
                ],
            },
        },
        {
            id: "legacy_percent_value",
            type: "damageModifier",
            kind: "directDamageBonus",
            value: 20,
            appliesTo: {
                damageKinds: ["direct"],
                skillTargets: [
                    {
                        agentSkillId: "hoshimi_miyabi",
                        categoryId: "basic",
                        moveId: "frost_moon",
                    },
                ],
            },
        },
    ],
})
const miyabiBaseInput = {
    agentId: "hoshimi_miyabi",
    wEngineId: "hailfall_star_palace",
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: ["test.damage.skill_target_modifiers"],
    },
}
const miyabiCharge3 = calculateInCombatPanel(skillTargetCatalog, {
    ...miyabiBaseInput,
    damage: {
        skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "basic",
            moveId: "frost_moon",
            rowId: "charge_3",
            level: 12,
        },
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
})
approx(miyabiCharge3.damage.multipliers.skillMultiplierBonus, 15, "Skill multiplier bonus should keep decimal +15.0")
approx(miyabiCharge3.damage.multipliers.skill, miyabiCharge3.damage.multipliers.baseSkill + 15, "Effective skill multiplier should include skill-targeted bonus")
approx(miyabiCharge3.damage.multipliers.directDamageBonus, 0.8, "Skill-targeted direct damage bonus should include decimal and legacy percent values")
assert.match(
    miyabiCharge3.damage.whiteBoxRows.find(row => row.label === "技能倍率")?.formula ?? "",
    /技能倍率加算 1500%/,
)
assert.match(
    miyabiCharge3.damage.whiteBoxRows.find(row => row.label === "增伤乘区")?.formula ?? "",
    /技能目标增伤 80%/,
)

const miyabiCharge2 = calculateInCombatPanel(skillTargetCatalog, {
    ...miyabiBaseInput,
    damage: {
        skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "basic",
            moveId: "frost_moon",
            rowId: "charge_2",
            level: 12,
        },
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
})
approx(miyabiCharge2.damage.multipliers.skillMultiplierBonus, 0, "Row-scoped multiplier bonus should not apply to sibling rows")
approx(miyabiCharge2.damage.multipliers.directDamageBonus, 0.8, "Move-scoped direct damage bonus should apply to sibling rows")

const miyabiOtherMove = calculateInCombatPanel(skillTargetCatalog, {
    ...miyabiBaseInput,
    damage: {
        skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "special",
            moveId: "ex_flying_snow",
            rowId: "slash",
            level: 12,
        },
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
})
approx(miyabiOtherMove.damage.multipliers.directDamageBonus, 0, "Move-scoped direct damage bonus should not affect other moves")
approx(miyabiOtherMove.damage.multipliers.skillMultiplierBonus, 0, "Row-scoped multiplier bonus should not affect other moves")

const manualSkillMultiplier = calculateInCombatPanel(skillTargetCatalog, {
    ...miyabiBaseInput,
    damage: {
        skillMultiplier: 500,
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
})
approx(manualSkillMultiplier.damage.multipliers.directDamageBonus, 0, "Skill-targeted modifier should not match manual direct multiplier")
approx(manualSkillMultiplier.damage.multipliers.skillMultiplierBonus, 0, "Skill-targeted multiplier bonus should not match manual direct multiplier")

const juhufuBaseInput = {
    agentId: "hoshimi_miyabi",
    wEngineId: "hailfall_star_palace",
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: ["juhufu.core_tiger_roar_crit_dmg"],
    },
}
const juhufuChain = calculateInCombatPanel(catalog, {
    ...juhufuBaseInput,
    damage: {
        skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "chain",
            moveId: "chain_spring_arrival",
            rowId: "damage",
            level: 12,
        },
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
})
approx(juhufuChain.damage.multipliers.directDamageBonus, 0.2, "Juhufu core passive should boost all chain skills")
assert.match(
    juhufuChain.damage.whiteBoxRows.find(row => row.label === "增伤乘区")?.formula ?? "",
    /技能目标增伤 20%/,
)

const janeFlinchDisorderWhiteBox = calculateInCombatPanel(catalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["jane_doe.core_insight"],
    },
    damage: {
        selectedEventId: "jane-flinch-disorder",
        events: [
            {
                id: "jane-flinch-disorder",
                kind: "disorder",
                previousAnomalyEffect: "flinch",
                elapsedSeconds: 0,
            },
        ],
    },
}))
assert.equal(
    janeFlinchDisorderWhiteBox.damage.whiteBoxRows.find(row => row.label === "紊乱倍率")?.formula,
    "畏缩紊乱（基础 10 秒 + 延长 5 秒 = 15 秒；已流逝 0 秒，剩余 15 秒）：450% + 15 × 7.5%",
    "Jane core whitebox should expose effective Flinch duration and the recomputed multiplier",
)
approx(janeFlinchDisorderWhiteBox.damage.multipliers.anomaly, 5.625, "Jane core whitebox effective Flinch multiplier")

const janeAssaultWhiteBox = calculateInCombatPanel(catalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["jane_doe.core_insight", "jane_doe.cinema_2_assault_crit"],
    },
    damage: {
        selectedEventId: "jane-assault",
        events: [{ id: "jane-assault", kind: "anomaly", anomalyEffect: "assault" }],
    },
}))
assert.match(
    janeAssaultWhiteBox.damage.whiteBoxRows.find(row => row.label === "异常暴击区")?.formula ?? "",
    /1 \+ 100% × 100%/,
    "Jane core plus cinema 2 whitebox should expose 100% anomaly crit rate and damage",
)

const juhufuUltimate = calculateInCombatPanel(catalog, {
    ...juhufuBaseInput,
    damage: {
        skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "chain",
            moveId: "ultimate_lingering_snow",
            rowId: "damage",
            level: 12,
        },
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
})
approx(juhufuUltimate.damage.multipliers.directDamageBonus, 0.4, "Juhufu core passive should boost all ultimate skills")
assert.match(
    juhufuUltimate.damage.whiteBoxRows.find(row => row.label === "增伤乘区")?.formula ?? "",
    /技能目标增伤 40%/,
)

const juhufuBasic = calculateInCombatPanel(catalog, {
    ...juhufuBaseInput,
    damage: {
        skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "basic",
            moveId: "frost_moon",
            rowId: "charge_3",
            level: 12,
        },
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
})
approx(juhufuBasic.damage.multipliers.directDamageBonus, 0, "Juhufu chain/ultimate bonus should not boost other skills")

const juhufuManualSkillMultiplier = calculateInCombatPanel(catalog, {
    ...juhufuBaseInput,
    damage: {
        skillMultiplier: 500,
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
})
approx(juhufuManualSkillMultiplier.damage.multipliers.directDamageBonus, 0, "Juhufu skill bonus should not match manual direct multipliers")

const skillObjectTargetCatalog = cloneCatalog(catalog)
skillObjectTargetCatalog.combatBuffs.push({
    id: "test.damage.skill_target_object_rules",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "frost_moon_damage_bonus",
            type: "fixed",
            stat: "dmgBonus",
            value: 20,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "hoshimi_miyabi",
                        categoryId: "basic",
                        moveId: "frost_moon",
                    },
                ],
            },
        },
        {
            id: "frost_moon_charge_3_multiplier_bonus",
            type: "fixed",
            stat: "skillMultiplierBonus",
            value: 20,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "hoshimi_miyabi",
                        categoryId: "basic",
                        moveId: "frost_moon",
                        rowId: "charge_3",
                    },
                ],
            },
        },
        {
            id: "frost_moon_def_reduction",
            type: "fixed",
            stat: "enemyDefReduction",
            value: 20,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "hoshimi_miyabi",
                        categoryId: "basic",
                        moveId: "frost_moon",
                    },
                ],
            },
        },
        {
            id: "frost_moon_ice_res_reduction",
            type: "fixed",
            stat: "enemyIceResReduction",
            value: 10,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "hoshimi_miyabi",
                        categoryId: "basic",
                        moveId: "frost_moon",
                    },
                ],
            },
        },
        {
            id: "frost_moon_ice_res_ignore",
            type: "fixed",
            stat: "iceResIgnore",
            value: 10,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "hoshimi_miyabi",
                        categoryId: "basic",
                        moveId: "frost_moon",
                    },
                ],
            },
        },
    ],
})
const skillObjectBaseInput = {
    agentId: "hoshimi_miyabi",
    wEngineId: "hailfall_star_palace",
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: ["test.damage.skill_target_object_rules"],
    },
}
const skillObjectCharge3 = calculateInCombatPanel(skillObjectTargetCatalog, {
    ...skillObjectBaseInput,
    damage: {
        skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "basic",
            moveId: "frost_moon",
            rowId: "charge_3",
            level: 12,
        },
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                ice: 20,
            },
        },
    },
})
approx(skillObjectCharge3.damage.multipliers.directDamageBonus, 0.2, "20% skill target damage bonus should enter the additive damage zone")
approx(skillObjectCharge3.damage.multipliers.skillMultiplierBonus, 0.2, "20% skill multiplier bonus should convert to +0.2")
approx(skillObjectCharge3.damage.multipliers.skill, skillObjectCharge3.damage.multipliers.baseSkill + 0.2, "Skill multiplier bonus should add to the selected skill multiplier instead of the damage zone")
approx(skillObjectCharge3.damage.targetBreakdown.enemyDefReduction, 0.2, "Skill target defense reduction should affect the matched event")
approx(skillObjectCharge3.damage.targetBreakdown.enemyResReduction, 0.1, "Skill target resistance reduction should affect the matched event")
approx(skillObjectCharge3.damage.targetBreakdown.resIgnore, 0.1, "Skill target resistance ignore should affect the matched event")
assert.match(
    skillObjectCharge3.damage.whiteBoxRows.find(row => row.label === "增伤乘区")?.formula ?? "",
    /技能目标增伤 20%/,
)

const skillObjectCharge2 = calculateInCombatPanel(skillObjectTargetCatalog, {
    ...skillObjectBaseInput,
    damage: {
        skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "basic",
            moveId: "frost_moon",
            rowId: "charge_2",
            level: 12,
        },
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                ice: 20,
            },
        },
    },
})
approx(skillObjectCharge2.damage.multipliers.directDamageBonus, 0.2, "Move-scoped skill target dmgBonus should affect sibling rows")
approx(skillObjectCharge2.damage.multipliers.skillMultiplierBonus, 0, "Row-scoped skill target multiplier should not affect sibling rows")
approx(skillObjectCharge2.damage.targetBreakdown.enemyDefReduction, 0.2, "Move-scoped skill target defense reduction should affect sibling rows")
approx(skillObjectCharge2.damage.targetBreakdown.enemyResReduction, 0.1, "Move-scoped skill target resistance reduction should affect sibling rows")
approx(skillObjectCharge2.damage.targetBreakdown.resIgnore, 0.1, "Move-scoped skill target resistance ignore should affect sibling rows")

const skillObjectOtherMove = calculateInCombatPanel(skillObjectTargetCatalog, {
    ...skillObjectBaseInput,
    damage: {
        skillRef: {
            agentSkillId: "hoshimi_miyabi",
            categoryId: "special",
            moveId: "ex_flying_snow",
            rowId: "slash",
            level: 12,
        },
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                ice: 20,
            },
        },
    },
})
approx(skillObjectOtherMove.damage.multipliers.directDamageBonus, 0, "Skill target dmgBonus should not affect other moves")
approx(skillObjectOtherMove.damage.multipliers.skillMultiplierBonus, 0, "Skill target multiplier bonus should not affect other moves")
approx(skillObjectOtherMove.damage.targetBreakdown.enemyDefReduction, 0, "Skill target defense reduction should not affect other moves")
approx(skillObjectOtherMove.damage.targetBreakdown.enemyResReduction, 0, "Skill target resistance reduction should not affect other moves")
approx(skillObjectOtherMove.damage.targetBreakdown.resIgnore, 0, "Skill target resistance ignore should not affect other moves")

const targetedPenCatalog = cloneCatalog(catalog)
targetedPenCatalog.combatBuffs.push({
    id: "test.damage.skill_target_pen_ratio",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "shared_stack_pen_ratio",
            type: "stacked",
            stat: "penRatio",
            valuePerStack: 0,
            value: 24,
            mode: "flat",
            maxStacks: 2,
            defaultStacks: 2,
            activationStacks: 2,
            stackGroup: "test_target_pen_stacks",
            target: {
                kind: "skill",
                skillTargets: [{
                    agentSkillId: "hoshimi_miyabi",
                    categoryId: "basic",
                    moveId: "frost_moon",
                }],
            },
        },
        {
            id: "shared_stack_damage_bonus",
            type: "stacked",
            stat: "dmgBonus",
            valuePerStack: 5,
            mode: "flat",
            maxStacks: 2,
            defaultStacks: 2,
            activationStacks: 2,
            stackGroup: "test_target_pen_stacks",
            target: {
                kind: "skill",
                skillTargets: [{
                    agentSkillId: "hoshimi_miyabi",
                    categoryId: "basic",
                    moveId: "frost_moon",
                }],
            },
        },
    ],
})

function targetedPenInput(stacks, moveId = "frost_moon") {
    return {
        agentId: "hoshimi_miyabi",
        wEngineId: "hailfall_star_palace",
        coreSkillLevel: "F",
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: ["test.damage.skill_target_pen_ratio"],
            manualStats: [
                { id: "target-pen-panel-ratio", stat: "penRatio", value: 10, mode: "flat" },
                { id: "target-pen-flat", stat: "penFlat", value: 20, mode: "flat" },
                { id: "target-pen-defense-reduction", stat: "enemyDefReduction", value: 20, mode: "flat" },
            ],
            runtimeInputs: {
                "test.damage.skill_target_pen_ratio": {
                    effects: {
                        shared_stack_pen_ratio: { stacks },
                    },
                },
            },
        },
        damage: {
            skillRef: {
                agentSkillId: "hoshimi_miyabi",
                categoryId: moveId === "frost_moon" ? "basic" : "special",
                moveId,
                rowId: moveId === "frost_moon" ? "charge_3" : "slash",
                level: 12,
            },
            target: zeroResistanceTarget(),
        },
    }
}

const targetedPenBelowThreshold = calculateInCombatPanel(targetedPenCatalog, targetedPenInput(1))
approx(targetedPenBelowThreshold.damage.targetBreakdown.panelPenRatio, 0.1, "Panel PEN ratio below activation threshold")
approx(targetedPenBelowThreshold.damage.targetBreakdown.targetedPenRatio, 0, "Targeted PEN ratio should stay inactive below activation threshold")
approx(targetedPenBelowThreshold.damage.multipliers.directDamageBonus, 0, "Per-stack rule should stay inactive below activation threshold")

const targetedPen = calculateInCombatPanel(targetedPenCatalog, targetedPenInput(2))
const targetedPenReducedDefense = 953 * (1 - 0.2)
const targetedPenEffectiveDefense = targetedPenReducedDefense * (1 - (0.1 + 0.24)) - 20
approx(targetedPen.damage.targetBreakdown.enemyDefReduction, 0.2, "Targeted PEN ratio must remain separate from DEF reduction")
approx(targetedPen.damage.targetBreakdown.targetDefenseAfterReduction, targetedPenReducedDefense, "Targeted PEN applies after DEF reduction")
approx(targetedPen.damage.targetBreakdown.panelPenRatio, 0.1, "Targeted PEN breakdown panel component")
approx(targetedPen.damage.targetBreakdown.targetedPenRatio, 0.24, "Targeted PEN breakdown skill component")
approx(targetedPen.damage.targetBreakdown.penRatio, 0.34, "Targeted PEN breakdown combined ratio")
approx(targetedPen.damage.targetBreakdown.effectiveDefense, targetedPenEffectiveDefense, "Targeted PEN applies before flat PEN")
approx(targetedPen.damage.events[0].panelSnapshot.penRatio, 0.1, "Damage snapshot keeps the panel PEN ratio")
approx(targetedPen.damage.events[0].panelSnapshot.targetedPenRatio, 0.24, "Damage snapshot exposes targeted PEN ratio")
approx(targetedPen.damage.events[0].panelSnapshot.effectivePenRatio, 0.34, "Damage snapshot exposes combined PEN ratio")
approx(targetedPen.damage.multipliers.directDamageBonus, 0.1, "No-value activation rule should retain per-stack scaling after activation")
assert.match(
    targetedPen.damage.whiteBoxRows.find(row => row.label === "防御乘区")?.formula ?? "",
    /面板穿透率 10% \+ 技能目标穿透率 24%/,
    "Defense whitebox should explain panel and targeted PEN composition",
)

const targetedPenOtherMove = calculateInCombatPanel(targetedPenCatalog, targetedPenInput(2, "ex_flying_snow"))
approx(targetedPenOtherMove.damage.targetBreakdown.panelPenRatio, 0.1, "Unmatched move should retain panel PEN ratio")
approx(targetedPenOtherMove.damage.targetBreakdown.targetedPenRatio, 0, "Unmatched move should not receive targeted PEN ratio")
approx(targetedPenOtherMove.damage.multipliers.directDamageBonus, 0, "Unmatched move should not receive activation stack damage bonus")

for (const stacks of [1, 2]) {
    const targetedPenCalculator = createInCombatPanelCalculator(targetedPenCatalog, targetedPenInput(stacks))
    const targetedPenFull = targetedPenCalculator.calculate([], { round: false })
    const targetedPenExpectedDamage = targetedPenFull.damage.totalFinalDamage ?? targetedPenFull.damage.finalDamage
    const targetedPenCompiled = targetedPenCalculator.scoreOnlyFromSummary(new Map(), new Map())
    const targetedPenPrepared = targetedPenCalculator.scoreOnlyFromSummaryLegacy(new Map(), new Map())
    const targetedPenDenseTarget = targetedPenCalculator.compileDensePanelScoreTarget({
        statIds: [],
        setIds: [],
        setIndexById: new Map(),
    })
    assert.ok(targetedPenDenseTarget, "Targeted PEN ratio should compile a dense score target")
    const targetedPenDense = targetedPenDenseTarget.scoreDense(new Float64Array(), new Int16Array())
    const targetedPenFixedTarget = targetedPenDenseTarget.compileForSetCounts(new Int16Array())
    const targetedPenFixed = targetedPenFixedTarget.scoreScalar(new Float64Array())
    const targetedPenOptimizer = targetedPenFixedTarget.scoreObjectiveScalar(new Float64Array())
    for (const [pathLabel, result] of [
        ["compiled", targetedPenCompiled],
        ["prepared", targetedPenPrepared],
        ["dense", targetedPenDense],
        ["fixed", targetedPenFixed],
        ["optimizer objective", targetedPenOptimizer],
    ]) {
        approx(result.finalDamage, targetedPenExpectedDamage, `Targeted PEN ratio ${stacks}-stack ${pathLabel} score parity`)
    }
}

function calculateSkillTargetCurrentAttributeResistance(resReductionStat, skillRef) {
    const target = {
        kind: "skill",
        skillTargets: [{
            kind: "specific",
            agentSkillId: "hoshimi_miyabi",
            categoryId: "basic",
            moveId: "frost_moon",
        }],
    }
    return calculateInCombatPanel(catalog, {
        ...skillObjectBaseInput,
        combatBuffs: {
            manualEffects: [{
                id: `skill-current-res-${resReductionStat}`,
                label: resReductionStat,
                effects: [
                    { id: "skill-current-res-reduction", type: "fixed", stat: resReductionStat, value: 10, mode: "flat", target },
                    { id: "skill-current-res-ignore", type: "fixed", stat: "iceResIgnore", value: 10, mode: "flat", target },
                ],
            }],
        },
        damage: {
            skillRef,
            target: {
                defense: 953,
                levelCoefficient: 794,
                resistanceByElement: { ice: 20 },
            },
        },
    })
}

const currentAttributeSkillRef = {
    agentSkillId: "hoshimi_miyabi",
    categoryId: "basic",
    moveId: "frost_moon",
    rowId: "charge_3",
    level: 12,
}
const skillCurrentAttributeAliases = calculateSkillTargetCurrentAttributeResistance("enemyResReduction", currentAttributeSkillRef)
const skillExplicitIceResistance = calculateSkillTargetCurrentAttributeResistance("enemyIceResReduction", currentAttributeSkillRef)
approx(skillCurrentAttributeAliases.damage.targetBreakdown.enemyResReduction, 0.1, "Skill-targeted current-attribute reduction should affect the matching move")
approx(skillCurrentAttributeAliases.damage.targetBreakdown.resIgnore, 0.1, "Skill-targeted resolved resistance ignore should affect the matching move")
approx(skillCurrentAttributeAliases.damage.multipliers.resistance, skillExplicitIceResistance.damage.multipliers.resistance, "Skill-targeted current-attribute aliases should preserve the explicit-element resistance multiplier")
approx(skillCurrentAttributeAliases.damage.finalDamage, skillExplicitIceResistance.damage.finalDamage, "Skill-targeted current-attribute aliases should preserve explicit-element final damage")

const skillCurrentAttributeOtherMove = calculateSkillTargetCurrentAttributeResistance("enemyResReduction", {
    agentSkillId: "hoshimi_miyabi",
    categoryId: "special",
    moveId: "ex_flying_snow",
    rowId: "slash",
    level: 12,
})
approx(skillCurrentAttributeOtherMove.damage.targetBreakdown.enemyResReduction, 0, "Skill-targeted current-attribute reduction should not affect another move")
approx(skillCurrentAttributeOtherMove.damage.targetBreakdown.resIgnore, 0, "Skill-targeted current-attribute resistance ignore should not affect another move")

const skillObjectManualMultiplier = calculateInCombatPanel(skillObjectTargetCatalog, {
    ...skillObjectBaseInput,
    damage: {
        skillMultiplier: 1,
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                ice: 20,
            },
        },
    },
})
approx(skillObjectManualMultiplier.damage.multipliers.directDamageBonus, 0, "Skill target dmgBonus should not match manual direct multiplier")
approx(skillObjectManualMultiplier.damage.multipliers.skillMultiplierBonus, 0, "Skill target multiplier bonus should not match manual direct multiplier")
approx(skillObjectManualMultiplier.damage.targetBreakdown.enemyDefReduction, 0, "Skill target defense reduction should not match manual direct multiplier")
approx(skillObjectManualMultiplier.damage.targetBreakdown.enemyResReduction, 0, "Skill target resistance reduction should not match manual direct multiplier")
approx(skillObjectManualMultiplier.damage.targetBreakdown.resIgnore, 0, "Skill target resistance ignore should not match manual direct multiplier")

const generatedTargetCatalog = cloneCatalog(catalog)
generatedTargetCatalog.combatBuffs.push({
    id: "test.damage.generated_skill_target",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "quick_sword_hit_3",
            type: "fixed",
            stat: "skillMultiplierBonus",
            value: 100,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "ye_shunguang",
                        categoryId: "basic",
                        moveId: "quick_sword",
                        rowId: "hit_3",
                    },
                ],
            },
        },
    ],
})
const generatedHitTotal = calculateInCombatPanel(generatedTargetCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.generated_skill_target"],
    },
    damage: {
        skillRef: {
            agentSkillId: "ye_shunguang",
            categoryId: "basic",
            moveId: "quick_sword",
            rowId: GENERATED_HIT_TOTAL_ROW_ID,
            level: 12,
        },
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
approx(generatedHitTotal.damage.multipliers.skillMultiplierBonus, 1, "Row target should match generated total source rows")

// A single HP addition belongs to one cast, including a generated total.
// Neither the additive nor multiplicative change to the ATK coefficient scales it.
{
    const move = { agentSkillId: "ye_shunguang", categoryId: "basic", moveId: "quick_sword" }
    const source = { kind: "specific", ...move, skillType: "basic" }
    const rule = (stat, value, target) => ({
        id: stat, type: "fixed", stat, value, mode: "flat",
        target: { kind: "skill", skillTargets: [target] },
    })
    const run = (rowId, target) => calculateInCombatPanel(catalog, minimalInput({
        includeWhiteBox: true,
        combatBuffs: { activeBuffIds: [], manualEffects: [{ id: "extra-hp", effects: [
            rule("skillMultiplierBonus", 100, source), rule("skillMultiplierScaleBonus", 50, source),
            ...(target ? [rule("hpDamageMultiplier", 70, target)] : []),
        ] }] },
        damage: {
            target: { defense: 0, resistanceByElement: { physical: 0 } },
            events: [{ id: "quick", kind: "direct", critMode: "nonCrit", count: 2, stunned: false,
                skillRef: { ...move, rowId, level: 12 } }],
        },
    }))
    const hit3 = { ...source, rowId: "hit_3" }
    for (const [row, target, applies] of [
        ["hit_2", hit3, false], ["hit_3", hit3, true],
        [GENERATED_HIT_TOTAL_ROW_ID, hit3, true], [GENERATED_HIT_TOTAL_ROW_ID, source, true],
        [GENERATED_HIT_TOTAL_ROW_ID, { ...source, rowId: GENERATED_HIT_TOTAL_ROW_ID }, true],
    ]) {
        const off = run(row)
        const on = run(row, target)
        const event = on.damage.events[0]
        const expected = applies ? 0.7 * on.inCombat.panel.hp : 0
        approx(event.multipliers.additionalHpDamage ?? 0, expected, row + " HP base")
        approx(event.finalDamage - off.damage.events[0].finalDamage, expected * 2 * event.multipliers.dmg, row + " HP delta")
        if (row === "hit_3") {
            const added = event.whiteBoxRows.find(item => item.key === "skill.additionalHpDamage")
            approx(added.value, expected, "HP row reports one direct hit")
            const base = event.whiteBoxRows.find(item => item.key === "basis.directBaseDamage")
            approx(base.value, on.inCombat.panel.atk * event.multipliers.skill + expected, "direct base includes HP exactly once")
        }
    }
}

// A generated total can contain rows with different target-only multipliers.
// Sigrid Cinema 2 is the concrete case: only Basic Attack hit 4 is a
// Converging Spear hit and receives the 24% targeted PEN. The stored event must
// remain one selectable total while every calculation kernel evaluates its
// constituent rows independently.
const sigridSegmentCatalog = cloneCatalog(catalog)
const sigridSegmentZeroEngine = {
    id: "sigrid_segment_zero_engine",
    name: { zhCN: "希格莉德分段测试音擎" },
    rarity: "B",
    specialty: "attack",
    level60: { atkBase: 0 },
    modification: { minLevel: 1, maxLevel: 1, defaultLevel: 1 },
}
sigridSegmentCatalog.wEngines.push(sigridSegmentZeroEngine)

function sigridSegmentEvent(rowId, id = rowId) {
    return {
        id,
        kind: "direct",
        count: 1,
        stunned: false,
        critMode: "nonCrit",
        skillRef: {
            agentSkillId: "sigrid",
            categoryId: "basic",
            moveId: "basic_chilling_spearpoint",
            rowId,
        },
    }
}

const sigridSegmentBaseInput = {
    agentId: "sigrid",
    agentLevel: 60,
    coreSkillLevel: "F",
    cinemaLevel: 2,
    wEngineId: sigridSegmentZeroEngine.id,
    wEngineModificationLevel: 1,
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: ["agent:sigrid.cinema.2"],
    },
}
const sigridGeneratedTotalInput = {
    ...sigridSegmentBaseInput,
    damage: {
        mode: "custom",
        skillLevelsByCategory: { basic: 12 },
        selectedEventId: "sigrid-basic-total",
        events: [sigridSegmentEvent(GENERATED_HIT_TOTAL_ROW_ID, "sigrid-basic-total")],
        target: zeroResistanceTarget({
            stunned: false,
            defense: 953,
            levelCoefficient: 794,
        }),
    },
}
const sigridSplitInput = {
    ...sigridSegmentBaseInput,
    damage: {
        mode: "custom",
        skillLevelsByCategory: { basic: 12 },
        selectedEventId: "sigrid-hit-1",
        events: ["hit_1", "hit_2", "hit_3", "hit_4"].map(rowId => sigridSegmentEvent(rowId)),
        target: zeroResistanceTarget({
            stunned: false,
            defense: 953,
            levelCoefficient: 794,
        }),
    },
}
const sigridGeneratedTotal = calculateInCombatPanel(sigridSegmentCatalog, sigridGeneratedTotalInput)
const sigridSplit = calculateInCombatPanel(sigridSegmentCatalog, sigridSplitInput)
assert.equal(sigridGeneratedTotal.damage.events.length, 1, "Generated total should remain one public event")
assert.deepEqual(
    sigridGeneratedTotal.damage.events[0].components.map(component => [
        component.input.skillSource.rowId,
        component.targetBreakdown.targetedPenRatio,
    ]),
    [["hit_1", 0], ["hit_2", 0], ["hit_3", 0], ["hit_4", 0.24]],
    "Sigrid Cinema 2 PEN should be resolved per generated hit",
)
approx(
    sigridGeneratedTotal.damage.totalFinalDamage,
    sigridSplit.damage.totalFinalDamage,
    "Sigrid generated total should equal the sum of independently targeted hit rows",
)
const sigridGeneratedCountTwo = calculateInCombatPanel(sigridSegmentCatalog, {
    ...sigridGeneratedTotalInput,
    damage: {
        ...sigridGeneratedTotalInput.damage,
        events: [{ ...sigridGeneratedTotalInput.damage.events[0], count: 2 }],
    },
})
approx(
    sigridGeneratedCountTwo.damage.totalFinalDamage,
    sigridGeneratedTotal.damage.totalFinalDamage * 2,
    "Sigrid generated total should apply event count once after summing segments",
)
assert.equal(
    sigridGeneratedTotal.damage.whiteBoxRows.find(row => row.label === "防御乘区")?.displayValue,
    "分段",
    "Generated total whitebox should identify segmented defense",
)
for (const label of ["暴击乘区", "增伤乘区", "抗性乘区", "失衡乘区"]) {
    assert.notEqual(
        sigridGeneratedTotal.damage.whiteBoxRows.find(row => row.label === label)?.displayValue,
        "分段",
        `Generated total whitebox should keep uniform ${label} scalar readable`,
    )
}
assert.equal(
    sigridGeneratedTotal.damage.targetBreakdown.targetedPenRatio,
    null,
    "Generated total should not expose hit-specific PEN as a parent scalar",
)
assert.equal(
    sigridGeneratedTotal.damage.multipliers.defense,
    null,
    "Generated total should not expose a single defense multiplier when segments differ",
)

const sigridSegmentCalculator = createInCombatPanelCalculator(sigridSegmentCatalog, sigridGeneratedTotalInput)
const sigridSegmentFull = sigridSegmentCalculator.calculate([], { round: false })
const sigridSegmentCompiled = sigridSegmentCalculator.scoreOnlyFromSummary(new Map(), new Map())
const sigridSegmentLegacy = sigridSegmentCalculator.scoreOnlyFromSummaryLegacy(new Map(), new Map())
approx(
    sigridSegmentCompiled.finalDamage,
    sigridGeneratedTotal.damage.totalFinalDamage,
    "Compiled Sigrid generated total should match the normal calculation",
)
approx(
    sigridSegmentLegacy.finalDamage,
    sigridGeneratedTotal.damage.totalFinalDamage,
    "Prepared Sigrid generated total should match the normal calculation",
)
approx(
    sigridSegmentFull.damage.totalFinalDamage,
    sigridGeneratedTotal.damage.totalFinalDamage,
    "Full calculator Sigrid generated total should match the normal calculation",
)
const sigridDenseTarget = sigridSegmentCalculator.compileDensePanelScoreTarget({
    statIds: [],
    setIds: [],
    setIndexById: new Map(),
})
assert.ok(sigridDenseTarget, "Sigrid generated total should compile to a dense score target")
const sigridDense = sigridDenseTarget.scoreDense(new Float64Array(), new Int16Array())
const sigridFixedTarget = sigridDenseTarget.compileForSetCounts(new Int16Array())
const sigridFixed = sigridFixedTarget.scoreScalar(new Float64Array())
const sigridObjective = sigridFixedTarget.scoreObjectiveScalar(new Float64Array())
approx(
    sigridDense.finalDamage,
    sigridGeneratedTotal.damage.totalFinalDamage,
    "Dense Sigrid generated total should match the normal calculation",
)
approx(
    sigridFixed.finalDamage,
    sigridGeneratedTotal.damage.totalFinalDamage,
    "Fixed Sigrid generated total should match the normal calculation",
)
approx(
    sigridObjective.finalDamage,
    sigridGeneratedTotal.damage.totalFinalDamage,
    "Optimizer objective Sigrid generated total should match the normal calculation",
)

// OR targets must be classified from the target that actually matches the
// child row. An unrelated whole-move target must not widen a row-only target
// to every component of a generated total.
const sigridMixedTargetCatalog = cloneCatalog(sigridSegmentCatalog)
sigridMixedTargetCatalog.combatBuffs.push({
    id: "test.sigrid.mixed_skill_multiplier",
    sourceType: "manual",
    scope: "inCombat",
    effects: [{
        id: "mixed-skill-multiplier",
        type: "fixed",
        stat: "skillMultiplierBonus",
        value: 100,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [
                {
                    kind: "specific",
                    agentSkillId: "sigrid",
                    categoryId: "basic",
                    moveId: "basic_chilling_spearpoint",
                    rowId: "hit_4",
                },
                {
                    kind: "specific",
                    agentSkillId: "sigrid",
                    categoryId: "special",
                    moveId: "ex_special_shattered_jade",
                },
            ],
        },
    }],
})
const sigridMixedGenerated = calculateInCombatPanel(sigridMixedTargetCatalog, {
    ...sigridGeneratedTotalInput,
    combatBuffs: {
        activeBuffIds: [
            "agent:sigrid.cinema.2",
            "test.sigrid.mixed_skill_multiplier",
        ],
    },
})
const sigridMixedSplit = calculateInCombatPanel(sigridMixedTargetCatalog, {
    ...sigridSplitInput,
    combatBuffs: {
        activeBuffIds: [
            "agent:sigrid.cinema.2",
            "test.sigrid.mixed_skill_multiplier",
        ],
    },
})
assert.deepEqual(
    sigridMixedGenerated.damage.events[0].components.map(component => [
        component.input.skillSource.rowId,
        component.multipliers.skillMultiplierBonus,
    ]),
    [["hit_1", 0], ["hit_2", 0], ["hit_3", 0], ["hit_4", 1]],
    "Mixed OR skill targets should keep the row-only multiplier on hit 4",
)
approx(
    sigridMixedGenerated.damage.totalFinalDamage,
    sigridMixedSplit.damage.totalFinalDamage,
    "Mixed OR skill targets should preserve generated-total and split parity",
)

const claretSharpWhiteBoxInput = {
    agentId: "claret",
    wEngineId: "zzz_wiki_2189",
    wEngineModificationLevel: 5,
    coreSkillLevel: "F",
    cinemaLevel: 0,
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: [
            "agent:claret.corePassive",
            "agent:claret.additionalAbility",
            "wEngine:zzz_wiki_2189.self",
        ],
    },
    damage: {
        mode: "custom",
        selectedEventId: "claret-sharp-whitebox",
        events: [{
            id: "claret-sharp-whitebox",
            kind: "sharp",
            damageElement: "electric",
            skillMultiplier: 100,
            critMode: "expected",
            count: 2,
            damageRatioPct: 50,
            stunned: true,
        }],
        target: zeroResistanceTarget({
            stunned: true,
            stunMultiplierPercent: 150,
        }),
    },
}
const claretSharpWhiteBox = calculateInCombatPanel(catalog, claretSharpWhiteBoxInput)
const claretSharpEvent = claretSharpWhiteBox.damage.events[0]
assert.deepEqual(
    claretSharpEvent.whiteBoxRows.map(row => row.label),
    ["局内防御力", "技能倍率", "锐暴乘区", "普通增伤区", "锐化增伤乘区", "防御乘区", "抗性乘区", "失衡乘区", "浸染乘区", "伤害比例", "事件次数", "最终伤害"],
    "Sharp whitebox should expose ordinary and sharp damage zones separately",
)
for (const removedLabel of [
    "局外暴击率转换",
    "锋御有效暴击率",
    "第一次锐暴判定",
    "第二次锐暴判定",
    "双重锐暴乘区",
    "锐化目标防御力修正",
    "溢出暴击率增伤",
    "通用增伤乘区",
]) {
    assert.equal(
        claretSharpEvent.whiteBoxRows.some(row => row.label === removedLabel),
        false,
        `Sharp whitebox should not expose ${removedLabel} as a separate row`,
    )
}
const claretSharpCritRow = claretSharpEvent.whiteBoxRows.find(row => row.label === "锐暴乘区")
const claretSharpOrdinaryIncreaseRow = claretSharpEvent.whiteBoxRows.find(row => row.label === "普通增伤区")
const claretSharpIncreaseRow = claretSharpEvent.whiteBoxRows.find(row => row.label === "锐化增伤乘区")
assert.match(claretSharpCritRow?.formula ?? "", /clamp\(局内面板暴击率 .*0%, 200%\)/u)
assert.match(claretSharpCritRow?.formula ?? "", /\(1 \+ .*%\) × \(1 \+ \(.*% - 100%\)/u)
assert.equal(claretSharpCritRow?.displayValue, "2.8126")
assert.equal(claretSharpOrdinaryIncreaseRow?.displayValue, "1.0104")
assert.equal(claretSharpIncreaseRow?.displayValue, "1")
approx(
    claretSharpOrdinaryIncreaseRow?.value,
    claretSharpEvent.multipliers.damage,
    "Sharp whitebox ordinary damage zone should match the generic damage factor",
)
approx(
    claretSharpIncreaseRow?.value,
    claretSharpEvent.multipliers.sharpDmg,
    "Sharp whitebox sharp damage zone should match the sharp damage factor",
)
assert.equal(claretSharpEvent.whiteBoxRows.find(row => row.label === "局内防御力")?.displayValue, "797")
assert.equal(claretSharpEvent.whiteBoxRows.find(row => row.label === "伤害比例")?.displayValue, "50%")
assert.equal(claretSharpEvent.whiteBoxRows.find(row => row.label === "事件次数")?.displayValue, "2")
assert.equal(
    claretSharpEvent.whiteBoxRows.at(-1)?.formula,
    `${String(Number(claretSharpEvent.singleDamage.toFixed(3)))} × 2`,
)

const claretSharpModifierCatalog = cloneCatalog(catalog)
claretSharpModifierCatalog.combatBuffs.push({
    id: "test.claret.whitebox_modifiers",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "claret-sharp-dmg",
            type: "fixed",
            stat: "dmgBonus",
            value: 15,
            mode: "flat",
            target: { kind: "default" },
            appliesTo: { damageKinds: ["sharp"] },
        },
        {
            id: "claret-sharp-domain-dmg",
            type: "fixed",
            stat: "sharpDmgBonus",
            value: 20,
            mode: "flat",
            target: { kind: "default" },
        },
    ],
})
const claretSharpModifiers = calculateInCombatPanel(claretSharpModifierCatalog, {
    ...claretSharpWhiteBoxInput,
    combatBuffs: {
        activeBuffIds: [
            "agent:claret.corePassive",
            "agent:claret.additionalAbility",
            "wEngine:zzz_wiki_2189.self",
        ],
        manualEffects: [{
            id: "test.claret.whitebox_modifiers",
            label: "白盒测试修正",
            effects: claretSharpModifierCatalog.combatBuffs.at(-1).effects,
        }],
    },
    damage: {
        ...claretSharpWhiteBoxInput.damage,
        selectedEventId: "claret-sharp-modifiers",
        events: [{
            ...claretSharpWhiteBoxInput.damage.events[0],
            id: "claret-sharp-modifiers",
            count: 1,
            damageRatioPct: 100,
        }],
    },
})
const claretSharpModifiersEvent = claretSharpModifiers.damage.events[0]
const claretSharpBasisRow = claretSharpModifiersEvent.whiteBoxRows.find(row => row.label === "局内防御力")
const claretSharpModifiersOrdinaryIncreaseRow = claretSharpModifiersEvent.whiteBoxRows.find(row => row.label === "普通增伤区")
const claretSharpModifiersIncreaseRow = claretSharpModifiersEvent.whiteBoxRows.find(row => row.label === "锐化增伤乘区")
assert.equal(claretSharpBasisRow?.value, claretSharpModifiersEvent.multipliers.damageBasisValue)
assert.equal(claretSharpBasisRow?.formula, "来自局内面板防御力")
assert.match(claretSharpModifiersOrdinaryIncreaseRow?.formula ?? "", /技能目标增伤 15%/u)
assert.equal(claretSharpModifiersIncreaseRow?.formula, "1 + 锐化增伤 20%")
approx(
    claretSharpModifiersOrdinaryIncreaseRow?.value,
    claretSharpModifiersEvent.multipliers.damage,
    "Sharp event modifiers should feed the ordinary whitebox damage zone",
)
approx(
    claretSharpModifiersIncreaseRow?.value,
    claretSharpModifiersEvent.multipliers.sharpDmg,
    "Sharp event modifiers should feed the sharp whitebox damage zone",
)

const claretGeneratedSharp = calculateInCombatPanel(catalog, {
    ...claretSharpWhiteBoxInput,
    damage: {
        ...claretSharpWhiteBoxInput.damage,
        selectedEventId: "claret-generated-sharp",
        events: [{
            ...claretSharpWhiteBoxInput.damage.events[0],
            id: "claret-generated-sharp",
            count: 1,
            damageRatioPct: 100,
            skillMultiplier: 100,
            skillSource: { label: "锐化技能总倍率" },
            generatedSkillComponents: [
                { skillMultiplier: 40, skillSource: { label: "锐化段一", rowId: "hit_1" } },
                { skillMultiplier: 60, skillSource: { label: "锐化段二", rowId: "hit_2" } },
            ],
        }],
    },
})
const claretGeneratedSharpEvent = claretGeneratedSharp.damage.events[0]
assert.ok(claretGeneratedSharpEvent.whiteBoxRows.some(row => row.label === "局内防御力"))
assert.ok(claretGeneratedSharpEvent.whiteBoxRows.some(row => row.label === "锐暴乘区"))
assert.ok(claretGeneratedSharpEvent.whiteBoxRows.some(row => row.label === "分段明细"))
approx(
    claretGeneratedSharp.damage.totalFinalDamage,
    claretGeneratedSharpEvent.components.reduce((total, component) => total + component.finalDamage, 0),
    "Generated sharp whitebox should preserve child damage totals",
)

const sheerBaseInput = {
    agentId: "yixuan",
    combatBuffs: {
        manualStats: [
            {
                id: "test-sheer-hp",
                stat: "hpFlat",
                value: 1000,
                mode: "flat",
            },
            {
                id: "test-sheer-atk",
                stat: "atkFlat",
                value: 100,
                mode: "flat",
            },
            {
                id: "test-sheer-force",
                stat: "sheerForceFlat",
                value: 50,
                mode: "flat",
            },
        ],
    },
    damage: {
        selectedEventId: "sheer-base",
        events: [
            {
                id: "sheer-base",
                kind: "sheer",
                damageElement: "physical",
                skillMultiplier: 100,
                critMode: "nonCrit",
                stunned: false,
            },
        ],
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                physical: 0,
            },
        },
    },
}
const sheerBase = calculateInCombatPanel(catalog, minimalInput(sheerBaseInput))
const expectedSheerForce = sheerBase.outOfCombat.panel.sheerForce
    + (sheerBase.inCombat.panel.hp - sheerBase.outOfCombat.panel.hp) * 0.1
    + (sheerBase.inCombat.panel.atk - sheerBase.outOfCombat.panel.atk) * 0.3
    + (sheerBase.inCombat.panel.sheerForceFlat - sheerBase.outOfCombat.panel.sheerForceFlat)
approx(sheerBase.inCombat.panel.sheerForce, expectedSheerForce, "Sheer force should equal out-of-combat segmented-floor Sheer Force plus unrounded in-combat deltas and flat sheer force")
approx(sheerBase.damage.multipliers.sheerForce, expectedSheerForce, "Sheer event should use derived sheer force")
approx(sheerBase.damage.multipliers.defense, 1, "Sheer damage should ignore defense")
approx(
    sheerBase.damage.finalDamage,
    sheerBase.damage.multipliers.sheerForce
        * sheerBase.damage.multipliers.skill
        * sheerBase.damage.multipliers.crit
        * sheerBase.damage.multipliers.dmg
        * sheerBase.damage.multipliers.sheerDamage
        * sheerBase.damage.multipliers.resistance
        * sheerBase.damage.multipliers.stun,
    "Sheer final damage should use the expected multiplier route",
)
assert.equal(
    sheerBase.damage.whiteBoxRows.find(row => row.label === "防御乘区")?.displayValue,
    "1",
    "Sheer whitebox should pin the defense multiplier at 1",
)
assert.ok(
    ["局内贯穿力", "贯穿力换算", "贯穿倍率", "暴击乘区", "普通增伤区", "贯穿增伤区", "防御乘区", "抗性乘区", "失衡乘区", "最终伤害"]
        .every(label => sheerBase.damage.whiteBoxRows.some(row => row.label === label)),
    "Sheer whitebox should expose every required row",
)
const sheerStunned = calculateInCombatPanel(catalog, minimalInput({
    ...sheerBaseInput,
    damage: {
        ...sheerBaseInput.damage,
        events: sheerBaseInput.damage.events.map(event => ({ ...event, stunned: true })),
        target: {
            ...sheerBaseInput.damage.target,
            stunned: true,
            stunMultiplierPercent: 150,
        },
    },
}))
approx(sheerBase.damage.multipliers.stun, 1, "Unstunned sheer damage should use neutral stun multiplier")
approx(sheerStunned.damage.multipliers.stun, 1.5, "Stunned sheer damage should use configured stun multiplier")
approx(sheerStunned.damage.finalDamage, sheerBase.damage.finalDamage * 1.5, "Stunned sheer damage should scale final damage")

const nonRuptureSheerInput = {
    agentId: "anby_demara",
    combatBuffs: {
        manualStats: [
            {
                id: "test-non-rupture-sheer-hp",
                stat: "hpFlat",
                value: 1000,
                mode: "flat",
            },
            {
                id: "test-non-rupture-sheer-atk",
                stat: "atkFlat",
                value: 100,
                mode: "flat",
            },
            {
                id: "test-non-rupture-sheer-force",
                stat: "sheerForceFlat",
                value: 50,
                mode: "flat",
            },
        ],
    },
    damage: {
        selectedEventId: "non-rupture-sheer",
        events: [
            {
                id: "non-rupture-sheer",
                kind: "sheer",
                skillMultiplier: 100,
                critMode: "nonCrit",
            },
        ],
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                electric: 0,
            },
        },
    },
}
const nonRuptureSheer = calculateInCombatPanel(catalog, minimalInput(nonRuptureSheerInput))
approx(nonRuptureSheer.inCombat.panel.sheerForceFlat, 0, "Non-rupture agents should not keep flat sheer force")
approx(nonRuptureSheer.inCombat.panel.sheerForce, 0, "Non-rupture agents should not derive sheer force from HP or ATK")
approx(nonRuptureSheer.damage.multipliers.sheerForce, 0, "Non-rupture sheer events should use zero sheer force")
approx(nonRuptureSheer.damage.finalDamage, 0, "Non-rupture sheer events should deal zero sheer damage")

const sheerHighDefense = calculateInCombatPanel(catalog, minimalInput({
    ...sheerBaseInput,
    damage: {
        ...sheerBaseInput.damage,
        target: {
            ...sheerBaseInput.damage.target,
            defense: 9999,
        },
    },
}))
approx(sheerHighDefense.damage.finalDamage, sheerBase.damage.finalDamage, "Target defense should not change sheer damage")

const sheerWithDefenseTools = calculateInCombatPanel(comboCatalog, minimalInput({
    ...sheerBaseInput,
    combatBuffs: {
        ...sheerBaseInput.combatBuffs,
        activeBuffIds: ["test.damage.defense_combo"],
    },
}))
approx(sheerWithDefenseTools.damage.finalDamage, sheerBase.damage.finalDamage, "DEF reduction and PEN should not change sheer damage")
approx(sheerWithDefenseTools.damage.targetBreakdown.enemyDefReduction, 0, "Sheer target breakdown should hide defense reductions")
approx(sheerWithDefenseTools.damage.targetBreakdown.penRatio, 0, "Sheer target breakdown should hide PEN ratio")
approx(sheerWithDefenseTools.damage.targetBreakdown.penFlat, 0, "Sheer target breakdown should hide flat PEN")

const sheerResisted = calculateInCombatPanel(catalog, minimalInput({
    ...sheerBaseInput,
    damage: {
        ...sheerBaseInput.damage,
        target: {
            ...sheerBaseInput.damage.target,
            resistanceByElement: {
                physical: 20,
            },
        },
    },
}))
approx(sheerResisted.damage.multipliers.resistance, 0.8, "Sheer damage should use target resistance")
approx(sheerResisted.damage.finalDamage, sheerBase.damage.finalDamage * 0.8, "Target resistance should scale sheer damage")

const sheerWithPhysicalDmg = calculateInCombatPanel(catalog, minimalInput({
    ...sheerBaseInput,
    combatBuffs: {
        ...sheerBaseInput.combatBuffs,
        manualStats: [
            ...sheerBaseInput.combatBuffs.manualStats,
            {
                id: "test-sheer-physical-dmg",
                stat: "physicalDmg",
                value: 50,
                mode: "flat",
            },
        ],
    },
}))
const sheerWithFireDmg = calculateInCombatPanel(catalog, minimalInput({
    ...sheerBaseInput,
    combatBuffs: {
        ...sheerBaseInput.combatBuffs,
        manualStats: [
            ...sheerBaseInput.combatBuffs.manualStats,
            {
                id: "test-sheer-fire-dmg",
                stat: "fireDmg",
                value: 50,
                mode: "flat",
            },
        ],
    },
}))
approx(sheerWithPhysicalDmg.inCombat.panel.physicalDmg - sheerBase.inCombat.panel.physicalDmg, 0.5, "Sheer matching element bonus should appear on the panel")
approx(sheerWithFireDmg.inCombat.panel.fireDmg - sheerBase.inCombat.panel.fireDmg, 0.5, "Sheer off-element bonus should appear on the panel")
assert.ok(sheerWithPhysicalDmg.damage.finalDamage > sheerBase.damage.finalDamage, "Sheer matching element bonus should increase damage")
approx(sheerWithFireDmg.damage.finalDamage, sheerBase.damage.finalDamage, "Sheer off-element bonus should not affect final damage")
approx(sheerWithFireDmg.damage.multipliers.dmg, sheerBase.damage.multipliers.dmg, "Sheer off-element bonus should not enter the ordinary damage multiplier")

const sheerExpectedCrit = calculateInCombatPanel(catalog, minimalInput({
    ...sheerBaseInput,
    damage: {
        ...sheerBaseInput.damage,
        events: [
            {
                ...sheerBaseInput.damage.events[0],
                critMode: "expected",
            },
        ],
    },
}))
assert.ok(sheerExpectedCrit.damage.events[0].damageVariants, "Sheer event should expose crit damage variants")
approx(
    sheerExpectedCrit.damage.events[0].damageVariants.expected.finalDamage,
    sheerExpectedCrit.damage.finalDamage,
    "Expected variant should match selected sheer damage",
)
assert.ok(
    sheerExpectedCrit.damage.events[0].damageVariants.crit.finalDamage >= sheerExpectedCrit.damage.events[0].damageVariants.nonCrit.finalDamage,
    "Sheer crit variant should be at least non-crit damage",
)

const sheerBonusInput = {
    combatBuffs: {
        manualEffects: [
            {
                id: "manual_sheer_bonus",
                label: "手动贯穿增伤",
                effects: [
                    {
                        id: "manual_sheer_bonus",
                        type: "fixed",
                        stat: "sheerDmgBonus",
                        value: 20,
                        mode: "flat",
                    },
                    {
                        id: "manual_physical_sheer_bonus",
                        type: "fixed",
                        stat: "physicalSheerDmg",
                        value: 30,
                        mode: "flat",
                    },
                ],
            },
        ],
    },
}
const sheerWithBonus = calculateInCombatPanel(catalog, minimalInput({
    ...sheerBaseInput,
    combatBuffs: {
        ...sheerBaseInput.combatBuffs,
        manualEffects: sheerBonusInput.combatBuffs.manualEffects,
    },
}))
approx(sheerWithBonus.damage.multipliers.sheerDamage, 1.5, "Generic and elemental sheer damage bonuses should stack for sheer")
approx(sheerWithBonus.damage.finalDamage, sheerBase.damage.finalDamage * 1.5, "Sheer damage bonus should scale sheer damage")
const directWithoutSheerBonus = calculateInCombatPanel(catalog, minimalInput({
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
const directWithSheerBonus = calculateInCombatPanel(catalog, minimalInput({
    ...sheerBonusInput,
    damage: {
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
approx(directWithSheerBonus.damage.finalDamage, directWithoutSheerBonus.damage.finalDamage, "Sheer damage bonuses should not affect direct damage")

const sheerSkillTargetCatalog = cloneCatalog(catalog)
sheerSkillTargetCatalog.combatBuffs.push({
    id: "test.damage.sheer_skill_target",
    sourceType: "manual",
    scope: "inCombat",
    effects: [
        {
            id: "quick_sword_hit_1_sheer_multiplier",
            type: "fixed",
            stat: "skillMultiplierBonus",
            value: 100,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "ye_shunguang",
                        categoryId: "basic",
                        moveId: "quick_sword",
                        rowId: "hit_1",
                    },
                ],
            },
        },
    ],
})
const sheerSkillTarget = calculateInCombatPanel(sheerSkillTargetCatalog, minimalInput({
    combatBuffs: {
        activeBuffIds: ["test.damage.sheer_skill_target"],
    },
    damage: {
        selectedEventId: "sheer-skill",
        events: [
            {
                id: "sheer-skill",
                kind: "sheer",
                skillRef: {
                    agentSkillId: "ye_shunguang",
                    categoryId: "basic",
                    moveId: "quick_sword",
                    rowId: "hit_1",
                    level: 12,
                },
                critMode: "nonCrit",
            },
        ],
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}))
approx(sheerSkillTarget.damage.multipliers.skillMultiplierBonus, 1, "Skill-targeted multiplier bonus should apply to matched sheer skills")
approx(sheerSkillTarget.damage.multipliers.skill, sheerSkillTarget.damage.multipliers.baseSkill + 1, "Sheer skill multiplier should include matched skill multiplier bonus")

const yixuanUltimate = calculateInCombatPanel(catalog, minimalInput({
    agentId: "yixuan",
    coreSkillLevel: "F",
    combatBuffs: {
        manualStats: [
            {
                id: "yixuan-test-hp",
                stat: "hpFlat",
                value: 1000,
                mode: "flat",
            },
            {
                id: "yixuan-test-atk",
                stat: "atkFlat",
                value: 100,
                mode: "flat",
            },
            {
                id: "yixuan-test-sheer-flat",
                stat: "sheerForceFlat",
                value: 104,
                mode: "flat",
            },
        ],
    },
    damage: {
        selectedEventId: "yixuan-ultimate",
        events: [
            {
                id: "yixuan-ultimate",
                kind: "sheer",
                skillRef: {
                    agentSkillId: "yixuan",
                    categoryId: "chain",
                    moveId: "ultimate_qingming_cloud_shadow",
                    rowId: "damage",
                    level: 12,
                },
                critMode: "nonCrit",
            },
        ],
        target: {
            defense: 953,
            levelCoefficient: 794,
            resistanceByElement: {
                ether: 20,
            },
        },
    },
}))
const expectedYixuanSkill = 3706.9 / 100
const expectedYixuanSheerForce = yixuanUltimate.outOfCombat.panel.sheerForce
    + (yixuanUltimate.inCombat.panel.hp - yixuanUltimate.outOfCombat.panel.hp) * 0.1
    + (yixuanUltimate.inCombat.panel.atk - yixuanUltimate.outOfCombat.panel.atk) * 0.3
    + (yixuanUltimate.inCombat.panel.sheerForceFlat - yixuanUltimate.outOfCombat.panel.sheerForceFlat)
approx(yixuanUltimate.outOfCombat.base.hp, 7953 + 420, "Yixuan F core skill should add base HP")
approx(yixuanUltimate.damage.input.skillMultiplier, expectedYixuanSkill, "Yixuan ultimate should resolve imported level 12 sheer multiplier")
approx(yixuanUltimate.damage.multipliers.sheerForce, expectedYixuanSheerForce, "Yixuan sheer damage should derive sheer force from out-of-combat segmented floor plus unrounded in-combat deltas")
const yixuanSheerBreakdownRow = yixuanUltimate.damage.whiteBoxRows.find(row => row.label === "贯穿力换算")
assert.match(
    yixuanSheerBreakdownRow?.formula ?? "",
    /^局外 \d+（⌊\d+ × 10%⌋ \+ ⌊\d+ × 30%⌋）\+ 局内生命增量 1000 × 10% \+ 局内攻击增量 100 × 30% \+ 局内固定 104$/u,
    "Sheer breakdown whitebox formula should show out-of-combat segmented floor plus in-combat deltas",
)
assert.ok(
    Array.isArray(yixuanSheerBreakdownRow?.formulaLines)
        && yixuanSheerBreakdownRow.formulaLines.some(line => line.includes("局外取整："))
        && yixuanSheerBreakdownRow.formulaLines.some(line => line.includes("局外贯穿力 ="))
        && yixuanSheerBreakdownRow.formulaLines.some(line => line.includes("局内贯穿力 =")),
    "Sheer breakdown whitebox formulaLines should show pre/post rounding, out-of-combat, and in-combat lines",
)
approx(yixuanUltimate.damage.multipliers.defense, 1, "Yixuan sheer damage should ignore defense")
approx(yixuanUltimate.damage.multipliers.resistance, 0.8, "Yixuan sheer damage should use ether resistance")
assert.equal(
    yixuanUltimate.damage.input.skillSource?.damageBasis,
    "sheerForce",
    "Yixuan skill source should expose sheerForce as damage basis",
)

const yixuanDefault = calculateInCombatPanel(catalog, minimalInput({
    agentId: "yixuan",
    coreSkillLevel: "F",
    damage: yixuan.defaultCalculationConfig,
}))
assert.equal(yixuanDefault.damage.input.kind, "sheer", "Yixuan default calculation should produce a sheer event")
assert.equal(yixuanDefault.damage.events[0]?.kind, "sheer", "Yixuan default event list should keep sheer kind")
assert.equal(yixuanDefault.damage.events.length, 5, "Yixuan default calculation should model the maintained 0-cinema stun burst axis")
function axisEntry(event) {
    return `${event.skillRef?.categoryId}/${event.skillRef?.moveId}/${event.skillRef?.rowId} x${event.count ?? 1}`
}
const yixuanBaseAxis = [
    "chain/chain_xuanmo_swift_strike/damage x2",
    "chain/ultimate_thousand_talismans/damage x1",
    "chain/ultimate_qingming_cloud_shadow/damage x1",
    "special/cloud_condensing_art/charged_total_damage x2",
    "special/ink_ember_shadow_dispel/orb_total_damage x2",
]
assert.deepEqual(
    resolveDefaultCalculationConfig(yixuan.defaultCalculationConfig, 0).events.map(axisEntry),
    yixuanBaseAxis,
    "Yixuan 0-cinema default axis should use double chain, double ultimate, Cloud Condensing, and double Ink Ember",
)
assert.deepEqual(
    resolveDefaultCalculationConfig(yixuan.defaultCalculationConfig, 1).events.map(axisEntry),
    yixuanBaseAxis,
    "Yixuan 1-cinema should still use the 0-cinema default axis",
)
assert.equal(
    yixuan.defaultCalculationConfig.events.some(event => event.skillRef?.categoryId === "additional_ability"),
    false,
    "Yixuan default stun burst axis should not automatically include additional ability falling thunder",
)
assert.ok(
    yixuanDefault.damage.totalFinalDamage > yixuanDefault.damage.finalDamage,
    "Yixuan total default damage should include the full stun burst axis in addition to the selected ultimate",
)
assert.ok(yixuanDefault.damage.whiteBoxRows.some(row => row.label === "局内贯穿力"), "Yixuan default whitebox should include sheer force")

const yixuanAdditionalFallingThunder = calculateInCombatPanel(catalog, minimalInput({
    agentId: "yixuan",
    coreSkillLevel: "F",
    damage: {
        selectedEventId: "yixuan-additional-falling-thunder",
        events: [
            {
                id: "yixuan-additional-falling-thunder",
                kind: "sheer",
                skillRef: {
                    agentSkillId: "yixuan",
                    categoryId: "additional_ability",
                    moveId: "xuanmo_dark_surge_falling_thunder",
                    rowId: "damage",
                },
                critMode: "nonCrit",
            },
        ],
    },
}))
approx(yixuanAdditionalFallingThunder.damage.input.skillMultiplier, 2.25, "Yixuan additional ability falling thunder should remain selectable as the official 225% sheer multiplier")
assert.equal(yixuanAdditionalFallingThunder.damage.input.skillSource?.categoryId, "additional_ability", "Yixuan additional ability falling thunder should resolve from the additional ability skill category")
assert.equal(yixuanAdditionalFallingThunder.damage.input.skillSource?.damageBasis, "sheerForce", "Yixuan additional ability falling thunder should use sheer force as its damage basis")

const yixuanCinemaOneFallingThunder = calculateInCombatPanel(catalog, minimalInput({
    agentId: "yixuan",
    coreSkillLevel: "F",
    damage: {
        selectedEventId: "yixuan-c1-falling-thunder",
        events: [
            {
                id: "yixuan-c1-falling-thunder",
                kind: "sheer",
                skillRef: {
                    agentSkillId: "yixuan",
                    categoryId: "cinema",
                    moveId: "cinema_1_clear_spirit_dao_heart_falling_thunder",
                    rowId: "damage",
                },
                critMode: "nonCrit",
            },
        ],
    },
}))
approx(yixuanCinemaOneFallingThunder.damage.input.skillMultiplier, 0.5, "Yixuan cinema 1 falling thunder should resolve the official 50% sheer multiplier")
assert.equal(yixuanCinemaOneFallingThunder.damage.input.skillSource?.categoryId, "cinema", "Yixuan cinema 1 falling thunder should resolve from the cinema skill category")
assert.equal(yixuanCinemaOneFallingThunder.damage.input.skillSource?.damageBasis, "sheerForce", "Yixuan cinema 1 falling thunder should use sheer force as its damage basis")

const yixuanCinemaTwoBreak = calculateInCombatPanel(catalog, minimalInput({
    agentId: "yixuan",
    coreSkillLevel: "F",
    damage: {
        selectedEventId: "yixuan-c2-break",
        events: [
            {
                id: "yixuan-c2-break",
                kind: "sheer",
                skillRef: {
                    agentSkillId: "yixuan",
                    categoryId: "special",
                    moveId: "thousand_talismans_break",
                    rowId: "row_1783851000658",
                },
                critMode: "nonCrit",
            },
        ],
    },
}))
approx(yixuanCinemaTwoBreak.damage.input.skillMultiplier, 12, "Yixuan cinema 2 Thousand Talismans Break should resolve the official 1200% sheer multiplier")
assert.equal(yixuanCinemaTwoBreak.damage.input.skillSource?.damageBasis, "sheerForce", "Yixuan cinema 2 Thousand Talismans Break should use sheer force as its damage basis")

const yixuanCinemaTwoAxis = resolveDefaultCalculationConfig(yixuan.defaultCalculationConfig, 2)
assert.equal(yixuanCinemaTwoAxis.name.zhCN, "2影失衡双连携爆发", "Yixuan cinema 2 should select the cinema 2 default axis")
assert.equal(
    yixuanCinemaTwoAxis.events.filter(event => event.skillRef?.moveId === "thousand_talismans_break").length,
    1,
    "Yixuan cinema 2 axis should include one Thousand Talismans Break event",
)
assert.equal(
    yixuanCinemaTwoAxis.events
        .filter(event => event.skillRef?.moveId === "cloud_condensing_art")
        .reduce((total, event) => total + Number(event.count ?? 1), 0),
    2,
    "Yixuan cinema 2 axis should include two Cloud Condensing Art events",
)

const yixuanCinemaSixAxis = resolveDefaultCalculationConfig(yixuan.defaultCalculationConfig, 6)
assert.equal(yixuanCinemaSixAxis.name.zhCN, "6影失衡双连携爆发", "Yixuan cinema 6 should select the cinema 6 default axis")
assert.equal(
    yixuanCinemaSixAxis.events
        .filter(event => event.skillRef?.moveId === "ultimate_thousand_talismans")
        .reduce((total, event) => total + Number(event.count ?? 1), 0),
    2,
    "Yixuan cinema 6 axis should include the paid and free Thousand Talismans ultimates",
)
assert.equal(
    yixuanCinemaSixAxis.events
        .filter(event => event.skillRef?.moveId === "thousand_talismans_break")
        .reduce((total, event) => total + Number(event.count ?? 1), 0),
    1,
    "Yixuan cinema 6 axis should include one Thousand Talismans Break event",
)

const yixuanCloudCondensing = {
    id: "yixuan-cloud-condensing",
    kind: "sheer",
    skillRef: {
        agentSkillId: "yixuan",
        categoryId: "special",
        moveId: "cloud_condensing_art",
        rowId: "charged_total_damage",
        level: 12,
    },
    critMode: "nonCrit",
}
const yixuanCloudWithoutAdditional = calculateInCombatPanel(catalog, minimalInput({
    agentId: "yixuan",
    coreSkillLevel: "F",
    combatBuffs: {
        activeBuffIds: [],
    },
    damage: {
        selectedEventId: yixuanCloudCondensing.id,
        events: [yixuanCloudCondensing],
        target: zeroResistanceTarget({ stunned: true, stunMultiplierPercent: 150 }),
    },
}))
const yixuanCloudWithAdditional = calculateInCombatPanel(catalog, minimalInput({
    agentId: "yixuan",
    coreSkillLevel: "F",
    combatBuffs: {
        activeBuffIds: ["agent:yixuan.additionalAbility"],
    },
    damage: {
        selectedEventId: yixuanCloudCondensing.id,
        events: [yixuanCloudCondensing],
        target: zeroResistanceTarget({ stunned: true, stunMultiplierPercent: 150 }),
    },
}))
approx(yixuanCloudWithoutAdditional.damage.multipliers.skillDamageBonus, 0, "Yixuan additional ability should be inactive by default")
approx(yixuanCloudWithAdditional.damage.multipliers.skillDamageBonus, 0.3, "Yixuan additional ability should boost stunned-target extra specials by 30% when selected")

function calculateYixuanCinemaTwoEvent(event) {
    return calculateInCombatPanel(catalog, minimalInput({
        agentId: "yixuan",
        coreSkillLevel: "F",
        combatBuffs: {
            activeBuffIds: ["agent:yixuan.cinema.2"],
        },
        damage: {
            selectedEventId: event.id,
            events: [event],
            target: {
                ...zeroResistanceTarget(),
                resistanceByElement: {
                    ...zeroResistanceTarget().resistanceByElement,
                    ether: 20,
                },
            },
        },
    }))
}

const yixuanCinemaTwoUltimate = calculateYixuanCinemaTwoEvent({
    id: "yixuan-c2-ultimate",
    kind: "sheer",
    skillRef: {
        agentSkillId: "yixuan",
        categoryId: "chain",
        moveId: "ultimate_qingming_cloud_shadow",
        rowId: "damage",
        level: 12,
    },
    critMode: "nonCrit",
})
const yixuanCinemaTwoChain = calculateYixuanCinemaTwoEvent({
    id: "yixuan-c2-chain",
    kind: "sheer",
    skillRef: {
        agentSkillId: "yixuan",
        categoryId: "chain",
        moveId: "chain_xuanmo_swift_strike",
        rowId: "damage",
        level: 12,
    },
    critMode: "nonCrit",
})
approx(yixuanCinemaTwoUltimate.damage.targetBreakdown.resIgnore, 0.15, "Yixuan cinema 2 should ignore ether RES for ultimates")
approx(yixuanCinemaTwoUltimate.damage.multipliers.resistance, 0.95, "Yixuan cinema 2 ultimate RES multiplier should reflect 15% RES ignore")
approx(yixuanCinemaTwoChain.damage.targetBreakdown.resIgnore, 0, "Yixuan cinema 2 should not ignore ether RES for non-ultimate chain skills")

function calculateElementScopedModifier({ agentId = exampleInput.agentId, kind = "direct", element, stat, value, critMode = "crit" }) {
    return calculateInCombatPanel(catalog, minimalInput({
        agentId,
        combatBuffs: {
            manualEffects: stat ? [{
                id: `manual-${stat}`,
                label: stat,
                effects: [{ id: `effect-${stat}`, type: "fixed", target: { kind: "default" }, stat, mode: "flat", value }],
            }] : [],
        },
        damage: {
            selectedEventId: `${kind}-${element}`,
            events: [{
                id: `${kind}-${element}`,
                kind,
                damageElement: element,
                skillMultiplier: 100,
                critMode,
                ...(kind === "anomaly" ? { anomalyEffect: "burn", settlementType: "attribute", procCount: 1 } : {}),
            }],
            target: zeroResistanceTarget(),
        },
    }))
}

const fireCritBaseline = calculateElementScopedModifier({ element: "fire" })
const fireCritScoped = calculateElementScopedModifier({ element: "fire", stat: "fireCritDmg", value: 30 })
const physicalCritScoped = calculateElementScopedModifier({ element: "physical", stat: "fireCritDmg", value: 30 })
approx(fireCritScoped.damage.multipliers.critDmg, fireCritBaseline.damage.multipliers.critDmg + 0.3, "Fire CRIT DMG should affect fire direct damage")
approx(physicalCritScoped.damage.multipliers.critDmg, fireCritBaseline.damage.multipliers.critDmg, "Fire CRIT DMG should not affect physical direct damage")
assert.ok(fireCritScoped.damage.finalDamage > fireCritBaseline.damage.finalDamage, "Matching element CRIT DMG should increase damage")
assert.ok(fireCritScoped.damage.whiteBoxRows.some(row => row.label === "暴击乘区" && row.formula.includes("属性伤害暴击伤害")))

const fireSheerCritScoped = calculateElementScopedModifier({ agentId: "yixuan", kind: "sheer", element: "fire", stat: "fireCritDmg", value: 30 })
const physicalSheerCritScoped = calculateElementScopedModifier({ agentId: "yixuan", kind: "sheer", element: "physical", stat: "fireCritDmg", value: 30 })
approx(fireSheerCritScoped.damage.multipliers.critDmg, physicalSheerCritScoped.damage.multipliers.critDmg + 0.3, "Element CRIT DMG should affect matching sheer damage")

const fireAnomalyBaseline = calculateElementScopedModifier({ kind: "anomaly", element: "fire", critMode: "nonCrit" })
const fireAnomalyCritScoped = calculateElementScopedModifier({ kind: "anomaly", element: "fire", stat: "fireCritDmg", value: 30, critMode: "nonCrit" })
approx(fireAnomalyCritScoped.damage.finalDamage, fireAnomalyBaseline.damage.finalDamage, "Element direct CRIT DMG should not affect anomaly damage")

const electricDefIgnore = calculateElementScopedModifier({ element: "electric", stat: "electricDefIgnore", value: 25, critMode: "nonCrit" })
const physicalDefIgnore = calculateElementScopedModifier({ element: "physical", stat: "electricDefIgnore", value: 25, critMode: "nonCrit" })
approx(electricDefIgnore.damage.targetBreakdown.enemyDefReduction, 0.25, "Electric DEF ignore should affect electric damage")
approx(physicalDefIgnore.damage.targetBreakdown.enemyDefReduction, 0, "Electric DEF ignore should not affect physical damage")
assert.ok(electricDefIgnore.damage.multipliers.defense > physicalDefIgnore.damage.multipliers.defense)

const yeShunguang = meta.agents.find(item => item.id === "ye_shunguang")
assert.ok(yeShunguang, "Meta should expose Ye Shunguang")

const yeDefaultAxis = resolveDefaultCalculationConfig(yeShunguang.defaultCalculationConfig, 0)
function calculateYeDefaultAtLevel(level) {
    return calculateInCombatPanel(catalog, minimalInput({
        agentId: "ye_shunguang",
        coreSkillLevel: "F",
        damage: {
            ...yeDefaultAxis,
            skillLevelsByCategory: { basic: level, dodge: level, assist: level, special: level, chain: level },
        },
    }))
}
const yeDefaultLevelOne = calculateYeDefaultAtLevel(1)
const yeDefaultLevelTwelve = calculateYeDefaultAtLevel(12)
assert.ok(yeDefaultLevelOne.damage.events.length > yeDefaultAxis.events.length, "Ye Shunguang default axis should expand its skill-group reference")
assert.ok(yeDefaultLevelOne.damage.events.every(event => event.input?.skillSource?.level === 1), "Every expanded default-axis skill should use its current category level")
assert.ok(yeDefaultLevelTwelve.damage.totalFinalDamage > yeDefaultLevelOne.damage.totalFinalDamage, "Skill-group total damage should change with current skill levels")

function calculateYeShunguangSkill({
    categoryId = "special",
    moveId = "ex_clarity_return_dust",
    rowId = "damage",
    activeBuffIds = [],
    stunMultiplierPercent = 150,
    stunned = false,
} = {}) {
    const id = `ye-${categoryId}-${moveId}-${rowId}`
    return calculateInCombatPanel(catalog, minimalInput({
        agentId: "ye_shunguang",
        coreSkillLevel: "F",
        combatBuffs: { activeBuffIds },
        damage: {
            selectedEventId: id,
            events: [{
                id,
                kind: "direct",
                critMode: "nonCrit",
                stunned,
                skillRef: {
                    agentSkillId: "ye_shunguang",
                    categoryId,
                    moveId,
                    rowId,
                    level: 12,
                },
            }],
            target: zeroResistanceTarget({ stunMultiplierPercent }),
        },
    }))
}

const yeCoreBuffId = "agent:ye_shunguang.corePassive"
const yeCinemaFourBuffId = "agent:ye_shunguang.cinema.4"
for (const [stunMultiplierPercent, expectedBase, expectedCinemaFour] of [
    [150, 1.5, 1.5],
    [250, 2.1, 2.5],
    [350, 2.1, 3],
]) {
    const baseCurtain = calculateYeShunguangSkill({
        activeBuffIds: [yeCoreBuffId],
        stunMultiplierPercent,
        stunned: false,
    })
    const cinemaFourCurtain = calculateYeShunguangSkill({
        activeBuffIds: [yeCoreBuffId, yeCinemaFourBuffId],
        stunMultiplierPercent,
        stunned: false,
    })
    approx(baseCurtain.damage.multipliers.stun, expectedBase, `Ye Shunguang curtain cap at ${stunMultiplierPercent}%`)
    approx(cinemaFourCurtain.damage.multipliers.stun, expectedCinemaFour, `Ye Shunguang cinema 4 curtain cap at ${stunMultiplierPercent}%`)
}

const yeCurtainWhiteBox = calculateYeShunguangSkill({
    activeBuffIds: [yeCoreBuffId],
    stunMultiplierPercent: 350,
    stunned: false,
})
approx(yeCurtainWhiteBox.damage.targetBreakdown.stunDmgMultiplierBonusCapAlways, 1.1, "Ye Shunguang core passive should store a 110% curtain vulnerability cap")
assert.match(
    yeCurtainWhiteBox.damage.whiteBoxRows.find(row => row.label === "失衡乘区")?.formula ?? "",
    /帷幕易伤加成上限 110%/,
)

const yeOutsideCurtain = calculateYeShunguangSkill({
    categoryId: "basic",
    moveId: "quick_sword",
    rowId: "hit_1",
    activeBuffIds: [yeCoreBuffId],
    stunMultiplierPercent: 350,
    stunned: false,
})
approx(yeOutsideCurtain.damage.multipliers.stun, 1, "Ye Shunguang non-Clarity skills should not use curtain vulnerability")

const yeCinemaFourWithoutCore = calculateYeShunguangSkill({
    activeBuffIds: [yeCinemaFourBuffId],
    stunMultiplierPercent: 350,
    stunned: false,
})
approx(yeCinemaFourWithoutCore.damage.multipliers.stun, 1, "Ye Shunguang cinema 4 should not create curtain vulnerability without the core passive")

const yeReturnDustBase = calculateYeShunguangSkill()
const yeReturnDustCinemaSix = calculateYeShunguangSkill({
    activeBuffIds: ["agent:ye_shunguang.cinema.6"],
})
approx(yeReturnDustCinemaSix.damage.multipliers.skillMultiplierBonus, 15, "Ye Shunguang cinema 6 should add 1500% to Return to Dust")
approx(
    yeReturnDustCinemaSix.damage.multipliers.skill,
    yeReturnDustBase.damage.multipliers.skill + 15,
    "Ye Shunguang cinema 6 should add the final-hit multiplier to Return to Dust",
)

const yeCutDelusionCinemaSix = calculateYeShunguangSkill({
    categoryId: "chain",
    moveId: "ultimate_cut_delusion_open_heaven",
    activeBuffIds: ["agent:ye_shunguang.cinema.2", "agent:ye_shunguang.cinema.6"],
})
approx(yeCutDelusionCinemaSix.damage.multipliers.skillMultiplierBonus, 15, "Ye Shunguang cinema 6 should add 1500% to Cut Delusion, Open Heaven")
approx(yeCutDelusionCinemaSix.damage.targetBreakdown.enemyDefReduction, 0.4, "Ye Shunguang cinema 6 final-hit damage should inherit cinema 2 DEF ignore")

const yeFlyingLightCinemaSix = calculateYeShunguangSkill({
    moveId: "ex_clarity_flying_light",
    rowId: "consume_1_sword_force",
    activeBuffIds: ["agent:ye_shunguang.cinema.6"],
})
approx(yeFlyingLightCinemaSix.damage.multipliers.skillMultiplierBonus, 0, "Ye Shunguang cinema 6 should not add its final-hit multiplier to other skills")

assert.equal(resolveDefaultCalculationConfig(yeShunguang.defaultCalculationConfig, 5).name.zhCN, "2影12变2大")
const yeCinemaSixAxis = resolveDefaultCalculationConfig(yeShunguang.defaultCalculationConfig, 6)
assert.equal(yeCinemaSixAxis.name.zhCN, "6影叶12变6大")
assert.deepEqual(
    yeCinemaSixAxis.events.map(event => [event.kind, event.skillGroupId ?? event.skillRef?.moveId, Number(event.count ?? 1)]),
    [
        ["skillGroup", "skill_group_2", 12],
        ["direct", "ultimate_cut_delusion_open_heaven", 6],
        ["direct", "ultimate_chase_cloud_thunder", 2],
        ["direct", "ex_clarity_return_dust", 6],
    ],
)
const expandedYeCinemaSixAxis = expandCalculationConfigSkillGroups(yeCinemaSixAxis, yeShunguang, { strict: true })
assert.equal(expandedYeCinemaSixAxis.events.some(event => event.kind === "skillGroup"), false, "Ye Shunguang cinema 6 axis should fully expand its short-axis group")
assert.equal(
    expandedYeCinemaSixAxis.events.find(event => event.skillRef?.moveId === "ex_clarity_flying_light")?.count,
    96,
    "Ye Shunguang cinema 6 axis should expand twelve cinema 2 short axes without losing their eight Flying Light uses",
)

const whiteBoxSourceCatalog = cloneCatalog(catalog)
whiteBoxSourceCatalog.combatBuffs.push({
    id: "test.damage.whitebox_source",
    name: { zhCN: "白盒来源测试 Buff" },
    scope: "inCombat",
    effects: [{
        id: "whitebox_source_damage",
        type: "fixed",
        stat: "dmgBonus",
        value: 25,
        mode: "flat",
    }],
})
const whiteBoxSourceResult = calculateInCombatPanel(whiteBoxSourceCatalog, minimalInput({
    combatBuffs: { activeBuffIds: ["test.damage.whitebox_source"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "source-direct",
        events: [{
            id: "source-direct",
            kind: "direct",
            damageElement: "physical",
            skillMultiplier: 100,
            critMode: "nonCrit",
        }],
        target: zeroResistanceTarget(),
    },
}))
const whiteBoxSourceRow = whiteBoxSourceResult.damage.events[0].whiteBoxRows.find(row => row.label === "增伤乘区")
assert.equal(whiteBoxSourceRow.group, "bonus")
assert.equal(whiteBoxSourceRow.key, "bonus.damage")
assert.ok(
    whiteBoxSourceRow.sources.some(source => source.label.includes("白盒来源测试 Buff") && source.displayValue === "25%"),
    "Whitebox should expose the effective Buff source for the damage multiplier",
)
const whiteBoxSourceTotal = whiteBoxSourceRow.sources.reduce((total, source) => total + Number(source.value ?? 0), 0)
approx(whiteBoxSourceTotal, 0.25, "Whitebox source details should not duplicate panel contributions")

const whiteBoxDriveDiscCatalog = cloneCatalog(catalog)
whiteBoxDriveDiscCatalog.driveDiscSets.push({
    id: "test.whitebox.drive-disc-source",
    name: { zhCN: "白盒来源测试套装" },
    twoPiece: {
        effects: [{
            id: "whitebox_source_two_piece_damage",
            type: "fixed",
            stat: "physicalDmg",
            value: 20,
            mode: "flat",
        }],
    },
})
whiteBoxDriveDiscCatalog.driveDiscSets.push({
    id: "test.whitebox.drive-disc-source-secondary",
    name: { zhCN: "白盒来源第二套装" },
    twoPiece: { effects: [] },
    fourPiece: null,
})
const whiteBoxDriveDiscResult = calculateInCombatPanel(whiteBoxDriveDiscCatalog, minimalInput({
    driveDiscs: [1, 2].map(partition => ({
        id: `whitebox-source-disc-${partition}`,
        setId: "test.whitebox.drive-disc-source",
        partition,
        mainStat: { stat: "atkPct", value: 30, mode: "pct" },
        subStats: [],
    })),
    damage: {
        agentLevel: 60,
        selectedEventId: "source-direct",
        events: [{
            id: "source-direct",
            kind: "direct",
            damageElement: "physical",
            skillMultiplier: 100,
            critMode: "nonCrit",
        }],
        target: zeroResistanceTarget(),
    },
}))
const whiteBoxDriveDiscRow = whiteBoxDriveDiscResult.damage.events[0].whiteBoxRows.find(row => row.label === "增伤乘区")
assert.ok(
    whiteBoxDriveDiscRow.sources.some(source => source.label.includes("白盒来源测试套装") && source.displayValue === "20%"),
    "Whitebox should expose the name and effective value of an out-of-combat two-piece Buff",
)
const whiteBoxDriveDiscAtkLabels = whiteBoxDriveDiscResult.damage.whiteBoxRows.find(row => row.key === "basis.atk")
    .sources.map(source => source.label)
assert.ok(
    whiteBoxDriveDiscAtkLabels.includes("驱动盘1号位｜主词条 攻击力%")
        && whiteBoxDriveDiscAtkLabels.includes("驱动盘2号位｜主词条 攻击力%"),
    "Whitebox should identify Drive Disc main stats by partition slot",
)
assert.equal(
    whiteBoxDriveDiscAtkLabels.some(label => label.includes("白盒来源测试套装")),
    false,
    "Drive Disc stat sources should not repeat the set name used by the two-piece Buff",
)

const whiteBoxLegacySlotResult = calculateInCombatPanel(whiteBoxDriveDiscCatalog, minimalInput({
    driveDiscs: [{
        id: "whitebox-legacy-slot-disc",
        setId: "test.whitebox.drive-disc-source",
        slot: 5,
        mainStat: { stat: "atkPct", value: 30, mode: "pct" },
        subStats: [],
    }],
    damage: {
        agentLevel: 60,
        selectedEventId: "source-direct",
        events: [{
            id: "source-direct",
            kind: "direct",
            damageElement: "physical",
            skillMultiplier: 100,
            critMode: "nonCrit",
        }],
        target: zeroResistanceTarget(),
    },
}))
assert.ok(
    whiteBoxLegacySlotResult.damage.whiteBoxRows.find(row => row.key === "basis.atk")
        .sources.some(source => source.label === "驱动盘5号位｜主词条 攻击力%"),
    "Drive Disc source labels should keep the legacy slot field as a fallback",
)

const WHITE_BOX_GROUPS = ["basis", "skill", "crit", "bonus", "target", "extra", "result"]

function assertWhiteBoxMetadata(rows, label) {
    assert.ok(Array.isArray(rows) && rows.length, `${label}: whitebox rows should not be empty`)
    for (const row of rows) {
        assert.ok(String(row.key ?? "").length, `${label}: row ${row.label} should expose a stable key`)
        assert.ok(WHITE_BOX_GROUPS.includes(row.group), `${label}: row ${row.label} should use a known group`)
        assert.equal(typeof row.groupLabel, "string", `${label}: row ${row.label} should expose a group label`)
        assert.equal(typeof row.summary, "boolean", `${label}: row ${row.label} should expose a summary flag`)
        assert.equal(typeof row.neutral, "boolean", `${label}: row ${row.label} should expose a neutral flag`)
        assert.equal(typeof row.priority, "number", `${label}: row ${row.label} should expose a priority`)
        assert.ok(Array.isArray(row.sources), `${label}: row ${row.label} should expose sources`)
        for (const source of row.sources) {
            assert.ok(String(source.label ?? "").length, `${label}: row ${row.label} source should have a label`)
            assert.equal(typeof source.displayValue, "string", `${label}: row ${row.label} source display value`)
            assert.ok(Number.isFinite(Number(source.value)), `${label}: row ${row.label} source value`)
            assert.ok(Number.isFinite(Number(source.coverage)), `${label}: row ${row.label} source coverage`)
        }
    }
}

const whiteBoxMergedDriveDiscs = [
    {
        id: "whitebox-merged-disc-1",
        setId: "test.whitebox.drive-disc-source",
        partition: 1,
        mainStat: { stat: "hpFlat", value: 2200, mode: "flat" },
        subStats: [
            { stat: "atkPct", value: 6, mode: "pct" },
            { stat: "atkFlat", value: 38, mode: "flat" },
            { stat: "defPct", value: 4.8, mode: "pct" },
        ],
    },
    {
        id: "whitebox-merged-disc-2",
        setId: "test.whitebox.drive-disc-source",
        partition: 2,
        mainStat: { stat: "atkFlat", value: 316, mode: "flat" },
        subStats: [
            { stat: "atkPct", value: 6, mode: "pct" },
            { stat: "hpPct", value: 9, mode: "pct" },
            { stat: "critRate", value: 4.8, mode: "pct" },
        ],
    },
    {
        id: "whitebox-merged-disc-3",
        setId: "test.whitebox.drive-disc-source",
        partition: 3,
        mainStat: { stat: "defFlat", value: 184, mode: "flat" },
        subStats: [
            { stat: "defPct", value: 9.6, mode: "pct" },
            { stat: "hpFlat", value: 112, mode: "flat" },
            { stat: "defFlat", value: 30, mode: "flat" },
        ],
    },
    {
        id: "whitebox-merged-disc-4",
        setId: "test.whitebox.drive-disc-source-secondary",
        partition: 4,
        mainStat: { stat: "critRate", value: 24, mode: "pct" },
        subStats: [
            { stat: "critDmg", value: 9.6, mode: "pct" },
            { stat: "atkPct", value: 9, mode: "pct" },
            { stat: "hpPct", value: 6, mode: "pct" },
        ],
    },
    {
        id: "whitebox-merged-disc-5",
        setId: "test.whitebox.drive-disc-source-secondary",
        partition: 5,
        mainStat: { stat: "physicalDmg", value: 30, mode: "flat" },
        subStats: [
            { stat: "atkFlat", value: 38, mode: "flat" },
            { stat: "critDmg", value: 9.6, mode: "pct" },
        ],
    },
    {
        id: "whitebox-merged-disc-6",
        setId: "test.whitebox.drive-disc-source-secondary",
        partition: 6,
        mainStat: { stat: "atkPct", value: 30, mode: "pct" },
        subStats: [
            { stat: "atkFlat", value: 38, mode: "flat" },
            { stat: "hpPct", value: 6, mode: "pct" },
            { stat: "defPct", value: 4.8, mode: "pct" },
        ],
    },
]
const whiteBoxMergedResult = calculateInCombatPanel(whiteBoxDriveDiscCatalog, minimalInput({
    driveDiscs: whiteBoxMergedDriveDiscs,
    damage: {
        agentLevel: 60,
        selectedEventId: "source-direct",
        events: [{
            id: "source-direct",
            kind: "direct",
            damageElement: "physical",
            skillMultiplier: 100,
            critMode: "nonCrit",
        }],
        target: zeroResistanceTarget(),
    },
}))
const whiteBoxMergedRows = whiteBoxMergedResult.damage.events[0].whiteBoxRows
assertWhiteBoxMetadata(whiteBoxMergedRows, "merged-drive-disc")
const whiteBoxMergedRow = key => whiteBoxMergedRows.find(row => row.key === key)
const whiteBoxMergedSource = (row, label) => row.sources.find(source => source.label === label)

const mergedAtkRow = whiteBoxMergedRow("basis.atk")
assert.ok(
    mergedAtkRow.sources.some(source => source.label === "驱动盘2号位｜主词条 固定攻击力")
        && mergedAtkRow.sources.some(source => source.label === "驱动盘6号位｜主词条 攻击力%"),
    "Merged ATK sources should keep each main stat as its own partition-labelled entry",
)
assert.equal(
    mergedAtkRow.sources.filter(source => source.label === "驱动盘｜副词条 攻击力%").length,
    1,
    "Merged ATK% substats should produce exactly one source across all drive discs",
)
assert.equal(
    mergedAtkRow.sources.filter(source => source.label === "驱动盘｜副词条 固定攻击力").length,
    1,
    "Merged flat ATK substats should produce exactly one source across all drive discs",
)
const mergedAtkPctSource = whiteBoxMergedSource(mergedAtkRow, "驱动盘｜副词条 攻击力%")
assert.ok(mergedAtkPctSource, "Merged ATK% source should keep the full stat label")
assert.match(mergedAtkPctSource.displayValue, /^21%（面板 \+.+，7 条）$/u)
const mergedAtkFlatSource = whiteBoxMergedSource(mergedAtkRow, "驱动盘｜副词条 固定攻击力")
assert.equal(mergedAtkFlatSource?.displayValue, "114（6 条）")
assert.equal(
    mergedAtkRow.sources.some(source => source.label.includes("白盒来源测试套装")
        || source.label.includes("白盒来源第二套装")),
    false,
    "Drive Disc stat sources should not repeat either set name after cross-set merging",
)
approx(
    mergedAtkRow.sources.reduce((total, source) => total + Number(source.value ?? 0), 0),
    Number(whiteBoxMergedResult.inCombat.panel.atk),
    "Merged ATK sources must still sum to the panel ATK",
)

const whiteBoxMergedSheerResult = calculateInCombatPanel(whiteBoxDriveDiscCatalog, minimalInput({
    driveDiscs: whiteBoxMergedDriveDiscs,
    damage: {
        selectedEventId: "merged-sheer",
        events: [{
            id: "merged-sheer",
            kind: "sheer",
            damageElement: "physical",
            skillMultiplier: 100,
            critMode: "nonCrit",
            stunned: false,
        }],
        target: zeroResistanceTarget(),
    },
}))
const mergedSheerRows = whiteBoxMergedSheerResult.damage.events[0].whiteBoxRows
const mergedHpRow = mergedSheerRows.find(row => row.key === "basis.sheerForceBreakdown")
assert.ok(mergedHpRow, "Sheer whitebox should expose the HP/ATK/sheer-force breakdown")
assert.ok(
    mergedHpRow.sources.some(source => source.label === "驱动盘1号位｜主词条 固定生命值"),
    "HP main stat should be labelled by partition slot",
)
const mergedHpPctSource = whiteBoxMergedSource(mergedHpRow, "驱动盘｜副词条 生命值%")
assert.match(mergedHpPctSource?.displayValue ?? "", /^21%（面板 \+.+，7 条）$/u)
const mergedHpFlatSource = whiteBoxMergedSource(mergedHpRow, "驱动盘｜副词条 固定生命值")
assert.equal(mergedHpFlatSource?.displayValue, "112")
approx(
    mergedHpRow.sources.filter(source => source.stat === "hp")
        .reduce((total, source) => total + Number(source.value ?? 0), 0),
    Number(whiteBoxMergedSheerResult.inCombat.panel.hp),
    "Merged HP sources must still sum to the panel HP",
)

const whiteBoxMergedSharpResult = calculateInCombatPanel(whiteBoxDriveDiscCatalog, {
    ...claretSharpWhiteBoxInput,
    driveDiscs: whiteBoxMergedDriveDiscs,
    damage: {
        ...claretSharpWhiteBoxInput.damage,
        selectedEventId: "merged-sharp",
        events: [{ ...claretSharpWhiteBoxInput.damage.events[0], id: "merged-sharp" }],
    },
})
const mergedDefRow = whiteBoxMergedSharpResult.damage.events[0].whiteBoxRows
    .find(row => row.key === "basis.def")
assert.ok(mergedDefRow, "Sharp whitebox should expose the in-combat DEF basis row")
assert.ok(
    mergedDefRow.sources.some(source => source.label === "驱动盘3号位｜主词条 固定防御力"),
    "DEF main stat should be labelled by partition slot",
)
const mergedDefPctSource = whiteBoxMergedSource(mergedDefRow, "驱动盘｜副词条 防御力%")
assert.match(mergedDefPctSource?.displayValue ?? "", /^19.2%（面板 \+.+，4 条）$/u)
assert.equal(
    whiteBoxMergedSource(mergedDefRow, "驱动盘｜副词条 固定防御力")?.displayValue,
    "30（2 条）",
)
approx(
    mergedDefRow.sources.filter(source => source.stat === "def")
        .reduce((total, source) => total + Number(source.value ?? 0), 0),
    Number(whiteBoxMergedSharpResult.inCombat.panel.def),
    "Merged DEF sources must still sum to the panel DEF",
)

const mergedCritRow = whiteBoxMergedRow("crit.ordinary")
assert.ok(
    mergedCritRow.sources.some(source => source.label === "驱动盘4号位｜主词条 暴击率"),
    "CRIT main stat should be labelled by partition slot",
)
assert.equal(
    whiteBoxMergedSource(mergedCritRow, "驱动盘｜副词条 暴击率")?.displayValue,
    "4.8%（2 条）",
)
const mergedCritDmgSource = whiteBoxMergedSource(mergedCritRow, "驱动盘｜副词条 暴击伤害")
assert.match(mergedCritDmgSource?.displayValue ?? "", /^19.2%（4 条）$/u)

const mergedBonusRow = whiteBoxMergedRow("bonus.damage")
assert.ok(
    mergedBonusRow.sources.some(source => source.label === "驱动盘5号位｜主词条 物理增伤"),
    "Elemental main stat should be labelled by partition slot",
)
assert.ok(
    mergedBonusRow.sources.some(source => source.label.includes("白盒来源测试套装") && source.displayValue === "20%"),
    "Two-piece set Buff sources should still keep the set name",
)

const whiteBoxFallbackRollResult = calculateInCombatPanel(whiteBoxDriveDiscCatalog, minimalInput({
    driveDiscs: [{
        id: "whitebox-fallback-roll-disc",
        setId: "test.whitebox.drive-disc-source",
        partition: 1,
        rarity: "A",
        mainStat: { stat: "atkFlat", value: 100, mode: "flat" },
        subStats: [
            { stat: "atkPct", value: 6, mode: "pct" },
            { stat: "atkPct", value: 6, mode: "pct" },
        ],
    }],
    damage: {
        agentLevel: 60,
        selectedEventId: "source-direct",
        events: [{
            id: "source-direct",
            kind: "direct",
            damageElement: "physical",
            skillMultiplier: 100,
            critMode: "nonCrit",
        }],
        target: zeroResistanceTarget(),
    },
}))
const fallbackAtkRow = whiteBoxFallbackRollResult.damage.events[0].whiteBoxRows
    .find(row => row.key === "basis.atk")
assert.match(
    whiteBoxMergedSource(fallbackAtkRow, "驱动盘｜副词条 攻击力%")?.displayValue ?? "",
    /^12%（面板 \+.+，2 条）$/u,
    "Non-S Drive Disc rolls should fall back to one roll per substat entry",
)

function whiteBoxRowsForEvent(event) {
    return calculateInCombatPanel(catalog, minimalInput({
        damage: {
            agentLevel: 60,
            selectedEventId: event.id,
            events: [event],
            target: zeroResistanceTarget(),
        },
    })).damage.events[0].whiteBoxRows
}

const overviewDirectRows = exampleResult.damage.events[0].whiteBoxRows
assertWhiteBoxMetadata(overviewDirectRows, "direct")
const overviewDirectByKey = new Map(overviewDirectRows.map(row => [row.key, row]))
for (const key of [
    "basis.atk",
    "skill.multiplier",
    "crit.ordinary",
    "bonus.damage",
    "target.defense",
    "target.resistance",
    "target.stun",
    "result.finalDamage",
]) {
    assert.ok(overviewDirectByKey.has(key), `Direct whitebox should expose ${key}`)
}
assert.ok(
    overviewDirectByKey.get("target.defense").sources.some(source => source.label.includes("敌方配置｜防御力")),
    "Defense row should expose the enemy defense input source",
)
assert.ok(
    overviewDirectByKey.get("target.defense").sources.some(source => source.label.includes("等级系数")),
    "Defense row should expose the level coefficient source",
)
assert.ok(
    overviewDirectByKey.get("target.resistance").sources.some(source => source.label.includes("敌方配置｜当前属性抗性")),
    "Resistance row should expose the enemy resistance input source",
)
assert.ok(
    overviewDirectByKey.get("target.stun").sources.some(source => source.label.includes("敌方配置｜失衡倍率")),
    "Stun row should expose the enemy stun multiplier input source",
)

const overviewSheerRows = sheerBase.damage.events[0].whiteBoxRows
assertWhiteBoxMetadata(overviewSheerRows, "sheer")
const overviewSheerByKey = new Map(overviewSheerRows.map(row => [row.key, row]))
assert.equal(
    overviewSheerByKey.get("basis.sheerForce").sources.length,
    0,
    "Derived sheer force should not expose a residual pseudo-source",
)
assert.ok(
    overviewSheerByKey.get("basis.sheerForceBreakdown").sources.length > 0,
    "Sheer force breakdown should expose hp/atk/sheer force contributors",
)
assert.equal(overviewSheerByKey.get("target.defense").sources.length, 0, "Sheer defense row should stay pinned without sources")

const overviewSharpRows = claretSharpWhiteBox.damage.events[0].whiteBoxRows
assertWhiteBoxMetadata(overviewSharpRows, "sharp")
const overviewSharpByKey = new Map(overviewSharpRows.map(row => [row.key, row]))
for (const key of ["basis.def", "crit.sharp", "bonus.ordinary", "bonus.sharp"]) {
    assert.ok(overviewSharpByKey.has(key), `Sharp whitebox should expose ${key}`)
}

const sharpSourceCatalog = cloneCatalog(catalog)
sharpSourceCatalog.combatBuffs.push({
    id: "test.whitebox.sharp_bonus",
    sourceType: "manual",
    scope: "inCombat",
    effects: [{
        id: "sharp_damage_bonus",
        type: "fixed",
        stat: "sharpDmgBonus",
        value: 20,
        mode: "flat",
    }],
})
const overviewSharpWithBonus = calculateInCombatPanel(sharpSourceCatalog, {
    ...claretSharpWhiteBoxInput,
    combatBuffs: {
        activeBuffIds: [
            ...claretSharpWhiteBoxInput.combatBuffs.activeBuffIds,
            "test.whitebox.sharp_bonus",
        ],
    },
    damage: {
        ...claretSharpWhiteBoxInput.damage,
        selectedEventId: "sharp-with-bonus",
        events: [{
            ...claretSharpWhiteBoxInput.damage.events[0],
            id: "sharp-with-bonus",
        }],
    },
})
const overviewSharpWithBonusByKey = new Map(
    overviewSharpWithBonus.damage.events[0].whiteBoxRows.map(row => [row.key, row]),
)
assert.ok(
    overviewSharpWithBonusByKey.get("bonus.sharp").sources
        .some(source => source.label.includes("test.whitebox.sharp_bonus")),
    "Sharp damage bonus should appear in the sharp damage zone sources",
)
assert.equal(
    overviewSharpWithBonusByKey.get("bonus.ordinary").sources
        .some(source => source.label.includes("test.whitebox.sharp_bonus")),
    false,
    "Sharp damage bonus must not leak into the ordinary damage zone sources",
)

const overviewAnomalyRows = whiteBoxRowsForEvent({ id: "wb-anomaly", kind: "anomaly", anomalyEffect: "assault" })
assertWhiteBoxMetadata(overviewAnomalyRows, "anomaly")
for (const key of ["skill.anomalyMultiplier", "bonus.attributeAnomaly", "target.anomalyProficiency", "target.level"]) {
    assert.ok(overviewAnomalyRows.some(row => row.key === key), `Anomaly whitebox should expose ${key}`)
}
assert.ok(
    overviewAnomalyRows.find(row => row.key === "target.level").sources
        .some(source => source.label.includes("事件配置｜角色等级")),
    "Level row should expose the event agent level source",
)

const overviewDisorderRows = whiteBoxRowsForEvent({ id: "wb-disorder", kind: "disorder", previousAnomalyEffect: "burn", elapsedSeconds: 0 })
assertWhiteBoxMetadata(overviewDisorderRows, "disorder")
for (const key of ["skill.disorderMultiplier", "bonus.disorder"]) {
    assert.ok(overviewDisorderRows.some(row => row.key === key), `Disorder whitebox should expose ${key}`)
}

const overviewTurbulenceRows = whiteBoxRowsForEvent({
    id: "wb-turbulence",
    kind: "anomaly",
    settlementType: "turbulence",
    anomalyEffect: "burn",
    elapsedSeconds: 0,
    count: 1,
    stunned: false,
})
assertWhiteBoxMetadata(overviewTurbulenceRows, "turbulence")
for (const key of ["skill.turbulenceMultiplier", "bonus.turbulenceAttribute", "bonus.turbulence", "bonus.anomalyTotal"]) {
    assert.ok(overviewTurbulenceRows.some(row => row.key === key), `Turbulence whitebox should expose ${key}`)
}

const overviewSegmentedEvent = claretGeneratedSharp.damage.events[0]
assertWhiteBoxMetadata(overviewSegmentedEvent.whiteBoxRows, "segmented")
const parentRowKeys = new Set(overviewSegmentedEvent.whiteBoxRows.map(row => row.key))
for (const component of overviewSegmentedEvent.components) {
    assertWhiteBoxMetadata(component.whiteBoxRows, "segmented component")
    for (const row of component.whiteBoxRows) {
        assert.ok(parentRowKeys.has(row.key), `Component row ${row.label} should share the parent key ${row.key}`)
    }
}
const segmentRow = overviewSegmentedEvent.whiteBoxRows.find(row => row.key === "extra.segments")
assert.ok(Array.isArray(segmentRow?.details) && segmentRow.details.length > 0,
    "Segment detail should move into the expandable detail rows")
assert.deepEqual(segmentRow?.formulaLines, [], "Segment detail formulaLines should not duplicate the detail text")

const overviewCharge3DamageRow = miyabiCharge3.damage.whiteBoxRows.find(row => row.key === "bonus.damage")
assert.ok(
    overviewCharge3DamageRow.sources.some(source => source.label.includes("test.damage.skill_target_modifiers")),
    "Matching skill-targeted modifier should appear in the damage zone sources",
)
const overviewOtherMoveDamageRow = miyabiOtherMove.damage.whiteBoxRows.find(row => row.key === "bonus.damage")
assert.equal(
    overviewOtherMoveDamageRow.sources.some(source => source.label.includes("test.damage.skill_target_modifiers")),
    false,
    "Unmatched skill-targeted modifier must not appear in the damage zone sources",
)
const overviewManualDamageRow = manualSkillMultiplier.damage.whiteBoxRows.find(row => row.key === "bonus.damage")
assert.equal(
    overviewManualDamageRow.sources.some(source => source.label.includes("test.damage.skill_target_modifiers")),
    false,
    "Skill-targeted modifier must not match a manual direct multiplier",
)

const overviewTeammateResult = calculateInCombatPanel(catalog, minimalInput({
    combatBuffs: { activeBuffIds: ["roxy.core_crit_damage"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "teammate-source",
        events: [{ id: "teammate-source", kind: "direct", damageElement: "physical", skillMultiplier: 100, critMode: "expected" }],
        target: zeroResistanceTarget(),
    },
}))
const overviewTeammateCritSource = overviewTeammateResult.damage.events[0].whiteBoxRows
    .find(row => row.key === "crit.ordinary")
    .sources.find(source => source.label.includes("洛克茜"))
assert.ok(overviewTeammateCritSource, "Teammate buff source should expose the teammate name")
assert.equal(overviewTeammateCritSource.categoryLabel, "队友", "Teammate buff source should expose teammate category badge")
assert.equal(overviewTeammateCritSource.displayValue, "40%", "Teammate buff source should expose the resolved value")
assert.equal(overviewTeammateCritSource.condition, "", "Container-level composite description should not pollute single rule condition")

const overviewStackedCatalog = cloneCatalog(catalog)
overviewStackedCatalog.combatBuffs.push({
    id: "test.whitebox.stacked_bonus",
    sourceType: "manual",
    scope: "inCombat",
    effects: [{
        id: "stacked_damage_bonus",
        type: "stacked",
        stat: "dmgBonus",
        valuePerStack: 5,
        mode: "flat",
        maxStacks: 2,
        defaultStacks: 2,
        coverage: { default: 0.5, min: 0, max: 1 },
    }],
})
const overviewStackedResult = calculateInCombatPanel(overviewStackedCatalog, minimalInput({
    combatBuffs: { activeBuffIds: ["test.whitebox.stacked_bonus"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "stacked-source",
        events: [{ id: "stacked-source", kind: "direct", damageElement: "physical", skillMultiplier: 100, critMode: "nonCrit" }],
        target: zeroResistanceTarget(),
    },
}))
const overviewStackedSource = overviewStackedResult.damage.events[0].whiteBoxRows
    .find(row => row.key === "bonus.damage")
    .sources.find(source => source.label.includes("test.whitebox.stacked_bonus"))
assert.ok(overviewStackedSource, "Stacked buff source should be exposed")
assert.equal(overviewStackedSource.stacks, 2, "Stacked buff source should expose its stack count")
assert.equal(overviewStackedSource.coverage, 0.5, "Stacked buff source should expose its coverage")
assert.equal(overviewStackedSource.displayValue, "5%", "Stacked buff source should expose the covered value")

const overviewElementCatalog = cloneCatalog(catalog)
overviewElementCatalog.combatBuffs.push({
    id: "test.whitebox.element_isolation",
    sourceType: "manual",
    scope: "inCombat",
    effects: [{
        id: "fire_only_bonus",
        type: "fixed",
        stat: "fireDmg",
        value: 30,
        mode: "flat",
    }],
})
function overviewElementResult(damageElement) {
    return calculateInCombatPanel(overviewElementCatalog, minimalInput({
        combatBuffs: { activeBuffIds: ["test.whitebox.element_isolation"] },
        damage: {
            agentLevel: 60,
            selectedEventId: `${damageElement}-event`,
            events: [{
                id: `${damageElement}-event`,
                kind: "direct",
                damageElement,
                skillMultiplier: 100,
                critMode: "nonCrit",
            }],
            target: zeroResistanceTarget(),
        },
    }))
}
const overviewPhysicalDamageRow = overviewElementResult("physical").damage.events[0].whiteBoxRows
    .find(row => row.key === "bonus.damage")
assert.equal(
    overviewPhysicalDamageRow.sources.some(source => source.label.includes("test.whitebox.element_isolation")),
    false,
    "Element-specific panel stats must not leak into another element's damage sources",
)
const overviewFireDamageRow = overviewElementResult("fire").damage.events[0].whiteBoxRows
    .find(row => row.key === "bonus.damage")
assert.ok(
    overviewFireDamageRow.sources.some(source => source.label.includes("test.whitebox.element_isolation")),
    "Element-specific panel stats should appear in the matching element's damage sources",
)

const overviewKindCatalog = cloneCatalog(catalog)
overviewKindCatalog.combatBuffs.push({
    id: "test.whitebox.anomaly_only_modifier",
    sourceType: "manual",
    scope: "inCombat",
    effects: [{
        id: "anomaly_only_damage",
        type: "damageModifier",
        kind: "directDamageBonus",
        value: 0.5,
        valueUnit: "decimal",
        appliesTo: { damageKinds: ["anomaly"] },
    }],
})
const overviewAnomalyOnlyDirect = calculateInCombatPanel(overviewKindCatalog, minimalInput({
    combatBuffs: { activeBuffIds: ["test.whitebox.anomaly_only_modifier"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "kind-direct",
        events: [{ id: "kind-direct", kind: "direct", damageElement: "physical", skillMultiplier: 100, critMode: "nonCrit" }],
        target: zeroResistanceTarget(),
    },
}))
assert.equal(
    overviewAnomalyOnlyDirect.damage.events[0].whiteBoxRows
        .find(row => row.key === "bonus.damage")
        .sources.some(source => source.label.includes("test.whitebox.anomaly_only_modifier")),
    false,
    "Settlement-scoped damage modifiers must not leak into direct damage sources",
)

// 3.4 新增乘区溯源：最终伤害乘区（finalDmgBonus）、倍率乘算（skillMultiplierScaleBonus）与无视防御防重（enemyDefIgnore）
const overviewNewMultipliersCatalog = cloneCatalog(catalog)
overviewNewMultipliersCatalog.combatBuffs.push({
    id: "test.whitebox.final_dmg_and_scale",
    name: { zhCN: "终伤与倍率乘算测试 Buff" },
    scope: "inCombat",
    effects: [
        {
            id: "wb_final_dmg",
            type: "fixed",
            stat: "finalDmgBonus",
            value: 15,
            mode: "flat",
        },
        {
            id: "wb_skill_scale",
            type: "fixed",
            stat: "skillMultiplierScaleBonus",
            value: 20,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [{
                    agentSkillId: "ye_shunguang",
                    categoryId: "basic",
                    moveId: "quick_sword",
                    rowId: "hit_1",
                }],
            },
        },
        {
            id: "wb_def_ignore",
            type: "fixed",
            stat: "enemyDefIgnore",
            value: 10,
            mode: "flat",
        },
    ],
})
const overviewNewMultipliersResult = calculateInCombatPanel(overviewNewMultipliersCatalog, minimalInput({
    combatBuffs: { activeBuffIds: ["test.whitebox.final_dmg_and_scale"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "new-mult-direct",
        events: [{
            id: "new-mult-direct",
            kind: "direct",
            damageElement: "physical",
            skillRef: {
                agentSkillId: "ye_shunguang",
                categoryId: "basic",
                moveId: "quick_sword",
                rowId: "hit_1",
                level: 12,
            },
            critMode: "nonCrit",
        }],
        target: zeroResistanceTarget(),
    },
}))
const newMultRows = overviewNewMultipliersResult.damage.events[0].whiteBoxRows
assertWhiteBoxMetadata(newMultRows, "new-multipliers")
const finalDmgRow = newMultRows.find(row => row.key === "extra.finalDmg")
assert.ok(finalDmgRow, "Final damage multiplier row should expose key extra.finalDmg")
assert.equal(finalDmgRow.group, "extra")
assert.ok(
    finalDmgRow.sources.some(source => source.label.includes("终伤与倍率乘算测试 Buff") && source.displayValue === "15%"),
    "Final damage multiplier row should expose finalDmgBonus source",
)
const skillScaleRow = newMultRows.find(row => row.key === "skill.multiplier")
assert.ok(
    skillScaleRow.sources.some(source => source.label.includes("终伤与倍率乘算测试 Buff") && source.displayValue === "20%"),
    "Skill multiplier row should expose skillMultiplierScaleBonus source for matched skill",
)
const defIgnoreSources = newMultRows.find(row => row.key === "target.defense")
    .sources.filter(source => source.label.includes("终伤与倍率乘算测试 Buff"))
assert.equal(defIgnoreSources.length, 1, "Global enemyDefIgnore source should appear once without duplication")
assert.equal(defIgnoreSources[0].displayValue, "10%")
assert.equal(defIgnoreSources[0].stat, "enemyDefIgnore", "Global enemyDefIgnore source should retain enemyDefIgnore stat")
assert.equal(defIgnoreSources[0].statLabel, "无视防御率", "Global enemyDefIgnore source should display 无视防御率 instead of 敌方减防率")
assert.equal(defIgnoreSources[0].statGroup, "defReduction")

// 席德 2 影（全局无视防御）+ 专武「机巧心种」（技能目标无视防御）+ 妮可（减防）应在防御乘区同组汇总且各自保留正确标签
const seedDefenseWhiteBoxInput = (weaponStacks = 2) => ({
    agentId: "seed",
    agentLevel: 60,
    cinemaLevel: 2,
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_1553",
    wEngineLevel: 60,
    wEngineModificationLevel: 1,
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: ["agent:seed.cinema.2", "wEngine:zzz_wiki_1553.self", "nicole.core_def_reduction"],
        runtimeInputs: {
            "wEngine:zzz_wiki_1553.self": {
                effects: {
                    effect_wiki_1553_self_electric_dmg: { stacks: weaponStacks },
                },
            },
        },
    },
    damage: {
        agentLevel: 60,
        selectedEventId: "seed-def-wb",
        events: [{
            id: "seed-def-wb",
            kind: "direct",
            damageElement: "electric",
            skillRef: {
                agentSkillId: "seed",
                categoryId: "basic",
                moveId: "basic_falling_petal_downfall_second",
                rowId: "damage",
                level: 12,
            },
            critMode: "expected",
        }],
        target: zeroResistanceTarget(),
    },
})
const seedDefenseWhiteBoxResult = calculateInCombatPanel(catalog, seedDefenseWhiteBoxInput(2))
const seedDefenseRow = seedDefenseWhiteBoxResult.damage.events[0].whiteBoxRows.find(row => row.key === "target.defense")
const seedDefGroup = seedDefenseRow.sourceGroups.find(group => group.key === "defReduction")
assert.ok(seedDefGroup, "Seed defense row should group def reduction and def ignore under defReduction")
assert.equal(seedDefGroup.totalDisplayValue, "80%")
const seedC2Source = seedDefGroup.items.find(item => item.sourceKey === "agent:seed.cinema.2")
const seedWeaponSource = seedDefGroup.items.find(item => item.sourceKey === "wEngine:zzz_wiki_1553.self")
const nicoleDefSource = seedDefGroup.items.find(item => item.sourceKey === "nicole.core_def_reduction")
assert.equal(seedC2Source?.stat, "enemyDefIgnore")
assert.equal(seedC2Source?.statLabel, "无视防御率")
assert.equal(seedWeaponSource?.stat, "enemyDefIgnore")
assert.equal(seedWeaponSource?.statLabel, "无视防御率")
assert.equal(nicoleDefSource?.stat, "enemyDefReduction")
assert.equal(nicoleDefSource?.statLabel, "敌方减防率")

// 反例：机巧心种仅 1 层时（未满 2 层 activationStacks）不提供 20% 无视防御，汇总应回落至 60% 且不含专武来源
const seedDefenseOneStackResult = calculateInCombatPanel(catalog, seedDefenseWhiteBoxInput(1))
const seedDefGroupOneStack = seedDefenseOneStackResult.damage.events[0].whiteBoxRows
    .find(row => row.key === "target.defense")
    .sourceGroups.find(group => group.key === "defReduction")
assert.equal(seedDefGroupOneStack?.totalDisplayValue, "60%", "Cordis Germina at 1 stack must not activate 20% defense ignore")
assert.equal(
    seedDefGroupOneStack?.items.some(item => item.sourceKey === "wEngine:zzz_wiki_1553.self"),
    false,
    "Cordis Germina at 1 stack must not emit defense ignore source in white-box",
)

// 手动修正（manualStats & manualEffects）的全局 enemyDefIgnore 白盒标签必须为“无视防御率”，不得误标“敌方减防率”
const manualDefIgnoreWhiteBox = calculateInCombatPanel(catalog, minimalInput({
    combatBuffs: {
        manualStats: [{ id: "m-def-ignore", stat: "enemyDefIgnore", value: 15, mode: "flat" }],
        manualEffects: [{
            id: "me-def-ignore",
            effects: [{ id: "rule-def-ignore", type: "fixed", stat: "enemyDefIgnore", value: 10, mode: "flat" }],
        }],
    },
    damage: {
        agentLevel: 60,
        selectedEventId: "manual-def-ignore",
        events: [{
            id: "manual-def-ignore",
            kind: "direct",
            damageElement: "physical",
            skillMultiplier: 100,
            critMode: "nonCrit",
        }],
        target: zeroResistanceTarget(),
    },
}))
const manualDefGroup = manualDefIgnoreWhiteBox.damage.events[0].whiteBoxRows
    .find(row => row.key === "target.defense")
    .sourceGroups.find(group => group.key === "defReduction")
assert.equal(manualDefGroup?.totalDisplayValue, "25%")
const manualStatDefItem = manualDefGroup?.items.find(item => item.sourceKey === "manual:m-def-ignore")
const manualEffectDefItem = manualDefGroup?.items.find(item => item.sourceKey === "manualEffect:me-def-ignore")
assert.equal(manualStatDefItem?.stat, "enemyDefIgnore")
assert.equal(manualStatDefItem?.statLabel, "无视防御率")
assert.ok(manualStatDefItem?.label.includes("无视防御率") && !manualStatDefItem?.label.includes("敌方减防率"), `Unexpected manualStat label: ${manualStatDefItem?.label}`)
assert.equal(manualEffectDefItem?.stat, "enemyDefIgnore")
assert.equal(manualEffectDefItem?.statLabel, "无视防御率")
assert.ok(manualEffectDefItem?.label.includes("无视防御率") && !manualEffectDefItem?.label.includes("敌方减防率"), `Unexpected manualEffect label: ${manualEffectDefItem?.label}`)

// 影画门禁（minimumCinemaLevel）：低于招式解锁影画时，直伤与贯穿伤害事件均计 0 伤并在白盒中显式说明原因
for (const [label, agentId, kind, damageElement, skillRef, lockedCinema, unlockedCinema] of [
    ["Seed C6 laser", "seed", "direct", "electric", { agentSkillId: "seed", categoryId: "cinema", moveId: "cinema_6_heart_theory_laser", rowId: "three_lasers", level: 1 }, 0, 6],
    ["Zhu Yuan C6 buckshot", "zhu_yuan", "direct", "ether", { agentSkillId: "zhu_yuan", categoryId: "cinema", moveId: "cinema_6_ether_afterglow_buckshot", rowId: "four_buckshots", level: 1 }, 5, 6],
    ["Yixuan C2 Thousand Talismans Break", "yixuan", "sheer", "ether", { agentSkillId: "yixuan", categoryId: "special", moveId: "thousand_talismans_break", rowId: "row_1783851000658", level: 12 }, 1, 2],
]) {
    const lockedRes = calculateInCombatPanel(catalog, minimalInput({
        agentId,
        cinemaLevel: lockedCinema,
        coreSkillLevel: "F",
        damage: {
            agentLevel: 60,
            selectedEventId: "gated-move",
            events: [{ id: "gated-move", kind, damageElement, skillRef, critMode: "nonCrit" }],
            target: zeroResistanceTarget(),
        },
    }))
    const lockedEvent = lockedRes.damage.events[0]
    assert.equal(lockedEvent.finalDamage, 0, `${label} must deal 0 damage at C${lockedCinema}`)
    assert.equal(lockedEvent.lockedByCinemaLevel, unlockedCinema, `${label} must expose lockedByCinemaLevel=${unlockedCinema}`)
    const lockRow = lockedEvent.whiteBoxRows.find(row => row.key === "extra.damageScale" && row.label === "伤害比例")
    assert.ok(lockRow, `${label} must emit extra.damageScale whitebox row when locked`)
    assert.equal(lockRow.displayValue, "0%")
    assert.ok(
        String(lockRow.formula ?? "").includes(`该招式需 ${unlockedCinema} 影及以上解锁，当前影画未触发`),
        `${label} whitebox formula should explain cinema lock: ${lockRow.formula}`,
    )

    const unlockedRes = calculateInCombatPanel(catalog, minimalInput({
        agentId,
        cinemaLevel: unlockedCinema,
        coreSkillLevel: "F",
        damage: {
            agentLevel: 60,
            selectedEventId: "gated-move",
            events: [{ id: "gated-move", kind, damageElement, skillRef, critMode: "nonCrit" }],
            target: zeroResistanceTarget(),
        },
    }))
    assert.ok(unlockedRes.damage.events[0].finalDamage > 0, `${label} must deal positive damage at C${unlockedCinema}`)
    assert.equal(unlockedRes.damage.events[0].lockedByCinemaLevel, undefined)
}

const unmatchedSkillScaleResult = calculateInCombatPanel(overviewNewMultipliersCatalog, minimalInput({
    combatBuffs: { activeBuffIds: ["test.whitebox.final_dmg_and_scale"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "unmatched-skill",
        events: [{
            id: "unmatched-skill",
            kind: "direct",
            damageElement: "physical",
            skillMultiplier: 100,
            critMode: "nonCrit",
        }],
        target: zeroResistanceTarget(),
    },
}))
assert.equal(
    unmatchedSkillScaleResult.damage.events[0].whiteBoxRows
        .find(row => row.key === "skill.multiplier")
        .sources.some(source => source.label.includes("终伤与倍率乘算测试 Buff")),
    false,
    "Skill-targeted skillMultiplierScaleBonus must not leak into an unmatched event",
)

// 白盒来源精修回归：多属性分块小计、核心技 A-F 合并、音擎本体名、套装 4 件套多档合并与精确规则条件
const refinedSunbringerResult = calculateInCombatPanel(catalog, {
    agentId: "sunbringer",
    wEngineId: "zzz_wiki_2330",
    wEngineModificationLevel: 1,
    coreSkillLevel: "F",
    cinemaLevel: 0,
    driveDiscs: [1, 2, 3, 4, 5, 6].map(partition => ({
        id: `refined-sb-${partition}`,
        setId: partition <= 4 ? "zzz_wiki_2121" : "zzz_wiki_1807",
        partition,
        mainStat: {
            stat: partition === 4 ? "critRate" : partition === 5 ? "fireDmg" : partition === 6 ? "defPct" : partition === 1 ? "hpFlat" : partition === 2 ? "atkFlat" : "defFlat",
            value: partition === 4 ? 24 : partition === 5 ? 30 : partition === 6 ? 30 : partition === 1 ? 2200 : partition === 2 ? 316 : 184,
            mode: partition <= 3 ? "flat" : "pct",
        },
        subStats: [
            { stat: "critRate", value: 4.8, mode: "pct" },
            { stat: "defPct", value: 9.6, mode: "pct" },
        ],
    })),
    combatBuffs: {
        activeBuffIds: [
            "agent:sunbringer.corePassive",
            "agent:sunbringer.additionalAbility",
            "wEngine:zzz_wiki_2330.self",
            "driveDisc4pc:zzz_wiki_2121.self",
        ],
    },
    damage: {
        agentLevel: 60,
        selectedEventId: "refined-sharp",
        events: [{
            id: "refined-sharp",
            kind: "sharp",
            damageElement: "fire",
            skillMultiplier: 100,
            critMode: "expected",
        }],
        target: zeroResistanceTarget(),
    },
})
const refinedSharpEvent = refinedSunbringerResult.damage.events[0]
const refinedSharpCritRow = refinedSharpEvent.whiteBoxRows.find(row => row.key === "crit.sharp")
assert.deepEqual(
    refinedSharpCritRow.sourceGroups.map(group => group.label),
    ["暴击率", "锐暴伤害"],
    "Sharp CRIT sources should be grouped by stat dimension (CRIT Rate vs Laceration DMG)",
)
const refinedCritRateGroup = refinedSharpCritRow.sourceGroups[0]
const refinedLacerationGroup = refinedSharpCritRow.sourceGroups[1]
assert.equal(refinedCritRateGroup.totalDisplayValue, "180.1%")
assert.equal(refinedLacerationGroup.totalDisplayValue, "175%")
assert.equal(
    refinedCritRateGroup.items.filter(item => item.label.includes("核心技")).length,
    1,
    "Core skill tiers A-F for the same stat should merge into a single row",
)
assert.ok(
    refinedCritRateGroup.items.some(item => item.label === "挽昼｜核心技（A–F）" && item.displayValue === "28.8%" && item.categoryLabel === "角色"),
)
assert.ok(
    refinedCritRateGroup.items.some(item => item.label === "蜃炎梦火（灼息）" && item.displayValue === "20%" && item.categoryLabel === "音擎"),
    "W-Engine passive source should include the W-Engine name and category badge",
)
const refinedRoseCritSources = refinedCritRateGroup.items.filter(item => item.label === "荆棘玫瑰｜4件套")
assert.equal(refinedRoseCritSources.length, 1, "Same-source 4pc CRIT tiers should merge into one row")
assert.equal(refinedRoseCritSources[0].displayValue, "16%（8% + 8%）")
assert.equal(refinedRoseCritSources[0].categoryLabel, "套装")
assert.equal(refinedRoseCritSources[0].condition, "", "Container-level composite condition must not leak onto merged 4pc CRIT row")

const refinedOrdinaryBonusRow = refinedSharpEvent.whiteBoxRows.find(row => row.key === "bonus.ordinary")
const refinedBonusGroup = refinedOrdinaryBonusRow.sourceGroups[0]
assert.equal(refinedBonusGroup.label, "增伤加成")
assert.equal(refinedBonusGroup.totalDisplayValue, "65%")
const refinedRoseDmgSource = refinedBonusGroup.items.find(item => item.label === "荆棘玫瑰｜4件套")
assert.ok(refinedRoseDmgSource, "4pc damage bonus should carry the 4pc label")
assert.equal(refinedRoseDmgSource.condition, "", "4pc damage bonus must not show unrelated CRIT-rate condition copy")
const refinedWEngineDmgSource = refinedBonusGroup.items.find(item => item.label === "蜃炎梦火（灼息）")
assert.ok(refinedWEngineDmgSource && refinedWEngineDmgSource.categoryLabel === "音擎")
assert.equal(refinedWEngineDmgSource.condition, "发动强化特殊技或进入接战状态", "Rule-level condition on W-Engine fire DMG should be preserved")

const refinedDefRow = refinedSharpEvent.whiteBoxRows.find(row => row.key === "basis.def")
assert.equal(refinedDefRow.sourceGroups[0].items[0].label, "挽昼｜基础面板")
assert.equal(refinedDefRow.sourceGroups[0].items[1].label, "蜃炎梦火｜基础面板")
assert.equal(refinedDefRow.sourceGroups[0].items[2].label, "蜃炎梦火｜高级属性")

// 异放稳定 key、异常暴击伤害分块、掌控转换显式溯源与配置项中文 statLabel 回归
const refinedAriaAgent = catalog.agents.find(agent => agent.id === "aria")
const refinedAriaResult = calculateInCombatPanel(catalog, {
    agentId: "aria",
    wEngineId: refinedAriaAgent.recommendedWEngineId ?? catalog.wEngines[0].id,
    coreSkillLevel: "F",
    cinemaLevel: 1,
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: ["agent:aria.corePassive", "agent:aria.additionalAbility", "agent:aria.cinema.1"],
    },
    damage: refinedAriaAgent.defaultCalculationConfig,
})
const refinedAriaRows = refinedAriaResult.damage.events[0].whiteBoxRows
assert.ok(refinedAriaRows.some(row => row.key === "extra.releaseStunAdjust" && row.label === "异放失衡倍率修正"))
assert.ok(refinedAriaRows.some(row => row.key === "extra.releaseFormula.异放倍率" && row.label === "异放公式：异放倍率"))
const refinedAriaCritRow = refinedAriaRows.find(row => row.key === "crit.anomaly")
assert.deepEqual(
    refinedAriaCritRow.sourceGroups.map(group => group.label),
    ["异常暴击率", "异常暴击伤害"],
    "Anomaly CRIT sources must separate Anomaly CRIT Rate and Anomaly CRIT DMG",
)
assert.ok(
    refinedAriaCritRow.sourceGroups[0].items.some(item => item.displayValue.includes("（掌控转换）")),
    "Mastery-converted anomaly CRIT rate should be distinguished from flat anomaly CRIT rate",
)
const refinedAriaDefenseInputs = refinedAriaRows.find(row => row.key === "target.defense").sourceGroups[0].items
assert.deepEqual(
    refinedAriaDefenseInputs.map(item => item.statLabel),
    ["敌方防御力", "等级系数"],
    "Defense input sources should expose Chinese statLabel values",
)

const refinedAliceAgent = catalog.agents.find(agent => agent.id === "alice_thymefield")
const refinedAliceResult = calculateInCombatPanel(catalog, {
    agentId: "alice_thymefield",
    wEngineId: refinedAliceAgent.recommendedWEngineId ?? catalog.wEngines[0].id,
    coreSkillLevel: "F",
    cinemaLevel: 0,
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: ["agent:alice_thymefield.corePassive", "agent:alice_thymefield.additionalAbility"],
    },
    damage: refinedAliceAgent.defaultCalculationConfig,
})
const refinedAliceApSources = refinedAliceResult.damage.events[0].whiteBoxRows
    .find(row => row.key === "target.anomalyProficiency")
    .sourceGroups[0].items
assert.equal(
    refinedAliceApSources.some(item => item.category === "panel"),
    false,
    "Alice mastery-to-proficiency conversion should not fall back into the residual panel source",
)
assert.ok(
    refinedAliceApSources.some(item => item.label.includes("爱丽丝") && item.displayValue.includes("（掌控转换）")),
    "Alice mastery-to-proficiency conversion should attribute explicitly to her passive",
)

// ---- 独立审查发现的 H1–H4 与优化项回归 ----
// H1-1: 外部冻结快照异放使用快照面板与冻结标签，不混入触发者面板
const janeSnapshotRes = calculateInCombatPanel(catalog, minimalInput({
    agentId: "jane_doe",
    wEngineId: catalog.agents.find(a => a.id === "jane_doe").recommendedWEngineId ?? catalog.wEngines[0].id,
    coreSkillLevel: "F",
    cinemaLevel: 0,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: ["agent:jane_doe.corePassive", "agent:jane_doe.additionalAbility"] },
}))
const externalReleaseResult = calculateInCombatPanel(catalog, {
    agentId: "aria",
    wEngineId: refinedAriaAgent.recommendedWEngineId ?? catalog.wEngines[0].id,
    coreSkillLevel: "F",
    cinemaLevel: 1,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: ["agent:aria.corePassive", "agent:aria.additionalAbility", "agent:aria.cinema.1"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "ext-release",
        events: [{
            ...refinedAriaAgent.defaultCalculationConfig.events[0],
            id: "ext-release",
            anomalySource: {
                actorRef: { agentId: "jane_doe" },
                snapshot: {
                    agentId: "jane_doe",
                    agentLevel: 60,
                    panel: janeSnapshotRes.inCombat.panel,
                    outOfCombatPanel: janeSnapshotRes.outOfCombat.panel,
                    buffTotals: janeSnapshotRes.inCombat.buffTotals,
                },
            },
        }],
        target: zeroResistanceTarget(),
    },
})
const extReleaseRows = externalReleaseResult.damage.events[0].whiteBoxRows
const extAtkRow = extReleaseRows.find(row => row.key === "basis.atk")
approx(extAtkRow.sourceGroups[0].totalValue, janeSnapshotRes.inCombat.panel.atk,
    "External frozen release ATK sources must sum to frozen snapshot ATK, not trigger agent ATK")
assert.ok(extAtkRow.sourceGroups[0].items.every(item => item.categoryLabel === "冻结快照"))
assert.equal(extAtkRow.sourceGroups[0].items.some(item => item.label.includes("爱芮")), false)
const extApRow = extReleaseRows.find(row => row.key === "target.anomalyProficiency")
approx(extApRow.sourceGroups[0].totalValue, janeSnapshotRes.inCombat.panel.anomalyProficiency,
    "External frozen release AP sources must match frozen snapshot AP")

// H1-2: 自身异放必须包含原异常 attribute 属性异常增伤来源（薇薇安自身异放）
const vivianAgent = catalog.agents.find(a => a.id === "vivian")
const vivianSelfRelease = calculateInCombatPanel(catalog, {
    agentId: "vivian",
    wEngineId: vivianAgent.recommendedWEngineId ?? catalog.wEngines[0].id,
    coreSkillLevel: "F",
    cinemaLevel: 1,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: ["agent:vivian.additionalAbility", "agent:vivian.cinema.1"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "vivian-self-release",
        events: [{
            id: "vivian-self-release",
            kind: "anomaly",
            settlementType: "release",
            anomalyEffect: "corruption",
            count: 1,
            stunned: true,
            triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
            anomalySource: { actorRef: { agentId: "vivian" } },
        }],
        target: zeroResistanceTarget(),
    },
})
const vivianBonusRow = vivianSelfRelease.damage.events[0].whiteBoxRows.find(row => row.key === "bonus.attributeAnomaly")
assert.ok(vivianBonusRow && vivianBonusRow.sources.length > 0,
    "Self release attributeAnomaly bonus must include original attribute-scoped modifiers")
approx(
    vivianBonusRow.sourceGroups[0].totalValue,
    vivianSelfRelease.damage.events[0].multipliers.attributeAnomalyDamage - 1,
    "Self release attributeAnomaly source total must match multiplier bonus",
)

// H1-3: 异放不串入非 release 的通用异常暴击 Buff
const nonReleaseCritCatalog = cloneCatalog(catalog)
nonReleaseCritCatalog.combatBuffs.push({
    id: "test.wb.generic_anomaly_crit",
    name: { zhCN: "通用属性异常暴击" },
    scope: "inCombat",
    effects: [
        { id: "gen_ac_rate", type: "damageModifier", kind: "anomalyCritRate", value: 0.4, valueUnit: "decimal", appliesTo: { settlementTypes: ["attribute"] } },
        { id: "gen_ac_dmg", type: "damageModifier", kind: "anomalyCritDmg", value: 0.5, valueUnit: "decimal", appliesTo: { settlementTypes: ["attribute"] } },
    ],
})
const ariaWithNonReleaseCrit = calculateInCombatPanel(nonReleaseCritCatalog, {
    agentId: "aria",
    wEngineId: refinedAriaAgent.recommendedWEngineId ?? catalog.wEngines[0].id,
    coreSkillLevel: "F",
    cinemaLevel: 1,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: ["agent:aria.corePassive", "agent:aria.additionalAbility", "agent:aria.cinema.1", "test.wb.generic_anomaly_crit"] },
    damage: refinedAriaAgent.defaultCalculationConfig,
})
const ariaCritSources = ariaWithNonReleaseCrit.damage.events[0].whiteBoxRows.find(row => row.key === "crit.anomaly").sources
assert.equal(ariaCritSources.some(item => item.label.includes("通用属性异常暴击")), false,
    "Release anomaly CRIT sources must not include non-release anomaly CRIT buffs")

// H2-1 & H2-2: 未失衡+扳机基数应为 1；叶瞬光帷幕上限不与易伤加成求和
const unstunnedTrigger = calculateInCombatPanel(catalog, minimalInput({
    combatBuffs: { activeBuffIds: ["trigger.core_gap_stun_multiplier"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "unstunned-trigger",
        events: [{ id: "unstunned-trigger", kind: "direct", damageElement: "physical", skillMultiplier: 100, critMode: "nonCrit", stunned: false }],
        target: zeroResistanceTarget({ stunned: false, stunMultiplierPercent: 150 }),
    },
}))
const unstunnedStunRow = unstunnedTrigger.damage.events[0].whiteBoxRows.find(row => row.key === "target.stun")
assert.equal(unstunnedStunRow.sourceGroups.find(g => g.key === "stunBase")?.items[0]?.value, 1,
    "Unstunned event with stunDmgMultiplierBonusAlways should display base stun multiplier 1, not 1.5")

const ysgVeilMove = catalog.agentSkills.find(s => s.id === "ye_shunguang")
    .categories.find(c => c.id === "basic")
    .moves.find(m => m.id === "clarity_parting_water")
const ysgWithTrigger = calculateInCombatPanel(catalog, {
    agentId: "ye_shunguang",
    wEngineId: catalog.agents.find(a => a.id === "ye_shunguang").recommendedWEngineId ?? catalog.wEngines[0].id,
    coreSkillLevel: "F",
    cinemaLevel: 0,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: ["agent:ye_shunguang.corePassive", "trigger.core_gap_stun_multiplier"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "ysg-veil",
        events: [{
            id: "ysg-veil",
            kind: "direct",
            damageElement: "physical",
            skillRef: { agentSkillId: "ye_shunguang", categoryId: "basic", moveId: ysgVeilMove.id, rowId: ysgVeilMove.rows[0].id, level: 12 },
            critMode: "nonCrit",
            stunned: false,
        }],
        target: zeroResistanceTarget({ stunned: false, stunMultiplierPercent: 150 }),
    },
})
const ysgStunGroups = ysgWithTrigger.damage.events[0].whiteBoxRows.find(row => row.key === "target.stun").sourceGroups
const ysgStunBonusGroup = ysgStunGroups.find(g => g.key === "stunBonus")
const ysgStunCapGroup = ysgStunGroups.find(g => g.key === "stunCap")
assert.ok(ysgStunCapGroup, "Stun cap rule should be separated from additive stun bonus group")
approx(ysgStunBonusGroup.totalValue, 0.35, "Additive stun bonus group must not sum the cap value (110%)")

// H3 & 溢出提示: 锐暴乘区包含技能定向暴击率，且总暴击率超过上限时提示有效上限
const sharpTargetedCritCatalog = cloneCatalog(catalog)
sharpTargetedCritCatalog.combatBuffs.push({
    id: "test.wb.sharp_skill_crit",
    name: { zhCN: "锐化定向暴击测试" },
    scope: "inCombat",
    effects: [{
        id: "sharp_skill_crit_rate",
        type: "fixed",
        stat: "critRate",
        value: 100,
        mode: "flat",
        target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "basic" }] },
    }],
})
const sunbringerBasicMove = catalog.agentSkills.find(s => s.id === "sunbringer").categories.find(c => c.id === "basic").moves[0]
const sbTargetedCrit = calculateInCombatPanel(sharpTargetedCritCatalog, {
    agentId: "sunbringer",
    wEngineId: "zzz_wiki_2330",
    coreSkillLevel: "F",
    cinemaLevel: 0,
    driveDiscs: [],
    combatBuffs: { activeBuffIds: ["agent:sunbringer.corePassive", "wEngine:zzz_wiki_2330.self", "test.wb.sharp_skill_crit"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "sb-basic-crit",
        events: [{
            id: "sb-basic-crit",
            kind: "sharp",
            damageElement: "fire",
            skillRef: { agentSkillId: "sunbringer", categoryId: "basic", moveId: sunbringerBasicMove.id, rowId: sunbringerBasicMove.rows[0].id, level: 12 },
            critMode: "expected",
        }],
        target: zeroResistanceTarget(),
    },
})
const sbCritRateGroup = sbTargetedCrit.damage.events[0].whiteBoxRows.find(row => row.key === "crit.sharp").sourceGroups.find(g => g.key === "critRate")
assert.ok(sbCritRateGroup.items.some(item => item.label.includes("锐化定向暴击测试") && item.displayValue === "100%"),
    "Sharp CRIT row must include skill-targeted critRate modifiers")
assert.equal(sbCritRateGroup.note, "有效上限 200%",
    "CRIT Rate overflow note should account for skill-targeted critRate exceeding 200%")

// H4: 分段锐化增伤应标“分段”且父行不挂误导性来源
const claretSegCatalog = cloneCatalog(catalog)
claretSegCatalog.combatBuffs.push({
    id: "test.wb.claret_hit1_dmg",
    name: { zhCN: "首段专属增伤" },
    scope: "inCombat",
    effects: [{
        id: "claret_hit1_dmg",
        type: "fixed",
        stat: "dmgBonus",
        value: 50,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [{ kind: "specific", agentSkillId: "claret", categoryId: "basic", moveId: "basic_blood_forge", rowId: "hit_1" }],
        },
    }],
})
const claretSegResult = calculateInCombatPanel(claretSegCatalog, {
    ...claretSharpWhiteBoxInput,
    combatBuffs: { activeBuffIds: [...claretSharpWhiteBoxInput.combatBuffs.activeBuffIds, "test.wb.claret_hit1_dmg"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "claret-seg-bonus",
        events: [{
            id: "claret-seg-bonus",
            kind: "sharp",
            damageElement: "electric",
            skillRef: { agentSkillId: "claret", categoryId: "basic", moveId: "basic_blood_forge", rowId: GENERATED_HIT_TOTAL_ROW_ID, level: 12 },
            critMode: "expected",
        }],
        target: zeroResistanceTarget(),
    },
})
const claretSegOrdBonus = claretSegResult.damage.events[0].whiteBoxRows.find(row => row.key === "bonus.ordinary")
assert.equal(claretSegOrdBonus.displayValue, "分段", "Segmented sharp ordinary damage zone must mark as 分段 when hits differ")
assert.deepEqual(claretSegOrdBonus.sources, [], "Segmented parent row should not attach single-segment sources as whole-event sources")

// 非连续核心技 A/C/E 标注 & 双无 ID 同属性规则防吞
const yixuanCoreRes = calculateInCombatPanel(catalog, minimalInput({
    agentId: "yixuan",
    coreSkillLevel: "F",
    damage: {
        agentLevel: 60,
        selectedEventId: "yx-core",
        events: [{ id: "yx-core", kind: "sheer", damageElement: "ether", skillMultiplier: 100, critMode: "expected" }],
        target: zeroResistanceTarget(),
    },
}))
const yxCritItems = yixuanCoreRes.damage.events[0].whiteBoxRows.find(row => row.key === "crit.ordinary").sourceGroups.find(g => g.key === "critRate").items
assert.ok(yxCritItems.some(item => item.label === "仪玄｜核心技（A/C/E）"),
    "Non-contiguous core skill tiers A/C/E should render as A/C/E rather than A–E")

const dupRuleCatalog = cloneCatalog(catalog)
dupRuleCatalog.combatBuffs.push({
    id: "test.wb.dup_unnamed_rules",
    name: { zhCN: "双无ID同属性Buff" },
    scope: "inCombat",
    effects: [
        { type: "fixed", stat: "dmgBonus", value: 15, mode: "flat" },
        { type: "fixed", stat: "dmgBonus", value: 25, mode: "flat" },
    ],
})
const dupRuleRes = calculateInCombatPanel(dupRuleCatalog, minimalInput({
    combatBuffs: { activeBuffIds: ["test.wb.dup_unnamed_rules"] },
    damage: {
        agentLevel: 60,
        selectedEventId: "dup-rules",
        events: [{ id: "dup-rules", kind: "direct", damageElement: "physical", skillMultiplier: 100, critMode: "nonCrit" }],
        target: zeroResistanceTarget(),
    },
}))
const dupDmgGroup = dupRuleRes.damage.events[0].whiteBoxRows.find(row => row.key === "bonus.damage").sourceGroups[0]
approx(dupDmgGroup.totalValue, 0.4, "Two unnamed same-stat rules in one buff should both be counted without falling into residual")
assert.equal(dupDmgGroup.items.some(item => item.category === "panel"), false)

// Generated hit-total candidate rules with interleaved derived/variant rows (never drop hit_1, never merge variants or missing main hits)
{
    const mkRow = (id, v) => ({ id, label: { zhCN: id }, kind: "damageMultiplier", values: [v] })
    const cat = { id: "basic", levelRange: { min: 1, max: 1, default: 1 } }
    const withInterleavedDerived = damageSkillRowsWithGeneratedTotals(cat, {
        id: "m1",
        rows: [mkRow("hit_1", 100), mkRow("hit_1_derived", 110), mkRow("hit_2", 200), mkRow("hit_3", 300)],
    }).find(row => row.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.deepEqual(withInterleavedDerived?.generatedFromRowIds, ["hit_1", "hit_2", "hit_3"])
    approx(withInterleavedDerived?.values[0], 600, "Interleaved hit_1_derived skipped without dropping hit_1")

    const withPreDerived = damageSkillRowsWithGeneratedTotals(cat, {
        id: "m2",
        rows: [mkRow("hit_1", 100), mkRow("hit_2_derived", 150), mkRow("hit_2", 200), mkRow("hit_3", 300)],
    }).find(row => row.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.deepEqual(withPreDerived?.generatedFromRowIds, ["hit_1", "hit_2", "hit_3"])
    approx(withPreDerived?.values[0], 600, "Pre-positioned hit_2_derived skipped without merging")

    const withMissingMainHit = damageSkillRowsWithGeneratedTotals(cat, {
        id: "m3",
        rows: [mkRow("hit_1", 100), mkRow("hit_2_derived", 150), mkRow("hit_3", 300)],
    }).find(row => row.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.equal(withMissingMainHit, undefined, "Missing main hit_2 must not merge hit_1 and hit_3")

    const withAltSequence = damageSkillRowsWithGeneratedTotals(cat, {
        id: "m4",
        rows: [mkRow("hit_1", 100), mkRow("hit_2", 200), mkRow("hit_1_alt", 120), mkRow("hit_2_alt", 220)],
    }).find(row => row.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.deepEqual(withAltSequence?.generatedFromRowIds, ["hit_1", "hit_2"])

    // Single-segment finalDmgBonus on generated sheer total must mark parent row as 分段 rather than leaking 1.2x
    const segFinalDmgCatalog = cloneCatalog(catalog)
    segFinalDmgCatalog.combatBuffs.push({
        id: "test.wb.yidhari_hit3_final_dmg",
        name: { zhCN: "三段最终伤害测试" },
        scope: "inCombat",
        effects: [{
            id: "yidhari-hit3-final-dmg",
            type: "fixed",
            stat: "finalDmgBonus",
            value: 20,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [{
                    kind: "specific",
                    agentSkillId: "yidhari",
                    categoryId: "basic",
                    skillType: "basic",
                    moveId: "basic_shattered_grief",
                    rowId: "hit_3",
                }],
            },
        }],
    })
    const segFinalRes = calculateInCombatPanel(segFinalDmgCatalog, minimalInput({
        agentId: "yidhari",
        wEngineId: "zzz_wiki_1664",
        coreSkillLevel: "F",
        combatBuffs: { activeBuffIds: ["test.wb.yidhari_hit3_final_dmg"] },
        damage: {
            agentLevel: 60,
            includeWhiteBox: true,
            selectedEventId: "y-seg-final",
            events: [{
                id: "y-seg-final",
                kind: "sheer",
                count: 1,
                stunned: true,
                critMode: "nonCrit",
                skillRef: {
                    agentSkillId: "yidhari",
                    categoryId: "basic",
                    moveId: "basic_shattered_grief",
                    rowId: GENERATED_HIT_TOTAL_ROW_ID,
                    level: 12,
                },
            }],
            target: zeroResistanceTarget(),
        },
    }))
    const segFinalRow = segFinalRes.damage.events[0].whiteBoxRows.find(row => row.key === "extra.finalDmg")
    assert.equal(segFinalRow?.displayValue, "分段", "Single-segment finalDmgBonus must render parent row as 分段")
    assert.equal(segFinalRow?.value, null)
}

// stunDmgMultiplierBonusFloorAlways: unstunned additive, stunned floor, cap-after-floor, max merge, coverage, F=0 unchanged.
{
    const floorCatalog = cloneCatalog(catalog)
    floorCatalog.combatBuffs.push(
        {
            id: "test.damage.stun_floor_35",
            sourceType: "manual",
            scope: "inCombat",
            effects: [{
                id: "stun_floor_35",
                type: "fixed",
                target: { kind: "anomaly", settlementType: "disorder" },
                stat: "stunDmgMultiplierBonusFloorAlways",
                value: 35,
                mode: "flat",
            }],
        },
        {
            id: "test.damage.stun_floor_20",
            sourceType: "manual",
            scope: "inCombat",
            effects: [{
                id: "stun_floor_20",
                type: "fixed",
                target: { kind: "anomaly", settlementType: "disorder" },
                stat: "stunDmgMultiplierBonusFloorAlways",
                value: 20,
                mode: "flat",
            }],
        },
        {
            id: "test.damage.stun_floor_35_half_cov",
            sourceType: "manual",
            scope: "inCombat",
            effects: [{
                id: "stun_floor_35_half_cov",
                type: "fixed",
                target: { kind: "anomaly", settlementType: "disorder" },
                stat: "stunDmgMultiplierBonusFloorAlways",
                value: 35,
                mode: "flat",
                coverage: { default: 0.5, min: 0, max: 1, step: 0.1 },
            }],
        },
        {
            id: "test.damage.stun_floor_bonus_10",
            sourceType: "manual",
            scope: "inCombat",
            effects: [{ id: "b10", type: "fixed", stat: "stunDmgMultiplierBonus", value: 10, mode: "flat" }],
        },
        {
            id: "test.damage.stun_floor_bonus_20",
            sourceType: "manual",
            scope: "inCombat",
            effects: [{ id: "b20", type: "fixed", stat: "stunDmgMultiplierBonus", value: 20, mode: "flat" }],
        },
        {
            id: "test.damage.stun_floor_always_20",
            sourceType: "manual",
            scope: "inCombat",
            effects: [{ id: "a20", type: "fixed", stat: "stunDmgMultiplierBonusAlways", value: 20, mode: "flat" }],
        },
        {
            id: "test.damage.stun_floor_always_35",
            sourceType: "manual",
            scope: "inCombat",
            effects: [{ id: "a35", type: "fixed", stat: "stunDmgMultiplierBonusAlways", value: 35, mode: "flat" }],
        },
        {
            id: "test.damage.stun_floor_cap_20",
            sourceType: "manual",
            scope: "inCombat",
            effects: [{ id: "k20", type: "fixed", stat: "stunDmgMultiplierBonusCapAlways", value: 20, mode: "flat" }],
        },
    )

    function runDisorderFloor({ activeBuffIds = [], stunned = false, stunMultiplierPercent = 150, event = null } = {}) {
        const selectedEvent = event ?? {
            id: "floor-disorder",
            kind: "anomaly",
            settlementType: "disorder",
            anomalyEffect: "burn",
            elapsedSeconds: 0,
            count: 1,
            stunned,
            critMode: "expected",
        }
        return calculateInCombatPanel(floorCatalog, minimalInput({
            combatBuffs: { activeBuffIds },
            damage: {
                agentLevel: 60,
                includeWhiteBox: true,
                selectedEventId: selectedEvent.id,
                events: [selectedEvent],
                target: zeroResistanceTarget({ stunMultiplierPercent }),
            },
        }))
    }

    const cases = [
        { name: "unstunned F=0.35 A=0", activeBuffIds: ["test.damage.stun_floor_35"], stunned: false, stunMultiplierPercent: 150, expected: 1.35 },
        { name: "unstunned F=0.35 A=0.35", activeBuffIds: ["test.damage.stun_floor_35", "test.damage.stun_floor_always_35"], stunned: false, stunMultiplierPercent: 150, expected: 1.7 },
        { name: "stunned C=1.5 F=0.35", activeBuffIds: ["test.damage.stun_floor_35"], stunned: true, stunMultiplierPercent: 150, expected: 1.5 },
        { name: "stunned C=1.2 F=0.35", activeBuffIds: ["test.damage.stun_floor_35"], stunned: true, stunMultiplierPercent: 120, expected: 1.35 },
        { name: "stunned C=1.2 B=0.1 F=0.35", activeBuffIds: ["test.damage.stun_floor_35", "test.damage.stun_floor_bonus_10"], stunned: true, stunMultiplierPercent: 120, expected: 1.35 },
        { name: "stunned C=1.2 B=0.2 F=0.35", activeBuffIds: ["test.damage.stun_floor_35", "test.damage.stun_floor_bonus_20"], stunned: true, stunMultiplierPercent: 120, expected: 1.4 },
        { name: "stunned C=1.0 A=0.2 F=0.35", activeBuffIds: ["test.damage.stun_floor_35", "test.damage.stun_floor_always_20"], stunned: true, stunMultiplierPercent: 100, expected: 1.35 },
        { name: "cap K=0.2 overrides floor F=0.35", activeBuffIds: ["test.damage.stun_floor_35", "test.damage.stun_floor_cap_20"], stunned: true, stunMultiplierPercent: 100, expected: 1.2 },
        { name: "two floor sources take max", activeBuffIds: ["test.damage.stun_floor_35", "test.damage.stun_floor_20"], stunned: false, stunMultiplierPercent: 150, expected: 1.35 },
        { name: "half coverage unstunned", activeBuffIds: ["test.damage.stun_floor_35_half_cov"], stunned: false, stunMultiplierPercent: 150, expected: 1.175 },
        { name: "F=0 stunned C=0.8 unchanged", activeBuffIds: [], stunned: true, stunMultiplierPercent: 80, expected: 0.8 },
    ]
    for (const tc of cases) {
        const res = runDisorderFloor(tc)
        approx(res.damage.multipliers.stun, tc.expected, tc.name)
    }

    const unstunnedRes = runDisorderFloor({ activeBuffIds: ["test.damage.stun_floor_35"], stunned: false, stunMultiplierPercent: 150 })
    approx(unstunnedRes.damage.targetBreakdown.stunDmgMultiplierBonusFloorAlways, 0.35, "targetBreakdown stores floor value")
    assert.match(
        unstunnedRes.damage.whiteBoxRows.find(row => row.label === "失衡乘区")?.formula ?? "",
        /\+ 紊乱特殊失衡易伤加成 35%/,
        "Unstunned formula should describe additive disorder stun bonus",
    )
    const stunRow = unstunnedRes.damage.events[0].whiteBoxRows.find(row => row.key === "target.stun")
    const floorGroup = stunRow?.sourceGroups?.find(group => group.key === "stunFloor")
    assert.ok(floorGroup, "Whitebox stun row should group floor bonus under stunFloor")
    assert.equal(floorGroup.label, "紊乱特殊失衡易伤（未失衡加算/失衡保底）（取最高）")
    assert.equal(floorGroup.totalValue, null, "stunFloor group should not show a summed total")
    assert.equal(floorGroup.totalDisplayValue, "")
    approx(floorGroup.items[0]?.value, 0.35, "stunFloor group item value")

    const dualFloorRes = runDisorderFloor({
        activeBuffIds: ["test.damage.stun_floor_35", "test.damage.stun_floor_20"],
        stunned: false,
        stunMultiplierPercent: 150,
    })
    const dualStunRow = dualFloorRes.damage.events[0].whiteBoxRows.find(row => row.key === "target.stun")
    const dualFloorGroup = dualStunRow?.sourceGroups?.find(group => group.key === "stunFloor")
    assert.ok(dualFloorGroup, "Dual floor sources should still group under stunFloor")
    assert.equal(dualFloorGroup.label, "紊乱特殊失衡易伤（未失衡加算/失衡保底）（取最高）")
    assert.equal(dualFloorGroup.items.length, 1, "stunFloor group should only display the effective highest source")
    approx(dualFloorGroup.items[0]?.value, 0.35, "Dual floor sources should keep 35% in whitebox")

    const stunnedRes = runDisorderFloor({ activeBuffIds: ["test.damage.stun_floor_35"], stunned: true, stunMultiplierPercent: 120 })
    assert.match(
        stunnedRes.damage.whiteBoxRows.find(row => row.label === "失衡乘区")?.formula ?? "",
        /紊乱特殊失衡易伤保底 135%（取较大值）/,
        "Stunned formula should describe disorder stun floor",
    )

    const cappedRes = runDisorderFloor({ activeBuffIds: ["test.damage.stun_floor_35", "test.damage.stun_floor_cap_20"], stunned: true, stunMultiplierPercent: 100 })
    assert.match(
        cappedRes.damage.whiteBoxRows.find(row => row.label === "失衡乘区")?.formula ?? "",
        /先按紊乱特殊失衡易伤保底 135%（取较大值），再受帷幕易伤加成上限 20% 封顶/,
        "Capped formula should state floor before cap",
    )

    const excludedDirect = runDisorderFloor({
        activeBuffIds: ["test.damage.stun_floor_35"],
        event: { ...directStunEvent, stunned: false },
    })
    approx(excludedDirect.damage.multipliers.stun, 1, "Disorder floor must not affect direct damage")
    const excludedAttribute = runDisorderFloor({
        activeBuffIds: ["test.damage.stun_floor_35"],
        event: {
            id: "floor-burn-attr",
            kind: "anomaly",
            settlementType: "attribute",
            anomalyEffect: "burn",
            count: 1,
            stunned: false,
            critMode: "expected",
        },
    })
    approx(excludedAttribute.damage.multipliers.stun, 1, "Disorder floor must not affect attribute anomaly damage")
}

{
    for (const x of [null, undefined, "", NaN, Infinity]) {
        assert.equal(ceilPanelStatInteger(x), 0)
        assert.equal(ceilDamageDisplayInteger(x), null)
    }
    for (const [input, up, down] of [[10 - 1e-8, 10, 9], [10 - 1e-10, 10, 10], [10 + 1e-10, 10, 10], [10 + 1e-8, 11, 10]]) {
        assert.equal(ceilPanelStatInteger(input), up)
        assert.equal(floorPanelStatInteger(input), down)
    }
    const force = sheerForceBreakdown({ outHp: 1009.1, outAtk: 103.9, inHp: 1011.5, inAtk: 105.5 })
    assert.deepEqual([force.outHp, force.outAtk, force.outSheerForce, force.total], [1010, 103, 131, 131.9])
    const event = { kind: "direct", count: 1, input: { critMode: "crit" }, singleDamage: 1.2 + 2.3 }
    assert.equal(attachDeterministicDamageDisplay(event).displayDamage, 4)
    assert.equal(attachDeterministicDamageDisplay({ ...event, count: 2 }).displayDamage, undefined)
    assert.equal(attachDeterministicDamageDisplay({ ...event, input: { critMode: "expected" } }).displayDamage, undefined)
}

const groupedHit = sigridGeneratedTotal.damage.events[0]
const rawHitSum = groupedHit.components.reduce((sum, hit) => sum + hit.singleDamage, 0)
assert.equal(groupedHit.displayDamage, Math.ceil(rawHitSum - 1e-9))
assert.equal(groupedHit.displayDamage, 4921)
assert.ok(groupedHit.components.every(hit => hit.displayDamage === undefined))
assert.equal(sigridGeneratedCountTwo.damage.events[0].displayDamage, undefined)
console.log("damage whitebox tests passed")
