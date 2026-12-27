import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"

import {
    buildMeta,
    calculateInCombatPanel,
    createInCombatPanelCalculator,
    loadCalculatorContext,
    normalizeCatalog,
    toWireCatalog,
} from "../backend/calculator.js"
import { cleanMaintenanceItem } from "../backend/server.js"
import { optimizeDriveDiscs, optimizeDriveDiscsAsync } from "../backend/driveDiscOptimizer.js"
import { createDriveDiscOptimizerRuntime } from "../core/driveDiscOptimizer-core.js"
import {
    applySharedMechanismFormulaModifiers,
    FOLLOW_BUFF_COVERAGE_OPERATION,
    inspectMechanismConsumerBindings,
    materializeSelfMechanismSkillBuff,
    normalizeSharedMechanismRuntimeInputs,
    inspectSharedMechanismRuntimeInputs,
    projectAgentSelfMechanismBuffs,
    projectSelfMechanismBuff,
    projectTeammateGroupMechanismBuffs,
    projectTeammateMechanismBuff,
    sharedMechanismCatalogReferenceIssues,
    sharedMechanismRuntimeMigrationNotices,
    usesSharedMechanism,
} from "../core/sharedMechanism.js"
import {
    calculateCustomPanelInCombat,
    createCustomPanelCalculator,
    customPanelValuesFromOutOfCombatPanel,
} from "../core/customPanel-core.js"
import { corePassiveScalingRow } from "../core/corePassiveScaling.js"
import {
    defaultRuntimeForBuff,
    normalizeRuntimeForBuff,
} from "../core/shared-combat.js"
import { validateMaintenanceItem } from "../core/maintenanceValidation.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const catalog = await loadCalculatorContext(root)
const agentsRaw = JSON.parse(readFileSync(new URL("../data/agents.json", import.meta.url), "utf8"))
const combatBuffsRaw = JSON.parse(readFileSync(new URL("../data/combat_buffs.json", import.meta.url), "utf8"))
const agentSkillsRaw = JSON.parse(readFileSync(new URL("../data/agent_skills.json", import.meta.url), "utf8"))

const approx = (actual, expected, label = "value") => {
    assert.ok(
        Number.isFinite(actual) && Math.abs(actual - expected) <= 1e-8 * Math.max(1, Math.abs(expected)),
        `${label}: ${actual} != ${expected}`,
    )
}

// selfOnly template rules project onto self only, keep consumer ID mapping and never leak to team.
{
    const template = {
        id: "self_only_mech",
        name: { zhCN: "仅主控测试机制" },
        effects: [
            { id: "shared_rule", type: "fixed", target: { kind: "default" }, stat: "atk", mode: "flat", value: 10, coverage: { default: 1 } },
            { id: "self_rule", selfOnly: true, type: "fixed", target: { kind: "default" }, stat: "allResIgnore", mode: "flat", value: 15, coverage: { default: 1 } },
        ],
        buffModifiers: [],
    }
    const owner = { id: "self_only_owner", combatBuffs: { sharedMechanisms: [template] } }
    const selfConsumer = {
        scope: "inCombat", mechanismRef: { mechanismId: "self_only_mech" },
        effectIds: { shared_rule: "mapped_shared", self_rule: "mapped_self_only" }, effects: [], buffModifiers: [],
    }
    const selfProjected = projectSelfMechanismBuff(owner, selfConsumer, template, () => null)
    assert.deepEqual(selfProjected.effects.map(rule => rule.id), ["mapped_shared", "mapped_self_only"])
    assert.ok(selfProjected.effects.every(rule => !Object.hasOwn(rule, "selfOnly")), "projected self rules omit selfOnly flag")

    const teamConsumer = {
        id: "team_self_only", scope: "inCombat", mechanismRef: { mechanismId: "self_only_mech" },
        effectIds: { shared_rule: "team_shared" }, effects: [], buffModifiers: [],
    }
    assert.deepEqual(inspectMechanismConsumerBindings(template, teamConsumer), [], "team effectIds need not map selfOnly templates")
    const teamProjected = projectTeammateMechanismBuff({ id: owner.id, buffs: [teamConsumer] }, teamConsumer, [owner])
    assert.deepEqual(teamProjected.effects.map(rule => rule.id), ["team_shared"], "selfOnly template excluded from team projection")
    assert.ok(teamProjected.effects[0].requirement.excludedAgentIds.includes(owner.id))
}

function deepFreeze(value) {
    if (!value || typeof value !== "object" || Object.isFrozen(value)) return value
    Object.freeze(value)
    for (const child of Object.values(value)) deepFreeze(child)
    return value
}

// 1. Single source on disk: linked consumers keep only refs + ID mappings; formula expression exists once.
const robinRaw = agentsRaw.agents.find(agent => agent.id === "robin")
const robinGroupRaw = combatBuffsRaw.teammates.find(group => group.id === "robin")
const sharedMechanisms = robinRaw.combatBuffs.sharedMechanisms
assert.equal(sharedMechanisms.length, 7, "Robin keeps six team mechanisms and one personal HP effect")
assert.equal(sharedMechanisms.at(-1).id, "resonant_chime_hp_bonus")
const ariaMechanism = sharedMechanisms.find(item => item.id === "guardian_aria")
const beatMechanism = sharedMechanisms.find(item => item.id === "guardian_aria_beat")
assert.ok(ariaMechanism && beatMechanism)

const expectedRates = Array.from({ length: 16 }, (_, index) => 44 + (index + 1) * 3)
assert.deepEqual(ariaMechanism.skillScaling.parameters.rate, expectedRates)
assert.deepEqual(ariaMechanism.skillScaling.parameters.cap, expectedRates.map(rate => rate * 10))

for (const id of ["guardian_aria", "guardian_aria_beat"]) {
    const buff = robinRaw.combatBuffs.skillBuffs.find(item => item.id === id)
    assert.deepEqual(buff.effects, [])
    assert.deepEqual(buff.buffModifiers, [])
    assert.equal(buff.mechanismRef.mechanismId, id)
}
for (const id of ["robin.special.guardian_aria", "robin.core_guardian_aria_beat"]) {
    const buff = robinGroupRaw.buffs.find(item => item.id === id)
    assert.deepEqual(buff.effects, [])
    assert.deepEqual(buff.buffModifiers, [])
    assert.ok(buff.mechanismRef?.mechanismId)
}
const robinSerialized = JSON.stringify({
    self: robinRaw.combatBuffs.skillBuffs,
    mechanisms: sharedMechanisms,
    team: robinGroupRaw.buffs.filter(usesSharedMechanism),
})
assert.equal(robinSerialized.split("clamp(floor((x - 16000) / 1000)").length - 1, 1, "Robin DEF formula expression appears exactly once")

// Unlinked teammate-only buffs keep inline effects and work without any shared mechanism.
const standaloneGroup = combatBuffsRaw.teammates.find(group =>
    !agentsRaw.agents.some(agent => agent.id === group.id) && group.buffs.some(buff => !usesSharedMechanism(buff)))
assert.ok(standaloneGroup, "standalone teammate groups without a main agent entry still exist")
for (const buff of standaloneGroup.buffs) assert.equal(usesSharedMechanism(buff), false)

// 2. Maintenance clean + validation round-trip on raw disk items, plus negative cases.
const cleanedRobin = cleanMaintenanceItem("agents", structuredClone(robinRaw), {})
const agentValidationContext = {
    combatBuffs: combatBuffsRaw,
    agentSkills: agentSkillsRaw.agentSkills,
}
assert.deepEqual(validateMaintenanceItem("agents", cleanedRobin, agentValidationContext), { ok: true, errors: [] })
for (const id of ["guardian_aria", "guardian_aria_beat"]) {
    assert.deepEqual(
        cleanedRobin.combatBuffs.skillBuffs.find(item => item.id === id),
        robinRaw.combatBuffs.skillBuffs.find(item => item.id === id),
    )
}
assert.deepEqual(cleanedRobin.combatBuffs.sharedMechanisms, sharedMechanisms)

const teammateValidationContext = {
    teammates: combatBuffsRaw.teammates,
    agents: agentsRaw.agents,
    agentSkills: agentSkillsRaw.agentSkills,
}
for (const buff of robinGroupRaw.buffs) {
    const cleaned = cleanMaintenanceItem("combat-buffs", structuredClone(buff), {})
    delete cleaned.sourceLabel
    assert.deepEqual(cleaned, buff, `cleaned teammate buff round-trips byte-shape for ${buff.id}`)
    assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: robinGroupRaw, buff: cleaned }, {
        ...teammateValidationContext, currentBuffId: buff.id,
    }), { ok: true, errors: [] })
}

function expectInvalidAgent(mutate, label) {
    const draft = structuredClone(robinRaw)
    mutate(draft)
    const cleaned = cleanMaintenanceItem("agents", draft, {})
    const result = validateMaintenanceItem("agents", cleaned, agentValidationContext)
    assert.equal(result.ok, false, `${label} must fail agent validation`)
}

expectInvalidAgent(draft => { draft.combatBuffs.skillBuffs.find(b => b.id === "guardian_aria").mechanismRef.mechanismId = "nope" }, "unknown mechanism ref")
expectInvalidAgent(draft => { draft.combatBuffs.sharedMechanisms[0].skillScaling.parameters.rate.length = 15 }, "15-entry growth table")
expectInvalidAgent(draft => { draft.combatBuffs.sharedMechanisms[0].effects[0].formula.parameters.rate = 81 }, "base parameter mismatch with L12")
expectInvalidAgent(draft => {
    draft.combatBuffs.sharedMechanisms[1].buffModifiers[0].targetMechanismId = "missing_target"
}, "modifier target mechanism missing")
expectInvalidAgent(draft => {
    draft.combatBuffs.sharedMechanisms[1].buffModifiers[0].targetEffectIds = ["missing_rule"]
}, "modifier target effect key missing")
expectInvalidAgent(draft => {
    draft.combatBuffs.skillBuffs = draft.combatBuffs.skillBuffs.filter(b => b.id !== "guardian_aria")
}, "beat self buff without guardian_aria sibling target")
expectInvalidAgent(draft => {
    draft.combatBuffs.skillBuffs.find(b => b.id === "guardian_aria").effectIds = { other_key: "x" }
}, "unknown effectIds key")
expectInvalidAgent(draft => {
    draft.combatBuffs.skillBuffs.push({
        ...structuredClone(draft.combatBuffs.skillBuffs.find(b => b.id === "guardian_aria")),
        id: "guardian_aria_duplicate_consumer",
    })
}, "duplicate self consumer of same mechanism")

{
    const badTeamBuff = structuredClone(robinGroupRaw.buffs.find(b => b.id === "robin.core_guardian_aria_beat"))
    const onlyBeatGroup = { ...structuredClone(robinGroupRaw), buffs: [badTeamBuff] }
    assert.equal(validateMaintenanceItem("teammate-buffs", { teammate: onlyBeatGroup, buff: badTeamBuff }, {
        ...teammateValidationContext, currentBuffId: badTeamBuff.id,
    }).ok, false, "linked teammate beat without sibling guardian_aria target fails validation")

    const missingAgentContext = validateMaintenanceItem("teammate-buffs", {
        teammate: robinGroupRaw,
        buff: robinGroupRaw.buffs.find(b => b.id === "robin.special.guardian_aria"),
    }, { ...teammateValidationContext, agents: [], currentBuffId: "robin.special.guardian_aria" })
    assert.equal(missingAgentContext.ok, false, "missing context.agents cannot silently pass linked validation")

    const { buffs: _groupBuffs, ...teammateWithoutBuffs } = structuredClone(robinGroupRaw)
    for (const buffId of ["robin.special.guardian_aria", "robin.core_guardian_aria_beat"]) {
        const sourceBuff = robinGroupRaw.buffs.find(buff => buff.id === buffId)
        const cleanedBuff = cleanMaintenanceItem("combat-buffs", structuredClone(sourceBuff), {})
        const uiRequest = { teammate: teammateWithoutBuffs, buff: cleanedBuff, buffOrder: robinGroupRaw.buffs.map(buff => buff.id) }
        const result = validateMaintenanceItem("teammate-buffs", uiRequest, {
            ...teammateValidationContext, currentBuffId: buffId,
        })
        assert.deepEqual(result, { ok: true, errors: [] }, `${buffId} validates in UI single-buff request shape without teammate.buffs`)
    }
}

// Pure projection is non-mutating and preserves all existing IDs.
{
    const rawBuff = structuredClone(robinRaw.combatBuffs.skillBuffs.find(b => b.id === "guardian_aria"))
    deepFreeze(rawBuff)
    const consumerLookup = () => ({ buffId: "agent:robin.skill.guardian_aria", effectIds: { guardian_aria_def: "robin-special-guardian-aria-def" } })
    const projected = projectSelfMechanismBuff(robinRaw, rawBuff, ariaMechanism, consumerLookup)
    deepFreeze(projected)
    const l16 = materializeSelfMechanismSkillBuff(projected, { special: 16 })
    assert.equal(l16.name.zhCN, "守护咏叹（16级）")
    assert.ok(l16.description.zhCN.includes("92") && l16.description.zhCN.includes("920") && !l16.description.zhCN.includes("{rate}"))
    assert.equal(l16.effects[0].id, "robin-special-guardian-aria-def")
    assert.deepEqual(l16.effects[0].formula.parameters, { rate: 92, cap: 920 })
}

// 3. Independent hand-calculated self skill-level scaling, switches, coverage, and anti-double-dip.
const robinBuffIds = ["agent:robin.skill.guardian_aria", "agent:robin.skill.guardian_aria_beat"]
function robinSelfInput({ specialLevel = 12, hpDisc = 13044, beat = true, activeIds, coverage, cinemaLevel = 0, coreSkillLevel = "F", events = [] } = {}) {
    const runtimeInputs = {}
    if (coverage !== undefined) {
        runtimeInputs["agent:robin.skill.guardian_aria"] = normalizeRuntimeForBuff(
            catalog.agentsMap.get("robin").combatBuffs.skillBuffs.find(b => b.id === "guardian_aria"),
            { effects: { "robin-special-guardian-aria-def": { coverage } } },
        )
    }
    return {
        agentId: "robin",
        coreSkillLevel,
        cinemaLevel,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_2333",
        wEngineModificationLevel: 1,
        driveDiscs: hpDisc > 0 ? [{ setId: "none", partition: 1, mainStat: { stat: "hpFlat", value: hpDisc } }] : [],
        combatBuffs: {
            activeBuffIds: activeIds ?? (beat ? [...robinBuffIds] : ["agent:robin.skill.guardian_aria"]),
            runtimeInputs,
        },
        damage: {
            agentLevel: 60,
            ...(specialLevel !== undefined ? { skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: specialLevel, chain: 12 } } : {}),
            events,
        },
    }
}

function selfDefDelta(overrides) {
    const result = calculateInCombatPanel(catalog, robinSelfInput(overrides))
    return result.inCombat.panel.def - result.outOfCombat.panel.def
}

assert.equal(13044 + 12956, 26000, "fixture HP lands exactly on 26000")
for (const [level, expectedDef] of [[1, 587.5], [12, 1000], [13, 1037.5], [14, 1075], [16, 1150]]) {
    approx(selfDefDelta({ specialLevel: level }), expectedDef, `self L${level} 26000 HP with beat`)
    approx(selfDefDelta({ specialLevel: level, beat: false }), expectedDef / 1.25, `self L${level} 26000 HP without beat`)
}
approx(selfDefDelta({ specialLevel: 16, beat: false, coverage: 0.5 }), 460, "self L16 half coverage without beat")
approx(selfDefDelta({ specialLevel: 16, coverage: 0.5 }), 575, "self L16 half coverage applied once with beat")
approx(selfDefDelta({ specialLevel: 16, coverage: 0 }), 0, "self L16 zero coverage")
approx(selfDefDelta({ specialLevel: 16, activeIds: ["agent:robin.skill.guardian_aria_beat"] }), 0, "self beat switch alone grants nothing")
approx(selfDefDelta({ specialLevel: 16, cinemaLevel: 6 }), 1150, "self uses special skill level rather than cinema level")
{
    const lowCore = calculateInCombatPanel(catalog, robinSelfInput({ specialLevel: 16, coreSkillLevel: "A" }))
    const actualHp = lowCore.outOfCombat.panel.hp
    const expected = Math.min(920, Math.max(0, Math.floor((actualHp - 16000) / 1000) * 92)) * 1.25
    approx(lowCore.inCombat.panel.def - lowCore.outOfCombat.panel.def, expected, "self reads live out-of-combat HP at core A with L16 rate/cap")
}
approx(selfDefDelta({ specialLevel: undefined }), 1000, "self omitted skillLevelsByCategory defaults to L12")
assert.equal(calculateInCombatPanel(catalog, robinSelfInput({ specialLevel: 16 })).inCombat.activeEffects
    .some(item => item.effects?.some(rule => rule.id === "robin-special-guardian-aria-def")), true, "self effect ID preserved in active effects")

{
    const both = calculateInCombatPanel(catalog, robinSelfInput({
        specialLevel: 16,
        activeIds: [...robinBuffIds, "robin.special.guardian_aria", "robin.core_guardian_aria_beat"],
    }))
    const selfOnly = calculateInCombatPanel(catalog, robinSelfInput({ specialLevel: 16 }))
    approx(both.inCombat.panel.def, selfOnly.inCombat.panel.def, "Robin main with both self and linked teammate buffs must not double-dip")
    const activeAria = selfOnly.inCombat.activeEffects.find(item => item.key === "agent:robin.skill.guardian_aria")
    const selfStat = activeAria?.stats?.find(stat => stat.id === "robin-special-guardian-aria-def")
    assert.ok(selfStat, "self active effect keeps preserved rule ID")
    approx(selfStat.value, 1150, "self resolved stat value is L16 beat-enhanced 1150")
    assert.equal(selfStat.source?.kind, "outOfCombatStat", "self projected source reads out-of-combat panel")
    assert.notDeepEqual(selfStat.requirement?.excludedAgentIds ?? [], ["robin"], "self rule is not excluded for Robin")
}

// 4. Teammate panel input isolation, cinema tier scaling, and independent coverage/switches.
const zyEvent = {
    id: "zy_ult",
    kind: "direct",
    count: 1,
    stunned: true,
    critMode: "expected",
    skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" },
}
const teamAriaId = "robin.special.guardian_aria"
const teamBeatId = "robin.core_guardian_aria_beat"
const teamAriaCatalogBuff = catalog.combatBuffsMap.get(teamAriaId)

function zhuYuanInput({ robinCinema = 0, sourceHp = 26000, beat = true, coverage = 1, mainSpecial = 12, mainHpDisc = 0, activeIds } = {}) {
    return {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_211",
        wEngineModificationLevel: 1,
        driveDiscs: mainHpDisc ? [{ setId: "none", partition: 1, mainStat: { stat: "hpFlat", value: mainHpDisc } }] : [],
        combatBuffs: {
            activeBuffIds: activeIds ?? (beat ? [teamAriaId, teamBeatId] : [teamAriaId]),
            teammateCinemaLevels: { robin: robinCinema },
            runtimeInputs: {
                [teamAriaId]: normalizeRuntimeForBuff(teamAriaCatalogBuff, {
                    effects: { robin_special_guardian_aria_def: { sourceValue: sourceHp, coverage } },
                }),
            },
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: mainSpecial, chain: 12 },
            events: [zyEvent],
        },
    }
}

for (const [cinema, level, rate, cap] of [[0, 12, 80, 800], [2, 12, 80, 800], [3, 14, 86, 860], [4, 14, 86, 860], [5, 16, 92, 920], [6, 16, 92, 920]]) {
    const withBeat = calculateInCombatPanel(catalog, zhuYuanInput({ robinCinema: cinema, sourceHp: 26000, beat: true }))
    approx(withBeat.inCombat.panel.def - withBeat.outOfCombat.panel.def, cap * 1.25, `teammate C${cinema} L${level} 26000 HP beat DEF`)
    const noBeat = calculateInCombatPanel(catalog, zhuYuanInput({ robinCinema: cinema, sourceHp: 26000, beat: false }))
    approx(noBeat.inCombat.panel.def - noBeat.outOfCombat.panel.def, cap, `teammate C${cinema} L${level} 26000 HP base DEF`)
    assert.ok(withBeat.damage, "damage result present")
    const white = calculateInCombatPanel(catalog, zhuYuanInput({ robinCinema: cinema, sourceHp: 25999, beat: true, coverage: 0.5 }), { includeWhiteBox: true })
    approx(white.inCombat.panel.def - white.outOfCombat.panel.def, rate * 9 * 0.5 * 1.25, `teammate L${level} partial HP/coverage/half beat`)
}
{
    const teamRes = calculateInCombatPanel(catalog, zhuYuanInput({ robinCinema: 5 }))
    const teamAria = teamRes.inCombat.activeEffects.find(item => item.key === teamAriaId)
    const teamStat = teamAria?.stats?.find(stat => stat.id === "robin_special_guardian_aria_def")
    assert.ok(teamStat, "teammate active effect keeps preserved rule ID")
    assert.equal(teamStat.source?.kind ?? null, null, "teammate projected source is manual runtime input")
    assert.deepEqual(teamStat.requirement?.excludedAgentIds, ["robin"], "teammate rule keeps owner exclusion")
}
approx((() => {
    const result = calculateInCombatPanel(catalog, zhuYuanInput({ robinCinema: 0, mainSpecial: 16, mainHpDisc: 13044, sourceHp: 17000, beat: false }))
    return result.inCombat.panel.def - result.outOfCombat.panel.def
})(), 80, "teammate uses manual sourceValue HP and its own cinema tier, ignoring main HP and main special skill level")

{
    const beatOffAriaOff = calculateInCombatPanel(catalog, zhuYuanInput({ activeIds: [teamBeatId] }))
    approx(beatOffAriaOff.inCombat.panel.def - beatOffAriaOff.outOfCombat.panel.def, 0, "teammate beat modifier alone grants no DEF")
    const zeroCov = calculateInCombatPanel(catalog, zhuYuanInput({ coverage: 0 }))
    approx(zeroCov.inCombat.panel.def - zeroCov.outOfCombat.panel.def, 0, "teammate zero coverage grants no DEF")
    const defaultRuntime = defaultRuntimeForBuff(teamAriaCatalogBuff)
    approx(defaultRuntime.effects.robin_special_guardian_aria_def.sourceValue, 26000, "teammate default sourceValue still 26000")
    assert.equal(defaultRuntime.effects.robin_special_guardian_aria_def.coverage, 1)
}

