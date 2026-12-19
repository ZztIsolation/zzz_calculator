import assert from "node:assert/strict"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { createInCombatPanelCalculator, loadCalculatorContext } from "../backend/calculator.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const catalog = await loadCalculatorContext(rootDir)

const statIds = [
    "hpFlat",
    "hpPct",
    "atkFlat",
    "defFlat",
    "atkPct",
    "critRate",
    "critDmg",
    "lacerationDmg",
    "dmgBonus",
    "iceDmg",
    "etherDmg",
    "physicalDmg",
    "anomalyProficiency",
    "anomalyMastery",
    "penRatio",
    "penFlat",
    "energyRegen",
    "allResIgnore",
]
const setIds = [
    "branch_blade_song",
    "polar_metal",
    "woodpecker_electro",
    "hormone_punk",
    "phaethons_melody",
    "zzz_wiki_2121",
    "chaos_jazz",
    "zzz_wiki_2074",
]
const setIndexById = new Map(setIds.map((id, index) => [id, index]))

function lcg(seed) {
    let state = seed >>> 0
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0
        return state / 0x100000000
    }
}

function statProbe(seed) {
    const random = lcg(seed)
    const statValues = new Float64Array(statIds.length)
    for (let index = 0; index < statIds.length; index += 1) {
        const roll = random()
        if (roll < 0.35) {
            continue
        }
        const stat = statIds[index]
        statValues[index] = stat.endsWith("Flat") || stat === "anomalyProficiency" || stat === "anomalyMastery" || stat === "penFlat"
            ? Math.round(random() * 240)
            : Number((random() * 40).toFixed(6))
    }
    const setCountValues = new Int16Array(setIds.length)
    for (let slot = 0; slot < 6; slot += 1) {
        setCountValues[Math.floor(random() * setIds.length)] += 1
    }
    return { statValues, setCountValues }
}

function valuesToMap(values, ids) {
    const result = new Map()
    values.forEach((value, index) => {
        if (Number(value) !== 0) {
            result.set(ids[index], Number(value))
        }
    })
    return result
}

function approx(actual, expected, label) {
    const left = Number(actual ?? 0)
    const right = Number(expected ?? 0)
    const delta = Math.abs(left - right)
    assert.ok(delta <= 1e-8 * Math.max(1, Math.abs(left), Math.abs(right)), `${label}: expected ${right}, got ${left}`)
}

function compareDense(label, input, seeds = 64) {
    const calculator = createInCombatPanelCalculator(catalog, input)
    const denseTarget = calculator.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    assert.ok(denseTarget, `${label} should compile dense panel score target`)
    const panelStatIndexById = new Map(denseTarget.panelStatIds.map((key, index) => [key, index]))

    for (let seed = 1; seed <= seeds; seed += 1) {
        const { statValues, setCountValues } = statProbe(seed)
        const statTotals = valuesToMap(statValues, statIds)
        const setCounts = valuesToMap(setCountValues, setIds)
        const mapSummary = calculator.scoreOnlyFromSummary(statTotals, setCounts)
        const denseSummary = denseTarget.scoreDense(statValues, setCountValues)
        for (const key of ["hp", "atk", "def", "critRate", "critDmg", "lacerationDmg", "anomalyProficiency", "anomalyMastery", "penRatio", "allResIgnore", "iceDmg", "sheerForce", "sheerForceFlat"]) {
            approx(denseSummary.panel[key], mapSummary.panel[key], `${label} seed ${seed} panel.${key}`)
            approx(
                denseSummary.outOfCombatPanelValues[panelStatIndexById.get(key)],
                mapSummary.outOfCombatPanel[key],
                `${label} seed ${seed} outOfCombatPanel.${key}`,
            )
        }
        approx(denseSummary.finalDamage, mapSummary.finalDamage, `${label} seed ${seed} finalDamage`)
        const fixedTarget = denseTarget.compileForSetCounts(setCountValues)
        const fixedSummary = fixedTarget.scoreScalar(statValues)
        for (const key of ["atk", "anomalyProficiency", "critRate", "critDmg", "lacerationDmg"]) {
            approx(
                fixedSummary.outOfCombatPanelValues[panelStatIndexById.get(key)],
                mapSummary.outOfCombatPanel[key],
                `${label} seed ${seed} fixed outOfCombatPanel.${key}`,
            )
        }
        assert.equal(typeof fixedTarget.scoreObjectiveScalar, "function", `${label} should compile objective scalar target`)
        const objectiveSummary = fixedTarget.scoreObjectiveScalar(statValues)
        approx(objectiveSummary.finalDamage, denseSummary.finalDamage, `${label} seed ${seed} objective finalDamage`)
        const selectedValues = Float64Array.from(statValues, value => value / 2)
        const suffixValues = Float64Array.from(statValues, value => value / 2)
        const combinedSummary = fixedTarget.scoreCombinedScalar(selectedValues, null, suffixValues, null)
        approx(combinedSummary.finalDamage, denseSummary.finalDamage, `${label} seed ${seed} combined finalDamage`)
    }
}

