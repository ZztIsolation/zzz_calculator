import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"

import {
    buildMeta,
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"
import { teamRequirementMatches } from "../core/shared-combat.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)

const FIELD_BUFF_IDS = {
    cuixin: "field.critical_assault.v3_1.p1.cuixin",
    luli: "field.critical_assault.v3_1.p1.luli",
    guixi: "field.critical_assault.v3_1.p1.guixi",
    pojing: "field.critical_assault.v3_1.p2.pojing",
    luliPhase2: "field.critical_assault.v3_1.p2.luli",
    zhishuang: "field.critical_assault.v3_1.p2.zhishuang",
    cuixinPhase3: "field.critical_assault.v3_1.p3.cuixin",
    bingxi: "field.critical_assault.v3_1.p3.bingxi",
    yixi: "field.critical_assault.v3_1.p3.yixi",
    jifeng: "field.critical_assault.v3_2.p2.jifeng",
    shijinPhase2: "field.critical_assault.v3_2.p2.shijin",
    tanlie: "field.critical_assault.v3_2.p2.tanlie",
    mingfeng: "field.defense_v5.v3_2.p3.mingfeng_cidian",
    qinyin: "field.defense_v5.v3_2.p3.qinyin_gongzhen",
    shana: "field.defense_v5.v3_2.p3.shana_rongguang",
    wenyin: "field.defense_v5.v3_1.p1.wenyin_gongzhen",
    zhongmuDefense31: "field.defense_v5.v3_1.p1.zhongmu_xiezou",
    shuanglei: "field.defense_v5.v3_1.p1.shuanglei_pofeng",
    zhuoluan: "field.defense_v5.v3_1.p2.zhuoluan_xuanwo",
    guiyu: "field.defense_v5.v3_1.p2.guiyu_qijue",
    guanche: "field.defense_v5.v3_1.p2.guanche_shuanghan",
    huanyan: "field.defense_v5.v3_1.p3.huanyan_shifeng",
    wenyinPhase3: "field.defense_v5.v3_1.p3.wenyin_gongzhen",
    yulei: "field.defense_v5.v3_1.p3.yulei_guanmang",
    zhongmu: "field.defense_v5.v3_0.p3.zhongmu_xiezou",
    lianshi: "field.defense_v5.v3_0.p3.lianshi_huilu",
    lingdu: "field.defense_v5.v3_0.p3.lingdu_xingdong",
    yanwang: "field.critical_assault.v3_0.p3.yanwang",
    linxi: "field.critical_assault.v3_0.p3.linxi",
    gouxi: "field.critical_assault.v3_0.p3.gouxi",
}

const EFFECT_IDS = {
    cuixinCrit: "field_critical_assault_v3_1_p1_cuixin_crit_dmg",
    cuixinAtk: "field_critical_assault_v3_1_p1_cuixin_attack_atk",
    luliProficiency: "field_critical_assault_v3_1_p1_luli_anomaly_proficiency",
    luliAnomaly: "field_critical_assault_v3_1_p1_luli_anomaly_damage",
    luliRes: "field_critical_assault_v3_1_p1_luli_enemy_res_reduction",
    guixiDef: "field_critical_assault_v3_1_p1_guixi_enemy_def_reduction",
    pojingSheer: "field_critical_assault_v3_1_p2_pojing_rupture_sheer_dmg",
    luliPhase2Proficiency: "field_critical_assault_v3_1_p2_luli_anomaly_proficiency",
    luliPhase2Anomaly: "field_critical_assault_v3_1_p2_luli_anomaly_damage",
    luliPhase2Res: "field_critical_assault_v3_1_p2_luli_enemy_res_reduction",
    yixiAnomaly: "field_critical_assault_v3_1_p3_yixi_anomaly_damage",
    yixiAtk: "field_critical_assault_v3_1_p3_yixi_atk",
    wenyinAnomaly: "field_defense_v5_v3_1_p1_wenyin_attribute_anomaly_damage",
    zhuoluanProficiency: "field_defense_v5_v3_1_p2_zhuoluan_anomaly_proficiency",
    wenyinPhase3Anomaly: "field_defense_v5_v3_1_p3_wenyin_attribute_anomaly_damage",
    lianshiRes: "field_defense_v5_v3_0_p3_lianshi_anomaly_res_ignore",
    yanwangAtk: "field_critical_assault_v3_0_p3_yanwang_chain_atk",
    linxiRes: "field_critical_assault_v3_0_p3_linxi_enemy_res_reduction",
    linxiAnomaly: "field_critical_assault_v3_0_p3_linxi_anomaly_damage",
    gouxiAnomalyDef: "field_critical_assault_v3_0_p3_gouxi_anomaly_def_reduction",
    gouxiDisorderDef: "field_critical_assault_v3_0_p3_gouxi_disorder_def_reduction",
}

const EXPECTED_NAMES = {
    [FIELD_BUFF_IDS.cuixin]: "摧心",
    [FIELD_BUFF_IDS.luli]: "勠力",
    [FIELD_BUFF_IDS.guixi]: "诡袭",
    [FIELD_BUFF_IDS.pojing]: "破境",
    [FIELD_BUFF_IDS.luliPhase2]: "勠力",
    [FIELD_BUFF_IDS.zhishuang]: "制霜",
    [FIELD_BUFF_IDS.cuixinPhase3]: "摧心",
    [FIELD_BUFF_IDS.bingxi]: "冰袭",
    [FIELD_BUFF_IDS.yixi]: "异袭",
    [FIELD_BUFF_IDS.jifeng]: "极锋",
    [FIELD_BUFF_IDS.shijinPhase2]: "蚀烬",
    [FIELD_BUFF_IDS.tanlie]: "坍裂",
    [FIELD_BUFF_IDS.mingfeng]: "鸣风刺电",
    [FIELD_BUFF_IDS.qinyin]: "秦音共振",
    [FIELD_BUFF_IDS.shana]: "刹那熔光",
    [FIELD_BUFF_IDS.wenyin]: "紊音共振",
    [FIELD_BUFF_IDS.zhongmuDefense31]: "终幕协奏",
    [FIELD_BUFF_IDS.shuanglei]: "霜雷破锋",
    [FIELD_BUFF_IDS.zhuoluan]: "灼乱漩涡",
    [FIELD_BUFF_IDS.guiyu]: "诡域奇谲",
    [FIELD_BUFF_IDS.guanche]: "贯彻霜寒",
    [FIELD_BUFF_IDS.huanyan]: "幻霜蚀锋",
    [FIELD_BUFF_IDS.wenyinPhase3]: "紊音共振",
    [FIELD_BUFF_IDS.yulei]: "御雷贯芒",
    [FIELD_BUFF_IDS.zhongmu]: "终幕协奏",
    [FIELD_BUFF_IDS.lianshi]: "链式回路",
    [FIELD_BUFF_IDS.lingdu]: "零度行动",
    [FIELD_BUFF_IDS.yanwang]: "湮亡",
    [FIELD_BUFF_IDS.linxi]: "凛息",
    [FIELD_BUFF_IDS.gouxi]: "构析",
}

const DEFENSE_3_0_IDS = [FIELD_BUFF_IDS.zhongmu, FIELD_BUFF_IDS.lianshi, FIELD_BUFF_IDS.lingdu]
const DEFENSE_3_1_PHASE_1_IDS = [FIELD_BUFF_IDS.wenyin, FIELD_BUFF_IDS.zhongmuDefense31, FIELD_BUFF_IDS.shuanglei]
const DEFENSE_3_1_PHASE_2_IDS = [FIELD_BUFF_IDS.zhuoluan, FIELD_BUFF_IDS.guiyu, FIELD_BUFF_IDS.guanche]
const DEFENSE_3_1_PHASE_3_IDS = [FIELD_BUFF_IDS.huanyan, FIELD_BUFF_IDS.wenyinPhase3, FIELD_BUFF_IDS.yulei]
const DEFENSE_3_1_IDS = [...DEFENSE_3_1_PHASE_1_IDS, ...DEFENSE_3_1_PHASE_2_IDS, ...DEFENSE_3_1_PHASE_3_IDS]
const DEFENSE_3_2_PHASE_3_IDS = [FIELD_BUFF_IDS.mingfeng, FIELD_BUFF_IDS.qinyin, FIELD_BUFF_IDS.shana]
const CRITICAL_ASSAULT_3_1_IDS = [
    FIELD_BUFF_IDS.cuixin,
    FIELD_BUFF_IDS.luli,
    FIELD_BUFF_IDS.guixi,
]
const CRITICAL_ASSAULT_3_1_PHASE_2_IDS = [
    FIELD_BUFF_IDS.pojing,
    FIELD_BUFF_IDS.luliPhase2,
    FIELD_BUFF_IDS.zhishuang,
]
const CRITICAL_ASSAULT_3_1_PHASE_3_IDS = [
    FIELD_BUFF_IDS.cuixinPhase3,
    FIELD_BUFF_IDS.bingxi,
    FIELD_BUFF_IDS.yixi,
]
const PHASE_2_IDS = [...DEFENSE_3_1_PHASE_2_IDS, ...CRITICAL_ASSAULT_3_1_PHASE_2_IDS]
const PHASE_3_IDS = [...DEFENSE_3_1_PHASE_3_IDS, ...CRITICAL_ASSAULT_3_1_PHASE_3_IDS]
const VERSION_3_1_IDS = [
    ...DEFENSE_3_1_IDS,
    ...CRITICAL_ASSAULT_3_1_IDS,
    ...CRITICAL_ASSAULT_3_1_PHASE_2_IDS,
    ...CRITICAL_ASSAULT_3_1_PHASE_3_IDS,
]
const CRITICAL_ASSAULT_3_2_PHASE_2_IDS = [
    FIELD_BUFF_IDS.jifeng,
    FIELD_BUFF_IDS.shijinPhase2,
    FIELD_BUFF_IDS.tanlie,
]

const ALL_RES_IGNORE_BUFF_IDS = [
    "liuyin.cinema_1.good_review_res_ignore",
    "lucia_elowen.cinema_1_dream_song_res_ignore",
    "field.defense_v5.v3_0.p2.jijing_chefeng",
    FIELD_BUFF_IDS.yanwang,
    FIELD_BUFF_IDS.yixi,
]
const ELEMENT_RES_IGNORE_STATS = new Set([
    "physicalResIgnore",
    "fireResIgnore",
    "iceResIgnore",
    "electricResIgnore",
    "etherResIgnore",
    "windResIgnore",
])

function approx(actual, expected, message) {
    assert.ok(
        Math.abs(Number(actual) - Number(expected)) < 1e-6,
        `${message}: expected ${expected}, got ${actual}`,
    )
}

function fieldBuff(id) {
    const buff = catalog.combatBuffs.find(item => item.id === id)
    assert.ok(buff, `Field Buff should exist: ${id}`)
    return buff
}

for (const id of Object.values(FIELD_BUFF_IDS)) {
    const buff = fieldBuff(id)
    assert.equal(buff.name?.zhCN, EXPECTED_NAMES[id], `${id} should keep its maintained name`)
    assert.equal(buff.sourceType, "field", `${id} should be a field Buff`)
    assert.equal(buff.scope, "inCombat", `${id} should be an in-combat Buff`)
    const isDefense = DEFENSE_3_0_IDS.includes(id) || DEFENSE_3_1_IDS.includes(id) || DEFENSE_3_2_PHASE_3_IDS.includes(id)
    const isVersion31 = VERSION_3_1_IDS.includes(id)
    const isVersion32 = id.includes(".v3_2.")
    const isPhase2 = PHASE_2_IDS.includes(id)
    const isPhase3 = PHASE_3_IDS.includes(id)
    assert.deepEqual(buff.period, {
        modeId: isDefense ? "defense_v5" : "critical_assault",
        gameVersion: isVersion32 ? "3.2" : isVersion31 ? "3.1" : "3.0",
        phaseNo: isVersion32 && CRITICAL_ASSAULT_3_2_PHASE_2_IDS.includes(id) ? 2 : isVersion32 && DEFENSE_3_2_PHASE_3_IDS.includes(id) ? 3 : isPhase3 ? 3 : isPhase2 ? 2 : isVersion31 ? 1 : 3,
        phaseName: { zhCN: isVersion32 ? (CRITICAL_ASSAULT_3_2_PHASE_2_IDS.includes(id) ? "第二期" : DEFENSE_3_2_PHASE_3_IDS.includes(id) ? "第三期" : "第一期") : isPhase3 ? "第三期" : isPhase2 ? "第二期" : isVersion31 ? "第一期" : "第三期" },
    })
    assert.equal(buff.source?.zhCN, isDefense ? "防卫战 v5" : "危局强袭战")
    assert.equal(buff.sourcePeriod?.zhCN, isVersion32 ? `3.2版本${CRITICAL_ASSAULT_3_2_PHASE_2_IDS.includes(id) ? "第二期" : DEFENSE_3_2_PHASE_3_IDS.includes(id) ? "第三期" : "第一期"}` : isPhase3 ? "3.1版本第三期" : isPhase2 ? "3.1版本第二期" : isVersion31 ? "3.1版本第一期" : "3.0版本第三期")

    const validation = validateMaintenanceItem("field-buffs", buff, {
        items: catalog.combatBuffs,
        currentId: id,
        agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, `${id} should pass field Buff validation: ${JSON.stringify(validation.errors)}`)
}

const allFieldBuffs = catalog.combatBuffs.filter(buff => buff.sourceType === "field")
assert.equal(allFieldBuffs.length, 81, "Field Buff catalog should keep all maintained entries")
const visibleFieldBuffs = buildMeta(catalog).fieldCombatBuffs
assert.equal(visibleFieldBuffs.length, 78, "Only 3.4 phase 3 Defense should remain hidden")
assert.deepEqual(
    allFieldBuffs
        .filter(buff => buff.period?.modeId === "defense_v5" && buff.period?.gameVersion === "3.1" && buff.period?.phaseNo === 3)
        .map(buff => buff.id),
    DEFENSE_3_1_PHASE_3_IDS,
    "Defense Battle 3.1 phase 3 should keep its three authored entries in catalog order",
)
for (const buff of allFieldBuffs) {
    assert.ok(buff.effects.length > 0, `${buff.id} should expose structured effects`)
    for (const effect of buff.effects) {
        if (effect.requirement?.team) {
            assert.equal(effect.coverage, undefined)
            continue
        }
        assert.deepEqual(
            effect.coverage,
            { default: 1, min: 0, max: 1, step: 0.1 },
            `${buff.id}.${effect.id} should expose standard independent coverage`,
        )
    }
}

const CRITICAL_ASSAULT_3_2_PHASE_1_IDS = {
    shijin: "field.critical_assault.v3_2.p1.shijin",
    yaoshuang: "field.critical_assault.v3_2.p1.yaoshuang",
    ruilie: "field.critical_assault.v3_2.p1.ruilie",
}
const CRITICAL_ASSAULT_3_2_PHASE_3_IDS = {
    linlie: "field.critical_assault.v3_2.p3.linlie",
    poyu: "field.critical_assault.v3_2.p3.poyu",
    fengren: "field.critical_assault.v3_2.p3.fengren",
}
const DEFENSE_3_2_PHASE_1_IDS = {
    shiren: "field.defense_v5.v3_2.p1.shiren_cuijian",
    yichao: "field.defense_v5.v3_2.p1.yichao_miyong",
    shiguang: "field.defense_v5.v3_2.p1.shiguang_ranmeng",
}
const DEFENSE_3_2_EFFECT_IDS = {
    shirenSharp: "field_defense_v5_v3_2_p1_shiren_sharp_dmg",
    shirenDef: "field_defense_v5_v3_2_p1_shiren_def_pct",
    shirenStun: "field_defense_v5_v3_2_p1_shiren_stun_vulnerable",
    yichaoAnomaly: "field_defense_v5_v3_2_p1_yichao_anomaly_damage",
    yichaoProficiency: "field_defense_v5_v3_2_p1_yichao_anomaly_proficiency",
    shiguangEther: "field_defense_v5_v3_2_p1_shiguang_ether_dmg",
    shiguangProficiency: "field_defense_v5_v3_2_p1_shiguang_anomaly_proficiency",
    shiguangStun: "field_defense_v5_v3_2_p1_shiguang_stun_vulnerable",
}
const EXPECTED_DEFENSE_3_2_PHASE_1_NAMES = {
    [DEFENSE_3_2_PHASE_1_IDS.shiren]: "矢刃摧坚",
    [DEFENSE_3_2_PHASE_1_IDS.yichao]: "异潮弥涌",
    [DEFENSE_3_2_PHASE_1_IDS.shiguang]: "蚀光染梦",
}
const EXPECTED_3_2_PHASE_1_NAMES = {
    [CRITICAL_ASSAULT_3_2_PHASE_1_IDS.shijin]: "蚀烬",
    [CRITICAL_ASSAULT_3_2_PHASE_1_IDS.yaoshuang]: "曜霜",
    [CRITICAL_ASSAULT_3_2_PHASE_1_IDS.ruilie]: "锐裂",
}
const EXPECTED_3_2_PHASE_2_NAMES = {
    [FIELD_BUFF_IDS.jifeng]: "极锋",
    [FIELD_BUFF_IDS.shijinPhase2]: "蚀烬",
    [FIELD_BUFF_IDS.tanlie]: "坍裂",
}
const EXPECTED_3_2_PHASE_3_NAMES = {
    [CRITICAL_ASSAULT_3_2_PHASE_3_IDS.linlie]: "凛冽",
    [CRITICAL_ASSAULT_3_2_PHASE_3_IDS.poyu]: "破御",
    [CRITICAL_ASSAULT_3_2_PHASE_3_IDS.fengren]: "锋刃",
}
for (const id of Object.values(CRITICAL_ASSAULT_3_2_PHASE_1_IDS)) {
    const buff = fieldBuff(id)
    assert.equal(buff.name?.zhCN, EXPECTED_3_2_PHASE_1_NAMES[id], `${id} should keep its maintained name`)
    assert.deepEqual(buff.period, {
        modeId: "critical_assault",
        gameVersion: "3.2",
        phaseNo: 1,
        phaseName: { zhCN: "第一期" },
    })
    assert.equal(buff.source?.zhCN, "危局强袭战")
    assert.equal(buff.sourcePeriod?.zhCN, "3.2版本第一期")
    const validation = validateMaintenanceItem("field-buffs", buff, {
        items: catalog.combatBuffs,
        currentId: id,
        agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, `${id} should pass field Buff validation: ${JSON.stringify(validation.errors)}`)
}
assert.equal(
    fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_1_IDS.shijin).description.zhCN,
    "队伍中存在2/3名[异常]特性的代理人时，全队的异常精通分别提升20/60点，异常积蓄效率分别提升10%/20%。代理人使敌人进入属性异常状态后，敌人的防御力降低10%，持续10秒，重复触发时刷新持续时间。",
    "Shijin should preserve the complete source text, including the descriptive-only anomaly buildup efficiency clause",
)
assert.equal(
    fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_1_IDS.yaoshuang).description.zhCN,
    "[强攻]特性的代理人的冰属性伤害提升20%。代理人的暴击伤害提升30%，攻击处于失衡状态的敌人时，该敌人的失衡易伤倍率额外提升20%，持续20秒，重复触发时刷新持续时间。",
    "Yaoshuang should preserve the complete source text",
)
assert.equal(
    fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_1_IDS.ruilie).description.zhCN,
    "代理人的穿透率提升5%，攻击命中敌人时无视其15%的电属性伤害抗性。代理人发动[强化特殊技]、[特殊技]后，锐化伤害提升20%，防御力提升10%，持续20秒，重复触发时刷新持续时间。",
    "Ruilie should preserve the complete source text",
)

