import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    buildMeta,
    calculateInCombatPanel,
    loadCalculatorContext,
} from "../backend/calculator.js"
import {
    agentAttributeText,
    combatBuffDisplayName,
    CUSTOM_BUFF_SKILL_STAT_OPTIONS,
    CUSTOM_BUFF_STAT_OPTIONS,
    DAMAGE_KIND_LABELS,
    damageElementForAgent,
    damageElementShortLabel,
    defaultWEngineIdForAgent,
    defaultRuntimeForBuff,
    ENUM_LABELS,
    nameOf,
    normalizeCustomBuffEffect,
    normalizeCustomBuffStat,
    normalizeRuntimeForBuff,
    runtimeEffectRules,
    runtimeForBuff,
    runtimeParameterRequirementMatches,
    runtimeSourceGroups,
    runtimeSourceRuleIdsForGroup,
    runtimeStackGroups,
    runtimeStackRuleIdsForGroup,
    sanitizeAddedCombatBuffs,
    skillTargetLabel,
    sortWEnginesForAgent,
    storedBuffModifierTexts,
    storedEffectRuleText,
    storedEffectRulesText,
} from "../core/shared-combat.js"
import { materializeCorePassiveScalingEffect } from "../core/corePassiveScaling.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)
const meta = buildMeta(catalog)
const exampleInput = catalog.examples.yeShunguang.input
const miyabiMeta = catalog.agents.find(agent => agent.id === "hoshimi_miyabi")
const yixuanMeta = catalog.agents.find(agent => agent.id === "yixuan")
const claretMeta = catalog.agents.find(agent => agent.id === "claret")

assert.equal(agentAttributeText(miyabiMeta), "烈霜（冰属性结算）")
assert.equal(damageElementForAgent(miyabiMeta), "ice")
assert.equal(agentAttributeText(yixuanMeta), "玄墨（以太属性结算）")
assert.equal(damageElementForAgent(yixuanMeta), "ether")
const lumifluxMeta = { attribute: "lumiflux", damageElement: "lumiflux" }
assert.equal(agentAttributeText(lumifluxMeta), "流明")
assert.equal(damageElementForAgent(lumifluxMeta), "lumiflux")
assert.equal(damageElementShortLabel("lumiflux"), "流明")

const claretCorePassiveAtF = materializeCorePassiveScalingEffect(
    claretMeta.combatBuffs.corePassive,
    claretMeta,
    "F",
)
const claretCorePassiveText = storedEffectRulesText(
    claretCorePassiveAtF,
    defaultRuntimeForBuff(claretCorePassiveAtF),
    meta,
)
assert.match(claretCorePassiveText, /暴击率 \+30%/u, "Claret Core Passive should display the current ordinary CRIT Rate")
assert.match(claretCorePassiveText, /局外暴击伤害.*35%.*局外面板/u, "Claret Core Passive should display the reusable out-of-combat conversion")
assert.doesNotMatch(claretCorePassiveText, /锐暴暴击率/u, "Claret Buff display must not expose a separate sharp CRIT Rate")
assert.equal(
    runtimeSourceGroups(claretCorePassiveAtF).length,
    0,
    "Out-of-combat panel derived rules should not expose a manual source input",
)
assert.equal(
    Object.hasOwn(defaultRuntimeForBuff(claretCorePassiveAtF).effects["claret-initial-crit-dmg-to-crit-rate"], "sourceValue"),
    false,
    "Out-of-combat panel derived rules should read the completed panel directly",
)

const defaultWEngines = [
    { id: "catalog-first", rarity: "B" },
    { id: "agent-a-rank", rarity: "A", relatedAgentId: "agent-a" },
    { id: "agent-s-rank-first", rarity: "S", relatedAgentId: "agent-a" },
    { id: "agent-s-rank-second", rarity: "S", relatedAgentId: "agent-a" },
]
assert.equal(
    defaultWEngineIdForAgent(defaultWEngines, "agent-a", ""),
    "agent-s-rank-first",
    "Related W-Engine defaults should prefer S rank and keep catalog order within the same rarity",
)
assert.equal(
    defaultWEngineIdForAgent(defaultWEngines, "agent-a", "agent-a-rank"),
    "agent-a-rank",
    "A saved valid W-Engine should not be replaced by the related default",
)
assert.equal(
    defaultWEngineIdForAgent(defaultWEngines, "agent-a", "missing-w-engine"),
    "agent-s-rank-first",
    "An invalid saved W-Engine should fall back to the related default",
)
assert.equal(
    defaultWEngineIdForAgent(defaultWEngines, "agent-without-related", ""),
    "catalog-first",
    "Agents without a related W-Engine should keep the catalog fallback",
)

const specialtySortEngines = [
    { id: "attack-first", specialty: "attack" },
    { id: "stun-first", specialty: "stun" },
    { id: "attack-second", specialty: "attack" },
    { id: "rupture-first", specialty: "rupture" },
    { id: "stun-second", specialty: "stun" },
]
assert.deepEqual(
    sortWEnginesForAgent(specialtySortEngines, { specialty: "stun" }).map(item => item.id),
    ["stun-first", "stun-second", "attack-first", "attack-second", "rupture-first"],
    "W-Engines matching the agent specialty should be moved before non-matching engines",
)
assert.deepEqual(
    sortWEnginesForAgent(specialtySortEngines, { specialty: "anomaly" }).map(item => item.id),
    specialtySortEngines.map(item => item.id),
    "When no W-Engines match the agent specialty, catalog order should be preserved",
)
assert.deepEqual(
    sortWEnginesForAgent(specialtySortEngines, null).map(item => item.id),
    specialtySortEngines.map(item => item.id),
    "Missing agent data should keep catalog order",
)
assert.deepEqual(
    sortWEnginesForAgent([], { specialty: "stun" }),
    [],
    "Empty W-Engine lists should stay empty",
)

function approx(actual, expected, message) {
    assert.ok(
        Math.abs(actual - expected) < 1e-6,
        `${message}: expected ${expected}, got ${actual}`,
    )
}

const customStatBuff = {
    id: "custom-test",
    sourceCategory: "custom",
    sourceKind: "custom",
    name: "自定义 Buff1",
    stats: [
        {
            id: "stat-1",
            stat: "dmgBonus",
            value: 40,
            mode: "flat",
        },
    ],
    effects: [],
}

assert.equal(
    storedEffectRulesText(customStatBuff, defaultRuntimeForBuff(customStatBuff)),
    "通用伤害加成% +40%",
    "Custom Buff stats should display even when effects is an empty array",
)
assert.deepEqual(
    storedBuffModifierTexts(customStatBuff),
    [],
    "Buffs without modifiers should not report modifier text",
)

