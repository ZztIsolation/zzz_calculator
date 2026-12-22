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
        const next = normalizeEffectRuleTarget({
            ...rest,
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

    return { cleanEffectRule, cleanBuffModifier, cleanBuff, cleanFieldBuff }
}

export { zhOnly, cleanOptionalZh }
