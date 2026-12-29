import { mount } from "@vue/test-utils"
import { NSelect } from "naive-ui"
import { describe, expect, it } from "vitest"
import { validateMaintenanceItem } from "@core/maintenanceValidation.js"
import AgentEditor from "./AgentEditor.vue"
import { prepareDraft } from "../maintenance-model"
import agentsJson from "../../../../../data/agents.json"
import agentSkillsJson from "../../../../../data/agent_skills.json"
import combatBuffsJson from "../../../../../data/combat_buffs.json"
import statRulesJson from "../../../../../data/stat_rules.json"

function makeCatalog(pools: Record<string, string[]> | null = structuredClone(statRulesJson.driveDisc.mainStatPools)) {
  return {
    agents: agentsJson,
    agentSkills: agentSkillsJson,
    combatBuffs: combatBuffsJson,
    meta: pools === null ? {} : { statRules: { ...statRulesJson, driveDisc: { ...statRulesJson.driveDisc, mainStatPools: pools } } },
  }
}

function makeModel(mainStatLimits: Record<string, string[]> = { "4": ["critRate"], "5": ["penRatio"], "6": ["anomalyMastery"] }) {
  const base = structuredClone(agentsJson.agents.find(item => item.id === "ellen_joe")!)
  return { ...base, preferredDriveDiscs: { ...base.preferredDriveDiscs, mainStatLimits: structuredClone(mainStatLimits) } }
}

function slotSelect(wrapper: any, slot: number) {
  const row = wrapper.findAll(".maintenance-field").find((item: any) => item.find("span").text().trim() === `${slot} 号位主属性`)
  expect(row, `${slot} 号位主属性 field`).toBeTruthy()
  return row!.findComponent(NSelect)
}

function optionValues(wrapper: any, slot: number) {
  return (slotSelect(wrapper, slot).props("options") as any[]).map(item => item.value)
}

function optionLabels(wrapper: any, slot: number) {
  return (slotSelect(wrapper, slot).props("options") as any[]).map(item => item.label)
}

const expectedDisplayValues: Record<number, string[]> = {
  4: ["critRate", "critDmg", "anomalyProficiency", "atkPct", "hpPct", "defPct"],
  5: ["physicalDmg", "fireDmg", "iceDmg", "electricDmg", "etherDmg", "windDmg", "penRatio", "atkPct", "hpPct", "defPct"],
  6: ["anomalyMastery", "energyRegen", "impact", "atkPct", "hpPct", "defPct"],
}
const expectedDisplayLabels: Record<number, string[]> = {
  4: ["暴击率", "暴击伤害", "异常精通", "攻击力%", "生命值%", "防御力%"],
  5: ["物理伤害%", "火属性伤害%", "冰属性伤害%", "电属性伤害%", "以太伤害%", "风属性伤害%", "穿透率", "攻击力%", "生命值%", "防御力%"],
  6: ["异常掌控", "能量自动回复", "冲击力", "攻击力%", "生命值%", "防御力%"],
}

