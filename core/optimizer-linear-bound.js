import { SHEER_FORCE_ATK_RATIO, SHEER_FORCE_HP_RATIO } from "./panelNumbers.js"
import { anomalyCritMultiplierForMode } from "./anomalyCrit.js"

// For a fixed set, each stat is a constant plus a weighted sum of disc stats.
// Offsets and weights must be nonnegative before replacing rounded stats by
// their upper envelopes. Bound only the small, finite domain we can audit.
const supported = x => Number.isFinite(x) && x >= 0 && x <= 1e7
const clip = (x, lo, hi) => Math.min(hi, Math.max(lo, x))
const MARGIN = 1e-9

function add(to, from, scale = 1) {
    to.offset += from.offset * scale
    for (let i = 0; i < to.w.length; i++) to.w[i] += from.w[i] * scale
    return to
}

function value(f, x) {
    let sum = f.offset
    for (let i = 0; i < x.length; i++) sum += x[i] * f.w[i]
    return sum
}

// Maximise log(1 + clamp(p, 0, cap) * y) - b*p - g*y on the box.
// At fixed p the best y is an endpoint or 1/g - 1/p. On each horizontal
// edge check its stationary p. In the interior b*p² - p + g = 0.
// Outside [0,cap] the original function is constant in p, so test the kinks.
function critLogPlane(lo, hi, lowY, highY, p, y, cap, saturated) {
    if (cap === 0 || hi <= 0 || highY === 0) return [0, 0, 0]
    if (saturated || lo >= cap) {
        const g = cap / (1 + cap * y)
        return [Math.log1p(cap * y) - g * y, 0, g]
    }
    const rate = clip(p, 0, cap)
    const b = y / (1 + rate * y)
    const g = rate / (1 + rate * y)
    let offset = -Infinity
    function check(x) {
        if (x < lo || x > hi) return
        const q = clip(x, 0, cap)
        const best = g && q ? clip(1 / g - 1 / q, lowY, highY) : highY
        for (const z of [lowY, best, highY]) {
            offset = Math.max(offset, Math.log1p(q * z) - b * x - g * z)
        }
    }
    check(lo)
    check(hi)
    check(0)
    check(cap)
    if (b > 0) {
        for (const z of [lowY, highY]) if (z > 0) check(1 / b - 1 / z)
        const d = Math.sqrt(Math.max(0, 1 - 4 * b * g))
        check(2 * g / (1 + d))
        check((1 + d) / (2 * b))
    }
    return [offset, b, g]
}

// Only a fixed set can supply the affine panel and the per-event constants.
// Keep eligibility and optimistic substitutions out of the exact scorers.
export function compileFixedScoreBound(score) {
    if (!score?.panel || score.initialFormulas.length || score.hasInitialEventFormulas) return null
    const { panel, events, combat, conditionalStats, dynamicFormulaCount, dynamicPlan } = score
    const { cCritRate, cCritDmg, cAtkStatic, cAtkPctOut, cHpStatic, cHpPctOut,
        cPenFlat, cPenRatio, cDmgBonus, cAllResIgnore } = combat
    const common = { cCritRate, cCritDmg, cAtkStatic, cAtkPctOut, cHpStatic, cHpPctOut,
        cPenFlat, cPenRatio, cDmgBonus, cAllResIgnore }
    if (events.every(event => event.kind === "direct")) {
        return dynamicFormulaCount ? null : compileLinearBound(panel, events, common, conditionalStats)
    }

    // A dynamic anomaly rate is at most 100%. The only other supported
    // conversion is monotone proficiency -> ATK, evaluated at the box maximum.
    const { atkFormulas, eventAnomalyCritFormulas } = dynamicPlan
    if (dynamicFormulaCount !== eventAnomalyCritFormulas.length + atkFormulas.length
        || atkFormulas.some(f => f.sourceStat !== "anomalyProficiency")
        || events.some(event => event.isRelease || event.isLuminescence)) return null
    // Mirror the fixed factors of compileFixedNonDirectObjectiveKernel. A new
    // multiplier must be covered here or keep the event off the linear path.
    const boundedEvents = events.map((event, index) => {
        if (event.kind !== "anomaly" && event.kind !== "disorder") return event
        const dynamicRate = eventAnomalyCritFormulas.some(f => f.hitByEvent[index])
        const crit = anomalyCritMultiplierForMode(
            dynamicRate ? 1 : event.anomalyCritRate, event.anomalyCritDmg, event.critMode, !event.isDisorder,
        )
        return {
            ...event,
            anomalyScale: event.effectiveBaseMultiplier * event.stunMultiplier
                * score.anomalyLevelMultiplier * event.anomalyDamageBonus
                * event.alienationMultiplier * crit * event.damageScale * event.count / 100,
        }
    })
    const { cDefStatic, cDefPctOut, cSheerForceFlat, cLacerationDmg, cApFlat, cApPerAm140 } = combat
    return compileLinearBound(panel, boundedEvents, {
        ...common, cDefStatic, cDefPctOut, cSheerForceFlat, cLacerationDmg, cApFlat, cApPerAm140,
    }, conditionalStats, score.sharpCritRateCap, atkFormulas)
}