for (const id of CRITICAL_ASSAULT_3_2_PHASE_2_IDS) {
    const buff = fieldBuff(id)
    assert.equal(buff.name?.zhCN, EXPECTED_3_2_PHASE_2_NAMES[id], `${id} should keep its maintained name`)
    assert.deepEqual(buff.period, {
        modeId: "critical_assault",
        gameVersion: "3.2",
        phaseNo: 2,
        phaseName: { zhCN: "第二期" },
    })
    assert.equal(buff.source?.zhCN, "危局强袭战")
    assert.equal(buff.sourcePeriod?.zhCN, "3.2版本第二期")
    const validation = validateMaintenanceItem("field-buffs", buff, {
        items: catalog.combatBuffs,
        currentId: id,
        agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, `${id} should pass field Buff validation: ${JSON.stringify(validation.errors)}`)
}
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.jifeng).description.zhCN,
    "代理人的锐化伤害提升15%，防御力提升15%。代理人发动[强化特殊技]、[特殊技]、[终结技]后，攻击命中敌人时无视其20%的电属性伤害抗性，持续20秒，重复触发时刷新持续时间。",
    "Jifeng should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.shijinPhase2).description.zhCN,
    "队伍中存在2/3名[异常]特性的代理人时，全队的异常精通分别提升20/60点，异常积蓄效率分别提升10%/20%。代理人使敌人进入属性异常状态后，敌人的防御力降低10%，持续10秒，重复触发时刷新持续时间。",
    "Phase 2 Shijin should preserve the descriptive-only buildup clause",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.tanlie).description.zhCN,
    "代理人的以太伤害和物理属性伤害提升25%，[击破]特性的代理人造成的失衡值提升20%。代理人使敌人进入失衡状态后，敌人的失衡易伤倍率提升40%，且失衡恢复速度降低15%，持续20秒，重复触发时刷新持续时间。",
    "Tanlie should preserve the descriptive-only recovery clause",
)

for (const id of Object.keys(EXPECTED_3_2_PHASE_3_NAMES)) {
    const buff = fieldBuff(id)
    assert.equal(buff.name?.zhCN, EXPECTED_3_2_PHASE_3_NAMES[id])
    assert.deepEqual(buff.period, {
        modeId: "critical_assault",
        gameVersion: "3.2",
        phaseNo: 3,
        phaseName: { zhCN: "第三期" },
    })
    assert.equal(buff.sourcePeriod?.zhCN, "3.2版本第三期")
    const validation = validateMaintenanceItem("field-buffs", buff, {
        items: catalog.combatBuffs,
        currentId: id,
        agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, `${id} should pass field Buff validation: ${JSON.stringify(validation.errors)}`)
}
assert.equal(
    fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_3_IDS.linlie).description.zhCN,
    "代理人的冰属性伤害提升15%，异常精通提升60点。\n代理人对敌人触发[异放]或[紊乱]时，全队造成的属性异常伤害和[紊乱]伤害提升25%，同时积蓄效率提升15%，持续15秒，重复触发时刷新持续时间。",
)
assert.deepEqual(
    fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_3_IDS.linlie).effects.map(effect => [effect.stat, effect.target?.settlementType ?? "default"]),
    [["iceDmg", "default"], ["anomalyProficiency", "default"], ["anomalyDamageBonus", "default"], ["disorderDamageBonus", "disorder"]],
)
assert.deepEqual(
    fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_3_IDS.poyu).effects.map(effect => [effect.stat, effect.value]),
    [["atkPct", 20], ["critDmg", 50]],
)
assert.deepEqual(
    fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_3_IDS.fengren).effects.map(effect => [effect.stat, effect.value]),
    [["defPct", 15], ["sharpDmgBonus", 15], ["electricDmg", 30], ["windDmg", 30]],
)
assert.equal(fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_3_IDS.poyu).description.zhCN,
    "代理人对敌人造成的失衡值提升20%。\n[强攻]特性的代理人攻击力提升20%，发动[终结技]后自身暴击伤害提升50%，持续20秒，重复触发时刷新持续时间。")
assert.equal(fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_3_IDS.fengren).description.zhCN,
    "代理人的防御力提升15%，锐化伤害提升15%。\n[击破]特性的代理人的[强化特殊技]造成的失衡值提升20%。代理人发动[强化特殊技]、[特殊技]后，电属性伤害和风属性伤害提升30%，持续15秒，重复触发时刷新持续时间。")

for (const id of Object.values(DEFENSE_3_2_PHASE_1_IDS)) {
    const buff = fieldBuff(id)
    assert.equal(buff.name?.zhCN, EXPECTED_DEFENSE_3_2_PHASE_1_NAMES[id], `${id} should keep its maintained name`)
    assert.deepEqual(buff.period, {
        modeId: "defense_v5",
        gameVersion: "3.2",
        phaseNo: 1,
        phaseName: { zhCN: "第一期" },
    })
    assert.equal(buff.source?.zhCN, "防卫战 v5")
    assert.equal(buff.sourcePeriod?.zhCN, "3.2版本第一期")
    const validation = validateMaintenanceItem("field-buffs", buff, {
        items: catalog.combatBuffs,
        currentId: id,
        agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, `${id} should pass field Buff validation: ${JSON.stringify(validation.errors)}`)
}
assert.equal(
    fieldBuff(DEFENSE_3_2_PHASE_1_IDS.shiren).description.zhCN,
    "代理人的锐化伤害提升25%，防御力提升15%。代理人命中敌人且触发暴击后，若敌人处于失衡状态，失衡易伤倍率提升20%，持续10秒，重复触发时刷新持续时间。",
    "Shiren Cuijian should preserve the complete source text",
)
assert.equal(
    fieldBuff(DEFENSE_3_2_PHASE_1_IDS.yichao).description.zhCN,
    "代理人造成的异常积蓄效率提升15%，造成的属性异常伤害提升20%。若队伍内有2名/3名[异常]特性的代理人，代理人的异常精通分别提升20/60点。",
    "Yichao Miyong should preserve the complete source text, including the descriptive-only anomaly buildup efficiency clause",
)
assert.equal(
    fieldBuff(DEFENSE_3_2_PHASE_1_IDS.shiguang).description.zhCN,
    "代理人的以太伤害提升20%，异常精通提升20点。代理人使敌人进入属性异常状态后，失衡易伤倍率提升20%，持续15秒，重复触发时刷新持续时间。",
    "Shiguang Ranmeng should preserve the complete source text",
)

assert.equal(
    fieldBuff(FIELD_BUFF_IDS.cuixin).description.zhCN,
    "代理人的暴击伤害提升30%。[强攻]特性的代理人攻击力提升10%，[普通攻击]命中时造成的伤害提升30%，并无视敌人15%的防御。",
    "Cuixin should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.luli).description.zhCN,
    "队伍内存在2/3名[异常]特性代理人时，全队的异常精通分别提升30点/70点，造成的属性异常伤害分别提升10%/25%。对敌人施加属性异常效果后，敌人的全属性伤害抗性降低15%，持续10秒，重复触发时刷新持续时间。",
    "Luli should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.guixi).description.zhCN,
    "代理人的攻击力提升10%，异常精通提升30点，暴击伤害提升40%。代理人对敌人施加属性异常效果后，其防御力降低10%，持续10秒，重复触发时刷新持续时间。",
    "Guixi should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.wenyin).description.zhCN,
    "若队伍内有2名/3名[异常]特性的代理人，代理人造成的属性异常伤害提升10%/60%，全队入场时初始获得500/1500点喧响值。",
    "Wenyin Gongzhen should preserve the complete source text, including the descriptive-only initial Decibel clause",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.zhongmuDefense31).description.zhCN,
    "代理人的[终结技]、[连携技]造成的伤害提升40%。[连携技]命中敌人后，其失衡易伤倍率提升20%，失衡恢复速度降低15%，持续15秒，重复触发时刷新持续时间。",
    "Defense Battle Zhongmu Xiezou should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.shuanglei).description.zhCN,
    "代理人的冰属性伤害和电属性伤害提升30%。[强攻]特性的代理人发动[强化特殊技]后，自身暴击伤害提升30%，持续20秒，重复触发时刷新持续时间。",
    "Shuanglei Pofeng should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.zhuoluan).description.zhCN,
    "代理人造成的属性异常伤害提升15%。若队伍内有2名/3名[异常]特性的代理人，代理人的异常精通提升40点/120点。",
    "Zhuoluan Xuanwo should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.guiyu).description.zhCN,
    "代理人的以太属性伤害提升20%。代理人使敌人进入属性异常状态后，其防御力降低15%，全属性伤害抗性降低15%，持续10秒，重复触发时刷新持续时间。",
    "Guiyu Qijue should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.guanche).description.zhCN,
    "[强攻]特性的代理人的[普通攻击]命中敌人时，无视其30%的冰属性伤害抗性。[强攻]特性的代理人发动[连携技]和[强化特殊技]后，自身冰属性伤害提升20%，暴击伤害提升40%，持续15秒，重复触发时刷新持续时间。",
    "Guanche Shuanghan should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.huanyan).description.zhCN,
    "代理人的以太属性伤害和冰属性伤害提升35%，暴击伤害提升25%。[强攻]特性的代理人攻击命中失衡状态中的敌人后，其防御力降低25%，持续5秒，重复触发时刷新持续时间。",
    "Huanyan Shifeng should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.wenyinPhase3).description.zhCN,
    "若队伍内有2名/3名[异常]特性的代理人，代理人造成的属性异常伤害提升10%/60%，全队入场时初始获得500/1500点喧响值。",
    "Phase 3 Wenyin Gongzhen should preserve the complete source text, including the descriptive-only initial Decibel clause",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.yulei).description.zhCN,
    "代理人攻击命中敌人时无视其20%的电属性伤害抗性。代理人发动[强化特殊技]后，自身暴击率提升5%，暴击伤害提升20%，持续15秒，重复触发时刷新持续时间。",
    "Yulei Guanman should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.pojing).description.zhCN,
    "[命破]特性的代理人贯穿伤害提升15%。处于[以太帷幕]中的代理人，以太属性伤害提升25%，攻击命中敌人后使其失衡易伤倍率提升25%，持续10秒，重复触发时刷新持续时间。",
    "Pojing should retain only modeled damage-relevant source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.luliPhase2).description.zhCN,
    "队伍内存在2/3名[异常]特性代理人时，全队的异常精通分别提升30点/70点，造成的属性异常伤害分别提升10%/25%。对敌人施加属性异常效果后，敌人的全属性伤害抗性降低15%，持续10秒，重复触发时刷新持续时间。",
    "Phase 2 Luli should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.zhishuang).description.zhCN,
    "[强攻]特性的代理人攻击力提升25%，[普通攻击]、[强化特殊技]、[连携技]命中敌人时，无视其30%的冰属性伤害抗性和以太属性伤害抗性。代理人命中处于失衡状态的敌人时，其失衡易伤提升40%，持续5秒，重复触发时刷新持续时间。",
    "Zhishuang should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.cuixinPhase3).description.zhCN,
    "代理人的暴击伤害提升30%。[强攻]特性的代理人攻击力提升10%，[普通攻击]命中时造成的伤害提升30%，并无视敌人15%的防御力。",
    "Phase 3 Cuixin should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.bingxi).description.zhCN,
    "代理人的[普通攻击]、[终结技]造成的伤害提升30%。[强攻]特性的代理人攻击命中敌人时，无视其20%的冰属性伤害抗性。代理人发动[强化特殊技]后，自身的冰属性伤害提升30%，持续15秒，重复触发时刷新持续时间。",
    "Bingxi should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.yixi).description.zhCN,
    "队伍中存在2/3名[异常]特性的代理人时，全队造成的属性异常伤害分别提升10%/30%，全队的攻击力分别提升5%/15%。对敌人造成属性异常伤害时，无视其10%的全属性伤害抗性与10%的防御力。",
    "Yixi should preserve the complete source text",
)
assert.equal(JSON.stringify(CRITICAL_ASSAULT_3_1_PHASE_2_IDS.map(fieldBuff)).includes("秽息盾削减值"), false)

assert.equal(
    fieldBuff(FIELD_BUFF_IDS.zhongmu).description.zhCN,
    "代理人的[终结技]、[连携技]造成的伤害提升40%。[连携技]命中敌人后，其失衡易伤倍率提升20%，失衡恢复速度降低15%，持续15秒，重复触发时刷新持续时间。",
    "Zhongmu should preserve the complete source text, including the descriptive-only stun recovery clause",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.lianshi).description.zhCN,
    "代理人的异常精通提升20点，造成的属性异常伤害提升15%。若队伍内有1名/2名[异常]特性的代理人，代理人的属性异常伤害命中敌人时无视其5%/15%全属性伤害抗性。",
    "Lianshi should preserve the complete source text",
)
assert.equal(
    fieldBuff(FIELD_BUFF_IDS.lingdu).description.zhCN,
    "代理人的冰属性伤害和以太属性伤害提升30%。代理人的[普通攻击]和[连携技]造成的伤害提升20%，造成的暴击伤害提升35%。",
    "Lingdu should preserve the complete source text",
)

const allCatalogBuffs = [
    ...(catalog.combatBuffs ?? []),
    ...(catalog.teammateCombatBuffs ?? []),
]
for (const id of ALL_RES_IGNORE_BUFF_IDS) {
    const buff = allCatalogBuffs.find(item => item.id === id)
    assert.ok(buff, `All-attribute RES-ignore Buff should exist: ${id}`)
    assert.deepEqual(
        buff.effects.filter(effect => effect.stat === "allResIgnore" || ELEMENT_RES_IGNORE_STATS.has(effect.stat))
            .map(effect => effect.stat),
        ["allResIgnore"],
        `${id} should store all-attribute RES ignore as one rule`,
    )
}

const miyabiInput = {
    agentId: "hoshimi_miyabi",
    wEngineId: "hailfall_star_palace",
    driveDiscs: [],
}

const miyabiSkillRefs = {
    basic: {
        agentSkillId: "hoshimi_miyabi",
        categoryId: "basic",
        moveId: "frost_moon",
        rowId: "charge_3",
        level: 12,
    },
    chain: {
        agentSkillId: "hoshimi_miyabi",
        categoryId: "chain",
        moveId: "chain_spring_arrival",
        rowId: "damage",
        level: 12,
    },
    ultimate: {
        agentSkillId: "hoshimi_miyabi",
        categoryId: "chain",
        moveId: "ultimate_lingering_snow",
        rowId: "damage",
        level: 12,
    },
}

function iceTarget() {
    return {
        defense: 953,
        levelCoefficient: 794,
        resistanceByElement: { ice: 20 },
    }
}

function calculateSkill(fieldBuffId, skillRef, runtime = {}) {
    return calculateInCombatPanel(catalog, {
        ...miyabiInput,
        combatBuffs: {
            activeBuffIds: [fieldBuffId],
            runtimeInputs: {
                [fieldBuffId]: runtime,
            },
        },
        damage: {
            skillRef,
            target: iceTarget(),
        },
    })
}

function calculateAttackBasic(fieldBuffId, runtime = {}, damageElement = "") {
    return calculateInCombatPanel(catalog, {
        ...catalog.examples.yeShunguang.input,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [fieldBuffId],
            runtimeInputs: { [fieldBuffId]: runtime },
        },
        damage: {
            skillRef: {
                agentSkillId: "ye_shunguang",
                categoryId: "basic",
                moveId: "quick_sword",
                rowId: "hit_1",
                level: 12,
            },
            ...(damageElement ? { damageElement } : {}),
            target: {
                defense: 953,
                levelCoefficient: 794,
                ...(damageElement ? { resistanceByElement: { [damageElement]: 20 } } : {}),
            },
        },
    })
}

const cuixinAttack = calculateAttackBasic(FIELD_BUFF_IDS.cuixin)
approx(
    cuixinAttack.inCombat.panel.atk - cuixinAttack.outOfCombat.panel.atk,
    cuixinAttack.outOfCombat.panel.atk * 0.1,
    "Cuixin should grant Attack agents 10% of out-of-combat ATK",
)

const cuixinPhase3Attack = calculateAttackBasic(FIELD_BUFF_IDS.cuixinPhase3)
approx(
    cuixinPhase3Attack.inCombat.panel.atk - cuixinPhase3Attack.outOfCombat.panel.atk,
    cuixinPhase3Attack.outOfCombat.panel.atk * 0.1,
    "Phase 3 Cuixin should grant Attack agents 10% of out-of-combat ATK",
)
approx(
    cuixinPhase3Attack.inCombat.panel.critDmg - cuixinPhase3Attack.outOfCombat.panel.critDmg,
    0.3,
    "Phase 3 Cuixin should grant 30% CRIT DMG",
)
approx(cuixinPhase3Attack.damage.multipliers.directDamageBonus, 0.3, "Phase 3 Cuixin should grant 30% Basic Attack damage")
approx(cuixinPhase3Attack.damage.targetBreakdown.enemyDefReduction, 0.15, "Phase 3 Cuixin should grant 15% Basic Attack DEF ignore")

const bingxiAttack = calculateAttackBasic(FIELD_BUFF_IDS.bingxi, {}, "ice")
approx(bingxiAttack.damage.multipliers.directDamageBonus, 0.3, "Bingxi should grant 30% Basic Attack damage")
approx(bingxiAttack.damage.targetBreakdown.resIgnore, 0.2, "Bingxi should grant Attack agents 20% Ice RES ignore")
approx(bingxiAttack.inCombat.panel.iceDmg - bingxiAttack.outOfCombat.panel.iceDmg, 0.3, "Bingxi should grant 30% Ice damage")
const bingxiUltimate = calculateSkill(FIELD_BUFF_IDS.bingxi, miyabiSkillRefs.ultimate)
approx(bingxiUltimate.damage.multipliers.directDamageBonus, 0.3, "Bingxi should grant 30% Ultimate damage")
approx(bingxiUltimate.damage.targetBreakdown.resIgnore, 0, "Bingxi Ice RES ignore should not apply to non-Attack agents")

const yixiDirect = calculateAttackBasic(FIELD_BUFF_IDS.yixi, {}, "ice")
approx(
    yixiDirect.inCombat.panel.atk - yixiDirect.outOfCombat.panel.atk,
    yixiDirect.outOfCombat.panel.atk * 0.15,
    "Yixi should grant 15% of out-of-combat ATK with three Anomaly agents",
)
approx(yixiDirect.damage.targetBreakdown.resIgnore, 0, "Yixi anomaly RES ignore should not affect direct damage")
approx(yixiDirect.damage.targetBreakdown.enemyDefReduction, 0, "Yixi anomaly DEF ignore should not affect direct damage")

