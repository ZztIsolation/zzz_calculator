import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
} from "../backend/calculator.js"
import { optimizeDriveDiscs } from "../backend/driveDiscOptimizer.js"
import { COMBAT_BUFF_GOVERNED_STATS } from "../core/calculator-core.js"
import {
    CUSTOM_BUFF_OPTION_DEFINITIONS,
    CUSTOM_BUFF_SKILL_STAT_OPTIONS,
    CUSTOM_BUFF_STAT_OPTIONS,
    buildCustomBuffManualEntries,
    customBuffCoverageConfigFor,
    customBuffOptionGroupsForTarget,
    customBuffOptionMatchesQuery,
    customBuffOptionsForTarget,
    customBuffUiCategoriesForTarget,
    findCustomBuffOptionMatchForRule,
    isLegacyFullResReductionRule,
    normalizeCustomBuffEffect,
    normalizeCustomBuffStat,
    resolveCustomBuffOptionLabel,
    resolveCustomBuffOptionStat,
    resolveCustomBuffRuleCoverage,
    resolveCustomBuffTargetElement,
    sanitizeAddedCombatBuffs,
    unclassifiedCustomBuffCombatStats,
} from "../core/shared-combat.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)

function approxEqual(actual, expected, tolerance = 1e-6, label = "") {
    assert.ok(
        Math.abs(Number(actual) - Number(expected)) <= tolerance,
        `${label}: expected ${expected} (±${tolerance}), got ${actual}`,
    )
}

function makeCustomBuff({ id, name = "自定义 Buff", enabled, coverage, stats = [], effects = [], runtime } = {}) {
    return {
        id,
        sourceCategory: "custom",
        sourceKind: "custom",
        name: { zhCN: name },
        ...(enabled === false ? { enabled: false } : {}),
        ...(coverage ? { coverage } : {}),
        ...(runtime ? { runtime } : {}),
        stats,
        effects,
    }
}

function withCustomBuffs(baseInput, addedBuffs, runtimeInputs = {}) {
    const built = buildCustomBuffManualEntries(addedBuffs, runtimeInputs, {
        normalizeStat: stat => normalizeCustomBuffStat(stat, catalog.meta),
        normalizeEffect: normalizeCustomBuffEffect,
    })
    return {
        ...baseInput,
        combatBuffs: {
            ...(baseInput.combatBuffs ?? {}),
            manualStats: built.manualStats,
            manualEffects: built.manualEffects,
            runtimeInputs: {
                ...(baseInput.combatBuffs?.runtimeInputs ?? {}),
                ...runtimeInputs,
            },
        },
    }
}

function assertAllScorePathsMatch(input, label) {
    const standard = calculateInCombatPanel(catalog, input, { includeWhiteBox: true })
    const prepared = createInCombatPanelCalculator(catalog, input)
    const preparedResult = prepared.calculate(input.driveDiscs)
    const statIds = ["hpFlat", "hpPct", "atkFlat", "atkPct", "defFlat", "defPct", "critRate", "critDmg", "anomalyProficiency"]
    const setIds = ["inferno_metal", "woodpecker_electro"]
    const setIndexById = new Map(setIds.map((id, index) => [id, index]))
    const emptyStats = new Float64Array(statIds.length)
    const emptySets = new Int16Array(setIds.length)
    const summaryScore = prepared.scoreOnlyFromSummary(new Map(), new Map())
    const denseTarget = prepared.compileDensePanelScoreTarget?.({
        statIds,
        setIds,
        setIndexById,
    })

    approxEqual(preparedResult.damage.totalFinalDamage, standard.damage.totalFinalDamage, 1e-4, `${label} prepared vs standard`)
    if (!(input.driveDiscs ?? []).length) {
        approxEqual(summaryScore.finalDamage, standard.damage.totalFinalDamage, 1e-4, `${label} scoreOnlyFromSummary vs standard`)
        if (denseTarget) {
            const dense = denseTarget.scoreDense(emptyStats, emptySets)
            approxEqual(dense.finalDamage, standard.damage.totalFinalDamage, 1e-4, `${label} dense vs standard`)
            const fixedTarget = denseTarget.compileForSetCounts(emptySets)
            const fixed = fixedTarget.scoreScalar(emptyStats)
            approxEqual(fixed.finalDamage, standard.damage.totalFinalDamage, 1e-4, `${label} fixed-set vs standard`)
        }
    }
    return standard
}

