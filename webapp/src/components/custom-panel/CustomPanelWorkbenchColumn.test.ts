import { describe, expect, it, beforeEach, afterEach } from "vitest"
import { mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext } from "../../../../backend/calculator.js"
import { buildMeta } from "@core/calculator-core.js"
import CustomPanelWorkbenchColumn from "@/components/custom-panel/CustomPanelWorkbenchColumn.vue"
import { useCustomPanelStore } from "@/stores/custom-panel"

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")
const catalog = await loadCalculatorContext(rootDir)
const meta = buildMeta(catalog)

describe("CustomPanelWorkbenchColumn", () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  afterEach(() => {
    localStorage.clear()
  })

  it("renders custom panel input card and inline analysis card and reacts to stat edits", async () => {
    const agent = catalog.agentsMap.get("ellen_joe")
    const wEngine = catalog.wEngines.find((w: any) => w.specialty === agent.specialty)
    const store = useCustomPanelStore()
    await store.loadForContext("default", "ellen_joe", catalog, {
      agentId: "ellen_joe",
      agentLevel: 60,
      coreSkillLevel: "F",
      cinemaLevel: 0,
      potentialLevel: 0,
      wEngineId: wEngine.id,
      wEngineLevel: 60,
      wEngineModificationLevel: 1,
      driveDiscs: [],
      combatBuffs: { activeBuffIds: [], teammateDriveDiscSetIds: [], manualStats: [], manualEffects: [], runtimeInputs: {} },
      damage: {
        mode: "single",
        agentLevel: 60,
        target: {
          defense: 952.8,
          levelCoefficient: 794,
          stunMultiplierPercent: 150,
          resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
        },
        events: [
          {
            id: "direct-1",
            kind: "direct",
            damageElement: "ice",
            skillMultiplier: 1000,
            count: 1,
            stunned: true,
            critMode: "expected",
          },
        ],
      },
    })
    // Run analysis synchronously for deterministic UI assertions
    await store.recalculate(catalog, {
      agentId: "ellen_joe",
      agentLevel: 60,
      coreSkillLevel: "F",
      cinemaLevel: 0,
      potentialLevel: 0,
      wEngineId: wEngine.id,
      wEngineLevel: 60,
      wEngineModificationLevel: 1,
      driveDiscs: [],
      combatBuffs: { activeBuffIds: [], teammateDriveDiscSetIds: [], manualStats: [], manualEffects: [], runtimeInputs: {} },
      damage: {
        mode: "single",
        agentLevel: 60,
        target: {
          defense: 952.8,
          levelCoefficient: 794,
          stunMultiplierPercent: 150,
          resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
        },
        events: [
          {
            id: "direct-1",
            kind: "direct",
            damageElement: "ice",
            skillMultiplier: 1000,
            count: 1,
            stunned: true,
            critMode: "expected",
          },
        ],
      },
    }, { immediateAnalysis: true, persist: false })
    await new Promise(resolve => setTimeout(resolve, 20))

    const wrapper = mount(CustomPanelWorkbenchColumn, {
      props: {
        catalog,
        meta,
        selectedAgent: agent,
        driveDiscSets: catalog.driveDiscSets,
        canImportFromEquipped: false,
        luminescenceParametersValid: true,
      },
    })

    expect(wrapper.find('[data-testid="custom-panel-input-card"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="custom-panel-analysis-card"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="custom-analysis-diff-list"]').exists()).toBe(true)
    expect(wrapper.text()).toContain("新增一条")
    expect(wrapper.text()).toContain("收益曲线")
    expect(wrapper.text()).toContain("主词条替换")

    const beforeDamage = Number(store.result?.damage?.finalDamage ?? 0)
    const atkInput = wrapper.find('[data-testid="custom-stat-atk"] input')
    await atkInput.setValue("3500")
    await atkInput.trigger("blur")
    await new Promise(resolve => setTimeout(resolve, 20))

    expect(store.panel.atk).toBe(3500)
    expect(Number(store.result?.damage?.finalDamage ?? 0)).toBeGreaterThan(beforeDamage)
    wrapper.unmount()
  })

  it("shows read-only derived Sheer Force for rupture agent and Laceration DMG for armorer agent", async () => {
    const yixuan = catalog.agentsMap.get("yixuan")
    const claret = catalog.agentsMap.get("claret")
    const store = useCustomPanelStore()

    await store.loadForContext("default", "yixuan", catalog, {
      agentId: "yixuan",
      agentLevel: 60,
      coreSkillLevel: "F",
      wEngineId: catalog.wEngines.find((w: any) => w.specialty === "rupture").id,
      wEngineModificationLevel: 1,
      driveDiscs: [],
      combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
      damage: { mode: "single", agentLevel: 60, events: [{ id: "s1", kind: "sheer", damageElement: "ether", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected" }] },
    })

    const wRupture = mount(CustomPanelWorkbenchColumn, {
      props: {
        catalog,
        meta,
        selectedAgent: yixuan,
        driveDiscSets: catalog.driveDiscSets,
        canImportFromEquipped: false,
        luminescenceParametersValid: true,
      },
    })
    expect(wRupture.find('[data-testid="custom-sheer-force-readonly"]').exists()).toBe(true)
    expect(wRupture.find('[data-testid="custom-stat-lacerationDmg"]').exists()).toBe(false)
    wRupture.unmount()

    await store.loadForContext("default", "claret", catalog, {
      agentId: "claret",
      agentLevel: 60,
      coreSkillLevel: "F",
      wEngineId: catalog.wEngines.find((w: any) => w.specialty === "armorer").id,
      wEngineModificationLevel: 1,
      driveDiscs: [],
      combatBuffs: { activeBuffIds: [], runtimeInputs: {} },
      damage: { mode: "single", agentLevel: 60, events: [{ id: "s1", kind: "sharp", damageElement: "fire", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected" }] },
    })
    const wArmorer = mount(CustomPanelWorkbenchColumn, {
      props: {
        catalog,
        meta,
        selectedAgent: claret,
        driveDiscSets: catalog.driveDiscSets,
        canImportFromEquipped: false,
        luminescenceParametersValid: true,
      },
    })
    expect(wArmorer.find('[data-testid="custom-stat-lacerationDmg"]').exists()).toBe(true)
    expect(wArmorer.find('[data-testid="custom-sheer-force-readonly"]').exists()).toBe(false)
    wArmorer.unmount()
  })
})
