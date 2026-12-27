export const DAMAGE_ELEMENTS = Object.freeze(["physical", "fire", "ice", "electric", "ether", "wind"])

export const ANOMALY_SETTLEMENT_TYPES = Object.freeze([
    "attribute",
    "turbulence",
    "disorder",
    "release",
    "luminescence",
])

export const ANOMALY_SETTLEMENT_TYPE_VALUES = new Set(ANOMALY_SETTLEMENT_TYPES)
export const COMMON_ANOMALY_SETTLEMENT_TYPES = Object.freeze(["attribute", "turbulence", "release"])
export const COMMON_ANOMALY_SETTLEMENT_TYPE_VALUES = new Set(COMMON_ANOMALY_SETTLEMENT_TYPES)
export const COMMON_ANOMALY_TARGET_STATS = Object.freeze([
    "anomalyDamageBonus", "baseMultiplierBonus", "anomalyCritRate", "anomalyCritDmg",
    "enemyDefReduction", "enemyDefIgnore", "enemyResReduction", "allResIgnore",
    "physicalDefIgnore", "fireDefIgnore", "iceDefIgnore", "electricDefIgnore", "etherDefIgnore", "windDefIgnore",
    "physicalResIgnore", "fireResIgnore", "iceResIgnore", "electricResIgnore", "etherResIgnore", "windResIgnore",
])
export const COMMON_ANOMALY_TARGET_STAT_VALUES = new Set(COMMON_ANOMALY_TARGET_STATS)

export function anomalySettlementTypes(target = {}) {
    const values = Array.isArray(target?.settlementTypes)
        ? target.settlementTypes
        : target?.settlementType !== undefined
            ? [target.settlementType]
            : ["attribute"]
    const normalized = [...new Set(values
        .map(value => String(value ?? "").trim())
        .filter(value => ANOMALY_SETTLEMENT_TYPE_VALUES.has(value)))]
    return normalized.length ? normalized : ["attribute"]
}

export const ELEMENT_DAMAGE_STAT_BY_ELEMENT = Object.freeze(Object.fromEntries(
    DAMAGE_ELEMENTS.map(element => [element, `${element}Dmg`]),
))

export const ELEMENT_CRIT_DMG_STAT_BY_ELEMENT = Object.freeze(Object.fromEntries(
    DAMAGE_ELEMENTS.map(element => [element, `${element}CritDmg`]),
))

export const ELEMENT_DEF_IGNORE_STAT_BY_ELEMENT = Object.freeze(Object.fromEntries(
    DAMAGE_ELEMENTS.map(element => [element, `${element}DefIgnore`]),
))

export const ELEMENT_SHEER_DMG_STAT_BY_ELEMENT = Object.freeze(Object.fromEntries(
    DAMAGE_ELEMENTS.map(element => [element, `${element}SheerDmg`]),
))

// Sharp/laceration damage has its own bonus axis. It deliberately does not
// reuse the ordinary or sheer element damage keys so target matching can keep
// the three damage domains independent.
export const ELEMENT_SHARP_DMG_STAT_BY_ELEMENT = Object.freeze(Object.fromEntries(
    DAMAGE_ELEMENTS.map(element => [element, `${element}SharpDmg`]),
))

export const ELEMENT_RES_IGNORE_STAT_BY_ELEMENT = Object.freeze(Object.fromEntries(
    DAMAGE_ELEMENTS.map(element => [element, `${element}ResIgnore`]),
))

export const ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT = Object.freeze(Object.fromEntries(
    DAMAGE_ELEMENTS.map(element => [element, `enemy${element[0].toUpperCase()}${element.slice(1)}ResReduction`]),
))

export const ELEMENT_CRIT_DMG_STATS = Object.freeze(Object.values(ELEMENT_CRIT_DMG_STAT_BY_ELEMENT))
export const ELEMENT_DEF_IGNORE_STATS = Object.freeze(Object.values(ELEMENT_DEF_IGNORE_STAT_BY_ELEMENT))
export const ELEMENT_SHARP_DMG_STATS = Object.freeze(Object.values(ELEMENT_SHARP_DMG_STAT_BY_ELEMENT))
export const SHEER_DAMAGE_MODIFIER_KIND_VALUES = Object.freeze(["sheerDmgBonus", ...Object.values(ELEMENT_SHEER_DMG_STAT_BY_ELEMENT)])