// 5. Standalone teammate-only group still calculates independently.
{
    const group = catalog.teammateCombatBuffGroups.find(item => item.id === standaloneGroup.id)
    const targetBuff = group.buffs.find(buff => buff.effects?.length > 0)
    if (targetBuff) {
        const ids = [targetBuff.id]
        const res = calculateInCombatPanel(catalog, {
            ...zhuYuanInput({ activeIds: ids }),
            combatBuffs: { activeBuffIds: ids, runtimeInputs: {} },
        })
        assert.ok(Number.isFinite(res.inCombat.panel.atk), "standalone teammate buff calculates")
    }
}

// 6. Wire/meta catalog round-trip, scoring paths, dense behavior, optimizer and Worker parity.
const browserCatalog = normalizeCatalog(toWireCatalog(catalog))
const meta = buildMeta(browserCatalog)
assert.equal(meta.agents.find(item => item.id === "robin").combatBuffs.skillBuffs
    .find(item => item.id === "guardian_aria").effects[0].id, "robin-special-guardian-aria-def")
assert.equal(meta.teammateCombatBuffGroups.find(item => item.id === "robin").buffs
    .find(item => item.id === teamAriaId).effects[0].id, "robin_special_guardian_aria_def")

const statIds = ["hpPct", "hpFlat", "atkPct", "atkFlat", "etherDmg", "penRatio", "penFlat", "critRate", "critDmg", "energyRegen"]
const summaryValues = [30, 2200, 12, 316, 30, 0, 18, 16.8, 48, 60]
const summary = new Map(statIds.map((stat, index) => [stat, summaryValues[index]]))
const discs = [
    { partition: 1, setId: "zzz_wiki_1907", mainStat: { stat: "hpFlat", value: 13044 }, subStats: [{ stat: "atkPct", value: 12 }] },
    { partition: 2, setId: "zzz_wiki_1907", mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critRate", value: 16.8 }] },
    { partition: 3, setId: "zzz_wiki_1907", mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "penFlat", value: 18 }] },
    { partition: 4, setId: "zzz_wiki_1907", mainStat: { stat: "critDmg", value: 48 } },
    { partition: 5, setId: "yunkui_tales", mainStat: { stat: "etherDmg", value: 30 } },
    { partition: 6, setId: "yunkui_tales", mainStat: { stat: "energyRegen", value: 60 }, subStats: [{ stat: "hpPct", value: 30 }] },
]
const sets = new Map([["zzz_wiki_1907", 4], ["yunkui_tales", 2]])
const setCounts = [4, 2]
const setIds = ["zzz_wiki_1907", "yunkui_tales"]
const setIndexById = new Map([[setIds[0], 0], [setIds[1], 1]])

function assertScoringParity(calcCatalog, payload, { expectDense = false, label = "" } = {}) {
    const truth = calculateInCombatPanel(calcCatalog, { ...payload, driveDiscs: discs })
    const white = calculateInCombatPanel(calcCatalog, { ...payload, driveDiscs: discs, includeWhiteBox: true })
    approx(white.damage.totalFinalDamage, truth.damage.totalFinalDamage, `${label} whiteBox`)
    const prepared = createInCombatPanelCalculator(calcCatalog, payload)
    approx(prepared.calculate(discs).damage.totalFinalDamage, truth.damage.totalFinalDamage, `${label} prepared`)
    approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth.damage.totalFinalDamage, `${label} legacy`)
    approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth.damage.totalFinalDamage, `${label} compiled`)
    approx(prepared.scoreOnlyFromIndexedSummary(summaryValues, statIds, setCounts, setIds, setIndexById).finalDamage, truth.damage.totalFinalDamage, `${label} indexed`)
    const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    if (expectDense) {
        assert.ok(dense, `${label} dense kernel available for manual-source teammate formula`)
        approx(dense.scoreDense(Float64Array.from(summaryValues), Int16Array.from(setCounts)).finalDamage, truth.damage.totalFinalDamage, `${label} dense`)
    } else {
        assert.equal(dense, null, `${label} self defFlat out-of-combat formula keeps dense fallback to compiled`)
    }
}

{
    const robinL16Payload = { ...robinSelfInput({ specialLevel: 16 }) }
    robinL16Payload.damage = { ...robinL16Payload.damage, events: [resolveDefaultUltimate()] }
    assertScoringParity(catalog, robinL16Payload, { expectDense: true, label: "self L16" })
    assertScoringParity(browserCatalog, robinL16Payload, { expectDense: true, label: "wire-normalized self L16" })
}
assertScoringParity(catalog, zhuYuanInput({ robinCinema: 5, sourceHp: 25500, coverage: 0.75 }), { expectDense: true, label: "teammate C5" })
assertScoringParity(browserCatalog, zhuYuanInput({ robinCinema: 5, sourceHp: 25500, coverage: 0.75 }), { expectDense: true, label: "wire-normalized teammate C5" })

function resolveDefaultUltimate() {
    return {
        id: "robin_ult_l16_test",
        kind: "direct",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "robin", categoryId: "chain", moveId: "ultimate_starlight_concerto", rowId: "damage" },
    }
}

// Optimizer and parallel Worker match brute-force oracle with shared mechanism active at L16.
const slotMains = { 1: "hpFlat", 2: "atkFlat", 3: "defFlat", 4: "hpPct", 5: "hpPct", 6: "energyRegen" }
const pool = []
let sequence = 1
for (let slot = 1; slot <= 6; slot += 1) {
    const setId = slot <= 4 ? "zzz_wiki_1907" : "yunkui_tales"
    for (const variant of [0, 1]) {
        pool.push({
            id: `sm_disc_${slot}_${variant}`,
            ownerId: "default",
            setId,
            partition: slot,
            rarity: "S",
            level: 15,
            maxLevel: 15,
            mainStat: { stat: slotMains[slot], value: 100 },
            subStats: [{ stat: variant ? "critDmg" : "critRate", value: 6 }],
            source: { type: "test", sequence: sequence++ },
        })
    }
}
const optimizerInput = {
    ...robinSelfInput({ specialLevel: 16, activeIds: [...robinBuffIds, "driveDisc4pc:zzz_wiki_1907.team"] }),
    damage: {
        agentLevel: 60,
        skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 16, chain: 12 },
        events: [resolveDefaultUltimate()],
    },
    settings: {
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
        fourPieceSetIds: ["zzz_wiki_1907"],
        twoPieceSetIds: ["yunkui_tales"],
        mainStatLimits: catalog.agentsMap.get("robin").preferredDriveDiscs.mainStatLimits,
        topN: 5,
    },
}
const oracleScores = []
for (let mask = 0; mask < 64; mask += 1) {
    const chosen = Array.from({ length: 6 }, (_, slot) => pool[slot * 2 + ((mask >> slot) & 1)])
    oracleScores.push({
        ids: chosen.map(item => item.id),
        score: calculateInCombatPanel(catalog, { ...optimizerInput, driveDiscs: chosen }).damage.totalFinalDamage,
    })
}
oracleScores.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
const smallStore = { version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "T" }], driveDiscs: pool }
function assertOptimizerMatchesOracle(result, label) {
    assert.ok(result.results.length > 0, `${label} returns ranked candidates`)
    result.results.forEach((entry, index) => {
        assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), oracleScores[index].ids, `${label} rank ${index + 1} ids`)
        approx(entry.score, oracleScores[index].score, `${label} rank ${index + 1} score`)
    })
}

const syncOptimized = optimizeDriveDiscs(catalog, smallStore, optimizerInput)
assertOptimizerMatchesOracle(syncOptimized, "optimizer L16")
const browserRuntime = createDriveDiscOptimizerRuntime()
assertOptimizerMatchesOracle(await browserRuntime.optimizeDriveDiscsAsync(catalog, smallStore, optimizerInput), "runtime L16")
const nodeParallel = await optimizeDriveDiscsAsync(catalog, smallStore, {
    ...optimizerInput,
    settings: { ...optimizerInput.settings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
})
assertOptimizerMatchesOracle(nodeParallel, "worker L16")

// 7. Extended shared mechanisms: single-source disk data, ID preservation, raw/expanded projection round-trip.
const astraRaw = agentsRaw.agents.find(agent => agent.id === "yaojiayin")
const zhaoRaw = agentsRaw.agents.find(agent => agent.id === "zhao")
const astraGroupRaw = combatBuffsRaw.teammates.find(group => group.id === "yaojiayin")
const zhaoGroupRaw = combatBuffsRaw.teammates.find(group => group.id === "zhao")

assert.deepEqual(astraRaw.combatBuffs.sharedMechanisms.map(item => item.id), ["core_andante_atk", "core_andante_c2", "aria_buff", "cinema1_res_reduction"])
assert.deepEqual(zhaoRaw.combatBuffs.sharedMechanisms.map(item => item.id), ["cohesion", "cinema2_heal_atk", "off_field_all_res_ignore", "charged_verdict"])
assert.deepEqual(astraRaw.combatBuffs.corePassive.mechanismRef, { mechanismId: "core_andante_atk" })
assert.deepEqual(astraRaw.combatBuffs.corePassive.effects, [])
assert.deepEqual(astraRaw.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 2).effects, [])
assert.equal(astraRaw.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 2).buffModifiers.length, 0)
assert.equal(zhaoRaw.combatBuffs.additionalAbility.mechanismRef.mechanismId, "cohesion")
assert.equal(zhaoRaw.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 2).mechanismRef.mechanismId, "cinema2_heal_atk")
assert.deepEqual(zhaoRaw.combatBuffs.skillBuffs.map(buff => buff.mechanismRef.mechanismId), ["charged_verdict"])
assert.deepEqual(zhaoRaw.combatBuffs.skillBuffs[0].effects, [])

const ySerialized = JSON.stringify({
    mechanisms: astraRaw.combatBuffs.sharedMechanisms,
    self: [astraRaw.combatBuffs.corePassive, astraRaw.combatBuffs.cinemaBuffs, astraRaw.combatBuffs.skillBuffs],
    team: astraGroupRaw.buffs.filter(usesSharedMechanism),
})
assert.equal(ySerialized.split("clamp(x * rate / 100, 0, cap)").length - 1, 1, "Astra core formula expression stored once")
const zSerialized = JSON.stringify({
    mechanisms: zhaoRaw.combatBuffs.sharedMechanisms,
    self: zhaoRaw.combatBuffs.additionalAbility,
    team: zhaoGroupRaw.buffs.filter(usesSharedMechanism),
})
assert.equal(zSerialized.split("clamp(floor((x - 15000) / 400) + 10, 10, 40)").length - 1, 1, "Zhao cohesion formula stored once")

for (const agent of [astraRaw, zhaoRaw, robinRaw]) {
    const once = projectAgentSelfMechanismBuffs(agent)
    const twice = projectAgentSelfMechanismBuffs(once)
    assert.deepEqual(twice, once, `projectAgentSelfMechanismBuffs idempotent on raw/expanded ${agent.id}`)
}
for (const group of [astraGroupRaw, zhaoGroupRaw, robinGroupRaw]) {
    const once = projectTeammateGroupMechanismBuffs(group, agentsRaw.agents)
    const twice = projectTeammateGroupMechanismBuffs(once, agentsRaw.agents)
    assert.deepEqual(twice, once, `projectTeammateGroupMechanismBuffs idempotent on raw/expanded ${group.id}`)
}

// Preserved IDs and original labels on catalog entries.
assert.equal(catalog.agentsMap.get("yaojiayin").combatBuffs.corePassive.effects[0].id, "yaojiayin-core-andante-atk")
assert.equal(catalog.agentsMap.get("yaojiayin").combatBuffs.corePassive.name.zhCN, astraRaw.combatBuffs.corePassive.name.zhCN)
assert.deepEqual(catalog.combatBuffsMap.get("yaojiayin.core_andante_atk").source, astraGroupRaw.buffs.find(b => b.id === "yaojiayin.core_andante_atk").source)
assert.equal(catalog.combatBuffsMap.get("zhao.additional.cohesion").source.zhCN, "额外能力：凝聚力")
const zhaoCoreTeamInline = catalog.combatBuffsMap.get("buff_7a09645b2f")
assert.equal(zhaoCoreTeamInline.mechanismRef, undefined, "Zhao ether veil core buff remains inline and independent")
assert.deepEqual(zhaoCoreTeamInline.effects.map(rule => [rule.id, rule.stat, rule.value]), [["effect_2b727bb5b2", "hpPct", 5], ["effect_0400b55f89", "atkFlat", 1000]])

// teamValue = 0 valid and self min/max never inherited from team input source.
{
    const synthAgent = {
        id: "synth_owner",
        combatBuffs: {
            sharedMechanisms: [
                {
                    id: "synth_fixed",
                    name: { zhCN: "固定测试" },
                    effects: [
                        {
                            id: "sf_rule",
                            type: "fixed",
                            stat: "atkFlat",
                            mode: "flat",
                            value: 20,
                            teamValue: 0,
                            target: { kind: "default" },
                            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                        },
                        {
                            id: "sf_formula",
                            type: "formula",
                            stat: "hpFlat",
                            mode: "flat",
                            target: { kind: "default" },
                            source: { kind: "outOfCombatStat", stat: "hp", unit: "storedValue", variable: "x", label: { zhCN: "生命值" }, defaultValue: 27000, min: 15000, max: 27000, step: 100 },
                            formula: { expression: "x * 0.1", valueUnit: "storedValue" },
                            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
                        },
                    ],
                    buffModifiers: [],
                },
            ],
            skillBuffs: [{ id: "sf", mechanismRef: { mechanismId: "synth_fixed" }, effectIds: {} }],
        },
    }
    const selfProj = projectAgentSelfMechanismBuffs(synthAgent).combatBuffs.skillBuffs[0]
    assert.equal(selfProj.effects[0].value, 20)
    assert.equal(selfProj.effects[1].source.min, undefined)
    assert.equal(selfProj.effects[1].source.max, undefined)
    const synthGroup = { id: "synth_owner", buffs: [{ id: "synth_owner.sf", mechanismRef: { agentId: "synth_owner", mechanismId: "synth_fixed" }, effectIds: {} }] }
    const teamProj = projectTeammateGroupMechanismBuffs(synthGroup, [synthAgent]).buffs[0]
    assert.equal(teamProj.effects[0].value, 0, "teamValue 0 overrides team fixed value")
    assert.equal(teamProj.effects[1].source.min, 15000, "team manual input keeps min for UI")
    assert.equal(teamProj.effects[1].source.max, 27000, "team manual input keeps max for UI")
    assert.deepEqual(teamProj.effects[0].requirement.excludedAgentIds, ["synth_owner"])
    assert.equal(selfProj.effects[0].teamValue, undefined, "derived template fields stripped from projected rule")
}

// 8. Maintenance cleaner/validation negatives for extended fields and cross-catalog reference checks.
for (const rawAgent of [astraRaw, zhaoRaw]) {
    const cleaned = cleanMaintenanceItem("agents", structuredClone(rawAgent), {})
    assert.deepEqual(cleanMaintenanceItem("agents", cleaned, {}), cleaned, `${rawAgent.id} cleaner idempotent`)
    for (const key of ["corePassive", "additionalAbility", "skillBuffs", "sharedMechanisms"]) {
        assert.deepEqual(cleaned.combatBuffs[key], rawAgent.combatBuffs[key], `${rawAgent.id}.${key} clean round-trip`)
    }
    assert.deepEqual(validateMaintenanceItem("agents", cleaned, agentValidationContext), { ok: true, errors: [] })
}
for (const group of [astraGroupRaw, zhaoGroupRaw]) {
    for (const buff of group.buffs) {
        const cleaned = cleanMaintenanceItem("combat-buffs", structuredClone(buff), {})
        delete cleaned.sourceLabel
        assert.deepEqual(cleaned, buff, `${buff.id} team clean byte-shape round-trip`)
        assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: group, buff: cleaned }, {
            ...teammateValidationContext, currentBuffId: buff.id,
        }), { ok: true, errors: [] })
    }
}

function expectInvalidNamedAgent(agentId, mutate, label) {
    const draft = structuredClone(agentsRaw.agents.find(agent => agent.id === agentId))
    mutate(draft)
    const cleaned = cleanMaintenanceItem("agents", draft, {})
    const result = validateMaintenanceItem("agents", cleaned, agentValidationContext)
    assert.equal(result.ok, false, `${label} must fail agent validation`)
}

expectInvalidNamedAgent("yaojiayin", draft => {
    draft.combatBuffs.sharedMechanisms[1].buffModifiers[0].parameterDeltas = { nonExistentParam: 19 }
}, "addFormulaParameters unknown parameter name")
expectInvalidNamedAgent("yaojiayin", draft => {
    draft.combatBuffs.sharedMechanisms[1].buffModifiers[0].parameterDeltas = {}
}, "addFormulaParameters empty deltas")
expectInvalidNamedAgent("yaojiayin", draft => {
    draft.combatBuffs.sharedMechanisms[1].buffModifiers[0].parameterDeltas = { rate: Number.NaN }
}, "addFormulaParameters NaN delta")
expectInvalidNamedAgent("zhao", draft => {
    draft.combatBuffs.sharedMechanisms[1].buffModifiers.push({
        id: "bad_target_fixed",
        operation: "addFormulaParameters",
        parameterDeltas: { value: 5 },
        targetMechanismId: "cinema2_heal_atk",
        targetEffectIds: ["c2_atk_pct"],
        label: { zhCN: "错误修饰固定值" },
    })
}, "addFormulaParameters targeting fixed rule")
expectInvalidNamedAgent("yaojiayin", draft => {
    draft.combatBuffs.sharedMechanisms[2].effects[0].skillScalingField = "missing_growth"
}, "skillScalingField missing growth parameter")
expectInvalidNamedAgent("yaojiayin", draft => {
    draft.combatBuffs.sharedMechanisms[2].effects[0].value = 19
}, "fixed skillScalingField base value mismatch with L12")
expectInvalidNamedAgent("zhao", draft => {
    draft.combatBuffs.sharedMechanisms[1].effects[0].teamValue = "not-a-number"
}, "teamValue non-finite")
expectInvalidNamedAgent("yaojiayin", draft => {
    draft.combatBuffs.sharedMechanisms[0].effects[0].formula.parameterSources = {
        rate: { kind: "teammateSkillScaling", level14: 30, level16: 35 },
    }
}, "teammateSkillScaling parameterSource on shared template")
expectInvalidNamedAgent("yaojiayin", draft => {
    draft.combatBuffs.corePassive.mechanismRef = { mechanismId: "core_andante_atk", agentId: "robin" }
}, "self link mechanismRef.agentId pointing to other character")
expectInvalidNamedAgent("yaojiayin", draft => {
    draft.combatBuffs.skillBuffs.push({
        ...structuredClone(draft.combatBuffs.skillBuffs.find(item => item.id === "aria_buff")),
        id: "core_also_in_skill_slot",
        mechanismRef: { mechanismId: "core_andante_atk" },
        effectIds: { core_andante_atk_flat: "dup_core_rule_id" },
    })
}, "same mechanism linked twice across self slots")
expectInvalidNamedAgent("yaojiayin", draft => {
    draft.combatBuffs.sharedMechanisms[1].buffModifiers.push({
        ...structuredClone(draft.combatBuffs.sharedMechanisms[1].buffModifiers[0]),
        id: "core_andante_c2_parameter_boost_dup",
    })
    draft.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 2).modifierIds = {
        core_andante_c2_parameter_boost: "same_modifier_id",
        core_andante_c2_parameter_boost_dup: "same_modifier_id",
    }
}, "duplicate mapped modifierIds")

assert.ok(inspectMechanismConsumerBindings(
    { effects: [], buffModifiers: [{ id: "m1" }, { id: "m2" }] },
    { modifierIds: { m1: "dup", m2: "dup" } },
).length > 0, "inspectMechanismConsumerBindings flags duplicate modifierIds")

// Inline derived drift on a linked consumer rejected by validator even when cleaner is bypassed.
{
    const driftBuff = structuredClone(astraRaw.combatBuffs.corePassive)
    driftBuff.effects = [{ id: "bogus_inline", type: "fixed", stat: "atkFlat", value: 999, target: { kind: "default" } }]
    const result = validateMaintenanceItem("agents", { ...astraRaw, combatBuffs: { ...astraRaw.combatBuffs, corePassive: driftBuff } }, agentValidationContext)
    assert.equal(result.ok, false, "linked corePassive with non-matching inline effects fails validation")
}

{
    const zhaoLink = structuredClone(zhaoGroupRaw.buffs.find(item => item.id === "zhao.cinema_2.heal_team_atk_pct"))
    const noTargetGroup = { ...structuredClone(zhaoGroupRaw), buffs: [zhaoLink] }
    assert.equal(validateMaintenanceItem("teammate-buffs", { teammate: noTargetGroup, buff: zhaoLink }, {
        ...teammateValidationContext, currentBuffId: zhaoLink.id,
    }).ok, true, "Zhao C2 linked buff has no cross-mechanism modifier target so it works standalone")
    const astraC2Link = structuredClone(astraGroupRaw.buffs.find(item => item.id === "yaojiayin.cinema_2.core_andante_atk_bonus"))
    const orphanC2Group = { ...structuredClone(astraGroupRaw), buffs: [astraC2Link] }
    assert.equal(validateMaintenanceItem("teammate-buffs", { teammate: orphanC2Group, buff: astraC2Link }, {
        ...teammateValidationContext, currentBuffId: astraC2Link.id,
    }).ok, false, "Astra team C2 modifier buff without sibling core consumer fails validation")

    const wrongPairBuff = {
        ...structuredClone(zhaoGroupRaw.buffs.find(item => item.id === "zhao.additional.cohesion")),
        id: "wrong_owner_pair",
        mechanismRef: { agentId: "robin", mechanismId: "cohesion" },
    }
    assert.equal(validateMaintenanceItem("teammate-buffs", { teammate: zhaoGroupRaw, buff: wrongPairBuff }, {
        ...teammateValidationContext, currentBuffId: wrongPairBuff.id,
    }).ok, false, "mechanismRef agentId+mechanismId pair mismatch rejected")

    // Simulated deletion of Astra team core buff breaks C2 modifier reverse reference on catalog.
    const afterBadDelete = combatBuffsRaw.teammates.map(group => group.id === "yaojiayin"
        ? { ...group, buffs: group.buffs.filter(buff => buff.id !== "yaojiayin.core_andante_atk") }
        : group)
    assert.ok(sharedMechanismCatalogReferenceIssues(agentsRaw.agents, afterBadDelete).length > 0, "reverse reference issue detected after removing target consumer")
    const afterDeletingWholeTargetOwner = agentsRaw.agents.filter(agent => agent.id !== "yaojiayin")
    assert.ok(sharedMechanismCatalogReferenceIssues(afterDeletingWholeTargetOwner, combatBuffsRaw.teammates).length > 0, "deleting owner agent with referencing team buffs detected")
    assert.deepEqual(sharedMechanismCatalogReferenceIssues(agentsRaw.agents, combatBuffsRaw.teammates), [], "actual disk catalog has zero reference issues")

    // Independent teammate group without a main agent entry still works alongside shared catalog.
    assert.ok(standaloneGroup && !agentsRaw.agents.some(agent => agent.id === standaloneGroup.id))
}

