import { scoreTieEpsilon } from "./optimizer-ranking.js"

// For each slot a single disc contributes all its stats together. Maximising
// the dot product over real discs avoids combining incompatible stat maxima.
function dot(plane, vec) {
    let total = 0
    for (let i = 0; i < vec.indexes.length; i++) total += plane.w[vec.indexes[i]] * vec.values[i]
    return total
}

function limit(score) {
    if (!Number.isFinite(score) || score <= 0) return -Infinity
    const safe = score - Math.max(1e-4, scoreTieEpsilon(score, score) * 1000)
    return safe > 0 ? Math.log(safe) - 1e-8 : -Infinity
}

const count = lists => lists.reduce((product, slot) => product * slot.length, 1)

function statBox(lists, size) {
    const min = new Float64Array(size), max = new Float64Array(size)
    const ref = new Float64Array(size)
    const lo = new Float64Array(size), hi = new Float64Array(size)
    const seen = new Uint32Array(size)
    for (const list of lists) {
        lo.fill(Infinity)
        hi.fill(0)
        seen.fill(0)
        for (const { vec } of list) {
            for (let i = 0; i < vec.indexes.length; i++) {
                const j = vec.indexes[i], v = vec.values[i]
                if (!Number.isFinite(v) || v < 0 || v > 1e6) return null
                seen[j]++
                lo[j] = Math.min(lo[j], v)
                hi[j] = Math.max(hi[j], v)
            }
        }
        for (let j = 0; j < size; j++) {
            if (seen[j] === list.length) min[j] += lo[j]
            max[j] += hi[j]
        }
        accumulate(ref, list[0].vec)
    }
    return { min, max, ref }
}

function accumulate(ref, vec) {
    for (let i = 0; i < vec.indexes.length; i++) ref[vec.indexes[i]] += vec.values[i]
}

function maximum(plane, lists) {
    let sum = plane.offset
    for (const slot of lists) {
        let best = -Infinity
        for (const item of slot) best = Math.max(best, dot(plane, item.vec))
        sum += best
    }
    return sum
}

// Each event group has its own upper bound exp(P). The chord of exp over
// the actual range of P lies above it. Sum the chords, then take a tangent
// to log of that positive affine sum to keep all cutoffs in log units.
function combinePlanes(bound, lists, ref) {
    if (!bound?.parts) return bound
    const w = new Float64Array(ref.length)
    let offset = 0
    for (const part of bound.parts) {
        let lo = part.offset, hi = part.offset
        for (const slot of lists) {
            let min = Infinity, max = -Infinity
            for (const item of slot) {
                const x = dot(part, item.vec)
                min = Math.min(min, x)
                max = Math.max(max, x)
            }
            lo += min
            hi += max
        }
        if (!Number.isFinite(lo) || !Number.isFinite(hi) || lo < -50 || hi > 50) return null
        const high = Math.exp(hi)
        const width = hi - lo
        const slope = width > 1e-10 ? -high * Math.expm1(-width) / width : 0
        offset += high * (1 + 1e-9) + slope * (part.offset - hi)
        for (let i = 0; i < w.length; i++) w[i] += slope * part.w[i]
    }
    const atRef = w.reduce((sum, weight, i) => sum + weight * ref[i], offset)
    if (!Number.isFinite(atRef) || atRef <= 0 || !w.every(Number.isFinite)) return null
    for (let i = 0; i < w.length; i++) w[i] /= atRef
    return { offset: Math.log(atRef) - 1 + offset / atRef + 1e-9, w, kink: bound.kink }
}

function fit(lists, size, build, cutoff) {
    const box = statBox(lists, size)
    if (!box) return null
    const { min, max, ref } = box
    const plane = saturated => combinePlanes(build(min, max, ref, saturated), lists, ref)
    const first = plane(false)
    if (!first) return null
    // The choice of reference affects tightness only. Every plane is an
    // upper bound on this entire box, including after removing candidates.
    let firstUpper = first.offset, sameRef = true
    ref.fill(0)
    for (const slot of lists) {
        let top = slot[0], best = -Infinity
        for (const item of slot) {
            const score = dot(first, item.vec)
            if (score > best) {
                best = score
                top = item
            }
        }
        if (top !== slot[0]) sameRef = false
        firstUpper += best
        accumulate(ref, top.vec)
    }
    // If the first supporting plane already excludes this whole box, a
    // tighter reference or a second plane cannot change that decision.
    if (Number.isFinite(firstUpper) && firstUpper < cutoff) {
        return { primary: first, second: null, upper: firstUpper }
    }
    const primary = sameRef ? first : plane(false) ?? first
    const a = primary === first ? firstUpper : maximum(primary, lists)
    const second = primary.kink && a >= cutoff ? plane(true) : null
    const b = second ? maximum(second, lists) : Infinity
    if (!Number.isFinite(a) || (second && !Number.isFinite(b))) return null
    return a <= b ? { primary, second, upper: a } : { primary: second, second: primary, upper: b }
}

function rankSlots(lists, { primary, second }) {
    return lists.map(list => {
        let bestB = 0
        const items = list.map(item => {
            const b = second ? dot(second, item.vec) : 0
            bestB = Math.max(bestB, b)
            return { disc: item.disc, set: item.set, vec: item.vec, a: dot(primary, item.vec), b }
        })
        items.sort((l, r) => r.a - l.a)
        return { items, bestA: items[0].a, bestB }
    })
}