// Keep the public maintenance order independent of runtime-only modifiers.
const sharedSkillTargetPrefix = [
    "imbuementDmgBonus",
    "finalDmgBonus",
    "penRatio",
    "allResIgnore",
    "physicalResIgnore",
    "fireResIgnore",
    "iceResIgnore",
    "electricResIgnore",
    "etherResIgnore",
    "windResIgnore",
    "enemyDefReduction",
]
const sharedSkillTargetSuffix = [
    "enemyResReduction",
    "enemyPhysicalResReduction",
    "enemyFireResReduction",
    "enemyIceResReduction",
    "enemyElectricResReduction",
    "enemyEtherResReduction",
    "enemyWindResReduction",
    "dmgBonus",
    "physicalDmg",
    "fireDmg",
    "iceDmg",
    "electricDmg",
    "etherDmg",
    "windDmg",
    "sharpDmgBonus",
    "lacerationDmg",
    "critRate",
    ...ELEMENT_SHARP_DMG_STATS,
    "critDmg",
    "disorderDamageBonus",
    "stunDmgMultiplierBonus",
    "stunDmgMultiplierBonusAlways",
    "stunDmgMultiplierBonusCapAlways",
    ...SHEER_DAMAGE_MODIFIER_KIND_VALUES,
    ...ELEMENT_CRIT_DMG_STATS,
    ...ELEMENT_DEF_IGNORE_STATS,
    "skillMultiplierBonus",
    "skillMultiplierScaleBonus",
    "hpDamageMultiplier",
]
export const SHARED_SKILL_TARGET_STAT_KEYS = Object.freeze([...sharedSkillTargetPrefix, ...sharedSkillTargetSuffix])
export const SKILL_TARGET_STAT_KEYS = Object.freeze([...sharedSkillTargetPrefix, "enemyDefIgnore", ...sharedSkillTargetSuffix])

const skillTargetStats = new Set(SKILL_TARGET_STAT_KEYS)

export function isSkillTargetStat(stat) {
    return skillTargetStats.has(stat)
}

const ELEMENT_BY_INHERENT_STAT = new Map()
for (const element of DAMAGE_ELEMENTS) {
    for (const stat of [
        ELEMENT_DAMAGE_STAT_BY_ELEMENT[element],
        ELEMENT_CRIT_DMG_STAT_BY_ELEMENT[element],
        ELEMENT_DEF_IGNORE_STAT_BY_ELEMENT[element],
        ELEMENT_SHEER_DMG_STAT_BY_ELEMENT[element],
        ELEMENT_SHARP_DMG_STAT_BY_ELEMENT[element],
        ELEMENT_RES_IGNORE_STAT_BY_ELEMENT[element],
        ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT[element],
    ]) {
        ELEMENT_BY_INHERENT_STAT.set(stat, element)
    }
}

function clone(value) {
    return globalThis.structuredClone
        ? globalThis.structuredClone(value)
        : JSON.parse(JSON.stringify(value))
}

function nonEmptyArray(value) {
    return Array.isArray(value) ? [...new Set(value.filter(Boolean).map(String))] : []
}

function normalizedReleaseTargets(value) {
    if (!Array.isArray(value)) return []
    const seen = new Set()
    return value
        .filter(item => item && typeof item === "object" && !Array.isArray(item))
        .map(item => ({ agentId: String(item.agentId ?? "").trim(), profileId: String(item.profileId ?? "").trim() }))
        .filter(item => item.agentId && item.profileId)
        .filter(item => {
            const key = `${item.agentId}\u0000${item.profileId}`
            if (seen.has(key)) return false
            seen.add(key)
            return true
        })
}

function explicitStatsForElements(stat, elements) {
    const mapping = stat === "dmgBonus"
        ? ELEMENT_DAMAGE_STAT_BY_ELEMENT
        : stat === "critDmg"
            ? ELEMENT_CRIT_DMG_STAT_BY_ELEMENT
            : ["enemyDefIgnore", "enemyDefReduction"].includes(stat)
                ? ELEMENT_DEF_IGNORE_STAT_BY_ELEMENT
                : stat === "enemyResReduction"
                    ? ELEMENT_RES_REDUCTION_STAT_BY_ELEMENT
                    : stat === "sheerDmgBonus"
                        ? ELEMENT_SHEER_DMG_STAT_BY_ELEMENT
                        : stat === "sharpDmgBonus"
                            ? ELEMENT_SHARP_DMG_STAT_BY_ELEMENT
                        : null
    return mapping ? elements.map(element => mapping[element]).filter(Boolean) : []
}

