import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import { NButton, NInput, NInputNumber, NSelect } from "naive-ui"
import EffectRulesEditor from "../EffectRulesEditor.vue"
import { fieldLabel, maskedPreview, prepareDraft } from "../maintenance-model"
import AgentEditor from "./AgentEditor.vue"
import BuffBodyEditor from "./BuffBodyEditor.vue"
import SharedMechanismEditor from "./SharedMechanismEditor.vue"
import { projectAgentSelfMechanismBuffs, projectTeammateGroupMechanismBuffs } from "@core/sharedMechanism.js"
import { validateMaintenanceItem } from "@core/maintenanceValidation.js"
import agentsJson from "../../../../../data/agents.json"
import combatBuffsJson from "../../../../../data/combat_buffs.json"
import agentSkillsJson from "../../../../../data/agent_skills.json"

const catalog = {
  agents: agentsJson,
  combatBuffs: combatBuffsJson,
  agentSkills: agentSkillsJson,
  meta: {},
}

function inlineCinemaBuffFromReal(buff: any, realAgent: any) {
  const { mechanismRef, effectIds, modifierIds, ...rest } = buff
  void mechanismRef; void effectIds; void modifierIds
  const projected = projectAgentSelfMechanismBuffs(structuredClone(realAgent)).combatBuffs.cinemaBuffs
    .find((item: any) => Number(item.cinemaLevel) === Number(buff.cinemaLevel))
  return { ...rest, effects: projected.effects, buffModifiers: projected.buffModifiers }
}

