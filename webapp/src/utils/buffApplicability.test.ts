import { describe, expect, it } from "vitest"
import combatBuffCatalog from "../../../data/combat_buffs.json"
import agentsData from "../../../data/agents.json"
import wEnginesData from "../../../data/w_engines.json"
import { buffApplicabilityForAgent, ruleApplicabilityForAgent } from "@/utils/buffApplicability"
import { projectTeammateMechanismBuff } from "@core/sharedMechanism.js"

describe("buffApplicability", () => {
  const sunbringer = agentsData.agents.find((agent: any) => agent.id === "sunbringer")!
  const ellen = agentsData.agents.find((agent: any) => agent.id === "ellen_joe")!
  const nangongyu = agentsData.agents.find((agent: any) => agent.id === "nangongyu")! // stun
  const meta = { agents: agentsData.agents }

  it("uses the same one-way Fire requirement as the calculator for Sunbringer", () => {
    const rule = { requirement: { attribute: "fire" } }
    const applicability = ruleApplicabilityForAgent(rule, sunbringer)
    expect(applicability).toMatchObject({ appliesToAgent: true, scopeLabel: "仅限火属性" })
    expect(buffApplicabilityForAgent([{ applicability }], [], sunbringer)).toBeNull()
    expect(ruleApplicabilityForAgent({ requirement: { attribute: "liaoyuan" } }, { attribute: "fire" })?.appliesToAgent).toBe(false)
    expect(ruleApplicabilityForAgent(rule, ellen)?.appliesToAgent).toBe(false)
  })

  it("flags Robin's Stun-only additional ability as inapplicable for Sunbringer (Armorer) but applicable for Stun agents", () => {
    const robin = combatBuffCatalog.teammates.find((tm: any) => tm.id === "robin")!
    const additional = robin.buffs.find((b: any) => b.id === "robin.additional_accent_resonance")!
    const projected = projectTeammateMechanismBuff(robin, additional, agentsData.agents)
    const rule = projected.effects[0]

    const onSunbringer = ruleApplicabilityForAgent(rule, sunbringer, meta)
    expect(onSunbringer).toEqual({
      scopeLabel: "仅限击破",
      appliesToAgent: false,
      kind: "agent",
    })
    expect(buffApplicabilityForAgent([{ applicability: onSunbringer }], [], sunbringer)).toEqual({
      inapplicableToAgent: true,
      badgeText: "对挽昼无加成",
    })

    const onStun = ruleApplicabilityForAgent(rule, nangongyu, meta)
    expect(onStun).toEqual({
      scopeLabel: "仅限击破",
      appliesToAgent: true,
      kind: "agent",
    })
    expect(buffApplicabilityForAgent([{ applicability: onStun }], [], nangongyu)).toBeNull()
  })

  it("never marks a multi-rule buff as whole-card inapplicable when at least one rule matches the main agent (Roxy core)", () => {
    const roxy = combatBuffCatalog.teammates.find((tm: any) => tm.id === "roxy")!
    const core = roxy.buffs.find((b: any) => b.id === "roxy.core_crit_damage")!
    const rows = core.effects.map((rule: any) => ({
      id: rule.id,
      applicability: ruleApplicabilityForAgent(rule, sunbringer, meta),
    }))

    expect(rows[0]!.applicability).toEqual({
      scopeLabel: "非锋御",
      appliesToAgent: false,
      kind: "agent",
    })
    expect(rows[1]!.applicability).toEqual({
      scopeLabel: "仅限锋御",
      appliesToAgent: true,
      kind: "agent",
    })
    expect(buffApplicabilityForAgent(rows, [], sunbringer)).toBeNull()
  })

  it("treats eventStunned as a neutral state badge rather than an agent mismatch, and ignores buff modifiers", () => {
    const koleda = combatBuffCatalog.teammates.find((tm: any) => tm.id === "koleda")!
    const chain = koleda.buffs.find((b: any) => b.id === "koleda.additional_ability.chain_damage")!
    const app = ruleApplicabilityForAgent(chain.effects[0], ellen, meta)
    expect(app).toEqual({
      scopeLabel: "失衡期生效",
      appliesToAgent: true,
      kind: "state",
    })
    expect(buffApplicabilityForAgent([{ applicability: app }], [], ellen)).toBeNull()

    // Even if all rules fail agent check, presence of modifierLines prevents whole-card inapplicable badge
    const fakeMismatch = { scopeLabel: "仅限击破", appliesToAgent: false, kind: "agent" as const }
    expect(buffApplicabilityForAgent([{ applicability: fakeMismatch }], ["额外修饰效果"], sunbringer)).toBeNull()
  })

  it("never treats teammate W-Engine wearer specialty requirements as main-agent inapplicability", () => {
    const supportEngine = wEnginesData.wEngines.find((w: any) => w.specialty === "support" && w.effect?.teamBuff?.effects?.length)!
    for (const rule of supportEngine.effect.teamBuff.effects) {
      expect(ruleApplicabilityForAgent(rule, sunbringer, meta)).toBeNull()
    }
  })
})