const miyabi = catalog.agentsMap.get("hoshimi_miyabi")
compareDense("miyabi-custom", {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["driveDisc4pc:branch_blade_song.self"],
    },
    damage: miyabi.defaultCalculationConfig,
})

compareDense("miyabi-current-skill-level", {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: [] },
    damage: {
        skillLevelsByCategory: { basic: 1 },
        events: [{
            id: "current-basic",
            kind: "direct",
            critMode: "expected",
            skillRef: {
                agentSkillId: "hoshimi_miyabi",
                categoryId: "basic",
                moveId: "frost_moon",
                rowId: "charge_3",
                level: 12,
            },
        }],
    },
}, 24)

compareDense("miyabi-mixed-event-stun", {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["driveDisc4pc:branch_blade_song.self"],
    },
    damage: {
        ...miyabi.defaultCalculationConfig,
        events: miyabi.defaultCalculationConfig.events.map((event, index) => ({
            ...event,
            stunned: index % 2 === 0,
        })),
        target: { stunMultiplierPercent: 175 },
    },
}, 24)

compareDense("miyabi-targeted-crit-dmg", {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: ["field.defense_v5.v3_0.p3.lingdu_xingdong"] },
    damage: {
        events: [
            {
                id: "lingdu-basic",
                kind: "direct",
                critMode: "expected",
                skillRef: {
                    agentSkillId: "hoshimi_miyabi",
                    categoryId: "basic",
                    moveId: "frost_moon",
                    rowId: "charge_3",
                    level: 12,
                },
            },
            {
                id: "lingdu-ultimate",
                kind: "direct",
                critMode: "expected",
                skillRef: {
                    agentSkillId: "hoshimi_miyabi",
                    categoryId: "chain",
                    moveId: "ultimate_lingering_snow",
                    rowId: "damage",
                    level: 12,
                },
            },
        ],
    },
}, 24)

compareDense("ye-shunguang-curtain-cap", {
    agentId: "ye_shunguang",
    coreSkillLevel: "F",
    wEngineId: catalog.examples.yeShunguang.input.wEngineId,
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["agent:ye_shunguang.corePassive", "agent:ye_shunguang.cinema.4"],
    },
    damage: {
        events: [{
            id: "ye-return-dust-curtain",
            kind: "direct",
            critMode: "expected",
            stunned: false,
            skillRef: {
                agentSkillId: "ye_shunguang",
                categoryId: "special",
                moveId: "ex_clarity_return_dust",
                rowId: "damage",
                level: 12,
            },
        }],
        target: { stunMultiplierPercent: 350 },
    },
}, 24)

compareDense("direct", {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: [] },
    damage: {
        events: [
            {
                id: "direct",
                kind: "direct",
                skillMultiplier: 12.5,
                critMode: "expected",
                damageElement: "ice",
            },
        ],
        target: {
            stunned: true,
            stunMultiplierPercent: 150,
        },
    },
})

