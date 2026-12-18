import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it } from "vitest"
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
