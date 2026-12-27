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

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agent = catalog.agentsMap.get("robin")
const skills = catalog.agentSkillsMap.get("robin")
const signature = catalog.wEnginesMap.get("zzz_wiki_2333")
const fixture = JSON.parse(readFileSync(new URL("./fixtures/robin-source-values.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

const baseSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
// Starry Melody (zzz_wiki_2333) only declares teamBuff (no selfBuff); enable wEngine:zzz_wiki_2333.team
// so Robin's own damage reflects its 2-stack team dmgBonus (+17% at R1).
const defaultActiveBuffIds = [
    "agent:robin.corePassive",
    "agent:robin.skill.guardian_aria",
    "agent:robin.skill.guardian_aria_beat",
    "agent:robin.skill.resonant_chime_hp_bonus",
    "wEngine:zzz_wiki_2333.team",
]

function buildInput(overrides = {}) {
    const base = {
        agentId: "robin",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_2333",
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
        skillRef: { agentSkillId: "robin", categoryId, moveId, rowId },
        ...extra,
    }
}

// 1. Catalog presence, visibility, recommendations, signature link, preserved teammate IDs & maintenance validation roundtrip
assert.ok(agent, "robin must exist in agents catalog")
assert.ok(skills, "robin must exist in agent skills catalog")
assert.ok(signature, "Starry Melody (zzz_wiki_2333) must exist in w-engines catalog")
assert.ok(agent.hidden !== true, "robin must be visible in workbench and optimizer")
assert.equal(agent.specialty, "defense", "robin specialty must be defense")
assert.equal(agent.attribute, "ether", "robin attribute must be ether")
assert.equal(agent.images.portrait, "/assets/agents/robin-95a2a044.webp", "robin portrait path must match generated webp asset")
assert.equal(agent.images.icon, undefined, "robin agent entry must not duplicate images.icon")
assert.equal(agent.defaultTeammates, undefined, "robin must not preset default teammates")
assert.equal(agent.skillGroups, undefined, "Robin single Resonant Chime needs no skill group")
assert.equal(agent.preferredDriveDiscs.defaultTwoPieceSetIds, undefined, "robin should not preset extra 2pc drive disc restrictions")
assert.deepEqual(
    agent.preferredDriveDiscs.defaultSetIds,
    ["zzz_wiki_1907"],
    "robin recommended 4pc set defaults to Snow Rabbit (雪兔梦游仙境)",
)
assert.equal(signature.relatedAgentId, "robin", "Starry Melody (zzz_wiki_2333) must link relatedAgentId to robin")
for (const buff of agent.combatBuffs.cinemaBuffs ?? []) {
    assert.notEqual(buff.defaultChecked, true, `cinema ${buff.cinemaLevel} buff must not set defaultChecked: true`)
}

const robinTeammateBuffIds = [
    "robin.core_polyphonic_resonance",
    "robin.special.guardian_aria",
    "robin.core_guardian_aria_beat",
    "robin.additional_accent_resonance",
    "robin.cinema_1.symphonic_blessing",
    "robin.cinema_2.diligent_effort",
    "robin.cinema_6.sky_bird_destination",
]
const robinTeammateGroup = catalog.teammateCombatBuffGroups.find(group => group.id === "robin")
assert.deepEqual(
    robinTeammateGroup?.buffs.map(buff => buff.id),
    robinTeammateBuffIds,
    "Existing Robin teammate buff IDs must remain intact",
)
assert.equal(robinTeammateGroup.images.icon, agent.images.portrait, "Robin teammate icon must reuse the agent portrait")
for (const buff of robinTeammateGroup.buffs) {
    for (const effect of buff.effects) {
        assert.deepEqual(effect.requirement?.excludedAgentIds, ["robin"], `${buff.id}/${effect.id} must exclude robin as main agent`)
    }
}

for (const [kind, item] of [["agents", agent], ["agentSkills", skills], ["w-engines", signature]]) {
    assert.deepEqual(validateMaintenanceItem(kind, item, catalog), { ok: true, errors: [] }, `${kind} validation`)
    const cleaned = cleanMaintenanceItem(kind, structuredClone(item), catalog)
    assert.deepEqual(validateMaintenanceItem(kind, cleaned, catalog), { ok: true, errors: [] }, `${kind} cleaned validation`)
}

// 2. Verify all 14 moves / 33 rows / 16 levels match pinned source fixture verbatim + 5 calibrated HoYoWiki typos + followUp tags
assert.equal(fixture.corePassiveScaling.length, 7, "fixture corePassiveScaling must cover levels 1..7")
assert.equal(fixture.hoYoWikiKnownTypos.length, 5, "fixture must record all 5 HoYoWiki substantial diffs/typos")
assert.equal(fixture.hoYoWikiDisplayTruncations.length, 0, "fixture has 0 display truncations")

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
assert.equal(checkedMoves, 14, "Robin skill catalog must contain 14 moves")
assert.equal(checkedRows, 33, "Robin skill catalog must contain 33 rows")

const moveOf = (categoryId, moveId) => skills.categories
    .find(c => c.id === categoryId).moves
    .find(m => m.id === moveId)
const moveRow = (categoryId, moveId, rowId) => moveOf(categoryId, moveId).rows.find(r => r.id === rowId)

assert.equal(moveRow("dodge", "dodge_counter_twinkling_beat", "daze").values[13], 359.5, "Dodge Counter daze L14 uses Nanoka 359.5% over wiki 359.2%")
assert.equal(moveRow("special", "special_all_sing_with_me", "damage").values[15], 400.2, "Special damage L16 uses Nanoka 400.2% over wiki 400.1%")
assert.equal(moveRow("special", "special_all_sing_with_me", "daze").values[11], 200.1, "Special daze L12 uses Nanoka 200.1% over wiki 200%")
assert.equal(moveRow("special", "ex_special_resonant_chime", "damage").values[6], 800.6, "EX Special damage L7 uses Nanoka 800.6% over wiki 800.5%")
assert.equal(moveRow("chain", "ultimate_starlight_concerto", "damage").values[14], 5187.1, "Ultimate damage L15 uses Nanoka 5187.1% over wiki 5187.7%")

assert.ok(moveOf("special", "special_strings_in_harmony").skillTags.includes("followUp"), "special_strings_in_harmony must carry followUp tag")
assert.ok(moveOf("special", "ex_special_resonant_chime").skillTags.includes("followUp"), "ex_special_resonant_chime must carry followUp tag")
assert.ok(moveOf("assist", "assist_followup_perfect_beat").skillTags.includes("followUp"), "assist_followup_perfect_beat must carry followUp tag")

// 3. Core skill none..F 7-step scaling (HP% additive panel nodes + atkBase + resonantAriaDmgBonus)
const coreExpected = [
    ["none", 0, 675, 0.10],
    ["A", 0.06, 675, 0.117],
    ["B", 0.06, 700, 0.133],
    ["C", 0.12, 700, 0.15],
    ["D", 0.12, 725, 0.167],
    ["E", 0.18, 725, 0.183],
    ["F", 0.18, 750, 0.20],
]
for (const [coreLevel, coreHpPct, agentAtkBase, resonantAriaDmg] of coreExpected) {
    // Use Treasure Box (no HP%) to isolate Core A/C/E +6% HP% nodes cleanly
    const res = calc({
        coreSkillLevel: coreLevel,
        wEngineId: "zzz_wiki_217",
        combatBuffs: { activeBuffIds: ["agent:robin.corePassive"] },
        damage: { events: [skillEvent("chain", "ultimate_starlight_concerto")] },
    })
    const expectedHp = Math.ceil(8754 * (1 + coreHpPct) - 1e-9)
    approx(res.outOfCombat.panel.hp, expectedHp, `Core ${coreLevel} HP without HP% W-Engine`)
    approx(res.outOfCombat.panel.atk, agentAtkBase + 624, `Core ${coreLevel} ATK (+624 non-sig)`)
    approx(res.outOfCombat.panel.def, 706, `Core ${coreLevel} DEF`)
    approx(res.outOfCombat.panel.critRate, 0.05, `Core ${coreLevel} CRIT Rate`)
    approx(res.outOfCombat.panel.critDmg, 0.50, `Core ${coreLevel} CRIT DMG`)
    approx(res.outOfCombat.panel.energyRegen, 1.2 * 1.5, `Core ${coreLevel} ER (+50% from Treasure Box)`)
    approx(res.inCombat.panel.dmgBonus, resonantAriaDmg, `Core ${coreLevel} resonant aria dmgBonus`)
}

// Hand-calculated out-of-combat HP with Core F +18% + signature +30% + 2pc Yunkui +10% + HP% disc +30%
{
    const sigEmpty = calc({ combatBuffs: { activeBuffIds: [] }, damage: { events: [] } })
    approx(sigEmpty.outOfCombat.panel.hp, Math.ceil(8754 * (1 + 0.18 + 0.30) - 1e-9), "Core F + sig 30% HP% = 12956")
    approx(sigEmpty.outOfCombat.panel.hp, 12956, "Core F + sig exact 12956")
    approx(sigEmpty.outOfCombat.panel.atk, 750 + 713, "Core F + sig ATK = 1463")

    const withHpDisc = calc({
        driveDiscs: [
            { setId: "yunkui_tales", partition: 1, mainStat: { stat: "hpFlat", value: 0 } },
            { setId: "yunkui_tales", partition: 4, mainStat: { stat: "hpPct", value: 30 } },
        ],
        combatBuffs: { activeBuffIds: [] },
        damage: { events: [] },
    })
    approx(withHpDisc.outOfCombat.panel.hp, Math.ceil(8754 * (1 + 0.18 + 0.30 + 0.10 + 0.30) - 1e-9), "Core F + sig + Yunkui 2pc + HP% disc = 16458")
    approx(withHpDisc.outOfCombat.panel.hp, 16458, "Core F + sig + Yunkui 2pc + HP% disc exact 16458")
}

// Guardian Aria (L12) out-of-combat HP -> defFlat boundary & Accent Beat 1.25x amplification (800 -> 1000)
for (const [flatBonus, expectedHp, expectedBaseDefDelta] of [
    [0, 12956, 0],
    [4043, 16999, 0],
    [4044, 17000, 80],
    [8044, 21000, 400],
    [13043, 25999, 720],
    [13044, 26000, 800],
    [15000, 27956, 800],
]) {
    const disc = flatBonus > 0 ? [{ setId: "none", partition: 1, mainStat: { stat: "hpFlat", value: flatBonus } }] : []
    const noBeat = calc({
        driveDiscs: disc,
        combatBuffs: { activeBuffIds: ["agent:robin.skill.guardian_aria"] },
        damage: { events: [] },
    })
    const withBeat = calc({
        driveDiscs: disc,
        combatBuffs: { activeBuffIds: ["agent:robin.skill.guardian_aria", "agent:robin.skill.guardian_aria_beat"] },
        damage: { events: [] },
    })
    approx(noBeat.outOfCombat.panel.hp, expectedHp, `HP boundary flat=${flatBonus}`)
    approx(noBeat.inCombat.panel.def, 706 + expectedBaseDefDelta, `Guardian Aria without beat at HP=${expectedHp}`)
    approx(withBeat.inCombat.panel.def, 706 + expectedBaseDefDelta * 1.25, `Guardian Aria with beat (1.25x) at HP=${expectedHp}`)
}

// 4. Independent hand-calculated damage oracle, Cinema 1/2/4/6 matrix, C6 guaranteed crit isolation, followUp tag & Starry Melody R5
{
    const target = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ether: 20, fire: 0, ice: 0, electric: 0, wind: 0 },
    }
    const atk = 750 + 713 // 1463
    const critMult = 1 + 0.05 * 0.50 // 1.025
    const defMult0 = 794 / (794 + 952.8)
    const defMultC1 = 794 / (794 + 952.8 * 0.8)
    const resMult0 = 0.8
    const resMultC2 = 0.95

    // Default calculation config: 0影单次震律齐鸣 (L12 damage 1036.1% + max HP (44+8*12)% HP bonus, non-stunned)
    const defaultRes = calc({
        target,
        damage: { target },
        includeWhiteBox: true,
    })
    const outHpBase = 12956
    const inHpDefault = defaultRes.inCombat.panel.hp
    approx(inHpDefault, outHpBase, "Robin default in-combat HP (no in-combat HP% buffs)")
    approx(atk, 1463, "Robin default in-combat ATK")
    assert.equal(defaultRes.damage.events.length, 1, "default objective has exactly 1 event")
    assert.equal(defaultRes.damage.events[0].id, "robin_ex_chime_non_stun", "default event id")
    assert.equal(defaultRes.damage.events[0].input.skillSource.moveId, "ex_special_resonant_chime", "default event is EX Special Resonant Chime")
    assert.equal(defaultRes.damage.events[0].input.skillSource.rowId, "damage", "default event row is damage")
    approx(defaultRes.damage.events[0].multipliers.stun, 1.0, "default event non-stunned stun mult = 1.0")
    approx(defaultRes.damage.events[0].multipliers.hpDamageMultiplier, 1.4, "default L12 HP damage multiplier = 140% = 1.4")
    approx(defaultRes.damage.events[0].multipliers.additionalHpDamage ?? defaultRes.damage.events[0].additionalHpDamage, outHpBase * 1.4, "default additionalHpDamage base = inCombatHp * 1.4")
    approx(
        defaultRes.damage.events[0].finalDamage,
        (atk * 10.361 + inHpDefault * 1.4) * (1 + 0.20 + 0.17) * critMult * defMult0 * resMult0 * 1.0,
        "Default non-stunned EX Special Resonant Chime L12 + HP term at C0",
    )
    assert.ok(Array.isArray(defaultRes.damage.whiteBoxRows) && defaultRes.damage.whiteBoxRows.length > 0, "defaultRes must include whiteBoxRows")
    const whiteSkillRow = defaultRes.damage.whiteBoxRows.find(row => row.label === "技能倍率")
    assert.ok(whiteSkillRow, "whiteBoxRows must include 技能倍率")
    assert.match(whiteSkillRow.formula ?? "", /LV12/, "技能倍率 whitebox row should reference LV12")
    assert.ok(
        defaultRes.damage.whiteBoxRows.some(row => row.label === "失衡乘区" && Number(row.value) === 1),
        "whiteBoxRows must expose non-stunned 失衡乘区 = 1.0",
    )
    const whiteDefRows = defaultRes.damage.whiteBoxRows.filter(row => row.label === "防御乘区")
    assert.equal(whiteDefRows.length, 1, "whiteBoxRows must include one 防御乘区 row")
    assert.deepEqual(
        whiteDefRows[0].formulaLines.map(line => line.split("=")[0].trim()),
        ["减防后防御（减防/无视防御）", "有效防御（穿透率）", "防御乘区"],
        "防御乘区 whitebox row should include the three-step defense route",
    )

    // Cinema 6 matrix: C1 -20% DEF, C2 15% allResIgnore, C4 +10% dmgBonus, C6 guaranteed crit ONLY on ex_special_resonant_chime
    const matrixEvents = [
        skillEvent("chain", "ultimate_starlight_concerto", "damage", { stunned: true }),   // 0: Ult (NOT guaranteed crit)
        skillEvent("special", "ex_special_resonant_chime", "damage", { stunned: true }),   // 1: EX Special (YES guaranteed crit 100%)
        skillEvent("special", "special_strings_in_harmony", "damage", { stunned: false }), // 2: Follow-up normal special (NO guaranteed crit)
        skillEvent("special", "special_all_sing_with_me", "damage", { stunned: true }),    // 3: Auto-cast special (NO guaranteed crit)
        skillEvent("assist", "assist_followup_perfect_beat", "damage", { stunned: true }), // 4: Follow-up assist (NO guaranteed crit)
    ]
    const c6Res = calc({
        cinemaLevel: 6,
        target,
        combatBuffs: {
            activeBuffIds: [
                ...defaultActiveBuffIds,
                "agent:robin.cinema.1",
                "agent:robin.cinema.2",
                "agent:robin.cinema.4",
                "agent:robin.cinema.6",
            ],
        },
        damage: { target, events: matrixEvents },
    })
    const dmgMultC4 = 1 + 0.20 + 0.17 + 0.10 // 1.47
    approx(c6Res.inCombat.panel.critRate, 0.05, "C6 EX Special guaranteed crit must NOT pollute panel critRate")
    approx(c6Res.inCombat.panel.lacerationDmg, 0.15, "R1 Starry Melody provides +15% lacerationDmg (unused by direct ether damage)")
    // sharpDmgBonus is an event modifier (applies only to Sharp-settled events), so it is not on the panel.
    const activeSharp = result => result.inCombat.activeEffects.flatMap(item => item.effects ?? []).filter(effect => effect.stat === "sharpDmgBonus")
    assert.deepEqual(activeSharp(c6Res).map(effect => [effect.id, effect.value]), [["robin-c6-sharp-dmg", 15]], "C6 Guardian Aria provides +15% sharpDmgBonus")
    approx(c6Res.inCombat.panel.hp, outHpBase, "C6 matrix in-combat HP = 12956")
    approx(c6Res.damage.events[0].multipliers.hpDamageMultiplier, 0, "C6 Ultimate has no HP damage bonus")
    approx(c6Res.damage.events[1].multipliers.hpDamageMultiplier, 2.8, "C6 EX Special HP damage multiplier doubled to 2.8")
    approx(c6Res.damage.events[1].multipliers.additionalHpDamage ?? c6Res.damage.events[1].additionalHpDamage, outHpBase * 2.8, "C6 EX Special additionalHpDamage base = inCombatHp * 2.8")
    approx(c6Res.damage.events[0].finalDamage, atk * 45.646 * dmgMultC4 * critMult * defMultC1 * resMultC2 * 1.5, "0: C6 Ultimate uses 5% crit")
    approx(c6Res.damage.events[1].finalDamage, (atk * 10.361 + outHpBase * 2.8) * dmgMultC4 * 1.50 * defMultC1 * resMultC2 * 1.5, "1: C6 EX Special guaranteed crit (1.50) on ATK + HP term")
    approx(c6Res.damage.events[2].multipliers.hpDamageMultiplier, 0, "普通弦歌 special_strings_in_harmony never gets HP bonus even at C6")
    approx(c6Res.damage.events[2].finalDamage, atk * 2.808 * dmgMultC4 * critMult * defMultC1 * resMultC2 * 1.0, "2: C6 special_strings_in_harmony unstunned, 5% crit")
    approx(c6Res.damage.events[3].finalDamage, atk * 3.386 * dmgMultC4 * critMult * defMultC1 * resMultC2 * 1.5, "3: C6 special_all_sing_with_me uses 5% crit")
    // Lv12 (index 11) damage multiplier: assist_followup_perfect_beat = 318.5% (275% was Lv9 / index 8).
    // Hand calc: 1463 * 3.185 * (1 + 0.20 + 0.17 + 0.10) * (1 + 0.05 * 0.50) * (794 / (794 + 952.8 * 0.8)) * (1 - (0.20 - 0.15)) * 1.5 = 5104.50643828125
    approx(c6Res.damage.events[4].finalDamage, atk * 3.185 * dmgMultC4 * critMult * defMultC1 * resMultC2 * 1.5, "4: C6 assist_followup_perfect_beat uses 5% crit")
    for (const idx of [0, 3, 4]) approx(c6Res.damage.events[idx].multipliers.hpDamageMultiplier, 0, `C6 non-EX-special event #${idx} gets 0 HP bonus`)

    // Shadow Harmony 2pc (+15% followUp & dashAttack DMG) hits ONLY the 3 followUp moves, NOT Ult or special_all_sing_with_me
    const shRes = calc({
        target,
        driveDiscs: [
            { setId: "shadow_harmony", partition: 1, mainStat: { stat: "hpFlat", value: 0 } },
            { setId: "shadow_harmony", partition: 3, mainStat: { stat: "defFlat", value: 0 } },
        ],
        damage: { target, events: matrixEvents },
    })
    approx(shRes.damage.events[0].multipliers.dmg, 1.37, "Ult excludes Shadow Harmony 2pc followUp")
    approx(shRes.damage.events[1].multipliers.dmg, 1.52, "ex_special_resonant_chime gets Shadow Harmony 2pc followUp (+15%)")
    approx(shRes.damage.events[2].multipliers.dmg, 1.52, "special_strings_in_harmony gets Shadow Harmony 2pc followUp (+15%)")
    approx(shRes.damage.events[3].multipliers.dmg, 1.37, "special_all_sing_with_me excludes Shadow Harmony 2pc followUp")
    approx(shRes.damage.events[4].multipliers.dmg, 1.52, "assist_followup_perfect_beat gets Shadow Harmony 2pc followUp (+15%)")

    // Starry Melody R5: 2 stacks * 13.6% = +27.2% dmgBonus, +24% lacerationDmg
    const r5Res = calc({
        wEngineModificationLevel: 5,
        target,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds],
            wEngineTeamModificationLevels: { "wEngine:zzz_wiki_2333.team": 5 },
        },
        damage: { target, events: [matrixEvents[0]] },
    })
    approx(r5Res.damage.events[0].multipliers.dmg, 1 + 0.20 + 0.272, "R5 Starry Melody 2-stack team dmgBonus (+27.2%)")
    approx(r5Res.inCombat.panel.lacerationDmg, 0.24, "R5 Starry Melody team lacerationDmg (+24%)")
}

