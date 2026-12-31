import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { cleanMaintenanceItem } from "../../backend/server.js"
import { validateMaintenanceItem } from "../../core/maintenanceValidation.js"
import { characterInput, characterStore } from "./pr81-characters.js"

const robinSet = "zzz_wiki_1907"
const skillKey = "agent:robin.skill.test_cond_formula"
const defRequirement = { outOfCombatStat: { stat: "def", min: 950 } }

function settings(four, two, reachHp = null) {
    return {
        fourPieceSetIds: [four], twoPieceSetIds: [two], fourPieceBuffDefaultsResolved: true,
        mainStatLimits: { 4: [], 5: [], 6: [] }, minimums: {},
        objectiveMode: reachHp === null ? "damage" : "priority",
        optimizationPriorities: reachHp === null ? [] : [{ type: "reach", stat: "hp", value: reachHp }, { type: "output" }],
    }
}

// Put every threshold-crossing candidate beyond the initial low-stat samples.
function variantsOnFirstDisc(store, lowCount, highCount, change) {
    const [first, ...others] = store.driveDiscs
    const variants = Array.from({ length: lowCount + highCount }, (_, i) => {
        const disc = structuredClone(first)
        disc.id = i < lowCount ? `low-${i}` : `high-${i - lowCount}`
        disc.source.sequence = i + 1
        if (i >= lowCount) change(disc)
        return disc
    })
    return { ...store, driveDiscs: [...variants, ...others] }
}

function robinStore(low, high, sameCritRate = false) {
    const store = characterStore(1, robinSet)
    const mains = { 4: ["critDmg", 48], 5: ["etherDmg", 30], 6: ["energyRegen", 60] }
    for (const disc of store.driveDiscs) {
        disc.setId = [4, 5].includes(disc.partition) ? "yunkui_tales" : robinSet
        if (mains[disc.partition]) {
            const [stat, value] = mains[disc.partition]
            disc.mainStat = { stat, value }
        }
        disc.subStats = [
            { stat: "critRate", value: 4.8 }, { stat: "anomalyProficiency", value: 18 },
            { stat: "penFlat", value: 18 }, { stat: "hpPct", value: 9 },
        ]
    }
    return variantsOnFirstDisc(store, low, high, disc => {
        disc.subStats[3] = { stat: "defPct", value: 14.4 }
        if (!sameCritRate) disc.subStats[0].value = 2.4
    })
}

function robinInput(combat, reachHp) {
    return {
        agentId: "robin", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: "zzz_wiki_2333", wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds: ["agent:robin.corePassive", skillKey], ...combat },
        damage: { mode: "single", events: [{
            id: "robin_stun_ultimate", kind: "direct", count: 1, stunned: true, critMode: "expected",
            skillRef: { agentSkillId: "robin", categoryId: "chain", moveId: "ultimate_starlight_concerto", rowId: "damage" },
        }] },
        settings: settings(robinSet, "yunkui_tales", reachHp),
    }
}

function withRobinSkill(catalog, rawRobin, rule, addModifier = false) {
    const draft = structuredClone(rawRobin)
    const skill = {
        id: "test_cond_formula", name: { zhCN: "条件增益" }, description: { zhCN: "防御力达到950时生效。" },
        sourceSkillRef: { agentSkillId: "robin", categoryId: "special", moveId: "special_all_sing_with_me" },
        scope: "inCombat", defaultChecked: false, effects: [structuredClone(rule)], buffModifiers: [],
    }
    draft.combatBuffs.skillBuffs.push(skill)
    if (addModifier) {
        draft.combatBuffs.skillBuffs.push({
            ...skill, id: "modifier", name: { zhCN: "条件增益修正" }, effects: [],
            buffModifiers: [{
                id: "test-change", operation: "addValue", value: -0.5,
                targetBuffIds: [skillKey], targetEffectIds: [rule.id],
            }],
        })
    }
    const robin = cleanMaintenanceItem("agents", draft)
    assert.deepEqual(validateMaintenanceItem("agents", robin, catalog), { ok: true, errors: [] })
    return {
        ...catalog,
        agents: catalog.agents.map(agent => agent.id === "robin" ? robin : agent),
        agentsMap: new Map(catalog.agentsMap).set("robin", robin),
    }
}

