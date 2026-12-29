import { createHash } from "node:crypto"
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { compareReleaseVersions } from "./validate-capture-manifest.js"

export const ALLOWED_SCANNER_VERSIONS = Object.freeze(["1.0.54", "2.0.1", "2.0.2"])
export const TARGET_SCANNER_VERSION = "2.0.2"
export const TARGET_LAUNCHER_MIN_VERSION = "1.4.0"

const COMMIT_SHA_RE = /^[a-f0-9]{40}$/
const SHA256_RE = /^[a-f0-9]{64}$/
const PACKAGE_IDS = ["win-x64-fdd", "win-x64-self-contained"]

function escapeRegexLiteral(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function sha256Hex(bytes) {
    return createHash("sha256").update(bytes).digest("hex")
}

function replaceOnce(source, pattern, replacement, label) {
    const flags = pattern.flags.includes("g") ? pattern.flags : `${pattern.flags}g`
    const matches = source.match(new RegExp(pattern.source, flags))
    if (!matches || matches.length !== 1) {
        throw new Error(`Expected exactly 1 match for ${label}, found ${matches?.length ?? 0}.`)
    }
    return source.replace(pattern, replacement)
}

export function validateScannerRelease({ manifest, report, helperManifest, artifactsDir, expectedCommit, targetVersion }) {
    const commit = String(expectedCommit ?? "").trim().toLowerCase()
    if (!COMMIT_SHA_RE.test(commit)) {
        throw new Error(`--expected-commit must be a 40-character hex git SHA (got ${JSON.stringify(expectedCommit)}).`)
    }
    if (!manifest || typeof manifest !== "object" || manifest.schemaVersion !== 3) {
        throw new Error("Official scanner manifest must be a schemaVersion 3 JSON object.")
    }
    const version = String(manifest.scannerVersion ?? "").trim()
    if (targetVersion && !ALLOWED_SCANNER_VERSIONS.includes(targetVersion)) {
        throw new Error(`Unsupported --target-version ${JSON.stringify(targetVersion)}. Allowed: ${ALLOWED_SCANNER_VERSIONS.join(", ")}.`)
    }
    if (!ALLOWED_SCANNER_VERSIONS.includes(version) || (targetVersion && version !== targetVersion)) {
        const expectedText = targetVersion ? targetVersion : `in [${ALLOWED_SCANNER_VERSIONS.join(", ")}]`
        throw new Error(`Expected scannerVersion ${expectedText}, got ${JSON.stringify(manifest.scannerVersion)}.`)
    }
    if (manifest.launcherMinVersion !== TARGET_LAUNCHER_MIN_VERSION) {
        throw new Error(`Expected launcherMinVersion ${TARGET_LAUNCHER_MIN_VERSION}, got ${JSON.stringify(manifest.launcherMinVersion)}.`)
    }
    if (compareReleaseVersions(helperManifest?.version, TARGET_LAUNCHER_MIN_VERSION, "helper-manifest.json version", "launcherMinVersion") < 0) {
        throw new Error(`config/helper-manifest.json (${helperManifest?.version}) must be >= ${TARGET_LAUNCHER_MIN_VERSION}.`)
    }
    if (!report || typeof report !== "object") {
        throw new Error("Official publish report is required.")
    }
    if (report.version !== version) {
        throw new Error(`Publish report version (${report.version}) must equal ${version}.`)
    }
    const reportCommit = String(report.scannerSourceRevisionId ?? "").trim().toLowerCase()
    if (reportCommit !== commit) {
        throw new Error(`Publish report scannerSourceRevisionId (${reportCommit || "missing"}) does not match --expected-commit (${commit}).`)
    }
    if (!Array.isArray(manifest.packages) || manifest.packages.length !== 2 || !Array.isArray(report.packages)) {
        throw new Error("Manifest and publish report must each declare both Windows packages.")
    }
    const actualIds = manifest.packages.map(pkg => pkg?.id)
    if (actualIds[0] !== PACKAGE_IDS[0] || actualIds[1] !== PACKAGE_IDS[1]) {
        throw new Error(`Expected package ids ${PACKAGE_IDS.join(", ")}, got ${actualIds.join(", ")}.`)
    }
    if (!artifactsDir || !existsSync(artifactsDir)) {
        throw new Error(`Missing --artifacts-dir containing both release ZIP archives: ${artifactsDir}`)
    }

    const expectedPrimaryPrefix = `https://download.zzzcaculator.top/downloads/zzz-scanner/${version}/`
    for (const pkg of manifest.packages) {
        const zipName = `ZZZ-Scanner.Next-${pkg.id}.zip`
        if (!SHA256_RE.test(String(pkg.sha256 ?? "")) || !Number.isInteger(pkg.size) || pkg.size <= 0) {
            throw new Error(`Package ${pkg.id} has invalid size or sha256.`)
        }
        if (!Array.isArray(pkg.packageUrls) || pkg.packageUrls[0] !== expectedPrimaryPrefix + zipName) {
            throw new Error(`Package ${pkg.id} primary URL must be ${expectedPrimaryPrefix + zipName}.`)
        }
        for (const url of pkg.packageUrls) {
            if (/^(?:http:\/\/|file:\/\/)/i.test(String(url)) || /(?:127\.0\.0\.1|localhost|121\.199\.21\.10|Experiments)/i.test(String(url))) {
                throw new Error(`Package ${pkg.id} contains non-production URL: ${url}`)
            }
        }
        const reportPkg = report.packages.find(entry => entry?.id === pkg.id)
        if (!reportPkg || reportPkg.size !== pkg.size || reportPkg.sha256 !== pkg.sha256) {
            throw new Error(`Publish report package ${pkg.id} size/sha256 does not match manifest.`)
        }
        const zipPath = path.join(artifactsDir, zipName)
        if (!existsSync(zipPath)) {
            throw new Error(`Missing release archive: ${zipPath}`)
        }
        const actualSize = statSync(zipPath).size
        const actualSha256 = sha256Hex(readFileSync(zipPath))
        if (actualSize !== pkg.size || actualSha256 !== pkg.sha256) {
            throw new Error(`Archive ${zipName} mismatch: expected size=${pkg.size} sha256=${pkg.sha256}, got size=${actualSize} sha256=${actualSha256}.`)
        }
    }
    return version
}

export function validateScanner1054Release(params) {
    return validateScannerRelease({ ...params, targetVersion: "1.0.54" })
}

export function switchScannerManifest({ repoRoot, manifestPath, publishReportPath, artifactsDir, expectedCommit, targetVersion, dryRun = false }) {
    const resolvedRoot = path.resolve(repoRoot)
    const manifestBytes = readFileSync(path.resolve(manifestPath))
    const manifest = JSON.parse(manifestBytes.toString("utf8"))
    const report = JSON.parse(readFileSync(path.resolve(publishReportPath), "utf8"))
    const helperManifest = JSON.parse(readFileSync(path.join(resolvedRoot, "config", "helper-manifest.json"), "utf8"))

    const version = validateScannerRelease({
        manifest,
        report,
        helperManifest,
        artifactsDir: path.resolve(artifactsDir),
        expectedCommit,
        targetVersion,
    })

    const escapedVersion = escapeRegexLiteral(version)
    const manifestSha256 = sha256Hex(manifestBytes)
    const repoIntegrityPath = path.join(resolvedRoot, "tests", "repository-integrity.test.js")
    const scannerBridgePath = path.join(resolvedRoot, "tests", "scanner-bridge.test.js")

    let nextIntegrity = readFileSync(repoIntegrityPath, "utf8")
    nextIntegrity = replaceOnce(
        nextIntegrity,
        /assert\.equal\(scannerManifest\.launcherMinVersion, "[^"]+"\)/,
        `assert.equal(scannerManifest.launcherMinVersion, "${TARGET_LAUNCHER_MIN_VERSION}")`,
        "repository-integrity launcherMinVersion",
    )
    nextIntegrity = replaceOnce(
        nextIntegrity,
        /assert\.equal\(scannerManifest\.scannerVersion, "[^"]+"\)/,
        `assert.equal(scannerManifest.scannerVersion, "${version}")`,
        "repository-integrity scannerVersion",
    )
    nextIntegrity = replaceOnce(
        nextIntegrity,
        /(createHash\("sha256"\)\.update\(scannerManifestBytes\)\.digest\("hex"\),\r?\n\s+)"[a-f0-9]{64}"/,
        `$1"${manifestSha256}"`,
        "repository-integrity manifest sha256",
    )
    nextIntegrity = replaceOnce(
        nextIntegrity,
        /assert\.match\(packageInfo\.packageUrls\[0\], \/\^https:\\\/\\\/download\\\.zzzcaculator\\\.top\\\/downloads\\\/zzz-scanner\\\/[^/]+\\\/\/\)/,
        `assert.match(packageInfo.packageUrls[0], /^https:\\/\\/download\\.zzzcaculator\\.top\\/downloads\\/zzz-scanner\\/${escapedVersion}\\//)`,
        "repository-integrity packageUrls[0]",
    )

    const bridgeSource = readFileSync(scannerBridgePath, "utf8")
    const fnMatch = bridgeSource.match(/function assertScannerPackageManifest\(\)\s*\{[\s\S]*?\r?\n\}/)
    if (!fnMatch) throw new Error("Unable to locate assertScannerPackageManifest() in tests/scanner-bridge.test.js.")
    let fnBody = fnMatch[0]
    fnBody = replaceOnce(
        fnBody,
        /assert\.equal\(manifest\.launcherMinVersion, "[^"]+"\)/,
        `assert.equal(manifest.launcherMinVersion, "${TARGET_LAUNCHER_MIN_VERSION}")`,
        "scanner-bridge launcherMinVersion",
    )
    fnBody = replaceOnce(
        fnBody,
        /assert\.equal\(manifest\.scannerVersion, "[^"]+"\)/,
        `assert.equal(manifest.scannerVersion, "${version}")`,
        "scanner-bridge scannerVersion",
    )
    const nextBridge = bridgeSource.replace(fnMatch[0], fnBody)

    if (!dryRun) {
        writeFileSync(path.join(resolvedRoot, "config", "scanner-manifest.json"), manifestBytes)
        writeFileSync(repoIntegrityPath, nextIntegrity, "utf8")
        writeFileSync(scannerBridgePath, nextBridge, "utf8")
    }

    return {
        dryRun,
        scannerVersion: version,
        launcherMinVersion: TARGET_LAUNCHER_MIN_VERSION,
        expectedCommit: expectedCommit.toLowerCase(),
        manifestSha256,
        updatedFiles: [
            "config/scanner-manifest.json",
            "tests/repository-integrity.test.js",
            "tests/scanner-bridge.test.js",
        ],
    }
}

function parseCliArgs(argv) {
    const options = {
        repoRoot: path.resolve(path.dirname(fileURLToPath(import.meta.url)), ".."),
        manifestPath: "",
        publishReportPath: "",
        artifactsDir: "",
        expectedCommit: "",
        targetVersion: "",
        dryRun: false,
    }
    for (let i = 0; i < argv.length; i += 1) {
        const arg = argv[i]
        if (arg === "--manifest" && i + 1 < argv.length) options.manifestPath = argv[++i]
        else if (arg === "--publish-report" && i + 1 < argv.length) options.publishReportPath = argv[++i]
        else if (arg === "--artifacts-dir" && i + 1 < argv.length) options.artifactsDir = argv[++i]
        else if (arg === "--expected-commit" && i + 1 < argv.length) options.expectedCommit = argv[++i]
        else if (arg === "--target-version" && i + 1 < argv.length) options.targetVersion = argv[++i]
        else if (arg === "--repo-root" && i + 1 < argv.length) options.repoRoot = argv[++i]
        else if (arg === "--dry-run") options.dryRun = true
        else if (arg === "--help" || arg === "-h") {
            console.log(
                "Usage: node scripts/switch-scanner-manifest.mjs --manifest <scanner-manifest-<ver>.json> --publish-report <publish-report-<ver>.json> --artifacts-dir <zip-dir> --expected-commit <40-hex-sha> [--target-version 1.0.54|2.0.1|2.0.2] [--repo-root <dir>] [--dry-run]",
            )
            process.exit(0)
        } else {
            throw new Error(`Unknown or incomplete argument: ${arg}`)
        }
    }
    for (const [flag, value] of [
        ["--manifest", options.manifestPath],
        ["--publish-report", options.publishReportPath],
        ["--artifacts-dir", options.artifactsDir],
        ["--expected-commit", options.expectedCommit],
    ]) {
        if (!value) throw new Error(`Missing required ${flag} argument.`)
    }
    if (options.targetVersion === "") delete options.targetVersion
    return options
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
    const result = switchScannerManifest(parseCliArgs(process.argv.slice(2)))
    console.log(JSON.stringify(result, null, 2))
}
