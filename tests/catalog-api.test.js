import { gzipSync } from "node:zlib"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { createServer } from "node:net"
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { buildMeta, loadCatalog, normalizeCatalog, toWireCatalog } from "../backend/calculator.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const tempRoot = await mkdtemp(path.join(os.tmpdir(), "zzz-catalog-cache-"))
const dataDir = path.join(tempRoot, "data")
const port = await new Promise((resolve, reject) => {
    const probe = createServer()
    probe.once("error", reject)
    probe.listen(0, "127.0.0.1", () => {
        const selectedPort = probe.address().port
        probe.close(error => error ? reject(error) : resolve(selectedPort))
    })
})
const baseUrl = `http://127.0.0.1:${port}`
let server
let serverOutput = ""

async function readCatalog(etag) {
    const response = await fetch(`${baseUrl}/api/catalog`, {
        headers: { Origin: "https://read-only.example", ...(etag ? { "If-None-Match": etag } : {}) },
    })
    const text = await response.text()
    assert.equal(response.headers.get("cache-control"), "no-cache")
    assert.equal(response.headers.get("access-control-allow-origin"), "*")
    return { status: response.status, etag: response.headers.get("etag"), text }
}

async function saveEngine(engine) {
    return fetch(`${baseUrl}/api/maintenance/w-engines`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Origin: baseUrl },
        body: JSON.stringify(engine),
    })
}

async function refresh(origin = baseUrl) {
    return fetch(`${baseUrl}/api/maintenance/refresh-catalog`, {
        method: "POST", headers: { Origin: origin },
    })
}

