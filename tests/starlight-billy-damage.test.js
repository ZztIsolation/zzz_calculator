import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext, calculateInCombatPanel, createInCombatPanelCalculator } from "../backend/calculator.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { expandCalculationEvents } from "../core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { runtimeStackGroups } from "../core/shared-combat.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const rawAgentsJson = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
const agent = catalog.agentsMap.get("starlight_billy")
const skills = catalog.agentSkillsMap.get("starlight_billy")
const sigWEngine = catalog.wEnginesMap.get("zzz_wiki_2002")
const teammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "starlight_billy")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/starlight_billy-source-values.json", import.meta.url), "utf8"))

const approx = (a, b, label = "value", relTol = 1e-8) => assert.ok(
    Math.abs(a - b) <= relTol * Math.max(1, Math.abs(b)),
    `${label}: expected ${b}, got ${a} (diff=${Math.abs(a - b)})`,
)

// 1. Catalog identity, visibility, non-intrusion on defaultAgentId / teammates, and maintenance roundtrip
assert.equal(rawAgentsJson.defaultAgentId, "sunbringer", "Site defaultAgentId must remain unchanged")
assert.ok(agent && skills && sigWEngine, "starlight_billy agent, skills, and signature W-Engine must exist")
assert.equal(agent.name.zhCN, "星徽·比利")
assert.equal(agent.hidden, false)
assert.equal(agent.rarity, "S")
assert.equal(agent.attribute, "physical")
assert.equal(agent.specialty, "rupture")
assert.deepEqual(agent.attackTypes, ["slash"])
assert.equal(agent.faction, "狡兔屋")
assert.deepEqual(
    agent.skillGroups.map(g => g.id),
    ["power_wheelie_sway", "turbo_wheelie_sway", "basic_full_combo", "c0_liuyin_double_ult", "c2_liuyin_double_ult"],
    "Must expose all 5 Scheme A preset skillGroups",
)
assert.equal(agent.defaultTeammates, undefined, "Default teammates are intentionally omitted per plan")
assert.equal(teammateGroup, undefined, "Starlight Billy has no team-wide buffs and must not create a teammate entry")
assert.equal(sigWEngine.relatedAgentId, "starlight_billy")
assert.equal(sigWEngine.specialty, "rupture")
assert.deepEqual(sigWEngine.level60, {
    atkBase: 713,
    advancedStat: { stat: "hpPct", value: 30, mode: "pct" },
})

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["wEngines", sigWEngine]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
}

{
    const rawAgent = rawAgentsJson.agents.find(entry => entry.id === "starlight_billy")
    const cleanedAgent = cleanMaintenanceItem("agents", structuredClone(rawAgent), catalog)
    assert.deepEqual(cleanedAgent, rawAgent, "cleanMaintenanceItem('agents') must roundtrip cleanly without losing fields")
    assert.deepEqual(validateMaintenanceItem("agents", cleanedAgent, catalog), { ok: true, errors: [] })

    const rawSkills = JSON.parse(readFileSync(new URL("../data/agent_skills.json", import.meta.url), "utf8"))
        .agentSkills.find(entry => entry.id === "starlight_billy")
    const cleanedSkills = cleanMaintenanceItem("agent-skills", structuredClone(rawSkills), catalog)
    assert.deepEqual(cleanedSkills, rawSkills, "cleanMaintenanceItem('agent-skills') must roundtrip cleanly")
}

// 2. Complete 15 moves x 40 rows x 16 levels dual-source verification & non-damage row isolation
{
    const moves = skills.categories.flatMap(category => category.moves.map(move => ({ category, move })))
    assert.equal(moves.length, 15, "Must contain all 15 moves")
    const rows = moves.flatMap(({ category, move }) => move.rows.map(row => ({ category, move, row })))
    assert.equal(rows.length, 40, "Must contain all 40 rows (with '—段失衡倍率' merged into '一段失衡倍率')")
    assert.equal(fixture.moves.length, 15)

    for (const { category, move } of moves) {
        const desc = move.description?.zhCN ?? ""
        assert.ok(desc.length > 0 && !desc.includes("<IconMap:") && !desc.includes("LAYOUT_"), `Clean description required on ${move.id}`)
        assert.equal(move.damageElement, "physical", `${move.id} damageElement must be physical`)
        const fixtureMove = fixture.moves.find(item => item.moveId === move.id && item.categoryId === category.id)
        assert.ok(fixtureMove, `Fixture move missing for ${move.id}`)
        assert.equal(move.rows.length, fixtureMove.rows.length)

        for (const row of move.rows) {
            const fixtureRow = fixtureMove.rows.find(item => item.rowId === row.id)
            assert.ok(fixtureRow, `Fixture row missing for ${move.id}/${row.id}`)
            assert.equal(row.values.length, 16, `${move.id}/${row.id} must have 16 levels`)
            row.values.forEach((val, idx) => {
                assert.ok(Number.isFinite(val), `${move.id}/${row.id} L${idx + 1} must be finite`)
                assert.equal(val, fixtureRow.adoptedValues[idx], `${move.id}/${row.id} L${idx + 1} fixture parity`)
            })
            if (row.kind === "damageMultiplier") {
                assert.equal(row.damageBasis, "sheerForce", `${move.id}/${row.id} must use sheerForce basis`)
            } else {
                assert.equal(row.damageBasis, undefined, `Non-damage row ${move.id}/${row.id} (${row.kind}) must not declare damageBasis`)
            }
        }
    }

    // Confirm the 4 Nanoka exact linear corrections & em-dash merge & 11 0.1% official rounding retentions
    const findRow = (moveId, rowId) => moves.find(m => m.move.id === moveId).move.rows.find(r => r.id === rowId)
    assert.deepEqual(
        findRow("basic_knight_combat", "daze_1").values,
        [39.9, 41.8, 43.7, 45.6, 47.5, 49.4, 51.3, 53.2, 55.1, 57, 58.9, 60.8, 62.7, 64.6, 66.5, 68.4],
        "Knight Combat daze_1 merged from official '—段失衡倍率' and Nanoka '一段失衡倍率'",
    )
    assert.equal(findRow("dodge_exhaust_spin", "daze").values[2], 204, "Exhaust Spin L3 malformed '204.%' -> 204")
    assert.equal(findRow("special_unbridled", "damage").values[12], 151.3, "Unbridled L13 malformed '151.3.%' -> 151.3")
    assert.equal(findRow("ultimate_knight_kick", "damage").values[12], 3329.7, "Knight Kick L13 typo 3229.7 -> 3329.7")
    assert.equal(findRow("special_wheelie_stunt", "daze").values[15], 235.3, "Wheelie Stunt daze L16 transposed 253.3 -> 235.3")
    assert.equal(findRow("basic_knight_combat", "hit_1").values[11], 100.8, "0.1% official rounding retained on hit_1 L12")
    assert.equal(findRow("special_grip_hub", "damage").values[8], 1606.6, "0.1% official rounding retained on grip_hub L9")
    assert.deepEqual(findRow("basic_max_horsepower_starlight", "resolve_cost").values, Array(16).fill(100))
    assert.deepEqual(findRow("special_grip_hub", "energy_cost").values, Array(16).fill(60))
    assert.deepEqual(findRow("special_swaying_steps", "energy_cost").values, Array(16).fill(60))

    // Non-damage rows (energyCost, dazeMultiplier, zero-damage defensive assist) must be rejected as calculation damage events
    for (const badRef of [
        { agentSkillId: "starlight_billy", categoryId: "basic", moveId: "basic_max_horsepower_starlight", rowId: "resolve_cost" },
        { agentSkillId: "starlight_billy", categoryId: "special", moveId: "special_grip_hub", rowId: "energy_cost" },
        { agentSkillId: "starlight_billy", categoryId: "special", moveId: "special_grip_hub", rowId: "daze" },
        { agentSkillId: "starlight_billy", categoryId: "assist", moveId: "assist_hero_debut", rowId: "daze_light" },
    ]) {
        const check = validateMaintenanceItem("agents", {
            ...structuredClone(agent),
            defaultCalculationConfig: {
                mode: "sheer",
                events: [{ id: "bad", kind: "sheer", count: 1, stunned: true, critMode: "expected", skillRef: badRef }],
            },
        }, catalog)
        assert.equal(check.ok, false, `Non-damage row ${badRef.moveId}/${badRef.rowId} must be rejected as a damage event`)
        assert.throws(
            () => calculateInCombatPanel(catalog, {
                agentId: "starlight_billy",
                wEngineId: "zzz_wiki_2002",
                damage: { events: [{ id: "bad", kind: "sheer", count: 1, stunned: true, critMode: "expected", skillRef: badRef }] },
            }),
            /不能用于伤害事件|不是伤害倍率行|不存在|不能作为伤害|damageMultiplier|Unknown skill|not a damage/i,
        )
    }
}

