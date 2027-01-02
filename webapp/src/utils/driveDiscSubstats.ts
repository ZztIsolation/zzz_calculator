const DRIVE_DISC_ROLL_EPSILON = 1e-6

function subStatSteps(meta: any) {
  return meta?.statRules?.driveDisc?.sRankSubStatBaseStep ?? {}
}

/** Returns the total base-roll count represented by a stored substat value. */
export function driveDiscSubStatRollCount(stat: unknown, value: unknown, meta?: any): number | null {
  const step = Number(subStatSteps(meta)?.[String(stat ?? "")])
  const numericValue = Number(value)
  if (!Number.isFinite(step) || step <= 0 || !Number.isFinite(numericValue)) return null

  const rolls = numericValue / step
  const roundedRolls = Math.round(rolls)
  if (Math.abs(rolls - roundedRolls) > DRIVE_DISC_ROLL_EPSILON || roundedRolls < 1 || roundedRolls > 6) {
    return null
  }
  return roundedRolls
}

export function driveDiscAdditionalRolls(stat: unknown, value: unknown, meta?: any): number | null {
  const rolls = driveDiscSubStatRollCount(stat, value, meta)
  return rolls === null ? null : Math.max(0, rolls - 1)
}

export function driveDiscAdditionalRollText(stat: unknown, value: unknown, meta?: any, rarity: unknown = "S"): string {
  // Only S-rank roll steps are catalogued; imported lower-rank discs must not
  // be interpreted using those steps, even when their values happen to match.
  if (String(rarity ?? "S").trim().toUpperCase() !== "S") return ""
  const additionalRolls = driveDiscAdditionalRolls(stat, value, meta)
  return additionalRolls && additionalRolls > 0 ? `+${additionalRolls}` : ""
}

export interface EffectiveSubstatBreakdownItem {
  stat: string
  label: string
  rolls: number
}

export interface EffectiveDriveDiscSubstatCounts {
  total: number
  withoutPenFlat: number
  includesPenFlat: boolean
  breakdown?: EffectiveSubstatBreakdownItem[]
}

const COMPACT_SUBSTAT_LABELS: Record<string, string> = {
  critRate: "暴率",
  critDmg: "暴伤",
  atkPct: "攻击%",
  atkFlat: "固定攻",
  defPct: "防御%",
  defFlat: "固定防",
  hpPct: "生命%",
  hpFlat: "固定生",
  anomalyProficiency: "精通",
  penFlat: "穿透",
}

function compactSubstatLabel(stat: string, meta?: any): string {
  if (COMPACT_SUBSTAT_LABELS[stat]) return COMPACT_SUBSTAT_LABELS[stat]
  const fromMeta = meta?.statLabels?.[stat]
  if (typeof fromMeta === "string" && fromMeta.trim()) return fromMeta.trim()
  if (fromMeta && typeof fromMeta === "object") {
    const localized = String(fromMeta.zhCN ?? fromMeta.en ?? "").trim()
    if (localized) return localized
  }
  return stat
}

function effectiveSubstatRollCount(subStat: any, meta?: any, rarity: unknown = "S"): number {
  const value = Number(subStat?.value)
  if (!Number.isFinite(value) || value <= 0) return 0

  const normalizedRarity = String(rarity ?? "S").trim().toUpperCase()
  if (normalizedRarity === "S") {
    const rolls = driveDiscSubStatRollCount(subStat?.stat, value, meta)
    if (rolls !== null) return rolls
  }

  // Lower-rarity and legacy values do not have a safe S-rank roll mapping.
  // Count the present effective substat once without inventing extra rolls.
  return 1
}

/** Counts configured important substat rolls for the currently selected discs. */
export function countEffectiveDriveDiscSubstats(
  driveDiscs: any[] = [],
  importantSubStats: unknown[] = [],
  meta?: any,
): EffectiveDriveDiscSubstatCounts {
  const importantOrder = (Array.isArray(importantSubStats) ? importantSubStats : [])
    .map(stat => String(stat ?? "").trim())
    .filter(Boolean)
  const important = new Set(importantOrder)
  const includesPenFlat = important.has("penFlat")
  let withoutPenFlat = 0
  let penFlat = 0
  const rollsByStat = new Map<string, number>()

  for (const disc of Array.isArray(driveDiscs) ? driveDiscs : []) {
    for (const subStat of Array.isArray(disc?.subStats) ? disc.subStats : []) {
      const stat = String(subStat?.stat ?? "").trim()
      if (!important.has(stat)) continue
      const rolls = effectiveSubstatRollCount(subStat, meta, disc?.rarity)
      if (rolls <= 0) continue
      rollsByStat.set(stat, (rollsByStat.get(stat) ?? 0) + rolls)
      if (stat === "penFlat") {
        penFlat += rolls
      } else {
        withoutPenFlat += rolls
      }
    }
  }

  const orderedStats = [
    ...importantOrder.filter(stat => stat !== "penFlat"),
    ...(includesPenFlat ? ["penFlat"] : []),
  ]
  const seen = new Set<string>()
  const breakdown: EffectiveSubstatBreakdownItem[] = []
  for (const stat of orderedStats) {
    if (seen.has(stat)) continue
    seen.add(stat)
    const rolls = rollsByStat.get(stat) ?? 0
    if (rolls <= 0) continue
    breakdown.push({
      stat,
      label: compactSubstatLabel(stat, meta),
      rolls,
    })
  }

  return {
    total: withoutPenFlat + penFlat,
    withoutPenFlat,
    includesPenFlat,
    breakdown,
  }
}

/** 角色配置的重要副词条：优先目录元数据，其次传入的角色列表 */
export function importantSubStatsForAgent(agentId: unknown, meta?: any, agents: readonly any[] = []): string[] {
  const id = String(agentId ?? "").trim()
  if (!id) return []
  const fromMeta = (meta?.agents ?? []).find((agent: any) => String(agent?.id ?? "") === id)?.importantSubStats
  const fromAgents = (agents ?? []).find((agent: any) => String(agent?.id ?? "") === id)?.importantSubStats
  const values = Array.isArray(fromMeta) ? fromMeta : Array.isArray(fromAgents) ? fromAgents : []
  return values.map((stat: unknown) => String(stat ?? "").trim()).filter(Boolean)
}

/** 单张盘的有效副词条条数（含强化次数），用于选盘时排序 */
export function driveDiscEffectiveRolls(disc: any, importantSubStats: unknown[] = [], meta?: any): number {
  return countEffectiveDriveDiscSubstats([disc], importantSubStats, meta).total
}

/** 批量计算有效副词条条数，供仓库/新旧选盘共用同一排序数据源 */
export function driveDiscEffectiveRollsById(discs: any[], importantSubStats: unknown[] = [], meta?: any): Map<string, number> {
  return new Map((discs ?? []).map(disc => [
    String(disc?.id ?? ""),
    driveDiscEffectiveRolls(disc, importantSubStats, meta),
  ]))
}