// 9. Astra Yao C2 shared parameter modifier and Aria skill scaling acceptance values.
const ASTRA_CORE_SELF_ID = "agent:yaojiayin.corePassive"
const ASTRA_C2_SELF_ID = "agent:yaojiayin.cinema.2"
const ASTRA_ARIA_SELF_ID = "agent:yaojiayin.skill.aria_buff"

function astraSelfInput({ coreSkillLevel = "F", cinemaLevel = 0, c2 = false, core = true, aria = false, specialLevel = 12, coverage, ariaDmgCov, ariaCrCov, activeIds, skillLevelsOmitted = false } = {}) {
    const activeBuffIds = activeIds ?? [
        ...(core ? [ASTRA_CORE_SELF_ID] : []),
        ...(c2 ? [ASTRA_C2_SELF_ID] : []),
        ...(aria ? [ASTRA_ARIA_SELF_ID] : []),
    ]
    const runtimeInputs = {}
    if (coverage !== undefined) {
        runtimeInputs[ASTRA_CORE_SELF_ID] = { effects: { "yaojiayin-core-andante-atk": { coverage } } }
    }
    if (ariaDmgCov !== undefined || ariaCrCov !== undefined) {
        runtimeInputs[ASTRA_ARIA_SELF_ID] = { effects: {
            ...(ariaDmgCov !== undefined ? { "yaojiayin-special-aria-dmg-bonus": { coverage: ariaDmgCov } } : {}),
            ...(ariaCrCov !== undefined ? { "yaojiayin-special-aria-crit-dmg": { coverage: ariaCrCov } } : {}),
        } }
    }
    return {
        agentId: "yaojiayin",
        coreSkillLevel,
        cinemaLevel,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1107",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs },
        damage: {
            agentLevel: 60,
            ...(!skillLevelsOmitted ? { skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: specialLevel, chain: 12 } } : {}),
            events: [],
        },
    }
}

function astraSelfAtkDelta(overrides = {}) {
    const result = calculateInCombatPanel(catalog, astraSelfInput(overrides))
    return result.inCombat.panel.atk - result.outOfCombat.panel.atk
}

approx(astraSelfAtkDelta({ c2: false }), 649.6, "Astra self C0 F core +649.6 at 1856 ATK")
approx(astraSelfAtkDelta({ c2: true, cinemaLevel: 2 }), 1002.24, "Astra self C2 total +1002.24 at 1856 ATK")
approx(astraSelfAtkDelta({ c2: true, cinemaLevel: 2, coverage: 0.5 }), 501.12, "Astra self C2 half coverage scales total once (+501.12)")
approx(astraSelfAtkDelta({ c2: true, core: false, activeIds: [ASTRA_C2_SELF_ID] }), 0, "Astra C2 modifier alone with core off grants 0")
approx(astraSelfAtkDelta({ c2: true, coverage: 0 }), 0, "Astra C2 with core zero coverage grants 0")
approx(astraSelfAtkDelta({ c2: false, cinemaLevel: 2, activeIds: [ASTRA_C2_SELF_ID] }), 0, "Astra C2 toggle off while cinema ID only gives 0 without core")

for (const level of ["none", "A", "B", "C", "D", "E", "F"]) {
    const ratioPct = Number(corePassiveScalingRow(astraRaw, level).andanteAtkRatioPct)
    const baseOut = calculateInCombatPanel(catalog, astraSelfInput({ coreSkillLevel: level, c2: false })).outOfCombat.panel.atk
    const expected = baseOut * (ratioPct + 19) / 100
    approx(astraSelfAtkDelta({ coreSkillLevel: level, c2: true }), expected, `Astra non-F core ${level} uses live core ratio ${ratioPct}+19`)
}

for (const [atkFlat, expectedOutAtk, expectedC0, expectedC2] of [
    [1106, 2962, 1036.7, 1599.48],
    [1107, 2963, 1037.05, 1600],
    [1572, 3428, 1199.8, 1600],
    [1573, 3429, 1200, 1600],
]) {
    const discsOne = [{ setId: "none", partition: 2, mainStat: { stat: "atkFlat", value: atkFlat } }]
    const c0 = calculateInCombatPanel(catalog, { ...astraSelfInput({ c2: false }), driveDiscs: discsOne })
    const c2 = calculateInCombatPanel(catalog, { ...astraSelfInput({ c2: true }), driveDiscs: discsOne })
    assert.equal(c0.outOfCombat.panel.atk, expectedOutAtk)
    approx(c0.inCombat.panel.atk - expectedOutAtk, expectedC0, `C0 boundary at ${expectedOutAtk}`)
    approx(c2.inCombat.panel.atk - expectedOutAtk, expectedC2, `C2 boundary at ${expectedOutAtk} capped 1600`)
}

const ASTRA_TEAM_CORE_ID = "yaojiayin.core_andante_atk"
const ASTRA_TEAM_C2_ID = "yaojiayin.cinema_2.core_andante_atk_bonus"
const ASTRA_TEAM_ARIA_ID = "yaojiayin.special_aria_buff"

function zyAstraTeamInput({ core = true, c2 = true, aria = false, sourceValue = 3000, legacyC2Source, coreCov = 1, c2Cov, ariaDmgCov, ariaCrCov, yaoCinema = 5, mainCinema = 0, mainSpecial = 12, extraActiveIds = [], runtimeOverrides } = {}) {
    const activeBuffIds = [
        ...(core ? [ASTRA_TEAM_CORE_ID] : []),
        ...(c2 ? [ASTRA_TEAM_C2_ID] : []),
        ...(aria ? [ASTRA_TEAM_ARIA_ID] : []),
        ...extraActiveIds,
    ]
    const runtimeInputs = runtimeOverrides ?? {
        [ASTRA_TEAM_CORE_ID]: { effects: { yaojiayin_core_andante_atk_flat: { sourceValue, coverage: coreCov } } },
        [ASTRA_TEAM_C2_ID]: { effects: { yaojiayin_cinema_2_core_atk_delta: {
            ...(legacyC2Source !== undefined ? { sourceValue: legacyC2Source } : {}),
            ...(c2Cov !== undefined ? { coverage: c2Cov } : {}),
        } } },
        ...(ariaDmgCov !== undefined || ariaCrCov !== undefined ? {
            [ASTRA_TEAM_ARIA_ID]: { effects: {
                ...(ariaDmgCov !== undefined ? { yaojiayin_special_aria_dmg_bonus: { coverage: ariaDmgCov } } : {}),
                ...(ariaCrCov !== undefined ? { yaojiayin_special_aria_crit_dmg: { coverage: ariaCrCov } } : {}),
            } },
        } : {}),
    }
    return {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: mainCinema,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_211",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds,
            teammateCinemaLevels: { yaojiayin: yaoCinema },
            runtimeInputs,
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: mainSpecial, chain: 12 },
            events: [],
        },
    }
}

function zyAtkDelta(input) {
    const result = calculateInCombatPanel(catalog, input)
    return result.inCombat.panel.atk - result.outOfCombat.panel.atk
}

approx(zyAtkDelta(zyAstraTeamInput({ c2: false, sourceValue: 3000 })), 1050, "team core F only at 3000 manual sourceValue")
approx(zyAtkDelta(zyAstraTeamInput({ sourceValue: 3000 })), 1600, "team core+C2 shared formula at 3000 manual sourceValue")
approx(zyAtkDelta(zyAstraTeamInput({ sourceValue: 2000 })), 1080, "team core+C2 uncapped branch at 2000 -> 1080")
approx(zyAtkDelta(zyAstraTeamInput({ sourceValue: 3000, coreCov: 0.5 })), 800, "team core+C2 half core coverage applied once")
approx(zyAtkDelta(zyAstraTeamInput({ sourceValue: 3000, c2Cov: 0 })), 1600, "legacy C2 zero coverage does NOT scale C2 modifier")
approx(zyAtkDelta(zyAstraTeamInput({ sourceValue: 3000, c2Cov: 0.25 })), 1600, "legacy C2 coverage never double-scales")
approx(zyAtkDelta(zyAstraTeamInput({ core: false, c2: true })), 0, "team C2 alone without team core grants 0")
approx(zyAtkDelta(zyAstraTeamInput({ sourceValue: 2000, mainSpecial: 16, mainCinema: 6, yaoCinema: 5 })), 1080, "team C2/core uses teammate manual source (2000*0.54=1080) and ignores main skill level and cinema")

// Legacy double inputs (core 3429 / C2 2963 in both orders) and explicit zero / conflict behavior.
for (const [coreVal, c2Val] of [[3429, 2963], [2963, 3429]]) {
    const frozenLegacy = deepFreeze({
        [ASTRA_TEAM_CORE_ID]: { effects: { yaojiayin_core_andante_atk_flat: { sourceValue: coreVal, sourceManual: true, coverage: 1 } } },
        [ASTRA_TEAM_C2_ID]: { effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: c2Val, sourceManual: true, coverage: 0.7 } } },
    })
    const normalized = normalizeSharedMechanismRuntimeInputs(frozenLegacy, catalog.combatBuffs)
    assert.notEqual(normalized, frozenLegacy, "normalizeSharedMechanismRuntimeInputs returns new object")
    assert.equal(normalized[ASTRA_TEAM_C2_ID].effects.yaojiayin_cinema_2_core_atk_delta.sourceValue, c2Val, "conflict preserves legacy C2 input value")
    const inspected = inspectSharedMechanismRuntimeInputs(frozenLegacy, catalog.combatBuffs)
    assert.equal(inspected.notices.length, 1, "manual/manual conflict emits one notice for frontend")
    assert.equal(inspected.notices[0].adopted, "core")
    assert.equal(sharedMechanismRuntimeMigrationNotices(normalized).length, 1)
    const input = zyAstraTeamInput({ runtimeOverrides: frozenLegacy })
    const value = zyAtkDelta(input)
    assert.ok(value <= 1600 + 1e-9, `legacy dual input ${coreVal}/${c2Val} never exceeds 1600 cap`)
    approx(value, 1600, `legacy dual input ${coreVal}/${c2Val} both orders hit exact 1600 cap`)
}

{
    // Core only default/absent input -> backfill legacy C2 manual sourceValue; legacy explicit 0 preserved.
    const backfillRt = deepFreeze({
        [ASTRA_TEAM_CORE_ID]: { effects: { yaojiayin_core_andante_atk_flat: { coverage: 0.5 } } },
        [ASTRA_TEAM_C2_ID]: { effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 2000, coverage: 0.3 } } },
    })
    const migrated = normalizeSharedMechanismRuntimeInputs(backfillRt, catalog.combatBuffs)
    assert.equal(migrated[ASTRA_TEAM_CORE_ID].effects.yaojiayin_core_andante_atk_flat.sourceValue, 2000)
    assert.equal(migrated[ASTRA_TEAM_CORE_ID].effects.yaojiayin_core_andante_atk_flat.coverage, 0.5, "only core coverage kept, legacy C2 coverage not merged")
    approx(zyAtkDelta(zyAstraTeamInput({ runtimeOverrides: backfillRt })), 540, "core backfills 2000 then applies core coverage 0.5 once: min(1080,1600)*0.5 = 540")

    const zeroRt = deepFreeze({
        [ASTRA_TEAM_CORE_ID]: { effects: { yaojiayin_core_andante_atk_flat: {} } },
        [ASTRA_TEAM_C2_ID]: { effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 0, sourceManual: true } } },
    })
    const zeroMigrated = normalizeSharedMechanismRuntimeInputs(zeroRt, catalog.combatBuffs)
    assert.equal(zeroMigrated[ASTRA_TEAM_CORE_ID].effects.yaojiayin_core_andante_atk_flat.sourceValue, 0, "explicit zero legacy sourceValue backfilled")
    approx(zyAtkDelta(zyAstraTeamInput({ runtimeOverrides: zeroRt })), 0, "explicit zero legacy sourceValue yields 0 core ATK bonus")

    // Legacy derived -> formula effect ID change: sibling old derived runtime sourceValue inherited.
    const derivedRt = deepFreeze({
        "synthetic.target": { effects: { old_derived_rule_id: { sourceValue: 2800 } } },
    })
    const modifierCarrier = [{
        id: "synthetic.c2",
        buffModifiers: [{ operation: "addFormulaParameters", parameterDeltas: { rate: 1 }, targetBuffIds: ["synthetic.target"], targetEffectIds: ["new_formula_id"] }],
    }]
    const inherited = normalizeSharedMechanismRuntimeInputs(derivedRt, modifierCarrier)
    assert.equal(inherited["synthetic.target"].effects.new_formula_id.sourceValue, 2800, "old derived effect ID sourceValue carried to new formula ID")
}

// Aria self 12/14/16 and independent rule coverage, plus missing skill level fallback 12.
function astraAriaDmgDelta(specialLevel, overrides = {}) {
    const result = calculateInCombatPanel(catalog, astraSelfInput({ aria: true, c2: false, specialLevel, ...overrides }))
    return result.inCombat.panel.dmgBonus
}
{
    const baseDmg = calculateInCombatPanel(catalog, astraSelfInput({ aria: false })).inCombat.panel.dmgBonus
    const baseCr = calculateInCombatPanel(catalog, astraSelfInput({ aria: false })).inCombat.panel.critDmg
    for (const [level, dmg, cr] of [[12, 0.20, 0.25], [14, 0.22, 0.28], [16, 0.24, 0.31]]) {
        const res = calculateInCombatPanel(catalog, astraSelfInput({ aria: true, c2: false, specialLevel: level }))
        approx(res.inCombat.panel.dmgBonus - baseDmg, dmg, `Astra self Aria L${level} dmgBonus`)
        approx(res.inCombat.panel.critDmg - baseCr, cr, `Astra self Aria L${level} critDmg`)
    }
    const missingLv = calculateInCombatPanel(catalog, astraSelfInput({ aria: true, skillLevelsOmitted: true }))
    approx(missingLv.inCombat.panel.dmgBonus - baseDmg, 0.20, "Astra self Aria missing skillLevels falls back L12")
    approx(missingLv.inCombat.panel.critDmg - baseCr, 0.25, "Astra self Aria missing skillLevels critDmg L12")
    const indep = calculateInCombatPanel(catalog, astraSelfInput({ aria: true, specialLevel: 16, ariaDmgCov: 0.5, ariaCrCov: 0.25 }))
    approx(indep.inCombat.panel.dmgBonus - baseDmg, 0.12, "Astra self Aria L16 dmg coverage independent 0.5")
    approx(indep.inCombat.panel.critDmg - baseCr, 0.0775, "Astra self Aria L16 critDmg coverage independent 0.25")

    // Astra main ignores her own team Aria buff even if team C2 modifier active.
    const selfOnly = calculateInCombatPanel(catalog, astraSelfInput({ aria: true, c2: true }))
    const selfPlusTeam = calculateInCombatPanel(catalog, {
        ...astraSelfInput({ aria: true, c2: true, activeIds: [ASTRA_CORE_SELF_ID, ASTRA_C2_SELF_ID, ASTRA_ARIA_SELF_ID, ASTRA_TEAM_CORE_ID, ASTRA_TEAM_C2_ID, ASTRA_TEAM_ARIA_ID] }),
        combatBuffs: {
            activeBuffIds: [ASTRA_CORE_SELF_ID, ASTRA_C2_SELF_ID, ASTRA_ARIA_SELF_ID, ASTRA_TEAM_CORE_ID, ASTRA_TEAM_C2_ID, ASTRA_TEAM_ARIA_ID],
            teammateCinemaLevels: { yaojiayin: 5 },
            runtimeInputs: {},
        },
    })
    approx(selfPlusTeam.inCombat.panel.atk, selfOnly.inCombat.panel.atk, "Astra self+team core/C2 no double dip")
    approx(selfPlusTeam.inCombat.panel.dmgBonus, selfOnly.inCombat.panel.dmgBonus, "Astra self+team Aria no double dip")
}

for (const [cinema, dmg, cr] of [[0, 0.20, 0.25], [2, 0.20, 0.25], [3, 0.22, 0.28], [5, 0.24, 0.31], [6, 0.24, 0.31]]) {
    const baseAria = calculateInCombatPanel(catalog, zyAstraTeamInput({ core: false, c2: false, aria: false, yaoCinema: cinema })).inCombat
    const res = calculateInCombatPanel(catalog, zyAstraTeamInput({ core: false, c2: false, aria: true, yaoCinema: cinema }))
    approx(res.inCombat.panel.dmgBonus - baseAria.panel.dmgBonus, dmg, `team Aria C${cinema} dmgBonus`)
    approx(res.inCombat.panel.critDmg - baseAria.panel.critDmg, cr, `team Aria C${cinema} critDmg`)
}
{
    const baseAria = calculateInCombatPanel(catalog, zyAstraTeamInput({ core: false, c2: false, aria: false, yaoCinema: 5 })).inCombat
    const indep = calculateInCombatPanel(catalog, zyAstraTeamInput({ core: false, c2: false, aria: true, yaoCinema: 5, ariaDmgCov: 0.5, ariaCrCov: 0.25 }))
    approx(indep.inCombat.panel.dmgBonus - baseAria.panel.dmgBonus, 0.12, "team Aria L16 dmg coverage 0.5")
    approx(indep.inCombat.panel.critDmg - baseAria.panel.critDmg, 0.31 * 0.25, "team Aria L16 critDmg coverage 0.25")
}

// 10. Zhao C2 and cohesion numeric acceptance & independence from ether veil inline entry.
const ZHAO_C2_SELF_ID = "agent:zhao.cinema.2"
const ZHAO_COH_SELF_ID = "agent:zhao.additionalAbility"
const ZHAO_CORE_TEAM_ID = "buff_7a09645b2f"
const ZHAO_COH_TEAM_ID = "zhao.additional.cohesion"
const ZHAO_C2_TEAM_ID = "zhao.cinema_2.heal_team_atk_pct"

function zhaoSelfBuffInput({ c2 = true, c2Cov = 1, teamC2 = false, coh = true } = {}) {
    const activeBuffIds = [...(coh ? [ZHAO_COH_SELF_ID] : []), ...(c2 ? [ZHAO_C2_SELF_ID] : []), ...(teamC2 ? [ZHAO_C2_TEAM_ID] : [])]
    return {
        agentId: "zhao",
        coreSkillLevel: "F",
        cinemaLevel: 2,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_1753",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: {
            activeBuffIds,
            runtimeInputs: { [ZHAO_C2_SELF_ID]: { effects: { "zhao-c2-self-heal-atk-pct": { coverage: c2Cov } } } },
        },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: [] },
    }
}
{
    const base = calculateInCombatPanel(catalog, zhaoSelfBuffInput({ c2: false }))
    const outAtk = base.outOfCombat.panel.atk
    for (const [label, opts, expectedPct] of [
        ["C2 off", { c2: false }, 0],
        ["C2 20% self", {}, 0.20],
        ["C2 half coverage", { c2Cov: 0.5 }, 0.10],
        ["C2 zero coverage", { c2Cov: 0 }, 0],
        ["C2 stacked with own team C2 no double dip", { teamC2: true }, 0.20],
    ]) {
        const res = calculateInCombatPanel(catalog, zhaoSelfBuffInput(opts))
        approx(res.inCombat.panel.atk - base.inCombat.panel.atk, outAtk * expectedPct, `Zhao ${label} ATK delta`)
    }
}

function zyZhaoTeamInput({ c2 = true, coh = true, core = false, c2Cov = 1, hp = 27000, cohCov } = {}) {
    const activeBuffIds = [...(core ? [ZHAO_CORE_TEAM_ID] : []), ...(coh ? [ZHAO_COH_TEAM_ID] : []), ...(c2 ? [ZHAO_C2_TEAM_ID] : [])]
    const runtimeInputs = {
        [ZHAO_C2_TEAM_ID]: { effects: { zhao_cinema_2_team_atk_pct: { coverage: c2Cov } } },
        [ZHAO_COH_TEAM_ID]: { effects: { effect_zhao_hp_to_dmg: { sourceValue: hp, ...(cohCov !== undefined ? { coverage: cohCov } : {}) } } },
    }
    return {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 0,
        wEngineId: "zzz_wiki_211",
        wEngineModificationLevel: 1,
        driveDiscs: [],
        combatBuffs: { activeBuffIds, runtimeInputs },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: [] },
    }
}
{
    const zyBase = calculateInCombatPanel(catalog, zyZhaoTeamInput({ c2: false, coh: false }))
    const outAtk = zyBase.outOfCombat.panel.atk
    for (const [label, opts, expectedPct] of [
        ["C2 off", { c2: false, coh: false }, 0],
        ["C2 15% beneficiary outAtk", { coh: false }, 0.15],
        ["C2 half coverage", { coh: false, c2Cov: 0.5 }, 0.075],
    ]) {
        const res = calculateInCombatPanel(catalog, zyZhaoTeamInput(opts))
        approx(res.inCombat.panel.atk - zyBase.inCombat.panel.atk, outAtk * expectedPct, `Zhao teammate ${label}`)
    }
    for (const [hpVal, expectedDmg] of [[15000, 0.10], [15399, 0.10], [15400, 0.11], [26999, 0.39], [27000, 0.40]]) {
        const res = calculateInCombatPanel(catalog, zyZhaoTeamInput({ c2: false, hp: hpVal }))
        approx(res.inCombat.panel.dmgBonus, expectedDmg, `team cohesion HP ${hpVal} -> ${expectedDmg}`)
        approx(res.inCombat.panel.atk - zyBase.inCombat.panel.atk, 0, "cohesion does not grant ether veil core ATK")
    }
    // Ether veil core entry alone grants HP% and 1000 ATK, never cohesion bonus; independent HP override and coverage preserved.
    const coreOnly = calculateInCombatPanel(catalog, zyZhaoTeamInput({ core: true, c2: false, coh: false }))
    approx(coreOnly.inCombat.panel.atk - zyBase.inCombat.panel.atk, 1000, "ether veil team entry alone gives +1000 ATK")
    approx(coreOnly.inCombat.panel.dmgBonus, zyBase.inCombat.panel.dmgBonus, "ether veil team entry alone gives no cohesion dmgBonus")
    const manualHalf = calculateInCombatPanel(catalog, zyZhaoTeamInput({ c2: false, hp: 27000, cohCov: 0.5 }))
    approx(manualHalf.inCombat.panel.dmgBonus, 0.20, "team cohesion independent coverage 0.5 and manual HP override")

    // Self cohesion thresholds with team min/max never clipping self panel (synthetic HP via custom panel below).
    const zhaoCustomBase = customPanelValuesFromOutOfCombatPanel(calculateInCombatPanel(catalog, zhaoSelfBuffInput({ c2: false, coh: false })).outOfCombat.panel)
    for (const [hpVal, expectedDmg] of [[13494, 0.10], [15000, 0.10], [15399, 0.10], [15400, 0.11], [26999, 0.39], [27000, 0.40]]) {
        const custom = calculateCustomPanelInCombat(catalog, {
            ...zhaoSelfBuffInput({ c2: false, coh: true }),
            customPanel: { ...zhaoCustomBase, hp: hpVal },
        }, { round: false })
        approx(custom.inCombat.panel.dmgBonus, expectedDmg, `Zhao self cohesion on custom panel HP ${hpVal}`)
    }
}

