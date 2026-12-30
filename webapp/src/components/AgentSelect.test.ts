import { DOMWrapper, flushPromises, mount, type VueWrapper } from "@vue/test-utils"
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest"
import AgentSelect from "@/components/AgentSelect.vue"

function agent(id: string, specialty: string, attribute = "physical", rarity = "S", zhName?: string) {
  return {
    id,
    name: { zhCN: zhName ?? `角色${id}`, en: `Agent ${id}` },
    specialty,
    attribute,
    rarity,
    images: { portrait: `/${id}.png` },
  }
}

const items = [
  agent("sunbringer", "armorer", "liaoyuan", "S", "挽昼"),
  agent("attack-a", "attack", "fire", "A"),
  agent("anomaly-a", "anomaly", "physical", "S"),
  agent("anomaly-b", "anomaly", "ether", "S"),
  agent("stun", "stun", "electric", "S"),
  agent("rupture", "rupture", "honed_edge", "S"),
  agent("future", "future-specialty", "physical", "S"),
  agent("missing", "", "physical", "S"),
]

let wrapper: VueWrapper | undefined

beforeAll(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }))
  Object.defineProperty(HTMLElement.prototype, "scrollTo", { configurable: true, value() {} })
  Object.defineProperty(HTMLElement.prototype, "scrollIntoView", { configurable: true, value() {} })
})

afterEach(() => {
  wrapper?.unmount()
  wrapper = undefined
  document.body.innerHTML = ""
  localStorage.clear()
})

function mountSelect(value = "anomaly-a", available = items, importedAgentIds: string[] = []) {
  wrapper = mount(AgentSelect, {
    attachTo: document.body,
    props: { items: available, value, importedAgentIds },
  })
  return wrapper
}

async function openPicker() {
  await wrapper!.get('[data-testid="agent-select-trigger"]').trigger("click")
  await flushPromises()
  return new DOMWrapper(document.body).get('[data-testid="agent-picker-modal"]')
}

const gridIds = (modal: DOMWrapper<Element>) =>
  modal.findAll('[data-testid="agent-picker-grid"] [data-agent-id]').map(card => card.attributes("data-agent-id"))

