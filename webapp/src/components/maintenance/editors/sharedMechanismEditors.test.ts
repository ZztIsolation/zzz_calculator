import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import { NButton, NInput, NInputNumber, NSelect } from "naive-ui"
import BuffModifiersEditor from "../BuffModifiersEditor.vue"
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

  it("supports Phase 4A Lucy followBuffCoverage & bonus label, Lucia 4 linked + C2/C6 editable, and BuffModifiersEditor followBuffCoverage", () => {
    const lucy = structuredClone(agentsJson.agents.find(item => item.id === "lucy")!)
    const lucyGroup = structuredClone(combatBuffsJson.teammates.find(item => item.id === "lucy")!)
    const lucia = structuredClone(agentsJson.agents.find(item => item.id === "lucia_elowen")!)
    const luciaGroup = structuredClone(combatBuffsJson.teammates.find(item => item.id === "lucia_elowen")!)

    // Lucy SharedMechanismEditor: Chinese "固定加成", cross-mechanism ref tag on cheer_on, followBuffCoverage hides factor/value/deltas
    const lucyMechWrapper = mount(SharedMechanismEditor, { props: { model: lucy, catalog } })
    const lucyCards = lucyMechWrapper.findAll(".shared-mechanism-card")
    expect(lucyCards).toHaveLength(2)
    expect(lucyCards[0].text()).toContain("比例")
    expect(lucyCards[0].text()).toContain("固定加成")
    expect(lucyCards[0].find(".shared-mechanism-ref-tags").text()).toContain("共享修饰 · 无规则球赛")
    expect(lucyCards[1].text()).toContain("覆盖率随目标状态折算")
    expect(lucyCards[1].text()).not.toContain("倍率")
    expect(lucyCards[1].text()).not.toContain("公式参数增量")

    // Switching modifier operation to followBuffCoverage strips factor/value/parameterDeltas
    const c4Mod = lucy.combatBuffs.sharedMechanisms[1].buffModifiers[0]
    const opSelect = lucyCards[1].findAllComponents(NSelect).find(sel => sel.props("value") === "followBuffCoverage")!
    opSelect.vm.$emit("update:value", "multiplyResolvedValue")
    expect(c4Mod.operation).toBe("multiplyResolvedValue")
    expect(c4Mod.factor).toBe(1.25)
    opSelect.vm.$emit("update:value", "followBuffCoverage")
    expect(c4Mod.operation).toBe("followBuffCoverage")
    expect(c4Mod.factor).toBeUndefined()
    expect(c4Mod.value).toBeUndefined()
    expect(c4Mod.parameterDeltas).toBeUndefined()
    lucyMechWrapper.unmount()

    // Lucy AgentEditor raw & expanded previews
    for (const draft of [structuredClone(lucy), projectAgentSelfMechanismBuffs(structuredClone(lucy))]) {
      const w = mount(AgentEditor, { props: { model: draft, catalog } })
      expect(w.get('[data-testid="linked-self-preview-skill-0"]').text()).toContain("固定加成=88")
      expect(w.get('[data-testid="linked-self-preview-cinema-4"]').text()).toContain("10%")
      expect(w.get('[data-testid="linked-self-preview-cinema-4"]').text()).toContain("加油！")
      w.unmount()
    }

    // Lucy BuffBodyEditor raw & expanded teammate previews
    const expandedLucyGroup = projectTeammateGroupMechanismBuffs(structuredClone(lucyGroup), [lucy])
    for (const group of [structuredClone(lucyGroup), expandedLucyGroup]) {
      const cheer = group.buffs.find((b: any) => b.id === "lucy.ex_special_cheer_on")!
      const c4 = group.buffs.find((b: any) => b.id === "lucy.cinema_4.cheer_on_crit_dmg")!
      const w1 = mount(BuffBodyEditor, { props: { model: cheer, group, catalog } })
      expect(w1.findComponent(EffectRulesEditor).exists()).toBe(false)
      expect(w1.find(".linked-mechanism-preview").text()).toContain("600")
      w1.unmount()
      const w2 = mount(BuffBodyEditor, { props: { model: c4, group, catalog } })
      expect(w2.findComponent(EffectRulesEditor).exists()).toBe(false)
      expect(w2.find(".linked-mechanism-preview").text()).toContain("10%")
      expect(w2.find(".linked-mechanism-preview").text()).toContain("加油！")
      w2.unmount()
    }

    // Lucia AgentEditor: 4 linked read-only previews + C2/C6 remain inline editable
    for (const draft of [structuredClone(lucia), projectAgentSelfMechanismBuffs(structuredClone(lucia))]) {
      const w = mount(AgentEditor, { props: { model: draft, catalog } })
      expect(w.get('[data-testid="linked-self-preview-corePassive"]').text()).toContain("20%")
      expect(w.get('[data-testid="linked-self-preview-additionalAbility"]').text()).toContain("30%")
      expect(w.get('[data-testid="linked-self-preview-skill-0"]').text()).toContain("上限=900")
      expect(w.get('[data-testid="linked-self-preview-cinema-1"]').text()).toContain("18%")
      expect(w.find('[data-testid="linked-self-preview-cinema-2"]').exists()).toBe(false)
      expect(w.find('[data-testid="linked-self-preview-cinema-6"]').exists()).toBe(false)
      w.unmount()
    }

    // Lucia BuffBodyEditor: darkbreaker read-only, C2 standalone remains editable
    const luciaTeamDarkbreaker = luciaGroup.buffs.find((b: any) => b.id === "lucia_elowen.ex_special_darkbreaker_sheer_force")!
    const wDark = mount(BuffBodyEditor, { props: { model: luciaTeamDarkbreaker, group: luciaGroup, catalog } })
    expect(wDark.findComponent(EffectRulesEditor).exists()).toBe(false)
    expect(wDark.find(".linked-mechanism-preview").text()).toContain("900")
    wDark.unmount()

    const luciaTeamC2 = luciaGroup.buffs.find((b: any) => b.id === "lucia_elowen.cinema_2_darkbreaker_sheer_dmg")!
    const wC2 = mount(BuffBodyEditor, { props: { model: luciaTeamC2, group: luciaGroup, catalog } })
    expect(wC2.findComponent(EffectRulesEditor).exists()).toBe(true)
    wC2.unmount()

    // Standalone BuffModifiersEditor supports followBuffCoverage without factor/value/skillTag
    const standaloneModel = {
      buffModifiers: [{
        id: "mod_1",
        operation: "multiplyResolvedValue",
        factor: 1.3,
        targetBuffIds: ["lucy.ex_special_cheer_on"],
        targetEffectIds: ["lucy_ex_special_cheer_on_atk"],
        label: { zhCN: "随状态折算" },
      }],
    }
    const modWrapper = mount(BuffModifiersEditor, { props: { model: standaloneModel, catalog } })
    const modSelect = modWrapper.findAllComponents(NSelect)[0]
    modSelect.vm.$emit("update:value", "followBuffCoverage")
    expect(standaloneModel.buffModifiers[0].operation).toBe("followBuffCoverage")
    expect((standaloneModel.buffModifiers[0] as any).factor).toBeUndefined()
    expect((standaloneModel.buffModifiers[0] as any).value).toBeUndefined()
    modWrapper.unmount()
  })

  it("supports Phase 4B Soukaku, Pan Yinhu, and Caesar shared mechanism editors, Chinese corePassiveScaling labels, and raw/expanded previews", () => {
    const soukaku = structuredClone(agentsJson.agents.find(item => item.id === "soukaku")!)
    const soukakuGroup = structuredClone(combatBuffsJson.teammates.find(item => item.id === "soukaku")!)
    const pan = structuredClone(agentsJson.agents.find(item => item.id === "pan_yinhu")!)
    const panGroup = structuredClone(combatBuffsJson.teammates.find(item => item.id === "pan_yinhu")!)
    const caesar = structuredClone(agentsJson.agents.find(item => item.id === "caesar_king")!)
    const caesarGroup = structuredClone(combatBuffsJson.teammates.find(item => item.id === "caesar_king")!)

    // 1. Soukaku: 3 shared mechanisms, Chinese corePassiveScaling label (no raw flyTheFlagVortexAtkRatio), raw & expanded previews, skillBuffs & C6 inline
    const soukakuMech = mount(SharedMechanismEditor, { props: { model: soukaku, catalog } })
    const soukakuCards = soukakuMech.findAll(".shared-mechanism-card")
    expect(soukakuCards).toHaveLength(3)
    expect(soukakuCards[0].text()).toContain("涡流展旗加攻系数")
    expect(soukakuCards[0].text()).not.toContain("flyTheFlagVortexAtkRatio")
    for (const card of soukakuCards) {
      const del = card.findAllComponents(NButton).find(btn => btn.attributes("title")?.includes("删除共享机制"))
      expect(del?.props("disabled")).toBe(true)
    }
    soukakuMech.unmount()

    for (const draft of [structuredClone(soukaku), projectAgentSelfMechanismBuffs(structuredClone(soukaku))]) {
      const w = mount(AgentEditor, { props: { model: draft, catalog } })
      expect(w.get('[data-testid="linked-self-preview-corePassive"]').text()).toContain("比例=0.4")
      expect(w.get('[data-testid="linked-self-preview-additionalAbility"]').text()).toContain("20%")
      expect(w.get('[data-testid="linked-self-preview-cinema-4"]').text()).toContain("10%")
      // Oni Mask skillBuff and C6 stay inline editable
      expect(w.find('[data-testid="linked-self-preview-skill-0"]').exists()).toBe(false)
      expect(w.find('[data-testid="linked-self-preview-cinema-6"]').exists()).toBe(false)
      w.unmount()
    }

    const expandedSoukakuGroup = projectTeammateGroupMechanismBuffs(structuredClone(soukakuGroup), [soukaku])
    for (const group of [structuredClone(soukakuGroup), expandedSoukakuGroup]) {
      const coreBuff = group.buffs.find((b: any) => b.id === "soukaku.core_fly_the_flag_atk")!
      const w = mount(BuffBodyEditor, { props: { model: coreBuff, group, catalog } })
      expect(w.findComponent(EffectRulesEditor).exists()).toBe(false)
      expect(w.find(".linked-mechanism-preview").text()).toContain("1000")
      w.unmount()
    }

    // 2. Pan Yinhu: 4 shared mechanisms (teammate-only Open Meridians + C6 modifier, dual-side Stupefaction + C1 followBuffCoverage)
    const panMech = mount(SharedMechanismEditor, { props: { model: pan, catalog } })
    const panCards = panMech.findAll(".shared-mechanism-card")
    expect(panCards).toHaveLength(4)
    // Open Meridians: referenced by C6 modifier & teammate core, NOT by self corePassive
    const openRefText = panCards[0].find(".shared-mechanism-ref-tags").text()
    expect(openRefText).toContain("队友")
    expect(openRefText).toContain("共享修饰")
    expect(openRefText).not.toContain("主控")
    // C6 amplify: referenced only by teammate C6
    expect(panCards[1].find(".shared-mechanism-ref-tags").text()).toContain("队友")
    expect(panCards[1].find(".shared-mechanism-ref-tags").text()).not.toContain("主控")
    // Stupefaction: referenced by self additionalAbility, cross-mechanism C1 modifier, and teammate
    const stupRefText = panCards[2].find(".shared-mechanism-ref-tags").text()
    expect(stupRefText).toContain("主控")
    expect(stupRefText).toContain("共享修饰")
    expect(stupRefText).toContain("队友")
    // C1 followBuffCoverage hides factor/deltas
    expect(panCards[3].text()).toContain("覆盖率随目标状态折算")
    expect(panCards[3].text()).not.toContain("倍率")
    panMech.unmount()

    for (const draft of [structuredClone(pan), projectAgentSelfMechanismBuffs(structuredClone(pan))]) {
      const w = mount(AgentEditor, { props: { model: draft, catalog } })
      // Self corePassive stays inline (not linked) so Pan Yinhu never gets Open Meridians sheerForce
      expect(w.find('[data-testid="linked-self-preview-corePassive"]').exists()).toBe(false)
      expect(w.get('[data-testid="linked-self-preview-additionalAbility"]').text()).toContain("20%")
      expect(w.get('[data-testid="linked-self-preview-cinema-1"]').text()).toContain("10%")
      expect(w.get('[data-testid="linked-self-preview-cinema-1"]').text()).toContain("气绝")
      w.unmount()
    }

    const expandedPanGroup = projectTeammateGroupMechanismBuffs(structuredClone(panGroup), [pan])
    for (const group of [structuredClone(panGroup), expandedPanGroup]) {
      const c6Buff = group.buffs.find((b: any) => b.id === "pan_yinhu.cinema_6_open_meridians_amplify")!
      const w6 = mount(BuffBodyEditor, { props: { model: c6Buff, group, catalog } })
      expect(w6.findComponent(EffectRulesEditor).exists()).toBe(false)
      expect(w6.find(".linked-mechanism-preview").text()).toContain("720")
      w6.unmount()

      const c1Buff = group.buffs.find((b: any) => b.id === "pan_yinhu.cinema_1_stupefaction_dmg")!
      const w1 = mount(BuffBodyEditor, { props: { model: c1Buff, group, catalog } })
      expect(w1.findComponent(EffectRulesEditor).exists()).toBe(false)
      expect(w1.find(".linked-mechanism-preview").text()).toContain("10%")
      expect(w1.find(".linked-mechanism-preview").text()).toContain("气绝")
      w1.unmount()
    }

    // 3. Caesar: 4 shared mechanisms, Chinese aegisAtkBonus label, C6 inline editable, raw/expanded previews on both sides
    const caesarMech = mount(SharedMechanismEditor, { props: { model: caesar, catalog } })
    const caesarCards = caesarMech.findAll(".shared-mechanism-card")
    expect(caesarCards).toHaveLength(4)
    expect(caesarCards[0].text()).toContain("荣光之盾加攻")
    expect(caesarCards[0].text()).not.toContain("aegisAtkBonus")
    expect(caesarCards[0].find(".shared-mechanism-ref-tags").text()).toContain("共享修饰")
    caesarMech.unmount()

    for (const draft of [structuredClone(caesar), projectAgentSelfMechanismBuffs(structuredClone(caesar))]) {
      const w = mount(AgentEditor, { props: { model: draft, catalog } })
      expect(w.get('[data-testid="linked-self-preview-corePassive"]').text()).toContain("1000")
      expect(w.get('[data-testid="linked-self-preview-additionalAbility"]').text()).toContain("25%")
      expect(w.get('[data-testid="linked-self-preview-cinema-1"]').text()).toContain("15%")
      expect(w.get('[data-testid="linked-self-preview-cinema-2"]').text()).toContain("150%")
      expect(w.find('[data-testid="linked-self-preview-cinema-6"]').exists()).toBe(false)
      w.unmount()
    }

    const expandedCaesarGroup = projectTeammateGroupMechanismBuffs(structuredClone(caesarGroup), [caesar])
    for (const group of [structuredClone(caesarGroup), expandedCaesarGroup]) {
      const c2Buff = group.buffs.find((b: any) => b.id === "caesar.cinema_2_core_atk_amplify")!
      const w2 = mount(BuffBodyEditor, { props: { model: c2Buff, group, catalog } })
      expect(w2.findComponent(EffectRulesEditor).exists()).toBe(false)
      expect(w2.find(".linked-mechanism-preview").text()).toContain("150%")
      w2.unmount()
    }
  })
})


