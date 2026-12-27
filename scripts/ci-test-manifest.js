import { readFile, readdir } from "node:fs/promises"
import path from "node:path"
import { fileURLToPath } from "node:url"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..")

export const CI_TEST_GROUPS = Object.freeze({
    foundation: [
        "test:repository-integrity",
        "test:ci-contracts",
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
        "test:hp-damage-multiplier",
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
        "test:shared-mechanism",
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
        "test:optimizer-objectives",
        "test:optimizer-safety",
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

export function groupedScripts() {
    return Object.values(CI_TEST_GROUPS).flat()
}

export async function assertManifest() {
    const packageJson = JSON.parse(await readFile(path.join(rootDir, "package.json"), "utf8"))
    const scripts = packageJson.scripts
    const actual = groupedScripts()
    if (scripts.test !== "node scripts/ci-test-groups.js --all") throw new Error("Unexpected npm test entry")
    const groups = ["foundation", "calculation", "optimizer", "integration"]
    if (Object.keys(CI_TEST_GROUPS).length !== groups.length) throw new Error("Unexpected CI group count")
    for (const group of groups) {
        if (!CI_TEST_GROUPS[group]?.length) throw new Error(`Missing or empty group: ${group}`)
    }
    const seen = new Set()
    const files = new Set()
    for (const name of actual) {
        if (seen.has(name) || !name.startsWith("test:") || !Object.hasOwn(scripts, name)) {
            throw new Error(`Duplicate or missing test script: ${name}`)
        }
        seen.add(name)
        if (name === "test:webapp") {
            if (scripts[name] !== "npm --prefix webapp run test") throw new Error("Unexpected frontend suite entry")
            continue
        }
        for (const command of scripts[name].split(" && ")) {
            const match = /^node tests\/([\w.-]+\.test\.js)$/.exec(command)
            if (!match) throw new Error(`Unexpected or recursive test command in ${name}: ${command}`)
            files.add(match[1])
        }
    }
    if (!seen.has("test:webapp")) throw new Error("Missing frontend suite")
    // The SSH gateway runs in its own CI job.
    const expected = (await readdir(path.join(rootDir, "tests")))
        .filter(file => file.endsWith(".test.js") && file !== "production-ssh-gateway.test.js")
    for (const file of expected) if (!files.has(file)) throw new Error(`Unregistered test: ${file}`)
    for (const file of files) if (!expected.includes(file)) throw new Error(`Unknown root test: ${file}`)
    return { count: actual.length, groups: Object.fromEntries(Object.entries(CI_TEST_GROUPS).map(([name, scripts]) => [name, scripts.length])) }
}
