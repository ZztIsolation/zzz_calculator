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
assert.equal(sharedMechanisms.length, 2)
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
    assertScoringParity(catalog, robinL16Payload, { expectDense: false, label: "self L16" })
    assertScoringParity(browserCatalog, robinL16Payload, { expectDense: false, label: "wire-normalized self L16" })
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

assert.deepEqual(astraRaw.combatBuffs.sharedMechanisms.map(item => item.id), ["core_andante_atk", "core_andante_c2", "aria_buff"])
assert.deepEqual(zhaoRaw.combatBuffs.sharedMechanisms.map(item => item.id), ["cohesion", "cinema2_heal_atk"])
assert.deepEqual(astraRaw.combatBuffs.corePassive.mechanismRef, { mechanismId: "core_andante_atk" })
assert.deepEqual(astraRaw.combatBuffs.corePassive.effects, [])
assert.deepEqual(astraRaw.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 2).effects, [])
assert.equal(astraRaw.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 2).buffModifiers.length, 0)
assert.equal(zhaoRaw.combatBuffs.additionalAbility.mechanismRef.mechanismId, "cohesion")
assert.equal(zhaoRaw.combatBuffs.cinemaBuffs.find(item => item.cinemaLevel === 2).mechanismRef.mechanismId, "cinema2_heal_atk")
assert.deepEqual(zhaoRaw.combatBuffs.skillBuffs, [])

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
}, { expectDense: false, checkFixedScalar: true, label: "Astra self C2+Aria L14 coverage 0.6" })
const astraSelfWireBase = astraSelfInput({ c2: true, aria: true, specialLevel: 16, coverage: 0.5 })
assertFullParity(browserCatalog, {
    ...astraSelfWireBase,
    driveDiscs: discs,
    damage: { ...astraSelfWireBase.damage, events: [astraUltEvent] },
}, { expectDense: false, label: "wire-normalized Astra self C2 L16" })
assertFullParity(catalog, { ...zyAstraTeamInput({ sourceValue: 2800, coreCov: 0.75, yaoCinema: 5, aria: true, ariaDmgCov: 0.6, ariaCrCov: 0.8 }), driveDiscs: discs, damage: { ...zyAstraTeamInput().damage, events: [zyEvent] } }, { expectDense: true, label: "Astra teammate C5 core+C2+Aria" })
assertFullParity(browserCatalog, { ...zyAstraTeamInput({ sourceValue: 3100, coreCov: 0.5, yaoCinema: 3, aria: true }), driveDiscs: discs, damage: { ...zyAstraTeamInput().damage, events: [zyEvent] } }, { expectDense: true, label: "wire-normalized Astra teammate C3" })
assertFullParity(catalog, { ...zyZhaoTeamInput({ hp: 25000, cohCov: 0.7, c2Cov: 0.5 }), driveDiscs: discs, damage: { ...zyZhaoTeamInput().damage, events: [zyEvent] } }, { expectDense: true, label: "Zhao teammate linked cohesion + C2" })
assertFullParity(catalog, { ...zhaoSelfBuffInput({ c2: true, c2Cov: 0.5, coh: true }), driveDiscs: discs, damage: { ...zhaoSelfBuffInput().damage, events: [zhaoUltEvent] } }, { expectDense: false, checkFixedScalar: true, label: "Zhao self linked C2+cohesion" })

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
    assertFullParity(catalog, lucySelfParity, { expectDense: false, label: "4A Lucy self linked L12 half cheer + C4" })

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

console.log("Shared mechanism tests passed: Robin/yaojiayin/zhao + 4A Lucy/Lucia single-source & ID preservation, raw/expanded idempotent projection, cleaners & maintenance validation negatives (incl. followBuffCoverage), cross-catalog reverse-reference issues, Robin beat & Astra C2 parameter-modifier & Aria scaling, legacy dual-input conflict/zero/derived migration, Zhao C2 teamValue/cohesion & inline ether veil split, Lucy C4 followBuffCoverage (off/0/50/100% & cheer switch) and L1-16 cheer scaling, Lucia darkbreaker tiers & unlinked C2 scope, custom panel/whitebox/scalar/prepared/legacy/compiled/indexed/dense/fixed-set parity, exhaustive sync/browser/Node Worker Top 5/Top 10 optimizer parity")
