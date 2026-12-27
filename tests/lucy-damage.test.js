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
import { calculateCustomPanelInCombat } from "../core/customPanel-core.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { normalizeRuntimeForBuff } from "../core/shared-combat.js"
import {
    GENERATED_HIT_TOTAL_ROW_ID,
    damageSkillRowsWithGeneratedTotals,
} from "../core/skillMultiplierCandidates.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("lucy")
const skills = catalog.agentSkillsMap.get("lucy")
const signature = catalog.wEnginesMap.get("zzz_wiki_486")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/lucy-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 }
const defaultActiveBuffIds = [
    "agent:lucy.corePassive",
    "agent:lucy.additionalAbility",
    "agent:lucy.skill.cheer_on",
]

function buildInput(overrides = {}) {
    const base = {
        agentId: "lucy",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_486",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            runtimeInputs: {},
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { ...baseSkillLevels },
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, overrides.cinemaLevel ?? 0).events,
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
        skillRef: { agentSkillId: "lucy", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, maintenance validation & sanitizer roundtrip, portrait & teammate coexistence
assert.ok(agent, "lucy must exist in agents catalog")
assert.ok(skills, "lucy must exist in agent skills catalog")
assert.ok(signature, "Kaboom the Cannon (zzz_wiki_486) must exist in w_engines catalog")
assert.ok(agent.hidden !== true, "lucy must be visible in workbench and optimizer")
assert.equal(agent.images?.portrait, "/assets/agents/lucy-473f19b2.webp", "lucy must use generated webp portrait")
assert.equal(agent.images?.icon, undefined, "agents.json must not set legacy images.icon")
assert.equal(agent.defaultTeammates, undefined, "lucy must not preset default teammates")
assert.equal(
    agent.combatBuffs.cinemaBuffs.some(buff => buff.defaultChecked === true),
    false,
    "cinemaBuffs must never set defaultChecked: true",
)
assert.equal(agent.cinemaDescriptions.length, 6, "lucy must provide all 6 cinema descriptions")
assert.deepEqual(agent.preferredDriveDiscs.defaultSetIds, ["moonlight_lullaby", "zzz_wiki_1001", "swing_jazz"])
assert.equal(agent.preferredDriveDiscs.defaultSetIds.includes("astral_voice"), false, "astral_voice is Shining Aria, not Astral Voice")

const lucyTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "lucy")
assert.ok(lucyTeammateGroup, "lucy teammate entry must coexist with playable agent entry")
assert.equal(lucyTeammateGroup.images.icon, agent.images.portrait, "lucy teammate icon must reuse the agent portrait")
assert.deepEqual(lucyTeammateGroup.buffs.map(buff => buff.id), ["lucy.ex_special_cheer_on", "lucy.cinema_4.cheer_on_crit_dmg"])
for (const buff of lucyTeammateGroup.buffs) {
    for (const effect of buff.effects) {
        assert.deepEqual(effect.requirement?.excludedAgentIds, ["lucy"], `${buff.id}/${effect.id} must exclude lucy as main agent`)
    }
}
assert.deepEqual(validateMaintenanceItem("agents", agent, catalog), { ok: true, errors: [] }, "agents validation")
assert.deepEqual(validateMaintenanceItem("agentSkills", skills, catalog), { ok: true, errors: [] }, "agentSkills validation")
assert.deepEqual(validateMaintenanceItem("w-engines", signature, catalog), { ok: true, errors: [] }, "w-engines validation")
for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}

// 1b. Default calculation config: 长按强化全垒打高飞球 pop_fly x1（排除小猪独立攻击），非失衡，0–6 影共用；维护回读
{
    for (let cinema = 0; cinema <= 6; cinema++) {
        const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
        assert.equal(resolved.mode, "single", `C${cinema} default mode must be single`)
        assert.equal(resolved.name.zhCN, "0影高飞球", `C${cinema} default name`)
        assert.equal(resolved.selectedEventId, "lucy_ex_pop_fly_non_stun", `C${cinema} selectedEventId`)
        assert.ok(resolved.events.some(ev => ev.id === resolved.selectedEventId), `C${cinema} selectedEventId must reference an existing event`)
        assert.equal(resolved.events.length, 1, `C${cinema} default must have exactly 1 event`)
        const ev = resolved.events[0]
        assert.equal(ev.id, "lucy_ex_pop_fly_non_stun")
        assert.equal(ev.kind, "direct")
        assert.equal(ev.count, 1)
        assert.equal(ev.stunned, false)
        assert.equal(ev.critMode, "expected")
        assert.deepEqual(ev.skillRef, { agentSkillId: "lucy", categoryId: "special", moveId: "ex_special_home_run", rowId: "pop_fly" })
    }
    const cleanedAgent = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
    assert.deepEqual(cleanedAgent.defaultCalculationConfig, agent.defaultCalculationConfig, "maintenance roundtrip preserves defaultCalculationConfig")
    assert.equal(cleanedAgent.verification.defaultObjective, agent.verification.defaultObjective, "maintenance roundtrip preserves verification.defaultObjective")
    assert.ok(agent.verification.defaultObjective.trim().length > 0)
}

