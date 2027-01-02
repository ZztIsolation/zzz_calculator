import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { cleanMaintenanceItem } from "../backend/server.js"
import { loadCalculatorContext } from "../backend/calculator.js"
import {
    applySystemManagedMaintenanceFields,
    repairDynamicValueSourceFallbacks,
    validateMaintenanceItem,
} from "../core/maintenanceValidation.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const combatBuffData = JSON.parse(readFileSync(path.join(rootDir, "data", "combat_buffs.json"), "utf8"))
const wEngineData = JSON.parse(readFileSync(path.join(rootDir, "data", "w_engines.json"), "utf8"))

const teammateEffectsWithoutCoverage = combatBuffData.teammates.flatMap(teammate =>
    teammate.buffs.flatMap(buff => buff.effects
        .filter(effect => !effect.coverage)
        .map(effect => `${teammate.id}/${buff.id}/${effect.id}`)),
)
assert.deepEqual(
    teammateEffectsWithoutCoverage,
    [],
    "Every teammate Buff effect must allow users to adjust its coverage",
)
for (const teammate of combatBuffData.teammates) {
    for (const buff of teammate.buffs) {
        for (const effect of buff.effects) {
            assert.deepEqual(
                effect.coverage,
                { default: 1, min: 0, max: 1, step: 0.1 },
                `Unexpected coverage metadata for ${teammate.id}/${buff.id}/${effect.id}`,
            )
        }
    }
}

const teamWEngineEffectsWithoutCoverage = wEngineData.wEngines.flatMap(engine =>
    (engine.effect?.teamBuff?.effects ?? [])
        .filter(effect => !effect.coverage)
        .map(effect => `${engine.id}/${effect.id}`),
)
assert.deepEqual(
    teamWEngineEffectsWithoutCoverage,
    [],
    "Every team W-Engine Buff effect must allow users to adjust its coverage",
)
for (const engine of wEngineData.wEngines) {
    for (const effect of engine.effect?.teamBuff?.effects ?? []) {
        assert.deepEqual(
            effect.coverage,
            { default: 1, min: 0, max: 1, step: 0.1 },
            `Unexpected team W-Engine coverage metadata for ${engine.id}/${effect.id}`,
        )
    }
}

const systemManagedFixture = applySystemManagedMaintenanceFields({
    skillGroups: [{ defaultCount: 9, minCount: 2, maxCount: 3, step: 0.5 }],
    nested: { coverage: { default: 1.5, min: 0.4, max: 0.6, step: 0.2 } },
})
assert.deepEqual(systemManagedFixture.skillGroups[0], { defaultCount: 1, minCount: 0, step: 1 })
assert.deepEqual(systemManagedFixture.nested.coverage, { default: 1.5, min: 0, max: 1, step: 0.1 })
const authoredCountRangeFixture = applySystemManagedMaintenanceFields({
    skillGroups: [{ authoredCountRange: true, defaultCount: 1, minCount: 0, maxCount: 1, step: 1 }],
})
assert.deepEqual(authoredCountRangeFixture.skillGroups[0], {
    authoredCountRange: true,
    defaultCount: 1,
    minCount: 0,
    step: 1,
})
const migratedCoverageFixture = applySystemManagedMaintenanceFields({
    coverage: { default: 0.4, min: 0.2, max: 0.8, step: 0.2 },
    effects: [
        { id: "coverage-a", type: "fixed", stat: "dmgBonus", value: 10 },
        { id: "coverage-b", type: "fixed", stat: "critRate", value: 10 },
    ],
})
assert.equal(migratedCoverageFixture.coverage, undefined)
assert.deepEqual(migratedCoverageFixture.effects.map(rule => rule.coverage), [
    { default: 0.4, min: 0, max: 1, step: 0.1 },
    { default: 0.4, min: 0, max: 1, step: 0.1 },
])

const validAgent = {
    id: "test_agent",
    name: { zhCN: "测试角色" },
    rarity: "S",
    attribute: "physical",
    specialty: "attack",
    level60: {
        hpBase: 7000,
        atkBase: 800,
        defBase: 600,
        critRate: 5,
        critDmg: 50,
        impact: 90,
        anomalyProficiency: 90,
        anomalyMastery: 90,
        energyRegen: 120,
        penRatio: 0,
    },
    combatBuffs: {
        corePassive: null,
        additionalAbility: null,
    },
}

const validWEngine = {
    id: "test_w_engine",
    name: { zhCN: "测试音擎" },
    rarity: "S",
    specialty: "attack",
    level60: {
        atkBase: 700,
        advancedStat: {
            stat: "critDmg",
            value: 48,
            mode: "flat",
        },
    },
    effect: {
        name: { zhCN: "测试效果" },
        description: { zhCN: "造成伤害时提升暴击伤害。" },
        selfBuff: {
            scope: "inCombat",
            effects: [
                {
                    type: "fixed",
                    stat: "critDmg",
                    value: 20,
                    mode: "flat",
                },
            ],
        },
    },
}

const validDriveDiscSet = {
    id: "test_drive_disc",
    name: { zhCN: "测试驱动盘" },
}

const validAgentSkill = {
    id: "test_agent_skill",
    agentId: "test_agent",
    name: { zhCN: "测试角色技能倍率" },
    categories: [
        {
            id: "basic",
            name: { zhCN: "普通攻击" },
            levelRange: { min: 1, max: 3, default: 2 },
            moves: [
                {
                    id: "normal",
                    name: { zhCN: "普通攻击：测试" },
                    skillType: "basic",
                    damageElement: "physical",
                    rows: [
                        {
                            id: "hit_1",
                            label: { zhCN: "一段伤害倍率" },
                            kind: "damageMultiplier",
                            values: [100, 110, 120],
                        },
                    ],
                },
            ],
        },
    ],
}
const catalog = await loadCalculatorContext(rootDir)
const juhufuCoreBuff = catalog.combatBuffs.find(buff => buff.id === "juhufu.core_tiger_roar_crit_dmg")
assert.ok(juhufuCoreBuff, "Juhufu core passive teammate Buff should exist")

const validDriveDiscSetWithSplitFourPiece = {
    ...validDriveDiscSet,
    fourPiece: {
        effectText: { zhCN: "4件套测试效果。" },
        selfBuff: {
            condition: "selfCondition",
            effects: [
                {
                    type: "fixed",
                    stat: "atkPct",
                    value: 10,
                    mode: "pct",
                    basis: "baseAtk",
                    coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                },
            ],
        },
        teamBuff: {
            condition: "teamCondition",
            effects: [
                {
                    type: "fixed",
                    stat: "atkPct",
                    value: 10,
                    mode: "pct",
                    coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                },
            ],
        },
    },
}

const validBuff = {
    id: "test_buff",
    sourceType: "manual",
    scope: "inCombat",
    name: { zhCN: "测试 Buff" },
    effects: [
        {
            type: "fixed",
            stat: "atkFlat",
            value: 100,
            mode: "flat",
        },
    ],
}

const validFieldBuff = {
    id: "test_field_buff",
    sourceType: "field",
    scope: "inCombat",
    name: { zhCN: "测试场地 Buff" },
    source: { zhCN: "危局强袭战" },
    period: {
        modeId: "critical_assault",
        gameVersion: "3.0",
        phaseNo: 3,
        phaseName: { zhCN: "第三期" },
    },
    sourcePeriod: { zhCN: "3.0版本第三期" },
    description: { zhCN: "场地使代理人造成的伤害提升。" },
    effects: [
        {
            type: "fixed",
            stat: "dmgBonus",
            value: 20,
            mode: "flat",
            coverage: { default: 0.5, min: 0, max: 1, step: 0.1 },
        },
    ],
}

