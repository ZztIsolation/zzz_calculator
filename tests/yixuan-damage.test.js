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

    // Live-verified sanitized Yixuan builds (Yunkui 4 + real Branch & Blade Song ID scanner-set-48ee0a14625f)
    const liveBaseDiscs = [
        { partition: 1, setId: "yunkui_tales", mainStat: { stat: "hpFlat", value: 2200, mode: "flat" }, subStats: [{ stat: "hpPct", value: 9, mode: "pct" }, { stat: "critDmg", value: 9.6, mode: "pct" }, { stat: "atkPct", value: 3, mode: "pct" }, { stat: "critRate", value: 7.2, mode: "pct" }] },
        { partition: 2, setId: "yunkui_tales", mainStat: { stat: "atkFlat", value: 316, mode: "flat" }, subStats: [{ stat: "anomalyProficiency", value: 9, mode: "flat" }, { stat: "hpFlat", value: 112, mode: "flat" }, { stat: "critRate", value: 7.2, mode: "pct" }, { stat: "critDmg", value: 14.4, mode: "pct" }] },
        { partition: 3, setId: "scanner-set-48ee0a14625f", mainStat: { stat: "defFlat", value: 184, mode: "flat" }, subStats: [{ stat: "critDmg", value: 19.2, mode: "pct" }, { stat: "critRate", value: 4.8, mode: "pct" }, { stat: "hpPct", value: 3, mode: "pct" }, { stat: "penFlat", value: 9, mode: "flat" }] },
        { partition: 4, setId: "yunkui_tales", mainStat: { stat: "critDmg", value: 48, mode: "pct" }, subStats: [{ stat: "critRate", value: 7.2, mode: "pct" }, { stat: "atkPct", value: 6, mode: "pct" }, { stat: "penFlat", value: 18, mode: "flat" }, { stat: "hpFlat", value: 112, mode: "flat" }] },
        { partition: 5, setId: "yunkui_tales", mainStat: { stat: "hpPct", value: 30, mode: "pct" }, subStats: [{ stat: "critDmg", value: 14.4, mode: "pct" }, { stat: "critRate", value: 7.2, mode: "pct" }, { stat: "defFlat", value: 30, mode: "flat" }, { stat: "atkPct", value: 3, mode: "pct" }] },
        { partition: 6, setId: "scanner-set-48ee0a14625f", mainStat: { stat: "hpPct", value: 30, mode: "pct" }, subStats: [{ stat: "atkFlat", value: 38, mode: "flat" }, { stat: "critDmg", value: 14.4, mode: "pct" }, { stat: "atkPct", value: 6, mode: "pct" }, { stat: "critRate", value: 4.8, mode: "pct" }] },
    ]
    const liveVerifiedYixuan = calcYixuan({ coreSkillLevel: "F", driveDiscs: liveBaseDiscs })
    approx(liveVerifiedYixuan.outOfCombat.rawPanel.hp, 20174.76, "Original live Yixuan raw out-of-combat HP")
    assert.equal(liveVerifiedYixuan.outOfCombat.panel.hp, 20175, "Original live Yixuan rounded HP (ceil)")
    approx(liveVerifiedYixuan.outOfCombat.rawPanel.atk, 2259.7, "Original live Yixuan raw out-of-combat ATK")
    assert.equal(liveVerifiedYixuan.outOfCombat.panel.atk, 2259, "Original live Yixuan rounded ATK (floor)")
    assert.equal(liveVerifiedYixuan.outOfCombat.panel.sheerForce, 2694, "Live-verified Yixuan Sheer Force must equal 2694 (2017 + 677)")

    // Sample A: replace slot 3 with Branch & Blade Song (DEF 184; CR 2.4, HP 224, CD 14.4, ATK 57)
    // Out-of-combat: 20147.57 / 2316.7 -> 20148 / 2316 / 2708, CRIT DMG 181.2%
    const sampleADiscs = liveBaseDiscs.map(disc => disc.partition === 3
        ? { partition: 3, setId: "scanner-set-48ee0a14625f", mainStat: { stat: "defFlat", value: 184, mode: "flat" }, subStats: [{ stat: "critRate", value: 2.4, mode: "pct" }, { stat: "hpFlat", value: 224, mode: "flat" }, { stat: "critDmg", value: 14.4, mode: "pct" }, { stat: "atkFlat", value: 57, mode: "flat" }] }
        : disc)
    const sampleBDiscs = liveBaseDiscs.map(disc => disc.partition === 3
        ? { partition: 3, setId: "zzz_wiki_1907", mainStat: { stat: "defFlat", value: 184, mode: "flat" }, subStats: [{ stat: "defPct", value: 4.8, mode: "pct" }, { stat: "critRate", value: 9.6, mode: "pct" }, { stat: "hpFlat", value: 224, mode: "flat" }, { stat: "hpPct", value: 6, mode: "pct" }] }
        : disc)
    const sampleBNo5Discs = sampleBDiscs.filter(disc => disc.partition !== 5)

    const liveTarget = { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { ether: -20 } }
    const baseSelfBuffs = ["agent:yixuan.corePassive", "agent:yixuan.cinema.2", "wEngine:zzz_wiki_1342.self"]
    const inkSlashEvent = (critMode = "crit") => sheerEvent("special", "ink_trace_transform", "damage", { stunned: false, critMode })
    const c1LightningEvent = (critMode = "nonCrit") => ({
        id: "yixuan_c1_lightning",
        kind: "sheer",
        count: 1,
        stunned: false,
        critMode,
        skillRef: { agentSkillId: "yixuan", categoryId: "cinema", moveId: "cinema_1_clear_spirit_dao_heart_falling_thunder", rowId: "damage" },
    })

    // A0: Unbuffed (C2, F, Qingming R1 2 stacks, unstunned, Ether RES -20%)
    const sampleA0Slash = calcYixuan({
        coreSkillLevel: "F", cinemaLevel: 2, driveDiscs: sampleADiscs,
        combatBuffs: { activeBuffIds: baseSelfBuffs },
        damage: { target: liveTarget, events: [inkSlashEvent("crit")] },
        includeWhiteBox: true,
    })
    approx(sampleA0Slash.outOfCombat.rawPanel.hp, 20147.57, "Sample A raw HP")
    assert.equal(sampleA0Slash.outOfCombat.panel.hp, 20148, "Sample A rounded HP")
    approx(sampleA0Slash.outOfCombat.rawPanel.atk, 2316.7, "Sample A raw ATK")
    assert.equal(sampleA0Slash.outOfCombat.panel.atk, 2316, "Sample A rounded ATK")
    assert.equal(sampleA0Slash.outOfCombat.panel.sheerForce, 2708, "Sample A out-of-combat Sheer Force (2014 + 694)")
    approx(sampleA0Slash.outOfCombat.panel.critDmg, 1.812, "Sample A CRIT DMG 181.2% with real Branch 2pc")
    const expectedA0Slash = 2708 * 6.006 * 1.76 * 1.2 * 2.812 * 1.35
    approx(sampleA0Slash.damage.totalFinalDamage, expectedA0Slash, "Sample A unbuffed ink_trace_transform theoretical damage")
    assert.equal(sampleA0Slash.damage.events[0].displaySingleDamage, 130400, "Sample A unbuffed upward slash live popup = 130400")
    assert.equal(sampleA0Slash.damage.displayTotalDamage, 130400, "Sample A single deterministic displayTotalDamage = 130400")

    // Whitebox audit: pre/post rounding lines and exact panel sum with rounding sources
    const sampleASheerWb = sampleA0Slash.damage.events[0].whiteBoxRows.find(row => row.key === "basis.sheerForceBreakdown")
    assert.ok(sampleASheerWb.formulaLines.some(line => line.includes("20147.57 → 20148") && line.includes("2316.7 → 2316")))
    approx(
        sampleASheerWb.sources.filter(s => s.stat === "hp").reduce((sum, s) => sum + s.value, 0),
        sampleA0Slash.inCombat.panel.hp,
        "Sample A whitebox HP sources (including out-of-combat ceil) sum to panel HP",
    )
    approx(
        sampleASheerWb.sources.filter(s => s.stat === "atk").reduce((sum, s) => sum + s.value, 0),
        sampleA0Slash.inCombat.panel.atk,
        "Sample A whitebox ATK sources (including out-of-combat floor) sum to panel ATK",
    )

    // A0 C1 lightning (50%, nonCrit, eats only +16% etherDmg and 1.2 res mult)
    const sampleA0Lightning = calcYixuan({
        coreSkillLevel: "F", cinemaLevel: 2, driveDiscs: sampleADiscs,
        combatBuffs: { activeBuffIds: baseSelfBuffs },
        damage: { target: liveTarget, events: [c1LightningEvent("nonCrit")] },
    })
    approx(sampleA0Lightning.damage.totalFinalDamage, 2708 * 0.5 * 1.16 * 1.2, "Sample A non-crit C1 lightning theoretical = 1884.768")
    assert.equal(sampleA0Lightning.damage.events[0].displaySingleDamage, 1885, "Sample A non-crit C1 lightning live popup = 1885")

    // A1: Nicole R5 Bashful Demon (zzz_wiki_215) 2 stacks = 6.4% outOfCombatAtk (ATK only)
    const sampleANicole2Input = {
        coreSkillLevel: "F", cinemaLevel: 2, driveDiscs: sampleADiscs,
        combatBuffs: {
            activeBuffIds: [...baseSelfBuffs, "wEngine:zzz_wiki_215.team"],
            wEngineTeamModificationLevels: { "wEngine:zzz_wiki_215.team": 5 },
            runtimeInputs: { "wEngine:zzz_wiki_215.team": { effects: { effect_wiki_215_team_atk: { stacks: 2, coverage: 1 } } } },
        },
        damage: { target: liveTarget, events: [inkSlashEvent("crit")] },
    }
    const sampleA1Slash = calcYixuan(sampleANicole2Input)
    approx(sampleA1Slash.inCombat.panel.atk, 2316 + 2316 * 0.064, "Sample A + Bashful Demon R5 2 stacks in-combat ATK = 2464.224")
    approx(sampleA1Slash.inCombat.panel.sheerForce, 2752.4672, "Sample A + Bashful Demon R5 2 stacks Sheer Force = 2752.4672")
    approx(sampleA1Slash.damage.totalFinalDamage, 2752.4672 * 6.006 * 1.76 * 1.2 * 2.812 * 1.35, "Sample A + Bashful Demon 2 stacks upward slash theoretical")
    assert.equal(sampleA1Slash.damage.events[0].displaySingleDamage, 132542, "Sample A + Bashful Demon 2 stacks upward slash live popup = 132542")

    const sampleA1LightningCrit = calcYixuan({
        ...sampleANicole2Input,
        damage: { target: liveTarget, events: [c1LightningEvent("crit")] },
    })
    approx(sampleA1LightningCrit.damage.totalFinalDamage, 2752.4672 * 0.5 * 1.16 * 2.812 * 1.2, "Sample A + Bashful Demon 2 stacks crit C1 lightning theoretical")
    assert.equal(sampleA1LightningCrit.damage.events[0].displaySingleDamage, 5387, "Sample A + Bashful Demon 2 stacks crit C1 lightning live popup = 5387")

    // A2: Nicole R5 Bashful Demon 3 stacks (9.6% outOfCombatAtk) + Nicole Additional +25% Ether DMG (25% inferred from live damage)
    const sampleA2Slash = calcYixuan({
        coreSkillLevel: "F", cinemaLevel: 2, driveDiscs: sampleADiscs,
        combatBuffs: {
            activeBuffIds: [...baseSelfBuffs, "wEngine:zzz_wiki_215.team", "nicole.additional_ether_damage"],
            wEngineTeamModificationLevels: { "wEngine:zzz_wiki_215.team": 5 },
            runtimeInputs: { "wEngine:zzz_wiki_215.team": { effects: { effect_wiki_215_team_atk: { stacks: 3, coverage: 1 } } } },
        },
        damage: { target: liveTarget, events: [inkSlashEvent("crit")] },
    })
    const expectedA2Sheer = 2708 + (2316 * 0.096) * 0.3
    approx(sampleA2Slash.inCombat.panel.sheerForce, expectedA2Sheer, "Sample A + Bashful Demon 3 stacks Sheer Force = 2774.7008")
    approx(sampleA2Slash.damage.totalFinalDamage, expectedA2Sheer * 6.006 * 2.01 * 1.2 * 2.812 * 1.35, "Sample A + Bashful Demon 3 stacks + Nicole 25% Ether DMG theoretical")
    assert.equal(sampleA2Slash.damage.events[0].displaySingleDamage, 152591, "Sample A + Bashful Demon 3 stacks + Nicole 25% live popup = 152591")

    // A3: Sample A + Zhao Core Passive ONLY (buff_7a09645b2f: +5% outOfCombatHp + 1000 atkFlat; NO Cohesion DMG in 2-agent Yixuan+Zhao!)
    const sampleA3Zhao = calcYixuan({
        coreSkillLevel: "F", cinemaLevel: 2, driveDiscs: sampleADiscs,
        combatBuffs: { activeBuffIds: [...baseSelfBuffs, "buff_7a09645b2f"] },
        damage: { target: liveTarget, events: [inkSlashEvent("crit")] },
    })
    approx(sampleA3Zhao.inCombat.panel.hp, 20148 * 1.05, "Sample A + Zhao in-combat HP = 21155.4")
    approx(sampleA3Zhao.inCombat.panel.atk, 3316, "Sample A + Zhao in-combat ATK = 3316")
    approx(sampleA3Zhao.inCombat.buffTotals.dmgBonus, 0, "Zhao Core Passive alone must NOT grant Cohesion dmgBonus")
    approx(sampleA3Zhao.inCombat.panel.sheerForce, 3108.74, "Sample A + Zhao Sheer Force = 3108.74")
    approx(sampleA3Zhao.damage.totalFinalDamage, 3108.74 * 6.006 * 1.76 * 1.2 * 2.812 * 1.35, "Sample A + Zhao upward slash theoretical")
    assert.equal(sampleA3Zhao.damage.events[0].displaySingleDamage, 149697, "Sample A + Zhao upward slash live popup = 149697")

    // A4: Zhao Additional Ability Cohesion separately enabled (e.g. with 3rd Support/Attack/Anomaly teammate), Zhao initial HP = 24032 -> +32% dmgBonus
    const sampleA4ZhaoCohesion = calcYixuan({
        coreSkillLevel: "F", cinemaLevel: 2, driveDiscs: sampleADiscs,
        combatBuffs: {
            activeBuffIds: [...baseSelfBuffs, "buff_7a09645b2f", "zhao.additional.cohesion"],
            runtimeInputs: {
                "zhao.additional.cohesion": { effects: { effect_zhao_hp_to_dmg: { sourceValue: 24032, coverage: 1 } } },
            },
        },
        damage: { target: liveTarget, events: [inkSlashEvent("crit")] },
    })
    approx(sampleA4ZhaoCohesion.inCombat.buffTotals.dmgBonus, 0.32, "Zhao Cohesion at initial HP 24032 grants +32% dmgBonus")
    approx(sampleA4ZhaoCohesion.inCombat.panel.sheerForce, 3108.74, "Zhao Cohesion does not alter Sheer Force")
    // Legacy runtime input compatibility: sourceValue stored under buff_7a09645b2f + partial coverage under zhao.additional.cohesion
    const sampleA4LegacyCompat = calcYixuan({
        coreSkillLevel: "F", cinemaLevel: 2, driveDiscs: sampleADiscs,
        combatBuffs: {
            activeBuffIds: [...baseSelfBuffs, "buff_7a09645b2f", "zhao.additional.cohesion"],
            runtimeInputs: {
                buff_7a09645b2f: { effects: { effect_zhao_hp_to_dmg: { sourceValue: 24032, coverage: 0.9 } } },
                "zhao.additional.cohesion": { effects: { effect_zhao_hp_to_dmg: { coverage: 0.5 } } },
            },
        },
        damage: { target: liveTarget, events: [inkSlashEvent("crit")] },
    })
    approx(sampleA4LegacyCompat.inCombat.buffTotals.dmgBonus, 0.16, "Partial new runtime (coverage 0.5) must still inherit legacy Zhao HP 24032 (32% * 0.5 = 16%) without double-counting")

    // Sample B: slot 3 replaced with Snow Bunny in Wonderland (zzz_wiki_1907), 20650 / 2259 / 2742, CD 150.8%
    const sampleBZhao = calcYixuan({
        coreSkillLevel: "F", cinemaLevel: 2, driveDiscs: sampleBDiscs,
        combatBuffs: { activeBuffIds: [...baseSelfBuffs, "buff_7a09645b2f"] },
        damage: { target: liveTarget, events: [inkSlashEvent("crit")] },
    })
    assert.equal(sampleBZhao.outOfCombat.panel.hp, 20650, "Sample B out-of-combat HP")
    assert.equal(sampleBZhao.outOfCombat.panel.atk, 2259, "Sample B out-of-combat ATK")
    assert.equal(sampleBZhao.outOfCombat.panel.sheerForce, 2742, "Sample B out-of-combat Sheer Force")
    approx(sampleBZhao.outOfCombat.panel.critDmg, 1.508, "Sample B CRIT DMG 150.8%")
    approx(sampleBZhao.inCombat.panel.hp, 21682.5, "Sample B + Zhao in-combat HP = 21682.5")
    approx(sampleBZhao.inCombat.panel.sheerForce, 2742 + 1032.5 * 0.1 + 300, "Sample B + Zhao Sheer Force = 3145.25")
    approx(sampleBZhao.damage.totalFinalDamage, 3145.25 * 6.006 * 1.76 * 1.2 * 2.508 * 1.35, "Sample B + Zhao theoretical damage")
    assert.equal(sampleBZhao.damage.events[0].displaySingleDamage, 135082, "Sample B + Zhao upward slash live popup = 135082")

    // Sample B without slot 5: 18139 / 2211 / 2476, CD 136.4%, with Zhao Sheer = 2866.695, popup = 116050
    const sampleBNo5Zhao = calcYixuan({
        coreSkillLevel: "F", cinemaLevel: 2, driveDiscs: sampleBNo5Discs,
        combatBuffs: { activeBuffIds: [...baseSelfBuffs, "buff_7a09645b2f"] },
        damage: { target: liveTarget, events: [inkSlashEvent("crit")] },
    })
    assert.equal(sampleBNo5Zhao.outOfCombat.panel.hp, 18139, "Sample B-no5 out-of-combat HP")
    assert.equal(sampleBNo5Zhao.outOfCombat.panel.atk, 2211, "Sample B-no5 out-of-combat ATK")
    assert.equal(sampleBNo5Zhao.outOfCombat.panel.sheerForce, 2476, "Sample B-no5 out-of-combat Sheer Force")
    approx(sampleBNo5Zhao.outOfCombat.panel.critDmg, 1.364, "Sample B-no5 CRIT DMG 136.4%")
    approx(sampleBNo5Zhao.inCombat.panel.hp, 19045.95, "Sample B-no5 + Zhao in-combat HP = 19045.95")
    approx(sampleBNo5Zhao.inCombat.panel.sheerForce, 2866.695, "Sample B-no5 + Zhao Sheer Force = 2866.695")
    approx(sampleBNo5Zhao.damage.totalFinalDamage, 2866.695 * 6.006 * 1.76 * 1.2 * 2.364 * 1.35, "Sample B-no5 + Zhao theoretical damage")
    assert.equal(sampleBNo5Zhao.damage.events[0].displaySingleDamage, 116050, "Sample B-no5 + Zhao upward slash live popup = 116050")

    // Expected mode retains theoretical precision and never attaches deterministic displayDamage / displayTotalDamage
    const sampleAExpected = calcYixuan({
        coreSkillLevel: "F", cinemaLevel: 2, driveDiscs: sampleADiscs,
        combatBuffs: { activeBuffIds: [...baseSelfBuffs, "buff_7a09645b2f"] },
        damage: { target: liveTarget, events: [inkSlashEvent("expected")] },
    })
    assert.equal(sampleAExpected.damage.events[0].displayDamage, undefined, "Expected mode must not attach deterministic displayDamage")
    assert.equal(sampleAExpected.damage.displayTotalDamage, undefined, "Expected mode must not attach deterministic displayTotalDamage")
    assert.equal(sampleAExpected.damage.events[0].damageVariants.crit.displaySingleDamage, 149697, "Crit counterfactual still exposes ceiled displaySingleDamage")
    assert.equal(sampleAExpected.damage.events[0].damageVariants.expected.displaySingleDamage, undefined, "Expected variant must not expose ceiled displaySingleDamage")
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
        combatBuffs: {
            activeBuffIds: [...activeAll, "driveDisc4pc:yunkui_tales.self", "buff_7a09645b2f", "wEngine:zzz_wiki_215.team"],
            wEngineTeamModificationLevels: { "wEngine:zzz_wiki_215.team": 5 },
            runtimeInputs: { "wEngine:zzz_wiki_215.team": { effects: { effect_wiki_215_team_atk: { stacks: 2, coverage: 1 } } } },
        },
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
    const fixedSetTarget = dense.compileForSetCounts(setCounts)
    approx(fixedSetTarget.scoreScalar(values).finalDamage, truth, "fixed-set")
    approx(fixedSetTarget.scoreObjectiveScalar(values).finalDamage, truth, "scoreObjectiveScalar")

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

