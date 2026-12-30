import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import { NButton, NSelect } from "naive-ui"
import BuffModifiersEditor from "../BuffModifiersEditor.vue"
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

describe("shared mechanism linked previews", () => {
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