// 2. Verify all 14 moves / 43 rows / 16 levels (C6 explosion 1 level) match pinned source fixture verbatim + key HoYoWiki diffs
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
    if (moveFixture.minimumCinemaLevel !== undefined) {
        assert.equal(move.minimumCinemaLevel, moveFixture.minimumCinemaLevel, `${moveId} minimumCinemaLevel`)
    }
    checkedMoves += 1
    for (const [rowId, rowFixture] of Object.entries(moveFixture.rows)) {
        const row = move.rows.find(item => item.id === rowId)
        assert.ok(row, `missing row ${moveId}.${rowId}`)
        assert.equal(row.kind, rowFixture.kind, `${moveId}.${rowId} kind`)
        assert.deepEqual(row.values, rowFixture.values, `${moveId}.${rowId} values`)
        checkedRows += 1
    }
}
assert.equal(checkedMoves, 14, "Lucy skill catalog must contain 14 moves")
assert.equal(checkedRows, 43, "Lucy skill catalog must contain 43 rows")
assert.equal(
    skills.categories.find(c => c.id === "basic").moves.find(m => m.id === "basic_ladys_home_run_physical").rows.find(r => r.id === "hit_1").values[0],
    56.6,
    "Basic physical hit_1 L1 must use Nanoka 56.6% instead of HoYoWiki 55.6%",
)
assert.equal(
    skills.categories.find(c => c.id === "dodge").moves.find(m => m.id === "dodge_counter_returning_fangs").rows.find(r => r.id === "damage").values[9],
    560,
    "Dodge counter L10 must use Nanoka 560% instead of HoYoWiki 586%",
)
assert.equal(
    skills.categories.find(c => c.id === "chain").moves.find(m => m.id === "ultimate_walk_off_home_run").rows.find(r => r.id === "daze").values[15],
    477,
    "Ultimate L16 daze must use Nanoka 477% instead of HoYoWiki 159.3%*3=477.9%",
)

// 3. Core skill none..F scaling (must NOT apply Guard Boar 140%..200% Cheer On multiplier to Lucy herself).
// Self Cheer On reads Lucy's own out-of-combat ATK and follows selected special level L (1..16):
// +min(600, oocAtk * (0.13 + 0.008 * L) + (40 + 4 * L)).
// Kaboom the Cannon (zzz_wiki_486) Lv60: base ATK 624, advanced stat Energy Regen +50%.
approx(signature.level60.atkBase, 624, "Kaboom the Cannon Lv60 atkBase must be 624")
assert.equal(signature.level60.advancedStat.stat, "energyRegen", "Kaboom the Cannon advanced stat is Energy Regen")
assert.equal(signature.level60.advancedStat.value, 50, "Kaboom the Cannon Lv60 Energy Regen +50%")
const cheerOnBonusAt = (oocAtk, skillLevel = 12) => Math.min(600, oocAtk * (0.13 + 0.008 * skillLevel) + 40 + 4 * skillLevel)
const cheerOnBonus = oocAtk => cheerOnBonusAt(oocAtk, 12)
const coreExpected = [
    // [core, Lucy base ATK, A/C/E nodes reached]
    ["none", 583, 0],
    ["A", 583, 1],
    ["B", 608, 1],
    ["C", 608, 2],
    ["D", 633, 2],
    ["E", 633, 3],
    ["F", 658, 3],
]
for (const [coreLevel, agentAtkBase, erNodes] of coreExpected) {
    const res = calc({
        coreSkillLevel: coreLevel,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds] },
    })
    const oocAtk = agentAtkBase + 624
    approx(res.outOfCombat.panel.atk, oocAtk, `Core ${coreLevel} out-of-combat ATK`)
    approx(
        res.inCombat.panel.atk,
        oocAtk + cheerOnBonus(oocAtk),
        `Core ${coreLevel} self Cheer On = L12 22.6% of own initial ATK + 88 (never the boars' 1.4x-2.0x)`,
    )
    approx(res.outOfCombat.panel.critRate, 0.05, `Core ${coreLevel} out-of-combat CRIT Rate`)
    approx(res.outOfCombat.panel.critDmg, 0.5, `Core ${coreLevel} out-of-combat CRIT DMG`)
    approx(
        res.outOfCombat.panel.energyRegen,
        (1.2 + 0.12 * erNodes) * 1.5,
        `Core ${coreLevel} Energy Regen = (1.2 + 0.12 * ${erNodes}) * (1 + 50% signature ER)`,
    )
}
assert.deepEqual(
    agent.coreSkill.corePassiveScaling.levels.map(item => item.guardBoarCheerOnMultiplierPct),
    [140, 150, 160, 170, 180, 190, 200],
    "Core passive scaling tracks Guard Boar Cheer On multiplier 140%..200%",
)

