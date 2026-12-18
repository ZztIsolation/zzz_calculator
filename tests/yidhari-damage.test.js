import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext, calculateInCombatPanel, createInCombatPanelCalculator } from "../backend/calculator.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { expandCalculationEvents } from "../core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import {
    damageSkillRowsWithGeneratedTotals,
    GENERATED_HIT_TOTAL_ROW_ID,
    skillRowValue,
} from "../core/skillMultiplierCandidates.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const rawAgentsJson = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
const rawCombatBuffsJson = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
const agent = catalog.agentsMap.get("yidhari")
const skills = catalog.agentSkillsMap.get("yidhari")
const sigWEngine = catalog.wEnginesMap.get("zzz_wiki_1664")
const teammateGroup = rawCombatBuffsJson.teammates.find(group => group.id === "yidhari")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/yidhari-source-values.json", import.meta.url), "utf8"))

const approx = (a, b, label = "value", relTol = 1e-8) => assert.ok(
    Math.abs(a - b) <= relTol * Math.max(1, Math.abs(b)),
    `${label}: expected ${b}, got ${a} (diff=${Math.abs(a - b)})`,
)

// 1. Identity, links, teammate buff validation, and maintenance roundtrip
assert.ok(agent && skills && sigWEngine && teammateGroup, "Yidhari catalog entries must exist")
assert.equal(agent.hidden, true)
assert.equal(teammateGroup.hidden, true)
assert.equal(catalog.teammateCombatBuffGroups.find(group => group.id === "yidhari"), undefined)
assert.equal(agent.attribute, "ice")
assert.equal(agent.specialty, "rupture")
assert.equal(sigWEngine.relatedAgentId, "yidhari")
assert.deepEqual(teammateGroup.buffs.map(b => b.id), ["yidhari.skill.ether_veil_wellspring"])
for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["wEngines", sigWEngine]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
}
for (const buff of teammateGroup.buffs) {
    assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: teammateGroup, buff }, {
        ...catalog,
        teammates: rawCombatBuffsJson.teammates,
        currentBuffId: buff.id,
    }), { ok: true, errors: [] }, `teammate buff ${buff.id}`)
}
{
    const rawAgent = rawAgentsJson.agents.find(entry => entry.id === "yidhari")
    assert.deepEqual(cleanMaintenanceItem("agents", structuredClone(rawAgent), catalog), rawAgent, "cleanMaintenanceItem('agents') roundtrip")
}

// 2. 14 moves x 46 rows x 16 levels exact zero-discrepancy verification & non-damage row rejection
{
    const moves = skills.categories.flatMap(category => category.moves.map(move => ({ category, move })))
    assert.equal(moves.length, 14)
    const rows = moves.flatMap(({ move }) => move.rows)
    assert.equal(rows.length, 46)
    assert.equal(fixture.discrepancyResolutions.length, 0)
    for (const { category, move } of moves) {
        assert.equal(move.damageElement, "ice")
        const fMove = fixture.moves.find(m => m.moveId === move.id && m.categoryId === category.id)
        assert.ok(fMove)
        for (const row of move.rows) {
            const fRow = fMove.rows.find(r => r.rowId === row.id)
            assert.deepEqual(row.values, fRow.adoptedValues, `${move.id}/${row.id} 16-level parity`)
            assert.deepEqual(row.values, fRow.nanokaValues, `${move.id}/${row.id} exact Nanoka parity`)
            if (row.kind === "damageMultiplier") assert.equal(row.damageBasis, "sheerForce")
        }
    }
    for (const badRef of [
        { agentSkillId: "yidhari", categoryId: "special", moveId: "special_arctic_crush", rowId: "energy_cost" },
        { agentSkillId: "yidhari", categoryId: "assist", moveId: "assist_shimmer_parry", rowId: "daze_heavy" },
    ]) {
        assert.equal(validateMaintenanceItem("agents", {
            ...structuredClone(agent),
            defaultCalculationConfig: { mode: "sheer", events: [{ id: "bad", kind: "sheer", count: 1, stunned: true, critMode: "expected", skillRef: badRef }] },
        }, catalog).ok, false)
    }
}

