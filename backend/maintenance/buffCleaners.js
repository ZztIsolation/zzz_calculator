import { createHash } from "node:crypto"
import { fieldBuffModeOption, fieldBuffPhaseName } from "../../core/maintenanceValidation.js"
import { normalizeEffectRuleTarget } from "../../core/effectRuleTargets.js"
import { normalizeLegacyBuffStat } from "../../core/shared-combat.js"

function stableSlug(value, fallback = "item") {
    const raw = String(value ?? "").trim()
    const slug = raw
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "_")
        .replace(/^_+|_+$/g, "")
    if (slug) {
        return slug
    }
    const hashSource = raw || fallback
    return `${fallback}_${createHash("sha1").update(hashSource, "utf8").digest("hex").slice(0, 8)}`
}

function zhOnly(value) {
    if (typeof value === "string") {
        return { zhCN: value }
    }

    return {
        zhCN: String(value?.zhCN ?? value?.en ?? "").trim(),
    }
}

function cleanOptionalZh(value) {
    const clean = zhOnly(value)
    return clean.zhCN ? clean : null
}

// ID allocation belongs to the caller. All cleaners can run against plain records.
export function maintenanceBuffCleaners(randomId) {
    function cleanEffectRule(effect = {}) {
        if (["sharpOverflowPerCritRate", "sharpOverflowCap"].includes(String(effect.stat ?? ""))
            || ["sharpOverflowPerCritRate", "sharpOverflowCap"].includes(String(effect.kind ?? ""))
            || ["marrow-overflow-rate", "marrow-overflow-cap"].includes(String(effect.id ?? ""))) {
            return null
        }
        const { sourceStat, ...rest } = effect
        const trimmedSourceStat = String(sourceStat ?? "").trim()
        const next = normalizeEffectRuleTarget({
            ...rest,
            ...(rest.type === "derived" && trimmedSourceStat ? { sourceStat: trimmedSourceStat } : {}),
            ...(rest.stat ? { stat: normalizeLegacyBuffStat(rest.stat) } : {}),
            ...(rest.kind ? { kind: normalizeLegacyBuffStat(rest.kind) } : {}),
            id: rest.id || randomId("effect"),
        })

        if (rest.sourceLabel) {
            next.sourceLabel = zhOnly(rest.sourceLabel)
        }

        return next
    }

    function cleanBuffModifier(modifier = {}) {
        const operation = modifier.operation ?? "multiplyResolvedValue"
        const next = {
            ...modifier,
            id: modifier.id || randomId("modifier"),
            operation,
        }

        if (operation === "addValue") {
            delete next.factor
            if (modifier.value !== undefined && modifier.value !== null && modifier.value !== "") {
                next.value = Number(modifier.value)
            }
        } else if (operation === "addFormulaParameters") {
            delete next.factor
            delete next.value
            const deltas = modifier.parameterDeltas
            next.parameterDeltas = deltas && typeof deltas === "object" && !Array.isArray(deltas)
                ? Object.fromEntries(Object.entries(deltas)
                    .map(([key, value]) => [String(key).trim(), Number(value)]))
                : {}
        } else if (operation === "followBuffCoverage") {
            delete next.factor
            delete next.value
        } else if (operation === "scaleFormulaParameterByCoverage") {
            delete next.factor
            delete next.value
            delete next.parameterDeltas
            next.parameter = String(modifier.parameter ?? "").trim()
            if (modifier.baseValue !== undefined) next.baseValue = Number(modifier.baseValue)
            next.sourceEffectId = String(modifier.sourceEffectId ?? "").trim()
            if (modifier.sourceBuffId !== undefined) next.sourceBuffId = String(modifier.sourceBuffId ?? "").trim()
        } else {
            delete next.value
        }

        if (modifier.label) {
            next.label = zhOnly(modifier.label)
        }

        next.targetBuffIds = Array.isArray(modifier.targetBuffIds)
            ? modifier.targetBuffIds.map(item => String(item ?? "").trim()).filter(Boolean)
            : []
        next.targetEffectIds = Array.isArray(modifier.targetEffectIds)
            ? modifier.targetEffectIds.map(item => String(item ?? "").trim()).filter(Boolean)
            : []

        return next
    }

    function cleanBuff(buff = {}) {
        const next = {
            ...buff,
            id: buff.id || randomId("buff"),
            effects: (buff.effects ?? []).map(cleanEffectRule).filter(Boolean),
            buffModifiers: (buff.buffModifiers ?? []).map(cleanBuffModifier),
        }

        if (buff.name) {
            next.name = zhOnly(buff.name)
        }

        const source = cleanOptionalZh(buff.source ?? buff.sourceLabel)
        if (source) {
            next.source = source
            next.sourceLabel = source
        } else {
            delete next.source
            delete next.sourceLabel
        }

        const description = cleanOptionalZh(buff.description)
        if (description) {
            next.description = description
        } else {
            delete next.description
        }

        if (buff.conditionLabel && typeof buff.conditionLabel === "object") {
            next.conditionLabel = zhOnly(buff.conditionLabel)
        }

        if (buff.mechanismRef && typeof buff.mechanismRef === "object") {
            const ref = buff.mechanismRef
            next.mechanismRef = {
                ...(ref.agentId !== undefined && String(ref.agentId).trim()
                    ? { agentId: String(ref.agentId).trim() }
                    : {}),
                mechanismId: String(ref.mechanismId ?? "").trim(),
            }
            const cleanMap = map => map && typeof map === "object" && !Array.isArray(map)
                ? Object.fromEntries(Object.entries(map)
                    .map(([key, value]) => [String(key).trim(), String(value ?? "").trim()])
                    .filter(([key, value]) => key && value))
                : {}
            next.effectIds = cleanMap(buff.effectIds)
            if (buff.modifierIds !== undefined) next.modifierIds = cleanMap(buff.modifierIds)
            else delete next.modifierIds
            next.effects = []
            next.buffModifiers = []
        }

        return next
    }

    function cleanFieldPeriod(period = {}) {
        const modeId = String(period.modeId ?? "").trim()
        const gameVersion = String(period.gameVersion ?? "").trim()
        const phaseNo = Number(period.phaseNo)
        const canonicalPhaseName = fieldBuffPhaseName(phaseNo)
        return {
            modeId,
            gameVersion,
            phaseNo: Number.isFinite(phaseNo) ? phaseNo : period.phaseNo,
            phaseName: canonicalPhaseName ?? zhOnly(period.phaseName),
        }
    }

    function fieldSourcePeriod(period = {}) {
        const version = String(period.gameVersion ?? "").trim()
        const phase = String(period.phaseName?.zhCN ?? period.phaseName ?? "").trim()
        if (!version || !phase) {
            return null
        }
        return { zhCN: `${version}版本${phase}` }
    }

    function cleanFieldBuff(buff = {}, options = {}) {
        const originalId = String(options.originalId ?? buff.id ?? "").trim()
        const next = cleanBuff({
            ...buff,
            ...(originalId ? { id: originalId } : {}),
            sourceType: "field",
            scope: "inCombat",
        })
        delete next._maintenanceOriginalId
        next.period = cleanFieldPeriod(buff.period)
        const mode = fieldBuffModeOption(next.period.modeId)
        if (mode?.source) {
            next.source = zhOnly(mode.source)
            delete next.sourceLabel
        }

        const generatedSourcePeriod = fieldSourcePeriod(next.period)
        if (generatedSourcePeriod) {
            next.sourcePeriod = generatedSourcePeriod
        } else {
            delete next.sourcePeriod
        }

        if (!originalId) {
            const versionSlug = String(next.period.gameVersion ?? "").replace(/\./g, "_")
            const nameSlug = stableSlug(next.name?.en ?? next.name?.zhCN ?? next.name, "buff")
            next.id = [
                "field",
                next.period.modeId || "unknown",
                versionSlug ? `v${versionSlug}` : "vunknown",
                next.period.phaseNo ? `p${next.period.phaseNo}` : "punknown",
                nameSlug,
            ].join(".")
        } else {
            next.id = originalId
        }

        return next
    }

    function cleanTemplateBuffModifier(modifier = {}) {
        const operation = modifier.operation ?? "multiplyResolvedValue"
        const next = {
            ...modifier,
            id: String(modifier.id ?? "").trim(),
            operation,
        }
        if (operation === "addValue") {
            delete next.factor
            if (modifier.value !== undefined && modifier.value !== null && modifier.value !== "") {
                next.value = Number(modifier.value)
            }
        } else if (operation === "addFormulaParameters") {
            delete next.factor
            delete next.value
            const deltas = modifier.parameterDeltas
            next.parameterDeltas = deltas && typeof deltas === "object" && !Array.isArray(deltas)
                ? Object.fromEntries(Object.entries(deltas)
                    .map(([key, value]) => [String(key).trim(), Number(value)]))
                : {}
        } else if (operation === "followBuffCoverage") {
            delete next.factor
            delete next.value
        } else if (operation === "scaleFormulaParameterByCoverage") {
            delete next.factor
            delete next.value
            delete next.parameterDeltas
            next.parameter = String(modifier.parameter ?? "").trim()
            if (modifier.baseValue !== undefined) next.baseValue = Number(modifier.baseValue)
            next.sourceEffectId = String(modifier.sourceEffectId ?? "").trim()
            if (modifier.sourceBuffId !== undefined) next.sourceBuffId = String(modifier.sourceBuffId ?? "").trim()
        } else {
            delete next.value
        }
        if (modifier.label) next.label = zhOnly(modifier.label)
        if (modifier.targetMechanismId !== undefined) {
            next.targetMechanismId = String(modifier.targetMechanismId ?? "").trim()
        }
        if (Array.isArray(modifier.targetEffectIds)) {
            next.targetEffectIds = modifier.targetEffectIds.map(item => String(item ?? "").trim()).filter(Boolean)
        }
        for (const key of ["legacyEffectId", "legacyTeamEffectId"]) {
            if (modifier[key] !== undefined) next[key] = String(modifier[key] ?? "").trim()
        }
        return next
    }

    function cleanSharedMechanism(mechanism = {}) {
        const next = {
            ...mechanism,
            id: String(mechanism.id ?? "").trim(),
        }
        if (mechanism.name) next.name = zhOnly(mechanism.name)
        if (mechanism.skillScaling && typeof mechanism.skillScaling === "object" && !Array.isArray(mechanism.skillScaling)) {
            next.skillScaling = {
                ...mechanism.skillScaling,
                categoryId: String(mechanism.skillScaling.categoryId ?? "").trim(),
                parameters: mechanism.skillScaling.parameters
                    && typeof mechanism.skillScaling.parameters === "object"
                    && !Array.isArray(mechanism.skillScaling.parameters)
                    ? Object.fromEntries(Object.entries(mechanism.skillScaling.parameters)
                        .map(([name, list]) => [name, Array.isArray(list) ? list.map(Number) : list]))
                    : mechanism.skillScaling.parameters,
            }
        }
        next.effects = (Array.isArray(mechanism.effects) ? mechanism.effects : [])
            .map(rule => {
                if (!rule || typeof rule !== "object") return rule
                const cleaned = cleanEffectRule(rule)
                if (cleaned && cleaned.selfOnly !== true) delete cleaned.selfOnly
                return cleaned
            })
            .filter(Boolean)
        next.buffModifiers = (Array.isArray(mechanism.buffModifiers) ? mechanism.buffModifiers : [])
            .map(modifier => modifier && typeof modifier === "object" ? cleanTemplateBuffModifier(modifier) : modifier)
            .filter(Boolean)
        return next
    }

    return { cleanEffectRule, cleanBuffModifier, cleanBuff, cleanFieldBuff, cleanSharedMechanism }
}

export { zhOnly, cleanOptionalZh }
