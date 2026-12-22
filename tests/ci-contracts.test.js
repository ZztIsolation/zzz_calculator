import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { copyFile, mkdir, mkdtemp, readFile, rm, symlink, unlink, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { CI_TEST_GROUPS } from "../scripts/ci-test-manifest.js"
import { isolatedTestEnv } from "./isolated-webapp.js"

const root = fileURLToPath(new URL("../", import.meta.url))
const temp = await mkdtemp(path.join(tmpdir(), "zzz-ci-contract-"))
const link = path.join(temp, "alias")
const repo = path.join(temp, "repo")
const manifest = "scripts/ci-test-manifest.js"
const cli = "scripts/ci-test-groups.js"
let linked = false
try {
    const env = isolatedTestEnv(repo)
    assert.equal(env.SCAN_TELEMETRY_ENABLED, "false")
    assert.equal(env.SCAN_TELEMETRY_DIR, path.join(repo, "test-telemetry"))
    await mkdir(path.join(repo, "scripts"), { recursive: true })
    await mkdir(path.join(repo, "tests"))
    await copyFile(path.join(root, cli), path.join(repo, cli))
    const source = await readFile(path.join(root, manifest), "utf8")
    const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"))
    for (const name of Object.values(CI_TEST_GROUPS).flat()) {
        for (const [, file] of pkg.scripts[name].matchAll(/node (tests\/[\w.-]+\.test\.js)/g)) {
            await writeFile(path.join(repo, file), "")
        }
    }
    const savePackage = () => writeFile(path.join(repo, "package.json"), JSON.stringify(pkg))
    await savePackage()
    await writeFile(path.join(repo, manifest), source)
    await symlink(repo, link, "junction")
    linked = true
    function check(status, pattern) {
        const run = spawnSync(process.execPath, [path.join(link, cli), "--check"], { encoding: "utf8" })
        assert.equal(run.status, status, run.stderr)
        assert.match(run.stdout + run.stderr, pattern)
    }
    check(0, /manifest passed/)
    await writeFile(path.join(repo, manifest), source.replace("foundation: [", "extra: [], foundation: ["))
    check(1, /group count/)
    await writeFile(path.join(repo, manifest), source.replace('"test:formula",', ""))
    check(1, /Unregistered test/)
    await writeFile(path.join(repo, manifest), source)
    pkg.scripts["test:webapp"] = pkg.scripts["test:formula"]
    await savePackage()
    check(1, /frontend suite/)
} finally {
    if (linked) await unlink(link)
    await rm(temp, { recursive: true, force: true })
}