const DEFAULT_LEVELS = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
const STANDARD_TARGET = {
    level: 70,
    defense: 952.8,
    stunDmgMultiplier: 150,
    resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
}
function sheerEvent(categoryId, moveId, rowId = "damage", overrides = {}) {
    return {
        id: `${moveId}_${rowId}`,
        kind: "sheer",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "yidhari", categoryId, moveId, rowId },
        ...overrides,
    }
}
function calcYidhari(overrides = {}) {
    return calculateInCombatPanel(catalog, {
        agentId: "yidhari",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1664",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: DEFAULT_LEVELS,
            target: STANDARD_TARGET,
            events: [sheerEvent("special", "special_arctic_crush")],
            ...(overrides.damage ?? {}),
        },
        ...Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== "damage")),
    })
}

// 3. Core A-F progression, Core Passive 50-100% low-HP DMG%, Ether Veil +5% HP (self & teammate), and C4 +5% HP
{
    const sheerFromHpAtk = (hp, atk, flat = 0) =>
        Math.floor(Math.ceil(hp - 1e-9) * 0.1 + 1e-9)
        + Math.floor(Math.floor(atk + 1e-9) * 0.3 + 1e-9)
        + flat
    const expectedCoreDmg = [50, 58, 66, 74, 82, 90, 100]
    for (const [idx, level] of ["none", "A", "B", "C", "D", "E", "F"].entries()) {
        const nakedAtk = 784 + 25 * Math.floor(idx / 2)
        const totalAtk = nakedAtk + 713
        const totalHp = 8497 * 1.3
        const cr = 0.05 + 0.048 * Math.ceil(idx / 2)
        const expectedSheer = sheerFromHpAtk(totalHp, totalAtk)
        const baseRes = calcYidhari({
            coreSkillLevel: level,
            damage: { events: [sheerEvent("special", "special_arctic_crush", "damage", { critMode: "nonCrit" })] },
        })
        approx(baseRes.outOfCombat.baseBreakdown.agent.hp, 8497)
        approx(baseRes.outOfCombat.baseBreakdown.agent.def, 448)
        approx(baseRes.outOfCombat.panel.atk, totalAtk)
        approx(baseRes.outOfCombat.panel.critRate, cr)
        approx(baseRes.inCombat.panel.sheerForce, expectedSheer, `Core ${level} single Sheer Force`)

        const coreOn = calcYidhari({
            coreSkillLevel: level,
            combatBuffs: { activeBuffIds: ["agent:yidhari.corePassive"] },
            damage: { events: [sheerEvent("special", "special_arctic_crush", "damage", { critMode: "nonCrit" })] },
        })
        approx(coreOn.inCombat.panel.sheerForce, expectedSheer, "Core Passive must not double-count 0.1*HP")
        approx(coreOn.damage.totalFinalDamage / baseRes.damage.totalFinalDamage, 1 + expectedCoreDmg[idx] / 100, `Core ${level} low-HP DMG%`)
    }

    // Out-of-combat raw HP = 8497 * 1.3 = 11046.1 -> ceil 11047; out Sheer = floor(11047*0.1) + floor(1572*0.3) = 1104 + 471 = 1575
    // Ether Veil (+5% base HP) + C4 (+5% base HP) -> in-combat delta = 8497 * 0.1 = 849.7 (retains decimal!)
    // In-combat HP = 11047 + 849.7 = 11896.7; in-combat Sheer = 1575 + 849.7 * 0.1 = 1659.97
    const veilAndC4 = calcYidhari({
        cinemaLevel: 4,
        combatBuffs: { activeBuffIds: ["agent:yidhari.skill.ether_veil_wellspring", "agent:yidhari.cinema.4"] },
    })
    approx(veilAndC4.outOfCombat.rawPanel.hp, 8497 * 1.3, "Out-of-combat raw HP before ceil")
    assert.equal(veilAndC4.outOfCombat.panel.hp, 11047, "Out-of-combat rounded HP")
    approx(veilAndC4.inCombat.panel.hp, 11047 + 8497 * 0.1, "Ether Veil + C4 in-combat HP retains decimal delta")
    approx(veilAndC4.inCombat.panel.sheerForce, 1575 + (8497 * 0.1) * 0.1, "Ether Veil + C4 Sheer Force adds unrounded in-combat HP delta * 0.1")

    // Teammate buff yidhari.skill.ether_veil_wellspring grants +5% HP (not +10%) to external main DPS
    const billyWithoutVeil = calculateInCombatPanel(catalog, {
        agentId: "starlight_billy", coreSkillLevel: "F", wEngineId: "zzz_wiki_2002", combatBuffs: { activeBuffIds: [] },
        damage: { events: [{ id: "b1", kind: "sheer", count: 1, stunned: true, critMode: "nonCrit", skillRef: { agentSkillId: "starlight_billy", categoryId: "chain", moveId: "ultimate_knight_kick", rowId: "damage" } }] },
    })
    const billyWithVeil = calculateInCombatPanel(catalog, {
        agentId: "starlight_billy", coreSkillLevel: "F", wEngineId: "zzz_wiki_2002",
        combatBuffs: { activeBuffIds: ["yidhari.skill.ether_veil_wellspring"] },
        damage: { events: [{ id: "b1", kind: "sheer", count: 1, stunned: true, critMode: "nonCrit", skillRef: { agentSkillId: "starlight_billy", categoryId: "chain", moveId: "ultimate_knight_kick", rowId: "damage" } }] },
    })
    approx(billyWithVeil.inCombat.panel.hp - billyWithoutVeil.inCombat.panel.hp, 8497 * 0.05, "Teammate Ether Veil +5% HP")
}