// 5. Coexistence & anti-double-dip with Robin's existing teammate entry (every effect carries excludedAgentIds: ["robin"])
{
    const selfIds = [
        ...defaultActiveBuffIds,
        "agent:robin.cinema.1",
        "agent:robin.cinema.2",
        "agent:robin.cinema.6",
    ]
    const selfOnly = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: selfIds } })
    const selfPlusTeammate = calc({
        cinemaLevel: 6,
        combatBuffs: { activeBuffIds: [...selfIds, ...robinTeammateBuffIds] },
    })
    approx(selfPlusTeammate.inCombat.panel.dmgBonus, selfOnly.inCombat.panel.dmgBonus, "Robin main must not double-dip teammate dmgBonus")
    approx(selfPlusTeammate.inCombat.panel.def, selfOnly.inCombat.panel.def, "Robin main must not double-dip teammate Guardian Aria DEF")
    approx(selfPlusTeammate.inCombat.panel.allResIgnore, selfOnly.inCombat.panel.allResIgnore, "Robin main must not double-dip teammate allResIgnore")
    // Robin has no Sharp-settled moves, so the C6 sharpDmgBonus cannot show in her own damage; the
    // teammate copy is guarded by excludedAgentIds (applied at calculation time, not in activeEffects).
    const teammateSharp = catalog.teammateCombatBuffGroups.find(group => group.id === "robin").buffs.flatMap(buff => buff.effects ?? []).filter(effect => effect.stat === "sharpDmgBonus")
    assert.ok(teammateSharp.length > 0, "Robin teammate C6 sharpDmgBonus exists")
    for (const effect of teammateSharp) assert.deepEqual(effect.requirement?.excludedAgentIds, ["robin"], "Robin main must not double-dip teammate sharpDmgBonus")
    approx(selfPlusTeammate.damage.events[0].multipliers.defense, selfOnly.damage.events[0].multipliers.defense, "Robin main must not double-dip teammate enemyDefIgnore")
    approx(selfPlusTeammate.damage.totalFinalDamage, selfOnly.damage.totalFinalDamage, "Robin main must not double-dip own teammate buffs")

    // Another Ether main (Zhu Yuan, Attack) still receives dmgBonus +20%, DEF +1000 (with beat), DEF ignore 20%, RES ignore 15%;
    // she must NOT receive additional_accent_resonance (+800 ATK, stun-only).
    const zyEvent = {
        id: "zy_ult",
        kind: "direct",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" },
    }
    const zyCalc = activeBuffIds => calculateInCombatPanel(catalog, {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_211",
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs: {} },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [zyEvent] },
    })
    const zyBase = zyCalc([])
    const zyWithRobin = zyCalc(robinTeammateBuffIds)
    approx(zyWithRobin.inCombat.panel.dmgBonus - zyBase.inCombat.panel.dmgBonus, 0.20, "Zhu Yuan receives +20% dmgBonus from Robin teammate core")
    approx(zyWithRobin.inCombat.panel.def - zyBase.inCombat.panel.def, 1000, "Zhu Yuan receives +1000 DEF from Robin teammate Guardian Aria + beat")
    approx(zyWithRobin.inCombat.panel.allResIgnore - zyBase.inCombat.panel.allResIgnore, 0.15, "Zhu Yuan receives +15% allResIgnore from Robin teammate C2")
    approx(zyWithRobin.inCombat.panel.atk, zyBase.inCombat.panel.atk, "Zhu Yuan (Attack) must NOT receive stun-only +800 ATK")
    approx(zyWithRobin.damage.events[0].multipliers.defense, 794 / (794 + 952.8 * 0.8), "Zhu Yuan receives 20% DEF ignore from Robin teammate C1")

    // A Stun teammate (Anby) DOES receive +800 flat ATK from robin.additional_accent_resonance.
    const anbyCalc = activeBuffIds => calculateInCombatPanel(catalog, {
        agentId: "anby_demara",
        coreSkillLevel: "none",
        cinemaLevel: 0,
        wEngineId: "demara_battery_mark_ii",
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs: {} },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, events: [] },
    })
    const anbyBase = anbyCalc([])
    const anbyWithRobin = anbyCalc(robinTeammateBuffIds)
    approx(anbyWithRobin.inCombat.panel.atk - anbyBase.inCombat.panel.atk, 800, "Anby (Stun) receives +800 ATK from Robin teammate additional ability")
}