const customSharpEffect = normalizeCustomBuffEffect({
    type: "fixed",
    stat: "critRate",
    value: 15,
    target: {
        kind: "sharp",
        damageKinds: ["sharp"],
        sharpComponents: ["maim"],
        sharpScenario: { crimsonInscription: true },
        sharpScenarioAnyOf: [{ skillTypes: ["chain"] }],
    },
})
assert.deepEqual(customSharpEffect?.target, {
    kind: "default",
}, "Legacy custom sharp-target effects should normalize to the default target")
assert.equal(customSharpEffect?.stat, "critRate", "Legacy sharp CRIT Rate fields should normalize to ordinary CRIT Rate")
assert.equal(
    normalizeCustomBuffStat({ stat: "sharpCritRate", value: 15 }, meta)?.stat,
    "critRate",
    "Legacy custom stat payloads should normalize to ordinary CRIT Rate",
)

const modifierOnlyBuff = {
    id: "modifier-only-test",
    effects: [],
    buffModifiers: [
        {
            id: "modifier-only-test.modifier",
            operation: "multiplyResolvedValue",
            factor: 1.3,
            targetBuffIds: ["target-buff"],
            targetEffectIds: ["target-effect"],
            label: {
                zhCN: "[额外能力]中属性异常伤害和[紊乱]伤害增益效果提升至原本的130%。",
            },
        },
    ],
}

assert.equal(
    storedEffectRulesText(modifierOnlyBuff, defaultRuntimeForBuff(modifierOnlyBuff)),
    "",
    "Modifier-only Buffs should not mix modifier text into ordinary rule summaries",
)
assert.deepEqual(
    storedBuffModifierTexts(modifierOnlyBuff),
    ["[额外能力]中属性异常伤害和[紊乱]伤害增益效果提升至原本的130%。"],
    "Modifier-only Buffs should expose modifier text separately",
)

const fieldRuntimeBuff = {
    id: "field-runtime",
    sourceType: "field",
    name: { zhCN: "危局场地效果" },
    effects: [
        {
            id: "field-dmg",
            type: "fixed",
            stat: "dmgBonus",
            value: 30,
            mode: "flat",
            coverage: { default: 0.6, min: 0, max: 1, step: 0.1 },
        },
    ],
}
assert.equal(defaultRuntimeForBuff(fieldRuntimeBuff).effects["field-dmg"].coverage, 0.6, "Field Buff rule runtime should use coverage default")
assert.equal(
    storedEffectRulesText(fieldRuntimeBuff, defaultRuntimeForBuff(fieldRuntimeBuff)),
    "通用伤害加成% +18%（覆盖率 0.6）",
    "Field Buff runtime text should include effective coverage",
)
const disabledFieldRuntime = normalizeRuntimeForBuff(fieldRuntimeBuff, {
    effects: {
        "field-dmg": { enabled: false, coverage: 0.35 },
    },
})
assert.equal(disabledFieldRuntime.effects["field-dmg"].enabled, false, "Field Buff rules should preserve explicit disabled state")
assert.equal(disabledFieldRuntime.effects["field-dmg"].coverage, 0.35, "Disabled Field Buff rules should retain coverage")
const bossRuntimeBuff = {
    ...fieldRuntimeBuff,
    id: "boss-runtime",
    sourceType: "boss",
}
const disabledBossRuntime = normalizeRuntimeForBuff(bossRuntimeBuff, {
    effects: {
        "field-dmg": { enabled: false, coverage: 0.45 },
    },
})
assert.equal(disabledBossRuntime.effects["field-dmg"].enabled, false, "Boss Buff rules should preserve explicit disabled state")
assert.equal(disabledBossRuntime.effects["field-dmg"].coverage, 0.45, "Disabled Boss Buff rules should retain coverage")

const independentCoverageBuff = {
    id: "independent-coverage",
    effects: [
        { id: "covered-dmg", type: "fixed", stat: "dmgBonus", value: 20, mode: "flat", coverage: { default: 0.5, min: 0, max: 1, step: 0.1 } },
        { id: "fixed-crit", type: "fixed", stat: "critRate", value: 10, mode: "flat" },
    ],
}

assert.equal(
    storedEffectRuleText({
        id: "initial-defense-threshold",
        type: "fixed",
        stat: "critRate",
        value: 8,
        mode: "flat",
        requirement: { outOfCombatStat: { stat: "def", min: 1000 } },
    }, {}, {}),
    "暴击率% +8%（初始防御力 >= 1000）",
    "Effect rule text should expose out-of-combat stat thresholds",
)
const independentRuntime = normalizeRuntimeForBuff(independentCoverageBuff, {
    coverage: 0.2,
    effects: {
        "covered-dmg": { coverage: 0.25 },
        "fixed-crit": { coverage: 0 },
    },
})
assert.equal(independentRuntime.coverage, undefined, "Normalized runtime should remove legacy parent coverage")
assert.equal(independentRuntime.effects["covered-dmg"].coverage, 0.25, "Authorized rules should retain independent runtime coverage")
assert.equal(independentRuntime.effects["fixed-crit"].coverage, undefined, "Unauthorized rules should discard injected runtime coverage")
assert.equal(
    storedEffectRulesText(independentCoverageBuff, independentRuntime),
    "通用伤害加成% +5%（覆盖率 0.25），暴击率% +10%",
    "One rule coverage should not scale sibling rules",
)

