import { mount } from "@vue/test-utils"
import { afterEach, describe, expect, it } from "vitest"
import { nextTick } from "vue"
import OptimizerComparisonModal from "@/components/OptimizerComparisonModal.vue"

let wrappers: Array<ReturnType<typeof mount>> = []

afterEach(() => {
  for (const wrapper of wrappers) wrapper.unmount()
  wrappers = []
  document.body.innerHTML = ""
})

describe("OptimizerComparisonModal", () => {
  it("renders dynamic priority columns, manual comparison row, and emits selectRank on row click", async () => {
    const schemes = [
      {
        rank: 1,
        score: 132095,
        rankingValues: [1, 0, 1.92, 132095],
        objectiveValues: { hp: 26771, energyRegen: 1.92 },
        driveDiscs: [{ id: "d1", partition: 1, setId: "zzz_wiki_1907" }],
      },
      {
        rank: 2,
        score: 150191,
        rankingValues: [1, 0, 1.2, 150191],
        objectiveValues: { hp: 28721, energyRegen: 1.2 },
        driveDiscs: [{ id: "d2", partition: 1, setId: "zzz_wiki_1907" }],
      },
    ]

    const wrapper = mount(OptimizerComparisonModal, {
      attachTo: document.body,
      props: {
        show: true,
        schemes,
        selectedRank: 1,
        discMode: "optimized",
        objectiveMode: "priority",
        priorities: [
          { type: "reach", stat: "hp", value: 26000 },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
        agent: { id: "robin", specialty: "defense" },
        driveDiscSets: [{ id: "zzz_wiki_1907", name: { zhCN: "雪兔梦游仙境" } }],
        manualPanel: { hp: 25680, energyRegen: 1.92 },
        manualScore: 135620,
        manualSetText: "雪兔梦游仙境 4",
        hasManualDiscs: true,
      },
    })
    wrappers.push(wrapper)
    await nextTick()

    const text = document.body.textContent ?? ""
    expect(text).toContain("优化方案对比")
    expect(text).toContain("生命 26,000 → 回能最高 → 伤害最高")
    expect(text).toContain("目标最优")
    expect(text).toContain("回能低 0.72/s")
    expect(text).toContain("当前自选")
    expect(text).toContain("生命差 320")

    const row2 = document.body.querySelector<HTMLElement>('[data-testid="comparison-row-2"]')
    expect(row2).toBeTruthy()
    row2!.click()
    await nextTick()

    expect(wrapper.emitted("selectRank")).toEqual([[2]])
    expect(wrapper.emitted("update:show")).toEqual([[false]])
  })

  it("tracks each same-stat reach column independently by rule index", async () => {
    const schemes = [
      {
        rank: 1,
        score: 120000,
        rankingValues: [1, 0, 1.85, 0, 3814, 120000],
        objectiveValues: { atk: 3814, energyRegen: 1.85 },
        driveDiscs: [{ id: "d1", partition: 1, setId: "set_a" }],
      },
    ]

    const wrapper = mount(OptimizerComparisonModal, {
      attachTo: document.body,
      props: {
        show: true,
        schemes,
        selectedRank: 1,
        discMode: "optimized",
        objectiveMode: "priority",
        priorities: [
          { type: "reach", stat: "atk", value: 3500 },
          { type: "maximize", stat: "energyRegen" },
          { type: "reach", stat: "atk", value: 4000 },
          { type: "output" },
        ],
        agent: { id: "support_a", specialty: "support" },
        driveDiscSets: [{ id: "set_a", name: { zhCN: "静听嘉音" } }],
      },
    })
    wrappers.push(wrapper)
    await nextTick()

    const row = document.body.querySelector<HTMLElement>('[data-testid="comparison-row-1"]')!
    const numCells = row.querySelectorAll("td.is-num")
    // Column 0: ATK reach 3500 -> met (✓)
    expect(numCells[0].querySelector(".is-met")?.textContent).toContain("✓")
    expect(numCells[0].querySelector(".comparison-gap")).toBeNull()
    // Column 2: ATK reach 4000 -> unmet (差 186)
    expect(numCells[2].querySelector(".is-unmet")).toBeTruthy()
    expect(numCells[2].querySelector(".comparison-gap")?.textContent).toBe("差 186")
  })

  it("hides optimal badges and shows a stale warning when resultsStale is true", async () => {
    const schemes = [
      {
        rank: 1,
        score: 132095,
        objectiveValues: { hp: 26771, energyRegen: 1.92 },
        driveDiscs: [{ id: "d1", partition: 1, setId: "set_a" }],
      },
      {
        rank: 2,
        score: 150191,
        objectiveValues: { hp: 28721, energyRegen: 1.2 },
        driveDiscs: [{ id: "d2", partition: 1, setId: "set_a" }],
      },
    ]

    const wrapper = mount(OptimizerComparisonModal, {
      attachTo: document.body,
      props: {
        show: true,
        schemes,
        selectedRank: 1,
        discMode: "optimized",
        objectiveMode: "damage",
        priorities: [],
        resultsStale: true,
        agent: { id: "robin", specialty: "defense" },
        driveDiscSets: [{ id: "set_a", name: { zhCN: "雪兔梦游仙境" } }],
      },
    })
    wrappers.push(wrapper)
    await nextTick()

    const banner = document.body.querySelector('[data-testid="comparison-stale-banner"]')
    expect(banner?.textContent).toContain("设置已变更，当前为上次优化结果（请重新优化）")

    const row1Badge = document.body.querySelector('[data-testid="comparison-row-1"] .comparison-badge')?.textContent
    const row2Badge = document.body.querySelector('[data-testid="comparison-row-2"] .comparison-badge')?.textContent
    expect(row1Badge).toBe("结果已过期")
    expect(row2Badge).toBe("结果已过期")
    expect(document.body.textContent).not.toContain("背包最优")
    expect(document.body.textContent).not.toContain("目标最优")
  })

  it("shows dashes without fabricating unmet gaps when switching from damage results lacking objectiveValues", async () => {
    const schemes = [
      {
        rank: 1,
        score: 132095,
        driveDiscs: [{ id: "d1", partition: 1, setId: "set_a" }],
      },
      {
        rank: 2,
        score: 128000,
        driveDiscs: [{ id: "d2", partition: 1, setId: "set_a" }],
      },
    ]

    const wrapper = mount(OptimizerComparisonModal, {
      attachTo: document.body,
      props: {
        show: true,
        schemes,
        selectedRank: 1,
        discMode: "optimized",
        objectiveMode: "priority",
        priorities: [
          { type: "reach", stat: "atk", value: 3500 },
          { type: "reach", stat: "atk", value: 4000 },
          { type: "output" },
        ],
        resultsStale: true,
        agent: { id: "support_a", specialty: "support" },
        driveDiscSets: [{ id: "set_a", name: { zhCN: "静听嘉音" } }],
      },
    })
    wrappers.push(wrapper)
    await nextTick()

    const row1 = document.body.querySelector<HTMLElement>('[data-testid="comparison-row-1"]')!
    const numCells = row1.querySelectorAll("td.is-num")
    expect(numCells[0].textContent?.trim()).toBe("—")
    expect(numCells[1].textContent?.trim()).toBe("—")
    expect(document.body.textContent).not.toContain("差 3,500")
    expect(document.body.textContent).not.toContain("差 4,000")
    expect(document.body.textContent).not.toContain("✓")
  })

  it("disables optimal badges when cached schemes are missing rank 1 in both damage and priority modes", async () => {
    const schemes = [
      {
        rank: 2,
        score: 150191,
        rankingValues: [1, 0, 1.2, 150191],
        objectiveValues: { hp: 28721, energyRegen: 1.2 },
        driveDiscs: [{ id: "d2", partition: 1, setId: "set_a" }],
      },
      {
        rank: 3,
        score: 140000,
        rankingValues: [1, 0, 1.1, 140000],
        objectiveValues: { hp: 27000, energyRegen: 1.1 },
        driveDiscs: [{ id: "d3", partition: 1, setId: "set_a" }],
      },
    ]

    const damageWrapper = mount(OptimizerComparisonModal, {
      attachTo: document.body,
      props: {
        show: true,
        schemes,
        selectedRank: 2,
        discMode: "optimized",
        objectiveMode: "damage",
        priorities: [],
        agent: { id: "robin", specialty: "defense" },
        driveDiscSets: [{ id: "set_a", name: { zhCN: "雪兔梦游仙境" } }],
      },
    })
    wrappers.push(damageWrapper)
    await nextTick()

    const dmgRow2Badge = document.body.querySelector('[data-testid="comparison-row-2"] .comparison-badge')?.textContent
    expect(dmgRow2Badge).toBe("缺少第 1 名基准")
    expect(document.body.textContent).not.toContain("背包最优")
    damageWrapper.unmount()

    const priorityWrapper = mount(OptimizerComparisonModal, {
      attachTo: document.body,
      props: {
        show: true,
        schemes,
        selectedRank: 2,
        discMode: "optimized",
        objectiveMode: "priority",
        priorities: [
          { type: "reach", stat: "hp", value: 26000 },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
        agent: { id: "robin", specialty: "defense" },
        driveDiscSets: [{ id: "set_a", name: { zhCN: "雪兔梦游仙境" } }],
      },
    })
    wrappers.push(priorityWrapper)
    await nextTick()

    const prioRow2Badge = document.body.querySelector('[data-testid="comparison-row-2"] .comparison-badge')?.textContent
    expect(prioRow2Badge).toBe("缺少第 1 名基准")
    expect(document.body.textContent).not.toContain("目标最优")
  })
})

describe("OptimizerComparisonModal ST11/ST13 explanations", () => {
  const customPriorities = [
    { type: "maximize" as const, stat: "energyRegen" },
    { type: "reach" as const, stat: "hp", value: 26000 },
    { type: "output" as const },
  ]
  const schemes = [
    {
      rank: 1,
      score: 131000,
      rankingValues: [1.98, 0, 24261, 131000],
      objectiveValues: { hp: 24261, energyRegen: 1.98 },
      driveDiscs: [{ id: "d1", partition: 1, setId: "set_a" }],
    },
    {
      rank: 2,
      score: 140000,
      rankingValues: [1.92, 0, 26362, 140000],
      objectiveValues: { hp: 26362, energyRegen: 1.92 },
      driveDiscs: [{ id: "d2", partition: 1, setId: "set_b" }],
    },
  ]
  const agent = { id: "robin", specialty: "defense" }
  const driveDiscSets = [{ id: "set_a", name: { zhCN: "A" } }, { id: "set_b", name: { zhCN: "B" } }]

  it("explains rank-1 unmet vs rank-2 met and exposes first deciding factor on row titles", async () => {
    const wrapper = mount(OptimizerComparisonModal, {
      attachTo: document.body,
      props: {
        show: true,
        schemes,
        selectedRank: 1,
        discMode: "optimized",
        objectiveMode: "priority",
        priorities: customPriorities,
        agent,
        driveDiscSets,
      },
    })
    wrappers.push(wrapper)
    await nextTick()

    const summary = document.body.querySelector('[data-testid="comparison-unmet-summary"]')
    expect(summary).toBeTruthy()
    expect(summary!.textContent).toContain("首套")
    expect(summary!.textContent).toContain("第 2 套")
    expect(summary!.textContent).not.toContain("当前背包未达到")

    const row1Badge = document.body.querySelector('[data-testid="comparison-row-1"] .comparison-badge')
    const row2Badge = document.body.querySelector('[data-testid="comparison-row-2"] .comparison-badge')
    expect(row1Badge?.textContent).toContain("生命差")
    expect(row1Badge?.getAttribute("title")).toContain("首套")
    expect(row2Badge?.textContent).toContain("回能低")
    expect(row2Badge?.getAttribute("title")).toContain("首个差异")
    expect(row2Badge?.getAttribute("title")).toContain("已全达标")

    const row2MetCell = document.body.querySelector('[data-testid="comparison-row-2"] td.is-num .is-met')
    expect(row2MetCell?.textContent).toContain("✓")
  })

  it("scopes summary when every listed scheme fails a target and suppresses it when stale", async () => {
    const allUnmetSchemes = [
      schemes[0],
      { ...schemes[1], objectiveValues: { hp: 25900, energyRegen: 1.92 } },
    ]
    const wrapper = mount(OptimizerComparisonModal, {
      attachTo: document.body,
      props: {
        show: true,
        schemes: allUnmetSchemes,
        selectedRank: 1,
        discMode: "optimized",
        objectiveMode: "priority",
        priorities: customPriorities,
        agent,
        driveDiscSets,
      },
    })
    wrappers.push(wrapper)
    await nextTick()
    const summary = document.body.querySelector('[data-testid="comparison-unmet-summary"]')
    expect(summary?.textContent).toContain("首套")
    expect(summary?.textContent).toContain("列表中暂无全达标方案")
    expect(summary?.textContent).not.toMatch(/前\s*\d+\s*套/)
    expect(summary?.textContent).not.toContain("背包")

    await wrapper.setProps({ resultsStale: true })
    await nextTick()
    expect(document.body.querySelector('[data-testid="comparison-unmet-summary"]')).toBeNull()
    expect(document.body.querySelector('[data-testid="comparison-stale-banner"]')).toBeTruthy()
    const staleBadge = document.body.querySelector('[data-testid="comparison-row-2"] .comparison-badge')
    expect(staleBadge?.textContent).toBe("结果已过期")
    expect(staleBadge?.getAttribute("title")).not.toContain("首套")
    expect(staleBadge?.getAttribute("title")).not.toContain("参考")
  })

  it("never marks rows optimal or met when rank 1 or row target values are missing", async () => {
    const wrapper = mount(OptimizerComparisonModal, {
      attachTo: document.body,
      props: {
        show: true,
        schemes: [
          { ...schemes[0], objectiveValues: { hp: 26771 } },
          { ...schemes[1], objectiveValues: { hp: 28721 } },
        ],
        selectedRank: 1,
        discMode: "optimized",
        objectiveMode: "priority",
        priorities: customPriorities,
        agent,
        driveDiscSets,
      },
    })
    wrappers.push(wrapper)
    await nextTick()
    for (const rank of [1, 2]) {
      const badge = document.body.querySelector(`[data-testid="comparison-row-${rank}"] .comparison-badge`)
      expect(badge?.textContent).toBe("—")
      expect(badge?.textContent).not.toContain("最优")
    }
  })
})

describe("OptimizerComparisonModal selection switching", () => {
  it("moves the current marker and highlights the selected rank when switching", async () => {
    const schemes = [
      { rank: 1, score: 132095, objectiveValues: { hp: 26771, energyRegen: 1.92 }, driveDiscs: [] },
      { rank: 2, score: 150191, objectiveValues: { hp: 28721, energyRegen: 1.2 }, driveDiscs: [] },
    ]
    const wrapper = mount(OptimizerComparisonModal, {
      attachTo: document.body,
      props: {
        show: true,
        schemes,
        selectedRank: 1,
        discMode: "optimized",
        objectiveMode: "priority",
        priorities: [
          { type: "reach", stat: "hp", value: 26000 },
          { type: "maximize", stat: "energyRegen" },
          { type: "output" },
        ],
        agent: { id: "robin", specialty: "defense" },
        driveDiscSets: [],
      },
    })
    wrappers.push(wrapper)
    await nextTick()
    expect(document.body.querySelector('[data-testid="comparison-row-1"] .comparison-current-mark')?.textContent).toBe("当前")
    expect(document.body.querySelector('[data-testid="comparison-row-2"] .comparison-current-mark')).toBeNull()

    await wrapper.setProps({ selectedRank: 2 })
    await nextTick()
    expect(document.body.querySelector('[data-testid="comparison-row-1"] .comparison-current-mark')).toBeNull()
    expect(document.body.querySelector('[data-testid="comparison-row-2"] .comparison-current-mark')?.textContent).toBe("当前")
    expect(document.body.querySelector('[data-testid="comparison-row-2"]')?.classList.contains("is-active")).toBe(true)
  })
})