// 1. Governance: every combat buff stat in calculator-core must be explicitly classified
{
    const unclassified = unclassifiedCustomBuffCombatStats(COMBAT_BUFF_GOVERNED_STATS)
    assert.deepEqual(
        unclassified,
        [],
        `All combat buff stats must be classified in CUSTOM_BUFF_STAT_GOVERNANCE, missing: ${unclassified.join(", ")}`,
    )

    const requiredNewPanelStats = [
        "hpFlat",
        "defFlat",
        "penFlat",
        "anomalyProficiency",
        "anomalyMasteryFlat",
        "anomalyMastery",
        "impactFlat",
        "impactPct",
        "energyRegenPct",
    ]
    for (const stat of requiredNewPanelStats) {
        assert.ok(
            CUSTOM_BUFF_STAT_OPTIONS.some(option => option[0] === stat),
            `CUSTOM_BUFF_STAT_OPTIONS should expose ${stat}`,
        )
    }

    // Native option groups must contain all options and hide resistance options for lumiflux
    const fireGroups = customBuffOptionGroupsForTarget("default", { damageElement: "fire" })
    assert.ok(fireGroups.length >= 6, "Default custom buff option groups should be populated")
    assert.ok(
        fireGroups.some(group => group.children.some(child => child.value === "defFlat" && child.label === "固定防御力")),
        "Default groups should include 固定防御力",
    )
    assert.ok(
        fireGroups.some(group => group.children.some(child => child.value === "enemyResReduction" && child.label === "全属性减抗%")),
        "Default groups should include 全属性减抗%",
    )
    assert.ok(
        fireGroups.some(group => group.children.some(child => child.value === "currentResReduction" && child.label === "火属性减抗%")),
        "Default groups should show concrete element label for currentResReduction",
    )

    const lumifluxDefault = customBuffOptionsForTarget("default", { damageElement: "lumiflux" })
    const lumifluxSkill = customBuffOptionsForTarget("skill", { damageElement: "lumiflux" })
    for (const list of [lumifluxDefault, lumifluxSkill]) {
        for (const hiddenId of ["enemyResReduction", "currentResReduction", "allResIgnore", "currentResIgnore"]) {
            assert.equal(
                list.some(item => item.id === hiddenId),
                false,
                `Lumiflux custom buff options should hide ${hiddenId}`,
            )
        }
    }

    // Skill-targeted options: symmetrical all + current res reduction, no disorderDamageBonus
    assert.equal(
        CUSTOM_BUFF_SKILL_STAT_OPTIONS.some(option => option[0] === "disorderDamageBonus"),
        false,
        "Skill-targeted custom buff options should not expose disorderDamageBonus",
    )
    assert.ok(
        CUSTOM_BUFF_SKILL_STAT_OPTIONS.some(option => option[0] === "enemyResReduction" && option[1] === "全属性减抗%"),
        "Skill-targeted custom buff options should expose 全属性减抗%",
    )
    assert.equal(resolveCustomBuffOptionStat("currentResReduction", "fire"), "enemyFireResReduction")
    assert.equal(resolveCustomBuffOptionStat("enemyResReduction", "fire"), "enemyResReduction")
    assert.equal(resolveCustomBuffOptionLabel("currentResReduction", { damageElement: "fire" }), "火属性减抗%")

    // Stable option matching: legacy hidden stat returns null instead of falling back to atkFlat
    assert.equal(
        findCustomBuffOptionMatchForRule({ stat: "fireCritDmg", value: 25, mode: "flat" }, "default"),
        null,
        "Legacy hidden stat fireCritDmg must not fall back to atkFlat",
    )
    const defIgnoreMatch = findCustomBuffOptionMatchForRule({ stat: "enemyDefIgnore", value: 15, mode: "flat" }, "default")
    assert.equal(defIgnoreMatch?.option?.id, "enemyDefIgnore")
    const legacyDefIgnoreMatch = findCustomBuffOptionMatchForRule({ stat: "enemyDefReduction", label: "无视防御率%", value: 15, mode: "flat" }, "default")
    assert.equal(legacyDefIgnoreMatch?.option?.id, "enemyDefIgnore")
    const fireResMatch = findCustomBuffOptionMatchForRule({ stat: "enemyFireResReduction", value: 15, mode: "flat" }, "default")
    assert.equal(fireResMatch?.option?.id, "currentResReduction")
    assert.equal(fireResMatch?.boundElement, "fire")
    assert.equal(isLegacyFullResReductionRule({ stat: "enemyResReduction", label: "火减抗%" }), true)
    assert.equal(isLegacyFullResReductionRule({ stat: "enemyResReduction", label: "全属性减抗%" }), false)

    // Mixed-element move vs all-moves element derivation on Soldier 11
    const s11Skill = catalog.agentSkills.find(item => item.id === "soldier_11" || item.agentId === "soldier_11")
    assert.ok(s11Skill, "Soldier 11 skill catalog should exist")
    assert.equal(
        resolveCustomBuffTargetElement({
            targetKind: "specific",
            skillTarget: { agentSkillId: s11Skill.id, categoryId: "basic", skillType: "basic", moveId: "warmup_sparks" },
            skillCatalog: s11Skill,
            fallbackElement: "fire",
        }),
        "physical",
        "Physical basic move should derive physical element",
    )
    assert.equal(
        resolveCustomBuffTargetElement({
            targetKind: "specific",
            skillTarget: { agentSkillId: s11Skill.id, categoryId: "basic", skillType: "basic", moveId: "fire_suppression" },
            skillCatalog: s11Skill,
            fallbackElement: "physical",
        }),
        "fire",
        "Fire basic move should derive fire element",
    )
    assert.equal(
        resolveCustomBuffTargetElement({
            targetKind: "specific",
            skillTarget: { agentSkillId: s11Skill.id, categoryId: "basic", skillType: "basic" },
            skillCatalog: s11Skill,
            fallbackElement: "fire",
        }),
        "fire",
        "Mixed-element all-moves category should fall back to active settlement element",
    )

    // Alias search must accurately match common player shorthand (e.g. 暴伤/爆伤 -> 暴击伤害%, 固防 -> 固定防御力)
    const defaultOptionsForSearch = customBuffOptionsForTarget("default", { damageElement: "fire" })
    for (const aliasQuery of ["暴伤", "爆伤"]) {
        const matchedIds = defaultOptionsForSearch
            .filter(item => customBuffOptionMatchesQuery(item, aliasQuery))
            .map(item => item.id)
        assert.ok(matchedIds.includes("critDmg"), `Alias search "${aliasQuery}" should match critDmg`)
    }
    assert.ok(
        defaultOptionsForSearch.filter(item => customBuffOptionMatchesQuery(item, "固防")).some(item => item.id === "defFlat"),
        'Alias search "固防" should match defFlat',
    )
    assert.ok(
        customBuffUiCategoriesForTarget("default", { damageElement: "fire" }).some(cat => cat.key === "common"),
        "UI categories should expose common category",
    )

    // Ensure unique definition IDs
    const ids = CUSTOM_BUFF_OPTION_DEFINITIONS.map(item => item.id)
    assert.equal(new Set(ids).size, ids.length, "All custom buff option IDs must be unique")
}

