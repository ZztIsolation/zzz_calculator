import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import TeammateInlinePicker from "@/components/TeammateInlinePicker.vue"

const options = [
  { value: "yaojiayin", label: "耀嘉音", attribute: "ether", specialty: "support", importStatus: "imported" as const },
  { value: "soukaku", label: "苍角", attribute: "ice", specialty: "support" },
  { value: "hoshimi_miyabi", label: "星见雅", attribute: "frost", specialty: "anomaly" },
  { value: "lighter", label: "莱特", attribute: "fire", specialty: "stun" },
]

describe("TeammateInlinePicker", () => {
  it("renders official attribute and specialty icons, folds frost into ice, supports pinyin search, and resets filters", async () => {
    const wrapper = mount(TeammateInlinePicker, {
      props: {
        slotIndex: 0,
        options,
        hasImportHistory: true,
        canCancel: true,
      },
    })

    // Frost folds into canonical ice filter pill with official icon
    const iceChip = wrapper.get('[data-picker-attr="ice"]')
    expect(iceChip.get("img").attributes("src")).toBe("/assets/agent-filters/ice.png")
    await iceChip.trigger("click")
    expect(wrapper.findAll(".ta-agent-card").map(card => card.attributes("data-teammate-id"))).toEqual([
      "soukaku",
      "hoshimi_miyabi",
    ])

    // Specialty filter intersects with attribute filter
    const supportChip = wrapper.get('[data-picker-spec="support"]')
    expect(supportChip.get("img").attributes("src")).toBe("/assets/agent-filters/support.png")
    await supportChip.trigger("click")
    expect(wrapper.findAll(".ta-agent-card").map(card => card.attributes("data-teammate-id"))).toEqual(["soukaku"])

    // Reset button clears all filters
    await wrapper.get('[data-testid="teammate-picker-reset"]').trigger("click")
    expect(wrapper.findAll(".ta-agent-card")).toHaveLength(4)

    // Unified pinyin alias search from agentTaxonomy ("yjy" -> 耀嘉音)
    await wrapper.get('[data-testid="teammate-picker-search"] input').setValue("yjy")
    expect(wrapper.findAll(".ta-agent-card").map(card => card.attributes("data-teammate-id"))).toEqual(["yaojiayin"])
  })
})