compareDense("attribute-anomaly", {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: [] },
    damage: {
        events: [
            {
                id: "shatter",
                kind: "anomaly",
                settlementType: "attribute",
                anomalyEffect: "shatter",
                count: 2,
            },
        ],
        target: {
            stunned: true,
            stunMultiplierPercent: 150,
        },
    },
})

compareDense("attribute-anomaly-settlement-wildcard", {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: ["jane_doe.cinema_4_anomaly_damage"] },
    damage: {
        events: [
            {
                id: "shatter",
                kind: "anomaly",
                settlementType: "attribute",
                anomalyEffect: "shatter",
                count: 2,
            },
        ],
        target: {
            stunned: true,
            stunMultiplierPercent: 150,
        },
    },
}, 24)

const aria = catalog.agentsMap.get("aria")
compareDense("release-settlement-wildcard", {
    agentId: "aria",
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_1883",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["agent:aria.corePassive", "agent:aria.cinema.1"],
    },
    damage: aria.defaultCalculationConfig,
}, 24)

const alice = catalog.agentsMap.get("alice_thymefield")
const aliceInput = {
    agentId: "alice_thymefield",
    coreSkillLevel: "F",
    wEngineId: "tenfold_starforge",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: ["agent:alice_thymefield.additionalAbility"] },
    damage: alice.defaultCalculationConfig,
}
compareDense("alice-anomaly-mastery", aliceInput)
const aliceCalculator = createInCombatPanelCalculator(catalog, aliceInput)
const aliceDenseTarget = aliceCalculator.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
const aliceStatValues = new Float64Array(statIds.length)
aliceStatValues[statIds.indexOf("anomalyMastery")] = 30
const aliceSetCountValues = new Int16Array(setIds.length)
aliceSetCountValues[setIds.indexOf("phaethons_melody")] = 2
const aliceDenseSummary = aliceDenseTarget.scoreDense(aliceStatValues, aliceSetCountValues)
const aliceMapSummary = aliceCalculator.scoreOnlyFromSummary(
    new Map([["anomalyMastery", 30]]),
    new Map([["phaethons_melody", 2]]),
)
for (const result of [aliceDenseSummary, aliceMapSummary]) {
    approx(result.panel.anomalyMastery, 195.96, "Alice compiled mastery should preserve exact percentage scaling")
    approx(result.panel.anomalyProficiency, 206, "Alice compiled proficiency should use game-rounded mastery conversion")
}

compareDense("buff-modifier-source", {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: [
            "youye.additional_ability.anomaly_damage_bonus",
            "youye.cinema_1.amplify_additional_ability",
        ],
    },
    damage: {
        events: [
            {
                id: "shatter",
                kind: "anomaly",
                settlementType: "attribute",
                anomalyEffect: "shatter",
                count: 2,
            },
            {
                id: "frozen-disorder",
                kind: "anomaly",
                settlementType: "disorder",
                previousAnomalyEffect: "frozen",
                durationSeconds: 10,
                elapsedSeconds: 0,
                count: 1,
            },
        ],
    },
})

compareDense("jane-extended-flinch-disorder", {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: ["jane_doe.core_insight"],
    },
    damage: {
        events: [
            {
                id: "flinch-disorder",
                kind: "anomaly",
                settlementType: "disorder",
                anomalyEffect: "flinch",
                elapsedSeconds: 12,
                count: 1,
            },
            {
                id: "assault",
                kind: "anomaly",
                settlementType: "attribute",
                anomalyEffect: "assault",
                count: 1,
            },
        ],
    },
})

compareDense("sheer", {
    agentId: "yixuan",
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_1342",
    wEngineModificationLevel: 1,
    combatBuffs: { activeBuffIds: [] },
    damage: {
        events: [
            {
                id: "sheer",
                kind: "sheer",
                skillMultiplier: 12,
                critMode: "expected",
                damageElement: "ether",
            },
        ],
        target: {
            stunned: true,
            stunMultiplierPercent: 150,
        },
    },
})

