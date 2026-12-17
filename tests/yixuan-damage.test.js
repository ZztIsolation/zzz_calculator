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
const agent = catalog.agentsMap.get("yixuan")
const skills = catalog.agentSkillsMap.get("yixuan")
const sigWEngine = catalog.wEnginesMap.get("zzz_wiki_1342")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/yixuan-source-values.json", import.meta.url), "utf8"))

const approx = (a, b, label = "value", relTol = 1e-8) => assert.ok(
    Math.abs(a - b) <= relTol * Math.max(1, Math.abs(b)),
    `${label}: expected ${b}, got ${a} (diff=${Math.abs(a - b)})`,
)

// 1. Upgraded Yixuan catalog validation, full 6-tier cinemaDescriptions, 5 skillGroups, and maintenance roundtrip
assert.ok(agent && skills && sigWEngine, "Yixuan catalog entries must exist")
assert.equal(agent.attribute, "xuanmo")
assert.equal(agent.damageElement, "ether")
assert.equal(agent.specialty, "rupture")
assert.equal(agent.cinemaDescriptions.length, 6)
assert.deepEqual(
    agent.skillGroups.map(g => g.id),
    ["condensing_orb_combo", "ink_trace_full_chain", "xuanmo_formation_combo", "c0_liuyin_triple_ult", "c2_liuyin_triple_ult"],
)
for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["wEngines", sigWEngine]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
}
{
    const rawAgent = rawAgentsJson.agents.find(entry => entry.id === "yixuan")
    assert.deepEqual(cleanMaintenanceItem("agents", structuredClone(rawAgent), catalog), rawAgent, "cleanMaintenanceItem('agents') roundtrip")
}

// 2. 19 moves x 54 rows dual-source check (including the 3 Nanoka corrections over Official Wiki typos)
{
    const moves = skills.categories.flatMap(c => c.moves)
    assert.equal(moves.length, 19)
    assert.equal(moves.flatMap(m => m.rows).length, 54)
    const findRow = (mId, rId) => moves.find(m => m.id === mId).rows.find(r => r.id === rId)
    assert.equal(findRow("ink_trace_transform", "charged_follow_up").values[13], 326.4, "Lv14 Charged Follow-up retains exact 326.4% over official 275.6% typo")
    assert.equal(findRow("chain_xuanmo_swift_strike", "damage").values[10], 1018.1, "Lv11 Chain retains exact 1018.1%")
    assert.equal(findRow("chain_xuanmo_swift_strike", "damage").values[11], 1066.6, "Lv12 Chain retains exact 1066.6%")
    assert.equal(findRow("thousand_talismans_break", "row_1783851000658").values[11], 1200)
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
        skillRef: { agentSkillId: "yixuan", categoryId, moveId, rowId },
        ...overrides,
    }
}
function calcYixuan(overrides = {}) {
    return calculateInCombatPanel(catalog, {
        agentId: "yixuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1342",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: DEFAULT_LEVELS,
            target: STANDARD_TARGET,
            events: [sheerEvent("chain", "ultimate_qingming_cloud_shadow")],
            ...(overrides.damage ?? {}),
        },
        ...Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== "damage")),
    })
}