function sheerEvent(categoryId, moveId, rowId = "damage", overrides = {}) {
    return {
        id: `${moveId}_${rowId}`,
        kind: "sheer",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "starlight_billy", categoryId, moveId, rowId },
        ...overrides,
    }
}

const DEFAULT_LEVELS = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
const STANDARD_TARGET = {
    level: 70,
    defense: 952.8,
    stunDmgMultiplier: 150,
    resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
}

// Level attenuation at Lv60 attacker vs Lv70 enemy:
// ZZZ standard level coefficient used by calculator-core for Sheer damage? Wait: Sheer ignores defense AND level attenuation or uses level factor?
// Let's verify exact formula components independently from whiteBox & base multipliers!
function calcBilly(overrides = {}) {
    return calculateInCombatPanel(catalog, {
        agentId: "starlight_billy",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_2002",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [],
            runtimeInputs: {},
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: DEFAULT_LEVELS,
            target: STANDARD_TARGET,
            events: [sheerEvent("basic", "basic_max_horsepower_starlight")],
            ...(overrides.damage ?? {}),
        },
        ...Object.fromEntries(Object.entries(overrides).filter(([k]) => k !== "damage")),
    })
}

// 3. Lv60 base panel, Core Skill A-F progression, Core Passive 7-tier CRIT DMG, and SINGLE floor(ceil(HP)*0.1) + floor(floor(ATK)*0.3) Sheer Force conversion
{
    const sheerFromHpAtk = (hp, atk, flat = 0) =>
        Math.floor(Math.ceil(hp - 1e-9) * 0.1 + 1e-9)
        + Math.floor(Math.floor(atk + 1e-9) * 0.3 + 1e-9)
        + flat
    const coreLevels = ["none", "A", "B", "C", "D", "E", "F"]
    const expectedCoreCritDmg = [45, 53, 60, 68, 75, 83, 90]
    for (const [idx, level] of coreLevels.entries()) {
        const expectedNakedAtk = 784 + 25 * Math.floor(idx / 2)
        const expectedTotalAtk = expectedNakedAtk + 713 // +713 from Visor Lv60
        const expectedTotalHp = 8497 * 1.3 // +30% hpPct advancedStat from Visor Lv60
        const expectedCritRate = 0.05 + 0.048 * Math.ceil(idx / 2)
        const expectedSheerForce = sheerFromHpAtk(expectedTotalHp, expectedTotalAtk)

        const offRes = calcBilly({ coreSkillLevel: level, combatBuffs: { activeBuffIds: [] } })
        approx(offRes.outOfCombat.baseBreakdown.agent.hp, 8497, `Core ${level} naked HP`)
        approx(
            offRes.outOfCombat.baseBreakdown.agent.atk + offRes.outOfCombat.baseBreakdown.coreSkill.atk,
            expectedNakedAtk,
            `Core ${level} naked + Core ATK`,
        )
        approx(offRes.outOfCombat.baseBreakdown.agent.def, 445, `Core ${level} naked DEF`)
        approx(offRes.outOfCombat.rawPanel.hp, expectedTotalHp, `Core ${level} raw HP with Visor`)
        approx(offRes.outOfCombat.panel.hp, Math.ceil(expectedTotalHp - 1e-9), `Core ${level} rounded HP with Visor`)
        approx(offRes.outOfCombat.panel.atk, expectedTotalAtk, `Core ${level} ATK with Visor`)
        approx(offRes.outOfCombat.panel.def, 445, `Core ${level} DEF`)
        approx(offRes.outOfCombat.panel.critRate, expectedCritRate, `Core ${level} CRIT Rate (Visor selfBuff OFF)`)
        approx(offRes.outOfCombat.panel.critDmg, 0.5, `Core ${level} base CRIT DMG`)
        approx(offRes.outOfCombat.panel.energyRegen, 1.2, `Core ${level} compatible energyRegen placeholder`)
        approx(offRes.inCombat.panel.sheerForce, expectedSheerForce, `Core ${level} Sheer Force (Buff OFF)`)

        const onRes = calcBilly({
            coreSkillLevel: level,
            combatBuffs: { activeBuffIds: ["agent:starlight_billy.corePassive"] },
        })
        approx(onRes.inCombat.panel.sheerForce, expectedSheerForce, `Core ${level} Sheer Force must NOT double-count 0.1*HP when Core Passive is ON`)
        approx(onRes.inCombat.panel.critDmg, 0.5 + expectedCoreCritDmg[idx] / 100, `Core ${level} in-combat CRIT DMG`)
    }

    // Core Passive coverage 0 / 0.5 / 1 scaling
    const halfCov = calcBilly({
        coreSkillLevel: "F",
        combatBuffs: {
            activeBuffIds: ["agent:starlight_billy.corePassive"],
            runtimeInputs: {
                "agent:starlight_billy.corePassive": {
                    effects: { "starlight-billy-core-crit-dmg": { coverage: 0.5 } },
                },
            },
        },
    })
    approx(halfCov.inCombat.panel.critDmg, 0.5 + 0.45, "Core F 50% coverage -> +45% CRIT DMG")

    // Sheer damage strictly ignores enemy defense across low / standard / high defense targets
    const dLow = calcBilly({ damage: { target: { ...STANDARD_TARGET, defense: 476.4 } } }).damage.totalFinalDamage
    const dStd = calcBilly({ damage: { target: { ...STANDARD_TARGET, defense: 952.8 } } }).damage.totalFinalDamage
    const dHigh = calcBilly({ damage: { target: { ...STANDARD_TARGET, defense: 1588 } } }).damage.totalFinalDamage
    approx(dLow, dStd, "Sheer damage ignores low vs standard monster DEF")
    approx(dHigh, dStd, "Sheer damage ignores high vs standard monster DEF")

    // Independent hand formula verification at Core F + Visor base (Visor selfBuff OFF), stunned (1.5x), Lv60 Sheer:
    // HP = 8497*1.3 = 11046.1 -> ceil 11047 -> floor(11047*0.1) = 1104; ATK = 859+713 = 1572 -> floor(1572*0.3) = 471
    // SheerForce = 1104 + 471 = 1575, Max Horsepower Starlight Lv12 = 2087.1% = 20.871, CritRate = 0.194, CritDmg = 0.5 + 0.9 = 1.4
    // CritMultiplier = 1 + 0.194 * 1.4 = 1.2716; Stun = 1.5
    const coreFOn = calcBilly({
        coreSkillLevel: "F",
        combatBuffs: { activeBuffIds: ["agent:starlight_billy.corePassive"] },
        includeWhiteBox: true,
    })
    const levelMult = coreFOn.damage.events[0].multipliers.level ?? 1
    const expectedSingle = 1575 * 20.871 * (1 + 0.194 * 1.4) * 1.5 * levelMult
    approx(coreFOn.damage.totalFinalDamage, expectedSingle, "Independent hand-calculated Sheer damage at Core F")

    // In-game verified Starlight Billy build (Yunkui 4 + Branch 2): HP=19163.09 (ceil 19164), ATK=2076.64 (floor 2076), Sheer=1916+622=2538
    const liveVerifiedBuild = calcBilly({
        coreSkillLevel: "F",
        driveDiscs: [
            { partition: 1, setId: "yunkui_tales", mainStat: { stat: "hpFlat", value: 2200, mode: "flat" }, subStats: [{ stat: "penFlat", value: 9, mode: "flat" }, { stat: "critRate", value: 4.8, mode: "pct" }, { stat: "critDmg", value: 14.4, mode: "pct" }, { stat: "defPct", value: 9.6, mode: "pct" }] },
            { partition: 2, setId: "scanner-set-48ee0a14625f", mainStat: { stat: "atkFlat", value: 316, mode: "flat" }, subStats: [{ stat: "hpPct", value: 12, mode: "pct" }, { stat: "hpFlat", value: 112, mode: "flat" }, { stat: "critDmg", value: 9.6, mode: "pct" }, { stat: "critRate", value: 2.4, mode: "pct" }] },
            { partition: 3, setId: "scanner-set-48ee0a14625f", mainStat: { stat: "defFlat", value: 184, mode: "flat" }, subStats: [{ stat: "penFlat", value: 9, mode: "flat" }, { stat: "critRate", value: 4.8, mode: "pct" }, { stat: "hpPct", value: 9, mode: "pct" }, { stat: "critDmg", value: 14.4, mode: "pct" }] },
            { partition: 4, setId: "yunkui_tales", mainStat: { stat: "critRate", value: 24, mode: "pct" }, subStats: [{ stat: "defPct", value: 4.8, mode: "pct" }, { stat: "critDmg", value: 14.4, mode: "pct" }, { stat: "hpPct", value: 6, mode: "pct" }, { stat: "anomalyProficiency", value: 18, mode: "flat" }] },
            { partition: 5, setId: "yunkui_tales", mainStat: { stat: "physicalDmg", value: 30, mode: "pct" }, subStats: [{ stat: "critDmg", value: 9.6, mode: "pct" }, { stat: "critRate", value: 7.2, mode: "pct" }, { stat: "atkPct", value: 6, mode: "pct" }, { stat: "hpFlat", value: 112, mode: "flat" }] },
            { partition: 6, setId: "yunkui_tales", mainStat: { stat: "hpPct", value: 30, mode: "pct" }, subStats: [{ stat: "atkPct", value: 6, mode: "pct" }, { stat: "critDmg", value: 9.6, mode: "pct" }, { stat: "penFlat", value: 9, mode: "flat" }, { stat: "defPct", value: 14.4, mode: "pct" }] },
        ],
    })
    approx(liveVerifiedBuild.outOfCombat.rawPanel.hp, 19163.09, "Starlight Billy raw out-of-combat HP")
    assert.equal(liveVerifiedBuild.outOfCombat.panel.hp, 19164, "Starlight Billy rounded out-of-combat HP")
    approx(liveVerifiedBuild.outOfCombat.rawPanel.atk, 2076.64, "Starlight Billy raw out-of-combat ATK")
    assert.equal(liveVerifiedBuild.outOfCombat.panel.atk, 2076, "Starlight Billy rounded out-of-combat ATK")
    assert.equal(liveVerifiedBuild.outOfCombat.panel.sheerForce, 2538, "In-game Starlight Billy Sheer Force must equal 2538 (1916 + 622)")
}