function janeStore(low) {
    const store = characterStore(1, "fanged_metal")
    for (const disc of store.driveDiscs) {
        if (disc.partition === 5) disc.mainStat = { stat: "physicalDmg", value: 30 }
        if (disc.partition === 6) disc.mainStat = { stat: "anomalyMastery", value: 30 }
        disc.subStats = [
            { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 },
            { stat: "penFlat", value: 18 }, { stat: "hpPct", value: 9 },
        ]
    }
    return variantsOnFirstDisc(store, low, 10, disc => {
        disc.subStats[3] = { stat: "anomalyProficiency", value: 27 }
    })
}

function coverageVariants(id) {
    return [
        ["legacy", { [id]: { coverage: 0 } }, 0],
        ["nested", { effects: { [id]: { coverage: 0 } } }, 0],
        ["mixed", { [id]: { coverage: 0 }, effects: { [id]: { enabled: true } } }, 0],
        ["override-zero", { [id]: { coverage: 1 }, effects: { [id]: { coverage: 0 } } }, 0],
        ["override-one", { [id]: { coverage: 0 }, effects: { [id]: { coverage: 1 } } }, 1],
        ["default", {}, 1],
    ]
}

// At exactly 80% CRIT, subtracting the previous slot 6 disc from a running
// total can leave a one-ULP deficit. The original disc must still place second.
function evelynBoundary(catalog) {
    const store = characterStore(1, "puffer_electro")
    for (const d of store.driveDiscs) {
        d.subStats = [
            { stat: "critRate", value: d.partition === 5 ? 7.2 : 2.4 },
            { stat: "critDmg", value: 9.6 }, { stat: "defPct", value: 9.6 },
            { stat: "anomalyProficiency", value: d.partition === 5 ? 9 : 27 },
        ]
    }
    const original = store.driveDiscs[5]
    for (let i = 0; i < 10; i++) {
        const disc = structuredClone(original)
        disc.id = i ? "low-" + i : "alt"
        disc.source.sequence += i + 1
        disc.subStats[0].value = i ? 4.8 : 9.6
        disc.subStats[1].value = 4.8
        store.driveDiscs.push(disc)
    }
    const input = {
        ...characterInput(catalog, "evelyn_chevalier", 0),
        combatBuffs: {
            activeBuffIds: ["agent:evelyn_chevalier.additionalAbility"],
            manualStats: [{ id: "m-cr", stat: "critRate", value: 17.4, mode: "flat" }],
        },
        damage: { mode: "single", events: [{
            id: "evelyn_ult", kind: "direct", count: 1, stunned: true, critMode: "expected",
            skillRef: { agentSkillId: "evelyn_chevalier", categoryId: "chain", moveId: "ultimate_nocturne", rowId: "damage" },
        }] },
        settings: settings("puffer_electro", "hormone_punk"),
    }
    return {
        label: "Evelyn slot 6 backtracking", catalog, store, input, targets: {},
        expectedCount: 10, expectedSecondSlotSix: original.id,
    }
}

