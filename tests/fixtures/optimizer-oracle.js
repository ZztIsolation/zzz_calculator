import assert from "node:assert/strict"
import { calculateInCombatPanel } from "../../core/calculator-core.js"
import { isPercentPanelStat } from "../../core/panelStats.js"

// Use fully specified constraints and independent target values from the fixtures.
// Do not call search, scoring summaries, production ranking or the cap solver here.
function compareRows(a, b) {
    const bucket = x => Math.abs(x) < 10000 ? Math.round(x * 1e8) / 1e8 : Number(x.toPrecision(13))
    const left = a.rankingValues ?? [a.score]
    const right = b.rankingValues ?? [b.score]
    for (let i = 0; i < left.length; ++i) {
        const diff = bucket(right[i]) - bucket(left[i])
        if (diff) return diff
    }
    const compare = (x, y) => x.localeCompare(y) || (x < y ? -1 : x > y ? 1 : 0)
    const order = compare(a.keys.join("|"), b.keys.join("|"))
    if (order) return order
    for (let i = 0; i < 6; i++) {
        const diff = compare(a.keys[i], b.keys[i])
        if (diff) return diff
    }
    return 0
}

function candidateBuffs(input, four) {
    const { activeBuffIds = [], runtimeInputs = {}, ...other } = input.combatBuffs ?? {}
    const ids = ["self", "team"].map(side => `driveDisc4pc:${four}.${side}`)
    const keep = id => !id.startsWith("driveDisc4pc:")
    const overrides = input.settings.fourPieceBuffMode === "auto" ? {} : input.settings.fourPieceBuffRuntimeInputs
    return {
        ...other,
        activeBuffIds: [...activeBuffIds.filter(keep), ...ids],
        runtimeInputs: {
            ...Object.fromEntries(Object.entries(runtimeInputs).filter(([id]) => keep(id))),
            ...Object.fromEntries(ids.filter(id => overrides?.[id]).map(id => [id, overrides[id]])),
        },
    }
}

function candidateRank({ input, targets }, panel, score) {
    if (input.settings.objectiveMode !== "priority") return {}
    const objectiveValues = {}
    const rankingValues = []
    for (const rule of input.settings.optimizationPriorities) {
        if (rule.type === "output") continue
        const value = panel[rule.stat]
        assert.ok(Number.isFinite(value), rule.stat)
        objectiveValues[rule.stat] = value
        if (rule.type === "maximize") {
            rankingValues.push(value)
        } else {
            assert.equal(rule.type, "reach")
            assert.ok(Number.isFinite(targets[rule.stat]), "fixture must specify resolved target for " + rule.stat)
            if (value + 1e-11 >= targets[rule.stat]) rankingValues.push(1, 0)
            else rankingValues.push(0, value)
        }
    }
    rankingValues.push(score)
    return { objectiveValues, rankingValues }
}

