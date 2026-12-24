import assert from "node:assert/strict"

const baseCatalog = {
    agents: [],
    agentSkills: [],
    wEngines: [],
    driveDiscSets: [],
    anomalyEffects: [],
    disorderEffects: [],
    anomalySettlementEffects: [],
    combatBuffs: [],
    statRules: {},
}

let importCounter = 0

function loaderUrl(label) {
    importCounter += 1
    return new URL(`../webapp/src/runtime/catalog-loader.js?test=${label}-${importCounter}`, import.meta.url).href
}

function response(body, options = {}) {
    return {
        ok: options.ok ?? true,
        async json() {
            return body
        },
        async text() {
            return options.text ?? ""
        },
    }
}

async function withFetch(responses, callback) {
    const originalFetch = globalThis.fetch
    const calls = []
    globalThis.fetch = async (path, init) => {
        calls.push({ path, cache: init?.cache })
        const next = responses[path]
        if (!next) {
            return response(null, { ok: false, text: `missing ${path}` })
        }
        return typeof next === "function" ? next(path) : next
    }
    try {
        await callback(calls)
    } finally {
        globalThis.fetch = originalFetch
    }
}

let offline = true
await withFetch({
    "/api/catalog": () => offline ? response(null, { ok: false }) : response(baseCatalog),
}, async calls => {
    const loader = await import(loaderUrl("retry-after-failure"))
    const first = await Promise.allSettled([loader.loadCatalog(), loader.loadMeta(), loader.loadMeta()])
    assert.ok(first.every(entry => entry.status === "rejected"))
    assert.equal(calls.length, 2)
    offline = false
    const [a, b] = await Promise.all([loader.loadMeta(), loader.loadMeta()])
    assert.equal(a, b)
    await loader.loadCatalog()
    assert.equal(calls.length, 3)
})

let currentAgentId = "stale-agent"
await withFetch({
    "/api/catalog": response({
        ...baseCatalog,
        agents: [{ id: "api-agent" }],
    }),
    "/static/catalog.json": response({
        ...baseCatalog,
        agents: [{ id: "static-agent" }],
    }),
}, async calls => {
    const { loadCatalog } = await import(loaderUrl("api-first"))
    const catalog = await loadCatalog()
    assert.deepEqual(calls, [{ path: "/api/catalog", cache: "no-cache" }])
    assert.equal(catalog.agents[0].id, "api-agent")
})

await withFetch({
    "/api/catalog": response(null, { ok: false, text: "api unavailable" }),
    "/static/catalog.json": response({
        ...baseCatalog,
        agents: [{ id: "static-agent" }],
    }),
}, async calls => {
    const { loadCatalog } = await import(loaderUrl("static-fallback"))
    const catalog = await loadCatalog()
    assert.deepEqual(calls, [
        { path: "/api/catalog", cache: "no-cache" },
        { path: "/static/catalog.json", cache: "no-store" },
    ])
    assert.equal(catalog.agents[0].id, "static-agent")
})

await withFetch({
    "/api/catalog": response({
        ...baseCatalog,
        agents: [{
            id: "agent-with-groups",
            name: { zhCN: "技能组角色" },
            skillGroups: [{
                id: "loop",
                name: { zhCN: "一变" },
                events: [{ id: "hit", kind: "direct", skillMultiplier: 100, count: 1 }],
            }],
            defaultCalculationConfig: {
                mode: "custom",
                selectedEventId: "loop-ref",
                events: [{ id: "loop-ref", kind: "skillGroup", skillGroupId: "loop", count: 1 }],
            },
        }],
    }),
}, async () => {
    const { loadMeta } = await import(loaderUrl("meta-skill-groups"))
    const meta = await loadMeta()
    assert.equal(meta.agents[0].id, "agent-with-groups")
    assert.equal(meta.agents[0].skillGroups[0].id, "loop")
})