export function safetyCases(catalog) {
    const cases = [evelynBoundary(catalog)]
    // These have the same total 19.2% CRIT but exercise different addition
    // orders in the raw-stat summary and the individual-disc panel.
    const reordered = evelynBoundary(catalog)
    reordered.label = "Evelyn per-disc percentage conversion"
    const detail = evelynBoundary(catalog)
    detail.label = "Evelyn rounded panel in result details"
    detail.store.driveDiscs = detail.store.driveDiscs.slice(0, 6)
    detail.expectedCount = 2
    delete detail.expectedSecondSlotSix
    for (const [sample, rates] of [
        [reordered, [4.8, 2.4, 2.4, 4.8, 2.4, 2.4]],
        [detail, [4.8, 4.8, 2.4, 7.2, 0, 0]],
    ]) {
        rates.forEach((value, i) => {
            const disc = sample.store.driveDiscs[i]
            if (value) disc.subStats[0].value = value
            else disc.subStats.shift()
        })
        if (sample === detail) {
            // Two identical legal choices force a real two-worker split.
            const copy = structuredClone(sample.store.driveDiscs[5])
            copy.id = "second-slot-six"
            copy.source.sequence += 1
            sample.store.driveDiscs.push(copy)
        }
        cases.push(sample)
    }
    // Both sets can occupy every slot. Only 4+2 or six matching pieces count.
    const multi = robinStore(1, 0)
    for (const disc of [...multi.driveDiscs]) {
        const alt = structuredClone(disc)
        alt.id += "-other"
        alt.setId = disc.setId === robinSet ? "yunkui_tales" : robinSet
        alt.source.sequence += 100
        multi.driveDiscs.push(alt)
    }
    for (const fourPieceSetIds of [[robinSet, "yunkui_tales"], ["yunkui_tales", robinSet]]) {
        const input = robinInput({ activeBuffIds: ["agent:robin.corePassive"] }, 99999)
        Object.assign(input.settings, { fourPieceSetIds, twoPieceSetIds: [] })
        cases.push({
            label: "two branches " + fourPieceSetIds[0], catalog, store: multi, input,
            targets: { hp: 99999 }, expectedCount: 10, expectedCombinations: 32,
        })
    }
    for (const [minHp, count] of [[0, 3], [99999, 0]]) {
        const input = robinInput({ activeBuffIds: ["agent:robin.corePassive"] }, 99999)
        input.settings.minimums = { hp: minHp }
        const store = robinStore(4, 1)
        store.driveDiscs[0].reservedForAgentId = "nicole"
        store.driveDiscs[1].excludedForAgentIds = ["robin"]
        // This disc remains available to Robin even if an old exclusion is present.
        store.driveDiscs[2].reservedForAgentId = "robin"
        store.driveDiscs[2].excludedForAgentIds = ["robin"]
        cases.push({
            label: "scarce inventory minimum " + minHp, catalog, store, input,
            targets: { hp: 99999 }, expectedCount: count, expectedCombinations: 3,
        })
    }
    const rawRobin = JSON.parse(readFileSync(new URL("../../data/agents.json", import.meta.url), "utf8"))
        .agents.find(agent => agent.id === "robin")
    const shared = {
        id: "h2a", scope: "inCombat", stat: "atkFlat", mode: "flat", requirement: defRequirement,
        source: { kind: "outOfCombatStat", stat: "hp", unit: "storedValue", label: { zhCN: "初始最大生命值" } },
    }
    const derived = { ...shared, type: "derived", ratio: 2 }
    const formula = { ...shared, type: "formula", source: { ...shared.source, variable: "x" },
        formula: { expression: "x * 0.02", valueUnit: "storedValue" } }
    const cappedFormula = { ...formula, source: { ...formula.source, max: 10000 } }
    const skillCatalog = withRobinSkill(catalog, rawRobin, derived)
    const cappedFormulaSkillCatalog = withRobinSkill(catalog, rawRobin, cappedFormula)
    const manual = rule => ({
        activeBuffIds: ["agent:robin.corePassive"],
        manualEffects: [{ id: "manual-conversion", scope: "inCombat", effects: [rule] }],
    })
    for (const [low, high] of [[15, 1], [15, 10], [64, 10]]) {
        const store = robinStore(low, high)
        for (const [source, cat, combat] of [
            ["manual-derived", catalog, manual(derived)],
            ["skill-derived", skillCatalog, {}],
            ["manual-formula", catalog, manual(formula)],
        ]) {
            for (const hp of [null, 1]) {
                const input = robinInput(combat, hp)
                cases.push({
                    label: `${source} ${low}+${high} ${input.settings.objectiveMode}`, catalog: cat, store, input,
                    targets: hp === null ? {} : { hp }, expectedCount: 10, expectedFirstId: "high-0",
                    expectedScore: 160041.660712, expectedAtk: 1779 + 20847 * 0.02,
                    requiresFallback: source.endsWith("derived"),
                })
            }
        }
    }
    cases.push({
        label: "skill-formula-max-only 15+1 damage",
        catalog: cappedFormulaSkillCatalog,
        store: robinStore(15, 1),
        input: robinInput({}, null),
        targets: {},
        expectedCount: 10,
        expectedFirstId: "high-0",
        expectedScore: 144230.920038,
        expectedAtk: 1779 + 10000 * 0.02,
        requiresFallback: false,
    })

    const frenzy = "agent:jane_doe.skill.frenzy"
    for (const low of [15, 64]) {
        const store = janeStore(low)
        for (const [format, runtime, coverage] of coverageVariants("jane-frenzy-atk-from-proficiency")) {
            const input = {
                agentId: "jane_doe", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: "zzz_wiki_212", wEngineModificationLevel: 1,
                damage: structuredClone(catalog.agentsMap.get("jane_doe").defaultCalculationConfig),
                combatBuffs: { activeBuffIds: [frenzy], runtimeInputs: { [frenzy]: runtime } },
                settings: settings("fanged_metal", "hormone_punk", 10000),
            }
            cases.push({
                label: `jane ${format} ${low}+10`, catalog, store, input, targets: { hp: 10000 },
                expectedCount: 10, expectedFirstId: "high-0", expectedScore: coverage ? 71345.518141 : 70271.499588,
                expectedAtk: 2748 + (141 - 120) * 2 * coverage,
            })
        }
    }

    // Same coverage precedence on a validated dynamic percentage formula with a DEF threshold.
    const conditionalRule = {
        id: "crit-to-dmg", type: "formula", scope: "inCombat", stat: "dmgBonus", mode: "flat", target: { kind: "default" },
        source: { kind: "inCombatStat", stat: "critRate", unit: "storedPercent", variable: "x", label: { zhCN: "局内暴击率" } },
        formula: { expression: "10 + x * 0.01", valueUnit: "storedPercent" }, requirement: defRequirement,
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
    }
    const conditional = withRobinSkill(catalog, rawRobin, conditionalRule)
    const modified = withRobinSkill(catalog, rawRobin, conditionalRule, true)
    const store = robinStore(10, 1, true)
    for (const [format, runtime, coverage] of coverageVariants("crit-to-dmg")) {
        cases.push({
            label: `conditional ${format}`, catalog: conditional, store,
            input: robinInput({ runtimeInputs: { [skillKey]: runtime } }, null),
            targets: {}, expectedCount: 10, expectedFirstId: coverage ? "high-0" : "low-0",
            expectedScore: coverage ? 140108.579684 : 131986.684761,
        })
        // At zero coverage the modifier must not lower the upper bound of any candidate.
        if (format === "mixed") {
            for (const hp of [null, 1]) {
                const input = robinInput({ runtimeInputs: { [skillKey]: runtime } }, hp)
                input.combatBuffs.activeBuffIds.push("agent:robin.skill.modifier")
                cases.push({
                    label: `conditional mixed modifier ${input.settings.objectiveMode}`, catalog: modified, store, input,
                    targets: hp === null ? {} : { hp }, expectedCount: 10,
                    expectedFirstId: "low-0", expectedScore: 131986.684761,
                })
            }
        }
    }
    // Runtime fail-closed whitelist defense cases (intentionally bypass maintenance
    // validation to verify unknown future schema fields force exact map fallback).
    const withRawRobinSkill = (rules, extraSkill = null) => {
        const draft = structuredClone(rawRobin)
        draft.combatBuffs.skillBuffs.push({
            id: "test_cond_formula", name: { zhCN: "白名单防卫测试" }, description: { zhCN: "测试用规则。" },
            sourceSkillRef: { agentSkillId: "robin", categoryId: "special", moveId: "special_all_sing_with_me" },
            scope: "inCombat", defaultChecked: false, effects: structuredClone(rules), buffModifiers: [],
        })
        if (extraSkill) draft.combatBuffs.skillBuffs.push(structuredClone(extraSkill))
        return {
            ...catalog,
            agents: catalog.agents.map(agent => agent.id === "robin" ? draft : agent),
            agentsMap: new Map(catalog.agentsMap).set("robin", draft),
        }
    }
    const baseFixedRule = {
        id: "base-rule", type: "fixed", scope: "inCombat", stat: "atkFlat", mode: "flat", value: 10, target: { kind: "default" },
    }
    const failClosedCases = [
        [
            "fail-closed unknown modifier operation",
            withRawRobinSkill([baseFixedRule], {
                id: "modifier", name: { zhCN: "未知修饰器" }, scope: "inCombat", defaultChecked: false, effects: [],
                buffModifiers: [{ id: "m-unknown", operation: "customMultiply", value: 2, targetBuffIds: [skillKey], targetEffectIds: ["base-rule"] }],
            }),
            ["agent:robin.skill.modifier"],
        ],
        [
            "fail-closed null modifier operation",
            withRawRobinSkill([baseFixedRule], {
                id: "modifier", name: { zhCN: "空操作修饰器" }, scope: "inCombat", defaultChecked: false, effects: [],
                buffModifiers: [{ id: "m-null-op", operation: null, factor: 0.5, targetBuffIds: [skillKey], targetEffectIds: ["base-rule"] }],
            }),
            ["agent:robin.skill.modifier"],
        ],
        [
            "fail-closed unknown requirement key",
            withRawRobinSkill([{ ...baseFixedRule, requirement: { customCondition: true } }]),
            [],
        ],
        [
            "fail-closed outOfCombatStat max requirement",
            withRawRobinSkill([{ ...baseFixedRule, stat: "dmgBonus", value: 20, requirement: { outOfCombatStat: { stat: "def", max: 1200 } } }]),
            [],
        ],
        [
            "fail-closed unknown rule type",
            withRawRobinSkill([{ id: "unk-type", type: "customScaling", scope: "inCombat", stat: "atkFlat", mode: "flat", value: 50 }]),
            [],
        ],
        [
            "fail-closed unknown formula source kind",
            withRawRobinSkill([{
                id: "unk-src", type: "formula", scope: "inCombat", stat: "atkFlat", mode: "flat",
                source: { kind: "teamStat", stat: "atk", unit: "storedValue", variable: "x" },
                formula: { expression: "x * 0.1", valueUnit: "storedValue" },
            }]),
            [],
        ],
        [
            "fail-closed non-finite formula source min",
            withRawRobinSkill([{
                id: "bad-min", type: "formula", scope: "inCombat", stat: "atkFlat", mode: "flat",
                source: { kind: "outOfCombatStat", stat: "hp", unit: "storedValue", variable: "x", min: "abc" },
                formula: { expression: "x * 0.02", valueUnit: "storedValue" },
            }]),
            [],
        ],
    ]
    for (const [label, cat, extraBuffIds] of failClosedCases) {
        const input = robinInput({}, null)
        input.combatBuffs.activeBuffIds.push(...extraBuffIds)
        cases.push({
            label, catalog: cat, store: robinStore(10, 1, true), input,
            targets: {}, expectedCount: 10, requiresFallback: true,
        })
    }
    // Runtime injection: corePassive outOfCombat rule with max requirement on a mechanismRef agent.
    {
        const draft = structuredClone(rawRobin)
        draft.combatBuffs.corePassive.effects = [
            ...(draft.combatBuffs.corePassive.effects ?? []),
            {
                id: "injected-ooc-max", scope: "outOfCombat", type: "fixed", stat: "critRate", mode: "flat", value: 40,
                requirement: { outOfCombatStat: { stat: "def", max: 950 } },
            },
        ]
        const cat = {
            ...catalog,
            agents: catalog.agents.map(agent => agent.id === "robin" ? draft : agent),
            agentsMap: new Map(catalog.agentsMap).set("robin", draft),
        }
        cases.push({
            label: "fail-closed robin corePassive outOfCombat max",
            catalog: cat, store: robinStore(10, 1, true), input: robinInput({}, null),
            targets: {}, expectedCount: 10, requiresFallback: true,
        })
    }
    // Maintenance-validated corePassive outOfCombat rules on Claret with corePassive unchecked.
    const rawClaret = JSON.parse(readFileSync(new URL("../../data/agents.json", import.meta.url), "utf8"))
        .agents.find(agent => agent.id === "claret")
    const claretFour = rawClaret.preferredDriveDiscs.defaultSetIds[0]
    const claretTwo = claretFour === "hormone_punk" ? "woodpecker_electro" : "hormone_punk"
    const claretWEngine = catalog.wEngines.find(engine => engine.relatedAgentId === "claret")
    const claretStore = (() => {
        const s = characterStore(1, claretFour)
        for (const d of s.driveDiscs) {
            d.setId = [4, 5].includes(d.partition) ? claretTwo : claretFour
            if (d.partition === 4) d.mainStat = { stat: "critDmg", value: 48 }
            if (d.partition === 5) d.mainStat = { stat: "atkPct", value: 30 }
            if (d.partition === 6) d.mainStat = { stat: "atkPct", value: 30 }
            d.subStats = [
                { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 },
                { stat: "defPct", value: 4.8 }, { stat: "atkPct", value: 6 },
            ]
        }
        return variantsOnFirstDisc(s, 10, 1, disc => {
            disc.subStats[2] = { stat: "defPct", value: 38.4 }
        })
    })()
    for (const [label, mutateRule] of [
        ["fail-closed claret unchecked corePassive outOfCombat max", rule => {
            rule.requirement = { outOfCombatStat: { stat: "def", max: 1900 } }
        }],
        ["fail-closed claret unchecked corePassive outOfCombat negative ratio", rule => {
            rule.ratio = -35
        }],
    ]) {
        const draft = structuredClone(rawClaret)
        const oocRule = draft.combatBuffs.corePassive.effects.find(rule => rule.id === "claret-initial-crit-dmg-to-crit-rate")
        assert.ok(oocRule, "claret corePassive outOfCombat rule must exist")
        mutateRule(oocRule)
        const cleaned = cleanMaintenanceItem("agents", draft)
        assert.deepEqual(validateMaintenanceItem("agents", cleaned, catalog), { ok: true, errors: [] }, label)
        const cat = {
            ...catalog,
            agents: catalog.agents.map(agent => agent.id === "claret" ? cleaned : agent),
            agentsMap: new Map(catalog.agentsMap).set("claret", cleaned),
        }
        const input = {
            agentId: "claret", coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0,
            wEngineId: claretWEngine.id, wEngineModificationLevel: 1,
            damage: structuredClone(cleaned.defaultCalculationConfig),
            combatBuffs: { activeBuffIds: [] },
            settings: settings(claretFour, claretTwo),
        }
        cases.push({
            label, catalog: cat, store: claretStore, input,
            targets: {}, expectedCount: 10, requiresFallback: true,
        })
    }
    // Only the last candidate has HP instead of ATK. For each of these
    // rotations the HP term alone must be able to reverse the winner.
    for (const agentId of ["robin", "zhao", "lucia_elowen"]) {
        const agent = catalog.agentsMap.get(agentId)
        const [four] = agent.preferredDriveDiscs.defaultSetIds
        const base = characterStore(1, four)
        base.driveDiscs[0].subStats = [{ stat: "atkFlat", value: 19 }]
        const store = variantsOnFirstDisc(base, 12, 1, disc => {
            disc.subStats = [{ stat: "hpPct", value: 15 }]
        })
        const hpBuff = agent.combatBuffs.skillBuffs.find(buff =>
            buff.effects.some(rule => rule.stat === "hpDamageMultiplier"))
        assert.ok(hpBuff?.defaultChecked, agentId + " enables HP damage by default")
        for (const enabled of [true, false]) {
            const input = {
                agentId, coreSkillLevel: "F", cinemaLevel: 6, potentialLevel: 0,
                wEngineId: catalog.wEngines.find(engine => engine.relatedAgentId === agentId).id,
                wEngineModificationLevel: 1, damage: structuredClone(agent.defaultCalculationConfig),
                combatBuffs: { activeBuffIds: [
                    // Keep Lucia's separate HP-to-ATK conversion out of this comparison.
                    ...(agentId === "lucia_elowen" ? [] : [`agent:${agentId}.cinema.6`]),
                    ...(enabled ? [`agent:${agentId}.skill.${hpBuff.id}`] : []),
                ] },
                settings: settings(four, "hormone_punk"),
            }
            cases.push({
                label: `${agentId} HP damage ${enabled ? "on" : "off"}`, catalog, store, input, targets: {},
                expectedCount: 10, expectedCombinations: 13, expectedFirstId: enabled ? "high-0" : "low-0",
            })
        }
    }
    // Same field and enabled buffs, only the second teammate slot changes.
    for (const teammateIds of [["lucy"], ["lucy", "robin"]]) {
        const [four] = catalog.agentsMap.get("sunbringer").preferredDriveDiscs.defaultSetIds
        cases.push({
            label: `jianfeng ${teammateIds.join("+")}`, catalog, store: characterStore(2, four),
            targets: {}, expectedCount: 10, expectedCombinations: 64,
            input: {
                agentId: "sunbringer", coreSkillLevel: "F", cinemaLevel: 0,
                wEngineId: "zzz_wiki_2330", wEngineModificationLevel: 1,
                combatBuffs: { activeBuffIds: ["field.critical_assault.v3_4.p3.jianfeng"], teammateIds },
                damage: { selectedEventId: "sharp", events: [{
                    id: "sharp", kind: "sharp", damageElement: "fire", skillMultiplier: 100, count: 1, critMode: "expected",
                }] },
                settings: settings(four, "hormone_punk"),
            },
        })
    }
    const kafka = catalog.agentsMap.get("kafka")
    const [four] = kafka.preferredDriveDiscs.defaultSetIds
    cases.push({
        label: "kafka discharge and polarized disorder at C6", catalog, store: characterStore(2, four),
        targets: {}, expectedCount: 10, expectedCombinations: 64,
        input: {
            agentId: "kafka", coreSkillLevel: "F", cinemaLevel: 6, potentialLevel: 0,
            wEngineId: "zzz_wiki_14165", wEngineModificationLevel: 1,
            damage: structuredClone(kafka.defaultCalculationConfig),
            combatBuffs: { activeBuffIds: ["agent:kafka.cinema.1", "agent:kafka.cinema.6"] },
            settings: settings(four, "hormone_punk"),
        },
    })
    return cases
}

