const RELEASE_VERSION_RE = /^\d+\.\d+\.\d+(?:\.\d+)?$/
const SHA256_RE = /^[a-f0-9]{64}$/
const SAFE_PACKAGE_ID_RE = /^[A-Za-z0-9_-]{1,64}$/
const SAFE_VERSION_SEGMENT_RE = /^[A-Za-z0-9._-]{1,64}$/
const SAFE_ENTRY_FILENAME_RE = /^[A-Za-z0-9._-]{1,128}\.exe$/i
const VALID_STATUSES = new Set(["ready", "updating", "disabled"])

function isPlainObject(value) {
    return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

export function parseReleaseVersion(value, label = "Version") {
    const text = String(value ?? "").trim()
    if (!RELEASE_VERSION_RE.test(text)) {
        throw new Error(`${label} must be a numeric release version (e.g. 1.4.0).`)
    }
    return text.split(".").map(part => Number.parseInt(part, 10))
}

export function compareReleaseVersions(left, right, leftLabel = "Version", rightLabel = "Required version") {
    const a = parseReleaseVersion(left, leftLabel)
    const b = parseReleaseVersion(right, rightLabel)
    const len = Math.max(a.length, b.length)
    for (let i = 0; i < len; i += 1) {
        const delta = (a[i] ?? 0) - (b[i] ?? 0)
        if (delta !== 0) return delta
    }
    return 0
}

function validatePackageId(value, label) {
    const text = String(value ?? "").trim()
    if (!text || !SAFE_PACKAGE_ID_RE.test(text)) {
        throw new Error(`${label} must match [A-Za-z0-9_-] (1..64 chars).`)
    }
    return text
}

function validateDataVersion(value, label) {
    const text = String(value ?? "").trim()
    if (!text || text === "." || text === ".." || text.includes("..") || !SAFE_VERSION_SEGMENT_RE.test(text)) {
        throw new Error(`${label} must be a safe version token (1..64 chars, no '..').`)
    }
    return text
}

function validateEntryFilename(value, label) {
    const text = String(value ?? "").trim()
    if (!text || text.includes("/") || text.includes("\\") || text.includes("..") || /^[A-Za-z]:/.test(text)) {
        throw new Error(`${label} must be a single .exe filename without path separators or traversal.`)
    }
    if (!SAFE_ENTRY_FILENAME_RE.test(text)) {
        throw new Error(`${label} must reference a safe .exe entry filename.`)
    }
    return text
}

function validateArtifactUrl(rawUrl, label, allowLoopbackHttp) {
    const text = String(rawUrl ?? "").trim()
    if (!text) {
        throw new Error(`${label} must not contain empty URLs.`)
    }
    if (text.startsWith("./")) {
        if (text.includes("..") || text.includes("\\")) {
            throw new Error(`${label} relative URL must not contain traversal segments: ${text}`)
        }
        return text
    }
    let parsed
    try {
        parsed = new URL(text)
    } catch {
        throw new Error(`${label} contains an invalid URL: ${text}`)
    }
    if (parsed.protocol === "https:") {
        return text
    }
    if (allowLoopbackHttp && parsed.protocol === "http:") {
        const host = parsed.hostname.toLowerCase()
        if (host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]") {
            return text
        }
    }
    throw new Error(`${label} must use HTTPS (got ${parsed.protocol}//${parsed.host}): ${text}`)
}

function validateDownloadableFileBlock(block, label, allowLoopbackHttp) {
    if (!isPlainObject(block)) {
        throw new Error(`${label} must be null or an object.`)
    }
    validateDataVersion(block.version, `${label}.version`)
    if (!Array.isArray(block.urls) || block.urls.length === 0) {
        throw new Error(`${label}.urls must be a non-empty array.`)
    }
    for (const url of block.urls) {
        validateArtifactUrl(url, `${label}.urls`, allowLoopbackHttp)
    }
    if (!SHA256_RE.test(String(block.sha256 ?? ""))) {
        throw new Error(`${label}.sha256 must be a 64-character lowercase hex SHA-256 digest.`)
    }
    if (!Number.isInteger(block.size) || block.size <= 0) {
        throw new Error(`${label}.size must be a positive integer.`)
    }
}

