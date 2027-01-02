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
import { formatStoredStatValue } from "@core/shared-combat.js"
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
  priorities: ReadonlyArray<OptimizationPriorityRule | ResolvedOptimizationPriorityRule>,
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
  unmetNoticeTitle: string
  unmetNoticePill: string
}

export interface ObjectiveSchemeLike {
  rank?: number | null
  score?: number | null
  objectiveValues?: Record<string, number> | null
}

export type ObjectiveProgressSnapshot = ReturnType<typeof evaluateObjectiveProgress>

export interface ObjectiveBadgeInfo {
  text: string
  tone: "ok" | "warn" | "info"
  title: string
}

export interface PrioritySchemeEvaluation<T extends ObjectiveSchemeLike> {
  scheme: T
  rank: number | null
  hasValues: boolean
  progress: ObjectiveProgressSnapshot | null
}

export function hasPriorityObjectiveValues(
  panel: Record<string, unknown> | null | undefined,
  resolved: ResolvedOptimizationPriorityRule[],
): boolean {
  if (!panel || typeof panel !== "object") return false
  return resolved.every(rule => {
    if (rule.type === "output") return true
    if (!rule.stat) return false
    const raw = panel[rule.stat]
    return raw !== null && raw !== undefined && raw !== "" && Number.isFinite(Number(raw))
  })
}

export function resolveRankOneScheme<T extends ObjectiveSchemeLike>(
  reference: T | null | undefined,
  schemes: readonly T[],
): T | null {
  const candidate = reference ?? schemes.find(item => Number(item?.rank) === 1) ?? null
  if (!candidate) return null
  return candidate.rank == null || Number(candidate.rank) === 1 ? candidate : null
}

export function evaluatePrioritySchemeList<T extends ObjectiveSchemeLike>(
  resolved: ResolvedOptimizationPriorityRule[],
  schemes: readonly T[],
  reference: T | null,
  enabled = true,
): Array<PrioritySchemeEvaluation<T>> {
  const refHasValues = Boolean(reference && hasPriorityObjectiveValues(reference.objectiveValues, resolved))
  return schemes.map(scheme => {
    const hasValues = hasPriorityObjectiveValues(scheme.objectiveValues, resolved)
    return {
      scheme,
      rank: scheme.rank !== null && scheme.rank !== undefined && Number.isFinite(Number(scheme.rank)) ? Number(scheme.rank) : null,
      hasValues,
      progress: enabled
        ? evaluateObjectiveProgress(
            resolved,
            scheme.objectiveValues ?? null,
            scheme.score ?? null,
            reference && refHasValues && scheme !== reference ? reference : null,
          )
        : null,
    }
  })
}

export function rankOneObjectiveBadge(progress: ObjectiveProgressSnapshot, meta?: any): ObjectiveBadgeInfo {
  if (!progress.allReached && progress.firstUnmet?.stat && progress.firstUnmet.gap !== null) {
    const stat = progress.firstUnmet.stat
    const gapText = formatPriorityDelta(stat, progress.firstUnmet.gap)
    return {
      text: `${shortPriorityStatLabel(stat, meta)}差 ${gapText}`,
      tone: "warn",
      title: `首套${fullPriorityStatLabel(stat, meta)}差 ${gapText}`,
    }
  }
  return { text: "目标最优", tone: "ok", title: "首套达标目标均已满足" }
}

