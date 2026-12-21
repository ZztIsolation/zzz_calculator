import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    calculateInCombatPanel,
    loadCalculatorContext,
    materializeWEngineForModificationLevel,
} from "../backend/calculator.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const attackEngines = catalog.wEngines.filter(item => item.specialty === "attack")

const expected = [
    ["cloudcleave_radiance", "云霓孤光", "S", 743, "critDmg", 48, "玉魄冰心"],
    ["zzz_wiki_114", "「月相」-晦", "B", 475, "atkPct", 20, "残月"],
    ["zzz_wiki_117", "「月相」-朔", "B", 475, "critRate", 15.9, "新月"],
    ["zzz_wiki_118", "「月相」-望", "B", 475, "atkPct", 20, "满月"],
    ["zzz_wiki_156", "星徽引擎", "A", 594, "atkPct", 25, "骑士连打"],
    ["zzz_wiki_211", "防暴者Ⅵ型", "S", 713, "critDmg", 48, "安全巡查"],
    ["zzz_wiki_221", "加农转子", "A", 594, "critRate", 20, "口径超规"],
    ["zzz_wiki_222", "街头巨星", "A", 594, "atkPct", 25, "火热腔调"],
    ["zzz_wiki_223", "硫磺石", "S", 684, "atkPct", 30, "炽烈吐息"],
    ["zzz_wiki_224", "钢铁肉垫", "S", 684, "critRate", 24, "合金猫爪"],
    ["zzz_wiki_225", "深海访客", "S", 713, "critRate", 24, "诸洋之王"],
    ["zzz_wiki_263", "仿制星徽引擎", "A", 624, "atkPct", 25, "骑士光波：改"],
    ["zzz_wiki_264", "家政员", "A", 624, "atkPct", 25, "安心家用轮锯"],
    ["zzz_wiki_265", "旋钻机-赤轴", "A", 624, "energyRegen", 50, "红莲电机"],
    ["zzz_wiki_744", "鎏金花信", "A", 594, "atkPct", 25, "超规防盗措施"],
    ["zzz_wiki_991", "残心青囊", "S", 713, "critDmg", 48, "啖若逆修"],
    ["zzz_wiki_995", "强音热望", "A", 594, "critRate", 20, "躁动全场"],
    ["zzz_wiki_1159", "心弦夜响", "S", 713, "critRate", 24, "弦音相随"],
    ["zzz_wiki_1197", "牺牲洁纯", "S", 713, "critDmg", 48, "光静花冷"],
    ["zzz_wiki_1305", "千面日陨", "S", 713, "critRate", 24, "万千非我"],
    ["zzz_wiki_1553", "机巧心种", "S", 713, "critRate", 24, "芽生炉心"],
    ["zzz_wiki_1586", "嚣枪喧焰", "S", 713, "energyRegen", 60, "喋声吞炎"],
    ["zzz_wiki_1941", "鳞齿寻踪", "S", 713, "energyRegen", 60, "仿生毒素"],
    ["zzz_wiki_2031", "日冕遗蜕", "S", 713, "atkPct", 30, "日蚀效应"],
    ["zzz_wiki_2162", "骁骑礼赞", "S", 713, "critDmg", 48, "骑士仪典"],
]

function textOf(value) {
    return value?.zhCN ?? ""
}

function engine(id) {
    return attackEngines.find(item => item.id === id)
}

function rules(id) {
    return engine(id)?.effect?.selfBuff?.effects ?? []
}

function approx(actual, expectedValue, message) {
    assert.ok(Math.abs(Number(actual) - expectedValue) < 1e-9, `${message}: expected ${expectedValue}, got ${actual}`)
}

assert.equal(attackEngines.length, 26, "Official Attack W-Engine catalog should contain 26 entries")
assert.equal(new Set(attackEngines.map(item => textOf(item.name))).size, 26, "Attack W-Engine names should be unique")
assert.deepEqual(
    Object.fromEntries(["B", "A", "S"].map(rarity => [rarity, attackEngines.filter(item => item.rarity === rarity).length])),
    { B: 3, A: 8, S: 15 },
    "Official rarity distribution should remain 3 B / 8 A / 15 S",
)

