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
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import {
    GENERATED_HIT_TOTAL_ROW_ID,
    damageSkillRowsWithGeneratedTotals,
} from "../core/skillMultiplierCandidates.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("pan_yinhu")
const skills = catalog.agentSkillsMap.get("pan_yinhu")
const signature = catalog.wEnginesMap.get("zzz_wiki_1345")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/pan-yinhu-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
const defaultActiveBuffIds = [
    "agent:pan_yinhu.additionalAbility",
    "wEngine:zzz_wiki_1345.self",
]
const panYinhuTeammateBuffIds = [
    "pan_yinhu.core_open_meridians_sheer_force",
    "pan_yinhu.additional_stupefaction_dmg",
    "pan_yinhu.cinema_1_stupefaction_dmg",
    "pan_yinhu.cinema_6_open_meridians_amplify",
]

function buildInput(overrides = {}) {
    const base = {
        agentId: "pan_yinhu",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1345",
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
        skillRef: { agentSkillId: "pan_yinhu", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, visibility, recommendations, signature link, teammate coexistence & maintenance roundtrip
assert.ok(agent, "pan_yinhu must exist in agents catalog")
assert.ok(skills, "pan_yinhu must exist in agent skills catalog")
assert.ok(signature, "Zhenyuan Qishu (zzz_wiki_1345) must exist in w-engines catalog")
assert.ok(agent.hidden !== true, "pan_yinhu must be visible in workbench and optimizer")
assert.deepEqual(agent.attackTypes, ["strike"], "pan_yinhu attackTypes must use canonical strike value")
assert.equal(agent.images.portrait, "/assets/agents/pan_yinhu-863ff636.webp", "pan_yinhu portrait path must match generated webp asset")
assert.equal(agent.images.icon, undefined, "agents.json must not set legacy images.icon")
assert.equal(agent.defaultTeammates, undefined, "pan_yinhu must not preset default teammates")
assert.equal(agent.skillGroups, undefined, "pan_yinhu default combo objective omits skillGroups")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "pan_yinhu should not preset extra 2pc drive disc restrictions")
assert.deepEqual(
    agent.preferredDriveDiscs.defaultSetIds,
    ["zzz_wiki_1907", "swing_jazz", "proto_punk"],
    "pan_yinhu recommended 4pc sets follow defense/support priority",
)
assert.equal(agent.cinemaDescriptions.length, 6, "pan_yinhu must provide all 6 cinema descriptions")
assert.equal(
    agent.combatBuffs.cinemaBuffs.some(buff => buff.defaultChecked === true),
    false,
    "cinemaBuffs must never set defaultChecked: true",
)
assert.equal(signature.relatedAgentId, "pan_yinhu", "Zhenyuan Qishu (zzz_wiki_1345) must link relatedAgentId to pan_yinhu")
assert.deepEqual(
    signature.effect.selfBuff.effects[0].target.skillTargets,
    [
        { kind: "skillTag", skillTag: "exSpecial" },
        { kind: "skillType", skillType: "ultimate" },
    ],
    "Zhenyuan Qishu (zzz_wiki_1345) must target only exSpecial and ultimate",
)

const panYinhuTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "pan_yinhu")
assert.ok(panYinhuTeammateGroup, "pan_yinhu teammate entry must coexist with playable agent entry")
assert.equal(panYinhuTeammateGroup.images.icon, agent.images.portrait, "Pan Yinhu teammate icon must reuse the agent portrait")
assert.deepEqual(
    panYinhuTeammateGroup.buffs.map(buff => buff.id),
    panYinhuTeammateBuffIds,
    "Existing Pan Yinhu teammate buff IDs must remain intact",
)
for (const buff of panYinhuTeammateGroup.buffs) {
    for (const effect of buff.effects) {
        assert.deepEqual(
            effect.requirement?.excludedAgentIds,
            ["pan_yinhu"],
            `${buff.id}/${effect.id} must exclude pan_yinhu as main agent`,
        )
    }
}

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}

