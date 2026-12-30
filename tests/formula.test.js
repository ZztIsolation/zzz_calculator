import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import {
    applyFormulaSourceBounds,
    compileInitialEnergyFormula,
    compileInitialMasteryAnomalyCritFormula,
    compileMonotonicInCombatFormula,
    compileMonotonicOutOfCombatFormula,
    parseFormulaSourceBound,
    parseFormulaSourceBounds,
} from "../core/effectFormula.js"
import { optimizeDriveDiscs } from "../core/driveDiscOptimizer-core.js"
import { resolveMechanismCapTarget } from "../core/optimizer-objectives.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import {
    defaultRuntimeForBuff,
    normalizeRuntimeForBuff,
    runtimeSourceConfigForRule,
    storedEffectRuleText,
} from "../core/shared-combat.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const input = catalog.examples.yeShunguang.input

const expectedTeammateProfiles = {
    banyue: ["fire", "rupture"],
    burnice_white: ["fire", "anomaly"],
    caesar_king: ["physical", "defense"],
    claret: ["electric", "armorer"],
    fioni: ["fire", "anomaly"],
    grace_howard: ["electric", "anomaly"],
    jane_doe: ["physical", "anomaly"],
    juhufu: ["fire", "stun"],
    kafka: ["electric", "anomaly"],
    koleda: ["fire", "stun"],
    lighter: ["fire", "stun"],
    liuyin: ["physical", "stun"],
    lucia_elowen: ["ether", "support"],
    lucy: ["fire", "support"],
    lycaon: ["ice", "stun"],
    nangongyu: ["ether", "stun"],
    nicole: ["ether", "support"],
    norma_hollowell: ["fire", "stun"],
    orphie_magusa: ["fire", "attack"],
    pan_yinhu: ["physical", "defense"],
    promeia: ["ice", "anomaly"],
    qianxia: ["physical", "support"],
    qingyi: ["electric", "stun"],
    remielle_dan: ["lumiflux", "anomaly"],
    rina: ["electric", "support"],
    robin: ["ether", "defense"],
    roxy: ["wind", "stun"],
    seed: ["electric", "attack"],
    soldier_0_anby: ["electric", "attack"],
    soukaku: ["ice", "support"],
    sunbringer: ["liaoyuan", "armorer"],
    trigger: ["electric", "stun"],
    tsukishiro_yanagi: ["electric", "anomaly"],
    velina: ["wind", "anomaly"],
    vivian: ["ether", "anomaly"],
    xixifu: ["electric", "attack"],
    yaojiayin: ["ether", "support"],
    yidhari: ["ice", "rupture"],
    youye: ["physical", "support"],
    zhao: ["ice", "defense"],
}
const actualTeammateProfiles = Object.fromEntries(
    catalog.teammateCombatBuffGroups
        .map(group => [group.id, [group.attribute, group.specialty]])
        .sort(([left], [right]) => left.localeCompare(right)),
)
assert.deepEqual(actualTeammateProfiles, expectedTeammateProfiles, "Official Wiki teammate attributes and specialties should stay complete")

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

function approx(actual, expected, message) {
    assert.ok(
        Math.abs(actual - expected) < 1e-6,
        `${message}: expected ${expected}, got ${actual}`,
    )
}

const formulaCatalog = cloneCatalog(catalog)
formulaCatalog.combatBuffs.push({
    id: "test.formula.dmg_bonus",
    sourceType: "teammate",
    scope: "inCombat",
    effects: [
        {
            id: "hp_to_dmg",
            type: "formula",
            stat: "dmgBonus",
            mode: "flat",
            source: {
                variable: "x",
                label: {
                    zhCN: "照的初始最大生命值",
                },
                defaultValue: 27000,
                min: 15000,
                max: 27000,
            },
            formula: {
                expression: "clamp(floor((x - 15000) / 400) + 10, 10, 40)",
                valueUnit: "storedPercent",
            },
        },
    ],
})

function calculateWithSourceValue(sourceValue) {
    return calculateInCombatPanel(formulaCatalog, {
        ...input,
        combatBuffs: {
            activeBuffIds: ["test.formula.dmg_bonus"],
            runtimeInputs: {
                "test.formula.dmg_bonus": {
                    effects: {
                        hp_to_dmg: {
                            sourceValue,
                        },
                    },
                },
            },
        },
    })
}

const cases = [
    [15000, 0.1],
    [15399, 0.1],
    [15400, 0.11],
    [27000, 0.4],
    [31000, 0.4],
]

for (const [sourceValue, expectedDmgBonus] of cases) {
    const result = calculateWithSourceValue(sourceValue)
    approx(
        result.inCombat.panel.dmgBonus - result.outOfCombat.panel.dmgBonus,
        expectedDmgBonus,
        `formula sourceValue=${sourceValue}`,
    )
}

const cappedResult = calculateWithSourceValue(31000)
assert.equal(cappedResult.inCombat.activeEffects[0].resolvedStats[0].rawSourceValue, 31000)
assert.equal(cappedResult.inCombat.activeEffects[0].resolvedStats[0].sourceValue, 27000)
assert.equal(cappedResult.inCombat.activeEffects[0].resolvedStats[0].value, 0.4)

const juhufuCoreBuffId = "juhufu.core_tiger_roar_crit_dmg"
const juhufuCoreEffectId = "juhufu_core_tiger_roar_crit_dmg"
const juhufuCoreBuff = catalog.combatBuffs.find(buff => buff.id === juhufuCoreBuffId)
const juhufuCoreCritDmgEffect = juhufuCoreBuff?.effects.find(effect => effect.id === juhufuCoreEffectId)
assert.ok(juhufuCoreCritDmgEffect, "Juhufu core crit damage effect should exist")
assert.equal(juhufuCoreCritDmgEffect.type, "formula")
assert.equal(juhufuCoreCritDmgEffect.source?.variable, "x")
assert.equal(juhufuCoreCritDmgEffect.source?.defaultValue, 3400)
assert.equal(juhufuCoreCritDmgEffect.source?.min, 0)
assert.equal(juhufuCoreCritDmgEffect.source?.max, undefined, "Juhufu initial ATK input should accept values above the cap threshold")
assert.equal(juhufuCoreCritDmgEffect.source?.step, 50)
assert.equal(juhufuCoreCritDmgEffect.formula?.expression, "clamp(20 + floor((x - 2800) / 2) / 10, 20, 50)")
assert.equal(juhufuCoreCritDmgEffect.formula?.valueUnit, "storedPercent")
assert.equal(
    juhufuCoreBuff?.effects.length,
    3,
    "Juhufu teammate core passive should keep only teammate-applicable effects",
)
assert.equal(
    catalog.combatBuffs.find(buff => buff.id === "juhufu.additional_eight_winds"),
    undefined,
    "Juhufu P1 stun multiplier belongs in juhufu.potential.fierce_tiger rather than an un-gated ordinary additional ability",
)
const juhufuPotential = catalog.combatBuffs.find(buff => buff.id === "juhufu.potential.fierce_tiger")
assert.ok(juhufuPotential, "Juhufu 3.4 potential buff should exist")
assert.deepEqual(juhufuPotential.runtimeParameters?.[0]?.values, ["P1", "P2", "P3", "P4", "P5", "P6"])
assert.equal(juhufuPotential.effects.find(effect => effect.id === "juhufu_potential_p1_stun_multiplier")?.value, 20)
assert.equal(juhufuPotential.effects.find(effect => effect.id === "juhufu_potential_chain_final_dmg_p2")?.stat, "finalDmgBonus")
assert.equal(juhufuPotential.effects.find(effect => effect.id === "juhufu_potential_chain_final_dmg_p2")?.value, 3)
assert.equal(juhufuPotential.effects.find(effect => effect.id === "juhufu_potential_ultimate_final_dmg_p6")?.value, 25)
const juhufuCinema2 = catalog.combatBuffs.find(buff => buff.id === "juhufu.cinema_2_tiger_roar_crit_dmg")
assert.deepEqual(
    juhufuCinema2?.effects.map(effect => [effect.id, effect.stat, effect.value]),
    [["juhufu_cinema_2_tiger_roar_crit_dmg", "critDmg", 22]],
    "Juhufu Cinema 2 should keep only its own +22% team CRIT DMG effect",
)

const robinCoreBuff = catalog.combatBuffs.find(buff => buff.id === "robin.core_polyphonic_resonance")
assert.equal(robinCoreBuff?.effects.find(effect => effect.id === "robin_core_resonant_aria_damage")?.value, 20)
const robinSpecialBuff = catalog.combatBuffs.find(buff => buff.id === "robin.special.guardian_aria")
assert.equal(
    robinSpecialBuff?.effects.find(effect => effect.id === "robin_special_guardian_aria_def")?.formula?.expression,
    "clamp(floor((x - 16000) / 1000) * rate, 0, cap)",
)
assert.equal(
    catalog.combatBuffs.find(buff => buff.id === "robin.additional_accent_resonance")?.effects[0]?.value,
    800,
)
assert.equal(
    catalog.combatBuffs.find(buff => buff.id === "robin.cinema_2.diligent_effort")?.effects[0]?.stat,
    "allResIgnore",
)
const robinSpecialResult = calculateInCombatPanel(catalog, {
    ...input,
    combatBuffs: { activeBuffIds: ["robin.special.guardian_aria"] },
})
const robinBeatResult = calculateInCombatPanel(catalog, {
    ...input,
    combatBuffs: { activeBuffIds: ["robin.special.guardian_aria", "robin.core_guardian_aria_beat"] },
})
approx(
    robinSpecialResult.inCombat.panel.def - robinSpecialResult.outOfCombat.panel.def,
    800,
    "Robin guardian aria defense at the default 26000 HP source (special Lv12)",
)
approx(
    robinBeatResult.inCombat.panel.def - robinBeatResult.outOfCombat.panel.def,
    1000,
    "Robin beat-enhanced guardian aria defense (special Lv12)",
)
assert.equal(catalog.combatBuffs.find(buff => buff.id === "robin.cinema_3.we_sing"), undefined)
assert.equal(catalog.combatBuffs.find(buff => buff.id === "robin.cinema_5.melody_lingers"), undefined)

function calculateJuhufuCoreCritDmg(sourceValue) {
    return calculateInCombatPanel(catalog, {
        ...input,
        combatBuffs: {
            activeBuffIds: [juhufuCoreBuffId],
            ...(sourceValue === undefined
                ? {}
                : {
                    runtimeInputs: {
                        [juhufuCoreBuffId]: {
                            effects: {
                                [juhufuCoreEffectId]: {
                                    sourceValue,
                                },
                            },
                        },
                    },
                }),
        },
    })
}

function juhufuCoreResolvedStat(result) {
    return result.inCombat.activeEffects
        .find(effect => effect.key === juhufuCoreBuffId)
        ?.resolvedStats.find(stat => stat.id === juhufuCoreEffectId)
}

const juhufuDefault = calculateJuhufuCoreCritDmg()
const juhufuDefaultResolved = juhufuCoreResolvedStat(juhufuDefault)
assert.ok(juhufuDefaultResolved, "Juhufu core should resolve without a saved runtime input")
assert.equal(juhufuDefaultResolved.rawSourceValue, 3400)
assert.equal(juhufuDefaultResolved.sourceValue, 3400)
approx(juhufuDefaultResolved.formulaValue, 50, "Juhufu core default formula value")
approx(juhufuDefaultResolved.value, 0.5, "Juhufu core default resolved crit damage")
approx(
    juhufuDefault.inCombat.panel.critDmg - juhufuDefault.outOfCombat.panel.critDmg,
    0.5,
    "Juhufu core should remain 50% crit damage when old saves omit the runtime input",
)

const juhufuCoreCases = [
    [2799, 20],
    [2800, 20],
    [2850, 22.5],
    [2851, 22.5],
    [2852, 22.6],
    [3399, 49.9],
    [3400, 50],
    [3401, 50],
]

for (const [sourceValue, expectedCritDmgPercent] of juhufuCoreCases) {
    const result = calculateJuhufuCoreCritDmg(sourceValue)
    const activeEffect = result.inCombat.activeEffects.find(effect => effect.key === juhufuCoreBuffId)
    const resolved = juhufuCoreResolvedStat(result)
    assert.ok(activeEffect, `Juhufu core should be active for sourceValue=${sourceValue}`)
    assert.ok(resolved, `Juhufu core should resolve for sourceValue=${sourceValue}`)
    assert.equal(activeEffect.runtime.effects[juhufuCoreEffectId].sourceValue, sourceValue)
    assert.equal(resolved.rawSourceValue, sourceValue)
    assert.equal(resolved.sourceValue, sourceValue)
    approx(resolved.formulaValue, expectedCritDmgPercent, `Juhufu core formula sourceValue=${sourceValue}`)
    approx(resolved.value, expectedCritDmgPercent / 100, `Juhufu core resolved stat sourceValue=${sourceValue}`)
    approx(
        result.inCombat.panel.critDmg - result.outOfCombat.panel.critDmg,
        expectedCritDmgPercent / 100,
        `Juhufu core panel sourceValue=${sourceValue}`,
    )
}