export function enumerateTopTen(sample) {
    const { catalog, store, input, label } = sample
    const { fourPieceSetIds, twoPieceSetIds, mainStatLimits, minimums, minimumPercentUnit } = input.settings
    const slots = Array.from({ length: 6 }, (_, i) => store.driveDiscs.filter(d => {
        const allowed = mainStatLimits[i + 1]
        // A reservation takes precedence over a stale exclusion on an imported disc.
        const reserved = String(d.reservedForAgentId ?? "").trim()
        return d.partition === i + 1 && (d.ownerId ?? "default") === (input.ownerId ?? "default")
            && (reserved ? reserved === input.agentId
                : !d.excludedForAgentIds?.some(id => String(id).trim() === input.agentId))
            && (!allowed?.length || allowed.includes(d.mainStat.stat))
    }))
    const rows = []
    let combinations = 0
    function visit(picked) {
        if (picked.length < 6) {
            for (const disc of slots[picked.length]) visit([...picked, disc])
            return
        }
        const four = fourPieceSetIds.find(id => picked.filter(d => d.setId === id).length >= 4)
        if (!four) return
        const rest = picked.filter(d => d.setId !== four)
        if (rest.length && (rest.length !== 2 || rest[0].setId !== rest[1].setId)) return
        if (twoPieceSetIds.length && !twoPieceSetIds.includes(rest[0]?.setId ?? four)) return
        combinations++
        const data = calculateInCombatPanel(catalog, {
            ...input, driveDiscs: picked, combatBuffs: candidateBuffs(input, four),
        })
        const panel = data.outOfCombat.panel
        for (const [stat, limit] of Object.entries(minimums ?? {})) {
            if (limit == null || limit === "") continue
            const divisor = isPercentPanelStat(stat) && (minimumPercentUnit === "percent" || Math.abs(limit) > 1) ? 100 : 1
            if (!(panel[stat] + 1e-11 >= limit / divisor)) return
        }
        const score = data.damage.totalFinalDamage ?? data.damage.finalDamage
        assert.ok(Number.isFinite(score), label)
        rows.push({
            ids: picked.map(d => d.id), keys: picked.map(d =>
                String(d.source?.sequence ?? Number.MAX_SAFE_INTEGER).padStart(8, "0") + ":" + d.id),
            score, atk: data.inCombat.panel.atk, ...candidateRank(sample, panel, score),
        })
    }
    visit([])
    if (sample.expectedCombinations != null) assert.equal(combinations, sample.expectedCombinations, label)
    const top = rows.sort(compareRows).slice(0, 10)
    assert.equal(top.length, sample.expectedCount, label + " ordinary count")
    if (sample.expectedFirstSlotIds) assert.deepEqual(top.map(row => row.ids[0]), sample.expectedFirstSlotIds, label)
    if (sample.expectedFirstId != null) assert.equal(top[0].ids[0], sample.expectedFirstId, label + " first disc")
    if (sample.expectedSecondSlotSix != null) assert.equal(top[1].ids[5], sample.expectedSecondSlotSix, label + " runner-up")
    if (sample.expectedScore != null) assertClose(top[0].score, sample.expectedScore, label + " reference damage", 1e-6)
    if (sample.expectedAtk != null) assertClose(top[0].atk, sample.expectedAtk, label + " reference ATK")
    return { top, combinations }
}

function assertClose(value, expected, label, tolerance = 1e-8) {
    assert.ok(Number.isFinite(value) && Math.abs(value - expected) <= tolerance,
        label + ": " + value + " != " + expected)
}

export function assertOracleResult(actual, oracle, label) {
    assert.equal(actual.metrics.strictExact, true, label)
    assert.equal(actual.metrics.estimatedCombinationCount, oracle.combinations, label + " legal space")
    assert.equal(actual.metrics.processedCombinationCount, oracle.combinations, label + " accounted combinations")
    assert.equal(actual.metrics.scoredCombinationCount + actual.metrics.prunedBySuperBound,
        oracle.combinations, label + " scored + pruned")
    assert.equal(actual.results.length, oracle.top.length, label + " result count")
    oracle.top.forEach((expected, i) => {
        const row = actual.results[i]
        const where = label + " #" + (i + 1)
        assert.equal(row.rank, i + 1, where)
        assert.deepEqual(row.driveDiscs.map(d => d.id), expected.ids, where)
        assert.deepEqual(Object.values(row.driveDiscIdsBySlot), expected.ids, where + " slot IDs")
        assertClose(row.score, expected.score, where + " damage")
        assertClose(row.data?.damage?.totalFinalDamage ?? row.data?.damage?.finalDamage,
            expected.score, where + " recalculated damage")
        assert.deepEqual(Object.keys(row.objectiveValues ?? {}).sort(), Object.keys(expected.objectiveValues ?? {}).sort(), where)
        for (const [stat, value] of Object.entries(expected.objectiveValues ?? {})) {
            assertClose(row.objectiveValues[stat], value, where + " " + stat, 1e-11)
        }
        assert.equal(row.rankingValues?.length, expected.rankingValues?.length, where)
        expected.rankingValues?.forEach((v, j) => {
            assertClose(row.rankingValues[j], v, where + " tier " + j, j === expected.rankingValues.length - 1 ? 1e-8 : 1e-11)
        })
    })
}
