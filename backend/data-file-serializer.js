const COMPACT_DATA_FILES = new Set(["agents.json", "agent_skills.json"])
export const COMPACT_INLINE_MAX_BYTES = 240
export const SEED_FILE_LIMIT_BYTES = 1024 * 1024
export const CATALOG_RESPONSE_LIMIT_BYTES = 4 * 1024 * 1024

function formatCompact(value, depth) {
    const compact = JSON.stringify(value)
    if (compact === undefined) return undefined
    if (value === null || typeof value !== "object") return compact
    const indent = " ".repeat(depth)
    if (Buffer.byteLength(indent + compact, "utf8") <= COMPACT_INLINE_MAX_BYTES) return compact
    const childIndent = `${indent} `
    if (Array.isArray(value)) {
        if (!value.length) return "[]"
        const rows = []
        for (let index = 0; index < value.length; index += 1) {
            rows.push(`${childIndent}${formatCompact(value[index], depth + 1) ?? "null"}`)
        }
        return `[\n${rows.join(",\n")}\n${indent}]`
    }
    const rows = []
    const keys = Object.keys(value)
    for (let index = 0; index < keys.length; index += 1) {
        const key = keys[index]
        const formatted = formatCompact(value[key], depth + 1)
        if (formatted === undefined) continue
        rows.push(`${childIndent}${JSON.stringify(key)}: ${formatted}`)
    }
    if (!rows.length) return "{}"
    return `{\n${rows.join(",\n")}\n${indent}}`
}

export function serializeDataFile(fileName, payload) {
    if (!COMPACT_DATA_FILES.has(fileName)) return JSON.stringify(payload, null, 2) + "\n"
    return (formatCompact(payload, 0) ?? "null") + "\n"
}

export function capacityThresholdBytes(limitBytes, ratio) {
    return Math.ceil(limitBytes * ratio)
}

export function capacityTier(bytes, limitBytes) {
    if (!Number.isFinite(bytes) || bytes <= 0) return null
    if (bytes > limitBytes) return "over"
    if (bytes >= capacityThresholdBytes(limitBytes, 0.9)) return "90"
    if (bytes >= capacityThresholdBytes(limitBytes, 0.85)) return "85"
    return null
}

export function collectCapacityWarnings({ fileName, savedFileBytes, catalogResponseBytes }) {
    const warnings = []
    const fileTier = capacityTier(savedFileBytes, SEED_FILE_LIMIT_BYTES)
    if (fileTier === "over") {
        warnings.push(`容量超限：${fileName} 保存后超过 1 MiB，本地资料已保存，但生产发布单文件校验会失败；请先精简目录再发布。`)
    } else if (fileTier === "90") {
        warnings.push(`容量警告：${fileName} 保存后已达 1 MiB 上限的 90% 以上，请尽快精简目录以免接近发布限制。`)
    } else if (fileTier === "85") {
        warnings.push(`容量提醒：${fileName} 保存后已达 1 MiB 上限的 85% 以上，建议控制后续新增内容。`)
    }

    const responseTier = Number.isFinite(catalogResponseBytes) && catalogResponseBytes >= CATALOG_RESPONSE_LIMIT_BYTES
        ? "over"
        : capacityTier(catalogResponseBytes, CATALOG_RESPONSE_LIMIT_BYTES)
    if (responseTier === "over") {
        warnings.push("容量超限：未压缩目录响应已达到或超过 4 MiB，本地资料已保存，但生产发布接口校验要求严格小于 4 MiB；请精简目录后再发布。")
    } else if (responseTier === "90") {
        warnings.push("容量警告：未压缩目录响应已达 4 MiB 上限的 90% 以上，接近生产发布接口限制。")
    } else if (responseTier === "85") {
        warnings.push("容量提醒：未压缩目录响应已达 4 MiB 上限的 85% 以上，建议控制目录规模。")
    }
    return warnings
}

export function combineMaintenanceWarnings(...warnings) {
    const items = [...new Set(warnings.flat(Infinity).filter(Boolean).map(item => String(item).trim()).filter(Boolean))]
    let combined = ""
    for (const item of items) {
        if (!combined) {
            combined = item
        } else if (/[。！？]$/u.test(combined)) {
            combined += item
        } else {
            combined = `${combined.replace(/[；;]+$/u, "")}；${item}`
        }
    }
    return combined
}
