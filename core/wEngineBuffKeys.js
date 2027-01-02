// 旧编号与正式编号共用一条规则，适用于自身、队友、覆盖率与音擎精修。
export function normalizeWEngineBuffKey(catalog, key) {
    const match = /^wEngine:([^.]+)\.(self|team)$/.exec(String(key ?? ""))
    if (!match) return key
    const engine = catalog?.wEnginesMap?.get(match[1])
        ?? catalog?.wEngines?.find(item => item.id === match[1] || item.legacyIds?.includes(match[1]))
    return engine ? `wEngine:${engine.id}.${match[2]}` : key
}

// 以整条正式记录为准，包含手填的 0。只有旧记录时保留原值。
// 多个旧编号同时存在时也不依赖 JSON 键的写入顺序。
export function normalizeWEngineKeyedRecord(catalog, value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {}
    let result = value
    for (const key of Object.keys(value).filter(key => key.startsWith("wEngine:")).sort()) {
        const id = normalizeWEngineBuffKey(catalog, key)
        if (id === key) continue
        if (result === value) result = { ...value }
        if (!Object.prototype.hasOwnProperty.call(result, id)) result[id] = value[key]
        delete result[key]
    }
    return result
}