// 1b. Default combo config (贴山震脉靠1 + 断脉破穴手三段各1, 非失衡, 0–6影共用) & maintenance roundtrip
{
    const expectedRows = [
        { id: "pan_yinhu_ex_mountain_palm", moveId: "ex_special_mountain_palm", rowId: "damage" },
        { id: "pan_yinhu_meridian_break_hit_1", moveId: "special_meridian_break", rowId: "hit_1" },
        { id: "pan_yinhu_meridian_break_hit_2", moveId: "special_meridian_break", rowId: "hit_2" },
        { id: "pan_yinhu_meridian_break_hit_3", moveId: "special_meridian_break", rowId: "hit_3" },
    ]
    for (let cinema = 0; cinema <= 6; cinema++) {
        const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
        assert.equal(resolved.mode, "custom", `C${cinema} default mode must be custom`)
        assert.equal(resolved.name.zhCN, "0影贴山震脉靠＋三段点穴", `C${cinema} default name`)
        assert.equal(resolved.selectedEventId, "pan_yinhu_ex_mountain_palm", `C${cinema} selectedEventId`)
        assert.ok(resolved.events.some(ev => ev.id === resolved.selectedEventId), `C${cinema} selectedEventId must reference an existing event`)
        assert.equal(resolved.events.length, 4, `C${cinema} default must have 4 events`)
        resolved.events.forEach((ev, idx) => {
            assert.equal(ev.id, expectedRows[idx].id)
            assert.equal(ev.kind, "direct")
            assert.equal(ev.count, 1)
            assert.equal(ev.stunned, false)
            assert.equal(ev.critMode, "expected")
            assert.deepEqual(ev.skillRef, { agentSkillId: "pan_yinhu", categoryId: "special", moveId: expectedRows[idx].moveId, rowId: expectedRows[idx].rowId })
        })
    }
    const cleanedAgent = cleanMaintenanceItem("agents", structuredClone(agent), catalog)
    assert.deepEqual(cleanedAgent.defaultCalculationConfig, agent.defaultCalculationConfig, "maintenance roundtrip preserves defaultCalculationConfig")
    assert.equal(cleanedAgent.verification.defaultObjective, agent.verification.defaultObjective, "maintenance roundtrip preserves verification.defaultObjective")
    assert.ok(agent.verification.defaultObjective.trim().length > 0)
}

// 2. Verify all 11 moves / 34 rows / 16 levels match pinned source fixture verbatim + 9 calibrated HoYoWiki typos
assert.equal(fixture.corePassiveScaling.length, 7, "fixture corePassiveScaling must cover levels 1..7")
assert.equal(fixture.hoYoWikiKnownTypos.length, 9, "fixture must record all 9 HoYoWiki substantial diffs/typos")
assert.equal(fixture.hoYoWikiDisplayTruncations.length, 0, "fixture records 0 display truncations")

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
assert.equal(checkedMoves, 11, "Pan Yinhu skill catalog must contain 11 moves")
assert.equal(checkedRows, 34, "Pan Yinhu skill catalog must contain 34 rows")

const moveRow = (categoryId, moveId, rowId) => skills.categories
    .find(c => c.id === categoryId).moves
    .find(m => m.id === moveId).rows
    .find(r => r.id === rowId)

assert.equal(moveRow("basic", "basic_supreme_flurry", "hit_2").values[11], 100.4, "Basic hit_2 L12 uses Nanoka 100.4% over wiki 100.3%")
assert.equal(moveRow("dodge", "dodge_scorching_wok", "damage").values[4], 113.8, "Dash L5 uses Nanoka 113.8% over wiki 113.9%")
assert.equal(moveRow("dodge", "dodge_counter_mountain_shaker", "daze").values[6], 244.5, "Dodge counter daze L7 uses Nanoka 244.5% (missing in wiki)")
assert.equal(moveRow("special", "special_meridian_break", "hit_1").values[12], 204.1, "Meridian Break hit_1 L13 uses Nanoka 204.1% over wiki 204%")
assert.equal(moveRow("special", "special_meridian_break", "hit_2").values[12], 204.1, "Meridian Break hit_2 L13 uses Nanoka 204.1% over wiki 204%")
assert.equal(moveRow("special", "special_meridian_break", "hit_3").values[12], 204.1, "Meridian Break hit_3 L13 uses Nanoka 204.1% over wiki 204%")
assert.equal(moveRow("special", "ex_special_mountain_palm", "daze").values[13], 409.4, "EX Special daze L14 uses Nanoka 409.4% over wiki 409.3%")
assert.equal(moveRow("chain", "ultimate_feast_fit_for_an_emperor", "damage").values[0], 1627.9, "Ultimate damage L1 uses Nanoka 1627.9% over wiki 1627.8%")
assert.equal(moveRow("chain", "ultimate_feast_fit_for_an_emperor", "damage").values[11], 3255.9, "Ultimate damage L12 uses Nanoka 3255.9% over wiki 3255.8%")

// Generated hit total check on special_meridian_break
{
    const specialCat = skills.categories.find(c => c.id === "special")
    const meridianMove = specialCat.moves.find(m => m.id === "special_meridian_break")
    const totalRow = damageSkillRowsWithGeneratedTotals(specialCat, meridianMove).find(r => r.id === GENERATED_HIT_TOTAL_ROW_ID)
    assert.deepEqual(totalRow.generatedFromRowIds, ["hit_1", "hit_2", "hit_3"], "Meridian Break total must sum 3 hits")
    approx(totalRow.values[11], 195.2 * 3, "Meridian Break L12 total = 585.6%")
}