const validBossBuff = {
    id: "test_boss_buff",
    sourceType: "boss",
    scope: "inCombat",
    bossName: { zhCN: "测试 BOSS" },
    bossSource: { zhCN: "防卫战" },
    sourcePeriod: { zhCN: "2.8版本第三期" },
    description: { zhCN: "BOSS 受到的物理伤害提高。" },
    effects: [
        {
            type: "fixed",
            stat: "enemyPhysicalResReduction",
            value: 20,
            mode: "flat",
            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
    ],
}

function clone(value) {
    return JSON.parse(JSON.stringify(value))
}

function assertValid(kind, item, context = {}) {
    assert.deepEqual(validateMaintenanceItem(kind, item, context), {
        ok: true,
        errors: [],
    })
}

function assertInvalid(kind, item, text, context = {}) {
    const result = validateMaintenanceItem(kind, item, context)
    assert.equal(result.ok, false)
    assert.ok(
        result.errors.some(error => error.includes(text)),
        `Expected an error containing ${text}, got:\n${result.errors.join("\n")}`,
    )
}

const preferredRuntimeAgent = {
    ...validAgent,
    preferredDriveDiscs: {
        defaultSetIds: [validDriveDiscSetWithSplitFourPiece.id],
        defaultFourPieceBuffRuntimeInputs: {
            [`driveDisc4pc:${validDriveDiscSetWithSplitFourPiece.id}.self`]: {
                effects: { atkPct: { coverage: 0.5 } },
            },
            [`driveDisc4pc:${validDriveDiscSetWithSplitFourPiece.id}.team`]: {
                effects: { atkPct: { coverage: 0.25 } },
            },
        },
    },
}
assertValid("agents", preferredRuntimeAgent, { driveDiscSets: [validDriveDiscSetWithSplitFourPiece] })
const cleanedPreferredRuntime = cleanMaintenanceItem("agents", preferredRuntimeAgent)
assert.deepEqual(
    cleanedPreferredRuntime.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs,
    preferredRuntimeAgent.preferredDriveDiscs.defaultFourPieceBuffRuntimeInputs,
)
assertInvalid("agents", {
    ...preferredRuntimeAgent,
    preferredDriveDiscs: {
        ...preferredRuntimeAgent.preferredDriveDiscs,
        defaultFourPieceBuffRuntimeInputs: {
            "driveDisc4pc:missing.self": { effects: { atkPct: { coverage: 0.5 } } },
        },
    },
}, "只能配置推荐的 4 件套", { driveDiscSets: [validDriveDiscSetWithSplitFourPiece] })
assertInvalid("agents", {
    ...preferredRuntimeAgent,
    preferredDriveDiscs: {
        ...preferredRuntimeAgent.preferredDriveDiscs,
        defaultFourPieceBuffRuntimeInputs: {
            [`driveDisc4pc:${validDriveDiscSetWithSplitFourPiece.id}.self`]: { effects: { atkPct: { coverage: 1.5 } } },
        },
    },
}, "默认覆盖率超出规则范围", { driveDiscSets: [validDriveDiscSetWithSplitFourPiece] })

const soldier11 = catalog.agentsMap.get("soldier_11")
const soldier11MaintenanceContext = {
    agents: catalog.agents,
    currentAgentId: "soldier_11",
    agentSkills: catalog.agentSkills,
    driveDiscSets: catalog.driveDiscSets,
    anomalyEffects: catalog.anomalyEffects,
    disorderEffects: catalog.disorderEffects,
}
assert.ok(soldier11, "Soldier 11 should exist in the maintained agent catalog")
assertValid("agents", soldier11, soldier11MaintenanceContext)
const claret = catalog.agentsMap.get("claret")
assert.ok(claret, "Claret should exist in the maintained agent catalog")
assertValid("agents", claret, { ...soldier11MaintenanceContext, currentAgentId: "claret" })
const cleanedClaret = cleanMaintenanceItem("agents", claret, { ...soldier11MaintenanceContext, currentAgentId: "claret" })
assert.equal(
    cleanedClaret.combatBuffs.corePassive.effects.find(effect => effect.id === "claret-initial-crit-dmg-to-crit-rate")?.source?.kind,
    "outOfCombatStat",
    "Claret out-of-combat conversion should survive maintenance cleaning",
)
const cleanedClaretCinemaOne = cleanedClaret.combatBuffs.cinemaBuffs.find(buff => buff.cinemaLevel === 1)
assert.equal(cleanedClaretCinemaOne?.buffModifiers?.[0]?.factor, 1.3)
assert.deepEqual(cleanedClaretCinemaOne?.buffModifiers?.[0]?.targetBuffIds, ["skill:claret:special:special_slash_gold"])
assert.deepEqual(cleanedClaretCinemaOne?.buffModifiers?.[0]?.targetEffectIds, ["maim"])
const cleanedClaretCinemaSix = cleanedClaret.defaultCalculationConfig.variants
    .find(variant => variant.cinemaLevel === 6)
assert.equal(cleanedClaretCinemaSix?.name?.zhCN, "6影双连携九毁伤")
assert.equal(
    cleanedClaretCinemaSix?.events.find(event => event.skillGroupId === "skill_group_c5b606ba9a")?.count,
    3,
    "Claret maintenance cleaning should keep the cinema 6 extra long-hold skill group",
)
assert.ok(cleanedClaretCinemaSix?.events.some(event => event.id === cleanedClaretCinemaSix.selectedEventId))
assert.equal(cleanedClaret.defaultCalculationConfig.cinemaLevel, 0)
const cleanedSoldier11 = cleanMaintenanceItem("agents", soldier11, soldier11MaintenanceContext)
assert.deepEqual(cleanedSoldier11.potentialVision.scaling.levels.map(row => row.critDmgPct), [0, 0, 16, 24, 32, 40, 48])
assert.equal(cleanedSoldier11.defaultCalculationConfig.events
    .find(event => event.id === "event_7fdef8f8dd").count, 3)
assert.equal(cleanedSoldier11.combatBuffs.additionalAbility.effects
    .find(effect => effect.id === "prairie-fire-stunned-damage").requirement.eventStunned, true)
assert.equal(JSON.stringify(cleanedSoldier11.skillGroups).includes("requiresPotentialLevel"), false)
assert.deepEqual(
    Object.fromEntries(Object.entries(cleanedSoldier11.skillGroups
        .find(group => group.id === "potential_empowered_fifth_package"))
        .filter(([key]) => ["authoredCountRange", "defaultCount", "minCount", "step"].includes(key))),
    { authoredCountRange: true, defaultCount: 1, minCount: 0, step: 1 },
)

const unlimitedSkillGroupAgent = clone(soldier11)
unlimitedSkillGroupAgent.skillGroups
    .find(group => group.id === "potential_empowered_fifth_package").maxCount = 1
unlimitedSkillGroupAgent.defaultCalculationConfig = {
    mode: "custom",
    cinemaLevel: 0,
    name: { zhCN: "技能组重复三次" },
    selectedEventId: "repeat-potential-group",
    events: [{
        id: "repeat-potential-group",
        kind: "skillGroup",
        skillGroupId: "potential_empowered_fifth_package",
        count: 3,
        stunned: true,
    }],
}
unlimitedSkillGroupAgent.defaultCalculationConfig.events[0].skillGroupExpansion = {
    groupId: "should-not-persist",
    repeatCount: 99,
    childCount: 99,
}
assertValid("agents", unlimitedSkillGroupAgent, soldier11MaintenanceContext)
const cleanedUnlimitedSkillGroupAgent = cleanMaintenanceItem("agents", unlimitedSkillGroupAgent, soldier11MaintenanceContext)
assert.equal(cleanedUnlimitedSkillGroupAgent.defaultCalculationConfig.events[0].count, 3)
assert.equal(Object.hasOwn(cleanedUnlimitedSkillGroupAgent.defaultCalculationConfig.events[0], "skillGroupExpansion"), false)
assert.equal(Object.hasOwn(
    cleanedUnlimitedSkillGroupAgent.skillGroups.find(group => group.id === "potential_empowered_fifth_package"),
    "maxCount",
), false)

const legacyPotentialSkillCatalog = clone(catalog.agentSkills.find(item => item.id === "soldier_11"))
legacyPotentialSkillCatalog.categories[0].requiresPotentialLevel = 1
legacyPotentialSkillCatalog.categories[0].moves[0].requiresPotentialLevel = 1
legacyPotentialSkillCatalog.categories[0].moves[0].rows[0].requiresPotentialLevel = 1
const cleanedPotentialSkillCatalog = cleanMaintenanceItem("agent-skills", legacyPotentialSkillCatalog)
assert.equal(JSON.stringify(cleanedPotentialSkillCatalog).includes("requiresPotentialLevel"), false)

const invalidSoldier11Count = clone(soldier11)
invalidSoldier11Count.skillGroups
    .find(group => group.id === "potential_empowered_fifth_package").events
    .find(event => event.id === "empowered-fifth-extra").count = 7
assertInvalid("agents", invalidSoldier11Count, "次数必须是 0 到 6 的整数", soldier11MaintenanceContext)

assertValid("agents", validAgent)
const dynamicCoreAgent = {
    ...clone(validAgent),
    combatBuffs: {
        corePassive: {
            scope: "inCombat",
            effects: [{
                id: "dynamic-core-ap",
                type: "fixed",
                stat: "anomalyProficiency",
                value: 45,
                mode: "flat",
                valueSource: { kind: "corePassiveScaling", field: "anomalyProficiencyFlat" },
            }],
        },
        additionalAbility: null,
    },
    coreSkill: {
        defaultLevel: "B",
        levels: [{ level: "A", stats: [] }, { level: "B", stats: [] }],
        corePassiveScaling: {
            levels: [
                { level: 1, anomalyProficiencyFlat: 45 },
                { level: 2, anomalyProficiencyFlat: 52 },
                { level: 3, anomalyProficiencyFlat: 60 },
            ],
        },
    },
}
assertValid("agents", dynamicCoreAgent)
assert.deepEqual(
    cleanMaintenanceItem("agents", dynamicCoreAgent).combatBuffs.corePassive.effects[0].valueSource,
    { kind: "corePassiveScaling", field: "anomalyProficiencyFlat" },
)
const missingDynamicCoreField = clone(dynamicCoreAgent)
missingDynamicCoreField.coreSkill.corePassiveScaling.levels[1] = { level: 2 }
assertInvalid("agents", missingDynamicCoreField, "valueSource.field[1]")
const incompleteDynamicCoreLevels = clone(dynamicCoreAgent)
incompleteDynamicCoreLevels.coreSkill.corePassiveScaling.levels.pop()
assertInvalid("agents", incompleteDynamicCoreLevels, "完整档位")
const mismatchedDynamicFallback = clone(dynamicCoreAgent)
mismatchedDynamicFallback.combatBuffs.corePassive.effects[0].value = 44
const repairedDynamicFallback = cleanMaintenanceItem("agents", mismatchedDynamicFallback)
assert.equal(repairedDynamicFallback.combatBuffs.corePassive.effects[0].value, 45)
assertValid("agents", repairedDynamicFallback)
const malformedDynamicFallback = clone(dynamicCoreAgent)
malformedDynamicFallback.coreSkill.corePassiveScaling.levels[0] = { level: 1 }
assertInvalid("agents", malformedDynamicFallback, "valueSource.field[0]")
const potentialFallback = {
    potentialVision: {
        scaling: {
            levels: [
                { level: 0, anomalyDamageBonusPct: 10 },
                { level: 1, anomalyDamageBonusPct: 20 },
            ],
        },
    },
    combatBuffs: {
        additionalAbility: {
            effects: [{
                value: 20,
                valueSource: { kind: "potentialVisionScaling", field: "anomalyDamageBonusPct" },
            }],
        },
    },
}
const potentialRepairs = repairDynamicValueSourceFallbacks(potentialFallback)
assert.deepEqual(potentialRepairs, [{
    path: "combatBuffs.additionalAbility.effects[0].value",
    sourceKind: "potentialVisionScaling",
    field: "anomalyDamageBonusPct",
    from: 20,
    to: 10,
}])
assert.equal(potentialFallback.combatBuffs.additionalAbility.effects[0].value, 10)
const misplacedDynamicSource = clone(dynamicCoreAgent)
misplacedDynamicSource.combatBuffs.additionalAbility = {
    scope: "inCombat",
    effects: [clone(misplacedDynamicSource.combatBuffs.corePassive.effects[0])],
}
assertInvalid("agents", misplacedDynamicSource, "只能用于角色核心被动")
assertValid("agents", {
    ...validAgent,
    attribute: "frost",
    damageElement: "ice",
})
assertValid("agents", {
    ...validAgent,
    attribute: "xuanmo",
    damageElement: "ether",
    specialty: "rupture",
})
assertValid("agents", {
    ...validAgent,
    attribute: "lumiflux",
    damageElement: "lumiflux",
    specialty: "anomaly",
})
assertInvalid("agents", {
    ...validAgent,
    attribute: "frost",
    damageElement: "",
}, "特殊显示属性必须填写真实伤害结算属性")
assertValid("agents", {
    ...validAgent,
    preferredDriveDiscs: {
        mainStatLimits: {
            4: ["critRate", "critDmg"],
            5: ["physicalDmg", "atkPct"],
            6: ["atkPct"],
        },
    },
})
assertValid("agents", {
    ...validAgent,
    preferredDriveDiscs: {
        defaultSetId: validDriveDiscSet.id,
        mainStatLimits: {
            4: ["critRate"],
        },
    },
}, {
    driveDiscSets: [validDriveDiscSet],
})
assertValid("agents", {
    ...validAgent,
    preferredDriveDiscs: {
        defaultSetIds: [validDriveDiscSet.id, "second_drive_disc"],
        mainStatLimits: { 4: ["anomalyProficiency"] },
    },
}, {
    driveDiscSets: [validDriveDiscSet, { ...validDriveDiscSet, id: "second_drive_disc" }],
})
const cleanedPreferredDriveDiscs = cleanMaintenanceItem("agents", {
    ...validAgent,
    preferredDriveDiscs: {
        defaultSetIds: [validDriveDiscSet.id, "second_drive_disc", validDriveDiscSet.id],
        mainStatLimits: { 4: ["anomalyProficiency"] },
    },
})
assert.deepEqual(cleanedPreferredDriveDiscs.preferredDriveDiscs.defaultSetIds, [validDriveDiscSet.id, "second_drive_disc"])
const twoPiecePreferenceAgent = { ...validAgent, preferredDriveDiscs: { defaultTwoPieceSetIds: [validDriveDiscSet.id] } }
assertValid("agents", twoPiecePreferenceAgent, { driveDiscSets: [validDriveDiscSet] })
const cleanedTwoPiecePreferences = cleanMaintenanceItem("agents", {
    ...twoPiecePreferenceAgent,
    preferredDriveDiscs: { defaultTwoPieceSetIds: [` ${validDriveDiscSet.id} `, validDriveDiscSet.id, ""] },
})
assert.deepEqual(cleanedTwoPiecePreferences.preferredDriveDiscs, { defaultTwoPieceSetIds: [validDriveDiscSet.id] })
assert.equal(cleanMaintenanceItem("agents", { ...validAgent, preferredDriveDiscs: { defaultTwoPieceSetIds: [] } }).preferredDriveDiscs, undefined)
for (const invalid of ["not-an-array", null, {}]) {
    const cleaned = cleanMaintenanceItem("agents", { ...validAgent, preferredDriveDiscs: { defaultTwoPieceSetIds: invalid } })
    assertInvalid("agents", cleaned, "必须是数组")
}
assertInvalid("agents", {
    ...validAgent, preferredDriveDiscs: { defaultTwoPieceSetIds: ["missing_drive_disc"] },
}, "驱动盘套装不存在", { driveDiscSets: [validDriveDiscSet] })
assertValid("agents", {
    ...validAgent,
    importantSubStats: ["defPct", "critRate", "critDmg", "penFlat"],
})
assertValid("agents", { ...validAgent, importantSubStats: [] })
const cleanedImportantSubStats = cleanMaintenanceItem("agents", {
    ...validAgent,
    importantSubStats: ["defPct", " critRate ", "defPct", "", "critDmg"],
})
assert.deepEqual(cleanedImportantSubStats.importantSubStats, ["defPct", "critRate", "critDmg"])
const cleanedEmptyImportantSubStats = cleanMaintenanceItem("agents", {
    ...validAgent,
    importantSubStats: [],
})
assert.equal(Object.hasOwn(cleanedEmptyImportantSubStats, "importantSubStats"), false)
assertInvalid("agents", {
    ...validAgent,
    importantSubStats: "critRate",
}, "importantSubStats")
assertInvalid("agents", {
    ...validAgent,
    importantSubStats: ["not_a_stat"],
}, "importantSubStats[0]", "不是支持的属性")
assertInvalid("agents", {
    ...validAgent,
    importantSubStats: [""],
}, "importantSubStats[0]", "必须是非空属性标识")
assertValid("agents", {
    ...validAgent,
    importantPanelStats: ["atk", "critRate", "critDmg", "energyRegen", "penFlat", "sheerForce", "lacerationDmg"],
})
assertValid("agents", { ...validAgent, importantPanelStats: [] })
const cleanedImportantPanelStats = cleanMaintenanceItem("agents", {
    ...validAgent,
    importantPanelStats: ["atk", " critRate ", "atk", "", "penFlat"],
})
assert.deepEqual(cleanedImportantPanelStats.importantPanelStats, ["atk", "critRate", "penFlat"])
const cleanedEmptyImportantPanelStats = cleanMaintenanceItem("agents", {
    ...validAgent,
    importantPanelStats: [],
})
assert.equal(Object.hasOwn(cleanedEmptyImportantPanelStats, "importantPanelStats"), false)
assertInvalid("agents", {
    ...validAgent,
    importantPanelStats: "critRate",
}, "importantPanelStats")
assertInvalid("agents", {
    ...validAgent,
    importantPanelStats: ["atkPct"],
}, "importantPanelStats[0]", "不是支持的面板属性")
assertInvalid("agents", {
    ...validAgent,
    importantPanelStats: [""],
}, "importantPanelStats[0]", "必须是非空属性标识")
assertInvalid("agents", {
    ...validAgent,
    preferredDriveDiscs: {
        defaultSetId: "missing_drive_disc",
    },
}, "驱动盘套装不存在", {
    driveDiscSets: [validDriveDiscSet],
})
assertValid("agents", {
    ...validAgent,
    combatBuffs: {
        ...validAgent.combatBuffs,
        cinemaBuffs: [1, 4, 6].map(level => ({
            cinemaLevel: level,
            cinemaName: { zhCN: `影画${level}名称` },
            description: { zhCN: `影画${level} Buff 描述` },
            scope: "inCombat",
            defaultChecked: false,
            effects: [
                {
                    type: "fixed",
                    stat: "atkFlat",
                    value: 100,
                    mode: "flat",
                },
            ],
        })),
    },
})
// Cinema Buffs are enabled by the selected cinema level; a default-enabled flag is a modeling error.
assertInvalid("agents", {
    ...validAgent,
    combatBuffs: {
        ...validAgent.combatBuffs,
        cinemaBuffs: [{
            cinemaLevel: 1,
            cinemaName: { zhCN: "影画1名称" },
            description: { zhCN: "影画1 Buff 描述" },
            scope: "inCombat",
            defaultChecked: true,
            effects: [{ type: "fixed", stat: "atkFlat", value: 100, mode: "flat" }],
        }],
    },
}, "不能设为默认启用")
// The maintenance editor binds the portrait path; agents must not carry the teammate-style icon field.
for (const entry of JSON.parse(readFileSync(path.join(rootDir, "data", "agents.json"), "utf8")).agents) {
    assert.ok(String(entry.images?.portrait ?? "").trim(), `${entry.id} must store images.portrait`)
    assert.equal(entry.images.icon, undefined, `${entry.id} must not use images.icon`)
}
for (const entry of JSON.parse(readFileSync(path.join(rootDir, "data", "agents.json"), "utf8")).agents) {
    for (const buff of entry.combatBuffs?.cinemaBuffs ?? []) {
        assert.notEqual(buff.defaultChecked, true, `${entry.id} cinema ${buff.cinemaLevel} must not be default-enabled`)
    }
}
const validSkillBuff = {
    id: "chain_tempering",
    name: { zhCN: "砥砺" },
    description: { zhCN: "发动指定连携技后获得增益。" },
    scope: "inCombat",
    defaultChecked: true,
    sourceSkillRef: {
        agentSkillId: validAgentSkill.id,
        categoryId: "basic",
        moveId: "normal",
    },
    effects: [{
        id: "skill-buff-atk",
        type: "fixed",
        stat: "atkFlat",
        value: 100,
        mode: "flat",
    }],
}
const validSkillBuffAgent = {
    ...clone(validAgent),
    combatBuffs: {
        ...clone(validAgent.combatBuffs),
        skillBuffs: [validSkillBuff],
    },
}
const skillBuffContext = { agentSkills: [validAgentSkill] }
assertValid("agents", validSkillBuffAgent, skillBuffContext)
const categorySkillBuff = clone(validSkillBuffAgent)
delete categorySkillBuff.combatBuffs.skillBuffs[0].sourceSkillRef.moveId
assertValid("agents", categorySkillBuff, skillBuffContext)
for (const moveId of [null, "", "missing_move"]) {
    const invalid = clone(categorySkillBuff)
    invalid.combatBuffs.skillBuffs[0].sourceSkillRef.moveId = moveId
    assertInvalid("agents", invalid, "技能招式不存在", skillBuffContext)
}

const nonArraySkillBuffs = clone(validSkillBuffAgent)
nonArraySkillBuffs.combatBuffs.skillBuffs = {}
assertInvalid("agents", nonArraySkillBuffs, "combatBuffs.skillBuffs: 必须是数组", skillBuffContext)

const duplicateSkillBuffId = clone(validSkillBuffAgent)
duplicateSkillBuffId.combatBuffs.skillBuffs.push(clone(validSkillBuff))
assertInvalid("agents", duplicateSkillBuffId, "技能来源 Buff ID 不能重复", skillBuffContext)

const missingSkillBuffId = clone(validSkillBuffAgent)
delete missingSkillBuffId.combatBuffs.skillBuffs[0].id
assertInvalid("agents", missingSkillBuffId, "combatBuffs.skillBuffs[0].id: 必填", skillBuffContext)

const missingSkillBuffSource = clone(validSkillBuffAgent)
delete missingSkillBuffSource.combatBuffs.skillBuffs[0].sourceSkillRef
assertInvalid("agents", missingSkillBuffSource, "必须选择来源技能", skillBuffContext)

const labelOnlySkillBuff = clone(validSkillBuffAgent)
delete labelOnlySkillBuff.combatBuffs.skillBuffs[0].sourceSkillRef
labelOnlySkillBuff.combatBuffs.skillBuffs[0].source = { zhCN: "异常效果" }
assertValid("agents", labelOnlySkillBuff, skillBuffContext)
const emptyRefLabelSkillBuff = clone(labelOnlySkillBuff)
emptyRefLabelSkillBuff.combatBuffs.skillBuffs[0].sourceSkillRef = { agentSkillId: "", categoryId: "", moveId: "" }
assertValid("agents", emptyRefLabelSkillBuff, skillBuffContext)
const halfRefLabelSkillBuff = clone(labelOnlySkillBuff)
halfRefLabelSkillBuff.combatBuffs.skillBuffs[0].sourceSkillRef = { agentSkillId: validAgentSkill.id, categoryId: "" }
assertInvalid("agents", halfRefLabelSkillBuff, "sourceSkillRef.categoryId: 必填", skillBuffContext)

const crossAgentSkillBuffSource = clone(validSkillBuffAgent)
crossAgentSkillBuffSource.combatBuffs.skillBuffs[0].sourceSkillRef.agentSkillId = "other_agent_skill"
assertInvalid("agents", crossAgentSkillBuffSource, "技能倍率目录不属于当前角色", {
    agentSkills: [
        validAgentSkill,
        { ...clone(validAgentSkill), id: "other_agent_skill", agentId: "other_agent" },
    ],
})

const missingSkillBuffCatalog = clone(validSkillBuffAgent)
missingSkillBuffCatalog.combatBuffs.skillBuffs[0].sourceSkillRef.agentSkillId = "missing_agent_skill"
assertInvalid("agents", missingSkillBuffCatalog, "技能倍率目录不存在", skillBuffContext)

const missingSkillBuffCategory = clone(validSkillBuffAgent)
missingSkillBuffCategory.combatBuffs.skillBuffs[0].sourceSkillRef.categoryId = "missing_category"
assertInvalid("agents", missingSkillBuffCategory, "技能大类不存在", skillBuffContext)

const missingSkillBuffMove = clone(validSkillBuffAgent)
missingSkillBuffMove.combatBuffs.skillBuffs[0].sourceSkillRef.moveId = "missing_move"
assertInvalid("agents", missingSkillBuffMove, "技能招式不存在", skillBuffContext)

const skillBuffSourceWithRow = clone(validSkillBuffAgent)
skillBuffSourceWithRow.combatBuffs.skillBuffs[0].sourceSkillRef.rowId = "hit_1"
assertInvalid("agents", skillBuffSourceWithRow, "不能保存倍率行", skillBuffContext)

const emptySkillBuff = clone(validSkillBuffAgent)
emptySkillBuff.combatBuffs.skillBuffs[0].effects = []
assertInvalid("agents", emptySkillBuff, "至少需要一条有效规则", skillBuffContext)
assertValid("agent-skills", validAgentSkill)
const lumifluxAgentSkill = clone(validAgentSkill)
lumifluxAgentSkill.categories[0].moves[0].damageElement = "lumiflux"
assertValid("agent-skills", lumifluxAgentSkill)
const agentSkillWithTags = clone(validAgentSkill)
agentSkillWithTags.categories[0].moves[0].skillTags = ["dashAttack", "assistAttack"]
assertValid("agent-skills", agentSkillWithTags)
const agentSkillWithUnknownTag = clone(validAgentSkill)
agentSkillWithUnknownTag.categories[0].moves[0].skillTags = ["futureAttack"]
assertInvalid("agent-skills", agentSkillWithUnknownTag, "不是支持的选项")
const agentSkillWithDuplicateTag = clone(validAgentSkill)
agentSkillWithDuplicateTag.categories[0].moves[0].skillTags = ["dashAttack", "dashAttack"]
assertInvalid("agent-skills", agentSkillWithDuplicateTag, "同一招式不能重复标签")
const agentSkillWithoutType = clone(validAgentSkill)
delete agentSkillWithoutType.categories[0].moves[0].skillType
assertInvalid("agent-skills", agentSkillWithoutType, "skillType")
const agentSkillWithSplitType = clone(validAgentSkill)
agentSkillWithSplitType.categories.push({
    ...clone(validAgentSkill.categories[0]),
    id: "second_basic_category",
    moves: [{
        ...clone(validAgentSkill.categories[0].moves[0]),
        id: "second_basic_move",
    }],
})
assertInvalid("agent-skills", agentSkillWithSplitType, "不能拆到多个技能目录")
const agentSkillWithLegacyCategoryIcon = clone(validAgentSkill)
agentSkillWithLegacyCategoryIcon.categories[0].icon = "not-a-maintained-field"
assertValid(
    "agent-skills",
    agentSkillWithLegacyCategoryIcon,
)
assertInvalid("agent-skills", {
    ...validAgentSkill,
    categories: [
        {
            ...validAgentSkill.categories[0],
            levelRange: { min: 1, max: 3, default: 4 },
        },
    ],
}, "默认等级必须在范围内")
assertInvalid("agent-skills", {
    ...validAgentSkill,
    categories: [
        {
            ...validAgentSkill.categories[0],
            moves: [
                {
                    ...validAgentSkill.categories[0].moves[0],
                    rows: [
                        {
                            ...validAgentSkill.categories[0].moves[0].rows[0],
                            values: [100, 110],
                        },
                    ],
                },
            ],
        },
    ],
}, "数量必须等于等级范围长度")
assertInvalid("agent-skills", {
    ...validAgentSkill,
    categories: [
        {
            ...validAgentSkill.categories[0],
            moves: [
                {
                    ...validAgentSkill.categories[0].moves[0],
                    rows: [
                        {
                            ...validAgentSkill.categories[0].moves[0].rows[0],
                            values: [100, "oops", 120],
                        },
                    ],
                },
            ],
        },
    ],
}, "必须是有效数字")
assertValid("wEngines", validWEngine)
assertValid("wEngines", {
    ...validWEngine,
    id: "test_armorer_w_engine",
    specialty: "armorer",
    level60: {
        ...validWEngine.level60,
        atkBase: undefined,
        defBase: 356,
    },
    effect: {
        ...validWEngine.effect,
        requirement: { specialty: "armorer" },
    },
})
assertInvalid("wEngines", {
    ...validWEngine,
    id: "test_conflicting_w_engine",
    specialty: "armorer",
    level60: {
        ...validWEngine.level60,
        defBase: 356,
    },
    effect: {
        ...validWEngine.effect,
        requirement: { specialty: "armorer" },
    },
}, "必须且只能提供一个")
assertValid("wEngines", {
    ...validWEngine,
    effect: {
        name: { zhCN: "无 Buff 测试效果" },
        description: { zhCN: "该音擎暂未建模 Buff 规则。" },
    },
})
const wEngineWithMismatchedRequirement = clone(validWEngine)
wEngineWithMismatchedRequirement.effect.requirement = {
    specialty: "stun",
}
assertInvalid("wEngines", wEngineWithMismatchedRequirement, "必须与音擎适配特性一致")

const wEngineWithModificationValues = clone(validWEngine)
wEngineWithModificationValues.modification = { minLevel: 1, maxLevel: 5, defaultLevel: 1 }
wEngineWithModificationValues.effect.selfBuff.effects[0].modificationValues = {
    value: [20, 22, 24, 26, 28],
}
assertValid("wEngines", wEngineWithModificationValues)

const wEngineWithStackedModificationValues = clone(validWEngine)
wEngineWithStackedModificationValues.effect.selfBuff.effects = [
    {
        type: "stacked",
        stat: "dmgBonus",
        valuePerStack: 5,
        mode: "flat",
        maxStacks: 4,
        defaultStacks: 4,
        modificationValues: {
            valuePerStack: [5, 6, 7, 8, 9],
        },
    },
]
assertValid("wEngines", wEngineWithStackedModificationValues)

const wEngineValuesMissingRanks = clone(wEngineWithModificationValues)
wEngineValuesMissingRanks.effect.selfBuff.effects[0].modificationValues.value = [20, 22, 24]
assertInvalid("wEngines", wEngineValuesMissingRanks, "必须覆盖 1-5")

const wEngineValuesBadNumber = clone(wEngineWithModificationValues)
wEngineValuesBadNumber.effect.selfBuff.effects[0].modificationValues.value = [20, 22, "oops", 26, 28]
assertInvalid("wEngines", wEngineValuesBadNumber, "必须是有效数字")

const wEngineValuesRankOneMismatch = clone(wEngineWithModificationValues)
wEngineValuesRankOneMismatch.effect.selfBuff.effects[0].modificationValues.value[0] = 19
assertInvalid("wEngines", wEngineValuesRankOneMismatch, "1级实际值必须与规则当前数值一致")

const wEngineWithLegacyModificationScaling = clone(validWEngine)
wEngineWithLegacyModificationScaling.effect.selfBuff.effects[0].modificationScaling = {
    value: {
        base: 20,
        step: 2,
        displayValues: [20, 22, 24, 26, 28],
    },
}
assertInvalid("wEngines", wEngineWithLegacyModificationScaling, "旧的改装等级缩放格式已废弃")
assertValid("driveDiscSets", validDriveDiscSet)
assertValid("driveDiscSets", validDriveDiscSetWithSplitFourPiece)
const driveDiscWithImplicitInCombatFourPiece = clone(validDriveDiscSetWithSplitFourPiece)
driveDiscWithImplicitInCombatFourPiece.fourPiece.selfBuff.effects = [
    {
        id: "drive_disc_self_skill_target",
        type: "fixed",
        target: {
            kind: "skill",
            skillTargets: [{ kind: "skillType", skillType: "ultimate" }],
        },
        stat: "dmgBonus",
        value: 20,
        mode: "flat",
    },
]
driveDiscWithImplicitInCombatFourPiece.fourPiece.teamBuff.effects = [
    {
        id: "drive_disc_team_skill_target",
        type: "fixed",
        target: {
            kind: "skill",
            skillTargets: [{ kind: "skillType", skillType: "chain" }],
        },
        stat: "skillMultiplierBonus",
        value: 10,
        mode: "flat",
    },
]
driveDiscWithImplicitInCombatFourPiece.fourPiece.teamBuff.buffModifiers = [
    {
        id: "drive_disc_team_modifier",
        operation: "multiplyResolvedValue",
        factor: 1.2,
        targetBuffIds: ["teammate.buff"],
        targetEffectIds: ["teammate.effect"],
    },
]
assertValid("driveDiscSets", driveDiscWithImplicitInCombatFourPiece)
assertValid("buffs", validBuff)
assertValid("field-buffs", validFieldBuff)
{
    const field = clone(validFieldBuff)
    const team = { specialty: "defense", minimum: 1 }
    field.effects[0].requirement = { team }
    assertValid("field-buffs", field)
    assert.deepEqual(cleanMaintenanceItem("field-buffs", field).effects[0].requirement.team, team)
    for (const minimum of [0, 1.5, 4, "2", undefined]) {
        field.effects[0].requirement.team = { ...team, minimum }
        assertInvalid("field-buffs", field, "requirement.team.minimum")
    }
    field.effects[0].requirement.team = { specialty: "missing", minimum: 1 }
    assertInvalid("field-buffs", field, "requirement.team.specialty")
}
assertValid("boss-buffs", validBossBuff)
assertValid("buffs", {
    ...validBuff,
    id: undefined,
})
assertValid("buffs", {
    ...validBuff,
    sourceType: "boss",
    effects: [
        {
            type: "fixed",
            stat: "enemyDefReduction",
            value: 20,
            mode: "flat",
        },
    ],
})
const defenseIgnoreBuff = {
    ...validBuff,
    effects: [
        {
            id: "effect-defense-ignore",
            type: "fixed",
            stat: "enemyDefIgnore",
            value: 20,
            mode: "flat",
        },
    ],
}
assert.equal(
    cleanMaintenanceItem("combat-buffs", defenseIgnoreBuff).effects[0].stat,
    "enemyDefIgnore",
    "Maintenance save cleanup should preserve defense ignore as a display-distinct stat",
)
const curtainCapBuff = {
    ...validBuff,
    effects: [{
        id: "curtain-cap",
        type: "fixed",
        stat: "stunDmgMultiplierBonusCapAlways",
        value: 110,
        mode: "flat",
        target: { kind: "default" },
    }],
    buffModifiers: [{
        id: "curtain-cap-amplify",
        operation: "multiplyResolvedValue",
        factor: 20 / 11,
        targetBuffIds: [validBuff.id],
        targetEffectIds: ["curtain-cap"],
    }],
}
assertValid("combat-buffs", curtainCapBuff)
const cleanedCurtainCapBuff = cleanMaintenanceItem("combat-buffs", curtainCapBuff)
assert.equal(cleanedCurtainCapBuff.effects[0].stat, "stunDmgMultiplierBonusCapAlways")
assert.equal(cleanedCurtainCapBuff.effects[0].value, 110)
assert.equal(cleanedCurtainCapBuff.buffModifiers[0].factor, 20 / 11)
assert.deepEqual(cleanedCurtainCapBuff.buffModifiers[0].targetEffectIds, ["curtain-cap"])
const disorderStunFloorBuff = {
    ...validBuff,
    effects: [{
        id: "disorder-stun-floor",
        type: "fixed",
        stat: "stunDmgMultiplierBonusFloorAlways",
        value: 35,
        mode: "flat",
        target: { kind: "anomaly", settlementType: "disorder" },
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
    }],
}
assertValid("combat-buffs", disorderStunFloorBuff)
const cleanedDisorderStunFloorBuff = cleanMaintenanceItem("combat-buffs", disorderStunFloorBuff)
assert.equal(cleanedDisorderStunFloorBuff.effects[0].stat, "stunDmgMultiplierBonusFloorAlways")
assert.equal(cleanedDisorderStunFloorBuff.effects[0].value, 35)
assert.deepEqual(cleanedDisorderStunFloorBuff.effects[0].target, { kind: "anomaly", settlementType: "disorder" })
assertInvalid(
    "combat-buffs",
    {
        ...disorderStunFloorBuff,
        effects: [{ ...disorderStunFloorBuff.effects[0], target: { kind: "default" } }],
    },
    "只能用于紊乱结算",
)
assertInvalid(
    "combat-buffs",
    {
        ...disorderStunFloorBuff,
        effects: [{ ...disorderStunFloorBuff.effects[0], target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "basic" }] } }],
    },
    "只能用于紊乱结算",
)
assertInvalid(
    "combat-buffs",
    {
        ...disorderStunFloorBuff,
        effects: [{ ...disorderStunFloorBuff.effects[0], target: { kind: "anomaly", settlementType: "attribute" } }],
    },
    "只能用于紊乱结算",
)
const cleanedElementScopedBuff = cleanMaintenanceItem("combat-buffs", {
    ...validBuff,
    effects: [
        { id: "multi-dmg", type: "fixed", stat: "dmgBonus", value: 20, mode: "flat", appliesTo: { elements: ["physical", "fire"] } },
        { id: "electric-ignore", type: "fixed", stat: "enemyDefIgnore", value: 15, mode: "flat", appliesTo: { elements: ["electric"] } },
    ],
    buffModifiers: [{
        id: "modifier",
        operation: "multiplyResolvedValue",
        factor: 2,
        targetBuffIds: [validBuff.id],
        targetEffectIds: ["multi-dmg"],
    }],
})
assert.deepEqual(cleanedElementScopedBuff.effects.map(rule => rule.stat), ["physicalDmg", "fireDmg", "electricDefIgnore"])
assert.ok(cleanedElementScopedBuff.effects.every(rule => rule.appliesTo === undefined))
assert.deepEqual(cleanedElementScopedBuff.buffModifiers[0].targetEffectIds, ["multi-dmg_physicalDmg", "multi-dmg_fireDmg"])
assertValid("combat-buffs", cleanedElementScopedBuff)
const cleanedLegacySkillModifier = cleanMaintenanceItem("combat-buffs", {
    ...validBuff,
    effects: [{
        id: "legacy-skill-modifier",
        type: "damageModifier",
        kind: "directDamageBonus",
        value: 0.2,
        valueUnit: "decimal",
        appliesTo: {
            skillTargets: [{ kind: "skillType", skillType: "ultimate" }],
        },
    }],
})
assert.equal(cleanedLegacySkillModifier.effects[0].type, "fixed")
assert.equal(cleanedLegacySkillModifier.effects[0].stat, "dmgBonus")
assert.equal(cleanedLegacySkillModifier.effects[0].value, 20)
assert.deepEqual(cleanedLegacySkillModifier.effects[0].target, {
    kind: "skill",
    skillTargets: [{ kind: "skillType", skillType: "ultimate" }],
})
assertValid("combat-buffs", cleanedLegacySkillModifier)
assert.equal(
    cleanMaintenanceItem("combat-buffs", {
        ...defenseIgnoreBuff,
        effects: [],
        stats: [
            {
                stat: "enemyDefIgnore",
                value: 20,
                mode: "flat",
            },
        ],
    }).stats[0].stat,
    "enemyDefIgnore",
    "Legacy stat cleanup should preserve defense ignore as a display-distinct stat",
)
assertValid("buffs", {
    ...validBuff,
    sourceType: "boss",
    effects: [
        {
            type: "fixed",
            stat: "enemyDefIgnore",
            value: 20,
            mode: "flat",
        },
    ],
})
assertValid("buffs", {
    ...validBuff,
    sourceType: "boss",
    effects: [
        {
            type: "fixed",
            stat: "enemyPhysicalResReduction",
            value: 20,
            mode: "flat",
        },
    ],
})
assert.equal(
    cleanMaintenanceItem("field-buffs", {
        ...validFieldBuff,
        sourcePeriod: undefined,
    }).sourcePeriod.zhCN,
    "3.0版本第三期",
)
assert.equal(
    cleanMaintenanceItem("field-buffs", {
        ...validFieldBuff,
        id: "existing_field_id",
    }).id,
    "existing_field_id",
    "Existing Field Buff ids should be preserved on save",
)
{
    const cleanedFieldBuff = cleanMaintenanceItem("field-buffs", {
        ...validFieldBuff,
        id: "hand_edited_wrong_id",
        _maintenanceOriginalId: "existing_field_id",
    }, { originalId: "existing_field_id" })
    assert.equal(cleanedFieldBuff.id, "existing_field_id")
    assert.equal(
        Object.hasOwn(cleanedFieldBuff, "_maintenanceOriginalId"),
        false,
        "Internal maintenance id hints should not be persisted",
    )
}
assert.equal(
    cleanMaintenanceItem("field-buffs", {
        ...validFieldBuff,
        id: undefined,
        name: { zhCN: "stage buff" },
    }).id,
    "field.critical_assault.v3_0.p3.stage_buff",
    "Missing Field Buff ids should be generated from period and name",
)
{
    const cleanedFieldBuff = cleanMaintenanceItem("field-buffs", {
        ...validFieldBuff,
        source: { zhCN: "管理员乱填" },
        sourcePeriod: { zhCN: "管理员乱填" },
        period: {
            ...validFieldBuff.period,
            phaseName: { zhCN: "管理员乱填" },
        },
    })
    assert.equal(cleanedFieldBuff.source.zhCN, "危局强袭战")
    assert.equal(cleanedFieldBuff.period.phaseName.zhCN, "第三期")
    assert.equal(cleanedFieldBuff.sourcePeriod.zhCN, "3.0版本第三期")
}
assertInvalid("field-buffs", {
    ...validFieldBuff,
    period: {
        ...validFieldBuff.period,
        modeId: "free_text_mode",
    },
}, "period.modeId")
assertInvalid("field-buffs", {
    ...validFieldBuff,
    period: {
        ...validFieldBuff.period,
        gameVersion: "",
    },
}, "period.gameVersion")
assertValid("field-buffs", {
    ...validFieldBuff,
    period: {
        ...validFieldBuff.period,
        gameVersion: "3.4",
    },
})
assertInvalid("field-buffs", {
    ...validFieldBuff,
    period: {
        ...validFieldBuff.period,
        gameVersion: "3.5",
    },
}, "period.gameVersion")
assertInvalid("field-buffs", {
    ...validFieldBuff,
    period: {
        ...validFieldBuff.period,
        phaseNo: "",
    },
}, "period.phaseNo")
assertInvalid("field-buffs", {
    ...validFieldBuff,
    period: {
        ...validFieldBuff.period,
        phaseNo: 5,
        phaseName: { zhCN: "第五期" },
    },
}, "period.phaseNo")
assertInvalid("field-buffs", {
    ...validFieldBuff,
    period: {
        ...validFieldBuff.period,
        phaseName: { zhCN: "" },
    },
}, "period.phaseName.zhCN")
assertInvalid("field-buffs", {
    ...validFieldBuff,
    scope: "outOfCombat",
}, "不是支持的选项")
assertInvalid("boss-buffs", {
    ...validBossBuff,
    bossName: { zhCN: "" },
}, "中文名必填")
assertInvalid("boss-buffs", {
    ...validBossBuff,
    effects: [],
}, "至少需要一条")
assertInvalid("buffs", {
    ...validBuff,
    scope: "outOfCombat",
    effects: [
        {
            type: "fixed",
            stat: "enemyDefReduction",
            value: 20,
            mode: "flat",
        },
    ],
}, "敌方目标属性只能用于局内")
assertInvalid("buffs", {
    ...validBuff,
    scope: "outOfCombat",
    effects: [
        {
            type: "fixed",
            stat: "enemyResReduction",
            value: 20,
            mode: "flat",
        },
    ],
}, "敌方目标属性只能用于局内")

