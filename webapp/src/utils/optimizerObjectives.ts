import { isPercentPanelStat } from "@core/panelStats.js"
import {
  evaluateObjectiveProgress,
  findUnresolvedPriorityRules,
  hasActivePriorityObjectives,
  resolveOptimizationPriorities,
  type OptimizationPriorityRule,
  type OptimizerObjectiveMode,
  type PriorityResolutionContext,
  type ResolvedOptimizationPriorityRule,
} from "@core/optimizer-objectives.js"
import { formatNumber, statLabel } from "@/utils/format"
import { formatPanelValue } from "@/utils/panelStats"

const SHORT_STAT_LABELS: Record<string, string> = {
  hp: "生命",
  atk: "攻击",
  def: "防御",
  impact: "冲击",
  critRate: "暴击",
  critDmg: "暴伤",
  penFlat: "穿透值",
  penRatio: "穿透率",
  anomalyProficiency: "精通",
  anomalyMastery: "掌控",
  energyRegen: "回能",
  sheerForce: "贯穿",
  lacerationDmg: "锐暴伤",
}

export function shortPriorityStatLabel(stat: string | null | undefined, meta?: any): string {
  const key = String(stat ?? "").trim()
  if (!key) return "伤害"
  return SHORT_STAT_LABELS[key] ?? statLabel(key, meta)
}

export function fullPriorityStatLabel(stat: string | null | undefined, meta?: any): string {
  const key = String(stat ?? "").trim()
  if (!key) return "当前计算目标"
  return statLabel(key, meta)
}

export function outOfCombatPriorityStatLabel(stat: string | null | undefined, meta?: any): string {
  const key = String(stat ?? "").trim()
  if (!key) return "当前计算目标"
  const base = fullPriorityStatLabel(key, meta)
  return base.startsWith("局外") ? base : `局外${base}`
}

export function formatPriorityUiTarget(stat: string, uiValue: number): string {
  if (!Number.isFinite(Number(uiValue))) return "-"
  if (isPercentPanelStat(stat)) {
    const num = Number(uiValue)
    const text = Number.isInteger(num) ? String(num) : formatNumber(num, 1)
    return `${text}%`
  }
  if (stat === "energyRegen") {
    return `${formatNumber(uiValue, 2)}`
  }
  if (stat === "impact" || stat === "sheerForce") {
    return formatNumber(uiValue, Number.isInteger(uiValue) ? 0 : 1)
  }
  return formatNumber(uiValue, 0)
}

export function formatPriorityPanelStat(stat: string, panelValue: number | null | undefined, compactUnit = false): string {
  if (panelValue === null || panelValue === undefined || !Number.isFinite(Number(panelValue))) return "—"
  if (stat === "energyRegen") {
    const fixed = Number(panelValue).toFixed(2)
    return compactUnit ? `${fixed}/s` : fixed
  }
  const base = formatPanelValue(stat, Number(panelValue), "outOfCombat")
  return base
}

export function formatPriorityDelta(stat: string | null, rawDelta: number): string {
  const abs = Math.abs(Number(rawDelta))
  if (!Number.isFinite(abs)) return "-"
  if (!stat) {
    if (abs > 0 && abs < 0.5) return "<1"
    return formatNumber(abs, 0)
  }
  if (isPercentPanelStat(stat)) {
    if (abs > 0 && abs * 100 < 0.05) return "<0.1%"
    return `${(abs * 100).toFixed(1)}%`
  }
  if (stat === "energyRegen") {
    if (abs > 0 && abs < 0.005) return "<0.01/s"
    return `${abs.toFixed(2)}/s`
  }
  if (stat === "impact" || stat === "sheerForce") {
    if (abs > 0 && abs < 0.05) return "<0.1"
    return abs >= 10 ? formatNumber(abs, 0) : formatNumber(abs, 1)
  }
  if (abs > 0 && abs < 1e-9) return "<1"
  return formatNumber(Math.ceil(abs - 1e-9), 0)
}

export function formatPriorityRuleShort(
  rule: OptimizationPriorityRule | ResolvedOptimizationPriorityRule,
  meta?: any,
  priorityContext?: PriorityResolutionContext,
): string {
  if (rule.type === "output") return "伤害最高"
  const name = shortPriorityStatLabel(rule.stat, meta)
  if (rule.type === "reach" && rule.stat) {
    let value = rule.value
    if ((value == null || !Number.isFinite(Number(value))) && rule.targetSource && priorityContext?.agent) {
      const resolved = resolveOptimizationPriorities([rule], { ...priorityContext, percentUnit: "percent" })[0]
      value = resolved?.value ?? null
    }
    if (value != null && Number.isFinite(Number(value))) {
      return `${name} ${formatPriorityUiTarget(rule.stat, Number(value))}`
    }
    return `${name}达标`
  }
  return `${name}最高`
}