// 5. C4 Tranquillity (静心) coverage & analytic [1,1] == [2,0] equivalence across ordinary / compiled / dense paths (defaults preserved)
{
    const c4Events = expandCalculationEvents(
        resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 4, 0).events,
        agent,
        { strict: true },
    ).events
    const c4ActiveBuffs = [
        "agent:yixuan.corePassive",
        "agent:yixuan.additionalAbility",
        "agent:yixuan.cinema.1",
        "agent:yixuan.cinema.2",
        "agent:yixuan.cinema.4",
        "wEngine:zzz_wiki_1342.self",
    ]
    const c4Target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
    }
    const emptyStatIds = ["hpPct", "hpFlat", "atkPct", "atkFlat", "critRate", "critDmg", "etherDmg"]
    const emptyValues = emptyStatIds.map(() => 0)
    const emptySetIds = ["yunkui_tales"]
    const emptySetIndexById = new Map([["yunkui_tales", 0]])
    const emptySetCounts = [0]
    const emptySummary = new Map()
    const emptySetMap = new Map()

    const evalC4AllPaths = (stacks, coverage) => {
        const baseInput = {
            agentId: "yixuan",
            coreSkillLevel: "F",
            cinemaLevel: 4,
            potentialLevel: 0,
            wEngineId: "zzz_wiki_1342",
            wEngineModificationLevel: 1,
            combatBuffs: {
                activeBuffIds: c4ActiveBuffs,
                runtimeInputs: {
                    "agent:yixuan.cinema.4": { effects: { "effect-1": { stacks, coverage } } },
                },
            },
            damage: {
                agentLevel: 60,
                skillLevelsByCategory: DEFAULT_LEVELS,
                target: c4Target,
                events: c4Events,
            },
        }
        const ordinary = calculateInCombatPanel(catalog, { ...baseInput, driveDiscs: [] }).damage.totalFinalDamage
        const prepared = createInCombatPanelCalculator(catalog, baseInput)
        const compiled = prepared.scoreOnlyFromSummary(emptySummary, emptySetMap).finalDamage
        const dense = prepared.compileDensePanelScoreTarget({
            statIds: emptyStatIds,
            setIds: emptySetIds,
            setIndexById: emptySetIndexById,
        }).scoreDense(emptyValues, emptySetCounts).finalDamage
        approx(compiled, ordinary, `C4 stacks=${stacks} cov=${coverage} compiled vs ordinary`)
        approx(dense, ordinary, `C4 stacks=${stacks} cov=${coverage} dense vs ordinary`)
        return ordinary
    }

    // Defaults remain 2 stacks x 100% coverage
    const c4Rule = agent.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 4).effects[0]
    assert.equal(c4Rule.defaultStacks, 2)
    assert.equal(c4Rule.coverage.default, 1)

    const dmg100 = evalC4AllPaths(2, 1.0)
    const dmg075 = evalC4AllPaths(2, 0.75)
    const dmg050 = evalC4AllPaths(2, 0.5)
    const dmg000 = evalC4AllPaths(2, 0)
    const dmg1Stack100 = evalC4AllPaths(1, 1.0)

    approx(Number(dmg100.toFixed(2)), 1229746.67, "C4 2x100% Lv12 no-disc 150% stun")
    approx(Number(dmg075.toFixed(2)), 1204186.15, "C4 2x75% [2,1] Lv12 no-disc 150% stun")
    approx(Number(dmg050.toFixed(2)), 1178625.62, "C4 2x50% [2,0] Lv12 no-disc 150% stun")
    approx(Number(dmg000.toFixed(2)), 1127504.57, "C4 2x0% [0,0] Lv12 no-disc 150% stun")
    approx(dmg1Stack100, dmg050, "C4 analytic equivalence: 1 stack x 100% [1,1] === 2 stacks x 50% [2,0]")
    approx(dmg100 - dmg075, dmg075 - dmg050, "C4 coverage linearity between 100% / 75% / 50%")
}

console.log("Yixuan: 19 moves/54 rows dual-source check, dynamic Core 30-60%, stunned isolation, 5 preset skillGroups (3.4 meta), 8 scoring paths, exhaustive Top 10, and C4 coverage equivalence passed")