// 3. Core skill none..F 7-step scaling, out-of-combat ATK floor rounding, Energy Regen flat base x ER%, and no sheerForce leak to self
approx(signature.level60.atkBase, 624, "Zhenyuan Qishu Lv60 atkBase must be 624")
assert.equal(signature.level60.advancedStat.stat, "atkPct", "Zhenyuan Qishu advanced stat is ATK%")
assert.equal(signature.level60.advancedStat.value, 25, "Zhenyuan Qishu Lv60 ATK% +25%")
assert.deepEqual(
    agent.coreSkill.corePassiveScaling.levels.map(item => item.openMeridiansSheerForceRatioPct),
    [9, 10.5, 12, 13.5, 15, 16.5, 18],
    "Core passive scaling tracks Open Meridians ratio 9%..18%",
)

const coreExpected = [
    ["none", 586, 0],
    ["A", 586, 1],
    ["B", 611, 1],
    ["C", 611, 2],
    ["D", 636, 2],
    ["E", 636, 3],
    ["F", 661, 3],
]
for (const [coreLevel, agentAtkBase, erNodes] of coreExpected) {
    const res = calc({
        coreSkillLevel: coreLevel,
        combatBuffs: { activeBuffIds: ["agent:pan_yinhu.corePassive"] },
    })
    const expectedOutAtk = Math.floor((agentAtkBase + 624) * 1.25 + 1e-9)
    approx(res.outOfCombat.panel.atk, expectedOutAtk, `Core ${coreLevel} floored out-of-combat ATK`)
    approx(res.outOfCombat.panel.energyRegen, 1.2 + 0.12 * erNodes, `Core ${coreLevel} out-of-combat ER without ER% sources`)
    approx(res.outOfCombat.panel.critRate, 0.05, `Core ${coreLevel} out-of-combat CRIT Rate`)
    approx(res.outOfCombat.panel.critDmg, 0.5, `Core ${coreLevel} out-of-combat CRIT DMG`)
    approx(res.inCombat.panel.sheerForceFlat ?? 0, 0, `Core ${coreLevel} must not add Open Meridians sheerForceFlat to Pan Yinhu himself`)
}