const qianxia = calculateInCombatPanel(catalog, {
    ...input,
    combatBuffs: {
        activeBuffIds: ["buff_j8kf2r9m4q"],
        runtimeInputs: {
            buff_j8kf2r9m4q: {
                effects: {
                    effect_d4n8q2lm: {
                        sourceValue: 3000,
                    },
                },
            },
        },
    },
})
approx(
    qianxia.inCombat.panel.atk - qianxia.outOfCombat.panel.atk,
    900,
    "Existing derived ratio Buff should keep using sourceValue * ratio / 100",
)

const rinaGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "rina")
assert.ok(rinaGroup, "Rina teammate Buff group should exist")
assert.equal(rinaGroup.images?.icon, "/assets/agents/rina-8810b18a.webp")
const rinaPotentialBuffs = rinaGroup.buffs.filter(buff => buff.id === "rina.potential.perfect_service")
assert.equal(rinaPotentialBuffs.length, 1, "Rina potential teammate Buffs should be one combined Buff")
const rinaPotentialBuff = rinaPotentialBuffs[0]
assert.deepEqual(rinaPotentialBuff.runtimeParameters, [{
    id: "potentialLevel",
    label: { zhCN: "潜能觉醒等级" },
    kind: "enum",
    values: ["P2", "P3", "P4", "P5", "P6"],
    defaultValue: "P6",
}])
const rinaScaling = {
    2: { atk: 216, def: 180, atkRatio: 300, defRatio: 250 },
    3: { atk: 302.4, def: 252, atkRatio: 420, defRatio: 350 },
    4: { atk: 396, def: 324, atkRatio: 550, defRatio: 450 },
    5: { atk: 482.4, def: 396, atkRatio: 670, defRatio: 550 },
    6: { atk: 576, def: 468, atkRatio: 800, defRatio: 650 },
}
for (const level of [2, 3, 4, 5, 6]) {
    const levelKey = `P${level}`
    const matchingEffects = rinaPotentialBuff.effects.filter(effect => effect.requirement?.runtimeParameter?.oneOf?.includes(levelKey))
    assert.equal(matchingEffects.length, 2)
    assert.deepEqual(matchingEffects.map(effect => effect.stat), ["atkFlat", "defFlat"])
    for (const effect of matchingEffects) {
        assert.equal(effect.type, "derived")
        assert.equal(effect.sourceLabel.zhCN, "丽娜自身穿透率")
        assert.equal(effect.defaultSourceValue, 72)
        assert.deepEqual(effect.coverage, { default: 1, min: 0, max: 1, step: 0.1 })
    }
    assert.deepEqual(
        matchingEffects.map(effect => ({ stat: effect.stat, ratio: effect.ratio, cap: effect.cap })),
        [
            { stat: "atkFlat", ratio: rinaScaling[level].atkRatio, cap: 576 },
            { stat: "defFlat", ratio: rinaScaling[level].defRatio, cap: 468 },
        ],
    )

    const defaultResult = calculateInCombatPanel(catalog, {
        ...input,
        combatBuffs: {
            activeBuffIds: [rinaPotentialBuff.id],
            runtimeInputs: { [rinaPotentialBuff.id]: { parameters: { potentialLevel: levelKey } } },
        },
    })
    approx(defaultResult.inCombat.panel.atk - defaultResult.outOfCombat.panel.atk, rinaScaling[level].atk,
        `Rina P${level} default ATK conversion`)
    approx(defaultResult.inCombat.panel.def - defaultResult.outOfCombat.panel.def, rinaScaling[level].def,
        `Rina P${level} default DEF conversion`)
    assert.equal(defaultResult.inCombat.panel.penRatio, defaultResult.outOfCombat.panel.penRatio,
        `Rina P${level} should not add PEN Ratio to the current agent`)
    assert.deepEqual(
        defaultResult.inCombat.activeEffects[0].resolvedStats.map(stat => stat.stat),
        ["atkFlat", "defFlat"],
        `Rina P${level} should only provide ATK and DEF flat Buffs`,
    )
}

const rinaDefaultRuntime = defaultRuntimeForBuff(rinaPotentialBuff)
assert.equal(rinaDefaultRuntime.parameters.potentialLevel, "P6")
assert.equal(rinaDefaultRuntime.effects.rina_potential_atk_p2.sourceValue, 72)
assert.equal(rinaDefaultRuntime.effects.rina_potential_def_p6.sourceValue, 72)
const rinaP2Runtime = {
    rina_potential_atk_p2: { sourceValue: 10 },
    rina_potential_def_p2: { sourceValue: 10 },
}
const rinaNormalizedRuntime = normalizeRuntimeForBuff(rinaPotentialBuff, {
    parameters: { potentialLevel: "P2" },
    effects: { rina_potential_atk_p2: { sourceValue: 10 } },
})
assert.equal(rinaNormalizedRuntime.parameters.potentialLevel, "P2")
assert.equal(rinaNormalizedRuntime.effects.rina_potential_atk_p2.sourceValue, 10)
assert.equal(rinaNormalizedRuntime.effects.rina_potential_def_p2.sourceValue, 10)
const rinaLowSource = calculateInCombatPanel(catalog, {
    ...input,
    combatBuffs: {
        activeBuffIds: [rinaPotentialBuff.id],
        runtimeInputs: {
            [rinaPotentialBuff.id]: { parameters: { potentialLevel: "P2" }, effects: rinaP2Runtime },
        },
    },
})
approx(rinaLowSource.inCombat.panel.atk - rinaLowSource.outOfCombat.panel.atk, 30,
    "Rina P2 should use the saved external PEN snapshot for ATK")
approx(rinaLowSource.inCombat.panel.def - rinaLowSource.outOfCombat.panel.def, 25,
    "Rina P2 should use the saved external PEN snapshot for DEF")
assert.equal(rinaLowSource.inCombat.activeEffects[0].runtime.parameters.potentialLevel, "P2")
assert.equal(rinaLowSource.inCombat.activeEffects[0].runtime.effects.rina_potential_atk_p2.sourceValue, 10)
assert.equal(rinaLowSource.inCombat.activeEffects[0].runtime.effects.rina_potential_def_p2.sourceValue, 10)
const rinaCappedSource = calculateInCombatPanel(catalog, {
    ...input,
    combatBuffs: {
        activeBuffIds: [rinaPotentialBuff.id],
        runtimeInputs: {
            [rinaPotentialBuff.id]: {
                parameters: { potentialLevel: "P2" },
                effects: {
                    rina_potential_atk_p2: { sourceValue: 300 },
                    rina_potential_def_p2: { sourceValue: 300 },
                },
            },
        },
    },
})
approx(rinaCappedSource.inCombat.panel.atk - rinaCappedSource.outOfCombat.panel.atk, 576,
    "Rina P2 ATK conversion should honor its cap")
approx(rinaCappedSource.inCombat.panel.def - rinaCappedSource.outOfCombat.panel.def, 468,
    "Rina P2 DEF conversion should honor its cap")

const koledaGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "koleda")
assert.ok(koledaGroup, "Koleda teammate Buff group should exist")
assert.equal(koledaGroup.attribute, "fire")
assert.equal(koledaGroup.specialty, "stun")
assert.equal(koledaGroup.images?.icon, "/assets/agents/koleda.png")
assert.deepEqual(
    koledaGroup.buffs.map(buff => buff.id),
    [
        "koleda.additional_ability.chain_damage",
        "koleda.enhanced_basic.team_damage",
        "koleda.potential.demolition_operation",
    ],
    "Koleda teammate Buffs should stay in authored order",
)
const koledaAdditional = koledaGroup.buffs[0]
assert.equal(koledaAdditional.effects[0].target.skillTargets[0].skillType, "chain")
assert.equal(koledaAdditional.effects[0].stat, "dmgBonus")
assert.equal(koledaAdditional.effects[0].valuePerStack, 35)
assert.equal(koledaAdditional.effects[0].maxStacks, 2)
assert.equal(koledaAdditional.effects[0].defaultStacks, 2)
assert.equal(koledaAdditional.effects[0].requirement.eventStunned, true)
const koledaEnhancedBasic = koledaGroup.buffs[1]
assert.equal(koledaEnhancedBasic.effects[0].stat, "dmgBonus")
assert.equal(koledaEnhancedBasic.effects[0].value, 35)
assert.equal(koledaEnhancedBasic.effects[0].durationSeconds, 40)
const koledaPotential = koledaGroup.buffs[2]
assert.deepEqual(koledaPotential.runtimeParameters, [{
    id: "potentialLevel",
    label: { zhCN: "潜能觉醒等级" },
    kind: "enum",
    values: ["P2", "P3", "P4", "P5", "P6"],
    defaultValue: "P6",
}])

function koledaRuntime(buff, runtime = {}) {
    return { [buff.id]: runtime }
}

function koledaAriaResult(activeBuffIds, damage, runtimeInputs = {}) {
    return calculateInCombatPanel(catalog, {
        agentId: "aria",
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_1883",
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs },
        damage,
    })
}

const koledaChainDamage = {
    selectedEventId: "koleda-chain",
    events: [{
        id: "koleda-chain",
        kind: "direct",
        stunned: true,
        skillRef: {
            agentSkillId: "aria",
            categoryId: "chain",
            moveId: "chain_dream_collaboration",
            rowId: "damage",
        },
    }],
    target: { defense: 953, levelCoefficient: 794, resistanceByElement: { ether: 0 } },
}
const koledaChainBase = koledaAriaResult([], koledaChainDamage)
for (const stacks of [0, 1, 2]) {
    const result = koledaAriaResult(
        [koledaAdditional.id],
        koledaChainDamage,
        koledaRuntime(koledaAdditional, { effects: { koleda_additional_chain_damage: { stacks } } }),
    )
    approx(
        result.damage.events[0].multipliers.dmg / koledaChainBase.damage.events[0].multipliers.dmg,
        1 + stacks * 0.35,
        `Koleda chain Buff should apply ${stacks} stacks only`,
    )
}
const koledaUnstunnedChain = koledaAriaResult([koledaAdditional.id], {
    ...koledaChainDamage,
    events: [{ ...koledaChainDamage.events[0], stunned: false }],
})
approx(
    koledaUnstunnedChain.damage.events[0].multipliers.dmg,
    koledaChainBase.damage.events[0].multipliers.dmg,
    "Koleda chain Buff should not affect an unstunned event",
)
const koledaBasicDamage = {
    selectedEventId: "koleda-basic",
    events: [{
        id: "koleda-basic",
        kind: "direct",
        stunned: true,
        skillRef: {
            agentSkillId: "aria",
            categoryId: "basic",
            moveId: "absolute_pitch",
            rowId: "charge_3_damage",
        },
    }],
    target: { defense: 953, levelCoefficient: 794, resistanceByElement: { ether: 0 } },
}
const koledaBasicBase = koledaAriaResult([], koledaBasicDamage)
const koledaBasicWithChainBuff = koledaAriaResult([koledaAdditional.id], koledaBasicDamage)
approx(
    koledaBasicWithChainBuff.damage.events[0].multipliers.dmg,
    koledaBasicBase.damage.events[0].multipliers.dmg,
    "Koleda chain Buff should not affect basic attacks",
)
const koledaTeamDamage = koledaAriaResult([koledaEnhancedBasic.id], koledaBasicDamage)
approx(
    koledaTeamDamage.inCombat.panel.dmgBonus - koledaTeamDamage.outOfCombat.panel.dmgBonus,
    0.35,
    "Koleda enhanced basic Buff should add 35% team damage",
)
assert.equal(koledaEnhancedBasic.effects[0].durationSeconds, 40)

const koledaPotentialValues = {
    P2: { sharp: 4, crit: 11 },
    P3: { sharp: 6, crit: 17 },
    P4: { sharp: 8, crit: 23 },
    P5: { sharp: 10, crit: 29 },
    P6: { sharp: 12, crit: 35 },
}
for (const [potentialLevel, values] of Object.entries(koledaPotentialValues)) {
    const runtimeInputs = koledaRuntime(koledaPotential, { parameters: { potentialLevel } })
    const nonArmorer = calculateInCombatPanel(catalog, {
        agentId: "aria",
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_1883",
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [koledaPotential.id], runtimeInputs },
        damage: koledaBasicDamage,
    })
    approx(
        nonArmorer.inCombat.panel.critDmg - nonArmorer.outOfCombat.panel.critDmg,
        values.crit / 100,
        `Koleda ${potentialLevel} should grant non-Armorer crit damage`,
    )
    assert.equal(
        nonArmorer.inCombat.activeEffects[0].resolvedStats.some(stat => stat.stat === "lacerationDmg"),
        false,
        `Koleda ${potentialLevel} should not grant non-Armorer laceration damage`,
    )

    const armorer = calculateInCombatPanel(catalog, {
        agentId: "claret",
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_2189",
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [koledaPotential.id], runtimeInputs },
    })
    approx(
        armorer.inCombat.panel.lacerationDmg - armorer.outOfCombat.panel.lacerationDmg,
        values.sharp / 100,
        `Koleda ${potentialLevel} should grant Armorer laceration damage`,
    )
    assert.equal(
        armorer.inCombat.activeEffects[0].resolvedDamageModifiers.some(modifier => modifier.kind === "sharpDmgBonus"),
        false,
        `Koleda ${potentialLevel} should not grant Armorer sharpDmgBonus`,
    )
    assert.equal(
        armorer.inCombat.activeEffects[0].resolvedStats.some(stat => stat.stat === "critDmg"),
        false,
        `Koleda ${potentialLevel} should not grant Armorer crit damage`,
    )
}