// 11. Custom panel, whitebox, scalar, fixed-set dense (where supported), exhaustive & Worker parity for shared mechanisms.
{
    const astraCustomInput = {
        ...astraSelfInput({ c2: true, core: true, aria: true, specialLevel: 14, coverage: 0.75 }),
        customPanel: {
            ...customPanelValuesFromOutOfCombatPanel(calculateInCombatPanel(catalog, astraSelfInput()).outOfCombat.panel),
            atk: 3100,
        },
        combatBuffs: { ...astraSelfInput({ c2: true, core: true, aria: true, specialLevel: 14, coverage: 0.75 }).combatBuffs },
    }
    const customCalc = createCustomPanelCalculator(catalog, astraCustomInput)
    const customFull = customCalc.calculate({ round: false })
    approx(customCalc.baseOutOfCombat.panel.atk, 3100, "custom panel out-of-combat ATK used")
    approx(customFull.inCombat.panel.atk - 3100, Math.min(3100 * 0.54, 1600) * 0.75, "Astra C2 shared formula on custom panel clamps to cap then applies core coverage once")
    approx(customCalc.scoreWithDelta(null).finalDamage, customFull.damage.totalFinalDamage, "custom panel compiled scalar parity")
    approx(customCalc.scoreWithDelta(null, { useCompiledDamage: false }).finalDamage, customFull.damage.totalFinalDamage, "custom panel legacy scalar parity")
    approx(calculateCustomPanelInCombat(catalog, astraCustomInput, { round: false }).damage.totalFinalDamage, customFull.damage.totalFinalDamage, "calculateCustomPanelInCombat parity")
}

function assertFullParity(calcCatalog, payload, { expectDense, label }) {
    const usedDiscs = payload.driveDiscs ?? discs
    const fullPayload = { ...payload, driveDiscs: usedDiscs }
    const totals = new Map()
    const dSetCounts = new Map()
    for (const disc of usedDiscs) {
        if (disc?.mainStat?.stat) totals.set(disc.mainStat.stat, (totals.get(disc.mainStat.stat) ?? 0) + Number(disc.mainStat.value ?? 0))
        for (const sub of disc?.subStats ?? []) totals.set(sub.stat, (totals.get(sub.stat) ?? 0) + Number(sub.value ?? 0))
        if (disc?.setId) dSetCounts.set(disc.setId, (dSetCounts.get(disc.setId) ?? 0) + 1)
    }
    const dSetIds = [...dSetCounts.keys()]
    const dSetIndexById = new Map(dSetIds.map((id, index) => [id, index]))
    const dStatIds = [...totals.keys()]
    const dValues = dStatIds.map(id => totals.get(id))
    const dSetCountValues = dSetIds.map(id => dSetCounts.get(id))

    const truth = calculateInCombatPanel(calcCatalog, fullPayload).damage.totalFinalDamage
    const white = calculateInCombatPanel(calcCatalog, { ...fullPayload, includeWhiteBox: true }).damage.totalFinalDamage
    approx(white, truth, `${label} whiteBox`)
    const prepared = createInCombatPanelCalculator(calcCatalog, fullPayload)
    approx(prepared.calculate(usedDiscs).damage.totalFinalDamage, truth, `${label} prepared.calculate`)
    approx(prepared.scoreOnlyFromSummaryLegacy(totals, dSetCounts).finalDamage, truth, `${label} scoreOnlyFromSummaryLegacy`)
    approx(prepared.scoreOnlyFromSummary(totals, dSetCounts).finalDamage, truth, `${label} scoreOnlyFromSummary compiled`)
    approx(prepared.scoreFromSummary(totals, dSetCounts).finalDamage, truth, `${label} scoreFromSummary`)
    approx(prepared.scoreOnlyFromIndexedSummary(dValues, dStatIds, dSetCountValues, dSetIds, dSetIndexById).finalDamage, truth, `${label} indexed`)

    const denseTarget = prepared.compileDensePanelScoreTarget({ statIds: dStatIds, setIds: dSetIds, setIndexById: dSetIndexById })
    if (expectDense) {
        assert.ok(denseTarget, `${label} dense target available`)
        approx(denseTarget.scoreDense(Float64Array.from(dValues), Int16Array.from(dSetCountValues)).finalDamage, truth, `${label} dense scoreDense`)
        const fixed = denseTarget.compileForSetCounts(Int16Array.from(dSetCountValues))
        approx(fixed.scoreObjectiveScalar(Float64Array.from(dValues)).finalDamage, truth, `${label} fixed-set scoreObjectiveScalar`)
        approx(fixed.scoreCombinedScalar(Float64Array.from(dValues)).finalDamage, truth, `${label} fixed-set scoreCombinedScalar`)
    } else {
        assert.equal(denseTarget, null, `${label} dense safely returns null and falls back to compiled`)
    }
}

const astraUltEvent = {
    id: "astra_ult_shared_test",
    kind: "direct",
    count: 1,
    stunned: true,
    critMode: "expected",
    skillRef: { agentSkillId: "yaojiayin", categoryId: "chain", moveId: "ultimate_fantasy_sonata", rowId: "damage" },
}
const zhaoUltEvent = {
    id: "zhao_ult_shared_test",
    kind: "direct",
    count: 1,
    stunned: true,
    critMode: "expected",
    skillRef: { agentSkillId: "zhao", categoryId: "chain", moveId: "ultimate_bunny_combo", rowId: "damage" },
}
const astraSelfParityBase = astraSelfInput({ c2: true, aria: true, specialLevel: 14, coverage: 0.6 })
assertFullParity(catalog, {
    ...astraSelfParityBase,
    driveDiscs: discs,
    damage: { ...astraSelfParityBase.damage, events: [astraUltEvent] },
}, { expectDense: true, checkFixedScalar: true, label: "Astra self C2+Aria L14 coverage 0.6" })
const astraSelfWireBase = astraSelfInput({ c2: true, aria: true, specialLevel: 16, coverage: 0.5 })
assertFullParity(browserCatalog, {
    ...astraSelfWireBase,
    driveDiscs: discs,
    damage: { ...astraSelfWireBase.damage, events: [astraUltEvent] },
}, { expectDense: true, label: "wire-normalized Astra self C2 L16" })
assertFullParity(catalog, { ...zyAstraTeamInput({ sourceValue: 2800, coreCov: 0.75, yaoCinema: 5, aria: true, ariaDmgCov: 0.6, ariaCrCov: 0.8 }), driveDiscs: discs, damage: { ...zyAstraTeamInput().damage, events: [zyEvent] } }, { expectDense: true, label: "Astra teammate C5 core+C2+Aria" })
assertFullParity(browserCatalog, { ...zyAstraTeamInput({ sourceValue: 3100, coreCov: 0.5, yaoCinema: 3, aria: true }), driveDiscs: discs, damage: { ...zyAstraTeamInput().damage, events: [zyEvent] } }, { expectDense: true, label: "wire-normalized Astra teammate C3" })
assertFullParity(catalog, { ...zyZhaoTeamInput({ hp: 25000, cohCov: 0.7, c2Cov: 0.5 }), driveDiscs: discs, damage: { ...zyZhaoTeamInput().damage, events: [zyEvent] } }, { expectDense: true, label: "Zhao teammate linked cohesion + C2" })
assertFullParity(catalog, { ...zhaoSelfBuffInput({ c2: true, c2Cov: 0.5, coh: true }), driveDiscs: discs, damage: { ...zhaoSelfBuffInput().damage, events: [zhaoUltEvent] } }, { expectDense: true, checkFixedScalar: true, label: "Zhao self linked C2+cohesion" })

// Exhaustive Top 5 parity (sync, browser runtime, Node Worker) for Astra C2 and Zhao linked mechanisms.
async function assertExhaustiveShared(label, baseInput, { nodeWorker = false, topN = 5 } = {}) {
    const baseSettings = {
        algorithm: "exact-super-bound",
        enableUpperBoundPruning: true,
        fourPieceSetIds: ["zzz_wiki_1907"],
        twoPieceSetIds: ["yunkui_tales"],
        mainStatLimits: {
            4: ["hpPct", "atkPct", "critDmg"],
            5: ["hpPct", "etherDmg"],
            6: ["energyRegen", "hpPct"],
        },
        topN,
    }
    const input = { ...baseInput, wEngineModificationLevel: 1, settings: baseSettings }
    const oracle = []
    for (let mask = 0; mask < 64; mask += 1) {
        const chosen = Array.from({ length: 6 }, (_, slot) => pool[slot * 2 + ((mask >> slot) & 1)])
        oracle.push({
            ids: chosen.map(item => item.id),
            score: calculateInCombatPanel(catalog, { ...input, driveDiscs: chosen }).damage.totalFinalDamage,
        })
    }
    oracle.sort((a, b) => b.score - a.score || a.ids.join("|").localeCompare(b.ids.join("|")))
    const checkResult = (result, tag) => {
        assert.ok(result.results.length >= Math.min(topN, 10), `${tag} returns at least Top ${Math.min(topN, 10)}`)
        result.results.slice(0, Math.min(topN, 10)).forEach((entry, index) => {
            assert.deepEqual(Object.values(entry.driveDiscIdsBySlot), oracle[index].ids, `${tag} rank ${index + 1} ids`)
            approx(entry.score, oracle[index].score, `${tag} rank ${index + 1} score`)
        })
    }
    checkResult(optimizeDriveDiscs(catalog, smallStore, input), `${label} sync`)
    checkResult(await browserRuntime.optimizeDriveDiscsAsync(catalog, smallStore, input), `${label} browser runtime`)
    if (nodeWorker) {
        const workerResult = await optimizeDriveDiscsAsync(catalog, smallStore, {
            ...input,
            settings: { ...baseSettings, algorithm: "exact-super-bound-parallel", workerCount: 2 },
        })
        checkResult(workerResult, `${label} Node Worker`)
    }
}

await assertExhaustiveShared("Astra C2 optimizer", {
    ...astraSelfInput({ c2: true, aria: true, specialLevel: 14 }),
    combatBuffs: { ...astraSelfInput({ c2: true, aria: true }).combatBuffs, activeBuffIds: [ASTRA_CORE_SELF_ID, ASTRA_C2_SELF_ID, ASTRA_ARIA_SELF_ID, "driveDisc4pc:zzz_wiki_1907.team"] },
    damage: { ...astraSelfInput({ specialLevel: 14 }).damage, events: [astraUltEvent], skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 14, chain: 12 } },
}, { nodeWorker: true })

await assertExhaustiveShared("Zhao linked optimizer", {
    ...zhaoSelfBuffInput({ c2: true, c2Cov: 0.5, coh: true }),
    combatBuffs: { ...zhaoSelfBuffInput({ c2: true, c2Cov: 0.5, coh: true }).combatBuffs, activeBuffIds: [ZHAO_COH_SELF_ID, ZHAO_C2_SELF_ID, "driveDisc4pc:zzz_wiki_1907.team"] },
    damage: { ...zhaoSelfBuffInput().damage, events: [zhaoUltEvent] },
}, { nodeWorker: false })

// 12. PR #173 batch 4A: Lucy & Lucia Elowen shared mechanisms and followBuffCoverage state link.
const lucyRawAgent = agentsRaw.agents.find(agent => agent.id === "lucy")
const lucyGroupRaw = combatBuffsRaw.teammates.find(group => group.id === "lucy")
const luciaRawAgent = agentsRaw.agents.find(agent => agent.id === "lucia_elowen")
const luciaGroupRaw = combatBuffsRaw.teammates.find(group => group.id === "lucia_elowen")
const LUCY_CHEER_SELF = "agent:lucy.skill.cheer_on"
const LUCY_C4_SELF = "agent:lucy.cinema.4"
const LUCY_CHEER_TEAM = "lucy.ex_special_cheer_on"
const LUCY_C4_TEAM = "lucy.cinema_4.cheer_on_crit_dmg"
const LUCIA_DARK_SELF = "agent:lucia_elowen.skill.darkbreaker"
const LUCIA_DARK_TEAM = "lucia_elowen.ex_special_darkbreaker_sheer_force"

// Single source on disk, preserved IDs and cinema slot 4 (not 2).
assert.deepEqual(lucyRawAgent.combatBuffs.sharedMechanisms.map(item => item.id), ["cheer_on", "cheer_on_crit_dmg"])
assert.equal(lucyRawAgent.combatBuffs.cinemaBuffs.some(buff => buff.cinemaLevel === 2), false, "Lucy has no C2 buff (C4 critDmg belongs to cinema 4)")
const lucyCheerSelfRaw = lucyRawAgent.combatBuffs.skillBuffs.find(buff => buff.id === "cheer_on")
const lucyC4SelfRaw = lucyRawAgent.combatBuffs.cinemaBuffs.find(buff => buff.cinemaLevel === 4)
assert.deepEqual(lucyCheerSelfRaw.effects, [])
assert.deepEqual(lucyC4SelfRaw.effects, [])
assert.deepEqual(lucyCheerSelfRaw.effectIds, { cheer_on_atk: "lucy_self_cheer_on_atk" })
assert.deepEqual(lucyC4SelfRaw.effectIds, { cheer_on_crit_dmg_bonus: "lucy-c4-cheer-on-crit-dmg" })
for (const buffId of [LUCY_CHEER_TEAM, LUCY_C4_TEAM]) {
    const rawBuff = lucyGroupRaw.buffs.find(buff => buff.id === buffId)
    assert.deepEqual([rawBuff.effects, rawBuff.buffModifiers], [[], []])
    assert.deepEqual(rawBuff.mechanismRef.agentId, "lucy")
}
for (const buffId of [
    "lucia_elowen.core_dream_song",
    LUCIA_DARK_TEAM,
    "lucia_elowen.additional_long_night_crit_dmg",
    "lucia_elowen.cinema_1_dream_song_res_ignore",
]) {
    const rawBuff = luciaGroupRaw.buffs.find(buff => buff.id === buffId)
    assert.deepEqual([rawBuff.effects, rawBuff.buffModifiers], [[], []])
    assert.deepEqual(rawBuff.mechanismRef.agentId, "lucia_elowen")
}

// Expanded catalogs expose legacy effect IDs and auto-exclusion; raw projection is idempotent.
for (const [agentId, legacyEffectIds] of [
    ["lucy", ["lucy_self_cheer_on_atk", "lucy-c4-cheer-on-crit-dmg"]],
    ["lucia_elowen", ["lucia-core-ether-veil-hp-pct", "lucia-core-dream-song-dmg", "lucia-additional-long-night-crit-dmg", "lucia-skill-darkbreaker-sheer-force", "lucia-c1-dream-song-all-res-ignore"]],
]) {
    const rawAgent = agentsRaw.agents.find(agent => agent.id === agentId)
    const projectedOnce = projectAgentSelfMechanismBuffs(rawAgent)
    assert.deepEqual(projectAgentSelfMechanismBuffs(projectedOnce), projectedOnce, `${agentId} self projection idempotent`)
    const expandedIds = [
        projectedOnce.combatBuffs.corePassive,
        projectedOnce.combatBuffs.additionalAbility,
        ...(projectedOnce.combatBuffs.skillBuffs ?? []),
        ...(projectedOnce.combatBuffs.cinemaBuffs ?? []),
    ].filter(Boolean).flatMap(buff => (buff.effects ?? []).map(rule => rule.id))
    for (const id of legacyEffectIds) assert.ok(expandedIds.includes(id), `${agentId} expanded preserves legacy effect ID ${id}`)
    for (const buff of projectedOnce.combatBuffs.skillBuffs ?? []) {
        if (buff.mechanismRef) assert.ok(!buff.effects[0].requirement?.excludedAgentIds?.includes(agentId), "self rule is not excluded for owner")
    }
}
for (const group of [lucyGroupRaw, luciaGroupRaw]) {
    const projectedOnce = projectTeammateGroupMechanismBuffs(group, agentsRaw.agents)
    assert.deepEqual(projectTeammateGroupMechanismBuffs(projectedOnce, agentsRaw.agents), projectedOnce, `${group.id} team projection idempotent`)
    for (const buff of projectedOnce.buffs.filter(item => item.mechanismRef)) {
        for (const rule of buff.effects) assert.deepEqual(rule.requirement?.excludedAgentIds, [group.id], `${buff.id} auto-excludes owner`)
    }
}
assert.equal(catalog.combatBuffsMap.get(LUCY_CHEER_TEAM).effects[0].id, "lucy_ex_special_cheer_on_atk")
assert.equal(catalog.combatBuffsMap.get(LUCY_C4_TEAM).effects[0].id, "lucy_cinema_4_crit_dmg")
assert.equal(catalog.combatBuffsMap.get(LUCIA_DARK_TEAM).effects[0].id, "lucia_elowen_ex_special_sheer_force")
const lucyC4ProjectedSelf = catalog.agentsMap.get("lucy").combatBuffs.cinemaBuffs.find(buff => buff.cinemaLevel === 4)
assert.equal(lucyC4ProjectedSelf.effects[0].id, "lucy-c4-cheer-on-crit-dmg")
assert.equal(lucyC4ProjectedSelf.buffModifiers[0].operation, FOLLOW_BUFF_COVERAGE_OPERATION)
assert.deepEqual(lucyC4ProjectedSelf.buffModifiers[0].targetBuffIds, [LUCY_CHEER_SELF])

// Cleaner roundtrip and maintenance validation on raw & expanded shapes.
for (const rawAgent of [lucyRawAgent, luciaRawAgent]) {
    const cleaned = cleanMaintenanceItem("agents", structuredClone(rawAgent), {})
    assert.deepEqual(cleanMaintenanceItem("agents", cleaned, {}), cleaned, `${rawAgent.id} cleaner idempotent`)
    assert.deepEqual(cleaned.combatBuffs.sharedMechanisms, rawAgent.combatBuffs.sharedMechanisms, `${rawAgent.id} sharedMechanisms byte-shape roundtrip`)
    const stripDefaults = buff => { const { defaultChecked, ...rest } = buff; return rest }
    const rawLinkedSelf = [
        rawAgent.combatBuffs.corePassive,
        rawAgent.combatBuffs.additionalAbility,
        ...rawAgent.combatBuffs.skillBuffs,
        ...rawAgent.combatBuffs.cinemaBuffs,
    ].filter(buff => buff?.mechanismRef).map(stripDefaults)
    const cleanedLinkedSelf = [
        cleaned.combatBuffs.corePassive,
        cleaned.combatBuffs.additionalAbility,
        ...cleaned.combatBuffs.skillBuffs,
        ...cleaned.combatBuffs.cinemaBuffs,
    ].filter(buff => buff?.mechanismRef).map(stripDefaults)
    assert.deepEqual(cleanedLinkedSelf, rawLinkedSelf, `${rawAgent.id} linked self buffs roundtrip`)
    assert.deepEqual(validateMaintenanceItem("agents", cleaned, agentValidationContext), { ok: true, errors: [] })
}
for (const group of [lucyGroupRaw, luciaGroupRaw]) {
    for (const rawBuff of group.buffs) {
        const cleaned = cleanMaintenanceItem("combat-buffs", structuredClone(rawBuff), {})
        delete cleaned.sourceLabel
        assert.deepEqual(cleaned, rawBuff, `${rawBuff.id} cleaner roundtrip`)
        assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: group, buff: cleaned }, {
            ...teammateValidationContext, currentBuffId: rawBuff.id,
        }), { ok: true, errors: [] }, `${rawBuff.id} maintenance validation`)
    }
}

// followBuffCoverage maintenance negatives & reverse-reference issues.
{
    const draft = structuredClone(lucyRawAgent)
    draft.combatBuffs.sharedMechanisms[1].buffModifiers[0].factor = 1.5
    assert.equal(validateMaintenanceItem("agents", draft, agentValidationContext).ok, false, "followBuffCoverage template rejects factor")

    const badOpDraft = structuredClone(lucyRawAgent)
    badOpDraft.combatBuffs.sharedMechanisms[1].buffModifiers[0].operation = "unknownCoverageOp"
    assert.equal(validateMaintenanceItem("agents", badOpDraft, agentValidationContext).ok, false, "unknown modifier operation rejected")

    const missingTargetRule = structuredClone(lucyRawAgent)
    missingTargetRule.combatBuffs.sharedMechanisms[1].buffModifiers[0].targetEffectIds = ["nonexistent_rule"]
    assert.equal(validateMaintenanceItem("agents", missingTargetRule, agentValidationContext).ok, false, "followBuffCoverage unknown target rule rejected")

    const missingCoverage = structuredClone(lucyRawAgent)
    delete missingCoverage.combatBuffs.sharedMechanisms.find(item => item.id === "cheer_on").effects[0].coverage
    const validation = validateMaintenanceItem("agents", missingCoverage, agentValidationContext)
    assert.equal(validation.ok, false)
    assert.match(validation.errors.join("\n"), /targetEffectIds.*未配置覆盖率.*cheer_on_atk/)

    const noTargetGroup = { ...structuredClone(lucyGroupRaw), buffs: lucyGroupRaw.buffs.filter(buff => buff.id !== LUCY_CHEER_TEAM) }
    assert.ok(sharedMechanismCatalogReferenceIssues(agentsRaw.agents, [...combatBuffsRaw.teammates.filter(group => group.id !== "lucy"), noTargetGroup]).length > 0,
        "catalog reference check rejects removing cheer_on while C4 followBuffCoverage targets it")

    // Direct helper: followBuffCoverage strips modifier and never touches user runtime object; non-active target -> 0.
    const activeC4Only = applySharedMechanismFormulaModifiers({
        activeAgentBuffs: [{ id: LUCY_C4_SELF, buff: lucyC4ProjectedSelf }],
        activeCatalogBuffs: [],
        runtimeInputs: Object.freeze({}),
    })
    assert.equal(activeC4Only.runtimeInputs[LUCY_C4_SELF].effects["lucy-c4-cheer-on-crit-dmg"].coverage, 0)
    assert.deepEqual(activeC4Only.activeAgentBuffs[0].buff.buffModifiers, [])
}

