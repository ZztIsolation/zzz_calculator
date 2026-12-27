import { mount } from "@vue/test-utils"
import { describe, expect, it } from "vitest"
import AgentEditor from "./AgentEditor.vue"
import BuffBodyEditor from "./BuffBodyEditor.vue"
import EffectRulesEditor from "../EffectRulesEditor.vue"
import SharedMechanismEditor from "./SharedMechanismEditor.vue"
import agentsJson from "../../../../../data/agents.json"
import combatBuffsJson from "../../../../../data/combat_buffs.json"
import agentSkillsJson from "../../../../../data/agent_skills.json"

const catalog = {
  agents: agentsJson,
  combatBuffs: combatBuffsJson,
  agentSkills: agentSkillsJson,
  meta: {},
}

describe("Phase 4E maintenance editors on real catalog", () => {
  it("renders linked previews for all 7 Robin shared mechanisms and keeps self additional / C6 / Zhao core inline", () => {
    const robin = structuredClone(agentsJson.agents.find(item => item.id === "robin")!)
    const sm = mount(SharedMechanismEditor, { props: { model: robin, catalog } })
    expect(sm.findAll(".shared-mechanism-card").length).toBe(7)
    expect(sm.text()).toContain("守护咏叹")
    expect(sm.text()).toContain("复调")
    sm.unmount()

    const agentEditor = mount(AgentEditor, { props: { model: robin, catalog } })
    expect(agentEditor.find('[data-testid="linked-self-preview-corePassive"]').exists()).toBe(true)
    expect(agentEditor.find('[data-testid="linked-self-preview-cinema-1"]').exists()).toBe(true)
    expect(agentEditor.find('[data-testid="linked-self-preview-cinema-1"]').text()).toContain("20%")
    expect(agentEditor.find('[data-testid="linked-self-preview-cinema-2"]').exists()).toBe(true)
    expect(agentEditor.find('[data-testid="linked-self-preview-additionalAbility"]').exists()).toBe(false)
    expect(agentEditor.find('[data-testid="linked-self-preview-cinema-6"]').exists()).toBe(false)
    agentEditor.unmount()

    const robinGroup = combatBuffsJson.teammates.find(g => g.id === "robin")!
    for (const buff of robinGroup.buffs) {
      const w = mount(BuffBodyEditor, { props: { model: structuredClone(buff), group: robinGroup, catalog } })
      if (buff.id === "robin.cinema_6.sky_bird_destination") {
        expect(w.find(".linked-mechanism-preview").exists()).toBe(false)
        expect(w.findComponent(EffectRulesEditor).exists()).toBe(true)
      } else {
        expect(w.find(".linked-mechanism-preview").exists(), buff.id).toBe(true)
        expect(w.findComponent(EffectRulesEditor).exists(), buff.id).toBe(false)
      }
      w.unmount()
    }
  })

  it("renders Yaojiayin 4 linked teammate buffs and Zhao 3 linked + 1 standalone teammate core without mutating drafts", () => {
    const yGroup = combatBuffsJson.teammates.find(g => g.id === "yaojiayin")!
    expect(yGroup.buffs.filter((b: any) => b.mechanismRef).length).toBe(4)
    for (const buff of yGroup.buffs) {
      const snapshot = JSON.stringify(buff)
      const w = mount(BuffBodyEditor, { props: { model: structuredClone(buff), group: yGroup, catalog } })
      expect(w.find(".linked-mechanism-preview").exists(), buff.id).toBe(true)
      expect(w.findComponent(EffectRulesEditor).exists(), buff.id).toBe(false)
      w.unmount()
      expect(JSON.stringify(buff)).toBe(snapshot)
    }

    const zGroup = combatBuffsJson.teammates.find(g => g.id === "zhao")!
    for (const buff of zGroup.buffs) {
      const w = mount(BuffBodyEditor, { props: { model: structuredClone(buff), group: zGroup, catalog } })
      if (buff.id === "buff_7a09645b2f") {
        expect(w.find(".linked-mechanism-preview").exists()).toBe(false)
        expect(w.findComponent(EffectRulesEditor).exists()).toBe(true)
      } else {
        expect(w.find(".linked-mechanism-preview").exists(), buff.id).toBe(true)
        expect(w.findComponent(EffectRulesEditor).exists(), buff.id).toBe(false)
      }
      w.unmount()
    }

    const yAgent = structuredClone(agentsJson.agents.find(a => a.id === "yaojiayin")!)
    const yw = mount(AgentEditor, { props: { model: yAgent, catalog } })
    expect(yw.find('[data-testid="linked-self-preview-cinema-1"]').exists()).toBe(true)
    yw.unmount()

    const zAgent = structuredClone(agentsJson.agents.find(a => a.id === "zhao")!)
    const zw = mount(AgentEditor, { props: { model: zAgent, catalog } })
    expect(zw.find('[data-testid="linked-self-preview-cinema-1"]').exists()).toBe(true)
    expect(zw.find('[data-testid="linked-self-preview-cinema-1"]').text()).toContain("15%")
    expect(zw.find('[data-testid="linked-self-preview-cinema-6"]').exists()).toBe(false)
    expect(zw.find('[data-testid="linked-self-preview-corePassive"]').exists()).toBe(false)
    zw.unmount()
  })
})
