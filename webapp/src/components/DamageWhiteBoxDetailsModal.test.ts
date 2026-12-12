import { mount, type VueWrapper } from "@vue/test-utils"
import { nextTick } from "vue"
import { afterEach, describe, expect, it } from "vitest"
import DamageWhiteBoxDetailsModal from "@/components/DamageWhiteBoxDetailsModal.vue"

const rows = [
  {
    key: "result.finalDamage",
    group: "result",
    groupLabel: "结果",
    label: "最终伤害",
    value: 5756.187,
    displayValue: "5756.187",
    formula: "3598.33 × 100% × 2.1112 × 1.1 × 0.4592 × 1 × 1.5",
  },
  {
    key: "target.stun",
    group: "target",
    groupLabel: "目标",
    label: "失衡乘区",
    value: 1.5,
    displayValue: "1.5",
    formula: "Boss 已失衡，使用失衡倍率 150%",
    sources: [
      { id: "stun-input", label: "敌方配置｜失衡倍率", displayValue: "1.5", value: 1.5 },
    ],
  },
  {
    key: "target.defense",
    group: "target",
    groupLabel: "目标",
    label: "防御乘区",
    value: 0.4592,
    displayValue: "0.4592",
    formulaLines: ["减防后防御 = 953", "防御乘区 = 794 / (794 + 953)"],
    sources: [
      { id: "defence-input", label: "敌方配置｜防御力", displayValue: "953", value: 953 },
      { id: "level-input", label: "等级系数", displayValue: "794", value: 794 },
    ],
  },
  {
    key: "bonus.damage",
    group: "bonus",
    groupLabel: "增伤",
    label: "增伤乘区",
    value: 1.2,
    displayValue: "1.2",
    neutral: true,
    formula: "1 + 通用/属性增伤 20%",
    details: ["分段明细：第一段", "分段明细：第二段"],
    sources: [
      {
        id: "stacked-buff",
        label: "测试层数 Buff",
        displayValue: "10%",
        value: 0.1,
        coverage: 0.5,
        stacks: 2,
        buffModifierFactor: 1.5,
        condition: "命中失衡目标",
      },
      {
        id: "disc-main",
        label: "驱动盘6号位｜主词条 攻击力%",
        displayValue: "30%（面板 +504.3）",
        value: 504.3,
      },
      {
        id: "disc-sub",
        label: "驱动盘｜副词条 攻击力%",
        displayValue: "21%（面板 +201.72，7 条）",
        value: 201.72,
      },
    ],
  },
  {
    key: "skill.multiplier",
    group: "skill",
    groupLabel: "技能",
    label: "技能倍率",
    value: 5.2,
    displayValue: "520%",
    formula: "普通攻击 LV12",
  },
  {
    key: "crit.ordinary",
    group: "crit",
    groupLabel: "暴击/专属",
    label: "暴击乘区",
    value: 2.1112,
    displayValue: "2.1112",
    formula: "50.6% × (1 + 219.6%) + (1 - 50.6%)",
  },
  {
    key: "basis.atk",
    group: "basis",
    groupLabel: "基础",
    label: "局内攻击力",
    value: 3598.33,
    displayValue: "3598.33",
    formula: "来自局内面板攻击力",
  },
  {
    key: "extra.count",
    group: "extra",
    groupLabel: "附加",
    label: "事件次数",
    value: 24,
    displayValue: "24",
    formula: "单次伤害 × 次数",
    sources: [{ id: "count-input", label: "事件配置｜次数", displayValue: "24", value: 24 }],
  },
]

function mountModal() {
  return mount(DamageWhiteBoxDetailsModal, {
    attachTo: document.body,
    props: {
      show: true,
      eventLabel: "普通攻击 ×24",
      modeLabel: "期望",
      eventValue: "962,869",
      rows,
    },
  })
}

function sourceButton(): HTMLButtonElement | null {
  return document.body.querySelector(".damage-source-trigger")
}

function popoverVisible(): boolean {
  const popover = document.body.querySelector(".damage-source-popover") as HTMLElement | null
  if (!popover) return false
  let element: HTMLElement | null = popover
  while (element) {
    const style = getComputedStyle(element)
    if (style.display === "none" || style.visibility === "hidden") return false
    element = element.parentElement
  }
  return true
}