export function objectiveDiffBadge(
  progress: ObjectiveProgressSnapshot,
  options?: { meta?: any; manualOutside?: boolean },
): ObjectiveBadgeInfo {
  const meta = options?.meta
  if (!progress.firstDiff) {
    if (progress.allReached) return { text: "与首套持平", tone: "ok", title: "与第 1 套排序值相同" }
    if (progress.firstUnmet?.stat && progress.firstUnmet.gap !== null) {
      const stat = progress.firstUnmet.stat
      const gapText = formatPriorityDelta(stat, progress.firstUnmet.gap)
      return { text: `${shortPriorityStatLabel(stat, meta)}差 ${gapText}`, tone: "warn", title: `与首套同分，${fullPriorityStatLabel(stat, meta)}差 ${gapText}` }
    }
    return { text: "未全达标", tone: "warn", title: "与首套同分，未全达标" }
  }
  const diff = progress.firstDiff
  const metSuffix = progress.allReached ? "；本套已全达标" : ""
  if (diff.diff < 0) {
    if (diff.type === "reach" && diff.stat) {
      const gap = progress.items[diff.index]?.gap ?? Math.abs(diff.diff)
      const gapText = formatPriorityDelta(diff.stat, gap)
      return {
        text: `${shortPriorityStatLabel(diff.stat, meta)}差 ${gapText}`,
        tone: "warn",
        title: `首个差异（第 ${diff.index + 1} 优先级）：${fullPriorityStatLabel(diff.stat, meta)}差 ${gapText}${metSuffix}`,
      }
    }
    if (diff.type === "maximize" && diff.stat) {
      const deltaText = formatPriorityDelta(diff.stat, diff.diff)
      return {
        text: `${shortPriorityStatLabel(diff.stat, meta)}低 ${deltaText}`,
        tone: "warn",
        title: `首个差异（第 ${diff.index + 1} 优先级）：${fullPriorityStatLabel(diff.stat, meta)}较首套低 ${deltaText}${metSuffix}`,
      }
    }
    const deltaText = formatPriorityDelta(null, diff.diff)
    return {
      text: `伤害低 ${deltaText}`,
      tone: "info",
      title: `首个差异（第 ${diff.index + 1} 优先级）：伤害较首套低 ${deltaText}${metSuffix}`,
    }
  }
  return {
    text: options?.manualOutside ? "超出筛选范围" : "高于参考",
    tone: "info",
    title: `首个差异（第 ${diff.index + 1} 优先级）高于首套${metSuffix}`,
  }
}