const huanyanAttack = calculateAttackBasic(FIELD_BUFF_IDS.huanyan, {}, "ether")
approx(huanyanAttack.inCombat.panel.etherDmg - huanyanAttack.outOfCombat.panel.etherDmg, 0.35, "Huanyan Shifeng should grant 35% Ether damage")
approx(huanyanAttack.inCombat.panel.iceDmg - huanyanAttack.outOfCombat.panel.iceDmg, 0.35, "Huanyan Shifeng should grant 35% Ice damage")
approx(huanyanAttack.inCombat.panel.critDmg - huanyanAttack.outOfCombat.panel.critDmg, 0.25, "Huanyan Shifeng should grant 25% CRIT DMG")
approx(huanyanAttack.damage.targetBreakdown.enemyDefReduction, 0.25, "Huanyan Shifeng should reduce enemy DEF by 25% for Attack agents")
const huanyanAnomaly = calculateSkill(FIELD_BUFF_IDS.huanyan, miyabiSkillRefs.basic)
approx(huanyanAnomaly.inCombat.panel.iceDmg - huanyanAnomaly.outOfCombat.panel.iceDmg, 0.35, "Huanyan Shifeng Ice damage should apply to non-Attack agents")
approx(huanyanAnomaly.inCombat.panel.critDmg - huanyanAnomaly.outOfCombat.panel.critDmg, 0.25, "Huanyan Shifeng CRIT DMG should apply to non-Attack agents")
approx(huanyanAnomaly.damage.targetBreakdown.enemyDefReduction, 0.25, "Huanyan Shifeng enemy DEF reduction debuff should benefit all squad members")
const huanyanTriggeredRule = fieldBuff(FIELD_BUFF_IDS.huanyan).effects.find(effect => effect.stat === "enemyDefReduction")
assert.equal(huanyanTriggeredRule?.condition, "强攻特性代理人攻击命中失衡状态中的敌人后")
assert.equal(huanyanTriggeredRule?.durationSeconds, 5)

const yulei = calculateAttackBasic(FIELD_BUFF_IDS.yulei, {}, "electric")
approx(yulei.damage.targetBreakdown.resIgnore, 0.2, "Yulei Guanman should grant 20% Electric RES ignore")
approx(yulei.inCombat.panel.critRate - yulei.outOfCombat.panel.critRate, 0.05, "Yulei Guanman should grant 5% CRIT Rate")
approx(yulei.inCombat.panel.critDmg - yulei.outOfCombat.panel.critDmg, 0.2, "Yulei Guanman should grant 20% CRIT DMG")
const yuleiTriggeredRules = fieldBuff(FIELD_BUFF_IDS.yulei).effects
    .filter(effect => effect.stat === "critRate" || effect.stat === "critDmg")
assert.ok(yuleiTriggeredRules.every(effect => effect.condition === "代理人发动强化特殊技后"))
assert.ok(yuleiTriggeredRules.every(effect => effect.durationSeconds === 15))

const zhishuangAttack = calculateAttackBasic(FIELD_BUFF_IDS.zhishuang)
approx(
    zhishuangAttack.inCombat.panel.atk - zhishuangAttack.outOfCombat.panel.atk,
    zhishuangAttack.outOfCombat.panel.atk * 0.25,
    "Zhishuang should grant Attack agents 25% of out-of-combat ATK",
)
approx(zhishuangAttack.damage.multipliers.stun, 1.9, "Zhishuang should add 40% stun vulnerability")
const zhishuangRules = fieldBuff(FIELD_BUFF_IDS.zhishuang).effects
    .filter(effect => effect.stat === "iceResIgnore" || effect.stat === "etherResIgnore")
assert.deepEqual(zhishuangRules.map(effect => effect.stat), ["iceResIgnore", "etherResIgnore"])
assert.ok(zhishuangRules.every(effect => effect.requirement?.specialty === "attack"))
assert.equal(zhishuangRules.filter(effect => effect.target?.skillTargets?.some(target => target.skillTag === "exSpecial")).length, 2)

const pojingSheer = calculateInCombatPanel(catalog, {
    agentId: "yixuan",
    wEngineId: "zzz_wiki_1342",
    combatBuffs: {
        activeBuffIds: [FIELD_BUFF_IDS.pojing],
        runtimeInputs: {},
    },
    damage: {
        selectedEventId: "pojing-sheer",
        events: [{
            id: "pojing-sheer",
            kind: "sheer",
            damageElement: "ether",
            skillMultiplier: 100,
            critMode: "nonCrit",
            stunned: true,
        }],
        target: { defense: 953, levelCoefficient: 794 },
    },
})
approx(pojingSheer.damage.multipliers.sheerDamage, 1.15, "Pojing should grant Rupture agents 15% sheer damage")
approx(
    cuixinAttack.inCombat.panel.critDmg - cuixinAttack.outOfCombat.panel.critDmg,
    0.3,
    "Cuixin should grant every agent 30% CRIT DMG",
)
approx(cuixinAttack.damage.multipliers.directDamageBonus, 0.3, "Cuixin should grant Attack agents 30% Basic Attack damage")
approx(cuixinAttack.damage.targetBreakdown.enemyDefReduction, 0.15, "Cuixin should grant Attack agents 15% Basic Attack DEF ignore")

const configuredCuixinAttack = calculateAttackBasic(FIELD_BUFF_IDS.cuixin, {
    effects: {
        [EFFECT_IDS.cuixinCrit]: { enabled: false, coverage: 0.3 },
        [EFFECT_IDS.cuixinAtk]: { coverage: 0.5 },
    },
})
approx(
    configuredCuixinAttack.inCombat.panel.atk - configuredCuixinAttack.outOfCombat.panel.atk,
    configuredCuixinAttack.outOfCombat.panel.atk * 0.05,
    "Cuixin ATK coverage should scale only the ATK effect",
)
approx(
    configuredCuixinAttack.inCombat.panel.critDmg - configuredCuixinAttack.outOfCombat.panel.critDmg,
    0,
    "Cuixin disabled CRIT DMG should not affect sibling effects",
)

const reenabledCuixinAttack = calculateAttackBasic(FIELD_BUFF_IDS.cuixin, {
    effects: {
        [EFFECT_IDS.cuixinCrit]: { enabled: true, coverage: 0.3 },
    },
})
approx(
    reenabledCuixinAttack.inCombat.panel.critDmg - reenabledCuixinAttack.outOfCombat.panel.critDmg,
    0.09,
    "Cuixin re-enabled CRIT DMG should reuse its retained coverage",
)

const cuixinAnomaly = calculateSkill(FIELD_BUFF_IDS.cuixin, miyabiSkillRefs.basic)
approx(cuixinAnomaly.inCombat.panel.atk - cuixinAnomaly.outOfCombat.panel.atk, 0, "Cuixin should not grant non-Attack agents ATK")
approx(cuixinAnomaly.damage.multipliers.directDamageBonus, 0, "Cuixin should not grant non-Attack agents Basic Attack damage")
approx(cuixinAnomaly.damage.targetBreakdown.enemyDefReduction, 0, "Cuixin should not grant non-Attack agents DEF ignore")
approx(
    cuixinAnomaly.inCombat.panel.critDmg - cuixinAnomaly.outOfCombat.panel.critDmg,
    0.3,
    "Cuixin's unconditional CRIT DMG should still apply to non-Attack agents",
)

const yanwangOneStackRuntime = {
    effects: {
        [EFFECT_IDS.yanwangAtk]: { stacks: 1 },
    },
}
const yanwangChain = calculateSkill(FIELD_BUFF_IDS.yanwang, miyabiSkillRefs.chain, yanwangOneStackRuntime)
approx(
    yanwangChain.inCombat.panel.atk - yanwangChain.outOfCombat.panel.atk,
    yanwangChain.outOfCombat.panel.atk * 0.1,
    "Yanwang one shared stack should grant 10% of out-of-combat ATK",
)
approx(
    yanwangChain.inCombat.panel.critDmg - yanwangChain.outOfCombat.panel.critDmg,
    0.15,
    "Yanwang one shared stack should grant 15% CRIT DMG",
)
approx(yanwangChain.damage.targetBreakdown.resIgnore, 0.3, "Yanwang should grant Chain Attack 30% all-attribute RES ignore")

const yanwangUltimate = calculateSkill(FIELD_BUFF_IDS.yanwang, miyabiSkillRefs.ultimate, yanwangOneStackRuntime)
approx(yanwangUltimate.damage.targetBreakdown.resIgnore, 0.3, "Yanwang should grant Ultimate 30% all-attribute RES ignore")

const yanwangBasic = calculateSkill(FIELD_BUFF_IDS.yanwang, miyabiSkillRefs.basic, yanwangOneStackRuntime)
approx(yanwangBasic.damage.targetBreakdown.resIgnore, 0, "Yanwang should not grant Basic Attack RES ignore")

const zhongmuChain = calculateSkill(FIELD_BUFF_IDS.zhongmu, miyabiSkillRefs.chain)
approx(zhongmuChain.damage.multipliers.directDamageBonus, 0.4, "Zhongmu should grant Chain Attack 40% damage")
approx(zhongmuChain.damage.multipliers.stun, 1.7, "Zhongmu should add 20% stun vulnerability")
const zhongmuUltimate = calculateSkill(FIELD_BUFF_IDS.zhongmu, miyabiSkillRefs.ultimate)
approx(zhongmuUltimate.damage.multipliers.directDamageBonus, 0.4, "Zhongmu should grant Ultimate 40% damage")
const zhongmuBasic = calculateSkill(FIELD_BUFF_IDS.zhongmu, miyabiSkillRefs.basic)
approx(zhongmuBasic.damage.multipliers.directDamageBonus, 0, "Zhongmu should not grant Basic Attack damage")

const zhongmuDefense31Chain = calculateSkill(FIELD_BUFF_IDS.zhongmuDefense31, miyabiSkillRefs.chain)
approx(zhongmuDefense31Chain.damage.multipliers.directDamageBonus, 0.4, "Defense Battle Zhongmu should grant Chain Attack 40% damage")
approx(zhongmuDefense31Chain.damage.multipliers.stun, 1.7, "Defense Battle Zhongmu should add 20% stun vulnerability")
const zhongmuDefense31Ultimate = calculateSkill(FIELD_BUFF_IDS.zhongmuDefense31, miyabiSkillRefs.ultimate)
approx(zhongmuDefense31Ultimate.damage.multipliers.directDamageBonus, 0.4, "Defense Battle Zhongmu should grant Ultimate 40% damage")
const zhongmuDefense31Basic = calculateSkill(FIELD_BUFF_IDS.zhongmuDefense31, miyabiSkillRefs.basic)
approx(zhongmuDefense31Basic.damage.multipliers.directDamageBonus, 0, "Defense Battle Zhongmu should not grant Basic Attack damage")

const shuangleiAttack = calculateAttackBasic(FIELD_BUFF_IDS.shuanglei)
approx(shuangleiAttack.inCombat.panel.iceDmg - shuangleiAttack.outOfCombat.panel.iceDmg, 0.3, "Shuanglei should grant 30% Ice damage")
approx(shuangleiAttack.inCombat.panel.electricDmg - shuangleiAttack.outOfCombat.panel.electricDmg, 0.3, "Shuanglei should grant 30% Electric damage")
approx(shuangleiAttack.inCombat.panel.critDmg - shuangleiAttack.outOfCombat.panel.critDmg, 0.3, "Shuanglei should grant Attack agents 30% CRIT DMG")
const shuangleiAnomaly = calculateSkill(FIELD_BUFF_IDS.shuanglei, miyabiSkillRefs.basic)
approx(shuangleiAnomaly.inCombat.panel.iceDmg - shuangleiAnomaly.outOfCombat.panel.iceDmg, 0.3, "Shuanglei Ice damage should apply to non-Attack agents")
approx(shuangleiAnomaly.inCombat.panel.electricDmg - shuangleiAnomaly.outOfCombat.panel.electricDmg, 0.3, "Shuanglei Electric damage should apply to non-Attack agents")
approx(shuangleiAnomaly.inCombat.panel.critDmg - shuangleiAnomaly.outOfCombat.panel.critDmg, 0, "Shuanglei CRIT DMG should not apply to non-Attack agents")

const guiyu = calculateSkill(FIELD_BUFF_IDS.guiyu, miyabiSkillRefs.basic)
approx(guiyu.inCombat.panel.etherDmg - guiyu.outOfCombat.panel.etherDmg, 0.2, "Guiyu Qijue should grant 20% Ether damage")
approx(guiyu.damage.targetBreakdown.enemyDefReduction, 0.15, "Guiyu Qijue should reduce enemy DEF by 15%")
approx(guiyu.damage.targetBreakdown.enemyResReduction, 0.15, "Guiyu Qijue should reduce all-attribute RES by 15%")
const guiyuTriggeredRules = fieldBuff(FIELD_BUFF_IDS.guiyu).effects
    .filter(effect => effect.stat === "enemyDefReduction" || effect.stat === "enemyResReduction")
assert.ok(guiyuTriggeredRules.every(effect => effect.durationSeconds === 10))
assert.ok(guiyuTriggeredRules.every(effect => effect.condition === "代理人使敌人进入属性异常状态后"))

const guancheAttack = calculateAttackBasic(FIELD_BUFF_IDS.guanche, {}, "ice")
approx(guancheAttack.inCombat.panel.iceDmg - guancheAttack.outOfCombat.panel.iceDmg, 0.2, "Guanche Shuanghan should grant Attack agents 20% Ice damage")
approx(guancheAttack.inCombat.panel.critDmg - guancheAttack.outOfCombat.panel.critDmg, 0.4, "Guanche Shuanghan should grant Attack agents 40% CRIT DMG")
approx(guancheAttack.damage.targetBreakdown.resIgnore, 0.3, "Guanche Shuanghan should grant Attack Basic Attacks 30% Ice RES ignore")
const guancheAnomaly = calculateSkill(FIELD_BUFF_IDS.guanche, miyabiSkillRefs.basic)
approx(guancheAnomaly.inCombat.panel.iceDmg - guancheAnomaly.outOfCombat.panel.iceDmg, 0, "Guanche Shuanghan Ice damage should not apply to non-Attack agents")
approx(guancheAnomaly.inCombat.panel.critDmg - guancheAnomaly.outOfCombat.panel.critDmg, 0, "Guanche Shuanghan CRIT DMG should not apply to non-Attack agents")
approx(guancheAnomaly.damage.targetBreakdown.resIgnore, 0, "Guanche Shuanghan Ice RES ignore should not apply to non-Attack agents")

function calculateAnomaly(fieldBuffId, event, runtime = {}) {
    return calculateInCombatPanel(catalog, {
        ...miyabiInput,
        combatBuffs: {
            activeBuffIds: [fieldBuffId],
            runtimeInputs: {
                [fieldBuffId]: runtime,
            },
        },
        damage: {
            selectedEventId: event.id,
            events: [event],
            target: {
                defense: 953,
                levelCoefficient: 794,
                resistanceByElement: { fire: 20 },
            },
        },
    })
}

for (const [anomalyAgentCount, expectedAnomalyDamage, expectedAtk] of [
    [0, 0, 0],
    [1, 0, 0],
    [2, 0.1, 0.05],
    [3, 0.3, 0.15],
]) {
    const yixi = calculateAnomaly(FIELD_BUFF_IDS.yixi, {
        id: `yixi-burn-${anomalyAgentCount}`,
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "burn",
        procCount: 1,
    }, {
        effects: {
            [EFFECT_IDS.yixiAnomaly]: { sourceValue: anomalyAgentCount },
            [EFFECT_IDS.yixiAtk]: { sourceValue: anomalyAgentCount },
        },
    })
    approx(
        yixi.inCombat.panel.atk - yixi.outOfCombat.panel.atk,
        yixi.outOfCombat.panel.atk * expectedAtk,
        `Yixi should grant the correct ATK with ${anomalyAgentCount} Anomaly agents`,
    )
    approx(
        yixi.damage.multipliers.attributeAnomalyDamage,
        1 + expectedAnomalyDamage,
        `Yixi should grant the correct anomaly damage with ${anomalyAgentCount} Anomaly agents`,
    )
    approx(yixi.damage.targetBreakdown.resIgnore, 0.1, "Yixi should grant attribute anomaly 10% all-attribute RES ignore")
    approx(yixi.damage.targetBreakdown.enemyDefReduction, 0.1, "Yixi should grant attribute anomaly 10% DEF ignore")
}

for (const [anomalyAgentCount, expectedAnomalyDamage] of [[0, 0], [1, 0], [2, 0.1], [3, 0.6]]) {
    const wenyin = calculateAnomaly(FIELD_BUFF_IDS.wenyin, {
        id: `wenyin-burn-${anomalyAgentCount}`,
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "burn",
        procCount: 1,
    }, {
        effects: {
            [EFFECT_IDS.wenyinAnomaly]: { sourceValue: anomalyAgentCount },
        },
    })
    approx(
        wenyin.damage.multipliers.attributeAnomalyDamage,
        1 + expectedAnomalyDamage,
        `Wenyin Gongzhen should grant the correct attribute-anomaly damage for ${anomalyAgentCount} Anomaly agents`,
    )
}
const wenyinDisorder = calculateAnomaly(FIELD_BUFF_IDS.wenyin, {
    id: "wenyin-burn-disorder",
    kind: "disorder",
    anomalyEffect: "burn",
    elapsedSeconds: 0,
}, {
    effects: {
        [EFFECT_IDS.wenyinAnomaly]: { sourceValue: 3 },
    },
})
approx(wenyinDisorder.damage.multipliers.disorderDamage, 1, "Wenyin Gongzhen should not increase Disorder damage")

for (const [anomalyAgentCount, expectedAnomalyDamage] of [[0, 0], [1, 0], [2, 0.1], [3, 0.6]]) {
    const wenyinPhase3 = calculateAnomaly(FIELD_BUFF_IDS.wenyinPhase3, {
        id: `wenyin-phase3-burn-${anomalyAgentCount}`,
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "burn",
        procCount: 1,
    }, {
        effects: {
            [EFFECT_IDS.wenyinPhase3Anomaly]: { sourceValue: anomalyAgentCount },
        },
    })
    approx(
        wenyinPhase3.damage.multipliers.attributeAnomalyDamage,
        1 + expectedAnomalyDamage,
        `Phase 3 Wenyin Gongzhen should grant the correct attribute-anomaly damage for ${anomalyAgentCount} Anomaly agents`,
    )
}
const wenyinPhase3Disorder = calculateAnomaly(FIELD_BUFF_IDS.wenyinPhase3, {
    id: "wenyin-phase3-disorder",
    kind: "disorder",
    anomalyEffect: "burn",
    elapsedSeconds: 0,
}, {
    effects: {
        [EFFECT_IDS.wenyinPhase3Anomaly]: { sourceValue: 3 },
    },
})
approx(wenyinPhase3Disorder.damage.multipliers.disorderDamage, 1, "Phase 3 Wenyin Gongzhen should not increase Disorder damage")