let wrapper: VueWrapper | null = null

afterEach(() => {
  wrapper?.unmount()
  wrapper = null
  document.body.innerHTML = ""
})

describe("DamageWhiteBoxDetailsModal", () => {
  it("renders flat multiplier rows in contract order with formulas and details", () => {
    wrapper = mountModal()

    const rowLabels = [...document.body.querySelectorAll(".damage-detail-row .damage-detail-row-title > strong")]
      .map(element => element.textContent?.trim())
    expect(rowLabels).toEqual([
      "局内攻击力",
      "技能倍率",
      "暴击乘区",
      "增伤乘区",
      "失衡乘区",
      "防御乘区",
      "事件次数",
      "最终伤害",
    ])
    expect(document.body.textContent).toContain("伤害详情")
    expect(document.body.textContent).toContain("当前模式：期望")
    expect(document.body.textContent).toContain("962,869")
    expect(document.body.textContent).toContain("50.6% × (1 + 219.6%) + (1 - 50.6%)")
    expect(document.body.textContent).toContain("减防后防御 = 953")
    expect(document.body.textContent).toContain("分段明细：第一段")
    expect(document.body.querySelectorAll(".damage-detail-row--basis").length).toBe(1)
    expect(document.body.querySelectorAll(".damage-detail-row--target").length).toBe(2)
    const blockLabels = [...document.body.querySelectorAll(".damage-detail-block-label")]
      .map(element => element.textContent?.trim())
    expect(blockLabels).toContain("公式")
    expect(blockLabels).toContain("明细")
    expect(
      [...document.body.querySelectorAll(".damage-detail-chip")].some(chip => chip.textContent?.trim() === "中性"),
    ).toBe(true)
  })

  it("opens the scrollable source popover with roll breakdown and keeps it open while hovering the popover", async () => {
    wrapper = mountModal()
    const trigger = sourceButton()
    expect(trigger).not.toBeNull()
    expect(trigger!.getAttribute("aria-expanded")).toBe("false")

    trigger!.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }))
    await nextTick()

    expect(trigger!.getAttribute("aria-expanded")).toBe("true")
    expect(popoverVisible()).toBe(true)
    const popoverText = document.body.querySelector(".damage-source-popover")?.textContent ?? ""
    expect(popoverText).toContain("测试层数 Buff")
    expect(popoverText).toContain("覆盖率 50%")
    expect(popoverText).toContain("层数 ×2")
    expect(popoverText).toContain("驱动盘6号位｜主词条 攻击力%")
    expect(popoverText).toContain("驱动盘｜副词条 攻击力%")
    expect(popoverText).toContain("21%（面板 +201.72，7 条）")

    // Leaving the trigger and entering the popover must keep it open beyond the close delay.
    trigger!.dispatchEvent(new MouseEvent("mouseleave", { bubbles: true }))
    const popover = document.body.querySelector(".damage-source-popover") as HTMLElement
    popover.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }))
    await new Promise(resolve => setTimeout(resolve, 320))
    await nextTick()
    expect(trigger!.getAttribute("aria-expanded")).toBe("true")

    // Scrolling the details list clears the open popover cleanly.
    const scroller = document.body.querySelector(".damage-details-scroll") as HTMLElement
    scroller.dispatchEvent(new Event("scroll"))
    await nextTick()
    expect(trigger!.getAttribute("aria-expanded")).toBe("false")
  })

  it("renders grouped stat sections with totals, cap notes, and category badges", async () => {
    wrapper = mount(DamageWhiteBoxDetailsModal, {
      attachTo: document.body,
      props: {
        show: true,
        eventLabel: "执旌 ×1",
        modeLabel: "期望",
        eventValue: "100,000",
        rows: [
          {
            key: "crit.sharp",
            group: "crit",
            groupLabel: "暴击/专属",
            label: "锐暴乘区",
            value: 6.6048,
            displayValue: "6.6048",
            formula: "锐暴公式",
            sources: [
              { id: "s1", label: "蜃炎梦火（灼息）", category: "wEngine", categoryLabel: "音擎", displayValue: "20%", value: 0.2 },
              { id: "s2", label: "挽昼｜额外能力：领袖之证", category: "agent", categoryLabel: "角色", displayValue: "25%", value: 0.25 },
            ],
            sourceGroups: [
              {
                key: "critRate",
                label: "暴击率",
                totalDisplayValue: "210%",
                note: "有效上限 200%",
                items: [
                  { id: "s1", label: "蜃炎梦火（灼息）", category: "wEngine", categoryLabel: "音擎", displayValue: "20%", value: 0.2 },
                ],
              },
              {
                key: "lacerationDmg",
                label: "锐暴伤害",
                totalDisplayValue: "175%",
                items: [
                  { id: "s2", label: "挽昼｜额外能力：领袖之证", category: "agent", categoryLabel: "角色", displayValue: "25%", value: 0.25 },
                ],
              },
            ],
          },
        ],
      },
    })

    const trigger = sourceButton()
    expect(trigger).not.toBeNull()
    trigger!.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()

    const popover = document.body.querySelector(".damage-source-popover") as HTMLElement
    expect(popover).not.toBeNull()
    expect(popover.querySelectorAll(".damage-source-group")).toHaveLength(2)
    expect(popover.textContent).toContain("暴击率")
    expect(popover.textContent).toContain("合计 210%")
    expect(popover.textContent).toContain("有效上限 200%")
    expect(popover.textContent).toContain("锐暴伤害")
    expect(popover.textContent).toContain("合计 175%")
    expect(popover.textContent).toContain("音擎")
    expect(popover.textContent).toContain("蜃炎梦火（灼息）")
    expect(popover.textContent).toContain("角色")

    // Real pointer sequence (mousedown -> mouseup -> click) must close a click-opened popover on second click.
    trigger!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    trigger!.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }))
    trigger!.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(trigger!.getAttribute("aria-expanded")).toBe("false")
  })

  it("keeps click-opened popover on hover over another row, closes on Escape without closing the modal, and closes on Tab blur", async () => {
    wrapper = mountModal()
    const triggers = [...document.body.querySelectorAll(".damage-source-trigger")] as HTMLButtonElement[]
    expect(triggers.length).toBeGreaterThanOrEqual(2)
    const [firstTrigger, secondTrigger] = triggers

    firstTrigger!.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }))
    firstTrigger!.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }))
    firstTrigger!.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(firstTrigger!.getAttribute("aria-expanded")).toBe("true")

    // Hovering another trigger while first is click-pinned must not hijack it.
    secondTrigger!.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }))
    await nextTick()
    expect(firstTrigger!.getAttribute("aria-expanded")).toBe("true")
    expect(secondTrigger!.getAttribute("aria-expanded")).toBe("false")

    // Pressing Escape closes only the source popover, not the details modal.
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }))
    await nextTick()
    expect(firstTrigger!.getAttribute("aria-expanded")).toBe("false")
    expect(wrapper.emitted("update:show")).toBeUndefined()

    // Keyboard Tab blur to another focusable control closes a click-opened popover.
    firstTrigger!.dispatchEvent(new MouseEvent("click", { bubbles: true }))
    await nextTick()
    expect(firstTrigger!.getAttribute("aria-expanded")).toBe("true")
    firstTrigger!.dispatchEvent(new FocusEvent("blur", { relatedTarget: secondTrigger! }))
    await nextTick()
    expect(firstTrigger!.getAttribute("aria-expanded")).toBe("false")
  })

  it("switches events directly inside the modal when multiple events exist", async () => {
    wrapper = mount(DamageWhiteBoxDetailsModal, {
      attachTo: document.body,
      props: {
        show: true,
        eventLabel: "事件一",
        eventValue: "10,000",
        rows,
        selectedEventId: "ev-1",
        eventOptions: [
          { label: "事件一 | 10,000", value: "ev-1" },
          { label: "事件二 | 20,000", value: "ev-2" },
        ],
      },
    })

    const selectWrapper = wrapper.findComponent({ name: "Select" })
    expect(selectWrapper.exists()).toBe(true)
    selectWrapper.vm.$emit("update:value", "ev-2")
    await nextTick()
    expect(wrapper.emitted("update:selectedEventId")).toEqual([["ev-2"]])
  })
})
