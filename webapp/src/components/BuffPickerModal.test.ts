import { mount, flushPromises } from "@vue/test-utils"
import { afterEach, describe, expect, it, vi } from "vitest"
import { nextTick } from "vue"
import BuffPickerModal from "@/components/BuffPickerModal.vue"
import agentsData from "../../../data/agents.json"
import agentSkillsData from "../../../data/agent_skills.json"
import fieldPeriods from "../../../tests/fixtures/field-periods.json"
import combatBuffCatalog from "../../../data/combat_buffs.json"
import wEnginesData from "../../../data/w_engines.json"

vi.mock("naive-ui", async () => {
  const { defineComponent, h, inject, provide } = await import("vue")
  const tabsKey = Symbol("tabs")

  return {
    NButton: {
      props: ["disabled"],
      emits: ["click"],
      template: "<button :disabled=\"disabled\" @click=\"$emit('click', $event)\"><slot /></button>",
    },
    NCheckbox: {
      props: ["checked", "disabled"],
      emits: ["update:checked"],
      template: "<label><input type=\"checkbox\" :checked=\"checked\" :disabled=\"disabled\" @change=\"$emit('update:checked', $event.target.checked)\"><slot /></label>",
    },
    NInput: {
      props: ["value", "placeholder", "size", "clearable"],
      emits: ["update:value"],
      template: "<input :placeholder=\"placeholder\" :value=\"value\" @input=\"$emit('update:value', $event.target.value)\">",
    },
    NInputNumber: {
      props: ["value", "disabled", "size"],
      emits: ["update:value"],
      template: "<input type=\"number\" :value=\"value\" :disabled=\"disabled\" @input=\"$emit('update:value', Number($event.target.value))\">",
    },
    NModal: {
      props: ["show", "closeOnEsc"],
      emits: ["update:show"],
      template: "<div v-if=\"show\" role=\"dialog\" :data-close-on-esc=\"String(closeOnEsc ?? true)\"><slot name=\"header-extra\" /><slot /><slot name=\"footer\" /></div>",
    },
    NScrollbar: {
      template: "<div><slot /></div>",
    },
    NRadioGroup: {
      props: ["value"],
      template: "<div><slot /></div>",
    },
    NRadioButton: {
      props: ["value", "label"],
      emits: ["click"],
      template: "<button type=\"button\" @click=\"$emit('click', $event)\">{{ label }}</button>",
    },
    NSelect: defineComponent({
      props: {
        value: { type: [String, Number, Array] },
        options: { type: Array, default: () => [] },
        multiple: { type: Boolean, default: false },
        clearable: { type: Boolean, default: false },
        disabled: { type: Boolean, default: false },
      },
      emits: ["update:value"],
      setup(props, { emit }) {
        return () => {
          const flatOptions = (props.options ?? []).flatMap((item: any) =>
            item?.type === "group" ? (item.children ?? []) : [item],
          )
          return h("select", {
            value: props.value,
            multiple: props.multiple,
            disabled: props.disabled,
            onChange: (event: Event) => {
              const select = event.target as HTMLSelectElement
              const resolve = (raw: string) => flatOptions.find((item: any) => String(item.value) === raw)?.value ?? raw
              emit("update:value", props.multiple ? [...select.selectedOptions].map(option => resolve(option.value)) : select.value === "" && props.clearable ? null : resolve(select.value))
            },
          }, [
            ...(props.clearable && !props.multiple ? [h("option", { value: "" }, "")] : []),
            ...(props.options ?? []).map((option: any) =>
              option?.type === "group"
                ? h("optgroup", { key: option.key ?? option.label, label: option.label },
                    (option.children ?? []).map((child: any) =>
                      h("option", { key: child.value, value: child.value, disabled: child.disabled }, child.label)))
                : h("option", { key: option.value, value: option.value, disabled: option.disabled }, option.label)),
          ])
        }
      },
    }),
    NCascader: defineComponent({
      props: ["value", "options", "clearable", "disabled"],
      emits: ["update:value"],
      setup(props, { emit }) {
        return () => h("select", {
          value: props.value,
          disabled: props.disabled,
          onChange: (event: Event) => emit("update:value", (event.target as HTMLSelectElement).value || null),
        }, [
          ...(props.clearable ? [h("option", { value: "" }, "")] : []),
          ...(props.options ?? []).map((group: any) => h("optgroup", { label: group.label },
            (group.children ?? []).map((option: any) => h("option", {
              value: option.value, disabled: option.disabled,
            }, option.label)))),
        ])
      },
    }),
    NTabPane: defineComponent({
      props: ["name", "tab"],
      setup(props) {
        const update = inject(tabsKey, () => {}) as (value: unknown) => void
        return () => h("button", {
          class: "n-tabs-tab",
          type: "button",
          "data-tab-name": props.name,
          onClick: () => update(props.name),
        }, String(props.tab ?? ""))
      },
    }),
    NTabs: defineComponent({
      props: ["value"],
      emits: ["update:value"],
      setup(_, { emit, slots }) {
        provide(tabsKey, (value: unknown) => emit("update:value", value))
        return () => h("div", slots.default?.())
      },
    }),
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
    NTag: {
      template: "<span><slot /></span>",
    },
    NTooltip: {
      template: "<span class=\"n-tooltip-stub\"><slot name=\"trigger\" /><span class=\"n-tooltip-content\"><slot /></span></span>",
    },
  }
})

it('retains the Buff draft on failed persistence and only closes after a successful retry', async () => {
  const save = vi.fn().mockRejectedValueOnce(new Error('保存失败')).mockResolvedValueOnce(undefined)
  const wrapper = mount(BuffPickerModal, { props: { show: false, buffs: [], selectedIds: ['keep.manual'], save } })
  await wrapper.setProps({ show: true })
  const apply = () => wrapper.findAll('button').find(button => button.text() === '应用选择')!
  await apply().trigger('click'); await flushPromises()
  expect(wrapper.get('[role="alert"]').text()).toBe('保存失败')
  expect(wrapper.emitted('update:show')).toBeUndefined()
  await apply().trigger('click'); await flushPromises()
  expect(save).toHaveBeenCalledTimes(2)
  expect(save.mock.calls[1]![0]).toEqual(save.mock.calls[0]![0])
  expect(save.mock.calls[1]![0].selectedBuffIds).toContain('keep.manual')
  expect(wrapper.emitted('update:show')).toEqual([[false]])
  wrapper.unmount()
})

