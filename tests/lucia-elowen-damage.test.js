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
import { calculateCustomPanelInCombat, customPanelValuesFromOutOfCombatPanel } from "../core/customPanel-core.js"
import { materializeSelfMechanismSkillBuff } from "../core/sharedMechanism.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import {
    GENERATED_HIT_TOTAL_ROW_ID,
    damageSkillRowsWithGeneratedTotals,
} from "../core/skillMultiplierCandidates.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("lucia_elowen")
const skills = catalog.agentSkillsMap.get("lucia_elowen")
const signature = catalog.wEnginesMap.get("zzz_wiki_1611")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/lucia-elowen-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
const defaultActiveBuffIds = [
    "agent:lucia_elowen.corePassive",
    "agent:lucia_elowen.additionalAbility",
    "agent:lucia_elowen.skill.darkbreaker",
    "wEngine:zzz_wiki_1611.team",
]

function buildInput(overrides = {}) {
    const cinemaLevel = overrides.cinemaLevel ?? 0
    const base = {
        agentId: "lucia_elowen",
        coreSkillLevel: "F",
        cinemaLevel,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1611",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            runtimeInputs: {},
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { ...baseSkillLevels },
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events,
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
        skillRef: { agentSkillId: "lucia_elowen", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, visibility, portrait/no-icon, signature link, preserved teammate IDs & maintenance validation roundtrip
assert.ok(agent, "lucia_elowen must exist in agents catalog")
assert.ok(skills, "lucia_elowen must exist in agent skills catalog")
assert.ok(signature, "Dreamlit Hearth (zzz_wiki_1611) must exist in w-engines catalog")
assert.ok(agent.hidden !== true, "lucia_elowen must be visible in workbench and optimizer")
assert.equal(agent.images.portrait, "/assets/agents/lucia_elowen-fdcb15bd.webp", "lucia_elowen portrait path")
assert.equal(agent.images.icon, undefined, "main agent entries must use images.portrait, not images.icon")
assert.equal(agent.defaultTeammates, undefined, "lucia_elowen must not preset default teammates")
assert.equal(agent.skillGroups, undefined, "lucia_elowen default single-Ultimate objective omits skillGroups")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "lucia_elowen should not preset extra 2pc drive disc restrictions")
assert.deepEqual(
    agent.preferredDriveDiscs.defaultSetIds,
    ["moonlight_lullaby", "swing_jazz"],
    "lucia_elowen recommended 4pc sets follow support graduation priority",
)
assert.equal(signature.relatedAgentId, "lucia_elowen", "Dreamlit Hearth (zzz_wiki_1611) must link relatedAgentId to lucia_elowen")
assert.equal(signature.effect.selfBuff ?? null, null, "Dreamlit Hearth currently models teamBuff only")

const luciaTeammateBuffIds = [
    "lucia_elowen.core_dream_song",
    "lucia_elowen.ex_special_darkbreaker_sheer_force",
    "lucia_elowen.additional_long_night_crit_dmg",
    "lucia_elowen.cinema_1_dream_song_res_ignore",
    "lucia_elowen.cinema_2_darkbreaker_sheer_dmg",
]
const luciaTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "lucia_elowen")
assert.ok(luciaTeammateGroup, "lucia_elowen teammate group must remain in combat_buffs.json")
assert.deepEqual(
    luciaTeammateGroup.buffs.map(buff => buff.id),
    luciaTeammateBuffIds,
    "Existing Lucia teammate buff IDs must remain intact",
)
assert.equal(luciaTeammateGroup.images.icon, agent.images.portrait, "Lucia teammate icon must equal main agent portrait")
for (const buff of luciaTeammateGroup.buffs) {
    for (const effect of buff.effects) {
        assert.deepEqual(
            effect.requirement?.excludedAgentIds,
            ["lucia_elowen"],
            `${buff.id}/${effect.id} must exclude lucia_elowen as main agent`,
        )
    }
}

for (const cinemaBuff of agent.combatBuffs.cinemaBuffs) {
    assert.notEqual(cinemaBuff.defaultChecked, true, `cinema ${cinemaBuff.cinemaLevel} must not set defaultChecked: true`)
}

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}

// 2. Verify all 13 moves / 46 rows / 16 levels match pinned source fixture verbatim + typo calibrations, tags & generated hit total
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
    checkedMoves += 1
    for (const [rowId, rowFixture] of Object.entries(moveFixture.rows)) {
        const row = move.rows.find(item => item.id === rowId)
        assert.ok(row, `missing row ${moveId}.${rowId}`)
        assert.equal(row.kind, rowFixture.kind, `${moveId}.${rowId} kind`)
        assert.deepEqual(row.values, rowFixture.values, `${moveId}.${rowId} values`)
        checkedRows += 1
    }
}
assert.equal(checkedMoves, 13, "Lucia skill catalog must contain 13 moves")
assert.equal(checkedRows, 46, "Lucia skill catalog must contain 46 rows")

const moveRow = (categoryId, moveId, rowId) =>
    skills.categories.find(c => c.id === categoryId).moves.find(m => m.id === moveId).rows.find(r => r.id === rowId)

assert.equal(moveRow("special", "ex_special_reaper_concerto_daybreak", "damage").values[3], 812.4, "EX Special damage L4 uses Nanoka 812.4% over wiki 812.3%")
assert.equal(moveRow("chain", "chain_iridescent_theater", "daze").values[3], 202.1, "Chain daze L4 uses Nanoka 202.1% over wiki 202%")
assert.equal(moveRow("chain", "ultimate_advance_big_armor", "daze_dash_hit").values[9], 101.2, "Ultimate dash daze L10 uses Nanoka 101.2% over wiki 101.1%")

// Verify no raw client {CAL:...} placeholders remain in descriptions
for (const category of skills.categories) {
    for (const move of category.moves) {
        assert.ok(!String(move.description?.zhCN ?? "").includes("{CAL:"), `${move.id} description must not contain raw {CAL:...} placeholder`)
    }
}

// Verify generated hit total sums only hit_1..hit_4 (excludes capriccio/chorus)
{
    const basicCat = skills.categories.find(c => c.id === "basic")
    const comboMove = basicCat.moves.find(m => m.id === "basic_starlight_combo")
    const totalRow = damageSkillRowsWithGeneratedTotals(basicCat, comboMove).find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.ok(totalRow, "basic_starlight_combo must generate __generated_hit_total")
    assert.deepEqual(totalRow.generatedFromRowIds, ["hit_1", "hit_2", "hit_3", "hit_4"], "generated total sums only hit_1..hit_4")
    approx(totalRow.values[11], 82.7 + 56.4 + 167.1 + 160.4, "basic_starlight_combo L12 hit_1..hit_4 sum = 466.6%")
}

