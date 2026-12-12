import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { calculateInCombatPanel, loadCalculatorContext } from "../backend/calculator.js"
import { expandCalculationEvents } from "../core/calculationSkillGroups.js"
import { resolveDefaultCalculationConfig } from "../core/defaultCalculationConfig.js"

const readCatalog = name => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"))
const agent = readCatalog("agents").agents.find(entry => entry.id === "sunbringer")
const skills = readCatalog("agent_skills").agentSkills.find(entry => entry.agentId === "sunbringer")
assert.ok(agent?.defaultCalculationConfig, "挽昼应有管理员默认轴")
assert.ok(skills, "挽昼应有技能表")

function rotation(cinema) {
    const config = resolveDefaultCalculationConfig(agent.defaultCalculationConfig, cinema)
    return expandCalculationEvents(config.events, agent, { strict: true }).events
}

for (let cinema = 0; cinema <= 6; cinema++) {
    const events = rotation(cinema)
    const openingRelease = cinema === 6 ? "1601021" : "1601012"
    assert.deepEqual(events.map(event => event.skillRef.moveId.slice(5)), [
        "1601004", "1601009", openingRelease, "1601018", "1601001",
        "1601004", "1601009", "1601020", "1601021",
    ])
    assert.deepEqual(events.map(event => event.count), [1, 1, 1, 1, 3, 1, 1, 1, 1])
    assert.equal(events[4].skillRef.rowId, "maim", "连携后三次毁伤应参与第二次结算")
    for (const event of events) {
        assert.equal(event.stunned, true)
        assert.equal(event.kind, "sharp")
        const { agentSkillId, categoryId, moveId, rowId } = event.skillRef
        assert.equal(agentSkillId, "sunbringer")
        const move = skills.categories.find(item => item.id === categoryId)?.moves.find(item => item.id === moveId)
        assert.equal(move?.rows.find(item => item.id === rowId)?.kind, "damageMultiplier")
    }
}
const catalog = await loadCalculatorContext(fileURLToPath(new URL("../", import.meta.url)))
for (const cinemaLevel of [0, 2, 4, 6]) {
    const events = rotation(cinemaLevel)
    const request = {
        agentId: agent.id, cinemaLevel, coreSkillLevel: "F", wEngineId: "zzz_wiki_2330", driveDiscs: [],
        damage: { mode: "custom", selectedEventId: events[0].id, events },
    }
    const result = calculateInCombatPanel(catalog, request).damage
    const hits = result.events.filter(event => event.kind === "sharp").map(event => event.finalDamage)
    const releases = result.events.filter(event => event.kind === "emberSettlement")
    const mainRate = cinemaLevel >= 2 ? .81 : .60
    const openingRate = cinemaLevel >= 4 ? 1.6875 : mainRate
    const first = mainRate * (hits[0] + hits[1]) + openingRate * hits[2]
    const second = (cinemaLevel >= 2 ? .405 * hits[3] + .54 * hits[4] : .40 * hits[4])
        + mainRate * (hits[5] + hits[6] + hits[7] + hits[8])
    const expected = cinemaLevel === 6
        ? [first, .80 * openingRate * hits[2], second, .80 * mainRate * hits[8]] : [first, second]
    assert.equal(result.ember.pendingDamage, 0)
    assert.equal(releases.length, expected.length)
    expected.forEach((value, index) => {
        assert.ok(value > 0 && Math.abs(releases[index].finalDamage - value) < value * 1e-9,
            `影画 ${cinemaLevel} 第 ${index + 1} 次烬灭的积攒来源不符`)
    })
}
// A release followed by a fresh deposit must carry its tail across the group boundary.
const source = {
    ...agent,
    skillGroups: [{
        id: "release-then-tail",
        orderSensitive: true,
        events: [
            { id: "red", kind: "sharp", skillRef: { moveId: "move_1601012" } },
            { id: "spear", kind: "sharp", skillRef: { moveId: "move_1601004" } },
            { id: "wish", kind: "sharp", skillRef: { moveId: "move_1601021" } },
            { id: "ordinary", kind: "sharp", skillRef: { moveId: "move_1601001" } },
        ],
    }],
}
function repeated(count) {
    return expandCalculationEvents([{ id: "ordered", kind: "skillGroup", skillGroupId: "release-then-tail", count }], source)
}
const pair = repeated(2)
assert.deepEqual(pair.events.map(event => event.skillRef.moveId),
    Array(2).fill(source.skillGroups[0].events.map(event => event.skillRef.moveId)).flat())
