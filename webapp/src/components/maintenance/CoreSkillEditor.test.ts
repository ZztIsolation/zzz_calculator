import { describe, expect, it } from "vitest"
import { mount } from "@vue/test-utils"
import agentsJson from "../../../../data/agents.json"
import CoreSkillEditor from "./CoreSkillEditor.vue"

describe("CoreSkillEditor 4B corePassiveScaling labels", () => {
  it("renders Chinese labels for Soukaku, Pan Yinhu, and Caesar corePassiveScaling fields without leaking raw keys", () => {
    const cases = [
      { id: "soukaku", labels: ["展旗加攻比例%", "涡流展旗加攻系数", "涡流展旗加攻比例%"], rawKeys: ["flyTheFlagAtkRatioPct", "flyTheFlagVortexAtkRatio", "flyTheFlagVortexAtkRatioPct"] },
      { id: "pan_yinhu", labels: ["通窍贯穿力比例%"], rawKeys: ["openMeridiansSheerForceRatioPct"] },
      { id: "caesar_king", labels: ["护盾冲击力倍率%", "护盾基础值", "荣光之盾加攻"], rawKeys: ["shieldImpactRatioPct", "shieldFlat", "aegisAtkBonus"] },
    ]

    for (const { id, labels, rawKeys } of cases) {
      const agent = structuredClone(agentsJson.agents.find((item: any) => item.id === id)!) as any
      const wrapper = mount(CoreSkillEditor, { props: { model: agent.coreSkill } })
      const tableText = wrapper.get(".core-scaling-table").text()
      for (const label of labels) {
        expect(tableText).toContain(label)
      }
      for (const rawKey of rawKeys) {
        expect(tableText).not.toContain(rawKey)
      }
      wrapper.unmount()
    }
  })
})