// 3. Core Passive dynamic scaling (30..60% across none..F), target exclusion of normal Basic/Special, and Additional eventStunned isolation
{
    for (const [idx, level] of ["none", "A", "B", "C", "D", "E", "F"].entries()) {
        const expectedCoreBonus = fixture.coreSelectedSkillDmgBonusPct[idx] / 100
        const nakedBaseHp = 7953 + 140 * Math.floor(idx / 2)
        const base = calcYixuan({
            coreSkillLevel: level,
            damage: { events: [sheerEvent("chain", "ultimate_qingming_cloud_shadow", "damage", { critMode: "nonCrit" })] },
        })
        approx(base.outOfCombat.base.hp, nakedBaseHp, `Core ${level} base HP`)
        const on = calcYixuan({
            coreSkillLevel: level,
            combatBuffs: { activeBuffIds: ["agent:yixuan.corePassive"] },
            damage: { events: [sheerEvent("chain", "ultimate_qingming_cloud_shadow", "damage", { critMode: "nonCrit" })] },
        })
        approx(on.damage.totalFinalDamage / base.damage.totalFinalDamage, 1 + expectedCoreBonus, `Core ${level} dynamic DMG% (${expectedCoreBonus * 100}%)`)
    }

    // Core Passive excludes normal Basic (basic_xiaoyun_force) & normal Special (ember_shadow_art)
    for (const [cat, move, row, expectedRatio] of [
        ["basic", "xuanmo_formation", "total_damage", 1.6],
        ["basic", "qingming_shock", "damage", 1.6],
        ["special", "cloud_condensing_art", "charged_total_damage", 1.6],
        ["basic", "basic_xiaoyun_force", "hit_1", 1.0],
        ["special", "ember_shadow_art", "damage", 1.0],
    ]) {
        const off = calcYixuan({ damage: { events: [sheerEvent(cat, move, row, { critMode: "nonCrit" })] } }).damage.totalFinalDamage
        const on = calcYixuan({
            combatBuffs: { activeBuffIds: ["agent:yixuan.corePassive"] },
            damage: { events: [sheerEvent(cat, move, row, { critMode: "nonCrit" })] },
        }).damage.totalFinalDamage
        approx(on / off, expectedRatio, `Core Passive isolation on ${move}`)
    }

    // Additional Ability +30% DMG on Cloud Condensing / Ink Ember requires stunned=true!
    const stunnedOff = calcYixuan({
        damage: { events: [sheerEvent("special", "cloud_condensing_art", "charged_total_damage", { stunned: true, critMode: "nonCrit" })] },
    }).damage.totalFinalDamage
    const stunnedOn = calcYixuan({
        combatBuffs: { activeBuffIds: ["agent:yixuan.additionalAbility"] },
        damage: { events: [sheerEvent("special", "cloud_condensing_art", "charged_total_damage", { stunned: true, critMode: "nonCrit" })] },
    }).damage.totalFinalDamage
    const unstunnedOff = calcYixuan({
        damage: { events: [sheerEvent("special", "cloud_condensing_art", "charged_total_damage", { stunned: false, critMode: "nonCrit" })] },
    }).damage.totalFinalDamage
    const unstunnedOn = calcYixuan({
        combatBuffs: { activeBuffIds: ["agent:yixuan.additionalAbility"] },
        damage: { events: [sheerEvent("special", "cloud_condensing_art", "charged_total_damage", { stunned: false, critMode: "nonCrit" })] },
    }).damage.totalFinalDamage
    approx(stunnedOn / stunnedOff, 1.3, "Additional +30% applies when stunned=true")
    approx(unstunnedOn / unstunnedOff, 1.0, "Additional +30% MUST NOT apply when stunned=false")

    // C2 15% Ether RES Ignore excludes normal Special ember_shadow_art
    const emberBase = calcYixuan({ damage: { events: [sheerEvent("special", "ember_shadow_art", "damage", { critMode: "nonCrit" })] } }).damage.totalFinalDamage
    const emberC2 = calcYixuan({
        cinemaLevel: 2,
        combatBuffs: { activeBuffIds: ["agent:yixuan.cinema.2"] },
        damage: { events: [sheerEvent("special", "ember_shadow_art", "damage", { critMode: "nonCrit" })] },
    }).damage.totalFinalDamage
    approx(emberC2, emberBase, "C2 15% Ether RES Ignore must exclude non-EX Special ember_shadow_art")
}