// Remove a disc only if even the best completion on every other slot fails
// on at least one plane. Refit at most twice on the smaller domain.
function reduce(lists, planes, size, build, cutoff) {
    for (let pass = 0; pass < 3; pass++) {
        if (planes.upper < cutoff) return null
        const slots = rankSlots(lists, planes)
        const totalB = planes.second
            ? slots.reduce((n, s) => n + s.bestB, planes.second.offset) : Infinity
        if (totalB < cutoff) return null
        if (pass === 2) return { slots, planes }
        const kept = slots.map(s => s.items.filter(d =>
            planes.upper - s.bestA + d.a >= cutoff && totalB - s.bestB + d.b >= cutoff))
        if (kept.some(slot => slot.length === 0)) return null
        if (count(kept) === count(lists)) return { slots, planes }
        lists = kept
        planes = fit(lists, size, build, cutoff) ?? planes
    }
}

// Disjoint tuples of main-stat groups cover each physical combination once.
// If a tighter local plane cannot be built, the parent is still valid.
function boxesForPlan(groups, lists, parent) {
    const boxes = []
    if (count(groups) <= 1 || count(groups) > 128) return [{ lists, upper: parent.upper }]
    // A group appears in many tuples. Project each disc once per plane.
    const projected = groups.map(slot => slot.map(items => {
        let a = -Infinity, b = -Infinity
        for (const item of items) {
            a = Math.max(a, dot(parent.primary, item.vec))
            if (parent.second) b = Math.max(b, dot(parent.second, item.vec))
        }
        return { items, a, b: parent.second ? b : 0 }
    }))
    const picked = []
    function visit(i, left, right) {
        if (i === groups.length) {
            boxes.push({ lists: picked.slice(), upper: Math.min(left, right) })
            return
        }
        for (const group of projected[i]) {
            picked[i] = group.items
            visit(i + 1, left + group.a, right + group.b)
        }
    }
    visit(0, parent.primary.offset, parent.second?.offset ?? Infinity)
    return boxes.sort((a, b) => b.upper - a.upper)
}

// Synchronous and cooperative searches consume the same iterator. Return null
// before doing any work to keep the original search as an exact fallback.
export function linearSearch(plan, state, { cutoff, push, pop, evaluate, canMeetMinimums }) {
    const build = plan.specializedScoreKernel?.linearBound
    if (!build || plan.orderedSlots.length !== 6 || !Number.isFinite(limit(cutoff()))) return null
    const size = state.statIds.length
    // Ordered slot entries are shared by many masks in one search.
    // Cache only the immutable input lists. Ranking always copies the items.
    const cache = state.linearSlotCache ??= new WeakMap()
    const lists = [], groups = []
    for (const slot of plan.orderedSlots) {
        let entry = cache.get(slot)
        if (!entry) {
            const grouped = slot.groups.map(g => g.discs.map((disc, i) => ({
                disc, vec: g.discVectors[i], set: g.discSetIndexes[i],
            })))
            const list = grouped.length === 1 ? grouped[0] : grouped.flat()
            if (!list.length || list.some(d => !d.vec || d.set < 0)) return null
            entry = { list, grouped }
            cache.set(slot, entry)
        }
        lists.push(entry.list)
        groups.push(entry.grouped)
    }
    const parent = fit(lists, size, build, limit(cutoff()))
    if (!parent) return null
    const metrics = state.metrics
    metrics.linearBoundPlans = (metrics.linearBoundPlans ?? 0) + 1
    let remaining = 256
    let threshold = limit(cutoff())
    function prune(n) {
        metrics.prunedBySuperBound += n
        metrics.prunedByUpperBound += n
        if (Number.isFinite(state.globalCutoffScore) && state.globalCutoffScore >= cutoff()) metrics.prunedByGlobalCutoff += n
    }
    function* run() {
        metrics.superBoundChecks++
        metrics.upperBoundChecks++
        if (parent.upper < threshold) {
            prune(count(lists))
            return
        }
        for (const box of boxesForPlan(groups, lists, parent)) {
            const n = count(box.lists)
            if (box.upper < threshold) {
                prune(n)
                continue
            }
            const local = box.lists === lists ? parent : fit(box.lists, size, build, threshold) ?? parent
            const result = reduce(box.lists, local, size, build, threshold)
            if (!result) {
                prune(n)
                continue
            }
            const { slots, planes } = result
            let product = 1, maxA = 0, maxB = 0
            for (let i = slots.length - 1; i >= 0; i--) {
                const slot = slots[i]
                slot.rest = product
                slot.tailA = maxA
                slot.tailB = maxB
                product *= slot.items.length
                maxA += slot.bestA
                maxB += slot.bestB
            }
            if (product < n) prune(n - product)
            yield* walk(slots, 0, planes.primary.offset, planes.second?.offset ?? Infinity)
            yield
        }
    }
    function* walk(slots, depth, a, b) {
        const { items, rest, tailA, tailB } = slots[depth]
        for (let i = 0; i < items.length; i++) {
            if (--remaining === 0) {
                yield
                remaining = 256
                threshold = limit(cutoff())
            }
            metrics.upperBoundChecks++
            metrics.superBoundChecks++
            const d = items[i]
            if (a + d.a + tailA < threshold) {
                prune(rest * (items.length - i))
                break
            }
            if (b + d.b + tailB < threshold) {
                prune(rest)
                continue
            }
            push(state, d.disc, d.vec, d.set)
            try {
                if (depth === 5) {
                    evaluate()
                    threshold = limit(cutoff())
                } else if (canMeetMinimums && !canMeetMinimums(depth + 1)) {
                    metrics.prunedBySuperBound += rest
                    metrics.prunedByUpperBound += rest
                } else {
                    yield* walk(slots, depth + 1, a + d.a, b + d.b)
                }
            } finally {
                pop(state, d.vec, d.set)
            }
        }
    }
    return run()
}