// 3b. Energy Regen: Core A/C/E each add +0.12/s base ER; ER% sources multiply the whole base.
// Time Slice (zzz_wiki_216) has a PEN Ratio advanced stat, isolating the core nodes from ER%.
const lucyErDisc = {
    id: "lucy_er_disc",
    ownerId: "default",
    setId: "none",
    partition: 6,
    rarity: "S",
    level: 15,
    maxLevel: 15,
    mainStat: { stat: "energyRegen", value: 60 },
    subStats: [],
    source: { type: "test", sequence: 1 },
}
for (const [coreLevel, , erNodes] of coreExpected) {
    const res = calc({ coreSkillLevel: coreLevel, wEngineId: "zzz_wiki_216", combatBuffs: { activeBuffIds: [] } })
    approx(res.outOfCombat.panel.energyRegen, 1.2 + 0.12 * erNodes, `Core ${coreLevel} ER without ER% sources`)
}
approx(
    calc({ wEngineId: "zzz_wiki_216", driveDiscs: [lucyErDisc], combatBuffs: { activeBuffIds: [] } }).outOfCombat.panel.energyRegen,
    1.56 * 1.6,
    "Core F + slot-6 ER 60% disc = 1.56 * 1.6 = 2.496",
)
approx(
    calc({ combatBuffs: { activeBuffIds: [] } }).outOfCombat.panel.energyRegen,
    1.56 * 1.5,
    "Core F + Kaboom the Cannon ER 50%, no discs = 1.56 * 1.5 = 2.34",
)

