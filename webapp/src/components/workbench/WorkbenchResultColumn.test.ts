import { mount, flushPromises } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it } from "vitest"
import WorkbenchResultColumn from "@/components/workbench/WorkbenchResultColumn.vue"
import { useBuildStore } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"

function mountColumn(overrides: Record<string, any> = {}) {
  const pinia = createPinia()
  setActivePinia(pinia)
  const buildStore = useBuildStore()
  buildStore.$patch({
    result: { inCombat: { panel: { hp: 1000, atk: 200, critRate: 0.5 } } },
    outOfCombat: { panel: { hp: 900, atk: 180, critRate: 0.4 } },
    error: "",
    ...(overrides.build ?? {}),
  })
  useCatalogStore().$patch({ meta: null, loading: false })
  return mount(WorkbenchResultColumn, {
    props: {
      summaryContextKey: "context",
      calculationContext: {
        result: buildStore.result, outOfCombat: buildStore.outOfCombat,
        error: buildStore.error, whiteBoxContextKey: "owner|normal|agent",
      },
      isLuminescenceScore: false,
      selectedAgent: { specialty: "attack", importantPanelStats: [] },
      selectedSkillCatalog: null,
      ...(overrides.props ?? {}),
    },
    global: { plugins: [pinia] },
  })
}

describe("WorkbenchResultColumn", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
  })

  it("orders the right column as damage summary, panel, then white box", () => {
    const wrapper = mountColumn()
    const right = wrapper.find(".workbench-right")
    expect(right.find(".workbench-summary-section").exists()).toBe(true)
    expect(right.find(".damage-panel-card").exists()).toBe(true)
    expect(right.find(".workbench-whitebox-section").exists()).toBe(true)
    const html = right.html()
    expect(html.indexOf("workbench-summary-section")).toBeLessThan(html.indexOf("damage-panel-card"))
    expect(html.indexOf("damage-panel-card")).toBeLessThan(html.indexOf("workbench-whitebox-section"))
    const headers = wrapper.findAll(".damage-panel-card thead th").map(item => item.text())
    expect(headers).toEqual(["属性", "局外", "局内"])
    wrapper.unmount()
  })

  it("toggles between full stats and important stats only when the agent defines importantPanelStats", async () => {
    const wrapper = mountColumn({
      props: {
        selectedAgent: { specialty: "attack", importantPanelStats: ["atk", "critRate"] },
      },
    })
    const fullCount = wrapper.findAll(".damage-panel-card tbody tr").length
    expect(fullCount).toBeGreaterThan(2)

    const toggle = wrapper.get("[data-testid='panel-focus-important-toggle']")
    expect(toggle.text()).toContain("只看重点")
    await toggle.trigger("click")
    expect(toggle.text()).toContain("显示全部")
    expect(wrapper.findAll(".damage-panel-card tbody th").map(th => th.text())).toEqual(["攻击力", "暴击率"])
    wrapper.unmount()
  })

  it("never borrows a normal panel when a custom calculation is empty or fails", async () => {
    const wrapper = mountColumn()
    const normal = wrapper.props("calculationContext")
    expect(wrapper.text()).toContain("200")
    for (const error of ["", "自定义计算失败"]) {
      await wrapper.setProps({ calculationContext: {
        result: null, outOfCombat: null, error, whiteBoxContextKey: "owner|custom|agent",
      } })
      expect(wrapper.text()).not.toContain("200")
      if (error) expect(wrapper.text()).toContain(error)
    }
    await wrapper.setProps({ calculationContext: normal })
    expect(wrapper.text()).toContain("200")
    wrapper.unmount()
  })

  it("shows supplied panel values without deriving deltas", () => {
    const wrapper = mountColumn()
    const rows = wrapper.findAll(".damage-panel-card tbody tr")
    const atkRow = rows.find(row => row.find("th").text() === "攻击力")
    expect(atkRow!.findAll("td").map(cell => cell.text())).toEqual(["180", "200"])
    expect(wrapper.find(".panel-stat-up").exists()).toBe(false)
    expect(wrapper.find(".panel-stat-down").exists()).toBe(false)
    wrapper.unmount()
  })

  it("renders the white box error without redundant subtitle or manual refresh button", async () => {
    const wrapper = mountColumn({ build: { error: "计算失败" } })
    const whiteboxText = wrapper.find(".workbench-whitebox-section").text()
    expect(whiteboxText).toContain("计算失败")
    expect(whiteboxText).not.toContain("随当前驱动盘方案实时刷新")
    expect(wrapper.findAll(".workbench-whitebox-section .panel-header button")).toHaveLength(0)
    await flushPromises()
    wrapper.unmount()
  })

  it("uses the luminescence title when the workbench scores team anomaly damage", () => {
    const wrapper = mountColumn({ props: { isLuminescenceScore: true } })
    expect(wrapper.find(".workbench-whitebox-section").text()).toContain("队伍异常评分白盒")
    wrapper.unmount()
  })

  it("shows concise Chinese guidance in both summary bar and white box when inline luminescence draft is invalid or core error leaks field names", () => {
    const invalidDraftWrapper = mountColumn({
      props: { isLuminescenceScore: true, luminescenceParametersValid: false },
    })
    expect(invalidDraftWrapper.find(".workbench-summary-section").text()).toContain("请先填写有效的队友初始攻击力与耀变伤害占比")
    expect(invalidDraftWrapper.find(".workbench-whitebox-section").text()).toContain("请先填写有效的队友初始攻击力与耀变伤害占比")
    invalidDraftWrapper.unmount()

    const rawErrWrapper = mountColumn({
      props: { isLuminescenceScore: true },
      build: { error: "luminescenceDamageSharePct must be between 0 and 100." },
    })
    expect(rawErrWrapper.find(".workbench-summary-section").text()).toContain("请先填写有效的队友初始攻击力与耀变伤害占比")
    expect(rawErrWrapper.find(".workbench-whitebox-section").text()).toContain("请先填写有效的队友初始攻击力与耀变伤害占比")
    expect(rawErrWrapper.text()).not.toContain("luminescenceDamageSharePct")
    rawErrWrapper.unmount()
  })
})
