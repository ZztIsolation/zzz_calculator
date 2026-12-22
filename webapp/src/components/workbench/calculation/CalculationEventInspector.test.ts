import { mount } from "@vue/test-utils"
import { NButton, NInputNumber, NRadioButton, NSelect, NSwitch } from "naive-ui"
import { afterEach, describe, expect, it } from "vitest"
import CalculationEventInspector from "./CalculationEventInspector.vue"
import LuminescenceEventEditor from "@/components/LuminescenceEventEditor.vue"
import { describeLuminescenceUi, describeReleaseUi } from "./releaseUiDescriptors"
import agentsData from "../../../../../data/agents.json"
import agentSkillsData from "../../../../../data/agent_skills.json"
import anomalyEffectsData from "../../../../../data/anomaly_effects.json"

const allAgents = (agentsData as any).agents
const allSkills = (agentSkillsData as any).agentSkills
const anomalyEffects = (anomalyEffectsData as any).effects.filter((effect: any) => effect.settlementType === "attribute")
const turbulenceEffects = (anomalyEffectsData as any).effects.filter((effect: any) => effect.settlementType === "turbulence")
const disorderEffects = (anomalyEffectsData as any).effects.filter((effect: any) => effect.settlementType === "disorder")

function findAgent(id: string) {
  const agent = allAgents.find((item: any) => item.id === id)
  if (!agent) throw new Error(`Missing agent fixture: ${id}`)
  return agent
}

function findSkillCatalog(id: string) {
  return allSkills.find((item: any) => item.id === id) ?? null
}

const miyabi = findAgent("hoshimi_miyabi")
const yixuan = findAgent("yixuan")
const claret = findAgent("claret")
const alice = findAgent("alice_thymefield")
const yanagi = findAgent("tsukishiro_yanagi")
const aria = findAgent("aria")
const nangongyu = findAgent("nangongyu")
const velina = findAgent("velina")
const fioni = findAgent("fioni")
const dan = findAgent("remielle_dan")
const sunbringer = findAgent("sunbringer")

const defaultSkillLevels = { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12, core_skill: "F" }

const mountedWrappers: Array<ReturnType<typeof mount>> = []

function mountInspector(overrides: {
  event: any
  agent?: any
  skillCatalog?: any
  readonly?: boolean
  layout?: "side" | "inline"
  allowLuminescenceEdit?: boolean
  cinemaLevel?: number
  combatEffects?: any[]
  releaseContext?: any
  releaseSnapshotError?: string
}) {
  const agent = overrides.agent ?? miyabi
  const skillCatalog = overrides.skillCatalog === undefined
    ? findSkillCatalog(agent.id)
    : overrides.skillCatalog
  const wrapper = mount(CalculationEventInspector, {
    props: {
      event: overrides.event,
      readonly: overrides.readonly ?? false,
      layout: overrides.layout ?? "inline",
      allowLuminescenceEdit: overrides.allowLuminescenceEdit ?? false,
      agent,
      meta: {
        anomalyEffects,
        turbulenceEffects,
        disorderEffects,
        agents: allAgents,
        agentSkills: skillCatalog ? [skillCatalog] : [],
      },
      skillCatalog,
      skillLevels: defaultSkillLevels,
      cinemaLevel: overrides.cinemaLevel ?? 0,
      combatEffects: overrides.combatEffects ?? [],
      releaseContext: overrides.releaseContext ?? {
        inCombatPanel: { atk: 2400, anomalyProficiency: 380, anomalyMastery: 180 },
        outOfCombatPanel: { atk: 1900, anomalyProficiency: 320, anomalyMastery: 180 },
        coreSkillLevel: "F",
      },
      releaseSnapshotError: overrides.releaseSnapshotError ?? "",
    },
  })
  mountedWrappers.push(wrapper)
  return wrapper
}

function readonlyValues(wrapper: ReturnType<typeof mount>) {
  return wrapper.findAll(".calculation-readonly-value").map(node => node.text().trim())
}

