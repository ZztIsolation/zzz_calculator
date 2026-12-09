import { mount } from "@vue/test-utils"
import { NSelect } from "naive-ui"
import DamageWhiteBox from "@/components/DamageWhiteBox.vue"

describe("DamageWhiteBox", () => {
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
    expect(wrapper.find(".damage-whitebox-current strong").text()).toBe(expected)
    expect((wrapper.getComponent(NSelect).props("options") as any[])[0].label).toContain(expected)
    expect(wrapper.text()).not.toContain("乱流（烈霜乱流）")
    wrapper.unmount()
  })

  function mountWhiteBox() {
    return mount(DamageWhiteBox, {
      props: {
        damage,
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

  it("shows the selected skill event, formulas, event variants, and a compact event select", () => {
    const wrapper = mountWhiteBox()

    expect(wrapper.text()).toContain("当前白盒")
    expect(wrapper.text()).toContain("普通攻击 / 强化普攻：霜月 / 三段蓄力斩击伤害倍率 ×2")
    expect(wrapper.text()).toContain("本事件 1,235")
    expect(wrapper.text()).toContain("总计 3,457")
    expect(wrapper.text()).toContain("期望 389,141")
    expect(wrapper.text()).not.toContain("389,141.437")
    expect(wrapper.find(".damage-event-select .n-select").exists()).toBe(true)
    const options = wrapper.getComponent(NSelect).props("options") as Array<{ label: string, value: string }>
    expect(options.map(option => option.value)).toEqual(["direct-1", "disorder-1"])
    expect(options[0]?.label).toContain("1,235")
    expect(options.map(option => option.label).join("|")).not.toContain("技能组")
    expect(wrapper.findAll(".damage-event-button")).toHaveLength(0)
    expect(wrapper.text()).not.toContain("结算面板")
    expect(wrapper.text()).toContain("技能倍率")
    expect(wrapper.text()).toContain("520%")
    expect(wrapper.text()).toContain("减防后防御（减防/无视防御）= 953 × (1 - 20%) - 0")
    expect(wrapper.text()).toContain("防御乘区 = 794 / (794 + 762.4)")
    expect(wrapper.findAll(".damage-whitebox-current-values > span")).toHaveLength(2)
    expect(wrapper.findAll(".damage-whitebox-row")).toHaveLength(2)
    expect(wrapper.findAll(".damage-whitebox-row-value").map(row => row.text())).toEqual(["520%", "0.5101"])
  })

  it("collapses derivations behind each multiplier row and expands them on demand", async () => {
    const wrapper = mountWhiteBox()
    const rows = () => wrapper.findAll(".damage-whitebox-row")
    const derivationVisible = (index: number) => (rows()[index]!.get(".damage-whitebox-row-main").element as HTMLElement).style.display !== "none"

    expect(rows().map(row => row.get(".damage-whitebox-row-head").attributes("aria-expanded"))).toEqual(["false", "false"])
    expect(derivationVisible(1)).toBe(false)

    await rows()[1]!.get(".damage-whitebox-row-head").trigger("click")
    expect(derivationVisible(1)).toBe(true)
    expect(rows()[1]!.get(".damage-whitebox-row-head").attributes("aria-expanded")).toBe("true")

    await wrapper.get("[data-testid='whitebox-toggle-all']").trigger("click")
    expect([derivationVisible(0), derivationVisible(1)]).toEqual([true, true])
    expect(wrapper.get("[data-testid='whitebox-toggle-all']").text()).toBe("全部收起")

    await wrapper.get("[data-testid='whitebox-toggle-all']").trigger("click")
    expect([derivationVisible(0), derivationVisible(1)]).toEqual([false, false])
  })

  it("switches the visible white-box rows from the event select", async () => {
    const wrapper = mountWhiteBox()

    wrapper.getComponent(NSelect).vm.$emit("update:value", "disorder-1")
    await wrapper.vm.$nextTick()

    expect(wrapper.text()).toContain("当前白盒")
    expect(wrapper.text()).toContain("烈霜霜寒紊乱（星见雅） ×1")
    expect(wrapper.text()).toContain("紊乱倍率")
    expect(wrapper.text()).toContain("烈霜霜寒紊乱（星见雅）：450% + 10 × 7.5%")
    expect(wrapper.text()).not.toContain("防御乘区 = 794 / (794 + 762.4)")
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

    expect(wrapper.text()).toContain("本评分 12.346 × k")
  })

  it("shows row sources inside expanded derivations and opens the details modal from the toolbar", async () => {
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

    const rows = wrapper.findAll(".damage-whitebox-row")
    expect(rows[0]!.get(".damage-whitebox-row-head").attributes("aria-expanded")).toBe("false")
    expect(rows[1]!.get(".damage-whitebox-row-head").attributes("aria-expanded")).toBe("false")
    expect(rows[2]!.get(".damage-whitebox-row-head").attributes("aria-expanded")).toBe("false")
    expect(rows[3]!.get(".damage-whitebox-row-head").attributes("aria-expanded")).toBe("true")

    await rows[0]!.get(".damage-whitebox-row-head").trigger("click")
    const sourceBtn = rows[0]!.get("[data-testid='damage-source-trigger']")
    expect(sourceBtn.text()).toContain("来源 1")

    await sourceBtn.trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain("驱动盘｜副词条 攻击力%")
    expect(document.body.textContent).toContain("21%（面板 +201.72，7 条）")

    await rows[1]!.get(".damage-whitebox-row-head").trigger("click")
    expect(rows[1]!.text()).toContain("1. 第一段 = 5000")

    await wrapper.get("[data-testid='whitebox-open-details']").trigger("click")
    await wrapper.vm.$nextTick()
    expect(document.body.textContent).toContain("伤害详情")
    expect(document.body.querySelectorAll(".damage-detail-row").length).toBe(4)

    wrapper.unmount()
    document.body.innerHTML = ""
  })
})