assert.equal(new Set(pair.events.map(event => event.id)).size, pair.events.length)
assert.deepEqual(expandCalculationEvents(pair.events, source, { selectedEventId: pair.selectedEventId }), pair,
    "前端预展开再进入核心时，事件顺序、次数和所选行保持一致")

// Use whole numbers as independent deposits. Two different releases also test attribution.
function deposits(events) {
    let pending = 0
    const settlement = { red: 0, wish: 0 }
    for (const event of events) {
        const move = event.skillRef.moveId
        pending += event.count * ({ move_1601012: 2, move_1601004: 5, move_1601021: 3, move_1601001: 7 })[move]
        if (move === "move_1601012" || move === "move_1601021") {
            settlement[move === "move_1601012" ? "red" : "wish"] += pending
            pending = 0
        }
    }
    return { ...settlement, pending }
}
const million = repeated(1_000_000)
assert.ok(million.events.length < 60, "重复次数不应线性增加内存")
assert.deepEqual(deposits(million.events), { red: 8_999_993, wish: 8_000_000, pending: 7 })
assert.deepEqual(deposits(repeated(2.5).events), { red: 15.5, wish: 20, pending: 7 })
assert.deepEqual(deposits(repeated(0.5).events), { red: 1, wish: 4, pending: 3.5 })
source.skillGroups[0].events.push({ ...source.skillGroups[0].events.at(-1), id: "second-tail" })
const explicit = Array.from({ length: 65 }, () => repeated(1).events).flat()
assert.deepEqual(deposits(repeated(65).events), deposits(explicit), "多个末尾命中的烬痕按原顺序留到下一轮")

// Skill group structure: deduplicated, aligned with default rotations and 3.4 formal-server multipliers.
assert.deepEqual(
    agent.skillGroups.map(group => group.id),
    ["first_double", "cinema6_double", "first_single", "preparation"],
    "挽昼技能组应精简为四组且常用失衡双投置顶",
)
for (const [groupId, cinemaLevel] of [["first_double", 0], ["first_double", 4], ["cinema6_double", 6]]) {
    const defaultEvents = rotation(cinemaLevel)
    const fromDefault = calculateInCombatPanel(catalog, {
        agentId: agent.id, cinemaLevel, coreSkillLevel: "F", wEngineId: "zzz_wiki_2330", driveDiscs: [],
        damage: {
            mode: "custom",
            selectedEventId: defaultEvents[0].id,
            events: defaultEvents,
            target: { defense: 953, levelCoefficient: 794, resistance: 0, stunMultiplierPercent: 150 },
        },
    }).damage
    const fromGroup = calculateInCombatPanel(catalog, {
        agentId: agent.id, cinemaLevel, coreSkillLevel: "F", wEngineId: "zzz_wiki_2330", driveDiscs: [],
        damage: {
            mode: "custom",
            selectedEventId: "g1",
            events: [{ id: "g1", kind: "skillGroup", skillGroupId: groupId, count: 1, stunned: true }],
            target: { defense: 953, levelCoefficient: 794, resistance: 0, stunMultiplierPercent: 150 },
        },
    }).damage
    assert.ok(
        Math.abs(fromGroup.totalFinalDamage - fromDefault.totalFinalDamage) <= 1e-9 * Math.max(1, fromDefault.totalFinalDamage),
        `${groupId} 在 M${cinemaLevel} 下应与管理员默认双投轴同值`,
    )
}
const singleGroup = agent.skillGroups.find(item => item.id === "first_single")
assert.deepEqual(
    singleGroup.events.map(event => `${event.skillRef.moveId.slice(5)}.${event.skillRef.rowId}`),
    [
        "1601004.damage", "1601020.damage", "1601018.damage", "1601001.maim",
        "1601009.damage", "1601019.damage", "1601008.damage", "1601021.damage",
    ],
    "单投组应将毁伤置于连携后，收尾使用正式服更高倍率的以挽昼之名→焚夜·曦生（改）",
)
const prepGroup = agent.skillGroups.find(item => item.id === "preparation")
assert.equal(prepGroup.orderSensitive, undefined, "失衡前常规招式无结算招式，不需要开启顺序敏感")
assert.equal(prepGroup.events.find(event => event.skillRef.rowId === "maim")?.count, 3, "失衡前常规招式应包含 3 次毁伤（对应 120 愿火）")
const prepThenDoubleM0 = calculateInCombatPanel(catalog, {
    agentId: agent.id, cinemaLevel: 0, coreSkillLevel: "F", wEngineId: "zzz_wiki_2330", driveDiscs: [],
    damage: {
        mode: "custom",
        selectedEventId: "prep",
        events: [
            { id: "prep", kind: "skillGroup", skillGroupId: "preparation", count: 1, stunned: false },
            { id: "double", kind: "skillGroup", skillGroupId: "first_double", count: 1, stunned: true },
        ],
        target: { defense: 953, levelCoefficient: 794, resistance: 0, stunMultiplierPercent: 150 },
    },
}).damage
const doubleOnlyM0 = calculateInCombatPanel(catalog, {
    agentId: agent.id, cinemaLevel: 0, coreSkillLevel: "F", wEngineId: "zzz_wiki_2330", driveDiscs: [],
    damage: {
        mode: "custom",
        selectedEventId: "double",
        events: [{ id: "double", kind: "skillGroup", skillGroupId: "first_double", count: 1, stunned: true }],
        target: { defense: 953, levelCoefficient: 794, resistance: 0, stunMultiplierPercent: 150 },
    },
}).damage
const prepMaimHit = prepThenDoubleM0.events.find(event => event.id === "prep__maim-13")
assert.ok(prepMaimHit?.finalDamage > 0)
assert.ok(
    Math.abs((prepThenDoubleM0.ember.settledDamage - doubleOnlyM0.ember.settledDamage) - 0.40 * prepMaimHit.finalDamage)
        <= 1e-9 * Math.max(1, prepThenDoubleM0.ember.settledDamage),
    "0影下失衡前常规招式中的 3 次毁伤应将 40% 烬痕顺延至后续首次烬灭结算",
)