function assertStrictReadonly(wrapper: ReturnType<typeof mount>) {
  expect(wrapper.findAll(".calculation-readonly-value").length).toBeGreaterThan(0)
  expect(wrapper.findAllComponents(NInputNumber)).toHaveLength(0)
  expect(wrapper.findAllComponents(NSelect)).toHaveLength(0)
  expect(wrapper.findAllComponents(NSwitch)).toHaveLength(0)
  expect(wrapper.findAllComponents(NRadioButton)).toHaveLength(0)
  expect(wrapper.findAll("input")).toHaveLength(0)
  expect(wrapper.findAll("select")).toHaveLength(0)
  expect(wrapper.findAll("[disabled]")).toHaveLength(0)
}

function inputNumberByAriaLabel(wrapper: ReturnType<typeof mount>, label: string) {
  const match = wrapper.findAllComponents(NInputNumber)
    .find(comp => comp.attributes("aria-label") === label)
  expect(match, `expected NInputNumber[aria-label="${label}"]`).toBeTruthy()
  return match!
}

function selectByAriaLabel(wrapper: ReturnType<typeof mount>, label: string) {
  const match = wrapper.findAllComponents(NSelect)
    .find(comp => comp.attributes("aria-label") === label)
  expect(match, `expected NSelect[aria-label="${label}"]`).toBeTruthy()
  return match!
}

function radioButtonByValue(wrapper: ReturnType<typeof mount>, value: string) {
  const match = wrapper.findAllComponents(NRadioButton)
    .find(comp => comp.props("value") === value)
  expect(match, `expected NRadioButton[value="${value}"]`).toBeTruthy()
  return match!
}

afterEach(() => {
  for (const wrapper of mountedWrappers) {
    wrapper.unmount()
  }
  mountedWrappers.length = 0
})

describe("releaseUiDescriptors", () => {
  it("describes Aria, Velina, Fioni, Nangongyu and Dan UI semantics cleanly", () => {
    const ariaUi = describeReleaseUi(aria, 1)
    expect(ariaUi.sourceLocked).toBe(true)
    expect(ariaUi.showSnapshotField).toBe(false)
    expect(ariaUi.coreDescription).toContain("爱芮")

    const velinaUi = describeReleaseUi(velina, 3)
    expect(velinaUi.isVelina).toBe(true)
    expect(velinaUi.showVelinaSourceField).toBe(true)
    expect(velinaUi.showTriggerField).toBe(false)
    expect(velinaUi.showAnomalyEffectField).toBe(false)

    const fioniUi = describeReleaseUi(fioni, 3)
    expect(fioniUi.isFioniLocked).toBe(true)
    expect(fioniUi.profileFieldLayoutName).toBe("fioni-release-profile")
    expect(fioniUi.profileFieldLabel).toBe("异放来源")
    expect(fioniUi.showAnomalySourceField).toBe(false)
    expect(fioniUi.showSnapshotField).toBe(false)

    const nangongyuUi = describeReleaseUi(nangongyu, 4)
    expect(nangongyuUi.profileFieldLayoutName).toBe("release-profile")
    expect(nangongyuUi.profileFieldLabel).toBe("倍率方案")
    expect(nangongyuUi.showAnomalySourceField).toBe(true)
    expect(nangongyuUi.showSnapshotField).toBe(true)

    const danUi = describeLuminescenceUi(dan, {
      isAdminDefaultMode: true,
      event: { kind: "anomaly", settlementType: "luminescence" },
    })
    expect(danUi.supportsLuminescence).toBe(true)
    expect(danUi.isFixedScoringModel).toBe(true)
    expect(danUi.fixedModelTagLabel).toBe("固定评分模型")
  })
})