// Audit regressions: Liuyin no double-counted stun multiplier, Youye 15% dmgBonus, Orphie FP floor precision, Zhao allResIgnore, Rina Shock +3s
{
    const liuyinBoth = calculateInCombatPanel(catalog, {
        agentId: "aria",
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_1883",
        driveDiscs: [],
        combatBuffs: { activeBuffIds: ["buff_6646686e01", "buff_81803b7f10"] },
        damage: koledaBasicDamage,
    })
    approx(liuyinBoth.inCombat.buffTotals.dmgBonus, 0.4, "Liuyin additional ability should grant 40% dmgBonus")
    approx(liuyinBoth.damage.multipliers.stun, 1.8, "Liuyin core + additional should grant +30% stun multiplier once (1.8), not +60% (2.1)")

    const youyeCore = calculateInCombatPanel(catalog, {
        agentId: "aria",
        coreSkillLevel: "F",
        wEngineId: "zzz_wiki_1883",
        driveDiscs: [],
        combatBuffs: { activeBuffIds: ["buff_883a921c63"] },
        damage: koledaBasicDamage,
    })
    approx(youyeCore.inCombat.buffTotals.dmgBonus, 0.15, "Youye core passive should grant exact 15% dmgBonus")

    for (const [energyRegen, expectedAtk] of [[2.0, 360], [3.0, 560]]) {
        const orphieRes = calculateInCombatPanel(catalog, {
            agentId: "aria",
            coreSkillLevel: "F",
            wEngineId: "zzz_wiki_1883",
            driveDiscs: [],
            combatBuffs: {
                activeBuffIds: ["orphie.core_crosshair_focus_atk"],
                runtimeInputs: {
                    "orphie.core_crosshair_focus_atk": {
                        effects: { orphie_core_crosshair_focus_atk: { sourceValue: energyRegen } },
                    },
                },
            },
            damage: koledaBasicDamage,
        })
        approx(orphieRes.inCombat.buffTotals.atkFlat, expectedAtk, `Orphie energyRegen=${energyRegen} should grant exact ${expectedAtk} ATK without FP floor truncation`)
    }

    const zhaoGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "zhao")
    const zhaoCore = zhaoGroup.buffs.find(buff => buff.id === "buff_7a09645b2f")
    const zhaoCohesion = zhaoGroup.buffs.find(buff => buff.id === "zhao.additional.cohesion")
    const zhaoC1 = zhaoGroup.buffs.find(buff => buff.id === "zhao.cinema_1.off_field_res_ignore")
    assert.ok(zhaoCore && zhaoCohesion, "Zhao must keep buff_7a09645b2f core passive and separate zhao.additional.cohesion")
    assert.deepEqual(
        zhaoCore.effects.map(effect => effect.id),
        ["effect_2b727bb5b2", "effect_0400b55f89"],
        "Zhao core passive buff_7a09645b2f must keep only +5% outOfCombatHp and +1000 atkFlat",
    )
    assert.deepEqual(
        zhaoCohesion.effects.map(effect => effect.id),
        ["effect_zhao_hp_to_dmg"],
        "Zhao additional ability Cohesion must hold effect_zhao_hp_to_dmg independently",
    )
    assert.equal(zhaoC1.effects[0].stat, "allResIgnore", "Zhao C1 should use allResIgnore")
    for (const [hpVal, expectedDmg] of [[15000, 0.1], [24032, 0.32], [27000, 0.4]]) {
        const res = calculateInCombatPanel(catalog, {
            ...input,
            combatBuffs: {
                activeBuffIds: ["buff_7a09645b2f", "zhao.additional.cohesion"],
                runtimeInputs: { "zhao.additional.cohesion": { effects: { effect_zhao_hp_to_dmg: { sourceValue: hpVal, coverage: 1 } } } },
            },
        })
        approx(res.inCombat.buffTotals.dmgBonus, expectedDmg, `Zhao Cohesion at initial HP=${hpVal} should grant ${expectedDmg * 100}% dmgBonus`)
        approx(res.inCombat.buffTotals.hpPctOutOfCombat, 0.05, "Zhao core passive grants 5% out-of-combat HP")
        approx(res.inCombat.buffTotals.atkFlat, 1000, "Zhao core passive grants +1000 flat ATK")
    }

    const rinaGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "rina")
    const rinaAdd = rinaGroup.buffs.find(buff => buff.id === "rina.additional_electric_damage")
    const rinaShockDurations = rinaAdd.effects
        .filter(effect => effect.stat === "anomalyDurationBonusSeconds")
        .map(effect => effect.target?.settlementType)
        .sort()
    assert.deepEqual(rinaShockDurations, ["attribute", "disorder", "turbulence"], "Rina additional ability should extend Shock duration for attribute, disorder, and turbulence")
}

const luciaGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "lucia_elowen")
assert.ok(luciaGroup, "Lucia teammate Buff group should exist")
assert.equal(luciaGroup.buffs.length, 5)
assert.deepEqual(
    luciaGroup.buffs
        .find(buff => buff.id === "lucia_elowen.cinema_1_dream_song_res_ignore")
        ?.effects.map(effect => effect.stat)
        .sort(),
    ["allResIgnore"],
    "Lucia cinema 1 should use one all-attribute resistance-ignore rule",
)

const ruptureInput = {
    ...input,
    agentId: "yixuan",
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_1342",
    wEngineModificationLevel: 1,
}

function calculateLuciaSheerForce(sourceValue, cinema = 0, coverage = 1) {
    return calculateInCombatPanel(catalog, {
        ...ruptureInput,
        combatBuffs: {
            activeBuffIds: ["lucia_elowen.ex_special_darkbreaker_sheer_force"],
            teammateCinemaLevels: { lucia_elowen: cinema },
            runtimeInputs: {
                "lucia_elowen.ex_special_darkbreaker_sheer_force": {
                    effects: {
                        lucia_elowen_ex_special_sheer_force: {
                            sourceValue,
                            coverage,
                        },
                    },
                },
            },
        },
    })
}

approx(
    calculateLuciaSheerForce(12000).inCombat.panel.sheerForceFlat,
    456,
    "Lucia level 12 EX Special should scale from initial max HP",
)
approx(
    calculateLuciaSheerForce(30000).inCombat.panel.sheerForceFlat,
    900,
    "Lucia level 12 EX Special should clamp source HP and cap sheer force",
)

for (const [cinema, firstStep, halfHp, cap] of [
    [2, 19.4, 456, 900], [3, 19.8, 480, 948], [4, 19.8, 480, 948],
    [5, 20.2, 504, 996], [6, 20.2, 504, 996], [0, 19.4, 456, 900],
]) {
    for (const [hp, expected] of [[199, 12], [200, firstStep], [12000, halfHp], [24000, cap], [30000, cap]]) {
        approx(calculateLuciaSheerForce(hp, cinema).inCombat.panel.sheerForceFlat, expected, `Lucia C${cinema} HP=${hp}`)
    }
    approx(calculateLuciaSheerForce(24000, cinema, 0.5).inCombat.panel.sheerForceFlat, cap / 2, "Lucia half coverage")
}

const panBase = calculateInCombatPanel(catalog, {
    ...ruptureInput,
    combatBuffs: {
        activeBuffIds: ["pan_yinhu.core_open_meridians_sheer_force"],
        runtimeInputs: {
            "pan_yinhu.core_open_meridians_sheer_force": {
                effects: {
                    pan_yinhu_core_sheer_force: {
                        sourceValue: 2000,
                    },
                },
            },
        },
    },
})
approx(panBase.inCombat.panel.sheerForceFlat, 360, "Pan Yinhu F-level core should grant 18% initial ATK as sheer force")

const panCinemaSix = calculateInCombatPanel(catalog, {
    ...ruptureInput,
    combatBuffs: {
        activeBuffIds: [
            "pan_yinhu.core_open_meridians_sheer_force",
            "pan_yinhu.cinema_6_open_meridians_amplify",
        ],
        runtimeInputs: {
            "pan_yinhu.core_open_meridians_sheer_force": {
                effects: {
                    pan_yinhu_core_sheer_force: {
                        sourceValue: 2000,
                    },
                },
            },
        },
    },
})
approx(panCinemaSix.inCombat.panel.sheerForceFlat, 480, "Pan Yinhu cinema 6 should raise the core ratio from 18% to 24%")

const panStupefaction = calculateInCombatPanel(catalog, {
    ...input,
    combatBuffs: {
        activeBuffIds: [
            "pan_yinhu.additional_stupefaction_dmg",
            "pan_yinhu.cinema_1_stupefaction_dmg",
        ],
    },
})
approx(
    panStupefaction.inCombat.panel.dmgBonus - panStupefaction.outOfCombat.panel.dmgBonus,
    0.3,
    "Pan Yinhu Stupefaction should be a 20% + 10% general damage bonus",
)

const normaGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "norma_hollowell")
assert.ok(normaGroup, "Norma teammate Buff group should exist")
assert.equal(normaGroup.attribute, "fire")
assert.equal(normaGroup.specialty, "stun")
assert.equal(normaGroup.images?.icon, "/assets/agents/norma_hollowell.png")
assert.deepEqual(
    normaGroup.buffs.map(buff => buff.id),
    [
        "norma_hollowell.additional_technical_gap",
        "norma_hollowell.additional_bangboo_barrage",
        "norma_hollowell.cinema_1_aggressive_foresight",
        "norma_hollowell.cinema_2_technical_gap_amplify",
    ],
    "Norma teammate Buffs should stay split by trigger window and authored order",
)
const normaTeammate = { ...normaGroup }
delete normaTeammate.buffs
for (const buff of normaGroup.buffs) {
    const validation = validateMaintenanceItem("teammate-buffs", {
        teammate: normaTeammate,
        buff,
    }, {
        teammates: catalog.teammateCombatBuffGroups,
        currentBuffId: buff.id,
        agentSkills: catalog.agentSkills ?? [],
    })
    assert.deepEqual(validation.errors, [], `${buff.id} should be accepted by teammate Buff maintenance`)
}

const normaEvent = {
    id: "norma-buff-test",
    kind: "direct",
    damageElement: "fire",
    skillMultiplier: 100,
    critMode: "nonCrit",
    stunned: true,
}

function calculateNormaBuffs(activeBuffIds) {
    return calculateInCombatPanel(catalog, {
        ...input,
        combatBuffs: { activeBuffIds },
        damage: {
            agentLevel: 60,
            selectedEventId: normaEvent.id,
            events: [normaEvent],
            target: {
                defense: 953,
                levelCoefficient: 794,
                stunMultiplierPercent: 150,
                resistanceByElement: {
                    physical: 0,
                    fire: 0,
                    ice: 0,
                    electric: 0,
                    ether: 0,
                },
            },
        },
    })
}

const normaTechnicalGap = calculateNormaBuffs(["norma_hollowell.additional_technical_gap"])
approx(normaTechnicalGap.damage.multipliers.stun, 1.8, "Norma Technical Gap should default to 10 stacks for 30% stun vulnerability")

const normaCinemaTwoOnly = calculateNormaBuffs(["norma_hollowell.cinema_2_technical_gap_amplify"])
approx(normaCinemaTwoOnly.damage.multipliers.stun, 1.5, "Norma cinema 2 should not create Technical Gap by itself")

const normaAllBuffs = calculateNormaBuffs(normaGroup.buffs.map(buff => buff.id))
approx(normaAllBuffs.damage.multipliers.stun, 2.1, "Norma cinema 2 should raise Technical Gap from 3% to 6% per stack")
approx(normaAllBuffs.damage.multipliers.dmg, 1.2, "Norma Bangboo Barrage should grant 20% team damage")
approx(normaAllBuffs.damage.multipliers.resistance, 1.15, "Norma cinema 1 should reduce all-attribute resistance by 15%")