// 2. Fixed DEF +300 (100% / 50% / 0%) on Claret + all 9 new panel stats + Rupture HP -> Sheer Force
{
    const claretAgent = catalog.agents.find(agent => agent.id === "claret")
    assert.ok(claretAgent, "Claret should exist in catalog")
    const claretWEngine = catalog.wEngines.find(item => item.specialty === "armorer") ?? catalog.wEngines[0]
    const claretBaseInput = {
        agentId: claretAgent.id,
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: claretWEngine.id,
        wEngineLevel: 60,
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [] },
        damage: {
            mode: "single",
            selectedEventId: "claret-sharp",
            events: [
                {
                    id: "claret-sharp",
                    kind: "sharp",
                    damageElement: "electric",
                    skillMultiplier: 500,
                    count: 1,
                    stunned: true,
                    critMode: "expected",
                },
            ],
            target: { defense: 952.8, resistance: 0, stunMultiplier: 150 },
        },
    }
    const baseResult = assertAllScorePathsMatch(claretBaseInput, "claret base")

    const defFull = makeCustomBuff({
        id: "custom-def-100",
        name: "固定防御测试",
        stats: [{ id: "r1", stat: "defFlat", label: "固定防御力", value: 300, mode: "flat", basis: null }],
    })
    const res100 = assertAllScorePathsMatch(withCustomBuffs(claretBaseInput, [defFull]), "claret defFlat 100%")
    approxEqual(res100.inCombat.panel.def - baseResult.inCombat.panel.def, 300, 1e-6, "defFlat +300 at 100%")
    assert.ok(res100.damage.totalFinalDamage > baseResult.damage.totalFinalDamage, "defFlat +300 should raise sharp damage")

    const defHalf = makeCustomBuff({
        id: "custom-def-50",
        name: "固定防御半覆盖",
        stats: [{ id: "r1", stat: "defFlat", label: "固定防御力", value: 300, mode: "flat", basis: null, coverage: customBuffCoverageConfigFor(0.5) }],
    })
    const res50 = assertAllScorePathsMatch(withCustomBuffs(claretBaseInput, [defHalf]), "claret defFlat 50%")
    approxEqual(res50.inCombat.panel.def - baseResult.inCombat.panel.def, 150, 1e-6, "defFlat +300 at 50% coverage")

    const defZero = makeCustomBuff({
        id: "custom-def-0",
        name: "固定防御零覆盖",
        stats: [{ id: "r1", stat: "defFlat", label: "固定防御力", value: 300, mode: "flat", basis: null, coverage: customBuffCoverageConfigFor(0) }],
    })
    const res0 = assertAllScorePathsMatch(withCustomBuffs(claretBaseInput, [defZero]), "claret defFlat 0%")
    approxEqual(res0.inCombat.panel.def, baseResult.inCombat.panel.def, 1e-6, "defFlat +300 at 0% coverage")
    approxEqual(res0.damage.totalFinalDamage, baseResult.damage.totalFinalDamage, 1e-6, "0% coverage damage unchanged")

    // Out-of-combat DEF% + 50% coverage consistency across all score paths
    const oocDefHalf = makeCustomBuff({
        id: "custom-ooc-def-50",
        name: "局外防御半覆盖",
        stats: [{ id: "r1", stat: "defPct", label: "局外防御力%", value: 20, mode: "pct", basis: "outOfCombatDef", coverage: customBuffCoverageConfigFor(0.5) }],
    })
    const resOocDef50 = assertAllScorePathsMatch(withCustomBuffs(claretBaseInput, [oocDefHalf]), "claret outOfCombatDef 50%")
    approxEqual(resOocDef50.inCombat.panel.def - baseResult.inCombat.panel.def, baseResult.outOfCombat.panel.def * 0.1, 1e-6, "outOfCombatDef 20% * 50%")

    // Remaining newly exposed panel stats
    const panelBuffs = [
        makeCustomBuff({ id: "c-penflat", stats: [{ id: "r-pf", stat: "penFlat", label: "穿透值", value: 50, mode: "flat" }] }),
        makeCustomBuff({ id: "c-ap", stats: [{ id: "r-ap", stat: "anomalyProficiency", label: "异常精通", value: 75, mode: "flat" }] }),
        makeCustomBuff({ id: "c-amf", stats: [{ id: "r-amf", stat: "anomalyMasteryFlat", label: "固定异常掌控", value: 30, mode: "flat" }] }),
        makeCustomBuff({ id: "c-amp", stats: [{ id: "r-amp", stat: "anomalyMastery", label: "异常掌控%", value: 20, mode: "flat" }] }),
        makeCustomBuff({ id: "c-impf", stats: [{ id: "r-impf", stat: "impactFlat", label: "固定冲击力", value: 18, mode: "flat" }] }),
        makeCustomBuff({ id: "c-impp", stats: [{ id: "r-impp", stat: "impactPct", label: "冲击力%", value: 10, mode: "flat" }] }),
        makeCustomBuff({ id: "c-er", stats: [{ id: "r-er", stat: "energyRegenPct", label: "能量自动回复%", value: 25, mode: "flat" }] }),
    ]
    const allNewPanelRes = calculateInCombatPanel(catalog, withCustomBuffs(claretBaseInput, panelBuffs))
    approxEqual(allNewPanelRes.inCombat.panel.penFlat - baseResult.inCombat.panel.penFlat, 50, 1e-6, "penFlat +50")
    approxEqual(allNewPanelRes.inCombat.panel.anomalyProficiency - baseResult.inCombat.panel.anomalyProficiency, 75, 1e-6, "anomalyProficiency +75")
    approxEqual(
        allNewPanelRes.inCombat.panel.anomalyMastery,
        baseResult.outOfCombat.panel.anomalyMastery * 1.2 + 30,
        1e-6,
        "anomalyMastery +20% and +30 flat",
    )
    approxEqual(
        allNewPanelRes.inCombat.panel.impact,
        baseResult.outOfCombat.panel.impact * 1.1 + 18,
        1e-6,
        "impact +10% and +18 flat",
    )
    approxEqual(
        allNewPanelRes.inCombat.panel.energyRegen,
        baseResult.outOfCombat.panel.energyRegen * 1.25,
        1e-6,
        "energyRegen +25%",
    )

    // Rupture HP +1000 -> Sheer Force +100
    const yixuan = catalog.agents.find(agent => agent.id === "yixuan")
    assert.ok(yixuan, "Yixuan should exist")
    const ruptureWEngine = catalog.wEngines.find(item => item.specialty === "rupture") ?? catalog.wEngines[0]
    const yixuanBaseInput = {
        agentId: yixuan.id,
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: ruptureWEngine.id,
        wEngineLevel: 60,
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [] },
        damage: {
            mode: "single",
            selectedEventId: "sheer-1",
            events: [
                {
                    id: "sheer-1",
                    kind: "sheer",
                    damageElement: "ether",
                    skillMultiplier: 500,
                    count: 1,
                    stunned: true,
                    critMode: "expected",
                },
            ],
            target: { defense: 952.8, resistance: 0, stunMultiplier: 150 },
        },
    }
    const yixuanBase = assertAllScorePathsMatch(yixuanBaseInput, "yixuan base")
    const hpBuff = makeCustomBuff({
        id: "custom-hp-1000",
        name: "固定生命",
        stats: [{ id: "r-hp", stat: "hpFlat", label: "固定生命值", value: 1000, mode: "flat" }],
    })
    const yixuanHp = assertAllScorePathsMatch(withCustomBuffs(yixuanBaseInput, [hpBuff]), "yixuan hpFlat +1000")
    approxEqual(yixuanHp.inCombat.panel.hp - yixuanBase.inCombat.panel.hp, 1000, 1e-6, "Yixuan in-combat HP +1000")
    approxEqual(yixuanHp.inCombat.panel.sheerForce - yixuanBase.inCombat.panel.sheerForce, 100, 1e-6, "Yixuan Sheer Force +100")

    // Multi-source same-stat white-box isolation (3 fixed DEF custom buffs)
    const threeDefBuffs = [
        makeCustomBuff({ id: "cb-a", name: "模拟队友 A", stats: [{ id: "cb-a-r1", stat: "defFlat", label: "固定防御力", value: 300, mode: "flat" }] }),
        makeCustomBuff({ id: "cb-b", name: "模拟队友 B", stats: [{ id: "cb-b-r1", stat: "defFlat", label: "固定防御力", value: 150, mode: "flat" }] }),
        makeCustomBuff({ id: "cb-c", name: "自定义环境", stats: [{ id: "cb-c-r1", stat: "defFlat", label: "固定防御力", value: 100, mode: "flat" }] }),
    ]
    const threeDefRes = calculateInCombatPanel(catalog, withCustomBuffs(claretBaseInput, threeDefBuffs), { includeWhiteBox: true })
    approxEqual(threeDefRes.inCombat.panel.def - baseResult.inCombat.panel.def, 550, 1e-6, "3 custom defFlat should sum to +550")
    const defRow = threeDefRes.damage.events[0].whiteBoxRows.find(row => row.label?.includes("防御"))
    assert.ok(defRow, "Sharp whitebox should include DEF row")
    const manualSources = (defRow.sources ?? []).filter(source => source.category === "manual" || source.sourceType === "manual")
    assert.ok(manualSources.some(s => String(s.label).includes("模拟队友 A")), "Whitebox should show 模拟队友 A")
    assert.ok(manualSources.some(s => String(s.label).includes("模拟队友 B")), "Whitebox should show 模拟队友 B")
    assert.ok(manualSources.some(s => String(s.label).includes("自定义环境")), "Whitebox should show 自定义环境")
}

