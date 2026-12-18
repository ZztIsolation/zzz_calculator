import { spawn } from "node:child_process"
import { createHash } from "node:crypto"
import { once } from "node:events"
import { createReadStream, createWriteStream, existsSync } from "node:fs"
import { copyFile, mkdir, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { finished } from "node:stream/promises"
import { fileURLToPath } from "node:url"

import { loadCalculatorContext, toWireCatalog } from "../backend/calculator.js"
import { compareReleaseVersions, validateCaptureManifest } from "./validate-capture-manifest.js"

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const rootDir = path.resolve(__dirname, "..")
const webappDir = path.join(rootDir, "webapp")
const outDir = path.join(rootDir, "dist", "pages")

const scannerManifestPath = path.join(rootDir, "config", "scanner-manifest.json")
const helperManifestPath = path.join(rootDir, "config", "helper-manifest.json")
const captureManifestPath = path.join(rootDir, "config", "capture-manifest.json")
const scannerManifestSource = JSON.parse(await readFile(scannerManifestPath, "utf8"))
const helperManifestSource = JSON.parse(await readFile(helperManifestPath, "utf8"))
const captureManifestSource = JSON.parse(await readFile(captureManifestPath, "utf8"))
const scannerVersion = String(scannerManifestSource.scannerVersion)
const scannerPackages = (scannerManifestSource.packages ?? []).map(packageInfo => {
    const packageUrls = Array.isArray(packageInfo.packageUrls) ? packageInfo.packageUrls : []
    const pagesUrl = packageUrls.find(url => String(url).startsWith("./"))
    const cdnUrl = packageUrls.find(url => String(url).startsWith("https://download.zzzcaculator.top/"))
    const githubUrl = packageUrls.find(url => /^https:\/\/github\.com\//i.test(url))
    if (!pagesUrl || !cdnUrl || !githubUrl) {
        throw new Error(`Scanner package ${packageInfo.id} must define Pages, CDN, and GitHub package URLs.`)
    }
    return {
        ...packageInfo,
        id: String(packageInfo.id),
        pagesUrl: String(pagesUrl),
        cdnUrl: String(cdnUrl),
        githubUrl: String(githubUrl),
        zipName: path.posix.basename(new URL(githubUrl).pathname),
        sha256: String(packageInfo.sha256),
        size: Number(packageInfo.size),
    }
})
if (scannerManifestSource.schemaVersion !== 3 || scannerPackages.length !== 2) {
    throw new Error("Scanner manifest must use schema 3 and contain exactly two packages.")
}
for (const packageInfo of scannerPackages) {
    if (!Array.isArray(packageInfo.files) || packageInfo.files.length === 0) {
        throw new Error(`Scanner package ${packageInfo.id} must contain a file manifest.`)
    }
    const fileBytes = packageInfo.files.reduce((sum, file) => sum + Number(file.size), 0)
    if (fileBytes !== Number(packageInfo.expandedSize)) {
        throw new Error(`Scanner package ${packageInfo.id} file manifest size mismatch.`)
    }
}
function versionAtLeast(actual, required) {
    return compareReleaseVersions(actual, required, "Helper manifest version", "Scanner launcherMinVersion") >= 0
}

if (helperManifestSource.schemaVersion !== 1) {
    throw new Error("Helper manifest must use schema 1.")
}
if (!versionAtLeast(helperManifestSource.version, scannerManifestSource.launcherMinVersion)) {
    throw new Error(
        `Helper ${helperManifestSource.version} does not satisfy Scanner launcherMinVersion ${scannerManifestSource.launcherMinVersion}.`,
    )
}
validateCaptureManifest(captureManifestSource, { helperManifest: helperManifestSource })

function run(command, args, cwd, extraEnv = {}) {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, {
            cwd,
            env: {
                ...process.env,
                ...extraEnv,
            },
            stdio: "inherit",
            shell: process.platform === "win32",
        })
        child.on("exit", code => {
            if (code === 0) {
                resolve()
                return
            }
            reject(new Error(`${command} ${args.join(" ")} failed with exit code ${code}`))
        })
        child.on("error", reject)
    })
}