for (const [id, name, rarity, atkBase, stat, value, effectName] of expected) {
    const item = engine(id)
    assert.ok(item, `${name} should exist as ${id}`)
    assert.equal(textOf(item.name), name, `${id} should keep the official Chinese name`)
    assert.equal(item.rarity, rarity, `${name} should keep the official rarity`)
    assert.equal(item.level60.atkBase, atkBase, `${name} should keep the official level 60 Base ATK`)
    assert.equal(item.level60.advancedStat.stat, stat, `${name} should keep the official advanced stat`)
    approx(item.level60.advancedStat.value, value, `${name} advanced stat`)
    assert.equal(textOf(item.effect.name), effectName, `${name} should keep the official effect name`)
    assert.equal(item.effect.requirement.specialty, "attack", `${name} should require Attack specialty`)
    assert.ok(item.effect.description.zhCN, `${name} should keep the full official effect text`)
    assert.ok(item.sources.includes("https://baike.mihoyo.com/zzz/wiki/channel/map/2/45"), `${name} should cite the official channel`)
    assert.ok(item.sources.some(source => source.includes("baike.mihoyo.com/zzz/wiki/content/")), `${name} should cite its official detail page`)

    const iconPath = path.join(rootDir, "webapp", "public", item.images.icon.replace(/^\/assets\//, "assets/"))
    assert.ok(fs.existsSync(iconPath), `${name} official icon should exist`)
    assert.equal(fs.readFileSync(iconPath).subarray(0, 8).toString("hex"), "89504e470d0a1a0a", `${name} icon should be PNG`)

    if (item.relatedAgentId) {
        assert.ok(catalog.agents.some(agent => agent.id === item.relatedAgentId), `${name} relatedAgentId should reference an existing agent`)
    }

    for (const rule of item.effect.selfBuff?.effects ?? []) {
        const valueKey = rule.type === "stacked" ? "valuePerStack" : "value"
        const rankValues = rule.modificationValues?.[valueKey]
        if (!rankValues) continue
        assert.equal(rankValues.length, 5, `${name} ${rule.id} should store five exact modification values`)
        for (let level = 1; level <= 5; level += 1) {
            const materialized = materializeWEngineForModificationLevel(item, level)
            const materializedRule = materialized.effect.selfBuff.effects.find(candidate => candidate.id === rule.id)
            approx(materializedRule[valueKey], rankValues[level - 1], `${name} ${rule.id} modification ${level}`)
        }
    }
}

const agentIds = new Set(catalog.agents.map(item => item.id))
assert.deepEqual(
    attackEngines.filter(item => item.relatedAgentId && !["zzz_wiki_224", "zzz_wiki_991", "zzz_wiki_1159"].includes(item.id)).map(item => [item.id, item.relatedAgentId]),
    [["cloudcleave_radiance", "ye_shunguang"], ["zzz_wiki_211", "zhu_yuan"], ["zzz_wiki_223", "soldier_11"], ["zzz_wiki_225", "ellen_joe"], ["zzz_wiki_1197", "soldier_0_anby"], ["zzz_wiki_1305", "hugo_vlad"], ["zzz_wiki_1553", "seed"], ["zzz_wiki_1586", "orphie_magusa"], ["zzz_wiki_1941", "xixifu"], ["zzz_wiki_2031", "pyrois"], ["zzz_wiki_2162", "sigrid"], ["zzz_wiki_2305", "severian_lowell"]],
    "Maintained Attack agents should receive their signature W-Engine relationship",
)
assert.deepEqual(
    attackEngines.filter(item => ["zzz_wiki_224", "zzz_wiki_991", "zzz_wiki_1159"].includes(item.id)).map(item => [item.id, item.relatedAgentId]),
    [["zzz_wiki_224", "nekomata"], ["zzz_wiki_991", "asaba_harumasa"], ["zzz_wiki_1159", "evelyn_chevalier"]],
    "New PR81 Attack agents should receive their signature W-Engine relationship",
)
assert.ok(agentIds.has("ye_shunguang"))
assert.ok(agentIds.has("soldier_11"))
assert.ok(agentIds.has("sigrid"))

assert.equal(engine("zzz_wiki_117").effect.selfBuff, null, "Fixed Energy restoration should not be misrepresented as Energy Regen")
assert.deepEqual(rules("zzz_wiki_221").map(rule => rule.stat), ["atkPct"], "Cannon Rotor proc damage should not be converted into a generic damage Buff")
assert.deepEqual(rules("zzz_wiki_264").map(rule => rule.stat), ["physicalDmg"], "Housekeeper flat Energy per second should remain text-only")
assert.equal(rules("zzz_wiki_211").find(rule => rule.id.includes("charged"))?.type, "fixed", "Riot Suppressor charges should not multiply the per-hit bonus")
assert.equal(rules("zzz_wiki_211").find(rule => rule.id.includes("charged"))?.stat, "etherDmg", "Riot Suppressor charged hit should remain Ether-only")
assert.equal(rules("zzz_wiki_1941").find(rule => rule.stat === "electricDefIgnore")?.type, "fixed", "Spectral Gaze duration extension should not multiply DEF Ignore")
assert.match(rules("zzz_wiki_2031").find(rule => rule.stat === "etherResIgnore")?.condition ?? "", /佩洛伊斯/, "Corona Husk should preserve its wearer restriction")

const sigridSignatureRules = rules("zzz_wiki_2162")
const sigridBattleEdge = sigridSignatureRules.find(rule => rule.stat === "critDmg")
const sigridBoneChill = sigridSignatureRules.find(rule => rule.stat === "iceResIgnore")
assert.deepEqual(
    [sigridBattleEdge.maxStacks, sigridBattleEdge.defaultStacks, sigridBattleEdge.durationSeconds],
    [2, 2, 25],
    "Sigrid signature should expose a default two-stack 25-second Battle Edge control",
)
assert.equal(sigridBoneChill.activationStacks, 2, "Bone Chill should activate only at two Battle Edge stacks")
assert.equal(sigridBoneChill.stackGroup, sigridBattleEdge.stackGroup, "Battle Edge and Bone Chill should share one stack control")
assert.deepEqual(sigridBoneChill.modificationValues.value, [20, 23, 26, 29, 32], "Bone Chill should store all exact refinement values")

const cloudRules = rules("cloudcleave_radiance")
assert.equal(cloudRules.find(rule => rule.stat === "physicalResIgnore")?.condition, undefined, "Cloudcleave Physical RES Ignore should be unconditional")
assert.equal(cloudRules.find(rule => rule.stat === "dmgBonus")?.condition, "开启以太帷幕", "Cloudcleave damage bonus should require Ether Veil")
assert.equal(cloudRules.find(rule => rule.stat === "critDmg")?.durationSeconds, 40, "Cloudcleave conditional CRIT DMG should retain its duration")

assert.deepEqual(
    rules("zzz_wiki_114")[0].target,
    { kind: "default" },
    "Waning Moon 6s damage bonus should apply to all equipper damage after launching Chain/Ultimate",
)
assert.deepEqual(
    rules("zzz_wiki_118")[0].target.skillTargets,
    [
        { kind: "skillType", skillType: "basic" },
        { kind: "skillTag", skillTag: "dashAttack" },
        { kind: "skillTag", skillTag: "dodgeCounter" },
    ],
    "Lunar Pleniluna should target Basic, Dash Attack, and Dodge Counter explicitly",
)
assert.equal(rules("zzz_wiki_1197").find(rule => rule.id === "effect_wiki_1197_self_electric_dmg")?.activationStacks, 3)
assert.equal(rules("zzz_wiki_1553").find(rule => rule.id === "effect_wiki_1553_self_basic_ultimate_def_ignore")?.activationStacks, 2)
assert.deepEqual(
    rules("zzz_wiki_265")[0].target.skillTargets,
    [{ kind: "skillType", skillType: "basic" }, { kind: "skillTag", skillTag: "dashAttack" }],
    "Drill Rig should target Basic and Dash Attacks without broadening to all Dodge moves",
)

const baseInput = catalog.examples.yeShunguang.input
const brimstoneRule = rules("zzz_wiki_223")[0]
assert.equal(engine("zzz_wiki_223").level60.advancedStat.mode, "flat", "Brimstone ATK advanced stat should use the base-ATK percentage representation")
assert.equal(engine("zzz_wiki_223").level60.advancedStat.basis, "baseAtk", "Brimstone ATK advanced stat should use Base ATK as its basis")
assert.equal(brimstoneRule.defaultStacks, 5, "Brimstone should default to five ATK stacks")
assert.deepEqual(brimstoneRule.coverage, { default: 1, min: 0, max: 1, step: 0.1 }, "Brimstone ATK stacks should expose independent coverage")
const brimstone = calculateInCombatPanel(catalog, {
    ...baseInput,
    wEngineId: "zzz_wiki_223",
    wEngineModificationLevel: 5,
    combatBuffs: { activeBuffIds: ["wEngine:zzz_wiki_223.self"] },
})
approx(brimstone.inCombat.buffTotals.atkPctOutOfCombat, 0.35, "Brimstone rank 5 should apply five default ATK stacks")

const brimstoneFullStacks = calculateInCombatPanel(catalog, {
    ...baseInput,
    wEngineId: "zzz_wiki_223",
    wEngineModificationLevel: 5,
    combatBuffs: {
        activeBuffIds: ["wEngine:zzz_wiki_223.self"],
        runtimeInputs: {
            "wEngine:zzz_wiki_223.self": {
                effects: {
                    effect_wiki_223_self_atk: { stacks: 8 },
                },
            },
        },
    },
})
approx(brimstoneFullStacks.inCombat.buffTotals.atkPctOutOfCombat, 0.56, "Brimstone rank 5 should allow eight exact ATK stacks")

const deepSeaVisitor = calculateInCombatPanel(catalog, {
    ...baseInput,
    wEngineId: "zzz_wiki_225",
    wEngineModificationLevel: 5,
    combatBuffs: { activeBuffIds: ["wEngine:zzz_wiki_225.self"] },
})
approx(deepSeaVisitor.inCombat.buffTotals.iceDmg, 0.5, "Deep Sea Visitor rank 5 should apply exact Ice DMG")
approx(deepSeaVisitor.inCombat.buffTotals.critRate, 0.4, "Deep Sea Visitor rank 5 should allow both independent CRIT Rate Buffs")

console.log("attack W-Engine catalog tests passed")