describe("CalculationEventInspector 9-category paired readonly/editable tests", () => {
  // 1. Direct / Sheer / Sharp
  describe("① 直伤 / 贯穿 / 锐化事件", () => {
    const cases = [
      {
        label: "直伤（含无目录手填倍率）",
        agent: miyabi,
        skillCatalog: null,
        event: { id: "e-direct", kind: "direct", skillMultiplier: 245, count: 3, stunned: true, critMode: "crit" },
        expectedReadonly: ["3", "是", "暴击", "245%"],
        nextCritMode: "nonCrit",
      },
      {
        label: "贯穿伤害",
        agent: yixuan,
        skillCatalog: findSkillCatalog("yixuan"),
        event: { id: "e-sheer", kind: "sheer", skillMultiplier: 320, count: 2, stunned: false, critMode: "expected" },
        expectedReadonly: ["2", "否", "期望"],
        nextCritMode: "crit",
      },
      {
        label: "锐化伤害（含锐暴四档模式）",
        agent: claret,
        skillCatalog: findSkillCatalog("claret"),
        event: { id: "e-sharp", kind: "sharp", skillMultiplier: 410, count: 1, stunned: true, critMode: "lacerationCrit" },
        expectedReadonly: ["1", "是", "二次锐暴"],
        nextCritMode: "sharpCrit",
      },
    ]

    it.each(cases)("$label：readonly=true 静态展示，readonly=false 可编辑并发出更新", async ({ agent, skillCatalog, event, expectedReadonly, nextCritMode }) => {
      const ro = mountInspector({ agent, skillCatalog, event, readonly: true })
      assertStrictReadonly(ro)
      expect(readonlyValues(ro)).toEqual(expect.arrayContaining(expectedReadonly))

      const ed = mountInspector({ agent, skillCatalog, event, readonly: false })
      const countInput = inputNumberByAriaLabel(ed, "事件次数")
      expect(countInput.props("disabled")).not.toBe(true)
      await countInput.vm.$emit("update:value", 5)
      expect(ed.emitted("update-count")?.[0]).toEqual([5])

      const stunSwitch = ed.getComponent(NSwitch)
      await stunSwitch.vm.$emit("update:value", !event.stunned)
      expect(ed.emitted("update-event")?.[0]?.[0]).toEqual({ stunned: !event.stunned })

      const critSelect = selectByAriaLabel(ed, "暴击模式")
      await critSelect.vm.$emit("update:value", nextCritMode)
      expect(ed.emitted("update-event")?.some(args => args[0]?.critMode === nextCritMode)).toBe(true)

      if (!skillCatalog) {
        const multInput = inputNumberByAriaLabel(ed, "技能倍率百分比")
        await multInput.vm.$emit("update:value", 360)
        expect(ed.emitted("update-event")?.some(args => args[0]?.skillMultiplier === 360)).toBe(true)
      }
    })
  })

  // 2. Attribute Anomaly / Polarized Assault / Buildup Contributors
  describe("② 普通异常 / 极性强击 / 积蓄技能占比", () => {
    const aliceCatalog = findSkillCatalog("alice_thymefield")
    const firstMove = aliceCatalog?.categories?.[0]?.moves?.[0]
    const firstRow = firstMove?.rows?.[0]
    const event = {
      id: "e-attr",
      kind: "anomaly",
      settlementType: "attribute",
      anomalyEffect: "assault",
      anomalyVariant: "polarizedAssault",
      procCount: 2,
      count: 3,
      stunned: true,
      buildupContributors: firstMove && firstRow
        ? [{
            skillRef: {
              agentSkillId: aliceCatalog.id,
              categoryId: aliceCatalog.categories[0].id,
              moveId: firstMove.id,
              rowId: firstRow.id,
            },
            share: 0.65,
          }]
        : [],
    }

    it("readonly=true 静态展示属性异常、极性强击、触发次数与积蓄占比且无禁用控件", () => {
      const ro = mountInspector({ agent: alice, event, readonly: true })
      assertStrictReadonly(ro)
      expect(readonlyValues(ro)).toEqual(expect.arrayContaining(["属性异常", "3", "是", "2", "极性强击"]))
      if (event.buildupContributors.length) {
        expect(ro.get('[data-layout-field="buildup-contributors"]').text()).toContain("65%")
      }
    })

    it("readonly=false 可切换结算类型、异常类型、触发次数与异常形态并准确发出事件", async () => {
      const ed = mountInspector({ agent: alice, event, readonly: false })
      await selectByAriaLabel(ed, "异常类型").vm.$emit("update:value", "burn")
      expect(ed.emitted("update-event")?.some(args => args[0]?.anomalyEffect === "burn" && args[1]?.clearLabel === true)).toBe(true)

      await inputNumberByAriaLabel(ed, "异常触发次数").vm.$emit("update:value", 4)
      expect(ed.emitted("update-event")?.some(args => args[0]?.procCount === 4)).toBe(true)

      await selectByAriaLabel(ed, "异常形态").vm.$emit("update:value", "normal")
      expect(ed.emitted("update-event")?.some(args => args[0]?.anomalyVariant === "normal")).toBe(true)

      await radioButtonByValue(ed, "disorder").trigger("click")
      expect(ed.emitted("update-settlement-type")?.[0]).toEqual(["disorder"])
    })
  })

  // 3. Normal Disorder & Polarized Disorder (skill-bound AP & manual AP)
  describe("③ 普通紊乱 / 极性紊乱（含附加精通来源与手填倍率）", () => {
    const skillBoundEvent = {
      id: "e-pol-skill",
      kind: "anomaly",
      settlementType: "disorder",
      anomalyEffect: "shock",
      disorderType: "polarized",
      polarizedRatioPct: 15,
      additionalProficiencySkillRef: {
        agentSkillId: "tsukishiro_yanagi",
        categoryId: "special",
        moveId: "special_lunar_eclipse",
        rowId: "polarized_ap_bonus",
      },
      elapsedSeconds: 2,
      count: 2,
      stunned: true,
    }

    const manualApEvent = {
      id: "e-pol-manual",
      kind: "anomaly",
      settlementType: "disorder",
      anomalyEffect: "burn",
      disorderType: "polarized",
      polarizedRatioPct: 25,
      additionalProficiencyMultiplierPct: 300,
      elapsedSeconds: 1.5,
      count: 1,
      stunned: false,
    }

    it("readonly=true 静态展示极性紊乱参数、附加精通来源/手填倍率及展开推导", () => {
      const roSkill = mountInspector({ agent: yanagi, event: skillBoundEvent, readonly: true, layout: "inline" })
      assertStrictReadonly(roSkill)
      expect(readonlyValues(roSkill)).toEqual(expect.arrayContaining(["紊乱结算", "极性紊乱", "15%", "2 秒"]))
      expect(roSkill.get('[data-layout-field="polarized-skill"]').text()).not.toContain("无")
      expect(roSkill.find(".disorder-explanation").exists()).toBe(true)
      expect(roSkill.find("details.calc-formula-details").exists()).toBe(false)

      const roManual = mountInspector({ agent: alice, event: manualApEvent, readonly: true, layout: "inline" })
      assertStrictReadonly(roManual)
      expect(roManual.get('[data-layout-field="polarized-ap-pct"]').text()).toContain("300%")
    })

    it("readonly=false 可编辑原异常、紊乱类型、极性比例、附加精通来源/手填倍率与已流逝秒数", async () => {
      const edSkill = mountInspector({ agent: yanagi, event: skillBoundEvent, readonly: false })
      await selectByAriaLabel(edSkill, "紊乱原异常").vm.$emit("update:value", "burn")
      expect(edSkill.emitted("update-disorder-effect")?.[0]).toEqual(["burn"])

      await selectByAriaLabel(edSkill, "紊乱类型").vm.$emit("update:value", "normal")
      expect(edSkill.emitted("update-disorder-type")?.[0]).toEqual(["normal"])

      await inputNumberByAriaLabel(edSkill, "极性紊乱比例").vm.$emit("update:value", 30)
      expect(edSkill.emitted("update-polarized-ratio")?.[0]).toEqual([30])

      await selectByAriaLabel(edSkill, "极性紊乱附加精通来源").vm.$emit("update:value", "chain:ultimate_raiei_tenge:polarized_ap_bonus")
      expect(edSkill.emitted("update-polarized-skill")?.[0]).toEqual(["chain:ultimate_raiei_tenge:polarized_ap_bonus"])

      await inputNumberByAriaLabel(edSkill, "异常已流逝秒数").vm.$emit("update:value", 4)
      expect(edSkill.emitted("update-elapsed-seconds")?.[0]).toEqual([4])

      const edManual = mountInspector({ agent: alice, event: manualApEvent, readonly: false })
      await inputNumberByAriaLabel(edManual, "极性紊乱附加精通倍率").vm.$emit("update:value", 420)
      expect(edManual.emitted("update-additional-proficiency")?.[0]).toEqual([420])
    })
  })

  // 4. Turbulence
  describe("④ 乱流事件", () => {
    const event = {
      id: "e-turb",
      kind: "anomaly",
      settlementType: "turbulence",
      anomalyEffect: "burn",
      elapsedSeconds: 1.5,
      count: 2,
      stunned: true,
    }

    it("readonly=true 静态展示原异常、已流逝时间、当前乱流倍率与乱流推导", () => {
      const ro = mountInspector({ agent: miyabi, event, readonly: true, layout: "inline" })
      assertStrictReadonly(ro)
      expect(readonlyValues(ro)).toEqual(expect.arrayContaining(["乱流", "1.5 秒"]))
      expect(ro.get('[data-layout-field="turbulence-multiplier"]').text()).toContain("%")
      expect(ro.find(".turbulence-explanation").exists()).toBe(true)
    })

    it("readonly=false 可切换乱流原异常并修改已流逝时间", async () => {
      const ed = mountInspector({ agent: miyabi, event, readonly: false })
      await selectByAriaLabel(ed, "乱流原异常").vm.$emit("update:value", "shock")
      expect(ed.emitted("update-turbulence-effect")?.[0]).toEqual(["shock"])

      await inputNumberByAriaLabel(ed, "乱流已流逝时间").vm.$emit("update:value", 2)
      expect(ed.emitted("update-event")?.some(args => args[0]?.elapsedSeconds === 2)).toBe(true)
    })
  })

  // 5. Aria & Nangongyu generic release (live panel vs external snapshot refresh)
  describe("⑤ 爱芮 / 南宫羽通用异放（实时面板与外部快照刷新）", () => {
    const ariaEvent = {
      id: "e-aria-rel",
      kind: "anomaly",
      settlementType: "release",
      anomalyEffect: "corruption",
      count: 1,
      stunned: true,
      triggerActorRef: { agentId: "aria", profileId: "core_passive" },
      anomalySource: { actorRef: { agentId: "aria" } },
    }

    const nangongyuExternalEvent = {
      id: "e-ngy-rel",
      kind: "anomaly",
      settlementType: "release",
      anomalyEffect: "shock",
      count: 2,
      stunned: false,
      triggerActorRef: { agentId: "nangongyu", profileId: "core_tremolo_2" },
      anomalySource: {
        actorRef: { agentId: "tsukishiro_yanagi" },
        snapshot: {
          agentId: "tsukishiro_yanagi",
          capturedAt: "2026-11-18T12:00:00.000Z",
        },
      },
    }

    it("爱芮：readonly=true 与 readonly=false 均锁定实时来源并展示核心被动说明，不展示快照行", () => {
      const ro = mountInspector({ agent: aria, event: ariaEvent, readonly: true })
      assertStrictReadonly(ro)
      expect(ro.get('[data-layout-field="release-source"]').text()).toContain("当前面板实时读取")
      expect(ro.find('[data-layout-field="release-snapshot"]').exists()).toBe(false)
      expect(ro.find(".release-explanation").text()).toContain("爱芮")

      const ed = mountInspector({ agent: aria, event: ariaEvent, readonly: false })
      expect(ed.get('[data-layout-field="release-source"]').text()).toContain("当前面板实时读取")
      expect(ed.find('[data-layout-field="release-snapshot"]').exists()).toBe(false)
    })

    it("南宫羽：readonly=true 隐藏快照刷新按钮并静态展示；readonly=false 支持切施加者、切倍率方案与刷新快照", async () => {
      const ro = mountInspector({ agent: nangongyu, event: nangongyuExternalEvent, readonly: true, cinemaLevel: 6 })
      assertStrictReadonly(ro)
      expect(ro.get('[data-layout-field="release-profile"]').text()).toContain("颤音：2层")
      expect(ro.get('[data-layout-field="release-snapshot"]').text()).toContain("2026")
      expect(ro.find('[aria-label="刷新来源快照"]').exists()).toBe(false)

      const ed = mountInspector({ agent: nangongyu, event: nangongyuExternalEvent, readonly: false, cinemaLevel: 6 })
      await selectByAriaLabel(ed, "原异常施加者").vm.$emit("update:value", "hoshimi_miyabi")
      expect(ed.emitted("update-release-source-agent")?.[0]).toEqual(["hoshimi_miyabi"])

      await selectByAriaLabel(ed, "异放倍率方案").vm.$emit("update:value", "cinema6_tremolo_4")
      expect(ed.emitted("update-release-profile")?.[0]).toEqual(["cinema6_tremolo_4"])

      const refreshBtn = ed.findAllComponents(NButton).find(btn => btn.attributes("aria-label") === "刷新来源快照")
      expect(refreshBtn).toBeTruthy()
      await refreshBtn!.trigger("click")
      expect(ed.emitted("refresh-release-snapshot")).toHaveLength(1)
    })
  })

  // 6. Velina release source
  describe("⑥ 维琳娜异放来源", () => {
    const event = {
      id: "e-velina-rel",
      kind: "anomaly",
      settlementType: "release",
      anomalyEffect: "wind_corrosion",
      releaseSource: "broad_vortex",
      count: 1,
      stunned: true,
    }

    it("readonly=true 静态展示维琳娜异放来源并隐藏通用触发者/施加者字段", () => {
      const ro = mountInspector({ agent: velina, event, readonly: true })
      assertStrictReadonly(ro)
      expect(ro.get('[data-layout-field="velina-release-source"]').text()).toContain("广域气旋")
      expect(ro.find('[data-layout-field="release-trigger"]').exists()).toBe(false)
      expect(ro.find('[data-layout-field="release-source"]').exists()).toBe(false)
      expect(ro.find(".release-explanation").text()).toContain("使用维琳娜当前面板结算风属性异放")
    })

    it("readonly=false 切换异放来源时同步绑定 wind_corrosion", async () => {
      const ed = mountInspector({ agent: velina, event, readonly: false })
      await selectByAriaLabel(ed, "异放来源").vm.$emit("update:value", "ultimate_wind")
      expect(ed.emitted("update-event")?.some(args =>
        args[0]?.releaseSource === "ultimate_wind"
        && args[0]?.anomalyEffect === "wind_corrosion"
        && args[1]?.clearLabel === true,
      )).toBe(true)
    })
  })

  // 7. Fioni locked source & multi-profile release
  describe("⑦ 菲欧妮锁定来源与多倍率方案", () => {
    const event = {
      id: "e-fioni-rel",
      kind: "anomaly",
      settlementType: "release",
      anomalyEffect: "burn",
      count: 2,
      stunned: true,
      triggerActorRef: { agentId: "fioni", profileId: "fioni_purifying_flame_release" },
      anomalySource: { actorRef: { agentId: "fioni" } },
    }

    it("readonly=true 静态展示 fioni-release-profile（标题「异放来源」）且隐藏施加者与快照行", () => {
      const ro = mountInspector({ agent: fioni, event, readonly: true, cinemaLevel: 4 })
      assertStrictReadonly(ro)
      const profileField = ro.get('[data-layout-field="fioni-release-profile"]')
      expect(profileField.text()).toContain("异放来源")
      expect(profileField.text()).toContain("焚罪异放")
      expect(ro.find('[data-layout-field="release-source"]').exists()).toBe(false)
      expect(ro.find('[data-layout-field="release-snapshot"]').exists()).toBe(false)
      expect(ro.find(".release-explanation").text()).toContain("使用菲欧妮当前面板结算所选属性异放")
    })

    it("readonly=false 可切换菲欧妮异放来源方案并准确发出 update-release-profile", async () => {
      const ed = mountInspector({ agent: fioni, event, readonly: false, cinemaLevel: 4 })
      await selectByAriaLabel(ed, "菲欧妮异放来源").vm.$emit("update:value", "fioni_soul_searching_blaze_release")
      expect(ed.emitted("update-release-profile")?.[0]).toEqual(["fioni_soul_searching_blaze_release"])
    })
  })

  // 8. Dan Luminescence scoring
  describe("⑧ 丹耀变评分", () => {
    const event = {
      id: "e-dan-lum",
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 3100,
      luminescenceDamageSharePct: 55,
    }

    it("readonly=true 默认以 .calculation-readonly-value 静态展示耀变参数且无禁用输入框", () => {
      const ro = mountInspector({ agent: dan, event, readonly: true })
      assertStrictReadonly(ro)
      expect(readonlyValues(ro)).toEqual(expect.arrayContaining(["耀变", "3100", "55%"]))
      expect(ro.findComponent(LuminescenceEventEditor).exists()).toBe(false)
    })

    it("readonly=false 渲染可切换结算类型与 LuminescenceEventEditor 并发出更新", async () => {
      const ed = mountInspector({ agent: dan, event, readonly: false })
      expect(radioButtonByValue(ed, "luminescence").props("label")).toBe("耀变")
      const editor = ed.findComponent(LuminescenceEventEditor)
      expect(editor.exists()).toBe(true)
      editor.vm.$emit("update", { teammateAttack: 3300 })
      expect(ed.emitted("update-event")?.[0]).toEqual([{ teammateAttack: 3300 }])
    })
  })

  // 9. Skill group unanimous & mixed stunned
  describe("⑨ 技能组一致失衡 / 混合失衡", () => {
    const customGroupAgent = {
      ...JSON.parse(JSON.stringify(sunbringer)),
      skillGroups: [
        {
          id: "unanimous_non_stun",
          name: { zhCN: "失衡前固定组" },
          events: [
            { id: "c1", kind: "sharp", skillMultiplier: 120, count: 2, stunned: false },
          ],
        },
        {
          id: "mixed_stun_group",
          name: { zhCN: "混合失衡组合" },
          events: [
            { id: "m1", kind: "sharp", skillMultiplier: 150, count: 1, stunned: true },
            { id: "m2", kind: "sharp", skillMultiplier: 200, count: 3, stunned: false },
          ],
        },
      ],
    }

    it("一致非失衡与混合失衡：readonly=true 静态展示预设组合与组内只读预览；readonly=false 支持切换技能组", async () => {
      const nonStunEvent = { id: "sg-1", kind: "skillGroup", skillGroupId: "unanimous_non_stun", count: 2, stunned: false }
      const ro1 = mountInspector({ agent: customGroupAgent, event: nonStunEvent, readonly: true })
      assertStrictReadonly(ro1)
      expect(readonlyValues(ro1)).toEqual(expect.arrayContaining(["2", "否", "失衡前固定组", "1 项"]))
      expect(ro1.find(".skill-group-child-preview").text()).toContain("未失衡")

      const mixedEvent = { id: "sg-2", kind: "skillGroup", skillGroupId: "mixed_stun_group", count: 3, stunned: true }
      const ro2 = mountInspector({ agent: customGroupAgent, event: mixedEvent, readonly: true })
      assertStrictReadonly(ro2)
      expect(readonlyValues(ro2)).toEqual(expect.arrayContaining(["3", "是", "混合失衡组合", "2 项"]))
      expect(ro2.findAll(".skill-group-child-item")).toHaveLength(2)

      const ed = mountInspector({ agent: customGroupAgent, event: nonStunEvent, readonly: false })
      await selectByAriaLabel(ed, "技能组").vm.$emit("update:value", "mixed_stun_group")
      expect(ed.emitted("update-skill-group")?.[0]).toEqual(["mixed_stun_group"])
    })
  })

  // Layout variant verification: side (collapsed <details> + small controls) vs inline (expanded blocks)
  describe("layout='side' 折叠推导 vs layout='inline' 展开推导", () => {
    it("紊乱、乱流、异放三套推导在 side 下折叠为 details，在 inline 下直接展开", () => {
      const disorderEvent = { id: "l-dis", kind: "anomaly", settlementType: "disorder", anomalyEffect: "burn", disorderType: "normal", elapsedSeconds: 1, count: 1, stunned: true }
      const turbEvent = { id: "l-turb", kind: "anomaly", settlementType: "turbulence", anomalyEffect: "burn", elapsedSeconds: 1, count: 1, stunned: true }
      const releaseEvent = { id: "l-rel", kind: "anomaly", settlementType: "release", anomalyEffect: "corruption", count: 1, stunned: true, triggerActorRef: { agentId: "aria", profileId: "core_passive" }, anomalySource: { actorRef: { agentId: "aria" } } }

      const sideDisorder = mountInspector({ agent: alice, event: disorderEvent, layout: "side" })
      expect(sideDisorder.find(".calc-fields-grid--side").exists()).toBe(true)
      expect(inputNumberByAriaLabel(sideDisorder, "事件次数").props("size")).toBe("small")
      expect(sideDisorder.find("details.calc-formula-details summary").text()).toContain("查看紊乱倍率推导")

      const inlineDisorder = mountInspector({ agent: alice, event: disorderEvent, layout: "inline" })
      expect(inlineDisorder.find(".calc-fields-grid--side").exists()).toBe(false)
      expect(inlineDisorder.find("details.calc-formula-details").exists()).toBe(false)
      expect(inlineDisorder.find("section.disorder-explanation").exists()).toBe(true)

      const sideTurb = mountInspector({ agent: miyabi, event: turbEvent, layout: "side" })
      expect(sideTurb.find("details.calc-formula-details summary").text()).toContain("查看乱流倍率推导")

      const inlineTurb = mountInspector({ agent: miyabi, event: turbEvent, layout: "inline" })
      expect(inlineTurb.find("details.calc-formula-details").exists()).toBe(false)
      expect(inlineTurb.find("section.turbulence-explanation").exists()).toBe(true)

      const sideRel = mountInspector({ agent: aria, event: releaseEvent, layout: "side" })
      expect(sideRel.find("details.calc-formula-details summary").text()).toContain("查看异放倍率推导")

      const inlineRel = mountInspector({ agent: aria, event: releaseEvent, layout: "inline" })
      expect(inlineRel.find("details.calc-formula-details").exists()).toBe(false)
      expect(inlineRel.find("section.release-explanation").exists()).toBe(true)
    })

    it("薇薇安 2影满潜异放推导同时展示精通收益修正与异放倍率提升修正（600精通固定倍率514.8%）", () => {
      const vivian = findAgent("vivian")
      const vivEvent = {
        id: "viv-rel",
        kind: "anomaly",
        settlementType: "release",
        anomalyEffect: "corruption",
        count: 1,
        stunned: true,
        triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
        anomalySource: { actorRef: { agentId: "vivian" } },
      }
      const wrapper = mountInspector({
        agent: vivian,
        event: vivEvent,
        layout: "inline",
        cinemaLevel: 2,
        releaseContext: {
          coreSkillLevel: "F",
          inCombatPanel: { anomalyProficiency: 600 },
          outOfCombatPanel: { anomalyProficiency: 600 },
        },
        combatEffects: [
          {
            resolvedDamageModifiers: [
              { kind: "releaseProficiencyYieldBonus", value: 0.3, appliesTo: { settlementTypes: ["release"] } },
              { kind: "releaseMultiplierBonus", value: 0.65, appliesTo: { settlementTypes: ["release"] } },
            ],
          },
        ],
      })
      const text = wrapper.find("section.release-explanation").text()
      expect(text).toContain("异放精通收益修正")
      expect(text).toContain("× 1.3")
      expect(text).toContain("异放倍率提升修正")
      expect(text).toContain("× 1.65")
      expect(text).toContain("514.8%")
    })
  })
})