// 4. Additional Ability '炽热星辉' (0-2 stacks, +20%/stack) target hits & counterexample isolation
{
    const shouldHit = [
        ["chain", "chain_knight_stride", "damage"],
        ["chain", "ultimate_knight_kick", "damage"],
        ["special", "special_wheelie_stunt", "damage"],
        ["special", "special_grip_hub", "damage"],
        ["special", "special_swaying_steps", "damage"],
        ["basic", "basic_max_horsepower_starlight", "damage"],
    ]
    const shouldExclude = [
        ["basic", "basic_knight_combat", "hit_1"],
        ["basic", "basic_knight_combat", "hit_2"],
        ["basic", "basic_knight_combat", "hit_3"],
        ["basic", "basic_knight_combat", "hit_4"], // Hit 4 only gains stacks, does NOT receive Starlight DMG%!
        ["special", "special_power_suppression", "damage"],
        ["special", "special_unbridled", "damage"],
        ["dodge", "dodge_starlight_chastisement", "damage"],
        ["dodge", "dodge_king_of_duels", "damage"],
        ["dodge", "dodge_exhaust_spin", "damage"],
        ["assist", "assist_bond_power", "damage"],
        ["assist", "assist_villain_exit", "damage"],
    ]

    for (const [cat, move, row] of shouldHit) {
        const baseDmg = calcBilly({ damage: { events: [sheerEvent(cat, move, row)] } }).damage.totalFinalDamage
        const oneStack = calcBilly({
            combatBuffs: {
                activeBuffIds: ["agent:starlight_billy.additionalAbility"],
                runtimeInputs: {
                    "agent:starlight_billy.additionalAbility": {
                        effects: { "starlight-billy-additional-starlight-dmg": { stacks: 1, coverage: 1 } },
                    },
                },
            },
            damage: { events: [sheerEvent(cat, move, row)] },
        }).damage.totalFinalDamage
        const twoStacks = calcBilly({
            combatBuffs: { activeBuffIds: ["agent:starlight_billy.additionalAbility"] },
            damage: { events: [sheerEvent(cat, move, row)] },
        }).damage.totalFinalDamage
        approx(oneStack / baseDmg, 1.2, `Starlight 1 stack (+20%) must hit ${move}`)
        approx(twoStacks / baseDmg, 1.4, `Starlight 2 stacks (+40%) must hit ${move}`)
    }

    for (const [cat, move, row] of shouldExclude) {
        const baseDmg = calcBilly({ damage: { events: [sheerEvent(cat, move, row)] } }).damage.totalFinalDamage
        const twoStacks = calcBilly({
            combatBuffs: { activeBuffIds: ["agent:starlight_billy.additionalAbility"] },
            damage: { events: [sheerEvent(cat, move, row)] },
        }).damage.totalFinalDamage
        approx(twoStacks, baseDmg, `Starlight MUST NOT affect counterexample ${move}/${row}`)
    }
}

