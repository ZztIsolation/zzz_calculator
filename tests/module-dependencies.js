import { readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { createRequire } from "node:module"
import { fileURLToPath } from "node:url"

const root = fileURLToPath(new URL("../", import.meta.url))
const require = createRequire(new URL("../webapp/package.json", import.meta.url))
const ts = require("typescript")
const { parse } = require("@vue/compiler-sfc")
const paths = JSON.parse(readFileSync(path.join(root, "webapp/tsconfig.json"), "utf8")).compilerOptions.paths

function scripts(file, source) {
    if (!file.endsWith(".vue")) return [source]
    const { descriptor, errors } = parse(source, { filename: file })
    if (errors.length) throw errors[0]
    return [descriptor.script, descriptor.scriptSetup].filter(Boolean).map(script => script.content)
}

// Runtime imports point from the UI towards business logic and adapters.
// Type references do not load the referenced module.
function crossesBoundary(file, target) {
    if (file.startsWith("core/")) return /^(webapp|backend)\//.test(target)
    if (file.startsWith("backend/")) return target.startsWith("webapp/")
    if (!file.startsWith("webapp/src/")) return false
    if (target.startsWith("backend/")) return true
    const from = file.split("/")[2]
    if (["calculation", "runtime", "utils", "stores", "workbench"].includes(from)
        && /^webapp\/src\/(components\/|views\/|App\.vue$)/.test(target)) return true
    if (["calculation", "runtime", "utils"].includes(from)
        && /^webapp\/src\/(stores|workbench)\//.test(target)) return true
    if (from === "stores" && target.startsWith("webapp/src/workbench/")) return true
    return from === "calculation" && /^webapp\/src\/(runtime|workers)\//.test(target)
}

export function moduleGraph(files) {
    const edges = []
    const cycles = []
    const forbidden = []
    const visiting = new Set()
    const visited = new Set()
    const graph = new Map()
    for (const [file, source] of files) {
        const dependencies = []
        graph.set(file, dependencies)
        function link(specifier, kind) {
            if (!specifier || !ts.isStringLiteralLike(specifier)) return
            const name = specifier.text
            let target
            if (name.startsWith(".")) target = path.posix.join(path.posix.dirname(file), name)
            for (const [alias, [directory]] of Object.entries(paths)) {
                const prefix = alias.slice(0, -1)
                if (name.startsWith(prefix)) target = path.posix.join("webapp", directory.slice(0, -1), name.slice(prefix.length))
            }
            // Keep package and platform imports as leaves so layer checks can see them.
            target ??= name
            const resolved = ["", ".ts", ".js", ".vue", "/index.ts", "/index.js"]
                .map(suffix => target + suffix).find(candidate => files.has(candidate)) ?? target
            const edge = { file, target: resolved, kind }
            edges.push(edge)
            if (kind === "type") return
            if (crossesBoundary(file, resolved)) forbidden.push(edge)
            if (kind === "static" && files.has(resolved)) dependencies.push(resolved)
        }
        function visit(node) {
            if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
                const clause = node.importClause ?? node
                const bindings = clause.namedBindings ?? node.exportClause
                const onlyTypes = clause.isTypeOnly || (!clause.name && bindings?.elements?.length
                    && bindings.elements.every(element => element.isTypeOnly))
                link(node.moduleSpecifier, onlyTypes ? "type" : "static")
            } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
                link(node.arguments[0], "lazy")
            } else if (ts.isNewExpression(node) && node.expression.text === "Worker") {
                const url = node.arguments?.[0]
                link(url && ts.isNewExpression(url) ? url.arguments?.[0] : url, "worker")
            }
            ts.forEachChild(node, visit)
        }
        for (const text of scripts(file, source)) visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, ts.ScriptKind.TS))
    }
    function follow(file) {
        if (visiting.has(file)) {
            const stack = [...visiting]
            cycles.push([...stack.slice(stack.indexOf(file)), file])
            return
        }
        if (visited.has(file)) return
        visiting.add(file)
        for (const target of graph.get(file)) follow(target)
        visiting.delete(file)
        visited.add(file)
    }
    for (const file of graph.keys()) follow(file)
    return { edges, cycles, forbidden }
}

// Include re-exports, lazy imports and Worker entries, without following type-only imports.
export function runtimeDependencies(edges, roots) {
    const reached = new Set(roots)
    for (const file of reached) {
        for (const edge of edges) {
            if (edge.file === file && edge.kind !== "type") reached.add(edge.target)
        }
    }
    return reached
}

export function applicationFiles() {
    const files = new Map()
    function scan(folder) {
        for (const item of readdirSync(path.join(root, folder), { withFileTypes: true })) {
            const file = folder + "/" + item.name
            if (item.isDirectory()) scan(file)
            else if (/\.(m?js|ts|vue)$/.test(file) && !/\.(test|d)\.ts$/.test(file)) {
                files.set(file, readFileSync(path.join(root, file), "utf8"))
            }
        }
    }
    for (const folder of ["core", "backend", "webapp/src"]) scan(folder)
    return files
}