const legacyCoverageBuff = {
    id: "legacy-parent-coverage",
    coverage: { default: 0.6, min: 0, max: 1, step: 0.1 },
    effects: [
        { id: "legacy-a", type: "fixed", stat: "dmgBonus", value: 10, mode: "flat" },
        { id: "legacy-b", type: "fixed", stat: "critRate", value: 10, mode: "flat" },
    ],
}
const migratedLegacyRuntime = normalizeRuntimeForBuff(legacyCoverageBuff, { coverage: 0.4 })
assert.equal(migratedLegacyRuntime.effects["legacy-a"].coverage, 0.4)
assert.equal(migratedLegacyRuntime.effects["legacy-b"].coverage, 0.4, "Legacy parent runtime should migrate to every child rule")
assert.equal(
    skillTargetLabel({
        categoryId: "chain",
        moveIdPrefixes: ["ultimate_"],
    }, meta),
    "终结技",
    "Generic skill targets should display player-facing skill names without raw id paths",
)
assert.equal(
    skillTargetLabel({ kind: "skillTag", skillTag: "fireSuppression" }, meta),
    "火力镇压",
    "Skill-tag targets should display their localized player-facing label",
)
assert.equal(
    skillTargetLabel({ kind: "skillTag", skillTag: "" }, meta),
    "未选择招式标签",
    "Empty skill-tag targets should not fall back to all agents",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "dmgBonus",
        value: 70,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [{ kind: "skillTag", skillTag: "fireSuppression" }],
        },
    }, {}, {}, meta),
    "技能目标伤害加成% +70%（技能：火力镇压）",
    "Soldier 11 Heat Wave should display its Fire Suppression skill-tag target",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "dmgBonus",
        value: 40,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [
                {
                    categoryId: "chain",
                    moveIdPrefixes: ["chain_"],
                },
                {
                    categoryId: "chain",
                    moveIdPrefixes: ["ultimate_"],
                },
            ],
        },
    }, {}, {}, meta),
    "技能目标伤害加成% +40%（技能：连携技；终结技）",
    "Generic chain and ultimate targets should display as compact skill names in player-facing order",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "anomalyDamageBonus",
        value: 18,
        mode: "flat",
        target: { kind: "anomaly", settlementType: "attribute" },
    }, {}, {}, meta),
    "指定异常增伤% +18%（属性异常）",
    "Scoped Attribute Anomaly targets should use the precise anomaly label",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "anomalyDamageBonus",
        value: 10,
        mode: "flat",
        target: {
            kind: "anomaly",
            settlementType: "attribute",
            anomalyEffects: ["wind_corrosion"],
        },
    }, {}, {}, meta),
    "指定异常增伤% +10%（属性异常：风化）",
    "Wind Corrosion targets should use the localized Wind Corrosion label",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "anomalyDamageBonus",
        value: 10,
        mode: "flat",
        target: { kind: "anomaly", settlementType: "turbulence" },
    }, {}, {}, meta),
    "指定异常增伤% +10%（乱流）",
    "Turbulence targets should display their dedicated settlement label",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "turbulenceDamageBonus",
        value: 10,
        mode: "flat",
        target: { kind: "anomaly", settlementType: "turbulence" },
    }, {}, {}, meta),
    "乱流增伤% +10%（乱流）",
    "Dedicated turbulence damage modifiers should use the localized stat label",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "turbulenceBaseMultiplierBonus",
        value: 150,
        mode: "flat",
        target: { kind: "anomaly", settlementType: "turbulence" },
    }, {}, {}, meta),
    "乱流倍率修正% +150%（乱流）",
    "Dedicated turbulence multiplier modifiers should use the localized stat label",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "enemyDefIgnore",
        value: 16,
        mode: "flat",
        target: { kind: "anomaly", settlementType: "release" },
    }, {}, {}, meta),
    "无视防御率% +16%（异放）",
    "Settlement-wide Release targets should display only their settlement type",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "releaseProficiencyYieldBonus",
        value: 30,
        mode: "flat",
        target: { kind: "anomaly", settlementType: "release" },
    }, {}, {}, meta),
    "异放精通收益提升 +30%（异放）",
    "Release Proficiency yield should display as a Release-only percentage modifier",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "anomalyDamageBonus",
        value: 12,
        mode: "flat",
        target: { kind: "anomaly", settlementType: "luminescence" },
    }, {}, {}, meta),
    "指定异常增伤% +12%（耀变）",
    "Settlement-wide Luminescence targets should use the precise anomaly label",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "anomalyDamageBonus",
        value: 12,
        mode: "flat",
        target: { kind: "default" },
    }, {}, {}, meta),
    "属性异常增伤% +12%",
    "Default anomaly damage bonus should keep the broad stat label without a settlement suffix",
)
assert.equal(
    nameOf({ bossName: { zhCN: "测试 BOSS" } }),
    "测试 BOSS",
    "Boss Buff cards should display bossName when no name is present",
)

const qianxiaBuffs = meta.teammateCombatBuffGroups
    .find(group => group.id === "qianxia")
    ?.buffs ?? []
assert.deepEqual(
    qianxiaBuffs.map(buff => combatBuffDisplayName(buff)),
    ["千夏 | 核心被动", "千夏 | 额外能力", "千夏 | 强化特殊技", "千夏 | 影画一", "千夏 | 影画二", "千夏 | 影画四"],
    "Qianxia Buffs should reach player-facing metadata in the administrator-authored order",
)

const liuyinBuffs = meta.teammateCombatBuffGroups
    .find(group => group.id === "liuyin")
    ?.buffs ?? []
assert.deepEqual(
    liuyinBuffs.map(buff => buff.id),
    [
        "buff_6646686e01",
        "buff_81803b7f10",
        "liuyin.cinema_1.good_review_res_ignore",
        "liuyin.cinema_2.complaint_damage_bonus",
    ],
    "Liuyin Buffs should preserve the administrator-authored order",
)
const liuyinCinemaTwo = liuyinBuffs.find(buff => buff.id === "liuyin.cinema_2.complaint_damage_bonus")
assert.deepEqual(
    liuyinCinemaTwo?.effects.map(effect => ({ stat: effect.stat, value: effect.value })),
    [
        { stat: "dmgBonus", value: 15 },
        { stat: "stunDmgMultiplierBonus", value: 20 },
    ],
    "Liuyin Cinema 2 should keep its team damage bonus and added stun multiplier bonus",
)

const nangongyuBuffs = meta.teammateCombatBuffGroups
    .find(group => group.id === "nangongyu")
    ?.buffs ?? []
assert.deepEqual(
    nangongyuBuffs.map(buff => combatBuffDisplayName(buff)),
    ["南宫羽 | 核心被动", "南宫羽 | 以太帷幕.妄想重奏", "南宫羽 | 额外能力", "南宫羽 | 影画一", "南宫羽 | 影画二"],
    "Nangongyu Buffs should place Additional Ability before Cinema 1 without changing the surrounding authored order",
)

const youyeBuffs = meta.teammateCombatBuffGroups
    .find(group => group.id === "youye")
    ?.buffs ?? []
const youyeCoreBuff = youyeBuffs.find(buff => buff.id === "buff_883a921c63")
const youyeAdditionalBuff = youyeBuffs.find(buff => buff.id === "youye.additional_ability.anomaly_damage_bonus")
assert.equal(
    combatBuffDisplayName(youyeCoreBuff),
    "浮波柚叶 | 核心被动",
    "Teammate Buff cards should display owner and source text instead of generated backend ids",
)
assert.equal(
    combatBuffDisplayName(youyeAdditionalBuff),
    "浮波柚叶 | 额外能力",
    "Named backend ids should not leak into teammate Buff titles when source text exists",
)

