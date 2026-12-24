import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { execFileSync } from "node:child_process"
import { existsSync, readdirSync } from "node:fs"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { ENKA_TEAMMATE_IDS } from "../core/enka-import/teammate-identities.js"
import { compareReleaseVersions, validateCaptureManifest } from "../scripts/validate-capture-manifest.js"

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

// Public /assets/ files are cached for 7 days and merged across releases by
// deploy-manager's merge_missing_files() (which aborts on byte conflicts at
// identical paths). Verify content-versioned filenames match their SHA-256
// prefix and reject in-place overwrites against main/deploy baselines.
for (const trackedAsset of trackedFiles.filter(fileName => fileName.startsWith("webapp/public/assets/") && !fileName.startsWith("webapp/public/assets/thumbs/"))) {
    const fullAssetPath = path.join(rootDir, trackedAsset)
    if (!existsSync(fullAssetPath)) continue
    const hashMatch = path.basename(trackedAsset).match(/-([0-9a-f]{8})\.(?:svg|png|jpe?g|webp|avif)$/i)
    if (hashMatch) {
        const actualPrefix = createHash("sha256").update(await readFile(fullAssetPath)).digest("hex").slice(0, 8)
        assert.equal(
            hashMatch[1].toLowerCase(),
            actualPrefix,
            `${trackedAsset} has stale content-hash suffix (expected -${actualPrefix})`,
        )
    }
}

for (const baselineRef of ["refs/remotes/origin/deploy", "refs/heads/deploy", "refs/remotes/origin/main", "refs/heads/main"]) {
    let mergeBase = ""
    try {
        execFileSync("git", ["rev-parse", "--verify", "--quiet", `${baselineRef}^{commit}`], { cwd: rootDir, stdio: "ignore" })
        mergeBase = execFileSync("git", ["merge-base", baselineRef, "HEAD"], { cwd: rootDir, encoding: "utf8" }).trim()
    } catch {
        continue
    }
    if (!mergeBase) continue
    const assetDiff = execFileSync(
        "git",
        ["diff", "--no-renames", "--name-status", mergeBase, "--", "webapp/public/assets"],
        { cwd: rootDir, encoding: "utf8" },
    ).split(/\r?\n/).filter(Boolean)
    const inPlaceModified = assetDiff.filter(line => /^[MT]\t/.test(line)).map(line => line.split("\t")[1])
    assert.deepEqual(
        inPlaceModified,
        [],
        `Public assets must be renamed with a content-hash suffix instead of overwritten in place (conflicts with ${baselineRef} during deploy merge_missing_files): ${inPlaceModified.join(", ")}`,
    )
}

assert.equal(existsSync(path.join(rootDir, "frontend")), false, "legacy frontend directory must not exist")
assert.equal(existsSync(path.join(rootDir, "小光简易伤害计算器v01.html")), false, "retired standalone calculator must not exist")

for (const prefix of ["frontend/", "dist/", "output/", "downloads/", ".claude/", ".artideck/"]) {
    assert.equal(trackedFiles.some(fileName => fileName.startsWith(prefix)), false, `${prefix} must not be tracked`)
}

const webappPackage = JSON.parse(await readFile(path.join(rootDir, "webapp", "package.json"), "utf8"))
const scannerManifestBytes = await readFile(path.join(rootDir, "config", "scanner-manifest.json"))
const scannerManifest = JSON.parse(scannerManifestBytes.toString("utf8"))
const helperManifest = JSON.parse(await readFile(path.join(rootDir, "config", "helper-manifest.json"), "utf8"))
const captureManifest = JSON.parse(await readFile(path.join(rootDir, "config", "capture-manifest.json"), "utf8"))
const nginxConfig = await readFile(path.join(rootDir, "deploy", "nginx", "zzz-calculator.conf"), "utf8")
const pagesWorkflow = await readFile(path.join(rootDir, ".github", "workflows", "pages.yml"), "utf8")
const deployWorkflow = await readFile(path.join(rootDir, ".github", "workflows", "deploy-production.yml"), "utf8")
const rollbackWorkflow = await readFile(path.join(rootDir, ".github", "workflows", "rollback-production.yml"), "utf8")
const viteConfigSource = await readFile(path.join(rootDir, "webapp", "vite.config.ts"), "utf8")
const readmeEn = await readFile(path.join(rootDir, "README.md"), "utf8")
const readmeZh = await readFile(path.join(rootDir, "README.zh-CN.md"), "utf8")
const directDependencies = {
    ...webappPackage.dependencies,
    ...webappPackage.devDependencies,
}
assert.equal("tailwindcss" in directDependencies, false)
assert.equal("katex" in directDependencies, false)
assert.equal(scannerManifest.schemaVersion, 3)
assert.equal(scannerManifest.launcherMinVersion, "1.4.0")
assert.equal(scannerManifest.scannerVersion, "1.0.54")
assert.equal(
    createHash("sha256").update(scannerManifestBytes).digest("hex"),
    "23c33a064a33504da14e25a13a79438303285c034d8fd647dbe7db639647c91d",
)
assert.equal(helperManifest.schemaVersion, 1)
assert.equal(helperManifest.version, "1.4.0")
assert.equal(
    compareReleaseVersions(helperManifest.version, scannerManifest.launcherMinVersion, "Helper manifest", "Scanner launcherMinVersion") >= 0,
    true,
    "helper-manifest.json version must satisfy scanner-manifest.json launcherMinVersion",
)
assert.equal(helperManifest.packageUrls[0], `https://download.zzzcaculator.top/downloads/zzz-scanner/helper/${helperManifest.version}/ZZZ-Scanner-Helper.exe`)
assert.ok(helperManifest.packageUrls.some(url => url.startsWith("https://zzzcaculator.top/downloads/")))
assert.ok(helperManifest.packageUrls.some(url => url.startsWith("https://github.com/")))
assert.match(helperManifest.sha256, /^[a-f0-9]{64}$/)
assert.ok(helperManifest.size > 0)