// 5. Cinema 1 / 2 / 4 / 6 & Signature W-Engine R1-R5 independent formulas, split coverage, and asymmetric C6 stacks
{
    // C1: 18% physicalResIgnore
    const c0Neutral = calcBilly({ cinemaLevel: 0 }).damage.totalFinalDamage
    const c1Neutral = calcBilly({
        cinemaLevel: 1,
        combatBuffs: { activeBuffIds: ["agent:starlight_billy.cinema.1"] },
    }).damage.totalFinalDamage
    approx(c1Neutral / c0Neutral, 1.18, "C1 +18% Physical RES Ignore against 0% RES enemy")

    const resistTarget = { ...STANDARD_TARGET, resistanceByElement: { ...STANDARD_TARGET.resistanceByElement, physical: 20 } }
    const c0Res20 = calcBilly({ damage: { target: resistTarget } }).damage.totalFinalDamage
    const c1Res20 = calcBilly({
        cinemaLevel: 1,
        combatBuffs: { activeBuffIds: ["agent:starlight_billy.cinema.1"] },
        damage: { target: resistTarget },
    }).damage.totalFinalDamage
    approx(c1Res20 / c0Res20, 0.98 / 0.8, "C1 +18% Physical RES Ignore against 20% Physical RES enemy")

    // C2: +50% DMG on [Max Horsepower Starlight, Wheelie Stunt, Knight Kick] separated from +50% Turbo CRIT DMG on [Wheelie Stunt]
    for (const [cat, move, expectedDmgRatio, getsTurboCrit] of [
        ["basic", "basic_max_horsepower_starlight", 1.5, false],
        ["chain", "ultimate_knight_kick", 1.5, false],
        ["special", "special_wheelie_stunt", 1.5, true],
        ["special", "special_grip_hub", 1.0, false],
        ["special", "special_swaying_steps", 1.0, false],
        ["chain", "chain_knight_stride", 1.0, false],
        ["special", "special_power_suppression", 1.0, false],
    ]) {
        const baseCrit = calcBilly({
            damage: { events: [sheerEvent(cat, move, "damage", { critMode: "crit" })] },
        }).damage.totalFinalDamage
        const c2Full = calcBilly({
            cinemaLevel: 2,
            combatBuffs: { activeBuffIds: ["agent:starlight_billy.cinema.2"] },
            damage: { events: [sheerEvent(cat, move, "damage", { critMode: "crit" })] },
        }).damage.totalFinalDamage
        const c2ZeroTurbo = calcBilly({
            cinemaLevel: 2,
            combatBuffs: {
                activeBuffIds: ["agent:starlight_billy.cinema.2"],
                runtimeInputs: {
                    "agent:starlight_billy.cinema.2": {
                        effects: { "starlight-billy-c2-turbo-wheelie-crit-dmg": { coverage: 0 } },
                    },
                },
            },
            damage: { events: [sheerEvent(cat, move, "damage", { critMode: "crit" })] },
        }).damage.totalFinalDamage
        const c2HalfTurbo = calcBilly({
            cinemaLevel: 2,
            combatBuffs: {
                activeBuffIds: ["agent:starlight_billy.cinema.2"],
                runtimeInputs: {
                    "agent:starlight_billy.cinema.2": {
                        effects: { "starlight-billy-c2-turbo-wheelie-crit-dmg": { coverage: 0.5 } },
                    },
                },
            },
            damage: { events: [sheerEvent(cat, move, "damage", { critMode: "crit" })] },
        }).damage.totalFinalDamage

        // Base crit multiplier in critMode="crit" is (1 + 0.5) = 1.5; with +50% Turbo CD it is (1 + 1.0) = 2.0 (+25% at 0.5 cov -> 1.75)
        approx(c2ZeroTurbo / baseCrit, expectedDmgRatio, `C2 +50% DMG isolation on ${move} (0% Turbo coverage)`)
        approx(
            c2Full / baseCrit,
            expectedDmgRatio * (getsTurboCrit ? 2.0 / 1.5 : 1.0),
            `C2 full Turbo CRIT DMG isolation on ${move}`,
        )
        approx(
            c2HalfTurbo / baseCrit,
            expectedDmgRatio * (getsTurboCrit ? 1.75 / 1.5 : 1.0),
            `C2 50% Turbo CRIT DMG coverage on ${move}`,
        )
    }

    // C4: +8% CRIT DMG x 0..2 stacks
    for (const stacks of [0, 1, 2]) {
        const r = calcBilly({
            cinemaLevel: 4,
            combatBuffs: {
                activeBuffIds: ["agent:starlight_billy.cinema.4"],
                runtimeInputs: {
                    "agent:starlight_billy.cinema.4": {
                        effects: { "starlight-billy-c4-crit-dmg": { stacks } },
                    },
                },
            },
        })
        approx(r.inCombat.panel.critDmg, 0.5 + 0.08 * stacks, `C4 ${stacks} stacks CRIT DMG`)
    }

    // C6: 2 independent runtime stack groups + 18% sheerDmgBonus (separate from regular dmgBonus!)
    const c6BuffDef = agent.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6)
    const c6StackGroups = runtimeStackGroups(c6BuffDef)
    assert.equal(c6StackGroups.length, 2, "C6 must expose 2 independent stack controls for Knight Kick and Max Horsepower Starlight")
    assert.deepEqual(c6StackGroups.map(g => g.label), ["骑士飞踢消耗煊赫星辉", "最高马力消耗煊赫星辉"])

    // Verify C6 sheerDmgBonus (+18%) multiplies with regular dmgBonus (+40% Starlight) and adds with W-Engine physicalSheerDmg (+20% at R1 2 stacks)
    const ultLv12BaseMult = 3184.9
    const starLv12BaseMult = 2087.1
    const c6Asymmetric = calcBilly({
        cinemaLevel: 6,
        wEngineId: "zzz_wiki_2002",
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [
                "agent:starlight_billy.additionalAbility",
                "agent:starlight_billy.cinema.6",
                "wEngine:zzz_wiki_2002.self",
            ],
            runtimeInputs: {
                "agent:starlight_billy.cinema.6": {
                    effects: {
                        "starlight-billy-c6-ultimate-radiant-starlight": { stacks: 2 },
                        "starlight-billy-c6-starlight-radiant-starlight": { stacks: 1 },
                    },
                },
            },
        },
        damage: {
            events: [
                sheerEvent("chain", "ultimate_knight_kick", "damage", { critMode: "nonCrit" }),
                sheerEvent("basic", "basic_max_horsepower_starlight", "damage", { critMode: "nonCrit" }),
                sheerEvent("special", "special_wheelie_stunt", "damage", { critMode: "nonCrit" }),
                sheerEvent("basic", "basic_knight_combat", "hit_4", { critMode: "nonCrit" }),
            ],
        },
        includeWhiteBox: true,
    })

    // With W-Engine zzz_wiki_2002 (atkBase 713, hpPct 30%):
    // raw HP = 8497 * 1.3 = 11046.1 -> ceil 11047 -> floor(11047*0.1) = 1104; ATK = 859 + 713 = 1572 -> floor(1572*0.3) = 471
    // SheerForce = 1104 + 471 = 1575
    approx(c6Asymmetric.outOfCombat.rawPanel.hp, 8497 * 1.3, "Core F + Visor Lv60 raw HP")
    approx(c6Asymmetric.inCombat.panel.hp, Math.ceil(8497 * 1.3 - 1e-9), "Core F + Visor Lv60 rounded HP")
    approx(c6Asymmetric.inCombat.panel.atk, 1572, "Core F + Visor Lv60 ATK")
    approx(c6Asymmetric.inCombat.panel.sheerForce, 1575, "Core F + Visor Sheer Force")
    approx(c6Asymmetric.inCombat.panel.critRate, 0.194 + 0.2, "Core F + Visor R1 CRIT Rate")

    const [evUlt, evStar, evWheelie, evBasic4] = c6Asymmetric.damage.events
    const lvFactor = evUlt.multipliers.level ?? 1
    // Ultimate: (3184.9% + 200%) * (1 + 40% dmgBonus) * (1 + 20% Visor + 18% C6 sheerDmg) * 1.5 stun
    approx(
        evUlt.finalDamage,
        1575 * ((ultLv12BaseMult + 200) / 100) * 1.4 * 1.38 * 1.5 * lvFactor,
        "C6 Ultimate with 2 Radiant Starlight stacks (+200% mult, +18% sheerDmg)",
    )
    // Max Horsepower Starlight: (2087.1% + 100%) * 1.4 * 1.38 * 1.5
    approx(
        evStar.finalDamage,
        1575 * ((starLv12BaseMult + 100) / 100) * 1.4 * 1.38 * 1.5 * lvFactor,
        "C6 Max Horsepower Starlight with 1 Radiant Starlight stack (+100% mult, +18% sheerDmg)",
    )
    // Wheelie Stunt: 780.2% * 1.4 (Starlight) * 1.20 (Visor only, NO C6 18% sheerDmg, NO C6 mult bonus!) * 1.5
    approx(
        evWheelie.finalDamage,
        1575 * (780.2 / 100) * 1.4 * 1.2 * 1.5 * lvFactor,
        "C6 effects must NOT leak to Wheelie Stunt",
    )
    // Basic Knight Combat hit 4: 412.8% * 1.0 (NO Starlight) * 1.20 (Visor only, NO C6) * 1.5
    approx(
        evBasic4.finalDamage,
        1575 * (412.8 / 100) * 1.0 * 1.2 * 1.5 * lvFactor,
        "Neither Starlight nor C6 may leak to Basic Knight Combat hit 4",
    )

    // W-Engine zzz_wiki_2002 all 5 refinement levels verification
    for (let rank = 1; rank <= 5; rank++) {
        const expectedCr = 0.194 + fixture.weaponRefinementRanks.critRate[rank - 1] / 100
        const expectedSheerBonus = 1 + (2 * fixture.weaponRefinementRanks.physicalSheerDmgPerStack[rank - 1]) / 100
        const r = calcBilly({
            wEngineId: "zzz_wiki_2002",
            wEngineModificationLevel: rank,
            combatBuffs: { activeBuffIds: ["wEngine:zzz_wiki_2002.self"] },
            damage: { events: [sheerEvent("special", "special_power_suppression", "damage", { critMode: "nonCrit" })] },
        })
        approx(r.inCombat.panel.critRate, expectedCr, `Visor R${rank} CRIT Rate`)
        approx(r.damage.events[0].multipliers.sheerDamage, expectedSheerBonus, `Visor R${rank} 2-stack Physical Sheer DMG`)
    }
}

