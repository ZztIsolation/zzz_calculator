import { driveDiscUsageStateForAgent } from "./inventory-model.js"
import { preferredMainStatSource, mainStatSlotValues } from "./preferred-main-stats.js"
import { sourceOrder } from "./optimizer-ranking.js"

export const SLOT_NUMBERS = Object.freeze([1, 2, 3, 4, 5, 6])

export function limitedTwoPieceSetIds(settings = {}) {
    if (Array.isArray(settings.twoPieceSetIds) && settings.twoPieceSetIds.length) {
        return settings.twoPieceSetIds
    }
    return settings.twoPieceSetId ? [settings.twoPieceSetId] : []
}

export function hasTwoPieceLimit(settings = {}) {
    return limitedTwoPieceSetIds(settings).length > 0
}

function mainStatValuesForSlot(mainStatLimits = {}, slot) {
    return mainStatSlotValues(mainStatLimits, slot).filter(Boolean).map(String)
}

function preferredMainStatLimitsForAgent(agent = {}) {
    const source = preferredMainStatSource(agent?.preferredDriveDiscs)
    return Object.fromEntries([4, 5, 6].map(slot => [String(slot), mainStatValuesForSlot(source, slot)]))
}

export function applyPreferredMainStatLimits(settings, agent) {
    const preferredMainStatLimits = preferredMainStatLimitsForAgent(agent)
    const mainStatLimits = {}
    const explicitMainStatLimits = {}
    const appliedPreferredMainStatLimits = {}
    for (const slot of SLOT_NUMBERS) {
        const explicit = mainStatValuesForSlot(settings.mainStatLimits, slot)
        const preferred = preferredMainStatLimits[String(slot)] ?? []
        explicitMainStatLimits[String(slot)] = explicit
        // Presence wins over recommendations: an explicit empty array means
        // unrestricted, and only an omitted slot inherits the recommendation.
        const hasExplicitLimit = settings.mainStatLimits?.[String(slot)] != null
        mainStatLimits[String(slot)] = hasExplicitLimit ? explicit : preferred
        appliedPreferredMainStatLimits[String(slot)] = hasExplicitLimit ? [] : preferred
    }
    return {
        ...settings,
        mainStatLimits,
        explicitMainStatLimits,
        preferredMainStatLimits,
        appliedPreferredMainStatLimits,
    }
}

// Determine eligibility once, before any search-specific ordering or reduction.
// A two-piece effect is possible only if the set spans two distinct slots.
export function collectCandidates(store, settings) {
    const slotsBySet = new Map()
    const setIds = limitedTwoPieceSetIds(settings)
    const bySlot = Object.fromEntries(SLOT_NUMBERS.map(slot => [slot, []]))
    const excludedByReservationBySlot = Object.fromEntries(SLOT_NUMBERS.map(slot => [slot, 0]))
    const excludedByExclusionBySlot = Object.fromEntries(SLOT_NUMBERS.map(slot => [slot, 0]))
    let excludedByReservation = 0
    let excludedByExclusion = 0

    for (const disc of store.driveDiscs ?? []) {
        if ((disc.ownerId ?? "default") !== settings.ownerId) continue
        const slot = Number(disc.partition)
        if (!bySlot[slot] || !disc.setId || !disc.mainStat?.stat || disc.mainStat.stat === "unknown") continue
        if (setIds.length && disc.setId !== settings.fourPieceSetId && !setIds.includes(disc.setId)) continue
        const limit = settings.mainStatLimits[slot]
        if (limit?.length && !limit.includes(disc.mainStat.stat)) continue

        const usage = driveDiscUsageStateForAgent(disc, settings.agentId)
        if (usage.state === "excluded-by-reservation") {
            excludedByReservation++
            excludedByReservationBySlot[slot]++
        } else if (usage.state === "excluded-explicit") {
            excludedByExclusion++
            excludedByExclusionBySlot[slot]++
        } else if (usage.available) {
            bySlot[slot].push(disc)
            if (!slotsBySet.has(disc.setId)) slotsBySet.set(disc.setId, new Set())
            slotsBySet.get(disc.setId).add(slot)
        }
    }

    for (const slot of SLOT_NUMBERS) {
        bySlot[slot].sort((left, right) =>
            sourceOrder(left) - sourceOrder(right) || String(left.id).localeCompare(String(right.id)))
    }
    return {
        bySlot,
        possibleTwoPieceSetIds: [...slotsBySet].filter(([, slots]) => slots.size >= 2).map(([id]) => id),
        reservationMetrics: {
            excludedByReservation, excludedByReservationBySlot,
            excludedByExclusion, excludedByExclusionBySlot,
        },
    }
}