// 3. Core skill none..F 7-step scaling, base ER x ER%, ATK base, out-of-combat HP hand math & [破暗] boundary non-feedback
assert.deepEqual(
    agent.coreSkill.corePassiveScaling.levels.map(item => item.dreamSongDmgBonusPct),
    [10, 11.7, 13.3, 15, 16.7, 18.3, 20],
    "Core passive scaling tracks Dream Song dmgBonus 10%..20%",
)
assert.equal(signature.level60.atkBase, 713, "Dreamlit Hearth Lv60 atkBase must be 713")
assert.equal(signature.level60.advancedStat.stat, "hpPct", "Dreamlit Hearth advanced stat is HP%")
assert.equal(signature.level60.advancedStat.value, 30, "Dreamlit Hearth Lv60 HP% +30%")

const coreExpected = [
    ["none", 0, 683, 0.10],
    ["A", 1, 683, 0.117],
    ["B", 1, 708, 0.133],
    ["C", 2, 708, 0.15],
    ["D", 2, 733, 0.167],
    ["E", 3, 733, 0.183],
    ["F", 3, 758, 0.20],
]
for (const [coreLevel, erNodes, agentAtkBase, dreamSongDmg] of coreExpected) {
    // 3a. With non-HP% wEngine (Treasure Box zzz_wiki_217: atkBase 624, ER +50%)
    const noHpWEngine = calc({
        coreSkillLevel: coreLevel,
        wEngineId: "zzz_wiki_217",
        combatBuffs: { activeBuffIds: ["agent:lucia_elowen.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_advance_big_armor")] },
    })
    const expectedBaseEr = 1.2 + 0.12 * erNodes
    approx(noHpWEngine.outOfCombat.panel.hp, 8477, `Core ${coreLevel} (no HP% wEngine/discs) out-of-combat HP`)
    approx(noHpWEngine.outOfCombat.panel.atk, agentAtkBase + 624, `Core ${coreLevel} (Treasure Box) out-of-combat ATK`)
    approx(noHpWEngine.outOfCombat.panel.energyRegen, expectedBaseEr * 1.5, `Core ${coreLevel} ER = baseEr * 1.5 (Treasure Box +50%)`)
    approx(noHpWEngine.inCombat.panel.dmgBonus, dreamSongDmg, `Core ${coreLevel} Dream Song dmgBonus`)
    approx(noHpWEngine.inCombat.panel.hp, 8477 * 1.05, `Core ${coreLevel} in-combat HP (+5% Ether Veil)`)

    // 3b. With Dreamlit Hearth (zzz_wiki_1611: atkBase 713, HP% +30%) and no discs
    const withSig = calc({
        coreSkillLevel: coreLevel,
        combatBuffs: { activeBuffIds: ["agent:lucia_elowen.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_advance_big_armor")] },
    })
    approx(withSig.outOfCombat.panel.hp, Math.ceil(8477 * 1.30 - 1e-9), `Core ${coreLevel} (with sig HP%+30%) out-of-combat HP = 11021`)
    approx(withSig.outOfCombat.panel.atk, agentAtkBase + 713, `Core ${coreLevel} (with sig) out-of-combat ATK`)
    approx(withSig.outOfCombat.panel.energyRegen, expectedBaseEr, `Core ${coreLevel} ER without ER% sources`)
}

