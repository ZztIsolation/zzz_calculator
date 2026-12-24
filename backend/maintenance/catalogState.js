import { createHash } from "node:crypto"
import { toWireCatalog } from "../calculator.js"

function serializeCatalog(value) {
    const text = JSON.stringify(toWireCatalog(value))
    return { text, etag: `"${createHash("sha256").update(text).digest("hex")}"` }
}

export async function createCatalogState(load) {
    let current
    async function publish() {
        const catalog = await load()
        current = { catalog, response: serializeCatalog(catalog) }
    }
    await publish()
    return {
        publish,
        get catalog() { return current.catalog },
        get response() { return current.response },
    }
}

// One queue for every maintenance resource, including all combat_buffs writers.
export function createMaintenanceQueue() {
    let tail = Promise.resolve()
    return operation => {
        const run = tail.then(operation)
        tail = run.then(() => undefined, () => undefined)
        return run
    }
}