const groupedFormulaRuntimeBuff = {
    id: "grouped-formula-runtime",
    effects: [
        {
            id: "formula-anomaly",
            type: "formula",
            stat: "anomalyDamageBonus",
            mode: "flat",
            source: {
                label: { zhCN: "柚叶异常掌控" },
                defaultValue: 200,
                min: 100,
                max: 200,
            },
            formula: { expression: "x", valueUnit: "storedPercent" },
        },
        {
            id: "formula-disorder",
            type: "formula",
            stat: "disorderDamageBonus",
            mode: "flat",
            source: {
                label: { zhCN: "柚叶异常掌控" },
                defaultValue: 200,
                min: 100,
                max: 200,
            },
            formula: { expression: "x * 2", valueUnit: "storedPercent" },
        },
        {
            id: "stacked-dmg",
            type: "stacked",
            stat: "dmgBonus",
            mode: "flat",
            valuePerStack: 10,
            maxStacks: 3,
            defaultStacks: 2,
        },
    ],
}
const groupedFormulaRuntime = runtimeForBuff({
    runtime: {
        effects: {
            "formula-anomaly": { sourceValue: 171 },
            "formula-disorder": { sourceValue: 199 },
            "stacked-dmg": { stacks: 1 },
        },
    },
}, groupedFormulaRuntimeBuff)
const groupedFormulaSources = runtimeSourceGroups(groupedFormulaRuntimeBuff)
assert.equal(
    defaultRuntimeForBuff(groupedFormulaRuntimeBuff).effects["formula-anomaly"].enabled,
    true,
    "Default runtime should mark formula effects enabled",
)
assert.equal(
    defaultRuntimeForBuff(groupedFormulaRuntimeBuff).effects["stacked-dmg"].enabled,
    true,
    "Default runtime should mark stacked effects enabled",
)
assert.equal(
    groupedFormulaRuntime.effects["stacked-dmg"].enabled,
    true,
    "Legacy runtime without enabled flag should normalize to enabled",
)
assert.deepEqual(
    groupedFormulaSources.map(group => group.ruleIds),
    [["formula-anomaly", "formula-disorder"]],
    "Formula rules with matching source name/default/min/max should share one runtime source group",
)
assert.deepEqual(
    runtimeSourceRuleIdsForGroup(groupedFormulaRuntimeBuff, groupedFormulaSources[0].key),
    ["formula-anomaly", "formula-disorder"],
    "Runtime source helper should return every rule in the same source group",
)
assert.equal(groupedFormulaRuntime.effects["formula-anomaly"].sourceValue, 171)
assert.equal(
    groupedFormulaRuntime.effects["formula-disorder"].sourceValue,
    171,
    "Grouped formula rules should normalize to the first rule's source value",
)
assert.equal(
    groupedFormulaRuntime.effects["stacked-dmg"].stacks,
    1,
    "Stacked runtime values should not be affected by source grouping",
)
assert.equal(
    runtimeForBuff({
        runtime: {
            effects: {
                "formula-anomaly": { sourceValue: 171, enabled: false },
                "formula-disorder": { sourceValue: 199, enabled: false },
            },
        },
    }, groupedFormulaRuntimeBuff).effects["formula-anomaly"].enabled,
    true,
    "Legacy disabled runtime flags should normalize back to enabled",
)
const integerSourceBuff = {
    id: "integer-source",
    effects: [{
        id: "special-level",
        type: "formula",
        stat: "dmgBonus",
        source: {
            label: { zhCN: "特殊技等级" },
            defaultValue: 12,
            min: 1,
            max: 16,
            step: 1,
            integer: true,
        },
        formula: { expression: "x * 1.5", valueUnit: "storedPercent" },
    }],
}
const parameterizedBuff = {
    id: "parameterized-buff",
    runtimeParameters: [{ id: "anomalyAgentCount", kind: "enum", values: [1, 2, 3], defaultValue: 3 }],
    effects: [
        { id: "count-one", type: "fixed", stat: "atkFlat", value: 240, requirement: { runtimeParameter: { id: "anomalyAgentCount", oneOf: [1] } } },
        { id: "count-three", type: "fixed", stat: "atkFlat", value: 1600, requirement: { runtimeParameter: { id: "anomalyAgentCount", oneOf: [3] } } },
    ],
}
assert.equal(defaultRuntimeForBuff(parameterizedBuff).parameters.anomalyAgentCount, 3,
    "Per-Buff runtime parameters should expose their default value")
const countOneRuntime = normalizeRuntimeForBuff(parameterizedBuff, { parameters: { anomalyAgentCount: 1 } })
assert.equal(countOneRuntime.parameters.anomalyAgentCount, 1)
assert.equal(runtimeParameterRequirementMatches(parameterizedBuff.effects[0], countOneRuntime), true)
assert.deepEqual(runtimeEffectRules(parameterizedBuff, countOneRuntime).map(rule => rule.id), ["count-one"],
    "Runtime effect display should include only the matching conditional branch")
assert.equal(normalizeRuntimeForBuff(parameterizedBuff, {
    parameters: { anomalyAgentCount: 99 },
}).parameters.anomalyAgentCount, 3, "Invalid runtime parameter values should fall back to the Buff default")
assert.equal(
    normalizeRuntimeForBuff(integerSourceBuff, {
        effects: { "special-level": { sourceValue: 15.6 } },
    }).effects["special-level"].sourceValue,
    16,
    "Integer formula inputs should be rounded before persistence",
)
assert.equal(
    normalizeRuntimeForBuff(integerSourceBuff, {
        effects: { "special-level": { sourceValue: 99 } },
    }).effects["special-level"].sourceValue,
    16,
    "Formula inputs should be clamped to their configured bounds",
)
const groupedFormulaSummary = storedEffectRulesText(groupedFormulaRuntimeBuff, groupedFormulaRuntime)
assert.equal(
    groupedFormulaSummary,
    "属性异常增伤% +171%，紊乱增伤% +342%，通用伤害加成% +10%（1/3 层）",
    "Formula summaries should show final values without source or expression internals",
)
assert.equal(
    groupedFormulaSummary.includes("公式") || groupedFormulaSummary.includes("x="),
    false,
    "Formula summaries should not expose formula internals",
)

const sharedStackRuntimeBuff = {
    id: "shared-stack-runtime",
    effects: [
        {
            id: "shared-stack-ether-dmg",
            type: "stacked",
            stat: "etherDmg",
            mode: "flat",
            valuePerStack: 8,
            maxStacks: 2,
            defaultStacks: 2,
            stackGroup: "qingming_companion",
            stackLabel: { zhCN: "青溟同行层数" },
        },
        {
            id: "shared-stack-ether-sheer",
            type: "stacked",
            stat: "etherSheerDmg",
            mode: "flat",
            valuePerStack: 10,
            maxStacks: 2,
            defaultStacks: 2,
            stackGroup: "qingming_companion",
            stackLabel: { zhCN: "青溟同行层数" },
        },
    ],
}
const sharedStackGroups = runtimeStackGroups(sharedStackRuntimeBuff)
assert.deepEqual(
    sharedStackGroups.map(group => [group.label, group.ruleIds]),
    [["青溟同行层数", ["shared-stack-ether-dmg", "shared-stack-ether-sheer"]]],
    "Stacked rules with the same stackGroup should share one runtime stack group",
)
assert.deepEqual(
    runtimeStackRuleIdsForGroup(sharedStackRuntimeBuff, sharedStackGroups[0].key),
    ["shared-stack-ether-dmg", "shared-stack-ether-sheer"],
    "Runtime stack helper should return every rule in the same stack group",
)
const sharedStackRuntime = runtimeForBuff({
    runtime: {
        effects: {
            "shared-stack-ether-sheer": { stacks: 1 },
        },
    },
}, sharedStackRuntimeBuff)
assert.equal(sharedStackRuntime.effects["shared-stack-ether-dmg"].stacks, 1)
assert.equal(
    sharedStackRuntime.effects["shared-stack-ether-sheer"].stacks,
    1,
    "Grouped stacked rules should normalize to one selected stack value even when only one rule carried legacy runtime",
)
assert.equal(
    storedEffectRulesText(sharedStackRuntimeBuff, sharedStackRuntime),
    "以太伤害加成% +8%（1/2 层），以太贯穿增伤% +10%（1/2 层）",
    "Grouped stacked rules should still summarize each stat effect separately with the shared stack count",
)

