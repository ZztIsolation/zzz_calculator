import assert from "node:assert/strict"
import { applicationFiles, moduleGraph, runtimeDependencies } from "./module-dependencies.js"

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

const layers = moduleGraph(new Map([
    ["webapp/src/calculation/input.ts", 'import "@core/rules.js"; import "@runtime/local-store.js"'],
    ["webapp/src/runtime/storage.ts", 'import type { Build } from "@/stores/build"; import("@/stores/build")'],
    ["webapp/src/stores/build.ts", 'export * from "@/workbench/session"'],
    ["webapp/src/workbench/session.ts", 'import "@/components/Picker.vue"; import "@/stores/build"'],
]))
assert.deepEqual(layers.forbidden.map(edge => edge.target), [
    "webapp/src/runtime/local-store.js", "webapp/src/stores/build.ts",
    "webapp/src/workbench/session.ts", "webapp/src/components/Picker.vue",
])

const indirect = moduleGraph(new Map([
    ["webapp/src/calculation/input.ts", 'export * from "@/types/bridge"; import "@core/rules.js"'],
    ["webapp/src/types/bridge.ts", `
        import type { Ref } from "vue"
        import "pinia"
        import("@runtime/storage")
        export * from "@/utils/format"
        export * from "naive-ui"
        import("node:fs")
    `],
    ["webapp/src/runtime/buildPersistence.ts", 'import "@/utils/teammateBuffPicker"'],
]))
const calculationLayer = /^webapp\/src\/calculation\//
const calculationDependency = /^(?:core\/|webapp\/src\/(?:calculation|types)\/)/
function impureDependencies(roots, edges) {
    const dependencies = runtimeDependencies(edges, roots)
    return [...dependencies].filter(file => !roots.includes(file) && !calculationDependency.test(file))
}
assert.deepEqual(impureDependencies(["webapp/src/calculation/input.ts"], indirect.edges), [
    "pinia", "webapp/src/runtime/storage", "webapp/src/utils/format", "naive-ui", "node:fs",
])
assert.deepEqual(impureDependencies(["webapp/src/runtime/buildPersistence.ts"], indirect.edges), [
    "webapp/src/utils/teammateBuffPicker",
])

const files = applicationFiles()
const { edges, cycles, forbidden } = moduleGraph(files)
for (const type of ["static", "type", "worker", "lazy"]) {
    const matches = edges.filter(e => e.kind === type)
    console.log(type, matches.length)
    if (type === "worker" || type === "lazy") console.log(matches)
}
assert.deepEqual(forbidden, [])
assert.deepEqual(cycles, [])
const calculationRoots = [...files.keys()].filter(file => calculationLayer.test(file))
const persistenceRoot = "webapp/src/runtime/buildPersistence.ts"
assert.ok(calculationRoots.length && files.has(persistenceRoot), "Missing calculation or persistence entry")
assert.deepEqual(impureDependencies(calculationRoots, edges), [])
assert.deepEqual(impureDependencies([persistenceRoot], edges), [])

// 分区经页面接收操作，不能通过组件或工具重新取得整个会话和状态实例。
function panelDependencies(files, edges) {
    // 页面直接组装摘要、弹窗等工具，不能只沿四个列组件的引用遍历。
    const roots = [...files.keys()].filter(file => file.startsWith("webapp/src/components/workbench/"))
    assert.ok(roots.length, "Missing workbench components")
    return [...runtimeDependencies(edges, roots)].filter(file => /^webapp\/src\/(?:stores|runtime|workbench)\//.test(file))
}
const injected = new Map([
    ["webapp/src/components/workbench/useSummary.ts", 'import type { Data } from "@/runtime/data"; import("../dialog")'],
    ["webapp/src/components/dialog.ts", 'import "@/stores/build"'],
])
assert.deepEqual(panelDependencies(injected, moduleGraph(injected).edges), ["webapp/src/stores/build"])
assert.deepEqual(panelDependencies(files, edges), [])

// Follow re-exports and helpers, too. Loading a normal calculation must not
// pull in a search implementation or its pruning policy.
for (const file of runtimeDependencies(edges, ["core/calculator-core.js"])) {
    assert.doesNotMatch(file, /^core\/(?:driveDiscOptimizer|optimizer-|fixed-score-capabilities)/)
}