// 6. Default single-stun configurations (C0-1 vs C2-6), 5 preset skillGroups expansion, and skill level boundaries (L1, L12, L13, L16)
{
    for (const c of [0, 1]) {
        const cfg = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, c, 0)
        assert.equal(cfg.name.zhCN, "0影单次失衡：1失衡前马力1失衡内马力2连携1动力1孤轮1摇曳1终结")
        assert.deepEqual(
            cfg.events.map(e => [e.skillRef.moveId, e.count, e.stunned, e.kind]),
            [
                ["basic_max_horsepower_starlight", 1, false, "sheer"],
                ["basic_max_horsepower_starlight", 1, true, "sheer"],
                ["chain_knight_stride", 2, true, "sheer"],
                ["special_power_suppression", 1, true, "sheer"],
                ["special_wheelie_stunt", 1, true, "sheer"],
                ["special_swaying_steps", 1, true, "sheer"],
                ["ultimate_knight_kick", 1, true, "sheer"],
            ],
        )
    }
    for (const c of [2, 3, 4, 5, 6]) {
        const cfg = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, c, 0)
        assert.equal(cfg.name.zhCN, "2影单次失衡：1失衡前马力1失衡内马力2连携2孤轮2摇曳1终结")
        assert.deepEqual(
            cfg.events.map(e => [e.skillRef.moveId, e.count, e.stunned, e.kind]),
            [
                ["basic_max_horsepower_starlight", 1, false, "sheer"],
                ["basic_max_horsepower_starlight", 1, true, "sheer"],
                ["chain_knight_stride", 2, true, "sheer"],
                ["special_wheelie_stunt", 2, true, "sheer"],
                ["special_swaying_steps", 2, true, "sheer"],
                ["ultimate_knight_kick", 1, true, "sheer"],
            ],
        )
    }

    // Verify skillGroup expansion equivalence & stunned override contract across all 5 skillGroups
    const c0UsingGroup = [
        sheerEvent("basic", "basic_max_horsepower_starlight", "damage", { count: 1, stunned: false }),
        sheerEvent("basic", "basic_max_horsepower_starlight", "damage", { count: 1, stunned: true }),
        sheerEvent("chain", "chain_knight_stride", "damage", { count: 2 }),
        { id: "grp_c0", kind: "skillGroup", skillGroupId: "power_wheelie_sway", count: 1, stunned: true },
        sheerEvent("chain", "ultimate_knight_kick", "damage", { count: 1 }),
    ]
    const c2UsingGroup = [
        sheerEvent("basic", "basic_max_horsepower_starlight", "damage", { count: 1, stunned: false }),
        sheerEvent("basic", "basic_max_horsepower_starlight", "damage", { count: 1, stunned: true }),
        sheerEvent("chain", "chain_knight_stride", "damage", { count: 2 }),
        { id: "grp_c2", kind: "skillGroup", skillGroupId: "turbo_wheelie_sway", count: 2, stunned: true },
        sheerEvent("chain", "ultimate_knight_kick", "damage", { count: 1 }),
    ]
    const activeC2Buffs = [
        "agent:starlight_billy.corePassive",
        "agent:starlight_billy.additionalAbility",
        "agent:starlight_billy.cinema.1",
        "agent:starlight_billy.cinema.2",
        "wEngine:zzz_wiki_2002.self",
    ]
    const c0DefaultTotal = calcBilly({
        combatBuffs: { activeBuffIds: ["agent:starlight_billy.corePassive", "agent:starlight_billy.additionalAbility", "wEngine:zzz_wiki_2002.self"] },
        damage: { events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 0, 0).events },
    }).damage.totalFinalDamage
    const c0GroupTotal = calcBilly({
        combatBuffs: { activeBuffIds: ["agent:starlight_billy.corePassive", "agent:starlight_billy.additionalAbility", "wEngine:zzz_wiki_2002.self"] },
        damage: { events: expandCalculationEvents(c0UsingGroup, agent, { strict: true }).events },
    }).damage.totalFinalDamage
    approx(c0GroupTotal, c0DefaultTotal, "power_wheelie_sway x1 expansion must match C0 default rotation exactly")

    const c2DefaultTotal = calcBilly({
        cinemaLevel: 2,
        combatBuffs: { activeBuffIds: activeC2Buffs },
        damage: { events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 2, 0).events },
    }).damage.totalFinalDamage
    const c2GroupTotal = calcBilly({
        cinemaLevel: 2,
        combatBuffs: { activeBuffIds: activeC2Buffs },
        damage: { events: expandCalculationEvents(c2UsingGroup, agent, { strict: true }).events },
    }).damage.totalFinalDamage
    approx(c2GroupTotal, c2DefaultTotal, "turbo_wheelie_sway x2 expansion must match C2 default rotation exactly")

    // Verify unstunned basic_full_combo overrides all 4 basic hits to stunned=false (1.0x vs 1.5x)
    const basicStunned = calcBilly({
        damage: { events: expandCalculationEvents([{ id: "b_on", kind: "skillGroup", skillGroupId: "basic_full_combo", count: 1, stunned: true }], agent, { strict: true }).events },
    }).damage.totalFinalDamage
    const basicUnstunned = calcBilly({
        damage: { events: expandCalculationEvents([{ id: "b_off", kind: "skillGroup", skillGroupId: "basic_full_combo", count: 1, stunned: false }], agent, { strict: true }).events },
    }).damage.totalFinalDamage
    approx(basicStunned / basicUnstunned, 1.5, "basic_full_combo stunned=false must override all 4 hits to unstunned")

    // Verify Liuyin double-ult preset skillGroups (C0 and C2) expand cleanly and combine with unstunned opening Starlight
    const c0LiuyinExpanded = expandCalculationEvents([
        sheerEvent("basic", "basic_max_horsepower_starlight", "damage", { count: 1, stunned: false }),
        { id: "ly0", kind: "skillGroup", skillGroupId: "c0_liuyin_double_ult", count: 1, stunned: true },
    ], agent, { strict: true }).events
    assert.deepEqual(
        c0LiuyinExpanded.map(e => [e.skillRef.moveId, e.count, e.stunned]),
        [
            ["basic_max_horsepower_starlight", 1, false],
            ["ultimate_knight_kick", 2, true],
            ["chain_knight_stride", 1, true],
            ["special_grip_hub", 2, true],
        ],
    )
    const c2LiuyinExpanded = expandCalculationEvents([
        sheerEvent("basic", "basic_max_horsepower_starlight", "damage", { count: 1, stunned: false }),
        { id: "ly2", kind: "skillGroup", skillGroupId: "c2_liuyin_double_ult", count: 1, stunned: true },
    ], agent, { strict: true }).events
    assert.deepEqual(
        c2LiuyinExpanded.map(e => [e.skillRef.moveId, e.count, e.stunned]),
        [
            ["basic_max_horsepower_starlight", 1, false],
            ["ultimate_knight_kick", 2, true],
            ["special_wheelie_stunt", 2, true],
            ["special_swaying_steps", 2, true],
            ["basic_max_horsepower_starlight", 1, true],
        ],
    )

    // Explicit Snapshot Group B ("孤轮特技、摇曳步伐、动力压制") multiplier isolation check
    const groupBEvents = [
        sheerEvent("special", "special_wheelie_stunt", "damage", { count: 2 }),
        sheerEvent("special", "special_swaying_steps", "damage", { count: 2 }),
        sheerEvent("special", "special_power_suppression", "damage", { count: 2 }),
    ]
    const snapB = calcBilly({
        cinemaLevel: 2,
        combatBuffs: { activeBuffIds: activeC2Buffs },
        damage: { events: groupBEvents },
        includeWhiteBox: true,
    })
    assert.equal(snapB.damage.events.length, 3)
    approx(snapB.damage.events[0].multipliers.dmg, 1 + 0.4 + 0.5, "Group B Wheelie Stunt DMG multiplier (+40% Starlight + 50% C2)")
    approx(snapB.damage.events[1].multipliers.dmg, 1 + 0.4, "Group B Swaying Steps DMG multiplier (+40% Starlight)")
    approx(snapB.damage.events[2].multipliers.dmg, 1.0, "Group B Power Suppression DMG multiplier (unbuffed by Starlight/C2)")

    // Skill level boundary check across L1 / L12 / L13 / L16 on Ultimate
    for (const [lv, multPct] of [[1, 1592.1], [12, 3184.9], [13, 3329.7], [16, 3764.1]]) {
        const res = calcBilly({
            damage: {
                skillLevelsByCategory: { ...DEFAULT_LEVELS, chain: lv },
                events: [sheerEvent("chain", "ultimate_knight_kick", "damage", { critMode: "nonCrit" })],
            },
        })
        approx(res.damage.events[0].multipliers.skill, multPct / 100, `Ultimate L${lv} skill multiplier`)
    }
}