// Editing a single shared template changes BOTH self and team projections (single source of truth).
{
    const editedLucy = structuredClone(lucyRawAgent)
    const cheerTemplate = editedLucy.combatBuffs.sharedMechanisms.find(item => item.id === "cheer_on")
    cheerTemplate.skillScaling.parameters.rate[11] = 30 // L12 rate 22.6 -> 30 for both sides after projection
    cheerTemplate.effects[0].formula.parameters.rate = 30
    editedLucy.combatBuffs.sharedMechanisms[1].effects[0].value = 12 // C4 critDmg 10 -> 12 on both sides
    const editedGroup = structuredClone(lucyGroupRaw)
    const selfProj = projectAgentSelfMechanismBuffs(editedLucy)
    const teamProj = projectTeammateGroupMechanismBuffs(editedGroup, [editedLucy])
    const selfL12 = selfProj.combatBuffs.skillBuffs.find(buff => buff.id === "cheer_on")
    assert.equal(selfL12.effects[0].formula.parameters.rate, 30, "template edit flows into self projected L12 parameter")
    const matSelf = materializeSelfMechanismSkillBuff(selfL12, { special: 12 })
    assert.equal(matSelf.effects[0].formula.parameters.rate, 30)
    assert.equal(matSelf.effects[0].formula.parameters.bonus, 88)
    const teamCheer = teamProj.buffs.find(buff => buff.id === LUCY_CHEER_TEAM)
    const teamC4 = teamProj.buffs.find(buff => buff.id === LUCY_C4_TEAM)
    assert.equal(teamCheer.effects[0].formula.parameters.rate, 30)
    assert.equal(teamC4.effects[0].value, 12)
    assert.equal(selfProj.combatBuffs.cinemaBuffs.find(buff => buff.cinemaLevel === 4).effects[0].value, 12)
}

// Lucy self 1..16, team 12/14/16 tiers, cap boundaries, coverage, preserved manual inputs and C4 link across beneficiaries.
{
    const baseLucy = calculateInCombatPanel(catalog, {
        agentId: "lucy", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: "zzz_wiki_486",
        combatBuffs: { activeBuffIds: [] },
        damage: { agentLevel: 60, skillLevelsByCategory: { special: 12 }, events: [] },
    }).outOfCombat.panel.atk
    assert.equal(baseLucy, 1282)
    for (const [level, expected] of [[12, 377.732], [14, Math.min(600, 1282 * 0.242 + 96)], [16, Math.min(600, 1282 * 0.258 + 104)]]) {
        const res = calculateInCombatPanel(catalog, {
            agentId: "lucy", coreSkillLevel: "F", cinemaLevel: level === 16 ? 5 : 0, wEngineId: "zzz_wiki_486",
            combatBuffs: { activeBuffIds: [LUCY_CHEER_SELF] },
            damage: { agentLevel: 60, skillLevelsByCategory: { special: level }, events: [] },
        })
        approx(res.inCombat.panel.atk - res.outOfCombat.panel.atk, expected, `Lucy self L${level} 1282 atk -> ${expected}`)
    }

    // Lucy main with own C4 + own cheer_on + all Lucy team buffs: no double dip on ATK or critDmg; team C4 excluded for owner.
    const lucySelfAll = calculateInCombatPanel(catalog, {
        agentId: "lucy", coreSkillLevel: "F", cinemaLevel: 4, wEngineId: "zzz_wiki_486",
        combatBuffs: { activeBuffIds: [LUCY_CHEER_SELF, LUCY_C4_SELF] },
        damage: { agentLevel: 60, skillLevelsByCategory: { special: 12 }, events: [] },
    })
    const lucySelfPlusTeam = calculateInCombatPanel(catalog, {
        agentId: "lucy", coreSkillLevel: "F", cinemaLevel: 4, wEngineId: "zzz_wiki_486",
        combatBuffs: { activeBuffIds: [LUCY_CHEER_SELF, LUCY_C4_SELF, LUCY_CHEER_TEAM, LUCY_C4_TEAM] },
        damage: { agentLevel: 60, skillLevelsByCategory: { special: 12 }, events: [] },
    })
    approx(lucySelfPlusTeam.inCombat.panel.atk, lucySelfAll.inCombat.panel.atk, "Lucy main does not double-dip ATK from own teammate cheer_on")
    approx(lucySelfPlusTeam.inCombat.panel.critDmg, lucySelfAll.inCombat.panel.critDmg, "Lucy main does not double-dip critDmg from own teammate C4")

    // Different beneficiaries of linked C4 + cheer_on: burnice_white and zhu_yuan get identical rates but own out-of-combat sources.
    for (const beneficiary of ["burnice_white", "zhu_yuan"]) {
        const runBen = (activeBuffIds, rt = {}, cin = 0) => calculateInCombatPanel(catalog, {
            agentId: beneficiary, coreSkillLevel: "F", cinemaLevel: 0, wEngineId: catalog.wEngines.find(item => item.relatedAgentId === beneficiary)?.id,
            combatBuffs: { activeBuffIds, runtimeInputs: rt, teammateCinemaLevels: { lucy: cin } },
            damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: [] },
        })
        const base = runBen([])
        for (const [cin, cov, expectedAtkFactor] of [[0, 1, 1], [0, 0.5, 0.5], [0, 0, 0], [3, 1, 1], [5, 1, 1]]) {
            const res = runBen([LUCY_CHEER_TEAM, LUCY_C4_TEAM], {
                [LUCY_CHEER_TEAM]: { effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 1923, coverage: cov } } },
            }, cin)
            const lvRate = cin >= 5 ? 0.258 : cin >= 3 ? 0.242 : 0.226
            const lvFlat = cin >= 5 ? 104 : cin >= 3 ? 96 : 88
            approx(res.inCombat.panel.atk - base.outOfCombat.panel.atk, Math.min(600, 1923 * lvRate + lvFlat) * expectedAtkFactor, `${beneficiary} team cheer C${cin} cov=${cov} with manual 1923`)
            approx(res.inCombat.panel.critDmg - base.outOfCombat.panel.critDmg, 0.1 * cov, `${beneficiary} team C4 follows cheer coverage ${cov} once`)
        }
    }
}

// Full scoring parity & custom panel for 4A linked buffs (including followBuffCoverage active states).
{
    const yixEvent = {
        id: "yixuan_4a_sheer",
        kind: "sheer",
        count: 1,
        stunned: true,
        critMode: "expected",
        skillRef: { agentSkillId: "yixuan", categoryId: "chain", moveId: "chain_xuanmo_swift_strike", rowId: "damage" },
    }
    const lucyTeamParity = {
        agentId: "yixuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_1342",
        wEngineModificationLevel: 1,
        driveDiscs: discs,
        combatBuffs: {
            activeBuffIds: [LUCY_CHEER_TEAM, LUCY_C4_TEAM, LUCIA_DARK_TEAM, "lucia_elowen.core_dream_song", "lucia_elowen.additional_long_night_crit_dmg"],
            teammateCinemaLevels: { lucy: 3, lucia_elowen: 5 },
            runtimeInputs: {
                [LUCY_CHEER_TEAM]: { effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 2083, coverage: 0.5 } } },
                [LUCIA_DARK_TEAM]: { effects: { lucia_elowen_ex_special_sheer_force: { sourceValue: 23999, coverage: 0.5 } } },
            },
        },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: [yixEvent] },
    }
    const truthLinked = calculateInCombatPanel(catalog, lucyTeamParity).damage.totalFinalDamage
    const truthNoC4 = calculateInCombatPanel(catalog, { ...lucyTeamParity, combatBuffs: { ...lucyTeamParity.combatBuffs, activeBuffIds: lucyTeamParity.combatBuffs.activeBuffIds.filter(id => id !== LUCY_C4_TEAM) } }).damage.totalFinalDamage
    assert.ok(Math.abs(truthLinked - truthNoC4) > 1, "C4 linked coverage non-vacuously changes scored damage")
    assertFullParity(catalog, lucyTeamParity, { expectDense: true, label: "4A Lucy+Lia team linked L14/L16 half coverage" })
    assertFullParity(browserCatalog, lucyTeamParity, { expectDense: true, label: "4A wire-normalized team linked parity" })

    const lucySelfParity = {
        agentId: "lucy",
        coreSkillLevel: "F",
        cinemaLevel: 4,
        wEngineId: "zzz_wiki_486",
        wEngineModificationLevel: 1,
        driveDiscs: discs,
        combatBuffs: {
            activeBuffIds: [LUCY_CHEER_SELF, LUCY_C4_SELF],
            runtimeInputs: { [LUCY_CHEER_SELF]: { effects: { lucy_self_cheer_on_atk: { coverage: 0.5 } } } },
        },
        damage: {
            agentLevel: 60,
            skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
            events: [{
                id: "lucy_ult_4a", kind: "direct", count: 1, stunned: true, critMode: "expected",
                skillRef: { agentSkillId: "lucy", categoryId: "chain", moveId: "ultimate_walk_off_home_run", rowId: "damage" },
            }],
        },
    }
    assertFullParity(catalog, lucySelfParity, { expectDense: true, label: "4A Lucy self linked L12 half cheer + C4" })

    // Custom panel uses same shared mechanism materialization and coverage link.
    const customInput = {
        ...lucySelfParity,
        customPanel: { ...customPanelValuesFromOutOfCombatPanel(calculateInCombatPanel(catalog, { ...lucySelfParity, combatBuffs: { activeBuffIds: [] } }).outOfCombat.panel), atk: 2083 },
    }
    const customCalc = createCustomPanelCalculator(catalog, customInput)
    const customFull = customCalc.calculate({ round: false })
    approx(customFull.inCombat.panel.atk - 2083, Math.min(600, 2083 * 0.226 + 88) * 0.5, "custom panel Lucy L12 cheer at 50% coverage")
    approx(customCalc.scoreWithDelta(null).finalDamage, customFull.damage.totalFinalDamage, "custom panel compiled scoreWithDelta parity")
    approx(customCalc.scoreWithDelta(null, { useCompiledDamage: false }).finalDamage, customFull.damage.totalFinalDamage, "custom panel legacy scoreWithDelta parity")
    approx(calculateCustomPanelInCombat(catalog, customInput, { round: false }).damage.totalFinalDamage, customFull.damage.totalFinalDamage, "calculateCustomPanelInCombat parity")

    // Exhaustive Top 10 + browser runtime + Node Worker for linked followBuffCoverage & team formulas in optimizer.
    await assertExhaustiveShared("4A Lucy team cheer+C4 half coverage Top10", {
        agentId: "yixuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_1342",
        combatBuffs: {
            activeBuffIds: [LUCY_CHEER_TEAM, LUCY_C4_TEAM, "driveDisc4pc:zzz_wiki_1907.team"],
            teammateCinemaLevels: { lucy: 3 },
            runtimeInputs: { [LUCY_CHEER_TEAM]: { effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 2083, coverage: 0.5 } } } },
        },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: [yixEvent] },
    }, { nodeWorker: true, topN: 10 })

    await assertExhaustiveShared("4A Lucia linked team buffs Top10", {
        agentId: "yixuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: "zzz_wiki_1342",
        combatBuffs: {
            activeBuffIds: [LUCIA_DARK_TEAM, "lucia_elowen.core_dream_song", "lucia_elowen.cinema_1_dream_song_res_ignore", "driveDisc4pc:zzz_wiki_1907.team"],
            teammateCinemaLevels: { lucia_elowen: 5 },
            runtimeInputs: { [LUCIA_DARK_TEAM]: { effects: { lucia_elowen_ex_special_sheer_force: { sourceValue: 23999, coverage: 0.5 } } } },
        },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: [yixEvent] },
    }, { nodeWorker: true, topN: 10 })
}