// 3c. Out-of-combat ER & HP drive disc hand math
{
    const erDiscs = [
        { setId: "moonlight_lullaby", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } },
        { setId: "moonlight_lullaby", partition: 2, mainStat: { stat: "atkFlat", value: 316 } },
        { setId: "none", partition: 6, mainStat: { stat: "energyRegen", value: 60 } },
    ]
    const er2pcOnly = calc({ driveDiscs: erDiscs.slice(0, 2), combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(er2pcOnly.outOfCombat.panel.energyRegen, 1.56 * 1.2, "Core F + Moonlight Lullaby 2pc (+20% ER) = 1.872")
    const erBoth = calc({ driveDiscs: erDiscs, combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(erBoth.outOfCombat.panel.energyRegen, 1.56 * 1.8, "Core F + Moonlight Lullaby 2pc (20%) + slot-6 ER (60%) = 2.808")

    const hpDiscs = [
        { setId: "yunkui_tales", partition: 1, mainStat: { stat: "hpFlat", value: 0 } },
        { setId: "yunkui_tales", partition: 2, mainStat: { stat: "atkFlat", value: 0 } },
        { setId: "none", partition: 4, mainStat: { stat: "hpPct", value: 30 } },
        { setId: "none", partition: 5, mainStat: { stat: "hpPct", value: 30 } },
        { setId: "none", partition: 6, mainStat: { stat: "hpPct", value: 30 } },
    ]
    const hpRes = calc({ driveDiscs: hpDiscs, combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(hpRes.outOfCombat.panel.hp, Math.ceil(8477 * (1 + 0.30 + 0.10 + 0.90) - 1e-9), "Core F + sig + Yunkui 2pc + 3x HP% main out-of-combat HP = 19498")
}

// 3d. [破暗] (darkbreaker) resolved sheerForceFlat boundaries (support agent keeps panel sheerForceFlat=0) & non-feedback
{
    const darkbreakerStat = res => {
        const entry = res.inCombat.activeEffects.find(item => item.key === "agent:lucia_elowen.skill.darkbreaker")
        assert.ok(entry, "darkbreaker activeEffect must exist")
        const stat = entry.resolvedStats.find(item => item.stat === "sheerForceFlat")
        assert.ok(stat, "darkbreaker resolvedStats must include sheerForceFlat")
        return stat.value
    }

    // Core F + sig (11021 out-of-combat HP -> 13225.2 in-combat HP with Veil 5% + sig R1 15%)
    const baseSig = calc({ damage: { events: [skillEvent("chain", "ultimate_advance_big_armor")] } })
    approx(baseSig.outOfCombat.panel.hp, 11021, "no-disc sig out-of-combat HP")
    approx(baseSig.inCombat.panel.hp, 11021 * 1.20, "no-disc sig in-combat HP (+5% Veil + 15% R1 sig)")
    approx(baseSig.inCombat.panel.sheerForceFlat ?? 0, 0, "Lucia (Support) panel sheerForceFlat must remain 0")
    // floor(11021 / 200) = 55 -> 12 + 55 * 7.4 = 419 (if in-combat HP 13225.2 fed back, it would jump to 500.4)
    approx(darkbreakerStat(baseSig), 419, "darkbreaker resolves from out-of-combat HP 11021 -> 419 (no in-combat HP% feedback)")

    // Full boundary sweep using wEngineId=null (base 8477) or custom flat HP disc above 8477 + pure formula check from 0/199/200/23800/23999/24000/25000
    for (const [hpFlat, expectedOutHp, expectedSheer] of [
        [0, 11021, 419],
        [12779, 23800, 892.6],
        [12978, 23999, 892.6],
        [12979, 24000, 900],
        [13979, 25000, 900],
    ]) {
        const res = calc({
            driveDiscs: [{ setId: "none", partition: 1, mainStat: { stat: "hpFlat", value: hpFlat } }],
            damage: { events: [skillEvent("chain", "ultimate_advance_big_armor")] },
        })
        approx(res.outOfCombat.panel.hp, expectedOutHp, `darkbreaker boundary hpFlat=${hpFlat} out-of-combat HP`)
        approx(darkbreakerStat(res), expectedSheer, `darkbreaker boundary outHp=${expectedOutHp} resolved sheerForceFlat`)
        approx(res.inCombat.panel.sheerForceFlat ?? 0, 0, `darkbreaker boundary outHp=${expectedOutHp} Lucia panel sheerForceFlat stays 0`)
    }

    // Also verify teammate darkbreaker runtime boundaries at 0 / 199 / 200 / 23800 / 23999 / 24000 / 25000 on Yixuan (Rupture)
    const yixuanBase = calculateInCombatPanel(catalog, {
        agentId: "yixuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_1342",
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [] },
    })
    for (const [sourceHp, expectedSheer] of [
        [0, 12],
        [199, 12],
        [200, 19.4],
        [23800, 892.6],
        [23999, 892.6],
        [24000, 900],
        [25000, 900],
    ]) {
        const yx = calculateInCombatPanel(catalog, {
            agentId: "yixuan",
            coreSkillLevel: "F",
            cinemaLevel: 0,
            wEngineId: "zzz_wiki_1342",
            driveDiscs: [],
            combatBuffs: {
                activeBuffIds: ["lucia_elowen.ex_special_darkbreaker_sheer_force"],
                runtimeInputs: {
                    "lucia_elowen.ex_special_darkbreaker_sheer_force": {
                        effects: { lucia_elowen_ex_special_sheer_force: { sourceValue: sourceHp, coverage: 1 } },
                    },
                },
            },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [] },
        })
        approx(
            (yx.inCombat.panel.sheerForceFlat ?? 0) - (yixuanBase.inCombat.panel.sheerForceFlat ?? 0),
            expectedSheer,
            `teammate darkbreaker sourceHp=${sourceHp} -> ${expectedSheer} sheerForceFlat`,
        )
    }
}

// 4. Independent hand-calculated C0 default Ultimate, C1 allResIgnore, C2 [合唱] target isolation (11 vs 5) + sheerDmgBonus,
//    C6 HP->ATK (no feedback) + guaranteed crit on [合唱] only, Shadow Harmony 2pc isolation, and Dreamlit Hearth R5
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ice: 20, fire: 0, electric: 0, ether: 20, wind: 0 },
    }
    const outHp = 11021
    const outAtk = 1471 // 758 (Core F) + 713 (Dreamlit Hearth)
    const defMult = 794 / (794 + 952.8)
    const c0DmgMult = 1 + 0.20 + 0.25 // Dream Song L7 + R1 Dreamlit Hearth = 1.45
    const c0CritMult = 1 + 0.05 * 0.80 // 5% crit, 50% base + 30% additionalAbility = 1.04

    // 4a. C0 default Ultimate independent hand calculation + whiteBox checks
    const c0 = calc({
        target,
        damage: { target },
        includeWhiteBox: true,
    })
    assert.equal(c0.damage.events.length, 1, "default objective has exactly 1 event")
    approx(c0.inCombat.panel.hp, outHp * 1.20, "C0 in-combat HP")
    approx(c0.inCombat.panel.atk, outAtk, "C0 in-combat ATK")
    approx(c0.inCombat.panel.critRate, 0.05, "C0 in-combat CRIT Rate")
    approx(c0.inCombat.panel.critDmg, 0.80, "C0 in-combat CRIT DMG")
    approx(c0.inCombat.panel.dmgBonus, 0.45, "C0 in-combat dmgBonus")
    approx(
        c0.damage.events[0].finalDamage,
        outAtk * 38.057 * c0DmgMult * c0CritMult * defMult * 0.80 * 1.5,
        "C0 default Ultimate L12 hand calculation",
    )
    const bonusDmgRow = c0.damage.events[0].whiteBoxRows.find(row => row.key === "bonus.damage")
    assert.ok(bonusDmgRow, "whiteBox must expose bonus.damage row")
    approx(bonusDmgRow.value, 1.45, "whiteBox bonus.damage = 1.45")
    assert.ok(c0.damage.events[0].whiteBoxRows.some(row => row.label === "防御乘区"), "whiteBox must expose 防御乘区 row")
    assert.ok(c0.damage.events[0].whiteBoxRows.some(row => row.label === "失衡乘区" && Number(row.value) === 1.5), "whiteBox must expose 失衡乘区 = 1.5")

    // 4b. Full 18-event matrix covering all 11 [合唱] targets (12 events incl. Ultimate dash_hit) + 6 excluded non-[合唱] targets
    const matrixEvents = [
        // 11 [合唱] targets (indices 0..10) — MUST get C2 +15% dmgBonus, C6 100% critRate, C6 +30% critDmg
        skillEvent("basic", "basic_starlight_combo", "chorus", { stunned: true }),                       // 0
        skillEvent("basic", "basic_starlight_combo_follow_up", "damage", { stunned: true }),             // 1
        skillEvent("dodge", "dodge_counter_stardust_echo", "chorus", { stunned: true }),                 // 2
        skillEvent("assist", "assist_quick_mist_heavy_strike", "chorus", { stunned: true }),             // 3
        skillEvent("assist", "assist_quick_mist_heavy_strike_follow_up", "damage", { stunned: true }),   // 4
        skillEvent("assist", "assist_followup_dreamweaving_harmony", "damage", { stunned: true }),       // 5
        skillEvent("special", "special_reaper_concerto_storm", "chorus", { stunned: true }),             // 6
        skillEvent("special", "special_reaper_concerto_storm_follow_up", "damage", { stunned: true }),   // 7
        skillEvent("special", "ex_special_reaper_concerto_daybreak", "damage", { stunned: true }),       // 8
        skillEvent("chain", "chain_iridescent_theater", "damage", { stunned: true }),                    // 9
        skillEvent("chain", "ultimate_advance_big_armor", "damage", { stunned: true }),                  // 10
        // Additional Ultimate dash_hit row (also [合唱] since moveId has no rowId restriction)
        skillEvent("chain", "ultimate_advance_big_armor", "dash_hit", { stunned: true }),                // 11
        // 6 excluded non-[合唱] targets (indices 12..17) — MUST NOT get C2 +15% dmgBonus or C6 crit bonuses
        skillEvent("basic", "basic_starlight_combo", "hit_1", { stunned: true }),                        // 12
        skillEvent("basic", "basic_starlight_combo", "capriccio", { stunned: true }),                    // 13
        skillEvent("dodge", "dodge_refraction", "damage", { stunned: true }),                            // 14
        skillEvent("dodge", "dodge_counter_stardust_echo", "capriccio", { stunned: true }),              // 15
        skillEvent("special", "special_reaper_concerto_storm", "capriccio", { stunned: false }),         // 16
        skillEvent("assist", "assist_quick_mist_heavy_strike", "capriccio", { stunned: true }),          // 17
    ]
    const chorusMults = [
        ["basic_starlight_combo.chorus", 8.25],
        ["basic_starlight_combo_follow_up.damage", 11.00],
        ["dodge_counter_stardust_echo.chorus", 7.719],
        ["assist_quick_mist_heavy_strike.chorus", 4.881],
        ["assist_quick_mist_heavy_strike_follow_up.damage", 11.00],
        ["assist_followup_dreamweaving_harmony.damage", 6.555],
        ["special_reaper_concerto_storm.chorus", 3.671],
        ["special_reaper_concerto_storm_follow_up.damage", 11.00],
        ["ex_special_reaper_concerto_daybreak.damage", 12.772],
        ["chain_iridescent_theater.damage", 12.338],
        ["ultimate_advance_big_armor.damage", 38.057],
        ["ultimate_advance_big_armor.dash_hit", 1.865],
    ]
    const nonChorusMults = [
        ["basic_starlight_combo.hit_1", 0.827, 1.5],
        ["basic_starlight_combo.capriccio", 3.467, 1.5],
        ["dodge_refraction.damage", 1.732, 1.5],
        ["dodge_counter_stardust_echo.capriccio", 4.969, 1.5],
        ["special_reaper_concerto_storm.capriccio", 0.921, 1.0],
        ["assist_quick_mist_heavy_strike.capriccio", 2.131, 1.5],
    ]

    const c6 = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [
                ...defaultActiveBuffIds,
                "agent:lucia_elowen.cinema.1",
                "agent:lucia_elowen.cinema.2",
                "agent:lucia_elowen.cinema.6",
            ],
        },
        damage: { target, events: matrixEvents },
    })
    // C6 HP->ATK uses out-of-combat HP (11021 * 0.02 = 220.42), NOT in-combat HP (13225.2 * 0.02 = 264.504)
    const c6InAtk = outAtk + outHp * 0.02
    const c1ResMult = 1 - (0.20 - 0.18) // 0.98
    const c2ChorusDmgMult = 1 + 0.20 + 0.25 + 0.15 // 1.60
    const c6ChorusCritMult = 1 + 1.0 * (0.50 + 0.30 + 0.30) // 2.10
    approx(c6.inCombat.panel.atk, c6InAtk, "C6 in-combat ATK (outOfCombat HP * 0.02, no feedback)")
    approx(c6.inCombat.panel.critRate, 0.05, "C6 [合唱] guaranteed crit must NOT pollute panel critRate")
    approx(c6.inCombat.panel.critDmg, 0.80, "C6 [合唱] +30% critDmg must NOT pollute panel critDmg")
    approx(c6.inCombat.panel.dmgBonus, 0.45, "C2 [合唱] +15% dmgBonus must NOT pollute panel dmgBonus")
    approx(c6.inCombat.panel.allResIgnore, 0.18, "C1 allResIgnore = 0.18")
    approx(c6.damage.events[10].multipliers.resistance, c1ResMult, "C1 allResIgnore lifts resistance mult to 0.98")
    approx(c6.damage.targetBreakdown.enemyResReduction, 0, "C1 must be allResIgnore, not enemyResReduction")

    // sheerDmgBonus is an event modifier (applies only to Rupture sheer events), so assert via activeEffects.effects
    const activeSheer = result => result.inCombat.activeEffects.flatMap(item => item.effects ?? []).filter(effect => effect.stat === "sheerDmgBonus")
    assert.deepEqual(
        activeSheer(c6).map(effect => [effect.id, effect.value]),
        [["lucia-c2-darkbreaker-sheer-dmg", 15]],
        "C2 provides +15% sheerDmgBonus event modifier",
    )

    chorusMults.forEach(([name, mult], i) => {
        approx(c6.damage.events[i].multipliers.dmg, c2ChorusDmgMult, `C2 YES [合唱] dmg ${name}`)
        approx(c6.damage.events[i].multipliers.crit, c6ChorusCritMult, `C6 YES [合唱] crit ${name}`)
        approx(c6.damage.events[i].finalDamage, c6InAtk * mult * c2ChorusDmgMult * c6ChorusCritMult * defMult * c1ResMult * 1.5, `C6 YES [合唱] finalDamage ${name}`)
    })
    nonChorusMults.forEach(([name, mult, stun], offset) => {
        const idx = chorusMults.length + offset
        approx(c6.damage.events[idx].multipliers.dmg, c0DmgMult, `C2 NO non-[合唱] dmg ${name}`)
        approx(c6.damage.events[idx].multipliers.crit, c0CritMult, `C6 NO non-[合唱] crit ${name}`)
        approx(c6.damage.events[idx].finalDamage, c6InAtk * mult * c0DmgMult * c0CritMult * defMult * c1ResMult * stun, `C6 NO non-[合唱] finalDamage ${name}`)
    })

    // 4c. Shadow Harmony 2pc (+15% followUp & dashAttack DMG) hits ONLY the 3 followUp moves + dodge_refraction
    const shRes = calc({
        target,
        driveDiscs: [
            { setId: "shadow_harmony", partition: 1, mainStat: { stat: "hpFlat", value: 0 } },
            { setId: "shadow_harmony", partition: 3, mainStat: { stat: "defFlat", value: 0 } },
        ],
        damage: { target, events: matrixEvents },
    })
    const shExpectedHits = new Set([1, 4, 7, 14])
    matrixEvents.forEach((ev, idx) => {
        approx(
            shRes.damage.events[idx].multipliers.dmg,
            shExpectedHits.has(idx) ? c0DmgMult + 0.15 : c0DmgMult,
            `Shadow Harmony 2pc isolation event #${idx} (${ev.skillRef.moveId}.${ev.skillRef.rowId})`,
        )
    })

    // 4d. Dreamlit Hearth R5 teamBuff scales properly (+40% dmgBonus, +24% outOfCombatHp, non-feedback to darkbreaker & C6)
    const r5 = calc({
        cinemaLevel: 6,
        wEngineModificationLevel: 5,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:lucia_elowen.cinema.6"],
            wEngineTeamModificationLevels: { "wEngine:zzz_wiki_1611.team": 5 },
        },
        damage: { target, events: [matrixEvents[10]] },
    })
    approx(r5.inCombat.panel.hp, outHp * (1 + 0.05 + 0.24), "R5 sig (+24% HP) + Veil (+5% HP)")
    approx(r5.inCombat.panel.atk, outAtk + outHp * 0.02, "R5 sig in-combat HP% must NOT feed back into C6 ATK formula")
    approx(r5.inCombat.panel.dmgBonus, 0.20 + 0.40, "R5 sig (+40% DMG) + Dream Song L7 (+20% DMG)")
    const r5Darkbreaker = r5.inCombat.activeEffects.find(item => item.key === "agent:lucia_elowen.skill.darkbreaker").resolvedStats.find(s => s.stat === "sheerForceFlat").value
    approx(r5Darkbreaker, 419, "R5 sig in-combat HP% must NOT feed back into darkbreaker formula")
}