// 4. Hand-calculated Pop Fly and explicit Ultimate, physical/fire split, Cheer On thresholds & anti-double-count
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, fire: -20, ice: 0, electric: 0, ether: 0, wind: 0 },
    }
    const oocAtk = 658 + 624 // 1282
    const atk = oocAtk + (oocAtk * 0.226 + 88) // 1282 + 377.732 = 1659.732 at L12 (below the 600 cap)
    const critMult = 1 + 0.05 * 0.5 // 1.025
    const defMult = 794 / (794 + 952.8)

    const matrixEvents = [
        // 0: Explicit Ultimate (fire, L12 3437.9%, stunned=true) — retained Ultimate mechanism coverage
        skillEvent("chain", "ultimate_walk_off_home_run", "damage", { stunned: true }),
        // 1: EX Special Pop Fly (fire, L12 1073.2%, stunned=true)
        skillEvent("special", "ex_special_home_run", "pop_fly", { stunned: true }),
        // 2: EX Special Line Drive (fire, L12 1017.7%, stunned=false)
        skillEvent("special", "ex_special_home_run", "line_drive", { stunned: false }),
        // 3: Basic Physical hit_1 (physical, L12 113.8%, stunned=true) -> RES +20% (0.8)
        skillEvent("basic", "basic_ladys_home_run_physical", "hit_1", { stunned: true }),
        // 4: Basic Fire hit_1 = 3rd stage (fire, L12 378.1%, stunned=true) -> RES -20% (1.2)
        skillEvent("basic", "basic_ladys_home_run_fire", "hit_1", { stunned: true }),
        // 5: Basic Fire hit_2 = 4th stage (fire, L12 545.4%, stunned=true) -> RES -20% (1.2)
        skillEvent("basic", "basic_ladys_home_run_fire", "hit_2", { stunned: true }),
        // 6: Dash attack (physical, L12 157.6%, stunned=false) -> RES +20% (0.8)
        skillEvent("dodge", "dodge_fearless_boar_rush", "damage", { stunned: false }),
        // 7: Dodge counter (fire, L12 616%, stunned=true) -> RES -20% (1.2)
        skillEvent("dodge", "dodge_counter_returning_fangs", "damage", { stunned: true }),
    ]

    const res = calc({
        target,
        damage: { target, events: matrixEvents },
        includeWhiteBox: true,
    })

    approx(res.inCombat.panel.atk, atk, "Lucy in-combat ATK (1282 + 1282 * 22.6% + 88 at L12)")
    approx(res.damage.events[0].finalDamage, atk * 34.379 * critMult * defMult * 1.2 * 1.5, "0: Ultimate Walk-Off Home Run")
    approx(res.damage.events[1].finalDamage, atk * 10.732 * critMult * defMult * 1.2 * 1.5, "1: EX Special Pop Fly")
    approx(res.damage.events[2].finalDamage, atk * 10.177 * critMult * defMult * 1.2 * 1.0, "2: EX Special Line Drive (unstunned)")
    approx(res.damage.events[3].finalDamage, atk * 1.138 * critMult * defMult * 0.8 * 1.5, "3: Basic Physical hit_1 (+20% physical RES)")
    approx(res.damage.events[4].finalDamage, atk * 3.781 * critMult * defMult * 1.2 * 1.5, "4: Basic Fire 3rd stage (-20% fire RES)")
    approx(res.damage.events[5].finalDamage, atk * 5.454 * critMult * defMult * 1.2 * 1.5, "5: Basic Fire 4th stage (-20% fire RES)")
    approx(res.damage.events[6].finalDamage, atk * 1.576 * critMult * defMult * 0.8 * 1.0, "6: Dash Attack (+20% physical RES)")
    approx(res.damage.events[7].finalDamage, atk * 6.16 * critMult * defMult * 1.2 * 1.5, "7: Dodge Counter (-20% fire RES)")

    // New default single pop_fly: 1 cast, non-stunned (stun mult 1.0, no stun bonus), independent hand calc with self Cheer On ATK
    const defaultPopFly = calc({ target, damage: { target }, includeWhiteBox: true })
    assert.equal(defaultPopFly.damage.events.length, 1, "default pop_fly has exactly 1 event (no boar / no Ultimate)")
    assert.equal(defaultPopFly.damage.events[0].count, 1, "default pop_fly count = 1")
    approx(defaultPopFly.damage.events[0].multipliers.stun, 1.0, "default pop_fly non-stunned stun mult = 1.0")
    approx(
        defaultPopFly.damage.events[0].finalDamage,
        atk * 10.732 * critMult * defMult * 1.2 * 1.0,
        "default pop_fly L12 1073.2% non-stunned hand calculation",
    )
    approx(defaultPopFly.damage.totalFinalDamage, defaultPopFly.damage.events[0].finalDamage, "default pop_fly total equals single event")

    // Self Cheer On follows Lucy's own out-of-combat ATK and selected special level (all 16 levels).
    const selfCheerBuff = agent.combatBuffs.skillBuffs.find(buff => buff.id === "cheer_on")
    assert.ok(selfCheerBuff, "lucy skillBuffs must define cheer_on")
    const selfCheerEffect = selfCheerBuff.effects.find(effect => effect.id === "lucy_self_cheer_on_atk")
    assert.deepEqual(
        { kind: selfCheerEffect.source.kind, stat: selfCheerEffect.source.stat, unit: selfCheerEffect.source.unit },
        { kind: "outOfCombatStat", stat: "atk", unit: "storedValue" },
        "self Cheer On must read Lucy's own out-of-combat ATK",
    )
    for (let skillLevel = 1; skillLevel <= 16; skillLevel++) {
        for (const targetOocAtk of [1282, 1922, 1923, 2082, 2083, 2265, 2266, 3000]) {
            const flatAtk = targetOocAtk - 1282
            const driveDiscs = flatAtk > 0
                ? [{ id: "lucy_atk_disc", ownerId: "default", setId: "none", partition: 2, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "atkFlat", value: flatAtk }, subStats: [], source: { type: "test", sequence: 1 } }]
                : []
            const buffRes = calc({
                driveDiscs,
                damage: { skillLevelsByCategory: { ...baseSkillLevels, special: skillLevel } },
            })
            approx(buffRes.outOfCombat.panel.atk, targetOocAtk, `L${skillLevel} out-of-combat ATK with +${flatAtk} flat ATK`)
            approx(
                buffRes.inCombat.panel.atk - buffRes.outOfCombat.panel.atk,
                cheerOnBonusAt(targetOocAtk, skillLevel),
                `Self Cheer On L${skillLevel} initial ATK=${targetOocAtk}`,
            )
        }
    }
    // Tier thresholds from source formula (13 + 0.8L)% ATK + (40 + 4L), cap 600.
    assert.ok(2265 * 0.226 + 88 < 600 && 2266 * 0.226 + 88 >= 600, "L12 minimum cap ATK is 2266")
    assert.ok(2082 * 0.242 + 96 < 600 && 2083 * 0.242 + 96 >= 600, "L14 minimum cap ATK is 2083")
    assert.ok(1922 * 0.258 + 104 < 600 && 1923 * 0.258 + 104 >= 600, "L16 minimum cap ATK is 1923")
    approx(
        calc({ damage: { skillLevelsByCategory: { ...baseSkillLevels, special: 99 }, events: [matrixEvents[0]] } }).inCombat.panel.atk - oocAtk,
        cheerOnBonusAt(1282, 16),
        "Out-of-range special level clamps to 16",
    )
    const { special: _omitSpecial, ...levelsWithoutSpecial } = baseSkillLevels
    approx(
        calc({ damage: { skillLevelsByCategory: levelsWithoutSpecial, events: [matrixEvents[0]] } }).inCombat.panel.atk - oocAtk,
        cheerOnBonusAt(1282, 12),
        "Missing special level falls back to L12",
    )

    // Anti-double-count: Lucy main activating teammate lucy.ex_special_cheer_on must keep only her own Cheer On
    const doubleActivated = calc({
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "lucy.ex_special_cheer_on"],
        },
    })
    approx(
        doubleActivated.inCombat.panel.atk - doubleActivated.outOfCombat.panel.atk,
        1282 * 0.226 + 88,
        "Lucy main must exclude teammate lucy.ex_special_cheer_on (no extra teammate Cheer On on top of her own)",
    )

    // __generated_hit_total check on split basic moves
    const basicCategory = skills.categories.find(c => c.id === "basic")
    const physBasic = basicCategory.moves.find(m => m.id === "basic_ladys_home_run_physical")
    const fireBasic = basicCategory.moves.find(m => m.id === "basic_ladys_home_run_fire")
    const physTotal = damageSkillRowsWithGeneratedTotals(basicCategory, physBasic).find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    const fireTotal = damageSkillRowsWithGeneratedTotals(basicCategory, fireBasic).find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.deepEqual(physTotal.generatedFromRowIds, ["hit_1", "hit_2"], "Physical basic total must skip hit_3_derived")
    assert.deepEqual(fireTotal.generatedFromRowIds, ["hit_1", "hit_2"], "Fire basic total must sum stages 3 and 4")
    approx(physTotal.values[11], 113.8 + 155.9, "L12 physical basic total (hit_1 + hit_2)")
    approx(fireTotal.values[11], 378.1 + 545.4, "L12 fire basic total (stage 3 + stage 4)")
}