// 13. PR #173 batch 4B: Soukaku, Pan Yinhu, Caesar King shared mechanisms & C1 [气绝] linkage.
{
    const sids = ["soukaku", "pan_yinhu", "caesar_king"]
    const sAgentsRaw = sids.map(id => agentsRaw.agents.find(agent => agent.id === id))
    const sGroupsRaw = sids.map(id => combatBuffsRaw.teammates.find(group => group.id === id))
    const panRaw = sAgentsRaw[1]
    const panGroupRaw = sGroupsRaw[1]

    assert.deepEqual(sAgentsRaw[0].combatBuffs.sharedMechanisms.map(item => item.id), ["fly_the_flag_atk", "fly_the_flag_ice_dmg", "fly_the_flag_c4_ice_res"])
    assert.deepEqual(panRaw.combatBuffs.sharedMechanisms.map(item => item.id), ["open_meridians_sheer_force", "open_meridians_c6_amplify", "stupefaction_dmg", "stupefaction_c1_dmg"])
    assert.deepEqual(sAgentsRaw[2].combatBuffs.sharedMechanisms.map(item => item.id), ["radiant_aegis_atk", "radiant_aegis_c2_amplify", "aegis_c1_res_reduction", "battle_spirit_dmg"])

    // Pan Yinhu himself never receives [通窍] sheer force; self corePassive stays inline empty and unlinked.
    assert.equal(usesSharedMechanism(panRaw.combatBuffs.corePassive), false)
    assert.deepEqual(panRaw.combatBuffs.corePassive.effects, [])
    assert.equal(panRaw.combatBuffs.cinemaBuffs.some(buff => buff.cinemaLevel === 6), false, "Pan C6 has no self cinemaBuff entry")

    // Single-source on disk for linked rules; Buff/effect/modifier IDs and switch IDs preserved after projection.
    const soukakuText = JSON.stringify(sAgentsRaw[0].combatBuffs.sharedMechanisms)
    assert.equal(soukakuText.split("clamp(max(x - threshold, 0) * rate, 0, cap)").length - 1, 1, "Soukaku fly-the-flag expression stored once")

    const expectedSelfEffectIds = {
        soukaku: ["soukaku-core-fly-the-flag-atk", "soukaku-additional-ice-dmg", "soukaku-c4-enemy-ice-res-reduction"],
        pan_yinhu: ["pan-yinhu-additional-stupefaction-dmg", "pan-yinhu-c1-stupefaction-dmg"],
        caesar_king: ["caesar-core-radiant-aegis-atk", "caesar-additional-battle-spirit-dmg", "caesar-c1-enemy-res-reduction"],
    }
    const expectedTeamEffectIds = {
        "soukaku.core_fly_the_flag_atk": "soukaku_core_fly_the_flag_atk",
        "soukaku.additional_ice_damage": "soukaku_additional_ice_damage",
        "soukaku.cinema_4.fly_the_flag_ice_res_reduction": "soukaku_cinema_4_enemy_ice_res_reduction",
        "pan_yinhu.core_open_meridians_sheer_force": "pan_yinhu_core_sheer_force",
        "pan_yinhu.additional_stupefaction_dmg": "pan_yinhu_additional_stupefaction_dmg",
        "pan_yinhu.cinema_1_stupefaction_dmg": "pan_yinhu_cinema_1_stupefaction_dmg",
        "caesar.core_radiant_aegis_atk": "caesar_core_radiant_aegis_atk",
        "caesar.additional_battle_spirit_dmg": "caesar_additional_battle_spirit_dmg",
        "caesar.cinema_1_aegis_res_reduction": "caesar_cinema_1_enemy_res_reduction",
    }
    assert.deepEqual(sharedMechanismCatalogReferenceIssues(agentsRaw.agents, combatBuffsRaw.teammates), [])
    assert.equal(sGroupsRaw.reduce((sum, group) => sum + group.buffs.length, 0), 11)

    for (const [index, rawAgent] of sAgentsRaw.entries()) {
        const ownerId = sids[index]
        const projectedOnce = projectAgentSelfMechanismBuffs(rawAgent)
        assert.deepEqual(projectAgentSelfMechanismBuffs(projectedOnce), projectedOnce, `${ownerId} self projection idempotent`)
        const expandedSelfIds = [
            projectedOnce.combatBuffs.corePassive,
            projectedOnce.combatBuffs.additionalAbility,
            ...projectedOnce.combatBuffs.cinemaBuffs,
        ].filter(Boolean).flatMap(buff => buff.effects.map(rule => rule.id))
        for (const effectId of expectedSelfEffectIds[ownerId]) assert.ok(expandedSelfIds.includes(effectId), `${ownerId} self keeps ${effectId}`)
        for (const buff of projectedOnce.combatBuffs.cinemaBuffs) assert.notEqual(buff.defaultChecked, true, `${ownerId} cinema defaultChecked not true`)

        const cleaned = cleanMaintenanceItem("agents", structuredClone(rawAgent), {})
        assert.deepEqual(cleanMaintenanceItem("agents", cleaned, {}), cleaned, `${ownerId} cleaner idempotent`)
        assert.deepEqual(cleaned.combatBuffs.sharedMechanisms, rawAgent.combatBuffs.sharedMechanisms, `${ownerId} sharedMechanisms roundtrip`)
        const stripDefaults = buff => { const { defaultChecked, ...rest } = buff; return rest }
        const linkedRaw = [rawAgent.combatBuffs.corePassive, rawAgent.combatBuffs.additionalAbility, ...rawAgent.combatBuffs.cinemaBuffs].filter(buff => buff?.mechanismRef)
        const linkedClean = [cleaned.combatBuffs.corePassive, cleaned.combatBuffs.additionalAbility, ...cleaned.combatBuffs.cinemaBuffs].filter(buff => buff?.mechanismRef)
        assert.deepEqual(linkedClean.map(stripDefaults), linkedRaw.map(stripDefaults), `${ownerId} linked self buffs cleaner roundtrip`)
        assert.deepEqual(validateMaintenanceItem("agents", cleaned, agentValidationContext), { ok: true, errors: [] }, `${ownerId} maintenance validation`)
    }

    const preservedModifiers = {
        "pan_yinhu.cinema_6_open_meridians_amplify": "pan_yinhu_cinema_6_amplify_core_sheer_force",
        "caesar.cinema_2_core_atk_amplify": "caesar_cinema_2_amplify_core_atk",
    }
    for (const group of sGroupsRaw) {
        const projectedOnce = projectTeammateGroupMechanismBuffs(group, agentsRaw.agents)
        assert.deepEqual(projectTeammateGroupMechanismBuffs(projectedOnce, agentsRaw.agents), projectedOnce, `${group.id} team projection idempotent`)
        for (const rawBuff of group.buffs) {
            assert.ok(usesSharedMechanism(rawBuff), `${rawBuff.id} linked`)
            assert.deepEqual([rawBuff.effects, rawBuff.buffModifiers], [[], []], `${rawBuff.id} raw linked arrays empty`)
            assert.equal(rawBuff.mechanismRef.agentId, group.id)
            const projectedBuff = catalog.combatBuffsMap.get(rawBuff.id)
            assert.ok(projectedBuff.effects.length > 0 || projectedBuff.buffModifiers.length > 0, `${rawBuff.id} projected non-empty`)
            for (const rule of projectedBuff.effects) assert.deepEqual(rule.requirement?.excludedAgentIds, [group.id], `${rawBuff.id} excludes owner`)
            if (expectedTeamEffectIds[rawBuff.id]) {
                assert.deepEqual(projectedBuff.effects.map(rule => rule.id), [expectedTeamEffectIds[rawBuff.id]], `${rawBuff.id} preserves legacy effect ID`)
            }
            if (preservedModifiers[rawBuff.id]) {
                assert.equal(projectedBuff.buffModifiers[0].id, preservedModifiers[rawBuff.id], `${rawBuff.id} preserves legacy modifier ID`)
            }

            const cleaned = cleanMaintenanceItem("combat-buffs", structuredClone(rawBuff), {})
            delete cleaned.sourceLabel
            assert.deepEqual(cleaned, rawBuff, `${rawBuff.id} cleaner roundtrip`)
            assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: group, buff: cleaned }, {
                ...teammateValidationContext, currentBuffId: rawBuff.id,
            }), { ok: true, errors: [] }, `${rawBuff.id} maintenance validation`)
        }
    }
    assert.equal(catalog.agentsMap.get("caesar_king").combatBuffs.cinemaBuffs.find(buff => buff.cinemaLevel === 2).buffModifiers[0].id, "caesar-c2-amplify-core-atk")

    // Maintenance / cross-catalog negative cases.
    {
        const badPan = structuredClone(panRaw)
        badPan.combatBuffs.sharedMechanisms.find(item => item.id === "stupefaction_c1_dmg").buffModifiers[0].factor = 0.5
        assert.equal(validateMaintenanceItem("agents", badPan, agentValidationContext).ok, false, "Pan C1 followBuffCoverage template rejects factor")

        const missingStupTeam = { ...structuredClone(panGroupRaw), buffs: panGroupRaw.buffs.filter(buff => buff.id !== "pan_yinhu.additional_stupefaction_dmg") }
        assert.ok(sharedMechanismCatalogReferenceIssues(agentsRaw.agents, [...combatBuffsRaw.teammates.filter(group => group.id !== "pan_yinhu"), missingStupTeam]).length > 0,
            "removing team 气绝 while team C1 links it is rejected")
        const missingCoreTeam = { ...structuredClone(panGroupRaw), buffs: panGroupRaw.buffs.filter(buff => buff.id !== "pan_yinhu.core_open_meridians_sheer_force") }
        assert.ok(sharedMechanismCatalogReferenceIssues(agentsRaw.agents, [...combatBuffsRaw.teammates.filter(group => group.id !== "pan_yinhu"), missingCoreTeam]).length > 0,
            "removing team open-meridians while team C6 modifies it is rejected")

        // Single-source template edit flows to self & team projections together.
        const editedPan = structuredClone(panRaw)
        editedPan.combatBuffs.sharedMechanisms.find(item => item.id === "stupefaction_c1_dmg").effects[0].value = 16
        const editedPanGroup = structuredClone(panGroupRaw)
        assert.equal(projectAgentSelfMechanismBuffs(editedPan).combatBuffs.cinemaBuffs.find(buff => buff.cinemaLevel === 1).effects[0].value, 16)
        assert.equal(projectTeammateGroupMechanismBuffs(editedPanGroup, [editedPan]).buffs.find(buff => buff.id === "pan_yinhu.cinema_1_stupefaction_dmg").effects[0].value, 16)
        const editedCaesar = structuredClone(sAgentsRaw[2])
        editedCaesar.combatBuffs.sharedMechanisms.find(item => item.id === "radiant_aegis_c2_amplify").buffModifiers[0].factor = 1.25
        assert.equal(projectAgentSelfMechanismBuffs(editedCaesar).combatBuffs.cinemaBuffs.find(buff => buff.cinemaLevel === 2).buffModifiers[0].factor, 1.25)
        assert.equal(projectTeammateGroupMechanismBuffs(structuredClone(sGroupsRaw[2]), [editedCaesar]).buffs.find(buff => buff.id === "caesar.cinema_2_core_atk_amplify").buffModifiers[0].factor, 1.25)
    }

    const SK_CORE = "agent:soukaku.corePassive", SK_ICE = "agent:soukaku.additionalAbility", SK_C4 = "agent:soukaku.cinema.4"
    const SK_T_CORE = "soukaku.core_fly_the_flag_atk", SK_T_ICE = "soukaku.additional_ice_damage", SK_T_C4 = "soukaku.cinema_4.fly_the_flag_ice_res_reduction"
    const PAN_ADD = "agent:pan_yinhu.additionalAbility", PAN_C1 = "agent:pan_yinhu.cinema.1"
    const PAN_T_CORE = "pan_yinhu.core_open_meridians_sheer_force", PAN_T_ADD = "pan_yinhu.additional_stupefaction_dmg"
    const PAN_T_C1 = "pan_yinhu.cinema_1_stupefaction_dmg", PAN_T_C6 = "pan_yinhu.cinema_6_open_meridians_amplify"
    const CS_CORE = "agent:caesar_king.corePassive", CS_ADD = "agent:caesar_king.additionalAbility"
    const CS_C1 = "agent:caesar_king.cinema.1", CS_C2 = "agent:caesar_king.cinema.2"
    const CS_T_CORE = "caesar.core_radiant_aegis_atk", CS_T_ADD = "caesar.additional_battle_spirit_dmg"
    const CS_T_C1 = "caesar.cinema_1_aegis_res_reduction", CS_T_C2 = "caesar.cinema_2_core_atk_amplify"

    const panelRun = (agentId, activeBuffIds, { rt = {}, core = "F", cin = 0, discs: useDiscs = [], targetOutAtk, ev, tl = {}, noW = false } = {}) => {
        const wEngineId = catalog.wEngines.find(w => w.relatedAgentId === agentId)?.id
        const damage = { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: ev ? [ev] : [] }
        let driveDiscs = [...useDiscs]
        const wField = noW ? { wEngineId: "zzz_wiki_216" } : { wEngineId }
        if (targetOutAtk !== undefined) {
            const probe = calculateInCombatPanel(catalog, { agentId, coreSkillLevel: core, cinemaLevel: cin, ...wField, combatBuffs: { activeBuffIds: [] }, damage })
            const need = targetOutAtk - probe.outOfCombat.panel.atk
            if (need > 0) driveDiscs.push({ setId: "none", partition: 2, mainStat: { stat: "atkFlat", value: need }, subStats: [] })
        }
        return calculateInCombatPanel(catalog, { agentId, coreSkillLevel: core, cinemaLevel: cin, ...wField, driveDiscs, combatBuffs: { activeBuffIds, runtimeInputs: rt, teammateCinemaLevels: tl }, damage })
    }

    // Soukaku self core A/C/F ratios (corePassiveScaling rows: none=0.2, A=0.25, C=0.34, F=0.4) and 2499/2500/2501 boundaries.
    for (const [core, ratio] of [["A", 0.25], ["C", 0.34], ["F", 0.4]]) {
        for (const [atk, expected] of [[2499, Math.min(1000, 2499 * ratio)], [2500, Math.min(1000, 2500 * ratio)], [2501, Math.min(1000, 2501 * ratio)]]) {
            const res = panelRun("soukaku", [SK_CORE], { core, targetOutAtk: atk })
            assert.equal(res.outOfCombat.panel.atk, atk)
            approx(res.inCombat.panel.atk - res.outOfCombat.panel.atk, expected, `Soukaku self core ${core} atk=${atk}`)
        }
    }
    for (const [cov, expected] of [[0, 0], [0.5, 500], [1, 1000]]) {
        const rt = { [SK_CORE]: { effects: { "soukaku-core-fly-the-flag-atk": { coverage: cov } } } }
        approx(panelRun("soukaku", [SK_CORE], { rt, targetOutAtk: 2500 }).inCombat.panel.atk - panelRun("soukaku", [], { targetOutAtk: 2500 }).inCombat.panel.atk, expected, `Soukaku self coverage ${cov}`)
    }
    {
        const baseIce = panelRun("soukaku", [SK_ICE], { targetOutAtk: 2500 })
        const baseIceNoCore = panelRun("soukaku", [SK_ICE], { targetOutAtk: 2500, rt: { [SK_CORE]: { effects: { "soukaku-core-fly-the-flag-atk": { coverage: 0 } } } } })
        approx(baseIce.inCombat.panel.iceDmg - panelRun("soukaku", [], {}).outOfCombat.panel.iceDmg, 0.2, "Soukaku ice dmg +20% active")
        assert.equal(baseIceNoCore.inCombat.panel.iceDmg, baseIce.inCombat.panel.iceDmg, "Ice dmg switch independent of core atk coverage")
    }

    // Soukaku team core manual source preserved, team exclusions & independent buffs.
    {
        const base = panelRun("zhu_yuan", [])
        for (const [sourceValue, cov, expected] of [[2499, 1, 999.6], [2500, 1, 1000], [2501, 1, 1000], [2500, 0.5, 500], [2500, 0, 0], [0, 1, 0]]) {
            const rt = { [SK_T_CORE]: { effects: { soukaku_core_fly_the_flag_atk: { sourceValue, coverage: cov } } } }
            const snapshot = JSON.stringify(rt)
            const res = panelRun("zhu_yuan", [SK_T_CORE], { rt })
            approx(res.inCombat.panel.atk - base.outOfCombat.panel.atk, expected, `Soukaku team core x=${sourceValue} cov=${cov}`)
            assert.equal(JSON.stringify(rt), snapshot, "Soukaku team runtimeInputs not mutated")
        }
        const skSelfOnly = panelRun("soukaku", [SK_CORE, SK_ICE, SK_C4], { cin: 4 })
        const skPlusTeam = panelRun("soukaku", [SK_CORE, SK_ICE, SK_C4, SK_T_CORE, SK_T_ICE, SK_T_C4], { cin: 4 })
        approx(skPlusTeam.inCombat.panel.atk, skSelfOnly.inCombat.panel.atk, "Soukaku owner not double-dipping team core ATK")
        approx(skPlusTeam.damage.events[0]?.finalDamage ?? 0, skSelfOnly.damage.events[0]?.finalDamage ?? 0, "Soukaku owner damage unchanged with team buffs")
    }

    // Pan Yinhu team open-meridians + C6 amplify (540/720) and C6 zero when base off/0/explicit source 0.
    {
        const yxBase = panelRun("yixuan", [])
        for (const [sourceValue, cov, c6On, expected] of [
            [2999, 1, false, 539.82], [2999, 1, true, 2999 * 0.24], [3000, 1, false, 540], [3000, 1, true, 720],
            [3001, 1, false, 540], [3001, 1, true, 720], [3000, 0.5, false, 270], [3000, 0.5, true, 360],
            [3000, 0, true, 0], [0, 1, true, 0],
        ]) {
            const rt = { [PAN_T_CORE]: { effects: { pan_yinhu_core_sheer_force: { sourceValue, coverage: cov } } } }
            const active = c6On ? [PAN_T_CORE, PAN_T_C6] : [PAN_T_CORE]
            const res = panelRun("yixuan", active, { rt })
            approx(res.inCombat.panel.sheerForceFlat - yxBase.outOfCombat.panel.sheerForceFlat, expected, `Pan team sheer x=${sourceValue} cov=${cov} c6=${c6On}`)
        }
        approx(panelRun("yixuan", [PAN_T_C6]).inCombat.panel.sheerForceFlat - yxBase.outOfCombat.panel.sheerForceFlat, 0, "Pan C6 alone gives 0 sheer")

        // Pan Yinhu main never gets sheer force even with core+C6 self/team combinations.
        const panSelf = panelRun("pan_yinhu", [PAN_ADD, PAN_C1], { cin: 6 })
        const panWithAll = panelRun("pan_yinhu", [PAN_ADD, PAN_C1, PAN_T_CORE, PAN_T_ADD, PAN_T_C1, PAN_T_C6], { cin: 6 })
        approx(panSelf.inCombat.panel.sheerForceFlat ?? 0, 0)
        approx(panWithAll.inCombat.panel.sheerForceFlat ?? 0, 0, "Pan main still has 0 sheerForceFlat with all team buffs")
        assert.equal(panWithAll.inCombat.panel.sheerForce, panSelf.inCombat.panel.sheerForce, "Pan main sheerForce unchanged")
    }

    // Pan Yinhu C1 [气绝] followBuffCoverage on both self & team: off / 0 / 0.5 / 1, explicit 0, non-persistence of derived 0.
    for (const side of ["self", "team"]) {
        const agentId = side === "self" ? "pan_yinhu" : "zhu_yuan"
        const addId = side === "self" ? PAN_ADD : PAN_T_ADD
        const c1Id = side === "self" ? PAN_C1 : PAN_T_C1
        const addEff = side === "self" ? "pan-yinhu-additional-stupefaction-dmg" : "pan_yinhu_additional_stupefaction_dmg"
        const c1Eff = side === "self" ? "pan-yinhu-c1-stupefaction-dmg" : "pan_yinhu_cinema_1_stupefaction_dmg"
        const ev = agentId === "pan_yinhu"
            ? { id: "pan_u", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "pan_yinhu", categoryId: "chain", moveId: "ultimate_feast_fit_for_an_emperor", rowId: "damage" } }
            : { id: "zy_u", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }
        const baseDmg = panelRun(agentId, [], { cin: 1, ev }).damage.events[0].multipliers.dmg
        const dmgDelta = (active, rt) => panelRun(agentId, active, { cin: 1, ev, rt }).damage.events[0].multipliers.dmg - baseDmg

        approx(dmgDelta([addId, c1Id], {}), 0.30, `${side} full 气绝 + C1`)
        approx(dmgDelta([addId, c1Id], { [addId]: { effects: { [addEff]: { coverage: 0.5 } } } }), 0.15, `${side} 50% 气绝 -> total 15%`)
        approx(dmgDelta([addId, c1Id], { [addId]: { effects: { [addEff]: { coverage: 0 } } } }), 0, `${side} 0% 气绝 -> C1 0`)
        approx(dmgDelta([c1Id], {}), 0, `${side} 气绝 switch off -> C1 0`)
        approx(dmgDelta([addId], {}), 0.20, `${side} C1 off -> 20%`)
        approx(dmgDelta([addId, c1Id], { [c1Id]: { effects: { [c1Eff]: { coverage: 0 } } } }), 0.20, `${side} explicit C1 coverage 0`)

        // Same user runtimeInputs object reused across target off and back on: derived 0 was never written back.
        const userRt = { [c1Id]: { effects: { [c1Eff]: { coverage: 0.8 } } } }
        const frozenRt = structuredClone(userRt)
        assert.equal(dmgDelta([c1Id], userRt), 0, `${side} target off yields 0 even with C1 manual cov 0.8`)
        assert.deepEqual(userRt, frozenRt, `${side} userRt untouched after off calculation`)
        approx(dmgDelta([addId, c1Id], userRt), 0.2 + 0.1 * 0.8, `${side} target re-enabled restores C1 manual cov 0.8 without persistence`)
    }

    // Caesar core / C2 amplify / C1 res / additional & impact non-feedback.
    {
        const caesarAtkDelta = (active, opts = {}) => {
            const r = panelRun("caesar_king", active, opts)
            return r.inCombat.panel.atk - r.outOfCombat.panel.atk
        }
        approx(caesarAtkDelta([CS_CORE], { core: "A" }), 135)
        approx(caesarAtkDelta([CS_CORE], { core: "C" }), 400)
        approx(caesarAtkDelta([CS_CORE]), 1000)
        approx(caesarAtkDelta([CS_CORE, CS_C2]), 1500)
        approx(caesarAtkDelta([CS_C2]), 0, "Caesar C2 alone without core buff gives 0")
        approx(caesarAtkDelta([CS_CORE, CS_C2], { rt: { [CS_CORE]: { effects: { "caesar-core-radiant-aegis-atk": { coverage: 0 } } } } }), 0)
        approx(caesarAtkDelta([CS_CORE, CS_C2], { rt: { [CS_CORE]: { effects: { "caesar-core-radiant-aegis-atk": { coverage: 0.5 } } } } }), 750)

        const zyBaseAtk = panelRun("zhu_yuan", []).outOfCombat.panel.atk
        approx(panelRun("zhu_yuan", [CS_T_CORE]).inCombat.panel.atk - zyBaseAtk, 1000)
        approx(panelRun("zhu_yuan", [CS_T_CORE, CS_T_C2]).inCombat.panel.atk - zyBaseAtk, 1500)
        approx(panelRun("zhu_yuan", [CS_T_C2]).inCombat.panel.atk - zyBaseAtk, 0, "Caesar team C2 alone gives 0")
        approx(panelRun("zhu_yuan", [CS_T_CORE, CS_T_C2], { rt: { [CS_T_CORE]: { effects: { caesar_core_radiant_aegis_atk: { coverage: 0.5 } } } } }).inCombat.panel.atk - zyBaseAtk, 750)

        // C1 -15% all RES independent of core atk switch; works via resistance multiplier.
        const csEv = { id: "cs_u", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "caesar_king", categoryId: "chain", moveId: "ultimate_tyrant_smash", rowId: "damage" } }
        const resNoC1 = panelRun("caesar_king", [CS_ADD], { ev: csEv }).damage.events[0].multipliers.resistance
        const resWithC1 = panelRun("caesar_king", [CS_ADD, CS_C1], { ev: csEv }).damage.events[0].multipliers.resistance
        approx(resWithC1 - resNoC1, 0.15, "Caesar self C1 reduces enemy RES by 15%")
        const zyResEv = { ...csEv, id: "zy_p", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }
        const zyResNoC1 = panelRun("zhu_yuan", [], { ev: zyResEv }).damage.events[0].multipliers.resistance
        approx(panelRun("zhu_yuan", [CS_T_C1], { ev: zyResEv }).damage.events[0].multipliers.resistance - zyResNoC1, 0.15, "Caesar team C1 reduces enemy RES by 15%")

        // Impact 123 bare & 174.66 with 42% Impact% never feed back from atkFlat buffs, nor get modified by them.
        const impactDisc = { setId: "none", partition: 6, mainStat: { stat: "impactPct", value: 18 }, subStats: [] }
        const bareImpact = panelRun("caesar_king", [], { noW: true }).inCombat.panel.impact
        const highImpactDiscs = [impactDisc, { setId: "shockstar_disco", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } }, { setId: "shockstar_disco", partition: 2, mainStat: { stat: "atkFlat", value: 316 } }]
        const csImpactBase = calculateInCombatPanel(catalog, {
            agentId: "caesar_king", coreSkillLevel: "F", wEngineId: "zzz_wiki_799", driveDiscs: highImpactDiscs,
            combatBuffs: { activeBuffIds: [] }, damage: { events: [] },
        }).inCombat.panel.impact
        approx(csImpactBase, 174.66, "Caesar F + signature 18% + slot6 18% + Shockstar 2pc 6% = 174.66")
        approx(174.66 * 1.2, 209.592, "arithmetic 174.66 * 1.2 = 209.592 (unmodeled in-combat +20% impact source not fed back)")
        for (const active of [[CS_CORE, CS_C2], [CS_ADD, CS_C1], [CS_CORE, CS_C2, CS_ADD, CS_C1, CS_T_CORE, CS_T_C2]]) {
            const r = calculateInCombatPanel(catalog, {
                agentId: "caesar_king", coreSkillLevel: "F", wEngineId: "zzz_wiki_799", driveDiscs: highImpactDiscs,
                combatBuffs: { activeBuffIds: active }, damage: { events: [] },
            })
            approx(r.inCombat.panel.impact, 174.66, `Impact unchanged by atk buffs ${active.join(",")}`)
            approx(r.inCombat.panel.atk - r.outOfCombat.panel.atk, active.includes(CS_C2) ? 1500 : active.includes(CS_CORE) ? 1000 : 0, "atkFlat bonus independent of impact")
        }
        approx(bareImpact, 123, "Caesar F bare impact 123")
    }

    // Non-vacuous full scoring parity (incl. followBuffCoverage on self/team C1) and custom panel.
    const zyUlt4B = { id: "zy_ult_4b", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }
    const skUlt4B = { id: "sk_ult_4b", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "soukaku", categoryId: "chain", moveId: "ultimate_jumbo_geese_and_duck", rowId: "damage" } }

    const soukakuSelf4B = {
        agentId: "soukaku", coreSkillLevel: "F", cinemaLevel: 4, wEngineId: "zzz_wiki_215", wEngineModificationLevel: 1, driveDiscs: discs,
        combatBuffs: { activeBuffIds: [SK_CORE, SK_ICE, SK_C4], runtimeInputs: { [SK_CORE]: { effects: { "soukaku-core-fly-the-flag-atk": { coverage: 0.5 } } } } },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: [skUlt4B] },
    }
    assertFullParity(catalog, soukakuSelf4B, { expectDense: true, label: "4B Soukaku self half core + ice + C4" })
    assertFullParity(browserCatalog, soukakuSelf4B, { expectDense: true, label: "4B wire Soukaku self half core" })

    const panTeam4B = {
        agentId: "zhu_yuan", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: catalog.wEngines.find(w => w.relatedAgentId === "zhu_yuan")?.id, wEngineModificationLevel: 1, driveDiscs: discs,
        combatBuffs: {
            activeBuffIds: [PAN_T_ADD, PAN_T_C1, CS_T_CORE, CS_T_C2, CS_T_C1, SK_T_ICE],
            runtimeInputs: { [PAN_T_ADD]: { effects: { pan_yinhu_additional_stupefaction_dmg: { coverage: 0.5 } } } },
        },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: [zyUlt4B] },
    }
    const withC1Total = calculateInCombatPanel(catalog, panTeam4B).damage.totalFinalDamage
    const withoutC1Total = calculateInCombatPanel(catalog, { ...panTeam4B, combatBuffs: { ...panTeam4B.combatBuffs, activeBuffIds: panTeam4B.combatBuffs.activeBuffIds.filter(id => id !== PAN_T_C1) } }).damage.totalFinalDamage
    assert.ok(Math.abs(withC1Total - withoutC1Total) > 1, "4B Pan team C1 half coverage non-vacuously changes damage")
    assertFullParity(catalog, panTeam4B, { expectDense: true, label: "4B Pan team C1 half + Caesar team core half + Soukaku ice" })
    assertFullParity(browserCatalog, panTeam4B, { expectDense: true, label: "4B wire Pan team C1 half linked parity" })

    const panSelf4B = {
        agentId: "pan_yinhu", coreSkillLevel: "F", cinemaLevel: 1, wEngineId: "zzz_wiki_1345", wEngineModificationLevel: 1, driveDiscs: discs,
        combatBuffs: { activeBuffIds: [PAN_ADD, PAN_C1], runtimeInputs: { [PAN_ADD]: { effects: { "pan-yinhu-additional-stupefaction-dmg": { coverage: 0.5 } } } } },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: [{ id: "pan_u_4b", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "pan_yinhu", categoryId: "chain", moveId: "ultimate_feast_fit_for_an_emperor", rowId: "damage" } }] },
    }
    assertFullParity(catalog, panSelf4B, { expectDense: true, label: "4B Pan self 气绝 half + C1 link" })

    // Custom panel uses same soukaku self formula projection.
    const skCustomBase = calculateInCombatPanel(catalog, { ...soukakuSelf4B, combatBuffs: { activeBuffIds: [] } }).outOfCombat.panel
    const skCustomInput = {
        ...soukakuSelf4B,
        customPanel: { ...customPanelValuesFromOutOfCombatPanel(skCustomBase), atk: 2500 },
        combatBuffs: { activeBuffIds: [SK_CORE], runtimeInputs: {} },
    }
    const skCustomCalc = createCustomPanelCalculator(catalog, skCustomInput)
    const skCustomFull = skCustomCalc.calculate({ round: false })
    const skCustomOff = createCustomPanelCalculator(catalog, { ...skCustomInput, combatBuffs: { activeBuffIds: [] } }).calculate({ round: false })
    approx(skCustomFull.inCombat.panel.atk - skCustomOff.inCombat.panel.atk, 1000, "custom panel Soukaku core F full at 2500 ATK")
    approx(skCustomCalc.scoreWithDelta(null).finalDamage, skCustomFull.damage.totalFinalDamage, "custom panel Soukaku compiled scoreWithDelta parity")

    // Exhaustive Top 10 sync + browser runtime + Node Worker with linked followBuffCoverage and modifiers.
    await assertExhaustiveShared("4B Pan team C1 linked half + Caesar C2 Top10", {
        agentId: "zhu_yuan",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: catalog.wEngines.find(w => w.relatedAgentId === "zhu_yuan")?.id,
        combatBuffs: {
            activeBuffIds: [PAN_T_ADD, PAN_T_C1, CS_T_CORE, CS_T_C2, "driveDisc4pc:zzz_wiki_1907.team"],
            runtimeInputs: { [PAN_T_ADD]: { effects: { pan_yinhu_additional_stupefaction_dmg: { coverage: 0.5 } } } },
        },
        damage: { agentLevel: 60, skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, events: [zyUlt4B] },
    }, { nodeWorker: true, topN: 10 })
}

