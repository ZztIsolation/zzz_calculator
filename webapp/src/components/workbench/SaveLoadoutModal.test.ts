import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import SaveLoadoutModal from "@/components/workbench/SaveLoadoutModal.vue"

vi.mock("naive-ui", () => ({
  NModal: {
    name: "NModal",
    props: ["show", "title", "maskClosable", "closeOnEsc", "closable"],
    emits: ["update:show"],
    template: '<section v-if="show" v-bind="$attrs"><h2>{{ title }}</h2><slot /><slot name="footer" /></section>',
  },
  NAlert: {
    props: ["title", "type"],
    template: '<aside role="alert" v-bind="$attrs"><strong>{{ title }}</strong><slot /></aside>',
  },
  NButton: {
    props: ["disabled", "type", "loading"],
    emits: ["click"],
    template: '<button type="button" v-bind="$attrs" :disabled="disabled" :data-loading="loading || undefined" @click="$emit(\'click\', $event)"><slot /></button>',
  },
  NInput: {
    props: ["value", "disabled", "placeholder"],
    emits: ["update:value"],
    template: '<input :value="value" :disabled="disabled" :placeholder="placeholder" @input="$emit(\'update:value\', $event.target.value)" />',
  },
  NTag: {
    template: "<span><slot /></span>",
  },
}))

function mountSaveModal(overrides: Record<string, any> = {}) {
  return mount(SaveLoadoutModal, {
    props: {
      show: true,
      name: "硫磺石 · 露西+派派 · 1216-1",
      title: "存为套装",
      busy: false,
      summaryText: "啄木鸟4+爵士2 · 有效副词条 31",
      missingSlots: [],
      error: "",
      discCount: 6,
      ...overrides,
    },
  })
}

describe("SaveLoadoutModal", () => {
  it("renders summary, missing-slot warning, and emits name updates and save", async () => {
    const wrapper = mountSaveModal({
      missingSlots: [2, 5],
      discCount: 4,
    })

    expect(wrapper.get('[data-testid="save-loadout-modal"]').exists()).toBe(true)
    expect(wrapper.get('[data-layout-surface="save-loadout"]').text()).toContain("缺失 2、5 号位")
    expect(wrapper.text()).toContain("啄木鸟4+爵士2 · 有效副词条 31")
    expect(wrapper.text()).not.toContain("六槽完整")
    expect(wrapper.find('[data-testid="save-loadout-error"]').exists()).toBe(false)

    await wrapper.get("input").setValue("自定义火队预设")
    expect(wrapper.emitted("update:name")?.[0]).toEqual(["自定义火队预设"])

    await wrapper.get('[data-testid="confirm-save-loadout"]').trigger("click")
    expect(wrapper.emitted("save")).toHaveLength(1)
  })

  it("disables save when discCount is zero and locks dismissal while busy", async () => {
    const emptyWrapper = mountSaveModal({ discCount: 0 })
    expect(emptyWrapper.get('[data-testid="confirm-save-loadout"]').attributes("disabled")).toBeDefined()

    const busyWrapper = mountSaveModal({ busy: true })
    expect(busyWrapper.get("input").attributes("disabled")).toBeDefined()
    expect(busyWrapper.get('[data-testid="cancel-save-loadout"]').attributes("disabled")).toBeDefined()
    expect(busyWrapper.get('[data-testid="confirm-save-loadout"]').attributes("disabled")).toBeDefined()
    expect(busyWrapper.get('[data-testid="confirm-save-loadout"]').attributes("data-loading")).toBe("true")

    // Attempting to close via NModal @update:show(false) while busy is ignored
    busyWrapper.findComponent({ name: "NModal" }).vm.$emit("update:show", false)
    expect(busyWrapper.emitted("cancel")).toBeUndefined()
    expect(busyWrapper.emitted("update:show")).toBeUndefined()
  })

  it("displays save error alert and emits cancel + update:show(false) when idle", async () => {
    const wrapper = mountSaveModal({
      error: "浏览器数据库响应超时，本次套装未保存。请稍后重试。",
    })

    expect(wrapper.get('[data-testid="save-loadout-error"]').text()).toContain("浏览器数据库响应超时")

    await wrapper.get('[data-testid="cancel-save-loadout"]').trigger("click")
    expect(wrapper.emitted("cancel")).toHaveLength(1)
    expect(wrapper.emitted("update:show")?.[0]).toEqual([false])
  })
})