// 5. Cinema 4 (+10% CRIT DMG) & Cinema 6 (300% fire explosion gate across normal/whiteBox/prepared/compiled/dense/indexed + customPanel)
{
    const c4Res = calc({
        cinemaLevel: 4,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:lucy.cinema.4"] },
    })
    approx(c4Res.inCombat.panel.critDmg, 0.6, "Lucy C4 adds +10% CRIT DMG")
    approx(c4Res.damage.events[0].multipliers.critDmg, 0.6, "Lucy C4 event CRIT DMG multiplier")

    const c6Event = [skillEvent("cinema", "cinema_6_fiery_tusks_explosion", "damage", { stunned: true })]
    const statIds = ["atkPct", "atkFlat", "fireDmg", "physicalDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen"]
    const values = [36, 316, 30, 0, 24, 18, 24, 48, 0]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = ["moonlight_lullaby", "hormone_punk"]
    const setCounts = [4, 2]
    const sets = new Map([["moonlight_lullaby", 4], ["hormone_punk", 2]])
    const setIndexById = new Map([["moonlight_lullaby", 0], ["hormone_punk", 1]])

    const c0Payload = buildInput({ cinemaLevel: 0, damage: { events: c6Event } })
    const c0Prepared = createInCombatPanelCalculator(catalog, c0Payload)
    assert.equal(calculateInCombatPanel(catalog, c0Payload).damage.totalFinalDamage, 0, "Lucy C6 explosion at C0 normal === 0")
    assert.equal(calculateInCombatPanel(catalog, { ...c0Payload, includeWhiteBox: true }).damage.totalFinalDamage, 0, "Lucy C6 explosion at C0 whiteBox === 0")
    assert.equal(c0Prepared.calculate([]).damage.totalFinalDamage, 0, "Lucy C6 explosion at C0 prepared === 0")
    assert.equal(c0Prepared.scoreOnlyFromSummary(summary, sets).finalDamage, 0, "Lucy C6 explosion at C0 compiled === 0")
    assert.equal(c0Prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, 0, "Lucy C6 explosion at C0 indexed === 0")
    const c0Dense = c0Prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(c0Dense, "Lucy dense kernel compiles for monotone Cheer On formula")
    assert.equal(c0Dense.scoreDense(values, setCounts).finalDamage, 0, "Lucy C6 explosion at C0 dense === 0")
    assert.equal(c0Dense.compileForSetCounts(setCounts).scoreObjectiveScalar(values).finalDamage, 0, "Lucy C6 explosion at C0 objectiveScalar === 0")
    assert.equal(
        calculateCustomPanelInCombat(catalog, {
            ...c0Payload,
            customPanelConfig: {
                panel: { atk: 2400, critRate: 50, critDmg: 100, fireDmg: 30 },
                fourPieceSetId: "moonlight_lullaby",
                twoPieceSetId: "hormone_punk",
            },
        }).damage.totalFinalDamage,
        0,
        "Lucy C6 explosion at C0 customPanel === 0",
    )

    const c6Res = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:lucy.cinema.4"] },
        damage: { events: c6Event },
    })
    approx(
        c6Res.damage.totalFinalDamage,
        (1282 + 1282 * 0.226 + 88) * 3.0 * (1 + 0.05 * 0.6) * (794 / (794 + 952.8)) * 1.0 * 1.5,
        "Lucy C6 explosion matches 300% ATK fire damage hand calc with L12 Cheer On",
    )
}

