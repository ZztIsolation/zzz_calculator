import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { existsSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { ENKA_TEAMMATE_IDS } from "../core/enka-import/teammate-identities.js"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const assetsDir = path.join(rootDir, "webapp", "public", "assets")

function validateModelingNotesPaths(value) {
    if (!value || typeof value !== "object") return
    for (const [key, item] of Object.entries(value)) {
        if (key === "modelingNotes" && typeof item === "string" && item.startsWith("docs/")) {
            assert.ok(existsSync(path.join(rootDir, item)), `missing modeling document: ${item}`)
        }
        validateModelingNotesPaths(item)
    }
}

function collectAssetPaths(value, output) {
    if (typeof value === "string" && value.startsWith("/assets/")) {
        output.add(value)
        return
    }
    if (Array.isArray(value)) {
        value.forEach(item => collectAssetPaths(item, output))
        return
    }
    if (value && typeof value === "object") {
        Object.values(value).forEach(item => collectAssetPaths(item, output))
    }
}

function containsObjectKey(value, targetKey) {
    if (Array.isArray(value)) return value.some(item => containsObjectKey(item, targetKey))
    if (!value || typeof value !== "object") return false
    if (Object.hasOwn(value, targetKey)) return true
    return Object.values(value).some(item => containsObjectKey(item, targetKey))
}

const trackedFiles = execFileSync("git", ["ls-files"], {
    cwd: rootDir,
    encoding: "utf8",
}).split(/\r?\n/).filter(Boolean)

const referencedAssets = new Set()
for (const trackedPath of trackedFiles.filter(fileName => /^data\/[^/]+\.json$/.test(fileName))) {
    const value = JSON.parse(await readFile(path.join(rootDir, trackedPath), "utf8"))
    collectAssetPaths(value, referencedAssets)
    validateModelingNotesPaths(value)
    assert.equal(containsObjectKey(value, "appliesTo"), false, `${trackedPath} must not persist legacy appliesTo filters`)
}

assert.ok(referencedAssets.size > 0, "catalog data should reference local assets")
for (const assetPath of referencedAssets) {
    const relativePath = assetPath.slice("/assets/".length)
    assert.ok(existsSync(path.join(assetsDir, relativePath)), `missing catalog asset: ${assetPath}`)
}

assert.equal(existsSync(path.join(rootDir, "frontend")), false, "legacy frontend directory must not exist")
assert.equal(existsSync(path.join(rootDir, "小光简易伤害计算器v01.html")), false, "retired standalone calculator must not exist")

for (const prefix of ["frontend/", "dist/", "output/", "downloads/", ".claude/"]) {
    assert.equal(trackedFiles.some(fileName => fileName.startsWith(prefix)), false, `${prefix} must not be tracked`)
}

const webappPackage = JSON.parse(await readFile(path.join(rootDir, "webapp", "package.json"), "utf8"))
const scannerManifestBytes = await readFile(path.join(rootDir, "config", "scanner-manifest.json"))
const scannerManifest = JSON.parse(scannerManifestBytes.toString("utf8"))
const helperManifest = JSON.parse(await readFile(path.join(rootDir, "config", "helper-manifest.json"), "utf8"))
const captureManifest = JSON.parse(await readFile(path.join(rootDir, "config", "capture-manifest.json"), "utf8"))
const nginxConfig = await readFile(path.join(rootDir, "deploy", "nginx", "zzz-calculator.conf"), "utf8")
const pagesWorkflow = await readFile(path.join(rootDir, ".github", "workflows", "pages.yml"), "utf8")
const readmeEn = await readFile(path.join(rootDir, "README.md"), "utf8")
const readmeZh = await readFile(path.join(rootDir, "README.zh-CN.md"), "utf8")
const directDependencies = {
    ...webappPackage.dependencies,
    ...webappPackage.devDependencies,
}
assert.equal("tailwindcss" in directDependencies, false)
assert.equal("katex" in directDependencies, false)
assert.equal(scannerManifest.schemaVersion, 3)
assert.equal(scannerManifest.launcherMinVersion, "1.3.1")
assert.equal(scannerManifest.scannerVersion, "1.0.53")
assert.equal(
    createHash("sha256").update(scannerManifestBytes).digest("hex"),
    "7b353333423e6c5bab5a7e734625da16a5adfd79e8eaf8953a5a632339ffed0d",
)
assert.equal(helperManifest.schemaVersion, 1)
assert.equal(helperManifest.version, "1.3.1")
assert.equal(helperManifest.packageUrls[0], "https://download.zzzcaculator.top/downloads/zzz-scanner/helper/1.3.1/ZZZ-Scanner-Helper.exe")
assert.ok(helperManifest.packageUrls.some(url => url.startsWith("https://zzzcaculator.top/downloads/")))
assert.ok(helperManifest.packageUrls.some(url => url.startsWith("https://github.com/")))
assert.match(helperManifest.sha256, /^[a-f0-9]{64}$/)
assert.ok(helperManifest.size > 0)

function compareSemver(left, right) {
    const a = String(left ?? "").split(".").map(part => Number.parseInt(part, 10) || 0)
    const b = String(right ?? "").split(".").map(part => Number.parseInt(part, 10) || 0)
    const len = Math.max(a.length, b.length, 3)
    for (let i = 0; i < len; i += 1) {
        const diff = (a[i] ?? 0) - (b[i] ?? 0)
        if (diff !== 0) return diff
    }
    return 0
}

assert.equal(captureManifest.schemaVersion, 1)
assert.ok(["ready", "updating", "disabled"].includes(captureManifest.status))
assert.match(String(captureManifest.launcherMinVersion ?? ""), /^\d+\.\d+\.\d+$/)
assert.equal(captureManifest.support?.os, "windows")
assert.ok(captureManifest.support?.minWindowsBuild >= 19041)
assert.deepEqual(captureManifest.support?.architectures, ["x64"])
if (captureManifest.ports != null) {
    assert.ok(Array.isArray(captureManifest.ports) && captureManifest.ports.length >= 1 && captureManifest.ports.length <= 8)
    for (const port of captureManifest.ports) {
        assert.ok(Number.isInteger(port) && port >= 1 && port <= 65535)
    }
}
if (captureManifest.status === "ready") {
    assert.ok(
        compareSemver(helperManifest.version, captureManifest.launcherMinVersion) >= 0,
        `capture-manifest.json cannot be "ready" (requires Helper >= ${captureManifest.launcherMinVersion}) while helper-manifest.json is still ${helperManifest.version}. Publish Helper first.`,
    )
    assert.ok(captureManifest.package, "ready capture-manifest.json must declare a package")
}

assert.equal(scannerManifest.support.minWindowsBuild, 17763)
assert.deepEqual(scannerManifest.support.architectures, ["x64"])
assert.deepEqual(scannerManifest.packages.map(packageInfo => packageInfo.id), ["win-x64-fdd", "win-x64-self-contained"])
for (const packageInfo of scannerManifest.packages) {
    assert.match(packageInfo.packageUrls[0], /^https:\/\/download\.zzzcaculator\.top\/downloads\/zzz-scanner\/1\.0\.53\//)
    assert.equal(packageInfo.packageUrls.some(url => /^https:\/\//.test(url)), true)
    assert.match(packageInfo.sha256, /^[a-f0-9]{64}$/)
    assert.ok(packageInfo.size > 0)
    assert.ok(packageInfo.expandedSize >= packageInfo.size)
    assert.ok(Array.isArray(packageInfo.files) && packageInfo.files.length > 0)
    assert.equal(packageInfo.files.reduce((sum, file) => sum + file.size, 0), packageInfo.expandedSize)
}
assert.ok(scannerManifest.packages[0].size <= 25 * 1024 * 1024)
assert.ok(scannerManifest.packages[1].size <= 90 * 1024 * 1024)
assert.match(nginxConfig, /root \/srv\/zzz-download-origin;/)
assert.match(nginxConfig, /location \^~ \/downloads\//)
assert.equal(
    (nginxConfig.match(/location = \/downloads\/zzz-scanner\/capture-manifest\.json\s*\{[\s\S]*?Cache-Control "no-cache, no-store, must-revalidate" always;/g) ?? []).length,
    2,
    "Both HTTP and HTTPS nginx blocks must disable caching on /downloads/zzz-scanner/capture-manifest.json",
)
assert.match(nginxConfig, /root \/opt\/zzz_calculator\/current\/dist\/pages;/)
assert.match(pagesWorkflow, /workflow_dispatch:/)
assert.doesNotMatch(pagesWorkflow, /\bpush:/)
assert.match(readmeEn, /^## Third-party services and acknowledgements$/m)
assert.match(readmeZh, /^## 第三方服务与致谢$/m)
for (const url of [
    "https://enka.network/",
    "https://github.com/EnkaNetwork/API-docs",
    "https://github.com/EnkaNetwork/API-docs/blob/master/docs/zzz/api.md",
]) {
    assert.ok(readmeEn.includes(`](${url})`), `README.md must acknowledge ${url}`)
    assert.ok(readmeZh.includes(`](${url})`), `README.zh-CN.md must acknowledge ${url}`)
}

const combatBuffsCatalog = JSON.parse(await readFile(path.join(rootDir, "data", "combat_buffs.json"), "utf8"))
const enkaMapping = JSON.parse(await readFile(path.join(rootDir, "data", "enka_zzz_mapping.json"), "utf8"))

// Explicit allowlist for visible teammates whose official numeric game ID is not
// yet available in either Enka metadata or Nanoka snapshots. Keep this empty
// whenever possible so new teammates automatically wire into packet capture & Buff sync.
const UNMAPPED_VISIBLE_TEAMMATE_ALLOWLIST = new Set([])

const allTeammateIds = new Set((combatBuffsCatalog.teammates ?? []).map(item => String(item?.id ?? "")).filter(Boolean))
const enkaMappedAgentIds = new Set(Object.values(enkaMapping.agents ?? {}).map(entry => String(entry?.id ?? "")).filter(Boolean))
const teammateIdentityAgentIds = new Set()
for (const [gameId, agentId] of Object.entries(ENKA_TEAMMATE_IDS)) {
    assert.match(gameId, /^\d+$/, `ENKA_TEAMMATE_IDS key must be numeric game ID: ${gameId}`)
    assert.ok(
        allTeammateIds.has(agentId),
        `ENKA_TEAMMATE_IDS entry ${gameId} -> ${agentId} does not match any teammate in data/combat_buffs.json`,
    )
    teammateIdentityAgentIds.add(agentId)
}
for (const teammate of combatBuffsCatalog.teammates ?? []) {
    if (teammate?.hidden === true) continue
    const id = String(teammate?.id ?? "")
    if (!id || UNMAPPED_VISIBLE_TEAMMATE_ALLOWLIST.has(id)) continue
    assert.ok(
        enkaMappedAgentIds.has(id) || teammateIdentityAgentIds.has(id),
        `Visible teammate "${id}" (${teammate?.name?.zhCN ?? id}) is missing a numeric game ID in data/enka_zzz_mapping.json or core/enka-import/teammate-identities.js`,
    )
}

console.log(`repository integrity: ok (${referencedAssets.size} catalog assets verified)`)