// 3. Single-element vs all-element RES reduction & specific all-moves on Soldier 11 + enable/disable + enemyDefIgnore whitebox
{
    const attackWEngine = catalog.wEngines.find(item => item.specialty === "attack") ?? catalog.wEngines[0]
    const s11SkillSet = catalog.agentSkills.find(item => item.id === "soldier_11" || item.agentId === "soldier_11")
    const s11BasicCategory = s11SkillSet.categories.find(cat => cat.id === "basic")
    const s11PhysMove = s11BasicCategory.moves.find(move => move.damageElement === "physical")
    const s11FireMove = s11BasicCategory.moves.find(move => move.damageElement === "fire")
    const s11ChainCategory = s11SkillSet.categories.find(cat => cat.id === "chain")
    const s11UltMove = s11ChainCategory.moves.find(move => move.skillType === "ultimate") ?? s11ChainCategory.moves[0]
    const s11Input = {
        agentId: "soldier_11",
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: attackWEngine.id,
        wEngineLevel: 60,
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [] },
        damage: {
            mode: "custom",
            selectedEventId: "ev-phys",
            events: [
                {
                    id: "ev-phys",
                    kind: "direct",
                    damageElement: "physical",
                    skillRef: { agentSkillId: s11SkillSet.id, categoryId: s11BasicCategory.id, moveId: s11PhysMove.id, rowId: s11PhysMove.rows[0].id },
                    skillMultiplier: 100,
                    count: 1,
                    stunned: true,
                    critMode: "nonCrit",
                },
                {
                    id: "ev-fire",
                    kind: "direct",
                    damageElement: "fire",
                    skillRef: { agentSkillId: s11SkillSet.id, categoryId: s11BasicCategory.id, moveId: s11FireMove.id, rowId: s11FireMove.rows[0].id },
                    skillMultiplier: 100,
                    count: 1,
                    stunned: true,
                    critMode: "nonCrit",
                },
                {
                    id: "ev-ult",
                    kind: "direct",
                    damageElement: "fire",
                    skillRef: { agentSkillId: s11SkillSet.id, categoryId: s11ChainCategory.id, moveId: s11UltMove.id, rowId: s11UltMove.rows[0].id },
                    skillMultiplier: 100,
                    count: 1,
                    stunned: true,
                    critMode: "nonCrit",
                },
            ],
            target: { defense: 952.8, resistance: 0, stunMultiplier: 150 },
        },
    }
    const baseS11 = assertAllScorePathsMatch(s11Input, "s11 base")
    const basePhys = baseS11.damage.events[0].finalDamage
    const baseFire = baseS11.damage.events[1].finalDamage
    const baseUlt = baseS11.damage.events[2].finalDamage

    // Fire-only RES reduction 15%: only fire events gain 15%, physical basic stays exact
    const fireResBuff = makeCustomBuff({
        id: "s11-fire-res",
        name: "火属性减抗",
        stats: [{ id: "r-fres", stat: "enemyFireResReduction", label: "火属性减抗%", value: 15, mode: "flat" }],
    })
    const fireResOut = assertAllScorePathsMatch(withCustomBuffs(s11Input, [fireResBuff]), "s11 fire-only res reduction")
    approxEqual(fireResOut.damage.events[0].finalDamage, basePhys, 1e-6, "Fire-only res reduction must not affect physical hit")
    approxEqual(fireResOut.damage.events[1].finalDamage, baseFire * 1.15, 1e-4, "Fire-only res reduction boosts fire basic +15%")
    approxEqual(fireResOut.damage.events[2].finalDamage, baseUlt * 1.15, 1e-4, "Fire-only res reduction boosts fire ult +15%")

    // All-element RES reduction 15%: all events gain 15%
    const allResBuff = makeCustomBuff({
        id: "s11-all-res",
        name: "全属性减抗",
        stats: [{ id: "r-ares", stat: "enemyResReduction", label: "全属性减抗%", value: 15, mode: "flat" }],
    })
    const allResOut = assertAllScorePathsMatch(withCustomBuffs(s11Input, [allResBuff]), "s11 all res reduction")
    approxEqual(allResOut.damage.events[0].finalDamage, basePhys * 1.15, 1e-4, "All-res reduction boosts physical hit")
    approxEqual(allResOut.damage.events[1].finalDamage, baseFire * 1.15, 1e-4, "All-res reduction boosts fire hit")

    // Specific all-moves (Soldier 11 basic, without moveId): boosts both basic moves, leaves ult untouched
    const allBasicBuff = makeCustomBuff({
        id: "s11-all-basic",
        name: "普攻全部招式增伤",
        effects: [{
            id: "r-basic",
            type: "fixed",
            stat: "dmgBonus",
            label: "技能目标伤害加成%",
            value: 30,
            mode: "flat",
            target: {
                kind: "skill",
                skillTargets: [{ kind: "specific", agentSkillId: "soldier_11", categoryId: "basic", skillType: "basic" }],
            },
        }],
    })
    const allBasicOut = assertAllScorePathsMatch(withCustomBuffs(s11Input, [allBasicBuff]), "s11 all basic moves")
    assert.ok(allBasicOut.damage.events[0].finalDamage > basePhys, "All basic moves should boost physical basic")
    assert.ok(allBasicOut.damage.events[1].finalDamage > baseFire, "All basic moves should boost fire basic")
    approxEqual(allBasicOut.damage.events[2].finalDamage, baseUlt, 1e-6, "All basic moves must not affect ultimate")

    // Disabled buff is completely excluded from calculation
    const disabledBuff = makeCustomBuff({
        id: "s11-disabled",
        name: "停用增益",
        enabled: false,
        stats: [{ id: "r-dis", stat: "atkFlat", label: "固定攻击力", value: 1000, mode: "flat" }],
    })
    const disabledOut = assertAllScorePathsMatch(withCustomBuffs(s11Input, [disabledBuff]), "s11 disabled buff")
    approxEqual(disabledOut.inCombat.panel.atk, baseS11.inCombat.panel.atk, 1e-6, "Disabled custom buff must not change ATK")
    approxEqual(disabledOut.damage.totalFinalDamage, baseS11.damage.totalFinalDamage, 1e-6, "Disabled custom buff must not change damage")

    // enemyDefIgnore vs enemyDefReduction separate identity in whitebox
    const defPairBuffs = [
        makeCustomBuff({ id: "cb-def-red", name: "减防来源", stats: [{ id: "r-dr", stat: "enemyDefReduction", label: "敌方减防率%", value: 20, mode: "flat" }] }),
        makeCustomBuff({ id: "cb-def-ign", name: "无视防御来源", stats: [{ id: "r-di", stat: "enemyDefIgnore", label: "无视防御率%", value: 15, mode: "flat" }] }),
    ]
    const defPairOut = calculateInCombatPanel(catalog, withCustomBuffs(s11Input, defPairBuffs), { includeWhiteBox: true })
    const defZone = defPairOut.damage.events[0].whiteBoxRows.find(row => row.key === "target.defense")
    assert.ok(defZone, "Defense zone should exist in whitebox")
    const defSourceLabels = (defZone.sources ?? []).map(item => `${item.label}:${item.displayValue ?? ""}`).join(" | ")
    assert.ok(defSourceLabels.includes("减防来源"), "Defense whitebox should preserve 减防来源")
    assert.ok(defSourceLabels.includes("无视防御来源"), "Defense whitebox should preserve 无视防御来源")

    // White-box labels: legacy full-res buff labeled "火减抗%" must surface as 全属性减抗%, and skill-targeted buff must not duplicate label
    const legacyFullResAndSkillBuffs = [
        makeCustomBuff({
            id: "legacy-fire-full-res",
            name: "火减抗%",
            stats: [{ id: "r-res", stat: "enemyResReduction", label: "火减抗%", value: 15, mode: "flat" }],
        }),
        makeCustomBuff({
            id: "skill-dmg-dedup",
            name: "技能目标伤害加成%",
            effects: [{
                id: "r-skill-dmg",
                type: "fixed",
                stat: "dmgBonus",
                label: "技能目标伤害加成%",
                value: 25,
                mode: "flat",
                target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "basic" }] },
            }],
        }),
    ]
    const wbCheck = calculateInCombatPanel(catalog, withCustomBuffs(s11Input, legacyFullResAndSkillBuffs), { includeWhiteBox: true })
    const physResZone = wbCheck.damage.events[0].whiteBoxRows.find(row => row.key === "target.resistance")
    const physResLabels = (physResZone?.sources ?? []).map(item => String(item.label ?? ""))
    assert.ok(physResLabels.some(label => label.includes("全属性减抗%")), `Legacy full res whitebox should say 全属性减抗%, got: ${physResLabels.join(" | ")}`)
    assert.equal(physResLabels.some(label => label.includes("火减抗")), false, `Legacy full res whitebox must not say 火减抗, got: ${physResLabels.join(" | ")}`)
    const dmgZone = wbCheck.damage.events[0].whiteBoxRows.find(row => row.key === "bonus.damage")
    const dmgLabels = (dmgZone?.sources ?? []).map(item => String(item.label ?? ""))
    assert.ok(dmgLabels.includes("自定义｜技能目标伤害加成%"), `Skill dmg whitebox should be deduplicated, got: ${dmgLabels.join(" | ")}`)
    assert.equal(dmgLabels.some(label => label.includes("技能目标伤害加成%｜技能目标伤害加成%")), false, `Skill dmg whitebox must not duplicate label, got: ${dmgLabels.join(" | ")}`)
}

