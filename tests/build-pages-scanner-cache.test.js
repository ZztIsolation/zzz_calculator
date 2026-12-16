import assert from "node:assert/strict"
import { createHash } from "node:crypto"
import { mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises"
import os from "node:os"
import path from "node:path"

import {
    ensureScannerPackage,
    resolveScannerPackageUrls,
} from "../scripts/build-pages.js"

function makeStreamResponse(chunks, status = 200, headers = {}) {
    let index = 0
    return {
        ok: status >= 200 && status < 300,
        status,
        statusText: status === 200 ? "OK" : "Error",
        headers: {
            get(name) {
                const key = Object.keys(headers).find(item => item.toLowerCase() === String(name).toLowerCase())
                return key ? String(headers[key]) : null
            },
        },
        body: {
            getReader() {
                return {
                    async read() {
                        if (index >= chunks.length) {
                            return { done: true, value: undefined }
                        }
                        const next = chunks[index]
                        index += 1
                        if (typeof next === "function") {
                            return await next()
                        }
                        const buf = Buffer.isBuffer(next) ? next : Buffer.from(next)
                        return { done: false, value: new Uint8Array(buf) }
                    },
                    async cancel() {},
                }
            },
        },
    }
}

const payload = Buffer.concat([
    Buffer.alloc(1024, 0x41),
    Buffer.alloc(1024, 0x42),
    Buffer.alloc(1024, 0x43),
    Buffer.alloc(1024, 0x44),
])
const sha256 = createHash("sha256").update(payload).digest("hex")
const packageInfo = {
    id: "win-x64",
    zipName: "ZZZDriveDiscScanner-vtest-win-x64.zip",
    cdnUrl: "https://download.zzzcaculator.top/zzz-scanner/vtest/ZZZDriveDiscScanner-vtest-win-x64.zip",
    githubUrl: "https://github.com/example/zzz-scanner/releases/download/vtest/ZZZDriveDiscScanner-vtest-win-x64.zip",
    size: payload.length,
    sha256,
}

// 1. URL resolution prioritizes CDN before GitHub and deduplicates
assert.deepEqual(resolveScannerPackageUrls(packageInfo), [
    packageInfo.cdnUrl,
    packageInfo.githubUrl,
])

const tempRoot = await mkdtemp(path.join(os.tmpdir(), "zzz-pages-scanner-cache-"))
try {
    const localPackagePath = path.join(tempRoot, "downloads", packageInfo.zipName)
    const pagesPackagePath = path.join(tempRoot, "dist-pages", packageInfo.zipName)

    // 2. First build downloads from CDN first, logs progress, and persists local cache + pages output
    const requestedUrls = []
    const logs = []
    const firstResult = await ensureScannerPackage({
        packageInfo,
        localPackagePath,
        pagesPackagePath,
        alwaysLogProgress: true,
        log: line => logs.push(line),
        warn: line => logs.push(`WARN:${line}`),
        fetchImpl: async url => {
            requestedUrls.push(url)
            return makeStreamResponse([
                payload.subarray(0, 1024),
                payload.subarray(1024, 2048),
                payload.subarray(2048, 3072),
                payload.subarray(3072, 4096),
            ], 200, { "content-length": String(payload.length) })
        },
    })
    assert.deepEqual(firstResult, { source: "download", url: packageInfo.cdnUrl })
    assert.deepEqual(requestedUrls, [packageInfo.cdnUrl])
    assert.ok(logs.some(line => line.includes("25%")), "should emit milestone progress logs")
    assert.ok(logs.some(line => line.includes("50%")), "should emit 50% progress log")
    assert.ok(logs.some(line => line.includes("75%")), "should emit 75% progress log")
    assert.equal(Buffer.compare(await readFile(localPackagePath), payload), 0)
    assert.equal(Buffer.compare(await readFile(pagesPackagePath), payload), 0)

    // 3. Second build reuses verified local cache with zero network fetches even after dist/pages is wiped
    await rm(pagesPackagePath, { force: true })
    let fetchCallsOnCacheHit = 0
    const secondResult = await ensureScannerPackage({
        packageInfo,
        localPackagePath,
        pagesPackagePath,
        log: () => {},
        warn: () => {},
        fetchImpl: async () => {
            fetchCallsOnCacheHit += 1
            throw new Error("Should not fetch on verified local cache hit")
        },
    })
    assert.deepEqual(secondResult, { source: "cache", url: null })
    assert.equal(fetchCallsOnCacheHit, 0)
    assert.equal(Buffer.compare(await readFile(pagesPackagePath), payload), 0)

    // 4. Corrupted local cache + stalled/failed CDN falls back cleanly to GitHub without leftover .part files
    await writeFile(localPackagePath, Buffer.from("corrupted-partial-file"))
    await rm(pagesPackagePath, { force: true })
    const fallbackUrls = []
    const warnings = []
    const fallbackResult = await ensureScannerPackage({
        packageInfo,
        localPackagePath,
        pagesPackagePath,
        stallTimeoutMs: 40,
        log: () => {},
        warn: line => warnings.push(line),
        fetchImpl: async (url, init) => {
            fallbackUrls.push(url)
            if (url === packageInfo.cdnUrl) {
                return makeStreamResponse([
                    payload.subarray(0, 1024),
                    () => new Promise((_resolve, reject) => {
                        init?.signal?.addEventListener("abort", () => {
                            reject(init.signal.reason ?? new Error("aborted"))
                        })
                    }),
                ])
            }
            return makeStreamResponse([payload])
        },
    })
    assert.deepEqual(fallbackResult, { source: "download", url: packageInfo.githubUrl })
    assert.deepEqual(fallbackUrls, [packageInfo.cdnUrl, packageInfo.githubUrl])
    assert.ok(warnings.some(line => line.includes("Local cache invalid")), "should warn on corrupted local cache")
    assert.ok(warnings.some(line => line.includes("Download stalled")), "should warn and fall back when CDN stalls")
    assert.equal(Buffer.compare(await readFile(localPackagePath), payload), 0)
    assert.equal(Buffer.compare(await readFile(pagesPackagePath), payload), 0)
    const cacheDirEntries = await readdir(path.dirname(localPackagePath))
    assert.deepEqual(cacheDirEntries, [packageInfo.zipName], "no temporary .part files should remain")
} finally {
    await rm(tempRoot, { recursive: true, force: true })
}

console.log("build-pages scanner package cache: ok")
