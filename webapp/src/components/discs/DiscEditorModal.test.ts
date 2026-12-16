import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import DiscEditorModal from "@/components/discs/DiscEditorModal.vue"
import { fixedEditorSubStats } from "@/components/discs/discsHelpers"

vi.mock("naive-ui", () => ({
  NModal: {
    props: ["show", "title"],
    emits: ["update:show"],
    template: '<section v-if="show"><h2>{{ title }}</h2><slot /><slot name="footer" /></section>',
  },
  NButton: {
    props: ["disabled", "type", "loading"],
    emits: ["click"],
    template: '<button type="button" :disabled="disabled" :data-loading="loading || undefined" @click="$emit(\'click\', $event)"><slot /></button>',
  },
  NCheckbox: {
    props: ["checked"],
    emits: ["update:checked"],
    template: '<label><input type="checkbox" :checked="checked" @change="$emit(\'update:checked\', $event.target.checked)" /><slot /></label>',
  },
  NInputNumber: {
    props: ["value"],
    emits: ["update:value"],
    template: '<input type="number" :value="value" @input="$emit(\'update:value\', Number($event.target.value))" />',
  },
  NSelect: {
    props: ["value", "options", "placeholder"],
    emits: ["update:value"],
    template: `
      <select :value="value ?? ''" :data-placeholder="placeholder" @change="$emit('update:value', $event.target.value)">
        <option value="">{{ placeholder || '' }}</option>
        <option v-for="opt in options" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
      </select>
    `,
  },
  NTag: {
    template: "<span><slot /></span>",
  },
}))

const SUB_STEPS: Record<string, number> = {
  hpFlat: 112,
  atkFlat: 19,
  defFlat: 15,
  hpPct: 3,
  atkPct: 3,
  defPct: 4.8,
  critRate: 2.4,
  critDmg: 4.8,
  anomalyProficiency: 9,
  penFlat: 9,
}

describe("DiscEditorModal", () => {
  it("renders four blank substats with '选择属性' placeholder, computes roll values, and emits save/delete", async () => {
    const draft = {
      setId: "woodpecker_electro",
      partition: 1,
      rarity: "S",
      level: 15,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: fixedEditorSubStats([], SUB_STEPS),
      locked: false,
    }

    const wrapper = mount(DiscEditorModal, {
      props: {
        show: true,
        isEditing: true,
        draft,
        saving: false,
        setOptions: [{ label: "啄木鸟电音", value: "woodpecker_electro" }],
        mainStatOptions: [{ label: "生命值", value: "hpFlat" }],
        allowedSubStatKeys: Object.keys(SUB_STEPS),
        subStatSteps: SUB_STEPS,
        validationMessage: "",
        reservationUiEnabled: true,
        renderSetOptionLabel: (opt: any) => opt.label,
      },
    })

    expect(wrapper.get('[data-layout-surface="drive-disc-editor"]').exists()).toBe(true)
    expect(wrapper.findAll('[data-layout-surface="drive-disc-substat"]')).toHaveLength(4)
    expect(wrapper.get('[aria-label="副词条 1 类型"]').attributes("data-placeholder")).toBe("选择属性")
    expect(wrapper.get('[aria-label="副词条 1 换算结果"]').text()).toBe("待选择")
    expect(wrapper.text()).not.toContain("原始 JSON")

    await wrapper.get('[aria-label="副词条 1 类型"]').setValue("critDmg")
    await wrapper.get('[aria-label="副词条 1 词条数"]').setValue("4")
    expect(wrapper.get('[aria-label="副词条 1 换算结果"]').text()).toBe("19.2%")

    // Sibling substat select excludes already chosen critDmg and mainStat hpFlat
    const row2Values = wrapper.get('[aria-label="副词条 2 类型"]').findAll("option").map(opt => opt.attributes("value"))
    expect(row2Values).not.toContain("critDmg")
    expect(row2Values).not.toContain("hpFlat")

    const deleteBtn = wrapper.findAll("button").find(btn => btn.text() === "删除")!
    await deleteBtn.trigger("click")
    expect(wrapper.emitted("requestDelete")).toHaveLength(1)

    const saveBtn = wrapper.findAll("button").find(btn => btn.text() === "保存")!
    await saveBtn.trigger("click")
    expect(wrapper.emitted("save")).toHaveLength(1)
  })
})
