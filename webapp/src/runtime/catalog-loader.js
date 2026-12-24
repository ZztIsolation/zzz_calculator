import { buildMeta, normalizeCatalog } from "../../../core/calculator-core.js"

let catalogPromise = null
let metaPromise = null
let metaSourcePromise = null

export function invalidateCatalogCache() {
    catalogPromise = null
    metaPromise = null
    metaSourcePromise = null
}

function cloneJson(value) {
    if (typeof structuredClone === "function") {
        return structuredClone(value)
    }
    return JSON.parse(JSON.stringify(value))
}

async function requestJson(path) {
    const response = await fetch(path, { cache: path === "/api/catalog" ? "no-cache" : "no-store" })
    if (!response.ok) {
        const text = await response.text()
        throw new Error(text || `Request failed: ${response.status}`)
    }
    return response.json()
}

async function requestFirstJson(paths) {
    const errors = []
    for (const path of paths) {
        try {
            return await requestJson(path)
        } catch (error) {
            errors.push(error)
        }
    }

    throw errors.at(-1) ?? new Error("Request failed")
}

export function loadCatalog() {
    if (!catalogPromise) {
        const pending = requestFirstJson(["/api/catalog", "/static/catalog.json"]).then(normalizeCatalog)
        catalogPromise = pending
        pending.catch(() => {
            if (catalogPromise === pending) catalogPromise = null
            if (metaSourcePromise === pending) {
                metaPromise = null
                metaSourcePromise = null
            }
        })
    }
    return catalogPromise
}

export function loadMeta() {
    if (!metaPromise) {
        const source = loadCatalog()
        const pending = source.then(catalog => buildMeta(catalog))
        metaPromise = pending
        metaSourcePromise = source
        pending.catch(() => {
            if (metaPromise !== pending) return
            metaPromise = null
            metaSourcePromise = null
            if (catalogPromise === source) catalogPromise = null
        })
    }
    return metaPromise
}

export async function loadExampleYeShunguang() {
    const catalog = await loadCatalog()
    return cloneJson(catalog.examples?.yeShunguang ?? {})
}