// Vite build must emit all three scanner/helper/capture manifests into dist/pages/downloads/zzz-scanner/.
for (const manifestFile of ["manifest.json", "helper-manifest.json", "capture-manifest.json"]) {
    assert.ok(
        viteConfigSource.includes(`"${manifestFile}"`),
        `webapp/vite.config.ts must emit downloads/zzz-scanner/${manifestFile}`,
    )
    assert.ok(
        deployWorkflow.includes(`/downloads/zzz-scanner/${manifestFile}`),
        `.github/workflows/deploy-production.yml must verify /downloads/zzz-scanner/${manifestFile}`,
    )
    assert.ok(
        rollbackWorkflow.includes(`/downloads/zzz-scanner/${manifestFile}`),
        `.github/workflows/rollback-production.yml must verify /downloads/zzz-scanner/${manifestFile}`,
    )
}

// README scanner integration line must stay synchronized with config/helper-manifest.json.
assert.ok(
    readmeEn.includes(`Helper \`${helperManifest.version}\``),
    `README.md must reference current Helper ${helperManifest.version} from config/helper-manifest.json`,
)
assert.ok(
    readmeZh.includes(`Helper \`${helperManifest.version}\``),
    `README.zh-CN.md must reference current Helper ${helperManifest.version} from config/helper-manifest.json`,
)

validateCaptureManifest(captureManifest, { helperManifest })

// Verify shared capture manifest validator enforces schema, HTTPS, checksum, ports, and Helper publish-order gates.
{
    const validReady = {
        schemaVersion: 1,
        launcherMinVersion: "1.4.0",
        engineVersion: "1.0.3",
        supportedGameVersion: "3.4",
        status: "ready",
        statusMessage: "",
        support: { os: "windows", architectures: ["x64"], minWindowsBuild: 19041 },
        ports: [20501],
        package: {
            id: "win-x64",
            entry: "zzz-capture-engine.exe",
            packageUrls: ["https://download.zzzcaculator.top/downloads/zzz-scanner/capture/1.0.3/zzz-capture-engine-1.0.3-win-x64.zip"],
            sha256: "a".repeat(64),
            size: 1024,
            expandedSize: 2048,
        },
        datamine: {
            version: "3.4.0",
            urls: ["https://download.zzzcaculator.top/downloads/zzz-scanner/capture/datamine-3.4.0.json"],
            sha256: "b".repeat(64),
            size: 512,
        },
        nap: {
            version: "3.4.0",
            urls: ["https://download.zzzcaculator.top/downloads/zzz-scanner/capture/nap-3.4.0.json"],
            sha256: "c".repeat(64),
            size: 256,
        },
    }
    validateCaptureManifest(validReady, { helperManifest: { version: "1.4.0" } })
    assert.throws(() => validateCaptureManifest(validReady, { helperManifest: { version: "1.3.1" } }), /Publish Helper first/)
    assert.throws(() => validateCaptureManifest({ ...validReady, package: null }, { helperManifest: { version: "1.4.0" } }), /declare a package/)
    assert.throws(() => validateCaptureManifest({ ...validReady, launcherMinVersion: "1.3.1" }), />= 1\.4\.0/)
    assert.throws(() => validateCaptureManifest({ ...validReady, support: { os: "windows", architectures: ["x64"], minWindowsBuild: 17763 } }), /minWindowsBuild/)
    assert.throws(() => validateCaptureManifest({ ...validReady, ports: [] }), /1 to 8/)
    assert.throws(() => validateCaptureManifest({ ...validReady, ports: [70000] }), /invalid UDP port/)
    assert.throws(() => validateCaptureManifest({ ...validReady, ports: [20501, 20501] }), /duplicate UDP port/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        package: { ...validReady.package, packageUrls: ["http://example.com/engine.zip"] },
    }, { helperManifest: { version: "1.4.0" } }), /must use HTTPS/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        package: { ...validReady.package, sha256: "not-hex" },
    }, { helperManifest: { version: "1.4.0" } }), /sha256/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        package: { ...validReady.package, expandedSize: 512 },
    }, { helperManifest: { version: "1.4.0" } }), /expandedSize/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        package: { ...validReady.package, entry: "../zzz-capture-engine.exe" },
    }, { helperManifest: { version: "1.4.0" } }), /traversal/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        package: { ...validReady.package, entry: "bin/zzz-capture-engine.exe" },
    }, { helperManifest: { version: "1.4.0" } }), /single \.exe filename/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        status: "updating",
        engineVersion: "v1.0.3",
    }), /numeric release version/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        package: { ...validReady.package, id: "win.x64" },
    }, { helperManifest: { version: "1.4.0" } }), /\[A-Za-z0-9_-\]/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        package: { ...validReady.package, id: "a".repeat(65) },
    }, { helperManifest: { version: "1.4.0" } }), /\[A-Za-z0-9_-\]/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        datamine: { ...validReady.datamine, version: "3..4" },
    }, { helperManifest: { version: "1.4.0" } }), /no '\.\.'/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        datamine: { ...validReady.datamine, urls: ["http://example.com/dm.json"] },
    }, { helperManifest: { version: "1.4.0" } }), /must use HTTPS/)
    assert.throws(() => validateCaptureManifest({
        ...validReady,
        nap: { ...validReady.nap, size: 0 },
    }, { helperManifest: { version: "1.4.0" } }), /positive integer/)
}