describe("Phase 4C Qianxia & Youye shared mechanism editors", () => {
  it("renders single-source shared editors, Chinese scaling labels, raw/expanded linked previews and legacy IDs", async () => {
    const qRaw = structuredClone(agentsJson.agents.find((item: any) => item.id === "qianxia")!)
    const yRaw = structuredClone(agentsJson.agents.find((item: any) => item.id === "youye")!)
    const qGroupRaw = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "qianxia")!)
    const yGroupRaw = structuredClone(combatBuffsJson.teammates.find((item: any) => item.id === "youye")!)

    const qMech = mount(SharedMechanismEditor, { props: { model: qRaw, catalog } })
    expect(qMech.findAll(".shared-mechanism-card")).toHaveLength(6)
    expect(qMech.findAll(".shared-mechanism-card")[0]!.text()).toContain("天使协律加攻上限")
    expect(qMech.findAll(".shared-mechanism-card")[0]!.text()).not.toContain("angelicAtkCap")
    qMech.unmount()

    const yMech = mount(SharedMechanismEditor, { props: { model: yRaw, catalog } })
    expect(yMech.findAll(".shared-mechanism-card")).toHaveLength(5)
    expect(yMech.findAll(".shared-mechanism-card")[0]!.text()).toContain("狸之愿加攻上限")
    expect(yMech.findAll(".shared-mechanism-card")[0]!.text()).not.toContain("tanukiWishAtkCap")
    yMech.unmount()

    for (const draft of [structuredClone(qRaw), projectAgentSelfMechanismBuffs(structuredClone(qRaw))]) {
      const w = mount(AgentEditor, { props: { model: draft, catalog } })
      expect(w.get('[data-testid="linked-self-preview-corePassive"]').text()).toContain("上限=1050")
      expect(w.get('[data-testid="linked-self-preview-additionalAbility"]').text()).toContain("30%")
      expect(w.get('[data-testid="linked-self-preview-skill-0"]').text()).toContain("50")
      expect(w.get('[data-testid="linked-self-preview-cinema-1"]').text()).toContain("21%")
      expect(w.get('[data-testid="linked-self-preview-cinema-2"]').text()).toContain("10%")
      expect(w.get('[data-testid="linked-self-preview-cinema-4"]').text()).toContain("18%")
      // C6 stays inline: no linked preview, editable rules remain present.
      expect(w.find('[data-testid="linked-self-preview-cinema-6"]').exists()).toBe(false)
      w.unmount()
    }

    for (const draft of [structuredClone(yRaw), projectAgentSelfMechanismBuffs(structuredClone(yRaw))]) {
      const w = mount(AgentEditor, { props: { model: draft, catalog } })
      expect(w.get('[data-testid="linked-self-preview-corePassive"]').text()).toContain("上限=1200")
      expect(w.get('[data-testid="linked-self-preview-corePassive"]').text()).toContain("15%")
      expect(w.get('[data-testid="linked-self-preview-additionalAbility"]').text()).toContain("clamp((x - 100) * 0.2, 0, 20)")
      expect(w.get('[data-testid="linked-self-preview-cinema-1"]').text()).toContain("10%")
      expect(w.get('[data-testid="linked-self-preview-cinema-1"]').text()).toContain("130%")
      expect(w.get('[data-testid="linked-self-preview-cinema-2"]').text()).toContain("15%")
      expect(w.find('[data-testid="linked-self-preview-cinema-4"]').exists()).toBe(false)
      expect(w.get('[data-testid="linked-self-preview-cinema-6"]').text()).toContain("315%")
      w.unmount()
    }

    const qTeamChecks: Record<string, string[]> = {
      buff_j8kf2r9m4q: ["攻击力 +1050"],
      buff_23620b7000: ["30%"],
      buff_v6p3n8x2la: ["+50"],
      "qianxia.cinema_1.cat_gaze_def_reduction": ["21%"],
      "qianxia.cinema_2.aether_curtain_atk_pct": ["10%"],
      "qianxia.cinema_4.ultimate_team_dmg_bonus": ["18%"],
    }
    for (const group of [structuredClone(qGroupRaw), projectTeammateGroupMechanismBuffs(structuredClone(qGroupRaw), [qRaw])]) {
      for (const [buffId, snippets] of Object.entries(qTeamChecks)) {
        const buff = group.buffs.find((b: any) => b.id === buffId)!
        const w = mount(BuffBodyEditor, { props: { model: buff, group, catalog } })
        const preview = w.get(".linked-mechanism-preview").text()
        for (const s of snippets) expect(preview).toContain(s)
        expect(w.findComponent(EffectRulesEditor).exists()).toBe(false)
        w.unmount()
      }
    }

    const yTeamChecks: Record<string, string[]> = {
      buff_883a921c63: ["+1200", "+15%"],
      "youye.additional_ability.anomaly_damage_bonus": ["+20%"],
      "youye.cinema_1.amplify_additional_ability": ["10%", "130%"],
      buff_8857e98214: ["15%"],
      "youye.cinema_6.disorder_multiplier_bonus": ["315%"],
    }
    for (const group of [structuredClone(yGroupRaw), projectTeammateGroupMechanismBuffs(structuredClone(yGroupRaw), [yRaw])]) {
      for (const [buffId, snippets] of Object.entries(yTeamChecks)) {
        const buff = group.buffs.find((b: any) => b.id === buffId)!
        const w = mount(BuffBodyEditor, { props: { model: buff, group, catalog } })
        const preview = w.get(".linked-mechanism-preview").text()
        for (const s of snippets) expect(preview).toContain(s)
        if (buffId === "youye.cinema_1.amplify_additional_ability") {
          expect(buff.buffModifiers.length === 2 || (buff.modifierIds && Object.keys(buff.modifierIds).length === 2)).toBeTruthy()
        }
        expect(w.findComponent(EffectRulesEditor).exists()).toBe(false)
        w.unmount()
      }
    }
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
