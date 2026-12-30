import path from "node:path"
import { fileURLToPath } from "node:url"
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { loadCalculatorContext } from "../../../../backend/calculator.js"
import { buildMeta } from "@core/calculator-core.js"
import { useCustomPanelStore } from "@/stores/custom-panel"
import CustomPanelInputCard from "./CustomPanelInputCard.vue"

const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../.."))
const meta = buildMeta(catalog)
const agent = catalog.agents.find((item: any) => item.id === "ellen_joe") ?? catalog.agents[0]
const wEngine = catalog.wEngines.find((item: any) => item.specialty === agent.specialty) ?? catalog.wEngines[0]

function sampleSharedInput() {
  return {
    agentId: agent.id,
    agentLevel: 60,
    coreSkillLevel: "F",
    cinemaLevel: 0,
    potentialLevel: 0,
    wEngineId: wEngine.id,
    wEngineLevel: 60,
    wEngineModificationLevel: 1,
    driveDiscs: [],
    combatBuffs: {
      activeBuffIds: [],
      teammateDriveDiscSetIds: [],
      manualStats: [],
      manualEffects: [],
      runtimeInputs: {},
      wEngineTeamModificationLevels: {},
    },
    damage: {
      mode: "single",
      agentLevel: 60,
      target: {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
      },
      events: [{ id: "direct-1", kind: "direct", damageElement: "ice", skillMultiplier: 1000, count: 1, stunned: true, critMode: "expected" }],
    },
  }
}