// Initial Energy Regen base-offset step formulas: atkFlat (Orphie-style) & electricDefIgnore + C1 multiplyResolvedValue (Xixifu-style)
{
    const orphieFormula = compileInitialEnergyFormula({
        type: "formula",
        stat: "atkFlat",
        mode: "flat",
        source: { kind: "outOfCombatStat", stat: "energyRegen", variable: "x", unit: "storedValue" },
        formula: {
            expression: "clamp(floor(max(x - 1.6, 0) / 0.1 + 0.0001) * 20 + baseAtk, baseAtk, capAtk)",
            parameters: { baseAtk: 280, capAtk: 700 },
            valueUnit: "storedValue",
        },
    })
    assert.ok(orphieFormula, "Orphie-style atkFlat energyRegen formula must compile")
    approx(orphieFormula(1.56), 280, "Orphie atkFlat below 1.6")
    approx(orphieFormula(1.70), 300, "Orphie atkFlat at 1.70 (1 step)")
    approx(orphieFormula(3.60), 680, "Orphie atkFlat at 3.60 (20 steps)")
    approx(orphieFormula(3.70), 700, "Orphie atkFlat at 3.70 (cap)")
    approx(orphieFormula(3.744), 700, "Orphie atkFlat at 3.744 (capped)")

    const xixifuFormula = compileInitialEnergyFormula({
        type: "formula",
        stat: "electricDefIgnore",
        mode: "flat",
        source: { kind: "outOfCombatStat", stat: "energyRegen", variable: "x", unit: "storedValue" },
        formula: {
            expression: "clamp(floor(max(x - 1.4, 0) / 0.12 + 0.0001) * stepDef + baseDef, baseDef, capDef)",
            parameters: { baseDef: 6, stepDef: 1, capDef: 25 },
            valueUnit: "storedPercent",
        },
    })
    assert.ok(xixifuFormula, "Xixifu-style electricDefIgnore energyRegen formula must compile")
    approx(xixifuFormula(1.40), 6, "Xixifu defIgnore at 1.40")
    approx(xixifuFormula(1.52), 7, "Xixifu defIgnore at 1.52 (1 step)")
    approx(xixifuFormula(1.76), 9, "Xixifu defIgnore at 1.76 (3 steps, FP boundary)")
    approx(xixifuFormula(3.68), 25, "Xixifu defIgnore at 3.68 (cap)")
    approx(xixifuFormula(3.744), 25, "Xixifu defIgnore at 3.744 (capped)")

    // Full multi-path parity (ordinary / compiled / dense / scoreObjectiveScalar / scoreCombinedScalar / exact-super-bound vs brute)
    const baseAgent = structuredClone(catalog.agentsMap.get("ellen_joe"))
    baseAgent.id = "synthetic_er_agent"
    baseAgent.attribute = "electric"
    baseAgent.damageElement = "electric"
    baseAgent.coreSkill = {
        name: { zhCN: "合成核心技" },
        defaultLevel: "F",
        maxLevel: "F",
        levels: ["A", "B", "C", "D", "E", "F"].map(lv => ({
            level: lv,
            label: `强化${lv}`,
            stats: ["A", "C", "E"].includes(lv)
                ? [{ stat: "energyRegenBase", value: 0.12, mode: "flat", target: "base" }]
                : [{ stat: "atkBase", value: 25, mode: "flat", target: "base" }],
            skillLevelBonuses: [{ skill: "corePassive", value: 1 }],
        })),
    }
    baseAgent.combatBuffs = {
        corePassive: {
            name: { zhCN: "合成回能转换" },
            source: { zhCN: "核心被动" },
            scope: "inCombat",
            effects: [
                {
                    id: "syn_er_atk",
                    type: "formula",
                    target: { kind: "default" },
                    stat: "atkFlat",
                    mode: "flat",
                    source: { kind: "outOfCombatStat", stat: "energyRegen", variable: "x", unit: "storedValue" },
                    formula: {
                        expression: "clamp(floor(max(x - 1.6, 0) / 0.1 + 0.0001) * 20 + baseAtk, baseAtk, capAtk)",
                        parameters: { baseAtk: 280, capAtk: 700 },
                        valueUnit: "storedValue",
                    },
                    coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                },
                {
                    id: "syn_er_edef",
                    type: "formula",
                    target: { kind: "default" },
                    stat: "electricDefIgnore",
                    mode: "flat",
                    source: { kind: "outOfCombatStat", stat: "energyRegen", variable: "x", unit: "storedValue" },
                    formula: {
                        expression: "clamp(floor(max(x - 1.4, 0) / 0.12 + 0.0001) * stepDef + baseDef, baseDef, capDef)",
                        parameters: { baseDef: 6, stepDef: 1, capDef: 25 },
                        valueUnit: "storedPercent",
                    },
                    coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                },
            ],
            buffModifiers: [],
        },
        additionalAbility: null,
        cinemaBuffs: [
            {
                id: "1",
                cinemaLevel: 1,
                name: { zhCN: "影画一" },
                scope: "inCombat",
                effects: [],
                buffModifiers: [
                    {
                        id: "syn_c1_amp",
                        operation: "multiplyResolvedValue",
                        factor: 1.4,
                        targetBuffIds: ["agent:synthetic_er_agent.corePassive"],
                        targetEffectIds: ["syn_er_edef"],
                        label: { zhCN: "电无视防御提升至140%" },
                    },
                ],
            },
        ],
        skillBuffs: [],
    }
    const synCatalog = {
        ...catalog,
        agents: [...catalog.agents, baseAgent],
        agentsMap: new Map([...catalog.agentsMap, [baseAgent.id, baseAgent]]),
    }
    const synDrives = [
        { id: "s1", setId: "swing_jazz", partition: 1, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [] },
        { id: "s6", setId: "swing_jazz", partition: 6, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "energyRegen", value: 60 }, subStats: [] },
    ]
    const makeEvents = includeAnomaly => [
        { id: "ev-elec", kind: "direct", damageElement: "electric", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected" },
        { id: "ev-fire", kind: "direct", damageElement: "fire", skillMultiplier: 500, count: 1, stunned: true, critMode: "expected" },
        ...(includeAnomaly ? [{ id: "ev-shock", kind: "anomaly", settlementType: "attribute", anomalyEffect: "shock", count: 1, stunned: true, critMode: "expected" }] : []),
    ]

    for (const includeAnomaly of [false, true]) {
        const synInput = {
            agentId: baseAgent.id,
            coreSkillLevel: "F",
            cinemaLevel: 1,
            wEngineId: "zzz_wiki_1586",
            wEngineModificationLevel: 1,
            driveDiscs: synDrives,
            combatBuffs: {
                activeBuffIds: ["agent:synthetic_er_agent.corePassive", "agent:synthetic_er_agent.cinema.1"],
            },
            damage: {
                agentLevel: 60,
                selectedEventId: "ev-elec",
                events: makeEvents(includeAnomaly),
                target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { electric: 0, fire: 0 } },
            },
        }
        const full = calculateInCombatPanel(synCatalog, synInput)
        // ER = 1.56 * (1 + 0.60 + 0.60 + 0.20) = 3.744 -> atkFlat=+700, electricDefIgnore=25%*1.4=35%
        approx(full.outOfCombat.panel.energyRegen, 3.744, "synthetic agent full ER = 3.744")
        approx(full.inCombat.panel.atk - full.outOfCombat.panel.atk, 700, "synthetic agent atkFlat = 700")
        const elecEventRes = full.damage.events.find(e => e.id === "ev-elec")
        const fireEventRes = full.damage.events.find(e => e.id === "ev-fire")
        approx(elecEventRes.multipliers.defense, 794 / (794 + 952.8 * (1 - 0.35)), "electric event gets 35% def ignore")
        approx(fireEventRes.multipliers.defense, 794 / (794 + 952.8), "fire event excluded from electricDefIgnore")

        const prepared = createInCombatPanelCalculator(synCatalog, synInput)
        const statTotals = new Map([["hpFlat", 2200], ["energyRegen", 60]])
        const setCounts = new Map([["swing_jazz", 2]])
        const compiled = prepared.scoreOnlyFromSummary(statTotals, setCounts)
        const statIds = ["hpFlat", "energyRegen"]
        const statValues = Float64Array.from([2200, 60])
        const setIds = ["swing_jazz"]
        const setIndexById = new Map([["swing_jazz", 0]])
        const setCountValues = Int16Array.from([2])
        const denseTarget = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
        const denseScore = denseTarget.scoreDense(statValues, setCountValues)
        const fixedTarget = denseTarget.compileForSetCounts(setCountValues)
        const objScalar = fixedTarget.scoreObjectiveScalar(statValues)
        const combScalar = fixedTarget.scoreCombinedScalar(statValues)
        approx(compiled.finalDamage, full.damage.totalFinalDamage, `includeAnomaly=${includeAnomaly} compiled parity`)
        approx(denseScore.finalDamage, full.damage.totalFinalDamage, `includeAnomaly=${includeAnomaly} dense parity`)
        approx(objScalar.finalDamage, full.damage.totalFinalDamage, `includeAnomaly=${includeAnomaly} scoreObjectiveScalar parity`)
        approx(combScalar.finalDamage, full.damage.totalFinalDamage, `includeAnomaly=${includeAnomaly} scoreCombinedScalar parity`)
    }

    // Half coverage check: 25% * 0.5 * 1.4 = 17.5%
    const halfCov = calculateInCombatPanel(synCatalog, {
        agentId: baseAgent.id,
        coreSkillLevel: "F",
        cinemaLevel: 1,
        wEngineId: "zzz_wiki_1586",
        wEngineModificationLevel: 1,
        driveDiscs: synDrives,
        combatBuffs: {
            activeBuffIds: ["agent:synthetic_er_agent.corePassive", "agent:synthetic_er_agent.cinema.1"],
            runtimeInputs: { "agent:synthetic_er_agent.corePassive": { effects: { syn_er_edef: { coverage: 0.5 } } } },
        },
        damage: {
            agentLevel: 60,
            selectedEventId: "ev-elec",
            events: makeEvents(false),
            target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { electric: 0, fire: 0 } },
        },
    })
    approx(halfCov.damage.events[0].multipliers.defense, 794 / (794 + 952.8 * (1 - 0.175)), "half coverage electricDefIgnore = 17.5%")

    // Optimizer exact-super-bound vs unpruned brute-force across Slot 6 ER% vs ATK% and Swing Jazz vs Woodpecker
    const optStore = { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "Syn" }], imports: [], driveDiscLoadouts: [], driveDiscs: [] }
    const slotMains = [null, ["hpFlat", 2200], ["atkFlat", 316], ["defFlat", 184], ["critRate", 24], ["electricDmg", 30], ["energyRegen", 60]]
    for (let slot = 1; slot <= 6; slot += 1) {
        for (let v = 0; v < 2; v += 1) {
            const [stat, value] = slot === 6 && v === 1 ? ["atkPct", 30] : slotMains[slot]
            const setId = slot <= 4 ? "woodpecker_electro" : (v === 0 ? "swing_jazz" : "branch_and_blade_song")
            optStore.driveDiscs.push({
                id: `syn-${slot}-${v}`, ownerId: "default", partition: slot, setId, rarity: "S", level: 15, maxLevel: 15,
                mainStat: { stat, value },
                subStats: [{ stat: "critDmg", value: 9.6 + v * 9.6 }, { stat: "atkPct", value: 3 + (1 - v) * 6 }].filter(s => s.stat !== stat),
                source: { type: "test", sequence: slot * 10 + v },
            })
        }
    }
    const optBase = {
        agentId: baseAgent.id,
        coreSkillLevel: "F",
        cinemaLevel: 1,
        wEngineId: "zzz_wiki_1586",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: ["agent:synthetic_er_agent.corePassive", "agent:synthetic_er_agent.cinema.1"] },
        damage: {
            agentLevel: 60,
            selectedEventId: "ev-elec",
            events: makeEvents(false),
            target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { electric: 0, fire: 0 } },
        },
        settings: {
            fourPieceSetId: "woodpecker_electro",
            twoPieceSetId: "",
            mainStatLimits: { 4: ["critRate"], 5: ["electricDmg"], 6: ["energyRegen", "atkPct"] },
            objective: "damage",
            topN: 10,
            disableParallel: true,
        },
    }
    const optExact = optimizeDriveDiscs(synCatalog, optStore, { ...optBase, settings: { ...optBase.settings, algorithm: "exact-super-bound" } })
    const optBrute = optimizeDriveDiscs(synCatalog, optStore, { ...optBase, settings: { ...optBase.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
    assert.equal(optExact.metrics.strictExact, true, "synthetic ER optimizer must be strictExact")
    assert.deepEqual(
        optExact.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        optBrute.results.map(r => r.driveDiscs.map(d => d.id).join(",")),
        "synthetic ER exact-super-bound Top-10 matches unpruned brute-force",
    )
    optExact.results.forEach((entry, rank) => {
        approx(entry.score, optBrute.results[rank].score, `synthetic ER rank ${rank + 1} score parity`)
    })

    // Event-conditional outOfCombatEventFormulas (eventStunned & eventDamageKind) must match across all fast kernels
    for (const { requirement, settlementType } of [
        { requirement: { eventStunned: true } },
        { requirement: { eventStunned: false } },
        { requirement: { eventDamageKind: "direct" } },
        ...["attribute", "release", "disorder"].flatMap(settlementType =>
            [false, true].map(eventStunned => ({ settlementType, requirement: { eventStunned } }))),
    ]) {
        const condAgent = structuredClone(baseAgent)
        condAgent.id = `synthetic_er_cond_${Object.keys(requirement)[0]}`
        condAgent.anomalyReleaseProfiles = [{
            id: "core_passive", default: true, minimumCinemaLevel: 0, supportedElements: ["electric"],
            resultMode: "fixedAnomalyMultiplier", expression: { kind: "constant", value: 1, unit: "raw" },
        }]
        const defenseFormula = condAgent.combatBuffs.corePassive.effects[1]
        defenseFormula.requirement = requirement
        if (settlementType) defenseFormula.target = { kind: "anomaly", settlementType }
        condAgent.combatBuffs.cinemaBuffs[0].buffModifiers[0].targetBuffIds = [`agent:${condAgent.id}.corePassive`]
        const condCatalog = {
            ...catalog,
            agents: [...catalog.agents, condAgent],
            agentsMap: new Map([...catalog.agentsMap, [condAgent.id, condAgent]]),
        }
        const condEvents = [
            { id: "ev-unstunned", kind: "direct", damageElement: "electric", skillMultiplier: 1000, count: 1, stunned: false, critMode: "expected" },
            { id: "ev-stunned", kind: "direct", damageElement: "electric", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected" },
            { id: "ev-shock", kind: "anomaly", settlementType: "attribute", anomalyEffect: "shock", count: 1, stunned: true, critMode: "expected" },
        ]
        const anomalyCases = ["attribute", "release"].flatMap(kind => [false, true].map(stunned => ({
            id: `shock-${kind}-${stunned}`, kind: "anomaly", settlementType: kind,
            anomalyEffect: "shock", count: 1, stunned, critMode: "expected",
            ...(kind === "release" ? {
                triggerActorRef: { agentId: condAgent.id, profileId: "core_passive" },
                anomalySource: { actorRef: { agentId: condAgent.id } },
            } : {}),
        })))
        for (const subset of [[condEvents[0]], [condEvents[0], condEvents[1]], condEvents, ...anomalyCases.map(event => [event])]) {
            const condInput = {
                agentId: condAgent.id,
                coreSkillLevel: "F",
                cinemaLevel: 1,
                wEngineId: "zzz_wiki_1586",
                wEngineModificationLevel: 1,
                driveDiscs: synDrives,
                combatBuffs: {
                    activeBuffIds: [`agent:${condAgent.id}.corePassive`, `agent:${condAgent.id}.cinema.1`],
                },
                damage: {
                    agentLevel: 60,
                    selectedEventId: subset[0].id,
                    events: subset,
                    target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { electric: 0 } },
                },
            }
            const fullCond = calculateInCombatPanel(condCatalog, condInput)
            const event = subset[0]
            if (subset.length === 1 && event.id.startsWith("shock-")) {
                // Attribute defense modifiers carry over exactly once. Release-only
                // modifiers never apply to ordinary Shock, and Disorder applies to neither.
                const matchesTarget = !settlementType || settlementType === "attribute"
                    || (settlementType === "release" && event.settlementType === "release")
                const matchesEvent = requirement.eventDamageKind !== "direct" && requirement.eventStunned === event.stunned
                const ignore = matchesTarget && matchesEvent ? 0.35 : 0
                const actual = fullCond.damage.events[0]
                assert.ok(actual.finalDamage > 0, event.id)
                approx(actual.multipliers.defense, 794 / (794 + 952.8 * (1 - ignore)),
                    `${settlementType ?? "default"} ${JSON.stringify(requirement)} ${event.id} defense`)
            }
            const prepCond = createInCombatPanelCalculator(condCatalog, condInput)
            const statTotals = new Map([["hpFlat", 2200], ["energyRegen", 60]])
            const setCounts = new Map([["swing_jazz", 2]])
            const compiledCond = prepCond.scoreOnlyFromSummary(statTotals, setCounts)
            const statIds = ["hpFlat", "energyRegen"]
            const statValues = Float64Array.from([2200, 60])
            const setIds = ["swing_jazz"]
            const setIndexById = new Map([["swing_jazz", 0]])
            const setCountValues = Int16Array.from([2])
            const denseCond = prepCond.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
            const denseScoreCond = denseCond.scoreDense(statValues, setCountValues)
            const fixedCond = denseCond.compileForSetCounts(setCountValues)
            const objCond = fixedCond.scoreObjectiveScalar(statValues)
            const combCond = fixedCond.scoreCombinedScalar(statValues)
            const tag = `${condAgent.id}[${subset.map(e => e.id).join("+")}]`
            approx(compiledCond.finalDamage, fullCond.damage.totalFinalDamage, `${tag} compiled parity`)
            approx(denseScoreCond.finalDamage, fullCond.damage.totalFinalDamage, `${tag} dense parity`)
            approx(objCond.finalDamage, fullCond.damage.totalFinalDamage, `${tag} scoreObjectiveScalar parity`)
            approx(combCond.finalDamage, fullCond.damage.totalFinalDamage, `${tag} scoreCombinedScalar parity`)
        }
    }
}

// In-combat critDmg -> skill-targeted critDmg (e.g. Soldier 0 - Anby followUp critDmg conversion)
{
    const baseAgent = structuredClone(catalog.agents.find(a => a.id === "orphie_magusa"))
    baseAgent.id = "synthetic_critdmg_followup_agent"
    baseAgent.name = { zhCN: "合成暴伤追击测试角色" }
    baseAgent.coreSkill = {
        defaultLevel: "F",
        maxLevel: "F",
        levels: ["A", "B", "C", "D", "E", "F"].map((level, i) => ({
            level,
            label: `强化${level}`,
            stats: i % 2 === 0
                ? [{ stat: "critRate", value: 4.8, mode: "flat", target: "panel" }]
                : [{ stat: "atkBase", value: 25, mode: "flat", target: "base" }],
            skillLevelBonuses: [{ skill: "corePassive", value: 1 }],
        })),
        corePassiveScaling: {
            defaultLevelAtCoreSkill: "F",
            levels: [0.15, 0.175, 0.2, 0.225, 0.25, 0.275, 0.3].map((r, i) => ({ level: i, followUpCritDmgRatio: r })),
        },
    }
    baseAgent.potentialVision = {
        name: { zhCN: "合成潜能" },
        defaultLevel: 6,
        maxLevel: 6,
        mechanicUnlockLevel: 1,
        scaling: {
            name: { zhCN: "合成潜能成长" },
            levels: [0, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05].map((b, i) => ({ level: i, potentialRatio: b })),
        },
    }
    baseAgent.combatBuffs = {
        corePassive: {
            name: { zhCN: "合成暴伤转换" },
            scope: "inCombat",
            effects: [
                {
                    id: "syn_cd_to_fu_cd",
                    type: "formula",
                    stat: "critDmg",
                    mode: "flat",
                    target: { kind: "skill", skillTargets: [{ kind: "skillTag", skillTag: "followUp" }] },
                    source: { kind: "inCombatStat", stat: "critDmg", variable: "x", unit: "storedPercent", label: { zhCN: "局内暴击伤害" } },
                    formula: {
                        expression: "max(x, 0) * (baseRatio + potentialRatio)",
                        valueUnit: "storedPercent",
                        parameters: { baseRatio: 0.15, potentialRatio: 0 },
                        parameterSources: {
                            baseRatio: { kind: "corePassiveScaling", field: "followUpCritDmgRatio" },
                            potentialRatio: { kind: "potentialVisionScaling", field: "potentialRatio" },
                        },
                    },
                    coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                },
            ],
            buffModifiers: [],
        },
        additionalAbility: null,
        cinemaBuffs: [],
        skillBuffs: [],
    }
    const baseSkills = structuredClone(catalog.agentSkillsMap.get("orphie_magusa"))
    baseSkills.id = baseAgent.id
    baseSkills.agentId = baseAgent.id
    const synCatalog = {
        ...catalog,
        agents: [...catalog.agents, baseAgent],
        agentsMap: new Map([...catalog.agentsMap, [baseAgent.id, baseAgent]]),
        agentSkills: [...catalog.agentSkills, baseSkills],
        agentSkillsMap: new Map([...catalog.agentSkillsMap, [baseSkills.id, baseSkills]]),
    }
    const synDrives = [
        { id: "cd4", setId: "shadow_harmony", partition: 4, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "critDmg", value: 48 }, subStats: [] },
    ]
    const makeEvs = () => [
        { id: "ev-fu", kind: "direct", damageElement: "electric", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: baseAgent.id, categoryId: "basic", moveId: "basic_flame_blade", rowId: "damage", level: 12 } },
        { id: "ev-nonfu", kind: "direct", damageElement: "electric", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: baseAgent.id, categoryId: "basic", moveId: "basic_high_pressure_flamethrower", rowId: "hit_5", level: 12 } },
    ]
    for (const [potentialLevel, expectedRatio] of [[0, 0.30], [6, 0.35]]) {
        const synInput = {
            agentId: baseAgent.id,
            coreSkillLevel: "F",
            potentialLevel,
            wEngineId: "zzz_wiki_1197",
            wEngineModificationLevel: 1,
            driveDiscs: synDrives,
            combatBuffs: {
                activeBuffIds: [`agent:${baseAgent.id}.corePassive`, "wEngine:zzz_wiki_1197.self"],
            },
            damage: {
                agentLevel: 60,
                selectedEventId: "ev-fu",
                events: makeEvs(),
                target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { electric: 0, fire: 0 } },
            },
        }
        const full = calculateInCombatPanel(synCatalog, synInput)
        // Base 50% + W-Engine adv 48% + Disc4 48% + W-Engine in-combat (30% + 3*10%) = 206% -> NOT mutated by followUp critDmg
        approx(full.inCombat.panel.critDmg, 2.06, `P${potentialLevel} global in-combat critDmg stays 206% (no feedback loop)`)
        const fuEv = full.damage.events.find(e => e.id === "ev-fu")
        const nonFuEv = full.damage.events.find(e => e.id === "ev-nonfu")
        approx(fuEv.multipliers.critDmg, 2.06 * (1 + expectedRatio), `P${potentialLevel} followUp gets +${expectedRatio * 100}% of 206%`)
        approx(nonFuEv.multipliers.critDmg, 2.06, `P${potentialLevel} non-followUp excluded`)

        const prep = createInCombatPanelCalculator(synCatalog, synInput)
        const statTotals = new Map([["critDmg", 48]])
        const setCounts = new Map([["shadow_harmony", 1]])
        const compiled = prep.scoreOnlyFromSummary(statTotals, setCounts)
        const dense = prep.compileDensePanelScoreTarget({ statIds: ["critDmg"], setIds: ["shadow_harmony"], setIndexById: new Map([["shadow_harmony", 0]]) })
        const fixed = dense.compileForSetCounts(Int16Array.from([1]))
        approx(compiled.finalDamage, full.damage.totalFinalDamage, `P${potentialLevel} compiled parity`)
        approx(dense.scoreDense(Float64Array.from([48]), Int16Array.from([1])).finalDamage, full.damage.totalFinalDamage, `P${potentialLevel} dense parity`)
        approx(fixed.scoreObjectiveScalar(Float64Array.from([48])).finalDamage, full.damage.totalFinalDamage, `P${potentialLevel} scoreObjectiveScalar parity`)
        approx(fixed.scoreCombinedScalar(Float64Array.from([48])).finalDamage, full.damage.totalFinalDamage, `P${potentialLevel} scoreCombinedScalar parity`)
    }

    // Regression (P1 #1): inCombatStat critDmg -> default dmgBonus must evaluate critDmg (not anomalyProficiency)
    // across normal, dense, scoreObjectiveScalar, scoreCombinedScalar, and strict optimizer Top-10 pruning.
    const defaultDmgAgent = structuredClone(baseAgent)
    defaultDmgAgent.id = "synthetic_critdmg_to_default_dmg"
    defaultDmgAgent.combatBuffs.corePassive.effects = [
        {
            id: "syn_cd_to_default_dmg",
            type: "formula",
            scope: "inCombat",
            stat: "dmgBonus",
            mode: "flat",
            target: { kind: "default" },
            source: { kind: "inCombatStat", stat: "critDmg", variable: "x", unit: "storedPercent", label: { zhCN: "局内暴伤" } },
            formula: {
                expression: "max(x - 180, 0) * 2",
                valueUnit: "storedPercent",
                parameters: {},
            },
            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
    ]
    const defaultDmgSkills = structuredClone(baseSkills)
    defaultDmgSkills.id = defaultDmgAgent.id
    defaultDmgSkills.agentId = defaultDmgAgent.id
    const defaultDmgCatalog = {
        ...synCatalog,
        agents: [...synCatalog.agents, defaultDmgAgent],
        agentsMap: new Map([...synCatalog.agentsMap, [defaultDmgAgent.id, defaultDmgAgent]]),
        agentSkills: [...synCatalog.agentSkills, defaultDmgSkills],
        agentSkillsMap: new Map([...synCatalog.agentSkillsMap, [defaultDmgSkills.id, defaultDmgSkills]]),
    }
    const defaultDmgInput = {
        agentId: defaultDmgAgent.id,
        coreSkillLevel: "F",
        potentialLevel: 6,
        wEngineId: "zzz_wiki_1197",
        wEngineModificationLevel: 1,
        driveDiscs: synDrives,
        combatBuffs: { activeBuffIds: [`agent:${defaultDmgAgent.id}.corePassive`, "wEngine:zzz_wiki_1197.self"] },
        damage: {
            agentLevel: 60,
            selectedEventId: "ev-fu",
            events: [
                { id: "ev-fu", kind: "direct", damageElement: "electric", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: defaultDmgAgent.id, categoryId: "basic", moveId: "basic_flame_blade", rowId: "damage", level: 12 } },
            ],
            target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { electric: 0, fire: 0 } },
        },
    }
    const defaultDmgFull = calculateInCombatPanel(defaultDmgCatalog, defaultDmgInput)
    const defaultDmgPrep = createInCombatPanelCalculator(defaultDmgCatalog, defaultDmgInput)
    const defaultDmgDense = defaultDmgPrep.compileDensePanelScoreTarget({
        statIds: ["critDmg"],
        setIds: ["shadow_harmony"],
        setIndexById: new Map([["shadow_harmony", 0]]),
    })
    const defaultDmgFixed = defaultDmgDense.compileForSetCounts(Int16Array.from([1]))
    approx(defaultDmgFixed.scoreObjectiveScalar(Float64Array.from([48])).finalDamage, defaultDmgFull.damage.totalFinalDamage, "critDmg->default dmgBonus scoreObjectiveScalar parity")
    approx(defaultDmgFixed.scoreCombinedScalar(Float64Array.from([48])).finalDamage, defaultDmgFull.damage.totalFinalDamage, "critDmg->default dmgBonus scoreCombinedScalar parity")
    // Super-bound with +100% critDmg suffix MUST strictly exceed +48% leaf
    const suffixUpper = defaultDmgFixed.scoreObjectiveScalar(Float64Array.from([48]), Float64Array.from([100])).finalDamage
    const leafAt148 = defaultDmgFixed.scoreObjectiveScalar(Float64Array.from([148])).finalDamage
    assert.ok(suffixUpper + 1e-6 >= leafAt148, `critDmg->default dmgBonus super-bound ${suffixUpper} must bound leaf ${leafAt148}`)

    // Also verify pure-anomaly combined kernel sets needsCrit when dynamic formula reads critDmg
    const anomalyCritDmgInput = {
        ...defaultDmgInput,
        damage: {
            agentLevel: 60,
            selectedEventId: "ev-shock",
            events: [
                { id: "ev-shock", kind: "anomaly", settlementType: "attribute", anomalyEffect: "shock", anomalyVariant: "normal", procCount: 4, count: 1, stunned: true, critMode: "expected" },
            ],
            target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { electric: 0 } },
        },
    }
    const anomalyFull = calculateInCombatPanel(defaultDmgCatalog, anomalyCritDmgInput)
    const anomalyPrep = createInCombatPanelCalculator(defaultDmgCatalog, anomalyCritDmgInput)
    const anomalyDense = anomalyPrep.compileDensePanelScoreTarget({
        statIds: ["critDmg"],
        setIds: ["shadow_harmony"],
        setIndexById: new Map([["shadow_harmony", 0]]),
    })
    const anomalyFixed = anomalyDense.compileForSetCounts(Int16Array.from([1]))
    approx(anomalyFixed.scoreCombinedScalar(Float64Array.from([48])).finalDamage, anomalyFull.damage.totalFinalDamage, "pure-anomaly critDmg->default dmgBonus combined kernel needsCrit parity")

    // Regression (P2 #5): default dmgBonus dynamic formula with requirement.eventStunned=true
    // must act as an event modifier (stunned event gets bonus, non-stunned event does NOT) across all kernels.
    const stunnedDmgAgent = structuredClone(defaultDmgAgent)
    stunnedDmgAgent.id = "synthetic_stunned_default_dmg"
    stunnedDmgAgent.combatBuffs.corePassive.effects[0].requirement = { eventStunned: true }
    const stunnedSkills = structuredClone(baseSkills)
    stunnedSkills.id = stunnedDmgAgent.id
    stunnedSkills.agentId = stunnedDmgAgent.id
    const stunnedCatalog = {
        ...defaultDmgCatalog,
        agents: [...defaultDmgCatalog.agents, stunnedDmgAgent],
        agentsMap: new Map([...defaultDmgCatalog.agentsMap, [stunnedDmgAgent.id, stunnedDmgAgent]]),
        agentSkills: [...defaultDmgCatalog.agentSkills, stunnedSkills],
        agentSkillsMap: new Map([...defaultDmgCatalog.agentSkillsMap, [stunnedSkills.id, stunnedSkills]]),
    }
    const stunnedInput = {
        ...defaultDmgInput,
        agentId: stunnedDmgAgent.id,
        combatBuffs: { activeBuffIds: [`agent:${stunnedDmgAgent.id}.corePassive`, "wEngine:zzz_wiki_1197.self"] },
        damage: {
            agentLevel: 60,
            selectedEventId: "ev-stun",
            events: [
                { id: "ev-stun", kind: "direct", damageElement: "electric", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: stunnedDmgAgent.id, categoryId: "basic", moveId: "basic_flame_blade", rowId: "damage", level: 12 } },
                { id: "ev-nonstun", kind: "direct", damageElement: "electric", skillMultiplier: 1000, count: 1, stunned: false, critMode: "expected", skillRef: { agentSkillId: stunnedDmgAgent.id, categoryId: "basic", moveId: "basic_flame_blade", rowId: "damage", level: 12 } },
            ],
            target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { electric: 0, fire: 0 } },
        },
    }
    const stunnedFull = calculateInCombatPanel(stunnedCatalog, stunnedInput)
    const evStun = stunnedFull.damage.events.find(e => e.id === "ev-stun")
    const evNonStun = stunnedFull.damage.events.find(e => e.id === "ev-nonstun")
    approx(evStun.multipliers.directDamageBonus, 0.52, "eventStunned=true dynamic dmgBonus must apply +52% to stunned event")
    approx(evNonStun.multipliers.directDamageBonus, 0, "eventStunned=true dynamic dmgBonus must not apply to non-stunned event")
    approx(stunnedFull.inCombat.panel.dmgBonus, 0, "eventStunned=true dynamic dmgBonus must not leak into global panel dmgBonus")
    const stunnedPrep = createInCombatPanelCalculator(stunnedCatalog, stunnedInput)
    const stunnedDense = stunnedPrep.compileDensePanelScoreTarget({
        statIds: ["critDmg"],
        setIds: ["shadow_harmony"],
        setIndexById: new Map([["shadow_harmony", 0]]),
    })
    const stunnedFixed = stunnedDense.compileForSetCounts(Int16Array.from([1]))
    approx(stunnedDense.scoreDense(Float64Array.from([48]), Int16Array.from([1])).finalDamage, stunnedFull.damage.totalFinalDamage, "eventStunned dynamic dmgBonus dense parity")
    approx(stunnedFixed.scoreObjectiveScalar(Float64Array.from([48])).finalDamage, stunnedFull.damage.totalFinalDamage, "eventStunned dynamic dmgBonus scoreObjectiveScalar parity")
    approx(stunnedFixed.scoreCombinedScalar(Float64Array.from([48])).finalDamage, stunnedFull.damage.totalFinalDamage, "eventStunned dynamic dmgBonus scoreCombinedScalar parity")

    // Same strike in the direct and mixed kernels. The extra Shock is never a follow-up.
    for (const [label, strike, applies] of [
        ["hit", makeEvs()[0], true],
        ["not stunned", { ...makeEvs()[0], stunned: false }, false],
        ["other tag", makeEvs()[1], false],
        ["other element", { ...makeEvs()[0], damageElement: "fire" }, false],
    ]) {
        const rule = stunnedDmgAgent.combatBuffs.corePassive.effects[0]
        rule.target = { kind: "skill", skillTargets: [{ kind: "skillTag", skillTag: "followUp" }] }
        rule.appliesTo = { elements: ["electric"] }
        const direct = { ...strike, skillRef: { ...strike.skillRef, agentSkillId: stunnedDmgAgent.id } }
        const shock = { id: "shock", kind: "anomaly", settlementType: "attribute", anomalyEffect: "shock", count: 1, stunned: true }
        for (const events of [[direct], [direct, shock]]) {
            const tag = label + "/" + events.length
            const input = { ...stunnedInput, damage: { ...stunnedInput.damage, selectedEventId: direct.id, events } }
            const off = { ...input, combatBuffs: { activeBuffIds: ["wEngine:zzz_wiki_1197.self"] } }
            const baseline = calculateInCombatPanel(stunnedCatalog, off)
            const full = calculateInCombatPanel(stunnedCatalog, input)
            const bonus = applies ? (206 - 180) * 2 / 100 : 0
            const base = baseline.damage.events[0]
            const delta = base.finalDamage * bonus / base.multipliers.dmg
            approx(full.inCombat.panel.dmgBonus, 0, tag + " global bonus")
            approx(full.inCombat.panel.critDmg, 2.06, tag + " global crit damage")
            approx(full.damage.events[0].multipliers.directDamageBonus, bonus, tag + " modifier")
            approx(full.damage.events[0].finalDamage - base.finalDamage, delta, tag + " strike")
            if (events.length > 1) {
                assert.ok(baseline.damage.events[1].finalDamage > 0, tag + " requires a damaging Shock")
                approx(full.damage.events[1].finalDamage, baseline.damage.events[1].finalDamage, tag + " excluded")
            }
            const expected = baseline.damage.totalFinalDamage + delta
            approx(full.damage.totalFinalDamage, expected, tag + " whitebox")
            const prep = createInCombatPanelCalculator(stunnedCatalog, input)
            const stats = new Map([["critDmg", 48]])
            const sets = new Map([["shadow_harmony", 1]])
            const index = new Map([["shadow_harmony", 0]])
            const values = Float64Array.of(48)
            const counts = Int16Array.of(1)
            const dense = prep.compileDensePanelScoreTarget({ statIds: [...stats.keys()], setIds: [...sets.keys()], setIndexById: index })
            const fixed = dense.compileForSetCounts(counts)
            assert.equal(typeof fixed.scoreObjectiveScalar, "function", tag)
            for (const score of [
                prep.scoreOnlyFromSummaryLegacy(stats, sets), prep.scoreOnlyFromSummary(stats, sets),
                prep.scoreOnlyFromIndexedSummary(values, [...stats.keys()], counts, [...sets.keys()], index),
                dense.scoreDense(values, counts), fixed.scoreScalar(values),
                fixed.scoreObjectiveScalar(values), fixed.scoreCombinedScalar(values),
            ]) approx(score.finalDamage, expected, tag + " score")
        }
    }
}