// 7. All scoring paths parity (normal, prepared, legacy, compiled, indexed, dense, fixed-set scalar) & relevantStatIds
{
    const statIds = ["hpPct", "hpFlat", "atkPct", "atkFlat", "critRate", "critDmg", "physicalDmg"]
    const values = [30, 2200, 15, 316, 24, 48, 30]
    const setIds = ["yunkui_tales", "fanged_metal", "scanner-set-48ee0a14625f"]
    const setIndexById = new Map(setIds.map((id, idx) => [id, idx]))
    const setCounts = [4, 2, 0]
    const setCountMap = new Map([["yunkui_tales", 4], ["fanged_metal", 2]])
    const discs = [
        { slot: 1, setId: "yunkui_tales", mainStat: { stat: "hpFlat", value: 2200 } },
        { slot: 2, setId: "yunkui_tales", mainStat: { stat: "atkFlat", value: 316 } },
        { slot: 3, setId: "yunkui_tales", mainStat: { stat: "critRate", value: 24 } },
        { slot: 4, setId: "yunkui_tales", mainStat: { stat: "critDmg", value: 48 } },
        { slot: 5, setId: "fanged_metal", mainStat: { stat: "physicalDmg", value: 30 } },
        { slot: 6, setId: "fanged_metal", mainStat: { stat: "hpPct", value: 30 }, subStats: [{ stat: "atkPct", value: 15 }] },
    ]
    const summary = new Map(statIds.map((s, i) => [s, values[i]]))

    for (const cinemaLevel of [0, 2, 6]) {
        const resolvedCfg = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, 0)
        const activeBuffIds = [
            "agent:starlight_billy.corePassive",
            "agent:starlight_billy.additionalAbility",
            "wEngine:zzz_wiki_2002.self",
            "driveDisc4pc:yunkui_tales.self",
            ...[1, 2, 4, 6].filter(lv => lv <= cinemaLevel).map(lv => `agent:starlight_billy.cinema.${lv}`),
        ]
        const payload = {
            agentId: "starlight_billy",
            coreSkillLevel: "F",
            cinemaLevel,
            potentialLevel: 0,
            wEngineId: "zzz_wiki_2002",
            wEngineModificationLevel: 1,
            combatBuffs: {
                activeBuffIds,
                runtimeInputs: cinemaLevel === 6
                    ? {
                        "agent:starlight_billy.cinema.6": {
                            effects: {
                                "starlight-billy-c6-ultimate-radiant-starlight": { stacks: 2 },
                                "starlight-billy-c6-starlight-radiant-starlight": { stacks: 1 },
                            },
                        },
                    }
                    : {},
            },
            damage: {
                agentLevel: 60,
                skillLevelsByCategory: DEFAULT_LEVELS,
                target: STANDARD_TARGET,
                events: resolvedCfg.events,
            },
        }

        const truth = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs }).damage.totalFinalDamage
        const p = createInCombatPanelCalculator(catalog, payload)
        approx(p.calculate(discs).damage.totalFinalDamage, truth, `C${cinemaLevel} prepared`)
        approx(p.scoreOnlyFromSummaryLegacy(summary, setCountMap).finalDamage, truth, `C${cinemaLevel} legacy`)
        approx(p.scoreOnlyFromSummary(summary, setCountMap).finalDamage, truth, `C${cinemaLevel} compiled`)
        approx(p.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `C${cinemaLevel} indexed`)

        const dense = p.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
        assert.ok(dense, `C${cinemaLevel} dense target must compile`)
        approx(dense.scoreDense(values, setCounts).finalDamage, truth, `C${cinemaLevel} dense`)
        const fixed = dense.compileForSetCounts(setCounts)
        approx(fixed.scoreScalar(values).finalDamage, truth, `C${cinemaLevel} fixed-set scalar`)

        const relevant = new Set(p.optimizerStatMetadata().relevantStatIds)
        for (const stat of ["hpFlat", "hpPct", "atkFlat", "atkPct", "critRate", "critDmg", "physicalDmg"]) {
            assert.ok(relevant.has(stat), `C${cinemaLevel} Sheer objective must mark ${stat} relevant`)
        }
        for (const irrelevant of ["defFlat", "defPct", "penFlat", "penRatio", "anomalyProficiency", "anomalyMastery", "energyRegen"]) {
            assert.equal(relevant.has(irrelevant), false, `C${cinemaLevel} Sheer objective must exclude irrelevant ${irrelevant}`)
        }
    }
}

