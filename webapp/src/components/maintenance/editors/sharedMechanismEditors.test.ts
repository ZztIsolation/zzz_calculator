import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import { NButton, NInput, NInputNumber } from "naive-ui"
import EffectRulesEditor from "../EffectRulesEditor.vue"
import AgentEditor from "./AgentEditor.vue"
import BuffBodyEditor from "./BuffBodyEditor.vue"
import SharedMechanismEditor from "./SharedMechanismEditor.vue"
import { projectAgentSelfMechanismBuffs, projectTeammateGroupMechanismBuffs } from "@core/sharedMechanism.js"
import agentsJson from "../../../../../data/agents.json"
import combatBuffsJson from "../../../../../data/combat_buffs.json"
import agentSkillsJson from "../../../../../data/agent_skills.json"

const catalog = {
  agents: agentsJson,
  combatBuffs: combatBuffsJson,
  agentSkills: agentSkillsJson,
  meta: {},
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
    expect(cards.length).toBe(2)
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

    const standalone = group.buffs.find(item => item.id === "robin.core_polyphonic_resonance")!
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
