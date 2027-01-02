import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    buildMeta,
    calculateInCombatPanel,
    calculateOutOfCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
    materializeWEngineForModificationLevel,
} from "../backend/calculator.js"
import { optimizeDriveDiscs } from "../backend/driveDiscOptimizer.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import {
    defaultWEngineIdForAgent,
    defaultRuntimeForBuff,
    materializeWEngineForModificationLevel as materializeFrontendWEngine,
    runtimeStackGroups,
    storedEffectRulesText,
} from "../core/shared-combat.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)

function clone(value) {
    return JSON.parse(JSON.stringify(value))
}

function cloneCatalog(value) {
    const next = clone(value)
    delete next.agentsMap
    delete next.wEnginesMap
    delete next.driveDiscSetsMap
    delete next.combatBuffsMap
    delete next.agentSkillsMap
    delete next.agentSkillsByAgentMap
    delete next.anomalyEffectsMap
    delete next.disorderEffectsMap
    return next
}

function approx(actual, expected, message) {
    assert.ok(
        Math.abs(Number(actual) - expected) < 1e-9,
        `${message}: expected ${expected}, got ${actual}`,
    )
}

function wEngine(id, sourceCatalog = catalog) {
    return sourceCatalog.wEngines.find(item => item.id === id)
}

function effectRulesFor(engine, part) {
    return engine.effect?.[part]?.effects ?? []
}

function rule(engineId, part, ruleId) {
    return effectRulesFor(wEngine(engineId), part).find(item => item.id === ruleId)
}

const expectedModificationValues = {
    "demara_battery_mark_ii:selfBuff:effect_q4n8v2k1:value": [15, 17.5, 20, 22, 24],
    "cloudcleave_radiance:selfBuff:effect_r6m2c8tw:value": [20, 22, 24, 26, 28],
    "cloudcleave_radiance:selfBuff:effect_v9k5n1qp:value": [25, 28.7, 32.5, 36.2, 40],
    "cloudcleave_radiance:selfBuff:effect_b3x7d4la:value": [25, 28.7, 32.5, 36.2, 40],
    "hailfall_star_palace:selfBuff:effect_hailfall_crit_dmg:value": [50, 57, 65, 72, 80],
    "hailfall_star_palace:selfBuff:effect_hailfall_ice_dmg:valuePerStack": [20, 23, 26, 29, 32],
    "tenfold_starforge:selfBuff:effect_tenfold_anomaly_mastery:value": [60, 69, 78, 87, 96],
    "tenfold_starforge:selfBuff:effect_tenfold_physical_dmg:valuePerStack": [20, 23, 26, 29, 32],
    "zzz_wiki_1826:teamBuff:effect_wiki_1826_team_dmg:valuePerStack": [12.5, 14.3, 16.1, 17.9, 20],
    "zzz_wiki_1826:teamBuff:effect_wiki_1826_team_atk:value": [10, 11.5, 13, 14.5, 16],
    "zzz_wiki_1753:teamBuff:effect_wiki_1753_team_atk:value": [10, 11.5, 13, 14.5, 16],
    "zzz_wiki_1753:teamBuff:effect_wiki_1753_team_hp:value": [10, 11.5, 13, 14.5, 16],
    "zzz_wiki_1753:teamBuff:effect_wiki_1753_team_crit_dmg:value": [30, 34.5, 39, 43.5, 48],
    "zzz_wiki_1689:teamBuff:effect_wiki_1689_team_crit_dmg:value": [30, 34.5, 39, 43.5, 48],
    "zzz_wiki_1243:selfBuff:effect_wiki_1243_self_impact_stack:valuePerStack": [4, 4.6, 5.2, 5.8, 6.4],
    "zzz_wiki_1243:selfBuff:effect_wiki_1243_self_impact_full:value": [8, 9.2, 10.4, 11.6, 12.8],
    "zzz_wiki_1243:teamBuff:effect_wiki_1243_team_def_reduction:value": [25, 28.75, 32.5, 36.25, 40],
    "zzz_wiki_760:selfBuff:effect_wiki_760_self_physical_dmg:valuePerStack": [12, 15, 18, 21, 24],
    "zzz_wiki_951:teamBuff:effect_wiki_951_team_crit_dmg_iceCritDmg:valuePerStack": [1.5, 1.72, 1.95, 2.17, 2.4],
    "zzz_wiki_951:teamBuff:effect_wiki_951_team_crit_dmg_fireCritDmg:valuePerStack": [1.5, 1.72, 1.95, 2.17, 2.4],
    "zzz_wiki_486:teamBuff:effect_wiki_486_team_atk:valuePerStack": [2.5, 2.8, 3.2, 3.6, 4],
    "zzz_wiki_1908:selfBuff:effect_wiki_1908_self_ap:value": [90, 103, 117, 130, 145],
    "zzz_wiki_1908:selfBuff:effect_wiki_1908_self_ap_bonus:value": [60, 69, 78, 87, 96],
    "zzz_wiki_1908:teamBuff:effect_wiki_1908_team_dmg:valuePerStack": [15, 17, 19.5, 21, 24],
    "zzz_wiki_2109:selfBuff:effect_wiki_2109_self_anomaly_proficiency:value": [96, 105, 115, 125, 135],
    "zzz_wiki_2109:selfBuff:effect_wiki_2109_self_anomaly_damage:value": [20, 23, 26, 29, 32],
    "zzz_wiki_2109:teamBuff:effect_wiki_2109_team_damage:value": [30, 34.5, 39, 43.5, 48],
    "zzz_wiki_2162:selfBuff:effect_wiki_2162_self_battle_edge_crit_dmg:valuePerStack": [32, 36.8, 41.6, 46.4, 51.2],
    "zzz_wiki_2162:selfBuff:effect_wiki_2162_self_bone_chill_ice_res_ignore:value": [20, 23, 26, 29, 32],
    "zzz_wiki_2291:selfBuff:effect_wiki_2291_self_crit_rate:value": [8, 9.2, 10.4, 11.6, 12.8],
    "zzz_wiki_2291:selfBuff:effect_wiki_2291_self_low_hp_dmg:value": [15, 17.3, 19.5, 21.8, 24],
    "zzz_wiki_14165:selfBuff:effect_wiki_14165_self_ap:valuePerStack": [30, 35, 39, 44, 48],
    "zzz_wiki_14165:selfBuff:effect_wiki_14165_self_full_dmg:value": [35, 40.3, 45.5, 50.8, 56],
    "zzz_wiki_14165:selfBuff:effect_wiki_14165_self_full_disorder_dmg:value": [15, 17, 20, 22, 24],
}