assert.equal(scannerManifest.support.minWindowsBuild, 17763)
assert.deepEqual(scannerManifest.support.architectures, ["x64"])
assert.deepEqual(scannerManifest.packages.map(packageInfo => packageInfo.id), ["win-x64-fdd", "win-x64-self-contained"])
for (const packageInfo of scannerManifest.packages) {
    assert.match(packageInfo.packageUrls[0], /^https:\/\/download\.zzzcaculator\.top\/downloads\/zzz-scanner\/1\.0\.54\//)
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

// Guard 1: Every visible playable agent and visible teammate must have non-empty
// pinyin / Latin search aliases in webapp/src/utils/agentTaxonomy.ts (or catalog aliases).
const agentsCatalog = JSON.parse(await readFile(path.join(rootDir, "data", "agents.json"), "utf8"))
const agentTaxonomySource = await readFile(path.join(rootDir, "webapp", "src", "utils", "agentTaxonomy.ts"), "utf8")
const aliasBlockMatch = agentTaxonomySource.match(/export const AGENT_SEARCH_ALIASES:\s*Record<string,\s*string>\s*=\s*\{([\s\S]*?)\n\}/)
assert.ok(aliasBlockMatch, "AGENT_SEARCH_ALIASES block must exist in webapp/src/utils/agentTaxonomy.ts")
const taxonomyAliases = new Map()
for (const entryMatch of aliasBlockMatch[1].matchAll(/^\s*([a-zA-Z0-9_]+)\s*:\s*["']([^"']+)["']/gm)) {
    taxonomyAliases.set(entryMatch[1], entryMatch[2].trim())
}
const hasLatinAlias = (entity, id) => {
    const fromTaxonomy = taxonomyAliases.get(id) ?? ""
    if (/[a-z0-9]/i.test(fromTaxonomy)) return true
    const catalogAliases = Array.isArray(entity?.aliases) ? entity.aliases.join(" ") : ""
    return /[a-z0-9]/i.test(catalogAliases)
}
const visibleAgentsList = Array.isArray(agentsCatalog) ? agentsCatalog : (agentsCatalog.agents ?? [])
for (const agent of visibleAgentsList) {
    if (!agent || agent.hidden === true) continue
    const id = String(agent.id ?? "").trim()
    if (!id) continue
    assert.ok(
        hasLatinAlias(agent, id),
        `Visible agent "${id}" (${agent?.name?.zhCN ?? id}) is missing pinyin/search aliases in webapp/src/utils/agentTaxonomy.ts AGENT_SEARCH_ALIASES`,
    )
}
for (const teammate of combatBuffsCatalog.teammates ?? []) {
    if (!teammate || teammate.hidden === true) continue
    const id = String(teammate.id ?? "").trim()
    if (!id) continue
    assert.ok(
        hasLatinAlias(teammate, id),
        `Visible teammate "${id}" (${teammate?.name?.zhCN ?? id}) is missing pinyin/search aliases in webapp/src/utils/agentTaxonomy.ts AGENT_SEARCH_ALIASES`,
    )
}

// Guard 2: Every Vue component under webapp/src/components/ must be referenced
// by at least one other non-test production source file under webapp/src/.
function walkFiles(dir, predicate, results = []) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const fullPath = path.join(dir, entry.name)
        if (entry.isDirectory()) {
            if (entry.name === "generated") continue
            walkFiles(fullPath, predicate, results)
        } else if (predicate(fullPath, entry.name)) {
            results.push(fullPath)
        }
    }
    return results
}
const webappSrcDir = path.join(rootDir, "webapp", "src")
const prodSourceFiles = walkFiles(
    webappSrcDir,
    (_full, name) => (name.endsWith(".vue") || name.endsWith(".ts")) && !name.endsWith(".test.ts") && !name.endsWith(".d.ts"),
)
const prodContentsByPath = new Map(
    await Promise.all(prodSourceFiles.map(async filePath => [filePath, await readFile(filePath, "utf8")])),
)
// Guard 3: Production frontend source must derive Helper download URLs from config/helper-manifest.json
// instead of hardcoding versioned ZZZ-Scanner-Helper.exe download links.
const hardcodedHelperDownloadFiles = []
for (const [filePath, content] of prodContentsByPath.entries()) {
    if (/downloads\/zzz-scanner\/helper\/[^"'`\s]+\/ZZZ-Scanner-Helper\.exe/i.test(content)) {
        hardcodedHelperDownloadFiles.push(path.relative(rootDir, filePath).replace(/\\/g, "/"))
    }
}
assert.deepEqual(
    hardcodedHelperDownloadFiles,
    [],
    `Frontend production sources must not hardcode versioned Helper download URLs (use @runtime/helper-manifest): ${hardcodedHelperDownloadFiles.join(", ")}`,
)
const componentVueFiles = walkFiles(
    path.join(webappSrcDir, "components"),
    (_full, name) => name.endsWith(".vue"),
)
const unreferencedComponents = []
for (const compPath of componentVueFiles) {
    const compName = path.basename(compPath, ".vue")
    let referenced = false
    for (const [otherPath, content] of prodContentsByPath.entries()) {
        if (otherPath === compPath) continue
        if (content.includes(compName)) {
            referenced = true
            break
        }
    }
    if (!referenced) {
        unreferencedComponents.push(path.relative(rootDir, compPath).replace(/\\/g, "/"))
    }
}
assert.deepEqual(
    unreferencedComponents,
    [],
    `Dead unreferenced Vue components found under webapp/src/components/: ${unreferencedComponents.join(", ")}`,
)


// Exercise only an isolated copy. The retired command must not read files,
// fetch assets, or even attempt a first write on a partial checkout.
{
    const { mkdtempSync, mkdirSync, copyFileSync, writeFileSync, readFileSync, rmSync } = await import("node:fs")
    const { tmpdir } = await import("node:os")
    const { spawnSync } = await import("node:child_process")
    const dir = mkdtempSync(path.join(tmpdir(), "zzz-retired-import-"))
    try {
        mkdirSync(path.join(dir, "scripts"))
        const script = "scripts/import-claret-official-data.mjs"
        copyFileSync(fileURLToPath(new URL("../" + script, import.meta.url)), path.join(dir, script))
        assert.doesNotMatch(readFileSync(path.join(dir, script), "utf8"), /^\s*(?:import|await|export|const|let|var|function)\b/m)
        const files = [
            ["data/agents.json", '{"agents":[{"id":"custom","hidden":true}]}'],
            ["data/agent_skills.json", '{"agentSkills":[]}'],
            ["data/w_engines.json", '{"wEngines":[{"id":"manual","atk":777}]}'],
            ["webapp/public/assets/agents/claret.png", "manual-icon"],
        ]
        for (const [file, value] of files) {
            const dest = path.join(dir, file)
            mkdirSync(path.dirname(dest), { recursive: true })
            writeFileSync(dest, value)
            const check = spawnSync(process.execPath, [script], { cwd: dir, encoding: "utf8", timeout: 5000 })
            assert.equal(check.status, 1)
            assert.match(check.stderr, /导入器已停用/)
            for (const [prior, data] of files.slice(0, files.findIndex(([name]) => name === file) + 1)) {
                assert.equal(readFileSync(path.join(dir, prior), "utf8"), data)
            }
        }
    } finally {
        rmSync(dir, { recursive: true, force: true })
    }
}

console.log(`repository integrity: ok (${referencedAssets.size} catalog assets verified)`)