// 5b. C4 +10% CRIT DMG depends on [加油！] (is cinema 4, not cinema 2) and folds coverage once; teammates likewise.
{
    const lucyC4Both = calc({
        cinemaLevel: 4,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:lucy.cinema.4", "lucy.cinema_4.cheer_on_crit_dmg"] },
    })
    approx(lucyC4Both.inCombat.panel.critDmg, 0.5 + 0.1, "Lucy main with own C4 + teammate C4 entry gets +10% CRIT DMG once")

    const selfC4Only = calc({
        cinemaLevel: 4,
        combatBuffs: { activeBuffIds: ["agent:lucy.cinema.4"] },
    })
    approx(selfC4Only.inCombat.panel.critDmg, 0.5, "Lucy own C4 gives 0 CRIT DMG when self Cheer On is unchecked")

    for (const [cheerCoverage, c4Coverage, expectedCrit] of [
        [1, 1, 0.6],
        [0.5, 1, 0.55],
        [1, 0.5, 0.55],
        [0, 1, 0.5],
        [1, 0, 0.5],
        [0.5, 0.5, 0.525],
    ]) {
        const res = calc({
            cinemaLevel: 4,
            combatBuffs: {
                activeBuffIds: [...defaultActiveBuffIds, "agent:lucy.cinema.4"],
                runtimeInputs: {
                    "agent:lucy.skill.cheer_on": { effects: { lucy_self_cheer_on_atk: { coverage: cheerCoverage } } },
                    "agent:lucy.cinema.4": { effects: { "lucy-c4-cheer-on-crit-dmg": { coverage: c4Coverage } } },
                },
            },
        })
        approx(res.inCombat.panel.critDmg, expectedCrit, `Self C4 coverage link cheer=${cheerCoverage} c4=${c4Coverage}`)
    }

    const otherMain = (activeBuffIds, runtimeInputs = {}, teammateCinemaLevels = { lucy: 0 }) => calculateInCombatPanel(catalog, {
        agentId: "burnice_white",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_841",
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs, teammateCinemaLevels },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [] },
    })
    const burniceBase = otherMain([])
    const burniceC4Alone = otherMain(["lucy.cinema_4.cheer_on_crit_dmg"])
    approx(burniceC4Alone.inCombat.panel.critDmg - burniceBase.inCombat.panel.critDmg, 0, "Burnice teammate C4 alone without teammate Cheer On gives 0")
    const burniceC4 = otherMain(["lucy.cinema_4.cheer_on_crit_dmg", "lucy.ex_special_cheer_on"])
    approx(burniceC4.inCombat.panel.critDmg - burniceBase.inCombat.panel.critDmg, 0.1, "Burnice receives Lucy teammate C4 +10% CRIT DMG with teammate Cheer On active")
    const burniceC4Half = otherMain(
        ["lucy.cinema_4.cheer_on_crit_dmg", "lucy.ex_special_cheer_on"],
        { "lucy.ex_special_cheer_on": { effects: { lucy_ex_special_cheer_on_atk: { coverage: 0.5 } } } },
    )
    approx(burniceC4Half.inCombat.panel.critDmg - burniceBase.inCombat.panel.critDmg, 0.05, "Burnice teammate C4 follows teammate Cheer On half coverage once")

    const burniceCheer = otherMain(["lucy.ex_special_cheer_on"])
    approx(
        burniceCheer.inCombat.panel.atk - burniceBase.inCombat.panel.atk,
        600,
        "Burnice receives Lucy teammate Cheer On; new default runtime x=2266 reaches +600 even at C0 L12",
    )
    const teammateCheerBuff = lucyTeammateGroup.buffs.find(buff => buff.id === "lucy.ex_special_cheer_on")
    assert.equal(teammateCheerBuff.effects[0].source.defaultValue, 2266, "teammate Cheer On new-select default is 2266")
    for (const [cinema, expectedDefault] of [[0, 600], [2, 600], [3, 600], [4, 600], [5, 600], [6, 600]]) {
        const res = otherMain(["lucy.ex_special_cheer_on"], {}, { lucy: cinema })
        approx(res.inCombat.panel.atk - res.outOfCombat.panel.atk, expectedDefault, `Lucy teammate default 2266 at C${cinema}`)
    }
    // Existing manual 1923 and coverage 0 are preserved, not overwritten by the new default.
    const manual1923 = otherMain(
        ["lucy.ex_special_cheer_on"],
        { "lucy.ex_special_cheer_on": { effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 1923 } } } },
        { lucy: 0 },
    )
    approx(manual1923.inCombat.panel.atk - manual1923.outOfCombat.panel.atk, 1923 * 0.226 + 88, "Saved manual 1923 at C0 L12 yields 522.598")
    const zeroCoverage = otherMain(
        ["lucy.ex_special_cheer_on"],
        { "lucy.ex_special_cheer_on": { effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 1923, coverage: 0 } } } },
        { lucy: 6 },
    )
    approx(zeroCoverage.inCombat.panel.atk - zeroCoverage.outOfCombat.panel.atk, 0, "Saved coverage 0 stays 0")

    const burniceCheer1000 = otherMain(
        ["lucy.ex_special_cheer_on"],
        {
            "lucy.ex_special_cheer_on": normalizeRuntimeForBuff(teammateCheerBuff, {
                effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 1000, coverage: 1 } },
            }),
        },
        { lucy: 0 },
    )
    approx(burniceCheer1000.inCombat.panel.atk - burniceBase.inCombat.panel.atk, 1000 * 0.226 + 88, "teammate Cheer On at L12 x=1000 gives +314")
    for (const [cinema, rate, flat, capMinAtk] of [[0, 0.226, 88, 2266], [3, 0.242, 96, 2083], [5, 0.258, 104, 1923]]) {
        for (const [atk, expected] of [[1000, 1000 * rate + flat], [capMinAtk - 1, (capMinAtk - 1) * rate + flat], [capMinAtk, 600]]) {
            const res = otherMain(
                ["lucy.ex_special_cheer_on"],
                { "lucy.ex_special_cheer_on": { effects: { lucy_ex_special_cheer_on_atk: { sourceValue: atk, coverage: 1 } } } },
                { lucy: cinema },
            )
            approx(res.inCombat.panel.atk - res.outOfCombat.panel.atk, expected, `teammate Cheer On C${cinema} atk=${atk}`)
        }
    }
}