// These targets are in panel units, fixed independently of the optimizer's threshold solver.
// Use C0, core F, no potential and level 12 skills. Kafka's priority mode is optional.
const recommendedTargets = {
    nicole: {}, soukaku: { atk: 2500 }, lucy: { atk: 2266 }, pan_yinhu: { atk: 3000 },
    zhao: { hp: 27000 }, caesar_king: {}, robin: { hp: 26000 }, lucia_elowen: { hp: 24000 },
    qianxia: { atk: 3500 }, yaojiayin: { atk: 3429 }, youye: { atk: 3000 },
    rina: { penRatio: 0.72 }, kafka: { energyRegen: 2.88 },
}

export function recommendedCases(catalog) {
    return Object.entries(recommendedTargets).map(([agentId, targets]) => {
        const agent = catalog.agentsMap.get(agentId)
        const { defaultSetIds, optimizationPriorities } = agent.preferredDriveDiscs
        assert.deepEqual(optimizationPriorities.filter(rule => rule.type === "reach").map(rule => rule.stat), Object.keys(targets))
        const [four] = defaultSetIds
        const store = characterStore(2, four)
        // Four slots with two choices each yield sixteen legal 4+2 sets.
        store.driveDiscs = store.driveDiscs.filter(disc => disc.partition >= 3 || disc.id.endsWith("-0"))
        for (const disc of store.driveDiscs) {
            if (disc.partition === 6 && disc.id.endsWith("-1")) {
                disc.mainStat = { stat: agentId === "caesar_king" ? "impact" : "energyRegen", value: agentId === "caesar_king" ? 18 : 60 }
            } else if (disc.partition >= 4 && targets.hp) {
                disc.mainStat = { stat: "hpPct", value: 30 }
            } else if (disc.partition === 5 && targets.penRatio) {
                disc.mainStat = { stat: "penRatio", value: 24 }
            }
        }
        const activeBuffIds = [`agent:${agentId}.corePassive`]
        if (agent.combatBuffs.additionalAbility?.defaultChecked) activeBuffIds.push(`agent:${agentId}.additionalAbility`)
        for (const buff of agent.combatBuffs.skillBuffs ?? []) {
            if (buff.defaultChecked) activeBuffIds.push(`agent:${agentId}.skill.${buff.id}`)
        }
        const input = {
            agentId, coreSkillLevel: "F", cinemaLevel: 0, potentialLevel: 0, wEngineModificationLevel: 1,
            wEngineId: catalog.wEngines.find(engine => engine.relatedAgentId === agentId).id,
            damage: {
                ...structuredClone(agent.defaultCalculationConfig),
                skillLevelsByCategory: { basic: 12, dodge: 12, special: 12, chain: 12 },
            },
            combatBuffs: { activeBuffIds },
            settings: {
                ...settings(four, "hormone_punk"), objectiveMode: "priority",
                optimizationPriorities: structuredClone(optimizationPriorities),
            },
        }
        return { label: `recommended ${agentId}`, catalog, store, input, targets, expectedCount: 10 }
    })
}