// End-to-end regression: orderSensitive skill groups repeated N times must not multiply count by N^2 in calculateInCombatPanel.
for (const groupId of ["first_double", "cinema6_double", "first_single"]) {
    const group = agent.skillGroups.find(item => item.id === groupId)
    assert.equal(group?.orderSensitive, true, `${groupId} 应开启按顺序展开`)
    for (const repeatCount of [2, 3]) {
        const fromGroup = calculateInCombatPanel(catalog, {
            agentId: agent.id, cinemaLevel: 4, coreSkillLevel: "F", wEngineId: "zzz_wiki_2330", driveDiscs: [],
            damage: {
                mode: "custom",
                selectedEventId: "g1",
                events: [{ id: "g1", kind: "skillGroup", skillGroupId: groupId, count: repeatCount, stunned: true }],
                target: { defense: 953, levelCoefficient: 794, resistance: 0, stunMultiplierPercent: 150 },
            },
        }).damage
        const manualEvents = Array.from({ length: repeatCount }, (_, pass) =>
            group.events.map(child => ({ ...child, id: `p${pass}_${child.id}`, stunned: true }))
        ).flat()
        const fromManual = calculateInCombatPanel(catalog, {
            agentId: agent.id, cinemaLevel: 4, coreSkillLevel: "F", wEngineId: "zzz_wiki_2330", driveDiscs: [],
            damage: {
                mode: "custom",
                selectedEventId: manualEvents[0].id,
                events: manualEvents,
                target: { defense: 953, levelCoefficient: 794, resistance: 0, stunMultiplierPercent: 150 },
            },
        }).damage
        assert.ok(
            Math.abs(fromGroup.totalFinalDamage - fromManual.totalFinalDamage) <= 1e-9 * Math.max(1, fromManual.totalFinalDamage),
            `${groupId} x${repeatCount} 技能组展开总伤应等于手工重复 ${repeatCount} 轮`,
        )
    }
}
console.log("sunbringer rotation tests passed")
