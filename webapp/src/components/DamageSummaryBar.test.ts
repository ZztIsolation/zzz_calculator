import { mount } from "@vue/test-utils"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import DamageSummaryBar from "./DamageSummaryBar.vue"

describe("DamageSummaryBar", () => {
  it("labels the Luminescence team objective as a score with the symbolic k suffix", () => {
    const wrapper = mount(DamageSummaryBar, {
      props: {
        result: {
          damage: {
            objectiveKind: "luminescenceTeamScore",
            scoreSuffix: "× k",
            finalDamage: 8330.59,
            totalFinalDamage: 8330.59,
            events: [{}],
          },
        },
      },
    })

    expect(wrapper.text()).toContain("当前队伍异常评分")
    expect(wrapper.text()).toContain("8,330.59 × k")
    expect(wrapper.text()).not.toContain("当前总伤害")
    expect(wrapper.text()).not.toContain("当前最终伤害")
    expect(wrapper.text()).not.toContain("归一化")
  })

  it("uses the formal team-score label for legacy Luminescence results", () => {
    const wrapper = mount(DamageSummaryBar, {
      props: {
        result: { damage: { objectiveKind: "luminescenceScore", finalDamage: 100, events: [{}] } },
      },
    })

    expect(wrapper.text()).toContain("当前队伍异常评分")
    expect(wrapper.text()).not.toContain("当前耀变评分")
  })

  it("uses the simplified total-damage label for ordinary objectives", () => {
    const wrapper = mount(DamageSummaryBar, {
      props: { result: { damage: { finalDamage: 100, events: [{}] } } },
    })

    expect(wrapper.text()).toContain("当前总伤害")
    expect(wrapper.text()).not.toContain("即时刷新")
  })

  it("does not render a blocked Luminescence score as zero and avoids duplicating the status label", async () => {
    const wrapper = mount(DamageSummaryBar, {
      props: {
        canConfigureBlocked: true,
        result: {
          damage: {
            objectiveKind: "luminescenceTeamScore",
            scoreSuffix: "× k",
            scalarReady: false,
            finalDamage: 0,
            totalFinalDamage: 0,
            events: [{}],
          },
        },
      },
    })

    expect(wrapper.text()).toContain("参数待确认")
    expect(wrapper.text()).not.toContain("0.00")
    expect(wrapper.find(".summary-chip-row").exists()).toBe(false)
    await wrapper.get("[data-testid='summary-configure-luminescence']").trigger("click")
    expect(wrapper.emitted("configureBlocked")).toHaveLength(1)
  })

  it("shows a placeholder instead of zero before the first result", () => {
    const wrapper = mount(DamageSummaryBar, { props: { result: null, loading: true } })

    expect(wrapper.find(".summary-value-skeleton").exists()).toBe(true)
    expect(wrapper.find(".summary-value").exists()).toBe(false)
    expect(wrapper.text()).toContain("加载中")
  })

  describe("relative change badge", () => {
    const result = (value: number) => ({ damage: { totalFinalDamage: value, events: [{}] } })
    const settle = async (wrapper: any) => {
      vi.advanceTimersByTime(300)
      await wrapper.vm.$nextTick()
    }

    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })

    it("shows the change once the value settles and fades out later", async () => {
      const wrapper = mount(DamageSummaryBar, { props: { result: result(1000), contextKey: "a" } })
      expect(wrapper.find(".summary-delta").exists()).toBe(false)

      await wrapper.setProps({ result: result(1100) })
      expect(wrapper.find(".summary-delta").exists()).toBe(false)
      await settle(wrapper)
      expect(wrapper.find(".summary-delta--up").text()).toContain("+10.0%")

      await wrapper.setProps({ result: result(1045) })
      await settle(wrapper)
      expect(wrapper.find(".summary-delta--down").text()).toContain("−5.00%")

      vi.advanceTimersByTime(5000)
      await wrapper.vm.$nextTick()
      expect(wrapper.find(".summary-delta").exists()).toBe(false)
    })

    it("ignores intermediate values from back-to-back recalculations", async () => {
      const wrapper = mount(DamageSummaryBar, { props: { result: result(1000), contextKey: "a" } })

      await wrapper.setProps({ result: result(400) })
      vi.advanceTimersByTime(50)
      await wrapper.setProps({ result: result(1200) })
      await settle(wrapper)

      expect(wrapper.findAll(".summary-delta")).toHaveLength(1)
      expect(wrapper.get(".summary-delta--up").text()).toContain("+20.0%")
    })

    it("only resets the baseline when the context changes", async () => {
      const wrapper = mount(DamageSummaryBar, { props: { result: result(1000), contextKey: "a" } })
      await wrapper.setProps({ result: result(1100) })
      await settle(wrapper)
      expect(wrapper.find(".summary-delta").exists()).toBe(true)

      // 切换方案：旧提示立即清掉，新方案的值不算涨跌
      await wrapper.setProps({ result: result(5000), contextKey: "b" })
      expect(wrapper.find(".summary-delta").exists()).toBe(false)
      await settle(wrapper)
      expect(wrapper.find(".summary-delta").exists()).toBe(false)

      // 新方案下继续调参，按新基准比较
      await wrapper.setProps({ result: result(5500) })
      await settle(wrapper)
      expect(wrapper.get(".summary-delta--up").text()).toContain("+10.0%")
    })

    it("keeps the transient change badge inline beside the title so neither the value line nor the column jumps", async () => {
      const wrapper = mount(DamageSummaryBar, { props: { result: result(1000), contextKey: "a" } })
      await wrapper.setProps({ result: result(1100) })
      await settle(wrapper)

      expect(wrapper.find(".summary-value-row .summary-delta").exists()).toBe(false)
      expect(wrapper.find(".summary-title-row .summary-delta").exists()).toBe(true)
      expect(wrapper.find(".summary-chip-row").exists()).toBe(false)

      // 连续变化原地刷新同一提示节点，避免 Transition 同时残留离开与进入两个徽章把文字顶偏
      await wrapper.setProps({ result: result(1250) })
      await settle(wrapper)
      expect(wrapper.findAll(".summary-delta")).toHaveLength(1)
      expect(wrapper.get(".summary-delta--up").text()).toContain("+13.6%")
    })
  })

  it("hides the ambient status chip when idle and shows only error/loading/blocked states", () => {
    const idleWrapper = mount(DamageSummaryBar, {
      props: { result: { damage: { finalDamage: 100, events: [{}, {}] } } },
    })

    expect(idleWrapper.find(".summary-chip-row").exists()).toBe(false)
    expect(idleWrapper.text()).not.toContain("即时刷新")
    expect(idleWrapper.text()).not.toContain("局内面板")
    expect(idleWrapper.text()).not.toContain("事件 ")

    const errorWrapper = mount(DamageSummaryBar, {
      props: { result: { damage: { finalDamage: 100, events: [{}] } }, error: "计算失败" },
    })
    expect(errorWrapper.find(".summary-chip-row").text()).toContain("计算失败")
    expect(errorWrapper.find("[data-testid='summary-pending-review']").exists()).toBe(false)
  })

  it("maps raw luminescence field validation errors to concise Chinese guidance without exposing English field names", () => {
    for (const rawError of [
      "teammateAttack must be a finite non-negative number.",
      "luminescenceDamageSharePct must be between 0 and 100.",
    ]) {
      const wrapper = mount(DamageSummaryBar, {
        props: {
          result: { damage: { objectiveKind: "luminescenceTeamScore", finalDamage: 100, events: [{}] } },
          error: rawError,
        },
      })
      expect(wrapper.find(".summary-chip-row").text()).toContain("请先填写有效的队友初始攻击力与耀变伤害占比")
      expect(wrapper.text()).not.toContain("teammateAttack")
      expect(wrapper.text()).not.toContain("luminescenceDamageSharePct")
    }
  })

  it("displays deterministic single-hit displayTotalDamage (ceiled) while keeping theoretical precision for expected/multi-event totals", () => {
    const detWrapper = mount(DamageSummaryBar, {
      props: {
        result: {
          damage: {
            finalDamage: 132541.1062,
            totalFinalDamage: 132541.1062,
            displayTotalDamage: 132542,
            events: [{ id: "hit-1", count: 1, finalDamage: 132541.1062, displayDamage: 132542 }],
          },
        },
      },
    })
    expect(detWrapper.get(".summary-value").text()).toBe("132,542")

    // Expected / multi-event rotation omits displayTotalDamage and never ceils the global total
    const expWrapper = mount(DamageSummaryBar, {
      props: {
        result: {
          damage: {
            finalDamage: 132541.1062,
            totalFinalDamage: 132541.1062,
            events: [{ id: "hit-1", count: 1, finalDamage: 132541.1062 }],
          },
        },
      },
    })
    expect(expWrapper.get(".summary-value").text()).toBe("132,541")
  })
})