// 14. PR #173 batch 4C: Qianxia & Youye shared mechanisms, targeted C6 critRate and AM domain boundaries.
{
    const qRaw = agentsRaw.agents.find(item => item.id === "qianxia")
    const yRaw = agentsRaw.agents.find(item => item.id === "youye")
    const qGroupRaw = combatBuffsRaw.teammates.find(item => item.id === "qianxia")
    const yGroupRaw = combatBuffsRaw.teammates.find(item => item.id === "youye")
    const qProj = catalog.agentsMap.get("qianxia")
    const yProj = catalog.agentsMap.get("youye")
    const qGroupProj = catalog.teammateCombatBuffGroups.find(item => item.id === "qianxia")
    const yGroupProj = catalog.teammateCombatBuffGroups.find(item => item.id === "youye")

    const Q_CORE = "agent:qianxia.corePassive", Q_ADD = "agent:qianxia.additionalAbility"
    const Q_VEIL = "agent:qianxia.skill.ether_veil_delusion_ensemble"
    const Q_C1 = "agent:qianxia.cinema.1", Q_C2 = "agent:qianxia.cinema.2", Q_C4 = "agent:qianxia.cinema.4", Q_C6 = "agent:qianxia.cinema.6"
    const QT_CORE = "buff_j8kf2r9m4q", QT_ADD = "buff_23620b7000", QT_VEIL = "buff_v6p3n8x2la"
    const QT_C1 = "qianxia.cinema_1.cat_gaze_def_reduction", QT_C2 = "qianxia.cinema_2.aether_curtain_atk_pct", QT_C4 = "qianxia.cinema_4.ultimate_team_dmg_bonus"
    const Y_CORE = "agent:youye.corePassive", Y_ADD = "agent:youye.additionalAbility", Y_C1 = "agent:youye.cinema.1", Y_C2 = "agent:youye.cinema.2", Y_C6 = "agent:youye.cinema.6"
    const YT_CORE = "buff_883a921c63", YT_ADD = "youye.additional_ability.anomaly_damage_bonus", YT_C1 = "youye.cinema_1.amplify_additional_ability"
    const YT_C2 = "buff_8857e98214", YT_C6 = "youye.cinema_6.disorder_multiplier_bonus"

    // Raw links: exact refs, legacy effect/modifier IDs and empty derived payloads.
    assert.deepEqual(qRaw.combatBuffs.sharedMechanisms.map(m => m.id), [
        "angelic_harmony_atk", "daydream_stun_dmg", "ether_veil_atk", "cat_gaze_def_reduction", "aether_curtain_atk_pct", "ultimate_team_dmg",
    ])
    assert.deepEqual(yRaw.combatBuffs.sharedMechanisms.map(m => m.id), [
        "tanuki_wish", "tanuki_wish_anomaly_bonus", "sweet_scare_c1", "cinema_2_team_dmg", "cinema_6_disorder_multiplier",
    ])
    assert.equal(JSON.stringify(qRaw.combatBuffs.sharedMechanisms).split("clamp(x * 0.3, 0, cap)").length - 1, 1)
    assert.equal(JSON.stringify(yRaw.combatBuffs.sharedMechanisms).split("clamp(max(x, 0) * 0.4, 0, cap)").length - 1, 1)

    const qTeamExpected = {
        [QT_CORE]: { mechanismId: "angelic_harmony_atk", effectIds: { angelic_harmony_atk: "effect_d4n8q2lm" } },
        [QT_ADD]: { mechanismId: "daydream_stun_dmg", effectIds: { stun_dmg_bonus: "effect_3e2511fe0a" } },
        [QT_VEIL]: { mechanismId: "ether_veil_atk", effectIds: { ether_veil_atk: "effect_p7vx3k9a" } },
        [QT_C1]: { mechanismId: "cat_gaze_def_reduction", effectIds: { cat_gaze_def_reduction: "qianxia_cinema_1_enemy_def_reduction" } },
        [QT_C2]: { mechanismId: "aether_curtain_atk_pct", effectIds: { aether_curtain_atk_pct: "qianxia_cinema_2_team_atk_pct" } },
        [QT_C4]: { mechanismId: "ultimate_team_dmg", effectIds: { ultimate_team_dmg: "qianxia_cinema_4_team_dmg_bonus" } },
    }
    for (const [buffId, expected] of Object.entries(qTeamExpected)) {
        const rawBuff = qGroupRaw.buffs.find(b => b.id === buffId)
        assert.deepEqual(rawBuff.mechanismRef, { agentId: "qianxia", mechanismId: expected.mechanismId })
        assert.deepEqual(rawBuff.effectIds, expected.effectIds)
        assert.deepEqual(rawBuff.effects, [])
        assert.deepEqual(rawBuff.buffModifiers, [])
        const projBuff = qGroupProj.buffs.find(b => b.id === buffId)
        for (const rule of projBuff.effects) assert.deepEqual(rule.requirement?.excludedAgentIds, ["qianxia"])
        const cleaned = cleanMaintenanceItem("combat-buffs", structuredClone(rawBuff), {})
        delete cleaned.sourceLabel
        assert.deepEqual(cleaned, rawBuff, `${buffId} raw link cleaner roundtrip`)
        assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: qGroupRaw, buff: cleaned }, {
            ...teammateValidationContext, currentBuffId: buffId,
        }), { ok: true, errors: [] })
    }
    assert.deepEqual(qGroupRaw.buffs.map(b => b.id), Object.keys(qTeamExpected), "qianxia teammate buff IDs/order unchanged")

    const yTeamExpected = {
        [YT_CORE]: { mechanismId: "tanuki_wish", effectIds: { tanuki_wish_atk: "effect_105516c8a1", tanuki_wish_dmg: "effect_68de5894c8" } },
        [YT_ADD]: { mechanismId: "tanuki_wish_anomaly_bonus", effectIds: { additional_anomaly_dmg: "youye_additional_anomaly_damage_bonus", additional_disorder_dmg: "youye_additional_disorder_damage_bonus" } },
        [YT_C1]: {
            mechanismId: "sweet_scare_c1",
            effectIds: { c1_res_reduction: "effect_4debdc78eb" },
            modifierIds: {
                c1_amp_anomaly: "youye_cinema1_amplify_additional",
                c1_amp_disorder: "youye_cinema_1_amplify_additional_ability.modify_youye_additional_disorder_damage_bonus",
            },
        },
        [YT_C2]: { mechanismId: "cinema_2_team_dmg", effectIds: { c2_dmg_bonus: "youye_cinema_2_dmg_bonus" } },
        [YT_C6]: { mechanismId: "cinema_6_disorder_multiplier", effectIds: { c6_disorder_mult: "youye_cinema_6_disorder_damage_bonus" } },
    }
    for (const [buffId, expected] of Object.entries(yTeamExpected)) {
        const rawBuff = yGroupRaw.buffs.find(b => b.id === buffId)
        assert.deepEqual(rawBuff.mechanismRef, { agentId: "youye", mechanismId: expected.mechanismId })
        assert.deepEqual(rawBuff.effectIds, expected.effectIds)
        if (expected.modifierIds) assert.deepEqual(rawBuff.modifierIds, expected.modifierIds)
        assert.deepEqual(rawBuff.effects, [])
        assert.deepEqual(rawBuff.buffModifiers, [])
        const cleaned = cleanMaintenanceItem("combat-buffs", structuredClone(rawBuff), {})
        delete cleaned.sourceLabel
        assert.deepEqual(cleaned, rawBuff, `${buffId} raw link cleaner roundtrip`)
        assert.deepEqual(validateMaintenanceItem("teammate-buffs", { teammate: yGroupRaw, buff: cleaned }, {
            ...teammateValidationContext, currentBuffId: buffId,
        }), { ok: true, errors: [] })
    }
    assert.deepEqual(yGroupRaw.buffs.map(b => b.id), Object.keys(yTeamExpected), "youye teammate buff IDs/order unchanged")

    // Self consumers linked & validation passes on cleaned raw; inline-only buffs remain unlinked.
    for (const buff of [qRaw.combatBuffs.corePassive, qRaw.combatBuffs.additionalAbility, ...qRaw.combatBuffs.skillBuffs, ...qRaw.combatBuffs.cinemaBuffs.slice(0, 4)]) {
        if (buff.cinemaLevel === 6) continue
        assert.equal(usesSharedMechanism(buff), true)
        assert.deepEqual(buff.effects, [])
    }
    assert.equal(usesSharedMechanism(qRaw.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 6)), false, "Qianxia C6 stays inline")
    for (const buff of [yRaw.combatBuffs.corePassive, yRaw.combatBuffs.additionalAbility, ...yRaw.combatBuffs.cinemaBuffs]) {
        assert.equal(usesSharedMechanism(buff), buff.cinemaLevel === undefined || buff.cinemaLevel !== 4)
    }
    for (const rawAgent of [qRaw, yRaw]) {
        assert.deepEqual(validateMaintenanceItem("agents", cleanMaintenanceItem("agents", structuredClone(rawAgent), {}), agentValidationContext), { ok: true, errors: [] })
    }
    assert.deepEqual(sharedMechanismCatalogReferenceIssues(agentsRaw.agents, combatBuffsRaw.teammates), [])

    // Validation negatives & reverse-reference checks.
    {
        const badQ = structuredClone(qRaw)
        badQ.combatBuffs.corePassive.effects = [{ id: "inline", type: "fixed", stat: "atkFlat", value: 1 }]
        assert.equal(validateMaintenanceItem("agents", badQ, agentValidationContext).ok, false, "linked Q core rejects inline effects")
        const badQE = structuredClone(qRaw)
        badQE.combatBuffs.corePassive.effectIds.unknown_template = "x"
        assert.equal(validateMaintenanceItem("agents", badQE, agentValidationContext).ok, false, "unknown effectIds template key rejected")
        const badYMod = structuredClone(yRaw)
        badYMod.combatBuffs.cinemaBuffs.find(b => b.cinemaLevel === 1).modifierIds.unknown_mod = "x"
        assert.equal(validateMaintenanceItem("agents", badYMod, agentValidationContext).ok, false, "unknown modifierIds template key rejected")
        const badYTeamInline = structuredClone(yGroupRaw.buffs.find(b => b.id === YT_CORE))
        badYTeamInline.effects = [{ id: "inline", type: "fixed", stat: "atkFlat", value: 1 }]
        assert.equal(validateMaintenanceItem("teammate-buffs", { teammate: yGroupRaw, buff: badYTeamInline }, { ...teammateValidationContext, currentBuffId: YT_CORE }).ok, false)

        const withoutAddMech = structuredClone(yRaw)
        withoutAddMech.combatBuffs.sharedMechanisms = withoutAddMech.combatBuffs.sharedMechanisms.filter(m => m.id !== "tanuki_wish_anomaly_bonus")
        const issuesWithoutAdd = sharedMechanismCatalogReferenceIssues(
            agentsRaw.agents.map(a => a.id === "youye" ? withoutAddMech : a), combatBuffsRaw.teammates,
        )
        assert.ok(issuesWithoutAdd.length > 0, "deleting tanuki_wish_anomaly_bonus breaks C1 modifier target & self link")

        const groupNoAdd = { ...structuredClone(yGroupRaw), buffs: yGroupRaw.buffs.filter(b => b.id !== YT_ADD) }
        const teamIssues = sharedMechanismCatalogReferenceIssues(agentsRaw.agents, combatBuffsRaw.teammates.map(g => g.id === "youye" ? groupNoAdd : g))
        assert.ok(teamIssues.length > 0, `deleting team additional buff while team C1 remains is rejected (${teamIssues.join("; ")})`)

        const groupNoC1 = { ...structuredClone(yGroupRaw), buffs: yGroupRaw.buffs.filter(b => b.id !== YT_C1) }
        assert.deepEqual(sharedMechanismCatalogReferenceIssues(agentsRaw.agents, combatBuffsRaw.teammates.map(g => g.id === "youye" ? groupNoC1 : g)), [], "deleting dependent C1 itself is allowed")
    }

    const skillsByCat = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }
    const runPanel = (agentId, activeBuffIds, { core = "F", cin = 0, rt = {}, discs = [], wId, ev, tl = {}, wMod = 1 } = {}) => {
        const engineId = wId === null ? undefined : (wId ?? catalog.wEngines.find(w => w.relatedAgentId === agentId)?.id)
        const base = {
            agentId, coreSkillLevel: core, cinemaLevel: cin, wEngineId: engineId, wEngineModificationLevel: wMod,
            driveDiscs: discs,
            combatBuffs: { activeBuffIds, runtimeInputs: rt, teammateCinemaLevels: tl },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...skillsByCat }, events: ev ? [ev] : [] },
        }
        return calculateInCombatPanel(catalog, base)
    }
    const atTargetOutAtk = (agentId, active, targetOutAtk, opts = {}) => {
        const baseOut = runPanel(agentId, [], { core: opts.core ?? "F", cin: opts.cin ?? 0, discs: [], wId: opts.wId }).outOfCombat.panel.atk
        const need = targetOutAtk - baseOut
        const discs = [...(opts.discs ?? []), ...(need > 0 ? [{ setId: "none", partition: 2, mainStat: { stat: "atkFlat", value: need } }] : [])]
        return runPanel(agentId, active, { ...opts, discs })
    }

    // Qianxia core level scaling (none..F) thresholds 1750..3500 and caps 525..1050 (±1), coverage 0/0.5/1.
    for (const [level, threshold, cap] of [
        ["none", 1750, 525], ["A", 2050, 615], ["B", 2350, 705], ["C", 2650, 795], ["D", 2950, 885], ["E", 3250, 975], ["F", 3500, 1050],
    ]) {
        for (const atk of [threshold - 1, threshold, threshold + 1]) {
            const res = atTargetOutAtk("qianxia", [Q_CORE], atk, { core: level })
            assert.equal(res.outOfCombat.panel.atk, atk, `Q core ${level} out atk ${atk}`)
            approx(res.inCombat.panel.atk - res.outOfCombat.panel.atk, Math.min(cap, atk * 0.3), `Q core ${level} at atk ${atk}`)
        }
    }
    for (const [cov, expected] of [[0, 0], [0.5, 525], [1, 1050]]) {
        const rt = { [Q_CORE]: { effects: { "qianxia-core-angelic-atk": { coverage: cov } } } }
        approx(atTargetOutAtk("qianxia", [Q_CORE], 3500, { rt }).inCombat.panel.atk - atTargetOutAtk("qianxia", [], 3500).inCombat.panel.atk, expected, `Q core coverage ${cov}`)
    }

    // Qianxia team core formula: fixed F cap 1050, default source 3500, manual source & explicit 0 coverage preserved.
    {
        const qtDefault = runPanel("zhu_yuan", [QT_CORE])
        approx(qtDefault.inCombat.panel.atk - qtDefault.outOfCombat.panel.atk, 1050, "Q team core default 3500 gives 1050")
        for (const [sourceValue, cov, expected] of [[3499, 1, 1049.7], [3500, 1, 1050], [3501, 1, 1050], [3499, 0, 0], [3500, 0.5, 525]]) {
            const rt = { [QT_CORE]: { effects: { effect_d4n8q2lm: { sourceValue, sourceManual: true, coverage: cov } } } }
            const r = runPanel("zhu_yuan", [QT_CORE], { rt })
            approx(r.inCombat.panel.atk - r.outOfCombat.panel.atk, expected, `Q team core sv=${sourceValue} cov=${cov}`)
        }
        // normalizeRuntimeForBuff exposes a single manual source group with default 3500.
        const norm = normalizeRuntimeForBuff(qGroupProj.buffs.find(b => b.id === QT_CORE), { effects: { effect_d4n8q2lm: { sourceValue: 2499, sourceManual: true, coverage: 0 } } })
        assert.equal(norm.effects.effect_d4n8q2lm.sourceValue, 2499)
        assert.equal(norm.effects.effect_d4n8q2lm.coverage, 0)
    }

    // Qianxia veil/additional independence, C1 layers & C2/C4 on self and Zhu Yuan beneficiary, anti-double-dip.
    {
        const qzUlt = { id: "qz_u", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }
        const base = runPanel("zhu_yuan", [], { ev: qzUlt })
        const withVeilOnly = runPanel("zhu_yuan", [QT_VEIL], { ev: qzUlt })
        approx(withVeilOnly.inCombat.panel.atk - base.inCombat.panel.atk, 50, "Q team veil +50 atk independent of core")
        const stunOnly = runPanel("zhu_yuan", [QT_ADD], { ev: qzUlt })
        approx(stunOnly.damage.events[0].multipliers.stun, 1.8, "Q team stun bonus +30% when stunned")
        const unstunEv = { ...qzUlt, id: "qz_u_unstun", stunned: false }
        approx(runPanel("zhu_yuan", [QT_ADD], { ev: unstunEv }).damage.events[0].multipliers.stun, 1.0, "Q team stun bonus excluded when not stunned")

        for (const stacks of [0, 1, 3]) {
            const selfR = runPanel("qianxia", [Q_C1], { cin: 1, rt: { [Q_C1]: { effects: { "qianxia-c1-cat-gaze-def-reduction": { stacks, coverage: 1 } } } } })
            const teamR = runPanel("zhu_yuan", [QT_C1], { rt: { [QT_C1]: { effects: { qianxia_cinema_1_enemy_def_reduction: { stacks, coverage: 1 } } } } })
            approx(selfR.damage.buffTotals?.enemyDefReduction ?? selfR.inCombat.buffTotals.enemyDefReduction, stacks * 0.07, `Q self C1 ${stacks} stacks`)
            approx(teamR.inCombat.buffTotals.enemyDefReduction, stacks * 0.07, `Q team C1 ${stacks} stacks`)
        }
        const qAllSelf = [Q_CORE, Q_ADD, Q_VEIL, Q_C1, Q_C2, Q_C4, Q_C6]
        const qOnlySelf = runPanel("qianxia", qAllSelf, { cin: 6 })
        const qWithTeamToo = runPanel("qianxia", [...qAllSelf, ...qGroupRaw.buffs.map(b => b.id)], { cin: 6 })
        approx(qWithTeamToo.inCombat.panel.atk, qOnlySelf.inCombat.panel.atk, "Q self + linked team buffs no double atk")
        approx(qWithTeamToo.inCombat.panel.critRate, qOnlySelf.inCombat.panel.critRate, "Q self + team critRate no double")
        approx(qWithTeamToo.damage.totalFinalDamage, qOnlySelf.damage.totalFinalDamage, "Q self + team no double damage")

        // C2 atkPct and C4 dmgBonus via linked mechanisms on Zhu Yuan.
        const c2c4 = runPanel("zhu_yuan", [QT_C2, QT_C4], { ev: qzUlt })
        approx(c2c4.inCombat.panel.atk - c2c4.outOfCombat.panel.atk, c2c4.outOfCombat.panel.atk * 0.1, "Q team C2 +10% outOfCombatAtk")
        approx(c2c4.inCombat.panel.dmgBonus - c2c4.outOfCombat.panel.dmgBonus, 0.18, "Q team C4 +18% dmgBonus")
    }

    // Qianxia C6: explicit targeted guaranteed-crit state keeps global panel critRate clean and matches exact partial-coverage & min(p,q) overlap expectation.
    {
        const fixture = JSON.parse(readFileSync(new URL("./fixtures/qianxia-c6-crit-coverage-limit.json", import.meta.url), "utf8"))
        assert.equal(fixture.modelingStatus, "modeled-targeted-guaranteed-crit-state")
        const discs60 = [{ setId: "none", partition: 4, mainStat: { stat: "critRate", value: 55 } }]
        const ultEv = { id: "q_u_c6", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "qianxia", categoryId: "chain", moveId: "ultimate_smash_everything", rowId: "damage" } }
        const fullStateRes = runPanel("qianxia", [Q_C6], {
            cin: 6, discs: discs60, ev: ultEv,
            rt: { [Q_C6]: { effects: { [fixture.critRateEffectId]: { coverage: 1 }, [fixture.critDmgEffectId]: { coverage: 1 } } } },
        })
        const zeroStateRes = runPanel("qianxia", [Q_C6], {
            cin: 6, discs: discs60, ev: ultEv,
            rt: { [Q_C6]: { effects: { [fixture.critRateEffectId]: { coverage: 0 }, [fixture.critDmgEffectId]: { coverage: 0 } } } },
        })
        for (const c of fixture.cases) {
            const rt = { [Q_C6]: { effects: { [fixture.critRateEffectId]: { coverage: c.coverage }, [fixture.critDmgEffectId]: { coverage: 1 } } } }
            const r = runPanel("qianxia", [Q_C6], { cin: 6, discs: discs60, rt, ev: ultEv })
            approx(r.outOfCombat.panel.critRate, 0.6, `C6 out crit base 60% cov=${c.coverage}`)
            approx(r.inCombat.panel.critRate, 0.6, `C6 global panel critRate NOT polluted at cov=${c.coverage}`)
            const evCritPct = r.damage.events[0].multipliers.critRate * 100
            approx(evCritPct, c.kernelCritRatePercent, `C6 kernel crit rate matches theory at cov=${c.coverage}`)
            assert.equal(c.matchesTheory, true)
            assert.equal(c.theoreticalExpectedCritRatePercent, ({ 0: 60, 0.5: 80, 1: 100 })[c.coverage])
            approx(r.damage.events[0].multipliers.crit, 1 + (c.kernelCritRatePercent / 100) * r.damage.events[0].multipliers.critDmg, "C6 q=1 crit multiplier uses exact effective crit rate")
        }
        assert.equal(fixture.cases[1].theoreticalExpectedCritRatePercent, 80)
        assert.equal(fixture.cases[1].kernelCritRatePercent, 80)

        // Same-state p=q=0.5 matches exact two-state mixed damage: 0.5 * dmg(p=1,q=1) + 0.5 * dmg(p=0,q=0).
        const halfBoth = runPanel("qianxia", [Q_C6], {
            cin: 6, discs: discs60, ev: ultEv,
            rt: { [Q_C6]: { effects: { [fixture.critRateEffectId]: { coverage: 0.5 }, [fixture.critDmgEffectId]: { coverage: 0.5 } } } },
        })
        approx(halfBoth.inCombat.panel.critRate, 0.6, "C6 p=q=0.5 global panel critRate unpolluted")
        approx(halfBoth.damage.events[0].multipliers.critRate, 0.8, "C6 p=q=0.5 effective critRate = 80%")
        approx(halfBoth.damage.totalFinalDamage, 0.5 * fullStateRes.damage.totalFinalDamage + 0.5 * zeroStateRes.damage.totalFinalDamage, "C6 p=q=0.5 matches exact two-state mixed damage")

        // Custom panel with storedPercent critRate = 60 also keeps panel critRate clean and score parity for both q=1 and p=q=0.5.
        const qBaseOut = runPanel("qianxia", [], { cin: 6 }).outOfCombat.panel
        for (const qCov of [1, 0.5]) {
            const customInput = {
                agentId: "qianxia", coreSkillLevel: "F", cinemaLevel: 6, wEngineId: "zzz_wiki_1826",
                customPanel: { ...customPanelValuesFromOutOfCombatPanel(qBaseOut), critRate: 60 },
                combatBuffs: { activeBuffIds: [Q_C6], runtimeInputs: { [Q_C6]: { effects: { [fixture.critRateEffectId]: { coverage: 0.5 }, [fixture.critDmgEffectId]: { coverage: qCov } } } } },
                damage: { agentLevel: 60, skillLevelsByCategory: { ...skillsByCat }, events: [ultEv] },
            }
            const cc = createCustomPanelCalculator(catalog, customInput)
            const full = cc.calculate({ round: false })
            approx(full.inCombat.panel.critRate, 0.6, `custom panel C6 critRate not polluted q=${qCov}`)
            approx(full.damage.events[0].multipliers.critRate, 0.8, `custom panel C6 effective critRate 80% q=${qCov}`)
            approx(cc.scoreWithDelta(null).finalDamage, full.damage.totalFinalDamage, `custom panel C6 compiled score parity q=${qCov}`)
            approx(cc.scoreWithDelta(null, { useCompiledDamage: false }).finalDamage, full.damage.totalFinalDamage, `custom panel C6 legacy score parity q=${qCov}`)
            approx(calculateCustomPanelInCombat(catalog, customInput, { round: false }).damage.totalFinalDamage, full.damage.totalFinalDamage, `custom panel C6 normal parity q=${qCov}`)
        }

        // Anomaly crit bucket unaffected by C6 targeted direct critRate.
        const qAnomEv = { id: "q_as", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", damageElement: "physical", count: 1 }
        const anomOff = runPanel("qianxia", [], { cin: 6, ev: qAnomEv })
        const anomOn = runPanel("qianxia", [Q_C6], { cin: 6, ev: qAnomEv })
        approx(anomOn.damage.events[0].multipliers.anomalyCrit, anomOff.damage.events[0].multipliers.anomalyCrit, "C6 critRate does not alter anomaly crit multiplier")
    }

    // Youye core thresholds: initial Lv1 (none) 1500 -> cap 600, Core F 3000 -> cap 1200; all 7 levels ±1.
    assert.ok(yRaw.combatBuffs.corePassive.description.zhCN.includes("3000") && yRaw.combatBuffs.corePassive.description.zhCN.includes("核心F需3000"), "Youye core description fixes 1500-only wording")
    for (const [level, threshold, cap] of [
        ["none", 1500, 600], ["A", 1750, 700], ["B", 2000, 800], ["C", 2250, 900], ["D", 2500, 1000], ["E", 2750, 1100], ["F", 3000, 1200],
    ]) {
        for (const atk of [threshold - 1, threshold, threshold + 1]) {
            const res = atTargetOutAtk("youye", [Y_CORE], atk, { core: level })
            assert.equal(res.outOfCombat.panel.atk, atk)
            approx(res.inCombat.panel.atk - res.outOfCombat.panel.atk, Math.min(cap, atk * 0.4), `Y core ${level} atk=${atk}`)
        }
    }

    // Youye team core (2 rules in one mechanism) on Alice: default 3000->1200, source 2999->1199.6, coverage shared.
    {
        for (const [sv, cov, expAtk, expDmg] of [[3000, 1, 1200, 0.15], [2999, 1, 1199.6, 0.15], [1500, 1, 600, 0.15], [3000, 0, 0, 0], [3000, 0.5, 600, 0.075]]) {
            const rt = { [YT_CORE]: { effects: { effect_105516c8a1: { sourceValue: sv, sourceManual: true, coverage: cov }, effect_68de5894c8: { coverage: cov } } } }
            const r = runPanel("alice_thymefield", [YT_CORE], { rt })
            approx(r.inCombat.panel.atk - r.outOfCombat.panel.atk, expAtk, `Y team core sv=${sv} cov=${cov} atk`)
            approx(r.inCombat.panel.dmgBonus - r.outOfCombat.panel.dmgBonus, expDmg, `Y team core sv=${sv} cov=${cov} dmg`)
        }
        const aliceAllSelf = [Y_CORE, Y_ADD, Y_C1, Y_C2, Y_C6]
        // Anti-double-dip on Youye herself checked below; Alice receives cleanly without exclusion of Alice.
        const aliceWithTeam = runPanel("alice_thymefield", [YT_CORE, YT_CORE].filter(Boolean), { rt: {} })
        approx(aliceWithTeam.inCombat.panel.atk - aliceWithTeam.outOfCombat.panel.atk, 1200, "YT_CORE on alice gives 1200 once")
        void aliceAllSelf
    }

    // Youye additional AM out-of-combat 171.12 vs in-combat 201.12 boundary + C1 multiplyResolvedValue + C6 stacks + domains.
    {
        const amDiscs = [
            { setId: "none", partition: 6, mainStat: { stat: "anomalyMastery", value: 30 } },
            { setId: "phaethons_melody", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } },
            { setId: "phaethons_melody", partition: 2, mainStat: { stat: "atkFlat", value: 316 } },
        ]
        // AM% bonus applies to (88 + 36) base: need Phaethon 2pc via 2 pieces; slot 6 mainStat AM 30% + 2pc 8% -> 171.12.
        const amRes = runPanel("youye", [Y_ADD, "wEngine:zzz_wiki_1463.self"], { discs: amDiscs })
        approx(amRes.outOfCombat.panel.anomalyMastery, 171.12, "Y out AM 171.12")
        approx(amRes.inCombat.panel.anomalyMastery, 201.12, "Y in AM 201.12 with sig self buff")
        const assaultEv = { id: "y_as", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", damageElement: "physical", count: 1 }
        const disorderEv = { id: "y_dis", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", damageElement: "fire", elapsedSeconds: 4, count: 1 }
        const ultEv = { id: "y_u", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "youye", categoryId: "chain", moveId: "ultimate_surrender_or_prank", rowId: "damage" } }
        const runMulti = (agentId, activeBuffIds, events, opts = {}) => calculateInCombatPanel(catalog, {
            agentId, coreSkillLevel: "F", cinemaLevel: opts.cin ?? 0, wEngineId: opts.wId ?? "zzz_wiki_1463", wEngineModificationLevel: 1,
            driveDiscs: opts.discs ?? [],
            combatBuffs: { activeBuffIds, runtimeInputs: opts.rt ?? {}, teammateCinemaLevels: {} },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...skillsByCat }, target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { physical: 20, fire: 20, ether: 20 } }, events },
        })
        const ySelfMix = runMulti("youye", [Y_ADD, "wEngine:zzz_wiki_1463.self"], [ultEv, assaultEv, disorderEv], { discs: amDiscs })
        approx(ySelfMix.damage.events[1].multipliers.anomalyDamage, 1.14224, "Y self assault gets 14.224% from out AM 171.12")
        approx(ySelfMix.damage.events[2].multipliers.disorderDamage, 1.14224, "Y self disorder gets 14.224% from out AM 171.12")
        const ySelfNoAdd = runMulti("youye", ["wEngine:zzz_wiki_1463.self"], [ultEv, assaultEv, disorderEv], { discs: amDiscs })
        approx(ySelfMix.damage.events[0].multipliers.dmg, ySelfNoAdd.damage.events[0].multipliers.dmg, "Y additional anomaly bonus does NOT enter direct Ult dmg bucket")
        approx(ySelfMix.damage.events[0].finalDamage, ySelfNoAdd.damage.events[0].finalDamage, "Y additional anomaly bonus leaves normal direct damage unchanged")

        const ySelfC1 = runMulti("youye", [Y_ADD, Y_C1, "wEngine:zzz_wiki_1463.self"], [ultEv, assaultEv, disorderEv], { cin: 1, discs: amDiscs })
        approx(ySelfC1.damage.events[1].multipliers.anomalyDamage, 1 + 0.14224 * 1.3, "Y self C1 amplifies anomaly bonus to 14.224%*1.3")
        approx(ySelfC1.damage.events[2].multipliers.disorderDamage, 1 + 0.14224 * 1.3, "Y self C1 amplifies disorder bonus to 14.224%*1.3")
        approx(ySelfC1.inCombat.panel.critRate, ySelfNoAdd.inCombat.panel.critRate, "Y self buffs do not alter critRate panel")
        // Additional OFF + C1 ON: 0 anomaly/disorder bonus, C1 res reduction still applies independently.
        const yC1Alone = runMulti("youye", [Y_C1, "wEngine:zzz_wiki_1463.self"], [ultEv, assaultEv, disorderEv], { cin: 1, discs: amDiscs })
        approx(yC1Alone.damage.events[1].multipliers.anomalyDamage, 1, "Y C1 alone adds no anomaly bonus")
        approx(yC1Alone.damage.events[2].multipliers.disorderDamage, 1, "Y C1 alone adds no disorder bonus")
        approx(yC1Alone.damage.events[1].multipliers.resistance, ySelfMix.damage.events[1].multipliers.resistance * (0.9 / 0.8), "Y C1 res reduction 10% still works when additional OFF")

        // C6 stacked rule via linked mechanism: 0/1/3 stacks & coverage 0.5, disorder-only.
        for (const [stacks, cov, expBonus] of [[0, 1, 0], [1, 1, 1.05], [3, 1, 3.15], [3, 0.5, 1.575]]) {
            const rt = { [Y_C6]: { effects: { "youye-c6-disorder-mult-bonus": { stacks, coverage: cov } } } }
            const r = runMulti("youye", [Y_C6], [assaultEv, disorderEv], { cin: 6, rt })
            approx(r.damage.events[0].multipliers.disorderBaseMultiplierBonus, 0, "C6 no bonus on attribute anomaly")
            approx(r.damage.events[1].multipliers.disorderBaseMultiplierBonus, expBonus, `C6 ${stacks} stacks cov=${cov}`)
        }

        // Team C1 & C6 and domain separation (including release/异放) on Vivian beneficiary.
        const vCatalog = catalog
        const vSkills = vCatalog.agentSkillsMap.get("vivian")
        const vChain = vSkills.categories.find(c => c.id === "chain")
        const vMove = vChain.moves.find(m => m.skillType === "ultimate") || vChain.moves[0]
        const vUlt = { id: "v_u", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "vivian", categoryId: "chain", moveId: vMove.id, rowId: vMove.rows[0].id } }
        const vRelease = { id: "v_rel", kind: "anomaly", settlementType: "release", anomalyEffect: "corruption", triggerActorRef: { agentId: "vivian", profileId: "core_passive" }, count: 1 }
        const vEvents = [vUlt, assaultEv, disorderEv, vRelease]
        const vW = vCatalog.wEngines.find(w => w.specialty === "anomaly").id
        const vRun = (activeBuffIds, rt = {}, tl = {}) => calculateInCombatPanel(catalog, {
            agentId: "vivian", coreSkillLevel: "F", cinemaLevel: 0, wEngineId: vW, driveDiscs: [],
            combatBuffs: { activeBuffIds, runtimeInputs: rt, teammateCinemaLevels: tl },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...skillsByCat }, target: { defense: 952.8, levelCoefficient: 794, stunMultiplierPercent: 150, resistanceByElement: { physical: 20, fire: 20, ether: 20 } }, events: vEvents },
        })
        const vBase = vRun([])
        const vTeamAdd = vRun([YT_ADD])
        approx(vTeamAdd.damage.events[0].multipliers.dmg, vBase.damage.events[0].multipliers.dmg, "YT add leaves Vivian direct dmg bucket unchanged")
        approx(vTeamAdd.damage.events[0].finalDamage, vBase.damage.events[0].finalDamage, "YT add leaves Vivian normal direct final damage unchanged")
        approx(vTeamAdd.damage.events[1].multipliers.anomalyDamage, 1.2, "YT add attribute anomaly x1.2 at default AM 200")
        approx(vTeamAdd.damage.events[2].multipliers.disorderDamage, 1.2, "YT add disorder x1.2 at default AM 200")
        approx(vTeamAdd.damage.events[2].multipliers.disorderBaseMultiplierBonus, 0, "YT add gives 0 disorderBaseMultiplierBonus")
        approx(vTeamAdd.damage.events[3].multipliers.anomalyDamage, 1.2, "YT add anomalyDamageBonus inherits to release/异放 x1.2")

        // Manual AM source 150 -> +10% on anomaly/release, +10% on disorder; 100 or 0 -> 0; coverage 0 -> 0; NO 200 hard floor.
        const setTeamAm = (sv, cov = 1) => ({ [YT_ADD]: { effects: {
            youye_additional_anomaly_damage_bonus: { sourceValue: sv, sourceManual: true, coverage: cov },
            youye_additional_disorder_damage_bonus: { sourceValue: sv, sourceManual: true, coverage: cov },
        } } })
        const vAm150 = vRun([YT_ADD], setTeamAm(150))
        approx(vAm150.damage.events[1].multipliers.anomalyDamage, 1.1, "YT manual AM 150 gives 10% anomaly")
        approx(vAm150.damage.events[3].multipliers.anomalyDamage, 1.1, "YT manual AM 150 gives 10% release")
        approx(vAm150.damage.events[2].multipliers.disorderDamage, 1.1, "YT manual AM 150 gives 10% disorder")
        const vAm100 = vRun([YT_ADD], setTeamAm(100))
        approx(vAm100.damage.events[1].multipliers.anomalyDamage, 1, "YT manual AM 100 gives 0%")
        approx(vRun([YT_ADD], setTeamAm(200, 0)).damage.events[1].multipliers.anomalyDamage, 1, "YT coverage 0 gives 0%")

        // Team C1 modifiers preserve exact legacy modifier IDs & amplify both anomaly & disorder by 1.3.
        const projTeamC1 = yGroupProj.buffs.find(b => b.id === YT_C1)
        assert.deepEqual(projTeamC1.buffModifiers.map(m => m.id), [
            "youye_cinema1_amplify_additional",
            "youye_cinema_1_amplify_additional_ability.modify_youye_additional_disorder_damage_bonus",
        ])
        assert.ok(projTeamC1.buffModifiers.every(m => m.targetBuffIds[0] === YT_ADD))
        const vC1Amp150 = vRun([YT_ADD, YT_C1], setTeamAm(150))
        approx(vC1Amp150.damage.events[1].multipliers.anomalyDamage, 1.13, "YT AM 150 + C1 -> 10%*1.3 = 13% anomaly")
        approx(vC1Amp150.damage.events[2].multipliers.disorderDamage, 1.13, "YT AM 150 + C1 -> 13% disorder")
        approx(vC1Amp150.damage.events[3].multipliers.anomalyDamage, 1.13, "YT AM 150 + C1 -> 13% release")

        // Youye self + all 5 linked team buffs: no double dip.
        const ySelfIds = [Y_CORE, Y_ADD, Y_C1, Y_C2, Y_C6]
        const yOnly = runMulti("youye", ySelfIds, [ultEv, assaultEv, disorderEv], { cin: 6 })
        const yPlusTeam = runMulti("youye", [...ySelfIds, ...yGroupRaw.buffs.map(b => b.id)], [ultEv, assaultEv, disorderEv], { cin: 6 })
        approx(yPlusTeam.inCombat.panel.atk, yOnly.inCombat.panel.atk, "Y self + team no double atk")
        approx(yPlusTeam.damage.totalFinalDamage, yOnly.damage.totalFinalDamage, "Y self + team no double total damage")

        // Alice teammate gets Youye team buffs fully (no self-leak onto Youye).
        const aliceEv = [{ ...assaultEv, id: "a_as" }, { ...disorderEv, id: "a_dis" }]
        const aW = vCatalog.wEngines.find(w => w.specialty === "anomaly").id
        const aRun = active => calculateInCombatPanel(catalog, {
            agentId: "alice_thymefield", coreSkillLevel: "F", wEngineId: aW, driveDiscs: [],
            combatBuffs: { activeBuffIds: active, runtimeInputs: {} },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...skillsByCat }, events: aliceEv },
        })
        const aAll = aRun([YT_CORE, YT_ADD, YT_C1, YT_C2, YT_C6])
        approx(aAll.inCombat.panel.atk - aAll.outOfCombat.panel.atk, 1200, "Alice gets Y team core 1200 atk")
        approx(aAll.damage.events[0].multipliers.anomalyDamage, 1.26, "Alice gets Y additional + C1 26% anomaly")
        approx(aAll.damage.events[1].multipliers.disorderBaseMultiplierBonus, 3.15, "Alice gets Y C6 +315% disorder multiplier")
    }

    // Scoring parity for linked 4C buffs (whitebox, prepared, legacy, compiled, indexed, dense-if-available) and Top 10.
    {
        const statIds = ["atkPct", "atkFlat", "critRate", "critDmg", "anomalyMastery", "energyRegen"]
        const fourSet = "moonlight_lullaby"
        const twoSet = "hormone_punk"
        const discs = [
            { partition: 1, setId: fourSet, mainStat: { stat: "hpFlat", value: 0 }, subStats: [{ stat: "critRate", value: 12.8 }] },
            { partition: 2, setId: fourSet, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "critDmg", value: 48 }] },
            { partition: 3, setId: fourSet, mainStat: { stat: "defFlat", value: 0 }, subStats: [{ stat: "anomalyMastery", value: 0 }] },
            { partition: 4, setId: fourSet, mainStat: { stat: "atkPct", value: 30 }, subStats: [{ stat: "critRate", value: 0 }] },
            { partition: 5, setId: twoSet, mainStat: { stat: "atkPct", value: 30 }, subStats: [] },
            { partition: 6, setId: twoSet, mainStat: { stat: "energyRegen", value: 60 }, subStats: [{ stat: "anomalyMastery", value: 30 }] },
        ]
        const vals = statIds.map(stat => discs.reduce((sum, d) => sum
            + (d.mainStat?.stat === stat ? d.mainStat.value : 0)
            + (d.subStats ?? []).filter(s => s.stat === stat).reduce((s2, sub) => s2 + sub.value, 0), 0))
        for (const [agentId, cin, active] of [
            ["zhu_yuan", 0, [QT_CORE, QT_ADD, QT_VEIL, QT_C1, QT_C2, QT_C4, `driveDisc4pc:${fourSet}.team`]],
            ["zhu_yuan", 0, [YT_CORE, YT_ADD, YT_C1, YT_C2, `driveDisc4pc:${fourSet}.team`]],
            ["qianxia", 6, [Q_CORE, Q_ADD, Q_VEIL, Q_C6, `driveDisc4pc:${fourSet}.team`]],
            ["youye", 6, [Y_CORE, Y_ADD, Y_C1, Y_C6, `driveDisc4pc:${fourSet}.team`]],
        ]) {
            const events = agentId === "youye"
                ? [
                    { id: "p_u", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: agentId, categoryId: "chain", moveId: "ultimate_surrender_or_prank", rowId: "damage" } },
                    { id: "p_dis", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", damageElement: "fire", elapsedSeconds: 4, count: 1 },
                ]
                : [{ id: "p_u", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: agentId, categoryId: "chain", moveId: agentId === "qianxia" ? "ultimate_smash_everything" : "ultimate_eradication_mode_max", rowId: "damage" } }]
            const payload = {
                agentId, coreSkillLevel: "F", cinemaLevel: cin, wEngineId: catalog.wEngines.find(w => w.relatedAgentId === agentId)?.id,
                combatBuffs: { activeBuffIds: active, runtimeInputs: {} },
                damage: { agentLevel: 60, skillLevelsByCategory: { ...skillsByCat }, events },
            }
            const normal = calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs })
            const truth = normal.damage.totalFinalDamage
            approx(calculateInCombatPanel(catalog, { ...payload, driveDiscs: discs, includeWhiteBox: true }).damage.totalFinalDamage, truth, `${agentId} 4C whitebox parity`)
            const prepared = createInCombatPanelCalculator(catalog, payload)
            approx(prepared.calculate(discs).damage.totalFinalDamage, truth, `${agentId} 4C prepared parity`)
            const summary = new Map(statIds.map((s, i) => [s, vals[i]]))
            const setIds = [fourSet, twoSet], setCounts = [4, 2], sets = new Map([[fourSet, 4], [twoSet, 2]])
            const setIndexById = new Map([[fourSet, 0], [twoSet, 1]])
            approx(prepared.scoreOnlyFromSummaryLegacy(summary, sets).finalDamage, truth, `${agentId} 4C legacy parity`)
            approx(prepared.scoreOnlyFromSummary(summary, sets).finalDamage, truth, `${agentId} 4C compiled parity`)
            approx(prepared.scoreOnlyFromIndexedSummary(vals, statIds, setCounts, setIds, setIndexById).finalDamage, truth, `${agentId} 4C indexed parity`)
            const dense = prepared.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
            if (dense) approx(dense.scoreDense(vals, setCounts).finalDamage, truth, `${agentId} 4C dense parity`)
        }

        await assertExhaustiveShared("4C Qianxia team linked buffs on Zhu Yuan Top10", {
            agentId: "zhu_yuan", coreSkillLevel: "F", cinemaLevel: 0,
            wEngineId: catalog.wEngines.find(w => w.relatedAgentId === "zhu_yuan")?.id,
            combatBuffs: {
                activeBuffIds: [QT_CORE, QT_VEIL, QT_C1, QT_C4, QT_ADD, "driveDisc4pc:zzz_wiki_1907.team"],
                runtimeInputs: { [QT_CORE]: { effects: { effect_d4n8q2lm: { sourceValue: 3499, sourceManual: true, coverage: 0.5 } } } },
            },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...skillsByCat }, events: [{ id: "zy4c", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } }] },
        }, { nodeWorker: true, topN: 10 })

        await assertExhaustiveShared("4C Qianxia self C6 targeted crit + core Top10", {
            agentId: "qianxia", coreSkillLevel: "F", cinemaLevel: 6,
            wEngineId: "zzz_wiki_1826",
            combatBuffs: {
                activeBuffIds: [Q_CORE, Q_ADD, Q_VEIL, Q_C6, "driveDisc4pc:zzz_wiki_1907.team"],
                runtimeInputs: {},
            },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...skillsByCat }, events: [{ id: "qx4c", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "qianxia", categoryId: "chain", moveId: "ultimate_smash_everything", rowId: "damage" } }] },
        }, { nodeWorker: true, topN: 10 })

        await assertExhaustiveShared("4C Youye team core + C1 + C2 on Zhu Yuan Top10", {
            agentId: "zhu_yuan", coreSkillLevel: "F", cinemaLevel: 0,
            wEngineId: catalog.wEngines.find(w => w.relatedAgentId === "zhu_yuan")?.id,
            combatBuffs: {
                activeBuffIds: [YT_CORE, YT_ADD, YT_C1, YT_C2, "driveDisc4pc:zzz_wiki_1907.team"],
                runtimeInputs: { [YT_ADD]: { effects: { youye_additional_anomaly_damage_bonus: { sourceValue: 150, sourceManual: true }, youye_additional_disorder_damage_bonus: { sourceValue: 150, sourceManual: true } } } },
            },
            damage: { agentLevel: 60, skillLevelsByCategory: { ...skillsByCat }, events: [
                { id: "zy4cy", kind: "direct", count: 1, stunned: true, critMode: "expected", skillRef: { agentSkillId: "zhu_yuan", categoryId: "chain", moveId: "ultimate_eradication_mode_max", rowId: "damage" } },
                { id: "zy4cy_dis", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", damageElement: "fire", elapsedSeconds: 4, count: 1 },
            ] },
        }, { nodeWorker: true, topN: 10 })
    }
}

