import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import { NInputNumber, NSlider } from "naive-ui"
import OptimizerResultSelector from "@/components/OptimizerResultSelector.vue"
import { evaluateWorkbenchObjectiveDisplay } from "@/utils/optimizerObjectives"

const results = [
  { rank: 1, score: 1000 },
  { rank: 2, score: 978 },
  { rank: 3, score: 900 },
]
const topTenResults = Array.from({ length: 10 }, (_, index) => ({
  rank: index + 1,
  score: 1000 - index * 10,
}))

function mountSelector(modelValue = 1, resultOptions = results, stale = false) {
  return mount(OptimizerResultSelector, {
    props: {
      modelValue,
      results: resultOptions,
      stale,
    },
  })
}

describe("OptimizerResultSelector", () => {
  // 评分区分三块：标签、数值、“第 N 套 · 比例”说明
  function expectScore(wrapper: any, label: string, value: string, caption: string | null) {
    const tile = wrapper.get(".optimizer-result-score")
    expect(tile.get(".optimizer-result-metric-label").text()).toBe(label)
    expect(tile.get(".optimizer-result-score-value").text()).toBe(value)
    if (caption === null) expect(tile.find(".optimizer-result-caption").exists()).toBe(false)
    else expect(tile.get(".optimizer-result-caption").text()).toBe(caption)
  }
  it("shows the selected result relative to the best score", async () => {
    const wrapper = mountSelector()

    expectScore(wrapper, "评分", "1,000", "第 1 套 · 相对第一套 100%")

    await wrapper.setProps({ modelValue: 2 })

    expectScore(wrapper, "评分", "978", "第 2 套 · 相对第一套 97.8%")
    expect(wrapper.get("[role='progressbar']").attributes("aria-valuenow")).toBe("97.8")
  })

  it("emits ranks from the slider and rank input", async () => {
    const wrapper = mountSelector(2)

    await wrapper.getComponent(NSlider).vm.$emit("update:value", 1)
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([1])

    await wrapper.getComponent(NInputNumber).vm.$emit("update:value", 3)
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([3])
    expect(wrapper.get("[data-testid='optimizer-result-slider']").exists()).toBe(true)
    expect(wrapper.get("[data-testid='optimizer-result-rank-input']").exists()).toBe(true)
  })

  it("allows selecting the tenth result directly", async () => {
    const wrapper = mountSelector(9, topTenResults)

    await wrapper.getComponent(NSlider).vm.$emit("update:value", 10)
    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([10])

    await wrapper.setProps({ modelValue: 10 })
    expect(wrapper.get("[data-testid='optimizer-result-slider']").exists()).toBe(true)
    expect(wrapper.get("[data-testid='optimizer-result-rank-input']").exists()).toBe(true)
  })

  it("disables a single result and returns to the first rank when results shrink", async () => {
    const wrapper = mountSelector(3)

    await wrapper.setProps({ results: [
      { rank: 1, score: 1000 },
      { rank: 2, score: 978 },
    ] })

    expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([1])

    await wrapper.setProps({ modelValue: 1, results: [{ rank: 1, score: 1000 }] })
    expect(wrapper.get("[data-testid='optimizer-result-slider']").exists()).toBe(true)
    expect(wrapper.get("[data-testid='optimizer-result-rank-input']").exists()).toBe(true)
    expect(wrapper.get(".optimizer-result-caption").text()).toBe("第 1 套 · 相对第一套 100%")
  })

  it("does not render for an invalid best score", () => {
    const wrapper = mountSelector(1, [{ rank: 1, score: 0 }])

    expect(wrapper.find(".optimizer-result-selector").exists()).toBe(false)
    expect(wrapper.text()).not.toContain("NaN")
    expect(wrapper.text()).not.toContain("Infinity")
  })

  it("labels retained result scores as stale after constraints change", () => {
    const wrapper = mountSelector(2, results, true)

    expectScore(wrapper, "上次评分", "978", "第 2 套 · 相对第一套 97.8%")
    expect(wrapper.get("[role='progressbar']").classes()).toContain("is-stale")
    expect(wrapper.get("[role='progressbar']").attributes("aria-label")).toContain("上次评分")
  })

  it("formats Luminescence team optimization results as a three-decimal score with k", () => {
    const wrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 1,
        results: [{ rank: 1, score: 5134.289 }],
        scoreLabel: "队伍异常评分",
        scoreSuffix: "× k",
        scoreDigits: 3,
      },
    })

    expectScore(wrapper, "队伍异常评分", "5,134.289 × k", "第 1 套 · 相对第一套 100%")
    expect(wrapper.get("[role='progressbar']").attributes("aria-label")).toContain("队伍异常评分比例")
  })

  it("renders a manual or loadout score without a rank", () => {
    const wrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 0,
        results: [],
        currentScore: 810,
        referenceScore: 900,
        showRank: false,
        showControls: false,
      },
    })

    expectScore(wrapper, "评分", "810", "相对优化第一套 90.0%")
    expect(wrapper.text()).not.toMatch(/第 \d+ 套/)
    expect(wrapper.find(".optimizer-result-control-row").exists()).toBe(false)
    expect(wrapper.get("[role='progressbar']").attributes("aria-valuenow")).toBe("90")
    expect(wrapper.get("[role='progressbar']").attributes("aria-label")).toContain("当前方案相对优化第一套")
  })

  it("disables rank controls when only one result exists and enables them for multiple results", () => {
    const single = mount(OptimizerResultSelector, {
      props: { modelValue: 1, results: [{ rank: 1, score: 100 }] },
    })
    expect(single.get('[data-testid="optimizer-result-rank-input"] input').attributes("disabled")).toBeDefined()

    const multiple = mount(OptimizerResultSelector, {
      props: { modelValue: 1, results: [{ rank: 1, score: 100 }, { rank: 2, score: 90 }] },
    })
    expect(multiple.get('[data-testid="optimizer-result-rank-input"] input').attributes("disabled")).toBeUndefined()
  })

  it("shows 100 percent when the current score matches the optimizer reference", () => {
    const wrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 0,
        results: [],
        currentScore: 810,
        referenceScore: 810,
        showRank: false,
        showControls: false,
      },
    })

    expectScore(wrapper, "评分", "810", "相对优化第一套 100%")
  })

  it("hides the comparison percentage for a stale manual or loadout score", () => {
    const wrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 0,
        results: [],
        currentScore: 810,
        referenceScore: 900,
        showRank: false,
        showControls: false,
        showPercentage: false,
      },
    })

    expectScore(wrapper, "评分", "810", null)
    expect(wrapper.text()).not.toContain("90%")
    expect(wrapper.find("[role='progressbar']").exists()).toBe(false)
    expect(wrapper.get(".optimizer-result-score").attributes("aria-label")).toBe("当前方案评分")
  })

  it("shows one effective-substat tile when PEN is not important", () => {
    const wrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 1,
        results: [{ rank: 1, score: 1000 }],
        effectiveSubstatCounts: { total: 12, withoutPenFlat: 12, includesPenFlat: false },
      },
    })

    const tile = wrapper.get(".optimizer-result-effective-substats")
    expect(tile.get(".optimizer-result-metric-label").text()).toBe("有效副词条")
    expect(tile.get(".optimizer-result-effective-total").text()).toBe("12")
    expect(tile.find(".optimizer-result-effective-note").exists()).toBe(false)
    expect(tile.attributes("title")).toBe("有效副词条数量 12")
    expect(wrapper.text()).not.toContain("穿透值")
  })

  it("adds the without-PEN count under the total when PEN is important", () => {
    const wrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 1,
        results: [{ rank: 1, score: 1000 }],
        effectiveSubstatCounts: { total: 15, withoutPenFlat: 12, includesPenFlat: true },
      },
    })

    const tile = wrapper.get(".optimizer-result-effective-substats")
    expect(tile.get(".optimizer-result-effective-total").text()).toBe("15")
    expect(tile.get(".optimizer-result-effective-note").text()).toBe("不含穿透值 12")
    expect(tile.attributes("title")).toBe("有效副词条数量（包含穿透值）15，不含穿透值 12")
  })

  it("keeps the effective-substat tile visible when stale comparison percentage is hidden", () => {
    const wrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 0,
        results: [],
        currentScore: 810,
        referenceScore: 900,
        showRank: false,
        showControls: false,
        showPercentage: false,
        effectiveSubstatCounts: { total: 9, withoutPenFlat: 9, includesPenFlat: false },
      },
    })

    expectScore(wrapper, "评分", "810", null)
    expect(wrapper.get(".optimizer-result-effective-total").text()).toBe("9")
    expect(wrapper.text()).not.toContain("90%")
  })

  it("supports 4A substat-first mode with breakdown chips and optimal ratio pill without raw score", () => {
    const wrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 0,
        results: [],
        currentScore: 964000,
        referenceScore: 1000000,
        showRank: false,
        showControls: false,
        showScore: false,
        showPercentage: true,
        compact: true,
        effectiveSubstatCounts: {
          total: 41,
          withoutPenFlat: 32,
          includesPenFlat: true,
          breakdown: [
            { stat: "critRate", label: "暴率", rolls: 10 },
            { stat: "critDmg", label: "暴伤", rolls: 12 },
            { stat: "defPct", label: "防御%", rolls: 10 },
            { stat: "penFlat", label: "穿透", rolls: 9 },
          ],
        },
      },
    })

    expect(wrapper.find(".optimizer-result-score").exists()).toBe(false)
    expect(wrapper.get(".optimizer-result-effective-total").text()).toBe("41")
    expect(wrapper.findAll(".effective-substat-chip").map(node => node.text())).toEqual([
      "暴率10",
      "暴伤12",
      "防御%10",
      "穿透9",
    ])
    expect(wrapper.get(".optimizer-result-optimal-pill-text").text()).toBe("达最优 96.4%")
  })

  it.each([9995, 9996, 9999])("does not round %s up to a best badge", score => {
    const wrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 0, results: [], currentScore: score, referenceScore: 10000,
        showRank: false, showControls: false, showScore: false, showPercentage: true,
        compact: true, effectiveSubstatCounts: { total: 30, withoutPenFlat: 30, includesPenFlat: false },
      },
    })
    expect(wrapper.text()).toContain("达最优 99.9%")
    expect(wrapper.text()).not.toContain("背包最优")
  })

  it("shows best badge for identical 6-disc loadout with tiny float drift and hides badge on material mismatch", () => {
    const tinyDrift = mount(OptimizerResultSelector, {
      props: {
        modelValue: 0, results: [],
        currentScore: 24472789.602230445,
        referenceScore: 24472789.602230452,
        sameAsReference: true,
        showRank: false, showControls: false, showScore: false, showPercentage: true,
        compact: true, effectiveSubstatCounts: { total: 30, withoutPenFlat: 30, includesPenFlat: false },
      },
    })
    expect(tinyDrift.get(".optimizer-result-optimal-pill-text").text()).toBe("背包最优 100%")

    const anomalousMismatch = mount(OptimizerResultSelector, {
      props: {
        modelValue: 0, results: [],
        currentScore: 22000000,
        referenceScore: 24472789.602230452,
        sameAsReference: true,
        showRank: false, showControls: false, showScore: false, showPercentage: true,
        compact: true, effectiveSubstatCounts: { total: 30, withoutPenFlat: 30, includesPenFlat: false },
      },
    })
    expect(anomalousMismatch.find(".optimizer-result-optimal-pill").exists()).toBe(false)
  })

  it("shows best badge at 100% and hides optimal pill when no fresh reference exists in 4A mode", () => {
    const optimal = mount(OptimizerResultSelector, {
      props: {
        modelValue: 0,
        results: [],
        currentScore: 1000,
        referenceScore: 1000,
        showRank: false,
        showControls: false,
        showScore: false,
        showPercentage: true,
        compact: true,
        effectiveSubstatCounts: { total: 30, withoutPenFlat: 30, includesPenFlat: false },
      },
    })
    expect(optimal.get(".optimizer-result-optimal-pill-text").text()).toBe("背包最优 100%")
    expect(optimal.get(".optimizer-result-optimal-pill").classes()).toContain("is-best")

    const noRef = mount(OptimizerResultSelector, {
      props: {
        modelValue: 0,
        results: [],
        currentScore: null,
        referenceScore: null,
        showRank: false,
        showControls: false,
        showScore: false,
        showPercentage: false,
        compact: true,
        effectiveSubstatCounts: { total: 24, withoutPenFlat: 24, includesPenFlat: false },
      },
    })
    expect(noRef.get(".optimizer-result-effective-total").text()).toBe("24")
    expect(noRef.find(".optimizer-result-optimal-pill").exists()).toBe(false)
  })

  it("renders priority chips, non-clickable status badge with first deciding factor title, and stale warning", () => {
    const priorities = [
      { type: "reach" as const, stat: "hp", value: 26000 },
      { type: "maximize" as const, stat: "energyRegen" },
      { type: "output" as const },
    ]
    const rank1 = {
      rank: 1,
      score: 132095,
      rankingValues: [1, 0, 1.92, 132095],
      objectiveValues: { hp: 26771, energyRegen: 1.92 },
    }
    const rank2Display = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities,
      agent: { id: "robin", specialty: "defense" },
      outOfCombatPanel: { hp: 28721, energyRegen: 1.2 },
      currentDamage: 150191,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: false,
      candidateSchemes: [
        rank1,
        { rank: 2, score: 150191, objectiveValues: { hp: 28721, energyRegen: 1.2 } },
      ],
    })

    const wrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 2,
        results: [rank1, { rank: 2, score: 150191 }],
        showRank: false,
        showControls: false,
        showScore: false,
        showPercentage: false,
        compact: true,
        effectiveSubstatCounts: { total: 28, withoutPenFlat: 28, includesPenFlat: false },
        objectiveDisplay: rank2Display,
      },
    })

    expect(wrapper.get('[data-testid="optimizer-priority-metrics-strip"]').text()).toContain("28")
    expect(wrapper.find(".optimizer-priority-chip.is-met").text()).toContain("✓")
    const badge = wrapper.get('[data-testid="optimizer-priority-status-badge"]')
    expect(badge.element.tagName).toBe("DIV")
    expect(badge.text()).toContain("回能低 0.72/s")
    expect(badge.attributes("title")).toContain("首个差异")
    expect(badge.attributes("title")).toContain("已全达标")
    expect(badge.classes()).toContain("is-stale")

    const staleDisplay = evaluateWorkbenchObjectiveDisplay({
      objectiveMode: "priority",
      priorities,
      agent: { id: "robin", specialty: "defense" },
      outOfCombatPanel: { hp: 26771, energyRegen: 1.92 },
      currentDamage: 132095,
      referenceScheme: rank1,
      referenceValid: true,
      sameAsReference: true,
      isStale: true,
    })
    const staleWrapper = mount(OptimizerResultSelector, {
      props: {
        modelValue: 1,
        results: [rank1],
        stale: true,
        showRank: false,
        showControls: false,
        showScore: false,
        showPercentage: false,
        compact: true,
        objectiveDisplay: staleDisplay,
      },
    })
    expect(staleWrapper.get('[data-testid="optimizer-priority-status-badge"]').text()).toBe("结果已过期")
    expect(staleWrapper.text()).not.toContain("目标最优")
    expect(staleWrapper.text()).not.toContain("背包最优")
  })

  it("preserves surviving gapped ranks in bar mode without renumbering rank #2 to #1 and steps across [2, 3, 5]", async () => {
    const gappedResults = [
      { rank: 2, score: 978 },
      { rank: 3, score: 900 },
      { rank: 5, score: 850 },
    ]
    const wrapper = mount(OptimizerResultSelector, {
      attachTo: document.body,
      props: {
        modelValue: 1,
        results: gappedResults,
        barMode: true,
        showMetrics: false,
      },
    })

    try {
      // Missing rank 1 repairs immediately to first surviving original rank (#2)
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([2])
      await wrapper.setProps({ modelValue: 2 })
      expect(wrapper.get('[data-testid="optimizer-result-rank-input"] input').element).toHaveProperty("value", "2")
      expect(wrapper.get(".optimizer-result-bar-total").text()).toContain("/ 5 套")

      // NSlider switches to mark stepping when rank gaps exist
      const slider = wrapper.getComponent(NSlider)
      expect(slider.props("step")).toBe("mark")
      expect(slider.props("marks")).toEqual({ "2": "", "3": "", "5": "" })

      // Number input stepping across [2, 3, 5]: 2 + 1 -> 3, 3 + 1 -> 5, 5 - 1 -> 3, 3 - 1 -> 2
      const [minusBtn, plusBtn] = wrapper.findAll('[data-testid="optimizer-result-rank-input"] button')
      expect(minusBtn).toBeTruthy()
      expect(plusBtn).toBeTruthy()

      await plusBtn.trigger("click")
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([3])
      await wrapper.setProps({ modelValue: 3 })

      await plusBtn.trigger("click")
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([5])
      await wrapper.setProps({ modelValue: 5 })

      await minusBtn.trigger("click")
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([3])
      await wrapper.setProps({ modelValue: 3 })

      await minusBtn.trigger("click")
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([2])
      await wrapper.setProps({ modelValue: 2 })

      // Slider keyboard stepping across [2, 3, 5]: 2 -> 3 -> 5 -> 3 -> 2
      const handle = wrapper.get('[data-testid="optimizer-result-slider"] [role="slider"]')
      await handle.trigger("focus")
      await handle.trigger("keydown", { key: "ArrowRight" })
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([3])
      await wrapper.setProps({ modelValue: 3 })

      await handle.trigger("keydown", { key: "ArrowRight" })
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([5])
      await wrapper.setProps({ modelValue: 5 })

      await handle.trigger("keydown", { key: "ArrowLeft" })
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([3])
      await wrapper.setProps({ modelValue: 3 })

      await handle.trigger("keydown", { key: "ArrowLeft" })
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([2])
    } finally {
      wrapper.unmount()
    }
  })

  it("steps bidirectionally across wide rank gap [2, 5] via number input and slider keyboard", async () => {
    const wideGapResults = [
      { rank: 2, score: 978 },
      { rank: 5, score: 850 },
    ]
    const wrapper = mount(OptimizerResultSelector, {
      attachTo: document.body,
      props: {
        modelValue: 2,
        results: wideGapResults,
        barMode: true,
        showMetrics: false,
      },
    })

    try {
      const [minusBtn, plusBtn] = wrapper.findAll('[data-testid="optimizer-result-rank-input"] button')
      expect(minusBtn).toBeTruthy()
      expect(plusBtn).toBeTruthy()

      // Number input: 2 + 1 -> 5, 5 - 1 -> 2
      await plusBtn.trigger("click")
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([5])
      await wrapper.setProps({ modelValue: 5 })

      await minusBtn.trigger("click")
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([2])
      await wrapper.setProps({ modelValue: 2 })

      // Slider keyboard: ArrowRight/ArrowUp 2 -> 5, ArrowLeft/ArrowDown 5 -> 2, and clamped at ends
      const handle = wrapper.get('[data-testid="optimizer-result-slider"] [role="slider"]')
      await handle.trigger("focus")
      const countBeforeBoundaryLeft = wrapper.emitted("update:modelValue")?.length ?? 0
      await handle.trigger("keydown", { key: "ArrowLeft" })
      expect(wrapper.emitted("update:modelValue")?.length ?? 0).toBe(countBeforeBoundaryLeft)

      await handle.trigger("keydown", { key: "ArrowRight" })
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([5])
      await wrapper.setProps({ modelValue: 5 })

      const countBeforeBoundaryRight = wrapper.emitted("update:modelValue")?.length ?? 0
      await handle.trigger("keydown", { key: "ArrowRight" })
      expect(wrapper.emitted("update:modelValue")?.length ?? 0).toBe(countBeforeBoundaryRight)

      await handle.trigger("keydown", { key: "ArrowDown" })
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([2])
      await wrapper.setProps({ modelValue: 2 })

      await handle.trigger("keydown", { key: "ArrowUp" })
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([5])
      await wrapper.setProps({ modelValue: 5 })

      await handle.trigger("keydown", { key: "ArrowLeft" })
      expect(wrapper.emitted("update:modelValue")?.at(-1)).toEqual([2])
    } finally {
      wrapper.unmount()
    }
  })
})