function normalizedAppliesTo(rule) {
    if (!rule?.appliesTo || typeof rule.appliesTo !== "object" || Array.isArray(rule.appliesTo)) {
        return null
    }
    const appliesTo = { ...rule.appliesTo }
    for (const key of ["damageKinds", "settlementTypes", "anomalyEffects", "anomalyVariants", "elements", "releaseTargets", "skillTargets"]) {
        if (Array.isArray(appliesTo[key]) && !appliesTo[key].length) {
            delete appliesTo[key]
        }
    }
    return Object.keys(appliesTo).length ? appliesTo : null
}

function moveLegacySkillTargets(rule, appliesTo) {
    const skillTargets = Array.isArray(appliesTo?.skillTargets) ? appliesTo.skillTargets : []
    if (!skillTargets.length) {
        return
    }
    if (!rule.target || rule.target.kind === "default") {
        rule.target = { kind: "skill", skillTargets: clone(skillTargets) }
        delete appliesTo.skillTargets
        return
    }
    if (rule.target.kind === "skill"
        && JSON.stringify(rule.target.skillTargets ?? []) === JSON.stringify(skillTargets)) {
        delete appliesTo.skillTargets
    }
}

function migrateLegacyReleaseTarget(rule) {
    const target = rule?.target
    const targetVariants = nonEmptyArray(target?.anomalyVariants)
    if (target?.kind === "anomaly" && targetVariants.length && targetVariants.every(value => value === "release")) {
        target.settlementType = "release"
        delete target.anomalyVariants
    }

    const appliesTo = rule?.appliesTo
    const appliesToVariants = nonEmptyArray(appliesTo?.anomalyVariants)
    if (!appliesToVariants.length || !appliesToVariants.every(value => value === "release")) return

    if (!rule.target || rule.target.kind === "default") {
        rule.target = {
            kind: "anomaly",
            settlementType: "release",
            ...(nonEmptyArray(appliesTo.anomalyEffects).length
                ? { anomalyEffects: nonEmptyArray(appliesTo.anomalyEffects) }
                : {}),
        }
        delete appliesTo.anomalyEffects
    } else if (rule.target.kind === "anomaly") {
        rule.target.settlementType = "release"
        delete rule.target.anomalyVariants
    }
    delete appliesTo.anomalyVariants
}

export function normalizeEffectRuleTarget(rule = {}) {
    const target = rule?.target
    if (target?.kind === "default") {
        rule.target = { kind: "default" }
        return rule
    }

    if (target?.kind !== "anomaly") {
        if ((target === undefined || target === null) && rule?.stat === "anomalyDamageBonus") {
            rule.target = { kind: "default" }
        }
        return rule
    }

    rule.target = { ...target }
    if (Array.isArray(rule.target.settlementTypes)) {
        rule.target.settlementTypes = anomalySettlementTypes(rule.target)
        if (rule.target.settlementTypes.length === 1) {
            rule.target.settlementType = rule.target.settlementTypes[0]
            delete rule.target.settlementTypes
        } else {
            delete rule.target.settlementType
        }
    }
    if (Array.isArray(rule.target.anomalyEffects) && rule.target.anomalyEffects.length === 0) {
        delete rule.target.anomalyEffects
    }
    const releaseTargets = normalizedReleaseTargets(rule.target.releaseTargets)
    if (releaseTargets.length) rule.target.releaseTargets = releaseTargets
    else delete rule.target.releaseTargets

    if (rule.target.settlementType === "luminescence"
        && Array.isArray(rule.target.anomalyVariants)
        && rule.target.anomalyVariants.length === 0) {
        delete rule.target.anomalyVariants
    }
    return rule
}