for (const [anomalyAgentCount, expectedProficiency] of [[0, 0], [1, 0], [2, 40], [3, 120]]) {
    const zhuoluan = calculateAnomaly(FIELD_BUFF_IDS.zhuoluan, {
        id: `zhuoluan-burn-${anomalyAgentCount}`,
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "burn",
        procCount: 1,
    }, {
        effects: {
            [EFFECT_IDS.zhuoluanProficiency]: { sourceValue: anomalyAgentCount },
        },
    })
    approx(
        zhuoluan.inCombat.panel.anomalyProficiency - zhuoluan.outOfCombat.panel.anomalyProficiency,
        expectedProficiency,
        `Zhuoluan Xuanwo should grant the correct Anomaly Proficiency for ${anomalyAgentCount} Anomaly agents`,
    )
    approx(
        zhuoluan.damage.multipliers.attributeAnomalyDamage,
        1.15,
        "Zhuoluan Xuanwo should grant 15% attribute-anomaly damage",
    )
}
const zhuoluanDisorder = calculateAnomaly(FIELD_BUFF_IDS.zhuoluan, {
    id: "zhuoluan-burn-disorder",
    kind: "disorder",
    anomalyEffect: "burn",
    elapsedSeconds: 0,
})
approx(zhuoluanDisorder.damage.multipliers.disorderDamage, 1, "Zhuoluan Xuanwo should not increase Disorder damage")

for (const [anomalyAgentCount, expectedProficiency, expectedAnomalyDamage] of [
    [0, 0, 0],
    [1, 0, 0],
    [2, 30, 0.1],
    [3, 70, 0.25],
]) {
    const luli = calculateAnomaly(FIELD_BUFF_IDS.luli, {
        id: `luli-burn-${anomalyAgentCount}`,
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "burn",
        procCount: 1,
    }, {
        effects: {
            [EFFECT_IDS.luliProficiency]: { sourceValue: anomalyAgentCount },
            [EFFECT_IDS.luliAnomaly]: { sourceValue: anomalyAgentCount },
        },
    })
    approx(
        luli.inCombat.panel.anomalyProficiency - luli.outOfCombat.panel.anomalyProficiency,
        expectedProficiency,
        `Luli should grant the correct Anomaly Proficiency for ${anomalyAgentCount} Anomaly agents`,
    )
    approx(
        luli.damage.multipliers.attributeAnomalyDamage,
        1 + expectedAnomalyDamage,
        `Luli should grant the correct attribute-anomaly damage for ${anomalyAgentCount} Anomaly agents`,
    )
    approx(luli.damage.targetBreakdown.enemyResReduction, 0.15, "Luli should reduce all-attribute RES after applying an Anomaly")
}

const luliHalfResCoverage = calculateAnomaly(FIELD_BUFF_IDS.luli, {
    id: "luli-half-res-coverage",
    kind: "anomaly",
    settlementType: "attribute",
    anomalyEffect: "burn",
    procCount: 1,
}, {
    effects: {
        [EFFECT_IDS.luliRes]: { coverage: 0.5 },
    },
})
approx(luliHalfResCoverage.damage.targetBreakdown.enemyResReduction, 0.075, "Luli RES reduction should honor coverage")

const guixi = calculateAnomaly(FIELD_BUFF_IDS.guixi, {
    id: "guixi-burn",
    kind: "anomaly",
    settlementType: "attribute",
    anomalyEffect: "burn",
    procCount: 1,
}, {
    effects: {
        [EFFECT_IDS.guixiDef]: { coverage: 0.5 },
    },
})
approx(
    guixi.inCombat.panel.atk - guixi.outOfCombat.panel.atk,
    guixi.outOfCombat.panel.atk * 0.1,
    "Guixi should grant 10% of out-of-combat ATK",
)
approx(
    guixi.inCombat.panel.anomalyProficiency - guixi.outOfCombat.panel.anomalyProficiency,
    30,
    "Guixi should grant 30 Anomaly Proficiency",
)
approx(guixi.inCombat.panel.critDmg - guixi.outOfCombat.panel.critDmg, 0.4, "Guixi should grant 40% CRIT DMG")
approx(guixi.damage.targetBreakdown.enemyDefReduction, 0.05, "Guixi DEF reduction should honor coverage")

const jijingFireAnomaly = calculateAnomaly("field.defense_v5.v3_0.p2.jijing_chefeng", {
    id: "jijing-fire-burn",
    kind: "anomaly",
    anomalyEffect: "burn",
    procCount: 1,
})
approx(jijingFireAnomaly.damage.targetBreakdown.resIgnore, 0.1, "Jijing all-attribute RES ignore should apply to fire damage")

const linxiRuntime = {
    effects: {
        [EFFECT_IDS.linxiRes]: { coverage: 0.5 },
        [EFFECT_IDS.linxiAnomaly]: { coverage: 0.25 },
    },
}
const linxiAnomaly = calculateAnomaly(FIELD_BUFF_IDS.linxi, {
    id: "linxi-burn",
    kind: "anomaly",
    anomalyEffect: "burn",
    procCount: 1,
}, linxiRuntime)
approx(
    linxiAnomaly.inCombat.panel.anomalyProficiency - linxiAnomaly.outOfCombat.panel.anomalyProficiency,
    20,
    "Linxi should grant 20 Anomaly Proficiency",
)
approx(
    linxiAnomaly.inCombat.panel.windDmg - linxiAnomaly.outOfCombat.panel.windDmg,
    0.2,
    "Linxi should grant 20% Wind DMG",
)
approx(
    linxiAnomaly.inCombat.panel.iceDmg - linxiAnomaly.outOfCombat.panel.iceDmg,
    0.2,
    "Linxi should grant 20% Ice DMG",
)
approx(linxiAnomaly.damage.targetBreakdown.enemyResReduction, 0.05, "Linxi RES reduction should honor 50% coverage")
approx(linxiAnomaly.damage.multipliers.attributeAnomalyDamage, 1.025, "Linxi anomaly bonus should honor 25% coverage")

const linxiDisorder = calculateAnomaly(FIELD_BUFF_IDS.linxi, {
    id: "linxi-burn-disorder",
    kind: "disorder",
    anomalyEffect: "burn",
    elapsedSeconds: 0,
}, linxiRuntime)
approx(linxiDisorder.damage.targetBreakdown.enemyResReduction, 0.05, "Linxi RES reduction coverage should also affect Disorder damage")
approx(linxiDisorder.damage.multipliers.disorderDamage, 1, "Linxi attribute-anomaly bonus should not affect Disorder damage")

for (const [anomalyAgentCount, expectedResIgnore] of [[0, 0], [1, 0.05], [2, 0.15]]) {
    const lianshi = calculateAnomaly(FIELD_BUFF_IDS.lianshi, {
        id: `lianshi-burn-${anomalyAgentCount}`,
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "burn",
        procCount: 1,
    }, {
        effects: {
            [EFFECT_IDS.lianshiRes]: { sourceValue: anomalyAgentCount },
        },
    })
    approx(
        lianshi.inCombat.panel.anomalyProficiency - lianshi.outOfCombat.panel.anomalyProficiency,
        20,
        `Lianshi should grant 20 Anomaly Proficiency with ${anomalyAgentCount} Anomaly agents`,
    )
    approx(lianshi.damage.multipliers.attributeAnomalyDamage, 1.15, "Lianshi should grant 15% attribute-anomaly damage")
    approx(
        lianshi.damage.targetBreakdown.resIgnore,
        expectedResIgnore,
        `Lianshi should grant the correct attribute-anomaly RES ignore for ${anomalyAgentCount} Anomaly agents`,
    )
}

const lianshiDisorder = calculateAnomaly(FIELD_BUFF_IDS.lianshi, {
    id: "lianshi-burn-disorder",
    kind: "disorder",
    anomalyEffect: "burn",
    elapsedSeconds: 0,
})
approx(lianshiDisorder.damage.targetBreakdown.resIgnore, 0, "Lianshi RES ignore should not affect Disorder")
approx(lianshiDisorder.damage.multipliers.disorderDamage, 1, "Lianshi damage bonus should not affect Disorder")
const lianshiDirect = calculateSkill(FIELD_BUFF_IDS.lianshi, miyabiSkillRefs.basic)
approx(lianshiDirect.damage.targetBreakdown.resIgnore, 0, "Lianshi RES ignore should not affect direct damage")

const lingduBasic = calculateSkill(FIELD_BUFF_IDS.lingdu, miyabiSkillRefs.basic)
approx(lingduBasic.inCombat.panel.iceDmg - lingduBasic.outOfCombat.panel.iceDmg, 0.3, "Lingdu should grant 30% Ice damage")
approx(lingduBasic.inCombat.panel.etherDmg - lingduBasic.outOfCombat.panel.etherDmg, 0.3, "Lingdu should grant 30% Ether damage")
approx(lingduBasic.damage.multipliers.directDamageBonus, 0.2, "Lingdu should grant Basic Attack 20% damage")
approx(lingduBasic.damage.multipliers.critDmg, 0.85, "Lingdu should grant Basic Attack 35% targeted CRIT DMG")
assert.ok(
    lingduBasic.damage.whiteBoxRows.some(row => String(row.formula ?? "").includes("定向暴击伤害 35%")),
    "Lingdu targeted CRIT DMG should be inspectable in the white-box calculation",
)
const lingduChain = calculateSkill(FIELD_BUFF_IDS.lingdu, miyabiSkillRefs.chain)
approx(lingduChain.damage.multipliers.directDamageBonus, 0.2, "Lingdu should grant Chain Attack 20% damage")
approx(lingduChain.damage.multipliers.critDmg, 0.85, "Lingdu should grant Chain Attack 35% targeted CRIT DMG")
const lingduUltimate = calculateSkill(FIELD_BUFF_IDS.lingdu, miyabiSkillRefs.ultimate)
approx(lingduUltimate.damage.multipliers.directDamageBonus, 0, "Lingdu should not grant Ultimate targeted damage")
approx(lingduUltimate.damage.multipliers.critDmg, 0.5, "Lingdu should not grant Ultimate targeted CRIT DMG")

const gouxiBoth = calculateSkill(FIELD_BUFF_IDS.gouxi, miyabiSkillRefs.basic)
approx(
    gouxiBoth.inCombat.panel.anomalyProficiency - gouxiBoth.outOfCombat.panel.anomalyProficiency,
    45,
    "Gouxi should grant 45 Anomaly Proficiency",
)
approx(gouxiBoth.damage.targetBreakdown.enemyDefReduction, 0.25, "Gouxi should grant 10% plus 15% DEF reduction at full coverage")

const gouxiAnomalyOnly = calculateSkill(FIELD_BUFF_IDS.gouxi, miyabiSkillRefs.basic, {
    effects: {
        [EFFECT_IDS.gouxiDisorderDef]: { coverage: 0 },
    },
})
approx(gouxiAnomalyOnly.damage.targetBreakdown.enemyDefReduction, 0.1, "Gouxi anomaly DEF reduction should remain independently active")

const gouxiDisorderOnly = calculateSkill(FIELD_BUFF_IDS.gouxi, miyabiSkillRefs.basic, {
    effects: {
        [EFFECT_IDS.gouxiAnomalyDef]: { coverage: 0 },
    },
})
approx(gouxiDisorderOnly.damage.targetBreakdown.enemyDefReduction, 0.15, "Gouxi Disorder DEF reduction should remain independently active")

const SHIJIN_PROFICIENCY_ID = "field_critical_assault_v3_2_p1_shijin_anomaly_proficiency"
for (const [anomalyAgentCount, expectedProficiency] of [[0, 0], [1, 0], [2, 20], [3, 60]]) {
    const shijin = calculateAnomaly(CRITICAL_ASSAULT_3_2_PHASE_1_IDS.shijin, {
        id: `shijin-burn-${anomalyAgentCount}`,
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "burn",
        procCount: 1,
    }, {
        effects: {
            [SHIJIN_PROFICIENCY_ID]: { sourceValue: anomalyAgentCount },
        },
    })
    approx(
        shijin.inCombat.panel.anomalyProficiency - shijin.outOfCombat.panel.anomalyProficiency,
        expectedProficiency,
        `Shijin should grant the correct Anomaly Proficiency for ${anomalyAgentCount} Anomaly agents`,
    )
    approx(shijin.damage.targetBreakdown.enemyDefReduction, 0.1, "Shijin should reduce enemy DEF by 10% after applying an Anomaly")
}

const yaoshuangAttack = calculateAttackBasic(CRITICAL_ASSAULT_3_2_PHASE_1_IDS.yaoshuang, {}, "ice")
approx(yaoshuangAttack.inCombat.panel.iceDmg - yaoshuangAttack.outOfCombat.panel.iceDmg, 0.2, "Yaoshuang should grant Attack agents 20% Ice damage")
approx(yaoshuangAttack.inCombat.panel.critDmg - yaoshuangAttack.outOfCombat.panel.critDmg, 0.3, "Yaoshuang should grant 30% CRIT DMG")
approx(yaoshuangAttack.damage.multipliers.stun, 1.7, "Yaoshuang should add 20% stun vulnerability")
const yaoshuangAnomaly = calculateSkill(CRITICAL_ASSAULT_3_2_PHASE_1_IDS.yaoshuang, miyabiSkillRefs.basic)
approx(yaoshuangAnomaly.inCombat.panel.iceDmg - yaoshuangAnomaly.outOfCombat.panel.iceDmg, 0, "Yaoshuang Ice damage should not apply to non-Attack agents")
approx(yaoshuangAnomaly.inCombat.panel.critDmg - yaoshuangAnomaly.outOfCombat.panel.critDmg, 0.3, "Yaoshuang CRIT DMG should apply to non-Attack agents")

const ruilieElectric = calculateAttackBasic(CRITICAL_ASSAULT_3_2_PHASE_1_IDS.ruilie, {}, "electric")
approx(ruilieElectric.inCombat.panel.penRatio - ruilieElectric.outOfCombat.panel.penRatio, 0.05, "Ruilie should grant 5% PEN Ratio")
approx(ruilieElectric.damage.targetBreakdown.resIgnore, 0.15, "Ruilie should grant 15% Electric RES ignore")
const ruilieSharp = calculateInCombatPanel(catalog, {
    agentId: "claret",
    wEngineId: "zzz_wiki_2188",
    wEngineModificationLevel: 5,
    coreSkillLevel: "F",
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: [CRITICAL_ASSAULT_3_2_PHASE_1_IDS.ruilie],
        runtimeInputs: {},
    },
    damage: {
        selectedEventId: "ruilie-sharp",
        events: [{
            id: "ruilie-sharp",
            kind: "sharp",
            skillRef: {
                agentSkillId: "claret",
                categoryId: "special",
                moveId: "special_slash_gold",
                rowId: "hit_1",
            },
            critMode: "nonCrit",
            count: 1,
        }],
        target: { defense: 953, levelCoefficient: 794 },
    },
})
approx(ruilieSharp.damage.events[0].multipliers.sharpDmg, 1.2, "Ruilie should grant 20% Sharp damage")
approx(
    ruilieSharp.inCombat.panel.def - ruilieSharp.outOfCombat.panel.def,
    ruilieSharp.outOfCombat.panel.def * 0.1,
    "Ruilie should grant 10% of out-of-combat DEF",
)
const ruilieRules = fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_1_IDS.ruilie).effects
    .filter(effect => effect.stat === "sharpDmgBonus" || effect.stat === "defPct")
assert.ok(ruilieRules.every(effect => effect.condition === "代理人发动强化特殊技、特殊技后"))
assert.ok(ruilieRules.every(effect => effect.durationSeconds === 20))

const jifengEffects = fieldBuff(FIELD_BUFF_IDS.jifeng).effects
assert.equal(jifengEffects.find(effect => effect.stat === "sharpDmgBonus")?.value, 15)
assert.equal(jifengEffects.find(effect => effect.stat === "defPct")?.value, 15)
assert.deepEqual(
    jifengEffects.find(effect => effect.stat === "electricResIgnore")?.target,
    { kind: "default" },
    "Jifeng's triggered sub-Buff should apply to every skill",
)
const jifengSharp = calculateInCombatPanel(catalog, {
    agentId: "claret",
    wEngineId: "zzz_wiki_2188",
    wEngineModificationLevel: 5,
    coreSkillLevel: "F",
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: [FIELD_BUFF_IDS.jifeng],
        runtimeInputs: {},
    },
    damage: {
        selectedEventId: "jifeng-sharp",
        events: [{
            id: "jifeng-sharp",
            kind: "sharp",
            skillRef: {
                agentSkillId: "claret",
                categoryId: "special",
                moveId: "special_slash_gold",
                rowId: "hit_1",
            },
            critMode: "nonCrit",
            count: 1,
        }],
        target: { defense: 953, levelCoefficient: 794 },
    },
})
approx(jifengSharp.damage.events[0].multipliers.sharpDmg, 1.15, "Jifeng should grant 15% Sharp damage")
approx(
    jifengSharp.inCombat.panel.def - jifengSharp.outOfCombat.panel.def,
    jifengSharp.outOfCombat.panel.def * 0.15,
    "Jifeng should grant 15% of out-of-combat DEF",
)

const SHIJIN_PHASE_2_PROFICIENCY_ID = "field_critical_assault_v3_2_p2_shijin_anomaly_proficiency"
const shijinPhase2 = calculateAnomaly(FIELD_BUFF_IDS.shijinPhase2, {
    id: "shijin-phase-2-burn",
    kind: "anomaly",
    settlementType: "attribute",
    anomalyEffect: "burn",
    procCount: 1,
}, {
    effects: {
        [SHIJIN_PHASE_2_PROFICIENCY_ID]: { sourceValue: 3 },
    },
})
approx(
    shijinPhase2.inCombat.panel.anomalyProficiency - shijinPhase2.outOfCombat.panel.anomalyProficiency,
    60,
    "Phase 2 Shijin should grant 60 Anomaly Proficiency to three Anomaly agents",
)
approx(shijinPhase2.damage.targetBreakdown.enemyDefReduction, 0.1, "Phase 2 Shijin should reduce enemy DEF by 10%")

const tanlieEther = calculateAttackBasic(FIELD_BUFF_IDS.tanlie, {}, "ether")
approx(tanlieEther.inCombat.panel.etherDmg - tanlieEther.outOfCombat.panel.etherDmg, 0.25, "Tanlie should grant 25% Ether damage")
const tanlieRules = fieldBuff(FIELD_BUFF_IDS.tanlie).effects
assert.equal(tanlieRules.some(effect => ["impact", "impactPct"].includes(effect.stat)), false, "Tanlie must not approximate Daze increase as Impact")
assert.equal(tanlieRules.find(effect => effect.stat === "stunDmgMultiplierBonus")?.value, 40)

const shirenSharp = calculateInCombatPanel(catalog, {
    agentId: "claret",
    wEngineId: "zzz_wiki_2188",
    wEngineModificationLevel: 5,
    coreSkillLevel: "F",
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: [DEFENSE_3_2_PHASE_1_IDS.shiren],
        runtimeInputs: {},
    },
    damage: {
        selectedEventId: "shiren-sharp",
        events: [{
            id: "shiren-sharp",
            kind: "sharp",
            skillRef: {
                agentSkillId: "claret",
                categoryId: "special",
                moveId: "special_slash_gold",
                rowId: "hit_1",
            },
            critMode: "nonCrit",
            count: 1,
        }],
        target: { defense: 953, levelCoefficient: 794 },
    },
})
approx(shirenSharp.damage.events[0].multipliers.sharpDmg, 1.25, "Shiren Cuijian should grant 25% Sharp damage")
approx(
    shirenSharp.inCombat.panel.def - shirenSharp.outOfCombat.panel.def,
    shirenSharp.outOfCombat.panel.def * 0.15,
    "Shiren Cuijian should grant 15% of out-of-combat DEF",
)
const shirenAttack = calculateAttackBasic(DEFENSE_3_2_PHASE_1_IDS.shiren)
approx(shirenAttack.damage.multipliers.stun, 1.7, "Shiren Cuijian should add 20% stun vulnerability")
const shirenStunRules = fieldBuff(DEFENSE_3_2_PHASE_1_IDS.shiren).effects
    .filter(effect => effect.id === DEFENSE_3_2_EFFECT_IDS.shirenStun)