function validatePackageBlock(pkg, allowLoopbackHttp) {
    if (!isPlainObject(pkg)) {
        throw new Error("Capture manifest package must be null or an object.")
    }
    validatePackageId(pkg.id, "Capture manifest package.id")
    validateEntryFilename(pkg.entry, "Capture manifest package.entry")
    if (!Array.isArray(pkg.packageUrls) || pkg.packageUrls.length === 0) {
        throw new Error("Capture manifest package.packageUrls must be a non-empty array.")
    }
    for (const url of pkg.packageUrls) {
        validateArtifactUrl(url, "Capture manifest package.packageUrls", allowLoopbackHttp)
    }
    if (!SHA256_RE.test(String(pkg.sha256 ?? ""))) {
        throw new Error("Capture manifest package.sha256 must be a 64-character lowercase hex SHA-256 digest.")
    }
    if (!Number.isInteger(pkg.size) || pkg.size <= 0) {
        throw new Error("Capture manifest package.size must be a positive integer.")
    }
    if (!Number.isInteger(pkg.expandedSize) || pkg.expandedSize < pkg.size) {
        throw new Error("Capture manifest package.expandedSize must be an integer >= package.size.")
    }
}

export function validateCaptureManifest(manifest, options = {}) {
    const allowLoopbackHttp = Boolean(options.allowLoopbackHttp)
    if (!isPlainObject(manifest)) {
        throw new Error("Capture manifest must be a JSON object.")
    }
    if (manifest.schemaVersion !== 1) {
        throw new Error("Capture manifest must use schemaVersion 1.")
    }
    if (compareReleaseVersions(manifest.launcherMinVersion, "1.4.0", "Capture launcherMinVersion", "Minimum capture Helper version") < 0) {
        throw new Error(`Capture launcherMinVersion must be >= 1.4.0 (got ${manifest.launcherMinVersion}).`)
    }
    const status = String(manifest.status ?? "")
    if (!VALID_STATUSES.has(status)) {
        throw new Error(`Capture manifest status must be "ready", "updating", or "disabled" (got ${JSON.stringify(manifest.status)}).`)
    }
    const support = manifest.support
    if (
        !isPlainObject(support)
        || String(support.os ?? "").trim() !== "windows"
        || !Array.isArray(support.architectures)
        || support.architectures.length === 0
        || !support.architectures.includes("x64")
        || !Number.isInteger(support.minWindowsBuild)
        || support.minWindowsBuild < 19041
    ) {
        throw new Error("Capture manifest must define a valid Windows x64 support block with minWindowsBuild >= 19041.")
    }

    if (manifest.ports !== null && manifest.ports !== undefined) {
        if (!Array.isArray(manifest.ports) || manifest.ports.length < 1 || manifest.ports.length > 8) {
            throw new Error("Capture manifest ports must be an array of 1 to 8 integers.")
        }
        const seen = new Set()
        for (const port of manifest.ports) {
            if (!Number.isInteger(port) || port < 1 || port > 65535) {
                throw new Error(`Capture manifest contains an invalid UDP port: ${port}`)
            }
            if (seen.has(port)) {
                throw new Error(`Capture manifest contains a duplicate UDP port: ${port}`)
            }
            seen.add(port)
        }
    }

    if (manifest.datamine !== null && manifest.datamine !== undefined) {
        validateDownloadableFileBlock(manifest.datamine, "Capture manifest datamine", allowLoopbackHttp)
    }
    if (manifest.nap !== null && manifest.nap !== undefined) {
        validateDownloadableFileBlock(manifest.nap, "Capture manifest nap", allowLoopbackHttp)
    }
    if (manifest.package !== null && manifest.package !== undefined) {
        validatePackageBlock(manifest.package, allowLoopbackHttp)
    }

    const engineVersionText = String(manifest.engineVersion ?? "").trim()
    if (engineVersionText) {
        parseReleaseVersion(engineVersionText, "Capture manifest engineVersion")
    }

    if (status === "ready") {
        if (!engineVersionText) {
            throw new Error(`Capture manifest with status "ready" must define a non-empty engineVersion.`)
        }
        if (!manifest.package) {
            throw new Error(`Capture manifest with status "ready" must declare a package.`)
        }
        if (options.helperManifest) {
            const helperVersion = String(options.helperManifest.version ?? "").trim()
            if (compareReleaseVersions(helperVersion, manifest.launcherMinVersion, "Helper manifest version", "Capture launcherMinVersion") < 0) {
                throw new Error(
                    `capture-manifest.json cannot be "ready" (requires Helper >= ${manifest.launcherMinVersion}) while helper-manifest.json is still ${helperVersion}. Publish Helper first.`,
                )
            }
        }
    }

    return manifest
}
