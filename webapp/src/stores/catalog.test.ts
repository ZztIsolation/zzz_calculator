import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { useCatalogStore } from "@/stores/catalog"

describe("catalog store display collections", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it("keeps raw collections separate from workbench display collections", () => {
    const store = useCatalogStore()
    store.$patch({
      catalog: {
        driveDiscSets: [{ id: "visible_set" }, { id: "hidden_set" }],
        displayDriveDiscSets: [{ id: "visible_set" }],
      },
      meta: {
        agents: [{ id: "visible_agent" }, { id: "hidden_agent" }],
        displayAgents: [{ id: "visible_agent" }],
        agentSkills: [{ id: "visible_skill" }, { id: "hidden_skill" }],
        displayAgentSkills: [{ id: "visible_skill" }],
        wEngines: [{ id: "visible_engine" }, { id: "hidden_engine" }],
        displayWEngines: [{ id: "visible_engine" }],
      },
    })

    expect(store.agents.map((item: any) => item.id)).toEqual(["visible_agent", "hidden_agent"])
    expect(store.displayAgents.map((item: any) => item.id)).toEqual(["visible_agent"])
    expect(store.displayAgentSkills.map((item: any) => item.id)).toEqual(["visible_skill"])
    expect(store.wEngines.map((item: any) => item.id)).toEqual(["visible_engine", "hidden_engine"])
    expect(store.displayWEngines.map((item: any) => item.id)).toEqual(["visible_engine"])
    expect(store.driveDiscSets.map((item: any) => item.id)).toEqual(["visible_set", "hidden_set"])
    expect(store.displayDriveDiscSets.map((item: any) => item.id)).toEqual(["visible_set"])
  })

  it("promotes the configured defaultAgentId to the front of displayAgents instead of hardcoding claret", () => {
    const store = useCatalogStore()
    store.$patch({
      meta: {
        defaultAgentId: "sunbringer",
        displayAgents: [{ id: "ye_shunguang" }, { id: "claret" }, { id: "sunbringer" }],
      },
    })

    expect(store.defaultAgentId).toBe("sunbringer")
    expect(store.displayAgents.map((item: any) => item.id)).toEqual(["sunbringer", "ye_shunguang", "claret"])
  })

  it("keeps displayAgents order unchanged when defaultAgentId is absent or not visible", () => {
    const store = useCatalogStore()
    store.$patch({
      meta: {
        defaultAgentId: "missing_agent",
        displayAgents: [{ id: "ye_shunguang" }, { id: "claret" }],
      },
    })

    expect(store.displayAgents.map((item: any) => item.id)).toEqual(["ye_shunguang", "claret"])
  })

  it("filters hidden agents and hidden teammates out of displayKnownAgents while preserving knownAgents lookup", () => {
    const store = useCatalogStore()
    store.$patch({
      catalog: {
        teammateCombatBuffGroups: [
          { id: "visible_teammate", name: { zhCN: "可见队友" } },
          { id: "hidden_teammate", name: { zhCN: "隐藏队友" }, hidden: true },
        ],
        displayTeammateCombatBuffGroups: [
          { id: "visible_teammate", name: { zhCN: "可见队友" } },
        ],
      },
      meta: {
        defaultAgentId: "visible_agent_b",
        agents: [
          { id: "hidden_agent", name: { zhCN: "隐藏角色" }, hidden: true },
          { id: "visible_agent_a", name: { zhCN: "可见角色甲" }, hidden: false },
          { id: "visible_agent_b", name: { zhCN: "可见角色乙" }, hidden: false },
        ],
        displayAgents: [
          { id: "visible_agent_a", name: { zhCN: "可见角色甲" }, hidden: false },
          { id: "visible_agent_b", name: { zhCN: "可见角色乙" }, hidden: false },
        ],
        teammateCombatBuffGroups: [
          { id: "visible_teammate", name: { zhCN: "可见队友" } },
        ],
      },
    })

    expect(store.displayKnownAgents.map((item: any) => item.id)).toEqual([
      "visible_agent_b",
      "visible_agent_a",
      "visible_teammate",
    ])
    expect(store.knownAgents.map((item: any) => item.id)).toEqual([
      "hidden_agent",
      "visible_agent_a",
      "visible_agent_b",
      "visible_teammate",
      "hidden_teammate",
    ])
  })
})

describe("catalog request order", () => {
  const sample = { agents: [], agentSkills: [], wEngines: [], driveDiscSets: [], anomalyEffects: [],
    disorderEffects: [], anomalySettlementEffects: [], combatBuffs: [], statRules: {} }
  beforeEach(() => {
    setActivePinia(createPinia())
    useCatalogStore().invalidate()
  })
  afterEach(() => {
    vi.unstubAllGlobals()
    useCatalogStore().invalidate()
  })

  it("refetches a catalog that normalized but failed metadata construction", async () => {
    const store = useCatalogStore()
    const fetch = vi.fn().mockResolvedValueOnce(Response.json({ ...sample, bosses: { bosses: [] } }))
      .mockResolvedValueOnce(Response.json({ ...sample, bosses: [] }))
    vi.stubGlobal("fetch", fetch)
    await store.load()
    expect(store.error).toBeTruthy()
    await Promise.all([store.load(), store.load()])
    expect(fetch).toHaveBeenCalledTimes(2)
    expect(store.meta.bosses).toEqual([])
    expect(store.error).toBe("")
  })

  it("retries after both sources fail and shares the next request", async () => {
    const store = useCatalogStore()
    const fetch = vi.fn().mockResolvedValueOnce(new Response("offline", { status: 503 }))
      .mockResolvedValueOnce(new Response("offline", { status: 503 }))
      .mockResolvedValueOnce(Response.json(sample))
    vi.stubGlobal("fetch", fetch)
    await store.load()
    expect(store.error).toBe("offline")
    await Promise.all([store.load(), store.load()])
    expect(fetch).toHaveBeenCalledTimes(3)
    expect(store.error).toBe("")
    expect(store.meta).toBeTruthy()
  })

  it.each(["success", "failure"])("keeps the refreshed catalog after obsolete %s", async outcome => {
    const store = useCatalogStore()
    let release!: (value: Response) => void
    const delayed = new Promise<Response>(resolve => { release = resolve })
    const catalog = (id: string) => Response.json({ ...sample, agents: [{ id }] })
    const fetch = vi.fn().mockResolvedValueOnce(delayed).mockResolvedValueOnce(catalog("B"))
      .mockResolvedValue(new Response("offline", { status: 503 }))
    vi.stubGlobal("fetch", fetch)
    const first = store.load()
    store.invalidate()
    await store.load()
    release(outcome === "success" ? catalog("A") : new Response(null, { status: 503 }))
    await first
    expect(store.error).toBe("")
    expect(store.loading).toBe(false)
    expect(store.catalog.agents[0].id).toBe("B")
    const { loadMeta, loadCatalog } = await import("@runtime/catalog-loader.js")
    expect(await loadMeta()).toBe(store.meta)
    expect(await loadCatalog()).toBe(store.catalog)
  })

  it("does not end a later load when a stale request settles first", async () => {
    const store = useCatalogStore()
    let release!: (value: Response) => void
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(sample))
      .mockReturnValueOnce(new Promise<Response>(resolve => { release = resolve })))
    const first = store.load()
    store.invalidate()
    const second = store.load()
    await first
    expect(store.loading).toBe(true)
    expect(store.catalog).toBeNull()
    release(Response.json(sample))
    await second
    expect(store.loading).toBe(false)
  })
})