assert.equal(shirenStunRules.length, 1, "Shiren Cuijian should expose one stun-vulnerability rule")
assert.equal(shirenStunRules[0].condition, "代理人命中敌人且触发暴击后，若敌人处于失衡状态")
assert.equal(shirenStunRules[0].durationSeconds, 10)

for (const [anomalyAgentCount, expectedProficiency] of [[0, 0], [1, 0], [2, 20], [3, 60]]) {
    const yichao = calculateAnomaly(DEFENSE_3_2_PHASE_1_IDS.yichao, {
        id: `yichao-burn-${anomalyAgentCount}`,
        kind: "anomaly",
        settlementType: "attribute",
        anomalyEffect: "burn",
        procCount: 1,
    }, {
        effects: {
            [DEFENSE_3_2_EFFECT_IDS.yichaoProficiency]: { sourceValue: anomalyAgentCount },
        },
    })
    approx(
        yichao.inCombat.panel.anomalyProficiency - yichao.outOfCombat.panel.anomalyProficiency,
        expectedProficiency,
        `Yichao Miyong should grant the correct Anomaly Proficiency for ${anomalyAgentCount} Anomaly agents`,
    )
    approx(
        yichao.damage.multipliers.attributeAnomalyDamage,
        1.2,
        "Yichao Miyong should grant 20% attribute-anomaly damage",
    )
}
const yichaoDisorder = calculateAnomaly(DEFENSE_3_2_PHASE_1_IDS.yichao, {
    id: "yichao-burn-disorder",
    kind: "disorder",
    anomalyEffect: "burn",
    elapsedSeconds: 0,
})
approx(yichaoDisorder.damage.multipliers.disorderDamage, 1, "Yichao Miyong should not increase Disorder damage")

const shiguangAttack = calculateAttackBasic(DEFENSE_3_2_PHASE_1_IDS.shiguang, {}, "ether")
approx(
    shiguangAttack.inCombat.panel.etherDmg - shiguangAttack.outOfCombat.panel.etherDmg,
    0.2,
    "Shiguang Ranmeng should grant 20% Ether damage",
)
approx(
    shiguangAttack.inCombat.panel.anomalyProficiency - shiguangAttack.outOfCombat.panel.anomalyProficiency,
    20,
    "Shiguang Ranmeng should grant 20 Anomaly Proficiency",
)
approx(shiguangAttack.damage.multipliers.stun, 1.7, "Shiguang Ranmeng should add 20% stun vulnerability")
const shiguangStunRules = fieldBuff(DEFENSE_3_2_PHASE_1_IDS.shiguang).effects
    .filter(effect => effect.id === DEFENSE_3_2_EFFECT_IDS.shiguangStun)
assert.equal(shiguangStunRules.length, 1, "Shiguang Ranmeng should expose one stun-vulnerability rule")
assert.equal(shiguangStunRules[0].condition, "代理人使敌人进入属性异常状态后")
assert.equal(shiguangStunRules[0].durationSeconds, 15)

const defense32Phase2 = allFieldBuffs.filter(buff =>
    buff.period?.modeId === "defense_v5" && buff.period?.gameVersion === "3.2" && buff.period?.phaseNo === 2,
)
assert.deepEqual(defense32Phase2.map(buff => buff.name.zhCN), ["御风惊雷", "冰锋碎厄", "焚烬启明"])
const [yufeng, bingfeng, fenjin] = defense32Phase2
for (const buff of defense32Phase2) {
    assert.equal(buff.source.zhCN, "防卫战 v5")
    assert.equal(buff.sourcePeriod.zhCN, "3.2版本第二期")
    assert.equal(buff.period.phaseName.zhCN, "第二期")
    const validation = validateMaintenanceItem("field-buffs", buff, {
        items: catalog.combatBuffs, currentId: buff.id, agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, JSON.stringify(validation.errors))
}
// Resource, buildup, Daze and recovery clauses remain descriptive only.
assert.deepEqual(yufeng.effects.map(effect => effect.stat), ["sharpDmgBonus"])
assert.deepEqual(bingfeng.effects.map(effect => effect.stat), ["iceDmg", "etherDmg", "enemyDefReduction"])
assert.deepEqual(fenjin.effects.map(effect => effect.stat), ["fireDmg", "electricDmg", "stunDmgMultiplierBonus"])
assert.ok(yufeng.description.zhCN.includes("[击破]特性的代理人恢复15点能量"))
assert.ok(yufeng.description.zhCN.includes("失衡恢复速度降低15%，持续15秒"))
assert.ok(bingfeng.description.zhCN.includes("冰属性与以太属性异常积蓄效率提升15%"))
assert.ok(fenjin.description.zhCN.includes("[击破]特性的代理人造成的失衡值提升15%"))
assert.ok(fenjin.description.zhCN.includes("失衡恢复速度降低15%，持续20秒"))

const defense32Phase3 = allFieldBuffs.filter(buff =>
    buff.period?.modeId === "defense_v5" && buff.period?.gameVersion === "3.2" && buff.period?.phaseNo === 3,
)
assert.deepEqual(defense32Phase3.map(buff => buff.name.zhCN), ["鸣风刺电", "秦音共振", "刹那熔光"])
for (const buff of defense32Phase3) {
    assert.equal(buff.source.zhCN, "防卫战 v5")
    assert.equal(buff.sourcePeriod.zhCN, "3.2版本第三期")
    assert.equal(buff.period.phaseName.zhCN, "第三期")
    const validation = validateMaintenanceItem("field-buffs", buff, {
        items: catalog.combatBuffs, currentId: buff.id, agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, JSON.stringify(validation.errors))
}
const mingfeng = defense32Phase3[0]
assert.deepEqual(mingfeng.effects.map(effect => effect.stat), ["sharpDmgBonus", "penRatio", "electricResIgnore"])
assert.deepEqual(mingfeng.effects[1].target.skillTargets.map(target => target.skillType), ["basic", "special", "ultimate"])
assert.equal(mingfeng.effects[2].condition, "敌人处于失衡状态")
assert.deepEqual(mingfeng.effects[2].requirement, { eventStunned: true })
const qinyin = defense32Phase3[1]
assert.equal(qinyin.effects[0].formula.expression, "10 * max(x - 1, 0) + 40 * max(x - 2, 0)")
const shana = defense32Phase3[2]
assert.deepEqual(shana.effects.map(effect => effect.stat), ["fireDmg", "etherDmg", "sharpDmgBonus", "dmgBonus", "allResIgnore"])
assert.ok(shana.effects.slice(3).every(effect => effect.target.skillTargets[0].skillType === "ultimate"))

function calculateDefensePhase2(buff, { kind = "direct", stunned = false, coverage = 1 } = {}) {
    return calculateInCombatPanel(catalog, {
        agentId: "claret",
        wEngineId: "zzz_wiki_2188",
        wEngineModificationLevel: 5,
        coreSkillLevel: "F",
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [buff.id],
            runtimeInputs: { [buff.id]: { effects: Object.fromEntries(
                buff.effects.filter(effect => effect.condition).map(effect => [effect.id, { coverage }]),
            ) } },
        },
        damage: {
            selectedEventId: "defense-phase-2",
            events: [{
                id: "defense-phase-2", kind, stunned, critMode: "nonCrit", count: 1,
                skillRef: { agentSkillId: "claret", categoryId: "special", moveId: "special_slash_gold", rowId: "hit_1" },
            }],
            target: { defense: 953, levelCoefficient: 794 },
        },
    })
}
const yufengSharp = calculateDefensePhase2(yufeng, { kind: "sharp" })
approx(yufengSharp.damage.events[0].multipliers.sharpDmg, 1.2, "Yufeng grants 20% Sharp damage to non-Stun agents")
const yufengDirect = calculateDefensePhase2(yufeng)
approx(yufengDirect.damage.multipliers.directDamageBonus, 0, "Yufeng must not convert Sharp bonus to direct damage")
for (const [buff, expected] of [[bingfeng, { iceDmg: 0.25, etherDmg: 0.25 }], [fenjin, { fireDmg: 0.35, electricDmg: 0.35 }]]) {
    const result = calculateDefensePhase2(buff)
    for (const stat of ["physicalDmg", "fireDmg", "iceDmg", "electricDmg", "etherDmg", "windDmg"]) {
        approx((result.inCombat.panel[stat] ?? 0) - (result.outOfCombat.panel[stat] ?? 0), expected[stat] ?? 0,
            `${buff.name.zhCN} should only boost its specified elements`)
    }
}
const bingfengDef = bingfeng.effects.find(effect => effect.stat === "enemyDefReduction")
assert.equal(bingfengDef.condition, "代理人使敌人进入属性异常状态后")
assert.equal(bingfengDef.durationSeconds, 10)
const fenjinStun = fenjin.effects.find(effect => effect.stat === "stunDmgMultiplierBonus")
assert.equal(fenjinStun.condition, "代理人使敌人进入失衡状态后")
assert.equal(fenjinStun.durationSeconds, 20)
for (const coverage of [0, 0.5, 1]) {
    const result = calculateDefensePhase2(bingfeng, { coverage })
    approx(result.damage.targetBreakdown.enemyDefReduction, 0.1 * coverage, "Bingfeng DEF reduction honors trigger coverage")
    approx(result.inCombat.panel.iceDmg - result.outOfCombat.panel.iceDmg, 0.25, "Bingfeng permanent damage is independent of trigger coverage")
    for (const stunned of [false, true]) {
        const result = calculateDefensePhase2(fenjin, { coverage, stunned })
        approx(result.damage.multipliers.stun, stunned ? 1.5 + 0.3 * coverage : 1,
            "Fenjin vulnerability requires a stunned event and honors coverage")
    }
}

const poyuAttack = calculateAttackBasic(CRITICAL_ASSAULT_3_2_PHASE_3_IDS.poyu)
approx(poyuAttack.inCombat.panel.atk - poyuAttack.outOfCombat.panel.atk,
    poyuAttack.outOfCombat.panel.atk * 0.2, "Poyu uses out-of-combat ATK")
approx(poyuAttack.inCombat.panel.critDmg - poyuAttack.outOfCombat.panel.critDmg, 0.5,
    "Poyu's Ultimate trigger also buffs subsequent Basic attacks")
const poyuAnomaly = calculateSkill(CRITICAL_ASSAULT_3_2_PHASE_3_IDS.poyu, miyabiSkillRefs.basic)
approx(poyuAnomaly.inCombat.panel.atk - poyuAnomaly.outOfCombat.panel.atk, 0, "Poyu excludes non-Attack agents")
approx(poyuAnomaly.inCombat.panel.critDmg - poyuAnomaly.outOfCombat.panel.critDmg, 0, "Poyu CRIT DMG excludes non-Attack agents")
for (const coverage of [0, 0.5, 1]) {
    const linlie = fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_3_IDS.linlie)
    const runtime = { effects: Object.fromEntries(linlie.effects.filter(e => e.durationSeconds)
        .map(e => [e.id, { coverage }])) }
    for (const settlementType of ["attribute", "disorder"]) {
        const result = calculateAnomaly(linlie.id, { id: "linlie", kind: "anomaly", settlementType,
            anomalyEffect: "burn", procCount: 1 }, runtime)
        approx(result.damage.multipliers[settlementType === "attribute" ? "attributeAnomalyDamage" : "disorderDamage"],
            1 + 0.25 * coverage, "Linlie applies 25% independently to anomaly and Disorder")
        approx(result.inCombat.panel.anomalyProficiency - result.outOfCombat.panel.anomalyProficiency, 60,
            "Linlie permanent proficiency is independent of trigger coverage")
    }
    for (const element of ["electric", "wind"]) {
        const fengren = fieldBuff(CRITICAL_ASSAULT_3_2_PHASE_3_IDS.fengren)
        const result = calculateAttackBasic(fengren.id, { effects: Object.fromEntries(fengren.effects
            .filter(e => e.durationSeconds).map(e => [e.id, { coverage }])) }, element)
        approx(result.inCombat.panel[element + "Dmg"] - result.outOfCombat.panel[element + "Dmg"],
            0.3 * coverage, "Fengren Special triggers buff subsequent attacks and non-Stun agents")
        approx(result.inCombat.panel.def - result.outOfCombat.panel.def, result.outOfCombat.panel.def * 0.15,
            "Fengren permanent DEF uses out-of-combat DEF")
    }
}
console.log("field Buff regression tests passed")

// 3.3 phase 1: independent numeric examples and event exclusions.
const ca33 = allFieldBuffs.filter(buff =>
    buff.period?.gameVersion === '3.3' && buff.period?.modeId === 'critical_assault' && buff.period?.phaseNo === 1,
)
assert.deepEqual(ca33.map(buff => buff.name.zhCN), ['炽陨', '烁穹', '极韵'])
for (const buff of ca33) {
    const check = validateMaintenanceItem('field-buffs', buff, { items: catalog.combatBuffs, currentId: buff.id, agentSkills: catalog.agentSkills })
    assert.equal(check.ok, true, JSON.stringify(check.errors))
}
for (const [count, expected] of [[0,0],[1,0],[2,20],[3,50]]) {
    const rule = ca33[0].effects[0]
    const result = calculateAnomaly(ca33[0].id, { id:'ca33',kind:'anomaly',settlementType:'attribute',anomalyEffect:'burn',stunned:false }, {effects:{[rule.id]:{sourceValue:count}}})
    approx(result.inCombat.panel.anomalyProficiency - result.outOfCombat.panel.anomalyProficiency, expected, 'Chiyun team count')
}
for (const coverage of [0,0.5,1]) {
    const runtime = {effects:Object.fromEntries(ca33[0].effects.slice(1).map(e=>[e.id,{coverage}]))}
    for (const [settlementType, anomalyEffect, bonus] of [['attribute','burn',0.3],['attribute','shock',0.2],['disorder','burn',0]]) {
        const result=calculateAnomaly(ca33[0].id,{id:'ca33',kind:'anomaly',settlementType,anomalyEffect,stunned:false},runtime)
        approx(result.damage.multipliers[settlementType==='disorder'?'disorderDamage':'attributeAnomalyDamage'],1+bonus*coverage,'Chiyun damage scope')
    }
    for (const stunned of [false,true]) {
        const rule=ca33[2].effects[1]
        const result=calculateAnomaly(ca33[2].id,{id:'ca33',kind:'anomaly',settlementType:'attribute',anomalyEffect:'burn',stunned},{effects:{[rule.id]:{coverage}}})
        approx(result.damage.multipliers.attributeAnomalyDamage,1.15+(stunned?0.25*coverage:0),'Jiyun requires stunned event')
    }
}
console.log('3.3 phase 1 field numerical checks passed')

// 3.3 phase 1 Defense Battle: records, descriptive-only clauses and independent numeric examples.
const defense33 = allFieldBuffs.filter(buff =>
    buff.period?.modeId === 'defense_v5' && buff.period?.gameVersion === '3.3' && buff.period?.phaseNo === 1,
)
assert.deepEqual(defense33.map(buff => buff.name.zhCN), ['焚韵燃竭', '刃铠裂宸', '凝能霜爆'])
for (const buff of defense33) {
    assert.equal(buff.source.zhCN, '防卫战 v5')
    assert.equal(buff.sourcePeriod.zhCN, '3.3版本第一期')
    assert.equal(buff.period.phaseName.zhCN, '第一期')
    const check = validateMaintenanceItem('field-buffs', buff, {
        items: catalog.combatBuffs, currentId: buff.id, agentSkills: catalog.agentSkills,
    })
    assert.equal(check.ok, true, JSON.stringify(check.errors))
}
const [fenyun, renkai, ningneng] = defense33
assert.equal(fenyun.effects[0].requirement.specialty, 'anomaly', 'Fenyun Fire DMG is Anomaly-specialty only')
assert.equal(fenyun.effects[1].condition, '代理人造成属性异常伤害并触发暴击后')
assert.equal(fenyun.effects[1].durationSeconds, 20)
assert.equal(renkai.effects[1].stat, 'defPct')
assert.equal(renkai.effects[1].basis, 'outOfCombatDef')
assert.ok(ningneng.effects.every(effect => effect.requirement?.specialty === 'attack'), 'Ningneng effects are Attack-specialty only')

// Unsupported resource, daze-recovery and cooldown clauses stay descriptive only.
assert.ok(fenyun.description.zhCN.includes('全队恢复20点能量'))
assert.ok(fenyun.description.zhCN.includes('此效果每20秒可触发一次'))
assert.ok(renkai.description.zhCN.includes('[击破]特性的代理人恢复30点能量'))
assert.ok(renkai.description.zhCN.includes('全队恢复500点喧响值'))
assert.ok(ningneng.description.zhCN.includes('失衡恢复速度降低15%，持续15秒'))
assert.equal(fenyun.effects.length, 2)
assert.equal(renkai.effects.length, 2)
assert.equal(ningneng.effects.length, 3)

const fenyunAnomaly = calculateAnomaly(fenyun.id, {
    id: 'fenyun-burn', kind: 'anomaly', settlementType: 'attribute', anomalyEffect: 'burn', procCount: 1,
})
approx(fenyunAnomaly.inCombat.panel.fireDmg - fenyunAnomaly.outOfCombat.panel.fireDmg, 0.2,
    'Fenyun should grant Anomaly agents 20% Fire DMG')
approx(fenyunAnomaly.damage.multipliers.attributeAnomalyDamage, 1.3,
    'Fenyun should grant 30% attribute-anomaly damage')
const fenyunAttack = calculateAttackBasic(fenyun.id, {}, 'fire')
approx(fenyunAttack.inCombat.panel.fireDmg - fenyunAttack.outOfCombat.panel.fireDmg, 0,
    'Fenyun Fire DMG should exclude non-Anomaly agents')
const fenyunDisorder = calculateAnomaly(fenyun.id, {
    id: 'fenyun-disorder', kind: 'disorder', anomalyEffect: 'burn', elapsedSeconds: 0,
})
approx(fenyunDisorder.damage.multipliers.disorderDamage, 1, 'Fenyun anomaly damage should not increase Disorder damage')

for (const coverage of [0, 0.5, 1]) {
    const result = calculateAnomaly(fenyun.id, {
        id: 'fenyun-coverage', kind: 'anomaly', settlementType: 'attribute', anomalyEffect: 'burn', procCount: 1,
    }, { effects: { [fenyun.effects[1].id]: { coverage } } })
    approx(result.damage.multipliers.attributeAnomalyDamage, 1 + 0.3 * coverage,
        'Fenyun triggered anomaly damage should honor coverage')
    approx(result.inCombat.panel.fireDmg - result.outOfCombat.panel.fireDmg, 0.2,
        'Fenyun permanent Fire DMG should be independent of trigger coverage')
}

