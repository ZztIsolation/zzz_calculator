import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import SchemeReservationConflictModal from "@/components/workbench/SchemeReservationConflictModal.vue"

vi.mock("naive-ui", () => ({
  NModal: {
    name: "NModal",
    props: ["show", "title", "closable", "maskClosable", "closeOnEsc"],
    emits: ["update:show"],
    template: '<section v-if="show" v-bind="$attrs" :data-closable="String(closable ?? true)" :data-mask-closable="String(maskClosable ?? true)" :data-close-on-esc="String(closeOnEsc ?? true)"><h2>{{ title }}</h2><slot /><slot name="footer" /></section>',
  },
  NAlert: {
    template: '<aside role="alert"><slot /></aside>',
  },
  NButton: {
    props: ["disabled", "type", "loading"],
    emits: ["click"],
    template: '<button type="button" :disabled="disabled" :data-loading="loading || undefined" @click="$emit(\'click\', $event)"><slot /></button>',
  },
}))

const discsById: Record<string, any> = {
  "disc-1": { id: "disc-1", setName: "啄木鸟电音", partition: 1, mainStat: { stat: "hpFlat", value: 2200 } },
  "disc-4": { id: "disc-4", setName: "折枝剑歌", partition: 4, mainStat: { stat: "critDmg", value: 48 } },
}

const agentNames: Record<string, string> = {
  "agent-a": "角色甲",
  "agent-b": "角色乙",
}

function mountConflictModal(overrides: Record<string, any> = {}) {
  return mount(SchemeReservationConflictModal, {
    props: {
      enabled: true,
      show: true,
      mode: {
        title: "整套锁定存在冲突",
        copy: "当前方案含其他角色专属盘或已主动排除的盘。",
        action: "确认锁定当前方案",
      },
      conflicts: [
        { kind: "reserved-other", discId: "disc-1", currentAgentId: "agent-a", requestedAgentId: "agent-b" },
        { kind: "excluded-current", discId: "disc-4", requestedAgentId: "agent-b" },
      ],
      busy: false,
      resolveDisc: (conflict: any) => discsById[conflict.discId],
      formatSetName: (disc: any) => disc?.setName ?? "未知套装",
      formatMainStat: (stat: any) => `${stat?.stat} ${stat?.value}`,
      formatAgentName: (id: string) => agentNames[id] ?? id,
      ...overrides,
    },
  })
}

describe("SchemeReservationConflictModal", () => {
  it("renders nothing when reservation UI flag is disabled", () => {
    const wrapper = mountConflictModal({ enabled: false })
    expect(wrapper.find('[data-layout-surface="reservation-conflict"]').exists()).toBe(false)
  })

  it("renders reservation transfer and explicit-exclusion conflict rows and emits confirm/cancel", async () => {
    const wrapper = mountConflictModal()
    const surface = wrapper.get('[data-layout-surface="reservation-conflict"]')

    expect(wrapper.find("h2").text()).toBe("整套锁定存在冲突")
    expect(surface.text()).toContain("啄木鸟电音 · 1号位")
    expect(surface.text()).toContain("角色甲 → 角色乙")
    expect(surface.text()).toContain("折枝剑歌 · 4号位")
    expect(surface.text()).toContain("已被角色乙主动排除")

    const buttons = wrapper.findAll("button")
    await buttons[0]!.trigger("click")
    expect(wrapper.emitted("update:show")?.[0]).toEqual([false])

    await buttons[1]!.trigger("click")
    expect(wrapper.emitted("confirm")).toHaveLength(1)
  })

  it("disables cancel, locks modal dismissal props, and blocks update:show while busy", async () => {
    const idleWrapper = mountConflictModal({ busy: false })
    const idleModal = idleWrapper.get("section")
    expect(idleModal.attributes("data-closable")).toBe("true")
    expect(idleModal.attributes("data-mask-closable")).toBe("true")
    expect(idleModal.attributes("data-close-on-esc")).toBe("true")

    const wrapper = mountConflictModal({ busy: true })
    const modal = wrapper.get("section")
    expect(modal.attributes("data-closable")).toBe("false")
    expect(modal.attributes("data-mask-closable")).toBe("false")
    expect(modal.attributes("data-close-on-esc")).toBe("false")
    const buttons = wrapper.findAll("button")
    expect(buttons[0]!.attributes("disabled")).toBeDefined()
    expect(buttons[1]!.attributes("data-loading")).toBe("true")

    await wrapper.getComponent({ name: "NModal" }).vm.$emit("update:show", false)
    expect(wrapper.emitted("update:show")).toBeUndefined()
  })
})