export function evaluateWorkbenchObjectiveDisplay(input: {
  objectiveMode: OptimizerObjectiveMode
  priorities: OptimizationPriorityRule[]
  agent?: any
  meta?: any
  priorityContext?: PriorityResolutionContext
  outOfCombatPanel?: Record<string, number> | null
  currentDamage?: number | null
  referenceScheme?: ObjectiveSchemeLike | null
  referenceValid?: boolean
  sameAsReference?: boolean
  isStale?: boolean
  isManualOutsideReference?: boolean
  candidateSchemes?: ObjectiveSchemeLike[] | null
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
      unmetNoticeTitle: "",
      unmetNoticePill: "",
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
      unmetNoticeTitle: "请修正动态目标后重新优化",
      unmetNoticePill: "目标失效",
    }
  }

  const candidates = Array.isArray(input.candidateSchemes) ? input.candidateSchemes : []
  const isStale = input.isStale === true
  const rankOneCandidate = input.referenceValid ? resolveRankOneScheme(input.referenceScheme, candidates) : null
  const ref = rankOneCandidate && hasPriorityObjectiveValues(rankOneCandidate.objectiveValues, resolved) ? rankOneCandidate : null
  const currentHasValues = hasPriorityObjectiveValues(input.outOfCombatPanel, resolved)
  const progress = evaluateObjectiveProgress(
    resolved,
    input.outOfCombatPanel ?? null,
    input.currentDamage ?? null,
    isStale || !ref ? null : ref,
  )
  const refProgress = ref && !isStale ? evaluateObjectiveProgress(resolved, ref.objectiveValues, ref.score, null) : null
  const candidateEvaluations = evaluatePrioritySchemeList(resolved, candidates, ref, !isStale)
  const metCandidateRanks = candidateEvaluations
    .filter(entry => entry.hasValues && entry.progress?.allReached && entry.rank !== null && entry.rank !== 1)
    .map(entry => entry.rank as number)
    .sort((left, right) => left - right)
  const allCandidatesEvaluated = candidateEvaluations.length > 0 && candidateEvaluations.every(entry => entry.hasValues)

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

  const isRankOneCurrent = Boolean(ref && input.sameAsReference === true)
  const allReached = currentHasValues && !isStale && progress.allReached
  let badge: PriorityDisplayBadge = { visible: false, text: "", tone: "info", title: "" }

  if (isStale) {
    badge = { visible: true, text: "结果已过期", tone: "warn", title: "请重新优化后查看目标结果" }
  } else if (input.outOfCombatPanel) {
    if (!currentHasValues) {
      badge = { visible: true, text: "缺目标数据", tone: "info", title: "当前面板缺少目标属性数据" }
    } else if (isRankOneCurrent) {
      badge = { visible: true, ...rankOneObjectiveBadge(progress, input.meta) }
    } else if (ref && refProgress) {
      const content = objectiveDiffBadge(progress, { meta: input.meta, manualOutside: input.isManualOutsideReference })
      badge = { visible: true, ...content }
    } else {
      const referenceNote = rankOneCandidate ? "首套缺目标数据 · " : candidates.length > 0 ? "缺首套基准 · " : ""
      if (!progress.allReached && progress.firstUnmet?.stat && progress.firstUnmet.gap !== null) {
        const stat = progress.firstUnmet.stat
        const gapText = formatPriorityDelta(stat, progress.firstUnmet.gap)
        badge = {
          visible: true,
          text: `${shortPriorityStatLabel(stat, input.meta)}差 ${gapText}`,
          tone: "warn",
          title: `${referenceNote}${fullPriorityStatLabel(stat, input.meta)}差 ${gapText}`,
        }
      } else if (allReached && progress.items.some(item => item.type === "reach")) {
        badge = { visible: true, text: "目标已达标", tone: "ok", title: `${referenceNote}当前面板已满足达标目标` }
      }
    }
  }

  let unmetNotice = ""
  let unmetNoticeTitle = ""
  let unmetNoticePill = ""
  if (!isStale && refProgress && !refProgress.allReached && refProgress.firstUnmet?.stat && refProgress.firstUnmet.gap !== null) {
    const stat = refProgress.firstUnmet.stat
    const shortName = shortPriorityStatLabel(stat, input.meta)
    const gapText = formatPriorityDelta(stat, refProgress.firstUnmet.gap)
    const targetText = formatPriorityUiTarget(stat, refProgress.firstUnmet.uiTargetValue ?? 0)
    if (!isRankOneCurrent && currentHasValues && progress.allReached && progress.firstDiff) {
      unmetNotice = `首套${shortName}差 ${gapText}`
      unmetNoticeTitle = `首套${shortName}差 ${gapText}，当前已达标`
      unmetNoticePill = "当前已达标"
    } else if (metCandidateRanks.length > 0) {
      unmetNotice = `首套${shortName}差 ${gapText}，第 ${metCandidateRanks[0]} 套已达 ${targetText}`
      unmetNoticeTitle = `首套${shortName}差 ${gapText}，第 ${metCandidateRanks[0]} 套已全达标`
      unmetNoticePill = "首套未达标"
    } else if (allCandidatesEvaluated) {
      unmetNotice = `首套${shortName}差 ${gapText} · 列表无全达标方案`
      unmetNoticeTitle = `首套${shortName}差 ${gapText}，列表中暂无全达标方案`
      unmetNoticePill = "未全达标"
    } else {
      unmetNotice = `首套${shortName}差 ${gapText}（目标 ${targetText}）`
      unmetNoticeTitle = `首套${shortName}差 ${gapText}`
      unmetNoticePill = "未全达标"
    }
  }

  return {
    active: true,
    resolvedPriorities: resolved,
    chips,
    badge,
    panelBadges,
    allReached,
    unmetNotice,
    unmetNoticeTitle,
    unmetNoticePill,
  }
}