const thresholdStackBuff = {
    id: "threshold-stack",
    effects: [{
        id: "threshold-ice-ignore",
        type: "stacked",
        stat: "iceResIgnore",
        mode: "flat",
        valuePerStack: 0,
        value: 23,
        maxStacks: 2,
        defaultStacks: 2,
        activationStacks: 2,
    }],
}
assert.equal(
    storedEffectRulesText(thresholdStackBuff, runtimeForBuff({ runtime: { effects: { "threshold-ice-ignore": { stacks: 1 } } } }, thresholdStackBuff)),
    "冰抗性无视% +0%（1/2 层）",
    "Threshold stacked summaries should stay inactive below the required stacks",
)
assert.equal(
    storedEffectRulesText(thresholdStackBuff, defaultRuntimeForBuff(thresholdStackBuff)),
    "冰抗性无视% +23%（2/2 层）",
    "Threshold stacked summaries should show the fixed activation value at the required stacks",
)

const splitRuntimeBuff = {
    id: "split-runtime",
    effects: [
        {
            id: "formula-default-a",
            type: "formula",
            stat: "dmgBonus",
            source: { label: { zhCN: "同源" }, defaultValue: 200, min: 100, max: 200 },
            formula: { expression: "x", valueUnit: "storedPercent" },
        },
        {
            id: "formula-default-b",
            type: "formula",
            stat: "critDmg",
            source: { label: { zhCN: "同源" }, defaultValue: 199, min: 100, max: 200 },
            formula: { expression: "x", valueUnit: "storedPercent" },
        },
        {
            id: "formula-min-b",
            type: "formula",
            stat: "critRate",
            source: { label: { zhCN: "同源" }, defaultValue: 200, min: 0, max: 200 },
            formula: { expression: "x", valueUnit: "storedPercent" },
        },
        {
            id: "derived-no-bounds",
            type: "derived",
            stat: "atkFlat",
            sourceLabel: { zhCN: "同源" },
            defaultSourceValue: 200,
            ratio: 10,
        },
    ],
}
const splitRuntime = runtimeForBuff({
    runtime: {
        effects: {
            "formula-default-a": { sourceValue: 111 },
            "formula-default-b": { sourceValue: 222 },
            "formula-min-b": { sourceValue: 333 },
            "derived-no-bounds": { sourceValue: 444 },
        },
    },
}, splitRuntimeBuff)
assert.equal(runtimeSourceGroups(splitRuntimeBuff).length, 4, "Different source defaults or bounds should not merge")
assert.equal(splitRuntime.effects["formula-default-a"].sourceValue, 111)
assert.equal(splitRuntime.effects["formula-default-b"].sourceValue, 222)
assert.equal(splitRuntime.effects["formula-min-b"].sourceValue, 333)
assert.equal(splitRuntime.effects["derived-no-bounds"].sourceValue, 444)

const crossTypeRuntimeBuff = {
    id: "cross-type-runtime",
    effects: [
        {
            id: "derived-source",
            type: "derived",
            stat: "atkFlat",
            sourceLabel: { zhCN: "共享来源" },
            defaultSourceValue: 50,
            ratio: 20,
        },
        {
            id: "formula-source",
            type: "formula",
            stat: "dmgBonus",
            source: {
                label: { zhCN: "共享来源" },
                defaultValue: 50,
            },
            formula: { expression: "x", valueUnit: "storedPercent" },
        },
    ],
}
const crossTypeRuntime = runtimeForBuff({
    runtime: {
        effects: {
            "derived-source": { sourceValue: 60 },
            "formula-source": { sourceValue: 70 },
        },
    },
}, crossTypeRuntimeBuff)
assert.deepEqual(
    runtimeSourceGroups(crossTypeRuntimeBuff).map(group => group.ruleIds),
    [["derived-source", "formula-source"]],
    "Derived and formula rules can share a source group when name/default/bounds match",
)
assert.equal(crossTypeRuntime.effects["formula-source"].sourceValue, 60)

assert.deepEqual(
    sanitizeAddedCombatBuffs([
        {
            id: "wEngine:zzz_wiki_486.team",
            sourceCategory: "wEngine",
            sourceKind: "wEngineTeam",
            wEngineModificationLevel: 5,
        },
        {
            id: "wEngine:zzz_wiki_1753.team",
            sourceCategory: "wEngine",
            sourceKind: "wEngineTeam",
            wEngineModificationLevel: 99,
        },
        {
            id: "wEngine:zzz_wiki_1826.team",
            sourceCategory: "wEngine",
            sourceKind: "wEngineTeam",
        },
    ], meta).map(item => [item.id, item.wEngineModificationLevel]),
    [
        ["wEngine:zzz_wiki_486.team", 5],
        ["wEngine:zzz_wiki_1753.team", 5],
        ["wEngine:zzz_wiki_1826.team", 1],
    ],
    "Added W-Engine team Buffs should preserve and clamp their own modification level",
)

