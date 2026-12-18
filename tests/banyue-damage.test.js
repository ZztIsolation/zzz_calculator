import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext, calculateInCombatPanel, createInCombatPanelCalculator } from "../backend/calculator.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { expandCalculationEvents } from "../core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const rawAgentsJson = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
const rawCombatBuffsJson = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
const agent = catalog.agentsMap.get("banyue")
const skills = catalog.agentSkillsMap.get("banyue")
const sigWEngine = catalog.wEnginesMap.get("zzz_wiki_1721")
const teammateGroup = rawCombatBuffsJson.teammates.find(group => group.id === "banyue")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/banyue-source-values.json", import.meta.url), "utf8"))

const approx = (a, b, label = "value", relTol = 1e-8) => assert.ok(
    Math.abs(a - b) <= relTol * Math.max(1, Math.abs(b)),
    `${label}: expected ${b}, got ${a} (diff=${Math.abs(a - b)})`,
)

// 1. Identity, links, C1 teammate debuff validation, and maintenance roundtrip
assert.ok(agent && skills && sigWEngine && teammateGroup, "Banyue catalog entries must exist")
assert.equal(agent.hidden, true)
assert.equal(teammateGroup.hidden, true)
assert.equal(catalog.teammateCombatBuffGroups.find(group => group.id === "banyue"), undefined)
assert.equal(agent.attribute, "fire")
assert.equal(agent.specialty, "rupture")
assert.equal(sigWEngine.relatedAgentId, "banyue")
assert.deepEqual(teammateGroup.buffs.map(b => b.id), ["banyue.cinema_1.tremor_fire_res_reduction"])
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
    const rawAgent = rawAgentsJson.agents.find(entry => entry.id === "banyue")
    assert.deepEqual(cleanMaintenanceItem("agents", structuredClone(rawAgent), catalog), rawAgent, "cleanMaintenanceItem('agents') roundtrip")
}

// 2. 20 moves x 58 rows x 16 levels dual-source check & non-damage row rejection
{
    const moves = skills.categories.flatMap(category => category.moves.map(move => ({ category, move })))
    assert.equal(moves.length, 20)
    const rows = moves.flatMap(({ move }) => move.rows)
    assert.equal(rows.length, 58)
    assert.equal(fixture.discrepancyResolutions.length, 6)
    for (const { category, move } of moves) {
        assert.equal(move.damageElement, "fire")
        const fMove = fixture.moves.find(m => m.moveId === move.id && m.categoryId === category.id)
        assert.ok(fMove)
        for (const row of move.rows) {
            const fRow = fMove.rows.find(r => r.rowId === row.id)
            assert.deepEqual(row.values, fRow.adoptedValues, `${move.id}/${row.id} 16-level parity`)
            if (row.kind === "damageMultiplier") assert.equal(row.damageBasis, "sheerForce")
        }
    }
    for (const badRef of [
        { agentSkillId: "banyue", categoryId: "dodge", moveId: "dodge_immovable_mountain", rowId: "daze" },
        { agentSkillId: "banyue", categoryId: "special", moveId: "special_mountain_quiver_wrath", rowId: "energy_cost" },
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
        skillRef: { agentSkillId: "banyue", categoryId, moveId, rowId },
        ...overrides,
    }
}
function calcBanyue(overrides = {}) {
    return calculateInCombatPanel(catalog, {
        agentId: "banyue",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1721",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: DEFAULT_LEVELS,
            target: STANDARD_TARGET,
            events: [sheerEvent("chain", "ultimate_earthshaker")],
            ...(overrides.damage ?? {}),
        },
        ...Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== "damage")),
    })
}

// 3. Core A-F progression, Core Passive 7-tier sheerForceFlat (150-300) + fireDmg/critDmg (18-36%), and single floor(ceil(HP)*0.1)+floor(floor(ATK)*0.3) conversion
{
    const sheerFromHpAtk = (hp, atk, flat = 0) =>
        Math.floor(Math.ceil(hp - 1e-9) * 0.1 + 1e-9)
        + Math.floor(Math.floor(atk + 1e-9) * 0.3 + 1e-9)
        + flat
    for (const [idx, level] of ["none", "A", "B", "C", "D", "E", "F"].entries()) {
        const nakedAtk = 784 + 25 * Math.floor(idx / 2)
        const totalAtk = nakedAtk + 713
        const totalHp = 8497 * 1.3
        const baseSheer = sheerFromHpAtk(totalHp, totalAtk)
        const coreSheerFlat = 150 + idx * 25
        const corePct = (18 + idx * 3) / 100

        const off = calcBanyue({ coreSkillLevel: level })
        approx(off.inCombat.panel.sheerForce, baseSheer, `Core ${level} base Sheer Force`)
        const on = calcBanyue({
            coreSkillLevel: level,
            combatBuffs: { activeBuffIds: ["agent:banyue.corePassive"] },
        })
        approx(on.inCombat.panel.sheerForceFlat, coreSheerFlat, `Core ${level} sheerForceFlat`)
        approx(on.inCombat.panel.sheerForce, baseSheer + coreSheerFlat, `Core ${level} total Sheer Force`)
        approx(on.inCombat.panel.fireDmg, corePct, `Core ${level} Fire DMG%`)
        approx(on.inCombat.panel.critDmg, 0.5 + corePct, `Core ${level} CRIT DMG%`)
    }
}

