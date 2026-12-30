import { mount } from "@vue/test-utils"
import { NSelect } from "naive-ui"
import { afterEach, describe, expect, it, vi } from "vitest"
import DamageWhiteBox from "@/components/DamageWhiteBox.vue"
import DamageWhiteBoxDetailsModal from "@/components/DamageWhiteBoxDetailsModal.vue"
import { WHITEBOX_SOURCE_POPOVER_OPEN_DELAY } from "@/composables/useWhiteBoxSourcePopover"

describe("DamageWhiteBox", () => {
  afterEach(() => {
    document.body.innerHTML = ""
  })
  it("shows inline active mode badge, deduplicated guaranteed-CRIT counterfactual without changing configuration", async () => {
    const event = {
      id: "assault", kind: "anomaly", settlementType: "attribute", count: 2, finalDamage: 20000,
      input: { kind: "anomaly", anomalyEffect: "assault", critMode: "nonCrit" },
      critInfo: { available: true, effectiveMode: "nonCrit", critRate: 1, critDmg: 0.5 },
      damageVariants: { expected: { finalDamage: 30000 }, crit: { finalDamage: 30000 }, nonCrit: { finalDamage: 20000 } },
    }
    const wrapper = mount(DamageWhiteBox, { props: { damage: { events: [event] } } })
    // 单事件不渲染伪下拉，展示清晰标题且次数不重复
    expect(wrapper.findComponent(NSelect).exists()).toBe(false)
    expect(wrapper.get("[data-testid='whitebox-single-event-title']").text()).toBe("属性异常 · 强击 ×2")
    expect(wrapper.get("[data-testid='whitebox-current-mode']").text()).toBe("非暴击")
    // 满暴且当前为非暴击时，期望与暴击数值相同合并去重，只展示一次暴击 (100%) 30,000
    const counterfactuals = wrapper.findAll("[data-testid='whitebox-counterfactual-variant']")
    expect(counterfactuals).toHaveLength(1)
    expect(counterfactuals[0]!.text()).toContain("暴击")
    expect(counterfactuals[0]!.text()).toContain("100%")
    expect(counterfactuals[0]!.text()).toContain("30,000")
    await counterfactuals[0]!.trigger("click")
    expect(event.input.critMode).toBe("nonCrit")
    await wrapper.setProps({ damage: { events: [{ ...event, critInfo: { ...event.critInfo, available: false }, damageVariants: undefined }] } })
    expect(wrapper.find(".damage-selected-variants").exists()).toBe(false)
    expect(wrapper.find("[data-testid='whitebox-current-mode']").exists()).toBe(false)
    wrapper.unmount()
  })

  it.each([
    [undefined, "乱流 · 烈霜（星见雅） ×1"],
    ["手动命名事件", "乱流 · 手动命名事件 ×1"],
  ])("uses the shared turbulence title as a static single-event title while retaining authored label %s", (label, expected) => {
    const wrapper = mount(DamageWhiteBox, { props: { damage: { events: [{
      id: "turbulence", kind: "anomaly", settlementType: "turbulence", count: 1,
      label: label ?? "乱流（烈霜乱流）", finalDamage: 1500,
      input: { kind: "anomaly", settlementType: "turbulence", anomalyEffect: "frost_frozen", count: 1, label },
    }] } } })
    expect(wrapper.findComponent(NSelect).exists()).toBe(false)
    expect(wrapper.get("[data-testid='whitebox-single-event-title']").text()).toContain(expected)
    expect(wrapper.text()).not.toContain("乱流（烈霜乱流）")
    wrapper.unmount()
  })

  function mountWhiteBox(propsOverride: Record<string, any> = {}) {
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1600 })
    return mount(DamageWhiteBox, {
      attachTo: document.body,
      props: {
        damage,
        ...propsOverride,
      },
    })
  }

  const damage = {
    finalDamage: 1234.5,
    totalFinalDamage: 3456.75,
    selectedEventId: "direct-1",
    events: [
      {
        id: "direct-1",
        kind: "direct",
        label: "普通攻击 / 强化普攻：霜月 / 三段蓄力斩击伤害倍率",
        count: 2,
        finalDamage: 1234.5,
        damageVariants: {
          expected: { finalDamage: 389141.437 },
          crit: { finalDamage: 1600 },
          nonCrit: { finalDamage: 900 },
        },
        panelSnapshot: {
          atk: 3000,
          critRate: 0.72,
          iceDmg: 0.46,
        },
        whiteBoxRows: [
          {
            label: "技能倍率",
            formula: "普通攻击 / 强化普攻：霜月 / 三段蓄力斩击伤害倍率 LV12",
            value: 5.2,
            displayValue: "520%",
          },
          {
            label: "防御乘区",
            formulaLines: [
              "减防后防御（减防/无视防御）= 953 × (1 - 20%) - 0",
              "有效防御（穿透率）= 762.4 × (1 - 0%) - 0",
              "防御乘区 = 794 / (794 + 762.4)",
            ],
            value: 0.5101,
            displayValue: "0.5101",
          },
        ],
      },
      {
        id: "disorder-1",
        kind: "anomaly",
        settlementType: "disorder",
        label: "烈霜霜寒紊乱（星见雅）",
        count: 1,
        finalDamage: 2222.25,
        panelSnapshot: {
          atk: 3000,
          anomalyProficiency: 320,
        },
        whiteBoxRows: [
          {
            label: "紊乱倍率",
            formula: "烈霜霜寒紊乱（星见雅）：450% + 10 × 7.5%",
            value: 5.25,
            displayValue: "525%",
          },
        ],
      },
      {
        id: "loop-ref",
        kind: "skillGroup",
        label: "技能组 · 一变",
        count: 10,
        finalDamage: 999999,
      },
    ],
  }

  it("shows the selected skill event, multiplier tiles, floating formula popover, deduplicated counterfactuals, and a compact event select", async () => {
    const wrapper = mountWhiteBox()

    expect(wrapper.text()).toContain("强化普攻：霜月 · 三段蓄力斩击 ×2")
    expect(wrapper.get("[data-testid='whitebox-event-index']").text()).toBe("1/2")
    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("本事件")
    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("×2")
    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("期望")
    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("1,235")
    expect(wrapper.text()).not.toContain("总计 3,457")
    // 对照栏排除已展示在结果条上的当前模式（期望），只呈现暴击 / 非暴击与触发概率
    const counterfactuals = wrapper.findAll("[data-testid='whitebox-counterfactual-variant']")
    expect(counterfactuals).toHaveLength(2)
    expect(counterfactuals[0]!.text()).toContain("暴击")
    expect(counterfactuals[0]!.text()).toContain("72%")
    expect(counterfactuals[0]!.text()).toContain("1,600")
    expect(counterfactuals[1]!.text()).toContain("非暴击")
    expect(counterfactuals[1]!.text()).toContain("28%")
    expect(counterfactuals[1]!.text()).toContain("900")
    expect(wrapper.find(".damage-event-select .n-select").exists()).toBe(true)
    const options = wrapper.getComponent(NSelect).props("options") as Array<{ label: string, value: string, valueText: string }>
    expect(options.map(option => option.value)).toEqual(["direct-1", "disorder-1"])
    expect(options[0]?.label).toBe("强化普攻：霜月 · 三段蓄力斩击 ×2")
    expect(options[0]?.valueText).toContain("1,235")
    expect(options.map(option => option.label).join("|")).not.toContain("技能组")
    expect(wrapper.findAll(".damage-event-button")).toHaveLength(0)
    expect(wrapper.findAll("[data-testid='whitebox-event-share-segment']")).toHaveLength(2)
    expect(wrapper.find("[data-testid='whitebox-toggle-all']").exists()).toBe(false)
    expect(wrapper.text()).not.toContain("结算面板")

    const tiles = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
    expect(tiles).toHaveLength(2)
    expect(tiles.map(tile => tile.get(".damage-whitebox-tile-value").text())).toEqual(["520%", "0.5101"])
    expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")).toBeNull()

    await tiles[1]!.trigger("click")
    await wrapper.vm.$nextTick()
    const popover = document.body.querySelector("[data-testid='whitebox-floating-popover']") as HTMLElement
    expect(popover).not.toBeNull()
    expect(popover.textContent).toContain("防御乘区")
    expect(popover.textContent).toContain("已固定")
    expect(popover.textContent).toContain("减防后防御（减防/无视防御）= 953 × (1 - 20%) - 0")
    expect(popover.textContent).toContain("防御乘区 = 794 / (794 + 762.4)")
    wrapper.unmount()
    document.body.innerHTML = ""
  })

  it("supports delayed hover preview, click pinning, share-bar navigation, and preserves selected event on damage refresh", async () => {
    vi.useFakeTimers()
    try {
      const wrapper = mountWhiteBox({ contextKey: "miyabi" })
      const tiles = () => wrapper.findAll("[data-testid='whitebox-multiplier-tile']")

      expect(tiles().map(tile => tile.attributes("aria-expanded"))).toEqual(["false", "false"])

      // 初次悬停经过防误触延迟，瞬间划过不弹出
      await tiles()[1]!.trigger("mouseenter")
      await wrapper.vm.$nextTick()
      expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")).toBeNull()

      vi.advanceTimersByTime(WHITEBOX_SOURCE_POPOVER_OPEN_DELAY + 10)
      await wrapper.vm.$nextTick()
      let popover = document.body.querySelector("[data-testid='whitebox-floating-popover']") as HTMLElement
      expect(popover).not.toBeNull()
      expect(popover.querySelector("[data-testid='whitebox-popover-pinned']")).toBeNull()
      expect(popover.getAttribute("role")).toBe("tooltip")
      expect(tiles()[1].attributes("aria-describedby")).toBe(popover.id)
      expect(tiles()[1].attributes("aria-expanded")).toBe("false")
      expect(popover.textContent).toContain("点击乘区固定")
      expect(popover.querySelector("button, [tabindex]")).toBeNull()

      // 悬停已展开时滑向相邻格即时切换
      await tiles()[0]!.trigger("mouseenter")
      await wrapper.vm.$nextTick()
      expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent).toContain("技能倍率")

      await tiles()[1]!.trigger("click")
      await wrapper.vm.$nextTick()
      expect(tiles()[1]!.attributes("aria-expanded")).toBe("true")
      expect(tiles()[1].attributes("aria-controls")).toBe(popover.id)
      expect(tiles()[1].attributes("aria-describedby")).toBeUndefined()
      popover = document.body.querySelector("[data-testid='whitebox-floating-popover']") as HTMLElement
      expect(popover.querySelector("[data-testid='whitebox-popover-pinned']")?.textContent).toContain("已固定")
      expect(popover.querySelector("[data-testid='whitebox-popover-open-details']")).not.toBeNull()
      expect(tiles()[1].find(".whitebox-trigger-pin").exists()).toBe(true)
      await tiles()[0].trigger("mouseenter")
      expect(popover.textContent).toContain("防御乘区")
      expect(wrapper.findAll(".damage-whitebox-tile.is-active")).toHaveLength(1)

      const closeBtn = popover.querySelector("[data-testid='whitebox-popover-close']") as HTMLButtonElement
      closeBtn.click()
      await wrapper.vm.$nextTick()
      expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")).toBeNull()

      await tiles()[1]!.trigger("click")
      await wrapper.vm.$nextTick()
      expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")).not.toBeNull()

      // 通过底部占比条点击直接切换事件
      const segments = wrapper.findAll("[data-testid='whitebox-event-share-segment']")
      await segments[1]!.trigger("click")
      await wrapper.vm.$nextTick()
      expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")).toBeNull()
      expect(wrapper.text()).toContain("烈霜霜寒紊乱（星见雅）")
      expect(wrapper.get("[data-testid='whitebox-event-index']").text()).toBe("2/2")
      expect(wrapper.text()).toContain("紊乱倍率")

      // 同角色切盘刷新 damage（selectedEventId 仍指向 direct-1），应保留玩家当前查看的 disorder-1
      await wrapper.setProps({
        damage: {
          ...damage,
          totalFinalDamage: 4000,
          events: damage.events.map(ev => (ev.id === "disorder-1" ? { ...ev, finalDamage: 2600 } : ev)),
        },
      })
      await wrapper.vm.$nextTick()
      expect(wrapper.text()).toContain("烈霜霜寒紊乱（星见雅）")
      expect(wrapper.find(".damage-whitebox-sum").text()).toContain("2,600")

      await wrapper.get("[data-testid='whitebox-multiplier-tile']").trigger("click")
      await wrapper.vm.$nextTick()
      expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent).toContain("烈霜霜寒紊乱（星见雅）：450% + 10 × 7.5%")
      wrapper.unmount()
      document.body.innerHTML = ""
    } finally {
      vi.useRealTimers()
    }
  })

  it("discards delayed previews on Esc or when the trigger disappears, and leaves outside Esc alone", async () => {
    vi.useFakeTimers()
    const wrapper = mountWhiteBox()
    const keydown = vi.fn()
    document.addEventListener("keydown", keydown)
    const escape = () => document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    try {
      const tile = wrapper.get(".damage-whitebox-tile")
      await tile.trigger("mouseenter")
      escape()
      await vi.advanceTimersByTimeAsync(160)
      expect(document.querySelector(".damage-whitebox-floating-popover")).toBeNull()
      await tile.trigger("mouseenter")
      await wrapper.setProps({ damage: { whiteBoxRows: [
        { key: "new", label: "新格", formula: "基准", value: 2 },
        { key: "static", label: "静态", value: 1 },
      ] } })
      await vi.advanceTimersByTimeAsync(160)
      escape()
      expect(keydown).toHaveBeenCalledTimes(2)
      const [active, inactive] = wrapper.findAll(".damage-whitebox-tile")
      expect(inactive.element.tagName).toBe("DIV")
      expect(inactive.attributes("data-whitebox-trigger")).toBeUndefined()
      await active.trigger("mouseenter")
      await vi.advanceTimersByTimeAsync(149)
      expect(document.querySelector(".damage-whitebox-floating-popover")).toBeNull()
      await vi.advanceTimersByTimeAsync(1)
      expect(document.querySelector(".damage-whitebox-floating-popover")).not.toBeNull()
      await active.trigger("click")
      await inactive.trigger("mousedown")
      expect(document.querySelector(".damage-whitebox-floating-popover")).toBeNull()
    } finally {
      wrapper.unmount()
      document.removeEventListener("keydown", keydown)
      vi.useRealTimers()
    }
  })

  it("restores keyboard focus after closing a pinned preview and closes it on a non-expandable result click", async () => {
    const wrapper = mountWhiteBox({ contextKey: "focus" })
    const tiles = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
    const tile = tiles[1]!
    ;(tile.element as HTMLElement).focus()
    tile.element.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 }))
    await wrapper.vm.$nextTick()
    const popover = document.querySelector<HTMLElement>("[data-testid='whitebox-floating-popover']")!
    expect(popover.getAttribute("role")).toBe("dialog")
    expect(document.activeElement?.getAttribute("data-testid")).toBe("whitebox-popover-open-details")

    await wrapper.get(".damage-whitebox-sum").trigger("mousedown")
    await wrapper.get(".damage-whitebox-sum").trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")).toBeNull()

    ;(tile.element as HTMLElement).focus()
    await tile.trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")).not.toBeNull()
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")).toBeNull()
    expect(document.activeElement).toBe(tile.element)
    wrapper.unmount()
    document.body.innerHTML = ""
  })

  it("keeps conditions in the pinned list and colors shared equipment by its type in both views", async () => {
    vi.useFakeTimers()
    const sources = [
      ["agent", "角色", "agent"], ["base", "基础", "agent"],
      ["wEngine", "音擎", "engine"], ["driveDisc", "驱动盘", "disc"], ["driveDiscSet", "套装", "disc"],
      ["teammate", "队友", "team"], ["field", "场地", "team"], ["boss", "Boss", "team"],
      ["manual", "手动", "neutral"], ["wEngineTeam", "队友音擎", "engine"], ["driveDiscSetTeam", "队友套装", "disc"],
    ].map(([category, categoryLabel, tone], index) => ({
      id: category, category, categoryLabel, label: `来源 ${index}`, tone,
      displayValue: "5%", condition: "触发条件原文", coverage: 0.5, stacks: 2,
    }))
    const wrapper = mountWhiteBox({ damage: {
      whiteBoxRows: [{ key: "bonus", label: "增伤", displayValue: "1.55",
        sourceGroups: [{ key: "dmgBonus", label: "增伤加成", totalDisplayValue: "55%", items: sources }] }],
    } })
    try {
      const tile = wrapper.get("[data-testid='whitebox-multiplier-tile']")
      await tile.trigger("mouseenter")
      vi.advanceTimersByTime(WHITEBOX_SOURCE_POPOVER_OPEN_DELAY)
      await wrapper.vm.$nextTick()
      const pop = document.querySelector<HTMLElement>(".damage-whitebox-floating-popover")!
      expect(pop.textContent).toContain("合计 55%")
      expect(pop.textContent).toContain("覆盖率 50% · 层数 ×2")
      expect(pop.textContent).not.toContain("触发条件原文")
      expect(pop.textContent).toContain("共省略 3 项来源 · 含手动、队友音擎、队友套装")
      await tile.trigger("click")
      const tones = (root: Element) => Array.from(root.querySelectorAll<HTMLElement>(".whitebox-source-badge"), el => el.dataset.tone)
      expect(tones(pop)).toEqual(sources.map(source => source.tone))
      expect(pop.textContent).toContain("触发条件原文")
      expect(pop.querySelector(".whitebox-preview-summary")).toBeNull()
      pop.querySelector<HTMLButtonElement>(".whitebox-pop-details-btn")!.click()
      await wrapper.vm.$nextTick()
      expect(tones(document.querySelector(".damage-details-inspector")!)).toEqual(sources.map(source => source.tone))
      document.querySelector<HTMLButtonElement>(".damage-details-footer button")?.click()
      await wrapper.vm.$nextTick()
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it.each([1, 15])("retains the total and note without a leading separator on an untitled group of %i", async count => {
    vi.useFakeTimers()
    const wrapper = mountWhiteBox({ damage: {
      whiteBoxRows: [{ key: "bonus", label: "增伤", displayValue: "1.5", sourceGroups: [
        { key: "bonus", label: "", totalDisplayValue: "55%", note: "有效上限 50%", items: Array.from({ length: count }, () => ({ label: "加成", displayValue: "55%" })) },
      ] }],
    } })
    const readHeader = (selector: string) => {
      const text = document.querySelector(selector)?.textContent
      expect(text).toContain("合计 55%")
      expect(text).toContain("有效上限 50%")
    }
    try {
      const tile = wrapper.get(".damage-whitebox-tile")
      await tile.trigger("mouseenter")
      await vi.advanceTimersByTimeAsync(WHITEBOX_SOURCE_POPOVER_OPEN_DELAY)
      readHeader(".whitebox-preview-group header")
      const header = document.querySelector(".whitebox-preview-group header")!
      if (count > 1) expect(header.textContent?.trim()).toMatch(/^15 项/)
      else expect(header.querySelector("strong:empty")).toBeNull()
      await tile.trigger("click")
      readHeader(".inline-source-group-header")
      document.querySelector<HTMLButtonElement>(".whitebox-pop-details-btn")!.click()
      await wrapper.vm.$nextTick()
      readHeader(".detail-source-group-header")
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it("keeps luminescence score precision and suffix separate from damage rounding", () => {
    const wrapper = mount(DamageWhiteBox, {
      props: {
        damage: {
          objectiveKind: "luminescenceTeamScore",
          scoreSuffix: "× k",
          events: [{
            id: "score-1",
            kind: "anomaly",
            objectiveKind: "luminescenceTeamScore",
            finalDamage: 12.3456,
          }],
        },
      },
    })

    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("队伍异常评分")
    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("12.346 × k")
  })

  it("shows row sources inside the floating popover and opens the full details modal from the toolbar", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1600 })
    const zero = { label: "零贡献", category: "unknown", categoryLabel: "其他", displayValue: "0%", value: 0, coverage: 0 }
    const sources = [
      { id: "disc-sub-atk", label: "驱动盘｜副词条 攻击力%", category: "driveDisc", categoryLabel: "驱动盘",
        displayValue: "21%（面板 +201.72，7 条）", value: 201.72, coverage: 0.123456 },
      { ...zero, id: "zero-a" }, { ...zero, id: "zero-b" },
    ]
    const wrapper = mount(DamageWhiteBox, {
      attachTo: document.body,
      props: {
        damage: {
          finalDamage: 12345,
          totalFinalDamage: 12345,
          selectedEventId: "direct-source",
          events: [{
            id: "direct-source",
            kind: "direct",
            label: "普通攻击",
            count: 1,
            finalDamage: 12345,
            whiteBoxRows: [
              {
                key: "basis.atk",
                group: "basis",
                label: "局内攻击力",
                formula: "来自局内面板攻击力",
                value: 3000,
                displayValue: "3000",
                sources,
                sourceGroups: [
                  {
                    key: "atk",
                    label: "局内攻击力",
                    totalDisplayValue: "3000",
                    items: sources,
                  },
                ],
              },
              {
                key: "extra.segments",
                group: "extra",
                label: "分段明细",
                details: ["1. 第一段 = 5000", "2. 第二段 = 7345"],
                value: 12345,
                displayValue: "12345",
                sources: [],
              },
              {
                key: "extra.finalDmg",
                group: "extra",
                label: "最终伤害乘区",
                formula: "1 + 最终伤害提升 15%",
                value: 1.15,
                displayValue: "1.15",
                sources: [],
              },
              {
                key: "result.finalDamage",
                group: "result",
                label: "最终伤害",
                formula: "3000 × 100%",
                value: 12345,
                displayValue: "12345",
                sources: [],
              },
            ],
          }],
        },
      },
    })

    // 分段明细归入底部结果条浮窗，不再伪装成乘区格；局内攻击力大数统一千分位
    const tiles = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
    expect(tiles).toHaveLength(2)
    expect(tiles[0]!.get(".damage-whitebox-tile-value").text()).toBe("3,000")
    expect(tiles.map(tile => tile.attributes("aria-expanded"))).toEqual(["false", "false"])

    await tiles[0]!.trigger("click")
    await wrapper.vm.$nextTick()
    const popover = document.body.querySelector("[data-testid='whitebox-floating-popover']") as HTMLElement
    expect(popover).not.toBeNull()
    expect(popover.textContent).toContain("驱动盘｜副词条 攻击力%")
    expect(popover.textContent).toContain("21%（面板 +201.72，7 条）")

    const names = (selector: string) => Array.from(document.querySelectorAll(selector), item => item.textContent)
    expect(names(".whitebox-pop-scroll .whitebox-source-name")).toEqual(sources.map(item => item.label))
    expect(popover.textContent).toContain("覆盖率 12.35%")
    expect(popover.textContent).toContain("覆盖率 0%")

    // 点击底部结果条可查看并入的分段明细
    await wrapper.get(".damage-whitebox-sum").trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent).toContain("1. 第一段 = 5000")

    await wrapper.get("[data-testid='whitebox-open-details']").trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain("伤害详情")
    expect(document.body.querySelectorAll(".damage-detail-row").length).toBe(4)
    const detail = document.querySelector<HTMLElement>(".damage-detail-row")!
    detail.click()
    await wrapper.vm.$nextTick()
    expect(names(".detail-source-group .whitebox-source-name")).toEqual(sources.map(item => item.label))
    expect(document.querySelector(".damage-detail-block-count")?.textContent).toContain("3 项")
    expect(document.body.textContent).toContain("覆盖率 12.35%")
    expect(document.body.textContent).toContain("覆盖率 0%")

    wrapper.unmount()
    document.body.innerHTML = ""
  })

  it("moves derived ember deposit next to result, deduplicates sharp variants with probabilities, and always folds semantic derivations regardless of tile count", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1600 })
    const sharpNineRows = Array.from({ length: 9 }, (_, idx) => ({
      key: `m-${idx}`,
      label: `乘区 ${idx + 1}`,
      formula: `公式 ${idx + 1}`,
      value: 1 + idx * 0.1,
      displayValue: `${(1 + idx * 0.1).toFixed(2)}`,
    }))
    const wrapper = mount(DamageWhiteBox, {
      attachTo: document.body,
      props: {
        damage: {
          finalDamage: 500000,
          totalFinalDamage: 500000,
          ember: { settledDamage: 120000, pendingDamage: 45000 },
          events: [{
            id: "sharp-1",
            kind: "sharp",
            label: "普通攻击 / 普通攻击：执旌 / 伤害倍率",
            count: 1,
            finalDamage: 500000,
            multipliers: { critRate: 1.993 },
            damageVariants: {
              expected: { finalDamage: 500000 },
              nonCrit: { finalDamage: 300000 },
              sharpCrit: { finalDamage: 480000 },
              lacerationCrit: { finalDamage: 680000 },
            },
            whiteBoxRows: [
              ...sharpNineRows,
              { key: "result.finalDamage", group: "result", label: "最终伤害", displayValue: "500,000" },
              { key: "extra.emberDeposit", group: "extra", label: "本次积攒烬痕", value: 501521.307, displayValue: "501521.307", formula: "实际伤害 619162 × 81%" },
            ],
          }],
        },
      },
    })

    // 挽昼 9 个真乘区保持 3×3，其中数值=1 乘区获得中性降权样式；本次积攒烬痕移到结果条并列显示整数千分位
    const nineTiles = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
    expect(nineTiles).toHaveLength(9)
    expect(nineTiles[0]!.classes()).toContain("is-neutral")
    expect(nineTiles[1]!.classes()).not.toContain("is-neutral")
    expect(wrapper.find(".damage-whitebox-grid").classes()).not.toContain("damage-whitebox-grid--cols-4")
    const derivedTile = wrapper.get("[data-testid='whitebox-derived-tile']")
    expect(derivedTile.text()).toContain("积攒烬痕")
    expect(derivedTile.text()).toContain("501,521")
    await derivedTile.trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent).toContain("实际伤害 619162 × 81%")

    // 单事件展示精简静态标题（去掉重复技能大类前缀与冗余 / 伤害倍率），不渲染伪下拉
    expect(wrapper.findComponent(NSelect).exists()).toBe(false)
    expect(wrapper.get("[data-testid='whitebox-single-event-title']").text()).toBe("普通攻击：执旌")

    // 锋御对照栏采用三列单排且排除已显示在结果条上的期望，同时标注触发概率并弱化 0% 档
    expect(wrapper.find(".damage-selected-variants").classes()).toContain("damage-selected-variants--cols-3")
    const sharpVars = wrapper.findAll("[data-testid='whitebox-counterfactual-variant']")
    expect(sharpVars).toHaveLength(3)
    expect(sharpVars[0]!.classes()).toContain("is-zero-prob")
    expect(sharpVars[0]!.text()).toContain("0%")
    expect(sharpVars[1]!.text()).toContain("一次锐暴")
    expect(sharpVars[1]!.text()).toContain("0.7%")
    expect(sharpVars[1]!.text()).toContain("480,000")
    expect(sharpVars[2]!.text()).toContain("二次锐暴")
    expect(sharpVars[2]!.text()).toContain("99.3%")
    expect(sharpVars[2]!.text()).toContain("680,000")
    const emberSummary = wrapper.get("[data-testid='whitebox-ember-summary']")
    expect(emberSummary.text()).toContain("整轴烬灭合计")
    expect(emberSummary.text()).toContain("120,000")
    expect(emberSummary.text()).toContain("24.0%")
    expect(emberSummary.text()).toContain("待引爆 45,000")
    expect(wrapper.get("[data-testid='whitebox-bottom-bar']").find("[data-testid='whitebox-open-details']").exists()).toBe(true)

    // 仪玄贯穿（<=12 项）：贯穿力换算永久折入局内贯穿力且保留来源、固定为 1 的防御与无来源浸染不占主网格、事件次数归入结果条
    const yixuanRows = [
      { key: "basis.sheerForce", group: "basis", label: "局内贯穿力", value: 1616.595, displayValue: "1616.595", formula: "来自生命/攻击/固定贯穿" },
      {
        key: "basis.sheerForceBreakdown",
        group: "basis",
        label: "贯穿力换算",
        value: 1616.595,
        displayValue: "1616.595",
        formula: "10000 × 10% + 2055 × 30%",
        sources: [{ id: "hp-1", label: "生命值基数", category: "base", categoryLabel: "基础", displayValue: "10,000" }],
      },
      { key: "skill.sheerMultiplier", group: "skill", label: "贯穿倍率", value: 10.666, displayValue: "1066.6%" },
      { key: "crit.ordinary", group: "crit", label: "暴击乘区", value: 1.5, displayValue: "1.5" },
      { key: "bonus.ordinary", group: "bonus", label: "普通增伤区", value: 1.3, displayValue: "1.3" },
      { key: "bonus.sheer", group: "bonus", label: "贯穿增伤区", value: 1, displayValue: "1" },
      { key: "target.defense", group: "target", label: "防御乘区", value: 1, displayValue: "1", formula: "贯穿无视防御" },
      { key: "target.resistance", group: "target", label: "抗性乘区", value: 1, displayValue: "1" },
      { key: "target.stun", group: "target", label: "失衡乘区", value: 1.5, displayValue: "1.5" },
      { key: "extra.imbuement", group: "extra", label: "浸染乘区", value: 1, displayValue: "1" },
      { key: "extra.count", group: "extra", label: "事件次数", value: 2, displayValue: "2", formula: "单次 × 2" },
      { key: "result.finalDamage", group: "result", label: "最终伤害", value: 320000, displayValue: "320000" },
    ]
    await wrapper.setProps({
      damage: {
        finalDamage: 320000,
        totalFinalDamage: 320000,
        events: [{ id: "sheer-1", kind: "sheer", label: "连携技 / 连携技：玄墨迅击 / 伤害倍率", count: 2, finalDamage: 320000, whiteBoxRows: yixuanRows }],
      },
    })
    const yixuanTiles = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
    expect(yixuanTiles).toHaveLength(7)
    expect(yixuanTiles[0]!.text()).toContain("局内贯穿力")
    expect(yixuanTiles[0]!.text()).toContain("1,616.6")
    expect(yixuanTiles.map(t => t.text()).join("|")).not.toContain("贯穿力换算")
    expect(yixuanTiles.map(t => t.text()).join("|")).not.toContain("浸染乘区")
    expect(yixuanTiles.map(t => t.text()).join("|")).not.toContain("防御乘区")
    expect(yixuanTiles.map(t => t.text()).join("|")).not.toContain("事件次数")
    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("×2")
    await yixuanTiles[0]!.trigger("click")
    await wrapper.vm.$nextTick()
    const yixuanPop = document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent ?? ""
    expect(yixuanPop).toContain("贯穿力换算")
    expect(yixuanPop).toContain("生命值基数")

    // 异放即使 <=12 项（如薇薇安/南宫羽 12 项），也永久将前置公式折入异放最终倍率，且详情弹窗完整保留原始行
    const releaseTwelveRows = [
      { key: "basis.atk", group: "basis", label: "局内攻击力", value: 1736.37, displayValue: "1736.37" },
      { key: "skill.originalAnomaly", group: "skill", label: "原异常单次倍率", value: 0.625, displayValue: "62.5%" },
      { key: "extra.releaseConversionSource", group: "extra", label: "转换数据来源", formula: "异常精通", value: 235, displayValue: "235" },
      { key: "extra.releaseFormula.main", group: "extra", label: "异放公式：颤音异放比例", formula: "4 × 3.6", value: 14.4, displayValue: "14.4" },
      { key: "skill.releaseMultiplier", group: "skill", label: "异放最终倍率", formula: "62.5% × 14.4", value: 9, displayValue: "900%" },
      { key: "bonus.damage", group: "bonus", label: "增伤乘区", value: 1.3, displayValue: "1.3" },
      { key: "target.defense", group: "target", label: "防御乘区", value: 0.4545, displayValue: "0.4545" },
      { key: "target.resistance", group: "target", label: "抗性乘区", value: 1, displayValue: "1" },
      { key: "target.stun", group: "target", label: "失衡乘区", value: 1.5, displayValue: "1.5" },
      { key: "target.anomalyProficiency", group: "target", label: "异常精通区", value: 2.35, displayValue: "2.35" },
      { key: "target.level", group: "target", label: "等级区", value: 2, displayValue: "2" },
      { key: "bonus.attributeAnomaly", group: "bonus", label: "属性异常增伤区", value: 1, displayValue: "1" },
      { key: "result.finalDamage", group: "result", label: "最终伤害", value: 30447, displayValue: "30447" },
    ]
    await wrapper.setProps({
      damage: {
        finalDamage: 30447,
        totalFinalDamage: 30447,
        events: [{ id: "release-12", kind: "anomaly", settlementType: "release", label: "异放", count: 1, finalDamage: 30447, whiteBoxRows: releaseTwelveRows }],
      },
    })
    const releaseFolded = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
    expect(releaseFolded).toHaveLength(9)
    expect(wrapper.text()).not.toContain("项已聚合为")
    const releaseMergedTile = releaseFolded.find(t => t.text().includes("异放最终倍率"))!
    await releaseMergedTile.trigger("click")
    await wrapper.vm.$nextTick()
    const releasePopoverText = document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent ?? ""
    expect(releasePopoverText).toContain("原异常单次倍率")
    expect(releasePopoverText).toContain("转换数据来源")
    expect(releasePopoverText).toContain("异放公式：颤音异放比例")

    // 打开详情弹窗必须保留全部 13 条原始行（原始行守恒）
    await wrapper.get("[data-testid='whitebox-open-details']").trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.querySelectorAll(".damage-detail-row").length).toBe(releaseTwelveRows.length)

    wrapper.unmount()
    document.body.innerHTML = ""
  })

  it("shows the sum of an attack and its HP bonus as one factor and keeps the calculation in details", async () => {
    const rows = [
      { key: "basis.atk", group: "basis", label: "局内攻击力", value: 1000 },
      { key: "skill.multiplier", group: "skill", label: "技能倍率", value: 3 },
      { key: "skill.additionalHpDamage", group: "skill", label: "生命附加伤害", value: 7000 },
      { key: "basis.directBaseDamage", group: "basis", label: "直伤基础伤害", value: 10000 },
      { key: "bonus.damage", group: "bonus", label: "增伤乘区", value: 1.3 },
      { key: "result.finalDamage", group: "result", label: "最终伤害", value: 13000 },
    ].map(row => ({ ...row, displayValue: String(row.value) }))
    const wrapper = mount(DamageWhiteBox, {
      attachTo: document.body,
      props: { damage: { finalDamage: 13000, events: [
        { id: "direct", kind: "direct", count: 1, finalDamage: 13000, whiteBoxRows: rows },
      ] } },
    })
    try {
      const tiles = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
      expect(tiles).toHaveLength(2)
      expect(tiles[0]!.text()).toContain("直伤基础伤")
      expect(tiles[0]!.text()).toContain("10,000")
      await wrapper.get("[data-testid='whitebox-open-details']").trigger("click")
      await wrapper.vm.$nextTick()
      expect(document.body.querySelectorAll(".damage-detail-row")).toHaveLength(rows.length)
      expect(document.body.textContent).toContain("生命附加伤害")
    } finally {
      wrapper.unmount()
    }
  })

  it("disambiguates duplicate event names by polarity and stun state and folds polarized disorder base components", () => {
    const wrapper = mount(DamageWhiteBox, {
      props: {
        damage: {
          finalDamage: 100000,
          totalFinalDamage: 100000,
          selectedEventId: "pol-1",
          events: [
            {
              id: "reg-1",
              kind: "anomaly",
              settlementType: "disorder",
              label: "感电紊乱",
              count: 1,
              finalDamage: 60000,
              input: { kind: "anomaly", settlementType: "disorder", disorderType: "regular", stunned: true },
              whiteBoxRows: [{ key: "result.finalDamage", group: "result", label: "最终伤害", value: 60000, displayValue: "60000" }],
            },
            {
              id: "pol-1",
              kind: "anomaly",
              settlementType: "disorder",
              label: "感电紊乱",
              count: 2,
              finalDamage: 40000,
              input: { kind: "anomaly", settlementType: "disorder", disorderType: "polarized", stunned: false },
              whiteBoxRows: [
                { key: "basis.atk", group: "basis", label: "局内攻击力", value: 2203.15, displayValue: "2203.15" },
                { key: "skill.disorderMultiplier", group: "skill", label: "紊乱倍率", value: 2.175, displayValue: "217.5%" },
                { key: "skill.polarizedAdditionalDamage", group: "skill", label: "极性紊乱附加伤害", value: 4512, displayValue: "4512" },
                { key: "basis.polarizedBaseDamage", group: "basis", label: "极性紊乱基础伤害", value: 9303.851, displayValue: "9303.851" },
                { key: "bonus.damage", group: "bonus", label: "增伤乘区", value: 1.3, displayValue: "1.3" },
                { key: "result.finalDamage", group: "result", label: "最终伤害", value: 40000, displayValue: "40000" },
              ],
            },
          ],
        },
      },
    })

    const options = wrapper.getComponent(NSelect).props("options") as Array<{ label: string, value: string }>
    expect(options[0]?.label).toBe("感电紊乱 · 失衡")
    expect(options[1]?.label).toBe("感电紊乱（极性） · 非失衡 ×2")
    const tiles = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
    expect(tiles).toHaveLength(2)
    expect(tiles[0]!.text()).toContain("极性基础伤")
    expect(tiles[0]!.text()).toContain("9,303.9")
    wrapper.unmount()
  })

  it.each(["pinned", "footer", "narrow"])("targets the original settlement row from %s without inheriting a hovered row", async route => {
    const wrapper = mountWhiteBox({ damage: { whiteBoxRows: [
      { key: "extra.count", group: "extra", label: "事件次数", value: 2, sources: [{ label: "配置" }] },
      { key: "result.emberSettlement", group: "result", label: "烬灭", value: 1234, formula: "此前烬痕 + 本次积攒" },
    ] } })
    try {
      const stage = wrapper.get("[data-testid='whitebox-settlement-stage']")
      if (route === "narrow") {
        window.innerWidth = 1280
        window.dispatchEvent(new Event("resize"))
        await wrapper.vm.$nextTick()
        expect(stage.attributes("aria-haspopup")).toBe("dialog")
        expect(stage.attributes("aria-expanded")).toBeUndefined()
      }
      await stage.trigger("click")
      if (route === "pinned") {
        document.querySelector<HTMLButtonElement>(".whitebox-pop-details-btn")!.click()
      } else if (route === "footer") {
        await wrapper.get("[data-testid='whitebox-open-details']").trigger("click")
      }
      await wrapper.vm.$nextTick()
      expect(wrapper.getComponent(DamageWhiteBoxDetailsModal).props("initialRowKey")).toBe("result.emberSettlement")
      expect(document.querySelector("[data-active-detail-row]")?.getAttribute("data-row-key")).toBe("result.emberSettlement")
    } finally {
      wrapper.unmount()
      window.innerWidth = 1600
    }
  })

  it("does not inherit the last preview in the leave buffer when opening details", async () => {
    vi.useFakeTimers()
    const wrapper = mountWhiteBox()
    try {
      const tile = wrapper.findAll(".damage-whitebox-tile")[1]
      await tile.trigger("mouseenter")
      await vi.advanceTimersByTimeAsync(150)
      await tile.trigger("mouseleave")
      await wrapper.get("[data-testid='whitebox-open-details']").trigger("click")
      expect(wrapper.getComponent(DamageWhiteBoxDetailsModal).props("initialRowKey")).toBeNull()
      expect(document.querySelector("[data-testid='damage-details-inspector'] h3")?.textContent).toBe("技能倍率")
    } finally {
      wrapper.unmount()
      vi.useRealTimers()
    }
  })

  it("renders settlement derivation stage for Wanzhou ember and M6 echo settlements instead of an empty grid", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1600 })
    const wrapper = mount(DamageWhiteBox, {
      attachTo: document.body,
      props: {
        damage: {
          finalDamage: 1200000,
          totalFinalDamage: 1200000,
          selectedEventId: "3-red::ember",
          events: [
            {
              id: "3-red::ember",
              kind: "emberSettlement",
              label: "烬灭",
              count: 1,
              finalDamage: 750000,
              whiteBoxRows: [{
                key: "result.emberSettlement",
                group: "result",
                label: "烬灭",
                formula: "此前烬痕 350000 + 本次积攒 400000",
                value: 750000,
                displayValue: "750000",
              }],
            },
            {
              id: "9-final::echo",
              kind: "emberSettlement",
              label: "六影追加烬灭",
              count: 1,
              finalDamage: 450000,
              whiteBoxRows: [{
                key: "result.emberEchoSettlement",
                group: "result",
                label: "六影追加烬灭",
                formula: "本次此愿积攒 400000 × 112.5%",
                value: 450000,
                displayValue: "450000",
              }],
            },
          ],
        },
      },
    })

    const stage = wrapper.get("[data-testid='whitebox-settlement-stage']")
    expect(stage.text()).toContain("烬灭")
    expect(stage.text()).toContain("派生结算")
    expect(stage.text()).toContain("此前烬痕 350000 + 本次积攒 400000")
    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("750,000")
    await stage.trigger("click")
    expect(stage.attributes("aria-expanded")).toBe("true")
    expect(wrapper.find(".damage-whitebox-sum").attributes("aria-expanded")).toBe("false")
    await wrapper.get(".damage-whitebox-sum").trigger("click")
    expect(stage.attributes("aria-expanded")).toBe("false")
    expect(wrapper.findAll(".whitebox-trigger-pin")).toHaveLength(1)
    await stage.trigger("click")
    await wrapper.get("[data-testid='whitebox-open-details']").trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.querySelector("[data-testid='damage-details-inspector']")?.textContent).toContain("烬灭")
    expect(document.querySelector("[data-active-detail-row]")?.getAttribute("data-row-key")).toBe("result.emberSettlement")
    document.querySelector<HTMLButtonElement>(".damage-details-footer button")!.click()
    await wrapper.vm.$nextTick()
    expect(stage.attributes("aria-expanded")).toBe("false")
    expect(wrapper.findAll(".whitebox-trigger-pin")).toHaveLength(0)

    await wrapper.findAll("[data-testid='whitebox-event-share-segment']")[1]!.trigger("click")
    await wrapper.vm.$nextTick()
    expect(wrapper.get("[data-testid='whitebox-settlement-stage']").text()).toContain("六影追加烬灭")
    expect(wrapper.get("[data-testid='whitebox-settlement-stage']").text()).toContain("本次此愿积攒 400000 × 112.5%")

    wrapper.unmount()
    document.body.innerHTML = ""
  })

  it("preserves pinned row focus when clicking header open-details (even after mousedown) and follows explicit selectedEventId updates", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1600 })
    const wrapper = mountWhiteBox({ contextKey: "miyabi" })
    const tiles = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")

    // 固定第 2 格（防御乘区）
    await tiles[1]!.trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent).toContain("防御乘区")

    // 真实点击卡头「查看详情」先触发 document mousedown，不能提前清空 activeKey 导致丢定位
    const headerDetailsBtn = wrapper.get("[data-testid='whitebox-open-details']")
    headerDetailsBtn.element.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    await headerDetailsBtn.trigger("click")
    await wrapper.vm.$nextTick()

    const inspector = document.body.querySelector("[data-testid='damage-details-inspector']")
    expect(inspector?.textContent).toContain("防御乘区")

    // 若 props.damage.selectedEventId 发生显式变化（如循环编辑器显式切事件），应跟随新事件
    await wrapper.setProps({
      damage: {
        ...damage,
        selectedEventId: "disorder-1",
      },
    })
    await wrapper.vm.$nextTick()
    expect(wrapper.text()).toContain("烈霜霜寒紊乱（星见雅）")

    wrapper.unmount()
    document.body.innerHTML = ""
  })

  it("displays deterministic single-hit displayDamage while preserving full precision in popover and keeping expected uncapped", async () => {
    Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: 1600 })
    const wrapper = mount(DamageWhiteBox, {
      attachTo: document.body,
      props: {
        damage: {
          finalDamage: 132541.1062,
          totalFinalDamage: 132541.1062,
          displayTotalDamage: 132542,
          selectedEventId: "sheer-hit",
          events: [
            {
              id: "sheer-hit",
              kind: "sheer",
              label: "强化特殊技：墨痕化形",
              count: 1,
              singleDamage: 132541.1062,
              finalDamage: 132541.1062,
              displaySingleDamage: 132542,
              displayDamage: 132542,
              input: { kind: "sheer", critMode: "crit" },
              panelSnapshot: { critRate: 0.72 },
              damageVariants: {
                expected: { singleDamage: 112345.2, finalDamage: 112345.2 },
                crit: { singleDamage: 132541.1062, finalDamage: 132541.1062, displaySingleDamage: 132542, displayDamage: 132542 },
                nonCrit: { singleDamage: 47134.106, finalDamage: 47134.106, displaySingleDamage: 47135, displayDamage: 47135 },
              },
              whiteBoxRows: [
                { key: "basis.sheerForce", group: "basis", label: "局内贯穿力", value: 2752.4672, displayValue: "2752.4672", formula: "局外贯穿力 2708 + 局内增量 44.4672" },
                {
                  key: "basis.sheerForceBreakdown",
                  group: "basis",
                  label: "贯穿力换算",
                  value: 2752.4672,
                  displayValue: "2752.4672",
                  formulaLines: [
                    "局外取整：生命 20147.57 → 20148（向上取整），攻击 2316.7 → 2316（向下取整）",
                    "局外贯穿力 = ⌊20148 × 10%⌋（2014）+ ⌊2316 × 30%⌋（694） = 2708",
                    "局内贯穿力 = 局外 2708 + 局内生命增量 0 × 10%（0）+ 局内攻击增量 148.224 × 30%（44.4672）+ 局内固定贯穿力 0 = 2752.4672",
                  ],
                },
                { key: "result.finalDamage", group: "result", label: "最终伤害", value: 132541.1062, displayValue: "132541.1062", details: ["实机单次跳字（向上取整）：132542（理论值 132541.1062）"] },
              ],
            },
          ],
        },
      },
    })

    // Deterministic single hit displays ceiled popup 132,542
    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("132,542")
    // Counterfactual expected stays theoretical (112,345, not ceiled to 112,346), nonCrit displays ceiled 47,135
    const counterfactuals = wrapper.findAll("[data-testid='whitebox-counterfactual-variant']")
    expect(counterfactuals.find(el => el.text().includes("期望"))?.text()).toContain("112,345")
    expect(counterfactuals.find(el => el.text().includes("非暴击"))?.text()).toContain("47,135")

    // Popover shows full 4-decimal precision (2,752.4672) and pre/post rounding lines
    const tiles = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
    await tiles[0]!.trigger("click")
    await wrapper.vm.$nextTick()
    const popoverText = document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent ?? ""
    expect(popoverText).toContain("2,752.4672")
    expect(popoverText).toContain("20147.57 → 20148")
    expect(popoverText).toContain("2316.7 → 2316")
    expect(popoverText).toContain("44.4672")

    wrapper.unmount()
    document.body.innerHTML = ""
  })
})