compareDense("element-scoped-direct-modifiers", {
    agentId: "hoshimi_miyabi",
    coreSkillLevel: "F",
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: [],
        manualEffects: [{
            id: "element-scoped-direct",
            effects: [
                { id: "ice-crit-dmg", type: "fixed", target: { kind: "default" }, stat: "iceCritDmg", mode: "flat", value: 25 },
                { id: "ice-def-ignore", type: "fixed", target: { kind: "default" }, stat: "iceDefIgnore", mode: "flat", value: 15 },
                { id: "all-res-ignore", type: "fixed", target: { kind: "default" }, stat: "allResIgnore", mode: "flat", value: 10 },
            ],
        }],
    },
    damage: {
        events: [
            { id: "ice", kind: "direct", skillMultiplier: 12.5, critMode: "expected", damageElement: "ice" },
            { id: "fire", kind: "direct", skillMultiplier: 8, critMode: "crit", damageElement: "fire" },
        ],
        target: { stunned: true, stunMultiplierPercent: 150 },
    },
})

compareDense("element-scoped-sheer-crit", {
    agentId: "yixuan",
    coreSkillLevel: "F",
    wEngineId: "zzz_wiki_1342",
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: [],
        manualEffects: [{
            id: "element-scoped-sheer",
            effects: [{ id: "ether-crit-dmg", type: "fixed", target: { kind: "default" }, stat: "etherCritDmg", mode: "flat", value: 30 }],
        }],
    },
    damage: {
        events: [
            { id: "ether", kind: "sheer", skillMultiplier: 12, critMode: "expected", damageElement: "ether" },
            { id: "physical", kind: "sheer", skillMultiplier: 9, critMode: "crit", damageElement: "physical" },
        ],
        target: { stunned: true, stunMultiplierPercent: 150 },
    },
})

function defaultDamageFor(agentId, cinemaLevel = 0, potentialLevel = 0) {
    const agent = catalog.agentsMap.get(agentId)
    const resolved = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinemaLevel, potentialLevel)
    return {
        agentLevel: 60,
        mode: resolved?.mode ?? "custom",
        selectedEventId: resolved?.selectedEventId ?? resolved?.events?.[0]?.id,
        events: resolved?.events ?? [],
        target: { presetId: "deadly_assault" },
    }
}

// Burnice C0P0 (skill-targeted dynamic dmgBonus must not double-count into global panel)
// and C6P6 (P2-P6 initial energy formula must compile into dense + objective scalar).
for (const [label, cinemaLevel, potentialLevel] of [
    ["burnice-c0p0-skill-target-dynamic", 0, 0],
    ["burnice-c6p6-potential-energy", 6, 6],
]) {
    const burnice = catalog.agentsMap.get("burnice_white")
    const wEngine = catalog.wEngines.find(w => w.relatedAgentId === "burnice_white")
    const activeBuffIds = [
        "agent:burnice_white.corePassive",
        "agent:burnice_white.additionalAbility",
        ...(burnice.combatBuffs?.cinemaBuffs ?? [])
            .filter(c => Number(c.cinemaLevel ?? c.level ?? 0) <= cinemaLevel)
            .map(c => `agent:burnice_white.cinema.${c.id ?? c.cinemaLevel}`),
        `wEngine:${wEngine.id}.self`,
        "driveDisc4pc:chaos_jazz.self",
    ]
    compareDense(label, {
        agentId: "burnice_white",
        coreSkillLevel: "F",
        cinemaLevel,
        potentialLevel,
        wEngineId: wEngine.id,
        wEngineModificationLevel: 1,
        combatBuffs: { activeBuffIds },
        damage: defaultDamageFor("burnice_white", cinemaLevel, potentialLevel),
    }, 24)
}