// ST06 independent counter-example: single-sided max bound (12956 HP, max 10000, x * 0.02 => 200, NOT 259.12)
{
    const maxOnlyCatalog = cloneCatalog(catalog)
    const maxOnlyBuff = {
        id: "test.st06.max_only_hp_to_atk",
        name: { zhCN: "ST06 仅上限反例" },
        description: { zhCN: "验证仅填来源上限时的公式夹紧" },
        sourceType: "teammate",
        scope: "inCombat",
        effects: [
            {
                id: "hp_max_only",
                type: "formula",
                scope: "inCombat",
                stat: "atkFlat",
                mode: "flat",
                target: { kind: "default" },
                source: {
                    kind: "outOfCombatStat",
                    stat: "hp",
                    unit: "storedValue",
                    variable: "x",
                    label: { zhCN: "局外生命值" },
                    max: 10000,
                },
                formula: {
                    expression: "x * 0.02",
                    valueUnit: "storedValue",
                },
            },
        ],
    }
    const maxOnlyValidation = validateMaintenanceItem("teammate-buffs", maxOnlyBuff, {
        agents: maxOnlyCatalog.agents,
        agentSkills: maxOnlyCatalog.agentSkills,
    })
    assert.equal(maxOnlyValidation.ok, true, `max-only formula should pass maintenance validation: ${maxOnlyValidation.errors.join("; ")}`)
    maxOnlyCatalog.combatBuffs.push(maxOnlyBuff)
    const baseHp = calculateInCombatPanel(maxOnlyCatalog, {
        ...input,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [] },
    }).outOfCombat.panel.hp
    const targetHp = 12956
    const maxOnlyInput = {
        ...input,
        driveDiscs: [{
            id: "st06-hp-disc",
            setId: "woodpecker_electro",
            partition: 1,
            rarity: "S",
            level: 15,
            mainStat: { stat: "hpFlat", value: targetHp - baseHp },
            subStats: [],
        }],
        combatBuffs: {
            activeBuffIds: ["test.st06.max_only_hp_to_atk"],
        },
    }
    const maxOnlyResult = calculateInCombatPanel(maxOnlyCatalog, maxOnlyInput)
    approx(maxOnlyResult.outOfCombat.panel.hp, 12956, "ST06 setup out-of-combat HP should be 12956")
    const resolvedRule = maxOnlyResult.inCombat.activeEffects[0].resolvedStats[0]
    approx(resolvedRule.rawSourceValue, 12956, "ST06 rawSourceValue")
    approx(resolvedRule.sourceValue, 10000, "ST06 clamped sourceValue with max-only=10000")
    approx(resolvedRule.value, 200, "ST06 max-only formula value (10000 * 0.02 = 200, not 259.12)")

    // Preview (storedEffectRuleText) must agree with resolveEffectRule for outOfCombatStat max-only
    const previewMaxOnly = storedEffectRuleText(
        maxOnlyBuff.effects[0],
        defaultRuntimeForBuff(maxOnlyBuff),
        maxOnlyBuff,
        { agents: maxOnlyCatalog.agents, agentSkills: maxOnlyCatalog.agentSkills },
        { outOfCombatPanel: maxOnlyResult.outOfCombat.panel },
    )
    assert.match(previewMaxOnly, /\+200\b/u, `ST06 outOfCombat preview must show +200, got: ${previewMaxOnly}`)

    // Compiled / dense / fixed scalar / whitebox parity for max-only, min-only, explicit 0, dual-sided, integer
    const makeOocFormulaCase = (id, source, expression = "x * 0.02", valueUnit = "storedValue") => ({
        id,
        name: { zhCN: id },
        description: { zhCN: "ST07/ST08 test" },
        sourceType: "teammate",
        scope: "inCombat",
        effects: [{
            id: `${id}_rule`,
            type: "formula",
            scope: "inCombat",
            stat: "atkFlat",
            mode: "flat",
            target: { kind: "default" },
            source: {
                kind: "outOfCombatStat",
                stat: "hp",
                unit: "storedValue",
                variable: "x",
                label: { zhCN: "局外生命值" },
                ...source,
            },
            formula: { expression, valueUnit },
        }],
    })
    const oocCases = [
        ["max-only", { max: 10000 }, 10000, 200, true],
        ["min-only-below", { min: 15000 }, 15000, 300, true],
        ["min-only-above", { min: 10000 }, 12956, 259.12, true],
        ["dual-below", { min: 15000, max: 20000 }, 15000, 300, true],
        ["dual-inside", { min: 10000, max: 20000 }, 12956, 259.12, true],
        ["dual-above", { min: 5000, max: 10000 }, 10000, 200, true],
        ["explicit-max-zero", { max: 0 }, 0, 0, true],
        ["explicit-min-zero", { min: 0 }, 12956, 259.12, true],
        ["null-min-with-max", { min: null, max: 10000 }, 10000, 200, false],
        ["empty-min-with-max", { min: "", max: 10000 }, 10000, 200, false],
        ["null-max-with-min", { min: 10000, max: null }, 12956, 259.12, false],
        ["integer-clamp", { max: 10000, integer: true }, 10000, 200, true],
    ]
    const baseDisc = {
        id: "st06-hp-disc",
        setId: "woodpecker_electro",
        partition: 1,
        rarity: "S",
        level: 15,
        mainStat: { stat: "hpFlat", value: targetHp - baseHp },
        subStats: [],
    }
    for (const [label, source, expectedSrc, expectedVal, expectCompiled] of oocCases) {
        const buff = makeOocFormulaCase(`test.st07.${label}`, source)
        const validation = validateMaintenanceItem("teammate-buffs", buff, {
            agents: maxOnlyCatalog.agents,
            agentSkills: maxOnlyCatalog.agentSkills,
        })
        assert.equal(validation.ok, true, `ST07 maintenance validation [${label}]: ${validation.errors.join("; ")}`)

        const compiled = compileMonotonicOutOfCombatFormula(buff.effects[0])
        assert.equal(Boolean(compiled), expectCompiled, `ST07 compileMonotonicOutOfCombatFormula [${label}]`)
        if (compiled) {
            approx(compiled.evaluate(12956, 0), expectedVal, `ST07 compiled [${label}] boundDir=0`)
            assert.ok(compiled.evaluate(12956, 1) >= compiled.evaluate(12956, 0) - 1e-12, `ST07 compiled [${label}] upper >= exact`)
            assert.ok(compiled.evaluate(12956, -1) <= compiled.evaluate(12956, 0) + 1e-12, `ST07 compiled [${label}] lower <= exact`)
        }

        const cat = cloneCatalog(catalog)
        cat.combatBuffs.push(buff)
        const caseInput = {
            ...input,
            driveDiscs: [baseDisc],
            combatBuffs: { activeBuffIds: [buff.id] },
        }
        const full = calculateInCombatPanel(cat, caseInput)
        const resolved = full.inCombat.activeEffects[0].resolvedStats[0]
        approx(resolved.sourceValue, expectedSrc, `ST07 resolveEffectRule sourceValue [${label}]`)
        approx(resolved.value, expectedVal, `ST07 resolveEffectRule value [${label}]`)

        const preview = storedEffectRuleText(
            buff.effects[0],
            defaultRuntimeForBuff(buff),
            buff,
            { agents: cat.agents, agentSkills: cat.agentSkills },
            { outOfCombatPanel: full.outOfCombat.panel },
        )
        assert.ok(preview.includes(`+${Number(expectedVal.toFixed(2))}`) || preview.includes(`+${expectedVal}`), `ST07 preview [${label}] should contain +${expectedVal}, got: ${preview}`)

        const prep = createInCombatPanelCalculator(cat, caseInput)
        const stats = new Map([["hpFlat", targetHp - baseHp]])
        const sets = new Map([["woodpecker_electro", 1]])
        const index = new Map([["woodpecker_electro", 0]])
        const values = Float64Array.of(targetHp - baseHp)
        const counts = Int16Array.of(1)
        const scorePaths = [
            ["legacy", prep.scoreOnlyFromSummaryLegacy(stats, sets)],
            ["summary", prep.scoreOnlyFromSummary(stats, sets)],
            ["indexed", prep.scoreOnlyFromIndexedSummary(values, ["hpFlat"], counts, ["woodpecker_electro"], index)],
        ]
        const dense = prep.compileDensePanelScoreTarget({ statIds: ["hpFlat"], setIds: ["woodpecker_electro"], setIndexById: index })
        if (expectCompiled) {
            assert.ok(dense, `ST08 dense compiler should compile [${label}]`)
            const fixed = dense.compileForSetCounts(counts)
            scorePaths.push(
                ["dense", dense.scoreDense(values, counts)],
                ["scalar", fixed.scoreScalar(values)],
                ["objective", fixed.scoreObjectiveScalar(values)],
                ["combined", fixed.scoreCombinedScalar(values)],
            )
        } else {
            assert.equal(dense, null, `ST08 dense compiler should fail closed on null/empty bound [${label}]`)
        }
        for (const [k, score] of scorePaths) {
            approx(score.finalDamage, full.damage.totalFinalDamage, `ST08 parity [${label}/${k}]`)
        }
    }

    // ST07: maintenanceValidation allows outOfCombatStat with min > 0 and no defaultValue, rejects declared defaultValue < min
    assert.equal(
        validateMaintenanceItem("teammate-buffs", makeOocFormulaCase("test.st07.min_only_no_default", { min: 100 }), {
            agents: maxOnlyCatalog.agents,
            agentSkills: maxOnlyCatalog.agentSkills,
        }).ok,
        true,
        "outOfCombatStat formula with min=100 and no defaultValue should pass validation",
    )
    assert.equal(
        validateMaintenanceItem("teammate-buffs", makeOocFormulaCase("test.st07.min_bad_default", { min: 100, defaultValue: 50 }), {
            agents: maxOnlyCatalog.agents,
            agentSkills: maxOnlyCatalog.agentSkills,
        }).ok,
        false,
        "outOfCombatStat formula with declared defaultValue=50 < min=100 should fail validation",
    )

    // ST07: storedPercent unit + integer rounding + directed rounding + compileInitialMasteryAnomalyCritFormula bounds
    approx(applyFormulaSourceBounds(1.4999999999999, null, null, true, 1), 2, "integer directed round +1 at 1.5-eps")
    approx(applyFormulaSourceBounds(1.5000000000001, null, null, true, -1), 1, "integer directed round -1 at 1.5+eps")
    approx(applyFormulaSourceBounds(12956, null, 10000, false, 1), 10000, "upper bound rounding never exceeds max")
    approx(applyFormulaSourceBounds(500, 1000, null, false, -1), 1000, "lower bound rounding never drops below min")
    approx(applyFormulaSourceBounds(100, 0, null, false, 0), 100, "explicit min=0 keeps 100")
    approx(applyFormulaSourceBounds(-5, 0, null, false, 0), 0, "explicit min=0 clamps -5 to 0")
    approx(applyFormulaSourceBounds(5, null, 0, false, 0), 0, "explicit max=0 clamps 5 to 0")
    approx(applyFormulaSourceBounds(-5, null, 0, false, 0), -5, "explicit max=0 keeps -5")

    const pctRule = {
        type: "formula",
        scope: "inCombat",
        stat: "atkFlat",
        source: { kind: "outOfCombatStat", stat: "penRatio", unit: "storedPercent", max: 72, integer: true },
        formula: { expression: "x * 10", valueUnit: "storedValue" },
    }
    const pctCompiled = compileMonotonicOutOfCombatFormula(pctRule)
    assert.ok(pctCompiled, "storedPercent rule with max=72 and integer=true compiles")
    approx(pctCompiled.evaluate(0.716, 0), 720, "storedPercent 0.716 -> 71.6 -> round 72 -> 720")
    approx(pctCompiled.evaluate(0.85, 0), 720, "storedPercent 0.85 -> 85 -> clamp max 72 -> 720")

    const anomalyCritBoundedRule = {
        type: "formula",
        scope: "inCombat",
        stat: "anomalyCritRate",
        mode: "flat",
        target: { kind: "anomaly", settlementTypes: ["attribute", "release"] },
        source: { kind: "outOfCombatStat", stat: "anomalyMastery", unit: "storedValue", max: 180 },
        formula: { expression: "clamp(10 + max(x - 100, 0) * 0.5, 0, 100)", valueUnit: "storedPercent" },
    }
    const anomalyCritFn = compileInitialMasteryAnomalyCritFormula(anomalyCritBoundedRule)
    assert.ok(anomalyCritFn, "bounded initialMasteryAnomalyCrit rule compiles")
    approx(anomalyCritFn(250, 0), 0.5, "compileInitialMasteryAnomalyCritFormula honors source.max=180 => (10 + 40)/100 = 0.5")
    assert.equal(
        compileInitialMasteryAnomalyCritFormula({
            ...anomalyCritBoundedRule,
            source: { ...anomalyCritBoundedRule.source, max: false },
        }),
        null,
        "compileInitialMasteryAnomalyCritFormula rejects boolean max",
    )

    // ST07: runtime preview & normalizeRuntimeForBuff must not coerce null/"" to 0 or break max-only
    const runtimeBuff = {
        id: "test.st07.runtime_bounds",
        name: { zhCN: "运行时单边边界" },
        description: { zhCN: "测试" },
        sourceType: "teammate",
        scope: "inCombat",
        effects: [
            {
                id: "rt_max_only",
                type: "formula",
                stat: "atkFlat",
                mode: "flat",
                source: { label: { zhCN: "来源" }, defaultValue: 5000, min: null, max: 10000, integer: true },
                formula: { expression: "x * 0.02", valueUnit: "storedValue" },
            },
            {
                id: "rt_min_only",
                type: "formula",
                stat: "atkFlat",
                mode: "flat",
                source: { label: { zhCN: "来源2" }, defaultValue: 5000, min: 1000, max: null, integer: true },
                formula: { expression: "x * 0.02", valueUnit: "storedValue" },
            },
        ],
    }
    assert.equal(runtimeSourceConfigForRule(runtimeBuff.effects[0]).min, null, "runtimeSourceConfigForRule min: null stays null")
    assert.equal(runtimeSourceConfigForRule(runtimeBuff.effects[0]).max, 10000, "runtimeSourceConfigForRule max stays 10000")
    assert.equal(runtimeSourceConfigForRule(runtimeBuff.effects[1]).min, 1000, "runtimeSourceConfigForRule min stays 1000")
    assert.equal(runtimeSourceConfigForRule(runtimeBuff.effects[1]).max, null, "runtimeSourceConfigForRule max: null stays null")
    const rtNorm = normalizeRuntimeForBuff(runtimeBuff, {
        effects: { rt_max_only: { sourceValue: 12956 }, rt_min_only: { sourceValue: 5000 } },
    })
    assert.equal(rtNorm.effects.rt_max_only.sourceValue, 10000, "normalizeRuntimeForBuff clamps max-only integer to 10000")
    assert.equal(rtNorm.effects.rt_min_only.sourceValue, 5000, "normalizeRuntimeForBuff min-only max:null must not coerce to 0")
    const rtPreview = storedEffectRuleText(runtimeBuff.effects[0], rtNorm, runtimeBuff, { agents: [], agentSkills: [] })
    assert.match(rtPreview, /\+200\b/u, `runtime max-only preview must show +200, got: ${rtPreview}`)
    const rtZeroNorm = normalizeRuntimeForBuff(runtimeBuff, {
        effects: { rt_max_only: { sourceValue: 0 }, rt_min_only: { sourceValue: 0 } },
    })
    assert.equal(rtZeroNorm.effects.rt_max_only.sourceValue, 0, "explicit runtime sourceValue=0 must override defaultValue=5000")
    const rtZeroPreview = storedEffectRuleText(runtimeBuff.effects[0], rtZeroNorm, runtimeBuff, { agents: [], agentSkills: [] })
    assert.match(rtZeroPreview, /\+0\b/u, `runtime explicit zero preview must show +0, got: ${rtZeroPreview}`)

    // R14 compatibility: manual/runtime fractional integer rawSourceValue & rule.defaultSourceValue fallback diff
    const rtCompatBuff = {
        id: "test.r14.runtime_compat",
        name: { zhCN: "R14 运行时兼容" },
        description: { zhCN: "测试" },
        sourceType: "teammate",
        scope: "inCombat",
        effects: [
            {
                id: "rt_round_cap",
                type: "formula",
                stat: "atkFlat",
                mode: "flat",
                source: { label: { zhCN: "来源" }, defaultValue: 1000, max: 2800, integer: true },
                formula: { expression: "x * 0.1", valueUnit: "storedValue" },
            },
            {
                id: "rt_rule_default_only",
                type: "formula",
                stat: "atkFlat",
                mode: "flat",
                defaultSourceValue: 300,
                source: { label: { zhCN: "旧来源" } },
                formula: { expression: "x * 2", valueUnit: "storedValue" },
            },
        ],
    }
    const rtCompatCat = cloneCatalog(catalog)
    rtCompatCat.combatBuffs.push(rtCompatBuff)
    const rtCompatRes = calculateInCombatPanel(rtCompatCat, {
        ...input,
        combatBuffs: {
            activeBuffIds: [rtCompatBuff.id],
            runtimeInputs: {
                [rtCompatBuff.id]: {
                    effects: { rt_round_cap: { sourceValue: 2851.6 } },
                },
            },
        },
    })
    const rtRoundResolved = rtCompatRes.inCombat.activeEffects[0].resolvedStats.find(s => s.id === "rt_round_cap")
    assert.equal(rtRoundResolved.rawSourceValue, 2852, "R14 runtime rawSourceValue rounds before clamping (2851.6 -> 2852)")
    assert.equal(rtRoundResolved.sourceValue, 2800, "R14 runtime sourceValue clamps rounded 2852 to max=2800")
    approx(rtRoundResolved.value, 280, "R14 runtime rounded+clamped value")
    const rtDefaultOnlyResolved = rtCompatRes.inCombat.activeEffects[0].resolvedStats.find(s => s.id === "rt_rule_default_only")
    assert.equal(rtDefaultOnlyResolved.rawSourceValue, 300, "R14 calc falls back to rule.defaultSourceValue=300")
    approx(rtDefaultOnlyResolved.value, 600, "R14 calc value with rule.defaultSourceValue=300")
    const rtDefaultOnlyPreview = storedEffectRuleText(
        rtCompatBuff.effects[1],
        { effects: {} },
        rtCompatBuff,
        { agents: [], agentSkills: [] },
    )
    assert.match(rtDefaultOnlyPreview, /\+0\b/u, `R14 preview keeps fallback without rule.defaultSourceValue (+0), got: ${rtDefaultOnlyPreview}`)

    // ST07: illegal bounds (boolean, empty array, array, object, NaN, Infinity, min > max) must be rejected
    for (const badBound of [true, false, [], [100], {}, NaN, Infinity, -Infinity, "abc"]) {
        const parsed = parseFormulaSourceBound(badBound)
        assert.equal(parsed.valid, false, `parseFormulaSourceBound must reject ${JSON.stringify(badBound)}`)
        const badBuff = makeOocFormulaCase("test.st07.bad", { max: badBound })
        const badVal = validateMaintenanceItem("teammate-buffs", badBuff, {
            agents: maxOnlyCatalog.agents,
            agentSkills: maxOnlyCatalog.agentSkills,
        })
        assert.equal(badVal.ok, false, `validateMaintenanceItem must reject illegal max=${JSON.stringify(badBound)}`)
        assert.equal(compileMonotonicOutOfCombatFormula(badBuff.effects[0]), null, `compiler must reject illegal max=${JSON.stringify(badBound)}`)
        const badCat = cloneCatalog(catalog)
        badCat.combatBuffs.push(badBuff)
        const badMeta = createInCombatPanelCalculator(badCat, {
            ...input,
            driveDiscs: [baseDisc],
            combatBuffs: { activeBuffIds: [badBuff.id] },
        }).optimizerStatMetadata()
        assert.equal(badMeta.safeForSuperBound, false, `safeForSuperBound must be false for illegal max=${JSON.stringify(badBound)}`)
    }
    assert.equal(parseFormulaSourceBounds({ min: 200, max: 100 }).valid, false, "min > max must be invalid")
    assert.equal(
        compileMonotonicInCombatFormula({
            type: "formula",
            scope: "inCombat",
            stat: "dmgBonus",
            mode: "flat",
            target: { kind: "default" },
            source: { kind: "inCombatStat", stat: "critRate", unit: "storedPercent", max: false },
            formula: { expression: "max(x - 100, 0) * 0.5", valueUnit: "storedPercent" },
        }),
        null,
        "compileMonotonicInCombatFormula must reject boolean max",
    )

    // Verify existing catalog formula rules with source bounds all have valid bounds
    let catalogBoundedCount = 0
    const walkBounds = obj => {
        if (!obj || typeof obj !== "object") return
        if (Array.isArray(obj)) { obj.forEach(walkBounds); return }
        if (obj.type === "formula" && obj.source && (obj.source.min !== undefined || obj.source.max !== undefined || obj.source.integer !== undefined)) {
            catalogBoundedCount += 1
            assert.equal(parseFormulaSourceBounds(obj.source).valid, true, `Catalog formula bounds must be valid: ${obj.id ?? obj.stat}`)
        }
        for (const v of Object.values(obj)) walkBounds(v)
    }
    walkBounds(catalog.agents)
    walkBounds(catalog.combatBuffs)
    walkBounds(catalog.wEngines)
    walkBounds(catalog.driveDiscSets)
    assert.ok(catalogBoundedCount >= 40, `Expected existing catalog bounded formula rules >= 40, got ${catalogBoundedCount}`)

    // R07 minimal hand-calc: outOfCombatStat storedPercent + integer + max across ordinary/preview/compiled/dense/fixed/scalar
    for (const [label, discs, setKey, setNameCount, maxBound, expectedRaw, expectedSrc, expectedVal] of [
        [
            "rounded-uncapped",
            [{ id: "r07-pen-5", setId: "woodpecker_electro", partition: 5, rarity: "S", level: 15, mainStat: { stat: "penRatio", value: 24.6 }, subStats: [] }],
            "woodpecker_electro",
            1,
            72,
            25,
            25,
            250,
        ],
        [
            "rounded-capped",
            [
                { id: "r07-pen-5", setId: "puffer_electro", partition: 5, rarity: "S", level: 15, mainStat: { stat: "penRatio", value: 24.6 }, subStats: [] },
                { id: "r07-pen-1", setId: "puffer_electro", partition: 1, rarity: "S", level: 15, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [] },
            ],
            "puffer_electro",
            2,
            30,
            33,
            30,
            300,
        ],
    ]) {
        const buff = makeOocFormulaCase(
            `test.r07.pen_${label}`,
            { stat: "penRatio", unit: "storedPercent", max: maxBound, integer: true },
            "x * 10",
            "storedValue",
        )
        const cat = cloneCatalog(catalog)
        cat.combatBuffs.push(buff)
        const caseInput = {
            ...input,
            driveDiscs: discs,
            combatBuffs: { activeBuffIds: [buff.id] },
        }
        const full = calculateInCombatPanel(cat, caseInput)
        const resolved = full.inCombat.activeEffects[0].resolvedStats[0]
        approx(resolved.rawSourceValue, expectedRaw, `R07 penRatio ${label} rawSourceValue keeps formula-unit integer-rounded unclamped value`)
        approx(resolved.sourceValue, expectedSrc, `R07 penRatio ${label} sourceValue`)
        approx(resolved.value, expectedVal, `R07 penRatio ${label} value`)

        const preview = storedEffectRuleText(
            buff.effects[0],
            defaultRuntimeForBuff(buff),
            buff,
            { agents: cat.agents, agentSkills: cat.agentSkills },
            { outOfCombatPanel: full.outOfCombat.panel },
        )
        assert.match(preview, new RegExp(`\\+${expectedVal}\\b`, "u"), `R07 penRatio ${label} preview should contain +${expectedVal}, got: ${preview}`)

        const compiled = compileMonotonicOutOfCombatFormula(buff.effects[0])
        assert.ok(compiled, `R07 penRatio ${label} must compile`)
        approx(compiled.evaluate(full.outOfCombat.panel.penRatio, 0), expectedVal, `R07 penRatio ${label} compiled dir=0`)
        assert.ok(compiled.evaluate(full.outOfCombat.panel.penRatio, 1) >= expectedVal - 1e-12, `R07 penRatio ${label} compiled upper`)
        assert.ok(compiled.evaluate(full.outOfCombat.panel.penRatio, -1) <= expectedVal + 1e-12, `R07 penRatio ${label} compiled lower`)

        const prep = createInCombatPanelCalculator(cat, caseInput)
        const stats = new Map(discs.map(d => [d.mainStat.stat, d.mainStat.value]))
        const statIds = [...stats.keys()]
        const statValues = Float64Array.from(statIds.map(k => stats.get(k)))
        const setIds = [setKey]
        const setIndexById = new Map([[setKey, 0]])
        const setCounts = new Map([[setKey, setNameCount]])
        const setCountValues = Int16Array.of(setNameCount)
        const dense = prep.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
        assert.ok(dense, `R07 penRatio ${label} dense target must compile`)
        const fixed = dense.compileForSetCounts(setCountValues)
        for (const [k, score] of [
            ["legacy", prep.scoreOnlyFromSummaryLegacy(stats, setCounts)],
            ["summary", prep.scoreOnlyFromSummary(stats, setCounts)],
            ["indexed", prep.scoreOnlyFromIndexedSummary(statValues, statIds, setCountValues, setIds, setIndexById)],
            ["dense", dense.scoreDense(statValues, setCountValues)],
            ["scalar", fixed.scoreScalar(statValues)],
            ["objective", fixed.scoreObjectiveScalar(statValues)],
            ["combined", fixed.scoreCombinedScalar(statValues)],
        ]) {
            approx(score.finalDamage, full.damage.totalFinalDamage, `R07 penRatio ${label} parity [${k}]`)
        }
    }

    // R07 minimal hand-calc: dynamic mechanismCap threshold parity (bounds, reachability, unit, floor step)
    const makeCapFixtureAgent = (id, source, expression, stat = "atkFlat", valueUnit = "storedValue") => ({
        id,
        specialty: "support",
        attribute: "ether",
        coreSkill: { defaultLevel: "F", maxLevel: "F", levels: [] },
        combatBuffs: {
            sharedMechanisms: [{
                id: `${id}_mech`,
                name: { zhCN: id },
                effects: [{
                    id: `${id}_rule`,
                    type: "formula",
                    stat,
                    mode: "flat",
                    source: { kind: "outOfCombatStat", variable: "x", label: { zhCN: id }, ...source },
                    formula: { expression, valueUnit },
                }],
            }],
        },
    })
    for (const [id, source, expression, stat, expected] of [
        ["r07_hp_unreach", { stat: "hp", unit: "storedValue", max: 9999 }, "clamp(x * 0.02, 0, 200)", "hp", null],
        // Math.round(71.5) === 72 => (72 - 20) * 0.5 = 26
        ["r07_pen_pct", { stat: "penRatio", unit: "storedPercent", max: 72, integer: true }, "clamp(max(x - 20, 0) * 0.5, 0, 26)", "penRatio", 71.5],
        ["r07_pen_pct_unreach", { stat: "penRatio", unit: "storedPercent", max: 71, integer: true }, "clamp(max(x - 20, 0) * 0.5, 0, 26)", "penRatio", null],
        ["r07_pen_dec", { stat: "penRatio", unit: "storedValue" }, "clamp(max(x - 0.2, 0) * 50, 0, 26)", "penRatio", 72],
    ]) {
        const cap = resolveMechanismCapTarget(
            makeCapFixtureAgent(id, source, expression),
            { kind: "mechanismCap", mechanismId: `${id}_mech` },
            { stat },
        )
        assert.equal(expected === null ? cap : cap?.value, expected, `R07 mechanismCap ${id}`)
    }
    const erStepAgent = makeCapFixtureAgent(
        "r07_er_step",
        { stat: "energyRegen", unit: "storedValue" },
        "clamp(floor(max(x - 1.4, 0) / 0.1 + 0.0001) * 10, 0, 30)",
    )
    const erStepCap = resolveMechanismCapTarget(erStepAgent, { kind: "mechanismCap", mechanismId: "r07_er_step_mech" }, { stat: "energyRegen" })
    assert.equal(erStepCap?.value, 1.7, "R07 mechanismCap energyRegen floor step avoids FP truncation (1.7 not 1.8)")
    const erStepCompiled = compileMonotonicOutOfCombatFormula(erStepAgent.combatBuffs.sharedMechanisms[0].effects[0])
    assert.ok(erStepCompiled, "R07 energyRegen floor step must compile")
    approx(erStepCompiled.evaluate(1.7, 0), 30, "R07 energyRegen floor step compiled value at solved threshold 1.7")
}

console.log("formula tests passed")