// 6. Map scoring paths parity (normal / whiteBox / prepared / legacy / compiled / indexed) across Moonlight Lullaby, Astral Voice (zzz_wiki_1001), and Swing Jazz
const statIds = ["atkPct", "atkFlat", "fireDmg", "physicalDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen"]
for (const [label, cinemaLevel, extraBuffs, fourSetId, extraCombat = {}] of [
    ["C0 Moonlight Lullaby", 0, [], "moonlight_lullaby"],
    ["C0 Astral Voice (zzz_wiki_1001)", 0, [], "zzz_wiki_1001"],
    ["C4 Swing Jazz", 4, ["agent:lucy.cinema.4"], "swing_jazz"],
    ["C4 Swing Jazz half Cheer coverage", 4, ["agent:lucy.cinema.4"], "swing_jazz", {
        runtimeInputs: { "agent:lucy.skill.cheer_on": { effects: { lucy_self_cheer_on_atk: { coverage: 0.5 } } } },
    }],
    ["C4 Swing Jazz Cheer unchecked (C4 zero)", 4, ["agent:lucy.cinema.4"], "swing_jazz", {
        activeBuffIds: ["agent:lucy.corePassive", "agent:lucy.additionalAbility", "agent:lucy.cinema.4"],
    }],
]) {
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, ...extraBuffs],
            ...extraCombat,
        },
        damage: {
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events,
        },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const values = [36, 316, 30, 0, 24, 18, 24, 48, 0]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const setIds = [fourSetId, "hormone_punk"]
    const setCounts = [4, 2]
    const sets = new Map([[fourSetId, 4], ["hormone_punk", 2]])
    const setIndexById = new Map([[fourSetId, 0], ["hormone_punk", 1]])
    const discs = [
        { setId: fourSetId, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "atkPct", value: 36 }] },
        { setId: fourSetId, mainStat: { stat: "critDmg", value: 48 }, subStats: [{ stat: "critRate", value: 24 }] },
        { setId: fourSetId, mainStat: { stat: "fireDmg", value: 30 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { setId: fourSetId, mainStat: { stat: "penRatio", value: 24 } },
        { setId: "hormone_punk", mainStat: { stat: "hpFlat", value: 0 } },
        { setId: "hormone_punk", mainStat: { stat: "defFlat", value: 0 } },
    ]
    const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs })
    const truth = normal.damage.totalFinalDamage
    approx(calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true }).damage.totalFinalDamage, truth, `${label} whiteBox`)
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    const denseTarget = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(denseTarget, `${label} dense compiles for monotone self Cheer On & C4`)
    approx(denseTarget.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
    const fixed = denseTarget.compileForSetCounts(setCounts)
    approx(fixed.scoreScalar(values).finalDamage, truth, `${label} dense fixed scoreScalar`)
    approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} dense fixed scoreObjectiveScalar`)
    approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} dense fixed scoreCombinedScalar`)
}