for (const engine of catalog.wEngines) {
    assert.deepEqual(
        engine.modification,
        { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
        `${engine.id} should expose rank 1-5 metadata`,
    )
}

function assertNoLegacyModificationScaling(value, path = "catalog") {
    if (!value || typeof value !== "object") {
        return
    }
    assert.equal(value.modificationScaling, undefined, `${path} should not use legacy modificationScaling`)
    for (const [key, child] of Object.entries(value)) {
        if (Array.isArray(child)) {
            child.forEach((item, index) => assertNoLegacyModificationScaling(item, `${path}.${key}[${index}]`))
        } else {
            assertNoLegacyModificationScaling(child, `${path}.${key}`)
        }
    }
}

assertNoLegacyModificationScaling(catalog.wEngines, "wEngines")

for (const [key, values] of Object.entries(expectedModificationValues)) {
    const [engineId, part, ruleId, field] = key.split(":")
    const rawRule = rule(engineId, part, ruleId)
    assert.ok(rawRule, `${key} should exist`)
    assert.deepEqual(rawRule.modificationValues?.[field], values, `${key} should store rank values directly`)
    assert.equal(rawRule[field], values[0], `${key} should keep rank 1 as the stored base value`)

    for (let level = 1; level <= 5; level += 1) {
        const materialized = materializeWEngineForModificationLevel(wEngine(engineId), level)
        const scaledRule = effectRulesFor(materialized, part).find(item => item.id === ruleId)
        approx(scaledRule[field], values[level - 1], `${key} level ${level} should use stored rank value`)
        assert.equal(
            scaledRule[field === "value" ? "displayValue" : "displayValuePerStack"],
            values[level - 1],
            `${key} level ${level} should expose the same display value`,
        )
    }
}

assert.equal(wEngine("zzz_wiki_760").relatedAgentId, "jane_doe")
const meta = buildMeta(catalog)
assert.deepEqual(
    ["zzz_wiki_1243", "zzz_wiki_760"].map(id => {
        const item = wEngine(id)
        return [item.id, item.name.zhCN, item.rarity, item.specialty, item.level60.atkBase, item.level60.advancedStat.stat, item.level60.advancedStat.value]
    }),
    [
        ["zzz_wiki_1243", "索魂影眸", "S", "stun", 713, "critRate", 24],
        ["zzz_wiki_760", "淬锋钳刺", "S", "anomaly", 713, "anomalyProficiency", 90],
    ],
    "The two requested official W-Engines should keep their exact level-60 catalog data",
)
assert.match(wEngine("zzz_wiki_1243").effect.description.zhCN, /防御力降低25%\/28\.75%\/32\.5%\/36\.25%\/40%.*魂锁.*额外给装备者的冲击力提升8%\/9\.2%\/10\.4%\/11\.6%\/12\.8%/)
assert.match(wEngine("zzz_wiki_760").effect.description.zhCN, /物理伤害提升12%\/15%\/18%\/21%\/24%.*属性异常积蓄效率提升40%\/50%\/60%\/70%\/80%/)
for (const id of ["zzz_wiki_1689", "zzz_wiki_1243", "zzz_wiki_760"]) {
    assert.ok(
        wEngine(id).sources.includes(`https://baike.mihoyo.com/zzz/wiki/content/${id.replace("zzz_wiki_", "")}/detail?mhy_presentation_style=fullscreen`),
        `${id} should cite its official detail page`,
    )
}
assert.equal(
    catalog.wEngines.filter(item => item.name?.zhCN === "霓虹妄想").length,
    1,
    "The W-Engine catalog should display only one Neon Fantasies entry",
)
assert.deepEqual(wEngine("zzz_wiki_1908").legacyIds, ["neon_fantasies"], "The canonical W-Engine should retain its legacy id")
assert.equal(catalog.wEnginesMap.get("neon_fantasies")?.id, "zzz_wiki_1908", "The legacy W-Engine id should resolve to the canonical entry")
assert.deepEqual(
    meta.wEngines.find(item => item.id === "zzz_wiki_1908")?.legacyIds,
    ["neon_fantasies"],
    "GET /api/meta data should expose legacy W-Engine ids for browser migration",
)
assert.deepEqual(
    meta.wEngines.find(item => item.id === "cloudcleave_radiance")?.modification,
    { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
    "GET /api/meta data should include W-Engine modification metadata",
)
assert.match(
    wEngine("cloudcleave_radiance").effect.description.zhCN,
    /20%\/22%\/24%\/26%\/28%/,
    "Chinese descriptions should use fixed slash-delimited rank values",
)

const armorerRankFragments = {
    zzz_wiki_2188: [
        "暴击率提升25%/27.5%/30%/32.5%/35%",
        "电属性伤害提升15%/17.5%/20%/22.5%/25%",
        "电属性锐化伤害提升10%/11.5%/13%/14.5%/16%",
    ],
    zzz_wiki_2189: [
        "每超出1%暴击率使造成的伤害提升0.48%/0.56%/0.64%/0.72%/0.8%",
        "上限24%/28%/32%/36%/40%",
    ],
    zzz_wiki_2190: ["普通攻击造成的伤害提升18%/21%/24%/27%/30%"],
    zzz_wiki_2200: [
        "防御力提升8%/9%/10%/11%/12%",
        "防御力额外提升8%/9%/10%/11%/12%",
    ],
}
for (const [engineId, fragments] of Object.entries(armorerRankFragments)) {
    const description = wEngine(engineId).effect.description.zhCN
    for (const fragment of fragments) {
        assert.ok(
            description.includes(fragment),
            `${engineId} description should enumerate all five rank values: ${fragment}`,
        )
    }
}
for (const engine of catalog.wEngines) {
    assert.ok(
        !/[0-9]%[-~～]/u.test(engine.effect?.description?.zhCN ?? ""),
        `${engine.id} description should enumerate rank values instead of writing a percent range`,
    )
}

const remielleSignature = wEngine("zzz_wiki_2109")
assert.deepEqual(
    [
        remielleSignature.name.zhCN,
        remielleSignature.rarity,
        remielleSignature.specialty,
        remielleSignature.relatedAgentId,
        remielleSignature.level60.atkBase,
        remielleSignature.level60.advancedStat.stat,
        remielleSignature.level60.advancedStat.value,
        remielleSignature.level60.advancedStat.mode,
    ],
    ["空羽复归之诗", "S", "anomaly", "remielle_dan", 743, "atkPct", 36, "pct"],
    "Remielle's signature W-Engine should keep its exact official level-60 catalog data",
)
assert.equal(remielleSignature.attribute, undefined, "The official entry should not invent a Lumiflux damage bucket for the W-Engine")
assert.equal(remielleSignature.effect.name.zhCN, "失乐园")
assert.equal(remielleSignature.effect.requirement.specialty, "anomaly")
assert.match(remielleSignature.effect.description.zhCN, /异常精通提升96\/105\/115\/125\/135点.*属性异常伤害提升20%\/23%\/26%\/29%\/32%.*伤害提升30%\/34\.5%\/39%\/43\.5%\/48%/)
assert.ok(
    remielleSignature.sources.includes("https://baike.mihoyo.com/zzz/wiki/content/2109/detail?mhy_presentation_style=fullscreen"),
    "Remielle's signature W-Engine should cite its official detail page",
)
assert.equal(
    defaultWEngineIdForAgent(catalog.wEngines, "remielle_dan", ""),
    "zzz_wiki_2109",
    "Remielle should default to her signature W-Engine when no valid saved choice exists",
)

const remielleSignatureAnomalyRule = rule(
    "zzz_wiki_2109",
    "selfBuff",
    "effect_wiki_2109_self_anomaly_damage",
)
assert.deepEqual(
    remielleSignatureAnomalyRule.target,
    { kind: "default" },
    "Default anomalyDamageBonus should keep its settlement-wide scope",
)
assert.equal(remielleSignatureAnomalyRule.condition, "装备者触发[异化]反应")
assert.equal(remielleSignatureAnomalyRule.durationSeconds, 30)
assert.deepEqual(remielleSignatureAnomalyRule.coverage, { default: 1, min: 0, max: 1, step: 0.1 })
assert.equal(remielleSignature.effect.teamBuff.condition, "装备者触发[异化]反应")
assert.equal(remielleSignature.effect.teamBuff.durationSeconds, 30)

function signatureAriaInput(damage) {
    return {
        agentId: "aria",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_2109",
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: ["wEngine:zzz_wiki_2109.self"] },
        damage,
    }
}

function signatureAriaResult(damage) {
    return calculateInCombatPanel(catalog, signatureAriaInput(damage))
}

const signatureAttributeAnomaly = signatureAriaResult({
    selectedEventId: "signature-attribute",
    events: [{
        id: "signature-attribute",
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "corruption",
        count: 1,
        stunned: true,
    }],
}).damage.events[0]
const signatureDisorder = signatureAriaResult({
    selectedEventId: "signature-disorder",
    events: [{
        id: "signature-disorder",
        kind: "anomaly",
        settlementType: "disorder",
        anomalyEffect: "corruption",
        disorderType: "normal",
        elapsedSeconds: 0,
        count: 1,
        stunned: true,
    }],
}).damage.events[0]
const signatureRelease = signatureAriaResult(clone(catalog.agentsMap.get("aria").defaultCalculationConfig)).damage.events[0]
approx(signatureAttributeAnomaly.multipliers.anomalyDamage, 1.2, "Default anomalyDamageBonus should affect Attribute Anomaly")
approx(signatureDisorder.multipliers.anomalyDamage, 1, "Default anomalyDamageBonus should not affect Disorder")
approx(signatureRelease.multipliers.anomalyDamage, 1.2, "Default anomalyDamageBonus should affect Release")

function signatureRemielleInput(level, activeBuffIds) {
    return {
        agentId: "remielle_dan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_2109",
        wEngineModificationLevel: level,
        combatBuffs: { activeBuffIds },
        damage: clone(catalog.agentsMap.get("remielle_dan").defaultCalculationConfig),
    }
}

function signatureRemielleResult(level, activeBuffIds) {
    return calculateInCombatPanel(catalog, signatureRemielleInput(level, activeBuffIds))
}

const signatureRank1Self = signatureRemielleResult(1, ["wEngine:zzz_wiki_2109.self"])
const signatureRank1Full = signatureRemielleResult(1, ["wEngine:zzz_wiki_2109.self", "wEngine:zzz_wiki_2109.team"])
const signatureRank5Full = signatureRemielleResult(5, ["wEngine:zzz_wiki_2109.self", "wEngine:zzz_wiki_2109.team"])
approx(signatureRank1Full.outOfCombat.bonusTotals.atkPct, 0.36, "Signature advanced ATK should be active outside combat")
approx(signatureRank1Full.inCombat.buffTotals.anomalyProficiencyFlat, 96, "Signature rank 1 should grant 96 Anomaly Proficiency")
approx(signatureRank5Full.inCombat.buffTotals.anomalyProficiencyFlat, 135, "Signature rank 5 should grant 135 Anomaly Proficiency")
approx(signatureRank1Full.inCombat.buffTotals.dmgBonus, 0.3, "Signature rank 1 should grant 30% squad damage")
approx(signatureRank5Full.inCombat.buffTotals.dmgBonus, 0.48, "Signature rank 5 should grant 48% squad damage")
approx(signatureRank1Full.damage.events[0].multipliers.luminescenceDamage, 1.2, "Default anomalyDamageBonus should affect Luminescence")
approx(signatureRank5Full.damage.events[0].multipliers.luminescenceDamage, 1.32, "Signature rank 5 should scale Luminescence damage bonus")
approx(
    signatureRank1Full.damage.finalDamage,
    signatureRank1Self.damage.finalDamage,
    "Generic squad damage should remain separate from the Luminescence Attribute Anomaly multiplier",
)

function assertSignatureScorePathParity(label, input) {
    const calculator = createInCombatPanelCalculator(catalog, input)
    const full = calculator.calculate([], { round: false })
    const expected = full.damage.totalFinalDamage ?? full.damage.finalDamage
    const compiled = calculator.scoreOnlyFromSummary(new Map(), new Map())
    const legacy = calculator.scoreOnlyFromSummaryLegacy(new Map(), new Map())
    const dense = calculator.compileDensePanelScoreTarget({
        statIds: [],
        setIds: [],
        setIndexById: new Map(),
    })
    assert.ok(dense, `${label} should compile a dense signature W-Engine target`)
    const denseSummary = dense.scoreDense(new Float64Array(), new Int16Array())
    const fixedSummary = dense.compileForSetCounts(new Int16Array()).scoreScalar(new Float64Array())
    for (const [pathLabel, result] of [
        ["compiled", compiled],
        ["legacy summary", legacy],
        ["dense", denseSummary],
        ["fixed", fixedSummary],
    ]) {
        approx(result.finalDamage, expected, `${label} ${pathLabel} score should equal the full calculation`)
    }
}

assertSignatureScorePathParity(
    "Release",
    signatureAriaInput(clone(catalog.agentsMap.get("aria").defaultCalculationConfig)),
)
assertSignatureScorePathParity(
    "Luminescence",
    signatureRemielleInput(1, ["wEngine:zzz_wiki_2109.self"]),
)

const velinaSignature = wEngine("zzz_wiki_2030")
assert.deepEqual(
    runtimeStackGroups(velinaSignature.effect.selfBuff).map(group => group.ruleIds),
    [["effect_wiki_2030_wind_corrosion_damage", "effect_wiki_2030_turbulence_damage"]],
    "Wind Corrosion and Turbulence should share one signature stack control",
)

function velinaSignatureInput(level, stacks, agentId = "velina", settlementType = "attribute", team = false) {
    return {
        agentId,
        coreSkillLevel: "none",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_2030",
        wEngineModificationLevel: level,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: ["wEngine:zzz_wiki_2030.self", ...(team ? ["wEngine:zzz_wiki_2030.team"] : [])],
            runtimeInputs: {
                "wEngine:zzz_wiki_2030.self": {
                    effects: { effect_wiki_2030_wind_corrosion_damage: { stacks } },
                },
            },
        },
        damage: {
            selectedEventId: "signature-anomaly",
            events: [{
                id: "signature-anomaly",
                kind: "anomaly",
                settlementType,
                anomalyEffect: agentId === "velina" ? "wind_corrosion" : settlementType === "disorder" ? "burn" : "assault",
                elapsedSeconds: 0,
                count: 1,
                stunned: false,
            }],
        },
    }
}