assertInvalid("agents", { ...validAgent, id: "" }, "id: 必填")
assertInvalid("agents", { ...validAgent, id: "Bad ID" }, "只能使用小写字母")
assertInvalid("agents", { ...validAgent, name: { zhCN: "未命名" } }, "保存前请把")
assertInvalid("agents", { ...validAgent, rarity: "SS" }, "rarity")
assertInvalid("agents", {
    ...validAgent,
    preferredDriveDiscs: {
        mainStatLimits: {
            4: ["not_a_stat"],
        },
    },
}, "preferredDriveDiscs.mainStatLimits.4")
assertInvalid("agents", {
    ...validAgent,
    level60: {
        ...validAgent.level60,
        atkBase: 0,
    },
}, "level60.atkBase")
assertInvalid("agents", {
    ...validAgent,
    combatBuffs: {
        ...validAgent.combatBuffs,
        cinemaBuffs: [
            {
                cinemaLevel: 0,
                cinemaName: { zhCN: "错误影画" },
                description: { zhCN: "错误影画 Buff 描述" },
                scope: "inCombat",
                effects: [
                    {
                        type: "fixed",
                        stat: "atkFlat",
                        value: 100,
                        mode: "flat",
                    },
                ],
            },
        ],
    },
}, "影画序号必须是 1 到 6")
assertInvalid("agents", {
    ...validAgent,
    combatBuffs: {
        ...validAgent.combatBuffs,
        cinemaBuffs: [
            {
                cinemaLevel: 1,
                cinemaName: { zhCN: "影画一" },
                description: { zhCN: "影画一 Buff 描述" },
                scope: "inCombat",
                effects: [
                    {
                        type: "fixed",
                        stat: "atkFlat",
                        value: 100,
                        mode: "flat",
                    },
                ],
            },
            {
                cinemaLevel: 1,
                cinemaName: { zhCN: "影画一重复" },
                description: { zhCN: "影画一重复 Buff 描述" },
                scope: "inCombat",
                effects: [
                    {
                        type: "fixed",
                        stat: "atkFlat",
                        value: 100,
                        mode: "flat",
                    },
                ],
            },
        ],
    },
}, "同一角色不能重复录入同一影画")
assertInvalid("agents", {
    ...validAgent,
    combatBuffs: {
        ...validAgent.combatBuffs,
        cinemaBuffs: [
            {
                cinemaLevel: 1,
                cinemaName: { zhCN: "缺少基准" },
                description: { zhCN: "缺少基准 Buff 描述" },
                scope: "inCombat",
                effects: [
                    {
                        type: "fixed",
                        stat: "atkPct",
                        value: 10,
                        mode: "pct",
                    },
                ],
            },
        ],
    },
}, "必须填写基准")
assertInvalid("agents", validAgent, "重复 ID", {
    items: [{ id: validAgent.id }],
})
assertValid("agents", validAgent, {
    items: [{ id: validAgent.id }],
    currentId: validAgent.id,
})

const missingAdvanced = clone(validWEngine)
missingAdvanced.level60.advancedStat = null
assertInvalid("wEngines", missingAdvanced, "高级属性必填")

const wEngineWithoutBuffRules = clone(validWEngine)
wEngineWithoutBuffRules.effect.selfBuff.effects = []
assertValid("wEngines", wEngineWithoutBuffRules)

assertValid("driveDiscSets", validDriveDiscSet)

const brokenFourPiece = {
    ...validDriveDiscSet,
    fourPiece: {
        effects: [],
    },
}
assertInvalid("driveDiscSets", brokenFourPiece, "中文效果文案")

const missingDriveDiscSelfBasis = clone(validDriveDiscSetWithSplitFourPiece)
delete missingDriveDiscSelfBasis.fourPiece.selfBuff.effects[0].basis
assertInvalid("driveDiscSets", missingDriveDiscSelfBasis, "必须填写基准")

const badCoverage = {
    ...validBuff,
    effects: [{ ...validBuff.effects[0], coverage: { default: 1.5, min: 0, max: 1, step: 0.1 } }],
}
assertInvalid("buffs", badCoverage, "覆盖率必须在 0 到 1")
assertInvalid("buffs", {
    ...validBuff,
    scope: "outOfCombat",
    effects: [{ ...validBuff.effects[0], coverage: { default: 0.5, min: 0, max: 1, step: 0.1 } }],
}, "只有局内 Buff 增幅可以配置覆盖率")

const emptyBuffRules = {
    ...validBuff,
    effects: [],
}
assertInvalid("buffs", emptyBuffRules, "至少需要一条")

assertInvalid("buffs", {
    ...validBuff,
    id: "Bad ID",
}, "只能使用小写字母")

const badDerived = {
    ...validBuff,
    effects: [
        {
            type: "derived",
            stat: "atkFlat",
            mode: "flat",
            sourceLabel: { zhCN: "来源攻击力" },
            defaultSourceValue: 3000,
            ratio: 0,
        },
    ],
}
assertInvalid("buffs", badDerived, "转换比例不能为 0")

const badStacked = {
    ...validBuff,
    effects: [
        {
            type: "stacked",
            stat: "atkPct",
            mode: "pct",
            valuePerStack: 5,
            maxStacks: 3,
            defaultStacks: 4,
        },
    ],
}
assertInvalid("buffs", badStacked, "默认层数")

const activationStacked = {
    ...validBuff,
    effects: [
        {
            id: "activation-threshold",
            type: "stacked",
            stat: "iceResIgnore",
            mode: "flat",
            valuePerStack: 0,
            value: 20,
            maxStacks: 2,
            defaultStacks: 2,
            activationStacks: 2,
            modificationValues: {
                value: [20, 23, 26, 29, 32],
            },
        },
    ],
}
assertValid("buffs", activationStacked)
assertValid("buffs", {
    ...activationStacked,
    effects: [{ ...activationStacked.effects[0], activationStacks: 0 }],
})
assertInvalid("buffs", {
    ...activationStacked,
    effects: [{ ...activationStacked.effects[0], activationStacks: 3 }],
}, "激活层数")
assertInvalid("buffs", {
    ...activationStacked,
    effects: [{ ...activationStacked.effects[0], activationStacks: 1.5 }],
}, "激活层数")

const badSharedStackGroup = {
    ...validBuff,
    effects: [
        {
            id: "stack-a",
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
            id: "stack-b",
            type: "stacked",
            stat: "etherSheerDmg",
            mode: "flat",
            valuePerStack: 10,
            maxStacks: 3,
            defaultStacks: 2,
            stackGroup: "qingming_companion",
            stackLabel: { zhCN: "青溟同行层数" },
        },
    ],
}
assertInvalid("buffs", badSharedStackGroup, "共享层数组")

const validFormula = {
    ...validBuff,
    effects: [
        {
            type: "formula",
            stat: "dmgBonus",
            mode: "flat",
            source: {
                variable: "x",
                label: { zhCN: "照的初始最大生命值" },
                defaultValue: 27000,
                min: 15000,
                max: 27000,
            },
            formula: {
                expression: "clamp(floor((x - 15000) / 400) + 10, 10, 40)",
                valueUnit: "storedPercent",
            },
        },
    ],
}
assertValid("buffs", validFormula)

const badFormula = clone(validFormula)
badFormula.effects[0].formula.expression = "window.x"
assertInvalid("buffs", badFormula, "公式无效")

const badFormulaUnknownFunction = clone(validFormula)
badFormulaUnknownFunction.effects[0].formula.expression = "sqrt(x)"
assertInvalid("buffs", badFormulaUnknownFunction, "公式无效")

const badFormulaUnknownVariable = clone(validFormula)
badFormulaUnknownVariable.effects[0].formula.expression = "y + 1"
assertInvalid("buffs", badFormulaUnknownVariable, "公式无效")

const badFormulaEmpty = clone(validFormula)
badFormulaEmpty.effects[0].formula.expression = ""
assertInvalid("buffs", badFormulaEmpty, "公式必填")

const badFormulaInfinite = clone(validFormula)
badFormulaInfinite.effects[0].formula.expression = "1 / 0"
assertInvalid("buffs", badFormulaInfinite, "公式无效")

const badFormulaDefault = clone(validFormula)
badFormulaDefault.effects[0].source.defaultValue = 30000
assertInvalid("buffs", badFormulaDefault, "不能高于上限")