// Velina C6 release: inherited windResIgnore & teammate buffs must match across all scoring paths
// and enable releaseIntervalBound.
{
    const velina = catalog.agentsMap.get("velina")
    const wEngine = catalog.wEngines.find(w => w.relatedAgentId === "velina")
    const velinaInput = {
        agentId: "velina",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        wEngineId: wEngine.id,
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [
                "agent:velina.corePassive",
                "agent:velina.additionalAbility",
                ...(velina.combatBuffs?.cinemaBuffs ?? []).map(c => `agent:velina.cinema.${c.id ?? c.cinemaLevel}`),
                `wEngine:${wEngine.id}.self`,
                "driveDisc4pc:zzz_wiki_2074.self",
            ],
        },
        damage: {
            agentLevel: 60,
            mode: "anomaly",
            selectedEventId: "rel",
            events: [{
                id: "rel",
                kind: "anomaly",
                settlementType: "release",
                anomalyEffect: "wind_corrosion",
                releaseSource: "broad_vortex",
                count: 1,
                stunned: true,
            }],
            target: { presetId: "deadly_assault" },
        },
    }
    compareDense("velina-c6-release-inherited-modifiers", velinaInput, 24)
    const calc = createInCombatPanelCalculator(catalog, velinaInput)
    const dense = calc.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    const fixed = dense.compileForSetCounts(Int16Array.from(setIds, id => (id === "zzz_wiki_2074" ? 4 : id === "hormone_punk" ? 2 : 0)))
    assert.equal(fixed.releaseIntervalBound, true, "Velina C6 release should enable releaseIntervalBound")
}

// Nangongyu C6 corePassive (anomalyMastery -> impactFlat) must compile dense + objective scalar + releaseIntervalBound.
{
    const nangongyu = catalog.agentsMap.get("nangongyu")
    const wEngine = catalog.wEngines.find(w => w.relatedAgentId === "nangongyu")
    const nangongyuInput = {
        agentId: "nangongyu",
        coreSkillLevel: "F",
        cinemaLevel: 6,
        wEngineId: wEngine.id,
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [
                "agent:nangongyu.corePassive",
                "agent:nangongyu.additionalAbility",
                ...(nangongyu.combatBuffs?.cinemaBuffs ?? []).map(c => `agent:nangongyu.cinema.${c.id ?? c.cinemaLevel}`),
                `wEngine:${wEngine.id}.self`,
                "driveDisc4pc:phaethons_melody.self",
            ],
        },
        damage: defaultDamageFor("nangongyu", 6, 0),
    }
    compareDense("nangongyu-c6-mastery-to-impact", nangongyuInput, 24)
    const calc = createInCombatPanelCalculator(catalog, nangongyuInput)
    const dense = calc.compileDensePanelScoreTarget({ statIds, setIds, setIndexById })
    const fixed = dense.compileForSetCounts(Int16Array.from(setIds, id => (id === "phaethons_melody" ? 4 : id === "hormone_punk" ? 2 : 0)))
    assert.equal(fixed.releaseIntervalBound, true, "Nangongyu C6 release should enable releaseIntervalBound")
}

// Armorer agents wearing Thorny Rose (conditional outOfCombatStat.min), dynamic in-combat formula agents,
// and Luminescence (Remielle Dan) must all compile objective scalar with exact parity.
for (const [label, agentId, fourSetId] of [
    ["claret-thorny-rose", "claret", "zzz_wiki_2121"],
    ["sunbringer-thorny-rose", "sunbringer", "zzz_wiki_2121"],
    ["jane-doe-incombat-formula", "jane_doe", "hormone_punk"],
    ["evelyn-incombat-formula", "evelyn_chevalier", "woodpecker_electro"],
    ["severian-incombat-formula", "severian_lowell", "woodpecker_electro"],
    ["remielle-dan-luminescence", "remielle_dan", "phaethons_melody"],
]) {
    const agent = catalog.agentsMap.get(agentId)
    const wEngine = catalog.wEngines.find(w => w.relatedAgentId === agentId) ?? catalog.wEngines[0]
    compareDense(label, {
        agentId,
        coreSkillLevel: "F",
        cinemaLevel: 0,
        wEngineId: wEngine.id,
        wEngineModificationLevel: 1,
        combatBuffs: {
            activeBuffIds: [
                ...(agent.combatBuffs?.corePassive ? [`agent:${agentId}.corePassive`] : []),
                ...(agent.combatBuffs?.additionalAbility ? [`agent:${agentId}.additionalAbility`] : []),
                `wEngine:${wEngine.id}.self`,
                `driveDisc4pc:${fourSetId}.self`,
            ],
        },
        damage: defaultDamageFor(agentId, 0, 0),
    }, 16)
}

