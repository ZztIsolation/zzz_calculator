import { flushPromises, mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import DriveDiscAnalysisModal from "@/components/DriveDiscAnalysisModal.vue"
import {
  analyzeDriveDiscStatDiffs,
  analyzeDriveDiscStatGains,
  analyzeDriveDiscSubstats,
} from "@core/driveDiscAnalysis-core.js"

const oocState = vi.hoisted(() => ({ panel: {} as Record<string, number> }))

vi.mock("@core/calculator-core.js", () => ({
  calculateOutOfCombatPanel: vi.fn(() => ({ panel: oocState.panel })),
}))

vi.mock("@core/driveDiscAnalysis-core.js", () => ({
  analyzeDriveDiscStatDiffs: vi.fn(() => ({
    baseline: { finalDamage: 1000 },
    substatDiffs: [{
      stat: "critRate",
      mode: "pct",
      currentValue: 4.8,
      currentRolls: 2,
      step: 2.4,
      addedValue: 2.4,
      absoluteDiff: 120.75,
      relativeDiff: 0.12,
    }],
    substatReplacements: [
      {
        stat: "critRate",
        mode: "pct",
        removedValue: 2.4,
        candidates: [{
          stat: "critDmg",
          mode: "pct",
          addedValue: 4.8,
          absoluteDiff: -40,
          relativeDiff: -0.04,
        }],
      },
      {
        stat: "atkFlat",
        mode: "flat",
        removedValue: 19,
        candidates: [{
          stat: "defPct",
          mode: "pct",
          addedValue: 4.8,
          absoluteDiff: 95.4,
          relativeDiff: 0.0954,
        }],
      },
      {
        stat: "atkPct",
        mode: "pct",
        removedValue: 3,
        candidates: [{
          stat: "critRate",
          mode: "pct",
          addedValue: 2.4,
          absoluteDiff: 80.25,
          relativeDiff: 0.08,
        }],
      },
    ],
    mainStatDiffsBySlot: {
      "4": {
        slot: 4,
        source: "preferredDriveDiscs",
        current: { stat: "critRate", mode: "pct", value: 24 },
        candidates: [{
          stat: "critDmg",
          mode: "pct",
          value: 48,
          absoluteDiff: 60.5,
          relativeDiff: 0.06,
        }],
      },
    },
  })),
  analyzeDriveDiscSubstats: vi.fn(() => ({
    driveDiscCount: 6,
    totalEffectiveRolls: 5,
    stats: [
      {
        stat: "critRate",
        mode: "pct",
        value: 4.8,
        step: 2.4,
        effectiveRolls: 2,
        occurrenceCount: 1,
      },
      {
        stat: "atkFlat",
        mode: "flat",
        value: 38,
        step: 19,
        effectiveRolls: 2,
        occurrenceCount: 2,
      },
    ],
  })),
  analyzeDriveDiscStatGains: vi.fn(() => ({
    maxRolls: 10,
    baseline: { finalDamage: 1000 },
    stats: [
      {
        stat: "critRate",
        mode: "pct",
        step: 2.4,
        points: [
          { rolls: 1, addedValue: 2.4, finalDamage: 1100, absoluteGain: 100.75, relativeGain: 0.1 },
          { rolls: 2, addedValue: 4.8, finalDamage: 1175, absoluteGain: 175, relativeGain: 0.175 },
        ],
      },
      {
        stat: "defPct",
        mode: "pct",
        step: 4.8,
        points: [
          { rolls: 1, addedValue: 4.8, finalDamage: 1050, absoluteGain: 50, relativeGain: 0.05 },
          { rolls: 2, addedValue: 9.6, finalDamage: 1098, absoluteGain: 98, relativeGain: 0.098 },
        ],
      },
    ],
  })),
}))

vi.mock("naive-ui", () => ({
  NButton: {
    props: ["disabled", "type", "size"],
    emits: ["click"],
    template: "<button :disabled=\"disabled\" @click=\"$emit('click', $event)\"><slot name=\"icon\" /><slot /></button>",
  },
  NModal: {
    props: ["show"],
    emits: ["update:show"],
    template: "<section v-if=\"show\"><slot /></section>",
  },
}))

const input = {
  driveDiscs: Array.from({ length: 6 }, (_, index) => ({
    id: `disc-${index + 1}`,
    partition: index + 1,
    mainStat: { stat: "atkPct", value: 30 },
    subStats: [],
  })),
}

const meta = {
  statRules: {
    statDisplay: {
      atkPct: { label: "攻击力%" },
      critRate: { label: "暴击率" },
      critDmg: { label: "暴击伤害" },
    },
  },
}

function mountModal() {
  return mount(DriveDiscAnalysisModal, {
    props: {
      show: true,
      catalog: {},
      meta,
      input,
    },
  })
}

describe("DriveDiscAnalysisModal", () => {
  it("renders streamlined diff, substat, and gain views without redundant columns or helper copy", async () => {
    const wrapper = mountModal()
    await flushPromises()

    expect(wrapper.text()).toContain("副词条差异计算")
    expect(wrapper.text()).toContain("已有副词条替换参考")
    expect(wrapper.text()).toContain("主词条差异计算")
    expect(wrapper.text()).toContain("当前词条数")
    expect(wrapper.text()).not.toContain("当前值")
    expect(wrapper.text()).not.toContain("单词条值")
    expect(wrapper.text()).not.toContain("悬停或聚焦查看数值")
    expect(wrapper.text()).not.toContain("角色优先配置")
    expect(wrapper.text()).not.toContain("候选数值")
    expect(wrapper.find("[data-testid='substat-gain-bars'] figcaption").exists()).toBe(false)
    expect(wrapper.text()).toContain("+121")
    expect(wrapper.text()).not.toContain("+120.75")
    expect(wrapper.find(".analysis-context").exists()).toBe(false)
    expect(wrapper.findAll(".analysis-summary-grid")).toHaveLength(0)
    expect(wrapper.text()).not.toContain("刷新")

    // 替换参考只保留正收益、按收益降序且补全同名属性区分
    const replacementSection = wrapper.findAll(".analysis-section")[1]!
    const replacementTableRows = replacementSection.findAll("tbody tr")
    expect(replacementTableRows).toHaveLength(2)
    expect(replacementTableRows[0]!.text()).toContain("攻击力（固定）")
    expect(replacementTableRows[0]!.text()).toContain("防御力%")
    expect(replacementTableRows[0]!.text()).toContain("+9.540%")
    expect(replacementTableRows[1]!.text()).toContain("攻击力%")
    expect(replacementTableRows[1]!.text()).toContain("暴击率")
    expect(replacementSection.text()).not.toContain("-4.000%")

    const buttons = wrapper.findAll("button")
    await buttons.find(button => button.text().includes("当前副词条"))?.trigger("click")

    expect(wrapper.text()).toContain("当前词条数")
    expect(wrapper.text()).toContain("累计数值")
    expect(wrapper.text()).toContain("出现次数")
    expect(wrapper.text()).toContain("攻击力（固定）")
    expect(wrapper.text()).not.toContain("单词条值")
    expect(wrapper.findAll(".analysis-summary-grid")).toHaveLength(0)

    await buttons.find(button => button.text().includes("收益曲线"))?.trigger("click")

    expect(wrapper.text()).toContain("累计提升")
    expect(wrapper.text()).toContain("防御力%")
    expect(wrapper.text()).not.toContain("下一条累计提升")
    expect(wrapper.text()).not.toContain("单词条值")
    expect(wrapper.text()).not.toContain("1 词条伤害\n")
    expect(wrapper.findAll(".analysis-bar-list")).toHaveLength(0)
    expect(wrapper.findAll(".analysis-summary-grid")).toHaveLength(0)

    await wrapper.findAll("button").find(button => button.text().includes("边际收益"))?.trigger("click")

    expect(wrapper.text()).toContain("第1条边际收益")
  })

  it("ranks substat gains as bars and displays percentage values on every row", async () => {
    vi.mocked(analyzeDriveDiscStatDiffs).mockReturnValueOnce({
      ...vi.mocked(analyzeDriveDiscStatDiffs).getMockImplementation()!(),
      substatDiffs: [
        { stat: "atkPct", mode: "pct", currentValue: 3, currentRolls: 1, addedValue: 3, absoluteDiff: 30, relativeDiff: 0.03 },
        { stat: "critDmg", mode: "pct", currentValue: 4.8, currentRolls: 1, addedValue: 4.8, absoluteDiff: 150, relativeDiff: 0.15 },
        { stat: "critRate", mode: "pct", currentValue: 4.8, currentRolls: 2, addedValue: 2.4, absoluteDiff: -5, relativeDiff: -0.005 },
        { stat: "atkFlat", mode: "flat", currentValue: 19, currentRolls: 1, addedValue: 19, absoluteDiff: 10, relativeDiff: 0.01 },
      ],
    } as any)
    const wrapper = mountModal()
    await flushPromises()

    const rows = wrapper.findAll("[data-testid='substat-gain-bars'] .gain-bar-row")
    expect(rows.map(row => row.get(".gain-bar-name").text())).toEqual(["暴击伤害", "攻击力%", "攻击力（固定）", "暴击率"])
    expect(rows.map(row => row.get(".gain-bar-value").text())).toEqual(["+15.000%", "+3.000%", "+1.000%", "-0.500%"])
    expect(rows.map(row => row.classes().includes("is-best"))).toEqual([true, false, false, false])
    const widths = rows.map(row => parseFloat((row.get(".gain-bar-fill").element as HTMLElement).style.width))
    expect(widths[0]).toBeCloseTo(100, 5)
    expect(widths[1]).toBeCloseTo(20, 5)
    expect(widths[2]).toBeCloseTo((0.01 / 0.15) * 100, 5)
    expect(widths[3]).toBe(0)
    expect(rows[0]!.attributes("aria-label")).toBe("暴击伤害：伤害 +150（+15.000%）")
    expect(rows[0]!.attributes("tabindex")).toBe("0")
    // 精确数值与当前词条数仍保留在下方表格
    const tableRows = wrapper.findAll(".analysis-table tbody tr")
    expect(tableRows[0]!.findAll("td")[1]!.text()).toBe("1")
    expect(tableRows[3]!.findAll("td")[1]!.text()).toBe("2")
  })

  it("defaults to current last-roll positive gain and toggles cleanly to next-roll gain", async () => {
    vi.mocked(analyzeDriveDiscStatDiffs).mockReturnValueOnce({
      ...vi.mocked(analyzeDriveDiscStatDiffs).getMockImplementation()!(),
      substatDiffs: [
        {
          stat: "atkPct",
          mode: "pct",
          currentValue: 0,
          currentRolls: 0,
          addedValue: 3,
          absoluteDiff: 110,
          relativeDiff: 0.011,
          hasLastRoll: false,
          lastRollAbsoluteDiff: null,
          lastRollRelativeDiff: null,
        },
        {
          stat: "critDmg",
          mode: "pct",
          currentValue: 19.2,
          currentRolls: 4,
          addedValue: 4.8,
          absoluteDiff: 95,
          relativeDiff: 0.0095,
          hasLastRoll: true,
          lastRollAbsoluteDiff: 113,
          lastRollRelativeDiff: 0.0114,
        },
        {
          stat: "critRate",
          mode: "pct",
          currentValue: 28.8,
          currentRolls: 12,
          addedValue: 2.4,
          absoluteDiff: 0,
          relativeDiff: 0,
          hasLastRoll: true,
          lastRollAbsoluteDiff: 162,
          lastRollRelativeDiff: 0.0164,
        },
      ],
    } as any)

    const wrapper = mountModal()
    await flushPromises()

    // 默认显示“当前最后一条”：所有条形都直接展示百分比，未装备的攻击力%不出现在当前最后一条条形图中
    const lastRows = wrapper.findAll("[data-testid='substat-gain-bars'] .gain-bar-row")
    expect(lastRows.map(row => row.get(".gain-bar-name").text())).toEqual(["暴击率", "暴击伤害"])
    expect(lastRows.map(row => row.get(".gain-bar-value").text())).toEqual(["+1.640%", "+1.140%"])
    expect(lastRows[0]!.classes()).toContain("is-best")

    // 表格同时展示当前词条数、当前最后一条与新增一条（全部正向，不用负号），0 条的攻击力%最后一条列显示 -
    const tableText = wrapper.find(".analysis-table").text()
    expect(tableText).toContain("12")
    expect(tableText).toContain("+1.640%")
    expect(tableText).toContain("+1.100%")
    expect(tableText).not.toContain("-1.640%")

    // 切换到“新增一条”：按 +1 排序，攻击力% 排第一且明确带 %
    await wrapper.findAll("[data-testid='substat-diff-mode-toggle'] button")
      .find(button => button.text() === "新增一条")
      ?.trigger("click")

    const nextRows = wrapper.findAll("[data-testid='substat-gain-bars'] .gain-bar-row")
    expect(nextRows.map(row => row.get(".gain-bar-name").text())).toEqual(["攻击力%", "暴击伤害", "暴击率"])
    expect(nextRows.map(row => row.get(".gain-bar-value").text())).toEqual(["+1.100%", "+0.950%", "0%"])
  })

  it("keeps automatic analysis refresh when the input changes", async () => {
    const wrapper = mountModal()
    await flushPromises()
    const initialCalls = analyzeDriveDiscStatDiffs.mock.calls.length

    await wrapper.setProps({ input: { ...input, driveDiscs: [...input.driveDiscs] } })
    await flushPromises()

    expect(analyzeDriveDiscStatDiffs.mock.calls.length).toBeGreaterThan(initialCalls)
    expect(analyzeDriveDiscSubstats).toHaveBeenCalled()
    expect(analyzeDriveDiscStatGains).toHaveBeenCalled()
  })
})

describe("DriveDiscAnalysisModal ST12/ST13 goal guidance", () => {
  const driveDiscCatalog = {
    statRules: {
      driveDisc: {
        mainStatPools: {
          1: ["hpFlat"],
          2: ["atkFlat"],
          3: ["defFlat"],
          4: ["hpPct", "atkPct", "critRate"],
          5: ["hpPct", "atkPct", "penRatio"],
          6: ["energyRegen", "impact"],
        },
        subStatPool: ["hpFlat", "atkPct", "critRate", "penFlat"],
        sRankMaxMainStat: { penRatio: 24, energyRegen: 60 },
      },
      statDisplay: {},
    },
    driveDiscSets: [
      { id: "puffer_electro", name: { zhCN: "河豚电音" }, twoPiece: { effects: [{ type: "fixed", stat: "penRatio", value: 8 }] } },
    ],
  }
  const goalMeta = { statRules: { statDisplay: { penRatio: { label: "穿透率" }, penFlat: { label: "穿透值" } } } }

  it("shows actual penRatio gap with legal slot-5 and equipment advice, never penFlat", async () => {
    oocState.panel = { penRatio: 0.704, hp: 24000 }
    const wrapper = mount(DriveDiscAnalysisModal, {
      props: {
        show: true,
        catalog: driveDiscCatalog,
        meta: goalMeta,
        input: {
          ...input,
          driveDiscs: [
            ...input.driveDiscs.filter(d => d.partition !== 5),
            { id: "slot5", partition: 5, mainStat: { stat: "atkPct", value: 30 }, subStats: [] },
          ],
        },
        objectiveMode: "priority",
        optimizationPriorities: [
          { type: "reach", stat: "penRatio", value: 72 },
          { type: "output" },
        ],
        agent: { id: "custom_agent", specialty: "support" },
      },
    })
    await flushPromises()

    const row = wrapper.get("[data-testid='analysis-goal-progress'] tbody tr")
    expect(row.text()).toContain("72%")
    expect(row.text()).toContain("差 1.6%")
    expect(row.classes()).toBeTruthy()
    expect(row.findAll("td").map(td => td.attributes("data-label"))).toEqual([
      "优先级", "属性", "当前局外值", "推荐/设定目标", "状态与差距", "参考方向",
    ])
    const guidance = row.findAll("td").at(-1)!.text()
    expect(guidance).not.toContain("还差")
    expect(guidance).toContain("5 号位穿透率")
    expect(guidance).not.toContain("4 号位穿透率")
    expect(guidance).toContain("河豚电音")
    expect(guidance).toContain("穿透值")
    expect(guidance).not.toContain("4/5/6 号位")
    wrapper.unmount()
  })

  it("does not repeat equipped slot-5 penRatio main or claim mechanism full at Rina default 72%", async () => {
    oocState.panel = { penRatio: 0.72 }
    const wrapper = mount(DriveDiscAnalysisModal, {
      props: {
        show: true,
        catalog: driveDiscCatalog,
        meta: goalMeta,
        input: {
          ...input,
          driveDiscs: [
            ...input.driveDiscs.filter(d => d.partition !== 5),
            { id: "slot5", partition: 5, mainStat: { stat: "penRatio", value: 24 }, subStats: [] },
          ],
        },
        objectiveMode: "priority",
        optimizationPriorities: [{ type: "reach", stat: "penRatio", value: 72 }],
        agent: { id: "rina", specialty: "support" },
      },
    })
    await flushPromises()
    const row = wrapper.get("[data-testid='analysis-goal-progress'] tbody tr")
    expect(row.text()).toContain("已达标 ✓")
    expect(row.text()).toContain("72%")
    expect(row.text()).not.toContain("机制已满")
    wrapper.unmount()

    oocState.panel = { penRatio: 0.5 }
    const unmetWrapper = mount(DriveDiscAnalysisModal, {
      props: {
        show: true,
        catalog: driveDiscCatalog,
        meta: goalMeta,
        input: {
          ...input,
          driveDiscs: [
            ...input.driveDiscs.filter(d => d.partition !== 5),
            { id: "slot5", partition: 5, mainStat: { stat: "penRatio", value: 24 }, subStats: [] },
          ],
        },
        objectiveMode: "priority",
        optimizationPriorities: [{ type: "reach", stat: "penRatio", value: 72 }],
        agent: { id: "rina", specialty: "support" },
      },
    })
    await flushPromises()
    const unmetGuidance = unmetWrapper.get("[data-testid='analysis-goal-progress'] tbody tr").findAll("td").at(-1)!.text()
    expect(unmetGuidance).not.toContain("可换 5 号位穿透率")
    expect(unmetGuidance).toContain("河豚电音")
    unmetWrapper.unmount()
  })
})