// 7. Exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker parity
function makeLucyInventory({ variants = 2 } = {}) {
    const sets4 = ["moonlight_lullaby"]
    const set2 = "hormone_punk"
    const slotMains = {
        1: ["hpFlat"],
        2: ["atkFlat"],
        3: ["defFlat"],
        4: ["atkPct", "critRate"],
        5: ["atkPct", "fireDmg"],
        6: ["energyRegen", "atkPct"],
    }
    const maxMain = catalog.statRules.driveDisc.sRankMaxMainStat
    const discs = []
    let seq = 1
    for (let slot = 1; slot <= 6; slot++) {
        const setPool = slot <= 4 ? sets4 : [set2]
        const mains = slotMains[slot]
        for (const setId of setPool) {
            for (let v = 0; v < variants; v++) {
                const main = mains[v % mains.length]
                discs.push({
                    id: `lucy_disc_${slot}_${setId}_${v + 1}`,
                    ownerId: "default",
                    setId,
                    partition: slot,
                    rarity: "S",
                    level: 15,
                    maxLevel: 15,
                    mainStat: { stat: main, value: maxMain[main] },
                    subStats: [
                        { stat: "critRate", value: 2.4 * (v + 1) },
                        { stat: "critDmg", value: 4.8 * (3 - (v % 3)) },
                        { stat: main === "atkPct" ? "atkFlat" : "atkPct", value: main === "atkPct" ? 19 * (v + 1) : 3 * (v + 1) },
                    ],
                    source: { type: "test", sequence: seq++ },
                })
            }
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

const smallStore = makeLucyInventory({ variants: 2 })
const smallReq = {
    // The optimizer turns on the fixed four-piece set's own effect, so the brute-force oracle must too.
    ...buildInput({ cinemaLevel: 0, combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "driveDisc4pc:moonlight_lullaby.team"] } }),
    settings: {
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
        fourPieceSetIds: ["moonlight_lullaby"],
        twoPieceSetIds: ["hormone_punk"],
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

console.log("Lucy: 14 moves/43 rows source check, teammate icon & exclusions, Core A-F (no boar mult leak) & Energy Regen flat base x ER%, self Cheer On from own out-of-combat ATK & anti-double-count, C4 once & teammate C4/Cheer On for other mains, C6 gates, compiled dense/objectiveScalar/combinedScalar & map scoring paths, and exhaustive/Node Worker Top 10 passed")