// Non-monotonic outOfCombatStat.max requirement must mark safeForSuperBound = false.
{
    const calc = createInCombatPanelCalculator(catalog, {
        agentId: "anby_demara",
        coreSkillLevel: "F",
        wEngineId: catalog.wEngines[0].id,
        combatBuffs: {
            activeBuffIds: [],
            manualEffects: [{
                id: "non-monotonic-atk-cap",
                effects: [{
                    id: "low-atk-bonus",
                    type: "fixed",
                    target: { kind: "default" },
                    stat: "dmgBonus",
                    mode: "pct",
                    value: 50,
                    requirement: { outOfCombatStat: { stat: "atk", max: 2200 } },
                }],
            }],
        },
        damage: defaultDamageFor("anby_demara", 0, 0),
    })
    assert.equal(calc.optimizerStatMetadata().safeForSuperBound, false, "outOfCombatStat.max must disable safeForSuperBound")
}

const disorderStunFloorManualEffect = {
    id: "disorder-stun-floor-35",
    effects: [{
        id: "disorder-stun-floor-rule",
        type: "fixed",
        target: { kind: "anomaly", settlementType: "disorder" },
        stat: "stunDmgMultiplierBonusFloorAlways",
        mode: "flat",
        value: 35,
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
    }],
}

compareDense("disorder-stun-floor-unstunned", {
    agentId: "burnice_white",
    coreSkillLevel: "F",
    wEngineId: catalog.agentsMap.get("burnice_white")?.recommendedWEngineId ?? catalog.wEngines[0].id,
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: [],
        manualEffects: [disorderStunFloorManualEffect],
    },
    damage: {
        events: [{
            id: "floor-disorder-unstunned",
            kind: "anomaly",
            settlementType: "disorder",
            anomalyEffect: "burn",
            elapsedSeconds: 0,
            count: 1,
            stunned: false,
            critMode: "expected",
        }],
        target: { stunMultiplierPercent: 150 },
    },
}, 24)

compareDense("disorder-stun-floor-stunned-120", {
    agentId: "burnice_white",
    coreSkillLevel: "F",
    wEngineId: catalog.agentsMap.get("burnice_white")?.recommendedWEngineId ?? catalog.wEngines[0].id,
    wEngineModificationLevel: 1,
    combatBuffs: {
        activeBuffIds: [],
        manualEffects: [disorderStunFloorManualEffect],
    },
    damage: {
        events: [{
            id: "floor-disorder-stunned-120",
            kind: "anomaly",
            settlementType: "disorder",
            anomalyEffect: "burn",
            elapsedSeconds: 0,
            count: 1,
            stunned: true,
            critMode: "expected",
        }],
        target: { stunMultiplierPercent: 120 },
    },
}, 24)

