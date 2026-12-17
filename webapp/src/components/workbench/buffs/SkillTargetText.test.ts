import { describe, expect, it, vi } from "vitest"
import { mount } from "@vue/test-utils"
import { defineComponent, h } from "vue"
import SkillTargetText from "./SkillTargetText.vue"

vi.mock("naive-ui", () => ({
  NPopover: defineComponent({
    name: "NPopover",
    props: ["show", "trigger", "placement", "delay", "duration", "showArrow"],
    emits: ["update:show", "clickoutside"],
    setup(props, { slots }) {
      return () => h("span", { class: "n-popover-stub" }, [
        slots.trigger?.(),
        props.show ? h("div", { class: "n-popover-content" }, slots.default?.()) : null,
      ])
    },
  }),
}))

describe("SkillTargetText", () => {
  it("renders plain text inline when there are 3 or fewer skills", () => {
    const wrapper = mount(SkillTargetText, {
      props: { text: "暴击率% +15%（技能：连携技；终结技；特殊技）" },
    })
    expect(wrapper.text()).toBe("暴击率% +15%（技能：连携技；终结技；特殊技）")
    expect(wrapper.find(".skill-target-toggle").exists()).toBe(false)
  })

  it("opens on hover, supports pinning by click, and closes on clickoutside or Escape", async () => {
    const wrapper = mount(SkillTargetText, {
      props: {
        text: "贯穿增伤% +10%（技能：般岳/强化特殊技：狮子吼；般岳/强化特殊技：狮子吼·怒；般岳/普通攻击：倾山；般岳/普通攻击：摧岳）· 尾缀",
      },
    })

    const toggle = wrapper.get(".skill-target-toggle")
    const popover = wrapper.findComponent({ name: "NPopover" })

    expect(toggle.text()).toBe("适用 4 个技能")
    expect(wrapper.text()).toContain("贯穿增伤% +10%")
    expect(wrapper.text()).toContain("· 尾缀")
    expect(wrapper.find(".skill-target-popover").exists()).toBe(false)

    // 鼠标悬停展示，移出关闭
    await popover.vm.$emit("update:show", true)
    expect(toggle.attributes("aria-expanded")).toBe("true")
    expect(wrapper.findAll(".skill-target-popover-item").map(li => li.text())).toEqual([
      "般岳/强化特殊技：狮子吼",
      "般岳/强化特殊技：狮子吼·怒",
      "般岳/普通攻击：倾山",
      "般岳/普通攻击：摧岳",
    ])

    // 悬停中点击会固定浮层，移出后仍保持显示
    await toggle.trigger("click")
    await popover.vm.$emit("update:show", false)
    expect(toggle.classes()).toContain("is-pinned")
    expect(wrapper.find(".skill-target-popover").exists()).toBe(true)

    // 点击外部关闭固定浮层
    await popover.vm.$emit("clickoutside")
    expect(toggle.classes()).not.toContain("is-pinned")
    expect(wrapper.find(".skill-target-popover").exists()).toBe(false)

    // 再次点击打开后，按 Escape 关闭并阻止事件冒泡到父弹窗
    await toggle.trigger("click")
    expect(wrapper.find(".skill-target-popover").exists()).toBe(true)
    const escEvent = new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })
    const stopPropSpy = vi.spyOn(escEvent, "stopPropagation")
    toggle.element.dispatchEvent(escEvent)
    await wrapper.vm.$nextTick()
    expect(stopPropSpy).toHaveBeenCalledTimes(1)
    expect(wrapper.find(".skill-target-popover").exists()).toBe(false)
  })
})