const GOAL_MAIN_EQUIVALENTS: Record<string, string[]> = {
  hp: ["hpFlat", "hpPct"],
  atk: ["atkFlat", "atkPct"],
  def: ["defFlat", "defPct"],
}

function goalDiscStatLabel(stat: string, meta?: any): string {
  if (stat === "hpPct" || stat === "atkPct" || stat === "defPct") {
    const base = statLabel(stat, meta)
    return base.endsWith("%") ? base : `${base}%`
  }
  if (stat === "hpFlat" || stat === "atkFlat" || stat === "defFlat") {
    const base = statLabel(stat, meta)
    return base.includes("固定") ? base : `${base}（固定）`
  }
  return statLabel(stat, meta)
}

interface GoalSetEffectLike {
  type?: string
  stat?: string
  value?: number | string
  target?: { kind?: string } | null
}

interface GoalDiscSetLike {
  id?: string | null
  name?: { zhCN?: string | null; en?: string | null } | string | null
  twoPiece?: { effects?: GoalSetEffectLike[] } | GoalSetEffectLike[] | null
}

interface GoalDiscItemLike {
  partition?: number | string | null
  setId?: string | null
  mainStat?: { stat?: string | null } | null
}

interface GoalDriveDiscRules {
  mainStatPools?: Record<string, string[]>
  subStatPool?: string[]
}

interface GoalCatalogLike {
  statRules?: { driveDisc?: GoalDriveDiscRules }
  driveDiscSets?: GoalDiscSetLike[]
  sets?: GoalDiscSetLike[]
}

function setTwoPieceEffectValue(set: GoalDiscSetLike, stat: string): number | null {
  const twoPiece = set.twoPiece
  const effects: GoalSetEffectLike[] = Array.isArray(twoPiece)
    ? twoPiece
    : Array.isArray(twoPiece?.effects)
      ? twoPiece.effects
      : []
  const effect = effects.find(item => (
    item
    && item.stat === stat
    && Number(item.value) > 0
    && (!item.type || item.type === "fixed")
    && (!item.target?.kind || item.target.kind === "default")
  ))
  return effect ? Number(effect.value) : null
}

function inactiveTwoPieceSets(catalog: GoalCatalogLike | null | undefined, stat: string, driveDiscs: GoalDiscItemLike[]): Array<{ name: string, value: number }> {
  const setCounts = new Map<string, number>()
  for (const disc of driveDiscs) {
    const id = String(disc?.setId ?? "")
    if (id) setCounts.set(id, (setCounts.get(id) ?? 0) + 1)
  }
  const sets = Array.isArray(catalog?.driveDiscSets)
    ? catalog.driveDiscSets
    : Array.isArray(catalog?.sets)
      ? catalog.sets
      : []
  const result: Array<{ name: string, value: number }> = []
  for (const set of sets) {
    const id = String(set?.id ?? "")
    if (id && (setCounts.get(id) ?? 0) >= 2) continue
    const value = setTwoPieceEffectValue(set, stat)
    if (value === null) continue
    const rawName = typeof set?.name === "string" ? set.name : set?.name?.zhCN ?? set?.name?.en ?? id
    const name = String(rawName ?? "").trim()
    if (name) result.push({ name, value })
  }
  return result
}