try {
    await mkdir(dataDir)
    for (const fileName of await readdir(path.join(rootDir, "data"))) {
        if (fileName.endsWith(".json") && fileName !== "user_drive_discs.json") {
            await copyFile(path.join(rootDir, "data", fileName), path.join(dataDir, fileName))
        }
    }
    const loadedCatalog = await loadCatalog(dataDir, path.join(rootDir, "examples"))
    const expected = JSON.parse(JSON.stringify(toWireCatalog(loadedCatalog)))
    server = spawn(process.execPath, ["--import", "./tests/fixtures/catalog-write-fault.js", "backend/server.js"], {
        cwd: rootDir,
        env: {
            ...process.env,
            HOST: "127.0.0.1",
            PORT: String(port),
            NODE_ENV: "production",
            ENKA_IMPORT_ENABLED: "false",
            MAINTENANCE_ENABLED: "true",
            ZZZ_CALCULATOR_DATA_DIR: dataDir,
        },
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
    })
    server.stdout.on("data", chunk => { serverOutput += chunk.toString() })
    server.stderr.on("data", chunk => { serverOutput += chunk.toString() })
    let ready = false
    for (let attempt = 0; attempt < 100; attempt += 1) {
        if (await fetch(`${baseUrl}/api/health`).then(response => response.ok).catch(() => false)) {
            ready = true
            break
        }
        await new Promise(resolve => setTimeout(resolve, 50))
    }
    assert.ok(ready, `Catalog integration server did not start.\n${serverOutput}`)

    const initial = await readCatalog()
    assert.equal(initial.status, 200)
    assert.match(initial.etag, /^"[a-f0-9]{64}"$/)
    const parsedInitial = JSON.parse(initial.text)
    assert.deepEqual(parsedInitial, expected, "wire serialization must retain every primary catalog field and omit derived display/map duplicates")
    assert.equal(initial.text, JSON.stringify(expected), "catalog must use compact JSON")
    assert.equal(
        Object.keys(parsedInitial).some(key => key.startsWith("display") || key.endsWith("Map")),
        false,
        "wire catalog must not include derived display* arrays or empty *Map placeholders",
    )
    const wireBytes = Buffer.byteLength(initial.text)
    const responseLimit = 4 * 1024 * 1024
    console.log("/api/catalog", { wireBytes, remaining: responseLimit - wireBytes, simulatedGzipBytes: gzipSync(initial.text).length })
    assert.ok(wireBytes < responseLimit,
        `wire /api/catalog (${wireBytes} bytes) must stay below the 4 MiB production validation limit`)
    const reconstructed = normalizeCatalog(parsedInitial)
    assert.deepEqual(
        JSON.parse(JSON.stringify(reconstructed)),
        JSON.parse(JSON.stringify(loadedCatalog)),
        "normalizeCatalog(wire) must reconstruct all derived display collections identically",
    )
    assert.deepEqual(
        buildMeta(reconstructed),
        buildMeta(loadedCatalog),
        "buildMeta after wire round-trip must match in-memory catalog",
    )
    assert.equal(reconstructed.agentsMap.size, loadedCatalog.agentsMap.size)
    assert.equal(reconstructed.combatBuffsMap.size, loadedCatalog.combatBuffsMap.size)
    assert.equal(reconstructed.wEnginesMap.size, loadedCatalog.wEnginesMap.size)
    for (const condition of [initial.etag, `W/${initial.etag}`, `"stale", W/${initial.etag}`, "*"]) {
        const unchanged = await readCatalog(condition)
        assert.equal(unchanged.status, 304, `matching If-None-Match ${condition} must avoid retransmission`)
        assert.equal(unchanged.etag, initial.etag)
        assert.equal(unchanged.text, "")
    }
    const stale = await readCatalog('"stale"')
    assert.equal(stale.status, 200)
    assert.equal(stale.text, initial.text)

    const source = JSON.parse(await readFile(path.join(dataDir, "w_engines.json"), "utf8")).wEngines[0]
    const engine = { ...source, id: `${source.id}__catalog_cache_test`, name: { zhCN: "目录缓存测试音擎" } }
    const saved = await saveEngine(engine)
    assert.equal(saved.status, 200, await saved.text())
    const changed = await readCatalog(initial.etag)
    assert.equal(changed.status, 200)
    assert.notEqual(changed.etag, initial.etag)
    assert.ok(JSON.parse(changed.text).wEngines.some(item => item.id === engine.id))
    assert.equal((await readCatalog(changed.etag)).status, 304)

    const enginePath = path.join(dataDir, "w_engines.json")
    const onDisk = async () => readFile(enginePath, "utf8")
    const before = await onDisk()
    assert.equal((await saveEngine({ ...engine, rarity: "INVALID" })).status, 400)
    assert.equal(await onDisk(), before)
    assert.deepEqual(await readCatalog(), changed)
    const fault = path.join(tempRoot, "rename-fault")
    await writeFile(fault, "before")
    const pendingEngine = { ...engine, name: { zhCN: "重新加载后才可见" } }
    assert.equal((await saveEngine(pendingEngine)).status, 503)
    assert.equal(await onDisk(), before)
    assert.deepEqual(await readCatalog(), changed)
    await rm(fault)

    // Only the disposable server reads these files. A broken unrelated file blocks publication.
    const rulesPath = path.join(dataDir, "stat_rules.json")
    const rulesText = await readFile(rulesPath, "utf8")
    await writeFile(rulesPath, "{invalid JSON", "utf8")
    const pending = await saveEngine(pendingEngine)
    const persisted = await onDisk()
    assert.equal(JSON.parse(persisted).wEngines.find(item => item.id === engine.id).name.zhCN, pendingEngine.name.zhCN)
    assert.equal(pending.status, 200)
    const receipt = await pending.json()
    assert.equal(receipt.catalogRefreshRequired, true)
    assert.equal(receipt.savedItem.id, engine.id)
    assert.deepEqual(await readCatalog(), changed)
    assert.equal((await readCatalog(changed.etag)).status, 304)
    assert.equal((await refresh("https://untrusted.example")).status, 403)
    for (let attempt = 0; attempt < 2; attempt++) {
        assert.equal((await refresh()).status, 503)
        assert.equal(await onDisk(), persisted)
        assert.deepEqual(await readCatalog(), changed)
    }
    await writeFile(rulesPath, rulesText)
    assert.equal((await refresh()).status, 200)
    assert.equal(await onDisk(), persisted)
    const recovered = await readCatalog(changed.etag)
    assert.equal(recovered.status, 200)
    assert.notEqual(recovered.etag, changed.etag)
    assert.equal(JSON.parse(recovered.text).wEngines.find(item => item.id === engine.id).name.zhCN, pendingEngine.name.zhCN)
    assert.equal((await readCatalog(recovered.etag)).status, 304)

    await writeFile(rulesPath, "{invalid JSON")
    const extra = { ...engine, id: engine.id + "_extra" }
    assert.equal((await (await saveEngine(extra)).json()).catalogRefreshRequired, true)
    assert.equal(JSON.parse(await onDisk()).wEngines.filter(item => item.id === extra.id).length, 1)
    const deleted = await fetch(`${baseUrl}/api/maintenance/w-engines/${extra.id}`, { method: "DELETE", headers: { Origin: baseUrl } })
    assert.equal((await deleted.json()).catalogRefreshRequired, true)
    assert.equal(JSON.parse(await onDisk()).wEngines.some(item => item.id === extra.id), false)
    assert.deepEqual(await readCatalog(), recovered)

    // An external edit between replacement and verification must survive.
    await writeFile(fault, "after")
    const unknown = await saveEngine(engine)
    assert.equal(unknown.status, 503)
    assert.equal((await unknown.json()).code, "MAINTENANCE_WRITE_UNCONFIRMED")
    assert.equal(JSON.parse(await onDisk()).wEngines.find(item => item.id === engine.id).name.zhCN, "外部修改")
    await writeFile(rulesPath, rulesText)
    assert.equal((await refresh()).status, 200)
    assert.equal(JSON.parse((await readCatalog()).text).wEngines.find(item => item.id === engine.id).name.zhCN, "外部修改")

    console.log("catalog API cache, maintenance reload, and failed reload tests passed")
} finally {
    if (server && server.exitCode === null) {
        const exited = new Promise(resolve => server.once("exit", resolve))
        server.kill()
        await exited
    }
    await rm(tempRoot, { recursive: true, force: true })
}