const missingWEngineBasis = clone(validWEngine)
missingWEngineBasis.effect.selfBuff.effects = [
    {
        type: "fixed",
        stat: "atkPct",
        value: 10,
        mode: "pct",
    },
]
assertInvalid("wEngines", missingWEngineBasis, "必须填写基准")

const teamWEngineAtkPercent = clone(validWEngine)
teamWEngineAtkPercent.effect.selfBuff = null
teamWEngineAtkPercent.effect.teamBuff = {
    scope: "inCombat",
    effects: [
        {
            type: "fixed",
            stat: "atkPct",
            value: 10,
            mode: "pct",
        },
    ],
}
assertValid("wEngines", teamWEngineAtkPercent)

const validTeammateBuff = {
    teammate: {
        id: "test_teammate",
        name: { zhCN: "测试队友" },
        attribute: "physical",
        specialty: "support",
    },
    buff: {
        id: "test_teammate_buff",
        source: { zhCN: "核心被动" },
        scope: "inCombat",
        effects: [
            {
                type: "fixed",
                stat: "atkFlat",
                value: 100,
                mode: "flat",
            },
        ],
    },
}
assertValid("teammate-buffs", validTeammateBuff)
{
    const target = (anomalyEffects, settlementTypes = ["turbulence"]) => {
        const item = structuredClone(validTeammateBuff)
        Object.assign(item.buff.effects[0], {
            stat: "enemyDefIgnore",
            target: { kind: "anomaly", settlementTypes, anomalyEffects },
        })
        return item
    }
    const attribute = [{ id: "wind_corrosion", settlementType: "attribute", element: "wind" }]
    const turbulence = ["burn", "frost_frozen", "custom_ice"].map(id => ({ id, settlementType: "turbulence" }))
    turbulence.push({ id: "bad_wind", settlementType: "turbulence", element: "wind" })
    for (const context of [
        { effects: [...attribute, ...turbulence] },
        { anomalyEffects: attribute, turbulenceEffects: turbulence.map(({ settlementType, ...item }) => item) },
    ]) {
        assertInvalid("teammate-buffs", target(["wind_corrosion"]), "target.anomalyEffects", context)
        assertInvalid("teammate-buffs", target(["burn", "bad_wind"]), "target.anomalyEffects[1]", context)
        assertInvalid("teammate-buffs", target(["shock"]), "target.anomalyEffects", context)
        assertValid("teammate-buffs", target(["burn", "frost_frozen", "custom_ice"]), context)
        assertValid("teammate-buffs", target([]), context)
        for (const types of [["attribute"], ["release"], ["attribute", "turbulence"]]) {
            assertValid("teammate-buffs", target(["wind_corrosion"], types), context)
        }
    }
    assertValid("teammate-buffs", target(["frost_frozen"]))
}
assertValid("teammate-buffs", { ...validTeammateBuff, buff: { ...validTeammateBuff.buff, abilityType: "corePassive" } })
assertInvalid("teammate-buffs", { ...validTeammateBuff, buff: { ...validTeammateBuff.buff, abilityType: "unknown" } }, "buff.abilityType")
for (const cinemaLevel of [0, 1, 6]) {
    assertValid("teammate-buffs", { ...validTeammateBuff, buff: { ...validTeammateBuff.buff, cinemaLevel } })
}
for (const cinemaLevel of [-1, 1.5, 7, "二"]) {
    assertInvalid("teammate-buffs", { ...validTeammateBuff, buff: { ...validTeammateBuff.buff, cinemaLevel } }, "buff.cinemaLevel")
}
assertInvalid("teammate-buffs", {
    ...validTeammateBuff,
    teammate: { ...validTeammateBuff.teammate, attribute: "" },
}, "teammate.attribute")
assertInvalid("teammate-buffs", {
    ...validTeammateBuff,
    teammate: { ...validTeammateBuff.teammate, specialty: "healer" },
}, "teammate.specialty")
assertValid("teammate-buffs", {
    ...validTeammateBuff,
    teammate: {
        ...validTeammateBuff.teammate,
        images: {
            icon: "/assets/agents/lucy.png",
            source: "https://wiki.biligame.com/zzz/%E8%A7%92%E8%89%B2%E5%9B%BE%E9%89%B4",
        },
    },
})
assertInvalid("teammate-buffs", {
    ...validTeammateBuff,
    teammate: {
        ...validTeammateBuff.teammate,
        images: {
            icon: "assets/agents/lucy.png",
            source: "wiki.biligame.com/zzz",
        },
    },
}, "图片路径必须是")
assertValid("teammate-buffs", {
    ...validTeammateBuff,
    buff: {
        ...validTeammateBuff.buff,
        id: undefined,
    },
})
assertInvalid("teammate-buffs", {
    ...validTeammateBuff,
    buff: {
        ...validTeammateBuff.buff,
        id: "Bad ID",
    },
}, "只能使用小写字母")
assertInvalid("teammate-buffs", {
    ...validTeammateBuff,
    buff: {
        ...validTeammateBuff.buff,
        source: { zhCN: "" },
    },
}, "buff.source.zhCN")

const runtimeParameterizedTeammateBuff = {
    ...validTeammateBuff,
    buff: {
        ...validTeammateBuff.buff,
        runtimeParameters: [{
            id: "anomalyAgentCount",
            kind: "enum",
            values: [1, 2, 3],
            defaultValue: 3,
        }],
        effects: [{
            id: "runtime_parameter_effect",
            type: "fixed",
            target: { kind: "default" },
            stat: "alienationCoefficientBonus",
            value: 10,
            mode: "flat",
            requirement: {
                runtimeParameter: { id: "anomalyAgentCount", oneOf: [3] },
            },
        }],
    },
}
assertValid("teammate-buffs", runtimeParameterizedTeammateBuff)
assertInvalid("teammate-buffs", {
    ...runtimeParameterizedTeammateBuff,
    buff: {
        ...runtimeParameterizedTeammateBuff.buff,
        runtimeParameters: [{
            id: "anomalyAgentCount",
            kind: "enum",
            values: [1, 2, 3],
            defaultValue: 4,
        }],
    },
}, "默认值必须属于可选值")
assertInvalid("teammate-buffs", {
    ...runtimeParameterizedTeammateBuff,
    buff: {
        ...runtimeParameterizedTeammateBuff.buff,
        effects: [{
            ...runtimeParameterizedTeammateBuff.buff.effects[0],
            requirement: { runtimeParameter: { id: "missingParameter", oneOf: [3] } },
        }],
    },
}, "引用的 Buff 运行时参数不存在")

const excludedSpecialtyTeammateBuff = {
    ...validTeammateBuff,
    buff: {
        ...validTeammateBuff.buff,
        effects: [{
            id: "excluded-specialty-effect",
            type: "fixed",
            stat: "critDmg",
            value: 11,
            mode: "flat",
            requirement: { excludedSpecialties: ["armorer"] },
        }],
    },
}
assertValid("teammate-buffs", excludedSpecialtyTeammateBuff)
assertInvalid("teammate-buffs", {
    ...excludedSpecialtyTeammateBuff,
    buff: {
        ...excludedSpecialtyTeammateBuff.buff,
        effects: [{
            ...excludedSpecialtyTeammateBuff.buff.effects[0],
            requirement: { excludedSpecialties: "armorer" },
        }],
    },
}, "排除特性必须是数组")
assertInvalid("teammate-buffs", {
    ...excludedSpecialtyTeammateBuff,
    buff: {
        ...excludedSpecialtyTeammateBuff.buff,
        effects: [{
            ...excludedSpecialtyTeammateBuff.buff.effects[0],
            requirement: { excludedSpecialties: ["future"] },
        }],
    },
}, "不是支持的选项")
assertInvalid("teammate-buffs", {
    ...excludedSpecialtyTeammateBuff,
    buff: {
        ...excludedSpecialtyTeammateBuff.buff,
        effects: [{
            ...excludedSpecialtyTeammateBuff.buff.effects[0],
            requirement: { excludedSpecialties: ["armorer", "armorer"] },
        }],
    },
}, "排除特性不能重复")
assertInvalid("teammate-buffs", {
    ...excludedSpecialtyTeammateBuff,
    buff: {
        ...excludedSpecialtyTeammateBuff.buff,
        effects: [{
            ...excludedSpecialtyTeammateBuff.buff.effects[0],
            requirement: { specialty: "armorer", excludedSpecialties: ["armorer"] },
        }],
    },
}, "正向要求特性不能同时出现在排除特性中")

const validAnomalyEffect = {
    id: "test_assault",
    maintenanceType: "anomaly",
    settlementType: "attribute",
    label: { zhCN: "测试强击" },
    element: "physical",
    baseMultiplier: 7.13,
    defaultProcCount: 1,
}
assertValid("anomaly-effects", validAnomalyEffect)
assertInvalid("anomaly-effects", {
    ...validAnomalyEffect,
    label: { zhCN: "" },
}, "label.zhCN")
assertInvalid("anomaly-effects", {
    ...validAnomalyEffect,
    element: "honed_edge",
}, "element")
assertInvalid("anomaly-effects", {
    ...validAnomalyEffect,
    element: "frost",
}, "element")
assertInvalid("anomaly-effects", {
    ...validAnomalyEffect,
    element: "lumiflux",
}, "element")
assertInvalid("anomaly-effects", {
    ...validAnomalyEffect,
    baseMultiplier: -1,
}, "不能小于 0")
assertInvalid("anomaly-effects", validAnomalyEffect, "重复", {
    items: [validAnomalyEffect],
})

const validDisorderEffect = {
    id: "test_burn",
    maintenanceType: "disorder",
    settlementType: "disorder",
    label: { zhCN: "测试灼烧紊乱" },
    element: "fire",
    fixedMultiplier: 4.5,
    tickMultiplier: 0.5,
    tickIntervalSeconds: 0.5,
    defaultDurationSeconds: 10,
}
assertValid("anomaly-effects", validDisorderEffect)
assertInvalid("anomaly-effects", {
    ...validDisorderEffect,
    tickIntervalSeconds: 0,
}, "跳间隔必须大于 0")

const validCalculationContext = {
    agentSkills: [validAgentSkill],
    anomalyEffects: [validAnomalyEffect],
    disorderEffects: [validDisorderEffect],
    effects: [validAnomalyEffect, validDisorderEffect],
}
const validDefaultCalculationConfig = {
    mode: "custom",
    name: { zhCN: "测试默认循环" },
    selectedEventId: "direct-1",
    events: [
        {
            id: "direct-1",
            kind: "direct",
            count: 2,
            stunned: true,
            critMode: "expected",
            skillRef: {
                agentSkillId: "test_agent_skill",
                categoryId: "basic",
                moveId: "normal",
                rowId: "hit_1",
            },
        },
        {
            id: "anomaly-1",
            kind: "anomaly",
            settlementType: "attribute",
            anomalyEffect: "test_assault",
            procCount: 1,
            count: 1,
            stunned: false,
        },
        {
            id: "disorder-1",
            kind: "anomaly",
            settlementType: "disorder",
            anomalyEffect: "test_burn",
            elapsedSeconds: 0,
            durationSeconds: 10,
            count: 1,
            stunned: true,
        },
    ],
}
assertValid("agents", {
    ...validAgent,
    defaultCalculationConfig: validDefaultCalculationConfig,
}, validCalculationContext)

const lumifluxManualDirectEvent = {
    id: "lumiflux-direct",
    kind: "direct",
    count: 1,
    stunned: true,
    critMode: "expected",
    skillMultiplier: 100,
    damageElement: "lumiflux",
}
const lumifluxManualDirectAgent = {
    ...validAgent,
    attribute: "lumiflux",
    damageElement: "lumiflux",
    specialty: "anomaly",
    defaultCalculationConfig: {
        mode: "custom",
        name: { zhCN: "流明直伤" },
        selectedEventId: lumifluxManualDirectEvent.id,
        events: [lumifluxManualDirectEvent],
    },
}
assertValid("agents", lumifluxManualDirectAgent, validCalculationContext)
assert.equal(
    cleanMaintenanceItem("agents", lumifluxManualDirectAgent).defaultCalculationConfig.events[0].damageElement,
    "lumiflux",
)
assertInvalid("agents", {
    ...lumifluxManualDirectAgent,
    defaultCalculationConfig: {
        ...lumifluxManualDirectAgent.defaultCalculationConfig,
        events: [{ ...lumifluxManualDirectEvent, kind: "sheer" }],
    },
}, "不是支持的选项", validCalculationContext)

const validReleaseProfile = {
    id: "test-release-profile",
    name: { zhCN: "测试异放方案" },
    default: true,
    supportedElements: ["physical"],
    resultMode: "fixedAnomalyMultiplier",
    expression: {
        op: "multiply",
        args: [
            { kind: "triggerStat", panel: "outOfCombat", stat: "anomalyMastery", unit: "raw", whiteBoxRole: "conversionSource" },
            { kind: "constant", value: 5, unit: "percent" },
            { kind: "condition", condition: "stunned", whenTrue: 1.5, whenFalse: 1, unit: "decimal" },
        ],
    },
}
const validReleaseEvent = {
    id: "release-1",
    kind: "anomaly",
    settlementType: "release",
    anomalyEffect: "test_assault",
    triggerActorRef: { agentId: validAgent.id, profileId: validReleaseProfile.id },
    anomalySource: { actorRef: { agentId: validAgent.id } },
    count: 1,
    stunned: true,
}
const validReleaseAgent = {
    ...validAgent,
    anomalyReleaseProfiles: [validReleaseProfile],
    defaultCalculationConfig: {
        mode: "anomaly",
        selectedEventId: validReleaseEvent.id,
        events: [validReleaseEvent],
    },
}
assertValid("agents", validReleaseAgent, validCalculationContext)
for (const field of ["minimumCinemaLevel", "minCinemaLevel"]) {
    const gated = structuredClone(validReleaseAgent)
    gated.anomalyReleaseProfiles[0][field] = 6
    assertInvalid("agents", gated, "仅在6影及以上开放", validCalculationContext)
    const cleaned = cleanMaintenanceItem("agents", gated)
    assert.equal(cleaned.anomalyReleaseProfiles[0].minimumCinemaLevel, 6)
    assert.equal(cleaned.anomalyReleaseProfiles[0].minCinemaLevel, undefined)
    assertInvalid("agents", cleaned, "仅在6影及以上开放", validCalculationContext)
    gated.defaultCalculationConfig.events = [{ id: "base", kind: "direct", skillMultiplier: 100, count: 1, stunned: true }]
    gated.defaultCalculationConfig.selectedEventId = "base"
    gated.defaultCalculationConfig.variants = [{ cinemaLevel: 6, mode: "anomaly", events: [validReleaseEvent], selectedEventId: validReleaseEvent.id }]
    assertValid("agents", gated, validCalculationContext)
    for (const invalidLevel of [-1, 7, 1.5, null, "bad"]) {
        gated.anomalyReleaseProfiles[0][field] = invalidLevel
        assertInvalid("agents", gated, field, validCalculationContext)
    }
}
const conflictingReleaseAgent = structuredClone(validReleaseAgent)
Object.assign(conflictingReleaseAgent.anomalyReleaseProfiles[0], { minimumCinemaLevel: 0, minCinemaLevel: 6 })
for (const draft of [conflictingReleaseAgent, cleanMaintenanceItem("agents", conflictingReleaseAgent)]) {
    assertInvalid("agents", draft, "冲突", validCalculationContext)
}
const cinemaReleaseAgent = structuredClone(validReleaseAgent)
const cinemaConstant = cinemaReleaseAgent.anomalyReleaseProfiles[0].expression.args[1]
cinemaConstant.cinemaValues = [25, 25, 35, 35, 35, 35, 35]
assertValid("agents", cinemaReleaseAgent, validCalculationContext)
assert.deepEqual(cleanMaintenanceItem("agents", cinemaReleaseAgent).anomalyReleaseProfiles[0].expression, cinemaReleaseAgent.anomalyReleaseProfiles[0].expression)
for (const invalidValues of [[25], null, [25, 25, 35, 35, 35, 35, null], [25, 25, 35, 35, 35, 35, Infinity], [25, 25, 35, 35, 35, 35, "35"]]) {
    cinemaConstant.cinemaValues = invalidValues
    assertInvalid("agents", cinemaReleaseAgent, "cinemaValues", validCalculationContext)
}
const cleanedReleaseAgent = cleanMaintenanceItem("agents", validReleaseAgent)
assert.deepEqual(cleanedReleaseAgent.defaultCalculationConfig.events[0], validReleaseEvent)
for (const critMode of ["expected", "crit", "nonCrit"]) {
    const withCrit = { ...validReleaseAgent, defaultCalculationConfig: {
        ...validReleaseAgent.defaultCalculationConfig, events: [{ ...validReleaseEvent, critMode }],
    } }
    assertValid("agents", withCrit, validCalculationContext)
    assert.equal(cleanMaintenanceItem("agents", withCrit).defaultCalculationConfig.events[0].critMode, critMode)
}
assertInvalid("agents", { ...validReleaseAgent, defaultCalculationConfig: {
    ...validReleaseAgent.defaultCalculationConfig, events: [{ ...validReleaseEvent, critMode: "sharpCrit" }],
} }, "critMode", validCalculationContext)
assert.equal(cleanedReleaseAgent.anomalyReleaseProfiles[0].expression.args[0].whiteBoxRole, "conversionSource")
assert.equal(cleanedReleaseAgent.defaultCalculationConfig.events[0].anomalyVariant, undefined)
assert.equal(cleanedReleaseAgent.defaultCalculationConfig.events[0].procCount, undefined)
const cleanedLegacyReleaseAgent = cleanMaintenanceItem("agents", {
    ...validReleaseAgent,
    defaultCalculationConfig: {
        ...validReleaseAgent.defaultCalculationConfig,
        events: [{
            id: "legacy-release",
            kind: "anomaly",
            settlementType: "attribute",
            anomalyEffect: "test_assault",
            anomalyVariant: "release",
            procCount: 12,
            count: 1,
            stunned: false,
        }],
        selectedEventId: "legacy-release",
    },
})
assert.deepEqual(cleanedLegacyReleaseAgent.defaultCalculationConfig.events[0], {
    id: "legacy-release",
    kind: "anomaly",
    count: 1,
    stunned: false,
    settlementType: "release",
    anomalyEffect: "test_assault",
    triggerActorRef: { agentId: validAgent.id, profileId: validReleaseProfile.id },
    anomalySource: { actorRef: { agentId: validAgent.id } },
})
assertInvalid("agents", {
    ...validReleaseAgent,
    anomalyReleaseProfiles: [{
        ...validReleaseProfile,
        expression: { kind: "constant", value: 5, unit: "decimal" },
    }],
}, "必须且只能标记一个转换数据来源", validCalculationContext)
assertInvalid("agents", {
    ...validReleaseAgent,
    anomalyReleaseProfiles: [{
        ...validReleaseProfile,
        expression: { kind: "triggerStat", panel: "outOfCombat", stat: "critRate", unit: "auto" },
    }],
}, "unit 必须显式使用 raw、percent 或 decimal", validCalculationContext)
assertInvalid("agents", {
    ...validReleaseAgent,
    defaultCalculationConfig: {
        ...validReleaseAgent.defaultCalculationConfig,
        events: [{ ...validReleaseEvent, triggerActorRef: { ...validReleaseEvent.triggerActorRef, agentId: "other_agent" } }],
    },
}, "异放触发者必须是当前角色", validCalculationContext)
assertInvalid("agents", {
    ...validReleaseAgent,
    defaultCalculationConfig: {
        ...validReleaseAgent.defaultCalculationConfig,
        events: [{ ...validReleaseEvent, triggerActorRef: { ...validReleaseEvent.triggerActorRef, profileId: "missing" } }],
    },
}, "异放倍率方案不存在", validCalculationContext)
assertInvalid("agents", {
    ...validReleaseAgent,
    defaultCalculationConfig: {
        ...validReleaseAgent.defaultCalculationConfig,
        events: [{ ...validReleaseEvent, anomalySource: { actorRef: { agentId: "other_agent" } } }],
    },
}, "必须提供冻结快照", validCalculationContext)
assertInvalid("agents", {
    ...validReleaseAgent,
    defaultCalculationConfig: {
        ...validReleaseAgent.defaultCalculationConfig,
        events: [{
            ...validReleaseEvent,
            anomalySource: {
                actorRef: { agentId: "other_agent" },
                snapshot: { agentId: "wrong_agent", panel: {}, outOfCombatPanel: {}, buffTotals: {} },
            },
        }],
    },
}, "冻结快照与原异常施加者不一致", validCalculationContext)
assertInvalid("agents", {
    ...validReleaseAgent,
    defaultCalculationConfig: {
        ...validReleaseAgent.defaultCalculationConfig,
        events: [{ ...validReleaseEvent, anomalyVariant: "release" }],
    },
}, "异放不能保存为异常形态", validCalculationContext)