const renkaiSharp = calculateInCombatPanel(catalog, {
    agentId: 'claret',
    wEngineId: 'zzz_wiki_2188',
    wEngineModificationLevel: 5,
    coreSkillLevel: 'F',
    driveDiscs: [],
    combatBuffs: { activeBuffIds: [renkai.id], runtimeInputs: {} },
    damage: {
        selectedEventId: 'renkai-sharp',
        events: [{
            id: 'renkai-sharp',
            kind: 'sharp',
            skillRef: {
                agentSkillId: 'claret',
                categoryId: 'special',
                moveId: 'special_slash_gold',
                rowId: 'hit_1',
            },
            critMode: 'nonCrit',
            count: 1,
        }],
        target: { defense: 953, levelCoefficient: 794 },
    },
})
approx(renkaiSharp.damage.events[0].multipliers.sharpDmg, 1.2, 'Renkai should grant 20% Sharp damage')
approx(
    renkaiSharp.inCombat.panel.def - renkaiSharp.outOfCombat.panel.def,
    renkaiSharp.outOfCombat.panel.def * 0.2,
    'Renkai should grant 20% of out-of-combat DEF',
)

const ningnengAttack = calculateAttackBasic(ningneng.id, {}, 'ether')
approx(ningnengAttack.inCombat.panel.etherDmg - ningnengAttack.outOfCombat.panel.etherDmg, 0.2,
    'Ningneng should grant Attack agents 20% Ether DMG')
approx(ningnengAttack.inCombat.panel.iceDmg - ningnengAttack.outOfCombat.panel.iceDmg, 0.2,
    'Ningneng should grant Attack agents 20% Ice DMG')
approx(ningnengAttack.inCombat.panel.critDmg - ningnengAttack.outOfCombat.panel.critDmg, 0.4,
    'Ningneng should grant Attack agents 40% CRIT DMG')
const ningnengAnomaly = calculateSkill(ningneng.id, miyabiSkillRefs.basic)
approx(ningnengAnomaly.inCombat.panel.etherDmg - ningnengAnomaly.outOfCombat.panel.etherDmg, 0,
    'Ningneng Ether DMG should exclude non-Attack agents')
approx(ningnengAnomaly.inCombat.panel.iceDmg - ningnengAnomaly.outOfCombat.panel.iceDmg, 0,
    'Ningneng Ice DMG should exclude non-Attack agents')
approx(ningnengAnomaly.inCombat.panel.critDmg - ningnengAnomaly.outOfCombat.panel.critDmg, 0,
    'Ningneng CRIT DMG should exclude non-Attack agents')
console.log('3.3 phase 1 Defense Battle field numerical checks passed')

// 3.3 phase 2 Critical Assault: 灼曜 / 岚劫 / 锋蚀.
// These records are asserted in a self-contained block instead of the legacy
// FIELD_BUFF_IDS-derived period logic above, which only models the 3.0–3.2 entries.
const CRITICAL_ASSAULT_3_3_PHASE_2_IDS = {
    zhuoyao: 'field.critical_assault.v3_3.p2.zhuoyao',
    lanjie: 'field.critical_assault.v3_3.p2.lanjie',
    fengshi: 'field.critical_assault.v3_3.p2.fengshi',
}
const EXPECTED_3_3_PHASE_2_NAMES = {
    [CRITICAL_ASSAULT_3_3_PHASE_2_IDS.zhuoyao]: '灼曜',
    [CRITICAL_ASSAULT_3_3_PHASE_2_IDS.lanjie]: '岚劫',
    [CRITICAL_ASSAULT_3_3_PHASE_2_IDS.fengshi]: '锋蚀',
}
const criticalAssault33Phase2 = allFieldBuffs.filter(buff =>
    buff.period?.modeId === 'critical_assault'
    && buff.period?.gameVersion === '3.3'
    && buff.period?.phaseNo === 2,
)
assert.deepEqual(
    criticalAssault33Phase2.map(buff => buff.id),
    Object.values(CRITICAL_ASSAULT_3_3_PHASE_2_IDS),
    '危局强袭战 3.3 phase 2 should keep its three authored entries in catalog order',
)
for (const id of Object.values(CRITICAL_ASSAULT_3_3_PHASE_2_IDS)) {
    const buff = fieldBuff(id)
    assert.equal(buff.name?.zhCN, EXPECTED_3_3_PHASE_2_NAMES[id], `${id} should keep its maintained name`)
    assert.equal(buff.sourceType, 'field', `${id} should be a field Buff`)
    assert.equal(buff.scope, 'inCombat', `${id} should be an in-combat Buff`)
    assert.deepEqual(buff.period, {
        modeId: 'critical_assault',
        gameVersion: '3.3',
        phaseNo: 2,
        phaseName: { zhCN: '第二期' },
    })
    assert.equal(buff.source?.zhCN, '危局强袭战')
    assert.equal(buff.sourcePeriod?.zhCN, '3.3版本第二期')
    assert.deepEqual(buff.buffModifiers, [], `${id} should not need buff modifiers`)
    const validation = validateMaintenanceItem('field-buffs', buff, {
        items: catalog.combatBuffs, currentId: id, agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, `${id} should pass field Buff validation: ${JSON.stringify(validation.errors)}`)
}

const [zhuoyao33, lanjie33, fengshi33] = criticalAssault33Phase2.map(buff => fieldBuff(buff.id))

// 灼曜: ATK is Anomaly-specialty only; the trigger clauses stay as conditional rules.
assert.equal(
    zhuoyao33.description.zhCN,
    '[异常]特性代理人的攻击力提升10%，火属性异常积蓄效率提升10%。\n代理人造成属性异常伤害并触发暴击后，全队异常精通提升30点，属性异常伤害提升10%，持续15秒，重复触发时刷新持续时间。',
)
assert.deepEqual(
    zhuoyao33.effects.map(effect => [effect.stat, effect.value]),
    [['atkPct', 10], ['anomalyProficiency', 30], ['anomalyDamageBonus', 10]],
)
assert.deepEqual(zhuoyao33.effects.map(effect => effect.requirement?.specialty ?? null), ['anomaly', null, null])
assert.deepEqual(
    zhuoyao33.effects.map(effect => effect.target),
    [{ kind: 'default' }, { kind: 'default' }, { kind: 'default' }],
)
assert.equal(zhuoyao33.effects[0].mode, 'pct')
assert.equal(zhuoyao33.effects[0].basis, 'outOfCombatAtk')
for (const effect of zhuoyao33.effects.slice(1)) {
    assert.equal(effect.condition, '代理人造成属性异常伤害并触发暴击后')
    assert.equal(effect.durationSeconds, 15)
}
// 火属性异常积蓄效率提升10% remains descriptive only, matching the maintained source text.
assert.ok(zhuoyao33.description.zhCN.includes('火属性异常积蓄效率提升10%'))

// 岚劫: elemental damage is unconditional; ATK and Basic Attack damage are Attack-specialty only.
assert.equal(
    lanjie33.description.zhCN,
    '代理人造成的风属性伤害提升40%，风属性暴击伤害提升40%。\n[强攻]特性的代理人攻击力提升25%，[普通攻击]造成的伤害提升40%。',
)
assert.deepEqual(
    lanjie33.effects.map(effect => [effect.stat, effect.value]),
    [['windDmg', 40], ['windCritDmg', 40], ['atkPct', 25], ['dmgBonus', 40]],
)
assert.deepEqual(lanjie33.effects.map(effect => effect.requirement?.specialty ?? null), [null, null, 'attack', 'attack'])
assert.deepEqual(lanjie33.effects[3].target, {
    kind: 'skill',
    skillTargets: [{ kind: 'skillType', skillType: 'basic' }],
})
assert.equal(lanjie33.effects[2].mode, 'pct')
assert.equal(lanjie33.effects[2].basis, 'outOfCombatAtk')

// 锋蚀: the maintained catalog keeps PEN Ratio as one unrestricted rule (maintenance-page adjustment);
// the "attack or armorer" clause can only be expressed per specialty, so Special damage keeps two rules.
assert.equal(
    fengshi33.description.zhCN,
    '代理人的电属性伤害提升30%，锐化伤害提升10%。\n[强攻]或[锋御]特性的代理人穿透率提升20%，[特殊技]、[强化特殊技]造成的伤害提升30%。',
)
assert.deepEqual(
    fengshi33.effects.map(effect => [effect.stat, effect.value]),
    [
        ['electricDmg', 30], ['sharpDmgBonus', 10],
        ['penRatio', 20],
        ['dmgBonus', 30], ['dmgBonus', 30],
    ],
)
assert.deepEqual(
    fengshi33.effects.map(effect => effect.requirement?.specialty ?? null),
    [null, null, null, 'attack', 'armorer'],
)
assert.deepEqual(
    fengshi33.effects.map(effect => effect.target.kind),
    ['default', 'default', 'default', 'skill', 'skill'],
)
assert.deepEqual(
    fengshi33.effects.slice(3).map(effect => effect.target.skillTargets),
    [[{ kind: 'skillType', skillType: 'special' }], [{ kind: 'skillType', skillType: 'special' }]],
)

function calculateAttackSpecial(fieldBuffId, damageElement = '') {
    return calculateInCombatPanel(catalog, {
        ...catalog.examples.yeShunguang.input,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [fieldBuffId],
            runtimeInputs: { [fieldBuffId]: {} },
        },
        damage: {
            skillRef: {
                agentSkillId: 'ye_shunguang',
                categoryId: 'special',
                moveId: 'draw_blue_waves',
                rowId: 'damage',
                level: 12,
            },
            ...(damageElement ? { damageElement } : {}),
            target: {
                defense: 953,
                levelCoefficient: 794,
                ...(damageElement ? { resistanceByElement: { [damageElement]: 20 } } : {}),
            },
        },
    })
}

function calculateArmorerSpecial(fieldBuffId) {
    return calculateInCombatPanel(catalog, {
        agentId: 'claret',
        wEngineId: 'zzz_wiki_2188',
        wEngineModificationLevel: 5,
        coreSkillLevel: 'F',
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds: [fieldBuffId],
            runtimeInputs: { [fieldBuffId]: {} },
        },
        damage: {
            skillRef: {
                agentSkillId: 'claret',
                categoryId: 'special',
                moveId: 'special_first_light',
                rowId: 'damage',
                level: 12,
            },
            target: { defense: 953, levelCoefficient: 794 },
        },
    })
}

const lanjie33Attack = calculateAttackBasic(CRITICAL_ASSAULT_3_3_PHASE_2_IDS.lanjie, {}, 'wind')
approx(lanjie33Attack.damage.multipliers.directDamageBonus, 0.4, '岚劫 should grant Attack agents 40% Basic Attack damage')
approx(
    lanjie33Attack.inCombat.panel.atk - lanjie33Attack.outOfCombat.panel.atk,
    lanjie33Attack.outOfCombat.panel.atk * 0.25,
    '岚劫 should grant Attack agents 25% of out-of-combat ATK',
)
approx(
    lanjie33Attack.inCombat.panel.windDmg - lanjie33Attack.outOfCombat.panel.windDmg,
    0.4,
    '岚劫 should grant 40% Wind damage',
)
const lanjie33Physical = calculateAttackBasic(CRITICAL_ASSAULT_3_3_PHASE_2_IDS.lanjie)
approx(
    lanjie33Attack.damage.multipliers.critDmg - lanjie33Physical.damage.multipliers.critDmg,
    0.4,
    '岚劫 40% Wind CRIT DMG should only raise Wind direct-damage CRIT DMG',
)
const lanjie33Anomaly = calculateSkill(CRITICAL_ASSAULT_3_3_PHASE_2_IDS.lanjie, miyabiSkillRefs.basic)
approx(
    lanjie33Anomaly.inCombat.panel.atk - lanjie33Anomaly.outOfCombat.panel.atk,
    0,
    '岚劫 ATK should exclude non-Attack agents',
)
approx(lanjie33Anomaly.damage.multipliers.directDamageBonus, 0, '岚劫 Basic Attack damage should exclude non-Attack agents')
approx(
    lanjie33Anomaly.inCombat.panel.windDmg - lanjie33Anomaly.outOfCombat.panel.windDmg,
    0.4,
    '岚劫 Wind damage is unconditional for every agent',
)
const lanjie33Armorer = calculateArmorerSpecial(CRITICAL_ASSAULT_3_3_PHASE_2_IDS.lanjie)
approx(
    lanjie33Armorer.inCombat.panel.atk - lanjie33Armorer.outOfCombat.panel.atk,
    0,
    '岚劫 ATK should exclude Armorer agents',
)
approx(lanjie33Armorer.damage.multipliers.directDamageBonus, 0, '岚劫 Basic Attack damage should exclude Armorer agents')

const fengshi33Attack = calculateAttackBasic(CRITICAL_ASSAULT_3_3_PHASE_2_IDS.fengshi, {}, 'electric')
approx(
    fengshi33Attack.inCombat.panel.penRatio - fengshi33Attack.outOfCombat.panel.penRatio,
    0.2,
    '锋蚀 should grant Attack agents 20% PEN Ratio',
)
approx(
    fengshi33Attack.inCombat.panel.electricDmg - fengshi33Attack.outOfCombat.panel.electricDmg,
    0.3,
    '锋蚀 should grant 30% Electric damage',
)
approx(fengshi33Attack.damage.multipliers.directDamageBonus, 0, '锋蚀 Special damage should not apply to Basic Attacks')
const fengshi33Special = calculateAttackSpecial(CRITICAL_ASSAULT_3_3_PHASE_2_IDS.fengshi)
approx(fengshi33Special.damage.multipliers.directDamageBonus, 0.3, '锋蚀 should grant Attack agents 30% Special damage')
const fengshi33Armorer = calculateArmorerSpecial(CRITICAL_ASSAULT_3_3_PHASE_2_IDS.fengshi)
approx(
    fengshi33Armorer.inCombat.panel.penRatio - fengshi33Armorer.outOfCombat.panel.penRatio,
    0.2,
    '锋蚀 PEN Ratio applies to Armorer agents through the unrestricted rule',
)
approx(fengshi33Armorer.damage.multipliers.directDamageBonus, 0.3, '锋蚀 should grant Armorer agents 30% Special damage')
const fengshi33Anomaly = calculateSkill(CRITICAL_ASSAULT_3_3_PHASE_2_IDS.fengshi, miyabiSkillRefs.basic)
approx(
    fengshi33Anomaly.inCombat.panel.penRatio - fengshi33Anomaly.outOfCombat.panel.penRatio,
    0.2,
    '锋蚀 PEN Ratio is unrestricted after the maintenance-page adjustment',
)
approx(
    fengshi33Anomaly.inCombat.panel.electricDmg - fengshi33Anomaly.outOfCombat.panel.electricDmg,
    0.3,
    '锋蚀 Electric damage is unconditional for every agent',
)

const zhuoyao33Anomaly = calculateAnomaly(CRITICAL_ASSAULT_3_3_PHASE_2_IDS.zhuoyao, {
    id: 'zhuoyao-burn', kind: 'anomaly', settlementType: 'attribute', anomalyEffect: 'burn', procCount: 1,
})
approx(
    zhuoyao33Anomaly.inCombat.panel.atk - zhuoyao33Anomaly.outOfCombat.panel.atk,
    zhuoyao33Anomaly.outOfCombat.panel.atk * 0.1,
    '灼曜 should grant Anomaly agents 10% of out-of-combat ATK',
)
approx(
    zhuoyao33Anomaly.inCombat.panel.anomalyProficiency - zhuoyao33Anomaly.outOfCombat.panel.anomalyProficiency,
    30,
    '灼曜 should grant 30 Anomaly Proficiency',
)
approx(zhuoyao33Anomaly.damage.multipliers.attributeAnomalyDamage, 1.1, '灼曜 should grant 10% attribute-anomaly damage')
const zhuoyao33Attack = calculateAttackBasic(CRITICAL_ASSAULT_3_3_PHASE_2_IDS.zhuoyao)
approx(
    zhuoyao33Attack.inCombat.panel.atk - zhuoyao33Attack.outOfCombat.panel.atk,
    0,
    '灼曜 ATK should exclude non-Anomaly agents',
)
console.log('3.3 phase 2 Critical Assault field numerical checks passed')

const defense332 = catalog.combatBuffs.filter(b => b.id.startsWith('field.defense_v5.v3_3.p2.'))
assert.deepEqual(defense332.map(b => b.name.zhCN), ['岚火燎天', '炽阳焚夜', '极凛破界'])
for (const buff of defense332) {
    const validation = validateMaintenanceItem('fieldBuffs', buff, { combatBuffs: catalog.combatBuffs, currentId: buff.id, agentSkills: catalog.agentSkills })
    assert.equal(validation.ok, true, JSON.stringify(validation.errors))
}
const lanhuoAttack = calculateAttackBasic(defense332[0].id, {}, 'wind')
approx(lanhuoAttack.inCombat.panel.atk - lanhuoAttack.outOfCombat.panel.atk, lanhuoAttack.outOfCombat.panel.atk * 0.35, '岚火燎天 ATK')
approx(lanhuoAttack.inCombat.panel.windDmg - lanhuoAttack.outOfCombat.panel.windDmg, 0.2, '岚火燎天 Wind damage')
const lanhuoAnomaly = calculateSkill(defense332[0].id, miyabiSkillRefs.basic)
approx(lanhuoAnomaly.inCombat.panel.atk - lanhuoAnomaly.outOfCombat.panel.atk, 0, '岚火燎天 excludes Anomaly ATK')
const chiyangAttack = calculateAttackBasic(defense332[1].id)
approx(chiyangAttack.inCombat.panel.atk - chiyangAttack.outOfCombat.panel.atk, chiyangAttack.outOfCombat.panel.atk * 0.1, '炽阳焚夜 team ATK includes Attack agents')
const jilinAttack = calculateAttackBasic(defense332[2].id)
approx(jilinAttack.inCombat.panel.fireDmg - jilinAttack.outOfCombat.panel.fireDmg, 0, '极凛破界 excludes non-Rupture fire damage')
console.log('3.3 phase 2 Defense Battle checks passed')

