import assert from "node:assert/strict"
import { applicationFiles, moduleGraph } from "./module-dependencies.js"

const sample = moduleGraph(new Map([
    ["webapp/src/App.vue", `<script setup lang="ts">
        import type { Data } from "@core/plan.js"
        import { type Data } from "@core/plan.js"
        import "@/shared"
        const panel = import("./Panel.vue")
        new Worker(new URL("./task.ts", import.meta.url))
    </script>`],
    ["webapp/src/shared.ts", 'export * from "./App.vue"'],
    ["core/plan.js", 'import "@runtime/store"; import "../backend/server.js"; import type { Details } from "@/App.vue"'],
]))
assert.deepEqual(sample.forbidden.map(x => x.target), ["webapp/src/runtime/store", "backend/server.js"])
assert.deepEqual(sample.cycles, [["webapp/src/App.vue", "webapp/src/shared.ts", "webapp/src/App.vue"]])
assert.deepEqual(sample.edges.map(x => x.kind), ["type", "type", "static", "lazy", "worker", "static", "static", "static", "type"])

const { edges, cycles, forbidden } = moduleGraph(applicationFiles())
for (const type of ["static", "type", "worker", "lazy"]) {
    const matches = edges.filter(e => e.kind === type)
    console.log(type, matches.length)
    if (type === "worker" || type === "lazy") console.log(matches)
}
assert.deepEqual(forbidden, [])
assert.deepEqual(cycles, [])

// Follow re-exports and helpers, too. Loading a normal calculation must not
// pull in a search implementation or its pruning policy.
const calculation = new Set(["core/calculator-core.js"])
for (const file of calculation) {
    for (const edge of edges) {
        if (edge.file !== file || edge.kind === "type") continue
        assert.doesNotMatch(edge.target, /^core\/(?:driveDiscOptimizer|optimizer-|fixed-score-capabilities)/, file)
        calculation.add(edge.target)
    }
}
