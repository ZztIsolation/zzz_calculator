import { attributeLabel, labelOf, specialtyLabel } from "@/utils/format"

export type RuleApplicability = {
  scopeLabel: string
  appliesToAgent: boolean
  kind: "agent" | "state"
}

export type BuffApplicabilitySummary = {
  inapplicableToAgent: boolean
  badgeText: string
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.map(item => String(item ?? "").trim()).filter(Boolean)
    : []
}

function agentNameById(id: string, meta?: any): string {
  const agents = Array.isArray(meta?.agents) ? meta.agents : meta?.agents?.agents ?? []
  const matched = agents.find((agent: any) => agent?.id === id)
  return matched ? labelOf(matched) : id
}

/**
 * 仅依据结构化 `rule.requirement` 评估单条效果对当前主角色的适用性，
 * 绝不推断自然语言文本，也不会把音擎佩戴者特性限制误判为主角色限制。
 */
export function ruleApplicabilityForAgent(
  rule: any,
  agent: any,
  meta?: any,
): RuleApplicability | null {
  const req = rule?.requirement
  if (!req || typeof req !== "object") return null

  const labels: string[] = []
  let hasAgentConstraint = false
  let applies = true

  const requiredSpecialty = String(req.specialty ?? "").trim()
  if (requiredSpecialty) {
    hasAgentConstraint = true
    labels.push(`仅限${specialtyLabel(requiredSpecialty)}`)
    if (agent?.specialty && agent.specialty !== requiredSpecialty) applies = false
  }

  const excludedSpecialties = stringList(req.excludedSpecialties)
  if (excludedSpecialties.length) {
    hasAgentConstraint = true
    labels.push(`非${excludedSpecialties.map(specialtyLabel).join("、")}`)
    if (agent?.specialty && excludedSpecialties.includes(String(agent.specialty))) applies = false
  }

  const requiredAttribute = String(req.attribute ?? "").trim()
  if (requiredAttribute) {
    hasAgentConstraint = true
    labels.push(`仅限${attributeLabel(requiredAttribute)}`)
    if (agent?.attribute && agent.attribute !== requiredAttribute) applies = false
  }

  const requiredAgentIds = stringList(req.agentIds)
  if (requiredAgentIds.length) {
    hasAgentConstraint = true
    labels.push(`仅限${requiredAgentIds.map(id => agentNameById(id, meta)).join("、")}`)
    if (agent?.id && !requiredAgentIds.includes(String(agent.id))) applies = false
  }

  const excludedAgentIds = stringList(req.excludedAgentIds)
  if (excludedAgentIds.length) {
    hasAgentConstraint = true
    // 队友不会与当前主角色同人；若仅排除了非当前主角色，无需显示额外噪点提示
    const hitsCurrentAgent = Boolean(agent?.id && excludedAgentIds.includes(String(agent.id)))
    if (hitsCurrentAgent) {
      labels.push(`不含${excludedAgentIds.map(id => agentNameById(id, meta)).join("、")}`)
      applies = false
    }
  }

  if (hasAgentConstraint && labels.length) {
    return {
      scopeLabel: labels.join(" · "),
      appliesToAgent: applies,
      kind: "agent",
    }
  }

  if (req.eventStunned === false) {
    return { scopeLabel: "非失衡期生效", appliesToAgent: true, kind: "state" }
  }

  if (req.eventStunned === true) {
    return {
      scopeLabel: "失衡期生效",
      appliesToAgent: true,
      kind: "state",
    }
  }

  return null
}

/**
 * 仅当整张 Buff 卡存在效果行、无额外 Buff 修正器，且每一条效果都带有明确的主角色
 * 限制条件并全部不匹配当前主角色时，才在卡头给出整卡无加成提示。
 */
export function buffApplicabilityForAgent(
  effectRows: Array<{ applicability?: RuleApplicability | null }>,
  modifierLines: string[],
  agent: any,
): BuffApplicabilitySummary | null {
  if (!agent?.id || !effectRows.length || modifierLines.length > 0) return null
  const allInapplicable = effectRows.every(
    row => row.applicability?.kind === "agent" && row.applicability.appliesToAgent === false,
  )
  if (!allInapplicable) return null
  const agentName = labelOf(agent)
  return {
    inapplicableToAgent: true,
    badgeText: agentName ? `对${agentName}无加成` : "对当前角色无加成",
  }
}