for (let level = 1; level <= 5; level += 1) {
    const engine = materializeFrontendWEngine(velinaSignature, level)
    const preview = storedEffectRulesText(engine.effect.selfBuff, defaultRuntimeForBuff(engine.effect.selfBuff), meta)
    assert.ok(preview.includes(`+${60 + level * 10}`), "Signature preview should show the rank-specific Anomaly Proficiency")
    assert.ok(preview.includes("风化") && preview.includes("乱流"), "Signature preview should expose both exact anomaly targets")
    for (const stacks of [0, 1, 2]) {
        const expectedBonus = 1 + stacks * (6 + level) / 100
        const wind = calculateInCombatPanel(catalog, velinaSignatureInput(level, stacks))
        approx(wind.inCombat.buffTotals.anomalyProficiencyFlat, 60 + level * 10, "Unconditional Anomaly Proficiency should survive zero stacks")
        approx(wind.damage.events[0].multipliers.anomalyDamage, expectedBonus, "Wind Corrosion should receive the stacked bonus")
        const turbulence = calculateInCombatPanel(catalog, velinaSignatureInput(level, stacks, "alice_thymefield", "turbulence"))
        approx(turbulence.damage.events[0].multipliers.anomalyDamage, expectedBonus, "Turbulence should use the shared stack value")
        for (const settlement of ["attribute", "disorder"]) {
            const other = calculateInCombatPanel(catalog, velinaSignatureInput(level, stacks, "alice_thymefield", settlement))
            approx(other.damage.events[0].multipliers.anomalyDamage, 1, "Signature bonus should not leak into other anomalies or Disorder")
        }
    }
}
const velinaSignatureFull = calculateInCombatPanel(catalog, velinaSignatureInput(1, 2, "velina", "attribute", true))
approx(velinaSignatureFull.inCombat.buffTotals.anomalyProficiencyFlat, 130, "Rank 1 self and team effects should grant 70 + 60 Anomaly Proficiency exactly once")
const wrongSpecialty = velinaSignatureInput(5, 2, "anby_demara")
wrongSpecialty.damage.events = [{ id: "signature-anomaly", kind: "direct", damageElement: "electric", skillMultiplier: 100 }]
approx(calculateInCombatPanel(catalog, wrongSpecialty).inCombat.buffTotals.anomalyProficiencyFlat, 0, "Non-Anomaly wearers should not receive the signature passive")
assertSignatureScorePathParity("Signature Wind Corrosion", velinaSignatureInput(5, 2))
assertSignatureScorePathParity("Signature Turbulence", velinaSignatureInput(5, 2, "alice_thymefield", "turbulence"))

const sigridSignature = wEngine("zzz_wiki_2162")
assert.deepEqual(
    [
        sigridSignature.name.zhCN,
        sigridSignature.rarity,
        sigridSignature.specialty,
        sigridSignature.relatedAgentId,
        sigridSignature.level60.atkBase,
        sigridSignature.level60.advancedStat.stat,
        sigridSignature.level60.advancedStat.value,
        sigridSignature.level60.advancedStat.mode,
    ],
    ["骁骑礼赞", "S", "attack", "sigrid", 713, "critDmg", 48, "flat"],
    "Sigrid's signature W-Engine should keep its exact official level-60 catalog data",
)
assert.equal(sigridSignature.effect.name.zhCN, "骑士仪典")
assert.match(sigridSignature.effect.description.zhCN, /32%\/36\.8%\/41\.6%\/46\.4%\/51\.2%.*25秒.*最多叠加2层.*20%\/23%\/26%\/29%\/32%冰属性伤害抗性/)
assert.ok(
    sigridSignature.sources.includes("https://baike.mihoyo.com/zzz/wiki/content/2162/detail?mhy_presentation_style=fullscreen"),
    "Sigrid's signature W-Engine should cite its official detail page",
)
assert.equal(
    defaultWEngineIdForAgent(catalog.wEngines, "sigrid", ""),
    "zzz_wiki_2162",
    "Sigrid should default to her signature W-Engine when no valid saved choice exists",
)

const sigridSignatureStackGroups = runtimeStackGroups(sigridSignature.effect.selfBuff)
assert.deepEqual(
    sigridSignatureStackGroups.map(group => group.ruleIds),
    [[
        "effect_wiki_2162_self_battle_edge_crit_dmg",
        "effect_wiki_2162_self_bone_chill_ice_res_ignore",
    ]],
    "Battle Edge CRIT DMG and Bone Chill Ice RES Ignore should share one stack control",
)
const sigridSignatureRank2 = materializeFrontendWEngine(sigridSignature, 2)
assert.equal(
    storedEffectRulesText(
        sigridSignatureRank2.effect.selfBuff,
        defaultRuntimeForBuff(sigridSignatureRank2.effect.selfBuff),
        meta,
    ),
    "暴击伤害% +73.6%（2/2 层），冰抗性无视% +23%（2/2 层）",
    "Sigrid signature preview should show the active full-stack Bone Chill value",
)

function sigridSignatureResult(level, stacks = undefined, agentId = "sigrid") {
    const runtimeInputs = stacks === undefined
        ? {}
        : {
            "wEngine:zzz_wiki_2162.self": {
                effects: {
                    effect_wiki_2162_self_battle_edge_crit_dmg: { stacks },
                },
            },
        }
    return calculateInCombatPanel(catalog, {
        agentId,
        coreSkillLevel: "none",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_2162",
        wEngineModificationLevel: level,
        combatBuffs: {
            activeBuffIds: ["wEngine:zzz_wiki_2162.self"],
            runtimeInputs,
        },
        damage: {
            selectedEventId: "signature-ice-hit",
            events: [{
                id: "signature-ice-hit",
                kind: "direct",
                damageElement: "ice",
                skillMultiplier: 100,
                critMode: "crit",
                stunned: false,
            }],
        },
    })
}

const sigridSignatureRank1Default = sigridSignatureResult(1)
const sigridSignatureRank5Default = sigridSignatureResult(5)
const sigridSignatureRank1Zero = sigridSignatureResult(1, 0)
const sigridSignatureRank1One = sigridSignatureResult(1, 1)
const sigridSignatureCrossSpecialty = sigridSignatureResult(5, 2, "anby_demara")
approx(sigridSignatureRank1Default.outOfCombat.bonusTotals.critDmg, 0.48, "Signature advanced CRIT DMG should apply outside combat")
approx(sigridSignatureRank1Default.inCombat.buffTotals.critDmg, 0.64, "Signature rank 1 should default to two 32% Battle Edge stacks")
approx(sigridSignatureRank1Default.inCombat.buffTotals.iceResIgnore, 0.2, "Signature rank 1 Bone Chill should ignore 20% Ice RES at two stacks")
approx(sigridSignatureRank1Default.damage.targetBreakdown.resIgnore, 0.2, "Bone Chill should enter the Ice damage resistance multiplier")
approx(sigridSignatureRank5Default.inCombat.buffTotals.critDmg, 1.024, "Signature rank 5 should grant two 51.2% Battle Edge stacks")
approx(sigridSignatureRank5Default.inCombat.buffTotals.iceResIgnore, 0.32, "Signature rank 5 Bone Chill should ignore 32% Ice RES at two stacks")
approx(sigridSignatureRank1Zero.inCombat.buffTotals.critDmg, 0, "Zero Battle Edge stacks should grant no CRIT DMG")
approx(sigridSignatureRank1Zero.inCombat.buffTotals.iceResIgnore, 0, "Zero Battle Edge stacks should not activate Bone Chill")
approx(sigridSignatureRank1One.inCombat.buffTotals.critDmg, 0.32, "One Battle Edge stack should grant one CRIT DMG stack")
approx(sigridSignatureRank1One.inCombat.buffTotals.iceResIgnore, 0, "One Battle Edge stack should not activate Bone Chill")
approx(sigridSignatureRank1One.damage.targetBreakdown.resIgnore, 0, "One Battle Edge stack should not alter the Ice resistance multiplier")
approx(sigridSignatureCrossSpecialty.inCombat.buffTotals.critDmg, 0, "Non-Attack wearers should not receive Battle Edge")
approx(sigridSignatureCrossSpecialty.inCombat.buffTotals.iceResIgnore, 0, "Non-Attack wearers should not receive Bone Chill")