// 4. Sanitization & coverage priority contract
{
    const sanitized = sanitizeAddedCombatBuffs([
        makeCustomBuff({
            id: "legacy-cov-buff",
            name: "旧覆盖率",
            enabled: false,
            coverage: customBuffCoverageConfigFor(0.4),
            stats: [{
                id: "r-cov",
                optionId: "critDmg",
                stat: "critDmg",
                label: "暴击伤害%",
                value: 30,
                mode: "flat",
                coverage: customBuffCoverageConfigFor(0),
            }],
        }),
    ], catalog.meta)
    assert.equal(sanitized.length, 1)
    assert.equal(sanitized[0].enabled, false, "sanitizeAddedCombatBuffs must keep enabled: false")
    assert.equal(sanitized[0].coverage.default, 0.4, "sanitizeAddedCombatBuffs must keep buff coverage")
    assert.equal(sanitized[0].stats[0].coverage.default, 0, "sanitizeAddedCombatBuffs must keep 0% rule coverage")
    assert.equal(sanitized[0].stats[0].optionId, "critDmg", "sanitizeAddedCombatBuffs must keep optionId")

    // Priority: field-merged external runtimeInputs[buff.id] > buff.runtime > rule.coverage.default > buff.coverage.default > 1
    const sampleRule = { id: "r1", stat: "atkFlat", value: 100, coverage: { default: 0.6, min: 0, max: 1, step: 0.05 } }
    const sampleBuff = { id: "b1", coverage: { default: 0.4, min: 0, max: 1, step: 0.05 }, runtime: { effects: { r1: { coverage: 0.7 } } } }
    assert.equal(resolveCustomBuffRuleCoverage(sampleRule, sampleBuff, { effects: { r1: { coverage: 0.2 } } }).coverage, 0.2)
    assert.equal(resolveCustomBuffRuleCoverage(sampleRule, sampleBuff, null).coverage, 0.7)
    // Partial external runtime without coverage must NOT wipe buff.runtime coverage (including 0%)
    const zeroOwnBuff = { id: "b-zero", runtime: { effects: { r: { coverage: 0 } } } }
    const halfRule = { id: "r", stat: "defFlat", value: 300, coverage: { default: 0.5, min: 0, max: 1, step: 0.05 } }
    assert.equal(
        resolveCustomBuffRuleCoverage(halfRule, zeroOwnBuff, { effects: { r: { enabled: true } } }).coverage,
        0,
        "Field-level runtime merge must keep buff.runtime 0% coverage when external runtime only specifies enabled",
    )
    // Undeclared coverage (neither rule.coverage nor buff.coverage) must ignore injected runtime coverage
    assert.equal(
        resolveCustomBuffRuleCoverage({ id: "r1", stat: "defFlat", value: 300 }, { id: "b-undeclared" }, { coverage: 0 }).hasCoverage,
        false,
        "Undeclared coverage must ignore external runtime coverage injection",
    )
    assert.equal(
        resolveCustomBuffRuleCoverage({ id: "r1", stat: "defFlat", value: 300 }, { id: "b-undeclared" }, { coverage: 0 }).coverage,
        1,
    )
    // Legacy stat without explicit id must use canonical legacy-1 matching effectRules()
    const legacyNoIdBuff = makeCustomBuff({
        id: "legacy-no-id",
        stats: [{ stat: "defFlat", label: "固定防御力", value: 300, mode: "flat", coverage: customBuffCoverageConfigFor(0.5) }],
    })
    const legacyNoIdBuilt = buildCustomBuffManualEntries([legacyNoIdBuff], {
        "legacy-no-id": { effects: { "legacy-1": { coverage: 0 } } },
    }, {
        normalizeStat: stat => normalizeCustomBuffStat(stat, catalog.meta),
        normalizeEffect: normalizeCustomBuffEffect,
    })
    assert.equal(legacyNoIdBuilt.manualStats[0].ruleId, "legacy-1")
    assert.equal(legacyNoIdBuilt.manualStats[0].runtimeInput.effects["legacy-1"].coverage, 0)
    assert.equal(resolveCustomBuffRuleCoverage(sampleRule, { id: "b1", coverage: { default: 0.4 } }, null).coverage, 0.6)
    assert.equal(resolveCustomBuffRuleCoverage({ id: "r1", stat: "atkFlat", value: 100 }, { id: "b1", coverage: { default: 0.4 } }, null).coverage, 0.4)
    assert.equal(resolveCustomBuffRuleCoverage({ id: "r1", stat: "atkFlat", value: 100 }, { id: "b1" }, null).coverage, 1)
}

