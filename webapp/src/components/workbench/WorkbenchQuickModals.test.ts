import { mount } from "@vue/test-utils"
import { describe, expect, it, vi } from "vitest"
import WorkbenchQuickModals from "@/components/workbench/WorkbenchQuickModals.vue"

vi.mock("naive-ui", () => ({
  NModal: {
    props: ["show", "title"],
    emits: ["update:show"],
    template: '<section v-if="show" v-bind="$attrs"><h2>{{ title }}</h2><slot /><slot name="footer" /></section>',
  },
  NAlert: {
    template: '<aside role="alert"><slot /></aside>',
  },
  NButton: {
    props: ["disabled", "type", "loading"],
    emits: ["click"],
    template: '<button type="button" v-bind="$attrs" :disabled="disabled" @click="$emit(\'click\', $event)"><slot /></button>',
  },
}))

function mountQuickModals(overrides: Record<string, any> = {}) {
  return mount(WorkbenchQuickModals, {
    props: {
      legacyTeammateReset: { show: false, busy: false },
      showEmptyTeamModal: false,
      luminescence: { show: false, event: null, valid: true, disabled: false },
      optimizerError: { show: false, message: "" },
      enemyTarget: { show: false, targetConfig: {}, meta: {}, damageElement: null, linkedBoss: null },
      ...overrides,
    },
    global: {
      stubs: {
        EnemyTargetConfigPanel: {
          emits: ["update:targetConfig", "changeBoss", "detachBoss"],
          template: '<div class="enemy-panel-stub"><button type="button" class="emit-boss" @click="$emit(\'changeBoss\')">换Boss</button></div>',
        },
        LuminescenceParameterFields: {
          emits: ["update"],
          template: '<div class="luminescence-fields-stub"><button type="button" class="emit-lum" @click="$emit(\'update\', { teammateInitialAtk: 3000 })">改参数</button></div>',
        },
      },
    },
  })
}

describe("WorkbenchQuickModals", () => {
  it("handles legacy teammate reset and empty-team confirmation actions", async () => {
    const wrapper = mountQuickModals({
      legacyTeammateReset: { show: true, busy: false },
      showEmptyTeamModal: true,
    })

    expect(wrapper.get('[data-testid="legacy-teammate-reset-modal"]').exists()).toBe(true)
    expect(wrapper.get('[data-testid="empty-team-confirm-modal"]').exists()).toBe(true)

    await wrapper.get('[data-testid="legacy-teammate-reset-cancel"]').trigger("click")
    await wrapper.get('[data-testid="legacy-teammate-reset-confirm"]').trigger("click")
    await wrapper.get('[data-testid="empty-team-continue"]').trigger("click")
    await wrapper.get('[data-testid="empty-team-go-config"]').trigger("click")

    expect(wrapper.emitted("cancelLegacyTeammateReset")).toHaveLength(1)
    expect(wrapper.emitted("confirmLegacyTeammateReset")).toHaveLength(1)
    expect(wrapper.emitted("emptyTeamContinue")).toHaveLength(1)
    expect(wrapper.emitted("emptyTeamGoConfig")).toHaveLength(1)
  })

  it("renders luminescence parameter validation, optimizer error, and enemy target surfaces", async () => {
    const wrapper = mountQuickModals({
      luminescence: { show: true, event: { id: "lum-1" }, valid: false, disabled: false },
      optimizerError: { show: true, message: "已有驱动盘太少，无法组成 4+2 或 6 件同套。" },
      enemyTarget: { show: true, targetConfig: { def: 952.8 }, meta: {}, damageElement: "fire", linkedBoss: null },
    })

    const lumSurface = wrapper.get('[data-layout-surface="luminescence-params"]')
    expect(lumSurface.text()).toContain("请先填写有效的队友初始攻击力和耀变伤害占比。")
    await lumSurface.get(".emit-lum").trigger("click")
    expect(wrapper.emitted("updateLuminescence")?.[0]).toEqual([{ teammateInitialAtk: 3000 }])

    expect(wrapper.text()).toContain("已有驱动盘太少，无法组成 4+2 或 6 件同套。")

    const enemySurface = wrapper.get('[data-layout-surface="enemy-target"]')
    await enemySurface.get(".emit-boss").trigger("click")
    expect(wrapper.emitted("changeBoss")).toHaveLength(1)
  })
})
