import { execFileSync } from "node:child_process"
import { appendFileSync } from "node:fs"

function option(name) {
    const index = process.argv.indexOf(name)
    return index >= 0 ? process.argv[index + 1] : ""
}

function validSha(value) {
    const text = String(value ?? "")
    return /^[0-9a-f]{40}$/i.test(text) && /[1-9a-f]/i.test(text)
}

function changedFiles(base, head) {
    if (!validSha(base) || !validSha(head)) return null
    try {
        const result = execFileSync("git", ["diff", "--name-only", `${base}...${head}`], {
            encoding: "utf8",
            stdio: ["ignore", "pipe", "ignore"],
        })
        return result.split(/\r?\n/).map(value => value.trim()).filter(Boolean)
    } catch {
        return null
    }
}

function isDocumentation(file) {
    return /(^|\/)(?:docs\/|README(?:\.[^/]*)?$|CHANGELOG(?:\.[^/]*)?$|[^/]+\.md$)/i.test(file)
}

function affectsProductionControls(file) {
    return [
        /^\.github\/workflows\//,
        /^deploy\//,
        /^tests\/production-/,
        /^tests\/(?:deploy-promotion-workflows|production-deployment-timeouts)\.test\.js$/,
        /^scripts\/(?:validate-deployment-config|package-server-release|build-pages)\.js$/,
        /^scripts\/production-storage-roundtrip\.mjs$/,
        /^(?:package\.json|package-lock\.json|webapp\/package-lock\.json)$/,
        /^backend\/production-runtime-config\.json$/,
    ].some(pattern => pattern.test(file))
}

function writeOutputs(values) {
    const output = process.env.GITHUB_OUTPUT
    if (!output) return
    appendFileSync(output, Object.entries(values).map(([key, value]) => `${key}=${value}`).join("\n") + "\n")
}

const base = option("--base")
const head = option("--head") || process.env.GITHUB_SHA
const files = changedFiles(base, head)
const known = Array.isArray(files) && files.length > 0
const docsOnly = known && files.every(isDocumentation)
const runControls = !known || files.some(affectsProductionControls)
const values = {
    known: String(known),
    changed_count: String(files?.length ?? 0),
    docs_only: String(docsOnly),
    run_controls: String(runControls),
}
writeOutputs(values)
console.log(JSON.stringify({ base, head, files, ...values }, null, 2))