describe("CustomPanelInputCard", () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    setActivePinia(createPinia())
  })

  it("displays rounded panel precision while idle, reveals exact precision on focus, and does not write back on unchanged blur", async () => {
    const store = useCustomPanelStore()
    await store.loadForContext("default", agent.id, catalog, sampleSharedInput())
    store.panel = {
      ...store.panel,
      hp: 12001,
      atk: 3120,
      def: 842.6412,
      energyRegen: 2.486,
      critRate: 78.4,
    }
    const updateSpy = vi.spyOn(store, "updateStatValue")

    const wrapper = mount(CustomPanelInputCard, {
      props: {
        catalog,
        meta,
        selectedAgent: agent,
        driveDiscSets: catalog.driveDiscSets,
        canImportFromEquipped: true,
      },
      global: { stubs: { teleport: true } },
    })
    try {
      const defInput = wrapper.get('[data-testid="custom-stat-def"] input')
      const energyInput = wrapper.get('[data-testid="custom-stat-energyRegen"] input')
      expect((defInput.element as HTMLInputElement).value).toBe("842")
      expect((energyInput.element as HTMLInputElement).value).toBe("2.49")

      await defInput.trigger("focus")
      expect((defInput.element as HTMLInputElement).value).toBe("842.6412")
      await defInput.trigger("blur")
      expect((defInput.element as HTMLInputElement).value).toBe("842")
      expect(store.panel.def).toBe(842.6412)
      await energyInput.trigger("focus")
      expect((energyInput.element as HTMLInputElement).value).toBe("2.486")
      await energyInput.trigger("blur")
      expect((energyInput.element as HTMLInputElement).value).toBe("2.49")
      expect(store.panel.energyRegen).toBe(2.486)
      expect(updateSpy).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
    }
  })

  it("groups combat-effect 2pc sets above stat-only 2pc sets, updates hints, and supports reset/undo", async () => {
    const store = useCustomPanelStore()
    await store.loadForContext("default", agent.id, catalog, sampleSharedInput())
    const wrapper = mount(CustomPanelInputCard, {
      props: {
        catalog,
        meta,
        selectedAgent: agent,
        driveDiscSets: catalog.driveDiscSets,
        canImportFromEquipped: true,
      },
      global: { stubs: { teleport: true } },
    })
    try {
      // Baseline starts with reset button disabled
      expect(wrapper.get('[data-testid="custom-panel-reset"]').attributes("disabled")).toBeDefined()

      // Open 2pc picker and verify combat group appears above stat-only group
      await wrapper.get('[data-testid="custom-set-2"]').trigger("click")
      await flushPromises()
      const groups = wrapper.findAll('[data-testid^="custom-set-group-"]')
      expect(groups.map(node => node.attributes("data-testid"))).toEqual([
        "custom-set-group-combat",
        "custom-set-group-panel",
      ])
      expect(wrapper.get('[data-testid="custom-set-group-combat"]').text()).toContain("拂晓生花")

      // Pick a combat 2pc set -> hint turns active
      await wrapper.get('[data-testid="custom-set-group-combat"] button.set-option').trigger("click")
      await flushPromises()
      expect(wrapper.get('[data-testid="custom-2pc-hint"]').text()).toContain("已补算局内效果")

      // Pick a stat-only 2pc set -> hint clarifies it's stat-only
      await wrapper.get('[data-testid="custom-set-2"]').trigger("click")
      await flushPromises()
      await wrapper.get('[data-testid="custom-set-group-panel"] button.set-option').trigger("click")
      await flushPromises()
      expect(wrapper.get('[data-testid="custom-2pc-hint"]').text()).toContain("纯面板")

      // Mark 4pc with customized runtime -> button reflects adjusted state
      const set4 = catalog.driveDiscSets.find((s: any) => s.id === "woodpecker_electro") ?? catalog.driveDiscSets[0]
      const firstRuleId = set4.fourPiece?.selfBuff?.effects?.[0]?.id ?? set4.fourPiece?.effects?.[0]?.id
      store.updateSets({ fourPieceSetId: set4.id })
      if (firstRuleId) {
        store.updateFourPieceRuntimeInputs({
          [`driveDisc4pc:${set4.id}.self`]: { effects: { [firstRuleId]: { enabled: false } } },
        })
        await flushPromises()
        expect(wrapper.get('[data-testid="custom-4pc-trigger-btn"]').text()).toContain("已调")
      }

      // Reset to baseline -> banner offers one-click undo that restores previous setup
      const savedTwoPiece = store.twoPieceSetId
      await wrapper.get('[data-testid="custom-panel-reset"]').trigger("click")
      await flushPromises()
      expect(store.fourPieceSetId).toBe("")
      expect(store.twoPieceSetId).toBe("")
      expect(wrapper.find('[data-testid="custom-panel-reset-banner"]').exists()).toBe(true)

      await wrapper.get('[data-testid="custom-panel-undo-reset"]').trigger("click")
      await flushPromises()
      expect(store.fourPieceSetId).toBe(set4.id)
      expect(store.twoPieceSetId).toBe(savedTwoPiece)
      expect(wrapper.find('[data-testid="custom-panel-reset-banner"]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it("handles formatted paste (commas/percent), keeps undo banner visible alongside conflict/errors, marks collapsed extra errors, and clears focus on agent switch", async () => {
    const store = useCustomPanelStore()
    await store.loadForContext("default", agent.id, catalog, sampleSharedInput())
    const wrapper = mount(CustomPanelInputCard, {
      props: {
        catalog,
        meta,
        selectedAgent: agent,
        driveDiscSets: catalog.driveDiscSets,
        canImportFromEquipped: true,
      },
      global: { stubs: { teleport: true } },
    })
    try {
      // P2-3: comma-formatted ATK and trailing % CritRate parse cleanly instead of truncating
      const atkInput = wrapper.get('[data-testid="custom-stat-atk"] input')
      await atkInput.trigger("focus")
      await atkInput.setValue("3,250")
      expect(store.panel.atk).toBe(3250)
      await atkInput.trigger("blur")
      expect((atkInput.element as HTMLInputElement).value).toBe("3250")

      const critInput = wrapper.get('[data-testid="custom-stat-critRate"] input')
      await critInput.trigger("focus")
      await critInput.setValue("78.5%")
      expect(store.panel.critRate).toBe(78.5)

      // Invalid non-numeric draft marks field as invalid until blurred
      await critInput.setValue("abc")
      expect(wrapper.get('[data-testid="custom-stat-critRate"]').classes()).toContain("is-invalid")
      await critInput.trigger("blur")
      expect(wrapper.get('[data-testid="custom-stat-critRate"]').classes()).not.toContain("is-invalid")
      expect(store.panel.critRate).toBe(78.5)

      // P1-2: reset-undo banner stays visible even when externalConflictNotice or persistError is shown
      await store.resetToBaseline()
      store.externalConflictNotice = "其他标签页已修改当前角色的自定义面板，已保留本页草稿。"
      await flushPromises()
      expect(wrapper.text()).toContain("其他标签页已修改")
      expect(wrapper.find('[data-testid="custom-panel-reset-banner"]').exists()).toBe(true)

      store.externalConflictNotice = ""
      store.persistError = "QuotaExceededError"
      await flushPromises()
      expect(wrapper.text()).toContain("QuotaExceededError")
      expect(wrapper.find('[data-testid="custom-panel-reset-banner"]').exists()).toBe(true)
      store.persistError = ""

      // P2-3: collapsed extra stats toggle highlights error count when an extra field is invalid
      store.updateStatValue("dmgBonus", -5)
      await store.recalculate(catalog, sampleSharedInput(), { persist: false })
      await flushPromises()
      const extraToggle = wrapper.get('[data-testid="custom-panel-extra-toggle"]')
      expect(extraToggle.classes()).toContain("has-error")
      expect(extraToggle.text()).toContain("异常")

      // P2-3: switching agent while an input is focused clears stale focused draft
      await atkInput.trigger("focus")
      await atkInput.setValue("9999")
      store.$patch({ agentId: "other_agent", panel: { ...store.panel, atk: 1234 } })
      await flushPromises()
      expect((atkInput.element as HTMLInputElement).value).toBe("1234")
    } finally {
      wrapper.unmount()
    }
  })
})