export function buildPriorityGoalGuidance(input: {
  stat: string
  type?: string
  met?: boolean | null
  gap?: number | null
  uiTargetValue?: number | null
  meta?: any
  catalog?: GoalCatalogLike | null
  driveDiscs?: GoalDiscItemLike[] | null
  rule?: { unresolved?: boolean; dynamic?: boolean; mechanismName?: string | null } | null
}): string {
  const stat = String(input.stat ?? "").trim()
  if (!stat) return ""
  if (input.rule?.unresolved) return "动态目标已失效，请打开优化条件修正。"

  const label = fullPriorityStatLabel(stat, input.meta)
  const targetText = input.uiTargetValue != null && Number.isFinite(Number(input.uiTargetValue))
    ? formatPriorityUiTarget(stat, Number(input.uiTargetValue))
    : ""
  if (input.type === "reach" && input.met === true) {
    if (input.rule?.dynamic && input.rule?.mechanismName) {
      return `已达「${input.rule.mechanismName}」对应的 ${targetText || "动态"} 门槛；多余词条可给后续优先级或输出。`
    }
    return `已达 ${targetText || "设定"} 目标，多余词条可给后续优先级或输出。`
  }

  const rules = input.catalog?.statRules?.driveDisc ?? (input.meta as GoalCatalogLike | undefined)?.statRules?.driveDisc ?? null
  const equipped = Array.isArray(input.driveDiscs) ? input.driveDiscs : []
  if (!rules || typeof rules !== "object") {
    return "请核对主词条与套装效果"
  }

  const mainPools = rules.mainStatPools && typeof rules.mainStatPools === "object" ? rules.mainStatPools : {}
  const subPool = Array.isArray(rules.subStatPool) ? rules.subStatPool : []
  const mainKeys = GOAL_MAIN_EQUIVALENTS[stat] ?? [stat]
  const mainBySlot = new Map<number, GoalDiscItemLike>()
  for (const disc of equipped) {
    const slot = Number(disc?.partition)
    if (slot >= 1 && slot <= 6 && !mainBySlot.has(slot)) mainBySlot.set(slot, disc)
  }

  const mainOptions: string[] = []
  const slots = Object.keys(mainPools)
    .map(Number)
    .filter(slot => Number.isInteger(slot) && slot >= 1 && slot <= 6)
    .sort((left, right) => left - right)
  for (const slot of slots) {
    const pool = Array.isArray(mainPools[String(slot)]) ? mainPools[String(slot)] : []
    const currentMain = mainBySlot.get(slot)?.mainStat?.stat
    for (const mainKey of mainKeys) {
      if (!pool.includes(mainKey) || currentMain === mainKey) continue
      if (slot <= 3 && (mainKey === "hpFlat" || mainKey === "atkFlat" || mainKey === "defFlat")) continue
      mainOptions.push(`${slot} 号位${goalDiscStatLabel(mainKey, input.meta)}`)
    }
  }

  const subLabels = mainKeys
    .filter(subKey => subPool.includes(subKey))
    .map(subKey => goalDiscStatLabel(subKey, input.meta))
  const mainSegment = mainOptions.length
    ? `可换 ${mainOptions.slice(0, 4).join("、")}${mainOptions.length > 4 ? " 等" : ""}主词条`
    : ""
  const subSegment = subLabels.length ? `副词条可补 ${subLabels.join("、")}` : ""

  if (stat === "penRatio") {
    const penSets = inactiveTwoPieceSets(input.catalog, "penRatio", equipped).slice(0, 2)
    const setSegment = penSets.length
      ? `可组 ${penSets.map(item => `「${item.name}」2 件套（穿透率 +${formatStoredStatValue("penRatio", item.value)}）`).join("、")}`
      : ""
    return [
      mainSegment,
      setSegment,
      "音擎等装备效果也可提供穿透率",
      "穿透值不加穿透率",
    ].filter(Boolean).join("；") + "。"
  }

  const setOptions = inactiveTwoPieceSets(input.catalog, stat, equipped).slice(0, 2)
  const setSegment = setOptions.length
    ? `可组 ${setOptions.map(item => `「${item.name}」2 件套`).join("、")}`
    : ""

  if (input.type === "maximize") {
    const parts = [mainSegment, subSegment, setSegment].filter(Boolean)
    parts.push(`前序达标后优先保留高${label}组合`)
    return parts.join("；") + "。"
  }

  const parts = [mainSegment, subSegment, setSegment].filter(Boolean)
  if (!mainSegment && !subSegment && !setSegment) {
    parts.push("词条池无直接补充项，请查音擎或套装效果")
  }
  return parts.join("；") + "。"
}