// 6. Default calculation config resolution (0/4/6) & Scoring paths consistency
for (const cinema of [0, 4, 6]) {
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    assert.equal(resolved.mode, "single", `C${cinema} default mode must be single`)
    assert.equal(resolved.name.zhCN, "0影单次震律齐鸣", `C${cinema} default config name`)
    assert.equal(resolved.events.length, 1, `C${cinema} default config has exactly 1 event`)
    assert.equal(resolved.events[0].skillRef.moveId, "ex_special_resonant_chime", `C${cinema} default event is EX Special Resonant Chime`)
    assert.equal(resolved.events[0].skillRef.rowId, "damage", `C${cinema} default event row is damage`)
    assert.equal(resolved.events[0].count, 1, `C${cinema} default event count is 1`)
    assert.equal(resolved.events[0].stunned, false, `C${cinema} default event is non-stunned`)
}

const statIds = ["hpPct", "hpFlat", "atkPct", "atkFlat", "etherDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen"]
for (const [label, cinemaLevel, extraBuffs, fourSetId, withGuardianAria, eventsOverride] of [
    ["Ultimate C0 Snow Rabbit (with Guardian Aria)", 0, [], "zzz_wiki_1907", true, null],
    ["Ultimate C6 Swing Jazz (with Guardian Aria)", 6, ["agent:robin.cinema.1", "agent:robin.cinema.2", "agent:robin.cinema.4", "agent:robin.cinema.6"], "swing_jazz", true, null],
    ["Ultimate C0 Snow Rabbit (no Guardian Aria, dense-ready)", 0, [], "zzz_wiki_1907", false, null],
    ["EX Special C6 Swing Jazz (guaranteed crit, with Guardian Aria)", 6, ["agent:robin.cinema.1", "agent:robin.cinema.2", "agent:robin.cinema.4", "agent:robin.cinema.6"], "swing_jazz", true, [skillEvent("special", "ex_special_resonant_chime", "damage", { stunned: true })]],
    ["EX Special C6 Snow Rabbit (guaranteed crit, no Guardian Aria, dense-ready)", 6, ["agent:robin.cinema.1", "agent:robin.cinema.2", "agent:robin.cinema.4", "agent:robin.cinema.6"], "zzz_wiki_1907", false, [skillEvent("special", "ex_special_resonant_chime", "damage", { stunned: true })]],
]) {
    const activeBuffIds = [
        "agent:robin.corePassive",
        "agent:robin.skill.resonant_chime_hp_bonus",
        ...(withGuardianAria ? ["agent:robin.skill.guardian_aria", "agent:robin.skill.guardian_aria_beat"] : []),
        "wEngine:zzz_wiki_2333.team",
        ...extraBuffs,
        `driveDisc4pc:${fourSetId}.team`,
    ]
    const payload = buildInput({
        cinemaLevel,
        combatBuffs: { activeBuffIds },
        damage: { events: eventsOverride ?? resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel).events },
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
    if (eventsOverride) {
        // C6 ex_special_resonant_chime adds +100% critRate (capped at 100%); critDmg = 50% base + 48% slot-4 = 98% -> 1.98
        approx(normal.damage.events[0].multipliers.crit, 1.98, `${label} guaranteed crit multiplier`)
    }
    const truth = normal.damage.totalFinalDamage
    const white = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true })
    approx(white.damage.totalFinalDamage, truth, `${label} whiteBox`)
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${label} prepared`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(values, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${label} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(dense, `${label} dense kernel compiles with monotone Guardian Aria formula`)
    approx(dense.scoreDense(values, setCounts).finalDamage, truth, `${label} dense`)
    const fixed = dense.compileForSetCounts(setCounts)
    approx(fixed.scoreScalar(values).finalDamage, truth, `${label} fixed`)
    approx(fixed.scoreObjectiveScalar(values).finalDamage, truth, `${label} objectiveScalar`)
    approx(fixed.scoreCombinedScalar(values).finalDamage, truth, `${label} combinedScalar`)
}

// 7. Independent exhaustive Cartesian Top-10 oracle + browser runtime + Node Worker + minimums.hp=26000 threshold filter
function makeRobinInventory() {
    const set4 = "zzz_wiki_1907"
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
            discs.push({
                id: `rb_disc_${slot}_${v + 1}`,
                ownerId: "default",
                setId,
                partition: slot,
                rarity: "S",
                level: 15,
                maxLevel: 15,
                mainStat: { stat: main, value: maxMain[main] },
                subStats: [
                    { stat: main === "hpPct" ? "hpFlat" : "hpPct", value: main === "hpPct" ? 112 * (v + 1) : 9 * (v + 1) },
                    { stat: "critRate", value: 2.4 * (v + 1) },
                    { stat: main === "critDmg" ? "atkPct" : "critDmg", value: main === "critDmg" ? 6 * (v + 1) : 4.8 * (3 - v) },
                ],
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

const smallStore = makeRobinInventory()
const smallReq = {
    ...buildInput({
        cinemaLevel: 0,
        combatBuffs: {
            activeBuffIds: [...defaultActiveBuffIds, "driveDisc4pc:zzz_wiki_1907.team"],
        },
    }),
    settings: {
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
        fourPieceSetIds: ["zzz_wiki_1907"],
        twoPieceSetIds: ["yunkui_tales"],
        // The same exhaustive pool is reused for Zhu Yuan, whose own defaults would filter it.
        mainStatLimits: { 4: [], 5: [], 6: [] },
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

// Minimum out-of-combat HP=26000 threshold filter check (maxes Guardian Aria 800 / beat 1000 DEF)
const cappedResult = optimizeDriveDiscs(catalog, smallStore, {
    ...smallReq,
    settings: {
        ...smallReq.settings,
        minimums: { hp: 26000 },
    },
})
assert.ok(cappedResult.results.length > 0 && cappedResult.results.length < oracle.length, "minimums.hp=26000 must filter test inventory non-trivially")
for (const entry of cappedResult.results) {
    const discs = Object.values(entry.driveDiscIdsBySlot).map(id => smallStore.driveDiscs.find(d => d.id === id))
    const panel = calculateInCombatPanel(catalog, { ...smallReq, driveDiscs: discs })
    assert.ok(panel.outOfCombat.panel.hp >= 26000, `Expected out-of-combat HP >= 26000, got ${panel.outOfCombat.panel.hp}`)
    approx(panel.inCombat.panel.def, panel.outOfCombat.panel.def + 1000, "Passing HP >= 26000 maxes Guardian Aria + beat DEF (+1000 over out-of-combat DEF incl. slot-3 main)")
}

// 4E Robin: 4 shared links (incl. team-only accent +800 ATK), C6 independent (no crit to team), scope split, parity & Top 10.
{
    const { usesSharedMechanism, sharedMechanismCatalogReferenceIssues } = await import("../core/sharedMechanism.js")
    const { normalizeRuntimeForBuff } = await import("../core/shared-combat.js")

    const rawAgentsDoc = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
    const rawBuffsDoc = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
    const rawRobin = rawAgentsDoc.agents.find(a => a.id === "robin")
    const rawGroup = rawBuffsDoc.teammates.find(g => g.id === "robin")

    assert.equal(rawRobin.combatBuffs.sharedMechanisms.length, 7)
    assert.deepEqual(rawRobin.combatBuffs.sharedMechanisms.slice(0, 2).map(m => m.id), ["guardian_aria", "guardian_aria_beat"], "3B pilot mechanisms kept at original positions")
    // Core, C1, C2 self linked; self additionalAbility & self cinema.6 stay inline untouched.
    assert.equal(rawRobin.combatBuffs.corePassive.mechanismRef.mechanismId, "resonant_aria_dmg")
    assert.deepEqual(rawRobin.combatBuffs.corePassive.effectIds, { resonant_aria_dmg: "robin-core-resonant-aria-dmg" })
    assert.deepEqual(rawRobin.combatBuffs.corePassive.effects, [])
    assert.equal(rawRobin.combatBuffs.additionalAbility.mechanismRef, undefined)
    assert.deepEqual(rawRobin.combatBuffs.additionalAbility.effects, [])
    assert.equal(rawRobin.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1).mechanismRef.mechanismId, "symphonic_def_ignore")
    assert.equal(rawRobin.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 2).mechanismRef.mechanismId, "diligent_all_res_ignore")
    const selfC6 = rawRobin.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6)
    assert.equal(selfC6.mechanismRef, undefined, "Robin self C6 never linked to shared mechanisms")
    assert.deepEqual(selfC6.effects.map(e => e.id), ["robin-c6-ex-special-guaranteed-crit", "robin-c6-sharp-dmg"])

    const expectedTeamLinks = {
        "robin.core_polyphonic_resonance": { mechanismId: "resonant_aria_dmg", effectIds: { resonant_aria_dmg: "robin_core_resonant_aria_damage" } },
        "robin.additional_accent_resonance": { mechanismId: "accent_break_atk", effectIds: { accent_break_atk: "robin_additional_break_atk" } },
        "robin.cinema_1.symphonic_blessing": { mechanismId: "symphonic_def_ignore", effectIds: { symphonic_def_ignore: "robin_cinema_1_def_ignore" } },
        "robin.cinema_2.diligent_effort": { mechanismId: "diligent_all_res_ignore", effectIds: { all_res_ignore_c2: "robin_cinema_2_res_ignore" } },
    }
    for (const [buffId, exp] of Object.entries(expectedTeamLinks)) {
        const rawB = rawGroup.buffs.find(b => b.id === buffId)
        assert.equal(usesSharedMechanism(rawB), true, `${buffId} linked`)
        assert.deepEqual(rawB.mechanismRef, { agentId: "robin", mechanismId: exp.mechanismId })
        assert.deepEqual(rawB.effectIds, exp.effectIds)
        assert.deepEqual(rawB.effects, [])
        assert.deepEqual(rawBuffsDoc && rawB.buffModifiers, [])
        assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: rawGroup, buff: rawB }, {
            combatBuffs: rawBuffsDoc, teammates: rawBuffsDoc.teammates, agents: rawAgentsDoc.agents,
            agentSkills: JSON.parse(readFileSync(new URL("../data/agent_skills.json", import.meta.url), "utf8")).agentSkills,
            currentBuffId: buffId,
        }), { ok: true, errors: [] })
    }
    const rawTeamC6 = rawGroup.buffs.find(b => b.id === "robin.cinema_6.sky_bird_destination")
    assert.equal(rawTeamC6.mechanismRef, undefined, "Robin team C6 stays independent inline")
    assert.equal(rawTeamC6.effects.length, 1)
    assert.equal(rawTeamC6.effects[0].id, "robin_cinema_6_sharp_dmg")
    assert.equal(rawTeamC6.effects[0].stat, "sharpDmgBonus")
    assert.deepEqual(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents, rawBuffsDoc.teammates), [])

    const ctxR = { combatBuffs: rawBuffsDoc, agentSkills: JSON.parse(readFileSync(new URL("../data/agent_skills.json", import.meta.url), "utf8")).agentSkills }
    assert.equal(validateMaintenanceItem("agents", structuredClone(rawRobin), ctxR).ok, true)
    const cleanedR = cleanMaintenanceItem("agents", structuredClone(rawRobin), {})
    assert.deepEqual(cleanedR.combatBuffs.sharedMechanisms, rawRobin.combatBuffs.sharedMechanisms)
    assert.equal(validateMaintenanceItem("agents", cleanedR, ctxR).ok, true)

    // Projected self keeps valueSource (core level scaling); team core rule fixed F 20 with no valueSource and excludes robin.
    const selfCoreRule = agent.combatBuffs.corePassive.effects[0]
    assert.equal(selfCoreRule.id, "robin-core-resonant-aria-dmg")
    assert.deepEqual(selfCoreRule.valueSource, { kind: "corePassiveScaling", field: "resonantAriaDmgBonusPct" })
    const teamCoreRule = robinTeammateGroup.buffs.find(b => b.id === "robin.core_polyphonic_resonance").effects[0]
    assert.equal(teamCoreRule.id, "robin_core_resonant_aria_damage")
    assert.equal(teamCoreRule.value, 20)
    assert.equal(teamCoreRule.valueSource, undefined)
    for (const [coreSkillLevel, expectedPct] of [["none", 10], ["A", 11.7], ["B", 13.3], ["C", 15], ["D", 16.7], ["E", 18.3], ["F", 20]]) {
        const r = calc({ coreSkillLevel, combatBuffs: { activeBuffIds: ["agent:robin.corePassive"], runtimeInputs: {} }, damage: { events: [] } })
        approx(r.inCombat.panel.dmgBonus - r.outOfCombat.panel.dmgBonus, expectedPct / 100, `Robin self core ${coreSkillLevel} aria dmg bonus ${expectedPct}%`)
    }

    const target4E = { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { physical: 20, ether: 20, electric: 20, ice: 20, fire: 20, wind: 20 } }
    const moveOf = (agentId, preferUltimate = true) => {
        const s = catalog.agentSkillsMap.get(agentId)
        for (const cat of s.categories) {
            const m = (preferUltimate ? cat.moves.find(m => m.skillType === "ultimate") : null) ?? cat.moves[0]
            const row = m.rows.find(r => r.kind === "damageMultiplier")
            if (row) return { agentSkillId: agentId, categoryId: cat.id, moveId: m.id, rowId: row.id }
        }
        throw new Error(`No damage move for ${agentId}`)
    }
    const runBeneficiary = (agentId, activeBuffIds, rt = {}, extra = {}) => calculateInCombatPanel(catalog, {
        agentId, coreSkillLevel: extra.core ?? "F", cinemaLevel: extra.cin ?? 0, wEngineId: extra.wId ?? (catalog.wEngines.find(w => w.relatedAgentId === agentId)?.id),
        driveDiscs: [], combatBuffs: { activeBuffIds, runtimeInputs: rt, teammateCinemaLevels: {} },
        damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, target: target4E, events: extra.events ?? [{ id: "ev", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: moveOf(agentId) }] },
    })

    // Robin +800 ATK: only Stun beneficiaries, never Robin herself; coverage 0/0.5/1 respected.
    const TB_ADD = "robin.additional_accent_resonance"
    {
        const stunId = "nangongyu"
        assert.equal(catalog.agentsMap.get(stunId).specialty, "stun")
        const stunBase = runBeneficiary(stunId, [])
        for (const [cov, expected] of [[0, 0], [0.5, 400], [1, 800]]) {
            const rt = { [TB_ADD]: { effects: { robin_additional_break_atk: { coverage: cov } } } }
            const r = runBeneficiary(stunId, [TB_ADD], rt)
            approx(r.inCombat.panel.atk - stunBase.inCombat.panel.atk, expected, `Robin team +800 ATK on Stun at coverage ${cov}`)
        }
        const nonStunBase = runBeneficiary("zhu_yuan", [])
        const nonStunWith = runBeneficiary("zhu_yuan", [TB_ADD])
        approx(nonStunWith.inCombat.panel.atk - nonStunBase.inCombat.panel.atk, 0, "Non-stun beneficiary gets 0 ATK from Robin additional")
        const robinSelfBase = calc({ combatBuffs: { activeBuffIds: [], runtimeInputs: {} }, damage: { events: [] } })
        const robinSelfWithBoth = calc({ combatBuffs: { activeBuffIds: ["agent:robin.additionalAbility", TB_ADD], runtimeInputs: {} }, damage: { events: [] } })
        approx(robinSelfWithBoth.inCombat.panel.atk, robinSelfBase.inCombat.panel.atk, "Robin main never gets the teammate 800 ATK (self additional empty & team excluded)")
        approx(robinSelfWithBoth.inCombat.panel.atk - robinSelfWithBoth.outOfCombat.panel.atk, 0, "Robin in-combat ATK has no additional flat bonus from own teammate entry")
        const teamProjectedAdd = robinTeammateGroup.buffs.find(b => b.id === TB_ADD).effects[0]
        assert.equal(teamProjectedAdd.requirement?.specialty, "stun")
        assert.deepEqual(teamProjectedAdd.requirement?.excludedAgentIds, ["robin"])
    }

    // C1 ignore DEF & C2 allResIgnore scope split, coverage 0/0.5/1 on self and team, independent of core switch.
    {
        const tbC1 = "robin.cinema_1.symphonic_blessing", tbC2 = "robin.cinema_2.diligent_effort"
        for (const [side, c1Id, c1Eff, c2Id, c2Eff] of [
            ["self", "agent:robin.cinema.1", "robin-c1-def-ignore", "agent:robin.cinema.2", "robin-c2-all-res-ignore"],
            ["team", tbC1, "robin_cinema_1_def_ignore", tbC2, "robin_cinema_2_res_ignore"],
        ]) {
            for (const cov of [0, 0.5, 1]) {
                const runOne = (active, effOwner, effId) => side === "self"
                    ? calc({ cinemaLevel: 2, combatBuffs: { activeBuffIds: active, runtimeInputs: { [effOwner]: { effects: { [effId]: { coverage: cov } } } } }, damage: { target: target4E, events: [skillEvent("chain", "ultimate_starlight_concerto")] } })
                    : runBeneficiary("zhu_yuan", active, { [effOwner]: { effects: { [effId]: { coverage: cov } } } }, { events: [{ id: "zy_ev", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: moveOf("zhu_yuan") }] })
                const c1R = runOne([c1Id], c1Id, c1Eff)
                approx(c1R.damage.events[0].multipliers.defense, 794 / (794 + 952.8 * (1 - 0.2 * cov)), `${side} C1 defIgnore at cov=${cov}`)
                const c2R = runOne([c2Id], c2Id, c2Eff)
                approx(c2R.damage.events[0].multipliers.resistance, 0.8 + 0.15 * cov, `${side} C2 allResIgnore at cov=${cov}`)
                // Core switch off does NOT turn off C1/C2; turning C1 off leaves C2 intact.
                if (side === "team") {
                    const bothNoCore = runBeneficiary("zhu_yuan", [tbC1, tbC2], {
                        [tbC1]: { effects: { [c1Eff]: { coverage: 1 } } },
                        [tbC2]: { effects: { [c2Eff]: { coverage: 1 } } },
                    }, { events: [{ id: "zy_ev2", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: moveOf("zhu_yuan") }] })
                    approx(bothNoCore.damage.events[0].multipliers.defense, 794 / (794 + 952.8 * 0.8), "team C1 works without core switch")
                    approx(bothNoCore.damage.events[0].multipliers.resistance, 0.95, "team C2 works without core switch")
                    approx(bothNoCore.inCombat.panel.dmgBonus, bothNoCore.outOfCombat.panel.dmgBonus, "no core dmgBonus leak from team core when core buff not selected")
                }
            }
            const norm = normalizeRuntimeForBuff(side === "self" ? agent.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1) : robinTeammateGroup.buffs.find(b => b.id === tbC1), { effects: { [c1Eff]: { coverage: 0 } } })
            assert.equal(norm.effects[c1Eff].coverage, 0, `${side} explicit 0 coverage normalized and kept`)
        }
        // Team core still gives fixed +20% dmgBonus to Zhu Yuan at beneficiary core none; excluded on Robin.
        const zyNone = runBeneficiary("zhu_yuan", ["robin.core_polyphonic_resonance"], {}, { core: "none" })
        approx(zyNone.inCombat.panel.dmgBonus - zyNone.outOfCombat.panel.dmgBonus, 0.2, "Team core fixed F 20% dmgBonus independent of beneficiary core level")
        const rSelfAndTeamCore = calc({ combatBuffs: { activeBuffIds: ["agent:robin.corePassive", "robin.core_polyphonic_resonance"], runtimeInputs: {} }, damage: { events: [] } })
        approx(rSelfAndTeamCore.inCombat.panel.dmgBonus - rSelfAndTeamCore.outOfCombat.panel.dmgBonus, 0.2, "Robin self + team core no double dip on 20% dmgBonus")
    }

    // C6: self guaranteed crit only on EX special & never on panel critRate; team C6 gives sharpDmg +15% to sharp events and ZERO critRate/crit multiplier change.
    {
        const selfC6Ids = ["agent:robin.cinema.6"]
        const c6Self = calc({
            cinemaLevel: 6, combatBuffs: { activeBuffIds: selfC6Ids, runtimeInputs: {} },
            damage: { events: [skillEvent("chain", "ultimate_starlight_concerto"), skillEvent("special", "ex_special_resonant_chime")] },
        })
        approx(c6Self.inCombat.panel.critRate, 0.05, "Robin self C6 targeted critRate does not inflate panel critRate")
        approx(c6Self.damage.events[0].multipliers.critRate, 0.05, "Ultimate does NOT get C6 guaranteed crit")
        approx(c6Self.damage.events[0].multipliers.crit, 1.025, "Ultimate crit multiplier stays base expected")
        approx(c6Self.damage.events[1].multipliers.critRate, 1, "EX special gets C6 guaranteed crit")
        approx(c6Self.damage.events[1].multipliers.crit, 1.5, "EX special guaranteed crit multiplier 1+critDmg")

        const sharpEv = { id: "sharp_ev", kind: "sharp", skillMultiplier: 100, damageElement: "electric", critMode: "expected", stunned: false, count: 1, sharpScenario: { crimsonInscription: false, gashStacks: 0 } }
        const cW = catalog.wEngines.find(w => w.relatedAgentId === "claret")?.id
        const sharpRun = active => calculateInCombatPanel(catalog, {
            agentId: "claret", coreSkillLevel: "F", wEngineId: cW, driveDiscs: [],
            combatBuffs: { activeBuffIds: active, runtimeInputs: {} },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, target: target4E, events: [sharpEv] },
        })
        const sBase = sharpRun([])
        const sTeamC6 = sharpRun(["robin.cinema_6.sky_bird_destination"])
        approx(sTeamC6.inCombat.panel.critRate, sBase.inCombat.panel.critRate, "Team C6 does NOT change beneficiary panel critRate")
        approx(sTeamC6.damage.events[0].multipliers.crit, sBase.damage.events[0].multipliers.crit, "Team C6 does NOT grant guaranteed crit to beneficiary sharp hit")
        approx(sTeamC6.damage.events[0].multipliers.sharpDmgBonus - sBase.damage.events[0].multipliers.sharpDmgBonus, 0.15, "Team C6 grants +15% sharpDmgBonus to sharp events")
        // Team C6 on Robin self never gives her crit or double sharp bonus.
        const rSelfOnlyC6 = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: ["agent:robin.cinema.6"], runtimeInputs: {} } })
        const rSelfBothC6 = calc({ cinemaLevel: 6, combatBuffs: { activeBuffIds: ["agent:robin.cinema.6", "robin.cinema_6.sky_bird_destination"], runtimeInputs: {} } })
        approx(rSelfBothC6.inCombat.panel.critRate, rSelfOnlyC6.inCombat.panel.critRate, "Team C6 no extra critRate on Robin main")
        approx(rSelfBothC6.damage.totalFinalDamage, rSelfOnlyC6.damage.totalFinalDamage, "Team C6 excluded on Robin main so total damage unchanged")
        assert.equal(agent.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6).effects[0].stat, "critRate", "self projected C6 still keeps guaranteed crit rule")
        const projTeamC6Ids = robinTeammateGroup.buffs.find(b => b.id === "robin.cinema_6.sky_bird_destination").effects.map(e => e.stat)
        assert.deepEqual(projTeamC6Ids, ["sharpDmgBonus"], "team C6 projected stats contain ONLY sharpDmgBonus, never critRate")
    }

    // Scoring parity with linked self + linked team buffs (summary & set counts derived from actual discs).
    {
        const fourSet = "zzz_wiki_1907", twoSet = "yunkui_tales"
        const discs = [
            { partition: 1, setId: fourSet, mainStat: { stat: "hpFlat", value: 0 }, subStats: [{ stat: "critRate", value: 12.4 }] },
            { partition: 2, setId: fourSet, mainStat: { stat: "hpFlat", value: 3160 }, subStats: [{ stat: "critDmg", value: 19.2 }] },
            { partition: 3, setId: fourSet, mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "atkPct", value: 8 }] },
            { partition: 4, setId: fourSet, mainStat: { stat: "hpPct", value: 30 }, subStats: [] },
            { partition: 5, setId: twoSet, mainStat: { stat: "etherDmg", value: 30 }, subStats: [] },
            { partition: 6, setId: twoSet, mainStat: { stat: "energyRegen", value: 60 }, subStats: [] },
        ]
        const statIdsLocal = ["hpFlat", "hpPct", "atkPct", "etherDmg", "critRate", "critDmg", "energyRegen"]
        const vals = statIdsLocal.map(s => discs.reduce((sum, d) => sum + (d.mainStat.stat === s ? d.mainStat.value : 0) + (d.subStats ?? []).filter(x => x.stat === s).reduce((a, b) => a + b.value, 0), 0))
        const setCounts = [4, 2], setIds = [fourSet, twoSet], setIndexById = new Map(setIds.map((s, i) => [s, i]))
        const sets = new Map([[fourSet, 4], [twoSet, 2]])
        const summary = new Map(statIdsLocal.map((s, i) => [s, vals[i]]))
        const payload = buildInput({
            combatBuffs: {
                activeBuffIds: ["agent:robin.corePassive", "agent:robin.additionalAbility", "agent:robin.cinema.1", "agent:robin.cinema.2", `driveDisc4pc:${fourSet}.team`],
                runtimeInputs: { "agent:robin.corePassive": { effects: { "robin-core-resonant-aria-dmg": { coverage: 0.5 } } } },
            },
        })
        for (const extraActive of [[], ["robin.core_polyphonic_resonance", "robin.cinema_1.symphonic_blessing"]]) {
            const p = { ...payload, combatBuffs: { ...payload.combatBuffs, activeBuffIds: [...payload.combatBuffs.activeBuffIds, ...extraActive] } }
            const normal = calculateInCombatPanel(catalog, { ...p, driveDiscs: discs })
            const truth = normal.damage.totalFinalDamage
            approx(calculateInCombatPanel(catalog, { ...p, driveDiscs: discs, includeWhiteBox: true }).damage.totalFinalDamage, truth, "Robin 4E whitebox parity")
            const prep = createInCombatPanelCalculator(catalog, p)
            approx(prep.calculate(discs).damage.totalFinalDamage, truth, "Robin 4E prepared parity")
            approx(prep.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, "Robin 4E legacy parity")
            approx(prep.scoreOnlyFromSummary(summary, sets).finalDamage, truth, "Robin 4E compiled parity")
            approx(prep.scoreOnlyFromIndexedSummary(vals, statIdsLocal, setCounts, setIds, setIndexById).finalDamage, truth, "Robin 4E indexed parity")
            const dense = prep.compileDensePanelScoreTarget({ statIds: statIdsLocal, setIds, setIndexById })
            if (dense) approx(dense.scoreDense(vals, setCounts).finalDamage, truth, "Robin 4E dense parity")
        }
    }

    // Exhaustive Top 10 (sync + browser runtime + Node Worker) with linked core half-coverage & linked team C1/C2 on Robin/Zhu Yuan.
    {
        const makeReq = (agentId, activeBuffIds, runtimeInputs, events) => ({
            ...smallReq,
            agentId,
            wEngineId: catalog.wEngines.find(w => w.relatedAgentId === agentId)?.id,
            combatBuffs: {
                activeBuffIds: [...new Set([...smallReq.combatBuffs.activeBuffIds.filter(id => String(id).startsWith("driveDisc4pc:")), ...activeBuffIds])],
                runtimeInputs,
            },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...baseSkillLevels }, target: target4E, events },
        })
        const topCases = [
            makeReq("robin", ["agent:robin.corePassive", "agent:robin.additionalAbility", "agent:robin.cinema.1", "agent:robin.cinema.2"], { "agent:robin.corePassive": { effects: { "robin-core-resonant-aria-dmg": { coverage: 0.5 } } } }, [skillEvent("chain", "ultimate_starlight_concerto")]),
            makeReq("zhu_yuan", ["robin.core_polyphonic_resonance", "robin.additional_accent_resonance", "robin.cinema_1.symphonic_blessing", "robin.cinema_2.diligent_effort"], { [TB_ADD]: { effects: { robin_additional_break_atk: { coverage: 0.5 } } }, "robin.cinema_1.symphonic_blessing": { effects: { robin_cinema_1_def_ignore: { coverage: 0.5 } } } }, [{ id: "zy_top", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: moveOf("zhu_yuan") }]),
        ]
        const localBuckets = Array.from({ length: 6 }, (_, i) => smallStore.driveDiscs.filter(d => d.partition === i + 1))
        for (const req of topCases) {
            const all = []
            const walk = (chosen, depth) => {
                if (depth === 6) {
                    all.push({ ids: chosen.map(d => d.id), score: calculateInCombatPanel(catalog, { ...req, driveDiscs: chosen }).damage.totalFinalDamage })
                    return
                }
                for (const d of localBuckets[depth]) walk([...chosen, d], depth + 1)
            }
            walk([], 0)
            all.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
            const check = (res, tag) => {
                assert.equal(res.results.length, 10, `Robin 4E Top10 ${tag} len`)
                res.results.forEach((entry, i) => {
                    assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), all[i].ids, `Robin 4E Top10 ${tag} rank ${i + 1} ids`)
                    approx(entry.score, all[i].score, `Robin 4E Top10 ${tag} rank ${i + 1} score`)
                })
            }
            check(optimizeDriveDiscs(catalog, smallStore, req), "sync")
            check(await createDriveDiscOptimizerRuntime().optimizeDriveDiscsAsync(catalog, smallStore, req), "browser-runtime")
            check(await optimizeDriveDiscsAsync(catalog, smallStore, { ...req, settings: { ...req.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 } }), "node-worker")
        }
    }

    // Reverse-reference checks on linked mechanisms/templates (e.g. core mechanism referenced by self & team consumers).
    {
        const brokenRobin = structuredClone(rawRobin)
        brokenRobin.combatBuffs.sharedMechanisms = brokenRobin.combatBuffs.sharedMechanisms.filter(m => m.id !== "resonant_aria_dmg")
        assert.ok(sharedMechanismCatalogReferenceIssues(rawAgentsDoc.agents.map(a => a.id === "robin" ? brokenRobin : a), rawBuffsDoc.teammates).length > 0, "deleting linked resonant_aria_dmg mechanism rejected")
        const badLink = structuredClone(rawRobin)
        badLink.combatBuffs.corePassive.effectIds.unknownTpl = "x"
        assert.equal(validateMaintenanceItem("agents", badLink, ctxR).ok, false, "unknown effectIds template key on Robin linked core rejected")
        // Zhao core inline & independent contract stays intact (verified also in shared-mechanism test).
    }
}

// 8. HP-scaled bonus on Resonant Chime: data contract, L1-16 scaling, C6 x2, target isolation, toggles without residue,
//    HP delta oracle, count scaling, whiteBox/scoring parity and maintenance/runtime save roundtrip.
{
    const { materializeSelfMechanismSkillBuff, projectAgentSelfMechanismBuffs } = await import("../core/sharedMechanism.js")
    const { normalizeRuntimeForBuff } = await import("../core/shared-combat.js")

    const HP_BUFF = "agent:robin.skill.resonant_chime_hp_bonus"
    const HP_EFF = "robin-skill-resonant-chime-hp-damage"
    const diskRobin = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8")).agents.find(a => a.id === "robin")
    const diskSkillBuff = diskRobin.combatBuffs.skillBuffs.find(buff => buff.id === "resonant_chime_hp_bonus")
    const rawSkillBuff = agent.combatBuffs.skillBuffs.find(buff => buff.id === "resonant_chime_hp_bonus")
    assert.ok(diskSkillBuff && rawSkillBuff, "resonant_chime_hp_bonus skillBuff exists on disk and projected catalog")
    assert.equal(diskSkillBuff.defaultChecked, true, "HP bonus skillBuff is default-on")
    assert.equal(diskSkillBuff.scope, "inCombat")
    assert.deepEqual(diskSkillBuff.effects, [])
    assert.deepEqual(diskSkillBuff.buffModifiers, [])
    assert.deepEqual(diskSkillBuff.mechanismRef, { mechanismId: "resonant_chime_hp_bonus" })
    assert.deepEqual(diskSkillBuff.effectIds, { resonant_chime_hp_damage: HP_EFF })
    assert.deepEqual(diskSkillBuff.sourceSkillRef, { agentSkillId: "robin", categoryId: "special", moveId: "ex_special_resonant_chime" })

    const mechanism = agent.combatBuffs.sharedMechanisms.find(item => item.id === "resonant_chime_hp_bonus")
    assert.ok(mechanism, "resonant_chime_hp_bonus shared mechanism exists")
    assert.deepEqual(mechanism.skillScaling, {
        categoryId: "special",
        parameters: { rate: Array.from({ length: 16 }, (_, i) => 44 + 8 * (i + 1)) },
    })
    assert.equal(mechanism.effects.length, 1)
    const tplRule = mechanism.effects[0]
    assert.equal(tplRule.type, "fixed")
    assert.equal(tplRule.stat, "hpDamageMultiplier")
    assert.equal(tplRule.mode, "flat")
    assert.equal(tplRule.value, 140, "template value matches L12 rate 140")
    assert.equal(tplRule.skillScalingField, "rate")
    assert.deepEqual(tplRule.target, {
        kind: "skill",
        skillTargets: [{
            kind: "specific",
            agentSkillId: "robin",
            categoryId: "special",
            skillType: "special",
            moveId: "ex_special_resonant_chime",
            rowId: "damage",
        }],
    })

    for (const level of [1, 12, 16]) {
        const mat = materializeSelfMechanismSkillBuff(rawSkillBuff, { special: level })
        assert.equal(mat.name.zhCN, `震律齐鸣生命附伤（${level}级）`)
        assert.equal(mat.effects[0].value, 44 + 8 * level)
    }

    const c6Buff = agent.combatBuffs.cinemaBuffs.find(buff => buff.cinemaLevel === 6)
    assert.equal(c6Buff.buffModifiers.length, 1)
    assert.deepEqual(c6Buff.buffModifiers[0].targetBuffIds, [HP_BUFF])
    assert.deepEqual(c6Buff.buffModifiers[0].targetEffectIds, [HP_EFF])
    assert.equal(c6Buff.buffModifiers[0].operation, "multiplyResolvedValue")
    assert.equal(c6Buff.buffModifiers[0].factor, 2)
    assert.deepEqual(c6Buff.effects.map(e => [e.id, e.stat, e.value]), [
        ["robin-c6-ex-special-guaranteed-crit", "critRate", 100],
        ["robin-c6-sharp-dmg", "sharpDmgBonus", 15],
    ], "C6 original guaranteed-crit and sharpDmg rules unchanged")

    const hpTarget = {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 20, ether: 20, fire: 0, ice: 0, electric: 0, wind: 0 },
    }
    const defMult0 = 794 / (794 + 952.8)
    const defMultC1 = 794 / (794 + 952.8 * 0.8)
    const chimeRowValues = moveRow("special", "ex_special_resonant_chime", "damage").values
    const cleanRawRobin = cleanMaintenanceItem("agents", structuredClone(diskRobin), catalog)
    assert.deepEqual(cleanRawRobin.defaultCalculationConfig, agent.defaultCalculationConfig, "maintenance clean preserves defaultCalculationConfig")
    assert.deepEqual(cleanRawRobin.combatBuffs.skillBuffs.find(b => b.id === "resonant_chime_hp_bonus"), diskSkillBuff, "maintenance clean preserves HP skillBuff")
    assert.deepEqual(cleanRawRobin.combatBuffs.sharedMechanisms.find(m => m.id === "resonant_chime_hp_bonus"), mechanism, "maintenance clean preserves HP sharedMechanism")
    assert.deepEqual(cleanRawRobin.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6).buffModifiers, c6Buff.buffModifiers, "maintenance clean preserves C6 buffModifiers")

    // L1..16 x C0 / C4 / C6 independent hand calculations on default config and count=3 scaling
    for (let level = 1; level <= 16; level++) {
        const baseRate = 44 + 8 * level
        for (const [cinema, extraBuffs, dmgMult, critMult, defMult, resMult] of [
            [0, [], 1.37, 1.025, defMult0, 0.8],
            [4, ["agent:robin.cinema.4"], 1.47, 1.025, defMult0, 0.8],
            [6, ["agent:robin.cinema.1", "agent:robin.cinema.2", "agent:robin.cinema.4", "agent:robin.cinema.6"], 1.47, 1.5, defMultC1, 0.95],
        ]) {
            const ratio = (baseRate / 100) * (cinema >= 6 ? 2 : 1)
            const activeBuffIds = [...defaultActiveBuffIds, ...extraBuffs]
            const events = [{ ...skillEvent("special", "ex_special_resonant_chime", "damage", { stunned: false }), count: 3 }]
            const res = calc({
                cinemaLevel: cinema,
                target: hpTarget,
                damage: { target: hpTarget, skillLevelsByCategory: { ...baseSkillLevels, special: level }, events },
                combatBuffs: { activeBuffIds, runtimeInputs: {} },
                includeWhiteBox: true,
            })
            const inHp = res.inCombat.panel.hp
            approx(inHp, 12956, `C${cinema} L${level} inCombatHp`)
            approx(res.inCombat.panel.atk, 1463, `C${cinema} L${level} ATK`)
            const ev = res.damage.events[0]
            approx(ev.multipliers.hpDamageMultiplier, ratio, `C${cinema} L${level} multipliers.hpDamageMultiplier`)
            approx(ev.multipliers.additionalHpDamage ?? ev.additionalHpDamage, inHp * ratio, `C${cinema} L${level} additionalHpDamage`)
            approx(ev.singleDamage, (1463 * (chimeRowValues[level - 1] / 100) + inHp * ratio) * dmgMult * critMult * defMult * resMult * 1.0, `C${cinema} L${level} singleDamage hand calc`)
            approx(ev.finalDamage, ev.singleDamage * 3, `C${cinema} L${level} count=3 scales HP term once per cast`)
            approx(ev.whiteBoxRows.find(row => row.label === "最终伤害").value, ev.finalDamage, `C${cinema} L${level} whiteBox present`)
        }
    }

    // Positive vs negative target isolation in one call (normal string harmony, auto special, ult, assist follow-up all excluded)
    {
        const events = [
            skillEvent("special", "ex_special_resonant_chime", "damage", { stunned: false }),
            skillEvent("special", "special_strings_in_harmony", "damage", { stunned: false }),
            skillEvent("special", "special_all_sing_with_me", "damage", { stunned: false }),
            skillEvent("chain", "ultimate_starlight_concerto", "damage", { stunned: true }),
            skillEvent("assist", "assist_followup_perfect_beat", "damage", { stunned: true }),
        ]
        const res = calc({ target: hpTarget, damage: { target: hpTarget, events }, includeWhiteBox: true })
        const inHp = res.inCombat.panel.hp
        approx(res.damage.events[0].multipliers.hpDamageMultiplier, 1.4, "EX special damage row gets HP multiplier 1.4")
        approx(res.damage.events[0].finalDamage, (1463 * 10.361 + inHp * 1.4) * 1.37 * 1.025 * defMult0 * 0.8 * 1.0, "EX special hand calc in mixed matrix")
        for (const [i, mult, stun] of [[1, 2.808, 1.0], [2, 3.386, 1.0], [3, 45.646, 1.5], [4, 3.185, 1.5]]) {
            approx(res.damage.events[i].multipliers.hpDamageMultiplier, 0, `excluded move #${i} has 0 hpDamageMultiplier`)
            approx(res.damage.events[i].multipliers.additionalHpDamage ?? res.damage.events[i].additionalHpDamage, 0, `excluded move #${i} has 0 additionalHpDamage`)
            approx(res.damage.events[i].finalDamage, 1463 * mult * 1.37 * 1.025 * defMult0 * 0.8 * stun, `excluded move #${i} pure ATK hand calc`)
        }
    }

    // C6 toggle-off / runtime enabled:false / coverage 0 & 0.5 must leave zero residue of C6 x2
    {
        const cinemaBuffs = ["agent:robin.cinema.1", "agent:robin.cinema.2", "agent:robin.cinema.4", "agent:robin.cinema.6"]
        const baseIds = [...defaultActiveBuffIds.filter(id => id !== HP_BUFF), ...cinemaBuffs]
        const ev = [skillEvent("special", "ex_special_resonant_chime", "damage", { stunned: false })]
        const pureBase = (atkPart) => {
            const r = calc({ cinemaLevel: 6, target: hpTarget, combatBuffs: { activeBuffIds: baseIds, runtimeInputs: {} }, damage: { target: hpTarget, events: ev } })
            approx(r.damage.events[0].multipliers.hpDamageMultiplier, 0, "HP buff switch off at C6 -> hpDamageMultiplier 0")
            approx(r.damage.events[0].finalDamage, atkPart * 1.47 * 1.5 * defMultC1 * 0.95 * 1.0, "HP buff switch off at C6 -> pure ATK damage with no C6 x2 residue")
            return r.damage.events[0].finalDamage
        }
        const offTotal = pureBase(1463 * 10.361)
        const offByRuleToggle = calc({
            cinemaLevel: 6,
            target: hpTarget,
            combatBuffs: { activeBuffIds: [...baseIds, HP_BUFF], runtimeInputs: { [HP_BUFF]: { effects: { [HP_EFF]: { enabled: false } } } } },
            damage: { target: hpTarget, events: ev },
        })
        approx(offByRuleToggle.damage.totalFinalDamage, offTotal, "rule enabled:false equals buff switch off at C6")
        const offByCoverage = calc({
            cinemaLevel: 6,
            target: hpTarget,
            combatBuffs: { activeBuffIds: [...baseIds, HP_BUFF], runtimeInputs: { [HP_BUFF]: { effects: { [HP_EFF]: { coverage: 0 } } } } },
            damage: { target: hpTarget, events: ev },
        })
        approx(offByCoverage.damage.totalFinalDamage, offTotal, "coverage 0 equals buff switch off at C6")

        const halfCoverage = calc({
            cinemaLevel: 6,
            target: hpTarget,
            combatBuffs: { activeBuffIds: [...baseIds, HP_BUFF], runtimeInputs: { [HP_BUFF]: { effects: { [HP_EFF]: { coverage: 0.5 } } } } },
            damage: { target: hpTarget, events: ev },
        })
        approx(halfCoverage.damage.events[0].multipliers.hpDamageMultiplier, 1.4, "C6 factor 2 with 50% coverage yields net 1.4 HP multiplier")
        const inHp = halfCoverage.inCombat.panel.hp
        approx(halfCoverage.damage.events[0].finalDamage, (1463 * 10.361 + inHp * 1.4) * 1.47 * 1.5 * defMultC1 * 0.95 * 1.0, "half coverage hand calc")

        // Stunned=true shares stun multiplier on ATK and HP parts (default is non-stunned)
        const stunnedRes = calc({
            target: hpTarget,
            combatBuffs: { activeBuffIds: defaultActiveBuffIds, runtimeInputs: {} },
            damage: { target: hpTarget, events: [skillEvent("special", "ex_special_resonant_chime", "damage", { stunned: true })] },
        })
        approx(stunnedRes.damage.events[0].multipliers.stun, 1.5, "stunned event stun mult = 1.5")
        approx(stunnedRes.damage.events[0].finalDamage, (1463 * 10.361 + stunnedRes.inCombat.panel.hp * 1.4) * 1.37 * 1.025 * defMult0 * 0.8 * 1.5, "HP term also multiplies by stun 1.5 when stunned")

        // Runtime input normalization (workbench save/reload) + JSON serialize roundtrip preserve toggles
        const projected = projectAgentSelfMechanismBuffs(agent).combatBuffs.skillBuffs.find(b => b.id === "resonant_chime_hp_bonus")
        const rawRt = { effects: { [HP_EFF]: { coverage: 0 } } }
        const normalizedRt = normalizeRuntimeForBuff(projected, rawRt)
        approx(normalizedRt.effects[HP_EFF].coverage, 0, "normalizeRuntimeForBuff preserves coverage 0")
        approx(normalizeRuntimeForBuff(projected, { effects: { [HP_EFF]: { coverage: 0.5 } } }).effects[HP_EFF].coverage, 0.5, "normalizeRuntimeForBuff preserves coverage 0.5")
        const savedPayload = JSON.parse(JSON.stringify(buildInput({
            cinemaLevel: 6,
            target: hpTarget,
            combatBuffs: { activeBuffIds: [...baseIds, HP_BUFF], runtimeInputs: { [HP_BUFF]: normalizedRt } },
            damage: { target: hpTarget, events: ev },
        })))
        const reloaded = calc(savedPayload)
        approx(reloaded.damage.totalFinalDamage, offTotal, "reloaded normalized runtimeInputs with coverage 0 still suppresses C6 x2 HP bonus with zero residue")
    }

    // HP increase comparison: +2200 / +10000 flat HP on slot 1 (no set bonus) raises HP damage but leaves pure ATK damage unchanged
    for (const [cinema, extraBuffs] of [[0, []], [6, ["agent:robin.cinema.1", "agent:robin.cinema.2", "agent:robin.cinema.4", "agent:robin.cinema.6"]]]) {
        const ratio = cinema >= 6 ? 2.8 : 1.4
        const baseIds = [...defaultActiveBuffIds, ...extraBuffs]
        const ev = [skillEvent("special", "ex_special_resonant_chime", "damage", { stunned: false })]
        for (const hpFlat of [0, 2200, 10000]) {
            const driveDiscs = hpFlat > 0 ? [{ setId: "none", partition: 1, mainStat: { stat: "hpFlat", value: hpFlat } }] : []
            const on = calc({ cinemaLevel: cinema, driveDiscs, target: hpTarget, combatBuffs: { activeBuffIds: baseIds, runtimeInputs: {} }, damage: { target: hpTarget, events: ev } })
            const off = calc({ cinemaLevel: cinema, driveDiscs, target: hpTarget, combatBuffs: { activeBuffIds: baseIds.filter(id => id !== HP_BUFF), runtimeInputs: {} }, damage: { target: hpTarget, events: ev } })
            const expectedOutHp = 12956 + hpFlat
            approx(on.outOfCombat.panel.hp, expectedOutHp, `HP disc ${hpFlat} C${cinema} outHp`)
            approx(on.inCombat.panel.hp, expectedOutHp, `HP disc ${hpFlat} C${cinema} inHp`)
            approx(on.inCombat.panel.atk, off.inCombat.panel.atk, "HP disc does not change ATK")
            approx(on.damage.events[0].multipliers.hpDamageMultiplier, ratio, "HP disc does not change HP multiplier")
            approx(on.damage.events[0].multipliers.additionalHpDamage ?? on.damage.events[0].additionalHpDamage, expectedOutHp * ratio, "additionalHpDamage scales linearly with inCombat HP")
            const offDmgMult = on.damage.events[0].multipliers.dmg
            approx(off.damage.events[0].finalDamage, (1463 * 10.361) * offDmgMult * off.damage.events[0].multipliers.crit * off.damage.events[0].multipliers.defense * off.damage.events[0].multipliers.resistance * 1.0, "HP-off damage ignores HP increase (pure ATK control)")
            approx(on.damage.events[0].finalDamage - off.damage.events[0].finalDamage, expectedOutHp * ratio * offDmgMult * on.damage.events[0].multipliers.crit * on.damage.events[0].multipliers.defense * on.damage.events[0].multipliers.resistance, "HP bonus delta = inCombatHp * ratio * shared multipliers")
        }
    }

    // Scoring parity with HP buff toggled off at runtime via enabled:false (ensures scoring respects switch without residue)
    {
        const payload = buildInput({
            combatBuffs: {
                activeBuffIds: [...defaultActiveBuffIds, "agent:robin.cinema.4", "agent:robin.cinema.6"],
                runtimeInputs: { [HP_BUFF]: { effects: { [HP_EFF]: { enabled: false } } } },
            },
        })
        const discs = [
            { setId: "zzz_wiki_1907", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } },
            { setId: "zzz_wiki_1907", partition: 4, mainStat: { stat: "hpPct", value: 30 } },
        ]
        const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs }).damage.totalFinalDamage
        approx(calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true }).damage.totalFinalDamage, normal, "HP enabled:false whiteBox parity")
        approx(createInCombatPanelCalculator(catalog, payload).calculate(discs).damage.totalFinalDamage, normal, "HP enabled:false prepared parity")
    }
}

console.log("Robin: 14 moves/33 rows source check, teammate icon & exclusions, Core none-F HP%/ATK & Guardian Aria 1.25x, C1/C2/C4/C6 guaranteed crit isolation & sharpDmgBonus & followUp tags, EX Special HP-scaled bonus L1-16 & C6 x2 no-residue toggles & target isolation (incl. normal strings_in_harmony) & HP delta & save roundtrip, whiteBox rows, Starry Melody R1/R5, anti-double-dip, non-stunned single EX Special default & scoring paths (incl. dense/objectiveScalar/combinedScalar with HP bonus on/off), and exhaustive/Node Worker/minimums.hp=26000 passed")