const cloudcleaveRank2 = materializeFrontendWEngine(wEngine("cloudcleave_radiance"), 2)
assert.equal(
    storedEffectRulesText(cloudcleaveRank2.effect.selfBuff, defaultRuntimeForBuff(cloudcleaveRank2.effect.selfBuff), meta),
    "物理抗性无视% +22%，通用伤害加成% +28.7%，暴击伤害% +28.7%",
    "Frontend buff previews should use official rounded display values",
)

const yeInput = {
    ...catalog.examples.yeShunguang.input,
    wEngineId: "cloudcleave_radiance",
    combatBuffs: {
        activeBuffIds: ["wEngine:cloudcleave_radiance.self"],
    },
}
const cloudRank1 = createInCombatPanelCalculator(catalog, {
    ...yeInput,
    wEngineModificationLevel: 1,
}).calculate(yeInput.driveDiscs, { round: false })
const cloudRank3 = createInCombatPanelCalculator(catalog, {
    ...yeInput,
    wEngineModificationLevel: 3,
}).calculate(yeInput.driveDiscs, { round: false })
const cloudRank4 = createInCombatPanelCalculator(catalog, {
    ...yeInput,
    wEngineModificationLevel: 4,
}).calculate(yeInput.driveDiscs, { round: false })
approx(cloudRank1.inCombat.buffTotals.physicalResIgnore, 0.2, "Cloudcleave rank 1 should keep old RES ignore")
approx(cloudRank3.inCombat.buffTotals.physicalResIgnore, 0.24, "Cloudcleave rank 3 should use exact RES ignore")
approx(cloudRank3.inCombat.buffTotals.dmgBonus, 0.325, "Cloudcleave rank 3 should use exact damage bonus")
approx(cloudRank3.inCombat.buffTotals.critDmg, cloudRank1.inCombat.buffTotals.critDmg + 0.075, "Cloudcleave rank 3 CRIT DMG should use stored rank value")
approx(cloudRank4.inCombat.buffTotals.dmgBonus, 0.362, "Cloudcleave rank 4 should use 36.2% instead of an equal-step 36.25%")
assert.equal(
    cloudRank3.inCombat.activeEffects[0].effects.find(item => item.id === "effect_v9k5n1qp").displayValue,
    32.5,
    "Active W-Engine effects should retain official display values alongside exact calculation values",
)

const cloudNoBuffRank1 = createInCombatPanelCalculator(catalog, {
    ...yeInput,
    combatBuffs: { activeBuffIds: [] },
    wEngineModificationLevel: 1,
}).calculate(yeInput.driveDiscs, { round: false })
const cloudNoBuffRank5 = createInCombatPanelCalculator(catalog, {
    ...yeInput,
    combatBuffs: { activeBuffIds: [] },
    wEngineModificationLevel: 5,
}).calculate(yeInput.driveDiscs, { round: false })
assert.deepEqual(cloudNoBuffRank5.inCombat.panel, cloudNoBuffRank1.inCombat.panel, "Rank should not affect calculation when W-Engine Buffs are inactive")
assert.deepEqual(
    calculateOutOfCombatPanel(catalog, { ...yeInput, wEngineModificationLevel: 5 }).panel,
    calculateOutOfCombatPanel(catalog, { ...yeInput, wEngineModificationLevel: 1 }).panel,
    "Rank should not affect out-of-combat W-Engine level 60 stats",
)

const hailfallRank5 = createInCombatPanelCalculator(catalog, {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "none",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:hailfall_star_palace.self"],
    },
}).calculate([], { round: false })
approx(hailfallRank5.inCombat.buffTotals.critDmg, 0.8, "Hailfall rank 5 CRIT DMG should scale")
approx(hailfallRank5.inCombat.buffTotals.iceDmg, 0.64, "Hailfall rank 5 stacked Ice DMG should scale per stack")

const hailfallCritDisabled = createInCombatPanelCalculator(catalog, {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "none",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:hailfall_star_palace.self"],
        runtimeInputs: {
            "wEngine:hailfall_star_palace.self": {
                effects: {
                    effect_hailfall_crit_dmg: {
                        enabled: false,
                    },
                    effect_hailfall_ice_dmg: {
                        stacks: 1,
                    },
                },
            },
        },
    },
}).calculate([], { round: false })
approx(hailfallCritDisabled.inCombat.buffTotals.critDmg, 0, "Disabled W-Engine fixed effect should not apply")
approx(hailfallCritDisabled.inCombat.buffTotals.iceDmg, 0.32, "Enabled W-Engine stacked effect should still honor selected stacks")

const tenfoldRank4 = createInCombatPanelCalculator(catalog, {
    agentId: "alice_thymefield",
    coreSkillLevel: "none",
    wEngineId: "tenfold_starforge",
    wEngineModificationLevel: 4,
    combatBuffs: {
        activeBuffIds: ["wEngine:tenfold_starforge.self"],
    },
}).calculate([], { round: false })
approx(tenfoldRank4.inCombat.buffTotals.anomalyMasteryFlat, 87, "Tenfold rank 4 anomaly mastery should scale")
approx(tenfoldRank4.inCombat.buffTotals.anomalyMasteryPct, 0, "Tenfold fixed mastery should not enter the percentage bucket")
approx(tenfoldRank4.outOfCombat.panel.anomalyMastery, 106, "Alice core skill none should retain the agent mastery base")
approx(tenfoldRank4.inCombat.panel.anomalyMastery, 193, "Tenfold fixed mastery should add after percentage scaling")
approx(tenfoldRank4.inCombat.buffTotals.physicalDmg, 0.58, "Tenfold rank 4 physical damage should scale per stack")

const neonMastery = calculateOutOfCombatPanel(catalog, {
    agentId: "anby_demara",
    coreSkillLevel: "none",
    wEngineId: "neon_fantasies",
    driveDiscs: [],
})
approx(neonMastery.bonusTotals.anomalyMasteryPct, 0.3, "W-Engine advanced mastery should use the percentage bucket")
approx(neonMastery.bonusTotals.anomalyMasteryFlat, 0, "W-Engine advanced mastery should not enter the flat bucket")
approx(
    neonMastery.panel.anomalyMastery,
    Number(catalog.agentsMap.get("anby_demara").level60.anomalyMastery) * 1.3,
    "W-Engine advanced mastery should scale the agent base",
)

const neonLegacyBuffs = createInCombatPanelCalculator(catalog, {
    agentId: "anby_demara",
    coreSkillLevel: "none",
    wEngineId: "neon_fantasies",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["wEngine:neon_fantasies.self", "wEngine:neon_fantasies.team"],
        runtimeInputs: {
            "wEngine:neon_fantasies.team": {
                effects: { effect_wiki_1908_team_dmg: { stacks: 2 } },
            },
        },
        wEngineTeamModificationLevels: { "wEngine:neon_fantasies.team": 1 },
    },
}).calculate([], { round: false })
approx(neonLegacyBuffs.inCombat.buffTotals.anomalyProficiencyFlat, 150, "Legacy self Buff ids should activate the canonical W-Engine effects")
approx(neonLegacyBuffs.inCombat.buffTotals.dmgBonus, 0.3, "Legacy team Buff ids and runtime inputs should activate canonical stacked effects")

// Both calculation paths must use the same value regardless of key order in a mixed save.
for (const reverse of [false, true]) {
    const oldKey = "wEngine:neon_fantasies.team"
    const currentKey = "wEngine:zzz_wiki_1908.team"
    const mixed = (old, current) => reverse
        ? { [currentKey]: current, [oldKey]: old }
        : { [oldKey]: old, [currentKey]: current }
    const config = {
        agentId: "anby_demara", coreSkillLevel: "none", driveDiscs: [], wEngineId: "zzz_wiki_494",
        combatBuffs: {
            activeBuffIds: [oldKey],
            runtimeInputs: mixed({ coverage: 0 }, { effects: { effect_wiki_1908_team_dmg: { stacks: 2 } } }),
            wEngineTeamModificationLevels: mixed(1, 5),
        },
    }
    const prepared = createInCombatPanelCalculator(catalog, config).calculate([], { round: false })
    approx(prepared.inCombat.buffTotals.dmgBonus, 0.48, "Canonical coverage and rank override legacy keys")
    approx(calculateInCombatPanel(catalog, config).inCombat.buffTotals.dmgBonus, 0.48, "Normal calculation agrees")
}

