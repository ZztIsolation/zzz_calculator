import { formatNumber } from "@/utils/format"

export interface Source {
  id?: string
  label?: string
  category?: string
  categoryLabel?: string
  coverage?: number
  stacks?: number
  buffModifierAddition?: number
  buffModifierFactor?: number
  displayValue?: string
  condition?: string
}

export interface SourceGroup {
  key?: string
  label?: string
  totalDisplayValue?: string
  childValue?: string
  note?: string
  items?: Source[]
}

type DisplayRow = {
  key?: string
  details?: string[]
  label?: string
  sources?: Source[]
  sourceGroups?: SourceGroup[]
  formula?: string
  formulaLines?: (number | string)[]
} | null | undefined

export function sourceRowKey(row: DisplayRow, index: number): string {
  return String(row?.key ?? `${row?.label ?? "row"}-${index}`)
}

export function resolvedSourceGroups(row: DisplayRow): SourceGroup[] {
  if (Array.isArray(row?.sourceGroups) && row.sourceGroups.length) {
    return row.sourceGroups
  }
  if (!Array.isArray(row?.sources) || !row.sources.length) return []
  return [{
    key: "default",
    label: "",
    totalDisplayValue: "",
    note: "",
    items: row.sources,
  }]
}

export function sourceCountFor(row: DisplayRow): number {
  if (Array.isArray(row?.sources) && row.sources.length) return row.sources.length
  return resolvedSourceGroups(row).reduce((sum, group) => sum + (group.items?.length ?? 0), 0)
}

export function formulaLines(row: DisplayRow): string[] {
  if (Array.isArray(row?.formulaLines)) {
    return row.formulaLines.map((line: unknown) => String(line))
  }
  const formula = String(row?.formula ?? "").trim()
  return formula ? formula.split(/\r?\n/u) : []
}

function formatSourcePercent(value: number): string {
  const number = Number(value) * 100
  return `${Number.isInteger(number) ? number : Number(number.toFixed(2))}%`
}

export function sourceMeta(source: Source | null | undefined, compact = false): string {
  const parts: string[] = []
  const coverage = Number(source?.coverage ?? 1)
  if (Number.isFinite(coverage) && coverage !== 1) parts.push(`覆盖率 ${formatSourcePercent(coverage)}`)
  const stacks = Number(source?.stacks ?? 1)
  if (Number.isFinite(stacks) && stacks !== 1) parts.push(`层数 ×${formatNumber(stacks, 2)}`)
  const modifierAddition = Number(source?.buffModifierAddition ?? 0)
  if (Number.isFinite(modifierAddition) && modifierAddition !== 0) {
    const sign = modifierAddition > 0 ? "+" : ""
    const isPercentStat = String(source?.displayValue ?? "").includes("%")
    parts.push(`修正 ${sign}${formatNumber(modifierAddition, 2)}${isPercentStat ? "%" : ""}`)
  }
  const modifierFactor = Number(source?.buffModifierFactor ?? 1)
  if (Number.isFinite(modifierFactor) && modifierFactor !== 1) parts.push(`修正 ×${formatNumber(modifierFactor, 4)}`)
  const condition = compact ? "" : String(source?.condition ?? "").trim()
  if (condition) parts.push(condition)
  return parts.join(" · ")
}

export function previewFormula(row: DisplayRow): string {
  const lines = formulaLines(row).filter(line => line.trim())
  const last = lines[lines.length - 1] ?? row?.details?.[0] ?? ""
  // 锐暴期望的末段已经代入有效暴击率，固定后再展开前面的封顶推导。
  if (row?.key === "crit.sharp" && last.startsWith("C锐暴 = clamp(")) {
    return last.split("；").pop()?.trim() || last
  }
  return last
}

export function hasSourceHeader(group: SourceGroup): boolean {
  return Boolean(group.label?.trim() || group.totalDisplayValue || group.note || group.childValue)
}

/** 容量包含摘要。优先保留组头、原合计和备注，其次是没有合计的组的第一条来源。 */
export function planSourcePreview(groups: SourceGroup[], childCount: number, capacity: number) {
  const rows = groups.map((group, index) => ({
    ...group,
    index,
    hasHeader: hasSourceHeader(group),
    count: group.items?.length ?? 0,
    items: [] as Source[],
  }))
  const total = rows.reduce((sum, row) => sum + Number(row.hasHeader) + row.count, childCount)
  const budget = Math.max(0, Math.floor(capacity))
  let remaining = Math.max(0, budget - Number(total > budget))
  const visible = rows.filter(row => {
    if (!row.hasHeader) return row.count > 0
    if (!remaining) return false
    remaining--
    return true
  })
  const hiddenGroups = rows.filter(row => row.hasHeader).length - visible.filter(row => row.hasHeader).length

  function takeOne(row: typeof rows[number]) {
    if (remaining && row.items.length < row.count) {
      row.items.push(groups[row.index].items![row.items.length])
      remaining--
    }
  }

  for (const row of visible) {
    if (!row.totalDisplayValue && !row.childValue) takeOne(row)
  }
  const children = Math.min(childCount, remaining)
  remaining -= children
  while (remaining > 0) {
    const before = remaining
    for (const row of visible) takeOne(row)
    if (remaining === before) break
  }

  const hidden = rows.flatMap((row, index) => groups[index].items?.slice(row.items.length) ?? [])
  const labels = [...new Set(hidden.map(source => source.categoryLabel).filter(Boolean))]
  const summary: string[] = []
  if (children < childCount) summary.push(`省略 ${childCount - children} 条推导`)
  if (hidden.length) summary.push(`共省略 ${hidden.length} 项来源`)
  if (hiddenGroups) summary.push(`${hiddenGroups} 组未展开`)
  if (labels.length && budget > 1) summary.push(`含${labels.slice(0, 3).join("、")}${labels.length > 3 ? "等" : ""}`)
  return {
    children,
    groups: visible.filter(row => row.hasHeader || row.items.length),
    summary: summary.join(" · "),
    rowCount: Math.min(total, budget),
  }
}