// 4. Derived hit_3 skillBuff, C1 20% Ice RES Ignore target isolation, C2/C6, and Kraken's Cradle R1-R5
{
    // Derived hit_3 (+30% DMG) hits ONLY basic_shattered_grief/hit_3, excluding hit_1, hit_1_derived, hit_2, and basic_frost_embrace
    for (const [move, row, expectedRatio] of [
        ["basic_shattered_grief", "hit_3", 1.3],
        ["basic_shattered_grief", "hit_1", 1.0],
        ["basic_shattered_grief", "hit_1_derived", 1.0],
        ["basic_shattered_grief", "hit_2", 1.0],
        ["basic_frost_embrace", "charge_3_slam", 1.0],
    ]) {
        const off = calcYidhari({ damage: { events: [sheerEvent("basic", move, row, { critMode: "nonCrit" })] } }).damage.totalFinalDamage
        const on = calcYidhari({
            combatBuffs: { activeBuffIds: ["agent:yidhari.skill.frost_embrace_derived_hit3"] },
            damage: { events: [sheerEvent("basic", move, row, { critMode: "nonCrit" })] },
        }).damage.totalFinalDamage
        approx(on / off, expectedRatio, `Derived hit_3 isolation on ${move}/${row}`)
    }

    // basic_shattered_grief generated hit total: must include hit_1 + hit_2 + hit_3 (never drop hit_1, never merge hit_1_derived)
    // and evaluate each segment independently so hit_3 targeted +30% DMG never leaks to hit_1/hit_2
    {
        const basicCategory = skills.categories.find(category => category.id === "basic")
        const shatteredMove = basicCategory.moves.find(move => move.id === "basic_shattered_grief")
        const candidateRows = damageSkillRowsWithGeneratedTotals(basicCategory, shatteredMove)
        const totalRow = candidateRows.find(row => row.id === GENERATED_HIT_TOTAL_ROW_ID)
        assert.ok(totalRow, "basic_shattered_grief must expose __generated_hit_total")
        assert.deepEqual(totalRow.generatedFromRowIds, ["hit_1", "hit_2", "hit_3"])
        assert.ok(candidateRows.some(row => row.id === "hit_1_derived"), "hit_1_derived must remain independently selectable")
        assert.equal(totalRow.generatedFromRowIds.includes("hit_1_derived"), false, "hit_1_derived must never be merged into total")

        const hit1Row = shatteredMove.rows.find(row => row.id === "hit_1")
        const hit2Row = shatteredMove.rows.find(row => row.id === "hit_2")
        const hit3Row = shatteredMove.rows.find(row => row.id === "hit_3")
        for (let lv = 1; lv <= 16; lv++) {
            const expectedPct = hit1Row.values[lv - 1] + hit2Row.values[lv - 1] + hit3Row.values[lv - 1]
            approx(skillRowValue(basicCategory, shatteredMove, totalRow, lv), expectedPct, `basic_shattered_grief Lv${lv} generated total %`, 1e-10)
        }
        approx(skillRowValue(basicCategory, shatteredMove, totalRow, 12), 710.9, "basic_shattered_grief Lv12 normal 3-hit total = 710.9%")

        // Independent closed-form check at Lv12 stunned, nonCrit, only frost_embrace_derived_hit3 active:
        // Out Sheer Force = floor(ceil(8497*1.3)*0.1) + floor(1572*0.3) = 1104 + 471 = 1575; Stun = 1.5
        // hit_1 (1.223 * 1.0) + hit_2 (1.729 * 1.0) + hit_3 (4.157 * 1.3) = 1575 * 1.5 * 8.3561 = 19741.28625
        const lv12Manual = 1575 * 1.5 * (1.223 * 1.0 + 1.729 * 1.0 + 4.157 * 1.3)
        const lv12TotalWhiteBox = calcYidhari({
            combatBuffs: { activeBuffIds: ["agent:yidhari.skill.frost_embrace_derived_hit3"] },
            damage: {
                includeWhiteBox: true,
                events: [sheerEvent("basic", "basic_shattered_grief", GENERATED_HIT_TOTAL_ROW_ID, { critMode: "nonCrit", stunned: true })],
            },
        })
        approx(lv12TotalWhiteBox.damage.totalFinalDamage, lv12Manual, "Lv12 generated total independent hand calculation = 19741.28625")
        const wbEvent = lv12TotalWhiteBox.damage.events[0]
        assert.equal(wbEvent.components.length, 3, "White-box segmented sheer total must keep 3 components")
        assert.deepEqual(wbEvent.components.map(c => c.input.skillSource.rowId), ["hit_1", "hit_2", "hit_3"])
        approx(wbEvent.components[0].multipliers.dmg, 1.0, "White-box hit_1 dmg multiplier = 1.0")
        approx(wbEvent.components[1].multipliers.dmg, 1.0, "White-box hit_2 dmg multiplier = 1.0")
        approx(wbEvent.components[2].multipliers.dmg, 1.3, "White-box hit_3 dmg multiplier = 1.3")
        const parentDmgRow = wbEvent.whiteBoxRows.find(row => row.key === "bonus.ordinary")
        assert.equal(parentDmgRow.displayValue, "分段", "Parent white-box damage bonus row must mark as 分段 when hit_3 buff active")
        assert.equal(parentDmgRow.value, null)
        assert.deepEqual(parentDmgRow.sources, [])
        assert.equal(wbEvent.components[0].whiteBoxRows.find(row => row.key === "bonus.ordinary").sources.length, 0)
        assert.equal(wbEvent.components[1].whiteBoxRows.find(row => row.key === "bonus.ordinary").sources.length, 0)
        assert.ok(wbEvent.components[2].whiteBoxRows.find(row => row.key === "bonus.ordinary").sources.length >= 1)

        const lv12TotalBuffOff = calcYidhari({
            combatBuffs: { activeBuffIds: [] },
            damage: {
                includeWhiteBox: true,
                events: [sheerEvent("basic", "basic_shattered_grief", GENERATED_HIT_TOTAL_ROW_ID, { critMode: "nonCrit", stunned: true })],
            },
        })
        const parentDmgOffRow = lv12TotalBuffOff.damage.events[0].whiteBoxRows.find(row => row.key === "bonus.ordinary")
        approx(parentDmgOffRow.value, 1, "When all hits share identical dmg bonus, parent row retains numeric multiplier 1")

        // Full matrix across Lv1..Lv16 (spot Lv1/12/16 + all 1..16 with buff on) x stunned/unstunned x buff on/off x crit modes
        for (const lv of [1, 12, 16]) {
            for (const stunned of [true, false]) {
                for (const buffs of [
                    [],
                    ["agent:yidhari.skill.frost_embrace_derived_hit3"],
                    ["agent:yidhari.corePassive", "agent:yidhari.additionalAbility", "agent:yidhari.skill.frost_embrace_derived_hit3", "agent:yidhari.cinema.1"],
                ]) {
                    for (const critMode of ["expected", "crit", "nonCrit"]) {
                        const cinemaLevel = buffs.includes("agent:yidhari.cinema.1") ? 1 : 0
                        const skillLevelsByCategory = { ...DEFAULT_LEVELS, basic: lv }
                        const totalRes = calcYidhari({
                            cinemaLevel,
                            combatBuffs: { activeBuffIds: buffs },
                            damage: {
                                skillLevelsByCategory,
                                events: [sheerEvent("basic", "basic_shattered_grief", GENERATED_HIT_TOTAL_ROW_ID, { stunned, critMode })],
                            },
                        })
                        const atomicRes = calcYidhari({
                            cinemaLevel,
                            combatBuffs: { activeBuffIds: buffs },
                            damage: {
                                skillLevelsByCategory,
                                events: ["hit_1", "hit_2", "hit_3"].map(rowId =>
                                    sheerEvent("basic", "basic_shattered_grief", rowId, { stunned, critMode })),
                            },
                        })
                        approx(
                            totalRes.damage.totalFinalDamage,
                            atomicRes.damage.totalFinalDamage,
                            `Lv${lv} stunned=${stunned} crit=${critMode} buffs=${buffs.length} generated total === sum(hit_1..3)`,
                        )
                    }
                }
            }
        }
        // All 16 levels parity with hit_3 buff enabled
        for (let lv = 1; lv <= 16; lv++) {
            const skillLevelsByCategory = { ...DEFAULT_LEVELS, basic: lv }
            const totalDmg = calcYidhari({
                combatBuffs: { activeBuffIds: ["agent:yidhari.skill.frost_embrace_derived_hit3"] },
                damage: { skillLevelsByCategory, events: [sheerEvent("basic", "basic_shattered_grief", GENERATED_HIT_TOTAL_ROW_ID)] },
            }).damage.totalFinalDamage
            const atomicDmg = calcYidhari({
                combatBuffs: { activeBuffIds: ["agent:yidhari.skill.frost_embrace_derived_hit3"] },
                damage: {
                    skillLevelsByCategory,
                    events: ["hit_1", "hit_2", "hit_3"].map(rowId => sheerEvent("basic", "basic_shattered_grief", rowId)),
                },
            }).damage.totalFinalDamage
            approx(totalDmg, atomicDmg, `Lv${lv} generated total === atomic sum(hit_1..3)`)
        }
    }

    // C1 20% iceResIgnore hits Basic & EX Specials (including tentacle_damage), excludes normal Specials (断想/溯寒追碾), Chain & Ultimate
    for (const [cat, move, row, expectedRatio] of [
        ["basic", "basic_shattered_grief", "hit_3", 1.2],
        ["basic", "basic_frost_embrace", "charge_3_slam", 1.2],
        ["basic", "basic_frost_poise", "damage", 1.2],
        ["special", "special_coiling_frost", "damage", 1.2],
        ["special", "special_arctic_crush", "damage", 1.2],
        ["special", "special_arctic_crush", "tentacle_damage", 1.2],
        ["special", "special_severed_thought", "damage", 1.0],
        ["special", "special_frost_pursuit", "damage", 1.0],
        ["chain", "chain_frostbound_oath", "ether_veil_damage", 1.0],
        ["chain", "ultimate_oblivion_crossing", "damage", 1.0],
    ]) {
        const base = calcYidhari({ damage: { events: [sheerEvent(cat, move, row, { critMode: "nonCrit" })] } }).damage.totalFinalDamage
        const c1 = calcYidhari({
            cinemaLevel: 1,
            combatBuffs: { activeBuffIds: ["agent:yidhari.cinema.1"] },
            damage: { events: [sheerEvent(cat, move, row, { critMode: "nonCrit" })] },
        }).damage.totalFinalDamage
        approx(c1 / base, expectedRatio, `C1 20% Ice RES Ignore isolation on ${move}/${row}`)
    }

    // Additional (+30% CD) + C2 (+40% CD) + C6 (+25% sheerDmgBonus) + Kraken's Cradle R1..R5
    for (let rank = 1; rank <= 5; rank++) {
        const r = calcYidhari({
            cinemaLevel: 6,
            wEngineModificationLevel: rank,
            combatBuffs: {
                activeBuffIds: [
                    "agent:yidhari.additionalAbility",
                    "agent:yidhari.cinema.2",
                    "agent:yidhari.cinema.6",
                    "wEngine:zzz_wiki_1664.self",
                ],
            },
            damage: { events: [sheerEvent("chain", "ultimate_oblivion_crossing", "damage", { critMode: "nonCrit" })] },
        })
        approx(r.inCombat.panel.critRate, 0.194 + fixture.weaponRefinementRanks.critRate[rank - 1] / 100, `Kraken R${rank} CR`)
        approx(r.inCombat.panel.critDmg, 0.5 + 0.3 + 0.4, "Additional + C2 CRIT DMG")
        approx(
            r.damage.events[0].multipliers.sheerDamage,
            1 + 0.25 + (3 * fixture.weaponRefinementRanks.iceSheerDmgPerStack[rank - 1]) / 100,
            `C6 + Kraken R${rank} Sheer DMG multiplier`,
        )
    }
}