const roaringRideMastery = createInCombatPanelCalculator(catalog, {
    agentId: "alice_thymefield",
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_494",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_494.self"],
    },
}).calculate([], { round: false })
approx(roaringRideMastery.outOfCombat.panel.anomalyMastery, 142, "Alice core mastery should form the out-of-combat white stat")
approx(roaringRideMastery.inCombat.buffTotals.anomalyMasteryPct, 0, "Roaring Ride buildup efficiency should not inflate Anomaly Mastery")
approx(roaringRideMastery.inCombat.buffTotals.anomalyMasteryFlat, 0, "Roaring Ride buildup efficiency should not enter the combat flat bucket")
approx(roaringRideMastery.inCombat.panel.anomalyMastery, 142, "Roaring Ride should leave Anomaly Mastery unchanged")

assert.equal(wEngine("zzz_wiki_915").effect.selfBuff.effects.some(e => e.stat === "anomalyMastery"), false, "Timeweaver buildup efficiency should not be modeled as Anomaly Mastery")
assert.equal(wEngine("zzz_wiki_1826").effect.selfBuff, null, "Singing Rhapsody flat energy/s should not be modeled as percent energyRegen")
assert.equal(wEngine("zzz_wiki_1611").effect.selfBuff, null, "Dreamlit Hearth flat energy/s should not be modeled as percent energyRegen")
assert.deepEqual(
    wEngine("demara_battery_mark_ii").effect.selfBuff?.effects.map(e => e.stat),
    ["electricDmg"],
    "Demara Battery Mark II Energy Generation Rate should not be modeled as energyRegen",
)
assert.equal(wEngine("zzz_wiki_142").effect.selfBuff, null, "Spring Embrace Energy Generation Rate should not be modeled as energyRegen")
const demaraEnergyCheck = createInCombatPanelCalculator(catalog, {
    agentId: "anby_demara",
    coreSkillLevel: "F",
    wEngineId: "demara_battery_mark_ii",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:demara_battery_mark_ii.self"],
    },
}).calculate([], { round: false })
approx(demaraEnergyCheck.inCombat.buffTotals.electricDmg, 0.24, "Demara Battery Mark II R5 should still grant +24% Electric DMG")
approx(demaraEnergyCheck.inCombat.panel.energyRegen, demaraEnergyCheck.outOfCombat.panel.energyRegen, "Demara Battery Mark II Energy Generation Rate should not alter panel energyRegen")
assert.equal(wEngine("zzz_wiki_146").effect.selfBuff.effects.find(e => e.stat === "hpPct")?.basis, "outOfCombatHp")
assert.equal(wEngine("zzz_wiki_139").effect.selfBuff.effects.find(e => e.stat === "hpPct")?.basis, "outOfCombatHp")
assert.deepEqual(
    wEngine("zzz_wiki_2088").effect.selfBuff?.effects.map(e => e.stat),
    ["impactFlat", "fireResIgnore"],
    "Chief Sidekick should model wearer impactFlat and fireResIgnore",
)
assert.deepEqual(
    wEngine("zzz_wiki_1198").effect.selfBuff?.effects.map(e => e.stat),
    ["physicalDmg"],
    "Paper Cutter should model wearer physicalDmg",
)
assert.deepEqual(
    wEngine("zzz_wiki_951").effect.selfBuff?.effects.map(e => e.stat),
    ["impactPct"],
    "Blazing Laurel should model wearer impactPct",
)
assert.deepEqual(
    wEngine("zzz_wiki_678").effect.selfBuff?.effects.map(e => e.stat),
    ["impactPct"],
    "Ice-Jade Teapot should model wearer stacked impactPct",
)
assert.deepEqual(
    wEngine("zzz_wiki_1343").effect.selfBuff?.effects.find(e => e.id === "effect_wiki_1343_self_ex_special_dmg")?.target,
    { kind: "skill", skillTargets: [{ kind: "skillTag", skillTag: "exSpecial" }] },
    "Puzzle Sphere conditional bonus should target EX Special Attacks",
)

assert.equal(wEngine("zzz_wiki_1689").effect.selfBuff, null, "Yesterday's Call Daze should remain text-only instead of changing Impact")
assert.match(
    wEngine("zzz_wiki_1689").effect.description.zhCN,
    /同一招式内最多触发一次.*暴击伤害提升效果全队唯一/,
    "Yesterday's Call should preserve the complete official trigger and uniqueness text",
)

const yesterdayCallRank5 = createInCombatPanelCalculator(catalog, {
    agentId: "anby_demara",
    coreSkillLevel: "none",
    wEngineId: "zzz_wiki_1689",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_1689.team"],
    },
}).calculate([], { round: false })
approx(yesterdayCallRank5.inCombat.buffTotals.impactPct, 0, "Yesterday's Call Daze should not be approximated as Impact")
approx(yesterdayCallRank5.inCombat.buffTotals.critDmg, 0.48, "Yesterday's Call rank 5 team CRIT DMG should scale")

const spectralGazeRank5 = createInCombatPanelCalculator(catalog, {
    agentId: "anby_demara",
    coreSkillLevel: "none",
    wEngineId: "zzz_wiki_1243",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_1243.self", "wEngine:zzz_wiki_1243.team"],
    },
}).calculate([], { round: false })
approx(spectralGazeRank5.inCombat.buffTotals.impactPct, 0.32, "Spectral Gaze rank 5 should apply three Soul Lock stacks and the full-stack bonus")
approx(spectralGazeRank5.inCombat.buffTotals.enemyDefReduction, 0.4, "Spectral Gaze rank 5 should apply exact target DEF reduction")

const sharpenedStingerRank5 = createInCombatPanelCalculator(catalog, {
    agentId: "alice_thymefield",
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_760",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_760.self"],
    },
}).calculate([], { round: false })
approx(sharpenedStingerRank5.inCombat.buffTotals.physicalDmg, 0.72, "Sharpened Stinger rank 5 should apply three exact Hunting Intent stacks")
assert.match(
    wEngine("zzz_wiki_760").verification.effectBuff,
    /anomaly-buildup-text-only/,
    "Sharpened Stinger should mark anomaly buildup efficiency as text-only",
)

const qingmingRank5Engine = materializeFrontendWEngine(wEngine("zzz_wiki_1342"), 5)
const qingmingStackGroups = runtimeStackGroups(qingmingRank5Engine.effect.selfBuff)
assert.deepEqual(
    qingmingStackGroups.map(group => group.ruleIds),
    [["effect_wiki_1342_self_ether_dmg", "effect_wiki_1342_self_ether_sheer"]],
    "Yunliu W-Engine ether damage and ether sheer damage should share one stack group",
)
assert.equal(
    storedEffectRulesText(qingmingRank5Engine.effect.selfBuff, defaultRuntimeForBuff(qingmingRank5Engine.effect.selfBuff), meta),
    "暴击率% +32%，以太伤害加成% +25.6%（2/2 层），以太贯穿增伤% +32%（技能：特殊技；终结技）（2/2 层）",
    "Yunliu rank 5 default preview should apply both shared-stack effects at two stacks",
)
const qingmingOneStackRuntime = defaultRuntimeForBuff(qingmingRank5Engine.effect.selfBuff)
qingmingOneStackRuntime.effects.effect_wiki_1342_self_ether_dmg.stacks = 1
qingmingOneStackRuntime.effects.effect_wiki_1342_self_ether_sheer.stacks = 1
assert.equal(
    storedEffectRulesText(qingmingRank5Engine.effect.selfBuff, qingmingOneStackRuntime, meta),
    "暴击率% +32%，以太伤害加成% +12.8%（1/2 层），以太贯穿增伤% +16%（技能：特殊技；终结技）（1/2 层）",
    "Yunliu rank 5 one-stack preview should apply the same selected stack count to both effects",
)
const qingmingRank5 = calculateInCombatPanel(catalog, {
    agentId: "yixuan",
    coreSkillLevel: "none",
    wEngineId: "zzz_wiki_1342",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_1342.self"],
    },
})
approx(qingmingRank5.inCombat.buffTotals.critRate, 0.32, "Yunliu rank 5 fixed CRIT Rate should apply")
approx(qingmingRank5.inCombat.buffTotals.etherDmg, 0.256, "Yunliu rank 5 shared stacks should add two stacks of Ether DMG")
const qingmingRank5SheerModifier = qingmingRank5.inCombat.buffTotals.damageModifiers
    .find(item => item.id === "effect_wiki_1342_self_ether_sheer")
approx(qingmingRank5SheerModifier?.value, 0.32, "Yunliu rank 5 shared stacks should add two stacks of Ether sheer damage")
assert.equal(qingmingRank5SheerModifier?.stacks, 2, "Yunliu rank 5 Ether sheer modifier should keep the shared default stack count")

const qingmingOneStackInput = {
    agentId: "yixuan",
    coreSkillLevel: "none",
    wEngineId: "zzz_wiki_1342",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_1342.self"],
        runtimeInputs: {
            "wEngine:zzz_wiki_1342.self": {
                effects: {
                    effect_wiki_1342_self_ether_dmg: {
                        stacks: 1,
                    },
                },
            },
        },
    },
}
const qingmingOneStack = calculateInCombatPanel(catalog, qingmingOneStackInput)
const qingmingOneStackSheerModifier = qingmingOneStack.inCombat.buffTotals.damageModifiers
    .find(item => item.id === "effect_wiki_1342_self_ether_sheer")