const fieldBuffs = [
  {
    id: "field.defense_v5.v3_0.p2.jijing_chefeng",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.0版本第二期" },
    period: {
      modeId: "defense_v5",
      gameVersion: "3.0",
      phaseNo: 2,
      phaseName: { zhCN: "第二期" },
    },
    name: { zhCN: "极境彻风" },
    description: { zhCN: "风属性和冰属性提升" },
    effects: [{ id: "field-wind", type: "fixed", stat: "windDmg", value: 10 }],
  },
  {
    id: "field.defense_v5.v3_0.p2.mingse_yinguang",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.0版本第二期" },
    period: {
      modeId: "defense_v5",
      gameVersion: "3.0",
      phaseNo: 2,
      phaseName: { zhCN: "第二期" },
    },
    name: { zhCN: "暝色引光" },
    description: { zhCN: "攻击力和暴击伤害提升" },
    effects: [{ id: "field-atk", type: "fixed", stat: "atkPct", value: 30, mode: "pct", basis: "outOfCombatAtk" }],
  },
  {
    id: "field.defense_v5.v3_0.p3.zhongmu_xiezou",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.0版本第三期" },
    period: { modeId: "defense_v5", gameVersion: "3.0", phaseNo: 3, phaseName: { zhCN: "第三期" } },
    name: { zhCN: "终幕协奏" },
    description: { zhCN: "终结技与连携技伤害提升" },
    effects: [{ id: "field-defense-zhongmu", type: "fixed", stat: "dmgBonus", value: 40 }],
  },
  {
    id: "field.defense_v5.v3_0.p3.lianshi_huilu",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.0版本第三期" },
    period: { modeId: "defense_v5", gameVersion: "3.0", phaseNo: 3, phaseName: { zhCN: "第三期" } },
    name: { zhCN: "链式回路" },
    description: { zhCN: "异常精通与属性异常伤害提升" },
    effects: [{ id: "field-defense-lianshi", type: "fixed", stat: "anomalyProficiency", value: 20 }],
  },
  {
    id: "field.defense_v5.v3_0.p3.lingdu_xingdong",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.0版本第三期" },
    period: { modeId: "defense_v5", gameVersion: "3.0", phaseNo: 3, phaseName: { zhCN: "第三期" } },
    name: { zhCN: "零度行动" },
    description: { zhCN: "冰属性、以太属性、普通攻击与连携技提升" },
    effects: [{ id: "field-defense-lingdu", type: "fixed", stat: "iceDmg", value: 30 }],
  },
  {
    id: "field.critical_assault.v3_0.p3.yanwang",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.0版本第三期" },
    period: {
      modeId: "critical_assault",
      gameVersion: "3.0",
      phaseNo: 3,
      phaseName: { zhCN: "第三期" },
    },
    name: { zhCN: "湮亡" },
    description: { zhCN: "失衡值与抗性无视提升" },
    effects: [{
      id: "field-critical-yanwang",
      type: "fixed",
      stat: "allResIgnore",
      value: 30,
      mode: "flat",
      target: {
        kind: "skill",
        skillTargets: [
          { kind: "skillType", skillType: "chain" },
          { kind: "skillType", skillType: "ultimate" },
        ],
      },
    }],
  },
  {
    id: "field.critical_assault.v3_0.p3.linxi",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.0版本第三期" },
    period: {
      modeId: "critical_assault",
      gameVersion: "3.0",
      phaseNo: 3,
      phaseName: { zhCN: "第三期" },
    },
    name: { zhCN: "凛息" },
    description: { zhCN: "风属性、冰属性与异常精通提升" },
    effects: [{ id: "field-critical-linxi", type: "fixed", stat: "windDmg", value: 20, mode: "flat" }],
  },
  {
    id: "field.critical_assault.v3_0.p3.gouxi",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.0版本第三期" },
    period: {
      modeId: "critical_assault",
      gameVersion: "3.0",
      phaseNo: 3,
      phaseName: { zhCN: "第三期" },
    },
    name: { zhCN: "构析" },
    description: { zhCN: "异常精通与敌方防御力降低" },
    effects: [{ id: "field-critical-gouxi", type: "fixed", stat: "anomalyProficiency", value: 45, mode: "flat" }],
  },
  {
    id: "field.defense_v5.v3_1.p1.wenyin_gongzhen",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.1版本第一期" },
    period: { modeId: "defense_v5", gameVersion: "3.1", phaseNo: 1, phaseName: { zhCN: "第一期" } },
    name: { zhCN: "紊音共振" },
    description: { zhCN: "异常代理人数量提升属性异常伤害与初始喧响值" },
    effects: [{ id: "field-defense-wenyin", type: "fixed", stat: "anomalyDamageBonus", value: 60, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.defense_v5.v3_1.p1.zhongmu_xiezou",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.1版本第一期" },
    period: { modeId: "defense_v5", gameVersion: "3.1", phaseNo: 1, phaseName: { zhCN: "第一期" } },
    name: { zhCN: "终幕协奏" },
    description: { zhCN: "终结技、连携技伤害与失衡易伤倍率提升" },
    effects: [{ id: "field-defense-zhongmu-31", type: "fixed", stat: "dmgBonus", value: 40, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.defense_v5.v3_1.p1.shuanglei_pofeng",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.1版本第一期" },
    period: { modeId: "defense_v5", gameVersion: "3.1", phaseNo: 1, phaseName: { zhCN: "第一期" } },
    name: { zhCN: "霜雷破锋" },
    description: { zhCN: "冰、电属性伤害与强攻代理人暴击伤害提升" },
    effects: [{ id: "field-defense-shuanglei", type: "fixed", stat: "iceDmg", value: 30, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.critical_assault.v3_1.p1.cuixin",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.1版本第一期" },
    period: {
      modeId: "critical_assault",
      gameVersion: "3.1",
      phaseNo: 1,
      phaseName: { zhCN: "第一期" },
    },
    name: { zhCN: "摧心" },
    description: { zhCN: "暴击伤害与强攻代理人的普通攻击提升" },
    effects: [{ id: "field-critical-cuixin", type: "fixed", stat: "critDmg", value: 30, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.critical_assault.v3_1.p1.luli",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.1版本第一期" },
    period: { modeId: "critical_assault", gameVersion: "3.1", phaseNo: 1, phaseName: { zhCN: "第一期" } },
    name: { zhCN: "勠力" },
    description: { zhCN: "异常代理人数量提升异常精通与属性异常伤害" },
    effects: [{ id: "field-critical-luli", type: "fixed", stat: "anomalyProficiency", value: 70, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.critical_assault.v3_1.p1.guixi",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.1版本第一期" },
    period: { modeId: "critical_assault", gameVersion: "3.1", phaseNo: 1, phaseName: { zhCN: "第一期" } },
    name: { zhCN: "诡袭" },
    description: { zhCN: "攻击力、异常精通、暴击伤害与敌方防御力降低" },
    effects: [{ id: "field-critical-guixi", type: "fixed", stat: "atkPct", value: 10, mode: "pct", basis: "outOfCombatAtk", coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.defense_v5.v3_1.p2.zhuoluan_xuanwo",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.1版本第二期" },
    period: { modeId: "defense_v5", gameVersion: "3.1", phaseNo: 2, phaseName: { zhCN: "第二期" } },
    name: { zhCN: "灼乱漩涡" },
    description: { zhCN: "属性异常伤害与异常精通提升" },
    effects: [{ id: "field-defense-zhuoluan", type: "fixed", stat: "anomalyDamageBonus", value: 15, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.defense_v5.v3_1.p2.guiyu_qijue",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.1版本第二期" },
    period: { modeId: "defense_v5", gameVersion: "3.1", phaseNo: 2, phaseName: { zhCN: "第二期" } },
    name: { zhCN: "诡域奇谲" },
    description: { zhCN: "以太属性伤害、减防与减抗提升" },
    effects: [{ id: "field-defense-guiyu", type: "fixed", stat: "etherDmg", value: 20, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.defense_v5.v3_1.p2.guanche_shuanghan",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.1版本第二期" },
    period: { modeId: "defense_v5", gameVersion: "3.1", phaseNo: 2, phaseName: { zhCN: "第二期" } },
    name: { zhCN: "贯彻霜寒" },
    description: { zhCN: "普通攻击冰抗无视与强攻代理人冰伤、暴伤提升" },
    effects: [{ id: "field-defense-guanche", type: "fixed", stat: "iceDmg", value: 20, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.defense_v5.v3_1.p3.huanyan_shifeng",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.1版本第三期" },
    period: { modeId: "defense_v5", gameVersion: "3.1", phaseNo: 3, phaseName: { zhCN: "第三期" } },
    name: { zhCN: "幻焰蚀锋" },
    description: { zhCN: "火、冰属性伤害、暴击伤害与强攻代理人减防提升" },
    effects: [{ id: "field-defense-huanyan", type: "fixed", stat: "fireDmg", value: 35, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.defense_v5.v3_1.p3.wenyin_gongzhen",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.1版本第三期" },
    period: { modeId: "defense_v5", gameVersion: "3.1", phaseNo: 3, phaseName: { zhCN: "第三期" } },
    name: { zhCN: "紊音共振" },
    description: { zhCN: "异常代理人数量提升属性异常伤害与初始喧响值" },
    effects: [{ id: "field-defense-wenyin-p3", type: "fixed", stat: "anomalyDamageBonus", value: 60, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.defense_v5.v3_1.p3.yulei_guanmang",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "防卫战 v5" },
    sourcePeriod: { zhCN: "3.1版本第三期" },
    period: { modeId: "defense_v5", gameVersion: "3.1", phaseNo: 3, phaseName: { zhCN: "第三期" } },
    name: { zhCN: "御雷贯芒" },
    description: { zhCN: "电抗无视与强化特殊技后的暴击率、暴击伤害提升" },
    effects: [{ id: "field-defense-yulei", type: "fixed", stat: "electricResIgnore", value: 20, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.critical_assault.v3_1.p3.cuixin",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.1版本第三期" },
    period: { modeId: "critical_assault", gameVersion: "3.1", phaseNo: 3, phaseName: { zhCN: "第三期" } },
    name: { zhCN: "摧心" },
    description: { zhCN: "暴击伤害与强攻代理人的普通攻击提升" },
    effects: [{ id: "field-critical-cuixin-p3", type: "fixed", stat: "critDmg", value: 30, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.critical_assault.v3_1.p3.bingxi",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.1版本第三期" },
    period: { modeId: "critical_assault", gameVersion: "3.1", phaseNo: 3, phaseName: { zhCN: "第三期" } },
    name: { zhCN: "冰袭" },
    description: { zhCN: "普通攻击、终结技、冰属性伤害与冰抗无视提升" },
    effects: [{ id: "field-critical-bingxi", type: "fixed", stat: "iceDmg", value: 30, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.critical_assault.v3_1.p3.yixi",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.1版本第三期" },
    period: { modeId: "critical_assault", gameVersion: "3.1", phaseNo: 3, phaseName: { zhCN: "第三期" } },
    name: { zhCN: "异袭" },
    description: { zhCN: "异常伤害、攻击力、全属性抗性无视与防御无视提升" },
    effects: [{ id: "field-critical-yixi", type: "fixed", stat: "anomalyDamageBonus", value: 30, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.critical_assault.v3_2.p2.jifeng",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.2版本第二期" },
    period: { modeId: "critical_assault", gameVersion: "3.2", phaseNo: 2, phaseName: { zhCN: "第二期" } },
    name: { zhCN: "极锋" },
    description: { zhCN: "锐化伤害、防御力与电属性抗性无视提升" },
    effects: [{ id: "field-critical-jifeng", type: "fixed", stat: "sharpDmgBonus", value: 15, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.critical_assault.v3_2.p2.shijin",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.2版本第二期" },
    period: { modeId: "critical_assault", gameVersion: "3.2", phaseNo: 2, phaseName: { zhCN: "第二期" } },
    name: { zhCN: "蚀烬" },
    description: { zhCN: "异常精通与敌方减防提升" },
    effects: [{ id: "field-critical-shijin", type: "fixed", stat: "anomalyProficiency", value: 60, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "field.critical_assault.v3_2.p2.tanlie",
    sourceType: "field",
    sourceCategory: "field",
    sourceKind: "field",
    source: { zhCN: "危局强袭战" },
    sourcePeriod: { zhCN: "3.2版本第二期" },
    period: { modeId: "critical_assault", gameVersion: "3.2", phaseNo: 2, phaseName: { zhCN: "第二期" } },
    name: { zhCN: "坍裂" },
    description: { zhCN: "物理、以太与失衡效果提升" },
    effects: [{ id: "field-critical-tanlie", type: "fixed", stat: "etherDmg", value: 25, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
]

const bossBuffs = [
  {
    id: "boss.encounter.a",
    bossId: "boss.a",
    sourceType: "boss",
    bossName: { zhCN: "Boss 甲" },
    name: { zhCN: "Boss 甲敌情" },
    aliases: ["甲别名"],
    images: { icon: "/assets/bosses/a.webp" },
    target: { defense: 952, weaknessElements: ["ice"], resistanceElements: ["fire"] },
    appearances: [
      { modeId: "critical_assault", gameVersion: "3.0", phaseNo: 3 },
      { modeId: "critical_assault", gameVersion: "3.1", phaseNo: 2 },
    ],
    enemyIntel: { zhCN: "Boss 甲完整敌情" },
    playerBuffs: [{ id: "a-modeled", name: { zhCN: "甲增益" }, description: { zhCN: "每层异常伤害提升" }, calculationStatus: "modeled" }],
    playerDebuffs: [{ id: "a-info", name: { zhCN: "甲说明" }, description: { zhCN: "仅记录的敌方效果" }, calculationStatus: "descriptiveOnly", unmodeledReason: { zhCN: "当前模型不支持" } }],
    effects: [{ id: "a-stack", type: "stacked", stat: "anomalyDamageBonus", valuePerStack: 8, maxStacks: 6, defaultStacks: 6, stackGroup: "a-stacks", stackLabel: { zhCN: "甲层数" }, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "boss.encounter.b",
    bossId: "boss.b",
    sourceType: "boss",
    bossName: { zhCN: "Boss 乙" },
    name: { zhCN: "Boss 乙敌情" },
    images: { icon: "/assets/bosses/b.webp" },
    target: { defense: 953, weaknessElements: ["physical"], resistanceElements: ["electric"] },
    appearances: [{ modeId: "critical_assault", gameVersion: "3.1", phaseNo: 2 }],
    enemyIntel: { zhCN: "Boss 乙完整敌情" },
    playerBuffs: [],
    playerDebuffs: [],
    effects: [{ id: "b-crit", type: "fixed", stat: "critDmg", value: 15, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "boss.encounter.c",
    bossId: "boss.c",
    sourceType: "boss",
    bossName: { zhCN: "Boss 丙" },
    name: { zhCN: "Boss 丙敌情" },
    images: { icon: "/assets/bosses/c.webp" },
    target: { defense: 952, weaknessElements: ["wind"], resistanceElements: [] },
    appearances: [{ modeId: "critical_assault", gameVersion: "3.0", phaseNo: 3 }],
    enemyIntel: { zhCN: "Boss 丙完整敌情" },
    playerBuffs: [],
    playerDebuffs: [],
    effects: [{ id: "c-dmg", type: "fixed", stat: "dmgBonus", value: 10, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "boss.encounter.d",
    bossId: "boss.d",
    sourceType: "boss",
    bossName: { zhCN: "Boss 丁" },
    name: { zhCN: "Boss 丁敌情" },
    images: { icon: "/assets/bosses/d.webp" },
    target: { defense: 952, weaknessElements: ["wind"], resistanceElements: [] },
    appearances: [{ modeId: "critical_assault", gameVersion: "3.1", phaseNo: 3 }],
    enemyIntel: { zhCN: "Boss 丁完整敌情" },
    playerBuffs: [],
    playerDebuffs: [],
    effects: [{ id: "d-anomaly", type: "fixed", stat: "anomalyDamageBonus", value: 10, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "boss.encounter.miasma.v3_2.p2",
    bossId: "boss.miasma_fiend_named",
    sourceType: "boss",
    bossName: { zhCN: "秽息妖鬼·名可名" },
    name: { zhCN: "秽息妖鬼·名可名敌情" },
    images: { icon: "/assets/bosses/miasma-fiend-named.webp" },
    target: { defense: 952, weaknessElements: ["physical", "ether"], resistanceElements: ["fire"] },
    appearances: [{ modeId: "critical_assault", gameVersion: "3.2", phaseNo: 2 }],
    enemyIntel: { zhCN: "3.2第二期秽息妖鬼敌情" },
    playerBuffs: [],
    playerDebuffs: [],
    effects: [{ id: "miasma-p2", type: "stacked", stat: "anomalyDamageBonus", valuePerStack: 8, maxStacks: 6, defaultStacks: 6, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "boss.encounter.ye-shiyuan.v3_2.p2",
    bossId: "boss.dream_bound_ye_shiyuan",
    sourceType: "boss",
    bossName: { zhCN: "魇缚者·叶释渊" },
    name: { zhCN: "魇缚者·叶释渊敌情" },
    images: { icon: "/assets/bosses/dream-bound-ye-shiyuan.webp" },
    target: { defense: 953, weaknessElements: ["physical", "ice", "wind"], resistanceElements: ["electric"] },
    appearances: [{ modeId: "critical_assault", gameVersion: "3.2", phaseNo: 2 }],
    enemyIntel: { zhCN: "3.2第二期魇缚者敌情" },
    playerBuffs: [],
    playerDebuffs: [],
    effects: [{ id: "ye-shiyuan-p2", type: "fixed", stat: "critDmg", value: 50, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "boss.encounter.kusariku.v3_2.p2",
    bossId: "boss.kusariku",
    sourceType: "boss",
    bossName: { zhCN: "库萨里库" },
    name: { zhCN: "库萨里库敌情" },
    images: { icon: "/assets/bosses/kusariku.webp" },
    target: { defense: 952, weaknessElements: ["electric", "fire"], resistanceElements: ["ice"] },
    appearances: [{ modeId: "critical_assault", gameVersion: "3.2", phaseNo: 2 }],
    enemyIntel: { zhCN: "3.2第二期库萨里库敌情" },
    playerBuffs: [],
    playerDebuffs: [],
    effects: [{ id: "kusariku-p2", type: "stacked", stat: "lacerationDmg", valuePerStack: 20, maxStacks: 4, defaultStacks: 4, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
  {
    id: "boss.encounter.integrated-scorched.v3_2.p2",
    bossId: "boss.integrated_scorched_horizon_phaethon",
    sourceType: "boss",
    bossName: { zhCN: "异构·焚昼余火·法厄同" },
    name: { zhCN: "异构·焚昼余火·法厄同敌情" },
    images: { icon: "/assets/bosses/integrated-scorched-horizon-phaethon.webp" },
    target: { defense: 952, weaknessElements: ["electric"], resistanceElements: ["physical"] },
    appearances: [{ modeId: "critical_assault", gameVersion: "3.2", phaseNo: 2 }],
    enemyIntel: { zhCN: "3.2第二期异构焚昼余火敌情" },
    playerBuffs: [],
    playerDebuffs: [],
    effects: [{ id: "integrated-scorched-p2", type: "fixed", stat: "sharpDmgBonus", value: 40, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
  },
]

const teammateWEngines = [
  {
    id: "team_engine_a",
    name: { zhCN: "队友音擎甲" },
    modification: { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
    effect: {
      teamBuff: {
        scope: "inCombat",
        effects: [{
          id: "team-engine-a-atk",
          type: "fixed",
          stat: "atkFlat",
          value: 10,
          modificationValues: { value: [10, 20, 30, 40, 50] },
        }],
      },
    },
  },
  {
    id: "team_engine_b",
    name: { zhCN: "队友音擎乙" },
    modification: { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
    effect: {
      teamBuff: {
        scope: "inCombat",
        effects: [{
          id: "team-engine-b-atk",
          type: "fixed",
          stat: "atkFlat",
          value: 5,
          modificationValues: { value: [5, 10, 15, 20, 25] },
        }],
      },
    },
  },
]

const teammateGroups = [
  ["physical_support", "物理支援队友", "physical", "support", "物理支援增益"],
  ["physical_stun", "物理击破队友", "physical", "stun", "物理击破增益"],
  ["fire_support", "火系支援队友", "fire", "support", "火系团队增益"],
  ["fire_attack", "火系强攻队友", "fire", "attack", "火系强攻增益"],
  ["legacy_unknown", "旧版未标注队友", "", "", "旧版增益"],
].map(([id, name, attribute, specialty, description]) => ({
  id,
  name: { zhCN: name },
  ...(attribute ? { attribute } : {}),
  ...(specialty ? { specialty } : {}),
  buffs: [{
    id: `teammate.${id}`,
    source: { zhCN: "核心被动" },
    description: { zhCN: description },
    scope: "inCombat",
    effects: [{ id: `effect.${id}`, type: "fixed", stat: "atkFlat", mode: "flat", value: 10 }],
  }],
}))

const meta = {
  agents: [{
    id: "agent_a",
    name: { zhCN: "角色甲" },
    attribute: "ice",
    combatBuffs: {
      corePassive: {
        scope: "inCombat",
        source: { zhCN: "核心被动" },
        effects: [
          { id: "atk", type: "fixed", stat: "atkFlat", value: 10, coverage: { default: 0.6, min: 0, max: 1, step: 0.1 } },
          { id: "crit", type: "fixed", stat: "critRate", value: 10 },
        ],
      },
    },
  },
    structuredClone(agentsData.agents.find((agent: any) => agent.id === "robin")),
    structuredClone(agentsData.agents.find((agent: any) => agent.id === "yaojiayin")),
    structuredClone(agentsData.agents.find((agent: any) => agent.id === "zhao")),
    structuredClone(agentsData.agents.find((agent: any) => agent.id === "lucy")),
    structuredClone(agentsData.agents.find((agent: any) => agent.id === "lucia_elowen")),
    structuredClone(agentsData.agents.find((agent: any) => agent.id === "soukaku")),
    structuredClone(agentsData.agents.find((agent: any) => agent.id === "pan_yinhu")),
    structuredClone(agentsData.agents.find((agent: any) => agent.id === "caesar_king")),
  ],
  agentSkills: [{
    id: "agent_a",
    agentId: "agent_a",
    name: { zhCN: "角色甲技能倍率" },
    categories: [{
      id: "basic",
      name: { zhCN: "普通攻击" },
      moves: [{
        id: "basic_1",
        name: { zhCN: "普攻一段" },
        skillType: "basic",
        rows: [
          { id: "hit_1", label: { zhCN: "一段伤害" }, multipliers: { "12": 100 } },
        ],
      }],
    }],
  }],
  wEngines: [
    { id: "current_engine", name: { zhCN: "当前音擎" } },
    ...teammateWEngines,
  ],
  combatBuffs: [...fieldBuffs, ...bossBuffs],
  teammateCombatBuffGroups: teammateGroups,
  statRules: {
    statDisplay: {
      ATK: { label: { en: "ATK" } },
      atkFlat: { label: { zhCN: "攻击力" } },
    },
  },
}

const mountedWrappers: Array<{ unmount: () => void }> = []
afterEach(() => {
  while (mountedWrappers.length) {
    mountedWrappers.pop()!.unmount()
  }
})

function mountModal(propOverrides: Record<string, any> = {}) {
  const wrapper = mount(BuffPickerModal, {
    props: {
      show: false,
      buffs: [...fieldBuffs, ...bossBuffs],
      selectedIds: [],
      defaultIds: [],
      addedBuffs: [],
      runtimeInputs: {},
      meta,
      driveDiscSets: [],
      agentId: "agent_a",
      cinemaLevel: 0,
      wEngineId: "current_engine",
      wEngineModificationLevel: 1,
      ...propOverrides,
    },
    global: {
      stubs: {
        ImageAvatar: {
          props: ["name"],
          template: "<span class=\"avatar\">{{ name }}</span>",
        },
        LayerSlider: {
          props: ["value", "min", "max", "step", "label"],
          emits: ["update:value"],
          template: "<input type=\"range\" :aria-label=\"label\" :min=\"min\" :max=\"max\" :step=\"step\" :value=\"value\" @input=\"$emit('update:value', Number($event.target.value))\">",
        },
      },
    },
  })
  mountedWrappers.push(wrapper)
  return wrapper
}

async function openModal(wrapper: ReturnType<typeof mountModal>) {
  await wrapper.setProps({ show: true })
  await nextTick()
}

async function openCustomTab(wrapper: ReturnType<typeof mountModal>) {
  await openModal(wrapper)
  const customTab = wrapper.find('[data-testid="env-tab-custom"]')
  expect(customTab.exists()).toBe(true)
  await customTab.trigger("click")
  await nextTick()
}

async function openFieldTab(wrapper: ReturnType<typeof mountModal>) {
  await openModal(wrapper)
  const fieldTab = wrapper.find('[data-testid="env-tab-field"]')
  expect(fieldTab.exists()).toBe(true)
  await fieldTab.trigger("click")
  await nextTick()
}

async function openBossTab(wrapper: ReturnType<typeof mountModal>) {
  await openModal(wrapper)
  const bossTab = wrapper.find('[data-testid="env-tab-boss"]')
  expect(bossTab.exists()).toBe(true)
  await bossTab.trigger("click")
  await nextTick()
}

async function openTeammateTab(wrapper: ReturnType<typeof mountModal>) {
  await openModal(wrapper)
  expect(wrapper.find('[data-testid="team-master-rail"]').exists()).toBe(true)
}

async function openTeammateWEngineTab(wrapper: ReturnType<typeof mountModal>) {
  await openModal(wrapper)
  expect(wrapper.find('[data-testid="team-wengine-section"]').exists()).toBe(true)
  if (!wrapper.find('[data-testid="team-wengine-dropdown-panel"]').exists()) {
    await wrapper.get('[data-testid="team-wengine-dropdown-trigger"]').trigger("click")
    await nextTick()
  }
}

async function pickTeammateInSlot(
  wrapper: ReturnType<typeof mountModal>,
  index: 0 | 1,
  teammateId: string | null,
) {
  if (!teammateId) {
    const clearBtn = wrapper.find(`[data-testid="team-clear-slot-${index}"]`)
    if (clearBtn.exists()) {
      await clearBtn.trigger("click")
      await nextTick()
      return
    }
    const navClearBtn = wrapper.find(`[data-testid="team-nav-clear-${index}"]`)
    expect(navClearBtn.exists()).toBe(true)
    await navClearBtn.trigger("click")
    await nextTick()
    return
  }
  const picker = () => wrapper.find('[data-testid="teammate-inline-picker"]')
  const navSlot = wrapper.find(`[data-testid="team-nav-slot-${index}"]`)
  const alreadyPickingTarget = picker().exists() && navSlot.classes().includes("is-active")
  if (!alreadyPickingTarget) {
    const switchBtn = wrapper.find(`[data-testid="team-switch-slot-${index}"]`)
    const emptyPickBtn = wrapper.find(`[data-testid="team-empty-pick-${index}"]`)
    if (switchBtn.exists()) {
      await switchBtn.trigger("click")
    } else if (emptyPickBtn.exists()) {
      await emptyPickBtn.trigger("click")
    } else {
      await navSlot.trigger("click")
    }
    await nextTick()
  }
  const option = wrapper.find(`[data-testid="teammate-option-${teammateId}"]`)
  expect(option.exists()).toBe(true)
  await option.trigger("click")
  await nextTick()
}

async function openTeamSlotMore(wrapper: ReturnType<typeof mountModal>, index: 0 | 1) {
  if (!wrapper.find('[data-testid="team-more-menu"]').exists()) {
    await wrapper.get(`[data-testid="team-more-trigger-${index}"]`).trigger("click")
    await nextTick()
  }
}

function envOptionByText(wrapper: ReturnType<typeof mountModal>, text: string) {
  const option = wrapper.findAll('[data-testid="env-candidate-pane"] .env-option-card')
    .find(item => item.text().includes(text))
  expect(option).toBeTruthy()
  return option!
}

function envFilterSelects(wrapper: ReturnType<typeof mountModal>) {
  return wrapper.findAll(".env-filter-bar select")
}

function buffRowByText(wrapper: ReturnType<typeof mountModal>, text: string) {
  const row = wrapper.findAll(".buff-row").find(item => item.text().includes(text)
    || item.find(".buff-row-toggle").attributes("aria-label")?.includes(text)
    || item.find(".buff-effect-summary").attributes("title")?.includes(text))
  expect(row).toBeTruthy()
  return row!
}

async function expandBuffRow(wrapper: ReturnType<typeof mountModal>, text: string) {
  const row = buffRowByText(wrapper, text)
  if (row.find(".buff-expand-toggle").attributes("aria-expanded") === "false") {
    await row.find(".buff-expand-toggle").trigger("click")
    await nextTick()
  }
  return row
}

// 未选条目默认收起效果控件；需要检查控件时先全部展开
async function expandAllRows(wrapper: ReturnType<typeof mountModal>) {
  for (const toggle of wrapper.findAll(".buff-expand-toggle[aria-expanded='false']")) {
    await toggle.trigger("click")
  }
  await nextTick()
}

function buttonByText(wrapper: ReturnType<typeof mountModal>, text: string) {
  const button = wrapper.findAll("button").find(item => item.text() === text)
  expect(button).toBeTruthy()
  return button!
}

function selectByLabel(wrapper: ReturnType<typeof mountModal>, label: string) {
  const field = wrapper.findAll(".custom-field")
    .find(item => item.find("span").text() === label)
  expect(field).toBeTruthy()
  return field!.find("select")
}

const remielleRuntimeParameter = [{
  id: "anomalyAgentCount",
  kind: "enum",
  values: [1, 2, 3],
  defaultValue: 3,
}]

function remielleRuntimeMeta() {
  const countRequirement = (count: number) => ({ runtimeParameter: { id: "anomalyAgentCount", oneOf: [count] } })
  return {
    ...meta,
    teammateCombatBuffGroups: [{
      id: "remielle_dan",
      name: { zhCN: "蕾米埃尔·丹" },
      attribute: "lumiflux",
      specialty: "anomaly",
      buffs: [
        {
          id: "remielle.core",
          source: { zhCN: "核心被动" },
          description: { zhCN: "异化系数" },
          runtimeParameters: remielleRuntimeParameter,
          effects: [
            {
              id: "core-ap",
              type: "formula",
              stat: "alienationCoefficientBonus",
              source: { variable: "x", label: { zhCN: "局内异常精通" }, defaultValue: 450, min: 0, max: 2000, step: 1 },
              formula: { expression: "x * 0.02", valueUnit: "storedPercent" },
            },
            { id: "core-three", type: "fixed", stat: "alienationCoefficientBonus", value: 10, requirement: countRequirement(3) },
          ],
        },
        {
          id: "remielle.special",
          source: { zhCN: "特殊技" },
          description: { zhCN: "全队伤害提升" },
          effects: [{
            id: "special-level",
            type: "fixed",
            stat: "dmgBonus",
            value: 18,
            valueSource: { kind: "teammateSkillScaling", field: "damage", level14: 21, level16: 24 },
          }],
        },
        {
          id: "remielle.additional",
          source: { zhCN: "额外能力" },
          description: { zhCN: "按异常特性代理人人数提升攻击力" },
          runtimeParameters: remielleRuntimeParameter,
          effects: [
            { id: "atk-one", type: "derived", stat: "atkFlat", sourceLabel: { zhCN: "蕾米埃尔初始攻击力" }, defaultSourceValue: 4000, ratio: 6, cap: 1600, requirement: countRequirement(1) },
            { id: "atk-two", type: "derived", stat: "atkFlat", sourceLabel: { zhCN: "蕾米埃尔初始攻击力" }, defaultSourceValue: 4000, ratio: 12, cap: 1600, requirement: countRequirement(2) },
            { id: "atk-three", type: "derived", stat: "atkFlat", sourceLabel: { zhCN: "蕾米埃尔初始攻击力" }, defaultSourceValue: 4000, ratio: 40, cap: 1600, requirement: countRequirement(3) },
          ],
        },
      ],
    }],
  }
}

function teammateSlotState(first: string, second: string | null = null, cinemaLevel = 0) {
  return { teammateSlots: [
    { teammateId: first, cinemaLevel },
    second ? { teammateId: second, cinemaLevel: 0 } : null,
  ] }
}

function teammateSlot(wrapper: ReturnType<typeof mountModal>, index: number) {
  return wrapper.get(`[data-testid="teammate-slot-${index}"]`)
}

function teammateCinema(wrapper: ReturnType<typeof mountModal>, index: number) {
  return wrapper.find(`[data-testid="teammate-cinema-${index}"]`)
}

function selectedRow(wrapper: ReturnType<typeof mountModal>, text: string) {
  return (buffRowByText(wrapper, text).find("input[type='checkbox']").element as HTMLInputElement).checked
}

function cinemaTeammateMeta() {
  const buff = (id: string, source: string, extra = {}) => ({
    id,
    source: { zhCN: source },
    description: { zhCN: `测试 ${source}` },
    effects: [{ id: `${id}.effect`, type: "fixed", stat: "atkFlat", value: 10, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
    ...extra,
  })
  return {
    ...meta,
    teammateCombatBuffGroups: [
      {
        id: "slot_a", name: { zhCN: "队友甲" }, attribute: "physical", specialty: "support",
        buffs: [
          buff("slot_a.core", "核心被动"),
          buff("slot_a.additional", "额外能力"),
          buff("nonstandard_alpha", "影画一：初阶增益"),
          buff("nonstandard_beta", "影画二：进阶增益"),
          buff("slot_a.cinema.6", "最终增益"),
          buff("slot_a.potential", "潜能觉醒"),
        ],
      },
      {
        id: "slot_b", name: { zhCN: "队友乙" }, attribute: "fire", specialty: "stun",
        buffs: [buff("slot_b.core", "核心被动")],
      },
      {
        id: "slot_c", name: { zhCN: "队友丙" }, attribute: "ice", specialty: "attack",
        buffs: [buff("slot_c.core", "核心被动")],
      },
    ],
  }
}

function rinaPotentialMeta() {
  const scaling: Array<[string, number, number]> = [
    ["P2", 300, 250],
    ["P3", 420, 350],
    ["P4", 550, 450],
    ["P5", 670, 550],
    ["P6", 800, 650],
  ]
  return {
    ...meta,
    teammateCombatBuffGroups: [{
      id: "rina",
      name: { zhCN: "丽娜" },
      attribute: "electric",
      specialty: "support",
      images: { icon: "/assets/agents/rina.png" },
      buffs: [{
        id: "rina.potential.perfect_service",
        source: { zhCN: "潜能觉醒" },
        description: { zhCN: "核心被动增益存在期间提供全队攻击力和防御力。" },
        scope: "inCombat",
        runtimeParameters: [{
          id: "potentialLevel",
          label: { zhCN: "潜能觉醒等级" },
          kind: "enum",
          values: scaling.map(([level]) => level),
          defaultValue: "P6",
        }],
        effects: scaling.flatMap(([level, atkRatio, defRatio]) => [
          {
            id: `rina_potential_atk_${level.toLowerCase()}`,
            type: "derived",
            stat: "atkFlat",
            mode: "flat",
            sourceLabel: { zhCN: "丽娜自身穿透率" },
            defaultSourceValue: 72,
            ratio: atkRatio,
            cap: 576,
            requirement: { runtimeParameter: { id: "potentialLevel", oneOf: [level] } },
          },
          {
            id: `rina_potential_def_${level.toLowerCase()}`,
            type: "derived",
            stat: "defFlat",
            mode: "flat",
            sourceLabel: { zhCN: "丽娜自身穿透率" },
            defaultSourceValue: 72,
            ratio: defRatio,
            cap: 468,
            requirement: { runtimeParameter: { id: "potentialLevel", oneOf: [level] } },
          },
        ]),
      }],
    }],
  }
}

function koledaPotentialMeta() {
  const levels = [
    ["P2", 4, 11],
    ["P3", 6, 17],
    ["P4", 8, 23],
    ["P5", 10, 29],
    ["P6", 12, 35],
  ] as const
  return {
    ...meta,
    teammateCombatBuffGroups: [{
      id: "koleda",
      name: { zhCN: "珂蕾妲" },
      attribute: "fire",
      specialty: "stun",
      images: { icon: "/assets/agents/koleda.png" },
      buffs: [
        {
          id: "koleda.additional_ability.chain_damage",
          source: { zhCN: "额外能力：白祇管理学" },
          description: { zhCN: "失衡后连携技增伤" },
          scope: "inCombat",
          effects: [{
            id: "koleda_additional_chain_damage",
            type: "stacked",
            target: { kind: "skill", skillTargets: [{ kind: "skillType", skillType: "chain" }] },
            stat: "dmgBonus",
            mode: "flat",
            valuePerStack: 35,
            maxStacks: 2,
            defaultStacks: 2,
            requirement: { eventStunned: true },
          }],
        },
        {
          id: "koleda.enhanced_basic.team_damage",
          source: { zhCN: "强化普通攻击：砸扁，粉碎" },
          description: { zhCN: "全队伤害提升" },
          scope: "inCombat",
          effects: [{ id: "koleda_enhanced_basic_team_damage", type: "fixed", stat: "dmgBonus", mode: "flat", value: 35 }],
        },
        {
          id: "koleda.potential.demolition_operation",
          source: { zhCN: "潜能觉醒：爆破作业" },
          description: { zhCN: "锋御与非锋御角色增益" },
          scope: "inCombat",
          runtimeParameters: [{
            id: "potentialLevel",
            label: { zhCN: "潜能觉醒等级" },
            kind: "enum",
            values: levels.map(([level]) => level),
            defaultValue: "P6",
          }],
          effects: levels.flatMap(([level, sharp, crit]) => [
            {
              id: `koleda_potential_armorer_sharp_${level.toLowerCase()}`,
              type: "fixed",
              target: { kind: "default" },
              stat: "sharpDmgBonus",
              mode: "flat",
              value: sharp,
              requirement: { specialty: "armorer", runtimeParameter: { id: "potentialLevel", oneOf: [level] } },
            },
            {
              id: `koleda_potential_non_armorer_crit_${level.toLowerCase()}`,
              type: "fixed",
              target: { kind: "default" },
              stat: "critDmg",
              mode: "flat",
              value: crit,
              requirement: { excludedSpecialties: ["armorer"], runtimeParameter: { id: "potentialLevel", oneOf: [level] } },
            },
          ]),
        },
      ],
    }],
  }
}

describe("BuffPickerModal", () => {
  it("renders Velina Wind Corrosion and Turbulence targets separately", async () => {
    const velinaMeta = {
      ...meta,
      agents: [{
        id: "velina",
        name: { zhCN: "维琳娜·艾嘉德" },
        attribute: "wind",
        combatBuffs: {
          additionalAbility: {
            scope: "inCombat",
            description: { zhCN: "风化和乱流伤害提升10%。" },
            effects: [
              {
                id: "velina-wind-corrosion-damage",
                type: "fixed",
                stat: "anomalyDamageBonus",
                value: 10,
                mode: "flat",
                target: { kind: "anomaly", settlementType: "attribute", anomalyEffects: ["wind_corrosion"] },
              },
              {
                id: "velina-turbulence-damage",
                type: "fixed",
                stat: "turbulenceDamageBonus",
                value: 10,
                mode: "flat",
                target: { kind: "anomaly", settlementType: "turbulence" },
              },
            ],
          },
        },
      }],
    }
    const wrapper = mountModal({
      scope: "character",
      meta: velinaMeta,
      agentId: "velina",
      selectedIds: ["agent:velina.additionalAbility"],
      defaultIds: ["agent:velina.additionalAbility"],
    })

    await openModal(wrapper)

    const row = buffRowByText(wrapper, "维琳娜·艾嘉德 | 额外能力")
    const effectText = row.find(".buff-effect-lines").text()
    expect(effectText).toContain("指定异常增伤% +10%（属性异常：风化）")
    expect(effectText).toContain("乱流增伤% +10%（乱流）")
    expect(row.find(".chip-row").exists()).toBe(false)
  })

  it("shows a skill-sourced Buff and keeps it independently disabled after reopening", async () => {
    const skillBuffMeta = {
      ...meta,
      agents: [{
        id: "sigrid",
        name: { zhCN: "希格莉德·德拉叙尔" },
        attribute: "ice",
        combatBuffs: {
          corePassive: {
            scope: "inCombat",
            effects: [{ id: "core-crit", type: "fixed", stat: "critRate", value: 66 }],
          },
          skillBuffs: [{
            id: "tempering",
            name: { zhCN: "砥砺" },
            description: { zhCN: "连携技触发后提升敛枪式伤害。" },
            scope: "inCombat",
            defaultChecked: true,
            sourceSkillRef: {
              agentSkillId: "sigrid",
              categoryId: "chain",
              moveId: "chain_ice_sweeps_the_earth",
            },
            effects: [{ id: "tempering-dmg", type: "fixed", stat: "dmgBonus", value: 20 }],
          }],
        },
      }],
      agentSkills: [{
        id: "sigrid",
        agentId: "sigrid",
        categories: [{
          id: "chain",
          name: { zhCN: "连携技与终结技" },
          moves: [{ id: "chain_ice_sweeps_the_earth", name: { zhCN: "连携技：冰凌卷地" } }],
        }],
      }],
    }
    const coreId = "agent:sigrid.corePassive"
    const temperingId = "agent:sigrid.skill.tempering"
    const wrapper = mountModal({
      scope: "character",
      meta: skillBuffMeta,
      agentId: "sigrid",
      selectedIds: [coreId, temperingId],
      defaultIds: [coreId, temperingId],
    })

    await openModal(wrapper)
    const coreRow = buffRowByText(wrapper, "希格莉德·德拉叙尔 | 核心被动")
    const temperingRow = buffRowByText(wrapper, "希格莉德·德拉叙尔 | 连携技：冰凌卷地｜砥砺")
    expect(coreRow.classes()).toContain("is-selected")
    expect(temperingRow.classes()).toContain("is-selected")

    await temperingRow.find(".buff-row-toggle").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.at(-1)?.[0] as any
    expect(payload.selectedBuffIds).toContain(coreId)
    expect(payload.selectedBuffIds).not.toContain(temperingId)

    await wrapper.setProps({ show: false, selectedIds: payload.selectedBuffIds })
    await openModal(wrapper)
    expect(buffRowByText(wrapper, "希格莉德·德拉叙尔 | 核心被动").classes()).toContain("is-selected")
    expect(buffRowByText(wrapper, "希格莉德·德拉叙尔 | 连携技：冰凌卷地｜砥砺").classes()).not.toContain("is-selected")
  })

  it("updates core-passive scaling values while the picker remains open", async () => {
    const dynamicMeta = {
      ...meta,
      agents: [{
        id: "aria",
        name: { zhCN: "爱芮" },
        coreSkill: {
          defaultLevel: "F",
          levels: ["A", "B", "C", "D", "E", "F"].map(level => ({ level })),
          corePassiveScaling: {
            levels: [45, 52, 60, 67, 75, 82, 90].map((value, index) => ({
              level: index + 1,
              anomalyProficiencyFlat: value,
            })),
          },
        },
        combatBuffs: {
          corePassive: {
            scope: "inCombat",
            effects: [{
              id: "core-ap",
              type: "fixed",
              stat: "anomalyProficiency",
              value: 45,
              valueSource: { kind: "corePassiveScaling", field: "anomalyProficiencyFlat" },
            }],
          },
        },
      }],
    }
    const wrapper = mountModal({ scope: "character", meta: dynamicMeta, agentId: "aria", coreSkillLevel: "F" })
    await openModal(wrapper)
    await expandAllRows(wrapper)
    expect(wrapper.find(".buff-effect-lines").text()).toContain("异常精通 +90")

    await wrapper.setProps({ coreSkillLevel: "A" })
    await nextTick()
    expect(wrapper.find(".buff-effect-lines").text()).toContain("异常精通 +52")

    await wrapper.setProps({ coreSkillLevel: "none" })
    await nextTick()
    expect(wrapper.find(".buff-effect-lines").text()).toContain("异常精通 +45")
  })

  it("shows a settlement-wide Aria Release target without inventing a concrete Anomaly", async () => {
    const ariaMeta = {
      ...meta,
      agents: [{
        id: "aria",
        name: { zhCN: "爱芮" },
        combatBuffs: {
          cinemaBuffs: [{
            cinemaLevel: 1,
            cinemaName: { zhCN: "元气声浪" },
            scope: "inCombat",
            effects: [
              {
                id: "release-crit-rate",
                type: "fixed",
                stat: "anomalyCritRate",
                value: 25,
                mode: "flat",
                target: { kind: "anomaly", settlementType: "release" },
              },
              {
                id: "corruption-release-crit-dmg",
                type: "fixed",
                stat: "anomalyCritDmg",
                value: 25,
                mode: "flat",
                target: { kind: "anomaly", settlementType: "release", anomalyEffects: ["corruption"] },
              },
            ],
          }],
        },
      }],
    }
    const wrapper = mountModal({ scope: "character", meta: ariaMeta, agentId: "aria", cinemaLevel: 1 })

    await openModal(wrapper)
    await expandAllRows(wrapper)

    const text = wrapper.find(".buff-effect-lines").text()
    expect(text).toContain("异常暴击率% +25%（异放）")
    expect(text).not.toContain("异常暴击率% +25%（异放：侵蚀）")
    expect(text).not.toContain("异放：全部原异常")
    expect(text).toContain("异常暴击伤害% +25%（异放：侵蚀）")
  })

  it("shows Vivian's description-only core passive when default-selected", async () => {
    const coreId = "agent:vivian.corePassive"
    const vivianMeta = {
      ...meta,
      agents: [{
        id: "vivian",
        name: { zhCN: "薇薇安·班希" },
        attribute: "ether",
        combatBuffs: {
          corePassive: {
            scope: "inCombat",
            name: { zhCN: "核心被动：命运悲歌" },
            source: { zhCN: "核心被动：命运悲歌" },
            description: { zhCN: "命中异常目标时触发一次[异放]；F级每10点异常精通的以太比例为6.15%，并施加[薇薇安的预言]。" },
            effects: [],
            buffModifiers: [],
          },
        },
      }],
    }
    const wrapper = mountModal({
      scope: "character",
      meta: vivianMeta,
      agentId: "vivian",
      wEngineId: "",
      selectedIds: [coreId],
      defaultIds: [coreId],
    })

    await openModal(wrapper)
    const row = buffRowByText(wrapper, "薇薇安·班希 | 核心被动：命运悲歌")
    expect(row.classes()).toContain("is-selected")
    expect(row.text()).toContain("触发一次[异放]")
    expect(row.text()).toContain("F级每10点异常精通的以太比例为6.15%")
    expect((row.find('input[type="checkbox"]').element as HTMLInputElement).checked).toBe(true)

    await row.find(".buff-row-toggle").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).not.toContain(coreId)

    await wrapper.setProps({ show: false, selectedIds: payload.selectedBuffIds })
    await openModal(wrapper)
    expect(buffRowByText(wrapper, "薇薇安·班希 | 核心被动：命运悲歌").classes()).not.toContain("is-selected")
  })

  it("shows Vivian Cinema 2's proficiency yield bonus as Release-only", async () => {
    const vivianMeta = {
      ...meta,
      agents: [{
        id: "vivian",
        combatBuffs: {
          cinemaBuffs: [{
            cinemaLevel: 2,
            cinemaName: { zhCN: "暴风雨夜，暴风雨夜" },
            scope: "inCombat",
            effects: [{
              id: "vivian-cinema-2-release-proficiency-yield",
              type: "fixed",
              stat: "releaseProficiencyYieldBonus",
              value: 30,
              mode: "flat",
              target: { kind: "anomaly", settlementType: "release" },
            }],
          }],
        },
      }],
    }
    const wrapper = mountModal({ scope: "character", meta: vivianMeta, agentId: "vivian", cinemaLevel: 2 })

    await openModal(wrapper)
    await expandAllRows(wrapper)

    const text = wrapper.find(".buff-effect-lines").text()
    expect(text).toContain("异放精通收益提升 +30%（异放）")
    expect(text).not.toContain("异放：全部原异常")
  })

  it("shows long skill target lists in a hover/click popover and keeps short ones inline", async () => {
    const longTargets = ["basic", "dodge", "special", "chain"].map(skillType => ({ kind: "skillType", skillType }))
    const foldMeta = {
      ...meta,
      agents: [{
        ...meta.agents[0],
        combatBuffs: {
          corePassive: {
            scope: "inCombat",
            source: { zhCN: "核心被动" },
            effects: [
              { id: "long", type: "fixed", stat: "critDmg", value: 20, target: { kind: "skill", skillTargets: longTargets } },
              { id: "short", type: "fixed", stat: "critRate", value: 10, target: { kind: "skill", skillTargets: longTargets.slice(0, 2) } },
            ],
          },
        },
      }],
    }
    const wrapper = mountModal({ scope: "character", meta: foldMeta })
    await openModal(wrapper)

    await wrapper.find(".standard-buff-row .buff-expand-toggle").trigger("click")

    const toggles = wrapper.findAll(".skill-target-toggle")
    expect(toggles).toHaveLength(1)
    expect(toggles[0]!.text()).toBe("适用 4 个技能")
    expect(toggles[0]!.attributes("aria-expanded")).toBe("false")
    expect(wrapper.find(".skill-target-popover").exists()).toBe(false)

    // 悬停打开浮层，展示全部 4 个技能条目
    const popover = wrapper.findComponent({ name: "NPopover" })
    await popover.vm.$emit("update:show", true)
    expect(wrapper.get(".skill-target-toggle").attributes("aria-expanded")).toBe("true")
    expect(wrapper.findAll(".skill-target-popover-item")).toHaveLength(4)

    // 鼠标移出自动关闭
    await popover.vm.$emit("update:show", false)
    expect(wrapper.get(".skill-target-toggle").attributes("aria-expanded")).toBe("false")
    expect(wrapper.find(".skill-target-popover").exists()).toBe(false)

    // 点击可固定展开，再次点击收起
    await toggles[0]!.trigger("click")
    expect(wrapper.get(".skill-target-toggle").attributes("aria-expanded")).toBe("true")
    expect(wrapper.findAll(".skill-target-popover-item")).toHaveLength(4)
    await toggles[0]!.trigger("click")
    expect(wrapper.get(".skill-target-toggle").attributes("aria-expanded")).toBe("false")

    // 两个技能的短列表保持原样内联
    expect(wrapper.text()).toMatch(/暴击率[^（]*（技能：[^；）]+；[^；）]+）/)
  })

  it("renders scoped navigation structures across character, team, and environment modals without legacy tab bar", async () => {
    const charWrapper = mountModal({ scope: "character" })
    await openModal(charWrapper)
    expect(charWrapper.find(".buff-category-tabs").exists()).toBe(false)
    expect(charWrapper.find('[data-testid="character-master-rail"]').exists()).toBe(true)
    expect(charWrapper.text()).toContain("角色自身增益")
    expect(charWrapper.text()).toContain("装备音擎增益")
    charWrapper.unmount()

    const teamWrapper = mountModal({ scope: "team" })
    await openModal(teamWrapper)
    expect(teamWrapper.find(".buff-category-tabs").exists()).toBe(false)
    expect(teamWrapper.find('[data-testid="team-nav-slot-0"]').exists()).toBe(true)
    expect(teamWrapper.find('[data-testid="team-nav-slot-1"]').exists()).toBe(true)
    expect(teamWrapper.find('[data-testid="team-nav-gear"]').exists()).toBe(true)
    teamWrapper.unmount()

    const envWrapper = mountModal({ scope: "environment" })
    await openModal(envWrapper)
    expect(envWrapper.find(".buff-category-tabs").exists()).toBe(false)
    expect(envWrapper.get('[data-testid="env-tab-field"]').text()).toContain("场地 Buff")
    expect(envWrapper.get('[data-testid="env-tab-boss"]').text()).toContain("Boss Buff")
    expect(envWrapper.get('[data-testid="env-tab-custom"]').text()).toContain("自定义 Buff")
    envWrapper.unmount()
  })

  function multiSelfBuffMeta() {
    return {
      ...meta,
      agents: [{
        ...meta.agents[0],
        combatBuffs: {
          corePassive: {
            scope: "inCombat",
            name: { zhCN: "摧心" },
            source: { zhCN: "摧心" },
            effects: [{ id: "self-crit", type: "fixed", stat: "critDmg", value: 30 }],
          },
          additionalAbility: {
            scope: "inCombat",
            name: { zhCN: "勠力" },
            source: { zhCN: "勠力" },
            effects: [{ id: "self-atk", type: "fixed", stat: "atkFlat", value: 300 }],
          },
          skillBuffs: [{
            id: "guixi",
            name: { zhCN: "诡袭" },
            scope: "inCombat",
            effects: [{ id: "self-dmg", type: "fixed", stat: "dmgBonus", value: 20 }],
          }],
        },
      }],
    }
  }

  it("keeps unselected rows collapsed, expands selected rows, and exposes an accessible arrow", async () => {
    const wrapper = mountModal({
      scope: "character",
      meta: multiSelfBuffMeta(),
      selectedIds: ["agent:agent_a.corePassive"],
    })
    await openModal(wrapper)

    const selected = buffRowByText(wrapper, "摧心")
    expect(selected.classes()).toContain("is-selected")
    expect(selected.find(".buff-effect-lines").exists()).toBe(true)
    expect(selected.find(".buff-expand-toggle").attributes("aria-expanded")).toBe("true")

    const unselected = buffRowByText(wrapper, "勠力")
    expect(unselected.find(".buff-effect-lines").exists()).toBe(false)
    const arrow = unselected.find(".buff-expand-toggle")
    expect(arrow.attributes("aria-expanded")).toBe("false")
    await arrow.trigger("click")
    expect(arrow.attributes("aria-expanded")).toBe("true")
    expect(unselected.find(".buff-effect-lines").exists()).toBe(true)
  })

  it("pins Buffs selected at open time first and keeps the order while ticking more", async () => {
    const lastId = "agent:agent_a.skill.guixi"
    const wrapper = mountModal({
      scope: "character",
      meta: multiSelfBuffMeta(),
      selectedIds: [lastId],
    })
    await openModal(wrapper)

    const rows = () => wrapper.findAll(".buff-row")
    expect(rows()).toHaveLength(3)
    expect(rows()[0]!.classes()).toContain("is-selected")
    expect(rows()[0]!.attributes("data-buff-id") ?? rows()[0]!.html()).toContain(lastId)
    expect(wrapper.find(".buff-list-divider").text()).toBe("未选")

    // 勾选另一条时不立刻跳到顶部，避免列表在手下移动
    const orderBefore = rows().map(row => row.attributes("data-buff-id"))
    await rows()[2]!.find('input[type="checkbox"]').setValue(true)
    expect(rows().map(row => row.attributes("data-buff-id"))).toEqual(orderBefore)
    expect(rows()[2]!.classes()).toContain("is-selected")
    expect(rows()[1]!.classes()).not.toContain("is-selected")
  })

  it("filters character buffs by effect chips and resets them when reopening", async () => {
    const wrapper = mountModal({
      scope: "character",
      meta: multiSelfBuffMeta(),
    })
    await openModal(wrapper)
    await wrapper.get('[data-testid="character-buff-more-toggle"]').trigger("click")
    await nextTick()

    const chips = wrapper.findAll("[data-effect-group]")
    expect(chips.length).toBeGreaterThan(1)
    const total = wrapper.findAll(".buff-row").length
    await chips[0]!.trigger("click")
    expect(chips[0]!.attributes("aria-pressed")).toBe("true")
    const filtered = wrapper.findAll(".buff-row").length
    expect(filtered).toBeGreaterThan(0)
    expect(filtered).toBeLessThan(total)

    await wrapper.setProps({ show: false })
    await openModal(wrapper)
    await wrapper.get('[data-testid="character-buff-more-toggle"]').trigger("click")
    await nextTick()
    expect(wrapper.findAll(".buff-row")).toHaveLength(total)
    expect(wrapper.find('.buff-filter-chip[aria-pressed="true"]').text()).toBe("全部")
  })

  it("clears an unavailable effect filter after searching another buff", async () => {
    const wrapper = mountModal({
      scope: "character",
      meta: multiSelfBuffMeta(),
    })
    await openModal(wrapper)
    await wrapper.get('[data-testid="character-buff-more-toggle"]').trigger("click")
    await nextTick()
    await wrapper.get('[data-effect-group="atk"]').trigger("click")
    await wrapper.get('input[placeholder="搜索自身或音擎增益..."]').setValue("摧心")
    expect(wrapper.findAll(".buff-row")).toHaveLength(1)
    expect(wrapper.get(".buff-row").text()).toContain("摧心")
    await wrapper.get('input[placeholder="搜索自身或音擎增益..."]').setValue("")
    expect(wrapper.findAll(".buff-row")).toHaveLength(3)
  })

  it("filters teammate w-engines by specialty chip and search query in the team gear dropdown", async () => {
    const wrapper = mountModal({
      scope: "team",
      meta: { ...meta, wEngines: teammateWEngines.map((engine, index) => ({ ...engine, specialty: index ? "support" : "attack" })) },
    })
    await openTeammateWEngineTab(wrapper)
    await wrapper.get('[aria-label="按音擎特性筛选"]').findAll("button").find(button => button.text() === "强攻")!.trigger("click")
    await nextTick()
    expect(wrapper.findAll(".ta-we-option")).toHaveLength(1)
    expect(wrapper.get(".ta-we-option").text()).toContain("队友音擎甲")

    await wrapper.get('[aria-label="按音擎特性筛选"]').findAll("button").find(button => button.text() === "全部")!.trigger("click")
    await wrapper.get('[data-testid="team-wengine-search"]').setValue("队友音擎乙")
    await nextTick()
    expect(wrapper.findAll(".ta-we-option")).toHaveLength(1)
    expect(wrapper.get(".ta-we-option").text()).toContain("队友音擎乙")

    await wrapper.get('[data-testid="team-wengine-search"]').setValue("")
    await nextTick()
    expect(wrapper.findAll(".ta-we-option")).toHaveLength(2)
  })

  it("shows selected counts and status badges in scoped navigation cards and character counts", async () => {
    const envWrapper = mountModal({ scope: "environment", selectedIds: [fieldBuffs[0]!.id] })
    await openModal(envWrapper)
    expect(envWrapper.get('[data-testid="env-tab-field"]').text()).toContain("已启用")
    expect(envWrapper.get('[data-testid="env-tab-field"]').text()).toContain("极境彻风")
    expect(envWrapper.get('[data-testid="env-tab-boss"]').text()).toContain("未选择")
    envWrapper.unmount()

    const charWrapper = mountModal({
      scope: "character",
      meta: multiSelfBuffMeta(),
      selectedIds: ["agent:agent_a.corePassive"],
    })
    await openModal(charWrapper)
    expect(charWrapper.text()).toContain("已选 1 项")
    expect(charWrapper.text()).toContain("自身 1/3")
    charWrapper.unmount()
  })

  it("keeps apply and cancel semantics while the row disclosure is open", async () => {
    const wrapper = mountModal({
      scope: "character",
      meta: multiSelfBuffMeta(),
    })
    await openModal(wrapper)
    const row = buffRowByText(wrapper, "摧心")
    await row.find(".buff-expand-toggle").trigger("click")
    expect(row.find(".buff-effect-lines").exists()).toBe(true)
    await buttonByText(wrapper, "取消").trigger("click")
    expect(wrapper.emitted("apply")).toBeUndefined()

    await wrapper.setProps({ show: false })
    await openModal(wrapper)
    const reopened = buffRowByText(wrapper, "摧心")
    expect(reopened.find(".buff-effect-lines").exists()).toBe(false)
    await reopened.find(".buff-row-toggle").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")
    expect((wrapper.emitted("apply")?.[0]?.[0] as any).selectedBuffIds).toContain("agent:agent_a.corePassive")
  })

  it("starts with empty slots, picks teammates with deduplication in inline picker, and applies team selection", async () => {
    const wrapper = mountModal({ scope: "team" })
    await openTeammateTab(wrapper)
    expect(wrapper.find('[data-testid="teammate-inline-picker"]').exists()).toBe(true)
    expect(wrapper.findAll(".buff-row")).toHaveLength(0)
    expect(wrapper.find('[data-testid="teammate-option-physical_support"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="teammate-option-fire_support"]').exists()).toBe(true)
    expect(wrapper.find('[data-testid="teammate-option-legacy_unknown"]').exists()).toBe(true)

    await pickTeammateInSlot(wrapper, 0, "fire_support")
    expect(selectedRow(wrapper, "火系团队增益")).toBe(true)

    // 选第二位队友时第一位已选队友自动去重
    await wrapper.get('[data-testid="team-empty-pick-1"]').trigger("click")
    await nextTick()
    expect(wrapper.find('[data-testid="teammate-option-fire_support"]').exists()).toBe(false)
    await wrapper.get('[data-testid="teammate-option-physical_support"]').trigger("click")
    await nextTick()

    await buffRowByText(wrapper, "火系团队增益").find(".buff-row-toggle").trigger("click")
    expect(selectedRow(wrapper, "火系团队增益")).toBe(false)
    await buffRowByText(wrapper, "火系团队增益").find(".buff-row-toggle").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(new Set(payload.selectedBuffIds)).toEqual(new Set(["teammate.fire_support", "teammate.physical_support"]))
    expect(payload.buffPickerState.teammateSlots).toEqual(teammateSlotState("fire_support", "physical_support").teammateSlots)
  })

  it("keeps teammate cards compact and expands their description without changing selection", async () => {
    const customMeta = cinemaTeammateMeta()
    const longDescription = "这是完整的队友技能说明，需要保留触发条件、持续时间以及各项增益的完整描述。".repeat(5)
    customMeta.teammateCombatBuffGroups[0].buffs[0].description = { zhCN: longDescription }
    const wrapper = mountModal({ scope: "team", meta: customMeta, buffPickerState: teammateSlotState("slot_a") })
    await openTeammateTab(wrapper)
    const row = buffRowByText(wrapper, "队友甲 | 核心被动")
    expect(row.find(".avatar").exists()).toBe(false)
    expect(row.find(".chip-row").exists()).toBe(false)
    expect(row.find(".buff-row-toggle").text()).toContain("核心被动")
    expect(row.find(".teammate-buff-description").exists()).toBe(false)
    const disclosure = row.find(".buff-expand-toggle")
    expect(disclosure.attributes("aria-expanded")).toBe("false")
    await disclosure.trigger("click")
    expect(disclosure.attributes("aria-expanded")).toBe("true")
    expect(row.find(".teammate-buff-description").text()).toContain(longDescription)
    expect(selectedRow(wrapper, "队友甲 | 核心被动")).toBe(false)
    await disclosure.trigger("click")
    expect(disclosure.attributes("aria-expanded")).toBe("false")
    await buttonByText(wrapper, "应用选择").trigger("click")
    expect((wrapper.emitted("apply")?.[0]?.[0] as any).selectedBuffIds).toEqual([])
  })

  it("edits teammate stack counts with number inputs and preserves independent coverage and modifiers", async () => {
    const coverage = { default: 1, min: 0, max: 1, step: 0.1 }
    const customMeta = {
      ...meta,
      teammateCombatBuffGroups: [{
        id: "stack_owner", name: { zhCN: "层数队友" }, specialty: "support",
        buffs: [{
          id: "stack_owner.core", source: { zhCN: "核心被动" },
          description: { zhCN: "两条效果独立设置覆盖率并共用层数。" },
          effects: [
            { id: "stack_atk", type: "stacked", stat: "atkFlat", valuePerStack: 20, maxStacks: 3, defaultStacks: 2, stackGroup: "shared", stackLabel: { zhCN: "增益层数" }, coverage },
            { id: "stack_crit", type: "stacked", stat: "critDmg", valuePerStack: 10, maxStacks: 3, defaultStacks: 2, stackGroup: "shared", stackLabel: { zhCN: "增益层数" }, coverage },
          ],
        }, {
          id: "stack_owner.cinema_1", source: { zhCN: "影画一" }, effects: [],
          buffModifiers: [{ id: "amplify", operation: "multiplyResolvedValue", factor: 1.5, targetBuffIds: ["stack_owner.core"], targetEffectIds: ["stack_atk"], label: { zhCN: "提升核心增益" } }],
        }],
      }],
    }
    const wrapper = mountModal({ scope: "team", meta: customMeta, selectedIds: ["stack_owner.core", "stack_owner.cinema_1"] })
    await openTeammateTab(wrapper)
    const row = buffRowByText(wrapper, "层数队友 | 核心被动")
    expect(row.find("input[type='range']").exists()).toBe(false)
    expect(row.findAll(".stack-input")).toHaveLength(1)
    const stacks = row.find(".stack-input")
    expect(stacks.attributes("aria-label")).toBe("增益层数")
    expect(stacks.attributes("max")).toBe("3")
    expect((stacks.element as HTMLInputElement).value).toBe("2")
    await stacks.setValue(1)
    expect(row.text()).toContain("攻击力 +20")
    expect(row.text()).toContain("暴击伤害% +10%")
    const coverages = row.findAll(".rule-coverage-control input")
    expect(coverages).toHaveLength(2)
    await coverages[0].setValue(40)
    await coverages[1].setValue(70)
    const cinema = buffRowByText(wrapper, "层数队友 | 影画一")
    expect(cinema.find(".buff-modifier-line").text()).toContain("提升核心增益")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.runtimeInputs["stack_owner.core"].effects).toMatchObject({
      stack_atk: { stacks: 1, coverage: 0.4 },
      stack_crit: { stacks: 1, coverage: 0.7 },
    })
    expect(payload.selectedBuffIds).toEqual(["stack_owner.core", "stack_owner.cinema_1"])
  })

  it("persists independent teammate Buff parameters and derives Special Skill level from cinema", async () => {
    const wrapper = mountModal({ scope: "team", meta: remielleRuntimeMeta(), buffPickerState: teammateSlotState("remielle_dan") })
    await openTeammateTab(wrapper)

    expect(wrapper.findAll(".teammate-runtime-header")).toHaveLength(0)
    await expandBuffRow(wrapper, "异化系数")
    await expandBuffRow(wrapper, "按异常特性代理人人数提升攻击力")
    await expandBuffRow(wrapper, "全队伤害提升")
    expect(wrapper.findAll(".buff-runtime-parameters")).toHaveLength(2)

    const coreRow = buffRowByText(wrapper, "异化系数")
    const additionalRow = buffRowByText(wrapper, "按异常特性代理人人数提升攻击力")
    const specialRow = buffRowByText(wrapper, "全队伤害提升")
    expect(coreRow.findAll(".buff-runtime-parameter")).toHaveLength(1)
    expect(additionalRow.findAll(".buff-runtime-parameter")).toHaveLength(1)
    expect(specialRow.findAll(".buff-runtime-parameter")).toHaveLength(0)
    expect(additionalRow.text()).toContain("攻击力 +1600")
    expect(additionalRow.text()).not.toContain("攻击力 +240")
    expect(additionalRow.text()).not.toContain("攻击力 +480")
    expect(additionalRow.find(".chip-row").exists()).toBe(false)
    expect(coreRow.findAll(".buff-effect-row")).toHaveLength(2)

    await coreRow.find(".buff-runtime-parameter").findAll("button")
      .find(button => button.text() === "2")!.trigger("click")
    expect(coreRow.findAll(".buff-effect-row")).toHaveLength(1)
    expect(additionalRow.text()).toContain("攻击力 +1600")

    const initialAtkInput = additionalRow.find(".runtime-grid input[type='number']")
    expect(initialAtkInput.element.getAttribute("value")).toBe("4000")
    await initialAtkInput.setValue("3000")
    await additionalRow.find(".buff-runtime-parameter").findAll("button")
      .find(button => button.text() === "1")!.trigger("click")
    expect(additionalRow.text()).toContain("攻击力 +180")
    expect(initialAtkInput.element.getAttribute("value")).toBe("3000")
    await initialAtkInput.setValue("4000")
    await additionalRow.find(".buff-runtime-parameter").findAll("button")
      .find(button => button.text() === "3")!.trigger("click")

    await coreRow.find(".buff-row-toggle").trigger("click")
    await additionalRow.find(".buff-row-toggle").trigger("click")
    await specialRow.find(".buff-row-toggle").trigger("click")
    expect(specialRow.find(".runtime-grid input").exists()).toBe(false)
    expect(specialRow.text()).toContain("特殊技（12级）")
    await teammateCinema(wrapper, 0).setValue("5")
    expect(specialRow.text()).toContain("特殊技（16级）")
    expect(specialRow.text()).toContain("+24%")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toEqual(["remielle.core", "remielle.additional", "remielle.special"])
    expect(payload.runtimeInputs["remielle.core"].parameters.anomalyAgentCount).toBe(2)
    expect(payload.runtimeInputs["remielle.additional"].parameters.anomalyAgentCount).toBe(3)
    expect(payload.runtimeInputs["teammate:remielle_dan"]).toBeUndefined()
    expect(payload.runtimeInputs["remielle.special"]?.effects?.["special-level"]?.sourceValue).toBeUndefined()

    await wrapper.setProps({
      show: false,
      selectedIds: payload.selectedBuffIds,
      runtimeInputs: payload.runtimeInputs,
      buffPickerState: payload.buffPickerState,
    })
    await openTeammateTab(wrapper)
    expect(buffRowByText(wrapper, "全队伤害提升").text()).toContain("特殊技（16级）")
    expect(buffRowByText(wrapper, "按异常特性代理人人数提升攻击力").text()).toContain("攻击力 +1600")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const reopenedPayload = wrapper.emitted("apply")?.[1]?.[0] as any
    expect(reopenedPayload.runtimeInputs["remielle.core"].parameters.anomalyAgentCount).toBe(2)
    expect(reopenedPayload.runtimeInputs["remielle.additional"].parameters.anomalyAgentCount).toBe(3)
  })

  it("renders Rina potential awakening as one Buff with PEN and potential-level controls", async () => {
    const wrapper = mountModal({ scope: "team", meta: rinaPotentialMeta(), buffPickerState: teammateSlotState("rina") })
    await openTeammateTab(wrapper)
    await expandBuffRow(wrapper, "丽娜 | 潜能觉醒")

    const rows = wrapper.findAll(".buff-row")
    expect(rows).toHaveLength(1)
    const row = rows[0]
    expect(row.find(".buff-row-toggle").attributes("aria-label")).toContain("丽娜 | 潜能觉醒")
    expect(row.find(".buff-row-toggle").text()).toContain("潜能觉醒")
    expect(row.findAll(".buff-runtime-parameter")).toHaveLength(1)
    expect(row.find(".buff-runtime-parameter").text()).toContain("潜能觉醒等级")
    expect(row.findAll(".buff-runtime-parameter button").map(button => button.text())).toEqual(["P2", "P3", "P4", "P5", "P6"])
    expect(row.findAll(".runtime-grid input[type='number']")).toHaveLength(1)
    expect(row.text()).toContain("攻击力 +576")
    expect(row.text()).toContain("防御力 +468")

    await row.findAll(".buff-runtime-parameter button").find(button => button.text() === "P2")!.trigger("click")
    expect(row.text()).toContain("攻击力 +216")
    expect(row.text()).toContain("防御力 +180")
    expect(row.text()).not.toContain("攻击力 +576")

    const penInput = row.find(".runtime-grid input[type='number']")
    await penInput.setValue("10")
    await row.find(".buff-row-toggle").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toEqual(["rina.potential.perfect_service"])
    expect(payload.runtimeInputs["rina.potential.perfect_service"].parameters.potentialLevel).toBe("P2")
    expect(payload.runtimeInputs["rina.potential.perfect_service"].effects.rina_potential_atk_p2.sourceValue).toBe(10)
    expect(payload.runtimeInputs["rina.potential.perfect_service"].effects.rina_potential_def_p2.sourceValue).toBe(10)
  })

  it("shows Koleda potential awakening as one card with one level selector", async () => {
    const wrapper = mountModal({ scope: "team", meta: koledaPotentialMeta(), buffPickerState: teammateSlotState("koleda") })
    await openTeammateTab(wrapper)

    const row = buffRowByText(wrapper, "锋御与非锋御角色增益")
    await expandBuffRow(wrapper, "锋御与非锋御角色增益")
    expect(wrapper.findAll(".buff-row").filter(item => item.text().includes("锋御与非锋御角色增益"))).toHaveLength(1)
    expect(row.findAll(".buff-runtime-parameter")).toHaveLength(1)
    expect(row.find(".buff-runtime-parameter").text()).toContain("潜能觉醒等级")
    expect(row.findAll(".buff-runtime-parameter button").map(button => button.text())).toEqual(["P2", "P3", "P4", "P5", "P6"])
    expect(row.text()).toContain("锐化伤害加成% +12%")
    expect(row.text()).toContain("暴击伤害% +35%")

    await row.findAll(".buff-runtime-parameter button").find(button => button.text() === "P2")!.trigger("click")
    expect(row.text()).toContain("锐化伤害加成% +4%")
    expect(row.text()).toContain("暴击伤害% +11%")
    expect(row.text()).not.toContain("锐化伤害加成% +12%")

    await row.find(".buff-row-toggle").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toEqual(["koleda.potential.demolition_operation"])
    expect(payload.runtimeInputs["koleda.potential.demolition_operation"].parameters.potentialLevel).toBe("P2")
  })

  it("previews and persists Ju Fufu's attack-converted Tiger Roar crit damage", async () => {
    const buffId = "juhufu.core_tiger_roar_crit_dmg"
    const effectId = "juhufu_core_tiger_roar_crit_dmg"
    const juhufuMeta = {
      ...meta,
      teammateCombatBuffGroups: [{
        id: "juhufu",
        name: { zhCN: "橘福福" },
        attribute: "fire",
        specialty: "stun",
        buffs: [{
          id: buffId,
          source: { zhCN: "核心被动（F级）" },
          description: {
            zhCN: "拥有[威风]时，橘福福可为全队施加[虎啸]效果：暴击伤害提升20%，橘福福的初始攻击力大于等于2800点时，每超过100点攻击力会使暴击伤害额外提升5%，最多额外提升30%。",
          },
          scope: "inCombat",
          effects: [{
            id: effectId,
            type: "formula",
            target: { kind: "default" },
            stat: "critDmg",
            mode: "flat",
            source: {
              variable: "x",
              label: { zhCN: "橘福福初始攻击力" },
              defaultValue: 3400,
              min: 0,
              step: 50,
            },
            formula: {
              expression: "clamp(20 + floor((x - 2800) / 2) / 10, 20, 50)",
              valueUnit: "storedPercent",
            },
            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
          }],
        }],
      }],
    }
    const wrapper = mountModal({ scope: "team", meta: juhufuMeta, buffPickerState: teammateSlotState("juhufu") })
    await openTeammateTab(wrapper)

    const row = await expandBuffRow(wrapper, "虎啸")
    const initialAtkInput = row.find(".runtime-grid input[type='number']")
    expect(initialAtkInput.element.getAttribute("value")).toBe("3400")
    expect(initialAtkInput.element.getAttribute("step")).toBe("50")
    expect(row.text()).toContain("暴击伤害% +50%")

    await row.find(".buff-row-toggle").trigger("click")
    await initialAtkInput.setValue("2851")
    expect(row.text()).toContain("暴击伤害% +22.5%")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toEqual([buffId])
    expect(payload.runtimeInputs[buffId].effects[effectId].sourceValue).toBe(2851)

    await wrapper.setProps({
      show: false,
      selectedIds: payload.selectedBuffIds,
      runtimeInputs: payload.runtimeInputs,
    })
    await openTeammateTab(wrapper)

    const reopenedRow = buffRowByText(wrapper, "橘福福初始攻击力")
    expect(reopenedRow.find(".runtime-grid input[type='number']").element.getAttribute("value")).toBe("2851")
    expect(reopenedRow.text()).toContain("暴击伤害% +22.5%")
  })

  it("discards un-applied per-Buff counts and the cinema-derived Special Skill tier", async () => {
    const wrapper = mountModal({ scope: "team", meta: remielleRuntimeMeta(), buffPickerState: teammateSlotState("remielle_dan") })
    await openTeammateTab(wrapper)
    await expandBuffRow(wrapper, "异化系数")
    await expandBuffRow(wrapper, "按异常特性代理人人数提升攻击力")
    await expandBuffRow(wrapper, "全队伤害提升")
    await buffRowByText(wrapper, "异化系数").find(".buff-runtime-parameter").findAll("button")
      .find(button => button.text() === "1")!.trigger("click")
    await buffRowByText(wrapper, "按异常特性代理人人数提升攻击力").find(".buff-runtime-parameter").findAll("button")
      .find(button => button.text() === "2")!.trigger("click")
    await teammateCinema(wrapper, 0).setValue("6")
    expect(buffRowByText(wrapper, "全队伤害提升").text()).toContain("特殊技（16级）")
    expect(buffRowByText(wrapper, "全队伤害提升").text()).toContain("+24%")
    await buttonByText(wrapper, "取消").trigger("click")

    await wrapper.setProps({ show: false })
    await openTeammateTab(wrapper)
    await expandBuffRow(wrapper, "全队伤害提升")
    await expandBuffRow(wrapper, "按异常特性代理人人数提升攻击力")
    expect((teammateCinema(wrapper, 0).element as HTMLSelectElement).value).toBe("0")
    expect(buffRowByText(wrapper, "全队伤害提升").text()).toContain("特殊技（12级）")
    expect(buffRowByText(wrapper, "全队伤害提升").text()).toContain("+18%")
    expect(buffRowByText(wrapper, "全队伤害提升").find(".runtime-grid input").exists()).toBe(false)
    expect(buffRowByText(wrapper, "按异常特性代理人人数提升攻击力").text()).toContain("攻击力 +1600")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.runtimeInputs["teammate:remielle_dan"]).toBeUndefined()
    expect(payload.runtimeInputs["remielle.core"]).toBeUndefined()
    expect(payload.runtimeInputs["remielle.additional"]).toBeUndefined()
  })

  it("migrates the legacy teammate count into each selected Buff", async () => {
    const wrapper = mountModal({
      scope: "team",
      meta: remielleRuntimeMeta(),
      selectedIds: ["remielle.core", "remielle.additional"],
      runtimeInputs: {
        "teammate:remielle_dan": { parameters: { anomalyAgentCount: 2 } },
      },
    })
    await openTeammateTab(wrapper)
    expect(buffRowByText(wrapper, "按异常特性代理人人数提升攻击力").text()).toContain("攻击力 +480")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.runtimeInputs["remielle.core"].parameters.anomalyAgentCount).toBe(2)
    expect(payload.runtimeInputs["remielle.additional"].parameters.anomalyAgentCount).toBe(2)
    expect(payload.runtimeInputs["teammate:remielle_dan"]).toBeUndefined()
  })

  it("keeps the maintenance-authored Buff order in each column after text search", async () => {
    const orderedMeta = {
      ...meta,
      teammateCombatBuffGroups: [
        {
          id: "ordered_a",
          name: { zhCN: "顺序角色甲" },
          attribute: "physical",
          specialty: "support",
          buffs: [
            { id: "ordered_a.additional", source: { zhCN: "额外能力" }, description: { zhCN: "顺序测试" }, effects: [] },
            { id: "ordered_a.core", source: { zhCN: "核心被动" }, description: { zhCN: "顺序测试" }, effects: [] },
          ],
        },
        {
          id: "ordered_b",
          name: { zhCN: "顺序角色乙" },
          attribute: "fire",
          specialty: "attack",
          buffs: [{ id: "ordered_b.cinema", source: { zhCN: "影画一" }, description: { zhCN: "顺序测试" }, effects: [] }],
        },
      ],
    }
    const wrapper = mountModal({ scope: "team", meta: orderedMeta, buffPickerState: teammateSlotState("ordered_a", "ordered_b") })
    const labels = () => wrapper.findAll(".buff-row .buff-row-toggle").map(item => item.attributes("aria-label"))

    await openTeammateTab(wrapper)
    expect(labels()).toEqual([
      "顺序角色甲 | 额外能力",
      "顺序角色甲 | 核心被动",
      "顺序角色乙 | 影画一",
    ])

    // 勾选和展开不打乱各列目录维护顺序
    await buffRowByText(wrapper, "顺序角色甲 | 核心被动").find(".buff-row-toggle").trigger("click")
    await nextTick()
    expect(labels()).toEqual([
      "顺序角色甲 | 额外能力",
      "顺序角色甲 | 核心被动",
      "顺序角色乙 | 影画一",
    ])
  })

  it("infers legacy slots in catalog order without automatically selecting other Buffs", async () => {
    const wrapper = mountModal({
      scope: "team",
      meta: cinemaTeammateMeta(),
      selectedIds: ["slot_b.core", "nonstandard_beta"],
    })
    await openTeammateTab(wrapper)
    expect(teammateSlot(wrapper, 0).text()).toContain("队友甲")
    expect(teammateSlot(wrapper, 1).text()).toContain("队友乙")
    expect((teammateCinema(wrapper, 0).element as HTMLSelectElement).value).toBe("2")
    expect(selectedRow(wrapper, "队友甲 | 核心被动")).toBe(false)
    expect(selectedRow(wrapper, "影画一：初阶增益")).toBe(false)
    expect(selectedRow(wrapper, "影画二：进阶增益")).toBe(true)
    expect(wrapper.findAll(".buff-row")).toHaveLength(7)
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toEqual(["slot_b.core", "nonstandard_beta"])
    expect(payload.buffPickerState).toEqual(teammateSlotState("slot_a", "slot_b", 2))
  })

  it("auto-selects ordinary and potential Buffs (without source tags when unimported) and cumulatively changes cinema", async () => {
    const wrapper = mountModal({ scope: "team", meta: cinemaTeammateMeta(), buffPickerState: { origin: "adminDefault", teammateSlots: [null, null] } })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, "slot_a")
    expect((teammateCinema(wrapper, 0).element as HTMLSelectElement).value).toBe("0")
    expect(selectedRow(wrapper, "队友甲 | 核心被动")).toBe(true)
    expect(selectedRow(wrapper, "队友甲 | 额外能力")).toBe(true)
    expect(selectedRow(wrapper, "影画一：初阶增益")).toBe(false)
    expect(selectedRow(wrapper, "影画二：进阶增益")).toBe(false)
    expect(selectedRow(wrapper, "最终增益")).toBe(false)
    expect(selectedRow(wrapper, "潜能觉醒")).toBe(true)
    expect(wrapper.text()).not.toContain("管理员默认")
    expect(wrapper.text()).not.toContain("用户修改")
    expect(wrapper.findAll(".buff-row")).toHaveLength(6)

    await buffRowByText(wrapper, "队友甲 | 额外能力").find(".buff-row-toggle").trigger("click")
    await buffRowByText(wrapper, "潜能觉醒").find(".buff-row-toggle").trigger("click")
    expect(wrapper.text()).not.toContain("用户修改")
    await teammateCinema(wrapper, 0).setValue("2")
    expect(selectedRow(wrapper, "影画一：初阶增益")).toBe(true)
    expect(selectedRow(wrapper, "影画二：进阶增益")).toBe(true)
    expect(selectedRow(wrapper, "最终增益")).toBe(false)
    expect(selectedRow(wrapper, "队友甲 | 额外能力")).toBe(false)
    expect(selectedRow(wrapper, "潜能觉醒")).toBe(false)
    await teammateCinema(wrapper, 0).setValue("1")
    expect(selectedRow(wrapper, "影画一：初阶增益")).toBe(true)
    expect(selectedRow(wrapper, "影画二：进阶增益")).toBe(false)
    expect(selectedRow(wrapper, "潜能觉醒")).toBe(false)

    // The shortcut never makes high-cinema Buffs inaccessible to manual selection.
    await buffRowByText(wrapper, "最终增益").find(".buff-row-toggle").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(new Set(payload.selectedBuffIds)).toEqual(new Set(["slot_a.core", "nonstandard_alpha", "slot_a.cinema.6"]))
    expect(payload.buffPickerState.teammateSlots).toEqual(teammateSlotState("slot_a", null, 1).teammateSlots)
    expect(payload.buffPickerState.manualKeys).toEqual(expect.arrayContaining([
      "slot:0:teammateId",
      "cinema:slot_a",
      "enabled:slot_a.additional",
      "enabled:slot_a.potential",
      "enabled:slot_a.cinema.6",
    ]))
    expect(payload.buffPickerState.manualKeys).not.toContain("enabled:slot_a.core")
    expect(payload.buffPickerState.manualKeys).not.toContain("enabled:nonstandard_alpha")
    expect(payload.buffPickerState.manualKeys).not.toContain("enabled:nonstandard_beta")
  })

  it("does not promote a newly picked teammate's default core to a manual choice", async () => {
    const teammateSources = {
      ownerId: "default", uid: "test", configs: {}, loadouts: [], discs: [],
      history: { slot_a: { completeness: "full", uid: "test", snapshot: { coreSkillLevel: 5, cinemaLevel: 0 } } },
    }
    const wrapper = mountModal({ scope: "team", meta: cinemaTeammateMeta(), teammateSources })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, "slot_a")
    expect(selectedRow(wrapper, "队友甲 | 核心被动")).toBe(false)
    await buffRowByText(wrapper, "队友甲 | 核心被动").find(".buff-row-toggle").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const saved = wrapper.emitted("apply")![0]![0] as any
    expect(saved.selectedBuffIds).toContain("slot_a.core")
    expect(saved.buffPickerState.manualKeys).toContain("enabled:slot_a.core")
  })

  it('lets refresh remove automatic Buffs while keeping direct user choices after reopen', async () => {
    const sources = {
      ownerId: 'default', uid: 'current-uid', configs: {}, loadouts: [], discs: [],
      history: { slot_a: { completeness: 'full', uid: 'current-uid', snapshot: { coreSkillLevel: 6, cinemaLevel: 0 } } },
    }
    const wrapper = mountModal({ scope: 'team', meta: cinemaTeammateMeta(), teammateSources: sources })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, 'slot_a')
    expect(selectedRow(wrapper, '队友甲 | 核心被动')).toBe(true)
    // 导入仅能确认核心等级。额外能力由玩家确认，来回切换仍保留最后的手动选择。
    expect(selectedRow(wrapper, '队友甲 | 额外能力')).toBe(false)
    const additional = buffRowByText(wrapper, '队友甲 | 额外能力').find('.buff-row-toggle')
    await additional.trigger('click')
    await additional.trigger('click')
    await additional.trigger('click')
    await buttonByText(wrapper, '应用选择').trigger('click')
    const first = wrapper.emitted('apply')![0]![0] as any
    expect(first.buffPickerState.manualKeys).toContain('enabled:slot_a.additional')
    expect(first.buffPickerState.manualKeys).not.toContain('enabled:slot_a.core')
    expect(first.buffPickerState.enka.overrides['enabled:slot_a.core']).toBeUndefined()

    await wrapper.setProps({ show: false, selectedIds: first.selectedBuffIds, addedBuffs: first.addedBuffs,
      runtimeInputs: first.runtimeInputs, buffPickerState: first.buffPickerState,
      teammateSources: { ...sources, history: {} } })
    await openTeammateTab(wrapper)
    expect(selectedRow(wrapper, '队友甲 | 核心被动')).toBe(false)
    expect(selectedRow(wrapper, '队友甲 | 额外能力')).toBe(true)
    await buttonByText(wrapper, '应用选择').trigger('click')
    const refreshed = wrapper.emitted('apply')![1]![0] as any
    expect(refreshed.selectedBuffIds).not.toContain('slot_a.core')
    expect(refreshed.selectedBuffIds).toContain('slot_a.additional')
    wrapper.unmount()
  })

  it('records explicit manual toggle choices before Enka adoption and preserves them on subsequent import', async () => {
    const wrapper = mountModal({ scope: 'team', meta: cinemaTeammateMeta() })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, 'slot_a')
    // 显式取消核心被动并勾选最终增益
    await buffRowByText(wrapper, '队友甲 | 核心被动').find('.buff-row-toggle').trigger('click')
    await buffRowByText(wrapper, '最终增益').find('.buff-row-toggle').trigger('click')
    await buttonByText(wrapper, '应用选择').trigger('click')
    const first = wrapper.emitted('apply')![0]![0] as any
    expect(first.buffPickerState.manualKeys).toContain('enabled:slot_a.core')
    expect(first.buffPickerState.manualKeys).toContain('enabled:slot_a.cinema.6')

    await wrapper.setProps({ show: false, selectedIds: first.selectedBuffIds, buffPickerState: first.buffPickerState })
    await openTeammateTab(wrapper)
    await buffRowByText(wrapper, '最终增益').find('.buff-row-toggle').trigger('click')
    await buttonByText(wrapper, '应用选择').trigger('click')
    const removed = wrapper.emitted('apply')![1]![0] as any
    expect(removed.selectedBuffIds).not.toContain('slot_a.core')
    expect(removed.selectedBuffIds).not.toContain('slot_a.cinema.6')
    expect(removed.buffPickerState.manualKeys).toContain('enabled:slot_a.core')
    expect(removed.buffPickerState.manualKeys).toContain('enabled:slot_a.cinema.6')

    await wrapper.setProps({ show: false, selectedIds: removed.selectedBuffIds, buffPickerState: removed.buffPickerState,
      teammateSources: { ownerId: 'default', uid: 'current-uid', configs: {}, loadouts: [], discs: [],
        history: { slot_a: { completeness: 'full', uid: 'current-uid', snapshot: { coreSkillLevel: 6, cinemaLevel: 6 } } } } })
    await openTeammateTab(wrapper)
    expect(selectedRow(wrapper, '队友甲 | 核心被动')).toBe(false)
    expect(selectedRow(wrapper, '最终增益')).toBe(false)
    wrapper.unmount()
  })

  it.each(['old-uid', 'current-uid'])('applies manual cinema without adopting an unrelated or unused record from %s', async uid => {
    const legacy = uid === 'current-uid'
    const wrapper = mountModal({ scope: 'team', meta: cinemaTeammateMeta(), teammateSources: {
      ownerId: 'default', uid: 'current-uid', configs: {}, loadouts: [], discs: [],
      history: { slot_a: { completeness: 'full', uid, snapshot: { cinemaLevel: 0 } } },
    }, buffPickerState: legacy ? { ...teammateSlotState('slot_a'), origin: 'legacyUser' } : undefined })
    await openTeammateTab(wrapper)
    if (!legacy) await pickTeammateInSlot(wrapper, 0, 'slot_a')
    await teammateCinema(wrapper, 0).setValue('1')
    expect(selectedRow(wrapper, '影画一：初阶增益')).toBe(true)
    await buttonByText(wrapper, '应用选择').trigger('click')
    const payload = wrapper.emitted('apply')?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toContain('nonstandard_alpha')
    expect(payload.buffPickerState.enka).toBeUndefined()
    expect(payload.buffPickerState.teammateSlots[0].cinemaLevel).toBe(1)
    wrapper.unmount()
  })

  it('supports packet-capture teammate sync without an Enka UID and handles resync inside More menu', async () => {
    const captureSources = {
      ownerId: 'default',
      uid: '',
      configs: {},
      loadouts: [],
      discs: [],
      history: {
        slot_a: {
          agentId: 'slot_a',
          agentName: '队友甲',
          ownerId: 'default',
          sourceType: 'account-snapshot',
          sourceKind: 'packet-capture',
          uid: null,
          completeness: 'full',
          snapshot: { coreSkillLevel: 6, cinemaLevel: 2 },
        },
      },
    }
    const wrapper = mountModal({ scope: 'team', meta: cinemaTeammateMeta(), teammateSources: captureSources })
    await openTeammateTab(wrapper)

    await pickTeammateInSlot(wrapper, 0, 'slot_a')
    expect((teammateCinema(wrapper, 0).element as HTMLSelectElement).value).toBe('2')
    expect(selectedRow(wrapper, '影画一：初阶增益')).toBe(true)
    expect(selectedRow(wrapper, '影画二：进阶增益')).toBe(true)

    await openTeamSlotMore(wrapper, 0)
    const resyncButton = () => wrapper.get('[data-testid="team-resync-import"]')
    expect(resyncButton().attributes('disabled')).toBeDefined()
    expect(wrapper.get('.ta-more-hint').text()).toContain('已与导入数据一致')

    // Non-imported runtime edits (e.g. percentage coverage) keep reset disabled
    const coreRow = buffRowByText(wrapper, '队友甲 | 核心被动')
    await coreRow.find('input[type="number"]').setValue('60')
    expect(wrapper.findAll('button').some(btn => btn.text().trim() === '恢复导入')).toBe(false)
    expect(resyncButton().attributes('disabled')).toBeDefined()

    // User manual cinema override enables 重置为导入配置, and clicking resets cleanly with inline feedback
    await teammateCinema(wrapper, 0).setValue('0')
    expect(selectedRow(wrapper, '影画一：初阶增益')).toBe(false)
    expect(wrapper.findAll('button').some(btn => btn.text().trim() === '恢复导入')).toBe(false)
    expect(resyncButton().attributes('disabled')).toBeUndefined()
    expect(wrapper.get('.ta-more-hint').text()).toContain('保留手填面板与覆盖率')
    await resyncButton().trigger('click')
    await nextTick()
    expect((teammateCinema(wrapper, 0).element as HTMLSelectElement).value).toBe('2')
    expect(selectedRow(wrapper, '影画一：初阶增益')).toBe(true)
    expect(selectedRow(wrapper, '影画二：进阶增益')).toBe(true)
    expect((coreRow.find('input[type="number"]').element as HTMLInputElement).value).toBe('60')
    expect(wrapper.get('[data-testid="buff-picker-resync-notice"]').text()).toContain('已重置为导入配置')
    await openTeamSlotMore(wrapper, 0)
    expect(resyncButton().attributes('disabled')).toBeDefined()

    // Subsequent edit clears the resync feedback notice and re-enables reset
    await buffRowByText(wrapper, '队友甲 | 核心被动').find('.buff-row-toggle').trigger('click')
    expect(wrapper.find('[data-testid="buff-picker-resync-notice"]').exists()).toBe(false)
    expect(resyncButton().attributes('disabled')).toBeUndefined()
    wrapper.unmount()
  })

  it("restores explicit slot order and manual overrides without replaying auto-selection on reopen", async () => {
    const state = { teammateSlots: [{ teammateId: "slot_b", cinemaLevel: 0 }, { teammateId: "slot_a", cinemaLevel: 2 }] }
    const wrapper = mountModal({ scope: "team", meta: cinemaTeammateMeta(), selectedIds: ["nonstandard_beta"], buffPickerState: state })
    await openTeammateTab(wrapper)
    expect(teammateSlot(wrapper, 0).text()).toContain("队友乙")
    expect(teammateSlot(wrapper, 1).text()).toContain("队友甲")
    expect(selectedRow(wrapper, "影画一：初阶增益")).toBe(false)
    expect(selectedRow(wrapper, "影画二：进阶增益")).toBe(true)
    expect(selectedRow(wrapper, "队友甲 | 核心被动")).toBe(false)
    await wrapper.get('[data-testid="team-nav-slot-1"]').trigger("click")
    await nextTick()
    await wrapper.get('[data-testid="team-nav-slot-0"]').trigger("click")
    await nextTick()
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toEqual(["nonstandard_beta"])
    expect(payload.buffPickerState).toEqual(state)
    await wrapper.setProps({ show: false, selectedIds: payload.selectedBuffIds, buffPickerState: payload.buffPickerState })
    await openTeammateTab(wrapper)
    expect(selectedRow(wrapper, "影画一：初阶增益")).toBe(false)
    expect(selectedRow(wrapper, "队友乙 | 核心被动")).toBe(false)
    expect((teammateCinema(wrapper, 1).element as HTMLSelectElement).value).toBe("2")
  })

  it("prevents duplicate teammates and removes only replaced owners and their runtime", async () => {
    const runtimeInputs = {
      "slot_a.core": { coverage: 0.6 },
      "slot_a.potential": { parameters: { potentialLevel: "P2" } },
      "teammate:slot_a": { parameters: { count: 2 } },
      "slot_b.core": { effects: { "slot_b.core.effect": { coverage: 0.8 } } },
    }
    const wrapper = mountModal({
      scope: "team",
      meta: cinemaTeammateMeta(),
      selectedIds: ["slot_a.core", "slot_a.potential", "slot_b.core", "field.keep"],
      runtimeInputs,
      buffPickerState: teammateSlotState("slot_a", "slot_b", 2),
    })
    await openTeammateTab(wrapper)
    await wrapper.get('[data-testid="team-switch-slot-0"]').trigger("click")
    await nextTick()
    expect(wrapper.find('[data-testid="teammate-option-slot_b"]').exists()).toBe(false)
    await wrapper.get('[data-testid="teammate-option-slot_c"]').trigger("click")
    await nextTick()
    expect((teammateCinema(wrapper, 0).element as HTMLSelectElement).value).toBe("0")
    expect(selectedRow(wrapper, "队友丙 | 核心被动")).toBe(true)
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(new Set(payload.selectedBuffIds)).toEqual(new Set(["slot_b.core", "slot_c.core", "field.keep"]))
    expect(payload.runtimeInputs["slot_a.core"]).toBeUndefined()
    expect(payload.runtimeInputs["slot_a.potential"]).toBeUndefined()
    expect(payload.runtimeInputs["teammate:slot_a"]).toBeUndefined()
    expect(payload.runtimeInputs["slot_b.core"]).toMatchObject(runtimeInputs["slot_b.core"])
    expect(runtimeInputs["slot_a.core"]).toEqual({ coverage: 0.6 })
  })

  it("clears a teammate only in the draft and restores its state when cancelled", async () => {
    const wrapper = mountModal({
      scope: "team",
      meta: cinemaTeammateMeta(), selectedIds: ["slot_a.core", "nonstandard_beta"],
      runtimeInputs: { "slot_a.core": { coverage: 0.7 } },
      buffPickerState: teammateSlotState("slot_a", null, 2),
    })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, null)
    expect(wrapper.findAll(".buff-row")).toHaveLength(0)
    await buttonByText(wrapper, "取消").trigger("click")
    expect(wrapper.emitted("apply")).toBeUndefined()
    await wrapper.setProps({ show: false })
    await openTeammateTab(wrapper)
    expect(selectedRow(wrapper, "影画二：进阶增益")).toBe(true)
    expect((teammateCinema(wrapper, 0).element as HTMLSelectElement).value).toBe("2")
    await pickTeammateInSlot(wrapper, 0, null)
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toEqual([])
    expect(payload.runtimeInputs["slot_a.core"]).toBeUndefined()
    expect(payload.buffPickerState.teammateSlots).toEqual([null, null])
  })

  it("filters Boss Buffs by every appearance, phase, and cross-period search", async () => {
    const wrapper = mountModal({ scope: "environment" })

    await openBossTab(wrapper)
    const selects = envFilterSelects(wrapper)
    expect(selects).toHaveLength(2)
    expect((selects[0].element as HTMLSelectElement).value).toBe("3.2")
    expect((selects[1].element as HTMLSelectElement).value).toBe("critical_assault:3.2:2")
    expect(wrapper.text()).toContain("秽息妖鬼·名可名")
    expect(wrapper.text()).toContain("魇缚者·叶释渊")
    expect(wrapper.text()).toContain("库萨里库")
    expect(wrapper.text()).toContain("异构·焚昼余火·法厄同")
    expect(wrapper.text()).not.toContain("Boss 丁")
    await selects[0].setValue("3.1")
    await nextTick()
    await selects[1].setValue("critical_assault:3.1:2")
    await nextTick()
    expect(wrapper.text()).toContain("Boss 甲")
    expect(wrapper.text()).toContain("Boss 乙")
    expect(wrapper.text()).not.toContain("Boss 丙")
    expect(wrapper.text()).not.toContain("Boss 丁")
    await envOptionByText(wrapper, "Boss 甲").trigger("click")
    await nextTick()
    const detail = wrapper.get('[data-testid="env-detail-pane"]')
    expect(detail.text()).toContain("仅说明")
    expect(detail.text()).toContain("防御 952")
    expect(detail.find("input[type='range']").exists()).toBe(true)

    await selects[0].setValue("3.0")
    await nextTick()
    await selects[1].setValue("critical_assault:3.0:3")
    await nextTick()

    const candidateText = wrapper.get('[data-testid="env-candidate-pane"]').text()
    expect(candidateText).toContain("Boss 甲")
    expect(candidateText).toContain("Boss 丙")
    expect(candidateText).not.toContain("Boss 乙")

    await wrapper.get(".env-filter-search").setValue("Boss 丙")
    await nextTick()
    const cards = wrapper.findAll('[data-testid="env-candidate-pane"] .env-option-card').map(card => card.text())
    expect(cards).toHaveLength(1)
    expect(cards[0]).toContain("Boss 丙")
  })

  it("configures Boss Buff effects independently and restores retained coverage", async () => {
    const buffId = "boss.encounter.a"
    const wrapper = mountModal({ scope: "environment", selectedIds: [buffId] })

    await openBossTab(wrapper)
    const detail = wrapper.get('[data-testid="env-detail-pane"]')
    expect(detail.findAll(".rule-enabled-control")).toHaveLength(1)
    expect(detail.findAll(".rule-coverage-control")).toHaveLength(1)

    const enabledInput = detail.find(".rule-enabled-control input")
    const coverageInput = detail.find(".rule-coverage-control input")
    expect((enabledInput.element as HTMLInputElement).checked).toBe(true)
    expect((coverageInput.element as HTMLInputElement).value).toBe("100")

    await coverageInput.setValue(40)
    await enabledInput.setValue(false)
    await nextTick()
    expect(detail.find(".env-rule-row").classes()).toContain("is-disabled")
    expect((coverageInput.element as HTMLInputElement).disabled).toBe(true)
    expect((coverageInput.element as HTMLInputElement).value).toBe("40")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.runtimeInputs[buffId].effects["a-stack"]).toMatchObject({
      enabled: false,
      coverage: 0.4,
    })

    const reopened = mountModal({
      scope: "environment",
      selectedIds: [buffId],
      runtimeInputs: payload.runtimeInputs,
    })
    await openBossTab(reopened)
    const reopenedDetail = reopened.get('[data-testid="env-detail-pane"]')
    const reopenedEnabled = reopenedDetail.find(".rule-enabled-control input")
    const reopenedCoverage = reopenedDetail.find(".rule-coverage-control input")
    expect((reopenedEnabled.element as HTMLInputElement).checked).toBe(false)
    expect((reopenedCoverage.element as HTMLInputElement).disabled).toBe(true)
    expect((reopenedCoverage.element as HTMLInputElement).value).toBe("40")

    await reopenedEnabled.setValue(true)
    await nextTick()
    expect((reopenedCoverage.element as HTMLInputElement).disabled).toBe(false)
    expect((reopenedCoverage.element as HTMLInputElement).value).toBe("40")
  })

  it("selects at most one Boss Buff without clearing a selected field Buff", async () => {
    const fieldId = "field.defense_v5.v3_0.p2.jijing_chefeng"
    const wrapper = mountModal({
      scope: "environment",
      selectedIds: [fieldId, "boss.encounter.a"],
      runtimeInputs: {
        "boss.encounter.a": { effects: { "a-stack": { stacks: 3 } } },
        [fieldId]: { effects: {} },
      },
    })

    await openBossTab(wrapper)
    const selects = envFilterSelects(wrapper)
    await selects[0].setValue("3.1")
    await nextTick()
    await selects[1].setValue("critical_assault:3.1:2")
    await nextTick()
    await envOptionByText(wrapper, "Boss 乙").trigger("click")
    await nextTick()
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toContain(fieldId)
    expect(payload.selectedBuffIds).toContain("boss.encounter.b")
    expect(payload.selectedBuffIds).not.toContain("boss.encounter.a")
    expect(payload.runtimeInputs).toHaveProperty(fieldId)
    expect(payload.runtimeInputs).not.toHaveProperty("boss.encounter.a")
  })

  it("filters field buffs by version, phase, and cross-period search, with one global selection", async () => {
    const fieldId = "field.defense_v5.v3_0.p2.jijing_chefeng"
    const wrapper = mountModal({
      scope: "environment",
      runtimeInputs: { [fieldId]: { effects: { "field-atk": { coverage: 0.4 } } } },
    })

    await openFieldTab(wrapper)

    expect(wrapper.text()).toContain("极锋")
    expect(wrapper.text()).toContain("蚀烬")
    expect(wrapper.text()).toContain("坍裂")
    expect(wrapper.text()).not.toContain("冰袭")
    expect(wrapper.text()).not.toContain("灼乱漩涡")
    expect(wrapper.text()).not.toContain("极境彻风")

    const selects = envFilterSelects(wrapper)
    expect(selects).toHaveLength(2)
    await selects[0].setValue("3.0")
    await nextTick()
    await selects[1].setValue("defense_v5|3.0|2")
    await nextTick()
    await wrapper.get(".env-filter-search").setValue("暝色引光")
    await nextTick()
    const filteredCards = wrapper.findAll('[data-testid="env-candidate-pane"] .env-option-card').map(row => row.text())
    expect(filteredCards.some(text => text.includes("暝色引光"))).toBe(true)
    expect(filteredCards.some(text => text.includes("极境彻风"))).toBe(false)
    await wrapper.get(".env-filter-search").setValue("")
    await nextTick()
    await envOptionByText(wrapper, "极境彻风").trigger("click")

    await selects[1].setValue("defense_v5|3.0|3")
    await nextTick()
    await envOptionByText(wrapper, "链式回路").trigger("click")
    await nextTick()
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toEqual(["field.defense_v5.v3_0.p3.lianshi_huilu"])
    expect(payload.runtimeInputs[fieldId]).toBeUndefined()
  })

  it("configures Field Buff effects independently and restores retained coverage", async () => {
    const buffId = "field.critical_assault.v3_1.p1.cuixin"
    const criticalAssault31Buffs = fieldBuffs.filter(buff =>
      buff.period.modeId === "critical_assault"
      && buff.period.gameVersion === "3.1"
      && buff.period.phaseNo === 1)
    const wrapper = mountModal({ scope: "environment", selectedIds: [buffId], buffs: criticalAssault31Buffs })

    await openFieldTab(wrapper)
    const detail = wrapper.get('[data-testid="env-detail-pane"]')
    expect(detail.findAll(".rule-enabled-control")).toHaveLength(1)
    expect(detail.findAll(".rule-coverage-control")).toHaveLength(1)

    const enabledInput = detail.find(".rule-enabled-control input")
    const coverageInput = detail.find(".rule-coverage-control input")
    expect((enabledInput.element as HTMLInputElement).disabled).toBe(false)
    expect((enabledInput.element as HTMLInputElement).checked).toBe(true)
    expect((coverageInput.element as HTMLInputElement).value).toBe("100")

    await coverageInput.setValue(35)
    await enabledInput.setValue(false)
    await nextTick()
    expect(detail.find(".env-rule-row").classes()).toContain("is-disabled")
    expect((coverageInput.element as HTMLInputElement).disabled).toBe(true)
    expect((coverageInput.element as HTMLInputElement).value).toBe("35")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.runtimeInputs[buffId].effects["field-critical-cuixin"]).toMatchObject({
      enabled: false,
      coverage: 0.35,
    })

    const reopened = mountModal({
      scope: "environment",
      selectedIds: [buffId],
      runtimeInputs: payload.runtimeInputs,
      buffs: criticalAssault31Buffs,
    })
    await openFieldTab(reopened)
    const reopenedDetail = reopened.get('[data-testid="env-detail-pane"]')
    const reopenedEnabled = reopenedDetail.find(".rule-enabled-control input")
    const reopenedCoverage = reopenedDetail.find(".rule-coverage-control input")
    expect((reopenedEnabled.element as HTMLInputElement).checked).toBe(false)
    expect((reopenedCoverage.element as HTMLInputElement).disabled).toBe(true)
    expect((reopenedCoverage.element as HTMLInputElement).value).toBe("35")

    await reopenedEnabled.setValue(true)
    await nextTick()
    expect((reopenedCoverage.element as HTMLInputElement).disabled).toBe(false)
    expect((reopenedCoverage.element as HTMLInputElement).value).toBe("35")
  })

  it("shows all three Defense Battle 3.0 phase 3 buffs in authored order", async () => {
    const wrapper = mountModal({ scope: "environment" })

    await openFieldTab(wrapper)
    const selects = envFilterSelects(wrapper)
    await selects[0].setValue("3.0")
    await nextTick()
    await selects[1].setValue("defense_v5|3.0|3")
    await nextTick()

    const rows = wrapper.findAll('[data-testid="env-candidate-pane"] .env-option-card').map(row => row.text())
    expect(rows).toHaveLength(3)
    expect(rows[0]).toContain("终幕协奏")
    expect(rows[1]).toContain("链式回路")
    expect(rows[2]).toContain("零度行动")
  })

  it("defaults the latest field buffs to the first authored period", async () => {
    const latestFieldBuffs = fieldBuffs.filter(buff => buff.period.gameVersion === "3.0")
    const wrapper = mountModal({ scope: "environment", buffs: latestFieldBuffs })

    await openFieldTab(wrapper)
    const selects = envFilterSelects(wrapper)

    expect((selects[0].element as HTMLSelectElement).value).toBe("3.0")
    const selectedPeriod = selects[1].findAll("option")
      .find(option => (option.element as HTMLOptionElement).selected)
    expect(selectedPeriod?.text()).toBe("防卫战 v5 · 3.0版本 · 第三期")
    const visibleRows = wrapper.findAll('[data-testid="env-candidate-pane"] .env-option-card').map(row => row.text())
    expect(visibleRows.some(text => text.includes("终幕协奏"))).toBe(true)
    expect(visibleRows.some(text => text.includes("链式回路"))).toBe(true)
    expect(visibleRows.some(text => text.includes("零度行动"))).toBe(true)
    expect(visibleRows.some(text => text.includes("湮亡"))).toBe(false)
  })

  it("uses team status for the two defense effects and keeps sharp coverage independent", async () => {
    const id = "field.critical_assault.v3_4.p3.jianfeng"
    const wrapper = mountModal({
      scope: "environment", buffs: combatBuffCatalog.fieldBuffs, agentId: "sunbringer", selectedIds: [id],
      meta: { ...meta, agents: agentsData.agents },
    })
    await openFieldTab(wrapper)
    const status = () => wrapper.findAll('[data-testid="field-team-status"]').map(tag => tag.text())
    expect(status()).toEqual(["队伍缺少防护角色", "队伍缺少防护角色"])
    expect(wrapper.findAll(".env-rule-row .rule-coverage-control")).toHaveLength(1)
    await wrapper.setProps({ buffPickerState: teammateSlotState("lucy", "robin") })
    expect(status()).toEqual(["已满足", "已满足"])
    expect(wrapper.findAll(".env-rule-row .rule-coverage-control")).toHaveLength(1)
    await wrapper.setProps({ buffPickerState: teammateSlotState("lucy") })
    expect(status()).toEqual(["队伍缺少防护角色", "队伍缺少防护角色"])
  })

  it("shows the released periods in order and defaults to the first visible period of each version", async () => {
    const wrapper = mountModal({ scope: "environment", buffs: combatBuffCatalog.fieldBuffs })
    await openFieldTab(wrapper)
    const [versionSelect, periodSelect] = envFilterSelects(wrapper)
    const entries = Object.entries(fieldPeriods.visible)
    const versions = [...new Set(entries.map(([id]) => id.split("|")[1]))]
    expect(versionSelect.findAll("option").map(option => option.element.value)).toEqual(versions)
    for (const version of versions) {
      if (version !== versions[0]) await versionSelect.setValue(version)
      expect((versionSelect.element as HTMLSelectElement).value).toBe(version)
      const periods = entries.filter(([id]) => id.split("|")[1] === version)
      expect(periodSelect.findAll("option").map(option => option.element.value)).toEqual(periods.map(([id]) => id))
      expect((periodSelect.element as HTMLSelectElement).value).toBe(periods[0][0])
      for (const [id, names] of periods) {
        if (id !== periods[0][0]) await periodSelect.setValue(id)
        const cards = wrapper.findAll('[data-testid="env-candidate-pane"] .env-option-card').map(row => row.text())
        expect(cards, id).toEqual(names.map(name => expect.stringContaining(name)))
        if (id === "critical_assault|3.4|3") expect(cards[0]).toContain("15%")
        if (id === "critical_assault|3.4|2") expect(cards[0]).toContain("25%")
      }
    }
  })

  it("defaults the field tab to Critical Assault 3.2 phase 2", async () => {
    const wrapper = mountModal({ scope: "environment" })

    await openFieldTab(wrapper)
    const selects = envFilterSelects(wrapper)

    expect((selects[0].element as HTMLSelectElement).value).toBe("3.2")
    expect((selects[1].element as HTMLSelectElement).value).toBe("critical_assault|3.2|2")
    const selectedPeriod = selects[1].findAll("option")
      .find(option => (option.element as HTMLOptionElement).selected)
    expect(selectedPeriod?.text()).toBe("危局强袭战 · 3.2版本 · 第二期")
    const visibleRows = wrapper.findAll('[data-testid="env-candidate-pane"] .env-option-card').map(row => row.text())
    expect(visibleRows).toHaveLength(3)
    expect(visibleRows[0]).toContain("极锋")
    expect(visibleRows[1]).toContain("蚀烬")
    expect(visibleRows[2]).toContain("坍裂")
    expect(visibleRows.some(text => text.includes("3.2版本第一期"))).toBe(false)
  })

  it("shows Critical Assault 3.1 phase 1 when requested", async () => {
    const wrapper = mountModal({ scope: "environment" })

    await openFieldTab(wrapper)
    const selects = envFilterSelects(wrapper)
    await selects[0].setValue("3.1")
    await nextTick()
    await selects[1].setValue("critical_assault|3.1|1")
    await nextTick()

    const visibleRows = wrapper.findAll('[data-testid="env-candidate-pane"] .env-option-card').map(row => row.text())
    expect(visibleRows).toHaveLength(3)
    expect(visibleRows[0]).toContain("摧心")
    expect(visibleRows[1]).toContain("勠力")
    expect(visibleRows[2]).toContain("诡袭")
    expect(visibleRows.some(text => text.includes("紊音共振"))).toBe(false)
  })

  it("shows critical assault phase 3 and keeps one selection when requested", async () => {
    const wrapper = mountModal({ scope: "environment" })

    await openFieldTab(wrapper)
    const selects = envFilterSelects(wrapper)
    await selects[0].setValue("3.0")
    await nextTick()
    await selects[1].setValue("critical_assault|3.0|3")
    await nextTick()

    const visibleRows = wrapper.findAll('[data-testid="env-candidate-pane"] .env-option-card').map(row => row.text())
    expect(visibleRows.some(text => text.includes("湮亡"))).toBe(true)
    expect(visibleRows.some(text => text.includes("凛息"))).toBe(true)
    expect(visibleRows.some(text => text.includes("构析"))).toBe(true)

    await envOptionByText(wrapper, "湮亡").trigger("click")
    await nextTick()
    const detailText = wrapper.get('[data-testid="env-detail-pane"]').text()
    expect(detailText).toContain("全属性抗性无视% +30%（技能：连携技；终结技）")
    expect(detailText).not.toContain("物理抗性无视")

    await envOptionByText(wrapper, "凛息").trigger("click")
    await nextTick()
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toEqual(["field.critical_assault.v3_0.p3.linxi"])
  })

  it("toggles a buff from the main card area and applies the draft selection", async () => {
    const wrapper = mountModal({ scope: "character" })

    await openModal(wrapper)
    await wrapper.find(".buff-row-toggle").trigger("click")
    await nextTick()

    expect(wrapper.find(".buff-row").classes()).toContain("is-selected")

    const applyButton = wrapper.findAll("button")
      .find(button => button.text() === "应用选择")
    expect(applyButton).toBeTruthy()

    await applyButton!.trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toEqual(["agent:agent_a.corePassive"])
  })

  it("edits only maintenance-enabled child coverage and writes canonical runtime", async () => {
    const wrapper = mountModal({
      scope: "character",
      runtimeInputs: {
        "agent:agent_a.corePassive": { coverage: 0.4 },
      },
    })

    await openModal(wrapper)
    await expandAllRows(wrapper)
    const coverageInputs = wrapper.findAll(".rule-coverage-control input")
    expect(coverageInputs).toHaveLength(1)
    expect((coverageInputs[0].element as HTMLInputElement).disabled).toBe(true)

    await wrapper.find(".buff-row-toggle").trigger("click")
    await nextTick()
    expect((coverageInputs[0].element as HTMLInputElement).disabled).toBe(false)
    expect((coverageInputs[0].element as HTMLInputElement).value).toBe("40")
    await coverageInputs[0].setValue(35)
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    const runtime = payload.runtimeInputs["agent:agent_a.corePassive"]
    expect(runtime.coverage).toBeUndefined()
    expect(runtime.effects.atk.coverage).toBe(0.35)
    expect(runtime.effects.crit.coverage).toBeUndefined()
  })

  it("discards the draft selection when cancelled", async () => {
    const wrapper = mountModal({ scope: "character" })
    await openModal(wrapper)
    await wrapper.find(".buff-row-toggle").trigger("click")
    await nextTick()
    await buttonByText(wrapper, "取消").trigger("click")

    expect(wrapper.emitted("apply")).toBeUndefined()
    expect(wrapper.emitted("update:show")?.at(-1)).toEqual([false])
  })

  it("keeps unchecked default buffs unselected when reopening the picker", async () => {
    const wrapper = mountModal({
      scope: "character",
      defaultIds: ["agent:agent_a.corePassive"],
      selectedIds: [],
    })

    await openModal(wrapper)

    const row = wrapper.find(".buff-row")
    expect(row.exists()).toBe(true)
    expect(row.classes()).not.toContain("is-selected")
  })

async function collectCustomAttrLabels(wrapper: ReturnType<typeof mountModal>): Promise<string[]> {
  const labels = new Set<string>()
  const searchInput = wrapper.find('[data-testid="custom-attr-search"]')
  if (searchInput.exists()) {
    await searchInput.setValue("")
    await nextTick()
  }
  const chips = wrapper.findAll(".custom-cat-chip")
  for (const chip of chips) {
    await chip.trigger("click")
    await nextTick()
    for (const tile of wrapper.findAll(".custom-attr-tile")) {
      labels.add(tile.text().trim())
    }
  }
  return [...labels]
}

async function pickCustomAttr(wrapper: ReturnType<typeof mountModal>, label: string) {
  const searchInput = wrapper.get('[data-testid="custom-attr-search"]')
  await searchInput.setValue(label)
  await nextTick()
  const tile = wrapper.findAll(".custom-attr-tile").find(item => item.text().trim() === label)
  expect(tile, `Expected custom attribute tile "${label}"`).toBeTruthy()
  await tile!.trigger("click")
  await nextTick()
  await searchInput.setValue("")
  await nextTick()
}

  it("exposes the simplified Chinese custom buff whitelist for every target kind", async () => {
    const wrapper = mountModal({ scope: "environment" })

    await openCustomTab(wrapper)

    const defaultLabels = await collectCustomAttrLabels(wrapper)
    expect(defaultLabels).not.toContain("敌方承伤提升%")
    for (const label of [
      "固定攻击力",
      "固定生命值",
      "固定防御力",
      "穿透值",
      "异常精通",
      "固定异常掌控",
      "异常掌控%",
      "固定冲击力",
      "冲击力%",
      "能量自动回复%",
      "暴击伤害%",
      "贯穿增伤%",
      "无视防御率%",
      "全属性减抗%",
      "冰属性减抗%",
      "冰属性抗性无视%",
      "全属性抗性无视%",
      "物理伤害%",
      "火属性伤害%",
      "冰属性伤害%",
      "电属性伤害%",
      "以太伤害%",
      "风属性伤害%",
      "紊乱倍率加算%",
    ]) {
      expect(defaultLabels).toContain(label)
    }
    for (const label of [
      "异常掌控超过 140 时每点转异常精通",
      "初始异常掌控超过 100 时每点转异常暴击率%",
      "火贯穿增伤%",
      "火属性伤害暴击伤害%",
      "电属性伤害无视防御率%",
      "火属性减抗%",
      "以太属性抗性无视%",
    ]) {
      expect(defaultLabels).not.toContain(label)
    }
    expect(wrapper.text()).not.toContain("ATK")
    expect(wrapper.text()).not.toContain("atkFlat")
    expect(wrapper.html()).not.toContain("技能分类 ID")
    expect(wrapper.html()).not.toContain("招式 ID")
    expect(wrapper.html()).not.toContain("倍率行 ID")

    for (const targetLabel of ["指定角色招式", "通用技能大类"]) {
      await buttonByText(wrapper, targetLabel).trigger("click")
      await nextTick()
      const skillLabels = await collectCustomAttrLabels(wrapper)
      expect(skillLabels).toContain("技能目标伤害加成%")
      expect(skillLabels).toContain("贯穿增伤%")
      expect(skillLabels).toContain("全属性减抗%")
      expect(skillLabels).toContain("冰属性减抗%")
      expect(skillLabels).toContain("冰属性抗性无视%")
      expect(skillLabels).toContain("全属性抗性无视%")
      expect(skillLabels).toContain("火属性伤害加成%")
      expect(skillLabels).not.toContain("紊乱增伤%")
      expect(skillLabels).not.toContain("暴击伤害%")
      expect(skillLabels).not.toContain("初始异常掌控超过 100 时每点转异常暴击率%")
      expect(skillLabels).not.toContain("火贯穿增伤%")
      expect(skillLabels).not.toContain("火属性伤害暴击伤害%")
      expect(skillLabels).not.toContain("电属性伤害无视防御率%")
      expect(skillLabels).not.toContain("火属性减抗%")
      expect(skillLabels).not.toContain("以太属性抗性无视%")
    }
  })

  it("does not offer resistance aliases for Lumiflux damage", async () => {
    const lumifluxMeta = {
      ...meta,
      agents: meta.agents.map(agent => agent.id === "agent_a"
        ? { ...agent, attribute: "lumiflux", damageElement: "lumiflux" }
        : agent),
    }
    const wrapper = mountModal({ scope: "environment", meta: lumifluxMeta })

    await openCustomTab(wrapper)
    for (const targetLabel of [null, "指定角色招式"] as const) {
      if (targetLabel) {
        await buttonByText(wrapper, targetLabel).trigger("click")
        await nextTick()
      }
      const labels = await collectCustomAttrLabels(wrapper)
      expect(labels).not.toContain("全属性减抗%")
      expect(labels).not.toContain("流明属性减抗%")
      expect(labels).not.toContain("流明属性抗性无视%")
      expect(labels).not.toContain("全属性抗性无视%")
    }
    expect(wrapper.text()).not.toContain("流明减抗")
    expect(wrapper.text()).not.toContain("流明抗性无视")
  })

  it("adds default custom panel buffs as stats instead of skill effects", async () => {
    const wrapper = mountModal({ scope: "environment" })

    await openCustomTab(wrapper)
    await pickCustomAttr(wrapper, "固定攻击力")
    await wrapper.get("[data-layout-surface='custom-buff-effect'] input[type='number']").setValue("123")
    await buttonByText(wrapper, "添加").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    const buff = payload.addedBuffs[0]
    expect(buff).toEqual(expect.objectContaining({
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "固定攻击力" },
    }))
    expect(buff).not.toHaveProperty("scope")
    expect(buff).not.toHaveProperty("sourceType")
    expect(buff).not.toHaveProperty("label")
    expect(buff.stats).toEqual([
      expect.objectContaining({ stat: "atkFlat", value: 123, mode: "flat", label: "固定攻击力" }),
    ])
    expect(buff.effects).toEqual([])
  })

  it("adds an all-attribute resistance-ignore custom buff as one stat", async () => {
    const wrapper = mountModal({ scope: "environment" })

    await openCustomTab(wrapper)
    await pickCustomAttr(wrapper, "全属性抗性无视%")
    await wrapper.get("[data-layout-surface='custom-buff-effect'] input[type='number']").setValue("15")
    await buttonByText(wrapper, "添加").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.addedBuffs[0].stats).toEqual([
      expect.objectContaining({ stat: "allResIgnore", value: 15, mode: "flat", label: "全属性抗性无视%" }),
    ])
    expect(payload.addedBuffs[0].effects).toEqual([])
  })

  it("normalizes current-attribute and all-attribute resistance options for global custom buffs", async () => {
    const cases = [
      ["全属性减抗%", "enemyResReduction", "全属性减抗%"],
      ["冰属性减抗%", "enemyIceResReduction", "冰属性减抗%"],
      ["冰属性抗性无视%", "iceResIgnore", "冰属性抗性无视%"],
    ]

    for (const [optionLabel, expectedStat, expectedLabel] of cases) {
      const wrapper = mountModal({ scope: "environment" })
      await openCustomTab(wrapper)
      await pickCustomAttr(wrapper, optionLabel)
      await wrapper.get("[data-layout-surface='custom-buff-effect'] input[type='number']").setValue("15")
      await buttonByText(wrapper, "添加").trigger("click")
      await buttonByText(wrapper, "应用选择").trigger("click")

      const payload = wrapper.emitted("apply")?.[0]?.[0] as any
      expect(payload.addedBuffs[0].stats).toEqual([
        expect.objectContaining({ stat: expectedStat, value: 15, mode: "flat", label: expectedLabel }),
      ])
      expect(payload.addedBuffs[0].effects).toEqual([])
    }
  })

  it("normalizes current-attribute and all-attribute resistance options for skill-targeted custom buffs", async () => {
    const cases = [
      ["全属性减抗%", "enemyResReduction", "全属性减抗%"],
      ["冰属性减抗%", "enemyIceResReduction", "冰属性减抗%"],
      ["冰属性抗性无视%", "iceResIgnore", "冰属性抗性无视%"],
    ]

    for (const [optionLabel, expectedStat, expectedLabel] of cases) {
      const wrapper = mountModal({ scope: "environment" })
      await openCustomTab(wrapper)
      await buttonByText(wrapper, "指定角色招式").trigger("click")
      await nextTick()
      await pickCustomAttr(wrapper, optionLabel)
      await selectByLabel(wrapper, "倍率行").setValue("hit_1")
      await wrapper.get("[data-layout-surface='custom-buff-effect'] input[type='number']").setValue("10")
      await buttonByText(wrapper, "添加").trigger("click")
      await buttonByText(wrapper, "应用选择").trigger("click")

      const payload = wrapper.emitted("apply")?.[0]?.[0] as any
      expect(payload.addedBuffs[0].stats).toEqual([])
      expect(payload.addedBuffs[0].effects).toEqual([
        expect.objectContaining({
          stat: expectedStat,
          value: 10,
          mode: "flat",
          label: expectedLabel,
          target: {
            kind: "skill",
            skillTargets: [expect.objectContaining({
              kind: "specific",
              agentSkillId: "agent_a",
              categoryId: "basic",
              skillType: "basic",
              moveId: "basic_1",
              rowId: "hit_1",
            })],
          },
        }),
      ])
    }
  })

  it("adds skill-targeted custom buffs as effects with selected skill targets", async () => {
    const wrapper = mountModal({ scope: "environment" })

    await openCustomTab(wrapper)
    await buttonByText(wrapper, "指定角色招式").trigger("click")
    await nextTick()
    await selectByLabel(wrapper, "倍率行").setValue("hit_1")
    await wrapper.get("[data-layout-surface='custom-buff-effect'] input[type='number']").setValue("20")
    await buttonByText(wrapper, "添加").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    const buff = payload.addedBuffs[0]
    expect(buff.stats).toEqual([])
    expect(buff.effects[0]).toEqual(expect.objectContaining({
      type: "fixed",
      stat: "dmgBonus",
      value: 20,
      mode: "flat",
      label: "技能目标伤害加成%",
      target: {
        kind: "skill",
        skillTargets: [{
          kind: "specific",
          agentSkillId: "agent_a",
          categoryId: "basic",
          skillType: "basic",
          moveId: "basic_1",
          rowId: "hit_1",
        }],
      },
    }))
  })

  it("adds one custom effect for multiple general skill types", async () => {
    const wrapper = mountModal({ scope: "environment" })

    await openCustomTab(wrapper)
    await buttonByText(wrapper, "通用技能大类").trigger("click")
    await nextTick()
    await selectByLabel(wrapper, "技能大类").setValue(["chain", "ultimate"])
    await wrapper.get("[data-layout-surface='custom-buff-effect'] input[type='number']").setValue("40")
    await buttonByText(wrapper, "添加").trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.addedBuffs[0].effects[0].target).toEqual({
      kind: "skill",
      skillTargets: [
        { kind: "skillType", skillType: "chain" },
        { kind: "skillType", skillType: "ultimate" },
      ],
    })
  })

  it("migrates known legacy targets when opening an existing custom buff", async () => {
    const wrapper = mountModal({
      scope: "environment",
      addedBuffs: [{
        id: "legacy-ultimate",
        sourceCategory: "custom",
        sourceKind: "custom",
        name: { zhCN: "旧终结技 Buff" },
        effects: [{
          type: "fixed",
          stat: "dmgBonus",
          value: 20,
          target: { kind: "skill", skillTargets: [{ categoryId: "chain", moveIdPrefixes: ["ultimate_"] }] },
        }],
      }],
    })

    await openModal(wrapper)
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.addedBuffs[0].effects[0].target.skillTargets).toEqual([
      { kind: "skillType", skillType: "ultimate" },
    ])
  })

  it("uses display skill catalogs for custom skill targets", async () => {
    const hiddenAgent = { id: "hidden_agent", name: { zhCN: "隐藏角色" } }
    const hiddenSkill = { id: "hidden_skill", agentId: "hidden_agent", name: { zhCN: "隐藏角色技能倍率" }, categories: [] }
    const wrapper = mountModal({
      scope: "environment",
      meta: {
        ...meta,
        agents: [...meta.agents, hiddenAgent],
        displayAgents: meta.agents,
        agentSkills: [...meta.agentSkills, hiddenSkill],
        displayAgentSkills: meta.agentSkills,
      },
    })

    await openCustomTab(wrapper)
    await buttonByText(wrapper, "指定角色招式").trigger("click")
    await nextTick()

    const agentSelect = selectByLabel(wrapper, "角色")
    expect(agentSelect.text()).toContain("角色甲")
    expect(agentSelect.text()).not.toContain("隐藏角色")
  })

  it("selects an independent teammate w-engine refinement and refreshes its preview", async () => {
    const wrapper = mountModal({ scope: "team" })

    await openTeammateWEngineTab(wrapper)
    expect(wrapper.find('[data-testid="team-selected-wengine-card"]').exists()).toBe(false)

    await wrapper.get('[data-testid="team-wengine-option-wEngine:team_engine_a.team"] .ta-we-picker-btn').trigger("click")
    await nextTick()

    let card = wrapper.get('[data-testid="team-selected-wengine-card"]')
    const refineSelect = card.get('[data-testid="team-wengine-refine-wEngine:team_engine_a.team"]')
    expect(refineSelect.findAll("option").map(option => option.text())).toEqual([
      "精 1",
      "精 2",
      "精 3",
      "精 4",
      "精 5",
    ])
    expect(card.find(".buff-effect-lines").text()).toContain("10")

    await refineSelect.setValue("3")
    await nextTick()
    card = wrapper.get('[data-testid="team-selected-wengine-card"]')
    expect(card.find(".buff-effect-lines").text()).toContain("30")

    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toContain("wEngine:team_engine_a.team")
    expect(payload.addedBuffs).toContainEqual({
      id: "wEngine:team_engine_a.team",
      sourceCategory: "wEngine",
      sourceKind: "wEngineTeam",
      wEngineModificationLevel: 3,
    })
  })

  it("restores legacy added-only teammate w-engines and discards cancelled refinement changes", async () => {
    const addedBuffs = [{
      id: "wEngine:team_engine_a.team",
      sourceCategory: "wEngine",
      sourceKind: "wEngineTeam",
      wEngineModificationLevel: 3,
    }]
    const wrapper = mountModal({ scope: "team", addedBuffs })

    await openTeammateTab(wrapper)
    let card = wrapper.get('[data-testid="team-selected-wengine-card"]')
    expect(card.classes()).toContain("is-selected")
    expect((card.get('[data-testid="team-wengine-refine-wEngine:team_engine_a.team"]').element as HTMLSelectElement).value).toBe("3")
    expect(card.find(".buff-effect-lines").text()).toContain("30")

    await card.get('[data-testid="team-wengine-refine-wEngine:team_engine_a.team"]').setValue("5")
    await buttonByText(wrapper, "取消").trigger("click")

    expect(wrapper.emitted("apply")).toBeUndefined()
    expect(addedBuffs[0].wEngineModificationLevel).toBe(3)

    await wrapper.setProps({ show: false })
    await openTeammateTab(wrapper)
    card = wrapper.get('[data-testid="team-selected-wengine-card"]')
    expect((card.get('[data-testid="team-wengine-refine-wEngine:team_engine_a.team"]').element as HTMLSelectElement).value).toBe("3")
  })

  it("removes teammate w-engine refinement and runtime when the item is unchecked", async () => {
    const id = "wEngine:team_engine_a.team"
    const wrapper = mountModal({
      scope: "team",
      selectedIds: [id],
      addedBuffs: [{
        id,
        sourceCategory: "wEngine",
        sourceKind: "wEngineTeam",
        wEngineModificationLevel: 4,
      }],
      runtimeInputs: {
        [id]: { effects: { "team-engine-a-atk": { coverage: 0.5 } } },
      },
    })

    await openTeammateTab(wrapper)
    await wrapper.get('[data-testid="team-selected-wengine-card"] .ta-icon-btn').trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).not.toContain(id)
    expect(payload.addedBuffs).not.toContainEqual(expect.objectContaining({ id }))
    expect(payload.runtimeInputs).not.toHaveProperty(id)
  })

  it("adds multiple teammate w-engines at refinement 1 and cleanly removes their references", async () => {
    const wrapper = mountModal({ scope: "team" })

    await openTeammateWEngineTab(wrapper)
    await wrapper.get('[data-testid="team-wengine-option-wEngine:team_engine_a.team"] .ta-we-picker-btn').trigger("click")
    await wrapper.get('[data-testid="team-wengine-option-wEngine:team_engine_b.team"] .ta-we-picker-btn').trigger("click")
    await nextTick()
    expect(wrapper.findAll('[data-testid="team-selected-wengine-card"]')).toHaveLength(2)
    expect(wrapper.get('[data-testid="team-wengine-count"]').text()).toBe("2")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const addedPayload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(addedPayload.addedBuffs.filter((item: any) => item.sourceKind === "wEngineTeam")).toEqual([
      expect.objectContaining({ id: "wEngine:team_engine_a.team", wEngineModificationLevel: 1 }),
      expect.objectContaining({ id: "wEngine:team_engine_b.team", wEngineModificationLevel: 1 }),
    ])

    const ids = ["wEngine:team_engine_a.team", "wEngine:team_engine_b.team"]
    const removeWrapper = mountModal({
      scope: "team",
      selectedIds: ids,
      addedBuffs: ids.map(id => ({
        id,
        sourceCategory: "wEngine",
        sourceKind: "wEngineTeam",
        wEngineModificationLevel: 5,
      })),
      runtimeInputs: Object.fromEntries(ids.map(id => [id, { effects: {} }])),
    })

    await openTeammateTab(removeWrapper)
    for (const removeBtn of removeWrapper.findAll('[data-testid="team-selected-wengine-card"] .ta-icon-btn')) {
      await removeBtn.trigger("click")
    }
    await nextTick()
    await buttonByText(removeWrapper, "应用选择").trigger("click")

    const removedPayload = removeWrapper.emitted("apply")?.[0]?.[0] as any
    expect(removedPayload.selectedBuffIds).toEqual([])
    expect(removedPayload.addedBuffs).toEqual([])
    expect(removedPayload.runtimeInputs).toEqual({})
  })

  it("counts and renders only true custom buffs as custom entries", async () => {
    const wrapper = mountModal({
      scope: "environment",
      addedBuffs: [
        {
          id: "wEngine:team_engine_a.team",
          sourceCategory: "wEngine",
          sourceKind: "wEngineTeam",
          wEngineModificationLevel: 5,
        },
        {
          id: "custom-a",
          sourceCategory: "custom",
          sourceKind: "custom",
          name: { zhCN: "真正的自定义 Buff" },
          stats: [{ stat: "atkFlat", value: 10, mode: "flat" }],
          effects: [],
        },
      ],
    })

    await openCustomTab(wrapper)
    expect(wrapper.get('[data-testid="env-tab-custom"]').text()).toContain("1 项")
    expect(wrapper.findAll(".env-custom-added-card")).toHaveLength(1)
    expect(wrapper.text()).toContain("真正的自定义 Buff")
    expect(wrapper.text()).not.toContain("队友音擎甲")
  })

  it("keeps legacy custom buffs that use hidden element-scoped stats", async () => {
    const legacyBuff = {
      id: "legacy-fire-crit-dmg",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "旧火属性爆伤 Buff" },
      stats: [],
      effects: [{
        id: "legacy-fire-crit-dmg-effect",
        type: "fixed",
        stat: "fireCritDmg",
        value: 25,
        mode: "flat",
        label: "火属性伤害暴击伤害%",
        target: { kind: "default" },
      }],
    }
    const wrapper = mountModal({ scope: "environment", addedBuffs: [legacyBuff] })

    await openCustomTab(wrapper)
    const legacyCard = wrapper.get(`[data-buff-id="${legacyBuff.id}"]`)
    expect(legacyCard.text()).toContain("旧火属性爆伤 Buff")
    expect(legacyCard.text()).toContain("火属性伤害暴击伤害%")
    expect(legacyCard.text()).toContain("+25%")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.addedBuffs).toEqual([legacyBuff])
  })

  it("uses display w-engines for teammate w-engine buffs", async () => {
    const teamBuff = (value: number) => ({
      scope: "inCombat",
      effects: [{ id: `team-${value}`, type: "fixed", stat: "atkFlat", value }],
    })
    const currentEngine = { id: "current_engine", name: { zhCN: "当前音擎" } }
    const visibleEngine = { id: "visible_engine", name: { zhCN: "可见队友音擎" }, effect: { teamBuff: teamBuff(10) } }
    const hiddenEngine = { id: "hidden_engine", name: { zhCN: "隐藏队友音擎" }, effect: { teamBuff: teamBuff(20) } }
    const wrapper = mountModal({
      scope: "team",
      meta: {
        ...meta,
        wEngines: [currentEngine, visibleEngine, hiddenEngine],
        displayWEngines: [currentEngine, visibleEngine],
      },
      wEngineId: "current_engine",
    })

    await openTeammateWEngineTab(wrapper)

    expect(wrapper.get('[data-testid="team-wengine-dropdown-panel"]').text()).toContain("可见队友音擎")
    expect(wrapper.get('[data-testid="team-wengine-dropdown-panel"]').text()).not.toContain("隐藏队友音擎")
  })

  it("renders an in-combat formula as one live generic damage rule without a source input", async () => {
    const formulaMeta = {
      ...meta,
      wEngines: [{
        id: "formula_engine",
        name: { zhCN: "公式音擎" },
        specialty: "attack",
        modification: { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
        effect: {
          name: { zhCN: "启封之刻" },
          description: { zhCN: "暴击率转通用伤害" },
          selfBuff: {
            scope: "inCombat",
            effects: [{
              id: "formula-damage",
              type: "formula",
              stat: "dmgBonus",
              mode: "flat",
              target: { kind: "default" },
              source: { kind: "inCombatStat", stat: "critRate", unit: "storedPercent", label: { zhCN: "局内暴击率" } },
              formula: {
                expression: "clamp(max(x - threshold, 0) * rate, 0, cap)",
                valueUnit: "storedPercent",
                parameters: { threshold: 100, rate: 0.8, cap: 40 },
                modificationValues: { rate: [0.48, 0.56, 0.64, 0.72, 0.8], cap: [24, 28, 32, 36, 40] },
              },
            }],
          },
        },
      }],
    }
    const wrapper = mountModal({
      scope: "character",
      meta: formulaMeta,
      wEngineId: "formula_engine",
      wEngineModificationLevel: 5,
      inCombatPanel: { critRate: 1.188 },
    })
    await openModal(wrapper)

    const row = buffRowByText(wrapper, "启封之刻")
    await row.find(".buff-expand-toggle").trigger("click")
    expect(row.findAll(".buff-effect-row")).toHaveLength(1)
    expect(row.text()).toContain("局内暴击率超过100%时")
    expect(row.text()).toContain("当前局内暴击率118.8%")
    expect(row.text()).toContain("通用伤害提升15.04%")
    expect(row.findAll(".runtime-grid")).toHaveLength(0)
    expect(row.text()).not.toContain("来源数值")
  })

  it("renders Evelyn's Chain and Ultimate threshold as a deterministic multiplier without raw formula or coverage input", async () => {
    const evelyn = agentsData.agents.find((agent: any) => agent.id === "evelyn_chevalier")
    const evelynSkills = agentSkillsData.agentSkills.find((skill: any) => skill.id === "evelyn_chevalier")
    const evelynEngine = wEnginesData.wEngines.find((engine: any) => engine.id === "zzz_wiki_1159")
    expect(evelyn).toBeTruthy()
    expect(evelynSkills).toBeTruthy()
    expect(evelynEngine).toBeTruthy()
    const evelynMeta = {
      ...meta,
      agents: [evelyn],
      agentSkills: [evelynSkills],
      wEngines: [evelynEngine],
    }
    const wrapper = mountModal({
      scope: "character",
      meta: evelynMeta,
      agentId: "evelyn_chevalier",
      wEngineId: "zzz_wiki_1159",
      selectedIds: ["agent:evelyn_chevalier.additionalAbility"],
      inCombatPanel: { critRate: 0.684 },
    })
    await openModal(wrapper)

    const row = wrapper.get('[data-buff-id="agent:evelyn_chevalier.additionalAbility"]')
    expect(row.text()).toContain("技能目标伤害加成% +30%（技能：连携技；终结技）")
    const thresholdEffect = row.findAll(".buff-effect-row").find(item => item.text().includes("原倍率"))
    expect(thresholdEffect).toBeTruthy()
    expect(thresholdEffect!.text()).toContain("局内暴击率达到80%时")
    expect(thresholdEffect!.text()).toContain("连携技：月辉丝·绊")
    expect(thresholdEffect!.text()).toContain("终结技：月辉丝·弦音")
    expect(thresholdEffect!.text()).toContain("终结技：月辉丝·弦影")
    expect(thresholdEffect!.text()).toContain("当前局内暴击率68.4%，未触发")
    expect(thresholdEffect!.text()).not.toContain("clamp")
    expect(thresholdEffect!.findAll(".rule-coverage-control")).toHaveLength(0)

    await wrapper.setProps({ inCombatPanel: { critRate: 0.924 } })
    await nextTick()
    expect(row.text()).toContain("当前局内暴击率92.4%，已触发，原倍率 ×125%")

    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.runtimeInputs["agent:evelyn_chevalier.additionalAbility"]?.effects?.["evelyn-crit-threshold-multiplier"]?.coverage).toBeUndefined()
  })
})

describe("Roxy and general imbuement", () => {
  const roxy = combatBuffCatalog.teammates.find(item => item.id === "roxy")!
  const general = combatBuffCatalog.systemBuffs.find(item => item.id === "system.imbuement")!
  const roxyMeta = { ...meta, teammateCombatBuffGroups: [roxy] }
  it("removes the general entry while keeping the merged Roxy extra ability visible", async () => {
    const wrapper = mountModal({ scope: "team", meta: roxyMeta, buffs: [general] })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, "roxy")
    const enhanced = wrapper.get('[data-buff-id="roxy.additional_ability"]')
    expect(enhanced.classes()).toContain("is-selected")
    expect(wrapper.findAll(".teammate-buff-card")).toHaveLength(4)
    expect(enhanced.findAll(".buff-effect-row")).toHaveLength(2)
    expect(wrapper.get('[data-buff-id="roxy.cinema_1_res_reduction"]').classes()).not.toContain("is-selected")
    await teammateCinema(wrapper, 0).setValue("2")
    expect(wrapper.get('[data-buff-id="roxy.cinema_1_res_reduction"]').classes()).toContain("is-selected")
    expect(wrapper.get('[data-buff-id="roxy.cinema_2_stun"]').classes()).toContain("is-selected")
    expect(wrapper.findAll('[data-buff-id="system.imbuement"]')).toHaveLength(0)
  })

  it("edits one CRIT input for both specialties and restores coverage, cinema and source after reopening", async () => {
    const wrapper = mountModal({ scope: "team", meta: roxyMeta, buffs: [general],
      buffPickerState: teammateSlotState("roxy"), selectedIds: ["roxy.core_crit_damage", "roxy.additional_ability"] })
    await openTeammateTab(wrapper)
    const coreRow = wrapper.get('[data-buff-id="roxy.core_crit_damage"]')
    const inputs = coreRow.findAll(".runtime-grid input[type='number']")
    expect(inputs).toHaveLength(1)
    expect((inputs[0].element as HTMLInputElement).value).toBe("100")
    expect(coreRow.text()).toContain("40%")
    expect(coreRow.text()).toContain("20%")
    await inputs[0].setValue(50)
    const coverages = coreRow.findAll(".rule-coverage-control input")
    await coverages[0].setValue(50)
    await coverages[1].setValue(50)
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.runtimeInputs["roxy.core_crit_damage"].effects).toMatchObject({
      roxy_core_crit_dmg: { sourceValue: 50, coverage: .5 },
      roxy_core_laceration_dmg: { sourceValue: 50, coverage: .5 },
    })
    await wrapper.setProps({ show: false, selectedIds: payload.selectedBuffIds,
      runtimeInputs: payload.runtimeInputs, buffPickerState: payload.buffPickerState })
    await openTeammateTab(wrapper)
    expect((wrapper.get('[data-buff-id="roxy.core_crit_damage"] .runtime-grid input').element as HTMLInputElement).value).toBe("50")
    expect((wrapper.get('[data-buff-id="roxy.core_crit_damage"] .rule-coverage-control input').element as HTMLInputElement).value).toBe("50")
    expect(wrapper.get('[data-buff-id="roxy.additional_ability"]').classes()).toContain("is-selected")
    expect(wrapper.get('[data-buff-id="roxy.cinema_2_stun"]').classes()).not.toContain("is-selected")
  })

  it("does not enable new buffs in existing configurations or expose hidden system fixtures", async () => {
    const hidden = { ...general, id: "hidden-fixture", hidden: true }
    const wrapper = mountModal({ scope: "character", meta: roxyMeta, buffs: [general, hidden] })
    await openModal(wrapper)
    expect(wrapper.findAll('[data-buff-id="system.imbuement"]')).toHaveLength(0)
    expect(wrapper.findAll('[data-buff-id="hidden-fixture"]')).toHaveLength(0)
  })
})

describe("Teammate special skill tiers", () => {
  const teamMeta = { ...meta, teammateCombatBuffGroups: combatBuffCatalog.teammates }
  it("uses the two slots independently, ignores old skill values and keeps coverage on both Astra effects", async () => {
    const astra = "yaojiayin.special_aria_buff"
    const dan = "remielle_dan.special.timeflow_hymn"
    const wrapper = mountModal({
      scope: "team", meta: teamMeta, cinemaLevel: 6,
      selectedIds: [astra, dan], buffPickerState: teammateSlotState("yaojiayin", "remielle_dan", 3),
      runtimeInputs: {
        [astra]: { effects: { yaojiayin_special_aria_dmg_bonus: { sourceValue: 2, coverage: 0.5 }, yaojiayin_special_aria_crit_dmg: { sourceValue: 12, coverage: 1 } } },
        [dan]: { effects: { remielle_dan_special_team_dmg: { sourceValue: 16, coverage: 1 } } },
      },
    })
    await openTeammateTab(wrapper)
    const a = wrapper.get(`[data-buff-id="${astra}"]`)
    const b = wrapper.get(`[data-buff-id="${dan}"]`)
    for (const card of [a, b]) expect(card.find(".runtime-grid input").exists()).toBe(false)
    expect(a.get(".buff-row-toggle").text()).toBe("特殊技（14级）")
    expect(a.get(".buff-effect-summary").text()).toMatch(/\+11%.*\+28%/)
    expect(b.text()).toContain("+18%")
    await teammateCinema(wrapper, 1).setValue("5")
    expect(b.get(".buff-row-toggle").text()).toBe("特殊技（16级）")
    expect(b.text()).toContain("+24%")
    expect(a.get(".buff-effect-summary").text()).toMatch(/\+11%.*\+28%/)
    await teammateCinema(wrapper, 0).setValue("6")
    expect(a.get(".buff-effect-summary").text()).toMatch(/\+12%.*\+31%/)
    expect(a.text()).toContain("伤害提升24%，暴击伤害提升31%")
    await teammateCinema(wrapper, 1).setValue("3")
    expect(b.text()).toContain("伤害提升21%")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    for (const id of [astra, dan]) expect(JSON.stringify(payload.runtimeInputs[id])).not.toContain("sourceValue")
    expect(payload.runtimeInputs[astra].effects.yaojiayin_special_aria_dmg_bonus.coverage).toBe(0.5)
    wrapper.unmount()
  })

  it("renders Astra teammate core with a single ATK input & coverage, C2 as modifier-only switch, and surfaces legacy 3429/2963 conflict without overwriting archive", async () => {
    const coreId = "yaojiayin.core_andante_atk"
    const c2Id = "yaojiayin.cinema_2.core_andante_atk_bonus"
    const legacyArchive = {
      [coreId]: { effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 2963, coverage: 1 } } },
      [c2Id]: { effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 3429, coverage: 0.5 } } },
    }
    const wrapper = mountModal({
      scope: "team",
      meta: teamMeta,
      selectedIds: [coreId, c2Id],
      buffPickerState: { teammateSlots: [{ teammateId: "yaojiayin", cinemaLevel: 2 }, null] },
      runtimeInputs: structuredClone(legacyArchive),
    })
    await openTeammateTab(wrapper)

    // Core card has 1 ATK source input and 1 coverage input
    const coreCard = wrapper.get(`[data-buff-id="${coreId}"]`)
    const coreSourceInput = coreCard.find("input[aria-label='耀嘉音初始攻击力']")
    expect(coreSourceInput.exists()).toBe(true)
    expect((coreSourceInput.element as HTMLInputElement).value).toBe("2963")
    expect(coreCard.find(".rule-coverage-control input").exists()).toBe(true)

    // C2 card has NO attack input and NO coverage control, only modifier description + toggle checkbox
    const c2Card = wrapper.get(`[data-buff-id="${c2Id}"]`)
    expect(c2Card.find("input[aria-label='耀嘉音初始攻击力']").exists()).toBe(false)
    expect(c2Card.find(".runtime-grid input").exists()).toBe(false)
    expect(c2Card.find(".rule-coverage-control input").exists()).toBe(false)
    expect(c2Card.text()).toContain("19%")
    expect(c2Card.text()).toContain("400")

    // Conflict notice explicitly tells the user which value was adopted and that legacy values are kept
    const conflictBanner = wrapper.get('[data-testid="shared-mechanism-conflict-notice"]')
    expect(conflictBanner.text()).toContain("2963")
    expect(conflictBanner.text()).toContain("3429")
    expect(conflictBanner.text()).toContain("保留")

    // Applying without editing preserves the legacy archive entry untouched
    await buttonByText(wrapper, "应用选择").trigger("click")
    const applied = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(applied.runtimeInputs[coreId].effects.yaojiayin_core_andante_atk_flat.sourceValue).toBe(2963)
    expect(applied.runtimeInputs[c2Id].effects.yaojiayin_cinema_2_core_atk_delta.sourceValue).toBe(3429)
    wrapper.unmount()
  })
  it("keeps Lucia's HP input and coverage on upgrade and downgrade", async () => {
    const id = "lucia_elowen.ex_special_darkbreaker_sheer_force"
    const wrapper = mountModal({ scope: "team", meta: teamMeta, selectedIds: [id], buffPickerState: teammateSlotState("lucia_elowen") })
    await openTeammateTab(wrapper)
    const card = wrapper.get(`[data-buff-id="${id}"]`)
    await card.get(".runtime-grid input").setValue(12000)
    await card.get(".rule-coverage-control input").setValue(50)
    for (const [cinema, level, value] of [[5, 16, 252], [4, 14, 240], [2, 12, 228]]) {
      await teammateCinema(wrapper, 0).setValue(String(cinema))
      expect(card.get(".buff-row-toggle").text()).toBe(`强化特殊技（${level}级）`)
      expect(card.text()).toContain(`贯穿力 +${value}`)
      expect(card.get(".runtime-grid").text()).toContain("卢西娅初始最大生命值")
      expect(card.get(".runtime-grid").text()).not.toContain("12级")
    }
    wrapper.unmount()
  })

  it("defaults new Lucy teammate to 2266 ATK, preserves legacy 1923 and 0% coverage, and surfaces C4 followBuffCoverage status without mutating archive", async () => {
    const cheerId = "lucy.ex_special_cheer_on"
    const c4Id = "lucy.cinema_4.cheer_on_crit_dmg"

    // 1. New selection: default 2266 caps at +600 across 0/3/5 cinema tiers
    const freshWrapper = mountModal({
      scope: "team",
      meta: teamMeta,
      selectedIds: [cheerId],
      buffPickerState: teammateSlotState("lucy", undefined, 0),
    })
    await openTeammateTab(freshWrapper)
    const freshCheer = freshWrapper.get(`[data-buff-id="${cheerId}"]`)
    expect((freshCheer.get(".runtime-grid input").element as HTMLInputElement).value).toBe("2266")
    expect(freshCheer.text()).toContain("攻击力 +600")
    await teammateCinema(freshWrapper, 0).setValue("3")
    expect(freshCheer.get(".buff-row-toggle").text()).toBe("强化特殊技（14级）")
    expect(freshCheer.text()).toContain("攻击力 +600")
    await teammateCinema(freshWrapper, 0).setValue("5")
    expect(freshCheer.get(".buff-row-toggle").text()).toBe("强化特殊技（16级）")
    expect(freshCheer.text()).toContain("攻击力 +600")
    freshWrapper.unmount()

    // 2. Legacy hand-filled 1923 preserved across cinema tiers, and C4 followBuffCoverage status works without corrupting stored coverage
    const legacyWrapper = mountModal({
      scope: "team",
      meta: teamMeta,
      selectedIds: [cheerId, c4Id],
      buffPickerState: teammateSlotState("lucy", undefined, 4),
      runtimeInputs: {
        [cheerId]: { effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 1923, coverage: 1 } } },
        [c4Id]: { effects: { lucy_cinema_4_crit_dmg: { coverage: 1 } } },
      },
    })
    await openTeammateTab(legacyWrapper)
    const cheerCard = legacyWrapper.get(`[data-buff-id="${cheerId}"]`)
    const c4Card = legacyWrapper.get(`[data-buff-id="${c4Id}"]`)
    expect((cheerCard.get(".runtime-grid input").element as HTMLInputElement).value).toBe("1923")
    // C4 -> special Lv14: 1923 * 0.242 + 96 = 561.366
    expect(cheerCard.text()).toContain("561.366")
    // Both active at 100%: no follow-coverage warning
    expect(c4Card.find('[data-testid="buff-follow-coverage-status"]').exists()).toBe(false)

    // Reduce cheer_on coverage to 50% -> C4 displays effective 50% while keeping its own input at 100%
    await cheerCard.get(".rule-coverage-control input").setValue(50)
    await nextTick()
    expect(c4Card.get('[data-testid="buff-follow-coverage-status"]').text()).toContain("50%")
    expect((c4Card.get(".rule-coverage-control input").element as HTMLInputElement).value).toBe("100")

    // Uncheck cheer_on -> C4 displays inactive notice + explicit enable button
    await cheerCard.get(".buff-row-toggle").trigger("click")
    await nextTick()
    const status = c4Card.get('[data-testid="buff-follow-coverage-status"]')
    expect(status.text()).toContain("未启用")
    expect(status.text()).toContain("不生效")

    // Click explicit enable button -> re-enables cheer_on
    await c4Card.get('[data-testid="buff-follow-enable-target"]').trigger("click")
    await nextTick()
    expect(cheerCard.classes()).toContain("is-selected")
    expect(c4Card.find('[data-testid="buff-follow-coverage-status"]').exists()).toBe(false)

    // Set cheer_on coverage explicitly to 0% -> C4 reports 0%, applying preserves 0% on cheer_on and 1 on C4
    await cheerCard.get(".rule-coverage-control input").setValue(0)
    await nextTick()
    expect(c4Card.get('[data-testid="buff-follow-coverage-status"]').text()).toContain("0%")
    await buttonByText(legacyWrapper, "应用选择").trigger("click")
    const applied = legacyWrapper.emitted("apply")?.[0]?.[0] as any
    expect(applied.runtimeInputs[cheerId].effects.lucy_ex_special_cheer_on_atk.coverage).toBe(0)
    expect(applied.runtimeInputs[c4Id].effects.lucy_cinema_4_crit_dmg.coverage).toBe(1)
    legacyWrapper.unmount()
  })

  it("updates Lucy self cheer_on scaling & C4 followBuffCoverage status and Lucia self darkbreaker title in character modal", async () => {
    const lucySkillControls = [
      { id: "special", label: "特殊技", value: 12, options: [12, 14, 16].map(v => ({ label: `Lv.${v}`, value: v })) },
    ]
    const lucyWrapper = mountModal({
      scope: "character",
      meta: teamMeta,
      agentId: "lucy",
      cinemaLevel: 4,
      coreSkillLevel: "F",
      includeSkillsTab: true,
      skillLevelControls: lucySkillControls,
      selectedIds: ["agent:lucy.skill.cheer_on", "agent:lucy.cinema.4"],
      outOfCombatPanel: { atk: 1282 },
    })
    await openModal(lucyWrapper)
    const cheerRow = lucyWrapper.get('[data-buff-id="agent:lucy.skill.cheer_on"]')
    const c4Row = lucyWrapper.get('[data-buff-id="agent:lucy.cinema.4"]')
    expect(cheerRow.text()).toContain("377.732")
    expect(c4Row.find('[data-testid="buff-follow-coverage-status"]').exists()).toBe(false)

    // Unchecking self cheer_on shows followBuffCoverage status on self C4 with one-click enable
    await cheerRow.get(".buff-row-toggle").trigger("click")
    await nextTick()
    expect(c4Row.get('[data-testid="buff-follow-coverage-status"]').text()).toContain("未启用「加油！」")
    await c4Row.get('[data-testid="buff-follow-enable-target"]').trigger("click")
    await nextTick()
    expect(cheerRow.classes()).toContain("is-selected")

    // Upgrading special skill level to 16 updates self cheer_on live value (1282 * 0.258 + 104 = 434.756)
    await lucyWrapper.get('[data-testid="character-skills-pane"] select').setValue("16")
    await nextTick()
    expect(cheerRow.text()).toContain("434.756")
    lucyWrapper.unmount()

    // Lucia self darkbreaker updates title & cap by special skill level (12 -> 16)
    const luciaWrapper = mountModal({
      scope: "character",
      meta: teamMeta,
      agentId: "lucia_elowen",
      cinemaLevel: 0,
      coreSkillLevel: "F",
      includeSkillsTab: true,
      skillLevelControls: lucySkillControls,
      selectedIds: ["agent:lucia_elowen.skill.darkbreaker"],
      outOfCombatPanel: { hp: 24000 },
    })
    await openModal(luciaWrapper)
    const darkRow = luciaWrapper.get('[data-buff-id="agent:lucia_elowen.skill.darkbreaker"]')
    expect(darkRow.text()).toContain("破暗（12级）")
    expect(darkRow.text()).toContain("900")
    await luciaWrapper.get('[data-testid="character-skills-pane"] select').setValue("16")
    await nextTick()
    expect(darkRow.text()).toContain("破暗（16级）")
    expect(darkRow.text()).toContain("996")
    luciaWrapper.unmount()
  })

  it("handles Phase 4B Soukaku, Pan Yinhu, and Caesar teammate/character modals with legacy inputs and followBuffCoverage notices", async () => {
    // 1. Soukaku teammate: default 2500 (+1000), legacy 2499 (+999.6) & 0% coverage preserved, independent iceDmg & C4
    const soukakuCoreId = "soukaku.core_fly_the_flag_atk"
    const soukakuIceId = "soukaku.additional_ice_damage"
    const soukakuC4Id = "soukaku.cinema_4.fly_the_flag_ice_res_reduction"
    const soukakuFresh = mountModal({
      scope: "team",
      meta: teamMeta,
      selectedIds: [soukakuCoreId, soukakuIceId, soukakuC4Id],
      buffPickerState: teammateSlotState("soukaku", undefined, 4),
    })
    await openTeammateTab(soukakuFresh)
    const soukakuCoreCard = soukakuFresh.get(`[data-buff-id="${soukakuCoreId}"]`)
    expect((soukakuCoreCard.get(".runtime-grid input").element as HTMLInputElement).value).toBe("2500")
    expect(soukakuCoreCard.text()).toContain("攻击力 +1000")
    // Unchecking core does NOT show follow-coverage warning on independent iceDmg or C4
    await soukakuCoreCard.get(".buff-row-toggle").trigger("click")
    await nextTick()
    expect(soukakuFresh.get(`[data-buff-id="${soukakuIceId}"]`).find('[data-testid="buff-follow-coverage-status"]').exists()).toBe(false)
    expect(soukakuFresh.get(`[data-buff-id="${soukakuC4Id}"]`).find('[data-testid="buff-follow-coverage-status"]').exists()).toBe(false)
    soukakuFresh.unmount()

    const soukakuLegacy = mountModal({
      scope: "team",
      meta: teamMeta,
      selectedIds: [soukakuCoreId],
      buffPickerState: teammateSlotState("soukaku", undefined, 0),
      runtimeInputs: { [soukakuCoreId]: { effects: { soukaku_core_fly_the_flag_atk: { sourceValue: 2499, coverage: 0 } } } },
    })
    await openTeammateTab(soukakuLegacy)
    const legacyCoreCard = soukakuLegacy.get(`[data-buff-id="${soukakuCoreId}"]`)
    expect((legacyCoreCard.get(".runtime-grid input").element as HTMLInputElement).value).toBe("2499")
    expect((legacyCoreCard.get(".rule-coverage-control input").element as HTMLInputElement).value).toBe("0")
    await buttonByText(soukakuLegacy, "应用选择").trigger("click")
    const soukakuApplied = soukakuLegacy.emitted("apply")?.[0]?.[0] as any
    expect(soukakuApplied.runtimeInputs[soukakuCoreId].effects.soukaku_core_fly_the_flag_atk).toMatchObject({ sourceValue: 2499, coverage: 0 })
    soukakuLegacy.unmount()

    // 2. Pan Yinhu teammate: core 3000 + C6 modifier, Stupefaction+C1 followBuffCoverage, legacy C1 0% preserved with non-intrusive reminder
    const panCoreId = "pan_yinhu.core_open_meridians_sheer_force"
    const panAddId = "pan_yinhu.additional_stupefaction_dmg"
    const panC1Id = "pan_yinhu.cinema_1_stupefaction_dmg"
    const panC6Id = "pan_yinhu.cinema_6_open_meridians_amplify"
    const panTeam = mountModal({
      scope: "team",
      meta: teamMeta,
      selectedIds: [panCoreId, panAddId, panC1Id, panC6Id],
      buffPickerState: teammateSlotState("pan_yinhu", undefined, 6),
      runtimeInputs: {
        [panCoreId]: { effects: { pan_yinhu_core_sheer_force: { sourceValue: 3000, coverage: 1 } } },
        [panAddId]: { effects: { pan_yinhu_additional_stupefaction_dmg: { coverage: 0.5 } } },
        [panC1Id]: { effects: { pan_yinhu_cinema_1_stupefaction_dmg: { coverage: 1 } } },
      },
    })
    await openTeammateTab(panTeam)
    const panAddCard = panTeam.get(`[data-buff-id="${panAddId}"]`)
    const panC1Card = panTeam.get(`[data-buff-id="${panC1Id}"]`)
    expect(panTeam.get(`[data-buff-id="${panCoreId}"]`).text()).toContain("540")
    expect(panTeam.get(`[data-buff-id="${panC6Id}"]`).text()).toContain("720")
    // Stupefaction 50% -> C1 displays effective 50% while keeping its own input at 100
    expect(panC1Card.get('[data-testid="buff-follow-coverage-status"]').text()).toContain("50%")
    expect((panC1Card.get(".rule-coverage-control input").element as HTMLInputElement).value).toBe("100")

    // Unchecking Stupefaction -> C1 shows inactive notice + explicit enable button
    await panAddCard.get(".buff-row-toggle").trigger("click")
    await nextTick()
    expect(panC1Card.get('[data-testid="buff-follow-coverage-status"]').text()).toContain("未启用")
    await panC1Card.get('[data-testid="buff-follow-enable-target"]').trigger("click")
    await nextTick()
    expect(panAddCard.classes()).toContain("is-selected")

    // Legacy user had explicitly set C1 coverage to 0% while Stupefaction is active -> preserved as 0% with reminder
    await panC1Card.get(".rule-coverage-control input").setValue(0)
    await nextTick()
    expect(panC1Card.get('[data-testid="buff-follow-coverage-status"]').text()).toContain("0%")
    expect(panC1Card.get('[data-testid="buff-follow-coverage-status"]').text()).toContain("保留手动设置")
    expect(panC1Card.find('[data-testid="buff-follow-enable-target"]').exists()).toBe(false)
    await buttonByText(panTeam, "应用选择").trigger("click")
    const panApplied = panTeam.emitted("apply")?.[0]?.[0] as any
    expect(panApplied.runtimeInputs[panC1Id].effects.pan_yinhu_cinema_1_stupefaction_dmg.coverage).toBe(0)
    panTeam.unmount()

    // 3. Pan Yinhu self character modal: corePassive has no sheerForce rule, C1 follows additionalAbility
    const panSelfModal = mountModal({
      scope: "character",
      meta: teamMeta,
      agentId: "pan_yinhu",
      cinemaLevel: 1,
      coreSkillLevel: "F",
      selectedIds: ["agent:pan_yinhu.corePassive", "agent:pan_yinhu.additionalAbility", "agent:pan_yinhu.cinema.1"],
    })
    await openModal(panSelfModal)
    const panSelfAdd = panSelfModal.get('[data-buff-id="agent:pan_yinhu.additionalAbility"]')
    const panSelfC1 = panSelfModal.get('[data-buff-id="agent:pan_yinhu.cinema.1"]')
    await panSelfAdd.get(".buff-row-toggle").trigger("click")
    await nextTick()
    expect(panSelfC1.get('[data-testid="buff-follow-coverage-status"]').text()).toContain("未启用")
    panSelfModal.unmount()

    // 4. Caesar self character modal (core A/C/F scaling) & teammate modal (core + C2 + C1 + additional)
    for (const [coreLevel, expectedAtk] of [["A", "135"], ["C", "400"], ["F", "1000"]] as const) {
      const caesarSelf = mountModal({
        scope: "character",
        meta: teamMeta,
        agentId: "caesar_king",
        cinemaLevel: 2,
        coreSkillLevel: coreLevel,
        selectedIds: ["agent:caesar_king.corePassive", "agent:caesar_king.cinema.2"],
      })
      await openModal(caesarSelf)
      expect(caesarSelf.get('[data-buff-id="agent:caesar_king.corePassive"]').text()).toContain(`攻击力 +${expectedAtk}`)
      expect(caesarSelf.get('[data-buff-id="agent:caesar_king.cinema.2"]').text()).toContain("150%")
      caesarSelf.unmount()
    }

    const caesarTeam = mountModal({
      scope: "team",
      meta: teamMeta,
      selectedIds: [
        "caesar.core_radiant_aegis_atk",
        "caesar.cinema_2_core_atk_amplify",
        "caesar.cinema_1_aegis_res_reduction",
        "caesar.additional_battle_spirit_dmg",
      ],
      buffPickerState: teammateSlotState("caesar_king", undefined, 2),
    })
    await openTeammateTab(caesarTeam)
    expect(caesarTeam.get('[data-buff-id="caesar.core_radiant_aegis_atk"]').text()).toContain("1000")
    expect(caesarTeam.get('[data-buff-id="caesar.cinema_2_core_atk_amplify"]').text()).toContain("150%")
    expect(caesarTeam.get('[data-buff-id="caesar.cinema_1_aegis_res_reduction"]').text()).toContain("15%")
    expect(caesarTeam.get('[data-buff-id="caesar.additional_battle_spirit_dmg"]').text()).toContain("25%")
    caesarTeam.unmount()
  })
})

describe("Robin teammate skill scaling and imported equipment", () => {
  const robin = combatBuffCatalog.teammates.find(item => item.id === "robin")!
  const starryMelody = wEnginesData.wEngines.find((engine: any) => engine.id === "zzz_wiki_2333")!
  const otherTeamEngine = wEnginesData.wEngines.find((engine: any) => engine.id === "zzz_wiki_1753")!
  const teamDiscSet = {
    id: "zzz_wiki_1001",
    name: { zhCN: "静听嘉音" },
    fourPiece: {
      effectText: { zhCN: "四件套团队增伤" },
      teamBuff: {
        scope: "inCombat",
        effects: [{ id: "set_1001_dmg", type: "fixed", stat: "dmgBonus", mode: "flat", value: 24 }],
      },
    },
  }
  const robinMeta = {
    ...meta,
    teammateCombatBuffGroups: [robin],
    wEngines: [...meta.wEngines, starryMelody, otherTeamEngine],
    driveDiscSets: [teamDiscSet],
  }
  const robinSources = {
    ownerId: "default",
    uid: "",
    configs: {},
    loadouts: [{
      id: "snapshot-loadout:default:robin",
      agentId: "robin",
      name: "导入配装 · 知更鸟",
      driveDiscIdsBySlot: { 1: "r1", 2: "r2", 3: "r3", 4: "r4" },
    }],
    discs: [1, 2, 3, 4].map(partition => ({ id: `r${partition}`, partition, setId: "zzz_wiki_1001" })),
    history: {
      robin: {
        agentId: "robin",
        agentName: "知更鸟",
        ownerId: "default",
        sourceType: "account-snapshot",
        sourceKind: "packet-capture",
        uid: null,
        completeness: "full",
        lastImportedAt: "2026-12-11T10:00:00.000Z",
        snapshot: {
          agentLevel: 60,
          coreSkillLevel: 6,
          cinemaLevel: 0,
          skillLevels: { special: 12 },
          wEngine: { id: "zzz_wiki_2333", name: "星韵流彩", level: 60, modificationLevel: 3 },
          selectedLoadoutId: "snapshot-loadout:default:robin",
          driveDiscCount: 4,
        },
      },
    },
  }

  it("uses Robin's imported cinema and keeps HP and coverage when switching skill tiers", async () => {
    const sources = structuredClone(robinSources)
    sources.history.robin.snapshot.cinemaLevel = 6
    const wrapper = mountModal({ scope: "team", meta: robinMeta, teammateSources: sources, driveDiscSets: [teamDiscSet] })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, "robin")
    const card = wrapper.get('[data-buff-id="robin.special.guardian_aria"]')
    expect(card.text()).toContain("特殊技（16级）")
    expect(card.text()).toContain("防御力 +920")
    expect(card.text()).toContain("每满1000点提升92点防御力，最多提升920点")
    await wrapper.get('[data-buff-id="robin.cinema_6.sky_bird_destination"] .buff-row-toggle').trigger("click")
    expect(card.text()).toContain("防御力 +920")
    await card.get(".runtime-grid input").setValue(24500)
    await card.get(".rule-coverage-control input").setValue(50)
    for (const [cinema, level, def] of [[2, 12, 320], [3, 14, 344], [4, 14, 344], [5, 16, 368], [0, 12, 320]]) {
      await teammateCinema(wrapper, 0).setValue(String(cinema))
      expect(card.text()).toContain(`特殊技（${level}级）`)
      expect(card.text()).toContain(`防御力 +${def}`)
      expect(card.text()).not.toContain("{")
    }
    await buttonByText(wrapper, "应用选择").trigger("click")
    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.runtimeInputs["robin.special.guardian_aria"].effects.robin_special_guardian_aria_def)
      .toMatchObject({ sourceValue: 24500, coverage: 0.5 })
    expect(payload.buffPickerState.teammateSlots[0].cinemaLevel).toBe(0)
    wrapper.unmount()
  })

  it("restores an explicitly removed team engine on the first legacy reset", async () => {
    const id = "wEngine:zzz_wiki_2333.team"
    const wrapper = mountModal({
      scope: "team", meta: robinMeta, driveDiscSets: [teamDiscSet], teammateSources: robinSources,
      buffPickerState: { ...teammateSlotState("robin"), origin: "legacyUser", manualKeys: ["enabled:" + id] },
    })
    await openTeammateTab(wrapper)
    await openTeamSlotMore(wrapper, 0)
    await wrapper.get('[data-testid="team-resync-import"]').trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const applied = wrapper.emitted("apply")![0]![0] as any
    expect(applied.selectedBuffIds).toContain(id)
    expect(applied.addedBuffs).toContainEqual(expect.objectContaining({ id, wEngineModificationLevel: 3 }))
    expect(applied.buffPickerState.manualKeys ?? []).not.toContain("enabled:" + id)
    wrapper.unmount()
  })

  it("records a cancelled team set as a manual choice", async () => {
    const wrapper = mountModal({ scope: "team", meta: robinMeta, driveDiscSets: [teamDiscSet], teammateSources: robinSources })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, "robin")
    await wrapper.get('[data-testid="team-selected-disc4-card"] .ta-icon-btn').trigger("click")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const applied = wrapper.emitted("apply")![0]![0] as any
    expect(applied.buffPickerState.manualKeys).toContain("enabled:teammateDriveDisc4pc:zzz_wiki_1001")
    wrapper.unmount()
  })

  it("auto-selects Robin's W-Engine even after prior manual W-Engine toggles", async () => {
    const wrapper = mountModal({
      scope: "team",
      meta: robinMeta,
      driveDiscSets: [teamDiscSet],
      teammateSources: robinSources,
    })
    await openTeammateWEngineTab(wrapper)

    // Toggle Starry Melody on then off via team W-Engine dropdown.
    await wrapper.get('[data-testid="team-wengine-option-wEngine:zzz_wiki_2333.team"] .ta-we-picker-btn').trigger("click")
    await nextTick()
    await wrapper.get('[data-testid="team-wengine-option-wEngine:zzz_wiki_2333.team"] .ta-we-picker-btn').trigger("click")
    await nextTick()

    // Now pick Robin in slot 0.
    await pickTeammateInSlot(wrapper, 0, "robin")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.selectedBuffIds).toContain("wEngine:zzz_wiki_2333.team")
    expect(payload.selectedBuffIds).toContain("teammateDriveDisc4pc:zzz_wiki_1001")
    expect(payload.addedBuffs).toContainEqual(expect.objectContaining({
      id: "wEngine:zzz_wiki_2333.team",
      wEngineModificationLevel: 3,
    }))
    expect(payload.buffPickerState.manualKeys ?? []).not.toContain("enabled:wEngine:zzz_wiki_1753.team")
    wrapper.unmount()
  })

  it("keeps manual W-Engine uncheck while Robin stays active, and re-enables it after removing and re-selecting Robin", async () => {
    const wrapper = mountModal({
      scope: "team",
      meta: robinMeta,
      driveDiscSets: [teamDiscSet],
      teammateSources: robinSources,
    })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, "robin")

    // Uncheck Starry Melody while Robin is active via the selected W-Engine card remove button.
    await wrapper.get('[data-testid="team-selected-wengine-card"] .ta-icon-btn').trigger("click")
    await nextTick()
    await buttonByText(wrapper, "应用选择").trigger("click")
    const afterUncheck = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(afterUncheck.selectedBuffIds).not.toContain("wEngine:zzz_wiki_2333.team")

    // Reopen: manual uncheck persists while Robin stays in the slot.
    await wrapper.setProps({
      show: false,
      selectedIds: afterUncheck.selectedBuffIds,
      addedBuffs: afterUncheck.addedBuffs,
      runtimeInputs: afterUncheck.runtimeInputs,
      buffPickerState: afterUncheck.buffPickerState,
    })
    await openTeammateTab(wrapper)
    await buttonByText(wrapper, "应用选择").trigger("click")
    const afterReopen = wrapper.emitted("apply")?.[1]?.[0] as any
    expect(afterReopen.selectedBuffIds).not.toContain("wEngine:zzz_wiki_2333.team")

    // Remove Robin, then re-select Robin: Starry Melody is cleanly auto-enabled again.
    await wrapper.setProps({
      show: false,
      selectedIds: afterReopen.selectedBuffIds,
      addedBuffs: afterReopen.addedBuffs,
      runtimeInputs: afterReopen.runtimeInputs,
      buffPickerState: afterReopen.buffPickerState,
    })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, null)
    await pickTeammateInSlot(wrapper, 0, "robin")
    await buttonByText(wrapper, "应用选择").trigger("click")
    const afterReselect = wrapper.emitted("apply")?.[2]?.[0] as any
    expect(afterReselect.selectedBuffIds).toContain("wEngine:zzz_wiki_2333.team")
    expect(afterReselect.selectedBuffIds).toContain("teammateDriveDisc4pc:zzz_wiki_1001")
    expect(afterReselect.addedBuffs).toContainEqual(expect.objectContaining({
      id: "wEngine:zzz_wiki_2333.team",
      wEngineModificationLevel: 3,
    }))
    wrapper.unmount()
  })

  it("ignores addedBuffs array reordering when checking resync diff and guards non-imported history on slot removal", async () => {
    const customBuff = {
      id: "custom.user_extra_atk",
      name: { zhCN: "手填额外攻击" },
      sourceKind: "custom",
      sourceCategory: "custom",
      scope: "inCombat",
      effects: [{ id: "e1", type: "fixed", stat: "atkPct", value: 10, mode: "pct" }],
    }
    const wrapper = mountModal({
      scope: "team",
      meta: robinMeta,
      driveDiscSets: [teamDiscSet],
      teammateSources: robinSources,
      selectedIds: [customBuff.id],
      addedBuffs: [customBuff],
    })
    await openTeammateTab(wrapper)
    await pickTeammateInSlot(wrapper, 0, "robin")

    // Simulate a state where the imported team W-Engine precedes a custom buff in addedBuffs.
    await buttonByText(wrapper, "应用选择").trigger("click")
    const applied = wrapper.emitted("apply")?.[0]?.[0] as any
    const engineItem = applied.addedBuffs.find((item: any) => item.id === "wEngine:zzz_wiki_2333.team")
    const customItem = applied.addedBuffs.find((item: any) => item.id === customBuff.id)
    expect(engineItem).toBeDefined()
    expect(customItem).toBeDefined()

    await wrapper.setProps({
      show: false,
      selectedIds: applied.selectedBuffIds,
      addedBuffs: [engineItem, customItem],
      runtimeInputs: applied.runtimeInputs,
      buffPickerState: applied.buffPickerState,
    })
    await openTeammateTab(wrapper)
    await openTeamSlotMore(wrapper, 0)
    const resyncButton = wrapper.get('[data-testid="team-resync-import"]')
    expect(resyncButton.attributes("disabled")).toBeDefined()
    expect(wrapper.get(".ta-more-hint").text()).toContain("音擎")
    wrapper.unmount()

    // Non-imported (mismatched Enka UID) history must not strip unrelated manual W-Engine manualKeys on slot removal.
    const mismatchedSources: TeammateSources = {
      ...robinSources,
      uid: "999999999",
      history: {
        robin: {
          ...robinSources.history.robin,
          sourceType: "enka-zzz",
          uid: "111111111",
        },
      },
    }
    const mismatchedWrapper = mountModal({
      scope: "team",
      meta: robinMeta,
      driveDiscSets: [teamDiscSet],
      teammateSources: mismatchedSources,
      selectedIds: ["wEngine:zzz_wiki_2333.team"],
      addedBuffs: [{
        id: "wEngine:zzz_wiki_2333.team",
        sourceCategory: "wEngine",
        sourceKind: "wEngineTeam",
        wEngineModificationLevel: 5,
      }],
      buffPickerState: {
        origin: "legacyUser",
        manualKeys: ["enabled:wEngine:zzz_wiki_2333.team", "engine:wEngine:zzz_wiki_2333.team"],
        teammateSlots: [{ teammateId: "robin", cinemaLevel: 0 }, null],
      },
    })
    await openTeammateTab(mismatchedWrapper)
    await pickTeammateInSlot(mismatchedWrapper, 0, null)
    await buttonByText(mismatchedWrapper, "应用选择").trigger("click")
    const removedPayload = mismatchedWrapper.emitted("apply")?.[0]?.[0] as any
    expect(removedPayload.buffPickerState.manualKeys).toContain("enabled:wEngine:zzz_wiki_2333.team")
    expect(removedPayload.buffPickerState.manualKeys).toContain("engine:wEngine:zzz_wiki_2333.team")
    mismatchedWrapper.unmount()
  })

  it("renders scoped character modal as a single page with read-only summary, 5 skills, grouped self/W-Engine buffs and collapsible more tools", async () => {
    const selfBuffId = "agent:agent_a.corePassive"
    const selfEngineBuffId = "wEngine:current_engine.self"
    const scopedMeta = {
      ...meta,
      wEngines: [
        {
          id: "current_engine",
          name: { zhCN: "当前音擎" },
          effect: {
            name: { zhCN: "音擎特效" },
            selfBuff: {
              scope: "inCombat",
              effects: [{ id: "engine-crit", type: "fixed", stat: "critRate", value: 15 }],
            },
          },
        },
        ...teammateWEngines,
      ],
    }
    const levelOptions = [8, 10, 12].map(v => ({ label: `Lv.${v}`, value: v }))
    const skillLevelControls = [
      { id: "basic", label: "普通攻击", value: 10, options: levelOptions },
      { id: "dodge", label: "闪避", value: 8, options: levelOptions },
      { id: "assist", label: "支援技", value: 8, options: levelOptions },
      { id: "special", label: "特殊技", value: 10, options: levelOptions },
      { id: "chain", label: "连携技", value: 10, options: levelOptions },
    ]
    const wrapper = mountModal({
      scope: "character",
      meta: scopedMeta,
      allowedCategories: ["self", "selfWEngine"],
      initialCategory: "skills",
      includeSkillsTab: true,
      skillLevelControls,
      selectedIds: [selfBuffId],
      defaultIds: [selfBuffId],
      agentSummary: {
        name: "角色甲",
        meta: "冰 · 强攻",
        src: "",
        level: 60,
        cinema: 0,
        core: "F",
        wEngineName: "当前音擎",
        wEngineLevel: 60,
        refine: 1,
      },
    })
    await openModal(wrapper)

    expect(wrapper.find("[data-testid='character-identity-summary']").text()).toContain("角色甲")
    expect(wrapper.find("[data-testid='character-identity-summary']").text()).toContain("当前音擎")
    expect(wrapper.find("[data-testid='character-skills-pane']").exists()).toBe(true)
    expect(wrapper.findAll(".n-tabs-tab")).toHaveLength(0)
    expect(wrapper.text()).toContain("角色自身增益")
    expect(wrapper.text()).toContain("装备音擎增益")
    expect(wrapper.find("[data-testid='character-buff-more-panel']").exists()).toBe(false)

    // 快捷预设设置全部技能为满级
    await buttonByText(wrapper, "全满级").trigger("click")
    await nextTick()

    // 展开更多筛选并批量添加当前列表
    await wrapper.get("[data-testid='character-buff-more-toggle']").trigger("click")
    await nextTick()
    expect(wrapper.find("[data-testid='character-buff-more-panel']").exists()).toBe(true)
    await buttonByText(wrapper, "添加当前列表").trigger("click")
    await nextTick()

    await buttonByText(wrapper, "应用选择").trigger("click")
    const applied = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(applied.skillLevels).toEqual({ basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 })
    expect(applied.selectedBuffIds).toEqual(expect.arrayContaining([selfBuffId, selfEngineBuffId]))
    wrapper.unmount()
  })

  it("renders scoped team modal Plan A with permanent gear headers, clickable empty slots, parameter-first cards, on-demand lore, one-time empty gear cue and Escape-first closing", async () => {
    const makeDiscSet = (id: string, name: string, value: number, condition?: string) => ({
      id,
      name: { zhCN: name },
      fourPiece: {
        description: { zhCN: `${name}简述` },
        effectText: { zhCN: `${name}完整四件套原文：发动连携技或终结技时全队伤害提升 ${value}%，同名唯一。` },
        teamBuff: {
          scope: "inCombat",
          ...(condition ? { condition: { zhCN: condition } } : {}),
          effects: [{ id: `${id}-dmg`, type: "fixed", stat: "dmgBonus", value, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
        },
      },
    })
    const driveDiscSets = [
      makeDiscSet("team_disc_a", "团队盘甲", 15, "发动[连携技]或[终结技]时"),
      makeDiscSet("team_disc_b", "团队盘乙", 18),
      makeDiscSet("team_disc_c", "团队盘丙", 20),
    ]
    const wrapper = mountModal({
      scope: "team",
      initialTeamTarget: "slot1",
      allowedCategories: ["teammate", "teammateWEngine", "teammateDriveDisc"],
      initialCategory: "teammate",
      driveDiscSets,
    })
    await openModal(wrapper)

    expect(wrapper.find("[data-testid='team-nav-slot-0']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='team-nav-slot-1']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='team-nav-gear']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='team-nav-slot-1']").classes()).toContain("is-active")
    expect(wrapper.find("[data-testid='teammate-inline-picker']").exists()).toBe(true)
    // 两类装备各有独立常驻标题、数量、添加入口与可点击空槽，无重复装备名与大段说明文案
    expect(wrapper.find("[data-testid='team-wengine-header']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='team-disc4-header']").exists()).toBe(true)
    expect(wrapper.get("[data-testid='team-wengine-count']").text()).toBe("0")
    expect(wrapper.get("[data-testid='team-disc4-count']").text()).toBe("0")
    expect(wrapper.find("[data-testid='team-wengine-empty-slot']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='team-disc4-empty-slot']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='team-wengine-dropdown-panel']").exists()).toBe(false)
    expect(wrapper.find("[data-testid='team-disc4-dropdown-panel']").exists()).toBe(false)
    expect(wrapper.find("[data-testid='team-footer-summary']").exists()).toBe(false)

    // 点击可点击空槽即可打开四件套多选下拉；多选 3 套后顶栏触发钮不重复罗列装备名，参数首屏直出，长原文默认按需展开
    await wrapper.get("[data-testid='team-disc4-empty-slot']").trigger("click")
    await nextTick()
    expect(wrapper.find("[data-testid='team-disc4-dropdown-panel']").exists()).toBe(true)
    await wrapper.get("[data-testid='team-disc-tile-team_disc_a']").trigger("click")
    await wrapper.get("[data-testid='team-disc-tile-team_disc_b']").trigger("click")
    await wrapper.get("[data-testid='team-disc-tile-team_disc_c']").trigger("click")
    await nextTick()
    expect(wrapper.get("[data-testid='team-disc4-count']").text()).toBe("3")
    expect(wrapper.get("[data-testid='team-disc4-dropdown-trigger']").text()).not.toContain("团队盘甲")
    expect(wrapper.get("[data-testid='team-disc4-overflow-note']").text()).toContain("3 套")
    const discCardA = wrapper.get("[data-buff-id='teammateDriveDisc4pc:team_disc_a']")
    expect(discCardA.text()).toContain("发动[连携技]或[终结技]时")
    expect(discCardA.find("[data-testid='team-gear-lore']").exists()).toBe(false)
    await discCardA.get("[data-testid='team-gear-lore-toggle']").trigger("click")
    await nextTick()
    expect(discCardA.get("[data-testid='team-gear-lore']").text()).toContain("团队盘甲完整四件套原文")

    // Esc 优先关闭已打开的装备下拉，不关闭整个队伍弹窗
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }))
    await nextTick()
    expect(wrapper.find("[data-testid='team-disc4-dropdown-panel']").exists()).toBe(false)
    expect(wrapper.find("[role='dialog']").exists()).toBe(true)

    // 手动选满两名队友后：仅仍为空的「队友音擎」获得一次短暂主题色提示，已填的「驱动盘四件套」不重复提示
    await wrapper.get("[data-testid='team-nav-slot-0']").trigger("click")
    await nextTick()
    await wrapper.get("[data-testid='teammate-option-physical_support']").trigger("click")
    await nextTick()
    expect(wrapper.find("[data-testid='teammate-inline-picker']").exists()).toBe(false)
    expect(wrapper.get("[data-testid='team-slot-pane-0']").text()).toContain("物理支援队友")
    expect(wrapper.find("[data-testid='team-wengine-section']").classes()).not.toContain("is-cue-highlight")

    await wrapper.get("[data-testid='team-empty-pick-1']").trigger("click")
    await nextTick()
    expect(wrapper.find("[data-testid='teammate-inline-picker']").exists()).toBe(true)
    await wrapper.get("[data-testid='teammate-option-fire_support']").trigger("click")
    await nextTick()
    expect(wrapper.get("[data-testid='team-wengine-section']").classes()).toContain("is-cue-highlight")
    expect(wrapper.get("[data-testid='team-disc4-section']").classes()).not.toContain("is-cue-highlight")

    // 打开音擎多选下拉立即消除提示，勾选队友音擎后展开精修与效果区，并去掉「（队友携带）」后缀
    await wrapper.get("[data-testid='team-wengine-dropdown-trigger']").trigger("click")
    await nextTick()
    expect(wrapper.get("[data-testid='team-wengine-section']").classes()).not.toContain("is-cue-highlight")
    expect(wrapper.find("[data-testid='team-wengine-search']").exists()).toBe(true)
    expect(wrapper.get("[data-testid='team-wengine-dropdown-panel']").text()).toContain("队友音擎甲")
    expect(wrapper.get("[data-testid='team-wengine-dropdown-panel']").text()).not.toContain("队友音擎甲（队友携带）")
    await wrapper.find("[data-testid='team-wengine-dropdown-panel'] .ta-we-picker-btn").trigger("click")
    await nextTick()
    expect(wrapper.get("[data-testid='team-selected-wengines']").text()).toContain("队友音擎甲")
    expect(wrapper.find("[data-testid='team-wengine-refine-wEngine:team_engine_a.team']").exists()).toBe(true)

    // 移动端全队装备入口清晰显示音擎与四件套计数
    expect(wrapper.get("[data-testid='team-nav-gear-counts']").text()).toBe("音擎 1 · 四件套 3")

    // 清空队友 1 后，另一槽队友 2 与全队共享装备均保留（不伪造按人归属）
    await wrapper.get("[data-testid='team-clear-slot-0']").trigger("click")
    await nextTick()
    expect(wrapper.find("[data-testid='teammate-inline-picker']").exists()).toBe(true)
    expect(wrapper.get("[data-testid='team-nav-slot-1']").text()).toContain("火系支援队友")
    expect(wrapper.get("[data-testid='team-selected-wengines']").text()).toContain("队友音擎甲")
    wrapper.unmount()
  })

  it("lists all visible teammate cinemas directly in level and catalog order without higher-cinema fold or simulation tags, keeps More menu & invalid loadout alert, and hides noisy source labels", async () => {
    const teamDiscSet = {
      id: "swing_jazz",
      name: { zhCN: "摇摆爵士" },
      fourPiece: {
        effectText: { zhCN: "发动连携技或终结技时全队造成伤害提升 15%。" },
        teamBuff: { scope: "inCombat", effects: [{ id: "sj-1", type: "fixed", stat: "dmgBonus", value: 15 }] },
      },
    }
    const sources: TeammateSources = {
      ownerId: "default",
      uid: "u1",
      configs: {},
      loadouts: [{ id: "valid-loadout", agentId: "slot_a", name: "导入配装", driveDiscIdsBySlot: { 1: "d1", 2: "d2", 3: "d3", 4: "d4" } }],
      discs: [1, 2, 3, 4].map(partition => ({ id: `d${partition}`, partition, setId: "swing_jazz" })),
      history: {
        slot_a: {
          completeness: "full",
          uid: "u1",
          snapshot: { coreSkillLevel: 6, cinemaLevel: 0, selectedLoadoutId: "valid-loadout" },
        },
      },
    }
    const wrapper = mountModal({
      scope: "team",
      meta: cinemaTeammateMeta(),
      driveDiscSets: [teamDiscSet],
      teammateSources: sources,
      selectedIds: ["slot_a.core", "nonstandard_beta"],
      buffPickerState: {
        origin: "enkaAuto",
        manualKeys: ["enabled:nonstandard_beta", "loadout:0"],
        teammateSlots: [{ teammateId: "slot_a", cinemaLevel: 0, loadoutId: "expired-loadout" }, null],
      },
    })
    await openModal(wrapper)

    // 失效驱动盘方案异常就地保留并可一键恢复；驱动盘方案下拉与重置收在所属列的「更多」内
    const slotPane0 = wrapper.get("[data-testid='team-slot-pane-0']")
    expect(wrapper.find("[data-testid='teammate-loadout-0']").exists()).toBe(false)
    expect(slotPane0.get("[data-testid='team-slot-issue']").text()).toContain("已失效")
    await slotPane0.get("[data-testid='team-fix-invalid-loadout']").trigger("click")
    await nextTick()
    expect(wrapper.find("[data-testid='team-slot-issue']").exists()).toBe(false)
    expect(wrapper.get("[data-testid='team-disc4-params']").text()).toContain("摇摆爵士")
    expect(wrapper.get("[data-testid='team-disc4-params']").text()).not.toContain("来自队友甲")
    expect(slotPane0.text()).not.toContain("Enka 导入")
    expect(slotPane0.text()).not.toContain("用户修改")

    // 打开所属列的「更多」菜单可访问驱动盘方案和重置为导入配置
    await slotPane0.get("[data-testid='team-more-trigger-0']").trigger("click")
    await nextTick()
    expect(wrapper.find("[data-testid='team-more-menu']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='teammate-loadout-0']").exists()).toBe(true)
    expect(wrapper.find("[data-testid='team-resync-import']").exists()).toBe(true)

    // 所有可见影画在常规增益之后按等级直接列出，无「更高影画增益」折叠条或「X影模拟」标签，勾选不挪行
    expect(wrapper.find("[data-testid='team-higher-cinema-toggle']").exists()).toBe(false)
    expect(slotPane0.text()).not.toContain("更高影画增益")
    expect(slotPane0.text()).not.toContain("手动模拟")
    expect(slotPane0.text()).not.toContain("2影模拟")
    const cardIdsBefore = slotPane0.findAll(".teammate-buff-card").map(card => card.attributes("data-buff-id"))
    expect(cardIdsBefore).toEqual([
      "slot_a.core",
      "slot_a.additional",
      "slot_a.potential",
      "nonstandard_alpha",
      "nonstandard_beta",
      "slot_a.cinema.6",
    ])
    expect(slotPane0.get("[data-buff-id='slot_a.cinema.6']").classes()).not.toContain("is-selected")

    // 直接勾选影画六并取消影画二：不挪行，且影画档位保持 0 影
    await slotPane0.get("[data-buff-id='slot_a.cinema.6'] .buff-row-toggle").trigger("click")
    await slotPane0.get("[data-buff-id='nonstandard_beta'] .buff-row-toggle").trigger("click")
    await nextTick()
    const cardIdsAfter = slotPane0.findAll(".teammate-buff-card").map(card => card.attributes("data-buff-id"))
    expect(cardIdsAfter).toEqual(cardIdsBefore)
    expect(slotPane0.get("[data-buff-id='slot_a.cinema.6']").classes()).toContain("is-selected")
    expect(slotPane0.get("[data-buff-id='nonstandard_beta']").classes()).not.toContain("is-selected")
    expect((slotPane0.get("[data-testid='teammate-cinema-0']").element as HTMLSelectElement).value).toBe("0")
    wrapper.unmount()
  })

  it("supports simultaneous dual-teammate independent editing, free cinema overrides (1-cinema Yanagi + C4, 2-cinema Qianxia - C1 + C4), picker cancel rollback, and percentage coverage roundtrip", async () => {
    const yanagi = combatBuffCatalog.teammates.find((tm: any) => tm.id === "tsukishiro_yanagi")!
    const qianxia = combatBuffCatalog.teammates.find((tm: any) => tm.id === "qianxia")!
    const halfSugarBunny = wEnginesData.wEngines.find((engine: any) => engine.id === "zzz_wiki_1753")!
    const weepingCradle = wEnginesData.wEngines.find((engine: any) => engine.id === "zzz_wiki_218")!
    const kingOfSummit = {
      id: "king_of_the_summit",
      name: { zhCN: "山大王" },
      fourPiece: {
        effectText: { zhCN: "山大王完整四件套原文" },
        teamBuff: {
          scope: "inCombat",
          effects: [{
            id: "kots_crit_dmg",
            type: "stacked",
            stat: "critDmg",
            valuePerStack: 15,
            maxStacks: 2,
            defaultStacks: 2,
            coverage: { default: 1, min: 0, max: 1, step: 0.1 },
          }],
        },
      },
    }
    const dualMeta = {
      ...meta,
      teammateCombatBuffGroups: [yanagi, qianxia, ...teammateGroups],
      wEngines: [...meta.wEngines, halfSugarBunny, weepingCradle],
      driveDiscSets: [kingOfSummit],
    }

    const wrapper = mountModal({
      scope: "team",
      meta: dualMeta,
      driveDiscSets: [kingOfSummit],
      selectedIds: [
        "yanagi.core_disorder_multiplier_bonus",
        "buff_j8kf2r9m4q",
        "wEngine:zzz_wiki_1753.team",
        "wEngine:zzz_wiki_218.team",
        "teammateDriveDisc4pc:king_of_the_summit",
      ],
      addedBuffs: [
        { id: "wEngine:zzz_wiki_1753.team", sourceCategory: "wEngine", sourceKind: "wEngineTeam", wEngineModificationLevel: 1 },
        { id: "wEngine:zzz_wiki_218.team", sourceCategory: "wEngine", sourceKind: "wEngineTeam", wEngineModificationLevel: 1 },
      ],
      buffPickerState: {
        origin: "adminDefault",
        manualKeys: [],
        teammateSlots: [
          { teammateId: "tsukishiro_yanagi", cinemaLevel: 0 },
          { teammateId: "qianxia", cinemaLevel: 0 },
        ],
      },
    })
    await openModal(wrapper)

    // 1. 双队友分列同时存在且互不串槽：槽 0 月城柳设为 1 影并单独勾选影画四（档位仍为 1 影）
    const pane0 = wrapper.get("[data-testid='team-slot-pane-0']")
    const pane1 = wrapper.get("[data-testid='team-slot-pane-1']")
    expect(pane0.get("[data-testid='teammate-slot-0']").text()).toContain("月城柳")
    expect(pane1.get("[data-testid='teammate-slot-1']").text()).toContain("千夏")

    await pane0.get("[data-testid='teammate-cinema-0']").setValue("1")
    await nextTick()
    expect((pane0.get("[data-testid='teammate-cinema-0']").element as HTMLSelectElement).value).toBe("1")
    expect((pane1.get("[data-testid='teammate-cinema-1']").element as HTMLSelectElement).value).toBe("0")
    const yanagiC4 = pane0.get("[data-buff-id='yanagi.cinema_4.insight_pen_ratio']")
    expect(yanagiC4.classes()).not.toContain("is-selected")
    await yanagiC4.find(".buff-row-toggle").trigger("click")
    await nextTick()
    expect(yanagiC4.classes()).toContain("is-selected")
    expect((pane0.get("[data-testid='teammate-cinema-0']").element as HTMLSelectElement).value).toBe("1")

    // 2. 槽 1 千夏设为 2 影（批量勾中影画一、二），随后取消影画一并另选影画四，不影响槽 0 月城柳草稿
    await pane1.get("[data-testid='teammate-cinema-1']").setValue("2")
    await nextTick()
    const qxC1 = pane1.get("[data-buff-id='qianxia.cinema_1.cat_gaze_def_reduction']")
    const qxC2 = pane1.get("[data-buff-id='qianxia.cinema_2.aether_curtain_atk_pct']")
    const qxC4 = pane1.get("[data-buff-id='qianxia.cinema_4.ultimate_team_dmg_bonus']")
    expect(qxC1.classes()).toContain("is-selected")
    expect(qxC2.classes()).toContain("is-selected")
    expect(qxC4.classes()).not.toContain("is-selected")
    await qxC1.find(".buff-row-toggle").trigger("click")
    await qxC4.find(".buff-row-toggle").trigger("click")
    await nextTick()
    expect(qxC1.classes()).not.toContain("is-selected")
    expect(qxC2.classes()).toContain("is-selected")
    expect(qxC4.classes()).toContain("is-selected")
    expect((pane1.get("[data-testid='teammate-cinema-1']").element as HTMLSelectElement).value).toBe("2")
    expect(pane0.get("[data-buff-id='yanagi.cinema_4.insight_pen_ratio']").classes()).toContain("is-selected")

    // 3. 点槽 0「切换」再按返回（及键盘 Escape）取消换人：两槽草稿完整保留，不重新套用默认选择
    await pane0.get("[data-testid='team-switch-slot-0']").trigger("click")
    await nextTick()
    expect(wrapper.find("[data-testid='teammate-inline-picker']").exists()).toBe(true)
    await wrapper.get("[data-testid='teammate-inline-picker']").trigger("keydown", { key: "Escape" })
    await nextTick()
    expect(wrapper.find("[data-testid='teammate-inline-picker']").exists()).toBe(false)
    expect(wrapper.get("[data-buff-id='yanagi.cinema_4.insight_pen_ratio']").classes()).toContain("is-selected")
    expect(wrapper.get("[data-buff-id='qianxia.cinema_1.cat_gaze_def_reduction']").classes()).not.toContain("is-selected")
    expect(wrapper.get("[data-buff-id='qianxia.cinema_4.ultimate_team_dmg_bonus']").classes()).toContain("is-selected")

    // 4. 百分比覆盖率转换（100% <-> 1, 70% <-> 0.7, 0% <-> 0, 35.5% <-> 0.355）与多效果独立控件、去重文案验证
    const yanagiCoreCov = wrapper.get("[data-buff-id='yanagi.core_disorder_multiplier_bonus'] .rule-coverage-control input")
    expect((yanagiCoreCov.element as HTMLInputElement).value).toBe("100")
    await yanagiCoreCov.setValue(70)
    await nextTick()
    expect(wrapper.get("[data-buff-id='yanagi.core_disorder_multiplier_bonus']").text()).not.toContain("覆盖率 0.7")

    // 多效果音擎「半糖雪兔」保持 3 条独立覆盖率控件，绝不合并或丢控件
    const bunnyCard = wrapper.get("[data-buff-id='wEngine:zzz_wiki_1753.team']")
    const bunnyCovInputs = bunnyCard.findAll(".rule-coverage-control input")
    expect(bunnyCovInputs).toHaveLength(3)
    await bunnyCovInputs[0]!.setValue(0)
    await bunnyCovInputs[1]!.setValue(35.5)
    await bunnyCovInputs[2]!.setValue(70)

    // 混合固定+叠层多效果音擎「啜泣摇篮」保留 2 条覆盖率 + 1 个层数控件，且去掉重复的「覆盖率 1」
    const cradleCard = wrapper.get("[data-buff-id='wEngine:zzz_wiki_218.team']")
    expect(cradleCard.findAll(".rule-coverage-control input")).toHaveLength(2)
    expect(cradleCard.findAll(".stack-input")).toHaveLength(1)
    expect(cradleCard.text()).toContain("（6/6 层）")
    expect(cradleCard.text()).not.toContain("覆盖率 1")

    // 单叠层四件套「山大王」不重复显示「（2/2 层，覆盖率 1）」，支持独立改层数与百分比覆盖率
    const summitCard = wrapper.get("[data-buff-id='teammateDriveDisc4pc:king_of_the_summit']")
    expect(summitCard.text()).not.toContain("2/2 层")
    expect(summitCard.text()).not.toContain("覆盖率 1")
    await summitCard.get(".stack-input").setValue(1)
    await summitCard.get(".rule-coverage-control input").setValue(70)
    await nextTick()

    // 5. 应用并重开回读：底层仍以 0..1 小数保存，重开后界面准确还原百分比与自由影画勾选且不闪烁空装备提示
    await buttonByText(wrapper, "应用选择").trigger("click")
    const applied = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(applied.buffPickerState.teammateSlots).toEqual([
      { teammateId: "tsukishiro_yanagi", cinemaLevel: 1 },
      { teammateId: "qianxia", cinemaLevel: 2 },
    ])
    expect(applied.selectedBuffIds).toEqual(expect.arrayContaining([
      "yanagi.cinema_4.insight_pen_ratio",
      "qianxia.cinema_2.aether_curtain_atk_pct",
      "qianxia.cinema_4.ultimate_team_dmg_bonus",
    ]))
    expect(applied.selectedBuffIds).not.toContain("qianxia.cinema_1.cat_gaze_def_reduction")
    expect(applied.runtimeInputs["yanagi.core_disorder_multiplier_bonus"].effects).toMatchObject({
      yanagi_core_disorder_base_multiplier_bonus: { coverage: 0.7 },
    })
    expect(applied.runtimeInputs["wEngine:zzz_wiki_1753.team"].effects).toMatchObject({
      effect_wiki_1753_team_atk: { coverage: 0 },
      effect_wiki_1753_team_hp: { coverage: 0.355 },
      effect_wiki_1753_team_crit_dmg: { coverage: 0.7 },
    })
    expect(applied.runtimeInputs["teammateDriveDisc4pc:king_of_the_summit"].effects).toMatchObject({
      kots_crit_dmg: { stacks: 1, coverage: 0.7 },
    })

    await wrapper.setProps({
      show: false,
      selectedIds: applied.selectedBuffIds,
      addedBuffs: applied.addedBuffs,
      runtimeInputs: applied.runtimeInputs,
      buffPickerState: applied.buffPickerState,
    })
    await openModal(wrapper)
    expect(wrapper.get("[data-testid='team-wengine-section']").classes()).not.toContain("is-cue-highlight")
    expect(wrapper.get("[data-testid='team-disc4-section']").classes()).not.toContain("is-cue-highlight")
    expect((wrapper.get("[data-testid='teammate-cinema-0']").element as HTMLSelectElement).value).toBe("1")
    expect((wrapper.get("[data-testid='teammate-cinema-1']").element as HTMLSelectElement).value).toBe("2")
    expect(wrapper.get("[data-buff-id='yanagi.cinema_4.insight_pen_ratio']").classes()).toContain("is-selected")
    expect(wrapper.get("[data-buff-id='qianxia.cinema_1.cat_gaze_def_reduction']").classes()).not.toContain("is-selected")
    expect(wrapper.get("[data-buff-id='qianxia.cinema_4.ultimate_team_dmg_bonus']").classes()).toContain("is-selected")
    const reopenedBunnyCov = wrapper.get("[data-buff-id='wEngine:zzz_wiki_1753.team']").findAll(".rule-coverage-control input")
    expect(reopenedBunnyCov.map(input => (input.element as HTMLInputElement).value)).toEqual(["0", "35.5", "70"])
    expect((wrapper.get("[data-buff-id='teammateDriveDisc4pc:king_of_the_summit'] .rule-coverage-control input").element as HTMLInputElement).value).toBe("70")
    expect((wrapper.get("[data-buff-id='teammateDriveDisc4pc:king_of_the_summit'] .stack-input").element as HTMLInputElement).value).toBe("1")
    wrapper.unmount()
  })

  it("shows full original lore directly on selected teammate buffs in team D1 mode and marks structured specialty applicability accurately", async () => {
    const sunbringer = agentsData.agents.find((agent: any) => agent.id === "sunbringer")!
    const robin = combatBuffCatalog.teammates.find((tm: any) => tm.id === "robin")!
    const roxy = combatBuffCatalog.teammates.find((tm: any) => tm.id === "roxy")!
    const wrapper = mountModal({
      scope: "team",
      agentId: "sunbringer",
      meta: {
        ...meta,
        agents: [sunbringer, structuredClone(agentsData.agents.find((agent: any) => agent.id === "robin"))],
        teammateCombatBuffGroups: [robin, roxy],
      },
      selectedIds: ["robin.core_polyphonic_resonance", "robin.additional_accent_resonance", "roxy.core_crit_damage"],
      buffPickerState: {
        origin: "adminDefault",
        manualKeys: [],
        teammateSlots: [{ teammateId: "robin", cinemaLevel: 0 }, { teammateId: "roxy", cinemaLevel: 0 }],
      },
    })
    await openModal(wrapper)

    // 已选队友 Buff 默认直接展开完整原文，不再要求点「原文说明 ▾」
    const robinCore = wrapper.get("[data-buff-id='robin.core_polyphonic_resonance']")
    expect(robinCore.find("[data-testid='teammate-buff-lore-toggle']").exists()).toBe(false)
    expect(robinCore.get("[data-testid='teammate-buff-lore']").text()).toContain("激昂咏叹")

    // 知更鸟额外能力仅限击破 -> 卡头显示「对挽昼无加成」，单条规则仅保留简洁的「仅限击破」不重复赘述
    const robinAdd = wrapper.get("[data-buff-id='robin.additional_accent_resonance']")
    expect(robinAdd.get("[data-testid='buff-inapplicable-badge']").text()).toBe("对挽昼无加成")
    expect(robinAdd.get("[data-testid='buff-rule-scope-tag']").text()).toBe("仅限击破")

    // 切到槽 2 洛克茜：核心被动含非锋御 + 仅限锋御两条规则，不得误判整卡无加成
    await wrapper.get("[data-testid='team-nav-slot-1']").trigger("click")
    await nextTick()
    const roxyCore = wrapper.get("[data-buff-id='roxy.core_crit_damage']")
    expect(roxyCore.find("[data-testid='buff-inapplicable-badge']").exists()).toBe(false)
    const ruleTags = roxyCore.findAll("[data-testid='buff-rule-scope-tag']").map(node => node.text())
    expect(ruleTags).toContain("非锋御 · 当前角色不生效")
    expect(ruleTags).toContain("仅限锋御")
    wrapper.unmount()
  })

  it("keeps the selected environment buff pinned across version/period filtering with locate and clear actions", async () => {
    const selectedFieldId = "field.defense_v5.v3_0.p2.jijing_chefeng"
    const wrapper = mountModal({
      scope: "environment",
      allowedCategories: ["field", "boss", "custom"],
      initialCategory: "field",
      selectedIds: [selectedFieldId],
    })
    await openModal(wrapper)

    // 默认按最新模式/版本筛出 3.2 或当前期，已选的 3.0 第二期场地 Buff 仍置顶显示且提示不在当前筛选内
    const pinned = wrapper.get("[data-testid='env-pinned-selection']")
    expect(pinned.text()).toContain("极境彻风")
    expect(pinned.text()).toContain("不在当前筛选内")

    // 点击“查看该项”自动切到对应期数并取消不在当前筛选内提示
    await wrapper.get("[data-testid='env-pinned-locate']").trigger("click")
    await nextTick()
    expect(wrapper.get("[data-testid='env-pinned-selection']").text()).not.toContain("不在当前筛选内")

    // 点击“清除已选”取消场地 Buff 选择，置顶栏随即收起
    await wrapper.get("[data-testid='env-pinned-clear']").trigger("click")
    await nextTick()
    expect(wrapper.find("[data-testid='env-pinned-selection']").exists()).toBe(false)

    await buttonByText(wrapper, "应用选择").trigger("click")
    const applied = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(applied.selectedBuffIds).not.toContain(selectedFieldId)
    wrapper.unmount()
  })

  it("renders dual-pane character rail, folds verbose lore by default while preserving condition labels, and handles clean vs dirty step relay", async () => {
    const selfBuffId = "agent:agent_a.corePassive"
    const longLore = "触发暴击时将暴击率按局外暴击伤害转化为额外锐化收益，并在进入接战状态时获得极昼强化效果。".repeat(2)
    const advanceNext = vi.fn()
    const save = vi.fn().mockResolvedValue(undefined)
    const wrapper = mountModal({
      scope: "character",
      allowedCategories: ["self", "selfWEngine"],
      initialCategory: "self",
      includeSkillsTab: true,
      skillLevelControls: [
        { id: "basic", label: "普通攻击", value: 11, options: [{ label: "LV11", value: 11 }, { label: "LV12", value: 12 }] },
      ],
      agentSummary: { name: "角色甲", meta: "锋御 / S级", level: 60, cinema: 0, core: "F", wEngineName: "当前音擎", wEngineLevel: 60, refine: 1 },
      selectedIds: [selfBuffId],
      nextStepLabel: "去配队",
      advanceNext,
      save,
      meta: {
        ...meta,
        agents: [{
          id: "agent_a",
          name: { zhCN: "角色甲" },
          attribute: "fire",
          combatBuffs: {
            corePassive: {
              scope: "inCombat",
              source: { zhCN: "核心被动" },
              conditionLabel: { zhCN: "进入接战状态时" },
              description: { zhCN: longLore },
              effects: [{ id: "e1", type: "fixed", stat: "critRate", value: 20 }],
            },
          },
        }],
      },
    })
    await openModal(wrapper)

    // 2A 左栏摘要+技能轨可见；超长原文默认折叠但条件标签与效果数值常驻可见
    expect(wrapper.find("[data-testid='character-master-rail']").exists()).toBe(true)
    expect(wrapper.text()).toContain("条件：进入接战状态时")
    expect(wrapper.text()).toContain("暴击率")
    expect(wrapper.text()).not.toContain(longLore)
    await wrapper.get("[data-testid='buff-lore-toggle']").trigger("click")
    await nextTick()
    expect(wrapper.text()).toContain(longLore)

    // 3A 无改动时接力按钮显示「去配队 →」，点击不触发冗余保存直接前往下一步
    const relayBtn = wrapper.get("[data-testid='buff-picker-advance-next']")
    expect(relayBtn.text()).toBe("去配队 →")
    await relayBtn.trigger("click")
    await flushPromises()
    expect(save).not.toHaveBeenCalled()
    expect(advanceNext).toHaveBeenCalledTimes(1)

    // 重新打开并改动技能等级后，接力按钮变为「保存并去配队 →」，先原子保存再前往下一步；保存失败时停留在原步
    await wrapper.setProps({ show: false })
    await openModal(wrapper)
    await buttonByText(wrapper, "全 Lv12").trigger("click")
    await nextTick()
    expect(wrapper.get("[data-testid='buff-picker-advance-next']").text()).toBe("保存并去配队 →")

    save.mockRejectedValueOnce(new Error("写入失败"))
    await wrapper.get("[data-testid='buff-picker-advance-next']").trigger("click")
    await flushPromises()
    expect(save).toHaveBeenCalledTimes(1)
    expect(advanceNext).toHaveBeenCalledTimes(1)
    expect(wrapper.text()).toContain("写入失败")

    save.mockResolvedValueOnce(undefined)
    await wrapper.get("[data-testid='buff-picker-advance-next']").trigger("click")
    await flushPromises()
    expect(save).toHaveBeenCalledTimes(2)
    expect(advanceNext).toHaveBeenCalledTimes(2)
    wrapper.unmount()
  })

  it("renders 3 status-bearing environment cards, deduplicates Boss intel, shows 4A auto-link note, and edits custom buffs in place", async () => {
    const bossIntelText = "焚昼余火开启焚风状态后获得5层赴火。"
    const bossBuff = {
      id: "boss.test_encounter",
      sourceType: "boss",
      sourceCategory: "boss",
      sourceKind: "boss",
      bossId: "boss.test",
      bossName: { zhCN: "焚昼余火·法厄同" },
      name: { zhCN: "焚昼余火·法厄同 | 3.4版本第1期敌情" },
      description: { zhCN: bossIntelText },
      conditionLabel: { zhCN: bossIntelText },
      enemyIntel: { zhCN: bossIntelText },
      appearances: [{ modeId: "critical_assault", gameVersion: "3.4", phaseNo: 1 }],
      target: { defense: 952.8, weaknessElements: ["fire"], resistanceElements: ["physical"] },
      effects: [
        { id: "r1", type: "stacked", stat: "critDmg", valuePerStack: 5, maxStacks: 5, defaultStacks: 3, coverage: { default: 1 } },
      ],
      playerBuffs: [{ id: "pb1", name: { zhCN: "赴火" }, description: { zhCN: "暴伤提升" }, calculationStatus: "modeled" }],
      playerDebuffs: [],
    }
    const wrapper = mountModal({
      scope: "environment",
      allowedCategories: ["field", "boss", "custom"],
      initialTab: "boss",
      buffs: [bossBuff],
      selectedIds: [bossBuff.id],
      damageElement: "fire",
      targetConfig: {
        presetId: "normal-boss",
        defense: 952.8,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
      },
      meta: {
        ...meta,
        damageTargetPresets: [{ id: "normal-boss", name: { zhCN: "正常boss" }, defense: 952.8 }],
      },
    })
    await openModal(wrapper)

    // 0) 顶部 3 张等宽状态导航卡清楚展示各类已选状态，防止漏选
    expect(wrapper.get("[data-testid='env-tab-field']").text()).toContain("未选择")
    expect(wrapper.get("[data-testid='env-tab-boss']").text()).toContain("焚昼余火·法厄同")
    expect(wrapper.get("[data-testid='env-tab-boss']").text()).toContain("已关联目标")
    expect(wrapper.get("[data-testid='env-tab-custom']").text()).toContain("未添加")

    // 1) 敌情原文只渲染一次，不重复展示
    const detailText = wrapper.get("[data-testid='env-detail-pane']").text()
    expect(detailText.split(bossIntelText).length - 1).toBe(1)

    // 2) 4A 自动联动：取消手动同步按钮，直接说明应用后自动关联敌方目标并展示 952.8 防御
    expect(detailText).toContain("防御 952.8")
    expect(wrapper.find("[data-testid='env-boss-sync-target']").exists()).toBe(false)
    expect(wrapper.get("[data-testid='env-boss-auto-link-note']").text()).toContain("自动设为敌方目标")

    // 3) 切到自定义页签：添加后支持原地点击「编辑」修改备注名与数值，不产生重复条目
    await wrapper.get("[data-testid='env-tab-custom']").trigger("click")
    await nextTick()
    await wrapper.get("[data-testid='custom-toggle-note-btn']").trigger("click")
    await nextTick()
    await wrapper.get(".custom-composer-note-row input").setValue("自定义暴伤")
    const numInput = wrapper.get("[data-layout-surface='custom-buff-effect'] input[type='number']")
    await numInput.setValue("25")
    await numInput.trigger("input")
    await buttonByText(wrapper, "添加").trigger("click")
    await nextTick()
    expect(wrapper.findAll(".env-custom-added-card")).toHaveLength(1)
    expect(wrapper.get(".env-custom-added-card").text()).toContain("自定义暴伤")
    expect(wrapper.get("[data-testid='env-tab-custom']").text()).toContain("已添加 1 项")

    await buttonByText(wrapper, "编辑").trigger("click")
    await nextTick()
    await wrapper.get(".custom-composer-note-row input").setValue("自定义暴伤改")
    await buttonByText(wrapper, "保存修改").trigger("click")
    await nextTick()
    expect(wrapper.findAll(".env-custom-added-card")).toHaveLength(1)
    expect(wrapper.get(".env-custom-added-card").text()).toContain("自定义暴伤改")

    await buttonByText(wrapper, "应用选择").trigger("click")
    const applied = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(applied.targetConfig).toBeUndefined()
    expect(applied.selectedBuffIds).toContain(bossBuff.id)
    expect(applied.addedBuffs).toHaveLength(1)
    expect(applied.addedBuffs[0].name.zhCN).toBe("自定义暴伤改")
    wrapper.unmount()
  })
})

describe("Scoped isolation, transactional draft, relay and precision", () => {
  it("isolates character and environment scopes without mounting team DOM or cleaning legacy >2 teammate selections", async () => {
    const legacySelected = ["slot_a.core", "slot_b.core", "slot_c.core", "agent:agent_a.corePassive"]

    const charWrapper = mountModal({
      scope: "character",
      meta: cinemaTeammateMeta(),
      selectedIds: legacySelected,
      buffPickerState: null,
    })
    await openModal(charWrapper)
    expect(charWrapper.find('[data-testid="team-master-rail"]').exists()).toBe(false)
    expect(charWrapper.find('[data-testid="team-slot-pane-0"]').exists()).toBe(false)
    expect(charWrapper.find('[data-testid="team-right-pane"]').exists()).toBe(false)
    expect(charWrapper.find('[data-testid="character-master-rail"]').exists()).toBe(true)

    await buttonByText(charWrapper, "应用选择").trigger("click")
    const charPayload = charWrapper.emitted("apply")?.[0]?.[0] as any
    expect(charPayload.selectedBuffIds).toEqual(expect.arrayContaining(legacySelected))
    expect(charPayload.buffPickerState).toBeNull()

    const envWrapper = mountModal({
      scope: "environment",
      meta: cinemaTeammateMeta(),
      selectedIds: legacySelected,
      buffPickerState: null,
    })
    await openModal(envWrapper)
    expect(envWrapper.find('[data-testid="team-master-rail"]').exists()).toBe(false)
    expect(envWrapper.find('[data-testid="team-slot-pane-0"]').exists()).toBe(false)
    expect(envWrapper.find('[data-testid="team-right-pane"]').exists()).toBe(false)
    expect(envWrapper.find('[data-testid="env-tab-field"]').exists()).toBe(true)

    await buttonByText(envWrapper, "应用选择").trigger("click")
    const envPayload = envWrapper.emitted("apply")?.[0]?.[0] as any
    expect(envPayload.selectedBuffIds).toEqual(expect.arrayContaining(legacySelected))
    expect(envPayload.buffPickerState).toBeNull()
  })

  it("infers scope automatically from allowedCategories and initialTab when scope prop is omitted", async () => {
    const teamInferred = mountModal({
      allowedCategories: ["teammate", "teammateWEngine", "teammateDriveDisc"],
    })
    await openModal(teamInferred)
    expect(teamInferred.find('[data-testid="team-master-rail"]').exists()).toBe(true)
    expect(teamInferred.find(".buff-category-tabs").exists()).toBe(false)

    const envInferred = mountModal({
      allowedCategories: ["field", "boss", "custom"],
      initialTab: "boss",
    })
    await openModal(envInferred)
    expect(envInferred.find('[data-testid="env-tab-boss"]').classes()).toContain("is-active")
    expect(envInferred.find(".buff-category-tabs").exists()).toBe(false)

    const charInferred = mountModal({
      allowedCategories: ["self", "selfWEngine"],
    })
    await openModal(charInferred)
    expect(charInferred.find('[data-testid="character-master-rail"]').exists()).toBe(true)
    expect(charInferred.find(".buff-category-tabs").exists()).toBe(false)
  })

  it("guarantees transactional cancel with zero side effects and retains full draft on async save failure", async () => {
    const save = vi.fn()
      .mockRejectedValueOnce(new Error("网络繁忙，保存失败"))
      .mockResolvedValueOnce(undefined)
    const levelOptions = [10, 12].map(v => ({ label: `Lv.${v}`, value: v }))
    const skillLevelControls = [
      { id: "basic", label: "普通攻击", value: 10, options: levelOptions },
      { id: "special", label: "特殊技", value: 10, options: levelOptions },
    ]
    const wrapper = mountModal({
      scope: "character",
      includeSkillsTab: true,
      skillLevelControls,
      selectedIds: [],
      save,
    })

    // 1) 修改勾选与技能等级后点击取消：零副作用且重开回到原值
    await openModal(wrapper)
    await wrapper.get(".buff-row-toggle").trigger("click")
    await wrapper.get('[data-testid="skill-level-preset-max"]').trigger("click")
    await nextTick()
    expect(wrapper.text()).toContain("有未保存修改")
    await buttonByText(wrapper, "取消").trigger("click")
    expect(save).not.toHaveBeenCalled()
    expect(wrapper.emitted("update:show")?.at(-1)).toEqual([false])

    // 2) 重开后恢复原始状态，再次修改并提交 -> 首次抛错保留草稿与错误横幅 -> 重试成功才关闭
    await wrapper.setProps({ show: false })
    await openModal(wrapper)
    expect(wrapper.get(".buff-row").classes()).not.toContain("is-selected")
    expect(wrapper.text()).toContain("应用前不会改动当前方案")

    await wrapper.get(".buff-row-toggle").trigger("click")
    await wrapper.get('[data-testid="skill-level-preset-max"]').trigger("click")
    await nextTick()

    await buttonByText(wrapper, "应用选择").trigger("click")
    await flushPromises()
    expect(save).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[role="alert"]').text()).toBe("网络繁忙，保存失败")
    expect(wrapper.get(".buff-row").classes()).toContain("is-selected")
    expect(wrapper.emitted("update:show")).toHaveLength(1) // 仍是上次取消时的记录，本次未关闭

    await buttonByText(wrapper, "应用选择").trigger("click")
    await flushPromises()
    expect(save).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1]![0]).toMatchObject({
      selectedBuffIds: ["agent:agent_a.corePassive"],
      skillLevels: { basic: 12, special: 12 },
    })
    expect(wrapper.emitted("update:show")?.at(-1)).toEqual([false])
  })

  it("handles advanceNext relay cleanly for clean draft, failed save, and successful retry", async () => {
    const save = vi.fn()
    const advanceNext = vi.fn()
    const wrapper = mountModal({
      scope: "environment",
      nextStepLabel: "去技能循环",
      advanceNext,
      save,
    })

    // 无改动点击接力：直接关闭并调用 advanceNext，不触发多余 save
    await openFieldTab(wrapper)
    const relayBtn = () => wrapper.get('[data-testid="buff-picker-advance-next"]')
    expect(relayBtn().text()).toBe("去技能循环 →")
    await relayBtn().trigger("click")
    await flushPromises()
    expect(save).not.toHaveBeenCalled()
    expect(advanceNext).toHaveBeenCalledTimes(1)
    expect(wrapper.emitted("update:show")?.at(-1)).toEqual([false])

    // 有改动且保存失败：留在当前步、保留草稿、不调用 advanceNext
    await wrapper.setProps({ show: false })
    await openFieldTab(wrapper)
    await envOptionByText(wrapper, "极锋").trigger("click")
    await nextTick()
    expect(relayBtn().text()).toBe("保存并去技能循环 →")

    save.mockRejectedValueOnce(new Error("持久化异常"))
    await relayBtn().trigger("click")
    await flushPromises()
    expect(save).toHaveBeenCalledTimes(1)
    expect(advanceNext).toHaveBeenCalledTimes(1)
    expect(wrapper.get('[role="alert"]').text()).toBe("持久化异常")
    expect(wrapper.find('[data-testid="env-pinned-selection"]').text()).toContain("极锋")

    // 重试成功后保存关闭并调用 advanceNext
    save.mockResolvedValueOnce(undefined)
    await relayBtn().trigger("click")
    await flushPromises()
    expect(save).toHaveBeenCalledTimes(2)
    expect(advanceNext).toHaveBeenCalledTimes(2)
    expect(save.mock.calls[1]![0].selectedBuffIds).toContain("field.critical_assault.v3_2.p2.jifeng")
  })

  it("preserves decimal precision for percentage coverage roundtrip (12.5% <-> 0.125 and 0% <-> 0) across scopes", async () => {
    // 1) 角色作用域 12.5% -> 0.125 -> 重开显示 12.5 -> 改 0% -> 0 -> 重开显示 0
    const charWrapper = mountModal({
      scope: "character",
      selectedIds: ["agent:agent_a.corePassive"],
      runtimeInputs: {
        "agent:agent_a.corePassive": { effects: { atk: { coverage: 0.125 } } },
      },
    })
    await openModal(charWrapper)
    const charCov = () => charWrapper.get(".rule-coverage-control input")
    expect((charCov().element as HTMLInputElement).value).toBe("12.5")
    await charCov().setValue("0")
    await buttonByText(charWrapper, "应用选择").trigger("click")
    const charZero = charWrapper.emitted("apply")?.[0]?.[0] as any
    expect(charZero.runtimeInputs["agent:agent_a.corePassive"].effects.atk.coverage).toBe(0)

    await charWrapper.setProps({ show: false, runtimeInputs: charZero.runtimeInputs })
    await openModal(charWrapper)
    expect((charCov().element as HTMLInputElement).value).toBe("0")
    await charCov().setValue("12.5")
    await buttonByText(charWrapper, "应用选择").trigger("click")
    const charDecimal = charWrapper.emitted("apply")?.[1]?.[0] as any
    expect(charDecimal.runtimeInputs["agent:agent_a.corePassive"].effects.atk.coverage).toBe(0.125)

    // 2) 环境作用域 12.5% <-> 0.125 与 0% <-> 0
    const cuixinId = "field.critical_assault.v3_1.p1.cuixin"
    const cuixinBuffs = fieldBuffs.filter(buff => buff.id === cuixinId)
    const envWrapper = mountModal({
      scope: "environment",
      buffs: cuixinBuffs,
      selectedIds: [cuixinId],
      runtimeInputs: {
        [cuixinId]: { effects: { "field-critical-cuixin": { enabled: true, coverage: 0.125 } } },
      },
    })
    await openFieldTab(envWrapper)
    const envCov = envWrapper.get(".rule-coverage-control input")
    expect((envCov.element as HTMLInputElement).value).toBe("12.5")
    await envCov.setValue("0")
    await buttonByText(envWrapper, "应用选择").trigger("click")
    const envPayload = envWrapper.emitted("apply")?.[0]?.[0] as any
    expect(envPayload.runtimeInputs[cuixinId].effects["field-critical-cuixin"].coverage).toBe(0)
  })

  it("syncs Escape close-on-esc priority cleanly with active overlays inside TeamBuffModalPanel", async () => {
    const wrapper = mountModal({
      scope: "team",
      meta: cinemaTeammateMeta(),
      buffPickerState: teammateSlotState("slot_a"),
    })
    await openTeammateTab(wrapper)

    // 常态无浮层：允许 Esc 关闭弹窗
    expect(wrapper.get('[role="dialog"]').attributes("data-close-on-esc")).toBe("true")

    // 打开音擎下拉：阻塞外层 Esc，交由下拉优先处理
    await wrapper.get('[data-testid="team-wengine-dropdown-trigger"]').trigger("click")
    await nextTick()
    expect(wrapper.get('[role="dialog"]').attributes("data-close-on-esc")).toBe("false")

    // Esc 关闭音擎下拉后恢复外层 Esc
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", cancelable: true }))
    await nextTick()
    expect(wrapper.find('[data-testid="team-wengine-dropdown-panel"]').exists()).toBe(false)
    expect(wrapper.get('[role="dialog"]').attributes("data-close-on-esc")).toBe("true")

    // 非空队点击「切换」进入换人态：阻塞外层 Esc，点击「返回增益」取消换人后恢复
    await wrapper.get('[data-testid="team-switch-slot-0"]').trigger("click")
    await nextTick()
    expect(wrapper.get('[role="dialog"]').attributes("data-close-on-esc")).toBe("false")
    await wrapper.get('[data-testid="teammate-picker-back"]').trigger("click")
    await nextTick()
    expect(wrapper.get('[role="dialog"]').attributes("data-close-on-esc")).toBe("true")
  })

  it("preserves decimal precision for team shared W-Engine and 4pc Drive Disc coverage roundtrips", async () => {
    const covEngine = {
      id: "precision_engine",
      name: { zhCN: "精度音擎" },
      specialty: "support",
      modification: { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
      effect: {
        teamBuff: {
          scope: "inCombat",
          effects: [{ id: "precision-engine-atk", type: "fixed", stat: "atkFlat", value: 120, coverage: { default: 1, min: 0, max: 1, step: 0.05 } }],
        },
      },
    }
    const teamDiscSet = {
      id: "precision_disc",
      name: { zhCN: "精度四件套" },
      fourPiece: {
        effectText: { zhCN: "四件套全队增伤" },
        teamBuff: {
          scope: "inCombat",
          effects: [{ id: "precision-disc-dmg", type: "fixed", stat: "dmgBonus", value: 18, coverage: { default: 1, min: 0, max: 1, step: 0.05 } }],
        },
      },
    }
    const wEngineId = "wEngine:precision_engine.team"
    const discId = "teammateDriveDisc4pc:precision_disc"
    const wrapper = mountModal({
      scope: "team",
      meta: { ...meta, wEngines: [...meta.wEngines, covEngine] },
      driveDiscSets: [teamDiscSet],
      selectedIds: [wEngineId, discId],
      addedBuffs: [{ id: wEngineId, sourceCategory: "wEngine", sourceKind: "wEngineTeam", wEngineModificationLevel: 2 }],
      runtimeInputs: {
        [wEngineId]: { effects: { "precision-engine-atk": { coverage: 0.125 } } },
        [discId]: { effects: { "precision-disc-dmg": { coverage: 0 } } },
      },
    })
    await openTeammateTab(wrapper)

    const wengineCov = wrapper.get(`[data-buff-id="${wEngineId}"] .rule-coverage-control input`)
    const discCov = wrapper.get(`[data-buff-id="${discId}"] .rule-coverage-control input`)
    expect((wengineCov.element as HTMLInputElement).value).toBe("12.5")
    expect((discCov.element as HTMLInputElement).value).toBe("0")

    await wengineCov.setValue("0")
    await discCov.setValue("12.5")
    await buttonByText(wrapper, "应用选择").trigger("click")

    const payload = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(payload.runtimeInputs[wEngineId].effects["precision-engine-atk"].coverage).toBe(0)
    expect(payload.runtimeInputs[discId].effects["precision-disc-dmg"].coverage).toBe(0.125)
  })

  it("blocks duplicate submissions and cancel while an async save is in flight", async () => {
    let resolveSave!: () => void
    const save = vi.fn(() => new Promise<void>(resolve => { resolveSave = resolve }))
    const advanceNext = vi.fn()
    const wrapper = mountModal({
      scope: "character",
      save,
      nextStepLabel: "去配队",
      advanceNext,
    })
    await openModal(wrapper)
    await wrapper.get(".buff-row-toggle").trigger("click")
    await nextTick()

    const applyBtn = buttonByText(wrapper, "应用选择")
    const cancelBtn = buttonByText(wrapper, "取消")
    const relayBtn = wrapper.get('[data-testid="buff-picker-advance-next"]')

    await applyBtn.trigger("click")
    await applyBtn.trigger("click")
    await cancelBtn.trigger("click")
    await relayBtn.trigger("click")
    expect(save).toHaveBeenCalledTimes(1)
    expect(advanceNext).not.toHaveBeenCalled()
    expect(wrapper.emitted("update:show")).toBeUndefined()

    resolveSave()
    await flushPromises()
    expect(wrapper.emitted("update:show")).toEqual([[false]])
  })

  it("strips raw decimal coverage suffixes on stacked+coverage rules across character and environment/Boss buffs", async () => {
    const stackedAllBuff = {
      id: "agent:test_char.skill.stacked_cov",
      name: { zhCN: "叠层增伤测试" },
      sourceCategory: "agent",
      sourceType: "self",
      sourceKind: "self",
      scope: "inCombat",
      effects: [
        {
          id: "stack-dmg",
          type: "stacked",
          stat: "dmgBonus",
          valuePerStack: 10,
          maxStacks: 2,
          defaultStacks: 2,
          coverage: { default: 0.5, min: 0, max: 1, step: 0.1 },
        },
      ],
    }
    const stackedMixedBuff = {
      id: "agent:test_char.skill.mixed_cov",
      name: { zhCN: "混合叠层测试" },
      sourceCategory: "agent",
      sourceType: "self",
      sourceKind: "self",
      scope: "inCombat",
      effects: [
        {
          id: "fixed-atk",
          type: "fixed",
          stat: "atkPct",
          value: 12,
          coverage: { default: 0.8, min: 0, max: 1, step: 0.1 },
        },
        {
          id: "stack-crit",
          type: "stacked",
          stat: "critDmg",
          valuePerStack: 6,
          maxStacks: 2,
          defaultStacks: 2,
          coverage: { default: 0.5, min: 0, max: 1, step: 0.1 },
        },
      ],
    }
    const fieldStackedBuff = {
      id: "field.stacked_cov_test",
      name: { zhCN: "叠层场地测试" },
      sourceCategory: "field",
      sourceType: "field",
      sourceKind: "field",
      scope: "inCombat",
      gameVersion: "3.4",
      modeId: "critical_assault",
      phaseNo: 1,
      effects: [
        {
          id: "field-stack-dmg",
          type: "stacked",
          stat: "dmgBonus",
          valuePerStack: 15,
          maxStacks: 2,
          defaultStacks: 2,
          coverage: { default: 0.5, min: 0, max: 1, step: 0.1 },
        },
      ],
    }

    const charWrapper = mountModal({
      scope: "character",
      allowedCategories: ["self", "selfWEngine"],
      buffs: [stackedAllBuff, stackedMixedBuff],
      selectedIds: [stackedAllBuff.id, stackedMixedBuff.id],
    })
    await openModal(charWrapper)
    const allRowText = charWrapper.get(`[data-buff-id="${stackedAllBuff.id}"] .buff-effect-lines`).text()
    expect(allRowText).not.toContain("覆盖率 0.5")
    expect(allRowText).not.toContain("2/2 层")

    const mixedRowText = charWrapper.get(`[data-buff-id="${stackedMixedBuff.id}"] .buff-effect-lines`).text()
    expect(mixedRowText).toContain("（2/2 层）")
    expect(mixedRowText).not.toContain("覆盖率 0.5")
    expect(mixedRowText).not.toContain("覆盖率 0.8")
    charWrapper.unmount()

    const envWrapper = mountModal({
      scope: "environment",
      allowedCategories: ["field", "boss", "custom"],
      initialTab: "field",
      buffs: [fieldStackedBuff],
      selectedIds: [fieldStackedBuff.id],
    })
    await openModal(envWrapper)
    const envDetailText = envWrapper.get('[data-testid="env-detail-pane"] .env-rule-list').text()
    expect(envDetailText).not.toContain("覆盖率 0.5")
    expect(envDetailText).not.toContain("2/2 层")
    envWrapper.unmount()
  })

  it("preserves coverage when inline-editing a single-rule custom buff and hides edit button for multi-rule legacy custom buffs", async () => {
    const singleCoverageCustom = {
      id: "custom-single-cov",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "带覆盖率单条自定义" },
      coverage: { default: 0.6, min: 0, max: 1, step: 0.1 },
      stats: [],
      effects: [
        {
          id: "legacy-eff-1",
          type: "fixed",
          stat: "dmgBonus",
          label: "通用增伤%",
          value: 20,
          mode: "flat",
          target: { kind: "default" },
          coverage: { default: 0.6, min: 0, max: 1, step: 0.1 },
        },
      ],
    }
    const multiRuleCustom = {
      id: "custom-multi-legacy",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "存量多条自定义" },
      stats: [
        { id: "s-1", label: "攻击力%", stat: "atkPct", value: 15, mode: "flat", basis: "outOfCombatAtk" },
        { id: "s-2", label: "暴击伤害%", stat: "critDmg", value: 30, mode: "flat", basis: null },
      ],
      effects: [],
    }
    const wrapper = mountModal({
      scope: "environment",
      allowedCategories: ["field", "boss", "custom"],
      initialTab: "custom",
      addedBuffs: [singleCoverageCustom, multiRuleCustom],
      runtimeInputs: {
        [singleCoverageCustom.id]: { effects: { "legacy-eff-1": { coverage: 0.7 } } },
      },
    })
    await openModal(wrapper)

    const multiCard = wrapper.get(`[data-buff-id="${multiRuleCustom.id}"]`)
    const multiButtons = multiCard.findAll("button").map(btn => btn.text().trim())
    expect(multiButtons).not.toContain("编辑")
    expect(multiButtons).toContain("移除")

    const singleCard = wrapper.get(`[data-buff-id="${singleCoverageCustom.id}"]`)
    const editBtn = singleCard.findAll("button").find(btn => btn.text().trim() === "编辑")!
    expect(editBtn).toBeTruthy()
    await editBtn.trigger("click")
    await nextTick()

    await wrapper.get(".custom-composer-note-row input").setValue("带覆盖率单条自定义改")
    const numInput = wrapper.get("[data-layout-surface='custom-buff-effect'] input[type='number']")
    await numInput.setValue("35")
    await numInput.trigger("input")
    await buttonByText(wrapper, "保存修改").trigger("click")
    await nextTick()

    const updatedSingleCard = wrapper.get(`[data-buff-id="${singleCoverageCustom.id}"]`)
    expect(updatedSingleCard.text()).toContain("覆盖率 70%")

    await buttonByText(wrapper, "应用选择").trigger("click")
    const applied = wrapper.emitted("apply")?.[0]?.[0] as any
    const savedSingle = applied.addedBuffs.find((item: any) => item.id === singleCoverageCustom.id)
    expect(savedSingle.name.zhCN).toBe("带覆盖率单条自定义改")
    const savedRule = savedSingle.stats[0] ?? savedSingle.effects[0]
    expect(savedRule.coverage).toEqual(expect.objectContaining({ default: 0.7, min: 0, max: 1 }))
    expect(savedRule.id).toBe("legacy-eff-1")
    expect(applied.addedBuffs.find((item: any) => item.id === multiRuleCustom.id)?.stats).toHaveLength(2)
    wrapper.unmount()
  })

  it("supports desktop attribute grid, alias search, 3x3 panel matrix, inline value editing, all-moves retention, 0% coverage, enable/disable toggle, legacy safety, and uncommitted draft guard", async () => {
    const legacyHidden = {
      id: "custom-legacy-hidden",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "旧版火暴伤" },
      stats: [{ id: "h-1", label: "火属性伤害暴击伤害%", stat: "fireCritDmg", value: 25, mode: "flat", basis: null }],
      effects: [],
    }
    const legacyFullRes = {
      id: "custom-legacy-res",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "旧版火减抗" },
      stats: [{ id: "r-old", label: "火减抗%", stat: "enemyResReduction", value: 15, mode: "flat", basis: null }],
      effects: [],
    }
    const wrapper = mountModal({
      scope: "environment",
      allowedCategories: ["field", "boss", "custom"],
      initialTab: "custom",
      addedBuffs: [legacyHidden, legacyFullRes],
    })
    await openModal(wrapper)

    // 1. Legacy hidden stat is read-only and legacy full res shows honest scope note
    const hiddenCard = wrapper.get(`[data-buff-id="${legacyHidden.id}"]`)
    expect(hiddenCard.text()).toContain("旧版属性（只读）")
    expect(hiddenCard.findAll("button").map(b => b.text().trim())).not.toContain("编辑")
    expect(hiddenCard.find("[data-testid='custom-inline-value-btn']").exists()).toBe(false)

    const legacyResCard = wrapper.get(`[data-buff-id="${legacyFullRes.id}"]`)
    expect(legacyResCard.text()).toContain("全属性减抗%")
    expect(legacyResCard.text()).toContain("实际按全属性生效")

    // 2. Alias search: "爆伤" / "暴伤" finds 暴击伤害% instead of only 锐暴伤害; Panel category renders 3x3 matrix
    const attrSearch = wrapper.get('[data-testid="custom-attr-search"]')
    await attrSearch.setValue("爆伤")
    await nextTick()
    expect(wrapper.findAll(".custom-attr-tile").map(t => t.text().trim())).toContain("暴击伤害%")
    await attrSearch.setValue("")
    await nextTick()

    await wrapper.get('[data-testid="custom-cat-panel"]').trigger("click")
    await nextTick()
    expect(wrapper.find('[data-testid="custom-panel-matrix"]').exists()).toBe(true)

    // Pick 固定防御力 from matrix, enter 300 with 0% coverage (no manual name -> auto-named without duplicate text)
    await wrapper.get('[data-option-id="defFlat"]').trigger("click")
    await nextTick()
    const inputs = wrapper.findAll("[data-layout-surface='custom-buff-effect'] input[type='number']")
    expect(inputs.length).toBe(2)
    await inputs[0]!.setValue("300")
    await inputs[1]!.setValue("0")
    await buttonByText(wrapper, "添加").trigger("click")
    await nextTick()

    // Inline value edit directly on the right-hand card: 300 -> 450
    const defCard = wrapper.findAll(".env-custom-added-card").find(card => card.text().includes("固定防御力"))!
    expect(defCard).toBeTruthy()
    await defCard.get("[data-testid='custom-inline-value-btn']").trigger("click")
    await nextTick()
    const inlineInput = defCard.get("[data-testid='custom-inline-value-editor'] input")
    await inlineInput.setValue("450")
    await inlineInput.trigger("blur")
    await nextTick()
    expect(defCard.text()).toContain("+450")

    // 3. Specific "all moves" stays selected without jumping back, scope summary collapses cleanly, and repeat click keeps option
    await buttonByText(wrapper, "指定角色招式").trigger("click")
    await nextTick()
    const moveSelect = selectByLabel(wrapper, "招式")
    await moveSelect.setValue("")
    await nextTick()
    expect((moveSelect.element as HTMLSelectElement).value).toBe("")
    expect(wrapper.findAll("label").some(l => l.text().includes("倍率行"))).toBe(false)
    expect(wrapper.get("[data-testid='custom-specific-scope-box']").text()).toContain("普通攻击全部招式")

    await wrapper.get('[data-option-id="enemyDefIgnore"]').trigger("click")
    await buttonByText(wrapper, "指定角色招式").trigger("click")
    await nextTick()
    expect(wrapper.get(".custom-composer-selected").text()).toContain("无视防御率%")

    await wrapper.get("[data-testid='custom-toggle-note-btn']").trigger("click")
    await nextTick()
    await wrapper.get(".custom-composer-note-row input").setValue("全部普攻无视防御")
    const skillInputs = wrapper.findAll("[data-layout-surface='custom-buff-effect'] input[type='number']")
    await skillInputs[0]!.setValue("20")
    await skillInputs[1]!.setValue("80")
    await buttonByText(wrapper, "添加").trigger("click")
    await nextTick()

    // Continuous add keeps targetKind === specific and moveId === ""
    expect(wrapper.get("[data-testid='custom-specific-scope-box']").text()).toContain("普通攻击全部招式")

    // 4. Disable one buff independently via checkbox; list shows scope + coverage
    const hiddenCheckbox = hiddenCard.find("input[type='checkbox']")
    await hiddenCheckbox.setValue(false)
    await nextTick()
    expect(wrapper.get("[data-testid='env-custom-list-pane']").text()).toContain("已添加 4 项 · 启用 3 项")
    expect(wrapper.get("[data-testid='env-custom-list-pane']").text()).toContain("普通攻击全部招式")
    expect(wrapper.get("[data-testid='env-custom-list-pane']").text()).toContain("覆盖率 80%")
    expect(wrapper.get("[data-testid='env-custom-list-pane']").text()).toContain("覆盖率 0%")

    // 5. Uncommitted draft guard intercepts footer "应用选择" and supports "放弃并应用"
    const draftInputs = wrapper.findAll("[data-layout-surface='custom-buff-effect'] input[type='number']")
    await draftInputs[0]!.setValue("99")
    await buttonByText(wrapper, "应用选择").trigger("click")
    await nextTick()
    expect(wrapper.emitted("apply")).toBeFalsy()
    expect(wrapper.find("[data-testid='env-custom-draft-guard']").exists()).toBe(true)

    await buttonByText(wrapper, "放弃并应用").trigger("click")
    await nextTick()
    const applied = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(applied).toBeTruthy()
    expect(applied.addedBuffs).toHaveLength(4)
    expect(applied.addedBuffs.find((b: any) => b.id === legacyHidden.id)?.enabled).toBe(false)
    const zeroCov = applied.addedBuffs.find((b: any) => b.stats?.[0]?.stat === "defFlat")
    expect(zeroCov.stats[0]).toEqual(expect.objectContaining({
      stat: "defFlat",
      value: 450,
      coverage: expect.objectContaining({ default: 0 }),
    }))
    const allMovesBuff = applied.addedBuffs.find((b: any) => b.name?.zhCN === "全部普攻无视防御")
    expect(allMovesBuff.effects[0]).toEqual(expect.objectContaining({
      stat: "enemyDefIgnore",
      value: 20,
      coverage: expect.objectContaining({ default: 0.8 }),
    }))
    expect(allMovesBuff.effects[0].target.skillTargets[0]).not.toHaveProperty("moveId")
    wrapper.unmount()
  })

  it("enforces field-level legacy coverage parity, edit-switch draft guard, bound-element stability, invalid category read-only, unit clearing, and legacy damageModifier formatting", async () => {
    const legacyMergedZero = {
      id: "custom-merged-zero",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "旧零覆盖防" },
      stats: [{
        id: "r",
        stat: "defFlat",
        label: "固定防御力",
        value: 300,
        mode: "flat",
        coverage: { default: 0.5, min: 0, max: 1, step: 0.05 },
      }],
      effects: [],
      runtime: { effects: { r: { coverage: 0 } } },
    }
    const legacyUndeclaredCov = {
      id: "custom-undeclared-cov",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "无声明防御" },
      stats: [{ id: "u1", stat: "defFlat", label: "固定防御力", value: 300, mode: "flat" }],
      effects: [],
    }
    const legacyRemovedCategory = {
      id: "custom-removed-cat",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "失效目录招式" },
      stats: [],
      effects: [{
        id: "rc1",
        type: "fixed",
        stat: "dmgBonus",
        label: "技能目标伤害加成%",
        value: 18,
        mode: "flat",
        target: {
          kind: "skill",
          skillTargets: [{ kind: "specific", agentSkillId: "agent-a", categoryId: "removed_cat", skillType: "basic" }],
        },
      }],
    }
    const boundIceRes = {
      id: "custom-bound-ice",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "固化冰减抗" },
      stats: [{ id: "bi1", stat: "enemyIceResReduction", label: "冰属性减抗%", value: 16, mode: "flat" }],
      effects: [],
    }
    const legacyDamageModifier = {
      id: "custom-legacy-dm",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "自定义 Buff" },
      stats: [],
      effects: [{
        id: "dm1",
        type: "damageModifier",
        kind: "finalDmgBonus",
        value: 0.2,
        valueUnit: "decimal",
        appliesTo: { skillTargets: [{ kind: "skillType", skillType: "basic" }] },
      }],
    }

    const wrapper = mountModal({
      scope: "environment",
      initialTab: "custom",
      allowedCategories: ["field", "boss", "custom"],
      damageElement: "fire",
      addedBuffs: [legacyMergedZero, legacyUndeclaredCov, legacyRemovedCategory, boundIceRes, legacyDamageModifier],
      runtimeInputs: {
        "custom-merged-zero": { effects: { r: { enabled: true } } },
        "custom-undeclared-cov": { coverage: 0 },
      },
      meta: {
        agents: [{ id: "agent-a", name: { zhCN: "测试角色" } }],
        agentSkills: [
          {
            id: "agent-a",
            agentId: "agent-a",
            name: { zhCN: "测试角色技能倍率" },
            categories: [
              {
                id: "basic",
                name: { zhCN: "普通攻击" },
                moves: [
                  { id: "move-1", name: { zhCN: "普通攻击：第一段" }, skillType: "basic", rows: [{ id: "row-1", label: "伤害倍率" }] },
                ],
              },
            ],
          },
        ],
        driveDiscSets: [],
      },
    })
    await openModal(wrapper)

    // 1. Field-level coverage parity & undeclared coverage ignored
    const mergedCard = wrapper.findAll(".env-custom-added-card").find(card => card.text().includes("旧零覆盖防"))!
    expect(mergedCard.text()).toContain("覆盖率 0%")
    const undeclaredCard = wrapper.findAll(".env-custom-added-card").find(card => card.text().includes("无声明防御"))!
    expect(undeclaredCard.text()).not.toContain("覆盖率 0%")

    // 2. Explicit invalid categoryId must be read-only ("原招式目标已失效")
    const removedCatCard = wrapper.findAll(".env-custom-added-card").find(card => card.text().includes("失效目录招式"))!
    expect(removedCatCard.text()).toContain("原招式目标已失效")
    expect(removedCatCard.findAll("button").some(btn => btn.text() === "编辑")).toBe(false)

    // 3. Legacy damageModifier decimal -> +20%, fallback title & appliesTo scope
    const dmCard = wrapper.findAll(".env-custom-added-card").find(card => card.text().includes("最终伤害提升"))!
    expect(dmCard.text()).toContain("+20%")
    expect(dmCard.text()).toContain("普通攻击")
    expect(dmCard.text()).not.toContain("+0.2%")

    // 4. Switching target kind from flat (defFlat 300) to pct (specific skill dmgBonus%) clears incompatible value
    await wrapper.get('[data-option-id="defFlat"]').trigger("click")
    await nextTick()
    const composerInputs = () => wrapper.findAll("[data-layout-surface='custom-buff-effect'] input[type='number']")
    await composerInputs()[0]!.setValue("300")
    await nextTick()
    await buttonByText(wrapper, "指定角色招式").trigger("click")
    await nextTick()
    expect((composerInputs()[0]!.element as HTMLInputElement).value).toBe("")
    await buttonByText(wrapper, "常规属性 / 全局效果").trigger("click")
    await nextTick()

    // 5. Unsaved left draft triggers edit-switch guard instead of silent overwrite
    await wrapper.get('[data-option-id="critRate"]').trigger("click")
    await nextTick()
    await composerInputs()[0]!.setValue("21")
    await nextTick()
    const iceCard = wrapper.findAll(".env-custom-added-card").find(card => card.text().includes("固化冰减抗"))!
    await iceCard.findAll("button").find(btn => btn.text() === "编辑")!.trigger("click")
    await nextTick()
    expect(wrapper.find("[data-testid='env-custom-edit-switch-guard']").exists()).toBe(true)
    await buttonByText(wrapper, "继续当前编辑").trigger("click")
    await nextTick()
    expect((composerInputs()[0]!.element as HTMLInputElement).value).toBe("21")

    // Confirm discarding draft switches to bound ice RES reduction; re-clicking active tile keeps ice (not fire)
    await iceCard.findAll("button").find(btn => btn.text() === "编辑")!.trigger("click")
    await nextTick()
    await buttonByText(wrapper, "放弃草稿并切换").trigger("click")
    await nextTick()
    expect(wrapper.get(".custom-composer-selected").text()).toContain("冰属性减抗%")
    // While editing iceCard on the left, right-pane inline value edit button is disabled for that card
    expect(iceCard.find("[data-testid='custom-inline-value-btn']").exists()).toBe(false)
    // Re-clicking already-active currentResReduction tile preserves bound ice element
    await wrapper.get('[data-option-id="currentResReduction"]').trigger("click")
    await nextTick()
    expect(wrapper.get(".custom-composer-selected").text()).toContain("冰属性减抗%")

    // Cancel edit & apply: merged legacy 0% coverage must be preserved in emitted runtimeInputs
    await buttonByText(wrapper, "取消编辑").trigger("click")
    await nextTick()
    await buttonByText(wrapper, "应用选择").trigger("click")
    await nextTick()
    const applied = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(applied.runtimeInputs["custom-merged-zero"].effects.r.coverage).toBe(0)
    expect(applied.runtimeInputs["custom-undeclared-cov"]?.effects?.u1?.coverage).toBeUndefined()
    wrapper.unmount()
  })

  it("wraps CharacterBuffModalPanel inside an outer ui-layout-scope so container query matches .is-character-layout", async () => {
    const wrapper = mountModal({
      scope: "character",
      allowedCategories: ["self", "selfWEngine"],
    })
    await openModal(wrapper)
    const scopeRoot = wrapper.get(".buff-char-scope.ui-layout-scope")
    const layoutChild = scopeRoot.get(".buff-picker-layout.is-character-layout")
    expect(layoutChild.classes()).not.toContain("ui-layout-scope")
    wrapper.unmount()
  })

  function zhaoTeamMeta() {
    return {
      agents: [
        { id: "yixuan", name: { zhCN: "仪玄" }, attribute: "ether", specialty: "rupture", combatBuffs: {} },
        { id: "evelyn_chevalier", name: { zhCN: "伊芙琳" }, attribute: "fire", specialty: "attack", combatBuffs: {} },
      ],
      wEngines: [],
      driveDiscSets: [],
      teammateCombatBuffGroups: [
        {
          id: "zhao",
          name: { zhCN: "照" },
          attribute: "ice",
          specialty: "defense",
          buffs: [
            {
              id: "buff_7a09645b2f",
              source: { zhCN: "核心被动" },
              description: { zhCN: "涌泉 5% 生命 + 1000 攻击" },
              scope: "inCombat",
              effects: [
                { id: "effect_2b727bb5b2", type: "fixed", stat: "hpPct", mode: "pct", basis: "outOfCombatHp", value: 5 },
                { id: "effect_0400b55f89", type: "fixed", stat: "atkFlat", mode: "flat", value: 1000 },
              ],
            },
            {
              id: "zhao.additional.cohesion",
              source: { zhCN: "额外能力：凝聚力" },
              description: { zhCN: "队伍中存在[强攻]、[异常]或[支援]角色时触发：照处于任意以太帷幕中全队增伤。" },
              conditionLabel: { zhCN: "队伍含强攻/异常/支援，且照处于任意以太帷幕" },
              scope: "inCombat",
              effects: [
                {
                  id: "effect_zhao_hp_to_dmg",
                  type: "formula",
                  stat: "dmgBonus",
                  mode: "flat",
                  source: { variable: "x", label: { zhCN: "照的初始最大生命值" }, defaultValue: 27000, min: 15000, max: 27000 },
                  formula: { expression: "clamp(floor((x - 15000) / 400) + 10, 10, 40)", valueUnit: "storedPercent" },
                },
              ],
            },
          ],
        },
        {
          id: "nicole",
          name: { zhCN: "妮可" },
          attribute: "ether",
          specialty: "support",
          buffs: [
            {
              id: "nicole.core_def_reduction",
              source: { zhCN: "核心被动" },
              description: { zhCN: "减防 40%" },
              scope: "inCombat",
              effects: [{ id: "nicole_core_def_reduction", type: "fixed", stat: "enemyDefReduction", mode: "flat", value: 40 }],
            },
          ],
        },
        {
          id: "pan_yinhu",
          name: { zhCN: "潘引壶" },
          attribute: "physical",
          specialty: "defense",
          buffs: [
            {
              id: "pan_yinhu.core",
              source: { zhCN: "核心被动" },
              description: { zhCN: "固定贯穿力" },
              scope: "inCombat",
              effects: [{ id: "pan_sheer", type: "fixed", stat: "sheerForceFlat", mode: "flat", value: 360 }],
            },
          ],
        },
      ],
      combatBuffs: [],
    }
  }

  async function openZhaoTeam(overrides: Record<string, unknown> = {}) {
    const wrapper = mountModal({
      scope: "team",
      agentId: "yixuan",
      meta: zhaoTeamMeta(),
      buffPickerState: { origin: "adminDefault", teammateSlots: [null, null] },
      ...overrides,
    })
    await openTeammateTab(wrapper)
    return wrapper
  }

  const importedZhaoSources = {
    ownerId: "default",
    uid: "10001",
    configs: {},
    loadouts: [],
    discs: [],
    history: {
      zhao: { agentId: "zhao", uid: "10001", completeness: "full", snapshot: { coreSkillLevel: 6, cinemaLevel: 0 } },
      nicole: { agentId: "nicole", uid: "10001", completeness: "full", snapshot: { coreSkillLevel: 6, cinemaLevel: 0 } },
    },
  }

  it("updates Cohesion when a support joins or leaves and allows manual activation", async () => {
    const wrapper = await openZhaoTeam()
    await pickTeammateInSlot(wrapper, 0, "zhao")
    expect(selectedRow(wrapper, "照 | 核心被动")).toBe(true)
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(false)

    // Add Support in slot 1 -> Cohesion auto-enables
    await pickTeammateInSlot(wrapper, 1, "nicole")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(true)

    // Swap Support in slot 1 to Defense -> condition no longer met, Cohesion auto-disables
    await pickTeammateInSlot(wrapper, 1, "pan_yinhu")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(false)

    // User can still toggle Cohesion on independently (snapshot interaction)
    await buffRowByText(wrapper, "照 | 额外能力：凝聚力").find(".buff-row-toggle").trigger("click")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(true)
  })

  it("removes Cohesion but keeps the core when clearing the first slot", async () => {
    const wrapper = await openZhaoTeam({
      selectedIds: ["nicole.core_def_reduction"],
      buffPickerState: { origin: "adminDefault", teammateSlots: [{ teammateId: "nicole", cinemaLevel: 0 }, null] },
    })
    await pickTeammateInSlot(wrapper, 1, "zhao")
    expect(selectedRow(wrapper, "照 | 核心被动")).toBe(true)
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(true)

    await pickTeammateInSlot(wrapper, 0, null)
    await wrapper.get('[data-testid="team-nav-slot-1"]').trigger("click")
    expect(selectedRow(wrapper, "照 | 核心被动")).toBe(true)
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(false)
    await buttonByText(wrapper, "应用选择").trigger("click")
    const afterClearApply = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(afterClearApply.buffPickerState.teammateSlots[0]).toBeNull()
    expect(afterClearApply.selectedBuffIds).toContain("buff_7a09645b2f")
    expect(afterClearApply.selectedBuffIds).not.toContain("zhao.additional.cohesion")
  })

  it("keeps a manual Cohesion opt-out through teammate changes", async () => {
    const wrapper = await openZhaoTeam({
      selectedIds: ["buff_7a09645b2f", "zhao.additional.cohesion", "nicole.core_def_reduction"],
      buffPickerState: {
        origin: "adminDefault",
        teammateSlots: [{ teammateId: "zhao", cinemaLevel: 0 }, { teammateId: "nicole", cinemaLevel: 0 }],
      },
    })
    await buffRowByText(wrapper, "照 | 额外能力：凝聚力").find(".buff-row-toggle").trigger("click")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(false)
    // Swap slot 1 to Defense then back to Support -> manual opt-out stays respected
    await pickTeammateInSlot(wrapper, 1, "pan_yinhu")
    await pickTeammateInSlot(wrapper, 1, "nicole")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(false)
  })

  it("enables Cohesion for an attack main agent", async () => {
    const wrapper = await openZhaoTeam({ agentId: "evelyn_chevalier" })
    await pickTeammateInSlot(wrapper, 0, "zhao")
    expect(selectedRow(wrapper, "照 | 核心被动")).toBe(true)
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(true)
  })

  it("requires both the cinema tier and a qualifying teammate for Cohesion", async () => {
    const gatedMeta = zhaoTeamMeta()
    const group = gatedMeta.teammateCombatBuffGroups.find(group => group.id === "zhao")!
    Object.assign(group.buffs.find(buff => buff.id === "zhao.additional.cohesion")!, { cinemaLevel: 2 })
    const wrapper = await openZhaoTeam({ meta: gatedMeta })
    await pickTeammateInSlot(wrapper, 0, "zhao")
    await pickTeammateInSlot(wrapper, 1, "nicole")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(false)
    await teammateCinema(wrapper, 0).setValue("2")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(true)
    await pickTeammateInSlot(wrapper, 1, "pan_yinhu")
    await teammateCinema(wrapper, 0).setValue("3")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(false)
  })

  it("preserves legacy HP when the new Cohesion runtime only has coverage", async () => {
    const wrapper = await openZhaoTeam({
      agentId: "evelyn_chevalier",
      selectedIds: ["buff_7a09645b2f", "zhao.additional.cohesion"],
      buffPickerState: { origin: "legacyUser", teammateSlots: [{ teammateId: "zhao", cinemaLevel: 0 }, null] },
      runtimeInputs: {
        buff_7a09645b2f: { effects: { effect_zhao_hp_to_dmg: { sourceValue: 24032, coverage: 0.9 } } },
        "zhao.additional.cohesion": { effects: { effect_zhao_hp_to_dmg: { coverage: 0.6 } } },
      },
    })
    const cohesionRow = buffRowByText(wrapper, "照 | 额外能力：凝聚力")
    const hpInput = cohesionRow.find("input[aria-label='照的初始最大生命值']")
    expect((hpInput.element as HTMLInputElement).value).toBe("24032")
  })

  it("keeps imported Cohesion on reopen and honors a later manual opt-out", async () => {
    const wrapper = await openZhaoTeam({ teammateSources: importedZhaoSources })
    await pickTeammateInSlot(wrapper, 0, "zhao")
    expect(selectedRow(wrapper, "照 | 核心被动")).toBe(true)
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(false)
    await pickTeammateInSlot(wrapper, 1, "nicole")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(true)
    await buttonByText(wrapper, "应用选择").trigger("click")
    const appliedImpA = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(appliedImpA.selectedBuffIds).toContain("zhao.additional.cohesion")
    wrapper.unmount()

    // Reopen / refresh after Order A keeps Cohesion ON and preserves manual opt-out
    const impReopened = await openZhaoTeam({
      teammateSources: importedZhaoSources,
      selectedIds: appliedImpA.selectedBuffIds,
      addedBuffs: appliedImpA.addedBuffs,
      runtimeInputs: appliedImpA.runtimeInputs,
      buffPickerState: appliedImpA.buffPickerState,
    })
    expect(selectedRow(impReopened, "照 | 额外能力：凝聚力")).toBe(true)
    await buffRowByText(impReopened, "照 | 额外能力：凝聚力").find(".buff-row-toggle").trigger("click")
    expect(selectedRow(impReopened, "照 | 额外能力：凝聚力")).toBe(false)
    await pickTeammateInSlot(impReopened, 1, "pan_yinhu")
    await pickTeammateInSlot(impReopened, 1, "nicole")
    expect(selectedRow(impReopened, "照 | 额外能力：凝聚力")).toBe(false)
  })

  it("removes imported Cohesion when the first support is replaced", async () => {
    const wrapper = await openZhaoTeam({ teammateSources: importedZhaoSources })
    await pickTeammateInSlot(wrapper, 0, "nicole")
    await pickTeammateInSlot(wrapper, 1, "zhao")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(true)
    await pickTeammateInSlot(wrapper, 0, "pan_yinhu")
    expect(selectedRow(wrapper, "照 | 额外能力：凝聚力")).toBe(false)
  })

  it("synchronizes Banyue's cross-source Wisdom King stacks between Additional Ability and C6 and renders C2 addValue modifiers", async () => {
    const { loadCalculatorContext } = await import("../../../backend/calculator.js")
    const path = await import("node:path")
    const { fileURLToPath } = await import("node:url")
    const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
    const catalog = await loadCalculatorContext(rootDir)
    const banyue = { ...catalog.agentsMap.get("banyue"), hidden: false }
    const vajra = catalog.wEnginesMap.get("zzz_wiki_1721")
    const banyueMeta = {
      ...meta,
      agents: [banyue],
      displayAgents: [banyue],
      wEngines: [vajra],
      displayWEngines: [vajra],
      agentSkills: [catalog.agentSkillsMap.get("banyue")],
      displayAgentSkills: [catalog.agentSkillsMap.get("banyue")],
    }
    const selectedIds = [
      "agent:banyue.corePassive",
      "agent:banyue.additionalAbility",
      "agent:banyue.cinema.2",
      "agent:banyue.cinema.6",
    ]

    // 1. Live two-way sync across Additional Ability and C6 controls
    const wrapper = mountModal({
      scope: "character",
      meta: banyueMeta,
      agentId: "banyue",
      wEngineId: "zzz_wiki_1721",
      coreSkillLevel: "F",
      cinemaLevel: 6,
      selectedIds,
      defaultIds: selectedIds,
    })
    await openModal(wrapper)

    const additionalRow = () => wrapper.get('[data-buff-id="agent:banyue.additionalAbility"]')
    const c2Row = () => wrapper.get('[data-buff-id="agent:banyue.cinema.2"]')
    const c6Row = () => wrapper.get('[data-buff-id="agent:banyue.cinema.6"]')

    expect(c2Row().text()).toContain("[核心被动]火属性伤害增益额外提升15%")
    expect(c2Row().text()).toContain("[核心被动]暴击伤害增益额外提升15%")
    expect((additionalRow().find("input[type='range']").element as HTMLInputElement).value).toBe("3")
    expect((c6Row().find("input[type='range']").element as HTMLInputElement).value).toBe("3")

    // Adjust Additional Ability slider to 1 -> C6 slider & preview sync to 1 immediately
    await additionalRow().find("input[type='range']").setValue("1")
    await nextTick()
    expect((additionalRow().find("input[type='range']").element as HTMLInputElement).value).toBe("1")
    expect((c6Row().find("input[type='range']").element as HTMLInputElement).value).toBe("1")
    expect(additionalRow().text()).toContain("+5%")
    expect(c6Row().text()).toContain("+8%")

    // Adjust C6 slider to 2 -> Additional Ability slider & preview sync to 2 immediately
    await c6Row().find("input[type='range']").setValue("2")
    await nextTick()
    expect((additionalRow().find("input[type='range']").element as HTMLInputElement).value).toBe("2")
    expect((c6Row().find("input[type='range']").element as HTMLInputElement).value).toBe("2")
    expect(additionalRow().text()).toContain("+10%")
    expect(c6Row().text()).toContain("+16%")

    await buttonByText(wrapper, "应用选择").trigger("click")
    const applied = wrapper.emitted("apply")?.[0]?.[0] as any
    expect(applied.runtimeInputs["agent:banyue.additionalAbility"].effects["banyue-additional-wisdom-king-fire-dmg"].stacks).toBe(2)
    expect(applied.runtimeInputs["agent:banyue.cinema.6"].effects["banyue-c6-wisdom-king-fire-dmg-extra"].stacks).toBe(2)
    wrapper.unmount()

    // 2. Legacy conflicting save (additional=1 manual, c6=3 untouched default) reconciles to 1 on open and apply
    const legacyWrapper = mountModal({
      scope: "character",
      meta: banyueMeta,
      agentId: "banyue",
      wEngineId: "zzz_wiki_1721",
      coreSkillLevel: "F",
      cinemaLevel: 6,
      selectedIds,
      defaultIds: selectedIds,
      runtimeInputs: {
        "agent:banyue.additionalAbility": { effects: { "banyue-additional-wisdom-king-fire-dmg": { stacks: 1 } } },
        "agent:banyue.cinema.6": { effects: { "banyue-c6-wisdom-king-fire-dmg-extra": { stacks: 3 } } },
      },
    })
    await openModal(legacyWrapper)
    expect((legacyWrapper.get('[data-buff-id="agent:banyue.additionalAbility"] input[type="range"]').element as HTMLInputElement).value).toBe("1")
    expect((legacyWrapper.get('[data-buff-id="agent:banyue.cinema.6"] input[type="range"]').element as HTMLInputElement).value).toBe("1")
    await buttonByText(legacyWrapper, "应用选择").trigger("click")
    const legacyApplied = legacyWrapper.emitted("apply")?.[0]?.[0] as any
    expect(legacyApplied.runtimeInputs["agent:banyue.additionalAbility"].effects["banyue-additional-wisdom-king-fire-dmg"].stacks).toBe(1)
    expect(legacyApplied.runtimeInputs["agent:banyue.cinema.6"].effects["banyue-c6-wisdom-king-fire-dmg-extra"].stacks).toBe(1)
    legacyWrapper.unmount()
  })
})


