import { formatNumber } from "@/utils/format"

interface Source {
  id?: string
  label?: string
  categoryLabel?: string
  coverage?: number
  stacks?: number
  buffModifierAddition?: number
  buffModifierFactor?: number
  displayValue?: string
  condition?: string
}

interface SourceGroup {
  key?: string
  label?: string
  totalDisplayValue?: string
  note?: string
  items?: Source[]
}

type DisplayRow = {
  key?: string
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

export function sourceMeta(source: Source | null | undefined): string {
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
  const condition = String(source?.condition ?? "").trim()
  if (condition) parts.push(condition)
  return parts.join(" · ")
}