// 4. Wisdom King stacks, C1/C2/C4/C6 target & counterexample isolation, Teammate C1 debuff, and Vajra R1-R5
{
    // C1: 10% enemyFireResReduction (global) + 10% sheerDmgBonus ONLY on 6 moves (Lion's Roar / Wrath, Mountain Quiver / Wrath, Collapse, Topple)
    for (const [cat, move, getsSheerBonus] of [
        ["special", "special_lions_roar", true],
        ["special", "special_lions_roar_wrath", true],
        ["special", "special_mountain_quiver", true],
        ["special", "special_mountain_quiver_wrath", true],
        ["basic", "basic_mountain_collapse", true],
        ["basic", "basic_topple_peak", true],
        ["special", "special_earth_tremor", false],
        ["special", "special_discourse", false],
        ["chain", "chain_wrathful_flames", false],
        ["chain", "ultimate_earthshaker", false],
    ]) {
        const base = calcBanyue({ damage: { events: [sheerEvent(cat, move, "damage", { critMode: "nonCrit" })] } }).damage.totalFinalDamage
        const c1 = calcBanyue({
            cinemaLevel: 1,
            combatBuffs: { activeBuffIds: ["agent:banyue.cinema.1"] },
            damage: { events: [sheerEvent(cat, move, "damage", { critMode: "nonCrit" })] },
        }).damage.totalFinalDamage
        approx(c1 / base, 1.1 * (getsSheerBonus ? 1.1 : 1.0), `C1 isolation on ${move}`)
    }

    // Teammate buff banyue.cinema_1.tremor_fire_res_reduction grants 10% Fire RES reduction to Fire teammates (Soldier 11)
    const s11Base = calculateInCombatPanel(catalog, {
        agentId: "soldier_11", coreSkillLevel: "F", wEngineId: "zzz_wiki_1586", combatBuffs: { activeBuffIds: [] },
        damage: { target: STANDARD_TARGET, events: [{ id: "s1", kind: "direct", count: 1, stunned: true, critMode: "nonCrit", skillRef: { agentSkillId: "soldier_11", categoryId: "chain", moveId: "ultimate_roaring_flame", rowId: "damage" } }] },
    }).damage.totalFinalDamage
    const s11WithBanyueC1 = calculateInCombatPanel(catalog, {
        agentId: "soldier_11", coreSkillLevel: "F", wEngineId: "zzz_wiki_1586",
        combatBuffs: { activeBuffIds: ["banyue.cinema_1.tremor_fire_res_reduction"] },
        damage: { target: STANDARD_TARGET, events: [{ id: "s1", kind: "direct", count: 1, stunned: true, critMode: "nonCrit", skillRef: { agentSkillId: "soldier_11", categoryId: "chain", moveId: "ultimate_roaring_flame", rowId: "damage" } }] },
    }).damage.totalFinalDamage
    approx(s11WithBanyueC1 / s11Base, 1.1, "Teammate Banyue C1 10% Fire RES reduction")

    // C4: +30% dmgBonus ONLY on 4 moves (Lion's Roar Wrath, Mountain Quiver Wrath, Collapse, Topple), excluding non-Wrath Lion's Roar & Mountain Quiver!
    for (const [cat, move, expectedRatio] of [
        ["special", "special_lions_roar_wrath", 1.3],
        ["special", "special_mountain_quiver_wrath", 1.3],
        ["basic", "basic_mountain_collapse", 1.3],
        ["basic", "basic_topple_peak", 1.3],
        ["special", "special_lions_roar", 1.0],
        ["special", "special_mountain_quiver", 1.0],
        ["special", "special_earth_tremor", 1.0],
        ["chain", "ultimate_earthshaker", 1.0],
    ]) {
        const base = calcBanyue({ damage: { events: [sheerEvent(cat, move, "damage", { critMode: "nonCrit" })] } }).damage.totalFinalDamage
        const c4 = calcBanyue({
            cinemaLevel: 4,
            combatBuffs: { activeBuffIds: ["agent:banyue.cinema.4"] },
            damage: { events: [sheerEvent(cat, move, "damage", { critMode: "nonCrit" })] },
        }).damage.totalFinalDamage
        approx(c4 / base, expectedRatio, `C4 +30% DMG isolation on ${move}`)
    }

    // C6: +8%*3 = +24% extra Fire DMG (total +39% with Additional 5%*3) + +600% skillMultiplierBonus ONLY on basic_topple_peak (Lv12 756.7% -> 1356.7%)
    const toppleRowLv12 = skills.categories[0].moves.find(m => m.id === "basic_topple_peak").rows[0].values[11]
    const collapseRowLv12 = skills.categories[0].moves.find(m => m.id === "basic_mountain_collapse").rows[0].values[11]
    const c6Check = calcBanyue({
        cinemaLevel: 6,
        combatBuffs: {
            activeBuffIds: ["agent:banyue.additionalAbility", "agent:banyue.cinema.2", "agent:banyue.cinema.6"],
        },
        damage: {
            events: [
                sheerEvent("basic", "basic_topple_peak", "damage", { critMode: "nonCrit" }),
                sheerEvent("basic", "basic_mountain_collapse", "damage", { critMode: "nonCrit" }),
            ],
        },
    })
    approx(c6Check.inCombat.panel.fireDmg, 0.15 + 0.15 + 0.24, "Additional 15% + C2 15% + C6 24% Fire DMG")
    approx(c6Check.damage.events[0].multipliers.skill, (toppleRowLv12 + 600) / 100, "C6 +600% multiplier on Topple Peak")
    approx(c6Check.damage.events[1].multipliers.skill, collapseRowLv12 / 100, "C6 +600% must NOT leak to Mountain Collapse")

    // Signature W-Engine zzz_wiki_1721 R1-R5
    for (let rank = 1; rank <= 5; rank++) {
        const r = calcBanyue({
            wEngineModificationLevel: rank,
            combatBuffs: { activeBuffIds: ["wEngine:zzz_wiki_1721.self"] },
            damage: { events: [sheerEvent("chain", "ultimate_earthshaker", "damage", { critMode: "nonCrit" })] },
        })
        approx(r.inCombat.panel.critRate, 0.194 + fixture.weaponRefinementRanks.critRate[rank - 1] / 100, `Vajra R${rank} CR`)
        approx(r.damage.events[0].multipliers.sheerDamage, 1 + (2 * fixture.weaponRefinementRanks.fireSheerDmgPerStack[rank - 1]) / 100, `Vajra R${rank} Fire Sheer DMG`)
    }
}

