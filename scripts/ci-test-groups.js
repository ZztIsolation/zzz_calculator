import { spawn } from "node:child_process"
import { fileURLToPath } from "node:url"
import { CI_TEST_GROUPS, assertManifest, groupedScripts } from "./ci-test-manifest.js"

const rootDir = fileURLToPath(new URL("../", import.meta.url))

function runScript(scriptName) {
    return new Promise((resolve, reject) => {
        const child = spawn(process.platform === "win32" ? "npm.cmd" : "npm", ["run", scriptName], {
            cwd: rootDir,
            env: { ...process.env, SCAN_TELEMETRY_ENABLED: "false" },
            shell: process.platform === "win32",
            stdio: "inherit",
        })
        child.on("error", reject)
        child.on("exit", code => {
            if (code === 0) resolve()
            else {
                process.exitCode = code ?? 1
                reject(new Error(`npm run ${scriptName} failed with exit code ${code ?? "unknown"}`))
            }
        })
    })
}

try {
    const mode = process.argv[2]
    if (mode === "--check") {
        const result = await assertManifest()
        console.log(`CI test group manifest passed (${result.count} scripts): ${JSON.stringify(result.groups)}`)
    } else if (mode === "--all") {
        await assertManifest()
        for (const name of groupedScripts()) await runScript(name)
    } else if (mode === "--run") {
        const group = process.argv[3]
        if (!group || !Object.hasOwn(CI_TEST_GROUPS, group)) throw new Error(`Unknown CI test group: ${group ?? ""}`)
        await assertManifest()
        for (const scriptName of CI_TEST_GROUPS[group]) await runScript(scriptName)
        console.log(`CI test group passed: ${group}`)
    } else {
        throw new Error("Usage: node scripts/ci-test-groups.js --check | --all | --run <foundation|calculation|optimizer|integration>")
    }
} catch (error) {
    console.error(error.message)
    process.exitCode ||= 1
}