// Energy Regen & ATK% drive disc hand-calculated out-of-combat panel checks
{
    const erDisc = {
        id: "py_er_disc",
        ownerId: "default",
        setId: "swing_jazz",
        partition: 6,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "energyRegen", value: 60 },
        subStats: [],
        source: { type: "test", sequence: 1 },
    }
    const erOnly = calc({ driveDiscs: [erDisc], combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(erOnly.outOfCombat.panel.energyRegen, 1.56 * 1.6, "Core F + slot-6 ER 60% disc = 2.496")

    const sj2pc = [
        erDisc,
        { id: "py_sj_1", ownerId: "default", setId: "swing_jazz", partition: 1, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [], source: { type: "test", sequence: 2 } },
    ]
    const erWith2pc = calc({ driveDiscs: sj2pc, combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(erWith2pc.outOfCombat.panel.energyRegen, 1.56 * 1.8, "Core F + Swing Jazz 2pc (20%) + slot-6 ER (60%) = 2.808")

    const atkDiscs = [
        { id: "py_atk_4", ownerId: "default", setId: "none", partition: 4, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "atkPct", value: 30 }, subStats: [], source: { type: "test", sequence: 3 } },
        { id: "py_atk_5", ownerId: "default", setId: "none", partition: 5, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "atkPct", value: 30 }, subStats: [], source: { type: "test", sequence: 4 } },
    ]
    const atkRes = calc({ driveDiscs: atkDiscs, combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(atkRes.outOfCombat.panel.atk, Math.floor((661 + 624) * 1.85 + 1e-9), "Core F + 2x ATK% 30% discs = 2377")
}

// 4. Independent hand-calculated default combo & explicit Ultimate, C1, Zhenyuan Qishu R1/R5, target isolation matrix & coverage scaling
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
    }
    const atk = 1606 // floor((661 + 624) * 1.25)
    const critMult = 1 + 0.05 * 0.5 // 1.025
    const defMult = 794 / (794 + 952.8)
    const physResMult = 0.8

    // Default combo: 贴山震脉靠1 + 断脉破穴手三段各1 (all non-stunned, L12 total 769.1% + 3*195.2% = 1354.7%)
    const defaultRes = calc({ target, damage: { target, includeWhiteBox: true }, includeWhiteBox: true })
    assert.equal(defaultRes.damage.events.length, 4, "default objective has 4 events (EX palm + 3 meridian hits)")
    defaultRes.damage.events.forEach((ev, idx) => {
        approx(ev.count, 1, `default event ${idx} count = 1`)
        approx(ev.multipliers.stun, 1.0, `default event ${idx} non-stunned stun mult = 1.0`)
    })
    approx(defaultRes.damage.events[0].finalDamage, atk * 7.691 * 1.45 * critMult * defMult * physResMult * 1.0, "Default EX mountain palm L12 non-stun (20% 气绝 + 25% signature)")
    for (const idx of [1, 2, 3]) {
        approx(defaultRes.damage.events[idx].finalDamage, atk * 1.952 * 1.20 * critMult * defMult * physResMult * 1.0, `Default meridian hit ${idx} L12 non-stun (20% 气绝 only, no signature)`)
    }
    approx(
        defaultRes.damage.totalFinalDamage,
        atk * (7.691 * 1.45 + 3 * 1.952 * 1.20) * critMult * defMult * physResMult * 1.0,
        "Default combo C0 L12 total (1354.7% MV with per-move buff targeting)",
    )
    const defaultDmgRow = defaultRes.damage.events[0].whiteBoxRows.find(row => row.key === "bonus.damage")
    assert.ok(defaultDmgRow, "default EX whiteBox must expose bonus.damage row")
    assert.equal(defaultDmgRow.label, "增伤乘区", "default EX whiteBox bonus.damage label")
    approx(defaultDmgRow.value, 1.45, "default EX whiteBox bonus.damage value")
    assert.match(defaultDmgRow.formula ?? "", /技能目标增伤 25%/, "default EX whiteBox formula exposes 25% signature target bonus")
    assert.ok(
        defaultDmgRow.sources.some(s => s.sourceKey === "agent:pan_yinhu.additionalAbility" && s.displayValue === "20%"),
        "default EX whiteBox must list additionalAbility +20%",
    )
    assert.ok(
        defaultDmgRow.sources.some(s => s.sourceKey === "wEngine:zzz_wiki_1345.self" && s.displayValue === "25%"),
        "default EX whiteBox must list Zhenyuan Qishu R1 +25%",
    )
    approx(
        defaultDmgRow.sources.reduce((sum, s) => sum + Number(s.value ?? 0), 0),
        0.45,
        "default EX whiteBox bonus.damage sources sum to +45%",
    )
    const meridianDmgRow = defaultRes.damage.events[1].whiteBoxRows.find(row => row.key === "bonus.damage")
    approx(meridianDmgRow.value, 1.20, "meridian break whiteBox bonus.damage excludes signature")
    assert.doesNotMatch(meridianDmgRow.formula ?? "", /技能目标增伤/, "meridian break whiteBox formula excludes signature bonus")
    assert.ok(meridianDmgRow.sources.some(s => s.sourceKey === "agent:pan_yinhu.additionalAbility"), "meridian break still lists 气绝 additionalAbility")

    // [气绝] coverage assumption is independent of stunned=false: dropping additionalAbility removes +20% on all 4 events, stun mult stays 1.0
    const noQijue = calc({ target, combatBuffs: { activeBuffIds: defaultActiveBuffIds.filter(id => id !== "agent:pan_yinhu.additionalAbility") }, damage: { target } })
    approx(noQijue.damage.events[0].multipliers.dmg, 1.25, "without [气绝] assumption EX palm keeps only signature +25%")
    for (const idx of [1, 2, 3]) approx(noQijue.damage.events[idx].multipliers.dmg, 1.0, `without [气绝] assumption meridian ${idx} has +0% dmgBonus`)
    approx(noQijue.damage.events[0].multipliers.stun, 1.0, "without [气绝] stun multiplier remains 1.0 (non-stunned)")

    // Explicit Ultimate test event preserves original Ultimate L12 hand-calc & signature/stun coverage
    const explicitUlt = calc({ target, damage: { target, events: [skillEvent("chain", "ultimate_feast_fit_for_an_emperor", "damage", { stunned: true })] } })
    approx(
        explicitUlt.damage.events[0].finalDamage,
        atk * 32.559 * 1.45 * critMult * defMult * physResMult * 1.5,
        "Explicit stunned Ultimate C0 L12 (additional +20% + R1 signature +25% = +45%)",
    )

    // C1 + target isolation matrix
    const matrixEvents = [
        skillEvent("chain", "ultimate_feast_fit_for_an_emperor", "damage", { stunned: true }),   // 0: Ultimate (YES sig +25% -> 1.55)
        skillEvent("special", "ex_special_mountain_palm", "damage", { stunned: true }),          // 1: EX Special (YES sig +25% -> 1.55)
        skillEvent("chain", "chain_wok_hei_impact", "damage", { stunned: true }),                // 2: Chain (NO sig -> 1.30)
        skillEvent("basic", "basic_supreme_flurry", "hit_4", { stunned: false }),                // 3: Basic hit_4 unstunned (NO sig -> 1.30)
        skillEvent("dodge", "dodge_counter_mountain_shaker", "damage", { stunned: false }),      // 4: Dodge Counter unstunned (NO sig -> 1.30)
        skillEvent("assist", "assist_followup_turn_the_tide", "damage", { stunned: true }),      // 5: Assist Follow-up (NO sig -> 1.30)
        // zzz_wiki_1345 boosts only [EX Special] and [Ultimate] per its text, so normal Specials get no signature bonus.
        skillEvent("special", "special_meridian_break", "hit_1", { stunned: true }),             // 6: Normal Special (NO sig -> 1.30)
        skillEvent("special", "special_explosive_acupoint_finger", "damage", { stunned: false }), // 7: Normal Special (NO sig -> 1.30)
    ]
    const matrixRes = calc({
        cinemaLevel: 1,
        target,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:pan_yinhu.cinema.1"] },
        damage: { target, events: matrixEvents, includeWhiteBox: true },
        includeWhiteBox: true,
    })
    approx(matrixRes.damage.events[0].finalDamage, atk * 32.559 * 1.55 * critMult * defMult * physResMult * 1.5, "0: Ultimate C1 (+20%+10%+25%)")
    approx(matrixRes.damage.events[1].finalDamage, atk * 7.691 * 1.55 * critMult * defMult * physResMult * 1.5, "1: EX Special C1 (+20%+10%+25%)")
    approx(matrixRes.damage.events[2].finalDamage, atk * 12.648 * 1.30 * critMult * defMult * physResMult * 1.5, "2: Chain C1 excludes signature")
    approx(matrixRes.damage.events[3].finalDamage, atk * 4.236 * 1.30 * critMult * defMult * physResMult * 1.0, "3: Basic hit_4 excludes signature (unstunned)")
    approx(matrixRes.damage.events[4].finalDamage, atk * 4.392 * 1.30 * critMult * defMult * physResMult * 1.0, "4: Dodge Counter excludes signature (unstunned)")
    approx(matrixRes.damage.events[5].finalDamage, atk * 6.751 * 1.30 * critMult * defMult * physResMult * 1.5, "5: Assist Follow-up excludes signature")
    approx(matrixRes.damage.events[6].finalDamage, atk * 1.952 * 1.30 * critMult * defMult * physResMult * 1.5, "6: Meridian Break excludes signature (normal Special)")
    approx(matrixRes.damage.events[7].finalDamage, atk * 1.252 * 1.30 * critMult * defMult * physResMult * 1.0, "7: Explosive Finger excludes signature (normal Special)")
    for (const idx of [0, 1]) {
        const dmgRow = matrixRes.damage.events[idx].whiteBoxRows.find(row => row.key === "bonus.damage")
        approx(dmgRow.value, 1.55, `matrix[${idx}] whiteBox bonus.damage`)
        assert.match(dmgRow.formula ?? "", /技能目标增伤 25%/, `matrix[${idx}] whiteBox exposes signature bonus`)
        assert.ok(dmgRow.sources.some(s => s.sourceKey === "wEngine:zzz_wiki_1345.self" && s.displayValue === "25%"), `matrix[${idx}] whiteBox lists signature`)
        assert.ok(dmgRow.sources.some(s => s.sourceKey === "agent:pan_yinhu.additionalAbility" && s.displayValue === "20%"), `matrix[${idx}] whiteBox lists additionalAbility`)
        assert.ok(dmgRow.sources.some(s => s.sourceKey === "agent:pan_yinhu.cinema.1" && s.displayValue === "10%"), `matrix[${idx}] whiteBox lists C1`)
    }
    for (const idx of [6, 7]) {
        const dmgRow = matrixRes.damage.events[idx].whiteBoxRows.find(row => row.key === "bonus.damage")
        approx(dmgRow.value, 1.30, `matrix[${idx}] whiteBox bonus.damage excludes signature`)
        assert.doesNotMatch(dmgRow.formula ?? "", /技能目标增伤/, `matrix[${idx}] whiteBox formula excludes signature bonus`)
        assert.equal(dmgRow.sources.some(s => s.sourceKey === "wEngine:zzz_wiki_1345.self"), false, `matrix[${idx}] whiteBox excludes signature source`)
    }

    // R5 signature (+40% DMG bonus) + C1 (+10%) + additional (+20%) = +70%
    const r5Res = calc({
        cinemaLevel: 1,
        wEngineModificationLevel: 5,
        target,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:pan_yinhu.cinema.1"] },
        damage: { target, events: [matrixEvents[0]] },
    })
    approx(r5Res.damage.events[0].multipliers.dmg, 1 + 0.2 + 0.1 + 0.4, "R5 signature + additional + C1 = +70% DMG bonus")

    // C1 (10%) shares the [气绝] state of additionalAbility (20%): both follow the same switch and coverage once.
    const stupRun = ({ additionalOn = true, baseCov, c1On = true, c1Cov, frozen = false } = {}) => {
        let active = [...defaultActiveBuffIds]
        if (!additionalOn) active = active.filter(id => id !== "agent:pan_yinhu.additionalAbility")
        if (c1On && !active.includes("agent:pan_yinhu.cinema.1")) active.push("agent:pan_yinhu.cinema.1")
        if (!c1On) active = active.filter(id => id !== "agent:pan_yinhu.cinema.1")
        const runtimeInputs = {}
        if (baseCov !== undefined) {
            runtimeInputs["agent:pan_yinhu.additionalAbility"] = { effects: { "pan-yinhu-additional-stupefaction-dmg": { coverage: baseCov } } }
        }
        if (c1Cov !== undefined) {
            runtimeInputs["agent:pan_yinhu.cinema.1"] = { effects: { "pan-yinhu-c1-stupefaction-dmg": { coverage: c1Cov } } }
        }
        if (frozen) {
            Object.freeze(runtimeInputs["agent:pan_yinhu.additionalAbility"]?.effects ?? {})
            Object.freeze(runtimeInputs["agent:pan_yinhu.additionalAbility"] ?? {})
            Object.freeze(runtimeInputs["agent:pan_yinhu.cinema.1"]?.effects ?? {})
            Object.freeze(runtimeInputs["agent:pan_yinhu.cinema.1"] ?? {})
            Object.freeze(runtimeInputs)
        }
        const snapshot = JSON.stringify(runtimeInputs)
        const res = calc({
            cinemaLevel: 1,
            target,
            combatBuffs: { activeBuffIds: active, runtimeInputs },
            damage: { target, events: [matrixEvents[0]] },
        })
        assert.equal(JSON.stringify(runtimeInputs), snapshot, "calculation must not mutate user runtimeInputs")
        return res
    }
    const noStupDmg = stupRun({ additionalOn: false, c1On: false }).damage.events[0].multipliers.dmg
    const stupDelta = opts => stupRun(opts).damage.events[0].multipliers.dmg - noStupDmg
    approx(stupDelta({}), 0.30, "气绝 full + C1 default = +30%")
    approx(stupDelta({ baseCov: 0.5 }), 0.15, "气绝 50% + C1 default = +15% (10% + 5%,折算一次)")
    approx(stupDelta({ baseCov: 0 }), 0, "气绝 coverage 0 -> C1 0")
    approx(stupDelta({ additionalOn: false }), 0, "气绝 switch off -> C1 0")
    approx(stupDelta({ c1On: false }), 0.20, "C1 off -> 气绝 still gives 20%")
    approx(stupDelta({ baseCov: 0.5, c1On: false }), 0.10, "C1 off + 气绝 50% -> 10%")
    approx(stupDelta({ baseCov: 1, c1Cov: 0, frozen: true }), 0.20, "explicit C1 coverage 0 preserved on frozen inputs")
    approx(stupDelta({ baseCov: 0.5, c1Cov: 0, frozen: true }), 0.10, "explicit C1 coverage 0 stays 0 even at 气绝 50%")
    approx(stupDelta({ baseCov: 0.5, c1Cov: 0.5 }), 0.125, "explicit C1 coverage 0.5 with 气绝 0.5: base 10% + C1 2.5% = 12.5%")
}

// 5. Coexistence & anti-double-dip with Pan Yinhu's existing teammate entry
{
    const selfBase = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:pan_yinhu.cinema.1"] },
    })
    const selfWithOwnTeammate = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...defaultActiveBuffIds, "agent:pan_yinhu.cinema.1", ...panYinhuTeammateBuffIds] },
    })
    approx(selfWithOwnTeammate.inCombat.panel.sheerForceFlat ?? 0, 0, "Pan Yinhu main must keep teammate sheerForceFlat at 0")
    approx(selfWithOwnTeammate.inCombat.panel.sheerForce ?? 0, selfBase.inCombat.panel.sheerForce ?? 0, "Pan Yinhu main must not add teammate sheerForce")
    approx(selfWithOwnTeammate.inCombat.panel.dmgBonus, 0.3, "Pan Yinhu main panel dmgBonus stays 0.3 (additional 20% + C1 10%, no teammate double-dip)")
    approx(selfWithOwnTeammate.damage.events[0].multipliers.dmg, 1.55, "Pan Yinhu main Ultimate dmg multiplier stays 1.55 (no teammate double-dip)")
    approx(selfWithOwnTeammate.damage.totalFinalDamage, selfBase.damage.totalFinalDamage, "Pan Yinhu main damage unchanged with own teammate buffs")

    // Another Rupture main (Yixuan) still receives core +540 (C6 -> +720) sheerForceFlat and +20% / +10% dmgBonus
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
    const yxCoreAddC1 = yixuan(panYinhuTeammateBuffIds.slice(0, 3))
    const yxAll = yixuan(panYinhuTeammateBuffIds)
    approx((yxCoreAddC1.inCombat.panel.sheerForceFlat ?? 0) - (yxBase.inCombat.panel.sheerForceFlat ?? 0), 540, "Yixuan receives +540 sheerForceFlat from Pan Yinhu core (default 3000 ATK)")
    approx((yxCoreAddC1.inCombat.panel.dmgBonus ?? 0) - (yxBase.inCombat.panel.dmgBonus ?? 0), 0.3, "Yixuan receives +30% dmgBonus from Pan Yinhu additional + C1")
    approx((yxAll.inCombat.panel.sheerForceFlat ?? 0) - (yxBase.inCombat.panel.sheerForceFlat ?? 0), 720, "Yixuan receives +720 sheerForceFlat from Pan Yinhu core + C6 amplify")
}

