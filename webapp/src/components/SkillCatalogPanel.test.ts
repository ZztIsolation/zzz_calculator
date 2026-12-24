import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import { nextTick } from "vue"
import { normalizeEventCountRange } from "@/components/workbench/calculation/calculationConfigHelpers"
import SkillCatalogPanel from "@/components/SkillCatalogPanel.vue"
import agentSkillsData from "../../../data/agent_skills.json"

const sunbringerSkillCatalog = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "sunbringer")
const miyabiSkillCatalog = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "hoshimi_miyabi")
const seedSkillCatalog = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "seed")
const zhuYuanSkillCatalog = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "zhu_yuan")
const yixuanSkillCatalog = (agentSkillsData as any).agentSkills.find((skill: any) => skill.id === "yixuan")

const stubs = {
  NInput: {
    props: ["value", "placeholder"],
    emits: ["update:value"],
    template: "<input type=\"text\" :value=\"value\" :placeholder=\"placeholder\" @input=\"$emit('update:value', $event.target.value)\">",
  },
  NScrollbar: {
    template: "<div><slot /></div>",
  },
}

describe("SkillCatalogPanel", () => {
  it.each([
    [undefined, null],
    [{ min: 0, max: 0, default: 2 }, { min: 0, max: 0, default: 0 }],
    [{ min: 2 }, { min: 2, max: null, default: 2 }],
    [{ min: 4, max: 1, default: 0 }, { min: 4, max: 4, default: 4 }],
    [{ min: "0.5", max: "3", default: "1.5" }, { min: 0.5, max: 3, default: 1.5 }],
    [{ min: 1, max: 6, default: 9 }, { min: 1, max: 6, default: 6 }],
  ])("keeps the catalog pick and editor count range in sync for %j", async (range, expected) => {
    const skillCatalog = structuredClone(sunbringerSkillCatalog)
    for (const category of skillCatalog.categories) {
      for (const move of category.moves) {
        for (const row of move.rows) row.eventCountRange = range
      }
    }
    const wrapper = mount(SkillCatalogPanel, {
      props: { skillCatalog, skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 }, mode: "add" },
      global: { stubs },
    })
    await wrapper.get('[data-testid^="skill-pick-"]').trigger("click")
    const picked = wrapper.emitted("pick")?.[0]?.[0] as any
    expect(picked.eventCountRange ?? null).toEqual(expected)
    expect(normalizeEventCountRange(range)).toEqual(expected)
    expect(normalizeEventCountRange(picked.eventCountRange)).toEqual(expected)
    wrapper.unmount()
  })

  it("searches across all categories by default using real Chinese row labels without leaking raw rowIds", async () => {
    const wrapper = mount(SkillCatalogPanel, {
      props: {
        skillCatalog: sunbringerSkillCatalog,
        skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
        mode: "add",
      },
      global: { stubs },
    })

    // 默认选中“全部”分类，覆盖全部大类招式且正确展示真实百分比倍率（不放大 100 倍）
    expect(wrapper.get('[data-testid="skill-cat-all"]').classes()).toContain("is-active")
    expect(wrapper.text()).toContain("1,961.8%")
    expect(wrapper.text()).toContain("161.9%")
    expect(wrapper.text()).not.toContain("196,180%")
    expect(wrapper.text()).not.toContain("maim")
    expect(wrapper.text()).not.toContain("damage_1")

    // 搜索中文段名“毁伤”，能跨大类精准搜出并点击发出正确 payload
    const search = wrapper.get('[data-testid="skill-catalog-search"] input')
    await search.setValue("毁伤")
    await nextTick()

    const picks = wrapper.findAll('[data-testid^="skill-pick-"]')
    expect(picks.length).toBeGreaterThan(0)
    expect(wrapper.text()).toContain("毁伤")
    expect(wrapper.text()).toContain("161.9%")
    expect(wrapper.text()).not.toContain("maim")

    await picks[0].trigger("click")
    const emitted = wrapper.emitted("pick")?.[0]?.[0] as any
    expect(emitted).toBeTruthy()
    expect(emitted.skillRef.rowId).toBe("maim")
    expect(emitted.skillMultiplier).toBe(161.9)
  })

  it("groups multi-hit moves under one heading with concise Chinese segment labels and filters by category", async () => {
    const wrapper = mount(SkillCatalogPanel, {
      props: {
        skillCatalog: miyabiSkillCatalog,
        skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
        mode: "replace",
        activeSkillRef: {
          agentSkillId: "hoshimi_miyabi",
          categoryId: "basic",
          moveId: "windflower_opening",
          rowId: "hit_1",
        },
      },
      global: { stubs },
    })

    const activeBtn = wrapper.get('[data-testid="skill-pick-basic-windflower_opening-hit_1"]')
    expect(activeBtn.classes()).toContain("is-active")
    expect(activeBtn.text()).toContain("一段")
    expect(activeBtn.text()).not.toContain("hit_1")

    // 切换大类过滤仅显示特殊技
    await wrapper.get('[data-testid="skill-cat-special"]').trigger("click")
    await nextTick()
    expect(wrapper.find('[data-testid="skill-pick-basic-windflower_opening-hit_1"]').exists()).toBe(false)
    expect(wrapper.findAll('[data-testid^="skill-pick-special-"]').length).toBeGreaterThan(0)
  })

  it("hides cinema-gated moves below minimumCinemaLevel and formats total-damage suffixes without duplicate 总伤", async () => {
    const zhuYuanC0 = mount(SkillCatalogPanel, {
      props: {
        skillCatalog: zhuYuanSkillCatalog,
        skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 },
        cinemaLevel: 0,
        mode: "select",
      },
      global: { stubs },
    })

    expect(zhuYuanC0.find('[data-testid="skill-cat-cinema"]').exists()).toBe(false)
    expect(zhuYuanC0.find('[data-testid="skill-pick-cinema-cinema_6_ether_afterglow_buckshot-single_buckshot"]').exists()).toBe(false)
    expect(zhuYuanC0.find('[data-testid="skill-pick-cinema-cinema_6_ether_afterglow_buckshot-four_buckshots"]').exists()).toBe(false)

    await zhuYuanC0.setProps({ cinemaLevel: 6 })
    await nextTick()

    expect(zhuYuanC0.find('[data-testid="skill-cat-cinema"]').exists()).toBe(true)
    const zhuYuanTotal = zhuYuanC0.get('[data-testid="skill-pick-cinema-cinema_6_ether_afterglow_buckshot-four_buckshots"]')
    expect(zhuYuanTotal.text()).toContain("四枚额外以太鹿弹总伤")
    expect(zhuYuanTotal.text()).not.toContain("总总伤")

    const seedWrapper = mount(SkillCatalogPanel, {
      props: {
        skillCatalog: seedSkillCatalog,
        skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 },
        cinemaLevel: 5,
        mode: "add",
      },
      global: { stubs },
    })
    expect(seedWrapper.find('[data-testid="skill-cat-cinema"]').exists()).toBe(false)
    expect(seedWrapper.find('[data-testid="skill-pick-cinema-cinema_6_heart_theory_laser-three_lasers"]').exists()).toBe(false)

    await seedWrapper.setProps({ cinemaLevel: 6 })
    await nextTick()
    const seedTotal = seedWrapper.get('[data-testid="skill-pick-cinema-cinema_6_heart_theory_laser-three_lasers"]')
    expect(seedTotal.text()).toContain("三道激光总伤")
    expect(seedTotal.text()).not.toContain("总总伤")

    const yixuanWrapper = mount(SkillCatalogPanel, {
      props: {
        skillCatalog: yixuanSkillCatalog,
        skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, cinema: 1 },
        cinemaLevel: 0,
        mode: "add",
      },
      global: { stubs },
    })
    expect(yixuanWrapper.find('[data-testid="skill-pick-cinema-cinema_1_clear_spirit_dao_heart_falling_thunder-damage"]').exists()).toBe(false)
    expect(yixuanWrapper.find('[data-testid="skill-pick-special-thousand_talismans_break-row_1783851000658"]').exists()).toBe(false)

    await yixuanWrapper.setProps({ cinemaLevel: 1 })
    await nextTick()
    expect(yixuanWrapper.find('[data-testid="skill-pick-cinema-cinema_1_clear_spirit_dao_heart_falling_thunder-damage"]').exists()).toBe(true)
    expect(yixuanWrapper.find('[data-testid="skill-pick-special-thousand_talismans_break-row_1783851000658"]').exists()).toBe(false)

    await yixuanWrapper.setProps({ cinemaLevel: 2 })
    await nextTick()
    expect(yixuanWrapper.find('[data-testid="skill-pick-special-thousand_talismans_break-row_1783851000658"]').exists()).toBe(true)
  })
})
