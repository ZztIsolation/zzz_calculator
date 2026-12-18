import { mount } from "@vue/test-utils"
import PanelStatTable from "@/components/PanelStatTable.vue"

describe("PanelStatTable", () => {
  const panel = {
    hp: 18165.2,
    atk: 2249,
    def: 625,
    critRate: 0.578,
    critDmg: 1.716,
    sheerForce: 1509.39,
    impact: 93,
    anomalyProficiency: 99,
    anomalyMastery: 92,
    energyRegen: 1.56,
    penFlat: 36,
    penRatio: 0,
    dmgBonus: 0,
  }

  it("shows sheer force after attack when enabled for rupture agents", () => {
    const wrapper = mount(PanelStatTable, {
      props: {
        panel,
        includeSheerForce: true,
      },
    })

    const labels = wrapper.findAll("tbody th").map(item => item.text())
    expect(labels.slice(0, 3)).toEqual(["生命值", "攻击力", "贯穿力"])
    expect(wrapper.text()).toContain("1,509.4")
  })

  it("hides zero sheer force when not enabled for non-rupture agents", () => {
    const wrapper = mount(PanelStatTable, {
      props: {
        panel: {
          ...panel,
          sheerForce: 0,
        },
      },
    })

    const labels = wrapper.findAll("tbody th").map(item => item.text())
    expect(labels).not.toContain("贯穿力")
  })

  it("truncates anomaly mastery like the in-game panel without changing the input", () => {
    const precisePanel = {
      ...panel,
      anomalyProficiency: 520,
      anomalyMastery: 195.96,
    }
    const wrapper = mount(PanelStatTable, {
      props: {
        panel: precisePanel,
      },
    })

    const masteryRow = wrapper.findAll("tr").find(row => row.text().includes("异常掌控"))
    const proficiencyRow = wrapper.findAll("tr").find(row => row.text().includes("异常精通"))
    expect(masteryRow?.text()).toContain("195")
    expect(masteryRow?.text()).not.toContain("196")
    expect(proficiencyRow?.text()).toContain("520")
    expect(proficiencyRow?.text()).not.toContain("520.0")
    expect(precisePanel.anomalyMastery).toBe(195.96)
  })

  it("highlights only configured stat names while leaving values unchanged", () => {
    const wrapper = mount(PanelStatTable, {
      props: {
        panel,
        includeSheerForce: true,
        importantStats: ["atk", "critRate", "sheerForce"],
      },
    })

    const rows = wrapper.findAll("tr")
    for (const label of ["攻击力", "暴击率", "贯穿力"]) {
      const row = rows.find(item => item.find("th").text() === label)
      expect(row?.find("th").classes()).toContain("panel-stat-important")
      expect(row?.find("td").classes()).not.toContain("panel-stat-important")
    }
    expect(rows.find(item => item.find("th").text() === "暴击伤害")?.find("th").classes())
      .not.toContain("panel-stat-important")
  })

  it("shows out-of-combat and in-combat values side by side without deriving deltas", () => {
    const wrapper = mount(PanelStatTable, {
      props: {
        panel,
        inCombatPanel: { ...panel, atk: 2749, critRate: 0.578, critDmg: 1.616 },
      },
    })

    expect(wrapper.findAll("thead th").map(item => item.text())).toEqual(["属性", "局外", "局内"])
    const row = (label: string) => wrapper.findAll("tbody tr").find(item => item.find("th").text() === label)!
    expect(row("攻击力").findAll("td").map(cell => cell.text())).toEqual(["2,249", "2,749"])
    // 不做增量推导：没有加减号小字、没有红绿标记、没有对比 tooltip
    expect(wrapper.find("small").exists()).toBe(false)
    expect(wrapper.find(".panel-stat-up").exists()).toBe(false)
    expect(wrapper.find(".panel-stat-down").exists()).toBe(false)
    expect(wrapper.find("td[title]").exists()).toBe(false)
  })

  it("shows an em dash on the side without panel data", () => {
    const outOnly = mount(PanelStatTable, { props: { panel } })
    const outRow = outOnly.findAll("tbody tr")[0]!
    expect(outRow.findAll("td").map(cell => cell.text())).toEqual(["18,166", "—"])

    const inOnly = mount(PanelStatTable, { props: { panel: null, inCombatPanel: panel } })
    const inRow = inOnly.findAll("tbody tr")[0]!
    expect(inRow.findAll("td").map(cell => cell.text())).toEqual(["—", "18,165"])
  })

  it("separates out-of-combat HP ceil / ATK-DEF-AM floor from in-combat nearest-integer HP/ATK/Sheer display without mutating input", () => {
    const officialSample = {
      ...panel,
      hp: 19163.09,
      atk: 2076.64,
      def: 943.504,
      anomalyMastery: 195.96,
      sheerForce: 2538,
    }
    const inCombatSample = {
      ...panel,
      hp: 20148 * 1.05, // 21155.4 -> 21,155 (must NOT ceil in-combat HP to 21,156)
      atk: 2259 + 144.576, // 2403.576 -> 2,404 (+145)
      def: 2422.472,
      anomalyMastery: 163.8,
      sheerForce: 2708 + 44.4672, // 2752.4672 -> 2,752 (+44)
    }
    const wrapper = mount(PanelStatTable, {
      props: {
        panel: officialSample,
        inCombatPanel: inCombatSample,
        includeSheerForce: true,
      },
    })
    const rowCells = (label: string) =>
      wrapper.findAll("tbody tr").find(row => row.find("th").text() === label)!.findAll("td").map(cell => cell.text())

    expect(rowCells("生命值")).toEqual(["19,164", "21,155"])
    expect(rowCells("攻击力")).toEqual(["2,076", "2,404"])
    expect(rowCells("防御力")).toEqual(["943", "2,422"])
    expect(rowCells("异常掌控")).toEqual(["195", "163"])
    expect(rowCells("贯穿力")).toEqual(["2,538", "2,752"])
    expect(officialSample.hp).toBe(19163.09)
    expect(officialSample.atk).toBe(2076.64)
    expect(officialSample.def).toBe(943.504)
    expect(inCombatSample.hp).toBe(21155.4)
    expect(inCombatSample.sheerForce).toBeCloseTo(2752.4672, 6)

    // Verified in-game samples around 21,000 HP: 20650*1.05=21682.5 -> 21,682; 18139*1.05=19045.95 -> 19,046
    const sampleB = mount(PanelStatTable, {
      props: {
        panel: { ...panel, hp: 20650, atk: 2259, sheerForce: 2742 },
        inCombatPanel: { ...panel, hp: 20650 * 1.05, atk: 3259, sheerForce: 3145.25 },
        includeSheerForce: true,
      },
    })
    const cellsB = (label: string) =>
      sampleB.findAll("tbody tr").find(row => row.find("th").text() === label)!.findAll("td").map(cell => cell.text())
    expect(cellsB("生命值")).toEqual(["20,650", "21,682"])
    expect(cellsB("贯穿力")).toEqual(["2,742", "3,145"])

    const sampleBNo5 = mount(PanelStatTable, {
      props: {
        panel: { ...panel, hp: 18139, atk: 2211, sheerForce: 2476 },
        inCombatPanel: { ...panel, hp: 18139 * 1.05, atk: 3211, sheerForce: 2866.695 },
        includeSheerForce: true,
      },
    })
    const cellsBNo5 = (label: string) =>
      sampleBNo5.findAll("tbody tr").find(row => row.find("th").text() === label)!.findAll("td").map(cell => cell.text())
    expect(cellsBNo5("生命值")).toEqual(["18,139", "19,046"])
    expect(cellsBNo5("贯穿力")).toEqual(["2,476", "2,867"])
  })

  it("keeps every stat name unhighlighted without a configuration", () => {
    const wrapper = mount(PanelStatTable, { props: { panel } })

    expect(wrapper.findAll("th.panel-stat-important")).toHaveLength(0)
  })

  it("filters rows to important stats when focusImportantOnly is enabled and falls back cleanly if none are configured", () => {
    const filtered = mount(PanelStatTable, {
      props: {
        panel,
        importantStats: ["atk", "critRate", "critDmg"],
        focusImportantOnly: true,
      },
    })
    expect(filtered.findAll("tbody th").map(item => item.text())).toEqual(["攻击力", "暴击率", "暴击伤害"])

    const fallback = mount(PanelStatTable, {
      props: {
        panel,
        importantStats: [],
        focusImportantOnly: true,
      },
    })
    expect(fallback.findAll("tbody tr").length).toBeGreaterThan(3)
  })

  it("includes the character's elemental damage bonus in the bottom damage row and only emphasizes changed in-combat values", () => {
    const wrapper = mount(PanelStatTable, {
      props: {
        panel: { ...panel, fireDmg: 0.3, dmgBonus: 0 },
        inCombatPanel: { ...panel, atk: 2749, fireDmg: 0.3, dmgBonus: 1.278 },
        damageElement: "fire",
      },
    })

    const rows = wrapper.findAll("tbody tr")
    const dmgRow = rows.find(item => item.find("th").text() === "火伤/通用增伤")
    expect(dmgRow).toBeTruthy()
    expect(dmgRow!.findAll("td").map(cell => cell.text())).toEqual(["30%", "157.8%"])
    expect(dmgRow!.find(".panel-stat-in").classes()).toContain("is-changed")

    // 未变化的局内数值（如生命值、暴击率）不加 is-changed，避免无差别加粗稀释有效 Buff
    const hpRow = rows.find(item => item.find("th").text() === "生命值")!
    expect(hpRow.find(".panel-stat-in").classes()).not.toContain("is-changed")
    const atkRow = rows.find(item => item.find("th").text() === "攻击力")!
    expect(atkRow.find(".panel-stat-in").classes()).toContain("is-changed")
    expect(wrapper.get("table").classes()).not.toContain("is-extended-rows")

    const ruptureWrapper = mount(PanelStatTable, {
      props: {
        panel,
        includeSheerForce: true,
      },
    })
    expect(ruptureWrapper.get("table").classes()).toContain("is-extended-rows")
  })

  it("formats energy regen as points per second instead of percentage and supports highlighting", () => {
    const wrapper = mount(PanelStatTable, {
      props: {
        panel: { ...panel, energyRegen: 1.56 },
        inCombatPanel: { ...panel, energyRegen: 2.28 },
        importantStats: ["energyRegen"],
      },
    })

    const energyRow = wrapper.findAll("tbody tr").find(row => row.find("th").text() === "能量自动回复")
    expect(energyRow).toBeTruthy()
    expect(energyRow?.find("th").classes()).toContain("panel-stat-important")
    expect(energyRow?.findAll("td").map(cell => cell.text())).toEqual(["1.56", "2.28"])
    expect(energyRow?.text()).not.toContain("%")
  })
})