// 3.3 phase 3 Critical Assault: 掠霜 / 奔霆 / 极魄.
const CRITICAL_ASSAULT_3_3_PHASE_3_IDS = {
    lueshuang: 'field.critical_assault.v3_3.p3.lueshuang',
    benting: 'field.critical_assault.v3_3.p3.benting',
    jipo: 'field.critical_assault.v3_3.p3.jipo',
}
const EXPECTED_3_3_PHASE_3_NAMES = {
    [CRITICAL_ASSAULT_3_3_PHASE_3_IDS.lueshuang]: '掠霜',
    [CRITICAL_ASSAULT_3_3_PHASE_3_IDS.benting]: '奔霆',
    [CRITICAL_ASSAULT_3_3_PHASE_3_IDS.jipo]: '极魄',
}
const criticalAssault33Phase3 = allFieldBuffs.filter(buff =>
    buff.period?.modeId === 'critical_assault'
    && buff.period?.gameVersion === '3.3'
    && buff.period?.phaseNo === 3,
)
assert.deepEqual(
    criticalAssault33Phase3.map(buff => buff.id),
    Object.values(CRITICAL_ASSAULT_3_3_PHASE_3_IDS),
    '危局强袭战 3.3 phase 3 should keep its three authored entries in catalog order',
)
for (const id of Object.values(CRITICAL_ASSAULT_3_3_PHASE_3_IDS)) {
    const buff = fieldBuff(id)
    assert.equal(buff.name?.zhCN, EXPECTED_3_3_PHASE_3_NAMES[id], `${id} should keep its maintained name`)
    assert.equal(buff.sourceType, 'field', `${id} should be a field Buff`)
    assert.equal(buff.scope, 'inCombat', `${id} should be an in-combat Buff`)
    assert.deepEqual(buff.period, {
        modeId: 'critical_assault',
        gameVersion: '3.3',
        phaseNo: 3,
        phaseName: { zhCN: '第三期' },
    })
    assert.equal(buff.source?.zhCN, '危局强袭战')
    assert.equal(buff.sourcePeriod?.zhCN, '3.3版本第三期')
    assert.deepEqual(buff.buffModifiers, [], `${id} should not need buff modifiers`)
    const validation = validateMaintenanceItem('field-buffs', buff, {
        items: catalog.combatBuffs, currentId: id, agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, `${id} should pass field Buff validation: ${JSON.stringify(validation.errors)}`)
}

const [lueshuang33, benting33, jipo33] = criticalAssault33Phase3.map(buff => fieldBuff(buff.id))

// 掠霜: elemental damage and RES ignore are unconditional; CRIT DMG and Basic Attack damage are Attack-only.
assert.equal(
    lueshuang33.description.zhCN,
    '代理人造成的风属性伤害提升30%，攻击命中敌人时无视其30%的风属性伤害抗性。\n[强攻]特性的代理人暴击伤害提升40%，[普通攻击]造成的伤害提升50%。',
)
assert.deepEqual(
    lueshuang33.effects.map(effect => [effect.stat, effect.value]),
    [['windDmg', 30], ['windResIgnore', 30], ['critDmg', 40], ['dmgBonus', 50]],
)
assert.deepEqual(lueshuang33.effects.map(effect => effect.requirement?.specialty ?? null), [null, null, 'attack', 'attack'])
assert.deepEqual(lueshuang33.effects[3].target, {
    kind: 'skill',
    skillTargets: [{ kind: 'skillType', skillType: 'basic' }],
})
const lueshuang33Attack = calculateAttackBasic(CRITICAL_ASSAULT_3_3_PHASE_3_IDS.lueshuang, {}, 'wind')
approx(
    lueshuang33Attack.inCombat.panel.windDmg - lueshuang33Attack.outOfCombat.panel.windDmg,
    0.3,
    '掠霜 should grant 30% Wind damage',
)
approx(lueshuang33Attack.damage.targetBreakdown.resIgnore, 0.3, '掠霜 should ignore 30% Wind RES')
approx(
    lueshuang33Attack.inCombat.panel.critDmg - lueshuang33Attack.outOfCombat.panel.critDmg,
    0.4,
    '掠霜 should grant Attack agents 40% CRIT DMG',
)
approx(lueshuang33Attack.damage.multipliers.directDamageBonus, 0.5, '掠霜 should grant 50% Basic Attack damage')
const lueshuang33Anomaly = calculateSkill(CRITICAL_ASSAULT_3_3_PHASE_3_IDS.lueshuang, miyabiSkillRefs.basic)
approx(
    lueshuang33Anomaly.inCombat.panel.critDmg - lueshuang33Anomaly.outOfCombat.panel.critDmg,
    0,
    '掠霜 CRIT DMG should exclude non-Attack agents',
)
approx(lueshuang33Anomaly.damage.multipliers.directDamageBonus, 0, '掠霜 Basic Attack damage should exclude non-Attack agents')

// 奔霆: DEF and Sharp damage are unconditional; Electric/Wind damage is triggered after Special/EX/Ultimate.
assert.equal(
    benting33.description.zhCN,
    '代理人的防御力提升10%，锐化伤害提升15%。\n代理人发动[强化特殊技]、[特殊技]、[终结技]后，电属性伤害和风属性伤害提升20%，持续15秒，重复触发时刷新持续时间。',
)
assert.deepEqual(
    benting33.effects.map(effect => [effect.stat, effect.value]),
    [['defPct', 10], ['sharpDmgBonus', 15], ['electricDmg', 20], ['windDmg', 20]],
)
assert.equal(benting33.effects[0].basis, 'outOfCombatDef', '奔霆 DEF uses out-of-combat DEF')
for (const effect of benting33.effects.slice(2)) {
    assert.equal(effect.condition, '代理人发动强化特殊技、特殊技、终结技后')
    assert.equal(effect.durationSeconds, 15)
}
const benting33Attack = calculateAttackBasic(CRITICAL_ASSAULT_3_3_PHASE_3_IDS.benting, {}, 'ice')
approx(
    benting33Attack.inCombat.panel.def - benting33Attack.outOfCombat.panel.def,
    benting33Attack.outOfCombat.panel.def * 0.1,
    '奔霆 should grant 10% of out-of-combat DEF',
)
approx(
    benting33Attack.inCombat.panel.electricDmg - benting33Attack.outOfCombat.panel.electricDmg,
    0.2,
    '奔霆 should grant 20% Electric damage',
)
approx(
    benting33Attack.inCombat.panel.windDmg - benting33Attack.outOfCombat.panel.windDmg,
    0.2,
    '奔霆 should grant 20% Wind damage',
)
const benting33Sharp = calculateInCombatPanel(catalog, {
    agentId: 'claret',
    wEngineId: 'zzz_wiki_2188',
    wEngineModificationLevel: 5,
    coreSkillLevel: 'F',
    driveDiscs: [],
    combatBuffs: {
        activeBuffIds: [CRITICAL_ASSAULT_3_3_PHASE_3_IDS.benting],
        runtimeInputs: {},
    },
    damage: {
        selectedEventId: 'benting-sharp',
        events: [{
            id: 'benting-sharp',
            kind: 'sharp',
            skillRef: {
                agentSkillId: 'claret',
                categoryId: 'special',
                moveId: 'special_slash_gold',
                rowId: 'hit_1',
            },
            critMode: 'nonCrit',
            count: 1,
        }],
        target: { defense: 953, levelCoefficient: 794 },
    },
})
approx(benting33Sharp.damage.events[0].multipliers.sharpDmg, 1.15, '奔霆 should grant 15% Sharp damage')
const benting33HalfCoverage = calculateSkill(
    CRITICAL_ASSAULT_3_3_PHASE_3_IDS.benting,
    miyabiSkillRefs.basic,
    { effects: {
        [benting33.effects[2].id]: { coverage: 0.5 },
        [benting33.effects[3].id]: { coverage: 0.5 },
    } },
)
approx(
    benting33HalfCoverage.inCombat.panel.electricDmg - benting33HalfCoverage.outOfCombat.panel.electricDmg,
    0.1,
    '奔霆 Electric damage should honor coverage',
)
approx(
    benting33HalfCoverage.inCombat.panel.windDmg - benting33HalfCoverage.outOfCombat.panel.windDmg,
    0.1,
    '奔霆 Wind damage should honor coverage',
)

// 极魄: ATK is Anomaly-only; the triggered anomaly damage stays conditional, and the energy /
// anomaly-buildup / cooldown clauses remain descriptive only.
assert.equal(
    jipo33.description.zhCN,
    '[异常]特性代理人的攻击力提升10%，火属性和风属性异常积蓄效率提升10%。\n代理人造成属性异常伤害并触发暴击后，全队获得20点能量，属性异常伤害提升20%，持续20秒，此效果每20秒可触发一次。',
)
assert.deepEqual(
    jipo33.effects.map(effect => [effect.stat, effect.value]),
    [['atkPct', 10], ['anomalyDamageBonus', 20]],
)
assert.equal(jipo33.effects[0].requirement.specialty, 'anomaly', '极魄 ATK is Anomaly-specialty only')
assert.equal(jipo33.effects[0].basis, 'outOfCombatAtk')
assert.equal(jipo33.effects[1].condition, '代理人造成属性异常伤害并触发暴击后')
assert.equal(jipo33.effects[1].durationSeconds, 20)
assert.ok(jipo33.description.zhCN.includes('火属性和风属性异常积蓄效率提升10%'))
assert.ok(jipo33.description.zhCN.includes('全队获得20点能量'))
assert.ok(jipo33.description.zhCN.includes('此效果每20秒可触发一次'))
const jipo33Anomaly = calculateAnomaly(CRITICAL_ASSAULT_3_3_PHASE_3_IDS.jipo, {
    id: 'jipo-burn', kind: 'anomaly', settlementType: 'attribute', anomalyEffect: 'burn', procCount: 1,
})
approx(
    jipo33Anomaly.inCombat.panel.atk - jipo33Anomaly.outOfCombat.panel.atk,
    jipo33Anomaly.outOfCombat.panel.atk * 0.1,
    '极魄 should grant Anomaly agents 10% of out-of-combat ATK',
)
approx(jipo33Anomaly.damage.multipliers.attributeAnomalyDamage, 1.2, '极魄 should grant 20% attribute-anomaly damage')
const jipo33Disorder = calculateAnomaly(CRITICAL_ASSAULT_3_3_PHASE_3_IDS.jipo, {
    id: 'jipo-disorder', kind: 'disorder', anomalyEffect: 'burn', elapsedSeconds: 0,
})
approx(jipo33Disorder.damage.multipliers.disorderDamage, 1, '极魄 anomaly damage should not increase Disorder damage')
const jipo33Attack = calculateAttackBasic(CRITICAL_ASSAULT_3_3_PHASE_3_IDS.jipo)
approx(
    jipo33Attack.inCombat.panel.atk - jipo33Attack.outOfCombat.panel.atk,
    0,
    '极魄 ATK should exclude non-Anomaly agents',
)
const jipo33HalfCoverage = calculateAnomaly(CRITICAL_ASSAULT_3_3_PHASE_3_IDS.jipo, {
    id: 'jipo-burn-half', kind: 'anomaly', settlementType: 'attribute', anomalyEffect: 'burn', procCount: 1,
}, { effects: { [jipo33.effects[1].id]: { coverage: 0.5 } } })
approx(
    jipo33HalfCoverage.damage.multipliers.attributeAnomalyDamage,
    1.1,
    '极魄 triggered anomaly damage should honor coverage',
)
console.log('3.3 phase 3 Critical Assault field numerical checks passed')

const CRITICAL_ASSAULT_3_4_PHASE_1_IDS = {
    cuihuo: "field.critical_assault.v3_4.p1.cuihuo",
    huanliao: "field.critical_assault.v3_4.p1.huanliao",
    chimie: "field.critical_assault.v3_4.p1.chimie",
}
const DEFENSE_3_4_PHASE_1_IDS = {
    rongfeng: "field.defense_v5.v3_4.p1.rongfeng_fenzhou",
    liaohuo: "field.defense_v5.v3_4.p1.liaohuo_lianhuan",
    gangfeng: "field.defense_v5.v3_4.p1.gangfeng_pozhen",
}
const CRITICAL_ASSAULT_3_4_PHASE_2_IDS = {
    gongbian: "field.critical_assault.v3_4.p2.gongbian",
    xuyan: "field.critical_assault.v3_4.p2.xuyan",
    niyong: "field.critical_assault.v3_4.p2.niyong",
}
const DEFENSE_3_3_PHASE_3_IDS = {
    shunfeng: "field.defense_v5.v3_3.p3.shunfeng_liejie",
    yanting: "field.defense_v5.v3_3.p3.yanting_fenxing",
    lingyu: "field.defense_v5.v3_3.p3.lingyu_suibi",
}
const DEFENSE_3_4_PHASE_2_IDS = {
    jiyan: "field.defense_v5.v3_4.p2.jiyan_jinyu",
    leiji: "field.defense_v5.v3_4.p2.leiji_bengxu",
    jimie: "field.defense_v5.v3_4.p2.jimie_shengxi",
}
const CRITICAL_ASSAULT_3_4_PHASE_3_IDS = {
    jianfeng: "field.critical_assault.v3_4.p3.jianfeng",
    dianli: "field.critical_assault.v3_4.p3.dianli",
    yanzhan: "field.critical_assault.v3_4.p3.yanzhan",
}
const HIDDEN_3_4_FIELD_BUFF_IDS = [
    "field.defense_v5.v3_4.p3.changqu_zhiru",
    "field.defense_v5.v3_4.p3.huanbian_guanghua",
    "field.defense_v5.v3_4.p3.lingfeng_zhengao",
]
const visibleFieldBuffIdSet = new Set(visibleFieldBuffs.map(buff => buff.id))
for (const id of [
    ...Object.values(DEFENSE_3_3_PHASE_3_IDS),
    ...Object.values(CRITICAL_ASSAULT_3_4_PHASE_1_IDS),
    ...Object.values(DEFENSE_3_4_PHASE_1_IDS),
    ...Object.values(CRITICAL_ASSAULT_3_4_PHASE_2_IDS),
    ...Object.values(DEFENSE_3_4_PHASE_2_IDS),
    ...Object.values(CRITICAL_ASSAULT_3_4_PHASE_3_IDS),
]) {
    const buff = allFieldBuffs.find(item => item.id === id)
    assert.ok(buff, `${id} should exist in catalog`)
    assert.notEqual(buff.hidden, true, `${id} should be visible`)
    assert.equal(visibleFieldBuffIdSet.has(id), true, `${id} should be exposed in buildMeta`)
    const validation = validateMaintenanceItem("field-buffs", buff, {
        items: catalog.combatBuffs,
        currentId: id,
        agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, `${id} should pass validation: ${JSON.stringify(validation.errors)}`)
}
for (const id of HIDDEN_3_4_FIELD_BUFF_IDS) {
    const buff = allFieldBuffs.find(item => item.id === id)
    assert.ok(buff, `${id} should exist in catalog`)
    assert.equal(buff.hidden, true, `${id} should stay hidden until scheduled release`)
    assert.equal(visibleFieldBuffIdSet.has(id), false, `${id} must be excluded from buildMeta while hidden`)
    const validation = validateMaintenanceItem("field-buffs", buff, {
        items: catalog.combatBuffs,
        currentId: id,
        agentSkills: catalog.agentSkills,
    })
    assert.equal(validation.ok, true, `${id} should pass validation: ${JSON.stringify(validation.errors)}`)
}

// 3.4 p1 淬火: Armorer DEF +7.5%, Fire DMG +35%; CRIT trigger Laceration DMG +10%
const cuihuoArmorer = calculateInCombatPanel(catalog, {
    agentId: "claret",
    wEngineId: "zzz_wiki_2188",
    wEngineModificationLevel: 5,
    coreSkillLevel: "F",
    driveDiscs: [],
    combatBuffs: { activeBuffIds: [CRITICAL_ASSAULT_3_4_PHASE_1_IDS.cuihuo], runtimeInputs: {} },
    damage: {
        selectedEventId: "cuihuo-sharp",
        events: [{
            id: "cuihuo-sharp",
            kind: "sharp",
            skillRef: { agentSkillId: "claret", categoryId: "special", moveId: "special_slash_gold", rowId: "hit_1" },
            critMode: "expected",
            count: 1,
        }],
        target: { defense: 952, levelCoefficient: 794 },
    },
})
approx(
    cuihuoArmorer.inCombat.panel.def - cuihuoArmorer.outOfCombat.panel.def,
    cuihuoArmorer.outOfCombat.panel.def * 0.075,
    "淬火 should grant Armorer agents 7.5% out-of-combat DEF",
)
approx(
    cuihuoArmorer.inCombat.panel.fireDmg - cuihuoArmorer.outOfCombat.panel.fireDmg,
    0.35,
    "淬火 should grant Armorer agents 35% Fire DMG",
)
approx(
    cuihuoArmorer.inCombat.panel.lacerationDmg - cuihuoArmorer.outOfCombat.panel.lacerationDmg,
    0.1,
    "淬火 should grant 10% Laceration DMG",
)
const cuihuoNonArmorer = calculateAttackBasic(CRITICAL_ASSAULT_3_4_PHASE_1_IDS.cuihuo)
approx(
    cuihuoNonArmorer.inCombat.panel.def - cuihuoNonArmorer.outOfCombat.panel.def,
    0,
    "淬火 DEF should exclude non-Armorer agents",
)
approx(
    cuihuoNonArmorer.inCombat.panel.fireDmg - cuihuoNonArmorer.outOfCombat.panel.fireDmg,
    0,
    "淬火 Fire DMG should exclude non-Armorer agents",
)

// 3.4 p1 环缭: Anomaly ATK +15%, Ice/Ether +30%, Disorder +35%, Release +20%
const huanliaoDisorder = calculateAnomaly(CRITICAL_ASSAULT_3_4_PHASE_1_IDS.huanliao, {
    id: "huanliao-disorder", kind: "disorder", anomalyEffect: "burn", elapsedSeconds: 0,
})
approx(
    huanliaoDisorder.inCombat.panel.atk - huanliaoDisorder.outOfCombat.panel.atk,
    huanliaoDisorder.outOfCombat.panel.atk * 0.15,
    "环缭 should grant Anomaly agents 15% out-of-combat ATK",
)
approx(
    huanliaoDisorder.inCombat.panel.iceDmg - huanliaoDisorder.outOfCombat.panel.iceDmg,
    0.3,
    "环缭 should grant Anomaly agents 30% Ice DMG",
)
approx(
    huanliaoDisorder.inCombat.panel.etherDmg - huanliaoDisorder.outOfCombat.panel.etherDmg,
    0.3,
    "环缭 should grant Anomaly agents 30% Ether DMG",
)
approx(huanliaoDisorder.damage.multipliers.disorderDamage, 1.35, "环缭 should grant Anomaly agents 35% Disorder DMG")
const huanliaoAttrAnomaly = calculateAnomaly(CRITICAL_ASSAULT_3_4_PHASE_1_IDS.huanliao, {
    id: "huanliao-attr", kind: "anomaly", settlementType: "attribute", anomalyEffect: "burn", procCount: 1,
})
approx(
    huanliaoAttrAnomaly.damage.multipliers.attributeAnomalyDamage,
    1,
    "环缭 Release bonus must not increase plain attribute anomaly damage",
)
const huanliaoAttack = calculateAttackBasic(CRITICAL_ASSAULT_3_4_PHASE_1_IDS.huanliao)
approx(huanliaoAttack.inCombat.panel.atk - huanliaoAttack.outOfCombat.panel.atk, 0, "环缭 ATK should exclude non-Anomaly agents")

// 3.4 p1 炽灭: Fire +20%, triggered Anomaly DMG +20% (not Disorder)
const chimieAnomaly = calculateAnomaly(CRITICAL_ASSAULT_3_4_PHASE_1_IDS.chimie, {
    id: "chimie-burn", kind: "anomaly", settlementType: "attribute", anomalyEffect: "burn", procCount: 1,
})
approx(chimieAnomaly.inCombat.panel.fireDmg - chimieAnomaly.outOfCombat.panel.fireDmg, 0.2, "炽灭 should grant 20% Fire DMG")
approx(chimieAnomaly.damage.multipliers.attributeAnomalyDamage, 1.2, "炽灭 should grant 20% attribute-anomaly DMG")
const chimieDisorder = calculateAnomaly(CRITICAL_ASSAULT_3_4_PHASE_1_IDS.chimie, {
    id: "chimie-disorder", kind: "disorder", anomalyEffect: "burn", elapsedSeconds: 0,
})
approx(chimieDisorder.damage.multipliers.disorderDamage, 1, "炽灭 should not boost Disorder DMG")

// 3.4 p2 攻砭 (visible, updated to 25% Fire / 25% Sharp): Armorer Fire +25%, Sharp +25%; hit Stun DMG Multiplier +15%
const gongbianArmorer = calculateInCombatPanel(catalog, {
    agentId: "sunbringer",
    wEngineId: "zzz_wiki_2330",
    wEngineModificationLevel: 1,
    coreSkillLevel: "F",
    driveDiscs: [],
    combatBuffs: { activeBuffIds: [CRITICAL_ASSAULT_3_4_PHASE_2_IDS.gongbian], runtimeInputs: {} },
    damage: {
        selectedEventId: "gongbian-sharp",
        events: [{
            id: "gongbian-sharp",
            kind: "sharp",
            damageElement: "fire",
            skillMultiplier: 100,
            critMode: "nonCrit",
            count: 1,
            stunned: true,
        }],
        target: { defense: 952.8, levelCoefficient: 794, stunMultiplier: 1.5 },
    },
})
approx(
    gongbianArmorer.inCombat.panel.fireDmg - gongbianArmorer.outOfCombat.panel.fireDmg,
    0.25,
    "攻砭 should grant Armorer agents 25% Fire DMG",
)
approx(gongbianArmorer.damage.events[0].multipliers.sharpDmg, 1.25, "攻砭 should grant Armorer agents 25% Sharp DMG")
approx(gongbianArmorer.damage.events[0].multipliers.stun, 1.65, "攻砭 should grant 15% Stun DMG Multiplier bonus")
const gongbianNonArmorer = calculateAttackBasic(CRITICAL_ASSAULT_3_4_PHASE_2_IDS.gongbian, {}, "fire")
approx(
    gongbianNonArmorer.inCombat.panel.fireDmg - gongbianNonArmorer.outOfCombat.panel.fireDmg,
    0,
    "攻砭 Fire DMG should exclude non-Armorer agents",
)
approx(gongbianNonArmorer.damage.multipliers.stun, 1.65, "攻砭 Stun DMG Multiplier should apply to the team")

// 3.4 p2 墟湮 (visible): Ultimate DMG +30%, CRIT DMG +40%
const xuyanAttack = calculateAttackBasic(CRITICAL_ASSAULT_3_4_PHASE_2_IDS.xuyan)
approx(
    xuyanAttack.inCombat.panel.dmgBonus - xuyanAttack.outOfCombat.panel.dmgBonus,
    0.3,
    "墟湮 should grant 30% DMG bonus",
)
approx(
    xuyanAttack.inCombat.panel.critDmg - xuyanAttack.outOfCombat.panel.critDmg,
    0.4,
    "墟湮 should grant 40% CRIT DMG",
)

// 3.4 p2 逆涌 (visible): 2/3 Anomaly agents -> 10%/20% ATK formula
for (const [count, expectedPct] of [[1, 0], [2, 0.1], [3, 0.2]]) {
    const niyongRes = calculateAttackBasic(CRITICAL_ASSAULT_3_4_PHASE_2_IDS.niyong, {
        effects: { field_critical_assault_v3_4_p2_niyong_atk_pct: { sourceValue: count } },
    })
    approx(
        niyongRes.inCombat.panel.atk - niyongRes.outOfCombat.panel.atk,
        niyongRes.outOfCombat.panel.atk * expectedPct,
        `逆涌 with ${count} Anomaly agents should grant ${expectedPct * 100}% ATK`,
    )
}

function fireSharpInput(fieldBuffId, teammateIds = []) {
    return {
        agentId: "sunbringer",
        wEngineId: "zzz_wiki_2330",
        wEngineModificationLevel: 1,
        coreSkillLevel: "F",
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [fieldBuffId], teammateIds, runtimeInputs: {} },
        damage: {
            selectedEventId: "fire-sharp",
            events: [{
                id: "fire-sharp", kind: "sharp", damageElement: "fire",
                skillMultiplier: 100, critMode: "nonCrit", count: 1,
            }],
            target: { defense: 952.8, levelCoefficient: 794, resistanceByElement: { fire: 20 } },
        },
    }
}

function calculateFireSharp(fieldBuffId) {
    return calculateInCombatPanel(catalog, fireSharpInput(fieldBuffId))
}

const { jianfeng } = CRITICAL_ASSAULT_3_4_PHASE_3_IDS
const twoDefense = { specialty: "defense", minimum: 2 }
const defenseMain = catalog.agentsMap.get("zhao")
assert.ok(teamRequirementMatches(twoDefense, catalog, defenseMain, ["robin"]))
assert.ok(!teamRequirementMatches(twoDefense, catalog, defenseMain, ["zhao", "unknown"]))
assert.ok(!teamRequirementMatches(twoDefense, catalog, catalog.agentsMap.get("sunbringer"), ["robin", "robin"]))
for (const [teammates, qualified] of [
    [[], false], [["lucy"], false], [["zhao"], true], [["lucy", "pan_yinhu"], true],
    [["robin", "caesar_king"], true], [[], false],
]) {
    const input = fireSharpInput(jianfeng, teammates)
    input.combatBuffs.runtimeInputs[jianfeng] = { effects: {
        field_critical_assault_v3_4_p3_jianfeng_def_pct: { coverage: qualified ? 0 : 1 },
        field_critical_assault_v3_4_p3_jianfeng_fire_res_ignore: { coverage: 0.5 },
        field_critical_assault_v3_4_p3_jianfeng_sharp_dmg: { coverage: 0.5 },
    } }
    const result = calculateInCombatPanel(catalog, { ...input, includeWhiteBox: true })
    approx(result.inCombat.panel.def, result.outOfCombat.panel.def * (qualified ? 1.15 : 1), "尖峰 防护条件与旧覆盖率")
    approx(result.damage.targetBreakdown.resIgnore, qualified ? 0.1 : 0, "尖峰 火抗无视不叠加")
    approx(result.damage.multipliers.sharpDmg, 1.075, "尖峰 锋御暴击独立覆盖率")
    for (const key of ["basis.def", "target.resistance", "bonus.sharp"]) {
        const row = result.damage.whiteBoxRows.find(item => item.key === key)
        assert.equal(JSON.stringify(row.sources).includes("尖峰"), qualified || key === "bonus.sharp", key)
    }
    const calc = createInCombatPanelCalculator(catalog, input)
    const dense = calc.compileDensePanelScoreTarget({ statIds: ["defFlat", "defPct"], setIds: [] })
    const stats = new Float64Array(2)
    const sets = new Int16Array()
    for (const score of [calc.scoreOnlyFromSummary(new Map(), new Map()), dense.scoreDense(stats, sets),
        dense.compileForSetCounts(sets).scoreScalar(stats)]) {
        approx(score.finalDamage, result.damage.finalDamage, "尖峰 各评分路径与面板一致")
    }
}
const mainDefenseInput = fireSharpInput(jianfeng)
mainDefenseInput.agentId = "zhao"
const mainDefenseResult = calculateInCombatPanel(catalog, mainDefenseInput)
approx(mainDefenseResult.inCombat.panel.def, mainDefenseResult.outOfCombat.panel.def * 1.15, "主控防护也满足条件")
approx(mainDefenseResult.damage.targetBreakdown.resIgnore, 0.1, "主控防护满足无视火抗条件")
approx(mainDefenseResult.damage.multipliers.sharpDmg, 1, "防护主控不获得锋御锐化加成")

// 3.4 Defense p1 熔锋焚胄: DEF +15%, Sharp DMG +20%, Armorer Fire RES Ignore 20%
const rongfengArmorer = calculateInCombatPanel(catalog, {
    agentId: "sunbringer",
    wEngineId: "zzz_wiki_2330",
    wEngineModificationLevel: 1,
    coreSkillLevel: "F",
    driveDiscs: [],
    combatBuffs: { activeBuffIds: [DEFENSE_3_4_PHASE_1_IDS.rongfeng], runtimeInputs: {} },
    damage: {
        selectedEventId: "rongfeng-sharp",
        events: [{
            id: "rongfeng-sharp",
            kind: "sharp",
            damageElement: "fire",
            skillMultiplier: 100,
            critMode: "nonCrit",
            count: 1,
        }],
        target: { defense: 952, levelCoefficient: 794, resistanceByElement: { fire: 20 } },
    },
})
approx(
    rongfengArmorer.inCombat.panel.def - rongfengArmorer.outOfCombat.panel.def,
    rongfengArmorer.outOfCombat.panel.def * 0.15,
    "熔锋焚胄 should grant 15% out-of-combat DEF",
)
approx(rongfengArmorer.damage.events[0].multipliers.sharpDmg, 1.2, "熔锋焚胄 should grant 20% Sharp DMG")
approx(rongfengArmorer.damage.events[0].targetBreakdown.resIgnore, 0.2, "熔锋焚胄 should grant Armorer agents 20% Fire RES ignore")
const rongfengNonArmorer = calculateAttackBasic(DEFENSE_3_4_PHASE_1_IDS.rongfeng, {}, "fire")
approx(
    rongfengNonArmorer.inCombat.panel.def - rongfengNonArmorer.outOfCombat.panel.def,
    rongfengNonArmorer.outOfCombat.panel.def * 0.15,
    "熔锋焚胄 DEF should apply to non-Armorer agents",
)
approx(rongfengNonArmorer.damage.targetBreakdown.resIgnore, 0, "熔锋焚胄 Fire RES ignore should exclude non-Armorer agents")

// 3.4 Defense p1 燎火连环: Anomaly Burn DMG +10%, triggered Anomaly Proficiency +60
const liaohuoBurn = calculateAnomaly(DEFENSE_3_4_PHASE_1_IDS.liaohuo, {
    id: "liaohuo-burn", kind: "anomaly", settlementType: "attribute", anomalyEffect: "burn", procCount: 1,
})
approx(liaohuoBurn.damage.multipliers.attributeAnomalyDamage, 1.1, "燎火连环 should grant Anomaly agents 10% Burn anomaly DMG")
approx(
    liaohuoBurn.inCombat.panel.anomalyProficiency - liaohuoBurn.outOfCombat.panel.anomalyProficiency,
    60,
    "燎火连环 should grant 60 Anomaly Proficiency",
)
const liaohuoShock = calculateAnomaly(DEFENSE_3_4_PHASE_1_IDS.liaohuo, {
    id: "liaohuo-shock", kind: "anomaly", settlementType: "attribute", anomalyEffect: "shock", procCount: 1,
})
approx(liaohuoShock.damage.multipliers.attributeAnomalyDamage, 1, "燎火连环 Burn bonus should not boost Shock anomaly DMG")
const liaohuoDisorder = calculateAnomaly(DEFENSE_3_4_PHASE_1_IDS.liaohuo, {
    id: "liaohuo-disorder", kind: "disorder", anomalyEffect: "burn", elapsedSeconds: 0,
})
approx(liaohuoDisorder.damage.multipliers.disorderDamage, 1, "燎火连环 Burn bonus should not boost Disorder DMG")

// 3.4 Defense p1 罡风破阵: Attack Wind +30% / ATK +10%, triggered Basic Attack +40% and Wind RES Ignore 20%
const gangfengAttack = calculateAttackBasic(DEFENSE_3_4_PHASE_1_IDS.gangfeng, {}, "wind")
approx(gangfengAttack.damage.targetBreakdown.resIgnore, 0.2, "罡风破阵 should ignore 20% Wind RES")
approx(gangfengAttack.damage.multipliers.directDamageBonus, 0.4, "罡风破阵 should grant 40% Basic Attack DMG")
approx(gangfengAttack.inCombat.panel.windDmg - gangfengAttack.outOfCombat.panel.windDmg, 0.3, "罡风破阵 should grant Attack agents 30% Wind DMG")
approx(
    gangfengAttack.inCombat.panel.atk - gangfengAttack.outOfCombat.panel.atk,
    gangfengAttack.outOfCombat.panel.atk * 0.1,
    "罡风破阵 should grant Attack agents 10% out-of-combat ATK",
)
const gangfengNonAttack = calculateSkill(DEFENSE_3_4_PHASE_1_IDS.gangfeng, miyabiSkillRefs.basic)
approx(gangfengNonAttack.inCombat.panel.windDmg - gangfengNonAttack.outOfCombat.panel.windDmg, 0, "罡风破阵 Wind DMG should exclude non-Attack agents")
approx(gangfengNonAttack.inCombat.panel.atk - gangfengNonAttack.outOfCombat.panel.atk, 0, "罡风破阵 ATK should exclude non-Attack agents")

const { shunfeng, yanting, lingyu } = DEFENSE_3_3_PHASE_3_IDS
const shunfengAttack = calculateAttackBasic(shunfeng, {}, "wind")
approx(shunfengAttack.inCombat.buffTotals.windDmg, 0.3, "瞬风裂界 强攻风伤")
approx(shunfengAttack.inCombat.buffTotals.critDmg, 0.4, "瞬风裂界 强攻暴伤")
approx(shunfengAttack.damage.targetBreakdown.resIgnore, 0.2, "瞬风裂界 强化特殊技后无视风抗")
const shunfengOther = calculateSkill(shunfeng, miyabiSkillRefs.basic)
approx(shunfengOther.inCombat.panel.critDmg - shunfengOther.outOfCombat.panel.critDmg, 0, "瞬风裂界 非强攻不加暴伤")
approx(shunfengOther.damage.targetBreakdown.resIgnore, 0, "瞬风裂界 不影响冰抗")
assert.equal(fieldBuff(shunfeng).effects[2].durationSeconds, 15)

const yantingArmorer = calculateFireSharp(yanting)
approx(yantingArmorer.inCombat.panel.def, yantingArmorer.outOfCombat.panel.def * 1.15, "炎霆焚星 锋御防御力")
approx(yantingArmorer.damage.multipliers.sharpDmg, 1.15, "炎霆焚星 锐化伤害")
assert.equal(fieldBuff(yanting).effects.find(effect => effect.stat === "sharpDmgBonus").requirement, undefined)
for (const [element, expected] of [["fire", 0.1], ["electric", 0.1], ["ether", 0]]) {
    const result = calculateAttackBasic(yanting, {}, element)
    approx(result.inCombat.panel.def, result.outOfCombat.panel.def, "炎霆焚星 非锋御不加防御力")
    approx(result.damage.targetBreakdown.resIgnore, expected, `炎霆焚星 ${element} 抗性无视`)
}

for (const coverage of [0, 0.5, 1]) {
    const result = calculateAttackBasic(lingyu, { effects: {
        field_defense_v5_v3_3_p3_lingyu_suibi_atk_pct: { coverage },
        field_defense_v5_v3_3_p3_lingyu_suibi_ether_res_ignore: { coverage },
    } }, "ether")
    approx(result.inCombat.buffTotals.anomalyProficiencyFlat, 30, "灵域碎壁 常驻精通")
    approx(result.inCombat.panel.atk, result.outOfCombat.panel.atk * (1 + 0.15 * coverage), "灵域碎壁 帷幕内攻击力")
    approx(result.damage.targetBreakdown.resIgnore, 0.2 * coverage, "灵域碎壁 帷幕内无视以太抗性")
}

const { jiyan, leiji, jimie } = DEFENSE_3_4_PHASE_2_IDS
const jiyanArmorer = calculateFireSharp(jiyan)
approx(jiyanArmorer.inCombat.panel.def, jiyanArmorer.outOfCombat.panel.def * 1.1, "极炎烬狱 锋御防御力")
approx(jiyanArmorer.damage.multipliers.sharpDmg, 1.2, "极炎烬狱 锋御锐化伤害")
const jiyanAttack = calculateAttackBasic(jiyan, {}, "fire")
approx(jiyanAttack.inCombat.buffTotals.fireDmg, 0.3, "极炎烬狱 全队火伤")
approx(jiyanAttack.inCombat.panel.def, jiyanAttack.outOfCombat.panel.def, "极炎烬狱 非锋御不加防御力")

const burn = { id: "burn", kind: "anomaly", settlementType: "attribute", anomalyEffect: "burn", procCount: 1 }
const disorder = { id: "disorder", kind: "disorder", anomalyEffect: "burn", elapsedSeconds: 0 }
const leijiDisorder = calculateAnomaly(leiji, disorder)
approx(leijiDisorder.inCombat.panel.atk, leijiDisorder.outOfCombat.panel.atk * 1.15, "雷殛崩序 异常攻击力")
approx(leijiDisorder.damage.multipliers.disorderDamage, 1.4, "雷殛崩序 紊乱增伤")
approx(calculateAnomaly(leiji, burn).damage.multipliers.attributeAnomalyDamage, 1, "雷殛崩序 不加成灼烧")
const leijiAttack = calculateAttackBasic(leiji)
approx(leijiAttack.inCombat.panel.atk, leijiAttack.outOfCombat.panel.atk, "雷殛崩序 非异常不加攻击力")
approx(leijiAttack.inCombat.buffTotals.anomalyProficiencyFlat, 40, "雷殛崩序 全队精通")

const jimieSheer = calculateInCombatPanel(catalog, {
    agentId: "yixuan", wEngineId: "zzz_wiki_1342",
    combatBuffs: { activeBuffIds: [jimie], runtimeInputs: {} },
    damage: {
        selectedEventId: "sheer",
        events: [{ id: "sheer", kind: "sheer", damageElement: "ether", skillMultiplier: 100, critMode: "nonCrit" }],
        target: { defense: 952.8, levelCoefficient: 794 },
    },
})
approx(jimieSheer.inCombat.panel.hp, jimieSheer.outOfCombat.panel.hp * 1.15, "寂灭生息 生命上限")
approx(jimieSheer.damage.multipliers.sheerDamage, 1.3, "寂灭生息 贯穿伤害")
approx(jimieSheer.inCombat.buffTotals.critDmg, 0.3, "寂灭生息 命破暴伤")
approx(calculateAttackBasic(jimie).inCombat.buffTotals.critDmg, 0, "寂灭生息 非命破不加暴伤")

const { dianli, yanzhan } = CRITICAL_ASSAULT_3_4_PHASE_3_IDS
approx(calculateAnomaly(dianli, burn).damage.multipliers.attributeAnomalyDamage, 1.1, "电离 属性异常增伤")
approx(calculateAnomaly(dianli, disorder).damage.multipliers.disorderDamage, 1.3, "电离 紊乱增伤")
const dianliAttack = calculateAttackBasic(dianli)
approx(dianliAttack.damage.targetBreakdown.enemyDefReduction, 0.25, "电离 全队减防")
approx(dianliAttack.damage.targetBreakdown.enemyResReduction, 0.1, "电离 全队减抗")
approx(calculateAnomaly(yanzhan, burn).damage.multipliers.attributeAnomalyDamage, 1.15, "焰绽 属性异常增伤")
approx(calculateAnomaly(yanzhan, disorder).damage.multipliers.disorderDamage, 1, "焰绽 不加成紊乱")

console.log('3.4 Critical Assault and Defense field checks passed')
