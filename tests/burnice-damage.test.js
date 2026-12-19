import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { loadCalculatorContext, calculateInCombatPanel, createInCombatPanelCalculator } from '../backend/calculator.js'
import { resolveDefaultCalculationConfig } from '../core/defaultCalculationConfig.js'
import { validateMaintenanceItem } from '../core/maintenanceValidation.js'
import { optimizeDriveDiscs } from '../backend/driveDiscOptimizer.js'
import { storedEffectRulesText, defaultRuntimeForBuff } from '../core/shared-combat.js'

// Burnice White: Fire Anomaly. Expected values come from the official HoYoWiki
// entry 840 (revision 1793886424) and the extracted source fixture, never from
// the calculator's own output.

const root = fileURLToPath(new URL('../', import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get('burnice_white')
const skills = catalog.agentSkillsMap.get('burnice_white')
const fixture = JSON.parse(readFileSync(new URL('./fixtures/burnice-source-values.json', import.meta.url)))
const approx = (actual, expected, label = 'value') =>
    assert.ok(Math.abs(actual - expected) < 1e-8 * Math.max(1, Math.abs(expected)), `${label}: ${actual} != ${expected}`)

const afterburnEvent = {
    id: 'afterburn', kind: 'direct', count: 1, stunned: true, critMode: 'expected',
    skillRef: { agentSkillId: 'burnice_white', categoryId: 'core_skill', moveId: 'core_afterburn', rowId: 'damage' },
}
const burnEvent = { id: 'burn', kind: 'anomaly', settlementType: 'attribute', anomalyEffect: 'burn', count: 1, stunned: true, critMode: 'expected' }
const exSingle = { id: 'ex', kind: 'direct', count: 1, stunned: true, critMode: 'expected', skillRef: { agentSkillId: 'burnice_white', categoryId: 'special', moveId: 'ex_scorch_shake', rowId: 'impact_damage' } }
const exDouble = { id: 'ex2', kind: 'direct', count: 1, stunned: true, critMode: 'expected', skillRef: { agentSkillId: 'burnice_white', categoryId: 'special', moveId: 'ex_scorch_shake_double', rowId: 'impact_damage' } }
const basic = { id: 'basic', kind: 'direct', count: 1, stunned: true, critMode: 'expected', skillRef: { agentSkillId: 'burnice_white', categoryId: 'basic', moveId: 'basic_heat_straight', rowId: 'hit_1' } }
const quickAssist = { id: 'assist', kind: 'direct', count: 1, stunned: true, critMode: 'expected', skillRef: { agentSkillId: 'burnice_white', categoryId: 'assist', moveId: 'assist_quick_refresh', rowId: 'damage' } }

function input({ event = afterburnEvent, buffs = [], cinemaLevel = 0, potentialLevel = 0, coreSkillLevel = 'F', drives = [], target = undefined } = {}) {
    return {
        agentId: 'burnice_white', coreSkillLevel, cinemaLevel, potentialLevel,
        wEngineId: 'zzz_wiki_841', wEngineModificationLevel: 1,
        driveDiscs: drives,
        combatBuffs: { activeBuffIds: ['agent:burnice_white.corePassive', 'agent:burnice_white.additionalAbility', ...buffs] },
        damage: {
            mode: 'single', agentLevel: 60,
            skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
            selectedEventId: event.id, events: [event], ...(target ? { target } : {}),
        },
        settings: { fourPieceSetId: null, twoPieceSetId: null, algorithm: 'exact-super-bound', objective: 'damage', topN: 10 },
    }
}
const calc = options => calculateInCombatPanel(catalog, input(options))
const apDrive = value => [{ id: 'ap', ownerId: 'default', setId: 'none', partition: 4, rarity: 'S', level: 15, maxLevel: 15, mainStat: { stat: 'anomalyProficiency', value }, subStats: [], source: { type: 'test', sequence: 1 } }]
const energyDrive = () => [{ id: 'er', ownerId: 'default', setId: 'none', partition: 6, rarity: 'S', level: 15, maxLevel: 15, mainStat: { stat: 'energyRegen', value: 60 }, subStats: [], source: { type: 'test', sequence: 1 } }]

// Catalog and schema validity.
for (const [kind, item] of [['agents', agent], ['agentSkills', skills]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, kind)
}
const engine = catalog.wEngines.find(item => item.id === 'zzz_wiki_841')
assert.equal(engine.relatedAgentId, 'burnice_white')
assert.deepEqual(validateMaintenanceItem('w-engines', engine, catalog), { ok: true, errors: [] })
const teammate = catalog.teammateCombatBuffGroups.find(group => group.id === 'burnice_white')
assert.equal(teammate.images.icon, agent.images.portrait)
assert.deepEqual(teammate.buffs.map(buff => buff.id), ['burnice.cinema_2_heat_pierce', 'burnice.additional.burn_duration'])
for (const buff of teammate.buffs) {
    assert.deepEqual(validateMaintenanceItem('teammate-buffs', { teammate, buff }, {
        ...catalog, teammates: catalog.teammateCombatBuffGroups, currentBuffId: buff.id,
    }), { ok: true, errors: [] }, buff.id)
}

// Source completeness: every recorded move row matches the extracted official table.
const normalCategories = skills.categories.filter(category => category.id !== 'core_skill' && category.id !== 'cinema')
for (const category of normalCategories) for (const move of category.moves) {
    const sourceTitle = move.name.zhCN.replace('（潜能强化）', '')
    const source = fixture.moves[sourceTitle] ?? fixture.moves[`${sourceTitle}（招式强化）`]
    assert.ok(source, move.name.zhCN)
    for (const row of move.rows) {
        const values = source.rows[row.label.zhCN]
        assert.ok(values, `${move.id}/${row.label.zhCN}`)
        assert.equal(row.values.length, 16)
        for (let level = 0; level < 16; level += 1) assert.equal(row.values[level], values[level], `${move.id}/${row.id}/Lv${level + 1}`)
    }
}
const afterburn = skills.categories.find(category => category.id === 'core_skill').moves[0]
assert.deepEqual(afterburn.rows[0].values, ['1', '2', '3', '4', '5', '6', '7'].map(level => fixture.afterburnPerCoreLevel[level]))

// Panels: official Lv60 stats plus core nodes, then the signature engine's base ATK and 30% ATK.
for (const [index, level] of ['none', 'A', 'B', 'C', 'D', 'E', 'F'].entries()) {
    const result = calc({ coreSkillLevel: level })
    const coreAtk = 25 * Math.floor(index / 2)
    const coreEnergyPct = 10 * Math.ceil(index / 2)
    const rawExpectedAtk = (788 + coreAtk + 713) * 1.3
    approx(result.outOfCombat.rawPanel.atk, rawExpectedAtk, `${level} raw ATK`)
    approx(result.outOfCombat.panel.atk, Math.floor(rawExpectedAtk + 1e-9), `${level} rounded ATK`)
    approx(result.outOfCombat.panel.energyRegen, 1.2 * (1 + coreEnergyPct / 100), `${level} Energy Regen`)
    approx(result.outOfCombat.panel.anomalyMastery, 118, `${level} Mastery`)
    approx(result.outOfCombat.panel.anomalyProficiency, 120, `${level} Proficiency`)
    approx(result.damage.multipliers.skill, fixture.afterburnPerCoreLevel[index + 1] / 100, `${level} Afterburn multiplier`)
}

// Proficiency converts to Afterburn damage: 1% per 10 proficiency, capped at 30%.
for (const [proficiency, expected] of [[99, 9], [100, 10], [119, 11], [120, 12], [299, 29], [300, 30], [400, 30]]) {
    const result = calc({ drives: apDrive(proficiency - 120) })
    approx(result.outOfCombat.panel.anomalyProficiency, proficiency, 'proficiency')
    approx(result.damage.multipliers.directDamageBonus, expected / 100, `afterburn bonus at ${proficiency}`)
}
// The Buff card shows the computed bonus, not the authored expression.
const corePassive = agent.combatBuffs.corePassive
const cardText = storedEffectRulesText(corePassive, defaultRuntimeForBuff(corePassive), catalog, { inCombatPanel: calc({}).inCombat.panel })
assert.match(cardText, /技能目标伤害加成%：提升12%/)
assert.match(cardText, /技能：柏妮思·怀特\/核心被动：余烬\/余烬伤害倍率/)
assert.ok(!cardText.includes("clamp("), cardText)
const cappedCardText = storedEffectRulesText(corePassive, defaultRuntimeForBuff(corePassive), catalog, { inCombatPanel: calc({ drives: apDrive(300) }).inCombat.panel })
assert.match(cappedCardText, /技能目标伤害加成%：提升30%/)

// The proficiency bonus only reaches Afterburn, not the rest of her kit.
approx(calc({ drives: apDrive(180), event: exSingle }).damage.multipliers.directDamageBonus, 0, 'EX excluded from Afterburn bonus')

// Cinema 1: +100 percentage points of Afterburn multiplier.
approx(calc({ cinemaLevel: 1, buffs: ['agent:burnice_white.cinema.1'] }).damage.multipliers.skill, 4.5, 'C1 Afterburn')
// Cinema 2: 5 stacks of 4% PEN.
approx(calc({ cinemaLevel: 2, buffs: ['agent:burnice_white.cinema.2'] }).inCombat.panel.penRatio, 0.2, 'C2 PEN')
// Cinema 4: +30% CRIT Rate for EX Special and Assist Attacks only.
approx(calc({ cinemaLevel: 4, buffs: ['agent:burnice_white.cinema.4'], event: exSingle }).damage.multipliers.critRate, 0.35, 'C4 EX CRIT')
approx(calc({ cinemaLevel: 4, buffs: ['agent:burnice_white.cinema.4'], event: quickAssist }).damage.multipliers.critRate, 0.35, 'C4 Assist CRIT')
approx(calc({ cinemaLevel: 4, buffs: ['agent:burnice_white.cinema.4'], event: basic }).damage.multipliers.critRate, 0.05, 'C4 Basic excluded')
// Cinema 6: 25% Fire RES ignore on the double EX Special and Burn, not the single EX Special.
const resTarget = { resistanceByElement: { fire: 20 } }
approx(calc({ event: exSingle, target: resTarget }).damage.multipliers.resistance, 0.8, 'base Fire RES')
approx(calc({ event: exDouble, target: resTarget, cinemaLevel: 6, buffs: ['agent:burnice_white.cinema.6'] }).damage.multipliers.resistance, 1.05, 'C6 double EX')
approx(calc({ event: exSingle, target: resTarget, cinemaLevel: 6, buffs: ['agent:burnice_white.cinema.6'] }).damage.multipliers.resistance, 0.8, 'C6 single EX excluded')
approx(calc({ event: burnEvent, target: resTarget, cinemaLevel: 6, buffs: ['agent:burnice_white.cinema.6'] }).damage.multipliers.resistance, 1.05, 'C6 Burn')
// Cinema 6 special Afterburn move: fixed 60% multiplier, one level only.
const cinemaMove = skills.categories.find(category => category.id === 'cinema').moves[0]
assert.deepEqual(cinemaMove.rows[0].values, [60])
assert.equal(cinemaMove.skillType, 'cinema')

// Additional ability extends Burn by 3 seconds for attribute Burn, Burn Disorder, and Burn Turbulence.
const burnDisorderEvent = { id: 'burn-disorder', kind: 'disorder', anomalyEffect: 'burn', elapsedSeconds: 0, count: 1, stunned: true }
const burnTurbulenceEvent = { id: 'burn-turbulence', kind: 'anomaly', settlementType: 'turbulence', anomalyEffect: 'burn', elapsedSeconds: 0, count: 1, stunned: true }
const shockDisorderEvent = { id: 'shock-disorder', kind: 'disorder', anomalyEffect: 'shock', elapsedSeconds: 0, count: 1, stunned: true }
const burnOn = calc({ event: burnEvent })
const burnCoreOnly = calculateInCombatPanel(catalog, { ...input({ event: burnEvent }), combatBuffs: { activeBuffIds: ['agent:burnice_white.corePassive'] } })
approx(burnOn.damage.multipliers.durationSeconds, 13, 'Burn duration bonus')
approx(burnOn.damage.multipliers.anomaly - burnCoreOnly.damage.multipliers.anomaly, 3, 'Burn tick bonus')
approx(burnOn.damage.multipliers.baseDurationSeconds, 10)
const burnDisorderOn = calc({ event: burnDisorderEvent })
const burnDisorderOff = calculateInCombatPanel(catalog, { ...input({ event: burnDisorderEvent }), combatBuffs: { activeBuffIds: ['agent:burnice_white.corePassive'] } })
approx(burnDisorderOn.damage.multipliers.remainingSeconds, 13, 'Burn Disorder duration bonus')
approx(burnDisorderOff.damage.multipliers.remainingSeconds, 10, 'Burn Disorder base duration')
const burnTurbulenceOn = calc({ event: burnTurbulenceEvent })
const burnTurbulenceOff = calculateInCombatPanel(catalog, { ...input({ event: burnTurbulenceEvent }), combatBuffs: { activeBuffIds: ['agent:burnice_white.corePassive'] } })
approx(burnTurbulenceOn.damage.multipliers.remainingSeconds, 13, 'Burn Turbulence duration bonus')
approx(burnTurbulenceOff.damage.multipliers.remainingSeconds, 10, 'Burn Turbulence base duration')
const shockDisorderOn = calc({ event: shockDisorderEvent })
approx(shockDisorderOn.damage.multipliers.remainingSeconds, 10, 'Non-Burn Disorder excluded')
// Teammate entry exposes the same +3 seconds to the active agent across attribute, disorder, and turbulence.
const withTeammate = calculateInCombatPanel(catalog, { ...input({ event: burnEvent }), combatBuffs: { activeBuffIds: ['burnice.additional.burn_duration'] } })
approx(withTeammate.damage.multipliers.durationSeconds, 13, 'teammate Burn duration')
const withTeammateDisorder = calculateInCombatPanel(catalog, { ...input({ event: burnDisorderEvent }), combatBuffs: { activeBuffIds: ['burnice.additional.burn_duration'] } })
approx(withTeammateDisorder.damage.multipliers.remainingSeconds, 13, 'teammate Burn Disorder duration')
const withTeammateTurbulence = calculateInCombatPanel(catalog, { ...input({ event: burnTurbulenceEvent }), combatBuffs: { activeBuffIds: ['burnice.additional.burn_duration'] } })
approx(withTeammateTurbulence.damage.multipliers.remainingSeconds, 13, 'teammate Burn Turbulence duration')

// Potential: initial Energy Regen >= 1.8 converts each 0.1 into Mastery and damage.
// Core A/C/E add +0.12 base energyRegen each -> 1.56 base at core F; +60% Slot 6 = 1.56 * 1.6 = 2.496 (6 steps above 1.8).
const potential = level => calc({ potentialLevel: level, drives: energyDrive() })
approx(potential(0).outOfCombat.panel.energyRegen, 2.496, 'potential energy (1.56 * 1.6)')
approx(potential(0).inCombat.panel.anomalyMastery, 118)
approx(potential(2).inCombat.panel.anomalyMastery, 124, 'P2 Mastery (+6)')
approx(potential(4).inCombat.panel.anomalyMastery, 127.6, 'P4 Mastery (+9.6)')
approx(potential(6).inCombat.panel.anomalyMastery, 133, 'P6 Mastery (+15)')
approx(potential(2).inCombat.panel.dmgBonus, 0.06, 'P2 damage (+6%)')
approx(potential(4).inCombat.panel.dmgBonus, 0.09, 'P4 damage (+9%)')
approx(potential(6).inCombat.panel.dmgBonus, 0.12, 'P6 damage (+12%)')
// Cross-check +80% (60% slot 6 + 20% 2pc Swing Jazz) = 1.56 * 1.8 = 2.808 (matches 1080p live 2.8 display).
const er80Drives = [
    { id: 'd5', setId: 'swing_jazz', partition: 5, rarity: 'S', level: 15, maxLevel: 15, mainStat: { stat: 'fireDmg', value: 30 }, subStats: [] },
    { id: 'd6', setId: 'swing_jazz', partition: 6, rarity: 'S', level: 15, maxLevel: 15, mainStat: { stat: 'energyRegen', value: 60 }, subStats: [] },
]
approx(calc({ potentialLevel: 6, drives: er80Drives }).outOfCombat.panel.energyRegen, 2.808, 'core F + 80% ER = 2.808')
// Below the threshold (bare core F = 1.56 < 1.8) the passive gives nothing.
approx(calc({ potentialLevel: 6 }).outOfCombat.panel.energyRegen, 1.56, 'bare core F energyRegen = 1.56')
approx(calc({ potentialLevel: 6 }).inCombat.panel.anomalyMastery, 118, 'threshold Mastery')
approx(calc({ potentialLevel: 6 }).inCombat.panel.dmgBonus, 0, 'threshold damage')

// Default configuration: 4-tier P6 double-cycle Disorder rotations across C0/C1/C4/C6.
assert.equal(agent.defaultCalculationConfig.mode, 'custom')
assert.equal(agent.defaultCalculationConfig.cinemaLevel, 0)
assert.equal(agent.defaultCalculationConfig.selectedEventId, 'burnice_afterburn_non_stun')
assert.equal(agent.defaultCalculationConfig.events.length, 11)
assert.equal(agent.defaultCalculationConfig.variants.length, 3)
assert.deepEqual(agent.defaultCalculationConfig.variants.map(v => v.cinemaLevel), [1, 4, 6])
assert.equal(agent.potentialVision.defaultLevel, 6)
assert.equal(agent.potentialVision.mechanicUnlockLevel, 1)

for (const [cinemaLevel, expectedName, expectedEventCount, expectedAfterburnNonStun, expectedAfterburnStun, expectedSprayRatio, expectedAfterburnShare] of [
    [0, '0影双周期紊乱循环', 11, 17, 7, undefined, 0.42],
    [1, '1影双周期紊乱循环', 11, 18, 8, undefined, 0.47],
    [2, '1影双周期紊乱循环', 11, 18, 8, undefined, 0.47],
    [3, '1影双周期紊乱循环', 11, 18, 8, undefined, 0.47],
    [4, '4影双周期紊乱循环', 11, 18, 8, 120, 0.46],
    [5, '4影双周期紊乱循环', 11, 18, 8, 120, 0.46],
    [6, '6影双周期紊乱循环', 13, 18, 8, 120, 0.46],
]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, 6)
    assert.equal(resolved.name.zhCN, expectedName, `C${cinemaLevel} config name`)
    assert.equal(resolved.events.length, expectedEventCount, `C${cinemaLevel} event count`)
    assert.equal(resolved.events.find(e => e.id === 'burnice_afterburn_non_stun').count, expectedAfterburnNonStun)
    assert.equal(resolved.events.find(e => e.id === 'burnice_afterburn_stun').count, expectedAfterburnStun)
    assert.equal(resolved.events.find(e => e.id === 'burnice_ex_double_spray').damageRatioPct, expectedSprayRatio)
    assert.equal(resolved.events.find(e => e.id === 'burnice_chain').count, 1)
    const burnEv = resolved.events.find(e => e.id === 'burnice_burn_non_stun')
    assert.equal(burnEv.procCount, 8)
    assert.equal(burnEv.buildupContributors[0].share, expectedAfterburnShare)
    const totalShare = burnEv.buildupContributors.reduce((s, item) => s + item.share, 0)
    approx(totalShare, 1, `C${cinemaLevel} buildup share sum`)
}

// Time-conserving truncated Burn (4s = 8 ticks) + remaining 9s Burn Disorder (elapsed 4s).
{
    const truncatedBurn = {
        id: 'burn-4s', kind: 'anomaly', settlementType: 'attribute', anomalyEffect: 'burn',
        procCount: 8, count: 1, stunned: false, critMode: 'expected',
    }
    const disorderAfter4s = {
        id: 'disorder-4s', kind: 'anomaly', settlementType: 'disorder', anomalyEffect: 'burn',
        disorderType: 'normal', elapsedSeconds: 4, count: 1, stunned: false,
    }
    const truncWithAdd = calc({ event: truncatedBurn })
    const truncNoAdd = calculateInCombatPanel(catalog, {
        ...input({ event: truncatedBurn }),
        combatBuffs: { activeBuffIds: ['agent:burnice_white.corePassive'] },
    })
    // Explicit procCount: 8 must stay at 8 × 50% = 400%, never double-counting +3s duration bonus.
    approx(truncWithAdd.damage.multipliers.anomaly, 4.0, '4s truncated Burn baseMultiplier')
    approx(truncWithAdd.damage.multipliers.durationBonusSeconds, 0, '4s truncated Burn ignores duration bonus')
    approx(truncWithAdd.damage.finalDamage, truncNoAdd.damage.finalDamage, '4s truncated Burn unaffected by +3s')

    // Companion Burn Disorder at elapsedSeconds=4 gets full +3s extension: (10 + 3 - 4) = 9s = 18 ticks -> 450% + 900% = 1350%.
    const disWithAdd = calc({ event: disorderAfter4s })
    const disNoAdd = calculateInCombatPanel(catalog, {
        ...input({ event: disorderAfter4s }),
        combatBuffs: { activeBuffIds: ['agent:burnice_white.corePassive'] },
    })
    approx(disWithAdd.damage.multipliers.remainingSeconds, 9, 'Burn Disorder remaining seconds with +3s')
    approx(disWithAdd.damage.multipliers.anomaly, 4.5 + 18 * 0.5, 'Burn Disorder 9s multiplier = 1350%')
    approx(disNoAdd.damage.multipliers.remainingSeconds, 6, 'Burn Disorder remaining seconds without +3s')
    approx(disNoAdd.damage.multipliers.anomaly, 4.5 + 12 * 0.5, 'Burn Disorder 6s multiplier = 1050%')
}

// C6 1800% extra Burn settlement (18 ticks × 50% = 900%) without +3s double-count, receiving C6 Burn RES ignore once.
{
    const c6ExtraBurn = {
        id: 'c6-extra-burn', kind: 'anomaly', settlementType: 'attribute', anomalyEffect: 'burn',
        procCount: 18, count: 1, stunned: false, critMode: 'expected',
        buildupContributors: [
            { skillRef: { agentSkillId: 'burnice_white', categoryId: 'special', moveId: 'ex_scorch_shake_double', rowId: 'spray_damage' }, share: 0.5 },
            { skillRef: { agentSkillId: 'burnice_white', categoryId: 'chain', moveId: 'chain_fuel_flame', rowId: 'damage' }, share: 0.5 },
        ],
    }
    const res = calc({ event: c6ExtraBurn, cinemaLevel: 6, buffs: ['agent:burnice_white.cinema.6'], target: resTarget })
    approx(res.damage.multipliers.anomaly, 9.0, 'C6 1800% extra Burn = 900% baseMultiplier')
    approx(res.damage.multipliers.durationBonusSeconds, 0, 'C6 extra Burn ignores +3s duration bonus')
    // Must be 1 - (0.20 - 0.25) = 1.05, NEVER 1.30 (skill-targeted fireResIgnore must NOT leak into Burn buildup).
    approx(res.damage.multipliers.resistance, 1.05, 'C6 extra Burn Fire RES ignore not double-counted')
}

// Potential Vision Scorch Toss Anomaly Release across all 6 elements (P0 and P6) and C6 Fire RES inheritance.
{
    assert.equal(agent.anomalyReleaseProfiles.length, 1)
    assert.equal(agent.anomalyReleaseProfiles[0].id, 'scorch_toss_release')
    assert.equal(agent.anomalyReleaseProfiles[0].default, true)
    assert.equal(agent.anomalyReleaseProfiles[0].minimumCinemaLevel, 0)
    assert.equal(agent.anomalyReleaseProfiles[0].resultMode, 'fixedAnomalyMultiplier')

    const releaseCases = [
        ['corruption', 0.625, 3.0 / 0.625, 3.0],
        ['shock', 1.25, 3.0 / 1.25, 3.0],
        ['burn', 0.5, 3.0 / 0.5, 3.0],
        ['assault', 7.13, 3.0 / 7.13, 3.0],
        ['shatter', 5.0, 3.0 / 5.0, 3.0],
        ['wind_corrosion', 12.5, 3.0 / 12.5, 3.0],
    ]
    for (const [anomalyEffect, origBase, ratio, expectedMult] of releaseCases) {
        const relEvent = {
            id: `rel-${anomalyEffect}`, kind: 'anomaly', settlementType: 'release', anomalyEffect,
            critMode: 'expected', count: 1, stunned: false,
            triggerActorRef: { agentId: 'burnice_white', profileId: 'scorch_toss_release' },
            anomalySource: { actorRef: { agentId: 'burnice_white' } },
        }
        const resP0 = calc({ event: relEvent, potentialLevel: 0 })
        approx(resP0.damage.multipliers.originalAnomalyBaseMultiplier, origBase, `${anomalyEffect} origBase`)
        approx(resP0.damage.multipliers.releaseScale, ratio, `${anomalyEffect} releaseScale`)
        approx(resP0.damage.multipliers.anomaly, expectedMult, `${anomalyEffect} final release multiplier`)
        // Independent hand calculation check.
        const expectedHand = resP0.inCombat.panel.atk
            * expectedMult
            * resP0.damage.multipliers.dmg
            * resP0.damage.multipliers.defense
            * resP0.damage.multipliers.resistance
            * resP0.damage.multipliers.stun
            * (resP0.inCombat.panel.anomalyProficiency / 100)
            * resP0.damage.multipliers.anomalyLevel
            * resP0.damage.multipliers.anomalyDamage
        approx(resP0.damage.finalDamage, expectedHand, `${anomalyEffect} hand formula`)
    }
    const burnRel = {
        id: 'rel-burn-c6', kind: 'anomaly', settlementType: 'release', anomalyEffect: 'burn',
        critMode: 'expected', count: 1, stunned: false,
        triggerActorRef: { agentId: 'burnice_white', profileId: 'scorch_toss_release' },
        anomalySource: { actorRef: { agentId: 'burnice_white' } },
    }
    const relC6 = calc({ event: burnRel, cinemaLevel: 6, potentialLevel: 6, buffs: ['agent:burnice_white.cinema.6'], target: resTarget })
    approx(relC6.damage.multipliers.resistance, 1.05, 'C6 Burn release inherits 25% Fire RES ignore')
    const relP6Energy = calc({ event: burnRel, potentialLevel: 6, drives: energyDrive() })
    approx(relP6Energy.inCombat.panel.dmgBonus, 0.12, 'P6 energy dmgBonus applies to release (6 steps = 12%)')
}

// buildupContributors: static skill DMG%, dynamic in-combat skill DMG%, partial share, exclusions, and WhiteBox attribution.
{
    const burnWithContributors = {
        id: 'burn-contrib', kind: 'anomaly', settlementType: 'attribute', anomalyEffect: 'burn',
        procCount: 8, count: 2, stunned: false, critMode: 'expected',
        label: '4秒灼烧（非失衡）',
        buildupContributors: [
            { skillRef: { agentSkillId: 'burnice_white', categoryId: 'core_skill', moveId: 'core_afterburn', rowId: 'damage' }, share: 0.42 },
            { skillRef: { agentSkillId: 'burnice_white', categoryId: 'special', moveId: 'ex_scorch_shake_double', rowId: 'spray_damage' }, share: 0.26 },
            { skillRef: { agentSkillId: 'burnice_white', categoryId: 'chain', moveId: 'chain_fuel_flame', rowId: 'damage' }, share: 0.17 },
            { skillRef: { agentSkillId: 'burnice_white', categoryId: 'chain', moveId: 'ultimate_blaze', rowId: 'damage' }, share: 0.15 },
        ],
    }
    const chaosJazzFourPiece = () => [1, 2, 3, 4].map(partition => ({
        id: `cj-${partition}`, ownerId: 'default', setId: 'chaos_jazz', partition,
        rarity: 'S', level: 0, maxLevel: 15, mainStat: { stat: 'hpFlat', value: 0 }, subStats: [],
        source: { type: 'test', sequence: partition },
    }))
    // 1. Static Chaos Jazz 4pc (+15% panel fireDmg; +20% skill dmgBonus on exSpecial & assistAttack; 2pc +30 AP -> 150 AP)
    //    + Dynamic Core Passive (+15% at AP=150 on core_afterburn).
    //    Expected weighted skill DMG% = 0.42 * (0.20 + 0.15) + 0.26 * 0.20 = 0.147 + 0.052 = 0.199.
    const withChaosAndCore = calc({
        event: burnWithContributors,
        drives: chaosJazzFourPiece(),
        buffs: ['driveDisc4pc:chaos_jazz.self'],
    })
    const expectedPanelFireDmg = 0.15
    const expectedWeightedAt150 = 0.42 * (0.20 + 0.15) + 0.26 * 0.20
    approx(withChaosAndCore.damage.multipliers.skillDamageBonus, expectedWeightedAt150, 'weighted skill DMG% at AP=150 with Chaos Jazz 4pc')
    approx(withChaosAndCore.damage.multipliers.dmg, 1 + expectedPanelFireDmg + expectedWeightedAt150, 'dmg multiplier with Chaos Jazz 4pc + Core Passive')
    const baseNoContrib = calc({
        event: { ...burnWithContributors, buildupContributors: undefined },
        drives: chaosJazzFourPiece(),
        buffs: ['driveDisc4pc:chaos_jazz.self'],
    })
    approx(
        withChaosAndCore.damage.finalDamage,
        baseNoContrib.damage.finalDamage * ((1 + expectedPanelFireDmg + expectedWeightedAt150) / (1 + expectedPanelFireDmg)),
        'exact weighted damage ratio',
    )

    // 2. Dynamic Core Passive scaling with AP: AP=300 (capped 30%) & AP=400 (still 30%) without Chaos Jazz.
    for (const ap of [300, 400]) {
        const dynRes = calc({ event: burnWithContributors, drives: apDrive(ap - 120) })
        approx(dynRes.damage.multipliers.skillDamageBonus, 0.42 * 0.30, `dynamic weighted skill DMG% at AP=${ap}`)
    }

    // 3. Partial contributor sum (50% EX Double + 50% unattributed): Chaos Jazz +20% -> +10% weighted DMG%.
    const partialBurn = {
        id: 'burn-partial', kind: 'anomaly', settlementType: 'attribute', anomalyEffect: 'burn',
        procCount: 8, count: 1, stunned: false, critMode: 'expected',
        buildupContributors: [
            { skillRef: { agentSkillId: 'burnice_white', categoryId: 'special', moveId: 'ex_scorch_shake_double', rowId: 'spray_damage' }, share: 0.5 },
        ],
    }
    const partialRes = calc({ event: partialBurn, drives: chaosJazzFourPiece(), buffs: ['driveDisc4pc:chaos_jazz.self'] })
    approx(partialRes.damage.multipliers.skillDamageBonus, 0.5 * 0.20, 'partial buildup contributor 50% share')

    // 4. Exclusions: C1 skillMultiplierBonus (+100% Afterburn) and C4 critRate (+30% EX/Assist) must NOT affect Burn.
    const c0Burn = calc({ event: burnWithContributors })
    const c1Burn = calc({ event: burnWithContributors, cinemaLevel: 1, buffs: ['agent:burnice_white.cinema.1'] })
    approx(c1Burn.damage.finalDamage, c0Burn.damage.finalDamage, 'C1 skillMultiplierBonus excluded from Burn buildup')
    const c4Burn = calc({ event: burnWithContributors, cinemaLevel: 4, buffs: ['agent:burnice_white.cinema.4'] })
    approx(c4Burn.damage.finalDamage, c0Burn.damage.finalDamage, 'C4 critRate excluded from Burn buildup')
    assert.equal(c4Burn.damage.events[0].critInfo.available, false, 'C4 direct critRate does not enable anomaly crit')

    // 5. WhiteBox attribution: "增伤乘区" sources sum cleanly to selectedDmgBonus + weightedSkillDamageBonus (zero residual).
    const dmgRow = withChaosAndCore.damage.whiteBoxRows.find(row => row.label === '增伤乘区')
    assert.ok(dmgRow, 'WhiteBox has 增伤乘区 row')
    approx(dmgRow.value, 1 + expectedPanelFireDmg + expectedWeightedAt150, 'WhiteBox 增伤乘区 value')
    assert.ok(Array.isArray(dmgRow.formulaLines) && dmgRow.formulaLines.length === 5, 'WhiteBox 增伤乘区 lists all 4 contributors')
    const dmgSourcesSum = dmgRow.sources.reduce((s, item) => s + Number(item.value ?? 0), 0)
    approx(dmgSourcesSum, expectedPanelFireDmg + expectedWeightedAt150, 'WhiteBox 增伤乘区 source sum matches exact panel + weighted skill DMG%')
    assert.ok(!dmgRow.sources.some(item => item.sourceKey === 'panel:dmgBonus'), 'No residual panel:dmgBonus source')
    const segRow = withChaosAndCore.damage.whiteBoxRows.find(row => row.label === '分段明细')
    assert.ok(segRow, 'WhiteBox has 分段明细 row')
    approx(segRow.value, withChaosAndCore.damage.finalDamage, 'WhiteBox 分段明细 value matches finalDamage')
}

// White box reports the same Afterburn skill multiplier and target.
const white = calc({})
assert.ok(Array.isArray(white.damage.whiteBoxRows) && white.damage.whiteBoxRows.length > 0)
approx(white.damage.totalFinalDamage, white.damage.finalDamage * 1, 'single event total')

// Unsupported mechanics stay recorded for remaining unmodeled boundaries.
assert.match(agent.verification.unsupportedMechanics, /灼热抛接法/)
assert.match(agent.verification.unsupportedMechanics, /直伤倍率/)

// Exact optimizer & full path parity on Burnice's full 4-tier default rotations (C0P6, C4P6, C6P6).
const mains = [null, ['hpFlat', 2200], ['atkFlat', 316], ['defFlat', 184], ['anomalyProficiency', 92], ['fireDmg', 30], ['energyRegen', 60]]
const store = { version: 1, currentOwnerId: 'default', owners: [{ id: 'default', label: 'Synthetic' }], imports: [], driveDiscLoadouts: [], driveDiscs: [] }
for (let slot = 1; slot <= 6; slot += 1) for (let variant = 0; variant < 2; variant += 1) {
    const [stat, value] = slot === 6 && variant ? ['anomalyMastery', 30] : mains[slot]
    store.driveDiscs.push({ id: `d-${slot}-${variant}`, ownerId: 'default', partition: slot, setId: slot <= 4 ? 'chaos_jazz' : 'phaethons_melody',
        rarity: 'S', level: 15, maxLevel: 15, mainStat: { stat, value },
        subStats: [{ stat: 'atkPct', value: 3 + variant * 6 }, { stat: 'anomalyProficiency', value: 9 + variant * 18 }].filter(sub => sub.stat !== stat),
        source: { type: 'test', sequence: slot * 10 + variant } })
}

for (const cinemaLevel of [0, 1, 4, 6]) {
    const defaultDamage = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, 6)
    const cinemaBuffIds = (agent.combatBuffs?.cinemaBuffs ?? [])
        .filter(c => Number(c.cinemaLevel ?? c.level ?? 0) <= cinemaLevel)
        .map(c => `agent:burnice_white.cinema.${c.id ?? c.cinemaLevel}`)
    const optInput = {
        agentId: 'burnice_white',
        coreSkillLevel: 'F',
        cinemaLevel,
        potentialLevel: 6,
        wEngineId: 'zzz_wiki_841',
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [
                'agent:burnice_white.corePassive',
                'agent:burnice_white.additionalAbility',
                ...cinemaBuffIds,
                'wEngine:zzz_wiki_841.self',
            ],
        },
        damage: {
            agentLevel: 60,
            ...defaultDamage,
            target: { presetId: 'deadly_assault' },
        },
        settings: {
            fourPieceSetId: 'chaos_jazz',
            twoPieceSetId: 'phaethons_melody',
            mainStatLimits: { 4: ['anomalyProficiency'], 5: ['fireDmg'], 6: ['energyRegen', 'anomalyMastery'] },
            objective: 'damage',
            topN: 10,
            disableParallel: true,
        },
    }
    const exact = optimizeDriveDiscs(catalog, store, {
        ...optInput,
        settings: { ...optInput.settings, algorithm: 'exact-super-bound' },
    })
    const brute = optimizeDriveDiscs(catalog, store, {
        ...optInput,
        settings: { ...optInput.settings, algorithm: 'exact-legacy', enableUpperBoundPruning: false },
    })
    assert.equal(exact.metrics.strictExact, true, `C${cinemaLevel} strictExact`)
    assert.equal(exact.metrics.releaseIntervalBoundEnabled, true, `C${cinemaLevel} releaseIntervalBoundEnabled`)
    assert.ok(exact.results.length === 10, `C${cinemaLevel} returns Top-10`)
    assert.deepEqual(
        exact.results.map(r => r.driveDiscs.map(d => d.id).join(',')),
        brute.results.map(r => r.driveDiscs.map(d => d.id).join(',')),
        `C${cinemaLevel} exact-super-bound Top-10 IDs/order match brute force`,
    )
    exact.results.forEach((entry, rank) => {
        approx(entry.score, brute.results[rank].score, `C${cinemaLevel} rank ${rank + 1} score vs brute force`)
    })
    // Also cross-check best build against full WhiteBox, fastTotal (legacy), compiled, dense, and fixed-set scalar.
    const best = exact.results[0]
    const bestInput = {
        ...optInput,
        driveDiscs: best.driveDiscs,
        combatBuffs: { activeBuffIds: [...optInput.combatBuffs.activeBuffIds, 'driveDisc4pc:chaos_jazz.self'] },
    }
    const fullCalc = calculateInCombatPanel(catalog, bestInput)
    const prepared = createInCombatPanelCalculator(catalog, bestInput)
    const statTotals = new Map()
    const setCounts = new Map()
    for (const disc of best.driveDiscs) {
        if (disc.mainStat?.stat) statTotals.set(disc.mainStat.stat, (statTotals.get(disc.mainStat.stat) ?? 0) + Number(disc.mainStat.value ?? 0))
        for (const sub of disc.subStats ?? []) statTotals.set(sub.stat, (statTotals.get(sub.stat) ?? 0) + Number(sub.value ?? 0))
        setCounts.set(disc.setId, (setCounts.get(disc.setId) ?? 0) + 1)
    }
    const fastScore = prepared.scoreOnlyFromSummaryLegacy(statTotals, setCounts)
    const compiledScore = prepared.scoreOnlyFromSummary(statTotals, setCounts)
    const statIds = [...statTotals.keys()]
    const statValues = Float64Array.from(statIds, key => statTotals.get(key))
    const setIds = [...setCounts.keys()]
    const setIndexById = new Map(setIds.map((id, idx) => [id, idx]))
    const setCountValues = Int16Array.from(setIds, id => setCounts.get(id))
    const denseTarget = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    const denseScore = denseTarget.scoreDense(statValues, setCountValues)
    const fixedTarget = denseTarget.compileForSetCounts(setCountValues)
    const fixedScalar = fixedTarget.scoreObjectiveScalar(statValues)
    approx(fullCalc.damage.totalFinalDamage, best.score, `C${cinemaLevel} top score vs full WhiteBox`)
    approx(fastScore.finalDamage, best.score, `C${cinemaLevel} top score vs fastTotal`)
    approx(compiledScore.finalDamage, best.score, `C${cinemaLevel} top score vs compiled`)
    approx(denseScore.finalDamage, best.score, `C${cinemaLevel} top score vs dense`)
    approx(fixedScalar.finalDamage, best.score, `C${cinemaLevel} top score vs fixed-set objective scalar`)
}

console.log('burnice damage tests passed')