// 6. All 8 scoring paths parity (normal / whiteBox / prepared / legacy / compiled / indexed / dense / fixed / objectiveScalar / combinedScalar)
const statIds = ["atkPct", "atkFlat", "physicalDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen"]
for (const [label, cinemaLevel, extraBuffs, fourSetId, fourSetSuffix] of [
    ["Default combo C0 Astral Voice (zzz_wiki_1001)", 0, [], "zzz_wiki_1001", "team"],
    ["Default combo C0 Bunny in Wonderland (zzz_wiki_1907)", 0, [], "zzz_wiki_1907", "team"],
    ["Default combo C1 Swing Jazz", 1, ["agent:pan_yinhu.cinema.1"], "swing_jazz", "team"],
    ["Default combo C1 Fanged Metal", 1, ["agent:pan_yinhu.cinema.1"], "fanged_metal", "self"],
]) {
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, ...extraBuffs, `driveDisc4pc:${fourSetId}.${fourSetSuffix}`],
        },
        damage: {
            events: resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events,
        },
    })
    const prepared = createInCombatPanelCalculator(catalog, payload)
    const values = [60, 316, 30, 0, 18, 24, 48, 0]
    const summary = new Map(statIds.map((stat, i) => [stat, values[i]]))
    const twoSetId = "woodpecker_electro"
    const setIds = [fourSetId, twoSetId]
    const setCounts = [4, 2]
    const sets = new Map([[fourSetId, 4], [twoSetId, 2]])
    const setIndexById = new Map([[fourSetId, 0], [twoSetId, 1]])
    const discs = [
        { partition: 1, setId: fourSetId, mainStat: { stat: "hpFlat", value: 0 }, subStats: [{ stat: "atkPct", value: 30 }] },
        { partition: 2, setId: fourSetId, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 24 }] },
        { partition: 3, setId: fourSetId, mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "penFlat", value: 18 }] },
        { partition: 4, setId: fourSetId, mainStat: { stat: "critDmg", value: 48 } },
        { partition: 5, setId: twoSetId, mainStat: { stat: "physicalDmg", value: 30 } },
        { partition: 6, setId: twoSetId, mainStat: { stat: "atkPct", value: 30 } },
    ]
    const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs })
    const truth = normal.damage.totalFinalDamage
    const white = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true })
    approx(white.damage.totalFinalDamage, truth, `${label} whiteBox`)
    const whiteDmgRow = white.damage.events[0].whiteBoxRows.find(row => row.key === "bonus.damage")
    assert.ok(whiteDmgRow, `${label} whiteBox must expose bonus.damage row`)
    approx(whiteDmgRow.value, normal.damage.events[0].multipliers.dmg, `${label} whiteBox bonus.damage matches normal multiplier`)
    assert.ok(
        whiteDmgRow.sources.some(s => s.sourceKey === "wEngine:zzz_wiki_1345.self" && s.displayValue === "25%"),
        `${label} whiteBox lists signature +25%`,
    )
    assert.ok(
        whiteDmgRow.sources.some(s => s.sourceKey === "agent:pan_yinhu.additionalAbility" && s.displayValue === "20%"),
        `${label} whiteBox lists additionalAbility +20%`,
    )
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(dense, `${label} dense kernel must be non-null`)
    approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
    const fixed = dense.compileForSetCounts(setCounts)
    approx(fixed.scoreScalar(values).finalDamage, truth, `${label} fixed`)
    approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
    approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} combinedScalar`)
}

// 7. Exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + 1458 dual-set pruning + minimums.atk=3000
function makePanYinhuInventory({ variants = 2, dualSets = false } = {}) {
    const sets4 = dualSets ? ["zzz_wiki_1001", "swing_jazz"] : ["zzz_wiki_1001"]
    const set2 = "hormone_punk"
    const slotMains = {
        1: ["hpFlat"],
        2: ["atkFlat"],
        3: ["defFlat"],
        4: ["atkPct", "critRate"],
        5: ["atkPct", "physicalDmg"],
        6: ["atkPct", "energyRegen"],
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
                    id: `py_disc_${slot}_${setId}_${v + 1}`,
                    ownerId: "default",
                    setId,
                    partition: slot,
                    rarity: "S",
                    level: 15,
                    maxLevel: 15,
                    mainStat: { stat: main, value: maxMain[main] },
                    subStats: [
                        { stat: main === "atkPct" ? "atkFlat" : "atkPct", value: main === "atkPct" ? 19 * (v + 1) : 6 * (v + 1) },
                        { stat: "critRate", value: 2.4 * (v + 1) },
                        { stat: "critDmg", value: 4.8 * (3 - (v % 3)) },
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

function makeOptimizerRequest(cinemaLevel = 0, fourPieceSetIds = ["zzz_wiki_1001"]) {
    const extraCinemaBuffs = cinemaLevel >= 1 ? ["agent:pan_yinhu.cinema.1"] : []
    return {
        ...buildInput({
            cinemaLevel,
            combatBuffs: {
                activeBuffIds: [
                    ...defaultActiveBuffIds,
                    ...extraCinemaBuffs,
                    ...fourPieceSetIds.map(id => `driveDisc4pc:${id}.team`),
                ],
            },
        }),
        settings: {
            algorithm: "exact-super-bound",
            enableUpperBoundPruning: true,
            fourPieceSetIds,
            twoPieceSetIds: ["hormone_punk"],
            mainStatLimits: agent.preferredDriveDiscs.mainStatLimits,
            topN: 10,
        },
    }
}

const smallStore = makePanYinhuInventory({ variants: 2, dualSets: false })
const smallReq = makeOptimizerRequest(0, ["zzz_wiki_1001"])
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

// Minimum out-of-combat ATK=3000 threshold filter check (caps Open Meridians for teammates)
const cappedResult = optimizeDriveDiscs(catalog, smallStore, {
    ...smallReq,
    settings: {
        ...smallReq.settings,
        minimums: { atk: 3000 },
    },
})
assert.ok(cappedResult.results.length > 0, "At least one combination in test inventory must reach 3000 out-of-combat ATK")
for (const entry of cappedResult.results) {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: discs })
    assert.ok(panel.outOfCombat.panel.atk >= 3000, `Expected out-of-combat ATK >= 3000, got ${panel.outOfCombat.panel.atk}`)
}

// 1458 dual-set strict pruning vs exact-legacy at Cinema 1
const dualStore = makePanYinhuInventory({ variants: 3, dualSets: true })
const dualReq = makeOptimizerRequest(1, ["zzz_wiki_1001", "swing_jazz"])
const dualLegacy = optimizeDriveDiscs(catalog, dualStore, {
    ...dualReq,
    settings: { ...dualReq.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false },
})
const dualSuperBound = optimizeDriveDiscs(catalog, dualStore, dualReq)
assert.equal(dualSuperBound.metrics.estimatedCombinationCount, 1458, "2 * 3^6 = 1458 legal dual-set combinations")
assert.equal(dualSuperBound.metrics.strictExact, true, "strictExact must be true")
assert.ok(Number(dualSuperBound.metrics.prunedBySuperBound ?? 0) > 0, "super-bound pruning must prune combinations")
assert.equal(
    Number(dualSuperBound.metrics.scoredCombinationCount ?? 0) + Number(dualSuperBound.metrics.prunedBySuperBound ?? 0),
    1458,
    "scored + pruned === 1458",
)
const topSig = res => res.results.map(r => ({ ids: Object.values(r.driveDiscIdsBySlot), score: Number(r.score.toFixed(6)) }))
assert.deepEqual(topSig(dualSuperBound), topSig(dualLegacy), "dual-set Top 10 exact parity")

// 8. PR #159 out-of-combat rounding + crit/expected displayDamage contract
{
    const sampleDiscs = [
        { setId: "zzz_wiki_1001", partition: 1, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "atkPct", value: 6 }] },
        { setId: "zzz_wiki_1001", partition: 2, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "zzz_wiki_1001", partition: 3, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "zzz_wiki_1001", partition: 4, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "critRate", value: 4.8 }] },
        { setId: "hormone_punk", partition: 5, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "critDmg", value: 9.6 }] },
        { setId: "hormone_punk", partition: 6, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "atkFlat", value: 19 }] },
    ]
    const makeShot = critMode => calculateInCombatPanel(catalog, buildInput({
        driveDiscs: sampleDiscs,
        damage: {
            events: [skillEvent("chain", "ultimate_feast_fit_for_an_emperor", "damage", { critMode, stunned: true })],
        },
    }))
    const critRes = makeShot("crit")
    const expectedRes = makeShot("expected")
    assert.ok(Number.isInteger(critRes.outOfCombat.panel.atk), "Out-of-combat ATK must be integer-rounded per PR #159")
    assert.equal(
        critRes.damage.events[0].displaySingleDamage,
        Math.ceil(critRes.damage.events[0].singleDamage),
        "Crit mode must attach ceiled displaySingleDamage",
    )
    assert.equal(expectedRes.damage.events[0].displayDamage, undefined, "Expected mode must not attach deterministic displayDamage")
    assert.equal(expectedRes.damage.displayTotalDamage, undefined, "Expected mode must not attach deterministic displayTotalDamage")
}

console.log("Pan Yinhu: 11 moves/34 rows source check, teammate icon & exclusions, Core none-F ATK/ER (flat base x ER%) & no self sheerForce, default palm+meridian combo (0-6, 气绝 assumption) & explicit Ultimate / C1 / Zhenyuan Qishu R1/R5 matrix, teammate entry ignored for self but applied to Yixuan (+540/+720 sheerForceFlat & +30% dmgBonus), all scoring paths on default combo (dense non-null), PR #159 rounding, and exhaustive/1458/Node Worker/minimums.atk=3000 passed")
