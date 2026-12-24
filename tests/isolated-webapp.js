import { execFileSync } from "node:child_process"
import { copyFile, lstat, mkdir, mkdtemp, rm, symlink, unlink } from "node:fs/promises"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"

const source = fileURLToPath(new URL("../", import.meta.url))

// Some Windows hosts allocate low ports even for listen(0). Probe a dedicated range instead.
export async function availablePort() {
    for (let attempt = 0; attempt < 20; attempt++) {
        const port = 20000 + Math.floor(Math.random() * 29000)
        try {
            await new Promise((resolve, reject) => {
                const probe = createServer()
                probe.once("error", reject)
                probe.listen(port, "127.0.0.1", () => probe.close(error => error ? reject(error) : resolve()))
            })
            return port
        } catch (error) {
            if (error.code !== "EADDRINUSE" && error.code !== "EACCES") throw error
        }
    }
    throw new Error("No available browser test port")
}

function files(...args) {
    return execFileSync("git", ["ls-files", "-z", ...args], { cwd: source, encoding: "utf8" })
        .split("\0").filter(Boolean)
}

// Copy working files, including new modules. Never copy the user's data directory or local history.
async function copyCatalogSeeds(destination) {
    await mkdir(destination, { recursive: true })
    for (const name of files("--", "data/*.json")) {
        if (!/^data\/[^/]+\.json$/.test(name) || name === "data/user_drive_discs.json") continue
        await copyFile(path.join(source, name), path.join(destination, path.basename(name)))
    }
}

export function isolatedTestEnv(root) {
    return {
        ...process.env,
        SCAN_TELEMETRY_ENABLED: "false",
        SCAN_TELEMETRY_DIR: path.join(root, "test-telemetry"),
    }
}

export async function withIsolatedWebapp(run, prefix = "zzz-webapp-test-") {
    const root = await mkdtemp(path.join(tmpdir(), prefix))
    const modules = path.join(root, "webapp", "node_modules")
    let linked = false
    try {
        const inputs = files("--cached", "--others", "--exclude-standard", "--",
            "package.json", "backend", "config", "core", "examples", "scripts", "webapp", "tests/fixtures")
        for (const name of inputs) {
            if (path.basename(name).startsWith(".env")) continue
            const from = path.join(source, name)
            const info = await lstat(from).catch(error => {
                if (error.code !== "ENOENT") throw error
            })
            if (!info?.isFile()) continue
            const to = path.join(root, name)
            await mkdir(path.dirname(to), { recursive: true })
            await copyFile(from, to)
        }
        await copyCatalogSeeds(path.join(root, "data"))
        await symlink(path.join(source, "webapp", "node_modules"), modules, "junction")
        linked = true
        return await run(root)
    } finally {
        if (linked) await unlink(modules)
        await rm(root, { recursive: true, force: true, maxRetries: 3 })
    }
}