approx(qingmingOneStack.inCombat.buffTotals.etherDmg, 0.128, "Yunliu one runtime stack should add one stack of Ether DMG")
approx(qingmingOneStackSheerModifier?.value, 0.16, "Yunliu one runtime stack should also drive Ether sheer damage")
assert.equal(qingmingOneStackSheerModifier?.stacks, 1, "Yunliu grouped runtime should sync the selected stack count to Ether sheer damage")
const qingmingOneStackPrepared = createInCombatPanelCalculator(catalog, qingmingOneStackInput).calculate([], { round: false })
const qingmingOneStackPreparedSheerModifier = qingmingOneStackPrepared.inCombat.buffTotals.damageModifiers
    .find(item => item.id === "effect_wiki_1342_self_ether_sheer")
approx(qingmingOneStackPrepared.inCombat.buffTotals.etherDmg, 0.128, "Prepared calculator should keep Yunliu shared one-stack Ether DMG")
approx(qingmingOneStackPreparedSheerModifier?.value, 0.16, "Prepared calculator should keep Yunliu shared one-stack Ether sheer damage")
assert.equal(qingmingOneStackPreparedSheerModifier?.stacks, 1, "Prepared calculator should sync Yunliu grouped runtime stacks")

const crossSpecialtyCurrentWEngineInput = {
    agentId: "ye_shunguang",
    coreSkillLevel: "none",
    wEngineId: "zzz_wiki_1689",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_1689.team"],
    },
    damage: {
        skillMultiplier: 100,
        critMode: "nonCrit",
        target: {
            defense: 953,
            levelCoefficient: 794,
        },
    },
}
const crossSpecialtyCurrentWEngine = calculateInCombatPanel(catalog, crossSpecialtyCurrentWEngineInput)
assert.deepEqual(
    crossSpecialtyCurrentWEngine.inCombat.ignoredEffects.filter(effect => effect.reason === "specialtyMismatch"),
    [
        {
            key: "wEngine:zzz_wiki_1689.team",
            sourceType: "wEngineTeam",
            reason: "specialtyMismatch",
        },
    ],
    "Current equipped cross-specialty W-Engine team Buff should be ignored",
)
approx(crossSpecialtyCurrentWEngine.inCombat.buffTotals.critDmg, 0, "Cross-specialty current W-Engine team Buff should not apply")

const crossSpecialtyPreparedCalculator = createInCombatPanelCalculator(catalog, crossSpecialtyCurrentWEngineInput)
const crossSpecialtyPrepared = crossSpecialtyPreparedCalculator.calculate([], { round: false })
assert.deepEqual(
    crossSpecialtyPrepared.inCombat.ignoredEffects.filter(effect => effect.reason === "specialtyMismatch"),
    crossSpecialtyCurrentWEngine.inCombat.ignoredEffects.filter(effect => effect.reason === "specialtyMismatch"),
    "Prepared calculator should report the same current W-Engine specialty mismatches",
)
approx(crossSpecialtyPrepared.inCombat.buffTotals.critDmg, 0, "Prepared current W-Engine team Buff should respect specialty mismatch")
const crossSpecialtyNoBuffScore = createInCombatPanelCalculator(catalog, {
    ...crossSpecialtyCurrentWEngineInput,
    combatBuffs: {
        activeBuffIds: [],
    },
}).scoreOnlyFromSummary(new Map(), new Map())
const crossSpecialtyBuffScore = crossSpecialtyPreparedCalculator.scoreOnlyFromSummary(new Map(), new Map())
approx(
    crossSpecialtyBuffScore.finalDamage,
    crossSpecialtyNoBuffScore.finalDamage,
    "Optimizer score path should ignore cross-specialty current W-Engine Buffs",
)

const supportCatalog = cloneCatalog(catalog)
supportCatalog.agents.find(item => item.id === "ye_shunguang").specialty = "support"
const supportRank5 = createInCombatPanelCalculator(supportCatalog, {
    agentId: "ye_shunguang",
    coreSkillLevel: "none",
    wEngineId: "zzz_wiki_1826",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_1826.team"],
    },
}).calculate([], { round: false })
approx(supportRank5.inCombat.buffTotals.dmgBonus, 0.4, "Singing Rhapsody rank 5 team damage should scale per stack")
assert.ok(supportRank5.inCombat.panel.atk > supportRank5.outOfCombat.panel.atk, "Singing Rhapsody rank 5 team ATK should apply")

const externalCannonRank1 = createInCombatPanelCalculator(supportCatalog, {
    agentId: "ye_shunguang",
    coreSkillLevel: "none",
    wEngineId: "cloudcleave_radiance",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_486.team"],
    },
}).calculate([], { round: false })
const externalCannonRank3 = createInCombatPanelCalculator(supportCatalog, {
    agentId: "ye_shunguang",
    coreSkillLevel: "none",
    wEngineId: "cloudcleave_radiance",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_486.team"],
        wEngineTeamModificationLevels: {
            "wEngine:zzz_wiki_486.team": 3,
        },
    },
}).calculate([], { round: false })
const externalCannonRank5 = createInCombatPanelCalculator(supportCatalog, {
    agentId: "ye_shunguang",
    coreSkillLevel: "none",
    wEngineId: "cloudcleave_radiance",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_486.team"],
        wEngineTeamModificationLevels: {
            "wEngine:zzz_wiki_486.team": 5,
        },
    },
}).calculate([], { round: false })
const externalCannonInvalidRank = createInCombatPanelCalculator(supportCatalog, {
    agentId: "ye_shunguang",
    coreSkillLevel: "none",
    wEngineId: "cloudcleave_radiance",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_486.team"],
        wEngineTeamModificationLevels: {
            "wEngine:zzz_wiki_486.team": 99,
        },
    },
}).calculate([], { round: false })
approx(externalCannonRank1.inCombat.buffTotals.atkPctOutOfCombat, 0.1, "External Kaboom team Buff should default to rank 1")
approx(externalCannonRank3.inCombat.buffTotals.atkPctOutOfCombat, 0.128, "External Kaboom team Buff should use exact rank 3 value")
approx(externalCannonRank5.inCombat.buffTotals.atkPctOutOfCombat, 0.16, "External Kaboom team Buff should use rank 5 from its own map")
approx(externalCannonInvalidRank.inCombat.buffTotals.atkPctOutOfCombat, 0.1, "Invalid external W-Engine team rank should fall back to rank 1")

const externalTeamBuffForAttackAgent = calculateInCombatPanel(catalog, {
    agentId: "ye_shunguang",
    coreSkillLevel: "none",
    wEngineId: "cloudcleave_radiance",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_486.team"],
    },
})
approx(
    externalTeamBuffForAttackAgent.inCombat.buffTotals.atkPctOutOfCombat,
    0.1,
    "External W-Engine team Buffs are treated as already validly triggered by their source wearer",
)
assert.equal(
    externalTeamBuffForAttackAgent.inCombat.ignoredEffects.some(effect => effect.key === "wEngine:zzz_wiki_486.team"),
    false,
    "External W-Engine team Buffs should not be checked against the current agent specialty",
)

const cannonRank5 = createInCombatPanelCalculator(supportCatalog, {
    agentId: "ye_shunguang",
    coreSkillLevel: "none",
    wEngineId: "zzz_wiki_486",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_486.team"],
        wEngineTeamModificationLevels: {
            "wEngine:zzz_wiki_486.team": 1,
        },
    },
}).calculate([], { round: false })
approx(cannonRank5.inCombat.buffTotals.atkPctOutOfCombat, 0.16, "Current equipped Kaboom team ATK should keep the top-level rank despite an external map value")

const defenseCatalog = cloneCatalog(catalog)
defenseCatalog.agents.find(item => item.id === "ye_shunguang").specialty = "defense"
const defenseRank5 = createInCombatPanelCalculator(defenseCatalog, {
    agentId: "ye_shunguang",
    coreSkillLevel: "none",
    wEngineId: "zzz_wiki_1753",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_1753.team"],
    },
}).calculate([], { round: false })
approx(defenseRank5.inCombat.buffTotals.atkPctOutOfCombat, 0.16, "Sweet Snow Bunny rank 5 team ATK should scale")
approx(defenseRank5.inCombat.buffTotals.hpPctOutOfCombat, 0.16, "Sweet Snow Bunny rank 5 team HP should scale")
approx(defenseRank5.inCombat.buffTotals.critDmg, 0.48, "Sweet Snow Bunny rank 5 team CRIT DMG should scale")

const defenseRank5PartialCoverage = createInCombatPanelCalculator(defenseCatalog, {
    agentId: "ye_shunguang",
    coreSkillLevel: "none",
    wEngineId: "zzz_wiki_1753",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_1753.team"],
        runtimeInputs: {
            "wEngine:zzz_wiki_1753.team": {
                effects: {
                    effect_wiki_1753_team_atk: { coverage: 0.5 },
                    effect_wiki_1753_team_hp: { coverage: 0.25 },
                    effect_wiki_1753_team_crit_dmg: { coverage: 0 },
                },
            },
        },
    },
}).calculate([], { round: false })
approx(defenseRank5PartialCoverage.inCombat.buffTotals.atkPctOutOfCombat, 0.08, "Sweet Snow Bunny team ATK should use independent coverage")
approx(defenseRank5PartialCoverage.inCombat.buffTotals.hpPctOutOfCombat, 0.04, "Sweet Snow Bunny team HP should use independent coverage")
approx(defenseRank5PartialCoverage.inCombat.buffTotals.critDmg, 0, "Sweet Snow Bunny team CRIT DMG should allow zero coverage")