// Core-skill nodes that add a FLAT BASE Energy Regen ({ stat: "energyRegen", mode: "flat", target: "base" },
// Nanoka prop 30501 "+0.12/s") must add to the base before Energy Regen % multiplies it:
// panel ER = (1.20 + 0.12 * n) * (1 + ER%). Expected values below are hand-computed, never read back
// from the calculator, and every calculation path must agree.
{
    const { calculateInCombatPanel, calculateOutOfCombatPanel } = await import("../backend/calculator.js")
    const { resolvePreparedPanelBaseContext } = await import("../core/calculator-core.js")
    const plainWEngineId = "zzz_wiki_841" // advanced stat is not Energy Regen
    assert.notEqual(catalog.wEnginesMap.get(plainWEngineId)?.level60?.advancedStat?.stat, "energyRegen")

    // Minimal fixture agent: level60 ER 120 (= 1.20/s); A/C/E +12 base ER (= +0.12/s); B/D/F +25 base ATK.
    const template = catalog.agentsMap.get("burnice_white")
    const fixtureAgent = {
        ...template,
        id: "base_er_fixture",
        level60: { ...template.level60, energyRegen: 120 },
        coreSkill: {
            defaultLevel: "F",
            levels: ["A", "B", "C", "D", "E", "F"].map((level, index) => ({
                level,
                stats: [index % 2 === 0
                    ? { stat: "energyRegen", value: 12, mode: "flat", target: "base" }
                    : { stat: "atkBase", value: 25, mode: "flat", target: "base" }],
            })),
        },
    }
    const fixtureCatalog = {
        ...catalog,
        agents: [...catalog.agents, fixtureAgent],
        agentsMap: new Map([...catalog.agentsMap, [fixtureAgent.id, fixtureAgent]]),
    }
    const fixtureInput = (coreSkillLevel, driveDiscs = []) => ({
        agentId: fixtureAgent.id,
        coreSkillLevel,
        wEngineId: plainWEngineId,
        wEngineModificationLevel: 1,
        driveDiscs,
    })
    const erDisc = { id: "er6", setId: "none", partition: 6, rarity: "S", level: 15, mainStat: { stat: "energyRegen", value: 60 }, subStats: [] }

    // none 1.20; A/B 1.20 + 0.12 = 1.32; C/D 1.20 + 0.24 = 1.44; E/F 1.20 + 0.36 = 1.56.
    for (const [level, expected] of [["none", 1.2], ["A", 1.32], ["B", 1.32], ["C", 1.44], ["D", 1.44], ["E", 1.56], ["F", 1.56]]) {
        const scalar = calculateOutOfCombatPanel(fixtureCatalog, fixtureInput(level))
        approx(scalar.panel.energyRegen, expected, `base ER fixture ${level} panel`)
        approx(scalar.breakdown.baseEnergyRegen.coreSkill, expected - 1.2, `base ER fixture ${level} core breakdown`)
        approx(resolvePreparedPanelBaseContext(fixtureCatalog, fixtureInput(level)).basePanelStats.energyRegen, expected, `base ER fixture ${level} custom-panel base`)
    }
    // Slot-6 60% ER disc at core F: (1.20 + 0.36) * (1 + 0.60) = 1.56 * 1.6 = 2.496 (pooling 30% + 60% would give 2.28).
    const withDisc = calculateOutOfCombatPanel(fixtureCatalog, fixtureInput("F", [erDisc]))
    approx(withDisc.panel.energyRegen, 2.496, "base ER fixture F + 60% ER disc")
    approx(withDisc.breakdown.energyRegenPanel.energyRegenFromPct, 1.56 * 0.6, "base ER fixture % part")
    // Core-node applied effects report the base addition in /s (0.12), not as a percent bonus.
    const coreA = withDisc.appliedEffects.find(effect => effect.key === "base_er_fixture.coreSkill.A")
    assert.deepEqual(coreA.stats, [{ stat: "energyRegen", value: 0.12, mode: "flat", target: "base" }])
    // The legacy pct-on-panel form keeps its meaning: 10% of the 1.20 base, pooled with disc ER%.
    const pctFixture = {
        ...fixtureAgent,
        id: "pct_er_fixture",
        coreSkill: { defaultLevel: "A", levels: [{ level: "A", stats: [{ stat: "energyRegen", value: 10, mode: "pct", target: "panel" }] }] },
    }
    const pctCatalog = { ...fixtureCatalog, agents: [...fixtureCatalog.agents, pctFixture], agentsMap: new Map([...fixtureCatalog.agentsMap, [pctFixture.id, pctFixture]]) }
    approx(calculateOutOfCombatPanel(pctCatalog, { ...fixtureInput("A", [erDisc]), agentId: pctFixture.id }).panel.energyRegen, 1.2 * (1 + 0.1 + 0.6), "legacy pct-on-panel core ER")

    // Real catalog: every agent with base-ER core nodes reaches 1.56 at core F without ER% sources.
    for (const agentId of ["burnice_white", "nicole", "soukaku", "lucy"]) {
        if (!catalog.agentsMap.has(agentId)) continue
        approx(calculateOutOfCombatPanel(catalog, { ...fixtureInput("F"), agentId }).panel.energyRegen, 1.56, `${agentId} core F ER`)
    }

    // Path parity where ER only reaches damage through the panel: Burnice P6 potential reads initial ER.
    // ER 2.496 -> floor((2.496 - 1.8) * 10 + 0.0001) = 6 steps -> Mastery 118 + 6 * 2.5 = 133, DMG +6 * 2% = 12%.
    const burnInput = {
        agentId: "burnice_white",
        coreSkillLevel: "F",
        cinemaLevel: 0,
        potentialLevel: 6,
        wEngineId: plainWEngineId,
        wEngineModificationLevel: 1,
        driveDiscs: [erDisc],
        combatBuffs: { activeBuffIds: ["agent:burnice_white.corePassive"] },
        damage: {
            mode: "single",
            agentLevel: 60,
            selectedEventId: "burn",
            events: [{ id: "burn", kind: "anomaly", settlementType: "attribute", anomalyEffect: "burn", count: 1, stunned: true, critMode: "expected" }],
        },
        settings: {},
    }
    const full = calculateInCombatPanel(catalog, burnInput)
    approx(full.outOfCombat.panel.energyRegen, 2.496, "scalar full ER")
    approx(full.inCombat.panel.anomalyMastery, 133, "scalar full P6 Mastery")
    approx(full.inCombat.panel.dmgBonus, 0.12, "scalar full P6 DMG")
    const prepared = createInCombatPanelCalculator(catalog, { ...burnInput, driveDiscs: [] })
    const preparedFull = prepared.calculate([erDisc])
    approx(preparedFull.outOfCombat.panel.energyRegen, 2.496, "prepared calculate ER")
    approx(preparedFull.damage.finalDamage, full.damage.finalDamage, "prepared calculate damage")
    const erStatIds = ["energyRegen"]
    const erSetIds = ["none"]
    const erSetIndex = new Map([["none", 0]])
    const erValues = Float64Array.from([60])
    const erSetCounts = Int16Array.from([0])
    for (const [label, score] of [
        ["legacy summary", prepared.scoreOnlyFromSummaryLegacy(new Map([["energyRegen", 60]]), new Map())],
        ["compiled summary", prepared.scoreOnlyFromSummary(new Map([["energyRegen", 60]]), new Map())],
        ["indexed summary", prepared.scoreOnlyFromIndexedSummary(erValues, erStatIds, erSetCounts, erSetIds, erSetIndex)],
    ]) {
        approx(score.outOfCombatPanel.energyRegen, 2.496, `${label} ER`)
        approx(score.panel.anomalyMastery, 133, `${label} Mastery`)
        approx(score.finalDamage, full.damage.finalDamage, `${label} damage`)
    }
    const erDense = prepared.compileDensePanelScoreTarget({ statIds: erStatIds, setIds: erSetIds, setIndexById: erSetIndex })
    const erPanelIndex = erDense.panelStatIds.indexOf("energyRegen")
    const denseScore = erDense.scoreDense(erValues, erSetCounts)
    approx(denseScore.outOfCombatPanelValues[erPanelIndex], 2.496, "dense ER")
    approx(denseScore.finalDamage, full.damage.finalDamage, "dense damage")
    const fixedScore = erDense.compileForSetCounts(erSetCounts).scoreObjectiveScalar(erValues)
    approx(fixedScore.panelValues[erPanelIndex], 2.496, "fixed-set ER")
    approx(fixedScore.panelValues[erDense.panelStatIds.indexOf("anomalyMastery")], 133, "fixed-set Mastery")
    approx(fixedScore.finalDamage, full.damage.finalDamage, "fixed-set damage")
}

console.log("compiled panel score tests passed")