describe("BuffPickerModal Phase 4C Qianxia & Youye linked teammate buffs", () => {
  it("shows linked formula defaults and previews, preserves manual sourceValue/0% coverage on apply and keeps switches independent", async () => {
    const qianxiaAgent = structuredClone(agentsData.agents.find((agent: any) => agent.id === "qianxia")!)
    const youyeAgent = structuredClone(agentsData.agents.find((agent: any) => agent.id === "youye")!)
    const meta4C = {
      ...meta,
      agents: [...meta.agents, qianxiaAgent, youyeAgent],
      teammateCombatBuffGroups: combatBuffCatalog.teammates,
    }
    const qtCore = "buff_j8kf2r9m4q"
    const qtAdd = "buff_23620b7000"
    const qtVeil = "buff_v6p3n8x2la"
    const ytCore = "buff_883a921c63"
    const ytAdd = "youye.additional_ability.anomaly_damage_bonus"
    const ytC1 = "youye.cinema_1.amplify_additional_ability"

    const fresh = mountModal({
      scope: "team",
      meta: meta4C,
      selectedIds: [qtCore, qtAdd, qtVeil, ytCore, ytAdd, ytC1],
      buffPickerState: { teammateSlots: [{ teammateId: "qianxia", cinemaLevel: 4 }, { teammateId: "youye", cinemaLevel: 1 }] },
    })
    await openTeammateTab(fresh)
    expect((fresh.get(`[data-buff-id="${qtCore}"]`).get(".runtime-grid input").element as HTMLInputElement).value).toBe("3500")
    expect(fresh.get(`[data-buff-id="${qtCore}"]`).text()).toContain("1050")
    expect((fresh.get(`[data-buff-id="${ytCore}"]`).get(".runtime-grid input").element as HTMLInputElement).value).toBe("3000")
    expect(fresh.get(`[data-buff-id="${ytCore}"]`).text()).toContain("1200")
    expect((fresh.get(`[data-buff-id="${ytAdd}"]`).get(".runtime-grid input").element as HTMLInputElement).value).toBe("200")
    expect(fresh.get(`[data-buff-id="${ytC1}"]`).text()).toContain("130%")
    // Independent switches: unchecking Qianxia core shows no follow notice on veil/additional or Youye C1.
    await fresh.get(`[data-buff-id="${qtCore}"]`).get(".buff-row-toggle").trigger("click")
    await nextTick()
    for (const id of [qtAdd, qtVeil, ytC1, ytAdd]) {
      expect(fresh.get(`[data-buff-id="${id}"]`).find('[data-testid="buff-follow-coverage-status"]').exists()).toBe(false)
    }
    expect(fresh.get(`[data-buff-id="${ytC1}"]`).classes()).toContain("is-selected")
    fresh.unmount()

    const legacy = mountModal({
      scope: "team",
      meta: meta4C,
      selectedIds: [qtCore, qtAdd, qtVeil, ytCore, ytAdd, ytC1],
      buffPickerState: { teammateSlots: [{ teammateId: "qianxia", cinemaLevel: 4 }, { teammateId: "youye", cinemaLevel: 1 }] },
      runtimeInputs: {
        [qtCore]: { effects: { effect_d4n8q2lm: { sourceValue: 3499, sourceManual: true, coverage: 0 } } },
        [ytAdd]: { effects: {
          youye_additional_anomaly_damage_bonus: { sourceValue: 150, sourceManual: true, coverage: 0.5 },
          youye_additional_disorder_damage_bonus: { sourceValue: 150, sourceManual: true, coverage: 0.5 },
        } },
      },
    })
    await openTeammateTab(legacy)
    const coreCard = legacy.get(`[data-buff-id="${qtCore}"]`)
    expect((coreCard.get(".runtime-grid input").element as HTMLInputElement).value).toBe("3499")
    expect((coreCard.get(".rule-coverage-control input").element as HTMLInputElement).value).toBe("0")
    expect((legacy.get(`[data-buff-id="${ytAdd}"]`).get(".runtime-grid input").element as HTMLInputElement).value).toBe("150")

    await buttonByText(legacy, "应用选择").trigger("click")
    const applied = legacy.emitted("apply")?.[0]?.[0] as any
    expect(applied.runtimeInputs[qtCore].effects.effect_d4n8q2lm).toMatchObject({ sourceValue: 3499, coverage: 0 })
    expect(applied.runtimeInputs[ytAdd].effects.youye_additional_anomaly_damage_bonus).toMatchObject({ sourceValue: 150, coverage: 0.5 })
    legacy.unmount()
  })
})
