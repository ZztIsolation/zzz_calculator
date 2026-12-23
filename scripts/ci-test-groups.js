import { spawn } from "node:child_process"
import { readFile } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

// Keep the groups as the single CI manifest. `--check` proves that the union
// still matches the repository's full serial `npm test` chain exactly.
export const CI_TEST_GROUPS = Object.freeze({
    foundation: [
        "test:repository-integrity",
        "test:deployment-workflows",
        "test:deployment-timeouts",
        "test:browser-compatibility",
        "test:atk-basis",
        "test:percent-sanity",
        "test:skill-targets",
        "test:drive-disc-set-effects",
        "test:field-buffs",
        "test:boss-catalog",
        "test:effect-rule-targets",
        "test:maintenance-validation",
        "test:maintenance-api",
        "test:calculation-skill-groups",
        "test:default-calculation-config",
        "test:catalog-loader",
    ],
    calculation: [
        "test:formula",
        "test:damage-whitebox",
        "test:custom-panel",
        "test:shared-combat",
        "test:custom-buffs",
        "test:w-engine-modification",
        "test:attack-w-engines",
        "test:anomaly-w-engines",
        "test:anomaly-damage",
        "test:nangongyu-damage",
        "test:ellen-integration",
        "test:fioni-damage",
        "test:promeia-damage",
        "test:burnice-damage",
        "test:yanagi-damage",
        "test:starlight-billy-damage",
        "test:yidhari-damage",
        "test:banyue-damage",
        "test:yixuan-damage",
        "test:seed-damage",
        "test:zhu-yuan-damage",
        "test:orphie-damage",
        "test:xixifu-damage",
        "test:soldier-0-anby-damage",
        "test:grace-damage",
        "test:nicole-damage",
        "test:soukaku-damage",
        "test:lucy-damage",
        "test:pan-yinhu-damage",
        "test:zhao-damage",
        "test:caesar-king-damage",
        "test:robin-damage",
        "test:lucia-elowen-damage",
        "test:qianxia-damage",
        "test:yaojiayin-damage",
        "test:youye-damage",
        "test:rina-damage",
        "test:kafka-damage",
        "test:turbulence-damage",
        "test:sharp-damage",
        "test:sunbringer",
        "test:remielle-teammate-buffs",
        "test:roxy-teammate-buffs",
        "test:teammate-team-effects",
        "test:luminescence",
        "test:jane-damage",
        "test:alice-damage",
        "test:aria-damage",
        "test:vivian-damage",
        "test:velina-damage",
        "test:velina-c6-damage",
        "test:soldier-11-damage",
        "test:pyrois-damage",
        "test:sigrid-damage",
        "test:severian-damage",
        "test:pr81-characters",
        "test:harumasa-damage",
    ],
    optimizer: [
        "test:compiled-score",
        "test:compiled-panel-score",
        "test:optimizer",
        "test:optimizer-progress",
        "test:optimizer-api",
        "test:browser-local-compute",
        "test:optimizer-fuzz",
        "test:scan-telemetry",
    ],
    integration: [
        "test:server-production",
        "test:drive-disc-analysis",
        "test:drive-disc-import",
        "test:drive-disc-reconciliation",
        "test:drive-disc-import-transaction",
        "test:drive-disc-reservations",
        "test:drive-disc-exclusions",
        "test:drive-disc-reservation-api",
        "test:scanner-bridge",
        "test:accounts",
        "test:production-deploy-manager",
        "test:enka-proxy",
        "test:enka-server",
        "test:enka-import",
        "test:game-id-mapping",
        "test:account-snapshot-import",
        "test:webapp",
    ],
})

function serialScripts(packageJson) {
    return String(packageJson.scripts?.test ?? "")
        .split(" && ")
        .map(command => command.match(/^npm run ([^ ]+)$/)?.[1] ?? null)
        .filter(Boolean)
}

function groupedScripts() {
    return Object.values(CI_TEST_GROUPS).flat()
}

export async function assertManifest() {
    const packageJson = JSON.parse(await readFile(path.join(rootDir, "package.json"), "utf8"))
    const expected = serialScripts(packageJson)
    const actual = groupedScripts()
    const duplicates = actual.filter((name, index) => actual.indexOf(name) !== index)
    if (duplicates.length > 0) {
        throw new Error(`CI test groups contain duplicate scripts: ${[...new Set(duplicates)].join(", ")}`)
    }
    if (actual.length !== expected.length || actual.some((name, index) => name !== expected[index])) {
        throw new Error(
            `CI test groups do not match npm test. Expected ${expected.length} scripts, got ${actual.length}.\n`
            + `Expected: ${expected.join(", ")}\nActual: ${actual.join(", ")}`,
        )
    }
    return { count: actual.length, groups: Object.fromEntries(Object.entries(CI_TEST_GROUPS).map(([name, scripts]) => [name, scripts.length])) }
}

function runScript(scriptName) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.platform === "win32" ? "npm.cmd" : "npm", ["run", scriptName], {
            cwd: rootDir,
            env: process.env,
            shell: process.platform === "win32",
            stdio: "inherit",
        })
        child.on("error", reject)
        child.on("exit", code => {
            if (code === 0) resolve()
            else reject(new Error(`npm run ${scriptName} failed with exit code ${code ?? "unknown"}`))
        })
    })
}

const mode = process.argv[2]
if (mode === "--check") {
    const result = await assertManifest()
    console.log(`CI test group manifest passed (${result.count} scripts): ${JSON.stringify(result.groups)}`)
} else if (mode === "--run") {
    const group = process.argv[3]
    if (!group || !(group in CI_TEST_GROUPS)) throw new Error(`Unknown CI test group: ${group ?? ""}`)
    await assertManifest()
    for (const scriptName of CI_TEST_GROUPS[group]) await runScript(scriptName)
    console.log(`CI test group passed: ${group}`)
} else {
    throw new Error("Usage: node scripts/ci-test-groups.js --check | --run <foundation|calculation|optimizer|integration>")
}