const validLuminescenceEvent = {
    id: "luminescence-1",
    kind: "anomaly",
    settlementType: "luminescence",
    triggerActorRef: { agentId: validAgent.id },
    teammateAttack: 2800,
    luminescenceDamageSharePct: 50,
}
function luminescenceAgentWithEvent(event) {
    return {
        ...validAgent,
        defaultCalculationConfig: {
            mode: "anomaly",
            selectedEventId: event.id,
            events: [event],
        },
    }
}
assertValid("agents", luminescenceAgentWithEvent(validLuminescenceEvent), validCalculationContext)
const cleanedLegacyLuminescenceAgent = cleanMaintenanceItem("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    count: 3,
    stunned: true,
    moveRef: { moveId: "basic_vertical_rainbow" },
    records: [{ kind: "normal", T: 3150, k: 1.25, B: 7.13, sourceElement: "physical" }],
    resistanceMode: "sourceElement",
    referenceAnomalyProficiency: 642,
    referenceLuminescenceDamageMultiplier: 1.51,
}))
assert.deepEqual(cleanedLegacyLuminescenceAgent.defaultCalculationConfig.events[0], {
    id: validLuminescenceEvent.id,
    kind: "anomaly",
    settlementType: "luminescence",
    triggerActorRef: { agentId: validAgent.id },
    teammateAttack: 2800,
    luminescenceDamageSharePct: 50,
})
const legacyLuminescenceWithoutNewField = {
    ...validLuminescenceEvent,
    teammateAttack: undefined,
    records: [{ kind: "normal", T: 3150, k: 1.25, B: 7.13 }],
}
delete legacyLuminescenceWithoutNewField.luminescenceDamageSharePct
const cleanedLegacyLuminescenceWithoutNewField = cleanMaintenanceItem(
    "agents",
    luminescenceAgentWithEvent(legacyLuminescenceWithoutNewField),
)
assert.equal(cleanedLegacyLuminescenceWithoutNewField.defaultCalculationConfig.events[0].teammateAttack, 3150)
assert.equal(cleanedLegacyLuminescenceWithoutNewField.defaultCalculationConfig.events[0].luminescenceDamageSharePct, 50)
assert.equal("referenceAnomalyProficiency" in cleanedLegacyLuminescenceWithoutNewField.defaultCalculationConfig.events[0], false)
assert.equal("referenceLuminescenceDamageMultiplier" in cleanedLegacyLuminescenceWithoutNewField.defaultCalculationConfig.events[0], false)
assertValid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    referenceAnomalyProficiency: -1,
    referenceLuminescenceDamageMultiplier: 0,
}), validCalculationContext)
assertValid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    luminescenceDamageSharePct: 0,
}), validCalculationContext)
assertValid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    luminescenceDamageSharePct: 62.5,
}), validCalculationContext)
assertValid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    luminescenceDamageSharePct: 100,
}), validCalculationContext)
assertInvalid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    triggerActorRef: { agentId: "other_agent" },
}), "耀变触发者必须是当前角色", validCalculationContext)
assertInvalid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    teammateAttack: -1,
}), "队友初始攻击力不能小于 0", validCalculationContext)
assertInvalid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    teammateAttack: "invalid",
}), "teammateAttack", validCalculationContext)
for (const teammateAttack of [null, "", "   ", false, true]) {
    const invalidAgent = luminescenceAgentWithEvent({
        ...validLuminescenceEvent,
        teammateAttack,
    })
    assertInvalid("agents", invalidAgent, "teammateAttack", validCalculationContext)
    assert.equal(
        cleanMaintenanceItem("agents", invalidAgent).defaultCalculationConfig.events[0].teammateAttack,
        teammateAttack,
    )
}
assertInvalid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    luminescenceDamageSharePct: -0.01,
}), "耀变伤害占比不能小于 0", validCalculationContext)
assertInvalid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    luminescenceDamageSharePct: 100.01,
}), "耀变伤害占比不能大于 100", validCalculationContext)
assertInvalid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    luminescenceDamageSharePct: "invalid",
}), "luminescenceDamageSharePct", validCalculationContext)
assertInvalid("agents", luminescenceAgentWithEvent({
    ...validLuminescenceEvent,
    luminescenceDamageSharePct: null,
}), "luminescenceDamageSharePct", validCalculationContext)
for (const luminescenceDamageSharePct of ["", "   ", false, true]) {
    const invalidAgent = luminescenceAgentWithEvent({
        ...validLuminescenceEvent,
        luminescenceDamageSharePct,
    })
    assertInvalid("agents", invalidAgent, "luminescenceDamageSharePct", validCalculationContext)
    assert.equal(
        cleanMaintenanceItem("agents", invalidAgent).defaultCalculationConfig.events[0].luminescenceDamageSharePct,
        luminescenceDamageSharePct,
    )
}
assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        mode: "custom",
        selectedEventId: validLuminescenceEvent.id,
        events: [validLuminescenceEvent, validDefaultCalculationConfig.events[0]],
    },
}, "队伍异常评分必须作为单独事件使用", validCalculationContext)

assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validDefaultCalculationConfig,
        events: [{ ...validDefaultCalculationConfig.events[0], stunned: "false" }],
    },
}, "是否失衡必须是布尔值", validCalculationContext)
const validCinemaVariantCalculationConfig = {
    ...validDefaultCalculationConfig,
    cinemaLevel: 0,
    name: { zhCN: "默认循环（0影）" },
    variants: [
        {
            cinemaLevel: 2,
            mode: "custom",
            name: { zhCN: "默认循环（2影）" },
            selectedEventId: "direct-2",
            events: [
                {
                    ...validDefaultCalculationConfig.events[0],
                    id: "direct-2",
                    count: 4,
                },
            ],
        },
        {
            cinemaLevel: 6,
            mode: "custom",
            selectedEventId: "direct-6",
            events: [
                {
                    ...validDefaultCalculationConfig.events[0],
                    id: "direct-6",
                    count: 6,
                },
            ],
        },
    ],
}
assertValid("agents", {
    ...validAgent,
    defaultCalculationConfig: validCinemaVariantCalculationConfig,
}, validCalculationContext)
const cleanedCinemaVariantAgent = cleanMaintenanceItem("agents", {
    ...validAgent,
    defaultCalculationConfig: validCinemaVariantCalculationConfig,
})
assert.equal(cleanedCinemaVariantAgent.defaultCalculationConfig.cinemaLevel, 0)
assert.equal(cleanedCinemaVariantAgent.defaultCalculationConfig.variants[0].cinemaLevel, 2)
assert.equal(cleanedCinemaVariantAgent.defaultCalculationConfig.variants[0].selectedEventId, "direct-2")
assert.equal(cleanedCinemaVariantAgent.defaultCalculationConfig.variants[1].name.zhCN, "默认循环（6影）")
assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validCinemaVariantCalculationConfig,
        variants: [
            {
                ...validCinemaVariantCalculationConfig.variants[0],
                cinemaLevel: 0,
            },
        ],
    },
}, "默认循环影画等级不能重复", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validCinemaVariantCalculationConfig,
        variants: [
            {
                ...validCinemaVariantCalculationConfig.variants[0],
                cinemaLevel: 7,
            },
        ],
    },
}, "影画等级必须是 0 到 6", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validCinemaVariantCalculationConfig,
        variants: [
            {
                ...validCinemaVariantCalculationConfig.variants[0],
                events: [],
            },
        ],
    },
}, "至少需要一个事件或技能组", validCalculationContext)
const validSkillGroups = [
    {
        id: "loop",
        name: { zhCN: "一变" },
        description: { zhCN: "一轮技能循环" },
        defaultCount: 10,
        minCount: 0,
        step: 1,
        events: [
            {
                ...validDefaultCalculationConfig.events[0],
                id: "loop-direct",
                count: 2,
            },
        ],
    },
    {
        id: "ultimate",
        name: { zhCN: "一大" },
        defaultCount: 2,
        minCount: 0,
        step: 1,
        events: [
            {
                ...validDefaultCalculationConfig.events[0],
                id: "ultimate-direct",
                count: 1,
            },
        ],
    },
]
const validSkillGroupCalculationConfig = {
    ...validDefaultCalculationConfig,
    selectedEventId: "loop-ref",
    events: [
        {
            id: "loop-ref",
            kind: "skillGroup",
            skillGroupId: "loop",
            count: 10,
            stunned: false,
        },
        {
            id: "ultimate-ref",
            kind: "skillGroup",
            skillGroupId: "ultimate",
            count: 2,
            stunned: true,
        },
    ],
}
assertValid("agents", {
    ...validAgent,
    skillGroups: validSkillGroups,
    defaultCalculationConfig: validSkillGroupCalculationConfig,
}, validCalculationContext)
const cleanedSkillGroupAgent = cleanMaintenanceItem("agents", {
    ...validAgent,
    skillGroups: validSkillGroups,
    defaultCalculationConfig: validSkillGroupCalculationConfig,
})
assert.equal(cleanedSkillGroupAgent.skillGroups[0].id, "loop")
assert.equal(cleanedSkillGroupAgent.skillGroups[0].events[0].id, "loop-direct")
assert.equal(cleanedSkillGroupAgent.skillGroups[0].events[0].stunned, true)
assert.equal(cleanedSkillGroupAgent.defaultCalculationConfig.events[0].kind, "skillGroup")
assert.equal(cleanedSkillGroupAgent.defaultCalculationConfig.events[0].skillGroupId, "loop")
assert.equal(cleanedSkillGroupAgent.defaultCalculationConfig.events[0].stunned, false)
assert.equal(cleanedSkillGroupAgent.defaultCalculationConfig.skillGroups, undefined)
assert.equal(cleanedSkillGroupAgent.defaultCalculationConfig.skillGroupPresets, undefined)
const legacySkillGroupOnlyCalculationConfig = {
    ...validSkillGroupCalculationConfig,
    selectedEventId: null,
    events: [],
    skillGroups: validSkillGroups,
    skillGroupPresets: [
        {
            id: "10_loop_2_ult",
            name: { zhCN: "10变2大" },
            counts: {
                loop: 10,
                ultimate: 2,
            },
        },
    ],
    defaultSkillGroupPresetId: "10_loop_2_ult",
}
assertValid("agents", {
    ...validAgent,
    defaultCalculationConfig: legacySkillGroupOnlyCalculationConfig,
}, validCalculationContext)
const cleanedLegacySkillGroupOnlyAgent = cleanMaintenanceItem("agents", {
    ...validAgent,
    defaultCalculationConfig: legacySkillGroupOnlyCalculationConfig,
})
assert.equal(cleanedLegacySkillGroupOnlyAgent.skillGroups[0].id, "loop")
assert.equal(cleanedLegacySkillGroupOnlyAgent.defaultCalculationConfig.events[0].kind, "skillGroup")
assert.equal(cleanedLegacySkillGroupOnlyAgent.defaultCalculationConfig.events[0].count, 10)
assert.equal(cleanedLegacySkillGroupOnlyAgent.defaultCalculationConfig.events[1].skillGroupId, "ultimate")
assert.equal(cleanedLegacySkillGroupOnlyAgent.defaultCalculationConfig.skillGroups, undefined)
assert.equal(cleanedLegacySkillGroupOnlyAgent.defaultCalculationConfig.skillGroupPresets, undefined)
assertInvalid("agents", {
    ...validAgent,
    skillGroups: validSkillGroups.map(group => ({ ...group, id: "loop" })),
    defaultCalculationConfig: validSkillGroupCalculationConfig,
}, "技能组 ID 不能重复", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    skillGroups: [
        {
            ...validSkillGroups[0],
            id: "",
        },
    ],
    defaultCalculationConfig: validSkillGroupCalculationConfig,
}, "必填", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    skillGroups: [
        {
            ...validSkillGroups[0],
            events: [
                {
                    ...validSkillGroups[0].events[0],
                    skillRef: {
                        ...validSkillGroups[0].events[0].skillRef,
                        rowId: "missing",
                    },
                },
            ],
        },
    ],
    defaultCalculationConfig: validSkillGroupCalculationConfig,
}, "技能倍率行不存在", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    skillGroups: validSkillGroups,
    defaultCalculationConfig: {
        ...validSkillGroupCalculationConfig,
        events: [
            {
                ...validSkillGroupCalculationConfig.events[0],
                skillGroupId: "missing",
            },
        ],
    },
}, "技能组不存在", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    skillGroups: validSkillGroups,
    defaultCalculationConfig: {
        ...validSkillGroupCalculationConfig,
        events: [
            {
                ...validSkillGroupCalculationConfig.events[0],
                count: -1,
            },
        ],
    },
}, "次数不能小于 0", validCalculationContext)
assertValid("agents", {
    ...validAgent,
    skillGroups: validSkillGroups,
    defaultCalculationConfig: {
        ...validSkillGroupCalculationConfig,
        selectedEventId: validSkillGroupCalculationConfig.events[1].id,
        events: [
            {
                ...validSkillGroupCalculationConfig.events[1],
                count: 99,
            },
        ],
    },
}, validCalculationContext)
assertValid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validDefaultCalculationConfig,
        selectedEventId: "disorder-1",
        events: [
            {
                ...validDefaultCalculationConfig.events[2],
                disorderType: "polarized",
            },
        ],
    },
}, validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validDefaultCalculationConfig,
        selectedEventId: "disorder-1",
        events: [
            {
                ...validDefaultCalculationConfig.events[2],
                disorderType: "invalid",
            },
        ],
    },
}, "disorderType", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validDefaultCalculationConfig,
        selectedEventId: null,
        events: [],
    },
}, "至少需要一个事件或技能组", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validDefaultCalculationConfig,
        events: [
            {
                ...validDefaultCalculationConfig.events[0],
                count: -1,
            },
        ],
    },
}, "次数必须大于 0", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validDefaultCalculationConfig,
        events: [
            {
                ...validDefaultCalculationConfig.events[0],
                skillRef: {
                    ...validDefaultCalculationConfig.events[0].skillRef,
                    rowId: "missing",
                },
            },
        ],
    },
}, "技能倍率行不存在", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validDefaultCalculationConfig,
        events: [
            {
                ...validDefaultCalculationConfig.events[1],
                anomalyEffect: "missing",
            },
        ],
    },
}, "属性异常不存在", validCalculationContext)
assertInvalid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validDefaultCalculationConfig,
        events: [
            {
                ...validDefaultCalculationConfig.events[2],
                anomalyEffect: "missing",
            },
        ],
    },
}, "紊乱类型不存在", validCalculationContext)
assertValid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validDefaultCalculationConfig,
        mode: "sheer",
        selectedEventId: "sheer-1",
        events: [
            {
                id: "sheer-1",
                kind: "sheer",
                count: 1,
                critMode: "expected",
                skillRef: {
                    agentSkillId: "test_agent_skill",
                    categoryId: "basic",
                    moveId: "normal",
                    rowId: "hit_1",
                },
            },
        ],
    },
}, validCalculationContext)
const manualSheerCalculationConfig = {
    ...validDefaultCalculationConfig,
    mode: "sheer",
    selectedEventId: "manual-sheer",
    events: [
        {
            id: "manual-sheer",
            kind: "sheer",
            label: "额外能力：落雷",
            skillMultiplier: 225,
            damageElement: "ether",
            count: 1,
            critMode: "expected",
        },
    ],
}
assertValid("agents", {
    ...validAgent,
    defaultCalculationConfig: manualSheerCalculationConfig,
}, validCalculationContext)
const cleanedManualSheerAgent = cleanMaintenanceItem("agents", {
    ...validAgent,
    defaultCalculationConfig: manualSheerCalculationConfig,
})
assert.equal(cleanedManualSheerAgent.defaultCalculationConfig.events[0].label, "额外能力：落雷")
assert.equal(cleanedManualSheerAgent.defaultCalculationConfig.events[0].skillMultiplier, 225)
assert.equal(cleanedManualSheerAgent.defaultCalculationConfig.events[0].damageElement, "ether")
assertValid("agents", {
    ...validAgent,
    defaultCalculationConfig: {
        ...validDefaultCalculationConfig,
        selectedEventId: "legacy-disorder",
        events: [
            {
                id: "legacy-disorder",
                kind: "disorder",
                previousAnomalyEffect: "test_burn",
                elapsedSeconds: 0,
                durationSeconds: 10,
                count: 1,
            },
        ],
    },
}, validCalculationContext)