describe("AgentEditor main-stat pool options (R11)", () => {
  it("keeps the current 6/10/6 display order and Chinese labels from one global order while pools differ", () => {
    const wrapper = mount(AgentEditor, { props: { model: makeModel(), catalog: makeCatalog() } })
    try {
      for (const slot of [4, 5, 6]) {
        expect(optionValues(wrapper, slot)).toEqual(expectedDisplayValues[slot])
        expect(optionLabels(wrapper, slot)).toEqual(expectedDisplayLabels[slot])
        expect(slotSelect(wrapper, slot).props("disabled")).toBe(false)
        expect(slotSelect(wrapper, slot).props("placeholder")).toBe("不限")
      }
      expect(wrapper.find('[data-testid="main-stat-pool-notice"]').exists()).toBe(false)
    } finally {
      wrapper.unmount()
    }
  })

  it("uses legal pool values as options without re-offering removed selected values or raw codes", async () => {
    const model = makeModel({ "4": [], "5": [], "6": ["anomalyMastery"] })
    const wrapper = mount(AgentEditor, { props: { model, catalog: makeCatalog() } })
    try {
      const reorderedPools = structuredClone(statRulesJson.driveDisc.mainStatPools)
      reorderedPools["4"] = [...reorderedPools["4"]].reverse()
      await wrapper.setProps({
        model: makeModel({ "4": ["atkPct", "critRate"], "5": ["penRatio"], "6": [] }),
        catalog: makeCatalog(reorderedPools),
      })
      expect(optionValues(wrapper, 4)).toEqual(expectedDisplayValues[4])
      expect(wrapper.props("model").preferredDriveDiscs.mainStatLimits).toEqual({ "4": ["atkPct", "critRate"], "5": ["penRatio"], "6": [] })

      const changedPools = structuredClone(statRulesJson.driveDisc.mainStatPools)
      changedPools["4"] = [...changedPools["4"], "penFlat", "penRatio"]
      changedPools["5"] = changedPools["5"].filter(stat => stat !== "electricDmg")
      changedPools["6"] = changedPools["6"].filter(stat => stat !== "anomalyMastery")
      await wrapper.setProps({ model, catalog: makeCatalog(changedPools) })

      expect(optionValues(wrapper, 4)).toEqual(["critRate", "critDmg", "anomalyProficiency", "penRatio", "penFlat", "atkPct", "hpPct", "defPct"])
      expect(optionLabels(wrapper, 4)).toEqual(["暴击率", "暴击伤害", "异常精通", "穿透率", "穿透值", "攻击力%", "生命值%", "防御力%"])
      expect(optionLabels(wrapper, 4)).not.toContain("penFlat")

      const expectedSlot5 = expectedDisplayValues[5].filter(stat => stat !== "electricDmg")
      expect(optionValues(wrapper, 5)).toEqual(expectedSlot5)
      expect(optionLabels(wrapper, 5)).not.toContain("电属性伤害%")
      expect(optionLabels(wrapper, 5)).not.toContain("electricDmg")
      for (const label of ["物理伤害%", "火属性伤害%", "冰属性伤害%", "以太伤害%", "风属性伤害%"]) {
        expect(optionLabels(wrapper, 5)).toContain(label)
      }

      expect(optionValues(wrapper, 6)).toEqual(["energyRegen", "impact", "atkPct", "hpPct", "defPct"])
      expect(optionValues(wrapper, 6)).not.toContain("anomalyMastery")
      expect(model.preferredDriveDiscs.mainStatLimits["6"]).toEqual(["anomalyMastery"])
      const fallbackOption = slotSelect(wrapper, 6).props("fallbackOption") as (value: string) => { label: string, value: string }
      expect(fallbackOption("anomalyMastery").label).toBe("异常掌控")
      const unknownFallback = fallbackOption("mystery_raw_code_9")
      expect(unknownFallback.label).toBeTruthy()
      expect(unknownFallback.label).not.toContain("mystery_raw_code_9")

      await wrapper.setProps({ model: makeModel({ "4": [], "5": [], "6": [] }), catalog: makeCatalog() })
      for (const slot of [4, 5, 6]) expect(optionValues(wrapper, slot)).toEqual(expectedDisplayValues[slot])
    } finally {
      wrapper.unmount()
    }
  })

  it("is read-only with empty options and Chinese fallback labels when pools are not ready", async () => {
    const model = makeModel({ "4": ["critRate"], "5": ["penRatio"], "6": ["anomalyMastery"] })
    const snapshot = JSON.stringify(model)
    const wrapper = mount(AgentEditor, { props: { model, catalog: makeCatalog(null) } })
    try {
      const notice = wrapper.find('[data-testid="main-stat-pool-notice"]')
      expect(notice.exists()).toBe(true)
      expect(notice.text()).toContain("主属性列表暂不可用")
      expect(notice.text()).not.toContain("anomalyMastery")
      const retryButton = wrapper.find('[data-testid="main-stat-pool-retry"]')
      expect(retryButton.text()).toBe("重新加载")
      for (const [slot, label] of [[4, "暴击率"], [5, "穿透率"], [6, "异常掌控"]] as const) {
        const select = slotSelect(wrapper, slot)
        expect(select.props("disabled")).toBe(true)
        expect(optionValues(wrapper, slot)).toEqual([])
        const fallback = select.props("fallbackOption") as (value: string) => { label: string }
        expect(fallback(model.preferredDriveDiscs.mainStatLimits[String(slot)][0]).label).toBe(label)
      }
      expect(JSON.stringify(model)).toBe(snapshot)

      await retryButton.trigger("click")
      expect(wrapper.emitted("retryCatalog")).toHaveLength(1)
      const done = wrapper.emitted("retryCatalog")![0][0] as (message?: string) => void
      done("主属性列表重新加载失败，请稍后再试")
      await wrapper.vm.$nextTick()
      expect(notice.text()).toContain("主属性列表重新加载失败，请稍后再试")
      expect(JSON.stringify(model)).toBe(snapshot)
    } finally {
      wrapper.unmount()
    }
  })
})

describe("AgentEditor invalid mainStatLimits container recovery", () => {
  const validationContext = { statRules: statRulesJson, driveDiscSets: [], agentSkills: agentSkillsJson.agentSkills }

  it.each([["abc"], [42], [[]]])("shows a Chinese format notice and repairs %j through NSelect updates without losing other fields", async badContainer => {
    const source = structuredClone(agentsJson.agents.find(item => item.id === "ellen_joe")!)
    source.preferredDriveDiscs = {
      defaultSetIds: [],
      defaultTwoPieceSetIds: ["woodpecker_electro"],
      defaultFourPieceBuffRuntimeInputs: {},
      mainStatLimits: badContainer,
    }
    const model = prepareDraft("agents", source)
    const snapshotOnOpen = JSON.stringify(model)
    const wrapper = mount(AgentEditor, { props: { model, catalog: makeCatalog() } })
    try {
      expect(JSON.stringify(model)).toBe(snapshotOnOpen)
      const formatNotice = wrapper.find('[data-testid="main-stat-format-error"]')
      expect(formatNotice.exists()).toBe(true)
      expect(formatNotice.text()).toBe("推荐主属性格式有误，请重新选择")
      expect(validateMaintenanceItem("agents", JSON.parse(JSON.stringify(model)), validationContext).ok).toBe(false)

      slotSelect(wrapper, 4).vm.$emit("update:value", [])
      await wrapper.vm.$nextTick()
      expect(model.preferredDriveDiscs.mainStatLimits).toEqual({ "4": [], "5": [], "6": [] })
      expect(validateMaintenanceItem("agents", JSON.parse(JSON.stringify(model)), validationContext)).toEqual({ ok: true, errors: [] })

      slotSelect(wrapper, 5).vm.$emit("update:value", ["penRatio"])
      await wrapper.vm.$nextTick()
      expect(model.preferredDriveDiscs.mainStatLimits).toEqual({ "4": [], "5": ["penRatio"], "6": [] })
      expect(model.preferredDriveDiscs.defaultTwoPieceSetIds).toEqual(["woodpecker_electro"])
      expect(model.name).toEqual(source.name)
      expect(wrapper.find('[data-testid="main-stat-format-error"]').exists()).toBe(false)
      expect(validateMaintenanceItem("agents", JSON.parse(JSON.stringify(model)), validationContext)).toEqual({ ok: true, errors: [] })
    } finally {
      wrapper.unmount()
    }
  })
})