function externalSweetSnowBunnyAtRank(level) {
    const calculator = createInCombatPanelCalculator(defenseCatalog, {
        agentId: "ye_shunguang",
        coreSkillLevel: "none",
        wEngineId: "cloudcleave_radiance",
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: ["wEngine:zzz_wiki_1753.team"],
            wEngineTeamModificationLevels: {
                "wEngine:zzz_wiki_1753.team": level,
            },
        },
        damage: {
            skillMultiplier: 100,
            critMode: "crit",
            target: {
                defense: 953,
                levelCoefficient: 794,
            },
        },
    })
    return {
        result: calculator.calculate([], { round: false }),
        score: calculator.scoreOnlyFromSummary(new Map(), new Map()),
    }
}

const externalSweetSnowRanks = [1, 3, 5].map(externalSweetSnowBunnyAtRank)
for (const [index, expected] of [
    { atk: 0.1, hp: 0.1, critDmg: 0.3 },
    { atk: 0.13, hp: 0.13, critDmg: 0.39 },
    { atk: 0.16, hp: 0.16, critDmg: 0.48 },
].entries()) {
    const totals = externalSweetSnowRanks[index].result.inCombat.buffTotals
    approx(totals.atkPctOutOfCombat, expected.atk, `External Sweet Snow Bunny rank ${index * 2 + 1} ATK should scale`)
    approx(totals.hpPctOutOfCombat, expected.hp, `External Sweet Snow Bunny rank ${index * 2 + 1} HP should scale`)
    approx(totals.critDmg, expected.critDmg, `External Sweet Snow Bunny rank ${index * 2 + 1} CRIT DMG should scale`)
}
assert.ok(
    externalSweetSnowRanks[1].score.finalDamage > externalSweetSnowRanks[0].score.finalDamage
        && externalSweetSnowRanks[2].score.finalDamage > externalSweetSnowRanks[1].score.finalDamage,
    "Optimizer score path should use the selected external Sweet Snow Bunny refinement",
)

const languishEngine = materializeFrontendWEngine(wEngine("zzz_wiki_951"), 1)
const languishGroups = runtimeStackGroups(languishEngine.effect.teamBuff)
assert.deepEqual(
    languishGroups.map(group => group.ruleIds),
    [["effect_wiki_951_team_crit_dmg_iceCritDmg", "effect_wiki_951_team_crit_dmg_fireCritDmg"]],
    "Ice and fire CRIT DMG rules should share Languish stacks",
)
const languishDamage = createInCombatPanelCalculator(catalog, {
    agentId: "anby_demara",
    coreSkillLevel: "none",
    wEngineId: "zzz_wiki_951",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: ["wEngine:zzz_wiki_951.team"] },
    damage: {
        selectedEventId: "ice",
        events: [
            { id: "ice", kind: "direct", damageElement: "ice", skillMultiplier: 1, critMode: "crit" },
            { id: "fire", kind: "direct", damageElement: "fire", skillMultiplier: 1, critMode: "crit" },
            { id: "electric", kind: "direct", damageElement: "electric", skillMultiplier: 1, critMode: "crit" },
        ],
    },
}).calculate([], { round: false })
const languishEvents = Object.fromEntries(languishDamage.damage.events.map(event => [event.id, event]))
approx(languishEvents.ice.multipliers.critDmg, languishEvents.electric.multipliers.critDmg + 0.3, "Languish should boost ice CRIT DMG")
approx(languishEvents.fire.multipliers.critDmg, languishEvents.electric.multipliers.critDmg + 0.3, "Languish should boost fire CRIT DMG")