const buffWithDamageModifier = {
    id: "test_damage_modifier",
    sourceType: "manual",
    scope: "inCombat",
    name: { zhCN: "测试异常增伤" },
    effects: [
        {
            type: "damageModifier",
            kind: "anomalyDamageBonus",
            value: 0.2,
            appliesTo: {
                damageKinds: ["anomaly"],
                anomalyEffects: ["test_assault"],
                elements: ["physical"],
            },
        },
        {
            type: "damageModifier",
            kind: "disorderDamageBonus",
            value: 0.3,
            appliesTo: {
                damageKinds: ["disorder"],
            },
        },
    ],
}
assertInvalid("combat-buffs", buffWithDamageModifier, "旧适用范围不能继续保存")
assertValid("combat-buffs", {
    ...buffWithDamageModifier,
    effects: [
        {
            id: "effect-disorder-fixed",
            type: "fixed",
            stat: "disorderDamageBonus",
            value: 15,
            mode: "flat",
        },
        {
            id: "effect-disorder-multiplier-fixed",
            type: "fixed",
            stat: "disorderBaseMultiplierBonus",
            value: 105,
            mode: "flat",
        },
    ],
})
assertValid("combat-buffs", {
    ...buffWithDamageModifier,
    effects: [
        {
            id: "effect-sheer-fixed",
            type: "fixed",
            stat: "sheerDmgBonus",
            value: 10,
            mode: "flat",
        },
        {
            id: "effect-physical-sheer-fixed",
            type: "fixed",
            stat: "physicalSheerDmg",
            value: 15,
            mode: "flat",
        },
    ],
})
assertInvalid("combat-buffs", {
    ...buffWithDamageModifier,
    effects: [
        {
            type: "damageModifier",
            kind: "sheerDmgBonus",
            value: 0.2,
            valueUnit: "decimal",
            appliesTo: {
                damageKinds: ["sheer"],
            },
        },
    ],
}, "旧适用范围不能继续保存")
assertInvalid("combat-buffs", {
    ...buffWithDamageModifier,
    effects: [
        {
            type: "damageModifier",
            kind: "skillMultiplierBonus",
            value: 15,
            valueUnit: "decimal",
            appliesTo: {
                damageKinds: ["sheer"],
                skillTargets: [
                    {
                        agentSkillId: "test_agent_skill",
                        categoryId: "basic",
                        moveId: "normal",
                        rowId: "hit_1",
                    },
                ],
            },
        },
        {
            type: "damageModifier",
            kind: "directDamageBonus",
            value: 0.6,
            valueUnit: "decimal",
            appliesTo: {
                damageKinds: ["direct"],
                skillTargets: [
                    {
                        agentSkillId: "test_agent_skill",
                        categoryId: "basic",
                        moveId: "normal",
                    },
                ],
            },
        },
    ],
}, "旧适用范围不能继续保存")
const buffWithSkillTargetRules = {
    ...validBuff,
    id: "test_skill_target_rules",
    scope: "inCombat",
    effects: [
        {
            id: "effect-skill-dmg",
            type: "fixed",
            stat: "dmgBonus",
            value: 50,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "test_agent_skill",
                        categoryId: "basic",
                        moveId: "normal",
                    },
                ],
            },
        },
        {
            id: "effect-skill-multiplier",
            type: "fixed",
            stat: "skillMultiplierBonus",
            value: 1500,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "test_agent_skill",
                        categoryId: "basic",
                        moveId: "normal",
                        rowId: "hit_1",
                    },
                ],
            },
        },
        {
            id: "effect-skill-res-ignore",
            type: "fixed",
            stat: "physicalResIgnore",
            value: 20,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "test_agent_skill",
                        categoryId: "basic",
                        moveId: "normal",
                    },
                ],
            },
        },
        {
            id: "effect-skill-all-res-ignore",
            type: "fixed",
            stat: "allResIgnore",
            value: 15,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        kind: "skillType",
                        skillType: "ultimate",
                    },
                ],
            },
        },
        {
            id: "effect-skill-pen-ratio",
            type: "fixed",
            stat: "penRatio",
            value: 24,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "test_agent_skill",
                        categoryId: "basic",
                        moveId: "normal",
                    },
                ],
            },
        },
    ],
}
assertValid("combat-buffs", buffWithSkillTargetRules)
assertValid("combat-buffs", {
    ...validBuff,
    id: "test_skill_category_target",
    scope: "inCombat",
    effects: [
        {
            id: "effect-chain-dmg",
            type: "fixed",
            stat: "dmgBonus",
            value: 20,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        categoryId: "chain",
                        moveIdPrefixes: ["chain_"],
                    },
                ],
            },
        },
    ],
})
assert.deepEqual(
    cleanMaintenanceItem("combat-buffs", {
        ...validBuff,
        effects: [{
            id: "legacy-chain",
            type: "fixed",
            stat: "dmgBonus",
            value: 20,
            mode: "flat",
            target: { kind: "skill", skillTargets: [{ categoryId: "chain", moveIdPrefixes: ["chain_"] }] },
        }],
    }).effects[0].target.skillTargets,
    [{ kind: "skillType", skillType: "chain" }],
)
assertValid("combat-buffs", {
    ...validBuff,
    id: "test_canonical_skill_types",
    effects: [{
        id: "canonical-types",
        type: "fixed",
        stat: "dmgBonus",
        value: 40,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [
                { kind: "skillType", skillType: "chain" },
                { kind: "skillType", skillType: "ultimate" },
            ],
        },
    }],
})
assertValid("combat-buffs", {
    ...validBuff,
    id: "test_canonical_skill_tags",
    effects: [{
        id: "canonical-tags",
        type: "fixed",
        stat: "dmgBonus",
        value: 20,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [
                { kind: "skillTag", skillTag: "exSpecial" },
                { kind: "skillTag", skillTag: "assistAttack" },
            ],
        },
    }],
})
assertValid("combat-buffs", {
    ...validBuff,
    effects: [{
        id: "mixed-skill-target-modes",
        type: "fixed",
        stat: "dmgBonus",
        value: 20,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [
                { kind: "skillTag", skillTag: "dashAttack" },
                { kind: "skillType", skillType: "dodge" },
            ],
        },
    }],
})
assertInvalid("combat-buffs", {
    ...validBuff,
    effects: [{
        id: "unknown-skill-tag",
        type: "fixed",
        stat: "dmgBonus",
        value: 20,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [{ kind: "skillTag", skillTag: "futureAttack" }],
        },
    }],
}, "不是支持的选项")
assertValid("combat-buffs", {
    ...validBuff,
    id: "test_canonical_specific_type",
    effects: [{
        id: "canonical-specific",
        type: "fixed",
        stat: "dmgBonus",
        value: 20,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [{
                kind: "specific",
                agentSkillId: "test_agent_skill",
                categoryId: "basic",
                skillType: "basic",
            }],
        },
    }],
}, { agentSkills: [validAgentSkill] })
assertInvalid("combat-buffs", {
    ...validBuff,
    effects: [{
        id: "unknown-prefix",
        type: "fixed",
        stat: "dmgBonus",
        value: 20,
        mode: "flat",
        target: { kind: "skill", skillTargets: [{ categoryId: "chain", moveIdPrefixes: ["future_"] }] },
    }],
}, "旧版招式前缀无法转换")
assertInvalid("combat-buffs", {
    ...validBuff,
    effects: [{
        id: "mismatched-specific",
        type: "fixed",
        stat: "dmgBonus",
        value: 20,
        mode: "flat",
        target: {
            kind: "skill",
            skillTargets: [{
                kind: "specific",
                agentSkillId: "test_agent_skill",
                categoryId: "basic",
                skillType: "ultimate",
            }],
        },
    }],
}, "没有对应招式", { agentSkills: [validAgentSkill] })
assertValid("combat-buffs", juhufuCoreBuff)
assertValid("agents", {
    ...validAgent,
    combatBuffs: {
        ...validAgent.combatBuffs,
        corePassive: {
            scope: "inCombat",
            effects: [
                {
                    id: "effect-1",
                    type: "fixed",
                    stat: "skillMultiplierBonus",
                    value: 1500,
                    mode: "flat",
                    target: {
                        kind: "skill",
                        skillTargets: [
                            {
                                agentSkillId: "test_agent_skill",
                                categoryId: "basic",
                                moveId: "normal",
                            },
                        ],
                    },
                },
            ],
        },
    },
})
assertInvalid("combat-buffs", {
    ...validBuff,
    scope: "inCombat",
    effects: [
        {
            type: "fixed",
            stat: "dmgBonus",
            value: 50,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [],
            },
        },
    ],
}, "技能增幅必须至少选择一个技能目标")
assertInvalid("combat-buffs", {
    ...validBuff,
    scope: "inCombat",
    effects: [
        {
            type: "fixed",
            stat: "atkFlat",
            value: 100,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "test_agent_skill",
                        categoryId: "basic",
                        moveId: "normal",
                    },
                ],
            },
        },
    ],
}, "技能增幅对象不支持该增幅类型")
assertInvalid("combat-buffs", {
    ...validBuff,
    scope: "inCombat",
    effects: [
        {
            type: "fixed",
            stat: "skillMultiplierBonus",
            value: 1500,
            mode: "flat",
            target: { kind: "default" },
        },
    ],
}, "不是支持的选项")
assertInvalid("combat-buffs", {
    ...validBuff,
    scope: "outOfCombat",
    effects: [
        {
            type: "fixed",
            stat: "dmgBonus",
            value: 50,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [
                    {
                        agentSkillId: "test_agent_skill",
                        categoryId: "basic",
                        moveId: "normal",
                    },
                ],
            },
        },
    ],
}, "技能增幅对象只能用于局内 Buff")
assertInvalid("combat-buffs", {
    ...buffWithDamageModifier,
    effects: [
        {
            type: "damageModifier",
            kind: "skillMultiplierBonus",
            value: 15,
            valueUnit: "percent",
            appliesTo: {
                skillTargets: [
                    {
                        agentSkillId: "test_agent_skill",
                        categoryId: "basic",
                    },
                ],
            },
        },
    ],
}, "不是支持的选项")
assertInvalid("combat-buffs", {
    ...buffWithDamageModifier,
    effects: [
        {
            type: "damageModifier",
            kind: "skillMultiplierBonus",
            value: 15,
            valueUnit: "decimal",
            appliesTo: {
                skillTargets: [
                    {
                        categoryId: "basic",
                    },
                ],
            },
        },
    ],
}, "旧适用范围不能继续保存")
assertInvalid("agents", {
    ...validAgent,
    combatBuffs: {
        ...validAgent.combatBuffs,
        corePassive: {
            scope: "inCombat",
            effects: [
                {
                    id: "effect-1",
                    type: "damageModifier",
                    kind: "anomalyDamageBonus",
                    value: 0.15,
                    appliesTo: {
                        damageKinds: ["anomaly"],
                    },
                },
            ],
        },
    },
}, "旧适用范围不能继续保存")
assertInvalid("agents", {
    ...validAgent,
    combatBuffs: {
        ...validAgent.combatBuffs,
        corePassive: {
            scope: "inCombat",
            effects: [
                {
                    id: "effect-1",
                    type: "damageModifier",
                    kind: "skillMultiplierBonus",
                    value: 15,
                    valueUnit: "decimal",
                    appliesTo: {
                        damageKinds: ["direct"],
                        skillTargets: [
                            {
                                agentSkillId: "test_agent_skill",
                                categoryId: "basic",
                                moveId: "normal",
                            },
                        ],
                    },
                },
            ],
        },
    },
}, "旧适用范围不能继续保存")
assertInvalid("agents", {
    ...validAgent,
    combatBuffs: {
        ...validAgent.combatBuffs,
        corePassive: {
            scope: "inCombat",
            effects: [
                {
                    id: "effect-1",
                    type: "damageModifier",
                    kind: "skillMultiplierBonus",
                    value: 15,
                    valueUnit: "decimal",
                    appliesTo: {
                        damageKinds: ["direct"],
                    },
                },
            ],
        },
    },
}, "指定技能修正必须至少选择一个技能目标")
assertInvalid("combat-buffs", {
    ...buffWithDamageModifier,
    scope: "outOfCombat",
}, "伤害修正只能用于局内 Buff")

const anomalyTargetBuff = {
    ...validBuff,
    scope: "inCombat",
    effects: [
        {
            id: "flinch-duration",
            type: "fixed",
            target: { kind: "anomaly", settlementType: "disorder", anomalyEffects: ["flinch"] },
            stat: "anomalyDurationBonusSeconds",
            mode: "flat",
            value: 5,
        },
        {
            id: "assault-crit",
            type: "fixed",
            target: { kind: "anomaly", settlementType: "attribute", anomalyEffects: ["assault"] },
            stat: "anomalyCritRate",
            mode: "flat",
            value: 100,
        },
    ],
}
assertValid("combat-buffs", anomalyTargetBuff)
assert.deepEqual(cleanMaintenanceItem("combat-buffs", anomalyTargetBuff).effects[0].target, {
    kind: "anomaly",
    settlementType: "disorder",
    anomalyEffects: ["flinch"],
})
const broadAnomalyDamageBuff = {
    ...anomalyTargetBuff,
    effects: [{
        id: "broad-anomaly-damage",
        type: "fixed",
        stat: "anomalyDamageBonus",
        mode: "flat",
        value: 15,
        target: { kind: "default" },
    }],
}
assertValid("combat-buffs", broadAnomalyDamageBuff)
assert.deepEqual(
    cleanMaintenanceItem("combat-buffs", {
        ...broadAnomalyDamageBuff,
        effects: [{
            ...broadAnomalyDamageBuff.effects[0],
            target: {
                kind: "default",
                settlementType: "attribute",
                anomalyEffects: ["assault"],
                anomalyVariants: ["normal"],
            },
        }],
    }).effects[0].target,
    { kind: "default" },
    "Broad Anomaly Damage should save without stale precise-target fields",
)
assert.deepEqual(
    cleanMaintenanceItem("combat-buffs", {
        ...broadAnomalyDamageBuff,
        effects: [{ ...broadAnomalyDamageBuff.effects[0], target: undefined }],
    }).effects[0].target,
    { kind: "default" },
    "Broad Anomaly Damage should save with an explicit default target",
)
assertValid("combat-buffs", {
    ...broadAnomalyDamageBuff,
    effects: [{
        ...broadAnomalyDamageBuff.effects[0],
        id: "precise-assault-damage",
        target: {
            kind: "anomaly",
            settlementType: "attribute",
            anomalyEffects: ["assault"],
        },
    }],
})
assertInvalid("combat-buffs", {
    ...broadAnomalyDamageBuff,
    effects: [{
        ...broadAnomalyDamageBuff.effects[0],
        id: "unsupported-skill-anomaly-damage",
        target: {
            kind: "skill",
            skillTargets: [{ kind: "skillType", skillType: "ultimate" }],
        },
    }],
}, "技能增幅对象不支持该增幅类型")
assertValid("combat-buffs", {
    ...anomalyTargetBuff,
    effects: [{
        ...anomalyTargetBuff.effects[0],
        target: { kind: "anomaly", settlementType: "attribute", anomalyEffects: ["corruption"], anomalyVariants: ["normal"] },
    }],
})
assertValid("combat-buffs", {
    ...anomalyTargetBuff,
    effects: [{
        ...anomalyTargetBuff.effects[0],
        stat: "anomalyCritRate",
        target: { kind: "anomaly", settlementType: "release", anomalyEffects: ["corruption"] },
    }],
})
const luminescenceTargetBuff = {
    ...anomalyTargetBuff,
    effects: [{
        ...anomalyTargetBuff.effects[0],
        id: "luminescence-target",
        target: { kind: "anomaly", settlementType: "luminescence" },
    }],
}
assertValid("combat-buffs", luminescenceTargetBuff)
assert.deepEqual(
    cleanMaintenanceItem("combat-buffs", {
        ...luminescenceTargetBuff,
        effects: [{
            ...luminescenceTargetBuff.effects[0],
            target: {
                kind: "anomaly",
                settlementType: "luminescence",
                anomalyEffects: [],
                anomalyVariants: [],
            },
        }],
    }).effects[0].target,
    { kind: "anomaly", settlementType: "luminescence" },
    "Empty Luminescence filters should save as a settlement-wide target",
)
assertInvalid("combat-buffs", {
    ...luminescenceTargetBuff,
    effects: [{
        ...luminescenceTargetBuff.effects[0],
        target: { kind: "anomaly", settlementType: "luminescence", anomalyEffects: ["corruption"] },
    }],
}, "耀变结算只能配置为整类目标，不能指定具体异常")
assertInvalid("combat-buffs", {
    ...luminescenceTargetBuff,
    effects: [{
        ...luminescenceTargetBuff.effects[0],
        target: { kind: "anomaly", settlementType: "luminescence", anomalyVariants: ["normal"] },
    }],
}, "耀变结算只能配置为整类目标，不能指定异常形态")
const wildcardAnomalyTargetBuff = {
    ...anomalyTargetBuff,
    effects: [{
        ...anomalyTargetBuff.effects[0],
        target: { kind: "anomaly", settlementType: "disorder" },
    }],
}
assertValid("combat-buffs", wildcardAnomalyTargetBuff)
assert.deepEqual(
    cleanMaintenanceItem("combat-buffs", wildcardAnomalyTargetBuff).effects[0].target,
    { kind: "anomaly", settlementType: "disorder" },
)
const emptyWildcardAnomalyTargetBuff = {
    ...anomalyTargetBuff,
    effects: [{
        ...anomalyTargetBuff.effects[0],
        target: { kind: "anomaly", settlementType: "disorder", anomalyEffects: [] },
    }],
}
assertValid("combat-buffs", emptyWildcardAnomalyTargetBuff)
assert.deepEqual(
    cleanMaintenanceItem("combat-buffs", emptyWildcardAnomalyTargetBuff).effects[0].target,
    { kind: "anomaly", settlementType: "disorder" },
    "Empty concrete-Anomaly input should clean to the canonical settlement wildcard",
)
assertInvalid("combat-buffs", {
    ...anomalyTargetBuff,
    effects: [{
        ...anomalyTargetBuff.effects[0],
        target: { kind: "anomaly", settlementType: "disorder", anomalyEffects: "flinch" },
    }],
}, "具体异常必须是数组")
const initialMasteryCritConversion = {
    ...anomalyTargetBuff.effects[0],
    id: "initial-mastery-to-anomaly-crit",
    stat: "anomalyCritRatePerInitialMasteryAbove100",
    value: 0.5,
    target: { kind: "anomaly", settlementType: "release", anomalyEffects: ["corruption"] },
}
assertValid("combat-buffs", {
    ...anomalyTargetBuff,
    effects: [initialMasteryCritConversion],
})
assertInvalid("combat-buffs", {
    ...anomalyTargetBuff,
    effects: [{
        ...initialMasteryCritConversion,
        target: { kind: "anomaly", settlementType: "attribute", anomalyEffects: ["corruption"] },
    }],
}, "初始异常掌控转异常暴击率只能用于异放结算")
assertInvalid("combat-buffs", {
    ...anomalyTargetBuff,
    effects: [{
        ...initialMasteryCritConversion,
        target: { kind: "default" },
    }],
}, "初始异常掌控转异常暴击率只能用于异放结算")
const releaseProficiencyYieldBonus = {
    ...anomalyTargetBuff.effects[0],
    id: "release-proficiency-yield-bonus",
    stat: "releaseProficiencyYieldBonus",
    value: 30,
    target: { kind: "anomaly", settlementType: "release" },
}
assertValid("combat-buffs", {
    ...anomalyTargetBuff,
    effects: [releaseProficiencyYieldBonus],
})
assertInvalid("combat-buffs", {
    ...anomalyTargetBuff,
    effects: [{
        id: "legacy-release-proficiency-yield-bonus",
        type: "damageModifier",
        kind: "releaseProficiencyYieldBonus",
        value: 0.3,
    }],
}, "不是支持的选项")
for (const target of [
    { kind: "anomaly", settlementType: "attribute" },
    { kind: "anomaly", settlementType: "disorder" },
    { kind: "anomaly", settlementType: "luminescence" },
    { kind: "default" },
]) {
    assertInvalid("combat-buffs", {
        ...anomalyTargetBuff,
        effects: [{ ...releaseProficiencyYieldBonus, target }],
    }, "异放精通收益提升只能用于异放结算")
}
const buffWithModifierOnly = {
    ...validBuff,
    id: "youye.cinema_1.amplify_additional_ability",
    effects: [],
    buffModifiers: [
        {
            id: "youye_cinema1_amplify_additional",
            operation: "multiplyResolvedValue",
            factor: 1.3,
            targetBuffIds: ["youye.additional_ability.anomaly_damage_bonus"],
            targetEffectIds: ["youye_additional_anomaly_damage_bonus"],
            label: { zhCN: "额外能力效果提升至原本的130%" },
        },
    ],
}
assertValid("combat-buffs", buffWithModifierOnly)
assertValid("teammate-buffs", {
    teammate: {
        id: "youye",
        name: { zhCN: "浮波柚叶" },
        attribute: "physical",
        specialty: "support",
    },
    buff: {
        id: "youye.cinema_1.amplify_additional_ability",
        source: { zhCN: "影画一" },
        description: { zhCN: "额外能力效果提升至原本的130%。" },
        scope: "inCombat",
        effects: [],
        buffModifiers: buffWithModifierOnly.buffModifiers,
    },
})
assertInvalid("combat-buffs", {
    ...buffWithModifierOnly,
    buffModifiers: [
        {
            ...buffWithModifierOnly.buffModifiers[0],
            targetBuffIds: [],
        },
    ],
}, "目标 Buff ID至少需要填写一个")
assertInvalid("combat-buffs", {
    ...buffWithModifierOnly,
    buffModifiers: [
        {
            ...buffWithModifierOnly.buffModifiers[0],
            targetEffectIds: [],
        },
    ],
}, "目标效果 ID至少需要填写一个")
assertInvalid("combat-buffs", {
    ...buffWithModifierOnly,
    buffModifiers: [
        {
            ...buffWithModifierOnly.buffModifiers[0],
            factor: 0,
        },
    ],
}, "倍率必须大于 0")
assertInvalid("combat-buffs", {
    ...buffWithModifierOnly,
    buffModifiers: [
        {
            ...buffWithModifierOnly.buffModifiers[0],
            operation: "addResolvedValue",
        },
    ],
}, "不是支持的选项")

const wEngineWithDamageModifier = clone(validWEngine)
wEngineWithDamageModifier.effect.selfBuff.effects = [
    {
        type: "damageModifier",
        kind: "disorderBaseMultiplierBonus",
        value: 0.1,
        appliesTo: {
            damageKinds: ["disorder"],
        },
    },
]
assertInvalid("wEngines", wEngineWithDamageModifier, "旧适用范围不能继续保存")

