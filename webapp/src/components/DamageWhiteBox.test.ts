import { mount } from "@vue/test-utils"
import { NSelect } from "naive-ui"
import { afterEach, describe, expect, it, vi } from "vitest"
import DamageWhiteBox from "@/components/DamageWhiteBox.vue"
import { WHITEBOX_SOURCE_POPOVER_OPEN_DELAY } from "@/composables/useWhiteBoxSourcePopover"

describe("DamageWhiteBox", () => {
  afterEach(() => {
    document.body.innerHTML = ""
  })
  it("shows three anomaly outcomes, current mode and guaranteed-CRIT counterfactual without changing configuration", async () => {
    const event = {
      id: "assault", kind: "anomaly", settlementType: "attribute", count: 2, finalDamage: 20000,
      input: { kind: "anomaly", anomalyEffect: "assault", critMode: "nonCrit" },
      critInfo: { available: true, effectiveMode: "nonCrit", critRate: 1, critDmg: 0.5 },
      damageVariants: { expected: { finalDamage: 30000 }, crit: { finalDamage: 30000 }, nonCrit: { finalDamage: 20000 } },
    }
    const wrapper = mount(DamageWhiteBox, { props: { damage: { events: [event] } } })
    expect(wrapper.text()).toContain("当前模式：非暴击")
    expect(wrapper.text()).toContain("非暴击（对照） 20,000")
    expect(wrapper.get('.damage-selected-variant').text()).toContain("非暴击")
    await wrapper.get('.damage-selected-variant').trigger('click')
    expect(event.input.critMode).toBe("nonCrit")
    await wrapper.setProps({ damage: { events: [{ ...event, critInfo: { ...event.critInfo, available: false }, damageVariants: undefined }] } })
    expect(wrapper.find('.damage-selected-variants').exists()).toBe(false)
    expect(wrapper.find('.damage-current-mode').exists()).toBe(false)
    wrapper.unmount()
  })

  it.each([
    [undefined, "乱流 · 烈霜（星见雅） ×1"],
    ["手动命名事件", "乱流 · 手动命名事件 ×1"],
  ])("uses the shared turbulence title while retaining authored label %s", (label, expected) => {
    const wrapper = mount(DamageWhiteBox, { props: { damage: { events: [{
      id: "turbulence", kind: "anomaly", settlementType: "turbulence", count: 1,
      label: label ?? "乱流（烈霜乱流）", finalDamage: 1500,
      input: { kind: "anomaly", settlementType: "turbulence", anomalyEffect: "frost_frozen", count: 1, label },
    }] } } })
    expect(wrapper.find(".damage-whitebox-current").text()).toContain(expected)
    expect((wrapper.getComponent(NSelect).props("options") as any[])[0].label).toContain(expected)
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

  it("shows the selected skill event, multiplier tiles, floating formula popover, event variants, and a compact event select", async () => {
    const wrapper = mountWhiteBox()

    expect(wrapper.text()).toContain("普通攻击 / 强化普攻：霜月 / 三段蓄力斩击伤害倍率 ×2")
    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("本事件")
    expect(wrapper.find(".damage-whitebox-sum").text()).toContain("1,235")
    expect(wrapper.text()).not.toContain("总计 3,457")
    expect(wrapper.text()).toContain("期望 389,141")
    expect(wrapper.text()).not.toContain("389,141.437")
    expect(wrapper.find(".damage-event-select .n-select").exists()).toBe(true)
    const options = wrapper.getComponent(NSelect).props("options") as Array<{ label: string, value: string }>
    expect(options.map(option => option.value)).toEqual(["direct-1", "disorder-1"])
    expect(options[0]?.label).toContain("1,235")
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

      // 悬停已展开时滑向相邻格即时切换
      await tiles()[0]!.trigger("mouseenter")
      await wrapper.vm.$nextTick()
      expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent).toContain("技能倍率")

      await tiles()[1]!.trigger("click")
      await wrapper.vm.$nextTick()
      expect(tiles()[1]!.attributes("aria-expanded")).toBe("true")
      popover = document.body.querySelector("[data-testid='whitebox-floating-popover']") as HTMLElement
      expect(popover.querySelector("[data-testid='whitebox-popover-pinned']")?.textContent).toContain("已固定")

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
      expect(wrapper.text()).toContain("烈霜霜寒紊乱（星见雅） ×1")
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
      expect(wrapper.text()).toContain("烈霜霜寒紊乱（星见雅） ×1")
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
                sources: [
                  { id: "disc-sub-atk", label: "驱动盘｜副词条 攻击力%", category: "driveDisc", categoryLabel: "驱动盘", displayValue: "21%（面板 +201.72，7 条）", value: 201.72 },
                ],
                sourceGroups: [
                  {
                    key: "atk",
                    label: "局内攻击力",
                    totalDisplayValue: "3000",
                    items: [
                      { id: "disc-sub-atk", label: "驱动盘｜副词条 攻击力%", category: "driveDisc", categoryLabel: "驱动盘", displayValue: "21%（面板 +201.72，7 条）", value: 201.72 },
                    ],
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

    const tiles = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
    expect(tiles).toHaveLength(3)
    expect(tiles.map(tile => tile.attributes("aria-expanded"))).toEqual(["false", "false", "false"])

    await tiles[0]!.trigger("click")
    await wrapper.vm.$nextTick()
    const popover = document.body.querySelector("[data-testid='whitebox-floating-popover']") as HTMLElement
    expect(popover).not.toBeNull()
    expect(popover.textContent).toContain("驱动盘｜副词条 攻击力%")
    expect(popover.textContent).toContain("21%（面板 +201.72，7 条）")

    await tiles[1]!.trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent).toContain("1. 第一段 = 5000")

    await wrapper.get("[data-testid='whitebox-open-details']").trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain("伤害详情")
    expect(document.body.querySelectorAll(".damage-detail-row").length).toBe(4)

    wrapper.unmount()
    document.body.innerHTML = ""
  })

  it("moves derived ember deposit next to event result to keep 9 sharp multipliers in 3x3 and folds >12 intermediate rows", async () => {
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

    // 挽昼 9 个真乘区回落至 3×3，本次积攒烬痕移到结果条并列显示整数千分位
    expect(wrapper.findAll("[data-testid='whitebox-multiplier-tile']")).toHaveLength(9)
    expect(wrapper.find(".damage-whitebox-grid").classes()).not.toContain("damage-whitebox-grid--cols-4")
    const derivedTile = wrapper.get("[data-testid='whitebox-derived-tile']")
    expect(derivedTile.text()).toContain("积攒烬痕")
    expect(derivedTile.text()).toContain("501,521")
    await derivedTile.trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent).toContain("实际伤害 619162 × 81%")

    // 去重重复技能大类前缀
    expect((wrapper.getComponent(NSelect).props("options") as any[])[0].label).toContain("普通攻击：执旌 / 伤害倍率")
    expect((wrapper.getComponent(NSelect).props("options") as any[])[0].label).not.toContain("普通攻击 / 普通攻击：执旌")

    expect(wrapper.find(".damage-selected-variants").classes()).toContain("damage-selected-variants--grid")
    expect(wrapper.text()).toContain("一次锐暴 480,000")
    expect(wrapper.text()).toContain("二次锐暴 680,000")
    expect(wrapper.text()).toContain("烬灭合计 120,000")
    expect(wrapper.text()).toContain("待引爆烬痕 45,000")

    // 真 10 项乘区走无空缺 12 栅格布局
    const tenRows = [
      ...sharpNineRows,
      { key: "extra.count", group: "extra", label: "事件次数", formula: "×2", displayValue: "2" },
      { key: "result.finalDamage", group: "result", label: "最终伤害", displayValue: "500,000" },
    ]
    await wrapper.setProps({
      damage: {
        finalDamage: 500000,
        totalFinalDamage: 500000,
        events: [{ id: "ten-1", kind: "direct", label: "十乘区", count: 2, finalDamage: 500000, whiteBoxRows: tenRows }],
      },
    })
    expect(wrapper.find(".damage-whitebox-grid").classes()).toContain("damage-whitebox-grid--cols-4")
    expect(wrapper.find(".damage-whitebox-grid").classes()).toContain("damage-whitebox-grid--n-10")

    // 超过 12 项时：既支持异常增伤合计折叠，也支持异放中间推导项折叠到异放最终倍率
    const releaseOverflowRows = [
      ...Array.from({ length: 10 }, (_, idx) => ({ key: `base-${idx}`, label: `乘区 ${idx + 1}`, displayValue: "1.1" })),
      { key: "extra.releaseConversionSource", group: "extra", label: "转换数据来源", formula: "异常精通", displayValue: "420" },
      { key: "extra.releaseFormula.main", group: "extra", label: "异放公式：倍率", formula: "420 × 0.08%", displayValue: "33.6%" },
      { key: "skill.releaseMultiplier", group: "skill", label: "异放最终倍率", formula: "原始倍率 × 33.6%", displayValue: "180%" },
      { key: "result.finalDamage", group: "result", label: "最终伤害", displayValue: "900,000" },
    ]
    await wrapper.setProps({
      damage: {
        finalDamage: 900000,
        totalFinalDamage: 900000,
        events: [{ id: "release-overflow-1", kind: "anomaly", label: "异放", count: 1, finalDamage: 900000, whiteBoxRows: releaseOverflowRows }],
      },
    })
    const releaseFolded = wrapper.findAll("[data-testid='whitebox-multiplier-tile']")
    expect(releaseFolded).toHaveLength(11)
    const releaseMergedTile = releaseFolded.find(t => t.text().includes("异放最终倍率"))!
    await releaseMergedTile.trigger("click")
    await wrapper.vm.$nextTick()
    const releasePopoverText = document.body.querySelector("[data-testid='whitebox-floating-popover']")?.textContent ?? ""
    expect(releasePopoverText).toContain("转换数据来源")
    expect(releasePopoverText).toContain("异放公式：倍率")

    // 打开详情弹窗必须保留全部 14 条原始行（原始行守恒）
    await wrapper.get("[data-testid='whitebox-open-details']").trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.querySelectorAll(".damage-detail-row").length).toBe(releaseOverflowRows.length)

    wrapper.unmount()
    document.body.innerHTML = ""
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
    expect(wrapper.text()).toContain("烈霜霜寒紊乱（星见雅） ×1")

    wrapper.unmount()
    document.body.innerHTML = ""
  })
})