// 3.4 catalog additions: Candlelit Scheme (zzz_wiki_2291 / #13022) & Requiem Araneae (zzz_wiki_14165 / #14165)
{
    function assertScoringParity(sourceCatalog, request, label) {
        const calc = createInCombatPanelCalculator(sourceCatalog, request)
        const ordinary = calc.calculate([], { round: false })
        const whiteBox = calc.calculate([], { round: false, includeWhiteBox: true })
        const expected = ordinary.damage.totalFinalDamage ?? ordinary.damage.finalDamage
        assert.ok(expected > 0, `${label}: expected positive damage`)
        approx(whiteBox.damage.totalFinalDamage ?? whiteBox.damage.finalDamage, expected, `${label} whitebox parity`)
        const dense = calc.compileDensePanelScoreTarget({ statIds: [], setIds: [], setIndexById: new Map() })
        assert.ok(dense, `${label}: must compile dense scoring target`)
        const fixed = dense.compileForSetCounts([])
        const candidates = [
            calc.scoreOnlyFromSummary(new Map(), new Map()),
            calc.scoreOnlyFromSummaryLegacy(new Map(), new Map()),
            dense.scoreDense([], []),
            fixed.scoreScalar([]),
        ]
        if (fixed.scoreObjectiveScalar) candidates.push(fixed.scoreObjectiveScalar([]))
        for (const summary of candidates) {
            approx(summary.finalDamage, expected, `${label} kernel parity`)
        }
        return ordinary
    }

    // 1) Candlelit Scheme (烛光诡计, zzz_wiki_2291): A-rank Armorer, Lv60 defBase 356, defPct 40%
    const candlelit = wEngine("zzz_wiki_2291")
    assert.ok(candlelit, "Candlelit Scheme (zzz_wiki_2291) should exist in catalog")
    assert.equal(candlelit.name.zhCN, "烛光诡计")
    assert.equal(candlelit.rarity, "A")
    assert.equal(candlelit.specialty, "armorer")
    assert.equal(candlelit.level60.defBase, 356)
    assert.equal(candlelit.level60.advancedStat.stat, "defPct")
    assert.equal(candlelit.level60.advancedStat.value, 40)
    const cleanedCandlelit = cleanMaintenanceItem("w-engines", clone(candlelit), catalog)
    assert.deepEqual(validateMaintenanceItem("w-engines", cleanedCandlelit, catalog), { ok: true, errors: [] })
    assert.deepEqual(cleanedCandlelit.effect.selfBuff.effects, candlelit.effect.selfBuff.effects)

    const critRates = [8, 9.2, 10.4, 11.6, 12.8]
    const lowHpDmgs = [15, 17.3, 19.5, 21.8, 24]
    const candlelitBaseOut = calculateOutOfCombatPanel(catalog, {
        agentId: "sunbringer",
        coreSkillLevel: "none",
        wEngineId: "zzz_wiki_2291",
        wEngineModificationLevel: 5,
        driveDiscs: [],
    })
    for (let level = 1; level <= 5; level += 1) {
        for (const [critCov, dmgCov] of [[1, 1], [1, 0.5], [0.5, 0], [0, 0]]) {
            const req = {
                agentId: "sunbringer",
                coreSkillLevel: "none",
                cinemaLevel: 0,
                wEngineId: "zzz_wiki_2291",
                wEngineModificationLevel: level,
                driveDiscs: [],
                combatBuffs: {
                    activeBuffIds: ["wEngine:zzz_wiki_2291.self"],
                    runtimeInputs: {
                        "wEngine:zzz_wiki_2291.self": {
                            effects: {
                                effect_wiki_2291_self_crit_rate: { coverage: critCov },
                                effect_wiki_2291_self_low_hp_dmg: { coverage: dmgCov },
                            },
                        },
                    },
                },
                damage: {
                    selectedEventId: "sharp",
                    events: [{ id: "sharp", kind: "sharp", damageElement: "fire", skillMultiplier: 500, count: 1, stunned: true, critMode: "expected" }],
                },
            }
            const res = assertScoringParity(catalog, req, `Candlelit R${level} (${critCov}/${dmgCov})`)
            approx(res.inCombat.buffTotals.critRate, critRates[level - 1] * critCov / 100, `Candlelit R${level} critRate`)
            approx(res.inCombat.buffTotals.dmgBonus, lowHpDmgs[level - 1] * dmgCov / 100, `Candlelit R${level} low-HP dmgBonus`)
            approx(res.outOfCombat.panel.def, candlelitBaseOut.panel.def, "Candlelit passive must not leak into out-of-combat DEF")
            approx(res.outOfCombat.panel.critRate, candlelitBaseOut.panel.critRate, "Candlelit passive must not leak into out-of-combat CRIT Rate")
        }
    }
    const candlelitWrongSpec = calculateInCombatPanel(catalog, {
        agentId: "aria",
        coreSkillLevel: "none",
        wEngineId: "zzz_wiki_2291",
        wEngineModificationLevel: 5,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: ["wEngine:zzz_wiki_2291.self"] },
    })
    approx(candlelitWrongSpec.inCombat.buffTotals.critRate, 0, "Candlelit must reject non-Armorer specialty")
    approx(candlelitWrongSpec.inCombat.buffTotals.dmgBonus, 0, "Candlelit dmgBonus must reject non-Armorer specialty")

    // Exact optimizer parity on sunbringer with Candlelit Scheme R5
    const candlelitDiscs = []
    const candlelitMains = [null, ["hpFlat", 2200], ["atkFlat", 316], ["defFlat", 184], ["critRate", 24], ["fireDmg", 30], ["defPct", 48]]
    for (let slot = 1; slot <= 6; slot += 1) {
        for (let variant = 0; variant < 2; variant += 1) {
            candlelitDiscs.push({
                id: `cs-${slot}-${variant}`,
                ownerId: "default",
                partition: slot,
                setId: slot <= 4 ? "woodpecker_electro" : "hormone_punk",
                rarity: "S",
                level: 15,
                maxLevel: 15,
                mainStat: { stat: candlelitMains[slot][0], value: candlelitMains[slot][1], mode: slot >= 4 ? "pct" : "flat" },
                subStats: [{ stat: "defPct", value: 4.8 + variant * 4.8, mode: "pct" }, { stat: "critRate", value: 2.4 + (1 - variant) * 2.4, mode: "pct" }],
                source: { type: "test", sequence: slot * 10 + variant },
            })
        }
    }
    const candlelitStore = { version: 1, owners: [{ id: "default", label: "Test" }], imports: [], driveDiscLoadouts: [], driveDiscs: candlelitDiscs }
    const candlelitOptReq = {
        agentId: "sunbringer",
        coreSkillLevel: "none",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_2291",
        wEngineModificationLevel: 5,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: ["wEngine:zzz_wiki_2291.self"] },
        damage: { selectedEventId: "sharp", events: [{ id: "sharp", kind: "sharp", damageElement: "fire", skillMultiplier: 500, count: 1, stunned: true, critMode: "expected" }] },
        settings: { fourPieceSetId: "woodpecker_electro", twoPieceSetId: "hormone_punk", algorithm: "exact-super-bound", objective: "damage" },
    }
    const candlelitFast = optimizeDriveDiscs(catalog, candlelitStore, candlelitOptReq)
    const candlelitTruth = optimizeDriveDiscs(catalog, candlelitStore, { ...candlelitOptReq, settings: { ...candlelitOptReq.settings, algorithm: "exact-legacy", enableUpperBoundPruning: false } })
    assert.equal(candlelitFast.results.length, 10)
    assert.deepEqual(candlelitFast.results.map(r => r.driveDiscIdsBySlot), candlelitTruth.results.map(r => r.driveDiscIdsBySlot))
    approx(candlelitFast.results[0].score, candlelitTruth.results[0].score, "Candlelit strict optimizer top-1 parity")

    // 2) Requiem Araneae (蛛蜕遗歌, zzz_wiki_14165): S-rank Anomaly, Lv60 atkBase 713, energyRegen 60%
    const requiem = wEngine("zzz_wiki_14165")
    assert.ok(requiem, "Requiem Araneae (zzz_wiki_14165) should exist in catalog")
    assert.equal(requiem.name.zhCN, "蛛蜕遗歌")
    assert.equal(requiem.rarity, "S")
    assert.equal(requiem.specialty, "anomaly")
    assert.equal(requiem.attribute, "electric")
    assert.equal(requiem.level60.atkBase, 713)
    assert.equal(requiem.level60.advancedStat.stat, "energyRegen")
    assert.equal(requiem.level60.advancedStat.value, 60)
    const cleanedRequiem = cleanMaintenanceItem("w-engines", clone(requiem), catalog)
    assert.deepEqual(validateMaintenanceItem("w-engines", cleanedRequiem, catalog), { ok: true, errors: [] })
    assert.deepEqual(cleanedRequiem.effect.selfBuff.effects, requiem.effect.selfBuff.effects)

    const requiemGroups = runtimeStackGroups(materializeFrontendWEngine(requiem, 1).effect.selfBuff)
    assert.equal(requiemGroups.length, 1, "Requiem Araneae must expose one shared stack group")
    assert.equal(requiemGroups[0].maxStacks, 3)
    assert.equal(requiemGroups[0].defaultStacks, 3)
    assert.deepEqual(requiemGroups[0].ruleIds, [
        "effect_wiki_14165_self_ap",
        "effect_wiki_14165_self_full_dmg",
        "effect_wiki_14165_self_full_disorder_dmg",
    ])

    // Adapt an existing Anomaly agent to Electric in memory (same pattern as anomaly-w-engines.test.js)
    const electricCatalog = cloneCatalog(catalog)
    electricCatalog.agents.find(a => a.id === "aria").attribute = "electric"
    const apPerStack = [30, 35, 39, 44, 48]
    const fullDmgs = [35, 40.3, 45.5, 50.8, 56]
    const fullDisorderDmgs = [15, 17, 20, 22, 24]
    for (let level = 1; level <= 5; level += 1) {
        for (const stacks of [0, 1, 2, 3]) {
            for (const cov of [0, 0.5, 1]) {
                const req = {
                    agentId: "aria",
                    coreSkillLevel: "none",
                    cinemaLevel: 0,
                    wEngineId: "zzz_wiki_14165",
                    wEngineModificationLevel: level,
                    driveDiscs: [],
                    combatBuffs: {
                        activeBuffIds: ["wEngine:zzz_wiki_14165.self"],
                        runtimeInputs: {
                            "wEngine:zzz_wiki_14165.self": {
                                effects: {
                                    effect_wiki_14165_self_ap: { stacks, coverage: cov },
                                    effect_wiki_14165_self_full_dmg: { stacks, coverage: cov },
                                    effect_wiki_14165_self_full_disorder_dmg: { stacks, coverage: cov },
                                },
                            },
                        },
                    },
                    damage: {
                        selectedEventId: "disorder",
                        events: [
                            { id: "disorder", kind: "anomaly", settlementType: "disorder", anomalyEffect: "shock", elapsedSeconds: 3, count: 1, stunned: true },
                            { id: "attr", kind: "anomaly", settlementType: "attribute", anomalyEffect: "shock", elapsedSeconds: 0, count: 1, stunned: true },
                        ],
                    },
                }
                const res = assertScoringParity(electricCatalog, req, `Requiem R${level} s=${stacks} c=${cov}`)
                approx(res.inCombat.buffTotals.anomalyProficiencyFlat, apPerStack[level - 1] * stacks * cov, `Requiem R${level} AP`)
                approx(res.inCombat.buffTotals.dmgBonus, stacks === 3 ? fullDmgs[level - 1] * cov / 100 : 0, `Requiem R${level} 3-stack dmgBonus`)
                // Disorder bonus must apply to disorder settlement only and never leak into ordinary attribute anomaly
                const attrEvent = res.damage.events.find(e => e.id === "attr")
                const disorderEvent = res.damage.events.find(e => e.id === "disorder")
                const expectedDisorderMult = 1 + (stacks === 3 ? fullDisorderDmgs[level - 1] * cov / 100 : 0)
                approx(attrEvent.multipliers.disorderDamage, 1, `Requiem disorder bonus must not leak into attribute anomaly`)
                approx(attrEvent.multipliers.anomalyDamage, 1, `Requiem attribute anomaly multiplier stays 1`)
                approx(disorderEvent.multipliers.disorderDamage, expectedDisorderMult, `Requiem R${level} 3-stack disorderDamage`)
                approx(disorderEvent.multipliers.anomalyDamage, expectedDisorderMult, `Requiem R${level} disorder anomalyDamage multiplier`)
            }
        }
    }

    // Non-Electric Anomaly wearer (Ether aria) & Electric non-Anomaly wearer (anby_demara) must be rejected
    for (const [excludedAgent, reason] of [["aria", "non-Electric Anomaly wearer"], ["anby_demara", "Electric non-Anomaly wearer"]]) {
        const res = calculateInCombatPanel(catalog, {
            agentId: excludedAgent,
            coreSkillLevel: "none",
            wEngineId: "zzz_wiki_14165",
            wEngineModificationLevel: 5,
            driveDiscs: [],
            combatBuffs: { activeBuffIds: ["wEngine:zzz_wiki_14165.self"] },
            damage: {
                selectedEventId: "disorder",
                events: [{ id: "disorder", kind: "anomaly", settlementType: "disorder", anomalyEffect: "shock", elapsedSeconds: 3, count: 1, stunned: true }],
            },
        })
        approx(res.inCombat.buffTotals.anomalyProficiencyFlat, 0, `Requiem AP rejected for ${reason}`)
        approx(res.inCombat.buffTotals.dmgBonus, 0, `Requiem dmgBonus rejected for ${reason}`)
        approx(res.damage.events[0].multipliers.disorderDamage, 1, `Requiem disorderDamage rejected for ${reason}`)
    }
}

console.log("w-engine modification tests passed")

{
    function freezeTree(value) {
        if (value && typeof value === "object") {
            Object.values(value).forEach(freezeTree)
            Object.freeze(value)
        }
        return value
    }
    const engine = freezeTree({
        modification: { minLevel: 2, maxLevel: 4, defaultLevel: 3 },
        selfBuff: { effects: [
            { value: 7, modificationValues: { value: [10, 15] } },
            { type: "formula", formula: { parameters: { rate: 1 }, modificationValues: { rate: [2, 4] } } },
        ] },
        teamBuff: { effects: [{ valuePerStack: 1, modificationValues: { valuePerStack: [3, 5, 8] } }] },
    })
    for (const materialize of [materializeWEngineForModificationLevel, materializeFrontendWEngine]) {
        for (const [rank, expected] of [[0, [2, 10, 2, 3]], [undefined, [3, 15, 4, 5]], ["3", [3, 15, 4, 5]], [6, [4, 7, 4, 8]]]) {
            const item = materialize(engine, rank)
            assert.deepEqual([item.selectedModificationLevel, item.selfBuff.effects[0].value,
                item.selfBuff.effects[1].formula.parameters.rate, item.teamBuff.effects[0].valuePerStack], expected)
        }
    }
    for (const item of catalog.wEnginesMap.values()) {
        for (const rank of [undefined, null, 0, 1, 2, 3, 4, 5, 6, 2.5, "3", "bad"]) {
            assert.deepEqual(materializeWEngineForModificationLevel(item, rank), materializeFrontendWEngine(item, rank))
        }
    }
}