await withFetch({
    "/api/catalog": response({
        ...baseCatalog,
        agents: [
            { id: "visible-agent", name: { zhCN: "可见角色" } },
            { id: "hidden-agent", name: { zhCN: "隐藏角色" }, hidden: true },
        ],
        agentSkills: [
            { id: "visible-skills", agentId: "visible-agent" },
            { id: "hidden-skills", agentId: "hidden-agent" },
        ],
        wEngines: [
            { id: "visible-engine", name: { zhCN: "可见音擎" } },
            { id: "hidden-engine", name: { zhCN: "隐藏音擎" }, hidden: true },
        ],
        driveDiscSets: [
            { id: "visible-set", name: { zhCN: "可见套装" } },
            { id: "hidden-set", name: { zhCN: "隐藏套装" }, hidden: true },
        ],
        combatBuffs: [
            { id: "visible-buff", name: { zhCN: "可见 Buff" } },
            { id: "hidden-buff", name: { zhCN: "隐藏 Buff" }, hidden: true },
        ],
        teammateCombatBuffGroups: [
            {
                id: "visible-teammate",
                name: { zhCN: "可见队友" },
                attribute: "physical",
                specialty: "support",
                buffs: [
                    { id: "visible-teammate-buff", name: { zhCN: "可见队友 Buff" } },
                    { id: "hidden-teammate-buff", name: { zhCN: "隐藏队友 Buff" }, hidden: true },
                ],
            },
            {
                id: "hidden-teammate",
                name: { zhCN: "隐藏队友" },
                hidden: true,
                buffs: [{ id: "hidden-group-buff", name: { zhCN: "隐藏分组 Buff" } }],
            },
        ],
        fieldCombatBuffs: [
            { id: "visible-field", name: { zhCN: "可见场地 Buff" } },
            { id: "hidden-field", name: { zhCN: "隐藏场地 Buff" }, hidden: true },
        ],
        bossCombatBuffs: [
            { id: "visible-boss", name: { zhCN: "可见 Boss Buff" } },
            { id: "hidden-boss", name: { zhCN: "隐藏 Boss Buff" }, hidden: true },
        ],
    }),
}, async () => {
    const { loadCatalog, loadMeta } = await import(loaderUrl("display-collections"))
    const catalog = await loadCatalog()
    const meta = await loadMeta()

    assert.deepEqual(catalog.agents.map(item => item.id), ["visible-agent", "hidden-agent"])
    assert.deepEqual(catalog.displayAgents.map(item => item.id), ["visible-agent"])
    assert.equal(catalog.agentsMap.get("hidden-agent").name.zhCN, "隐藏角色")
    assert.deepEqual(meta.agents.map(item => item.id), ["visible-agent", "hidden-agent"])
    assert.deepEqual(meta.displayAgents.map(item => item.id), ["visible-agent"])
    assert.deepEqual(meta.displayAgentSkills.map(item => item.id), ["visible-skills"])
    assert.deepEqual(meta.displayWEngines.map(item => item.id), ["visible-engine"])
    assert.deepEqual(meta.displayDriveDiscSets.map(item => item.id), ["visible-set"])
    assert.deepEqual(meta.combatBuffs.map(item => item.id), ["visible-buff"])
    assert.deepEqual(meta.teammateCombatBuffGroups.map(item => item.id), ["visible-teammate"])
    assert.equal(meta.teammateCombatBuffGroups[0].attribute, "physical")
    assert.equal(meta.teammateCombatBuffGroups[0].specialty, "support")
    assert.deepEqual(meta.teammateCombatBuffGroups[0].buffs.map(item => item.id), ["visible-teammate-buff"])
    assert.deepEqual(meta.fieldCombatBuffs.map(item => item.id), ["visible-field"])
    assert.deepEqual(meta.bossCombatBuffs.map(item => item.id), ["visible-boss"])
})

await withFetch({
    "/api/catalog": () => response({
        ...baseCatalog,
        agents: [{ id: currentAgentId }],
    }),
}, async calls => {
    const { invalidateCatalogCache, loadCatalog, loadMeta } = await import(loaderUrl("cache-invalidation"))
    let catalog = await loadCatalog()
    let meta = await loadMeta()
    assert.equal(catalog.agents[0].id, "stale-agent")
    assert.equal(meta.agents[0].id, "stale-agent")

    currentAgentId = "fresh-agent"
    invalidateCatalogCache()
    catalog = await loadCatalog()
    meta = await loadMeta()
    assert.equal(catalog.agents[0].id, "fresh-agent")
    assert.equal(meta.agents[0].id, "fresh-agent")
    assert.equal(calls.length, 2)
    assert.ok(calls.every(call => call.cache === "no-cache"), "invalidation must revalidate the HTTP cache")
})

// Immediate retry inside Promise.all catch must not hit a stale rejected metaPromise
{
    let attempt = 0
    await withFetch({
        "/api/catalog": () => {
            attempt += 1
            return attempt === 1
                ? response(null, { ok: false, text: "transient api error" })
                : response({ ...baseCatalog, agents: [{ id: "recovered-immediate" }] })
        },
        "/static/catalog.json": () => response(null, { ok: false, text: "transient static error" }),
    }, async () => {
        const loader = await import(loaderUrl("immediate-promise-all-retry"))
        let recovered
        try {
            await Promise.all([loader.loadCatalog(), loader.loadMeta()])
            assert.fail("First Promise.all must reject")
        } catch {
            recovered = await Promise.all([loader.loadCatalog(), loader.loadMeta()])
        }
        assert.equal(recovered[0].agents[0].id, "recovered-immediate")
        assert.equal(recovered[1].agents[0].id, "recovered-immediate")
    })
}

// Stale failure after invalidate + newer success must not wipe the fresh cache
{
    let rejectFirst
    let callNum = 0
    await withFetch({
        "/api/catalog": () => {
            callNum += 1
            if (callNum === 1) {
                return new Promise((_, reject) => { rejectFirst = reject })
            }
            return response({ ...baseCatalog, agents: [{ id: "newer-success" }] })
        },
        "/static/catalog.json": () => response(null, { ok: false }),
    }, async calls => {
        const loader = await import(loaderUrl("stale-failure-after-invalidate"))
        const first = loader.loadMeta()
        loader.invalidateCatalogCache()
        const second = await loader.loadMeta()
        assert.equal(second.agents[0].id, "newer-success")
        rejectFirst(new Error("late failure"))
        await assert.rejects(first)
        const cachedAgain = await loader.loadMeta()
        assert.equal(cachedAgain, second)
        assert.equal(calls.length, 3)
    })
}

// Catalog succeeds but malformed payload breaks buildMeta -> next retry recovers cleanly
{
    let broken = true
    await withFetch({
        "/api/catalog": () => broken
            ? response({ ...baseCatalog, agents: [null] })
            : response({ ...baseCatalog, agents: [{ id: "meta-recovered" }] }),
    }, async () => {
        const loader = await import(loaderUrl("meta-build-failure"))
        await assert.rejects(loader.loadMeta())
        broken = false
        const meta = await loader.loadMeta()
        assert.equal(meta.agents[0].id, "meta-recovered")
    })
}

console.log("catalog loader tests passed")