export function formatPriorityChain(
  priorities: Array<OptimizationPriorityRule | ResolvedOptimizationPriorityRule>,
  meta?: any,
  priorityContext?: PriorityResolutionContext,
): string {
  if (!Array.isArray(priorities) || !priorities.length) return ""
  const rules = priorityContext?.agent && priorities.some(rule => rule?.type === "reach" && rule.targetSource && rule.value == null)
    ? resolveOptimizationPriorities(priorities, { ...priorityContext, percentUnit: "percent" })
    : priorities
  return rules.map(rule => formatPriorityRuleShort(rule, meta, priorityContext)).join(" → ")
}

export interface PriorityDisplayChip {
  key: string
  label: string
  valueText: string
  status: "met" | "unmet" | "max"
  title: string
}

export interface PriorityPanelBadge {
  kind: "met" | "unmet" | "max"
  symbol: "✓" | "!" | "↑"
  title: string
}

export interface PriorityDisplayBadge {
  visible: boolean
  text: string
  tone: "ok" | "warn" | "info"
  title: string
}

export interface WorkbenchObjectiveDisplay {
  active: boolean
  resolvedPriorities: ResolvedOptimizationPriorityRule[]
  chips: PriorityDisplayChip[]
  badge: PriorityDisplayBadge
  panelBadges: Record<string, PriorityPanelBadge>
  allReached: boolean
  unmetNotice: string
}