function makePhase3bAstraFixture() {
  const baseAstra = structuredClone(agentsJson.agents.find(item => item.id === "yaojiayin")!)
  const damageLevels = Array.from({ length: 16 }, (_, idx) => 9 + idx)
  const critDamageLevels = Array.from({ length: 16 }, (_, idx) => 8.5 + idx * 1.5)
  baseAstra.combatBuffs.sharedMechanisms = [
    {
      id: "andante_atk",
      name: { zhCN: "如歌的行板加攻" },
      effects: [
        {
          id: "andante_atk_flat",
          type: "formula",
          stat: "atkFlat",
          mode: "flat",
          target: { kind: "default" },
          source: {
            kind: "outOfCombatStat",
            stat: "atk",
            unit: "storedValue",
            variable: "x",
            label: { zhCN: "耀嘉音初始攻击力" },
            defaultValue: 3429,
            min: 0,
            max: 5000,
            step: 100,
          },
          formula: {
            expression: "clamp(x * rate / 100, 0, cap)",
            valueUnit: "storedValue",
            parameters: { rate: 22, cap: 1200 },
            parameterSources: {
              rate: { kind: "corePassiveScaling", field: "andanteAtkRatioPct" },
            },
          },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
      ],
      buffModifiers: [],
    },
    {
      id: "aria_buff",
      name: { zhCN: "咏叹华彩" },
      skillScaling: {
        categoryId: "special",
        parameters: {
          damage: damageLevels,
          critDamage: critDamageLevels,
        },
      },
      effects: [
        {
          id: "aria_dmg_bonus",
          type: "fixed",
          stat: "dmgBonus",
          mode: "flat",
          value: 20,
          skillScalingField: "damage",
          target: { kind: "default" },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
        {
          id: "aria_crit_dmg",
          type: "fixed",
          stat: "critDmg",
          mode: "flat",
          value: 25,
          skillScalingField: "critDamage",
          target: { kind: "default" },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
      ],
      buffModifiers: [],
    },
    {
      id: "andante_c2_boost",
      name: { zhCN: "贪心艺术核心加攻强化" },
      effects: [],
      buffModifiers: [
        {
          id: "andante_c2_params",
          operation: "addFormulaParameters",
          parameterDeltas: { rate: 19, cap: 400 },
          targetMechanismId: "andante_atk",
          targetEffectIds: ["andante_atk_flat"],
          legacyEffectId: "yaojiayin-cinema-2-core-atk-delta",
          legacyTeamEffectId: "yaojiayin_cinema_2_core_atk_delta",
          label: { zhCN: "核心被动加攻比例 +19%，上限 +400" },
        },
      ],
    },
  ]
  baseAstra.combatBuffs.corePassive = {
    ...baseAstra.combatBuffs.corePassive,
    mechanismRef: { mechanismId: "andante_atk" },
    effectIds: { andante_atk_flat: "yaojiayin-core-andante-atk" },
    effects: [],
    buffModifiers: [],
  }
  baseAstra.combatBuffs.skillBuffs = [
    {
      ...baseAstra.combatBuffs.skillBuffs[0],
      id: "aria_buff",
      name: { zhCN: "咏叹华彩（{level}级）" },
      mechanismRef: { mechanismId: "aria_buff" },
      effectIds: {
        aria_dmg_bonus: "yaojiayin-special-aria-dmg-bonus",
        aria_crit_dmg: "yaojiayin-special-aria-crit-dmg",
      },
      effects: [],
      buffModifiers: [],
    },
  ]
  baseAstra.combatBuffs.cinemaBuffs = baseAstra.combatBuffs.cinemaBuffs.map((buff: any) =>
    Number(buff.cinemaLevel) === 2
      ? {
          ...buff,
          mechanismRef: { mechanismId: "andante_c2_boost" },
          modifierIds: { andante_c2_params: "yaojiayin-cinema-2-core-atk-boost" },
          effects: [],
          buffModifiers: [],
        }
      : buff.mechanismRef
        ? inlineCinemaBuffFromReal(buff, agentsJson.agents.find((item: any) => item.id === "yaojiayin")!)
        : buff,
  )

  const teammateGroup = {
    id: "yaojiayin",
    name: { zhCN: "耀嘉音" },
    attribute: "ether",
    specialty: "support",
    images: baseAstra.images,
    buffs: [
      {
        id: "yaojiayin.core_andante_atk",
        source: { zhCN: "核心被动" },
        description: { zhCN: "如歌的行板加攻" },
        scope: "inCombat",
        mechanismRef: { agentId: "yaojiayin", mechanismId: "andante_atk" },
        effectIds: { andante_atk_flat: "yaojiayin_core_andante_atk_flat" },
        effects: [],
        buffModifiers: [],
      },
      {
        id: "yaojiayin.special_aria_buff",
        source: { zhCN: "特殊技" },
        description: { zhCN: "全队增伤{damage}%，暴伤{critDamage}%。" },
        scope: "inCombat",
        mechanismRef: { agentId: "yaojiayin", mechanismId: "aria_buff" },
        effectIds: {
          aria_dmg_bonus: "yaojiayin_special_aria_dmg_bonus",
          aria_crit_dmg: "yaojiayin_special_aria_crit_dmg",
        },
        effects: [],
        buffModifiers: [],
      },
      {
        id: "yaojiayin.cinema_2.core_andante_atk_bonus",
        source: { zhCN: "影画二" },
        description: { zhCN: "核心加攻比例额外+19%，上限+400。" },
        scope: "inCombat",
        mechanismRef: { agentId: "yaojiayin", mechanismId: "andante_c2_boost" },
        modifierIds: { andante_c2_params: "yaojiayin_cinema_2_core_atk_boost" },
        effects: [],
        buffModifiers: [],
      },
    ],
  }
  return { agent: baseAstra, teammateGroup }
}

function makePhase3bZhaoFixture() {
  const baseZhao = structuredClone(agentsJson.agents.find(item => item.id === "zhao")!)
  baseZhao.combatBuffs.skillBuffs = baseZhao.combatBuffs.skillBuffs.filter((buff: any) => buff.id !== "charged_verdict")
  baseZhao.combatBuffs.sharedMechanisms = [
    {
      id: "cohesion",
      name: { zhCN: "凝聚力" },
      effects: [
        {
          id: "cohesion_dmg",
          type: "formula",
          stat: "dmgBonus",
          mode: "flat",
          target: { kind: "default" },
          source: {
            kind: "outOfCombatStat",
            stat: "hp",
            unit: "storedValue",
            variable: "x",
            label: { zhCN: "照的初始最大生命值" },
            defaultValue: 27000,
            min: 15000,
            max: 27000,
            step: 400,
          },
          formula: {
            expression: "clamp(floor((x - 15000) / 400) + 10, 10, 40)",
            valueUnit: "storedPercent",
          },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
      ],
      buffModifiers: [],
    },
    {
      id: "cinema_2_heal_atk",
      name: { zhCN: "黑枝前辈回血加攻" },
      effects: [
        {
          id: "heal_atk_pct",
          type: "fixed",
          stat: "atkPct",
          mode: "pct",
          basis: "outOfCombatAtk",
          value: 20,
          teamValue: 15,
          target: { kind: "default" },
          coverage: { default: 1, min: 0, max: 1, step: 0.1 },
        },
      ],
      buffModifiers: [],
    },
  ]
  baseZhao.combatBuffs.additionalAbility = {
    ...baseZhao.combatBuffs.additionalAbility,
    mechanismRef: { mechanismId: "cohesion" },
    effectIds: { cohesion_dmg: "zhao-additional-cohesion-dmg" },
    effects: [],
    buffModifiers: [],
  }
  baseZhao.combatBuffs.cinemaBuffs = baseZhao.combatBuffs.cinemaBuffs.map((buff: any) =>
    Number(buff.cinemaLevel) === 2
      ? {
          ...buff,
          mechanismRef: { mechanismId: "cinema_2_heal_atk" },
          effectIds: { heal_atk_pct: "zhao-cinema-2-heal-atk-pct" },
          effects: [],
          buffModifiers: [],
        }
      : buff.mechanismRef
        ? inlineCinemaBuffFromReal(buff, agentsJson.agents.find((item: any) => item.id === "zhao")!)
        : buff,
  )

  const teammateGroup = {
    id: "zhao",
    name: { zhCN: "照" },
    attribute: "ice",
    specialty: "defense",
    images: baseZhao.images,
    buffs: [
      {
        id: "zhao.additional.cohesion",
        source: { zhCN: "额外能力：凝聚力" },
        description: { zhCN: "照处于任意以太帷幕时全队增伤10%-40%。" },
        scope: "inCombat",
        mechanismRef: { agentId: "zhao", mechanismId: "cohesion" },
        effectIds: { cohesion_dmg: "effect_zhao_hp_to_dmg" },
        effects: [],
        buffModifiers: [],
      },
      {
        id: "zhao.cinema_2.heal_team_atk_pct",
        source: { zhCN: "影画二" },
        description: { zhCN: "生命回复时队友攻击力提升15%。" },
        scope: "inCombat",
        mechanismRef: { agentId: "zhao", mechanismId: "cinema_2_heal_atk" },
        effectIds: { heal_atk_pct: "zhao_cinema_2_team_atk_pct" },
        effects: [],
        buffModifiers: [],
      },
    ],
  }
  return { agent: baseZhao, teammateGroup }
}

describe("shared mechanism maintenance editors", () => {
  it("does not mutate a draft that has no sharedMechanisms field on mount", () => {
    const plainAgent = { id: "plain_agent", name: { zhCN: "普通角色" }, combatBuffs: { skillBuffs: [], buffModifiers: [] } }
    const before = JSON.stringify(plainAgent)
    const wrapper = mount(SharedMechanismEditor, { props: { model: plainAgent, catalog } })
    expect(JSON.stringify(plainAgent)).toBe(before)
    wrapper.unmount()
  })

  it("edits the single shared mechanism definition and locks referenced mechanism identifiers", () => {
    const robin = structuredClone(agentsJson.agents.find(item => item.id === "robin")!)
    const wrapper = mount(SharedMechanismEditor, { props: { model: robin, catalog } })
    const cards = wrapper.findAll(".shared-mechanism-card")
    expect(cards.length).toBe(7)
    expect(wrapper.text()).toContain("守护咏叹")
    expect(wrapper.text()).toContain("重音节拍")
    expect(wrapper.findAllComponents(EffectRulesEditor).length).toBeGreaterThanOrEqual(1)

    const idInputs = cards[0].findAllComponents(NInput).filter(input => (input.props("disabled") === true))
    expect(idInputs.length).toBeGreaterThanOrEqual(1)
    wrapper.unmount()
  })

  it("renders read-only projected preview for linked teammate buffs and editable rules for standalone buffs", () => {
    const group = structuredClone(combatBuffsJson.teammates.find(item => item.id === "robin")!)
    const linked = group.buffs.find(item => item.id === "robin.special.guardian_aria")!
    const linkedWrapper = mount(BuffBodyEditor, {
      props: { model: linked, group, catalog },
    })
    expect(linkedWrapper.findComponent(EffectRulesEditor).exists()).toBe(false)
    expect(linkedWrapper.findAll(".linked-mechanism-preview p").some(node => node.text().includes("800"))).toBe(true)
    expect(linkedWrapper.text()).not.toContain("公式无效")
    linkedWrapper.unmount()

    const standalone = group.buffs.find(item => item.id === "robin.cinema_6.sky_bird_destination")!
    const standaloneWrapper = mount(BuffBodyEditor, {
      props: { model: standalone, group, catalog },
    })
    expect(standaloneWrapper.findComponent(EffectRulesEditor).exists()).toBe(true)
    standaloneWrapper.unmount()
  })

  it("supports addFormulaParameters deltas, fixed LV12 auto-sync, and reverse-ref lock across corePassive/cinemaBuffs", () => {
    const { agent, teammateGroup } = makePhase3bAstraFixture()
    const syntheticCatalog = {
      ...catalog,
      agents: { agents: [agent] },
      combatBuffs: { teammates: [teammateGroup] },
    }
    const wrapper = mount(SharedMechanismEditor, { props: { model: agent, catalog: syntheticCatalog } })
    const cards = wrapper.findAll(".shared-mechanism-card")
    expect(cards.length).toBe(3)

    // All three mechanisms are referenced (by corePassive, skillBuffs, cinemaBuffs + teammates) -> delete disabled
    for (const card of cards) {
      const deleteBtn = card.findAllComponents(NButton).find(btn => btn.attributes("title")?.includes("删除共享机制"))
      expect(deleteBtn?.props("disabled")).toBe(true)
      expect(card.find(".shared-mechanism-ref-tags").text()).toContain("主控")
      expect(card.find(".shared-mechanism-ref-tags").text()).toContain("队友")
    }

    // Editing LV12 in the 16-level table syncs fixed rule.value via skillScalingField
    const ariaCard = cards[1]
    expect(ariaCard.text()).toContain("LV12（基础）")
    const rows = ariaCard.findAll(".skill-multiplier-table tbody tr")
    const lv12Input = rows[0].findAllComponents(NInputNumber)[11]
    lv12Input.vm.$emit("update:value", 21)
    expect(agent.combatBuffs.sharedMechanisms[1].skillScaling.parameters.damage[11]).toBe(21)
    expect(agent.combatBuffs.sharedMechanisms[1].effects[0].value).toBe(21)

    // addFormulaParameters shows Chinese parameter delta controls and updates parameterDeltas
    const c2Card = cards[2]
    expect(c2Card.text()).toContain("公式参数增量")
    expect(c2Card.text()).toContain("比例增量")
    expect(c2Card.text()).toContain("上限增量")
    const rateDeltaInput = c2Card.findAll("label").find(node => node.text().includes("比例增量"))!.getComponent(NInputNumber)
    expect(rateDeltaInput.props("value")).toBe(19)
    rateDeltaInput.vm.$emit("update:value", 21)
    expect(agent.combatBuffs.sharedMechanisms[2].buffModifiers[0].parameterDeltas.rate).toBe(21)
    wrapper.unmount()
  })

  it("renders read-only linked previews on both raw and expanded AgentEditor and BuffBodyEditor entries for Astra and Zhao", () => {
    const astra = makePhase3bAstraFixture()
    const zhao = makePhase3bZhaoFixture()
    const syntheticCatalog = {
      ...catalog,
      agents: { agents: [astra.agent, zhao.agent] },
      combatBuffs: { teammates: [astra.teammateGroup, zhao.teammateGroup] },
    }

    // Astra AgentEditor: raw AND expanded drafts render read-only previews for corePassive, skillBuffs, cinemaBuffs
    for (const draft of [structuredClone(astra.agent), projectAgentSelfMechanismBuffs(structuredClone(astra.agent))]) {
      const wrapper = mount(AgentEditor, { props: { model: draft, catalog: syntheticCatalog } })
      expect(wrapper.get('[data-testid="linked-self-preview-corePassive"]').text()).toContain("比例=35")
      expect(wrapper.get('[data-testid="linked-self-preview-skill-0"]').text()).toContain("20%")
      expect(wrapper.get('[data-testid="linked-self-preview-skill-0"]').text()).toContain("25%")
      expect(wrapper.get('[data-testid="linked-self-preview-cinema-2"]').text()).toContain("核心被动加攻比例 +19%，上限 +400")
      wrapper.unmount()
    }

    // Astra BuffBodyEditor: raw AND expanded teammate C2 modifier preview
    const expandedAstraGroup = projectTeammateGroupMechanismBuffs(structuredClone(astra.teammateGroup), [astra.agent])
    for (const group of [structuredClone(astra.teammateGroup), expandedAstraGroup]) {
      const c2Buff = group.buffs.find((buff: any) => buff.id === "yaojiayin.cinema_2.core_andante_atk_bonus")!
      const wrapper = mount(BuffBodyEditor, { props: { model: c2Buff, group, catalog: syntheticCatalog } })
      expect(wrapper.findComponent(EffectRulesEditor).exists()).toBe(false)
      expect(wrapper.find(".linked-mechanism-preview").text()).toContain("核心被动加攻比例 +19%，上限 +400")
      expect(wrapper.text()).not.toContain("andante_c2_boost")
      wrapper.unmount()
    }

    // Zhao AgentEditor & BuffBodyEditor: self C2 = 20%, team C2 = 15%, additionalAbility Cohesion linked preview
    const zhaoAgentWrapper = mount(AgentEditor, { props: { model: structuredClone(zhao.agent), catalog: syntheticCatalog } })
    expect(zhaoAgentWrapper.get('[data-testid="linked-self-preview-additionalAbility"]').text()).toContain("clamp")
    expect(zhaoAgentWrapper.get('[data-testid="linked-self-preview-cinema-2"]').text()).toContain("20%")
    zhaoAgentWrapper.unmount()

    const zhaoTeamC2 = zhao.teammateGroup.buffs.find((buff: any) => buff.id === "zhao.cinema_2.heal_team_atk_pct")!
    const zhaoTeamWrapper = mount(BuffBodyEditor, { props: { model: zhaoTeamC2, group: zhao.teammateGroup, catalog: syntheticCatalog } })
    expect(zhaoTeamWrapper.findComponent(EffectRulesEditor).exists()).toBe(false)
    expect(zhaoTeamWrapper.find(".linked-mechanism-preview").text()).toContain("15%")
    expect(zhaoTeamWrapper.find(".linked-mechanism-preview").text()).not.toContain("20%")
    zhaoTeamWrapper.unmount()
  })
})

function makeScaleFormulaCoverageAgentFixture() {
  const baseLucy = structuredClone(agentsJson.agents.find((item: any) => item.id === "lucy")!)
  // Clear Lucy's real priority target because this synthetic test zeroes cheer_on's `rate` parameter (making cap unsolvable).
  if (baseLucy.preferredDriveDiscs) delete baseLucy.preferredDriveDiscs.optimizationPriorities
  // Add a shared mechanism template using scaleFormulaParameterByCoverage:
  // coverage is read from an effect inside this mechanism itself (no cross-mechanism sourceBuffId)
  // and scales a declared formula parameter on cheer_on.cheer_on_atk.
  baseLucy.combatBuffs.sharedMechanisms.push({
    id: "cheer_on_scale_link",
    name: { zhCN: "覆盖率缩放示例机制" },
    effects: [
      {
        id: "scale_source_primary",
        type: "fixed",
        stat: "penRatio",
        mode: "flat",
        value: 1.6,
        target: { kind: "default" },
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
      },
      {
        id: "scale_source_secondary",
        type: "fixed",
        stat: "dmgBonus",
        mode: "flat",
        value: 12,
        target: { kind: "default" },
        coverage: { default: 0.6, min: 0, max: 1, step: 0.1 },
      },
    ],
    buffModifiers: [
      {
        id: "scale_bonus_by_link",
        operation: "scaleFormulaParameterByCoverage",
        sourceEffectId: "scale_source_primary",
        targetMechanismId: "cheer_on",
        targetEffectIds: ["cheer_on_atk"],
        parameter: "bonus",
        baseValue: 1.6,
        label: { zhCN: "按本机制规则覆盖率缩放固定加成参数" },
      },
    ],
  })
  // Exercise the raw, linked consumer as well as the template. Its target is
  // also a link and has no inline effects until the validator projects it.
  Object.assign(baseLucy.combatBuffs.additionalAbility, {
    mechanismRef: { mechanismId: "cheer_on_scale_link" },
    effectIds: { scale_source_primary: "scale_src_1", scale_source_secondary: "scale_src_2" },
  })
  return baseLucy
}

describe("SharedMechanismEditor scaleFormulaParameterByCoverage", () => {
  it("renders Chinese controls, edits own-mechanism sourceEffectId/parameter/baseValue including 0, preserves IDs and passes save/reload validation", async () => {
    const agent = makeScaleFormulaCoverageAgentFixture()
    const beforeMount = JSON.stringify(agent)
    const wrapper = mount(SharedMechanismEditor, { props: { model: agent, catalog } })

    // Mounting must not mutate a valid draft
    expect(JSON.stringify(agent)).toBe(beforeMount)

    const cards = wrapper.findAll(".shared-mechanism-card")
    expect(cards).toHaveLength(3)
    const scaleCard = cards[2]!
    const modCard = scaleCard.get(".modifier-card")
    const modText = modCard.text()

    // Displays Chinese operation and scale controls rather than falling back to multiplyResolvedValue / 倍率
    expect(modText).toContain("按规则覆盖率缩放公式参数")
    expect(modText).toContain("来源效果（本机制内）")
    expect(modText).toContain("目标公式参数")
    expect(modText).toContain("参数基准值")
    expect(modText).not.toContain("scaleFormulaParameterByCoverage")
    expect(modCard.find(".modifier-factor").exists()).toBe(false)
    expect(modCard.find(".shared-modifier-deltas").exists()).toBe(false)

    // Source effect options only come from modifier's own mechanism (no cross-mechanism effects, no sourceBuffId control)
    const scaleBlock = modCard.get(".shared-modifier-scale")
    const sourceField = scaleBlock.get('[data-layout-field="scale-source-effect"]')
    const sourceSelect = sourceField.getComponent(NSelect)
    const sourceOptions = (sourceSelect.props("options") as Array<{ value: string, label: string }>) ?? []
    expect(sourceOptions.map(item => item.value)).toEqual(["scale_source_primary", "scale_source_secondary"])
    expect(sourceOptions.map(item => item.value)).not.toContain("cheer_on_atk")
    expect(scaleBlock.text()).not.toContain("来源 Buff")

    // Target formula parameter options show Chinese labels from target mechanism's formula rule
    const paramField = scaleBlock.get('[data-layout-field="scale-target-parameter"]')
    const paramSelect = paramField.getComponent(NSelect)
    const paramOptions = (paramSelect.props("options") as Array<{ value: string, label: string }>) ?? []
    expect(paramOptions).toEqual(expect.arrayContaining([
      { value: "rate", label: "比例" },
      { value: "bonus", label: "固定加成" },
    ]))

    // Base value input renders existing 1.6
    const baseValueField = scaleBlock.get('[data-layout-field="scale-base-value"]')
    const baseValueInput = baseValueField.getComponent(NInputNumber)
    expect((baseValueInput.find("input").element as HTMLInputElement).value).toBe("1.6")

    // Real interactive edits: change sourceEffectId, parameter, and set baseValue to 0
    await sourceSelect.vm.$emit("update:value", "scale_source_secondary")
    await paramSelect.vm.$emit("update:value", "rate")
    await baseValueInput.vm.$emit("update:value", 0)

    const modifier = agent.combatBuffs.sharedMechanisms[2].buffModifiers[0]
    expect(modifier.id).toBe("scale_bonus_by_link")
    expect(modifier.operation).toBe("scaleFormulaParameterByCoverage")
    expect(modifier.sourceEffectId).toBe("scale_source_secondary")
    expect(modifier.sourceBuffId).toBeUndefined()
    expect(modifier.parameter).toBe("rate")
    expect(modifier.baseValue).toBe(0)
    expect(modifier.factor).toBeUndefined()
    expect(modifier.value).toBeUndefined()
    expect(modifier.parameterDeltas).toBeUndefined()
    expect(wrapper.emitted("change")?.length).toBeGreaterThanOrEqual(3)

    // Save / reload round-trip preserves IDs, 0 baseValue, and passes core maintenance validation
    const reloaded = prepareDraft("agents", JSON.parse(JSON.stringify(agent)))
    const validation = validateMaintenanceItem("agents", reloaded, {
      combatBuffs: combatBuffsJson,
      agentSkills: agentSkillsJson.agentSkills,
    })
    expect(validation.ok, JSON.stringify(validation.errors)).toBe(true)
    expect(validation.errors).toEqual([])

    const reloadedModifier = reloaded.combatBuffs.sharedMechanisms[2].buffModifiers[0]
    expect(reloadedModifier).toMatchObject({
      id: "scale_bonus_by_link",
      operation: "scaleFormulaParameterByCoverage",
      sourceEffectId: "scale_source_secondary",
      targetMechanismId: "cheer_on",
      targetEffectIds: ["cheer_on_atk"],
      parameter: "rate",
      baseValue: 0,
    })
    expect(Object.prototype.hasOwnProperty.call(reloadedModifier, "sourceBuffId")).toBe(false)

    // Remounting with reloaded draft renders 0 accurately and stays on scaleFormulaParameterByCoverage
    const remounted = mount(SharedMechanismEditor, { props: { model: reloaded, catalog } })
    const reloadedBaseInput = remounted.findAll(".shared-mechanism-card")[2]!
      .get('[data-layout-field="scale-base-value"]')
      .getComponent(NInputNumber)
      .find("input")
    expect((reloadedBaseInput.element as HTMLInputElement).value).toBe("0")
    expect(remounted.findAll(".shared-mechanism-card")[2]!.text()).toContain("按规则覆盖率缩放公式参数")

    // Maintenance labels & masked preview stay clean
    expect(fieldLabel("sourceEffectId")).toBe("来源效果")
    expect(fieldLabel("sourceBuffId")).toBe("来源 Buff")
    const preview = maskedPreview(reloadedModifier)
    expect(preview.operation).toBe("scaleFormulaParameterByCoverage")
    expect(preview.parameter).toBe("rate")
    expect(preview.baseValue).toBe(0)
    expect(Object.keys(preview)).not.toContain("sourceEffectId")
    expect(Object.keys(preview)).not.toContain("sourceBuffId")

    remounted.unmount()
    wrapper.unmount()
  })

  it("clears inapplicable fields across operation switches and surfaces/clears illegal cross-mechanism sourceBuffId", async () => {
    const agent = makeScaleFormulaCoverageAgentFixture()
    const modifier = agent.combatBuffs.sharedMechanisms[2].buffModifiers[0]
    // Inject illegal cross-mechanism sourceBuffId to verify anti-case warning without mount mutation
    modifier.sourceBuffId = "agent:lucy.skill.cheer_on"
    const snapshotWithInvalid = JSON.stringify(agent)

    const invalidValidation = validateMaintenanceItem("agents", prepareDraft("agents", JSON.parse(snapshotWithInvalid)), {
      combatBuffs: combatBuffsJson,
      agentSkills: agentSkillsJson.agentSkills,
    })
    expect(invalidValidation.ok).toBe(false)
    expect(invalidValidation.errors.join("\n")).toContain("sourceBuffId")

    const wrapper = mount(SharedMechanismEditor, { props: { model: agent, catalog } })
    expect(JSON.stringify(agent)).toBe(snapshotWithInvalid)

    const modCard = () => wrapper.findAll(".shared-mechanism-card")[2]!.get(".modifier-card")
    const opSelect = () => modCard().findAllComponents(NSelect)[0]!

    // Alert is shown for illegal cross-mechanism sourceBuffId, and clicking clear removes it
    expect(modCard().get('[role="alert"]').text()).toContain("不支持跨机制来源 Buff")
    const clearBtn = modCard().findAllComponents(NButton).find(btn => btn.text().includes("清除跨机制来源"))!
    await clearBtn.trigger("click")
    expect(Object.prototype.hasOwnProperty.call(modifier, "sourceBuffId")).toBe(false)
    expect(modCard().find('[role="alert"]').exists()).toBe(false)

    // Switch from scaleFormulaParameterByCoverage -> multiplyResolvedValue: clears scale fields, sets factor, keeps id
    await opSelect().vm.$emit("update:value", "multiplyResolvedValue")
    expect(modifier.id).toBe("scale_bonus_by_link")
    expect(modifier.operation).toBe("multiplyResolvedValue")
    expect(modifier.factor).toBe(1.25)
    expect(modifier.parameter).toBeUndefined()
    expect(modifier.baseValue).toBeUndefined()
    expect(modifier.sourceEffectId).toBeUndefined()
    expect(modifier.sourceBuffId).toBeUndefined()
    expect(modCard().find(".shared-modifier-scale").exists()).toBe(false)

    // Switch multiplyResolvedValue -> addValue: clears factor, keeps scale fields absent
    await opSelect().vm.$emit("update:value", "addValue")
    expect(modifier.operation).toBe("addValue")
    expect(modifier.value).toBe(10)
    expect(modifier.factor).toBeUndefined()
    expect(modifier.parameter).toBeUndefined()

    // Switch addValue -> addFormulaParameters -> scaleFormulaParameterByCoverage: clears value/parameterDeltas and restores valid scale defaults
    await opSelect().vm.$emit("update:value", "addFormulaParameters")
    modifier.parameterDeltas = { bonus: 5 }
    await opSelect().vm.$emit("update:value", "scaleFormulaParameterByCoverage")
    expect(modifier.id).toBe("scale_bonus_by_link")
    expect(modifier.operation).toBe("scaleFormulaParameterByCoverage")
    expect(modifier.factor).toBeUndefined()
    expect(modifier.value).toBeUndefined()
    expect(modifier.parameterDeltas).toBeUndefined()
    expect(modifier.sourceBuffId).toBeUndefined()
    expect(modifier.sourceEffectId).toBe("scale_source_primary")
    expect(modifier.parameter).toBe("rate")
    expect(modifier.baseValue).toBe(1)

    const validationAfterSwitch = validateMaintenanceItem("agents", prepareDraft("agents", JSON.parse(JSON.stringify(agent))), {
      combatBuffs: combatBuffsJson,
      agentSkills: agentSkillsJson.agentSkills,
    })
    expect(validationAfterSwitch.ok, JSON.stringify(validationAfterSwitch.errors)).toBe(true)

    // Switch scaleFormulaParameterByCoverage -> followBuffCoverage: clears all scale fields cleanly
    await opSelect().vm.$emit("update:value", "followBuffCoverage")
    expect(modifier.operation).toBe("followBuffCoverage")
    expect(modifier.parameter).toBeUndefined()
    expect(modifier.baseValue).toBeUndefined()
    expect(modifier.sourceEffectId).toBeUndefined()
    expect(modifier.sourceBuffId).toBeUndefined()
    expect(modifier.factor).toBeUndefined()
    expect(modifier.value).toBeUndefined()
    expect(modifier.parameterDeltas).toBeUndefined()

    const validationFollow = validateMaintenanceItem("agents", prepareDraft("agents", JSON.parse(JSON.stringify(agent))), {
      combatBuffs: combatBuffsJson,
      agentSkills: agentSkillsJson.agentSkills,
    })
    expect(validationFollow.ok, JSON.stringify(validationFollow.errors)).toBe(true)

    // Same-mechanism target & non-formula target hint anti-case
    await opSelect().vm.$emit("update:value", "scaleFormulaParameterByCoverage")
    const targetMechSelect = modCard().findAllComponents(NSelect)[1]!
    const targetMechOptions = (targetMechSelect.props("options") as Array<{ value: string, label: string }>) ?? []
    expect(targetMechOptions.some(item => item.value === "cheer_on_scale_link" && item.label.includes("本机制"))).toBe(true)
    await targetMechSelect.vm.$emit("update:value", "cheer_on_scale_link")
    const targetEffectSelect = modCard().findAllComponents(NSelect)[2]!
    await targetEffectSelect.vm.$emit("update:value", ["scale_source_primary"])
    expect(modCard().get('[role="alert"]').text()).toContain("只能修饰公式规则")

    const nonFormulaValidation = validateMaintenanceItem("agents", prepareDraft("agents", JSON.parse(JSON.stringify(agent))), {
      combatBuffs: combatBuffsJson,
      agentSkills: agentSkillsJson.agentSkills,
    })
    expect(nonFormulaValidation.ok).toBe(false)
    expect(nonFormulaValidation.errors.join("\n")).toContain("只能修饰公式")

    wrapper.unmount()
  })
})

describe("maintenance optimization priority editor and shared mechanism reference guard", () => {
  it("renders defaultObjectiveMode, dynamic multi-tier previews for Lucy/Lucia/Yaojiayin, source switching, and disabled lock", async () => {
    const lucy = prepareDraft("agents", structuredClone(agentsJson.agents.find(item => item.id === "lucy")!))
    const lucyWrapper = mount(AgentEditor, { props: { model: lucy, catalog } })

    expect(lucyWrapper.find('[data-testid="agent-optimization-priorities-card"]').exists()).toBe(true)
    const modeSelect = lucyWrapper.get('[data-testid="agent-default-objective-mode"]').getComponent(NSelect)
    expect(modeSelect.props("value")).toBe("auto")

    const lucyPreview = lucyWrapper.get('[data-testid="agent-priority-dynamic-preview"]').text()
    expect(lucyPreview).toContain("LV12 2,266")
    expect(lucyPreview).toContain("LV14 2,083")
    expect(lucyPreview).toContain("LV16 1,923")

    // Default objective mode switches cleanly between damage/priority/auto
    await modeSelect.vm.$emit("update:value", "damage")
    expect(lucy.preferredDriveDiscs.defaultObjectiveMode).toBe("damage")
    await modeSelect.vm.$emit("update:value", "auto")
    expect("defaultObjectiveMode" in lucy.preferredDriveDiscs).toBe(false)

    // Switch target source from mechanismCap -> fixed value -> back to mechanismCap
    const sourceSelect = lucyWrapper.get('[data-testid="priority-target-source-0"]')
    expect((sourceSelect.element as HTMLSelectElement).value).toBe("mechanismCap")
    const mechSelect = lucyWrapper.get('[data-testid="priority-mechanism-select-0"]')
    expect(mechSelect.text()).toContain("加油！（攻击 2,266）")

    await sourceSelect.setValue("fixed")
    expect(lucy.preferredDriveDiscs.optimizationPriorities[0]).toEqual({ type: "reach", stat: "atk", value: 2266 })
    expect(lucyWrapper.find('[data-testid="agent-priority-dynamic-preview"]').exists()).toBe(false)

    await lucyWrapper.get('[data-testid="priority-target-source-0"]').setValue("mechanismCap")
    expect(lucy.preferredDriveDiscs.optimizationPriorities[0]).toEqual({
      type: "reach",
      stat: "atk",
      targetSource: { kind: "mechanismCap", mechanismId: "cheer_on" },
    })
    expect(lucyWrapper.find('[data-testid="agent-priority-dynamic-preview"]').exists()).toBe(true)

    // Disabled state locks mode select, priority controls, source toggle, and mechanism selector
    await lucyWrapper.setProps({ disabled: true })
    expect(lucyWrapper.get('[data-testid="agent-default-objective-mode"]').getComponent(NSelect).props("disabled")).toBe(true)
    expect((lucyWrapper.get('[data-testid="priority-target-source-0"]').element as HTMLSelectElement).disabled).toBe(true)
    expect((lucyWrapper.get('[data-testid="priority-mechanism-select-0"]').element as HTMLSelectElement).disabled).toBe(true)
    expect((lucyWrapper.get('[data-testid="priority-add-btn"]').element as HTMLButtonElement).disabled).toBe(true)
    lucyWrapper.unmount()

    // Lucia: identical across LV12–LV16 collapses to a single chip
    const lucia = prepareDraft("agents", structuredClone(agentsJson.agents.find(item => item.id === "lucia_elowen")!))
    const luciaWrapper = mount(AgentEditor, { props: { model: lucia, catalog } })
    const luciaPreview = luciaWrapper.get('[data-testid="agent-priority-dynamic-preview"]').text()
    expect(luciaPreview).toContain("LV12–LV16 恒为 24,000")
    luciaWrapper.unmount()

    // Yaojiayin: cinema 2 modifier & core passive scaling both preview accurately
    const yaojiayin = prepareDraft("agents", structuredClone(agentsJson.agents.find(item => item.id === "yaojiayin")!))
    const yaoWrapper = mount(AgentEditor, { props: { model: yaojiayin, catalog } })
    const yaoPreview = yaoWrapper.get('[data-testid="agent-priority-dynamic-preview"]').text()
    expect(yaoPreview).toContain("核心 F · 0 影 3,429")
    expect(yaoPreview).toContain("核心 F · 2 影 2,963")
    expect(yaoPreview).toContain("核 0 5,455")
    expect(yaoPreview).toContain("核 C 4,286")
    expect(yaoPreview).toContain("核 F 3,429")
    yaoWrapper.unmount()
  })

  it("displays priority reference badge and locks deletion when a mechanism is referenced only by optimizationPriorities", () => {
    const standaloneAgent = {
      id: "priority_only_agent",
      name: { zhCN: "测试角色" },
      combatBuffs: {
        corePassive: null,
        additionalAbility: null,
        skillBuffs: [],
        cinemaBuffs: [],
        sharedMechanisms: [
          {
            id: "only_priority_mech",
            name: { zhCN: "仅供优化目标引用的机制" },
            effects: [
              {
                id: "cap_rule",
                type: "formula",
                stat: "atkFlat",
                mode: "flat",
                target: { kind: "default" },
                source: { kind: "outOfCombatStat", stat: "atk", unit: "storedValue", variable: "x" },
                formula: { expression: "clamp(x * 0.25, 0, 600)", valueUnit: "storedValue", parameters: {} },
              },
            ],
            buffModifiers: [],
          },
        ],
      },
      preferredDriveDiscs: {
        optimizationPriorities: [
          { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "only_priority_mech" } },
          { type: "output" },
        ],
      },
    }
    const wrapper = mount(SharedMechanismEditor, {
      props: { model: standaloneAgent, catalog: { ...catalog, agents: { agents: [standaloneAgent] }, combatBuffs: { teammates: [] } } },
    })
    const card = wrapper.get(".shared-mechanism-card")
    expect(card.get(".shared-mechanism-ref-tags").text()).toContain("优化目标 · 局外攻击力")
    const deleteBtn = card.findAllComponents(NButton).find(btn => btn.attributes("title")?.includes("删除共享机制"))
    expect(deleteBtn?.props("disabled")).toBe(true)
    const idInput = card.findAllComponents(NInput).find(input => input.props("value") === "only_priority_mech")
    expect(idInput?.props("disabled")).toBe(true)
    wrapper.unmount()
  })
})