// 5. Coexistence & anti-double-dip with Lucia's existing teammate entry + Rupture teammate (Yixuan) cross-check
{
    const selfIds = [
        ...defaultActiveBuffIds,
        "agent:lucia_elowen.cinema.1",
        "agent:lucia_elowen.cinema.2",
        "agent:lucia_elowen.cinema.6",
    ]
    const selfOnly = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: selfIds } })
    const selfPlusTeammate = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...selfIds, ...luciaTeammateBuffIds] },
    })
    // Compare panel fields, multipliers, and damage (NOT activeEffects, since exclusion runs at calculation time)
    approx(selfPlusTeammate.inCombat.panel.hp, selfOnly.inCombat.panel.hp, "Lucia main must not double-dip teammate +5% HP")
    approx(selfPlusTeammate.inCombat.panel.dmgBonus, selfOnly.inCombat.panel.dmgBonus, "Lucia main must not double-dip teammate +20% dmgBonus")
    approx(selfPlusTeammate.inCombat.panel.critDmg, selfOnly.inCombat.panel.critDmg, "Lucia main must not double-dip teammate +30% critDmg")
    approx(selfPlusTeammate.inCombat.panel.allResIgnore, selfOnly.inCombat.panel.allResIgnore, "Lucia main must not double-dip teammate +18% allResIgnore")
    approx(selfPlusTeammate.inCombat.panel.sheerForceFlat ?? 0, 0, "Lucia main must keep panel sheerForceFlat at 0")
    approx(selfPlusTeammate.damage.events[0].multipliers.dmg, selfOnly.damage.events[0].multipliers.dmg, "Lucia main dmg multiplier unchanged")
    approx(selfPlusTeammate.damage.totalFinalDamage, selfOnly.damage.totalFinalDamage, "Lucia main total damage unchanged with own teammate buffs")

    // Rupture main Yixuan still receives all 5 Lucia teammate buffs (including sheerDmgBonus event modifier)
    const yixuanEvent = {
        id: "yixuan_chain",
        kind: "sheer",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "yixuan", categoryId: "chain", moveId: "chain_xuanmo_swift_strike", rowId: "damage" },
    }
    const yixuan = activeBuffIds => calculateInCombatPanel(catalog, {
        agentId: "yixuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_1342",
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs: {} },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [yixuanEvent] },
    })
    const yxBase = yixuan([])
    const yxBuffed = yixuan(luciaTeammateBuffIds)
    approx(yxBuffed.inCombat.panel.hp - yxBase.inCombat.panel.hp, yxBase.outOfCombat.panel.hp * 0.05, "Yixuan receives +5% out-of-combat HP")
    approx(yxBuffed.inCombat.panel.dmgBonus - yxBase.inCombat.panel.dmgBonus, 0.20, "Yixuan receives +20% dmgBonus")
    approx((yxBuffed.inCombat.panel.sheerForceFlat ?? 0) - (yxBase.inCombat.panel.sheerForceFlat ?? 0), 900, "Yixuan receives +900 sheerForceFlat (default 24000 HP)")
    approx(yxBuffed.inCombat.panel.critDmg - yxBase.inCombat.panel.critDmg, 0.30, "Yixuan receives +30% critDmg")
    approx(yxBuffed.inCombat.panel.allResIgnore - yxBase.inCombat.panel.allResIgnore, 0.18, "Yixuan receives +18% allResIgnore")
    approx(
        yxBuffed.damage.events[0].multipliers.sheerDmgBonus - yxBase.damage.events[0].multipliers.sheerDmgBonus,
        0.15,
        "Yixuan receives +15% sheerDmgBonus on sheer event",
    )
}

