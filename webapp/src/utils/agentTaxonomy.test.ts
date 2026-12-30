import { describe, expect, it } from "vitest"
import {
  agentSearchHaystack,
  attributeFilterIcon,
  buildAttributeFilterOptions,
  buildSpecialtyFilterOptions,
  canonicalFilterAttribute,
  specialtyFilterIcon,
  TEAMMATE_SPECIALTY_ORDER,
} from "@/utils/agentTaxonomy"

describe("agentTaxonomy", () => {
  it("folds sub-attributes into canonical 7-attribute groups while keeping Lumiflux distinct", () => {
    expect(canonicalFilterAttribute("frost")).toBe("ice")
    expect(canonicalFilterAttribute("liaoyuan")).toBe("fire")
    expect(canonicalFilterAttribute("xuanmo")).toBe("ether")
    expect(canonicalFilterAttribute("honed_edge")).toBe("physical")
    expect(canonicalFilterAttribute("lumiflux")).toBe("lumiflux")

    const options = buildAttributeFilterOptions(["frost", "fire", "xuanmo", "honed_edge", "lumiflux"])
    expect(options.map(item => item.value)).toEqual(["fire", "ice", "ether", "physical", "lumiflux"])
    expect(options.find(item => item.value === "ice")?.icon).toBe("/assets/agent-filters/ice.png")
  })

  it("provides official icons and configurable ordering for specialties", () => {
    const options = buildSpecialtyFilterOptions(["attack", "support", "stun"], TEAMMATE_SPECIALTY_ORDER)
    expect(options.map(item => item.value)).toEqual(["support", "stun", "attack"])
    expect(specialtyFilterIcon("support")).toBe("/assets/agent-filters/support.png")
    expect(attributeFilterIcon("frost")).toBe("/assets/agent-filters/ice.png")
  })

  it("matches pinyin, initials, raw sub-attribute, and grouped attribute in unified haystack", () => {
    const miyabi = { id: "hoshimi_miyabi", name: { zhCN: "星见雅" }, attribute: "frost", specialty: "anomaly" }
    const miyabiHaystack = agentSearchHaystack(miyabi)
    expect(miyabiHaystack).toContain("xjy")
    expect(miyabiHaystack).toContain("烈霜")
    expect(miyabiHaystack).toContain("冰属性")

    const qianxia = { value: "qianxia", label: "千夏", attribute: "ether", specialty: "support" }
    expect(agentSearchHaystack(qianxia)).toContain("qx")

    const seed = { id: "seed", name: { zhCN: "「席德」" }, attribute: "electric", specialty: "attack" }
    expect(agentSearchHaystack(seed)).toContain("xide")
    expect(agentSearchHaystack(seed)).toContain("席德")

    const zhuYuan = { id: "zhu_yuan", name: { zhCN: "朱鸢" }, attribute: "ether", specialty: "attack" }
    expect(agentSearchHaystack(zhuYuan)).toContain("zhuyuan")
    expect(agentSearchHaystack(zhuYuan)).toContain("zy")
  })
})