function migrateRule(rule = {}) {
    const next = clone(rule)
    migrateLegacyReleaseTarget(next)
    normalizeEffectRuleTarget(next)
    const legacySkillTargets = Array.isArray(next.appliesTo?.skillTargets) ? next.appliesTo.skillTargets : []
    if (next.type === "damageModifier"
        && (legacySkillTargets.length || !["directDamageBonus", "skillMultiplierBonus"].includes(next.kind))) {
        const rawValue = Number(next.value ?? 0)
        next.type = "fixed"
        next.stat = next.kind === "directDamageBonus" ? "dmgBonus" : next.kind
        next.value = next.valueUnit === "decimal" || Math.abs(rawValue) <= 1 ? rawValue * 100 : rawValue
        next.mode = "flat"
        next.target = legacySkillTargets.length
            ? { kind: "skill", skillTargets: clone(legacySkillTargets) }
            : next.target ?? { kind: "default" }
        delete next.kind
        delete next.valueUnit
        if (next.appliesTo) delete next.appliesTo.skillTargets
    }
    const appliesTo = normalizedAppliesTo(next)
    if (!appliesTo) {
        delete next.appliesTo
        return [next]
    }

    const rawLegacySettlementTypes = nonEmptyArray(appliesTo.settlementTypes)
    const legacySettlementTypes = rawLegacySettlementTypes
        .filter(type => ANOMALY_SETTLEMENT_TYPE_VALUES.has(type))
    if (legacySettlementTypes.length && legacySettlementTypes.length === rawLegacySettlementTypes.length) {
        const currentTarget = next.target
        if (!currentTarget || currentTarget.kind === "default") {
            next.target = {
                kind: "anomaly",
                ...(legacySettlementTypes.length === 1
                    ? { settlementType: legacySettlementTypes[0] }
                    : { settlementTypes: legacySettlementTypes }),
            }
        } else if (currentTarget.kind === "anomaly") {
            next.target = {
                ...currentTarget,
                ...(legacySettlementTypes.length === 1
                    ? { settlementType: legacySettlementTypes[0] }
                    : { settlementTypes: legacySettlementTypes }),
            }
            if (legacySettlementTypes.length > 1) delete next.target.settlementType
            else delete next.target.settlementTypes
        }
        if (next.target?.kind === "anomaly" && nonEmptyArray(appliesTo.anomalyEffects).length) {
            next.target.anomalyEffects = nonEmptyArray(appliesTo.anomalyEffects)
            delete appliesTo.anomalyEffects
        }
        delete appliesTo.settlementTypes
    }

    moveLegacySkillTargets(next, appliesTo)
    const elements = nonEmptyArray(appliesTo.elements)
    if (elements.length) {
        const inherentElement = ELEMENT_BY_INHERENT_STAT.get(next.stat)
        if (inherentElement && elements.length === 1 && elements[0] === inherentElement) {
            delete appliesTo.elements
        } else {
            const explicitStats = explicitStatsForElements(next.stat, elements)
            if (explicitStats.length === elements.length) {
                delete appliesTo.elements
                const baseId = String(next.id ?? "effect")
                const stackGroup = next.type === "stacked" && explicitStats.length > 1
                    ? next.stackGroup ?? `${baseId}_element_values`
                    : next.stackGroup
                return explicitStats.map(stat => {
                    const migrated = {
                        ...clone(next),
                        id: explicitStats.length > 1 ? `${baseId}_${stat}` : baseId,
                        stat,
                        ...(stackGroup ? { stackGroup } : {}),
                    }
                    if (Object.keys(appliesTo).length) migrated.appliesTo = clone(appliesTo)
                    else delete migrated.appliesTo
                    return migrated
                })
            }
        }
    }

    if (Object.keys(appliesTo).length) next.appliesTo = appliesTo
    else delete next.appliesTo
    return [next]
}

function migrateEffectSet(effectSet) {
    const idReplacements = new Map()
    const migratedRules = []
    for (const rule of effectSet.effects ?? []) {
        const migrated = migrateRule(rule)
        migratedRules.push(...migrated)
        const oldId = String(rule?.id ?? "")
        if (oldId && (migrated.length !== 1 || migrated[0]?.id !== oldId)) {
            idReplacements.set(oldId, migrated.map(item => item.id).filter(Boolean))
        }
    }
    effectSet.effects = migratedRules
    if (Array.isArray(effectSet.buffModifiers) && idReplacements.size) {
        for (const modifier of effectSet.buffModifiers) {
            if (!Array.isArray(modifier?.targetEffectIds)) continue
            modifier.targetEffectIds = [...new Set(modifier.targetEffectIds.flatMap(id => idReplacements.get(id) ?? [id]))]
        }
    }
}

export function normalizeLegacyEffectAppliesToInValue(value) {
    if (Array.isArray(value)) {
        value.forEach(normalizeLegacyEffectAppliesToInValue)
        return value
    }
    if (!value || typeof value !== "object") {
        return value
    }
    for (const child of Object.values(value)) {
        normalizeLegacyEffectAppliesToInValue(child)
    }
    if (Array.isArray(value.effects)) {
        migrateEffectSet(value)
    }
    return value
}

export function hasLegacyEffectAppliesTo(value) {
    if (Array.isArray(value)) return value.some(hasLegacyEffectAppliesTo)
    if (!value || typeof value !== "object") return false
    if (value.appliesTo && typeof value.appliesTo === "object" && Object.keys(value.appliesTo).length) return true
    return Object.values(value).some(hasLegacyEffectAppliesTo)
}