assert.equal(
    storedEffectRuleText({
        type: "damageModifier",
        kind: "anomalyDamageBonus",
        value: 0.2,
        appliesTo: {
            damageKinds: ["anomaly"],
            anomalyEffects: ["assault"],
        },
    }, {}, {}, catalog.meta),
    "属性异常增伤 +20%（异常 / 强击）",
    "Damage modifier text should display decimal stored values as percentages",
)
assert.equal(
    skillTargetLabel({
        agentSkillId: "hoshimi_miyabi",
        categoryId: "basic",
        moveId: "frost_moon",
    }, meta),
    "星见雅/强化普攻：霜月",
    "Skill target labels should use the agent and move names without the skill table/category noise",
)
assert.equal(
    storedEffectRuleText({
        type: "fixed",
        stat: "enemyDefReduction",
        value: 30,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [
                {
                    agentSkillId: "hoshimi_miyabi",
                    categoryId: "basic",
                    moveId: "frost_moon",
                },
            ],
        },
    }, {}, {}, meta),
    "敌方减防率% +30%（技能：星见雅/强化普攻：霜月）",
    "Skill-targeted rule text should show compact skill labels",
)
const anomalyDamageBonusOption = CUSTOM_BUFF_STAT_OPTIONS.find(option => option[1] === "属性异常增伤%")
assert.ok(anomalyDamageBonusOption, "Custom Buff stat options should include anomaly damage bonus")
assert.equal(anomalyDamageBonusOption[0], "anomalyDamageBonus", "Anomaly damage bonus should be a fixed event stat")
assert.equal(anomalyDamageBonusOption[2], "eventModifier", "Anomaly damage bonus option should use the default event modifier bucket")
const lacerationDmgOption = CUSTOM_BUFF_STAT_OPTIONS.find(option => option[0] === "lacerationDmg")
assert.ok(lacerationDmgOption, "Custom Buff stat options should include laceration damage")
assert.equal(lacerationDmgOption[2], "flat", "Laceration damage should use the panel stat bucket like CRIT DMG")
const enemyDamageTakenOption = CUSTOM_BUFF_STAT_OPTIONS.find(option => option[0] === "enemyDamageTakenBonus")
assert.equal(
    enemyDamageTakenOption,
    undefined,
    "The retired enemy damage taken zone must not be available in the custom Buff picker",
)
const disorderDamageBonusOption = CUSTOM_BUFF_STAT_OPTIONS.find(option => option[1] === "紊乱增伤%")
assert.ok(disorderDamageBonusOption, "Custom Buff stat options should include disorder damage bonus")
assert.equal(disorderDamageBonusOption[0], "disorderDamageBonus", "Disorder damage bonus should be a fixed event stat")
assert.equal(disorderDamageBonusOption[2], "eventModifier", "Disorder damage bonus option should use the default event modifier bucket")
assert.equal(
    [...CUSTOM_BUFF_STAT_OPTIONS, ...CUSTOM_BUFF_SKILL_STAT_OPTIONS]
        .some(option => option[0] === "alienationCoefficientBonus"),
    false,
    "Alienation must remain unavailable in the player custom-Buff menu",
)
const disorderBaseMultiplierBonusOption = CUSTOM_BUFF_STAT_OPTIONS.find(option => option[1] === "紊乱倍率加算%")
assert.ok(disorderBaseMultiplierBonusOption, "Custom Buff stat options should include disorder multiplier bonus")
assert.equal(disorderBaseMultiplierBonusOption[0], "disorderBaseMultiplierBonus", "Disorder multiplier bonus should be a fixed event stat")
assert.equal(disorderBaseMultiplierBonusOption[2], "eventModifier", "Disorder multiplier bonus option should use the default event modifier bucket")
for (const removedStat of ["physicalDisorderMultiplierBonusPerRemainingSecond", "physicalDisorderMultiplierBonusCap"]) {
    assert.equal(
        CUSTOM_BUFF_STAT_OPTIONS.some(option => option[0] === removedStat),
        false,
        `Custom Buff stat options should not expose obsolete physical-only Disorder stat ${removedStat}`,
    )
}
assert.equal(DAMAGE_KIND_LABELS.sheer, "贯穿", "Damage kind labels should include sheer")
assert.equal(ENUM_LABELS.attribute.xuanmo, "玄墨", "Attribute labels should include Yixuan's Xuanmo display attribute")
const sheerForceFlatOption = CUSTOM_BUFF_STAT_OPTIONS.find(option => option[0] === "sheerForceFlat")
assert.ok(sheerForceFlatOption, "Custom Buff stat options should include flat sheer force")
assert.equal(sheerForceFlatOption[2], "flat", "Flat sheer force should be a panel stat option")
const sheerDamageBonusOption = CUSTOM_BUFF_STAT_OPTIONS.find(option => option[1] === "贯穿增伤%")
assert.ok(sheerDamageBonusOption, "Custom Buff stat options should include sheer damage bonus")
assert.equal(sheerDamageBonusOption[0], "sheerDmgBonus", "Sheer damage bonus should be a fixed event stat")
assert.equal(sheerDamageBonusOption[2], "eventModifier", "Sheer damage bonus option should use the default event modifier bucket")
const defenseIgnoreOption = CUSTOM_BUFF_STAT_OPTIONS.find(option => option[1] === "无视防御率%")
assert.ok(defenseIgnoreOption, "Custom Buff stat options should include defense ignore alias")
assert.equal(defenseIgnoreOption[0], "enemyDefIgnore", "Defense ignore should be exposed as a defense reduction alias")
assert.deepEqual(
    CUSTOM_BUFF_STAT_OPTIONS.find(option => option[0] === "allResIgnore"),
    ["allResIgnore", "全属性抗性无视%", "flat", null],
    "Default Custom Buff stat options should expose all-attribute resistance ignore",
)
assert.deepEqual(
    CUSTOM_BUFF_STAT_OPTIONS.find(option => option[0] === "currentResIgnore"),
    ["currentResIgnore", "当前属性抗性无视%", "flat", null],
    "Default Custom Buff stat options should expose the current-attribute resistance-ignore alias",
)
const customBuffElements = ["physical", "fire", "ice", "electric", "ether", "wind"]
const customBuffElementNames = ["Physical", "Fire", "Ice", "Electric", "Ether", "Wind"]
const hiddenElementScopedCustomStats = [
    ...customBuffElements.flatMap(element => [
        `${element}SheerDmg`,
        `${element}CritDmg`,
        `${element}DefIgnore`,
        `${element}ResIgnore`,
    ]),
    ...customBuffElementNames.map(element => `enemy${element}ResReduction`),
]
for (const optionList of [CUSTOM_BUFF_STAT_OPTIONS, CUSTOM_BUFF_SKILL_STAT_OPTIONS]) {
    for (const stat of hiddenElementScopedCustomStats) {
        assert.equal(
            optionList.some(option => option[0] === stat),
            false,
            `User Custom Buff options should not expose element-scoped stat ${stat}`,
        )
    }
    for (const element of customBuffElements) {
        assert.ok(
            optionList.some(option => option[0] === `${element}Dmg`),
            `User Custom Buff options should retain ${element} damage bonus`,
        )
    }
    for (const stat of ["sheerDmgBonus", "enemyDefIgnore", "enemyResReduction", "allResIgnore", "currentResIgnore"]) {
        assert.ok(
            optionList.some(option => option[0] === stat),
            `User Custom Buff options should retain generic stat ${stat}`,
        )
    }
}
assert.equal(
    CUSTOM_BUFF_STAT_OPTIONS.some(option => option[0] === "anomalyProficiencyPerMasteryAbove140"),
    false,
    "Default Custom Buff options should not expose the Anomaly Mastery threshold conversion",
)
for (const optionList of [CUSTOM_BUFF_STAT_OPTIONS, CUSTOM_BUFF_SKILL_STAT_OPTIONS]) {
    assert.equal(
        optionList.some(option => option[0] === "anomalyCritRatePerInitialMasteryAbove100"),
        false,
        "Player Custom Buff options should not expose initial-Mastery anomaly Crit conversion",
    )
    assert.equal(
        optionList.some(option => option[0] === "releaseProficiencyYieldBonus"),
        false,
        "Player Custom Buff options should not expose Release Proficiency yield",
    )
}
assert.ok(CUSTOM_BUFF_STAT_OPTIONS.some(option => option[0] === "critDmg"), "Default Custom Buff options should retain global Crit DMG")
assert.equal(CUSTOM_BUFF_SKILL_STAT_OPTIONS.some(option => option[0] === "critDmg"), false, "Skill-targeted Custom Buffs should not add generic Crit DMG semantics")
for (const stat of [
    "anomalyDamageBonus",
    "disorderDamageBonus",
    "baseMultiplierBonus",
    "disorderBaseMultiplierBonus",
    "anomalyCritRate",
    "anomalyCritDmg",
    "stunDmgMultiplierBonus",
    "stunDmgMultiplierBonusAlways",
]) {
    assert.ok(
        CUSTOM_BUFF_STAT_OPTIONS.some(option => option[0] === stat),
        `Default Custom Buff options should retain independent advanced stat ${stat}`,
    )
}
for (const optionList of [CUSTOM_BUFF_STAT_OPTIONS, CUSTOM_BUFF_SKILL_STAT_OPTIONS]) {
    assert.equal(
        optionList.some(option => option[0] === "stunDmgMultiplierBonusCapAlways"),
        false,
        "Player Custom Buff options should not expose captured stun-vulnerability caps",
    )
    assert.equal(
        optionList.some(option => option[0] === "stunDmgMultiplierBonusFloorAlways"),
        false,
        "Player Custom Buff options should not expose disorder stun-vulnerability floor",
    )
}
assert.equal(
    CUSTOM_BUFF_STAT_OPTIONS.some(option => option[1] === "指定技能伤害增伤%"),
    false,
    "Default Custom Buff stat options should not include skill-targeted pseudo types",
)
assert.equal(
    CUSTOM_BUFF_STAT_OPTIONS.some(option => option[1] === "指定技能倍率加算%"),
    false,
    "Default Custom Buff stat options should not include skill multiplier pseudo types",
)
const directSkillDamageOption = CUSTOM_BUFF_SKILL_STAT_OPTIONS.find(option => option[0] === "dmgBonus")
assert.ok(directSkillDamageOption, "Skill Custom Buff stat options should include skill-targeted damage bonus")
assert.equal(directSkillDamageOption[1], "技能目标伤害加成%")
assert.equal(directSkillDamageOption[2], "skill", "Skill-targeted damage bonus option should be selected by target kind")
assert.equal(
    CUSTOM_BUFF_SKILL_STAT_OPTIONS.some(option => option[0] === "anomalyDamageBonus"),
    false,
    "Skill Custom Buff stat options should not expose anomaly damage bonus",
)
assert.equal(
    CUSTOM_BUFF_SKILL_STAT_OPTIONS.some(option => option[0] === "disorderDamageBonus"),
    false,
    "Skill Custom Buff stat options should not expose disorder damage bonus without a skill source",
)
assert.equal(
    CUSTOM_BUFF_SKILL_STAT_OPTIONS.some(option => option[0] === "disorderBaseMultiplierBonus"),
    false,
    "Skill Custom Buff stat options should not include disorder multiplier bonus",
)
const skillSheerDamageOption = CUSTOM_BUFF_SKILL_STAT_OPTIONS.find(option => option[0] === "sheerDmgBonus")
assert.ok(skillSheerDamageOption, "Skill Custom Buff stat options should include sheer damage bonus")
assert.equal(skillSheerDamageOption[2], "skill")
const skillMultiplierOption = CUSTOM_BUFF_SKILL_STAT_OPTIONS.find(option => option[0] === "skillMultiplierBonus")
assert.ok(skillMultiplierOption, "Skill Custom Buff stat options should include skill multiplier bonus")
assert.equal(skillMultiplierOption[1], "技能倍率加算%")
assert.equal(skillMultiplierOption[2], "skill", "Skill multiplier bonus option should be selected by target kind")
const skillDefenseIgnoreOption = CUSTOM_BUFF_SKILL_STAT_OPTIONS.find(option => option[0] === "enemyDefIgnore")
assert.ok(skillDefenseIgnoreOption, "Skill Custom Buff stat options should include defense ignore alias")
assert.equal(skillDefenseIgnoreOption[1], "无视防御率%")
assert.equal(skillDefenseIgnoreOption[2], "skill")
assert.deepEqual(
    CUSTOM_BUFF_SKILL_STAT_OPTIONS.find(option => option[0] === "allResIgnore"),
    ["allResIgnore", "全属性抗性无视%", "skill", null],
    "Skill Custom Buff stat options should expose all-attribute resistance ignore",
)
assert.deepEqual(
    CUSTOM_BUFF_SKILL_STAT_OPTIONS.find(option => option[0] === "currentResIgnore"),
    ["currentResIgnore", "当前属性抗性无视%", "skill", null],
    "Skill Custom Buff stat options should expose the current-attribute resistance-ignore alias",
)
assert.equal(
    CUSTOM_BUFF_SKILL_STAT_OPTIONS.some(option => option[0] === "atkFlat" || option[0] === "critRate"),
    false,
    "Skill Custom Buff stat options should exclude unrelated panel stats",
)
assert.deepEqual(
    normalizeCustomBuffEffect({
        id: "custom-fixed-anomaly",
        type: "fixed",
        stat: "anomalyDamageBonus",
        value: 30,
        target: { kind: "default" },
    }),
    {
        id: "custom-fixed-anomaly",
        type: "fixed",
        stat: "anomalyDamageBonus",
        value: 30,
        mode: "flat",
        target: { kind: "default" },
        label: null,
    },
    "Custom event modifier normalization should keep default target fixed rules",
)
assert.deepEqual(
    normalizeCustomBuffEffect({
        id: "custom-fixed-disorder",
        type: "fixed",
        stat: "disorderDamageBonus",
        value: 15,
        target: { kind: "default" },
    }),
    {
        id: "custom-fixed-disorder",
        type: "fixed",
        stat: "disorderDamageBonus",
        value: 15,
        mode: "flat",
        target: { kind: "default" },
        label: null,
    },
    "Custom event modifier normalization should keep disorder damage bonus fixed rules",
)
assert.deepEqual(
    normalizeCustomBuffEffect({
        id: "custom-fixed-sheer",
        type: "fixed",
        stat: "sheerDmgBonus",
        value: 10,
        target: { kind: "default" },
    }),
    {
        id: "custom-fixed-sheer",
        type: "fixed",
        stat: "sheerDmgBonus",
        value: 10,
        mode: "flat",
        target: { kind: "default" },
        label: null,
    },
    "Custom event modifier normalization should keep sheer damage bonus fixed rules",
)
assert.deepEqual(
    normalizeCustomBuffEffect({
        id: "custom-fixed-skill-multiplier",
        type: "fixed",
        stat: "skillMultiplierBonus",
        value: 1500,
        target: {
            kind: "skill",
            skillTargets: [
                {
                    agentSkillId: "hoshimi_miyabi",
                    categoryId: "basic",
                    moveId: "frost_moon",
                },
                {
                    agentSkillId: "ye_shunguang",
                    categoryId: "special",
                    moveId: "ex_clarity_return_dust",
                    rowId: "damage",
                },
            ],
        },
    }),
    {
        id: "custom-fixed-skill-multiplier",
        type: "fixed",
        stat: "skillMultiplierBonus",
        value: 1500,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [
                {
                    kind: "specific",
                    agentSkillId: "hoshimi_miyabi",
                    categoryId: "basic",
                    skillType: "basic",
                    moveId: "frost_moon",
                },
                {
                    kind: "specific",
                    agentSkillId: "ye_shunguang",
                    categoryId: "special",
                    skillType: "special",
                    moveId: "ex_clarity_return_dust",
                    rowId: "damage",
                },
            ],
        },
        label: null,
    },
    "Custom skill-targeted normalization should preserve target.kind and multiple skill targets",
)
assert.equal(
    normalizeCustomBuffEffect({
        id: "custom-fixed-skill-empty",
        type: "fixed",
        stat: "dmgBonus",
        value: 50,
        target: { kind: "skill", skillTargets: [] },
    }),
    null,
    "Skill-targeted Custom Buff effects should require at least one skill target",
)
assert.deepEqual(
    normalizeCustomBuffEffect({
        id: "custom-skill-multiplier",
        type: "damageModifier",
        kind: "skillMultiplierBonus",
        value: 15,
        valueUnit: "decimal",
        appliesTo: {
            damageKinds: ["direct"],
            skillTargets: [
                {
                    agentSkillId: "hoshimi_miyabi",
                    categoryId: "basic",
                    moveId: "frost_moon",
                },
                {
                    agentSkillId: "ye_shunguang",
                    categoryId: "special",
                    moveId: "ex_clarity_return_dust",
                    rowId: "damage",
                },
            ],
        },
    }),
    {
        id: "custom-skill-multiplier",
        type: "damageModifier",
        kind: "skillMultiplierBonus",
        value: 15,
        valueUnit: "decimal",
        appliesTo: {
            damageKinds: ["direct"],
            skillTargets: [
                {
                    kind: "specific",
                    agentSkillId: "hoshimi_miyabi",
                    categoryId: "basic",
                    skillType: "basic",
                    moveId: "frost_moon",
                },
                {
                    kind: "specific",
                    agentSkillId: "ye_shunguang",
                    categoryId: "special",
                    skillType: "special",
                    moveId: "ex_clarity_return_dust",
                    rowId: "damage",
                },
            ],
        },
        label: null,
    },
    "Custom damage modifier normalization should preserve valueUnit and multiple skill targets",
)