// 5. Default stun burst rotations (C0 vs C1-6), 6 preset skillGroups equivalence, 8 scoring paths, and Top 10 exhaustive oracle
{
    const c0Cfg = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 0, 0)
    const c1Cfg = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 1, 0)
    assert.equal(c0Cfg.events.find(e => e.skillRef.moveId === "special_arctic_crush" && e.skillRef.rowId === "damage").count, 1)
    assert.equal(c0Cfg.events.find(e => e.skillRef.moveId === "basic_frost_embrace" && e.skillRef.rowId === "charge_3_spin").count, 2)
    assert.equal(c0Cfg.events.find(e => e.skillRef.moveId === "basic_frost_embrace" && e.skillRef.rowId === "charge_3_slam").count, 3)
    assert.equal(c1Cfg.events.find(e => e.skillRef.moveId === "special_arctic_crush" && e.skillRef.rowId === "damage").count, 3)
    assert.equal(c1Cfg.events.some(e => e.skillRef.moveId === "basic_frost_embrace" && e.skillRef.rowId === "charge_3_spin"), false, "C1 stun rotation skips slow charge_3_spin")
    assert.equal(c1Cfg.events.find(e => e.skillRef.moveId === "basic_frost_embrace" && e.skillRef.rowId === "charge_3_slam").count, 2)
    assert.equal(resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 6, 0).events.find(e => e.skillRef.moveId === "special_arctic_crush" && e.skillRef.rowId === "damage").count, 3)

    // Verify modular skillGroups compose identically to C1 default rotation
    const c1ComposedViaGroups = expandCalculationEvents([
        sheerEvent("chain", "chain_frostbound_oath", "ether_veil_damage", { count: 2 }),
        { id: "g_c1_dbl", kind: "skillGroup", skillGroupId: "c1_double_arctic_crush", count: 1, stunned: true },
        { id: "g_single", kind: "skillGroup", skillGroupId: "pursuit_arctic_crush", count: 1, stunned: true },
        sheerEvent("special", "special_arctic_crush", "tentacle_damage", { count: 1 }),
        sheerEvent("chain", "ultimate_oblivion_crossing", "damage", { count: 1 }),
    ], agent, { strict: true }).events
    assert.equal(agent.skillGroups.length, 6)
    approx(
        calcYidhari({ cinemaLevel: 1, damage: { events: c1ComposedViaGroups } }).damage.totalFinalDamage,
        calcYidhari({ cinemaLevel: 1, damage: { events: c1Cfg.events } }).damage.totalFinalDamage,
        "c1_double_arctic_crush + pursuit_arctic_crush matches Yidhari C1 default rotation exactly",
    )

    const statIds = ["hpPct", "hpFlat", "atkPct", "atkFlat", "critRate", "critDmg", "iceDmg"]
    const values = [30, 2200, 15, 316, 24, 48, 30]
    const setIds = ["yunkui_tales", "polar_metal"]
    const setIndexById = new Map(setIds.map((id, i) => [id, i]))
    const setCounts = [4, 2]
    const setCountMap = new Map([["yunkui_tales", 4], ["polar_metal", 2]])
    const discs = [
        { slot: 1, setId: "yunkui_tales", mainStat: { stat: "hpFlat", value: 2200 } },
        { slot: 2, setId: "yunkui_tales", mainStat: { stat: "atkFlat", value: 316 } },
        { slot: 3, setId: "yunkui_tales", mainStat: { stat: "critRate", value: 24 } },
        { slot: 4, setId: "yunkui_tales", mainStat: { stat: "critDmg", value: 48 } },
        { slot: 5, setId: "polar_metal", mainStat: { stat: "iceDmg", value: 30 } },
        { slot: 6, setId: "polar_metal", mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "atkPct", value: 15 }] },
    ]
    const summary = new Map(statIds.map((s, i) => [s, values[i]]))
    const c1Events = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 1, 0).events
    const payload = {
        agentId: "yidhari",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        wEngineId: "zzz_wiki_1664",
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [
                "agent:yidhari.corePassive",
                "agent:yidhari.additionalAbility",
                "agent:yidhari.skill.ether_veil_wellspring",
                "agent:yidhari.skill.frost_embrace_derived_hit3",
                "agent:yidhari.cinema.1",
                "agent:yidhari.cinema.2",
                "agent:yidhari.cinema.4",
                "agent:yidhari.cinema.6",
                "wEngine:zzz_wiki_1664.self",
                "driveDisc4pc:yunkui_tales.self",
            ],
        },
        damage: { agentLevel: 60, skillLevelsByCategory: DEFAULT_LEVELS, target: STANDARD_TARGET, events: c1Events },
    }
    const truth = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs }).damage.totalFinalDamage
    const p = createInCombatPanelCalculator(catalog, payload)
    approx(p.calculate(discs).damage.totalFinalDamage, truth, "prepared")
    approx(p.scoreOnlyFromSummaryLegacy(summary, setCountMap).finalDamage, truth, "legacy")
    approx(p.scoreOnlyFromSummary(summary, setCountMap).finalDamage, truth, "compiled")
    approx(p.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, "indexed")
    const dense = p.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    approx(dense.scoreDense(values, setCounts).finalDamage, truth, "dense")
    approx(dense.compileForSetCounts(setCounts).scoreScalar(values).finalDamage, truth, "fixed-set")

    // Small-inventory exhaustive Top 10 oracle vs exact-super-bound & Node Worker
    const mk = (id, slot, setId, main, mv, subs) => ({
        id, ownerId: "default", partition: slot, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: main, value: mv }, subStats: subs.map(([stat, value]) => ({ stat, value })), source: { type: "test", sequence: 1 },
    })
    const pool = [
        mk("y1a", 1, "yunkui_tales", "hpFlat", 2200, [["hpPct", 9], ["critRate", 4.8], ["critDmg", 9.6]]),
        mk("y1b", 1, "polar_metal", "hpFlat", 2200, [["hpPct", 12], ["critDmg", 14.4]]),
        mk("y2a", 2, "yunkui_tales", "atkFlat", 316, [["hpPct", 9], ["critRate", 7.2], ["critDmg", 9.6]]),
        mk("y2b", 2, "scanner-set-48ee0a14625f", "atkFlat", 316, [["hpPct", 12], ["critDmg", 14.4]]),
        mk("y3a", 3, "yunkui_tales", "defFlat", 184, [["hpPct", 12], ["critRate", 4.8]]),
        mk("y3b", 3, "woodpecker_electro", "defFlat", 184, [["hpPct", 9], ["critRate", 9.6]]),
        mk("y4a", 4, "yunkui_tales", "critDmg", 48, [["hpPct", 9], ["critRate", 7.2]]),
        mk("y4b", 4, "yunkui_tales", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4]]),
        mk("y5a", 5, "yunkui_tales", "iceDmg", 30, [["hpPct", 9], ["critDmg", 9.6]]),
        mk("y5b", 5, "polar_metal", "iceDmg", 30, [["hpPct", 12], ["critDmg", 14.4]]),
        mk("y5c", 5, "scanner-set-48ee0a14625f", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4]]),
        mk("y6a", 6, "yunkui_tales", "hpPct", 30, [["critRate", 7.2], ["critDmg", 9.6]]),
        mk("y6b", 6, "polar_metal", "hpPct", 30, [["critRate", 4.8], ["critDmg", 14.4]]),
        mk("y6c", 6, "woodpecker_electro", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4]]),
    ]
    const store = { version: 1, currentOwnerId: "default", accounts: [{ id: "default", name: "默认" }], driveDiscs: pool, driveDiscLoadouts: [], imports: [] }
    const req = {
        ...payload,
        ownerId: "default",
        settings: {
            algorithm: "exact-super-bound",
            topN: 10,
            fourPieceSetIds: ["yunkui_tales"],
            twoPieceSetIds: ["scanner-set-48ee0a14625f", "polar_metal", "woodpecker_electro"],
            mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
        },
    }
    const allowed2pc = new Set(req.settings.twoPieceSetIds)
    const buckets = Array.from({ length: 6 }, (_, i) => pool.filter(d => d.partition === i + 1))
    const oracle = []
    const walk = chosen => {
        if (chosen.length === 6) {
            const cnt = new Map()
            for (const d of chosen) cnt.set(d.setId, (cnt.get(d.setId) ?? 0) + 1)
            const yk = cnt.get("yunkui_tales") ?? 0
            if (yk < 4) return
            if (![...cnt.entries()].some(([id, c]) => id !== "yunkui_tales" && c >= 2 && allowed2pc.has(id))) return
            oracle.push({ ids: chosen.map(d => d.id), score: calculateInCombatPanel(catalog, { ...req, driveDiscs: chosen }).damage.totalFinalDamage })
            return
        }
        for (const d of buckets[chosen.length]) walk([...chosen, d])
    }
    walk([])
    oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    const top10 = oracle.slice(0, 10)
    assert.equal(top10.length, 10)
    for (const res of [
        optimizeDriveDiscs(catalog, store, req),
        await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, req),
        await optimizeDriveDiscsAsync(catalog, store, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } }),
    ]) {
        assert.equal(res.results.length, 10)
        res.results.forEach((item, idx) => {
            assert.deepEqual(Object.values(item.driveDiscIdsBySlot), top10[idx].ids)
            approx(item.score, top10[idx].score)
        })
    }

    // 6. All 8 scoring paths & exhaustive Top 10 optimizer specifically targeting segmented __generated_hit_total with hit_3 buff
    const segPayload = {
        ...payload,
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: DEFAULT_LEVELS,
            target: STANDARD_TARGET,
            events: [
                sheerEvent("basic", "basic_shattered_grief", GENERATED_HIT_TOTAL_ROW_ID, { count: 2, stunned: true }),
                sheerEvent("basic", "basic_shattered_grief", "hit_1_derived", { count: 1, stunned: false }),
            ],
        },
    }
    const segAtomicPayload = {
        ...payload,
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: DEFAULT_LEVELS,
            target: STANDARD_TARGET,
            events: [
                sheerEvent("basic", "basic_shattered_grief", "hit_1", { count: 2, stunned: true }),
                sheerEvent("basic", "basic_shattered_grief", "hit_2", { count: 2, stunned: true }),
                sheerEvent("basic", "basic_shattered_grief", "hit_3", { count: 2, stunned: true }),
                sheerEvent("basic", "basic_shattered_grief", "hit_1_derived", { count: 1, stunned: false }),
            ],
        },
    }
    const segTruth = calculateInCombatPanel(catalog, { ...segPayload, driveDiscs: discs }).damage.totalFinalDamage
    const segAtomicTruth = calculateInCombatPanel(catalog, { ...segAtomicPayload, driveDiscs: discs }).damage.totalFinalDamage
    approx(segTruth, segAtomicTruth, "Segmented sheer __generated_hit_total + hit_1_derived === atomic sum")
    const segPrep = createInCombatPanelCalculator(catalog, segPayload)
    approx(segPrep.calculate(discs).damage.totalFinalDamage, segTruth, "segmented sheer prepared")
    approx(segPrep.scoreOnlyFromSummaryLegacy(summary, setCountMap).finalDamage, segTruth, "segmented sheer legacy")
    approx(segPrep.scoreOnlyFromSummary(summary, setCountMap).finalDamage, segTruth, "segmented sheer compiled")
    approx(segPrep.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, segTruth, "segmented sheer indexed")
    const segDense = segPrep.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    approx(segDense.scoreDense(values, setCounts).finalDamage, segTruth, "segmented sheer dense")
    approx(segDense.compileForSetCounts(setCounts).scoreScalar(values).finalDamage, segTruth, "segmented sheer fixed-set")

    const segReq = { ...req, damage: segPayload.damage }
    const segOracle = []
    const walkSeg = chosen => {
        if (chosen.length === 6) {
            const cnt = new Map()
            for (const d of chosen) cnt.set(d.setId, (cnt.get(d.setId) ?? 0) + 1)
            if ((cnt.get("yunkui_tales") ?? 0) < 4) return
            if (![...cnt.entries()].some(([id, c]) => id !== "yunkui_tales" && c >= 2 && allowed2pc.has(id))) return
            segOracle.push({ ids: chosen.map(d => d.id), score: calculateInCombatPanel(catalog, { ...segAtomicPayload, driveDiscs: chosen }).damage.totalFinalDamage })
            return
        }
        for (const d of buckets[chosen.length]) walkSeg([...chosen, d])
    }
    walkSeg([])
    segOracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    const segTop10 = segOracle.slice(0, 10)
    for (const res of [
        optimizeDriveDiscs(catalog, store, segReq),
        await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, segReq),
        await optimizeDriveDiscsAsync(catalog, store, { ...segReq, settings: { ...segReq.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } }),
    ]) {
        assert.equal(res.results.length, 10)
        res.results.forEach((item, idx) => {
            assert.deepEqual(Object.values(item.driveDiscIdsBySlot), segTop10[idx].ids)
            approx(item.score, segTop10[idx].score)
        })
    }
}

console.log("Yidhari: 14 moves/46 rows zero-diff check, Ether Veil self+teammate HP%, Core 50-100%, C1/C2/C4/C6 & segmented total isolation, Kraken R1-R5, 8 scoring paths, and exhaustive Top 10 passed")