export function bitCount(value) {
    let count = 0
    let cursor = Number(value) >>> 0
    while (cursor) {
        count += cursor & 1
        cursor >>>= 1
    }
    return count
}

export function buildEnumerationPlans(candidatesBySlot, settings) {
    const plans = []
    const allSlotsMask = (1 << SLOT_NUMBERS.length) - 1
    const limited = limitedTwoPieceSetIds(settings)
    const extraSetIds = limited.filter(id => id !== settings.fourPieceSetId)
    const autoMatchTwoPiece = !limited.length

    // All masks in one request use the same filtered candidates. Share
    // the lists by identity so their sorted groups can be reused as well.
    const bySlot = SLOT_NUMBERS.map(slot => {
        const bySet = new Map()
        for (const disc of candidatesBySlot[String(slot)] ?? []) {
            if (!bySet.has(disc.setId)) bySet.set(disc.setId, [])
            bySet.get(disc.setId).push(disc)
        }
        return bySet
    })

    function appendPlan(mask, extraSetId, freeTwoPieceMode = null) {
        const slotCandidates = SLOT_NUMBERS.map((_, index) => {
            const requiredSetId = mask & (1 << index) ? settings.fourPieceSetId : extraSetId
            return bySlot[index].get(requiredSetId) ?? []
        })
        if (!slotCandidates.every(candidates => candidates.length > 0)) {
            return
        }
        plans.push({
            mask,
            extraSetId,
            slotCandidates,
            combinationCount: slotCandidates.reduce((count, list) => count * list.length, 1),
            freeTwoPieceMode,
        })
    }

    if (autoMatchTwoPiece || limited.includes(settings.fourPieceSetId)) {
        appendPlan(allSlotsMask, settings.fourPieceSetId, autoMatchTwoPiece ? "6-piece" : null)
    }

    for (let mask = 0; mask <= allSlotsMask; mask++) {
        if (bitCount(mask) !== 4) continue
        if (!autoMatchTwoPiece) {
            for (const setId of extraSetIds) appendPlan(mask, setId)
            continue
        }
        const [left, right] = bySlot.filter((_, index) => !(mask & (1 << index)))
        const matchingSetIds = [...left.keys()]
            .filter(id => id !== settings.fourPieceSetId && right.has(id))
            .sort((a, b) => String(a).localeCompare(String(b)))
        for (const setId of matchingSetIds) appendPlan(mask, setId, "4+2")
    }
    return plans
}

export function freeTwoPiecePlanMetrics(plans, settings) {
    if (hasTwoPieceLimit(settings)) {
        return {
            freeTwoPieceAutoSetCount: 0,
            freeFourTwoPlanCount: 0,
            freeSixPiecePlanCount: 0,
            freeFourTwoCombinationCount: 0,
            freeSixPieceCombinationCount: 0,
        }
    }
    const fourTwoPlans = plans.filter(plan => plan.freeTwoPieceMode === "4+2")
    const sixPiecePlans = plans.filter(plan => plan.freeTwoPieceMode === "6-piece")
    return {
        freeTwoPieceAutoSetCount: new Set(fourTwoPlans.map(plan => plan.extraSetId)).size,
        freeFourTwoPlanCount: fourTwoPlans.length,
        freeSixPiecePlanCount: sixPiecePlans.length,
        freeFourTwoCombinationCount: fourTwoPlans.reduce((total, plan) => total + Number(plan.combinationCount ?? 0), 0),
        freeSixPieceCombinationCount: sixPiecePlans.reduce((total, plan) => total + Number(plan.combinationCount ?? 0), 0),
    }
}