// 5. SkillGroup equivalence with default rotation, 8 scoring paths, and exhaustive Top 10 oracle
{
    const defaultEvents = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 0, 0).events
    const composedViaGroups = expandCalculationEvents([
        sheerEvent("chain", "chain_wrathful_flames", "damage", { count: 1 }),
        { id: "g_w4", kind: "skillGroup", skillGroupId: "wrath_four_forms_finisher", count: 1, stunned: true },
        { id: "g_em", kind: "skillGroup", skillGroupId: "earth_mountain_wrath", count: 1, stunned: true },
        { id: "g_dr", kind: "skillGroup", skillGroupId: "discourse_roar_wrath", count: 1, stunned: true },
        sheerEvent("chain", "ultimate_earthshaker", "damage", { count: 1 }),
    ], agent, { strict: true }).events
    const activeAll = [
        "agent:banyue.corePassive",
        "agent:banyue.additionalAbility",
        "agent:banyue.cinema.1",
        "agent:banyue.cinema.2",
        "agent:banyue.cinema.4",
        "agent:banyue.cinema.6",
        "wEngine:zzz_wiki_1721.self",
    ]
    approx(
        calcBanyue({ cinemaLevel: 6, combatBuffs: { activeBuffIds: activeAll }, damage: { events: composedViaGroups } }).damage.totalFinalDamage,
        calcBanyue({ cinemaLevel: 6, combatBuffs: { activeBuffIds: activeAll }, damage: { events: defaultEvents } }).damage.totalFinalDamage,
        "Preset skillGroups composition matches Banyue default rotation total damage exactly",
    )
    const lyDoubleUltEvents = expandCalculationEvents([
        { id: "g_ly", kind: "skillGroup", skillGroupId: "liuyin_double_ult_stun", count: 1, stunned: true },
    ], agent, { strict: true }).events
    assert.equal(lyDoubleUltEvents.find(e => e.skillRef.moveId === "special_discourse").count, 2)
    assert.equal(lyDoubleUltEvents.find(e => e.skillRef.moveId === "special_lions_roar_wrath").count, 2)

    const statIds = ["hpPct", "hpFlat", "atkPct", "atkFlat", "critRate", "critDmg", "fireDmg"]
    const values = [30, 2200, 15, 316, 24, 48, 30]
    const setIds = ["yunkui_tales", "inferno_metal"]
    const setIndexById = new Map(setIds.map((id, i) => [id, i]))
    const setCounts = [4, 2]
    const setCountMap = new Map([["yunkui_tales", 4], ["inferno_metal", 2]])
    const discs = [
        { slot: 1, setId: "yunkui_tales", mainStat: { stat: "hpFlat", value: 2200 } },
        { slot: 2, setId: "yunkui_tales", mainStat: { stat: "atkFlat", value: 316 } },
        { slot: 3, setId: "yunkui_tales", mainStat: { stat: "critRate", value: 24 } },
        { slot: 4, setId: "yunkui_tales", mainStat: { stat: "critDmg", value: 48 } },
        { slot: 5, setId: "inferno_metal", mainStat: { stat: "fireDmg", value: 30 } },
        { slot: 6, setId: "inferno_metal", mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "atkPct", value: 15 }] },
    ]
    const summary = new Map(statIds.map((s, i) => [s, values[i]]))
    const payload = {
        agentId: "banyue",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        wEngineId: "zzz_wiki_1721",
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: [...activeAll, "driveDisc4pc:yunkui_tales.self"] },
        damage: { agentLevel: 60, skillLevelsByCategory: DEFAULT_LEVELS, target: STANDARD_TARGET, events: defaultEvents },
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

    const mk = (id, slot, setId, main, mv, subs) => ({
        id, ownerId: "default", partition: slot, setId, rarity: "S", level: 15, maxLevel: 15,
        mainStat: { stat: main, value: mv }, subStats: subs.map(([stat, value]) => ({ stat, value })), source: { type: "test", sequence: 1 },
    })
    const pool = [
        mk("b1a", 1, "yunkui_tales", "hpFlat", 2200, [["hpPct", 9], ["critRate", 4.8], ["critDmg", 9.6]]),
        mk("b1b", 1, "inferno_metal", "hpFlat", 2200, [["hpPct", 12], ["critDmg", 14.4]]),
        mk("b2a", 2, "yunkui_tales", "atkFlat", 316, [["hpPct", 9], ["critRate", 7.2], ["critDmg", 9.6]]),
        mk("b2b", 2, "scanner-set-48ee0a14625f", "atkFlat", 316, [["hpPct", 12], ["critDmg", 14.4]]),
        mk("b3a", 3, "yunkui_tales", "defFlat", 184, [["hpPct", 12], ["critRate", 4.8]]),
        mk("b3b", 3, "woodpecker_electro", "defFlat", 184, [["hpPct", 9], ["critRate", 9.6]]),
        mk("b4a", 4, "yunkui_tales", "critDmg", 48, [["hpPct", 9], ["critRate", 7.2]]),
        mk("b4b", 4, "yunkui_tales", "critRate", 24, [["hpPct", 9], ["critDmg", 14.4]]),
        mk("b5a", 5, "yunkui_tales", "fireDmg", 30, [["hpPct", 9], ["critDmg", 9.6]]),
        mk("b5b", 5, "inferno_metal", "fireDmg", 30, [["hpPct", 12], ["critDmg", 14.4]]),
        mk("b5c", 5, "scanner-set-48ee0a14625f", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4]]),
        mk("b6a", 6, "yunkui_tales", "hpPct", 30, [["critRate", 7.2], ["critDmg", 9.6]]),
        mk("b6b", 6, "inferno_metal", "hpPct", 30, [["critRate", 4.8], ["critDmg", 14.4]]),
        mk("b6c", 6, "woodpecker_electro", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4]]),
    ]
    const store = { version: 1, currentOwnerId: "default", accounts: [{ id: "default", name: "默认" }], driveDiscs: pool, driveDiscLoadouts: [], imports: [] }
    const req = {
        ...payload,
        ownerId: "default",
        settings: {
            algorithm: "exact-super-bound",
            topN: 10,
            fourPieceSetIds: ["yunkui_tales"],
            twoPieceSetIds: ["scanner-set-48ee0a14625f", "inferno_metal", "woodpecker_electro"],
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
}

console.log("Banyue: 20 moves/58 rows dual-source check, Core 150-300 sheerForceFlat, Wisdom King, C1/C2/C4/C6 isolation, Vajra R1-R5, 8 scoring paths, and exhaustive Top 10 passed")