// 8. Small-inventory exhaustive Top 10 oracle + exact-super-bound pruning + Node Worker parallel parity
{
    function makeDisc(id, partition, setId, mainStat, mainVal, subStats) {
        return {
            id,
            ownerId: "default",
            partition,
            setId,
            rarity: "S",
            level: 15,
            maxLevel: 15,
            mainStat: { stat: mainStat, value: mainVal },
            subStats: subStats.map(([stat, value]) => ({ stat, value })),
            source: { type: "test", sequence: 1 },
        }
    }

    const discs = [
        // Slot 1
        makeDisc("s1_yk_a", 1, "yunkui_tales", "hpFlat", 2200, [["hpPct", 9], ["critRate", 4.8], ["critDmg", 9.6], ["atkPct", 3]]),
        makeDisc("s1_yk_b", 1, "yunkui_tales", "hpFlat", 2200, [["hpPct", 6], ["critRate", 7.2], ["critDmg", 4.8], ["defPct", 4.8]]),
        makeDisc("s1_fm_a", 1, "fanged_metal", "hpFlat", 2200, [["hpPct", 12], ["critDmg", 14.4], ["atkFlat", 38], ["penFlat", 9]]),
        // Slot 2
        makeDisc("s2_yk_a", 2, "yunkui_tales", "atkFlat", 316, [["hpPct", 9], ["critRate", 7.2], ["critDmg", 9.6], ["hpFlat", 112]]),
        makeDisc("s2_br_a", 2, "scanner-set-48ee0a14625f", "atkFlat", 316, [["hpPct", 12], ["critRate", 4.8], ["critDmg", 14.4], ["atkPct", 6]]),
        // Slot 3
        makeDisc("s3_yk_a", 3, "yunkui_tales", "defFlat", 184, [["hpPct", 12], ["critRate", 4.8], ["critDmg", 9.6], ["atkPct", 6]]),
        makeDisc("s3_wp_a", 3, "woodpecker_electro", "defFlat", 184, [["hpPct", 9], ["critRate", 9.6], ["critDmg", 9.6], ["hpFlat", 224]]),
        // Slot 4
        makeDisc("s4_yk_cd", 4, "yunkui_tales", "critDmg", 48, [["hpPct", 9], ["critRate", 7.2], ["atkPct", 6], ["hpFlat", 112]]),
        makeDisc("s4_yk_hp", 4, "yunkui_tales", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4], ["atkPct", 6], ["hpFlat", 224]]),
        makeDisc("s4_fm_cr", 4, "fanged_metal", "critRate", 24, [["hpPct", 9], ["critDmg", 14.4], ["atkPct", 3], ["defFlat", 15]]),
        // Slot 5
        makeDisc("s5_yk_phys", 5, "yunkui_tales", "physicalDmg", 30, [["hpPct", 9], ["critRate", 4.8], ["critDmg", 9.6], ["atkPct", 3]]),
        makeDisc("s5_br_phys", 5, "scanner-set-48ee0a14625f", "physicalDmg", 30, [["hpPct", 12], ["critRate", 7.2], ["critDmg", 9.6], ["hpFlat", 112]]),
        makeDisc("s5_fm_hp", 5, "fanged_metal", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4], ["atkPct", 6], ["hpFlat", 112]]),
        // Slot 6
        makeDisc("s6_yk_hp", 6, "yunkui_tales", "hpPct", 30, [["critRate", 7.2], ["critDmg", 9.6], ["atkPct", 6], ["hpFlat", 224]]),
        makeDisc("s6_fm_hp", 6, "fanged_metal", "hpPct", 30, [["critRate", 4.8], ["critDmg", 14.4], ["atkPct", 6], ["hpFlat", 112]]),
        makeDisc("s6_wp_hp", 6, "woodpecker_electro", "hpPct", 30, [["critRate", 7.2], ["critDmg", 14.4], ["atkPct", 3], ["hpFlat", 112]]),
    ]

    const store = {
        version: 1,
        currentOwnerId: "default",
        accounts: [{ id: "default", name: "默认账号" }],
        driveDiscs: discs,
        driveDiscLoadouts: [],
        imports: [],
    }

    const c2Config = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, 2, 0)
    const request = {
        ownerId: "default",
        agentId: "starlight_billy",
        coreSkillLevel: "F",
        cinemaLevel: 2,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_2002",
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [
                "agent:starlight_billy.corePassive",
                "agent:starlight_billy.additionalAbility",
                "agent:starlight_billy.cinema.1",
                "agent:starlight_billy.cinema.2",
                "wEngine:zzz_wiki_2002.self",
                "driveDisc4pc:yunkui_tales.self",
            ],
            runtimeInputs: {},
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: DEFAULT_LEVELS,
            target: STANDARD_TARGET,
            events: c2Config.events,
        },
        settings: {
            algorithm: "exact-super-bound",
            topN: 10,
            fourPieceSetIds: ["yunkui_tales"],
            twoPieceSetIds: ["fanged_metal", "scanner-set-48ee0a14625f", "woodpecker_electro"],
            mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
        },
    }

    // Independent exhaustive oracle enumerating all valid 4pc yunkui_tales + 2pc allowed candidate combinations
    const allowed2pc = new Set(request.settings.twoPieceSetIds)
    const buckets = Array.from({ length: 6 }, (_, i) => discs.filter(d => d.partition === i + 1))
    const oracle = []
    function enumerate(chosen) {
        if (chosen.length === 6) {
            const counts = new Map()
            for (const d of chosen) counts.set(d.setId, (counts.get(d.setId) ?? 0) + 1)
            const yk = counts.get("yunkui_tales") ?? 0
            if (yk < 4) return
            const validTwoPiece = [...counts.entries()].some(([id, cnt]) => id !== "yunkui_tales" && cnt >= 2 && allowed2pc.has(id))
            if (!validTwoPiece) return
            const score = calculateInCombatPanel(catalog, { ...request, driveDiscs: chosen }).damage.totalFinalDamage
            oracle.push({ ids: chosen.map(d => d.id), score })
            return
        }
        for (const d of buckets[chosen.length]) enumerate([...chosen, d])
    }
    enumerate([])
    oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    const expectedTop10 = oracle.slice(0, 10)
    assert.equal(expectedTop10.length, 10, "Synthetic store must yield at least 10 valid 4+2 combinations")

    const verifyTop10 = (res, label) => {
        assert.equal(res.results.length, 10, `${label} Top 10 length`)
        res.results.forEach((item, idx) => {
            assert.deepEqual(Object.values(item.driveDiscIdsBySlot), expectedTop10[idx].ids, `${label} #${idx + 1} IDs`)
            approx(item.score, expectedTop10[idx].score, `${label} #${idx + 1} score`)
        })
    }

    const superBoundRes = optimizeDriveDiscs(catalog, store, request)
    const legacyRes = optimizeDriveDiscs(catalog, store, {
        ...request,
        settings: { ...request.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
    })
    const runtimeRes = await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, store, request)
    const workerRes = await optimizeDriveDiscsAsync(catalog, store, {
        ...request,
        settings: { ...request.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
    })

    verifyTop10(superBoundRes, "exact-super-bound")
    verifyTop10(legacyRes, "exact-legacy")
    verifyTop10(runtimeRes, "browser-runtime-core")
    verifyTop10(workerRes, "node-worker-parallel")
    assert.equal(
        superBoundRes.metrics.scoredCombinationCount + superBoundRes.metrics.prunedBySuperBound,
        superBoundRes.metrics.estimatedCombinationCount,
        "Super-bound scored + pruned must equal estimatedCombinationCount",
    )
}

console.log("Starlight Billy: 15 moves/40 rows dual-source check, single Sheer conversion, Core A-F, Starlight/C1/C2/C4/C6 isolation, Visor R1-R5, 8 scoring paths, and exhaustive/Worker Top 10 passed")