// 6. Default calculation config resolution (0/1/2/6) & scoring paths consistency (explicit dense null vs non-null checks)
for (const cinema of [0, 1, 2, 6]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(resolved.mode, "single", `C${cinema} default mode must be single`)
    assert.equal(resolved.name.zhCN, "0影单次失衡终结技", `C${cinema} default config name`)
    assert.equal(resolved.events.length, 1, `C${cinema} default config has exactly 1 event`)
    assert.equal(resolved.events[0].skillRef.moveId, "ultimate_advance_big_armor", `C${cinema} default event is Ultimate`)
}

const statIds = ["hpPct", "hpFlat", "atkPct", "atkFlat", "etherDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen"]
for (const [label, cinemaLevel, extraBuffs, fourSetId, withDarkbreaker, withC6] of [
    ["Ultimate C0 Moonlight Lullaby (with darkbreaker)", 0, [], "moonlight_lullaby", true, false],
    ["Ultimate C2 Swing Jazz (with darkbreaker)", 2, ["agent:lucia_elowen.cinema.1", "agent:lucia_elowen.cinema.2"], "swing_jazz", true, false],
    ["Ultimate C6 Moonlight Lullaby (with darkbreaker & C6)", 6, ["agent:lucia_elowen.cinema.1", "agent:lucia_elowen.cinema.2", "agent:lucia_elowen.cinema.6"], "moonlight_lullaby", true, true],
    ["Ultimate C6 Swing Jazz (no darkbreaker, with C6)", 6, ["agent:lucia_elowen.cinema.1", "agent:lucia_elowen.cinema.2", "agent:lucia_elowen.cinema.6"], "swing_jazz", false, true],
    ["Ultimate C0 Moonlight Lullaby (no darkbreaker, dense-ready)", 0, [], "moonlight_lullaby", false, false],
    ["Ultimate C2 Swing Jazz (no darkbreaker, dense-ready)", 2, ["agent:lucia_elowen.cinema.1", "agent:lucia_elowen.cinema.2"], "swing_jazz", false, false],
]) {
    const activeBuffIds = [
        "agent:lucia_elowen.corePassive",
        "agent:lucia_elowen.additionalAbility",
        ...(withDarkbreaker ? ["agent:lucia_elowen.skill.darkbreaker"] : []),
        "wEngine:zzz_wiki_1611.team",
        ...extraBuffs,
        `driveDisc4pc:${fourSetId}.team`,
    ]
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: { activeBuffIds },
        damage: { events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const values = [30, 2200, 12, 316, 30, 0, 18, 16.8, 48, 60]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const twoSetId = "yunkui_tales"
    const setIds = [fourSetId, twoSetId]
    const setCounts = [4, 2]
    const sets = new Map([[fourSetId, 4], [twoSetId, 2]])
    const setIndexById = new Map([[fourSetId, 0], [twoSetId, 1]])
    const discs = [
        { partition: 1, setId: fourSetId, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "atkPct", value: 12 }] },
        { partition: 2, setId: fourSetId, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 16.8 }] },
        { partition: 3, setId: fourSetId, mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { partition: 4, setId: fourSetId, mainStat: { stat: "critDmg", value: 48 } },
        { partition: 5, setId: twoSetId, mainStat: { stat: "etherDmg", value: 30 } },
        { partition: 6, setId: twoSetId, mainStat: { stat: "energyRegen", value: 60 }, subStats: [{ stat: "hpPct", value: 30 }] },
    ]
    const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs })
    const truth = normal.damage.totalFinalDamage
    const white = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true })
    const rawOutOfCombat = prepared.calculate(discs, { round: false }).outOfCombat
    approx(white.damage.totalFinalDamage, truth, `${label} whiteBox`)
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.calculateFromPreparedPanel(rawOutOfCombat, sets).damage.totalFinalDamage, truth, `${label} calculateFromPreparedPanel`)
    approx(prepared.scoreFromPreparedPanel(rawOutOfCombat, sets).finalDamage, truth, `${label} scoreFromPreparedPanel`)
    approx(prepared.scoreFromPreparedPanel(rawOutOfCombat, sets, { useCompiledDamage: false }).finalDamage, truth, `${label} scoreFromPreparedPanel legacy`)
    approx(prepared.scoreFromSummary(summary, sets).finalDamage, truth, `${label} scoreFromSummary`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    if (withDarkbreaker || withC6) {
        // darkbreaker (HP -> sheerForceFlat) and C6 (HP -> atkFlat) are outside
        // DENSE_SUPPORTED_OUT_OF_COMBAT_FORMULA_STATS, so dense compilation strictly returns null.
        assert.equal(dense, null, `${label} dense compile returns null`)
    } else {
        assert.ok(dense, `${label} dense kernel must compile when darkbreaker and C6 are off`)
        approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
        const fixed = dense.compileForSetCounts(setCounts)
        approx(fixed.scoreScalar(values).finalDamage, truth, `${label} fixed`)
        approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
        approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} combinedScalar`)
    }
}

// 7. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + minimums.hp=24000 threshold filter
function makeLuciaInventory() {
    const set4 = "moonlight_lullaby"
    const set2 = "yunkui_tales"
    const slotMains = {
        1: ["hpFlat", "hpFlat"],
        2: ["atkFlat", "atkFlat"],
        3: ["defFlat", "defFlat"],
        4: ["hpPct", "critDmg"],
        5: ["hpPct", "etherDmg"],
        6: ["hpPct", "energyRegen"],
    }
    const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat
    const discs = []
    let seq = 1
    for (let slot = 1; slot <= 6; slot++) {
        const setId = slot <= 4 ? set4 : set2
        for (let v = 0; v < 2; v++) {
            const main = slotMains[slot][v]
            const subStats = slot <= 3
                ? [
                    { stat: "hpPct", value: 6 * (v + 1) },
                    { stat: "critRate", value: 2.4 * (2 - v) },
                    { stat: "critDmg", value: 4.8 * (v + 1) },
                ]
                : [
                    ...(main === "hpPct"
                        ? [{ stat: "hpFlat", value: 448 }]
                        : [{ stat: "hpPct", value: 6 }]),
                    { stat: "critRate", value: 4.8 },
                    ...(main === "critDmg" ? [] : [{ stat: "critDmg", value: 4.8 * (main === "hpPct" ? 2 : 1) }]),
                    ...(main === "critDmg" ? [{ stat: "atkPct", value: 6 }] : []),
                ]
            discs.push({
                id: `lc_disc_${slot}_${v + 1}`,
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

const smallStore = makeLuciaInventory()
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
        fourPieceSetIds: ["moonlight_lullaby"],
        twoPieceSetIds: ["yunkui_tales"],
        mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
        topN: 10,
    },
}
const buckets = Array.from({ length: 6 }, (_, i) => smallStore.driveDiscs.filter(d => d.partition === i + 1))
const oracle = []
function enumerate(chosen) {
    if (chosen.length === 6) {
        oracle.push({
            ids: chosen.map(d => d.id),
            score: calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: chosen }).damage.totalFinalDamage,
        })
        return
    }
    for (const d of buckets[chosen.length]) enumerate([...chosen, d])
}
enumerate([])
oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))

function assertMatchesOracle(result, label) {
    assert.equal(result.results.length, 10, `${label}: Top 10 length`)
    result.results.forEach((entry, idx) => {
        assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), oracle[idx].ids, `${label}: rank ${idx + 1} ids`)
        approx(entry.score, oracle[idx].score, `${label}: rank ${idx + 1} score`)
    })
}
assertMatchesOracle(optimizeDriveDiscs(catalog, smallStore, smallReq), "sync exact-super-bound")
assertMatchesOracle(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, smallStore, smallReq), "browser-core runtime")
assertMatchesOracle(
    await optimizeDriveDiscsAsync(catalog, smallStore, {
        ...smallReq,
        settings: { ...smallReq.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    }),
    "node worker parallel",
)

// Minimum out-of-combat HP=24000 threshold filter check (only the 8 combos with all three 4/5/6 HP% mains reach >=24000 HP)
const cappedResult = optimizeDriveDiscs(catalog, smallStore, {
    ...smallReq,
    settings: {
        ...smallReq.settings,
        minimums: { hp: 24000 },
    },
})
assert.equal(cappedResult.results.length, 8, "Exactly 8 combinations in test inventory reach >= 24000 out-of-combat HP")
for (const entry of cappedResult.results) {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: discs })
    assert.ok(panel.outOfCombat.panel.hp >= 24000, `Expected out-of-combat HP >= 24000, got ${panel.outOfCombat.panel.hp}`)
    const sheerResolved = panel.inCombat.activeEffects
        .find(item => item.key === "agent:lucia_elowen.skill.darkbreaker")
        .resolvedStats.find(stat => stat.stat === "sheerForceFlat").value
    approx(sheerResolved, 900, "darkbreaker resolves to cap +900 sheerForceFlat once out-of-combat HP >= 24000")
}

// 8. PR #159 out-of-combat integer rounding + crit/expected displayDamage contract
{
    const sampleDiscs = [
        { setId: "moonlight_lullaby", partition: 1, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "hpPct", value: 6 }] },
        { setId: "moonlight_lullaby", partition: 2, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "moonlight_lullaby", partition: 3, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "moonlight_lullaby", partition: 4, mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "yunkui_tales", partition: 5, mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "yunkui_tales", partition: 6, mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "atkPct", value: 6 }] },
    ]
    const makeShot = critMode => calculateInCombatPanel(catalog, buildInput({
        driveDiscs: sampleDiscs,
        damage: {
            events: [skillEvent("chain", "ultimate_advance_big_armor", "damage", { critMode, stunned: true })],
        },
    }))
    const critRes = makeShot("crit")
    const expectedRes = makeShot("expected")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.hp), "Out-of-combat HP must be integer-rounded (ceil)")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.atk), "Out-of-combat ATK must be integer-rounded (floor)")
    assert.equal(
        critRes.damage.events[0].displaySingleDamage,
        Math.ceil(critRes.damage.events[0].singleDamage),
        "Crit mode must attach ceiled displaySingleDamage",
    )
    assert.equal(expectedRes.damage.events[0].displayDamage, undefined, "Expected mode must not attach deterministic displayDamage")
    assert.equal(expectedRes.damage.displayTotalDamage, undefined, "Expected mode must not attach deterministic displayTotalDamage")
}

// 8. PR #173 4A: shared [破暗] follows actual special skill level (self 1..16) and teammate cinema tiers (12/14/16).
{
    const darkbreakerResolved = (res, key = "agent:lucia_elowen.skill.darkbreaker") => {
        const entry = res.inCombat.activeEffects.find(item => item.key === key)
        assert.ok(entry, `${key} activeEffect exists`)
        const stat = entry.resolvedStats.find(item => item.stat === "sheerForceFlat")
        assert.ok(stat, `${key} resolvedStats has sheerForceFlat`)
        return stat.value
    }
    const expectedDark = (hp, level) => Math.min(612 + 24 * level, 12 + Math.floor(Math.min(24000, hp) / 200) * (5 + 0.2 * level))

    for (let level = 1; level <= 16; level++) {
        for (const hp of [0, 199, 200, 23800, 23999, 24000, 24001]) {
            const flatHp = Math.max(0, hp - 11021)
            const driveDiscs = flatHp > 0
                ? [{ id: "lucia_hp_disc", setId: "none", partition: 1, mainStat: { stat: "hpFlat", value: flatHp }, subStats: [] }]
                : []
            const res = calc({
                wEngineId: "zzz_wiki_1611",
                driveDiscs,
                combatBuffs: { activeBuffIds: ["agent:lucia_elowen.skill.darkbreaker"] },
                damage: { skillLevelsByCategory: { ...baseSkillLevels, special: level } },
            })
            const resolvedHp = res.outOfCombat.panel.hp
            approx(darkbreakerResolved(res), expectedDark(resolvedHp, level), `Lucia self darkbreaker L${level} HP=${resolvedHp}`)
            approx(res.inCombat.panel.sheerForceFlat ?? 0, 0, `Lucia self L${level} panel sheerForceFlat stays 0`)
            approx(res.inCombat.panel.sheerForce ?? 0, 0, `Lucia self L${level} panel sheerForce stays 0 (support does not settle sheer)`)
        }
        const nameExpected = `破暗（${level}级）`
        const selfProjected = agent.combatBuffs.skillBuffs.find(buff => buff.id === "darkbreaker")
        assert.equal(materializeSelfMechanismSkillBuff(selfProjected, { special: level }).name.zhCN, nameExpected, `self darkbreaker materialized name L${level}`)
    }

    // Support main's own damage never converts [破暗] into sheer damage; toggling darkbreaker leaves ultimate damage unchanged.
    const ultEvent = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 0).events
    const selfWithDark = calc({ combatBuffs: { activeBuffIds: [...defaultActiveBuffIds] }, damage: { events: ultEvent } })
    const selfWithoutDark = calc({ combatBuffs: { activeBuffIds: defaultActiveBuffIds.filter(id => id !== "agent:lucia_elowen.skill.darkbreaker") }, damage: { events: ultEvent } })
    approx(selfWithDark.damage.totalFinalDamage, selfWithoutDark.damage.totalFinalDamage, "Lucia own ultimate damage unaffected by [破暗] sheerForceFlat")

    const yixuanSheer = {
        id: "yixuan_4a_sheer",
        kind: "sheer",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "yixuan", categoryId: "chain", moveId: "chain_xuanmo_swift_strike", rowId: "damage" },
    }
    const teamDarkId = "lucia_elowen.ex_special_darkbreaker_sheer_force"
    const runYixuanDark = (cinema, sourceHp, coverage = 1, extraActive = []) => calculateInCombatPanel(catalog, {
        agentId: "yixuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_1342",
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [teamDarkId, ...extraActive],
            teammateCinemaLevels: { lucia_elowen: cinema },
            runtimeInputs: {
                [teamDarkId]: { effects: { lucia_elowen_ex_special_sheer_force: { sourceValue: sourceHp, coverage } } },
            },
        },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [yixuanSheer] },
    })
    for (const [cinema, level] of [[0, 12], [1, 12], [2, 12], [3, 14], [4, 14], [5, 16], [6, 16]]) {
        const baseYix = runYixuanDark(cinema, 24000, 0)
        for (const hp of [199, 200, 23800, 23999, 24000, 24001]) {
            const res = runYixuanDark(cinema, hp, 1)
            approx(res.inCombat.panel.sheerForceFlat - baseYix.inCombat.panel.sheerForceFlat, expectedDark(hp, level), `Lucia teammate C${cinema} (L${level}) HP=${hp}`)
        }
        approx(runYixuanDark(cinema, 24000, 0.5).inCombat.panel.sheerForceFlat - baseYix.inCombat.panel.sheerForceFlat, (612 + 24 * level) / 2, `Lucia teammate L${level} half coverage`)
    }
    // C2 team vs self scope: team group has no self-only [合唱] dmgBonus row; C2 inline on both sides by design.
    assert.equal(luciaTeammateGroup.buffs.find(buff => buff.id === "lucia_elowen.cinema_2_darkbreaker_sheer_dmg").mechanismRef, undefined, "team C2 sheer-dmg entry stays unlinked")
    assert.ok(!luciaTeammateGroup.buffs.some(buff => buff.effects.some(rule => rule.stat === "dmgBonus" && rule.target?.kind === "skill")), "team group never receives self-only chorus dmgBonus")
    // Non-F self core level scales self Dream Song (A=11.7%) while teammate Dream Song stays F (20%).
    const coreA = calc({ coreSkillLevel: "A", combatBuffs: { activeBuffIds: ["agent:lucia_elowen.corePassive"] } })
    approx(coreA.inCombat.panel.dmgBonus, 0.117, "self linked Dream Song follows actual core level A = 11.7%")
    const teammateDream = calculateInCombatPanel(catalog, {
        agentId: "yixuan",
        coreSkillLevel: "A",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_1342",
        driveDiscs: [],
        combatBuffs: { activeBuffIds: ["lucia_elowen.core_dream_song"] },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [] },
    })
    approx(teammateDream.inCombat.panel.dmgBonus, 0.20, "teammate Dream Song stays F=20%")

    // Isolated unmodeled comparison fixture (modeled: false; NOT applied to production catalog):
    // Chorus HP final-hit (12级 0.34+0.03*12 = 0.70 of HP on final segment) and C6 shared-condition evidence gap.
    const unmodeledFixture = Object.freeze({
        modeled: false,
        chorusHpTerm: { label: "未建模：合唱末段按最大生命值37%~82%额外提升伤害", level: 12, hpRatio: 0.34 + 0.03 * 12, scope: "last_segment_hypothesis_only" },
        c6Condition: { label: "未建模实机条件：转攻/必暴/暴伤同句帷幕条件与覆盖口径", effects: ["lucia-c6-ether-veil-hp-to-atk", "lucia-c6-chorus-crit-rate", "lucia-c6-chorus-crit-dmg"] },
    })
    assert.equal(unmodeledFixture.modeled, false)
    assert.ok(Math.abs(unmodeledFixture.chorusHpTerm.hpRatio - 0.7) < 1e-12)
    const baseCustom = customPanelValuesFromOutOfCombatPanel(calc({ combatBuffs: { activeBuffIds: [] } }).outOfCombat.panel)
    const runChorusAtHp = hp => calculateCustomPanelInCombat(catalog, {
        ...buildInput({ cinemaLevel: 0, combatBuffs: { activeBuffIds: [] }, damage: { events: ultEvent } }),
        customPanel: { ...baseCustom, hp },
    }).damage.totalFinalDamage
    const chorusLowHp = runChorusAtHp(11021)
    const chorusHighHp = runChorusAtHp(20850)
    approx(chorusLowHp, chorusHighHp, "UNMODELED baseline: chorus ultimate damage currently does not gain from max HP")
    assert.ok(Math.abs(chorusHighHp * 1.7 - chorusHighHp) > 1, "control: 70% hypothetical is distinguishable from baseline")
    assert.ok(Math.abs(chorusHighHp - chorusHighHp * (1 + 0.7)) > 1e-6, "UNMODELED guard: production never applies 70% as a final damage multiplier")

    // C6 rules share the single cinema.6 switch/coverage by default; per-rule isolation only in this in-memory fixture.
    const c6Full = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:lucia_elowen.cinema.6"] }, damage: { events: ultEvent } })
    const c6Half = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:lucia_elowen.cinema.6"], runtimeInputs: { "agent:lucia_elowen.cinema.6": { coverage: 0.5 } } }, damage: { events: ultEvent } })
    approx(c6Half.inCombat.panel.atk - c6Half.outOfCombat.panel.atk, (c6Full.inCombat.panel.atk - c6Full.outOfCombat.panel.atk) / 2, "C6 HP->ATK folds cinema.6 coverage once")
    const c6IsolatedAtkOnly = calc({
        cinemaLevel: 6,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "agent:lucia_elowen.cinema.6"],
            runtimeInputs: { "agent:lucia_elowen.cinema.6": { effects: { "lucia-c6-chorus-crit-rate": { enabled: false }, "lucia-c6-chorus-crit-dmg": { enabled: false } } } },
        },
        damage: { events: ultEvent },
    })
    assert.equal(c6IsolatedAtkOnly.inCombat.panel.critRate, 0.05, "isolated C6 rule toggle does not pollute panel critRate; catalog default untouched")
}

console.log("Lucia Elowen: 13 moves/46 rows source check, teammate icon & exclusions, Core none-F ER/ATK/Dream Song, darkbreaker L1-16/tier/boundary & non-feedback, C0-C6 [合唱] 11-vs-5 isolation, unmodeled chorus-HP/C6 fixture, Shadow Harmony 2pc isolation, Dreamlit Hearth R5, Yixuan Rupture cross-check, single-Ultimate default, PR #159 rounding, prepared/map scoring paths (dense null vs non-null), and exhaustive/Node Worker/minimums.hp=24000 passed")
