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
        ["exec", "--", "playwright", "test", "--list", "--reporter=json"],
        {
            cwd: webappDir,
            encoding: "utf8",
            env: {
                ...process.env,
                CI: "true",
                PLAYWRIGHT_CI_MATRIX: matrix,
                PLAYWRIGHT_MATRIX: matrix,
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
    function visit(suite, parents) {
        const titles = [...parents, suite.title]
        for (const spec of suite.specs) {
            for (const test of spec.tests) {
                tests.push({
                    project: test.projectName,
                    file: spec.file.replaceAll("\\", "/"),
                    title: [...titles.slice(1), spec.title],
                })
            }
        }
        for (const child of suite.suites ?? []) visit(child, titles)
    }
    for (const suite of JSON.parse(result.stdout).suites) visit(suite, [])
    assert.ok(tests.length > 0, `Playwright ${matrix} listing was empty.`)
    return tests
}

function key(test) {
    return JSON.stringify([test.project, test.file, ...test.title])
}

const full = listTests("full")
const optimized = listTests("optimized")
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

for (const [project, files] of Object.entries(expectedFiles)) {
    for (const file of files) {
        assert.ok(full.some(test => test.project === project && path.basename(test.file) === file),
            `Required responsive spec absent: ${project}/${file}`)
    }
}
const desktop = "desktop-1920"
const expected = full.filter(test => test.project === desktop || expectedFiles[test.project]?.has(path.basename(test.file)))
function checkCases(entries) {
    const keys = entries.map(key)
    assert.equal(new Set(keys).size, keys.length, "Duplicate project/file/title path")
    assert.deepEqual(keys.sort(), expected.map(key).sort())
}
checkCases(optimized)
for (const project of [desktop, ...Object.keys(expectedFiles)]) {
    const sample = optimized.find(test => test.project === project)
    assert.ok(sample, `Empty project: ${project}`)
    assert.throws(() => checkCases(optimized.filter(test => test !== sample)), assert.AssertionError)
}
assert.ok(optimized.length < full.length)
console.log(`Playwright matrix contract passed: ${full.length} full entries -> ${optimized.length} optimized entries; `
    + `${optimized.filter(test => test.project === desktop).length} desktop baseline tests retained.`)