export function compileLinearBound(panel, events, combat, conditions, sharpCap = 2, atkFormulas = []) {
    const { size, base, initial, core, bonus, rupture } = panel
    const hasAnomaly = events.some(e => e.kind === "anomaly" || e.kind === "disorder")
    if (hasAnomaly && combat.cApPerAm140) return null
    // Anomaly also uses ATK as its basis. Keep mixed events on that basis.
    const kind = hasAnomaly ? "direct" : events[0]?.kind
    if (!["direct", "sheer", "sharp"].includes(kind)
        || (kind === "sheer" && !rupture) || !supported(sharpCap) || sharpCap > 2
        || core.fallback || !Object.values(combat).every(supported)
        || conditions.some(c => !["atk", "hp", "def", "critRate", "critDmg"].includes(c.reqStat)
            || !["critRate", "critDmg", "lacerationDmg", "dmgBonus"].includes(c.targetStat)
            || !supported(c.calcValue) || !supported(c.min))) return null

    const line = (offset = 0) => ({ offset, w: new Float64Array(size) })
    function stat(key, extra = 0) {
        return add(line((initial[key] ?? 0) + extra), bonus(key))
    }
    // HP is rounded up, ATK down with a small positive tolerance. Dropping
    // the two floors in the Sheer Force conversion can only raise the result.
    function baseStat(key, extra, factor, rounding) {
        const raw = add(line(base[key] + rounding), bonus(key + "Pct"), base[key])
        add(raw, bonus(key + "Flat"))
        if (raw.offset < 0) return null
        return add(line(extra), raw, 1 + factor)
    }
    const atk = baseStat("atk", combat.cAtkStatic, combat.cAtkPctOut, 1e-8)
    const hp = baseStat("hp", combat.cHpStatic, combat.cHpPctOut, 1)
    const def = baseStat("def", 0, 0, 0)
    if (!atk || !hp || !def) return null
    const cr = stat("critRate", combat.cCritRate)
    const cd = stat("critDmg", combat.cCritDmg)
    const lac = stat("lacerationDmg", combat.cLacerationDmg ?? 0)
    for (const rule of core.allRules) {
        if (rule.kind !== "derivedOutOfCombat" || rule.hasCap
            || rule.stat !== "critRate" || rule.sourceStat !== "critDmg") return null
        const factor = rule.sourceScale * rule.ratio * rule.coverage * rule.calcScale
        if (!supported(factor)) return null
        add(cr, stat("critDmg"), factor)
    }

    let basis = atk
    if (kind === "sharp") basis = add(line(combat.cDefStatic), def, 1 + combat.cDefPctOut)
    if (kind === "sheer") {
        const flat = bonus("sheerForceFlat")
        if (flat.offset < 0) return null
        basis = add(line(combat.cSheerForceFlat + 1e-7), flat)
        add(basis, hp, SHEER_FORCE_HP_RATIO)
        add(basis, atk, SHEER_FORCE_ATK_RATIO)
    }
    const pen = stat("penRatio", combat.cPenRatio)
    const flatPen = stat("penFlat", combat.cPenFlat)
    const dmg = stat("dmgBonus", combat.cDmgBonus)
    const ignore = add(line(combat.cAllResIgnore), bonus("allResIgnore"))
    const proficiency = hasAnomaly
        ? add(line(initial.anomalyProficiency + combat.cApFlat), bonus("anomalyProficiencyFlat"))
        : null
    const modes = kind === "sharp"
        ? ["expected", "sharpCrit", "lacerationCrit", "nonCrit"]
        : ["expected", "crit", "nonCrit"]
    if (atkFormulas.length && (!proficiency || kind !== "direct")) return null
    const separatePlanes = hasAnomaly || events.some(e => e.critMode !== "expected")
    const groups = new Map()
    for (const event of events) {
        const anomaly = event.kind === "anomaly" || event.kind === "disorder"
        if ((!anomaly && event.kind !== kind) || event.isRelease || event.isLuminescence
            || event.guaranteedCritStates || event.hpDamageMultiplier
            || event.initialDefIgnoreFormulas?.length || event.initialAnomalyDamageFormulas?.length) return null
        if (anomaly) {
            if (event.isTurbulence || event.additionalProficiencyMultiplier
                || event.anomalyCritRatePerInitialMasteryAbove100
                || (event.isDisorder
                    ? event.settlementType !== "disorder"
                    : event.settlementType !== "attribute" || !["expected", "crit", "nonCrit"].includes(event.critMode))) return null
        } else {
            if (!modes.includes(event.critMode) || (event.damageBasis && event.damageBasis !== "atk")) return null
        }
        // Static anomaly crit is already in anomalyScale. Fixed outcomes in
        // other events depend on crit damage but not on the rate.
        const critMode = anomaly ? "nonCrit" : event.critMode
        const scale = anomaly ? event.anomalyScale : kind === "sheer" ? event.staticSheerFactor
            : kind === "sharp" ? event.staticSharpFactor : event.effectiveSkillMultiplier * event.staticPreFactor
        const extra = anomaly || kind === "sheer" ? event.skillDamageBonus : event.directDamageBonus
        const extraCrit = anomaly ? 0 : kind === "sharp" ? event.lacerationDmgBonus : event.targetedCritDmgBonus
        const rate = anomaly ? 0 : event.targetedCritRateBonus
        const defense = kind === "sheer" ? 0 : event.targetDefenseAfterReduction
        const level = event.levelCoefficient
        if (![scale, extra, rate, extraCrit, defense, event.cElementDmg].every(supported)
            || (defense > 0 && (!supported(level) || level < 1 || !supported(event.targetedPenRatio)))) return null
        if (scale === 0) continue
        if (rate > 100 || extraCrit > 100) return null
        const res = event.resistanceFixedOne ? 1
            : 1 - event.targetResistance + event.enemyResReduction + event.modifierResIgnore + event.cResIgnore
        if (!supported(res)) return null
        const key = JSON.stringify([anomaly, critMode, event.damageKey, extra, event.cElementDmg, rate, extraCrit, defense,
            level, event.targetedPenRatio, res, event.resistanceFixedOne, event.resIgnoreKey])
        if (groups.has(key)) {
            groups.get(key).scale += scale
            if (!supported(groups.get(key).scale)) return null
            continue
        }
        const damage = add(line(1 + extra + event.cElementDmg), dmg)
        if (event.damageKey) add(damage, bonus(event.damageKey))
        const resistance = line(res)
        if (!event.resistanceFixedOne) {
            add(resistance, ignore)
            if (event.resIgnoreKey) add(resistance, bonus(event.resIgnoreKey))
        }
        const penetration = defense ? add(add(line(defense * event.targetedPenRatio), pen, defense), flatPen) : line()
        groups.set(key, { anomaly, critMode, scale, rate, extraCrit, defense, level, damage, resistance, penetration })
    }
    const crit = kind === "sharp" ? lac : cd
    // The supported combat additions are nonnegative. Their upper envelopes
    // also bound the out-of-combat stats checked by these requirements.
    const sources = { atk, hp, def, critRate: cr, critDmg: cd }
    const terms = [basis, def, cr, crit, ...conditions.map(c => sources[c.reqStat])]
    if (proficiency) terms.push(proficiency)
    for (const g of groups.values()) terms.push(g.damage, g.resistance, g.penetration)
    if (!groups.size || terms.some(f => !supported(f.offset) || !f.w.every(supported))) return null

    // Each plane bounds log damage for its event group. Mixed damage keeps
    // the separate terms until search knows the real range of each slot.
    // A missing bound declines pruning, never treat it as zero.
    return function build(min, max, ref, saturated = false) {
        if (terms.some(f => !supported(value(f, max)))) return null
        let basisUpper = basis
        if (atkFormulas.length) {
            // Compiled in-combat formulas are monotone with nonnegative
            // modifiers. Count the highest reachable ATK for the whole box.
            let delta = 0
            for (const f of atkFormulas) {
                if (!supported(f.evaluate(value(proficiency, min), -1))) return null
                delta += f.evaluate(value(proficiency, max) + 1e-8, 1)
            }
            if (!supported(delta)) return null
            basisUpper = { offset: basis.offset + delta, w: basis.w }
        }
        const parts = []
        // A positive bonus may be counted for the entire box as long as the
        // requirement is reachable. The exact scorer still tests each disc build.
        let conditionalRate = 0, conditionalCrit = 0, conditionalDamage = 0
        for (const c of conditions) {
            if (value(sources[c.reqStat], max) + MARGIN * (1 + c.min) < c.min) continue
            if (c.targetStat === "critRate") conditionalRate += c.calcValue
            if (c.targetStat === (kind === "sharp" ? "lacerationDmg" : "critDmg")) conditionalCrit += c.calcValue
            if (c.targetStat === "dmgBonus") conditionalDamage += c.calcValue
        }
        if (conditionalRate + value(cr, max) > 100 || conditionalCrit + value(crit, max) > 100
            || !supported(conditionalDamage)) return null
        let kink = false
        for (const g of groups.values()) {
            const plane = line(Math.log(g.scale))
            // log of a positive affine factor is concave: its tangent is an upper bound.
            const damage = conditionalDamage ? { offset: g.damage.offset + conditionalDamage, w: g.damage.w } : g.damage
            const factors = [basisUpper, damage, g.resistance]
            if (g.anomaly) factors.push(proficiency)
            for (const f of factors) {
                const u = value(f, ref)
                if (f === g.resistance && (u >= 2 || f.offset < 0.01)) {
                    plane.offset += Math.log(clip(value(f, max), 0.01, 2))
                } else {
                    if (u < 1e-6 || !supported(u)) return null
                    plane.offset += Math.log(u) - 1
                    add(plane, f, 1 / u)
                }
            }
            if (g.defense > 0) {
                // -log(level + defense - penetration) is convex until defense
                // reaches zero. Its secant extends above the flat capped part.
                const a = Math.min(g.defense, value(g.penetration, min))
                const b = Math.min(g.defense, value(g.penetration, max))
                const denom = g.level + (g.defense - b)
                const logB = Math.log(g.level / denom)
                if (b - a <= 1e-8) plane.offset += logB
                else {
                    const slope = Math.log1p((b - a) / denom) / (b - a)
                    plane.offset += logB - b * slope
                    add(plane, g.penetration, slope)
                }
            }
            const extraCrit = g.extraCrit + conditionalCrit
            const y0 = value(crit, min) + extraCrit
            const y1 = value(crit, max) + extraCrit
            const y = clip(value(crit, ref) + extraCrit, y0, y1)
            if (g.critMode !== "expected" && g.critMode !== "nonCrit") {
                const hits = g.critMode === "lacerationCrit" ? 2 : 1
                const slope = hits / (1 + y)
                plane.offset += hits * Math.log1p(y) + (extraCrit - y) * slope
                add(plane, crit, slope)
            }
            const cap = g.critMode !== "expected" ? 0 : kind === "sharp" ? sharpCap : 1
            for (let i = 0; i < cap; i++) {
                const shift = g.rate + conditionalRate - i
                const lo = value(cr, min) + shift, hi = value(cr, max) + shift
                const p = clip(value(cr, ref) + shift, lo, hi)
                const limit = Math.min(1, cap - i)
                if (hi <= 0) continue
                if (hi > limit && lo < limit) kink = true
                const [offset, b, d] = critLogPlane(lo, hi, y0, y1, p, y, limit, saturated && hi > limit)
                plane.offset += offset + shift * b + extraCrit * d
                add(plane, cr, b)
                add(plane, crit, d)
            }
            if (!Number.isFinite(plane.offset) || !plane.w.every(supported)) return null
            parts.push(plane)
        }
        // The sum of event bounds needs one common slope. For each event
        // maximise the residual linear form over the entire box, not at ref.
        if (separatePlanes && parts.length > 1) return { parts, kink }
        const result = parts[0]
        if (parts.length > 1) {
            const weights = parts.map(f => Math.exp(value(f, ref)))
            const total = weights.reduce((a, b) => a + b, 0)
            const common = line()
            for (let j = 0; j < parts.length; j++) add(common, parts[j], weights[j] / total)
            let sum = 0
            for (const f of parts) {
                let upper = f.offset
                for (let j = 0; j < size; j++) {
                    const diff = f.w[j] - common.w[j]
                    upper += diff * (diff > 0 ? max[j] : min[j])
                }
                sum += Math.exp(upper)
            }
            common.offset = Math.log(sum)
            if (!Number.isFinite(common.offset) || !common.w.every(supported)
                || value(common, ref) - Math.log(total) > 0.08) return null
            result.w = common.w
            result.offset = common.offset
        }
        result.offset += MARGIN
        result.kink = kink
        return result
    }
}
