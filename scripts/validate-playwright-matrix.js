import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import path from "node:path"
import { fileURLToPath } from "node:url"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")
const webappDir = path.join(rootDir, "webapp")
const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm"

function listTests(matrix) {
    const result = spawnSync(
        npmCommand,
        ["exec", "--", "playwright", "test", "--list"],
        {
            cwd: webappDir,
            encoding: "utf8",
            env: {
                ...process.env,
                CI: "true",
                PLAYWRIGHT_CI_MATRIX: matrix,
            },
            maxBuffer: 16 * 1024 * 1024,
            shell: process.platform === "win32",
        },
    )
    if (result.error) throw result.error
    assert.equal(
        result.status,
        0,
        `Playwright ${matrix} test listing failed:\n${result.stdout}\n${result.stderr}`,
    )
    const tests = []
    for (const line of result.stdout.split(/\r?\n/)) {
        const match = line.match(/^\s+\[([^\]]+)\] › ([^:]+):/)
        if (match) tests.push({ project: match[1], file: match[2] })
    }
    assert.ok(tests.length > 0, `Playwright ${matrix} listing was empty.`)
    return tests
}

function key(test) {
    return `${test.project}\u0000${test.file}`
}

function filesFor(tests, project) {
    return new Set(tests.filter(test => test.project === project).map(test => test.file))
}

const full = listTests("full")
const optimized = listTests("optimized")
const fullDesktop = filesFor(full, "desktop-1920")
const optimizedDesktop = filesFor(optimized, "desktop-1920")
assert.deepEqual(
    [...optimizedDesktop].sort(),
    [...fullDesktop].sort(),
    "optimized desktop-1920 must retain the complete baseline test set",
)

const expectedFiles = {
    "desktop-1440": new Set([
        "layout.e2e.ts",
        "calculation-modal-layout.e2e.ts",
        "teammate-buff-picker.e2e.ts",
    ]),
    "desktop-1366": new Set([
        "layout.e2e.ts",
        "calculation-modal-layout.e2e.ts",
        "teammate-buff-picker.e2e.ts",
        "scanner-browser-feedback.e2e.ts",
    ]),
    "desktop-125-percent": new Set([
        "layout.e2e.ts",
        "calculation-modal-layout.e2e.ts",
        "teammate-buff-picker.e2e.ts",
    ]),
    "mobile-390": new Set([
        "layout.e2e.ts",
        "calculation-modal-layout.e2e.ts",
        "teammate-buff-picker.e2e.ts",
        "scanner-browser-feedback.e2e.ts",
        "agent-select.e2e.ts",
    ]),
}

for (const [project, allowed] of Object.entries(expectedFiles)) {
    const actual = filesFor(optimized, project)
    assert.ok(actual.size > 0, `optimized ${project} listing was empty`)
    for (const file of actual) {
        assert.ok(allowed.has(file), `optimized ${project} unexpectedly includes ${file}`)
    }
}

const fullKeys = new Set(full.map(key))
for (const test of optimized) {
    assert.ok(fullKeys.has(key(test)), `optimized matrix contains a test absent from the full baseline: ${key(test)}`)
}
assert.ok(
    optimized.length < full.length,
    `optimized matrix must reduce duplicate execution (${optimized.length} vs ${full.length})`,
)

console.log(
    `Playwright matrix contract passed: ${full.length} full entries -> ${optimized.length} optimized entries; `
    + `${fullDesktop.size} desktop baseline tests retained.`,
)