describe("AgentSelect", () => {
  it("shows the variant name with its base attribute icon and updates both on switch", async () => {
    const selected = mountSelect("sunbringer")
    const meta = selected.get(".agent-select-meta")
    expect(meta.text()).toContain("燎源 · 锋御")
    expect(meta.get("img").attributes("src")).toBe("/assets/agent-filters/fire.png")
    await selected.setProps({ value: "attack-a" })
    expect(meta.text()).toContain("火属性")
    await selected.setProps({ value: "anomaly-a" })
    expect(meta.get("img").attributes("src")).toBe("/assets/agent-filters/physical.png")
  })

  it("renders a unified identity trigger and preserves fixed catalog order inside the visual roster modal", async () => {
    const selected = mountSelect("anomaly-a")
    expect(selected.get(".agent-select-display img").attributes("src")).toBe("/anomaly-a.png")
    expect(selected.get(".agent-select-display").text()).toContain("角色anomaly-a")
    expect(selected.get(".agent-select-display").text()).toContain("异常")
    expect(selected.get(".agent-select-display").text()).toContain("切换")

    const modal = await openPicker()
    expect(gridIds(modal)).toEqual(items.map(item => item.id))
    expect(modal.findAll("[data-agent-category]").map(btn => btn.text()))
      .toEqual(["强攻", "异常", "命破", "锋御", "击破", "future-specialty", "其他"])

    // Filter by specialty without emitting until a card is clicked.
    await modal.get('[data-agent-category="attack"]').trigger("click")
    expect(gridIds(modal)).toEqual(["attack-a"])
    expect(selected.emitted("update:value")).toBeUndefined()

    // Toggle specialty off and filter by attribute.
    await modal.get('[data-agent-category="attack"]').trigger("click")
    await modal.get('[data-agent-attribute="fire"]').trigger("click")
    expect(gridIds(modal)).toEqual(["sunbringer", "attack-a"])

    await modal.get('[data-agent-id="sunbringer"]').trigger("click")
    expect(selected.emitted("update:value")).toEqual([["sunbringer"]])
  })

  it("supports imported-only filtering and keeps recent picks in a separate strip without reordering the main grid", async () => {
    localStorage.setItem("zzz-calculator.webapp.recentAgents.v1", JSON.stringify(["stun", "sunbringer"]))
    const selected = mountSelect("anomaly-a", items, ["sunbringer", "anomaly-b"])
    const modal = await openPicker()

    // Recent strip appears independently while the full roster preserves catalog order.
    const recentIds = modal.findAll("[data-recent-agent-id]").map(chip => chip.attributes("data-recent-agent-id"))
    expect(recentIds).toEqual(["stun", "sunbringer"])
    expect(gridIds(modal)).toEqual(items.map(item => item.id))

    // Toggle imported-only filter.
    await modal.get('[data-testid="agent-picker-imported-only"]').trigger("click")
    await flushPromises()
    expect(gridIds(modal)).toEqual(["sunbringer", "anomaly-b"])
    expect(modal.find('[data-testid="agent-picker-recent"]').exists()).toBe(false)

    await modal.get('[data-agent-id="anomaly-b"]').trigger("click")
    expect(selected.emitted("update:value")).toEqual([["anomaly-b"]])
  })

  it("groups special attributes for discovery while preserving exact labels and searches", async () => {
    const roster = [
      agent("hoshimi_miyabi", "anomaly", "frost"),
      agent("ellen_joe", "attack", "ice"),
      agent("promeia", "anomaly", "ice"),
      agent("yixuan", "rupture", "xuanmo"),
      agent("ye_shunguang", "attack", "honed_edge"),
      agent("remielle_dan", "anomaly", "lumiflux"),
    ]
    const selected = mountSelect("hoshimi_miyabi", roster, ["hoshimi_miyabi"])
    const modal = await openPicker()
    const input = modal.get('[data-testid="agent-picker-search"] input')
    expect(modal.findAll("[data-agent-attribute]").map(btn => btn.text())).toEqual(["冰", "以太", "物理", "流明"])
    expect(modal.get('[data-agent-attribute="ice"] img').attributes("src")).toBe("/assets/agent-filters/ice.png")
    expect(modal.get('[data-agent-category="anomaly"] img').attributes("src")).toBe("/assets/agent-filters/anomaly.png")
    for (const [group, id, label] of [
      ["physical", "ye_shunguang", "凛刃"],
      ["ether", "yixuan", "玄墨"],
      ["lumiflux", "remielle_dan", "流明"],
    ]) {
      await modal.get(`[data-agent-attribute="${group}"]`).trigger("click")
      expect(gridIds(modal)).toEqual([id])
      expect(modal.get(".agent-picker-card-meta-text").text()).toContain(label)
    }
    await modal.get('[data-agent-attribute="ice"]').trigger("click")
    expect(gridIds(modal)).toEqual(["hoshimi_miyabi", "ellen_joe", "promeia"])
    await modal.get('[data-agent-category="anomaly"]').trigger("click")
    expect(gridIds(modal)).toEqual(["hoshimi_miyabi", "promeia"])
    expect(modal.get(".agent-picker-card-meta-text").text()).toBe("烈霜 · 异常")
    await input.setValue("冰 异常")
    expect(gridIds(modal)).toEqual(["hoshimi_miyabi", "promeia"])
    await input.setValue("烈霜")
    expect(gridIds(modal)).toEqual(["hoshimi_miyabi"])
    await modal.get('[data-testid="agent-picker-imported-only"]').trigger("click")
    await new DOMWrapper(document.body).get(".agent-filter-clear").trigger("click")
    expect(gridIds(modal)).toEqual(roster.map(item => item.id))
    expect((input.element as HTMLInputElement).value).toBe("")
    expect(selected.emitted("update:value")).toBeUndefined()
  })

  it("searches by English name and pinyin and selects with the keyboard", async () => {
    const selected = mountSelect("")
    const modal = await openPicker()
    const input = modal.get('[data-testid="agent-picker-search"] input')

    await input.setValue("wanzhou")
    await flushPromises()
    expect(gridIds(modal)).toEqual(["sunbringer"])

    await input.setValue("Agent attack-a")
    await flushPromises()
    expect(gridIds(modal)).toEqual(["attack-a"])

    await input.trigger("keydown", { key: "Enter", code: "Enter" })
    expect(selected.emitted("update:value")?.at(-1)).toEqual(["attack-a"])
  })

  it("handles an unavailable value and closes cleanly on Escape without emitting", async () => {
    const selected = mountSelect("unavailable")
    expect(selected.find(".agent-select-display").exists()).toBe(false)
    expect(selected.get('[data-testid="agent-select-trigger"]').text()).toContain("选择角色")

    const modal = await openPicker()
    const input = modal.get('[data-testid="agent-picker-search"] input')
    await input.trigger("keydown", { key: "Enter", code: "Enter" })
    expect(selected.emitted("update:value")).toBeUndefined()

    await input.trigger("keydown", { key: "Escape", code: "Escape" })
    await flushPromises()
    expect(selected.get('[data-testid="agent-select-trigger"]').attributes("aria-expanded")).toBe("false")
  })
})