export function evaluateWorkbenchObjectiveDisplay(input: {
  objectiveMode: OptimizerObjectiveMode
  priorities: OptimizationPriorityRule[]
  agent?: any
  meta?: any
  priorityContext?: PriorityResolutionContext
  outOfCombatPanel?: Record<string, number> | null
  currentDamage?: number | null
  referenceScheme?: any | null
  referenceValid?: boolean
  sameAsReference?: boolean
  isStale?: boolean
  isManualOutsideReference?: boolean
}): WorkbenchObjectiveDisplay {
  const active = hasActivePriorityObjectives(input.objectiveMode, input.priorities)
  if (!active) {
    return {
      active: false,
      resolvedPriorities: [],
      chips: [],
      badge: { visible: false, text: "", tone: "info", title: "" },
      panelBadges: {},
      allReached: true,
      unmetNotice: "",
    }
  }

  const resolveContext: PriorityResolutionContext = {
    ...(input.priorityContext ?? {}),
    agent: input.priorityContext?.agent ?? input.agent,
    percentUnit: "percent",
  }
  const unresolvedRules = findUnresolvedPriorityRules(input.priorities, resolveContext)
  const resolved = resolveOptimizationPriorities(input.priorities, resolveContext)
  if (unresolvedRules.length > 0) {
    return {
      active: true,
      resolvedPriorities: resolved,
      chips: [],
      badge: {
        visible: true,
        text: "动态目标已失效",
        tone: "warn",
        title: "存在已失效的动态机制目标，请打开优化条件修正或恢复推荐",
      },
      panelBadges: {},
      allReached: false,
      unmetNotice: "动态目标已失效，请打开优化条件修正或恢复推荐",
    }
  }
  const ref = input.referenceValid && input.referenceScheme ? input.referenceScheme : null
  const progress = evaluateObjectiveProgress(resolved, input.outOfCombatPanel ?? null, input.currentDamage ?? null, ref)

  const chips: PriorityDisplayChip[] = []
  const panelBadges: Record<string, PriorityPanelBadge> = {}

  for (let index = 0; index < progress.items.length; index += 1) {
    const item = progress.items[index]
    const rule = resolved[index]
    if (item.type === "output" || !item.stat) continue
    const shortName = shortPriorityStatLabel(item.stat, input.meta)
    const oocName = outOfCombatPriorityStatLabel(item.stat, input.meta)
    const actualText = formatPriorityPanelStat(item.stat, item.actual, true)
    const mechNote = rule?.dynamic && rule.mechanismName ? `（随「${rule.mechanismName}」自动计算）` : ""

    if (item.type === "reach" && item.uiTargetValue != null) {
      const targetText = formatPriorityUiTarget(item.stat, item.uiTargetValue)
      if (item.met === true) {
        const title = `${oocName}优先达到 ${targetText}${mechNote} · 当前 ${actualText}（已达标）`
        if (chips.length < 2) {
          chips.push({ key: `${item.type}-${item.stat}-${chips.length}`, label: shortName, valueText: `${actualText} ✓`, status: "met", title })
        }
        panelBadges[item.stat] = { kind: "met", symbol: "✓", title }
      } else if (item.met === false && item.gap !== null) {
        const gapText = formatPriorityDelta(item.stat, item.gap)
        const title = `${oocName}优先达到 ${targetText}${mechNote} · 当前 ${actualText}（还差 ${gapText}）`
        if (chips.length < 2) {
          chips.push({ key: `${item.type}-${item.stat}-${chips.length}`, label: shortName, valueText: `${actualText} 差${gapText}`, status: "unmet", title })
        }
        panelBadges[item.stat] = { kind: "unmet", symbol: "!", title }
      }
    } else if (item.type === "maximize") {
      const title = `优先最大化${oocName} · 当前 ${actualText}`
      if (chips.length < 2) {
        chips.push({ key: `${item.type}-${item.stat}-${chips.length}`, label: shortName, valueText: actualText, status: "max", title })
      }
      if (!panelBadges[item.stat]) {
        panelBadges[item.stat] = { kind: "max", symbol: "↑", title }
      }
    }
  }

  let badge: PriorityDisplayBadge = { visible: false, text: "", tone: "info", title: "" }
  if (input.outOfCombatPanel) {
    if (ref) {
      if (input.sameAsReference || !progress.firstDiff) {
        if (!progress.allReached && progress.firstUnmet?.stat && progress.firstUnmet.gap !== null) {
          const shortName = shortPriorityStatLabel(progress.firstUnmet.stat, input.meta)
          const gapText = formatPriorityDelta(progress.firstUnmet.stat, progress.firstUnmet.gap)
          badge = {
            visible: true,
            text: `${shortName}差 ${gapText}`,
            tone: "warn",
            title: `当前为本次搜索最接近目标的方案，但${fullPriorityStatLabel(progress.firstUnmet.stat, input.meta)}仍差 ${gapText}（点击查看方案对比）`,
          }
        } else {
          badge = {
            visible: true,
            text: input.isStale ? "上次最优" : "目标最优",
            tone: input.isStale ? "warn" : "ok",
            title: "当前方案已达到本次多级优先级优化第 1 套（点击查看方案对比）",
          }
        }
      } else if (progress.firstDiff.diff < 0) {
        const diff = progress.firstDiff
        if (diff.type === "reach" && diff.stat) {
          const shortName = shortPriorityStatLabel(diff.stat, input.meta)
          const gapText = formatPriorityDelta(diff.stat, progress.items[diff.index]?.gap ?? Math.abs(diff.diff))
          badge = {
            visible: true,
            text: `${shortName}差 ${gapText}`,
            tone: "warn",
            title: `第 ${diff.index + 1} 优先级未达标：${fullPriorityStatLabel(diff.stat, input.meta)}还差 ${gapText}（点击查看方案对比）`,
          }
        } else if (diff.type === "maximize" && diff.stat) {
          const shortName = shortPriorityStatLabel(diff.stat, input.meta)
          const deltaText = formatPriorityDelta(diff.stat, diff.diff)
          badge = {
            visible: true,
            text: `${shortName}低 ${deltaText}`,
            tone: "warn",
            title: `第 ${diff.index + 1} 优先级低于首套：${fullPriorityStatLabel(diff.stat, input.meta)}较最优低 ${deltaText}（点击查看方案对比）`,
          }
        } else {
          const deltaText = formatPriorityDelta(null, diff.diff)
          badge = {
            visible: true,
            text: `伤害低 ${deltaText}`,
            tone: "info",
            title: `前面属性目标均已持平，输出较首套低 ${deltaText}（点击查看方案对比）`,
          }
        }
      } else {
        badge = {
          visible: true,
          text: input.isManualOutsideReference ? "超出筛选范围" : "高于参考",
          tone: "info",
          title: "当前方案高于上次优化第 1 套（可能使用了不同套装或主词条限制，点击查看方案对比）",
        }
      }
    } else if (!progress.allReached && progress.firstUnmet?.stat && progress.firstUnmet.gap !== null) {
      const shortName = shortPriorityStatLabel(progress.firstUnmet.stat, input.meta)
      const gapText = formatPriorityDelta(progress.firstUnmet.stat, progress.firstUnmet.gap)
      badge = {
        visible: true,
        text: `${shortName}差 ${gapText}`,
        tone: "warn",
        title: `${fullPriorityStatLabel(progress.firstUnmet.stat, input.meta)}尚未达到目标，还差 ${gapText}`,
      }
    } else if (progress.items.some(item => item.type === "reach" && item.met === true)) {
      badge = {
        visible: true,
        text: "目标已达标",
        tone: "ok",
        title: "当前面板已满足所有达标目标",
      }
    }
  }

  // Check if even the reference rank-1 build failed to reach all soft targets
  let unmetNotice = ""
  if (ref && ref.objectiveValues && resolved.some(rule => rule.type === "reach")) {
    const refProgress = evaluateObjectiveProgress(resolved, ref.objectiveValues, ref.score, null)
    if (!refProgress.allReached && refProgress.firstUnmet?.stat) {
      const statName = fullPriorityStatLabel(refProgress.firstUnmet.stat, input.meta)
      const targetText = formatPriorityUiTarget(refProgress.firstUnmet.stat, refProgress.firstUnmet.uiTargetValue ?? 0)
      unmetNotice = `当前背包未达到 ${statName} ${targetText}，已按最接近目标排序`
    }
  }

  return {
    active: true,
    resolvedPriorities: resolved,
    chips,
    badge,
    panelBadges,
    allReached: progress.allReached,
    unmetNotice,
  }
}