const withoutManual = calculateInCombatPanel(catalog, {
    ...exampleInput,
    combatBuffs: {
        activeBuffIds: [],
    },
})
const withManual = calculateInCombatPanel(catalog, {
    ...exampleInput,
    combatBuffs: {
        activeBuffIds: [],
        manualStats: [
            {
                id: "custom-test.stat-1",
                label: "自定义 Buff1｜通用伤害%",
                stat: "dmgBonus",
                value: 40,
                mode: "flat",
            },
        ],
    },
})

approx(
    withManual.inCombat.panel.dmgBonus - withoutManual.inCombat.panel.dmgBonus,
    0.4,
    "Custom manual stat Buff should still affect in-combat results",
)

// addValue Buff modifier fallback text must stay player-readable and never leak internal target IDs
{
    const labeledAddBuff = {
        id: "add-labeled",
        effects: [],
        buffModifiers: [{
            id: "m1",
            operation: "addValue",
            value: 15,
            targetBuffIds: ["agent:banyue.corePassive"],
            targetEffectIds: ["banyue-core-fire-dmg"],
            label: { zhCN: "[核心被动]火属性伤害增益额外提升15%" },
        }],
    }
    assert.deepEqual(storedBuffModifierTexts(labeledAddBuff), ["[核心被动]火属性伤害增益额外提升15%"])

    const unlabeledAddBuff = {
        id: "add-unlabeled",
        effects: [],
        buffModifiers: [{
            id: "m2",
            operation: "addValue",
            value: 15,
            targetBuffIds: ["agent:banyue.corePassive"],
            targetEffectIds: ["banyue-core-fire-dmg"],
        }],
    }
    const fallbackTexts = storedBuffModifierTexts(unlabeledAddBuff)
    assert.deepEqual(fallbackTexts, ["关联 Buff 基础数值 +15"])
    assert.equal(fallbackTexts[0].includes("agent:"), false)
    assert.equal(fallbackTexts[0].includes("corePassive"), false)
    assert.equal(fallbackTexts[0].includes("banyue-core-fire-dmg"), false)
}