const agentsFileBytes = Buffer.byteLength(readFileSync(new URL("../data/agents.json", import.meta.url)))
assert.ok(agentsFileBytes < 1024 * 1024 - 32 * 1024, `agents.json keeps >32 KiB margin below 1 MiB (actual ${agentsFileBytes})`)

console.log("Shared mechanism tests passed: Robin/yaojiayin/zhao + 4A Lucy/Lucia + 4B Soukaku/Pan/Caesar + 4C Qianxia/Youye single-source & ID preservation, raw/expanded idempotent projection, cleaners & maintenance validation negatives (incl. followBuffCoverage & modifierIds), cross-catalog reverse-reference issues, Robin beat & Astra C2 parameter-modifier & Aria scaling, legacy dual-input conflict/zero/derived migration, Zhao C2 teamValue/cohesion & inline ether veil split, Lucy C4 & Pan C1 followBuffCoverage, Soukaku/Pan/Caesar & Qianxia/Youye core scaling boundaries, Qianxia C6 targeted guaranteed-crit non-pollution & exact partial-coverage min(p,q) overlap fixture, Youye AM out-of-combat 171.12 vs 201.12 boundary, anomaly/release/disorder/direct domain separation, C1 modifiers & C6 layers, anti-double-dip, custom panel/whitebox/scalar/prepared/legacy/compiled/indexed/dense parity, exhaustive sync/browser/Node Worker Top 10 optimizer parity")