// 4. Preset skillGroups equivalence, 8 scoring paths, and exhaustive Top 10 oracle
{
    const c0Default = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 0, 0).events
    const c0WithOrbGroup = expandCalculationEvents([
        sheerEvent("chain", "chain_xuanmo_swift_strike", "damage", { count: 2 }),
        sheerEvent("chain", "ultimate_thousand_talismans", "damage", { count: 1 }),
        sheerEvent("chain", "ultimate_qingming_cloud_shadow", "damage", { count: 1 }),
        { id: "orb2", kind: "skillGroup", skillGroupId: "condensing_orb_combo", count: 2, stunned: true },
    ], agent, { strict: true }).events
    const activeAll = [
        "agent:yixuan.corePassive",
        "agent:yixuan.additionalAbility",
        "agent:yixuan.cinema.1",
        "agent:yixuan.cinema.2",
        "agent:yixuan.cinema.4",
        "agent:yixuan.cinema.6",
        "wEngine:zzz_wiki_1342.self",
    ]
    approx(
        calcYixuan({ combatBuffs: { activeBuffIds: activeAll }, damage: { events: c0WithOrbGroup } }).damage.totalFinalDamage,
        calcYixuan({ combatBuffs: { activeBuffIds: activeAll }, damage: { events: c0Default } }).damage.totalFinalDamage,
        "condensing_orb_combo x2 matches Yixuan C0 default rotation exactly",
    )
    assert.equal(agent.skillGroups.length, 5, "Yixuan must expose 5 preset skillGroups")
    const fmtEvents = expandCalculationEvents([{ id: "fmt", kind: "skillGroup", skillGroupId: "xuanmo_formation_combo", count: 1, stunned: false }], agent, { strict: true }).events
    assert.deepEqual(fmtEvents.map(e => [e.skillRef.moveId, e.count, e.stunned]), [["xuanmo_formation", 1, false], ["qingming_shock", 1, false]])
    for (const gid of ["c0_liuyin_triple_ult", "c2_liuyin_triple_ult"]) {
        const lyEvents = expandCalculationEvents([{ id: gid, kind: "skillGroup", skillGroupId: gid, count: 1, stunned: true }], agent, { strict: true }).events
        assert.equal(lyEvents.find(e => e.skillRef.moveId === "chain_xuanmo_swift_strike")?.count, 2, `${gid} 3.4 meta uses double chain via instant-ult/instant-chain`)
        assert.equal(lyEvents.some(e => e.skillRef.moveId === "xuanmo_formation" || e.skillRef.moveId === "qingming_shock"), false, `${gid} 3.4 meta keeps Xuanmo Formation out of stun`)
    }

    const statIds = ["hpPct", "hpFlat", "atkPct", "atkFlat", "critRate", "critDmg", "etherDmg"]
    const values = [30, 2200, 15, 316, 24, 48, 30]
    const setIds = ["yunkui_tales", "chaotic_metal"]
    const setIndexById = new Map(setIds.map((id, i) => [id, i]))
    const setCounts = [4, 2]
    const setCountMap = new Map([["yunkui_tales", 4], ["chaotic_metal", 2]])
    const discs = [
        { slot: 1, setId: "yunkui_tales", mainStat: { stat: "hpFlat", value: 2200 } },
        { slot: 2, setId: "yunkui_tales", mainStat: { stat: "atkFlat", value: 316 } },
        { slot: 3, setId: "yunkui_tales", mainStat: { stat: "critRate", value: 24 } },
        { slot: 4, setId: "yunkui_tales", mainStat: { stat: "critDmg", value: 48 } },
        { slot: 5, setId: "chaotic_metal", mainStat: { stat: "etherDmg", value: 30 } },
        { slot: 6, setId: "chaotic_metal", mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "atkPct", value: 15 }] },
    ]
    const summary = new Map(statIds.map((s, i) => [s, values[i]]))
    const c6Events = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 6, 0).events
    const payload = {
        agentId: "yixuan",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        wEngineId: "zzz_wiki_1342",
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: [...activeAll, "driveDisc4pc:yunkui_tales.self"] },
        damage: { agentLevel: 60, skillLevelsByCategory: DEFAULT_LEVELS, target: STANDARD_TARGET, events: c6Events },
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
        mk("x1a", 1, "yunkui_tales", "hpFlat", 2200, [["hpPct", 9], ["critRate", 4.8], ["critDmg", 9.6]]),
        mk("x1b", 1, "chaotic_metal", "hpFlat", 2200, [["hpPct", 12], ["critDmg", 14.4]]),
        mk("x2a", 2, "yunkui_tales", "atkFlat", 316, [["hpPct", 9], ["critRate", 7.2], ["critDmg", 9.6]]),
        mk("x2b", 2, "scanner-set-48ee0a14625f", "atkFlat", 316, [["hpPct", 12], ["critDmg", 14.4]]),
        mk("x3a", 3, "yunkui_tales", "defFlat", 184, [["hpPct", 12], ["critRate", 4.8]]),
        mk("x3b", 3, "woodpecker_electro", "defFlat", 184, [["hpPct", 9], ["critRate", 9.6]]),
        mk("x4a", 4, "yunkui_tales", "critDmg", 48, [["hpPct", 9], ["critRate", 7.2]]),
        mk("x4b", 4, "yunkui_tales", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4]]),
        mk("x5a", 5, "yunkui_tales", "etherDmg", 30, [["hpPct", 9], ["critDmg", 9.6]]),
        mk("x5b", 5, "chaotic_metal", "etherDmg", 30, [["hpPct", 12], ["critDmg", 14.4]]),
        mk("x5c", 5, "scanner-set-48ee0a14625f", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4]]),
        mk("x6a", 6, "yunkui_tales", "hpPct", 30, [["critRate", 7.2], ["critDmg", 9.6]]),
        mk("x6b", 6, "chaotic_metal", "hpPct", 30, [["critRate", 4.8], ["critDmg", 14.4]]),
        mk("x6c", 6, "woodpecker_electro", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4]]),
    ]
    const store = { version: 1, currentOwnerId: "default", accounts: [{ id: "default", name: "默认" }], driveDiscs: pool, driveDiscLoadouts: [], imports: [] }
    const req = {
        ...payload,
        ownerId: "default",
        settings: {
            algorithm: "exact-super-bound",
            topN: 10,
            fourPieceSetIds: ["yunkui_tales"],
            twoPieceSetIds: ["chaotic_metal", "scanner-set-48ee0a14625f", "woodpecker_electro"],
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

console.log("Yixuan: 19 moves/54 rows dual-source check, dynamic Core 30-60%, stunned isolation, 5 preset skillGroups (3.4 meta), 8 scoring paths, and exhaustive Top 10 passed")