// Human-readable in-combat formula summaries (Style A) and addSkillTag modifier labels
{
    const anbyCdRule = {
        type: "formula",
        scope: "inCombat",
        stat: "critDmg",
        mode: "flat",
        target: { kind: "skill", skillTargets: [{ kind: "skillTag", skillTag: "followUp" }] },
        source: { kind: "inCombatStat", stat: "critDmg", variable: "x", unit: "storedPercent", label: { zhCN: "局内暴击伤害" } },
        formula: {
            expression: "max(x, 0) * (baseRatio + potentialRatio)",
            valueUnit: "storedPercent",
            parameters: { baseRatio: 0.3, potentialRatio: 0.05 },
        },
    }
    assert.equal(
        storedEffectRuleText(anbyCdRule, {}, { scope: "inCombat" }, meta, { inCombatPanel: { critDmg: 1.58 } }),
        "按局内暴击伤害的35%提升暴击伤害；当前局内暴击伤害158%，暴击伤害 +55.3%（技能：追加攻击）",
    )
    const anbyCdTextNoPanel = storedEffectRuleText(anbyCdRule, {}, { scope: "inCombat" }, meta, {})
    assert.equal(anbyCdTextNoPanel, "按局内暴击伤害的35%提升暴击伤害（技能：追加攻击）")
    assert.doesNotMatch(anbyCdTextNoPanel, /max\(|baseRatio|potentialRatio/u)

    const janeC1Rule = {
        type: "formula",
        scope: "inCombat",
        stat: "dmgBonus",
        mode: "flat",
        target: { kind: "default" },
        source: { kind: "inCombatStat", stat: "anomalyProficiency", variable: "x", unit: "storedValue", label: { zhCN: "狂热状态下异常精通" } },
        formula: { expression: "clamp(max(x - 120, 0) * 0.1, 0, 30)", valueUnit: "storedPercent", parameters: {} },
    }
    assert.equal(
        storedEffectRuleText(janeC1Rule, {}, { scope: "inCombat" }, meta, { inCombatPanel: { anomalyProficiency: 400 } }),
        "狂热状态下异常精通超过120时，每超出1点使造成的伤害提升0.1%，上限30%；当前狂热状态下异常精通400，通用伤害提升28%",
    )

    const severianRule = {
        type: "formula",
        scope: "inCombat",
        stat: "atkFlat",
        mode: "flat",
        target: { kind: "default" },
        source: { kind: "inCombatStat", stat: "critRate", variable: "x", unit: "storedPercent", label: { zhCN: "局内暴击率" } },
        formula: { expression: "min(max(x, 0), 100) * 8.5", valueUnit: "storedValue", parameters: {} },
    }
    assert.equal(
        storedEffectRuleText(severianRule, {}, { scope: "inCombat" }, meta, { inCombatPanel: { critRate: 0.75 } }),
        "每1%局内暴击率使攻击力提升8.5，上限850；当前局内暴击率75%，攻击力 +637.5",
    )

    assert.deepEqual(
        storedBuffModifierTexts({
            id: "anby-add",
            buffModifiers: [
                {
                    id: "m1",
                    operation: "addSkillTag",
                    skillTag: "followUp",
                    targetBuffIds: ["skill:soldier_0_anby:chain:chain_leaping_thunder"],
                    targetEffectIds: ["damage"],
                    label: { zhCN: "潜能1起连携技视为[追加攻击]" },
                },
                {
                    id: "m2",
                    operation: "addSkillTag",
                    skillTag: "followUp",
                    targetBuffIds: ["skill:soldier_0_anby:chain:ultimate_sky_sunder"],
                    targetEffectIds: ["damage"],
                },
            ],
        }),
        ["潜能1起连携技视为[追加攻击]", "招式视为[追加攻击]"],
    )
}