const driveDiscWithDamageModifier = {
    ...validDriveDiscSet,
    twoPiece: null,
    fourPiece: {
        effectText: { zhCN: "触发后提升紊乱倍率。" },
        selfBuff: {
            scope: "inCombat",
            effects: [
                {
                    type: "damageModifier",
                    kind: "disorderBaseMultiplierBonus",
                    value: 0.1,
                    appliesTo: {
                        damageKinds: ["disorder"],
                    },
                },
            ],
        },
    },
}
assertInvalid("drive-disc-sets", driveDiscWithDamageModifier, "旧适用范围不能继续保存")
assertInvalid("drive-disc-sets", {
    ...validDriveDiscSet,
    twoPiece: {
        scope: "inCombat",
        effects: [
            {
                id: "effect-1",
                type: "damageModifier",
                kind: "anomalyDamageBonus",
                value: 0.15,
                appliesTo: {
                    damageKinds: ["anomaly"],
                },
            },
        ],
    },
}, "旧适用范围不能继续保存")

assertValid("driveDiscSets", {
    ...validDriveDiscSet,
    twoPiece: {
        effects: [
            {
                id: "drive_disc_two_piece_skill_target",
                type: "fixed",
                target: {
                    kind: "skill",
                    skillTargets: [{ kind: "skillType", skillType: "ultimate" }],
                },
                stat: "dmgBonus",
                value: 20,
                mode: "flat",
                condition: { zhCN: "冲刺攻击命中" },
                durationSeconds: 8,
                cooldownSeconds: 1,
                requirement: { specialty: "attack" },
                coverage: { default: 1, min: 0, max: 1, step: 0.1 },
            },
        ],
    },
})
assertInvalid("driveDiscSets", {
    ...validDriveDiscSet,
    twoPiece: {
        effects: [{
            id: "drive_disc_two_piece_invalid_requirement",
            type: "fixed",
            target: {
                kind: "skill",
                skillTargets: [{ kind: "skillTag", skillTag: "dashAttack" }],
            },
            stat: "dmgBonus",
            value: 20,
            mode: "flat",
            durationSeconds: 0,
            requirement: { specialty: "future" },
        }],
    },
}, "持续时间必须大于 0")
assertInvalid("driveDiscSets", {
    ...validDriveDiscSet,
    twoPiece: {
        effects: [{
            id: "drive_disc_two_piece_invalid_requirement",
            type: "fixed",
            target: {
                kind: "skill",
                skillTargets: [{ kind: "skillTag", skillTag: "dashAttack" }],
            },
            stat: "dmgBonus",
            value: 20,
            mode: "flat",
            requirement: { specialty: "future" },
        }],
    },
}, "不是支持的选项")
assertInvalid("driveDiscSets", {
    ...validDriveDiscSet,
    twoPiece: {
        scope: "inCombat",
        effects: [
            {
                id: "drive_disc_two_piece_event_stat",
                type: "fixed",
                target: { kind: "default" },
                stat: "anomalyDamageBonus",
                value: 20,
                mode: "flat",
            },
        ],
    },
}, "事件增幅只能用于局内 Buff")

assertValid("driveDiscSets", {
    ...validDriveDiscSet,
    fourPiece: {
        selfBuff: {
            effects: [{
                id: "drive_disc_initial_def_requirement",
                type: "fixed",
                stat: "critRate",
                value: 8,
                mode: "flat",
                requirement: { outOfCombatStat: { stat: "def", min: 1000 } },
            }],
        },
    },
})
assertInvalid("driveDiscSets", {
    ...validDriveDiscSet,
    fourPiece: {
        selfBuff: {
            effects: [{
                id: "drive_disc_invalid_initial_stat_requirement",
                type: "fixed",
                stat: "critRate",
                value: 8,
                mode: "flat",
                requirement: { outOfCombatStat: { stat: "futureStat", min: 1000 } },
            }],
        },
    },
}, "不是支持的选项")
assertInvalid("driveDiscSets", {
    ...validDriveDiscSet,
    fourPiece: {
        selfBuff: {
            effects: [{
                id: "drive_disc_inverted_initial_stat_requirement",
                type: "fixed",
                stat: "critRate",
                value: 8,
                mode: "flat",
                requirement: { outOfCombatStat: { stat: "def", min: 1800, max: 1000 } },
            }],
        },
    },
}, "最小值不能大于最大值")

// Attribute anomaly buildupContributors validation and constant valuesByElement release profile validation.
{
    const burniceAgent = catalog.agents.find(item => item.id === "burnice_white")
    assert.ok(burniceAgent, "Burnice exists in catalog")
    assert.deepEqual(validateMaintenanceItem("agents", burniceAgent, catalog), { ok: true, errors: [] })

    const overSumAgent = clone(burniceAgent)
    overSumAgent.defaultCalculationConfig.events.find(e => e.id === "burnice_burn_non_stun").buildupContributors[0].share = 0.9
    const overSumResult = validateMaintenanceItem("agents", overSumAgent, catalog)
    assert.equal(overSumResult.ok, false)
    assert.ok(overSumResult.errors.some(e => e.includes("积蓄技能占比合计不能超过 1")), overSumResult.errors.join("; "))

    const zeroShareAgent = clone(burniceAgent)
    zeroShareAgent.defaultCalculationConfig.events.find(e => e.id === "burnice_burn_non_stun").buildupContributors[0].share = 0
    const zeroShareResult = validateMaintenanceItem("agents", zeroShareAgent, catalog)
    assert.equal(zeroShareResult.ok, false)
    assert.ok(zeroShareResult.errors.some(e => e.includes("积蓄占比必须大于 0")), zeroShareResult.errors.join("; "))

    const onDisorderAgent = clone(burniceAgent)
    onDisorderAgent.defaultCalculationConfig.events.find(e => e.id === "burnice_burn_disorder_non_stun").buildupContributors = [
        {
            skillRef: { agentSkillId: "burnice_white", categoryId: "core_skill", moveId: "core_afterburn", rowId: "damage" },
            share: 0.5,
        },
    ]
    const onDisorderResult = validateMaintenanceItem("agents", onDisorderAgent, catalog)
    assert.equal(onDisorderResult.ok, false)
    assert.ok(onDisorderResult.errors.some(e => e.includes("只有属性异常事件可以配置积蓄技能占比")), onDisorderResult.errors.join("; "))

    const missingElementRelease = clone(burniceAgent)
    missingElementRelease.anomalyReleaseProfiles[0].expression = {
        kind: "constant",
        unit: "percent",
        whiteBoxRole: "conversionSource",
        valuesByElement: { ether: 300, electric: 300, fire: 300, physical: 300, ice: 300 },
        label: { zhCN: "缺少风属性测试" },
    }
    const missingElementResult = validateMaintenanceItem("agents", missingElementRelease, catalog)
    assert.equal(missingElementResult.ok, false)
    assert.ok(missingElementResult.errors.some(e => e.includes("valuesByElement.wind 必须是有限数值")), missingElementResult.errors.join("; "))
}

// Boss target defense allows up to 1 decimal place (952.8 / 476.4 / 1588).
{
    const sampleBoss = clone(catalog.bosses[0])
    const sampleEncounter = clone(sampleBoss.encounters[0])
    sampleBoss.target.defense = 952.8
    assert.deepEqual(validateMaintenanceItem("boss-buffs", { boss: sampleBoss, encounter: sampleEncounter }, catalog), { ok: true, errors: [] })
    sampleBoss.target.defense = 476.4
    assert.deepEqual(validateMaintenanceItem("boss-buffs", { boss: sampleBoss, encounter: sampleEncounter }, catalog), { ok: true, errors: [] })
    sampleBoss.target.defense = 952.85
    const twoDecimals = validateMaintenanceItem("boss-buffs", { boss: sampleBoss, encounter: sampleEncounter }, catalog)
    assert.equal(twoDecimals.ok, false)
    assert.ok(twoDecimals.errors.some(e => e.includes("最多保留 1 位小数")), twoDecimals.errors.join("; "))
}

// Skill move minimumCinemaLevel validates 0..6 integer range, rejects coercion bypasses, omits 0 when cleaned, and gates default calculation configs.
{
    const sampleSkill = clone(catalog.agentSkills.find(item => item.id === "zhu_yuan"))
    const cinemaMove = sampleSkill.categories.find(cat => cat.id === "cinema").moves[0]
    assert.equal(cinemaMove.minimumCinemaLevel, 6)
    assert.deepEqual(validateMaintenanceItem("agent-skills", sampleSkill, catalog), { ok: true, errors: [] })

    const zeroSkill = clone(sampleSkill)
    zeroSkill.categories.find(cat => cat.id === "cinema").moves[0].minimumCinemaLevel = 0
    const cleanedZero = cleanMaintenanceItem("agent-skills", zeroSkill)
    assert.equal("minimumCinemaLevel" in cleanedZero.categories.find(cat => cat.id === "cinema").moves[0], false)

    for (const badValue of [-1, 7, 1.5, "6x", true, false, null, "", "   ", [], [2]]) {
        const badSkill = clone(sampleSkill)
        badSkill.categories.find(cat => cat.id === "cinema").moves[0].minimumCinemaLevel = badValue
        const directResult = validateMaintenanceItem("agent-skills", badSkill, catalog)
        assert.equal(directResult.ok, false, `Expected direct validation of minimumCinemaLevel=${JSON.stringify(badValue)} to fail`)
        assert.ok(directResult.errors.some(e => e.includes("招式最低影画必须是 0 到 6 之间的整数")), directResult.errors.join("; "))

        const cleanedBad = cleanMaintenanceItem("agent-skills", badSkill)
        const cleanedResult = validateMaintenanceItem("agent-skills", cleanedBad, catalog)
        assert.equal(cleanedResult.ok, false, `Expected cleaned validation of minimumCinemaLevel=${JSON.stringify(badValue)} to fail`)
        assert.ok(cleanedResult.errors.some(e => e.includes("招式最低影画必须是 0 到 6 之间的整数")), cleanedResult.errors.join("; "))
    }

    // Default calculation config at C0 must reject C6 moves both directly and via skillGroup
    const zhuYuanAgent = clone(catalog.agents.find(item => item.id === "zhu_yuan"))
    assert.deepEqual(validateMaintenanceItem("agents", zhuYuanAgent, catalog), { ok: true, errors: [] })

    const badRootEventAgent = clone(zhuYuanAgent)
    badRootEventAgent.defaultCalculationConfig.events.push({
        id: "illegal_c6_in_c0",
        kind: "direct",
        damageElement: "ether",
        skillRef: {
            agentSkillId: "zhu_yuan",
            categoryId: "cinema",
            moveId: "cinema_6_ether_afterglow_buckshot",
            rowId: "single_buckshot",
        },
        critMode: "expected",
        count: 4,
        stunned: true,
    })
    const badRootRes = validateMaintenanceItem("agents", badRootEventAgent, catalog)
    assert.equal(badRootRes.ok, false, "C0 root defaultCalculationConfig must reject C6 move")
    assert.ok(badRootRes.errors.some(e => e.includes("该招式仅在6影及以上解锁")), badRootRes.errors.join("; "))

    const badGroupInC0Agent = clone(zhuYuanAgent)
    badGroupInC0Agent.skillGroups.push({
        id: "c6_buckshot_group",
        name: { zhCN: "6影鹿弹测试组" },
        events: [{
            id: "c6_child",
            kind: "direct",
            damageElement: "ether",
            skillRef: {
                agentSkillId: "zhu_yuan",
                categoryId: "cinema",
                moveId: "cinema_6_ether_afterglow_buckshot",
                rowId: "single_buckshot",
            },
            critMode: "expected",
            count: 4,
            stunned: true,
        }],
    })
    // Standalone skillGroup used only by C6 variant is legal; referencing it in C0 root must fail.
    badGroupInC0Agent.defaultCalculationConfig.variants.find(v => v.cinemaLevel === 6).events.push({
        id: "legal_c6_group_ref",
        kind: "skillGroup",
        skillGroupId: "c6_buckshot_group",
        count: 1,
        stunned: true,
    })
    assert.deepEqual(validateMaintenanceItem("agents", badGroupInC0Agent, catalog), { ok: true, errors: [] })

    badGroupInC0Agent.defaultCalculationConfig.events.push({
        id: "illegal_c6_group_in_c0",
        kind: "skillGroup",
        skillGroupId: "c6_buckshot_group",
        count: 1,
        stunned: true,
    })
    const badGroupRes = validateMaintenanceItem("agents", badGroupInC0Agent, catalog)
    assert.equal(badGroupRes.ok, false, "C0 root defaultCalculationConfig must reject skillGroup containing C6 move")
    assert.ok(badGroupRes.errors.some(e => e.includes("技能组包含仅在6影及以上解锁的招式")), badGroupRes.errors.join("; "))
}

// addValue Buff modifier validation & cross-source agent shared stackGroup consistency
{
    const banyue = clone(catalog.agents.find(item => item.id === "banyue"))
    assert.ok(banyue, "banyue must exist in catalog")
    assert.deepEqual(validateMaintenanceItem("agents", banyue, catalog), { ok: true, errors: [] })

    const zeroAddValue = clone(banyue)
    zeroAddValue.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 2).buffModifiers[0].value = 0
    assertInvalid("agents", zeroAddValue, "追加数值不能为 0", catalog)

    const missingAddValue = clone(banyue)
    delete missingAddValue.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 2).buffModifiers[0].value
    assertInvalid("agents", missingAddValue, "value", catalog)

    const cleanedAddValue = cleanMaintenanceItem("agents", clone(banyue), catalog)
    const c2Modifiers = cleanedAddValue.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 2).buffModifiers
    assert.equal(c2Modifiers[0].operation, "addValue")
    assert.equal(c2Modifiers[0].value, 15)
    assert.equal("factor" in c2Modifiers[0], false)

    const mismatchMaxStacks = clone(banyue)
    mismatchMaxStacks.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6).effects[0].maxStacks = 4
    assertInvalid("agents", mismatchMaxStacks, "跨来源共享层数组的最大层数必须一致", catalog)

    const mismatchDefaultStacks = clone(banyue)
    mismatchDefaultStacks.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6).effects[0].defaultStacks = 2
    assertInvalid("agents", mismatchDefaultStacks, "跨来源共享层数组的默认层数必须一致", catalog)

    // addValue must reject skill multiplier targets (both single and multi-target containing any skill:* entry)
    const addValueOnSkill = clone(banyue)
    addValueOnSkill.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 2).buffModifiers = [{
        id: "test-banyue",
        label: { zhCN: "测试" },
        operation: "addValue",
        value: 15,
        targetBuffIds: ["skill:banyue:basic:basic_topple_peak"],
        targetEffectIds: ["damage"],
    }]
    assertInvalid("agents", addValueOnSkill, "加算基础数值仅支持修饰 Buff 效果，不支持技能倍率行", catalog)
    assertInvalid("agents", cleanMaintenanceItem("agents", clone(addValueOnSkill), catalog), "加算基础数值仅支持修饰 Buff 效果，不支持技能倍率行", catalog)

    const addValueMultiWithSkill = clone(banyue)
    addValueMultiWithSkill.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 2).buffModifiers = [{
        id: "test-banyue-multi",
        label: { zhCN: "多目标含技能" },
        operation: "addValue",
        value: 15,
        targetBuffIds: ["agent:banyue.corePassive", "skill:banyue:basic:basic_topple_peak"],
        targetEffectIds: ["banyue-core-fire-dmg", "damage"],
    }]
    const multiSkillRes = validateMaintenanceItem("agents", addValueMultiWithSkill, catalog)
    assert.equal(multiSkillRes.ok, false)
    assert.ok(
        multiSkillRes.errors.some(e => e.includes("targetBuffIds[1]") && e.includes("不支持技能倍率行")),
        multiSkillRes.errors.join("; "),
    )

    // Existing Claret C1 skill-multiplier multiplyResolvedValue remains valid
    const claret = clone(catalog.agents.find(item => item.id === "claret"))
    assert.ok(claret, "claret must exist in catalog")
    const claretC1Mod = claret.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1)?.buffModifiers?.[0]
    assert.equal(claretC1Mod?.operation, "multiplyResolvedValue")
    assert.ok(claretC1Mod?.targetBuffIds?.[0]?.startsWith("skill:"))
    assert.deepEqual(validateMaintenanceItem("agents", claret, catalog), { ok: true, errors: [] })
}

// Core skill energyRegenBase semantic validation (mode must be flat, target must be base, value >= 0).
{
    const xixifu = clone(catalog.agents.find(item => item.id === "xixifu"))
    assert.ok(xixifu, "xixifu must exist in catalog")
    assert.deepEqual(validateMaintenanceItem("agents", xixifu, catalog), { ok: true, errors: [] })

    const pctModeAgent = clone(xixifu)
    pctModeAgent.coreSkill.levels[0].stats[0].mode = "pct"
    assertInvalid("agents", pctModeAgent, "基础回能核心技节点必须使用固定值模式（flat）", catalog)

    const wrongTargetAgent = clone(xixifu)
    wrongTargetAgent.coreSkill.levels[0].stats[0].target = "panel"
    assertInvalid("agents", wrongTargetAgent, "基础回能核心技节点目标必须为 base", catalog)

    const negativeBaseAgent = clone(xixifu)
    negativeBaseAgent.coreSkill.levels[0].stats[0].value = -0.12
    assertInvalid("agents", negativeBaseAgent, "基础回能核心技节点数值必须为非负数", catalog)

    const negativePctAgent = clone(xixifu)
    negativePctAgent.coreSkill.levels[0].stats[0] = { stat: "energyRegen", value: -10, mode: "pct", target: "panel" }
    assertInvalid("agents", negativePctAgent, "能量自动回复核心技节点数值必须为非负数", catalog)

    // Non-numeric raw values (null, "", false, []) must be rejected rather than coerced to 0
    for (const badVal of [null, "", false, []]) {
        const coercedAgent = clone(xixifu)
        coercedAgent.coreSkill.levels[0].stats[0].value = badVal
        assertInvalid("agents", coercedAgent, "核心技属性强化数值必须是有限数字", catalog)
    }

    // Ordinary combat buff rules must NOT accept energyRegenBase (restricted to coreSkill.levels)
    const buffWithBaseEr = clone(xixifu)
    buffWithBaseEr.combatBuffs.additionalAbility.effects.push({
        id: "illegal_base_er_in_buff",
        type: "fixed",
        stat: "energyRegenBase",
        mode: "flat",
        value: 0.12,
        target: { kind: "default" },
    })
    const buffBaseErRes = validateMaintenanceItem("agents", buffWithBaseEr, catalog)
    assert.equal(buffBaseErRes.ok, false, "ordinary buff must reject energyRegenBase")
}

// addSkillTag buffModifiers & eventStunned / eventDamageKind requirement validation
{
    const anby = clone(catalog.agents.find(item => item.id === "soldier_0_anby"))
    assert.ok(anby, "soldier_0_anby must exist in catalog")
    assert.deepEqual(validateMaintenanceItem("agents", anby, catalog), { ok: true, errors: [] })

    const badTagTarget = clone(anby)
    badTagTarget.combatBuffs.additionalAbility.buffModifiers[0].targetBuffIds = ["agent:soldier_0_anby.corePassive"]
    assertInvalid("agents", badTagTarget, "附加招式标签仅支持修饰技能倍率行目标", catalog)

    const badTagValue = clone(anby)
    badTagValue.combatBuffs.additionalAbility.buffModifiers[0].skillTag = "notATag"
    assertInvalid("agents", badTagValue, "skillTag", catalog)

    // eventStunned and eventDamageKind must be accepted on inCombat event-modifier stats (e.g. dmgBonus)
    // and rejected on non-event panel stats (e.g. atkFlat).
    const validEventReq = clone(anby)
    validEventReq.combatBuffs.corePassive.effects[0].requirement = { eventStunned: true, eventDamageKind: "direct" }
    assert.deepEqual(validateMaintenanceItem("agents", validEventReq, catalog), { ok: true, errors: [] })

    const invalidEventStunnedAtk = clone(anby)
    invalidEventStunnedAtk.combatBuffs.additionalAbility.effects.push({
        id: "bad_stunned_atk",
        type: "fixed",
        stat: "atkFlat",
        mode: "flat",
        value: 100,
        target: { kind: "default" },
        requirement: { eventStunned: true },
    })
    assertInvalid("agents", invalidEventStunnedAtk, "失衡状态要求仅适用于局内事件增幅", catalog)

    const invalidEventKindAtk = clone(anby)
    invalidEventKindAtk.combatBuffs.additionalAbility.effects.push({
        id: "bad_kind_atk",
        type: "fixed",
        stat: "atkFlat",
        mode: "flat",
        value: 100,
        target: { kind: "default" },
        requirement: { eventDamageKind: "direct" },
    })
    assertInvalid("agents", invalidEventKindAtk, "伤害类型条件仅适用于局内事件增幅", catalog)
}

