import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it } from "vitest"
import { recommendedMainStats, useOptimizerStore } from "@/stores/optimizer"
import { mainStatSlotValues, preferredMainStatSource } from "@core/preferred-main-stats.js"
import agentData from "../../../data/agents.json"
import setData from "../../../data/drive_disc_sets.json"

const key = "zzz-calculator.webapp.optimizer.v1"
const catalog = { driveDiscSets: setData.sets }
const agents = agentData.agents.filter(agent => agent.preferredDriveDiscs)
function save(agentId: string, settings: any) {
  localStorage.setItem(key, JSON.stringify({ version: 4, currentAgentId: agentId, byAgent: { [agentId]: settings } }))
}
beforeEach(() => { localStorage.clear(); setActivePinia(createPinia()) })

describe("player optimizer preferences", () => {
  it.each([
    ["yaojiayin", [], []],
    ["youye", [], ["anomalyMastery"]],
    ["rina", ["penRatio"], []],
  ] as const)("applies %s support defaults only to slots without saved choices", (id, five, six) => {
    const agent = agents.find(item => item.id === id)!
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    expect(store.mainStatLimits).toEqual({ 4: [], 5: five, 6: six })
    const manual = { 4: ["defPct"], 5: [], 6: [] }
    store.setMainStatLimits(manual)
    store.loadAgentSettings(agent, catalog)
    expect(store.mainStatLimits).toEqual(manual)
  })

  it.each([
    { mainStatLimits: { "4": "critRate" } },
    { mainStats: { "4": "critRate" } },
    { "4": "critRate" },
  ])("initializes scalar main-stat recommendations and preserves an explicit clear: %j", preferredDriveDiscs => {
    const agent = { id: "scalar-recommendation", preferredDriveDiscs }
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    expect(store.mainStatLimits["4"]).toEqual(["critRate"])
    store.setMainStatLimits({ "4": [] })
    store.loadAgentSettings(agent, catalog)
    expect(store.mainStatLimits["4"]).toEqual([])
  })

  it.each(agents)("preserves manual choices for $id across switching and reload", agent => {
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    store.setFourPieceSets(["woodpecker_electro"])
    store.setTwoPieceSetIds([])
    store.setMainStatLimits({ "4": [], "5": ["defPct"], "6": [] })
    store.applyAgentPreferredDriveDiscSet(agent, catalog)
    expect(store.fourPieceSetIds).toEqual(["woodpecker_electro"])
    const otherAgent = agents.find(item => item.id !== agent.id)!
    store.loadAgentSettings(otherAgent, catalog)
    store.loadAgentSettings(agent, catalog)
    setActivePinia(createPinia())
    const reloaded = useOptimizerStore()
    reloaded.initialize(catalog, agent)
    expect(reloaded.fourPieceSetIds).toEqual(["woodpecker_electro"])
    expect(reloaded.twoPieceSetIds).toEqual([])
    expect(reloaded.inputWithSettings({ agentId: agent.id }).settings.mainStatLimits)
      .toEqual({ "4": [], "5": ["defPct"], "6": [] })
  })

  it("initializes Ellen with all recommendations without restricting alternatives", () => {
    const agent = agentData.agents.find(agent => agent.id === "ellen_joe")!
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    expect(store.fourPieceSetIds).toEqual(["shadow_harmony", "polar_metal", "hormone_punk"])
    store.setFourPieceSets(["woodpecker_electro"])
    store.loadAgentSettings(agent, catalog)
    expect(store.fourPieceSetIds).toEqual(["woodpecker_electro"])
  })

  it("preserves Velina's legacy singular two-piece and main-stat choices", () => {
    const agent = agentData.agents.find(agent => agent.id === "velina")!
    save(agent.id, { fourPieceSetIds: ["woodpecker_electro"], twoPieceSetId: "hormone_punk", mainStatLimits: { "4": [], "5": ["defPct"], "6": ["energyRegen"] } })
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    expect(store.fourPieceSetIds).toEqual(["woodpecker_electro"])
    expect(store.twoPieceSetIds).toEqual(["hormone_punk"])
    expect(store.mainStatLimits).toEqual({ "4": [], "5": ["defPct"], "6": ["energyRegen"] })
  })

  it("retains an explicit empty four-piece choice instead of silently selecting a recommendation", () => {
    const agent = agentData.agents.find(agent => agent.id === "velina")!
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    store.setFourPieceSets([])
    store.loadAgentSettings(agent, catalog)
    expect(store.fourPieceSetIds).toEqual([])
    expect(store.fourPieceSetSource).toBe("manual")
  })

  it("shows initial main-stat recommendations but keeps clearing them after reload", () => {
    const agent = agentData.agents.find(agent => agent.id === "hoshimi_miyabi")!
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    expect(store.mainStatLimits).toEqual(agent.preferredDriveDiscs!.mainStatLimits)
    store.setMainStatLimits({ "4": [], "5": [], "6": [] })
    store.loadAgentSettings(agent, catalog)
    expect(store.mainStatLimits).toEqual({ "4": [], "5": [], "6": [] })
  })

  it("inherits recommendations only for omitted main-stat slots and materializes [] as unrestricted", () => {
    const agent = {
      id: "partial-main-stats",
      preferredDriveDiscs: { mainStatLimits: { "4": ["critRate"], "5": ["penRatio"], "6": ["energyRegen"] } },
    }
    save(agent.id, { mainStatLimits: { "5": [] } })
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    const expected = { "4": ["critRate"], "5": [], "6": ["energyRegen"] }
    expect(store.mainStatLimits).toEqual(expected)
    expect(store.inputWithSettings({ agentId: agent.id }).settings.mainStatLimits).toEqual(expected)
    const persisted = JSON.parse(localStorage.getItem(key)!).byAgent[agent.id].mainStatLimits
    expect(persisted).toEqual(expected)

    setActivePinia(createPinia())
    const reloaded = useOptimizerStore()
    reloaded.initialize(catalog, agent)
    expect(reloaded.mainStatLimits).toEqual(expected)
  })

  it("uses saved priorities only for a manual source and strips source flags from worker settings", () => {
    const agent = agentData.agents.find(item => item.id === "rina")!
    const manualPriorities = [{ type: "reach", stat: "hp", value: 22000 }]
    save(agent.id, {
      objectiveMode: "priority",
      objectiveModeSource: "manual",
      prioritiesSource: "manual",
      optimizationPriorities: manualPriorities,
    })
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    expect(store.objectiveMode).toBe("priority")
    expect(store.prioritiesSource).toBe("manual")
    expect(store.optimizationPriorities).toEqual([...manualPriorities, { type: "output" }])
    expect(store.inputWithSettings({ agentId: agent.id }).settings.optimizationPriorities)
      .toEqual([...manualPriorities, { type: "output" }])
    expect(store.inputWithSettings({ agentId: agent.id }).settings).not.toHaveProperty("prioritiesSource")

    save(agent.id, { objectiveMode: "priority", optimizationPriorities: manualPriorities })
    setActivePinia(createPinia())
    const preferredSourceStore = useOptimizerStore()
    preferredSourceStore.initialize(catalog, agent)
    expect(preferredSourceStore.prioritiesSource).toBe("preferred")
    expect(preferredSourceStore.optimizationPriorities).toEqual(agent.preferredDriveDiscs!.optimizationPriorities)
  })

  it.each([
    [
      "legacy unmarked ratios",
      { minimums: { critRate: 0.1, penRatio: 0.72, critDmg: 1, lacerationDmg: 72, def: 0, energyRegen: 1.92005 } },
      { critRate: 10, penRatio: 72, critDmg: 1, lacerationDmg: 72, def: 0 },
    ],
    [
      "explicit percentage points",
      {
        minimumDefaultsVersion: 2,
        minimumPercentUnit: "percent",
        minimums: { critRate: 0.1, penRatio: 0.72, critDmg: 1, lacerationDmg: 72, def: 0, energyRegen: 1.92005 },
      },
      { critRate: 0.1, penRatio: 0.72, critDmg: 1, lacerationDmg: 72, def: 0, energyRegen: 1.92005 },
    ],
  ] as const)("migrates %s minimums once and writes explicit percent units", (_label, savedSettings, expectedMinimums) => {
    const agent = { id: "minimum-units" }
    save(agent.id, structuredClone(savedSettings))
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    expect(store.minimums).toEqual(expectedMinimums)
    expect(store.inputWithSettings({}).settings).toMatchObject({
      minimumPercentUnit: "percent",
      minimums: expectedMinimums,
    })
    const persisted = JSON.parse(localStorage.getItem(key)!).byAgent[agent.id]
    expect(persisted.minimumPercentUnit).toBe("percent")
    expect(persisted.minimumDefaultsVersion).toBe(2)

    setActivePinia(createPinia())
    const reloaded = useOptimizerStore()
    reloaded.initialize(catalog, agent)
    expect(reloaded.minimums).toEqual(expectedMinimums)
  })

  it("keeps an unknown dynamic target in edit draft and submit settings while normalizing its legacy value", () => {
    const agent = { id: "unknown-mech-agent", specialty: "attack" }
    const targetSource = { kind: "mechanismCap", mechanismId: "r07_missing_mechanism" }
    save(agent.id, {
      objectiveMode: "priority",
      objectiveModeSource: "manual",
      prioritiesSource: "manual",
      optimizationPriorities: [{ type: "reach", stat: "atk", value: 2266, targetSource }],
    })
    const store = useOptimizerStore()
    store.initialize(catalog, agent)
    const expectedDraftRules = [{ type: "reach", stat: "atk", targetSource }, { type: "output" }]
    expect(store.objectiveMode).toBe("priority")
    expect(store.modalConfig.optimizationPriorities).toEqual(expectedDraftRules)
    expect(store.inputWithSettings({ agentId: agent.id }).settings.optimizationPriorities).toEqual(expectedDraftRules)
    expect(JSON.parse(localStorage.getItem(key)!).byAgent[agent.id].optimizationPriorities).toEqual(expectedDraftRules)
    // Submit-time refusal of this retained rule is covered by optimizer.test.ts (unresolved-priority)
    // and tests/optimizer-objectives.test.js section 16.
  })

  it("shares slot array conversion while keeping store 0/false scalar normalization distinct", () => {
    const source = { "4": 0, "5": false, "6": " penRatio " }
    expect(mainStatSlotValues(source, "4")).toEqual([])
    expect(mainStatSlotValues(source, 4)).toEqual([])
    expect(mainStatSlotValues(source, 5)).toEqual([])
    expect(mainStatSlotValues(source, "6")).toEqual([" penRatio "])
    expect(mainStatSlotValues({ "5": [null, "atkPct", ""] }, 5)).toEqual([null, "atkPct", ""])
    expect(recommendedMainStats({ preferredDriveDiscs: { mainStatLimits: source } })).toEqual({
      "4": ["0"],
      "5": ["false"],
      "6": [" penRatio "],
    })
    expect(preferredMainStatSource({ mainStatLimits: source, mainStats: { "4": ["atkPct"] } })).toBe(source)
  })
})