async function writeJson(filePath, value) {
    await mkdir(path.dirname(filePath), { recursive: true })
    await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf8")
}

async function sha256File(filePath) {
    return await new Promise((resolve, reject) => {
        const hash = createHash("sha256")
        createReadStream(filePath)
            .on("data", chunk => hash.update(chunk))
            .on("error", reject)
            .on("end", () => resolve(hash.digest("hex")))
    })
}

function formatMegabytes(bytes) {
    return `${(Number(bytes) / (1024 * 1024)).toFixed(1)} MB`
}

export function resolveScannerPackageUrls(packageInfo) {
    const urls = []
    for (const candidate of [packageInfo?.cdnUrl, packageInfo?.githubUrl]) {
        const normalized = String(candidate ?? "").trim()
        if (normalized && !urls.includes(normalized)) {
            urls.push(normalized)
        }
    }
    if (urls.length === 0) {
        throw new Error(`Scanner package ${packageInfo?.id ?? "unknown"} has no valid remote package URLs.`)
    }
    return urls
}

export async function downloadFileWithProgress(url, destination, options = {}) {
    const {
        connectTimeoutMs = 20_000,
        stallTimeoutMs = 30_000,
        expectedBytes = 0,
        label = path.basename(destination),
        alwaysLogProgress = false,
        fetchImpl = globalThis.fetch,
        createWriteStreamImpl = createWriteStream,
        log = console.log,
    } = options
    const totalTimeoutMs = Number(options.totalTimeoutMs ?? 180_000)

    await mkdir(path.dirname(destination), { recursive: true })
    const tempPath = `${destination}.part-${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
    const controller = new AbortController()
    let abortReason = null
    let timer = null
    let totalTimer = null
    const abortWith = message => {
        if (!abortReason) {
            abortReason = new Error(message)
        }
        if (!controller.signal.aborted) {
            controller.abort(abortReason)
        }
    }
    const clearTimer = () => {
        if (timer !== null) {
            clearTimeout(timer)
            timer = null
        }
    }
    const clearTotalTimer = () => {
        if (totalTimer !== null) {
            clearTimeout(totalTimer)
            totalTimer = null
        }
    }
    const armTimer = (timeoutMs, message) => {
        clearTimer()
        timer = setTimeout(() => {
            abortWith(message)
        }, timeoutMs)
    }
    const abortPromise = new Promise((_, reject) => {
        const onAbort = () => {
            reject(abortReason ?? controller.signal.reason ?? new Error(`Download aborted for ${url}`))
        }
        if (controller.signal.aborted) {
            onAbort()
        } else {
            controller.signal.addEventListener("abort", onAbort, { once: true })
        }
    })
    abortPromise.catch(() => {})

    let fileStream = null
    let reader = null
    let responseBody = null
    let responseClaimed = false
    let settledWithError = false
    const startedAt = Date.now()

    try {
        if (Number.isFinite(totalTimeoutMs) && totalTimeoutMs > 0) {
            totalTimer = setTimeout(() => {
                abortWith(`Download timed out after ${totalTimeoutMs}ms for ${url}`)
            }, totalTimeoutMs)
        }

        armTimer(connectTimeoutMs, `Connect timeout after ${connectTimeoutMs}ms for ${url}`)
        const fetchPromise = Promise.resolve().then(() => fetchImpl(url, { redirect: "follow", signal: controller.signal }))
        fetchPromise.then(lateResponse => {
            if (settledWithError && !responseClaimed) {
                lateResponse?.body?.cancel?.().catch(() => {})
            }
        }).catch(() => {})
        const response = await Promise.race([fetchPromise, abortPromise])
        responseClaimed = true
        clearTimer()

        if (!response.ok || !response.body) {
            await response.body?.cancel?.().catch(() => {})
            throw new Error(`Failed to download ${url}: ${response.status} ${response.statusText}`)
        }
        responseBody = response.body

        const headerLength = Number(response.headers?.get?.("content-length") ?? 0)
        const totalBytes = Number(expectedBytes) > 0 ? Number(expectedBytes) : (Number.isFinite(headerLength) && headerLength > 0 ? headerLength : 0)
        log(`[scanner-package] Downloading ${label} from ${url}${totalBytes > 0 ? ` (${formatMegabytes(totalBytes)})` : ""}...`)

        fileStream = createWriteStreamImpl(tempPath)
        let streamError = null
        fileStream.on("error", err => {
            streamError = err
        })

        reader = response.body.getReader()
        responseBody = null
        let receivedBytes = 0
        let nextMilestone = 25
        let lastUnknownLogAt = startedAt

        while (true) {
            if (controller.signal.aborted) {
                throw abortReason ?? controller.signal.reason
            }
            armTimer(stallTimeoutMs, `Download stalled after ${stallTimeoutMs}ms from ${url}`)
            const readPromise = reader.read()
            readPromise.catch(() => {})
            const { done, value } = await Promise.race([readPromise, abortPromise])
            clearTimer()
            if (streamError) {
                throw streamError
            }
            if (done) {
                break
            }
            if (!value || value.byteLength === 0) {
                continue
            }

            receivedBytes += value.byteLength
            const buf = Buffer.from(value.buffer, value.byteOffset, value.byteLength)
            if (!fileStream.write(buf)) {
                const drainPromise = once(fileStream, "drain")
                drainPromise.catch(() => {})
                await Promise.race([drainPromise, abortPromise])
            }
            if (streamError) {
                throw streamError
            }

            const now = Date.now()
            if (totalBytes > 0) {
                const percent = Math.floor((receivedBytes / totalBytes) * 100)
                if (percent >= nextMilestone && percent < 100) {
                    while (nextMilestone <= percent) {
                        nextMilestone += 25
                    }
                    if (alwaysLogProgress || now - startedAt >= 1_000) {
                        log(`[scanner-package]   ${label}: ${percent}% (${formatMegabytes(receivedBytes)} / ${formatMegabytes(totalBytes)})`)
                    }
                }
            } else if (alwaysLogProgress || now - lastUnknownLogAt >= 3_000) {
                lastUnknownLogAt = now
                log(`[scanner-package]   ${label}: ${formatMegabytes(receivedBytes)} downloaded`)
            }
        }

        if (streamError) {
            throw streamError
        }
        const streamFinished = finished(fileStream)
        try {
            fileStream.end()
        } catch (endError) {
            streamFinished.catch(() => {})
            throw endError
        }
        await streamFinished
        if (streamError) {
            throw streamError
        }
        fileStream = null
        clearTotalTimer()

        await rm(destination, { force: true })
        await rename(tempPath, destination)
        const elapsedSec = ((Date.now() - startedAt) / 1_000).toFixed(1)
        log(`[scanner-package] Downloaded ${label} (${formatMegabytes(receivedBytes)} in ${elapsedSec}s)`)
    } catch (error) {
        settledWithError = true
        clearTimer()
        clearTotalTimer()
        if (reader) {
            await reader.cancel().catch(() => {})
        } else if (responseBody) {
            await responseBody.cancel?.().catch(() => {})
        }
        if (fileStream) {
            const activeStream = fileStream
            fileStream = null
            if (!activeStream.destroyed) {
                activeStream.destroy()
            }
            if (!activeStream.closed) {
                await finished(activeStream, { cleanup: true }).catch(() => {})
            }
        }
        await rm(tempPath, { force: true }).catch(() => {})
        throw abortReason ?? error
    } finally {
        clearTimer()
        clearTotalTimer()
    }
}

export async function verifyScannerPackage(filePath, packageInfo) {
    const packageStat = await stat(filePath)
    if (packageStat.size !== packageInfo.size) {
        throw new Error(`Scanner package ${packageInfo.id} size mismatch. Expected ${packageInfo.size}, got ${packageStat.size}.`)
    }

    const actualHash = await sha256File(filePath)
    if (actualHash !== packageInfo.sha256) {
        throw new Error(`Scanner package ${packageInfo.id} sha256 mismatch. Expected ${packageInfo.sha256}, got ${actualHash}.`)
    }
}

export async function ensureScannerPackage({
    packageInfo,
    localPackagePath,
    pagesPackagePath,
    connectTimeoutMs = 20_000,
    stallTimeoutMs = 30_000,
    totalTimeoutMs = 180_000,
    alwaysLogProgress = false,
    fetchImpl = globalThis.fetch,
    log = console.log,
    warn = console.warn,
}) {
    await mkdir(path.dirname(pagesPackagePath), { recursive: true })

    if (existsSync(localPackagePath)) {
        try {
            await verifyScannerPackage(localPackagePath, packageInfo)
            log(`[scanner-package] Using verified local cache: ${packageInfo.zipName} (${formatMegabytes(packageInfo.size)})`)
            await copyFile(localPackagePath, pagesPackagePath)
            await verifyScannerPackage(pagesPackagePath, packageInfo)
            return { source: "cache", url: null }
        } catch (error) {
            const reason = error instanceof Error ? error.message : String(error)
            warn(`[scanner-package] Local cache invalid for ${packageInfo.zipName} (${reason}); removing and re-downloading.`)
            await rm(localPackagePath, { force: true })
        }
    }

    await mkdir(path.dirname(localPackagePath), { recursive: true })
    const urls = resolveScannerPackageUrls(packageInfo)
    const errors = []

    for (let index = 0; index < urls.length; index += 1) {
        const url = urls[index]
        try {
            await downloadFileWithProgress(url, localPackagePath, {
                connectTimeoutMs,
                stallTimeoutMs,
                totalTimeoutMs,
                expectedBytes: packageInfo.size,
                label: packageInfo.zipName,
                alwaysLogProgress,
                fetchImpl,
                log,
            })
            await verifyScannerPackage(localPackagePath, packageInfo)
            await copyFile(localPackagePath, pagesPackagePath)
            await verifyScannerPackage(pagesPackagePath, packageInfo)
            return { source: "download", url }
        } catch (error) {
            await rm(localPackagePath, { force: true }).catch(() => {})
            const reason = error instanceof Error ? error.message : String(error)
            errors.push(`${url} -> ${reason}`)
            if (index + 1 < urls.length) {
                warn(`[scanner-package] Mirror failed for ${packageInfo.zipName} (${reason}); falling back to ${urls[index + 1]}...`)
            }
        }
    }

    throw new Error(`Failed to download scanner package ${packageInfo.id} (${packageInfo.zipName}) from all mirrors: ${errors.join("; ")}`)
}

async function ensurePagesScannerPackages() {
    for (const packageInfo of scannerPackages) {
        const localPackagePath = path.join(rootDir, "downloads", "zzz-scanner", scannerVersion, packageInfo.zipName)
        const pagesPackagePath = path.join(outDir, "downloads", "zzz-scanner", scannerVersion, packageInfo.zipName)
        await ensureScannerPackage({
            packageInfo,
            localPackagePath,
            pagesPackagePath,
        })
    }
}

function assertArtifact(condition, message) {
    if (!condition) {
        throw new Error(`Pages artifact verification failed: ${message}`)
    }
}

async function artifactFiles(directory, base = directory) {
    const result = []
    for (const entry of await readdir(directory, { withFileTypes: true })) {
        const absolutePath = path.join(directory, entry.name)
        if (entry.isDirectory()) {
            result.push(...await artifactFiles(absolutePath, base))
        } else if (entry.isFile()) {
            result.push({
                absolutePath,
                relativePath: path.relative(base, absolutePath).replace(/\\/g, "/"),
                size: (await stat(absolutePath)).size,
            })
        }
    }
    return result
}

async function verifyPagesArtifact({
    maintenanceEnabled,
    driveDiscReservationsUiEnabled,
    driveDiscExclusionsUiEnabled,
    packetCaptureUiEnabled,
}) {
    const files = (await artifactFiles(outDir)).sort((left, right) => left.relativePath.localeCompare(right.relativePath))
    const paths = new Set(files.map(file => file.relativePath))
    for (const requiredPath of [
        "index.html",
        "404.html",
        "calculate.html",
        "drive-discs.html",
        "accounts.html",
        "static/catalog.json",
        "static/app-config.json",
        "downloads/zzz-scanner/manifest.json",
        "downloads/zzz-scanner/helper-manifest.json",
        "downloads/zzz-scanner/capture-manifest.json",
    ]) {
        assertArtifact(paths.has(requiredPath), `missing ${requiredPath}`)
    }
    for (const packageInfo of scannerPackages) {
        assertArtifact(
            paths.has(`downloads/zzz-scanner/${scannerVersion}/${packageInfo.zipName}`),
            `missing scanner package ${packageInfo.id}`,
        )
    }

    const appConfig = JSON.parse(await readFile(path.join(outDir, "static", "app-config.json"), "utf8"))
    const manifest = JSON.parse(await readFile(path.join(outDir, "downloads", "zzz-scanner", "manifest.json"), "utf8"))
    assertArtifact(appConfig.maintenanceEnabled === maintenanceEnabled, "app-config maintenance flag mismatch")
    assertArtifact(appConfig.scanTelemetryEnabled === false, "Pages must keep scan telemetry disabled")
    assertArtifact(appConfig.scanTelemetryRetentionDays === 30, "Pages telemetry retention metadata mismatch")
    assertArtifact(appConfig.enkaImportEnabled === false, "Pages must keep Enka import disabled")
    assertArtifact(appConfig.driveDiscReservationsUiEnabled === driveDiscReservationsUiEnabled, "app-config reservation UI flag mismatch")
    assertArtifact(appConfig.driveDiscExclusionsUiEnabled === driveDiscExclusionsUiEnabled, "app-config exclusion UI flag mismatch")
    assertArtifact(appConfig.packetCaptureUiEnabled === packetCaptureUiEnabled, "app-config packet capture UI flag mismatch")
    assertArtifact(manifest.schemaVersion === 3, "scanner manifest schema mismatch")
    assertArtifact(manifest.scannerVersion === scannerVersion, "scanner version mismatch")
    assertArtifact(Array.isArray(manifest.packages) && manifest.packages.length === scannerPackages.length, "scanner package count mismatch")
    for (const packageInfo of scannerPackages) {
        const emitted = manifest.packages.find(candidate => candidate.id === packageInfo.id)
        assertArtifact(Boolean(emitted), `scanner package ${packageInfo.id} missing from manifest`)
        assertArtifact(emitted.sha256 === packageInfo.sha256, `scanner package ${packageInfo.id} SHA-256 mismatch`)
        assertArtifact(emitted.size === packageInfo.size, `scanner package ${packageInfo.id} size mismatch`)
        assertArtifact(Array.isArray(emitted.files) && emitted.files.length === packageInfo.files.length, `scanner package ${packageInfo.id} file manifest mismatch`)
        await verifyScannerPackage(
            path.join(outDir, "downloads", "zzz-scanner", scannerVersion, packageInfo.zipName),
            packageInfo,
        )
    }
    const helperManifest = JSON.parse(await readFile(path.join(outDir, "downloads", "zzz-scanner", "helper-manifest.json"), "utf8"))
    assertArtifact(helperManifest.version === helperManifestSource.version, "Helper manifest version mismatch")
    assertArtifact(helperManifest.sha256 === helperManifestSource.sha256, "Helper manifest SHA-256 mismatch")
    const captureManifest = JSON.parse(await readFile(path.join(outDir, "downloads", "zzz-scanner", "capture-manifest.json"), "utf8"))
    validateCaptureManifest(captureManifest, { helperManifest })
    assertArtifact(captureManifest.schemaVersion === captureManifestSource.schemaVersion, "Capture manifest schema mismatch")
    assertArtifact(captureManifest.launcherMinVersion === captureManifestSource.launcherMinVersion, "Capture manifest launcherMinVersion mismatch")
    assertArtifact(captureManifest.status === captureManifestSource.status, "Capture manifest status mismatch")
    assertArtifact(!paths.has("settings.html"), "settings.html would intercept the /settings SPA route")

    for (const [fileName, target] of [
        ["calculate.html", "/"],
        ["drive-discs.html", "/discs"],
        ["accounts.html", "/accounts"],
    ]) {
        assertArtifact((await readFile(path.join(outDir, fileName), "utf8")).includes(`url=${target}`), `${fileName} redirect mismatch`)
    }

    if (maintenanceEnabled) {
        assertArtifact(paths.has("maintenance.html"), "maintenance redirect missing when enabled")
    } else {
        assertArtifact(!paths.has("maintenance.html"), "maintenance redirect must be absent by default")
        assertArtifact(!files.some(file => /(^|\/)MaintenanceView-|maintenance(?:Stats|Validation)?\.js$/i.test(file.relativePath)), "maintenance code leaked into the default Pages artifact")
    }

    const artifactHash = createHash("sha256")
    for (const file of files) {
        artifactHash.update(file.relativePath)
        artifactHash.update(await readFile(file.absolutePath))
    }
    const totalSize = files.reduce((sum, file) => sum + file.size, 0)
    console.log(`Pages artifact verified: ${files.length} files, ${totalSize} bytes, SHA-256 ${artifactHash.digest("hex")}`)
}

function legacyRedirect(title, target) {
    return `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta http-equiv="refresh" content="0; url=${target}">
  <title>${title}</title>
  <script>location.replace(${JSON.stringify(target)})</script>
</head>
<body>
  <a href="${target}">${title}</a>
</body>
</html>
`
}

function envFlag(name) {
    const value = process.env[name]
    if (value === undefined) {
        return null
    }
    if (["1", "true", "yes", "on"].includes(String(value).toLowerCase())) {
        return true
    }
    if (["0", "false", "no", "off"].includes(String(value).toLowerCase())) {
        return false
    }
    return null
}

async function runBuildPagesCli() {
    const maintenanceEnabled = envFlag("MAINTENANCE_ENABLED") === true
    const driveDiscReservationsUiEnabled = envFlag("DRIVE_DISC_RESERVATIONS_UI_ENABLED") === true
    const driveDiscExclusionsUiEnabled = envFlag("DRIVE_DISC_EXCLUSIONS_UI_ENABLED") === true
    const packetCaptureUiEnabled = envFlag("PACKET_CAPTURE_UI_ENABLED") ?? true
    const skipWebappBuild = envFlag("SKIP_WEBAPP_BUILD") === true
    if (!skipWebappBuild) {
        const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm"
        await run(npmCommand, ["run", "build"], webappDir, {
            VITE_INCLUDE_MAINTENANCE: String(maintenanceEnabled),
        })
    }

    const catalog = await loadCalculatorContext(rootDir)
    await writeJson(path.join(outDir, "static", "catalog.json"), toWireCatalog(catalog))
    await writeJson(path.join(outDir, "static", "app-config.json"), {
        maintenanceEnabled,
        scanTelemetryEnabled: false,
        scanTelemetryRetentionDays: 30,
        enkaImportEnabled: false,
        driveDiscReservationsUiEnabled,
        driveDiscExclusionsUiEnabled,
        packetCaptureUiEnabled,
    })
    await ensurePagesScannerPackages()

    await copyFile(scannerManifestPath, path.join(outDir, "downloads", "zzz-scanner", "manifest.json"))
    await copyFile(helperManifestPath, path.join(outDir, "downloads", "zzz-scanner", "helper-manifest.json"))
    await copyFile(captureManifestPath, path.join(outDir, "downloads", "zzz-scanner", "capture-manifest.json"))

    await rm(path.join(outDir, "CNAME"), { force: true })
    await copyFile(path.join(outDir, "index.html"), path.join(outDir, "404.html"))
    await writeFile(path.join(outDir, "calculate.html"), legacyRedirect("返回计算工作台", "/"), "utf8")
    await writeFile(path.join(outDir, "drive-discs.html"), legacyRedirect("前往驱动盘仓库", "/discs"), "utf8")
    await writeFile(path.join(outDir, "accounts.html"), legacyRedirect("前往账号页", "/accounts"), "utf8")
    await rm(path.join(outDir, "settings.html"), { force: true })

    if (maintenanceEnabled) {
        await writeFile(path.join(outDir, "maintenance.html"), legacyRedirect("前往维护页", "/maintenance"), "utf8")
    }

    await verifyPagesArtifact({
        maintenanceEnabled,
        driveDiscReservationsUiEnabled,
        driveDiscExclusionsUiEnabled,
        packetCaptureUiEnabled,
    })
    console.log(`GitHub Pages artifact written to ${outDir}`)
}

const isMainModule = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
if (isMainModule) {
    await runBuildPagesCli()
}