console.log("maintenance validation tests passed")


// Guaranteed CRIT uses an explicit flag. A +100 rule without it remains an ordinary bonus.
{
    const source = catalog.agentsMap.get("qianxia")
    const check = (edit, fragment) => {
        const draft = structuredClone(source)
        const rules = draft.combatBuffs.cinemaBuffs.find(buff => buff.cinemaLevel === 6).effects
        const rate = rules.find(rule => rule.stat === "critRate")
        const damage = rules.find(rule => rule.stat === "critDmg")
        assert.equal(rate.guaranteedCrit, true)
        assert.deepEqual(rate.pairedCritDmgEffectIds, [damage.id])
        edit(rate, damage)
        const result = validateMaintenanceItem("agents", draft, catalog)
        if (fragment) {
            assert.equal(result.ok, false)
            assert.match(result.errors.join("\n"), fragment)
        } else assert.deepEqual(result.errors, [])
    }
    check(() => {})
    check(rate => { delete rate.guaranteedCrit; delete rate.pairedCritDmgEffectIds })
    check(rate => { rate.guaranteedCrit = "true" }, /布尔值/)
    check(rate => { rate.value = 50 }, /固定为 100%/)
    check(rate => { rate.target = { kind: "default" } }, /技能定向规则/)
    check(rate => { delete rate.guaranteedCrit }, /只有必暴规则/)
    check(rate => { rate.pairedCritDmgEffectIds = [] }, /至少需要/)
    check(rate => { rate.pairedCritDmgEffectIds = ["missing"] }, /同一 Buff/)
    check(rate => { rate.pairedCritDmgEffectIds = [rate.id] }, /同一 Buff/)
    check((rate, damage) => { rate.pairedCritDmgEffectIds.push(damage.id) }, /重复关联/)
    check((_, damage) => { damage.stat = "dmgBonus" }, /面板暴击伤害/)
}

// 4D scaleFormulaParameterByCoverage target/source link & coverage validation.
{
    const agentsRaw = JSON.parse(readFileSync(path.join(rootDir, "data", "agents.json"), "utf8"))
    const skillsRaw = JSON.parse(readFileSync(path.join(rootDir, "data", "agent_skills.json"), "utf8"))
    const rinaRaw = agentsRaw.agents.find(item => item.id === "rina")
    const ctx = {
        combatBuffs: combatBuffData,
        agentSkills: skillsRaw.agentSkills,
        agents: agentsRaw.agents,
    }
    const checkInvalid = (mutate, expectedFragment, label) => {
        const draft = structuredClone(rinaRaw)
        mutate(draft)
        const res = validateMaintenanceItem("agents", draft, ctx)
        assert.equal(res.ok, false, `${label} must be rejected, got ok=true`)
        assert.ok(res.errors.some(err => err.includes(expectedFragment)), `${label}: expected error containing "${expectedFragment}", got ${res.errors.join(" | ")}`)
    }

    // Legal self inline configuration passes (including explicit coverage omitted on source -> project default 100%).
    assert.deepEqual(validateMaintenanceItem("agents", structuredClone(rinaRaw), ctx), { ok: true, errors: [] })
    const defaultCovOk = structuredClone(rinaRaw)
    delete defaultCovOk.combatBuffs.corePassive.effects.find(r => r.id === "rina-potential-pen-ratio").coverage
    assert.deepEqual(validateMaintenanceItem("agents", defaultCovOk, ctx), { ok: true, errors: [] })

    checkInvalid(draft => {
        draft.combatBuffs.corePassive.buffModifiers[0].targetEffectIds = ["unknown_target_effect"]
    }, "不存在目标效果", "unknown target effect ID")

    checkInvalid(draft => {
        draft.combatBuffs.corePassive.buffModifiers[0].targetEffectIds = ["rina-potential-pen-ratio"]
    }, "必须是公式", "non-formula fixed target rule")

    checkInvalid(draft => {
        draft.combatBuffs.corePassive.buffModifiers[0].parameter = "undeclaredParameter"
    }, "未声明参数", "parameter missing from target formula.parameters")

    checkInvalid(draft => {
        draft.combatBuffs.corePassive.buffModifiers[0].sourceEffectId = "missing_source_effect"
    }, "不存在来源规则", "missing source rule in owner buff")

    checkInvalid(draft => {
        draft.combatBuffs.corePassive.buffModifiers[0].sourceBuffId = "agent:rina.does_not_exist"
    }, "来源 Buff 无法解析", "unknown sourceBuffId")

    checkInvalid(draft => {
        draft.combatBuffs.corePassive.buffModifiers[0].targetBuffIds = ["agent:rina.missing_target_buff"]
    }, "目标 Buff 无法", "unresolvable targetBuffId")

    checkInvalid(draft => {
        draft.combatBuffs.corePassive.effects.find(r => r.id === "rina-potential-pen-ratio").coverage = { default: "bad", min: 0, max: 1 }
    }, "覆盖率", "invalid source rule coverage default")

    // Resolvable explicit sourceBuffId (same agent's inline corePassive) also works.
    const explicitSameSource = structuredClone(rinaRaw)
    explicitSameSource.combatBuffs.corePassive.buffModifiers[0].sourceBuffId = "agent:rina.corePassive"
    assert.deepEqual(validateMaintenanceItem("agents", explicitSameSource, ctx), { ok: true, errors: [] })

    // Shared mechanism template branch checks.
    const buildTemplateAgent = () => {
        const draft = structuredClone(rinaRaw)
        const formulaTarget = {
            id: "tpl_formula",
            type: "formula",
            stat: "atkFlat",
            mode: "flat",
            target: { kind: "default" },
            source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x", label: { zhCN: "测试攻击" } },
            formula: { expression: "clamp(x * 0.3 + offset, 0, cap)", valueUnit: "storedValue", parameters: { offset: 0, cap: 1000 } },
            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        }
        const fixedTarget = {
            id: "tpl_fixed",
            type: "fixed",
            stat: "atkFlat",
            mode: "flat",
            value: 10,
            target: { kind: "default" },
            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        }
        draft.combatBuffs.sharedMechanisms.push(
            {
                id: "fixture_scale_target",
                name: { zhCN: "测试缩放目标机制" },
                effects: [formulaTarget, fixedTarget],
                buffModifiers: [],
            },
            {
                id: "fixture_scale_modifier",
                name: { zhCN: "测试缩放修饰机制" },
                effects: [{
                    id: "src_rate_rule",
                    type: "fixed",
                    stat: "atkFlat",
                    mode: "flat",
                    value: 5,
                    target: { kind: "default" },
                    coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                }],
                buffModifiers: [{
                    id: "tpl_scale_mod",
                    operation: "scaleFormulaParameterByCoverage",
                    parameter: "offset",
                    baseValue: 1.6,
                    sourceEffectId: "src_rate_rule",
                    targetMechanismId: "fixture_scale_target",
                    targetEffectIds: ["tpl_formula"],
                    label: { zhCN: "测试参数缩放" },
                }],
            },
        )
        return draft
    }
    const tplOk = buildTemplateAgent()
    assert.deepEqual(validateMaintenanceItem("agents", tplOk, ctx), { ok: true, errors: [] })

    // On disk, both consumers have empty effects and map different IDs on each side.
    const lucy = structuredClone(agentsRaw.agents.find(agent => agent.id === "lucy"))
    const cheerC4 = lucy.combatBuffs.sharedMechanisms.find(template => template.id === "cheer_on_crit_dmg")
    cheerC4.buffModifiers.push({
        id: "scale_cheer_bonus",
        operation: "scaleFormulaParameterByCoverage",
        parameter: "bonus",
        baseValue: 0,
        sourceEffectId: "cheer_on_crit_dmg_bonus",
        targetMechanismId: "cheer_on",
        targetEffectIds: ["cheer_on_atk"],
    })
    assert.deepEqual(validateMaintenanceItem("agents", lucy, ctx), { ok: true, errors: [] })
    const teammate = combatBuffData.teammates.find(group => group.id === "lucy")
    const buff = teammate.buffs.find(item => item.mechanismRef?.mechanismId === cheerC4.id)
    const teamContext = { ...ctx, agents: [lucy], teammates: [teammate], currentBuffId: buff.id }
    assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate, buff }, teamContext), { ok: true, errors: [] })
    cheerC4.buffModifiers.at(-1).parameter = "unknown"
    assert.equal(validateMaintenanceItem("teammate-buffs", { teammate, buff }, teamContext).ok, false)

    const tplNoCovOk = buildTemplateAgent()
    delete tplNoCovOk.combatBuffs.sharedMechanisms.find(m => m.id === "fixture_scale_modifier").effects[0].coverage
    assert.deepEqual(validateMaintenanceItem("agents", tplNoCovOk, ctx), { ok: true, errors: [] })

    const checkTplInvalid = (mutate, fragment, label) => {
        const draft = buildTemplateAgent()
        mutate(draft.combatBuffs.sharedMechanisms.find(m => m.id === "fixture_scale_modifier").buffModifiers[0])
        const res = validateMaintenanceItem("agents", draft, ctx)
        assert.equal(res.ok, false, `${label} template must be rejected`)
        assert.ok(res.errors.some(e => e.includes(fragment)), `${label}: expected "${fragment}" in ${res.errors.join(" | ")}`)
    }
    checkTplInvalid(m => { m.targetEffectIds = ["missing_template_rule"] }, "不存在效果模板 ID", "template unknown target effect")
    checkTplInvalid(m => { m.targetEffectIds = ["tpl_fixed"] }, "只能修饰公式", "template non-formula target")
    checkTplInvalid(m => { m.parameter = "unknown_param" }, "目标公式不存在参数", "template unknown parameter")
    checkTplInvalid(m => { m.sourceEffectId = "missing_src_template" }, "不存在来源规则模板", "template missing source rule")
    checkTplInvalid(m => { m.sourceBuffId = "agent:some.buff" }, "暂不支持跨 Buff sourceBuffId", "template cross-Buff sourceBuffId rejected explicitly")
}

{
    const readDataJson = name => JSON.parse(readFileSync(path.join(rootDir, "data", name), "utf8"))
    const r12StatRules = readDataJson("stat_rules.json")
    const r12Agents = readDataJson("agents.json").agents
    const r12AnomalyEffects = readDataJson("anomaly_effects.json").effects
    const anomalyType = effect => effect.settlementType === "disorder" || effect.settlementType === "turbulence" ? effect.settlementType : "attribute"
    const baseR12Context = {
        items: r12Agents,
        currentId: "rina",
        agentSkills: readDataJson("agent_skills.json").agentSkills,
        combatBuffs: readDataJson("combat_buffs.json"),
        anomalyEffects: r12AnomalyEffects.filter(item => anomalyType(item) === "attribute"),
        turbulenceEffects: r12AnomalyEffects.filter(item => anomalyType(item) === "turbulence"),
        disorderEffects: r12AnomalyEffects.filter(item => anomalyType(item) === "disorder"),
        driveDiscSets: readDataJson("drive_disc_sets.json").sets,
    }
    const r12Context = (statRules = r12StatRules) => statRules === null ? baseR12Context : { ...baseR12Context, statRules }

    const rinaBase = structuredClone(r12Agents.find(agent => agent.id === "rina"))
    const rinaWithSlot = (slot, value) => ({
        ...rinaBase,
        preferredDriveDiscs: {
            ...rinaBase.preferredDriveDiscs,
            mainStatLimits: { "4": [], "5": [], "6": [], [String(slot)]: value },
        },
    })
    const cleanAndValidate = (input, statRules = r12StatRules) => {
        const cleaned = cleanMaintenanceItem("agents", input)
        return { cleaned, result: validateMaintenanceItem("agents", cleaned, r12Context(statRules)) }
    }
    const assertExactMainStatError = (item, expectedLine, label, statRules = r12StatRules) => {
        const result = validateMaintenanceItem("agents", item, r12Context(statRules))
        assert.equal(result.ok, false, label + " must be rejected")
        assert.ok(result.errors.includes(expectedLine), label + ": expected exact " + expectedLine + ", got " + result.errors.join(" | "))
    }

    assert.equal(cleanAndValidate(rinaBase).result.ok, true)
    assert.equal(cleanAndValidate(rinaWithSlot(5, ["penRatio"])).result.ok, true, "legal slot-5 penRatio must pass")

    for (const [slot, stat] of [[4, "penRatio"], [6, "critRate"], [5, "anomalyMastery"], [4, "penFlat"], [4, "hpFlat"]]) {
        const expectedLine = "preferredDriveDiscs.mainStatLimits." + slot + "[0]: 不是该号位支持的推荐主词条。"
        assertExactMainStatError(cleanAndValidate(rinaWithSlot(slot, [stat])).cleaned, expectedLine, "clean slot-" + slot + " " + stat)
        assertExactMainStatError(rinaWithSlot(slot, [stat]), expectedLine, "raw slot-" + slot + " " + stat)
    }
    const mixed = cleanAndValidate(rinaWithSlot(4, ["atkPct", "penRatio"]))
    assert.deepEqual(
        mixed.result.errors.filter(error => error.startsWith("preferredDriveDiscs.mainStatLimits")),
        ["preferredDriveDiscs.mainStatLimits.4[1]: 不是该号位支持的推荐主词条。"],
        "only index 1 error reported for mixed array",
    )
    assertExactMainStatError(
        cleanAndValidate(rinaWithSlot(5, ["unknown-stat"])).cleaned,
        "preferredDriveDiscs.mainStatLimits.5[0]: 不是支持的属性。",
        "unknown stat keeps STAT_VALUES error",
    )

    assert.equal(cleanAndValidate(rinaWithSlot(4, [])).cleaned.preferredDriveDiscs.mainStatLimits, undefined, "all-empty omitted by clean")
    const partialClear = cleanAndValidate(rinaWithSlot(4, ["critRate"]))
    assert.deepEqual(partialClear.cleaned.preferredDriveDiscs.mainStatLimits, { "4": ["critRate"], "5": [], "6": [] })
    assert.equal(partialClear.result.ok, true, "partial empty slots compatible")
    assert.equal(validateMaintenanceItem("agents", { ...rinaBase, preferredDriveDiscs: {} }, r12Context()).ok, true)
    assert.equal(cleanAndValidate({ ...rinaBase, preferredDriveDiscs: { mainStatLimits: { "4": [] }, mainStats: { "4": ["penRatio"] } } }).result.ok, true, "explicit mainStatLimits wins over mainStats")

    for (const legacyPreferred of [{ mainStats: { 5: ["penRatio"] } }, { 5: ["penRatio"] }, { mainStatLimits: { 5: "penRatio" } }]) {
        const legacyInput = { ...rinaBase, preferredDriveDiscs: legacyPreferred }
        assert.equal(cleanAndValidate(legacyInput).result.ok, true, "legal legacy clean passes")
        assert.equal(validateMaintenanceItem("agents", legacyInput, r12Context()).ok, true, "legal legacy raw passes")
    }
    const wrongLegacy = { ...rinaBase, preferredDriveDiscs: { mainStats: { 4: ["penRatio"] } } }
    assertExactMainStatError(cleanAndValidate(wrongLegacy).cleaned, "preferredDriveDiscs.mainStatLimits.4[0]: 不是该号位支持的推荐主词条。", "legacy mainStats clean misplaced")
    assertExactMainStatError(wrongLegacy, "preferredDriveDiscs.mainStatLimits.4[0]: 不是该号位支持的推荐主词条。", "legacy mainStats raw misplaced")

    for (const badContainer of [[], 42, "abc"]) {
        const cleaned = cleanMaintenanceItem("agents", { ...rinaBase, preferredDriveDiscs: { mainStatLimits: badContainer } })
        assert.deepEqual(cleaned.preferredDriveDiscs.mainStatLimits, badContainer)
        assert.ok(validateMaintenanceItem("agents", cleaned, r12Context()).errors.includes("preferredDriveDiscs.mainStatLimits: 必须是对象。"))
    }
    const falsyItems = cleanAndValidate(rinaWithSlot(4, [null, "", false, 0, "critRate"])).result
    assert.deepEqual(
        falsyItems.errors.filter(error => error.startsWith("preferredDriveDiscs.mainStatLimits")),
        [0, 1, 2, 3].map(index => "preferredDriveDiscs.mainStatLimits.4[" + index + "]: 不是支持的属性。"),
        "falsy array elements are not swallowed by clean",
    )
    assert.equal(cleanAndValidate(rinaWithSlot(4, [0, false])).result.ok, false)
    assert.equal(cleanAndValidate({ ...rinaBase, preferredDriveDiscs: { mainStats: [] } }).result.ok, false, "invalid legacy mainStats container protected equally")

    const fakePools = { "4": ["penRatio"], "5": ["penRatio"], "6": ["penRatio"] }
    const forged = rinaWithSlot(4, ["penRatio"])
    forged.statRules = { driveDisc: { mainStatPools: fakePools } }
    forged.meta = { statRules: { driveDisc: { mainStatPools: fakePools } } }
    forged.preferredDriveDiscs.mainStatPools = fakePools
    const forgedSnapshot = structuredClone(forged)
    assertExactMainStatError(cleanAndValidate(forged).cleaned, "preferredDriveDiscs.mainStatLimits.4[0]: 不是该号位支持的推荐主词条。", "forged request pools ignored")
    assertExactMainStatError(forged, "preferredDriveDiscs.mainStatLimits.4[0]: 不是该号位支持的推荐主词条。", "forged request pools ignored raw")
    assert.deepEqual(forged, forgedSnapshot, "input not mutated by validation or clean")

    const widenedRules = structuredClone(r12StatRules)
    widenedRules.driveDisc.mainStatPools["4"].push("penRatio")
    assert.equal(cleanAndValidate(rinaWithSlot(4, ["penRatio"]), widenedRules).result.ok, true)
    const narrowedRules = structuredClone(r12StatRules)
    narrowedRules.driveDisc.mainStatPools["5"] = narrowedRules.driveDisc.mainStatPools["5"].filter(stat => stat !== "penRatio")
    assertExactMainStatError(cleanAndValidate(rinaWithSlot(5, ["penRatio"]), narrowedRules).cleaned, "preferredDriveDiscs.mainStatLimits.5[0]: 不是该号位支持的推荐主词条。", "narrowed pool context", narrowedRules)

    for (const context of [r12Context(null), r12Context({}), r12Context({ driveDisc: {} })]) {
        assert.equal(validateMaintenanceItem("agents", rinaWithSlot(4, ["penRatio"]), context).ok, true, "no pool context keeps legacy behavior")
        assert.equal(validateMaintenanceItem("agents", { ...rinaBase, preferredDriveDiscs: { mainStats: { 4: ["penRatio"] } } }, context).ok, true)
        assertInvalid("agents", rinaWithSlot(4, ["unknown-stat"]), "preferredDriveDiscs.mainStatLimits.4", context)
    }

    for (const agent of r12Agents) {
        const ctx = { ...r12Context(), currentId: agent.id }
        const rawErrors = validateMaintenanceItem("agents", agent, ctx).errors.filter(e => e.startsWith("preferredDriveDiscs.mainStatLimits"))
        const cleaned = cleanMaintenanceItem("agents", agent)
        const cleanErrors = validateMaintenanceItem("agents", cleaned, ctx).errors.filter(e => e.startsWith("preferredDriveDiscs.mainStatLimits"))
        assert.deepEqual(rawErrors, [], agent.id + " raw mainStatLimits valid")
        assert.deepEqual(cleanErrors, [], agent.id + " cleaned mainStatLimits valid")
    }
}