// 5. Negative custom buffs: exact-super-bound must match brute force Top 10 (no mis-pruning), while disabled/0% stay fast
{
    function makeDisc(id, setId, partition, mainStat, subStats) {
        return {
            id,
            ownerId: "default",
            setId,
            setName: catalog.driveDiscSetsMap.get(setId)?.name?.zhCN ?? setId,
            partition,
            rarity: "S",
            level: 15,
            maxLevel: 15,
            locked: false,
            equippedBy: null,
            mainStat: { stat: mainStat.stat, value: mainStat.value },
            subStats: subStats.map(([stat, value]) => ({ stat, value })),
        }
    }

    const set4 = "inferno_metal"
    const set2 = "woodpecker_electro"
    // Build a compact 3*3*3*2*1*1 = 54-combo inventory with trade-offs between ATK and Crit
    const inventory = [
        makeDisc("d1-a", set4, 1, { stat: "hpFlat", value: 2200 }, [["atkPct", 18], ["atkFlat", 57], ["critRate", 2.4], ["critDmg", 4.8]]),
        makeDisc("d1-b", set4, 1, { stat: "hpFlat", value: 2200 }, [["critRate", 12], ["critDmg", 19.2], ["atkPct", 3], ["hpFlat", 112]]),
        makeDisc("d1-c", set4, 1, { stat: "hpFlat", value: 2200 }, [["critRate", 7.2], ["critDmg", 14.4], ["atkPct", 9], ["penFlat", 18]]),
        makeDisc("d2-a", set4, 2, { stat: "atkFlat", value: 316 }, [["atkPct", 18], ["atkFlat", 76], ["critRate", 2.4], ["critDmg", 4.8]]),
        makeDisc("d2-b", set4, 2, { stat: "atkFlat", value: 316 }, [["critRate", 9.6], ["critDmg", 24], ["hpPct", 3], ["defFlat", 15]]),
        makeDisc("d2-c", set4, 2, { stat: "atkFlat", value: 316 }, [["critRate", 7.2], ["critDmg", 14.4], ["atkPct", 9], ["defPct", 4.8]]),
        makeDisc("d3-a", set4, 3, { stat: "defFlat", value: 184 }, [["atkPct", 15], ["atkFlat", 57], ["critRate", 2.4], ["critDmg", 4.8]]),
        makeDisc("d3-b", set4, 3, { stat: "defFlat", value: 184 }, [["critRate", 9.6], ["critDmg", 19.2], ["hpPct", 3], ["defFlat", 15]]),
        makeDisc("d3-c", set4, 3, { stat: "defFlat", value: 184 }, [["critRate", 4.8], ["critDmg", 9.6], ["atkPct", 12], ["penFlat", 9]]),
        makeDisc("d4-a", set4, 4, { stat: "critDmg", value: 48 }, [["atkPct", 12], ["critRate", 4.8], ["hpFlat", 112], ["defFlat", 15]]),
        makeDisc("d4-b", set4, 4, { stat: "critRate", value: 24 }, [["critDmg", 14.4], ["atkPct", 6], ["hpPct", 3], ["defPct", 4.8]]),
        makeDisc("d5-a", set2, 5, { stat: "fireDmg", value: 30 }, [["critRate", 7.2], ["critDmg", 14.4], ["atkPct", 6], ["atkFlat", 19]]),
        makeDisc("d6-a", set2, 6, { stat: "atkPct", value: 30 }, [["critRate", 7.2], ["critDmg", 14.4], ["atkFlat", 19], ["penFlat", 9]]),
    ]

    const attackWEngineForOpt = catalog.wEngines.find(item => item.specialty === "attack") ?? catalog.wEngines[0]
    const s11SkillForOpt = catalog.agentSkills.find(item => item.id === "soldier_11" || item.agentId === "soldier_11")
    const s11BasicForOpt = s11SkillForOpt.categories.find(cat => cat.id === "basic")
    const s11FireMoveForOpt = s11BasicForOpt.moves.find(move => move.damageElement === "fire")
    const optBase = {
        agentId: "soldier_11",
        agentLevel: 60,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: attackWEngineForOpt.id,
        wEngineLevel: 60,
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds: [] },
        damage: {
            mode: "single",
            selectedEventId: "ev-fire",
            events: [
                {
                    id: "ev-fire",
                    kind: "direct",
                    damageElement: "fire",
                    skillRef: { agentSkillId: s11SkillForOpt.id, categoryId: s11BasicForOpt.id, moveId: s11FireMoveForOpt.id, rowId: s11FireMoveForOpt.rows[0].id },
                    skillMultiplier: 400,
                    count: 1,
                    stunned: true,
                    critMode: "expected",
                },
            ],
            target: { defense: 952.8, resistance: 0, stunMultiplier: 150 },
        },
    }

    const negCases = [
        {
            name: "outOfCombatAtk -120% + atkFlat +1500",
            buffs: [
                makeCustomBuff({ id: "neg-1", stats: [{ id: "r1", stat: "atkPct", label: "局外攻击力%", value: -120, mode: "pct", basis: "outOfCombatAtk" }] }),
                makeCustomBuff({ id: "pos-1", stats: [{ id: "r2", stat: "atkFlat", label: "固定攻击力", value: 1500, mode: "flat" }] }),
            ],
        },
        {
            name: "critDmg -60%",
            buffs: [
                makeCustomBuff({ id: "neg-cd", stats: [{ id: "r3", stat: "critDmg", label: "暴击伤害%", value: -60, mode: "flat" }] }),
            ],
        },
    ]

    for (const testCase of negCases) {
        const input = withCustomBuffs(optBase, testCase.buffs)
        const prepared = createInCombatPanelCalculator(catalog, input)
        const meta = prepared.optimizerStatMetadata()
        assert.equal(meta.safeForSuperBound, false, `${testCase.name}: safeForSuperBound must be false`)
        assert.equal(meta.strictMonotonic, false, `${testCase.name}: strictMonotonic must be false`)

        const store = { driveDiscs: inventory }
        const exactRes = optimizeDriveDiscs(catalog, store, {
            ...input,
            settings: {
                objective: "damage",
                algorithm: "exact-super-bound",
                fourPieceSetIds: [set4],
                twoPieceSetIds: [set2],
                enableUpperBoundPruning: true,
            },
        })
        const bruteRes = optimizeDriveDiscs(catalog, store, {
            ...input,
            settings: {
                objective: "damage",
                algorithm: "exact-legacy",
                fourPieceSetIds: [set4],
                twoPieceSetIds: [set2],
                enableUpperBoundPruning: false,
            },
        })
        assert.equal(exactRes.results.length, bruteRes.results.length, `${testCase.name}: Top N length must match brute force`)
        assert.equal(exactRes.results.length, 10, `${testCase.name}: should return full Top 10`)
        assert.deepEqual(
            exactRes.results.map(item => item.driveDiscs.map(d => d.id)),
            bruteRes.results.map(item => item.driveDiscs.map(d => d.id)),
            `${testCase.name}: Top 10 disc IDs and order must match brute force`,
        )
        for (let i = 0; i < exactRes.results.length; i++) {
            approxEqual(exactRes.results[i].score, bruteRes.results[i].score, 1e-4, `${testCase.name} rank ${i + 1} score`)
        }
    }

    // Disabled negative buff or 0% coverage negative buff must NOT disable safeForSuperBound / strictMonotonic
    const inactiveNegatives = [
        makeCustomBuff({ id: "neg-off", enabled: false, stats: [{ id: "r1", stat: "critDmg", label: "暴击伤害%", value: -60, mode: "flat" }] }),
        makeCustomBuff({ id: "neg-zero", stats: [{ id: "r2", stat: "critDmg", label: "暴击伤害%", value: -60, mode: "flat", coverage: customBuffCoverageConfigFor(0) }] }),
    ]
    const inactiveMeta = createInCombatPanelCalculator(catalog, withCustomBuffs(optBase, inactiveNegatives)).optimizerStatMetadata()
    assert.equal(inactiveMeta.safeForSuperBound, true, "Inactive/0% negative custom buffs must keep safeForSuperBound true")
    assert.equal(inactiveMeta.strictMonotonic, true, "Inactive/0% negative custom buffs must keep strictMonotonic true")
}

console.log("custom buffs tests passed")
