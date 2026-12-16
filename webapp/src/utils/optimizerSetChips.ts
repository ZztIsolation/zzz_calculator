export interface VisibleSetChipOptions {
  removable?: boolean
  maxVisible?: number
}

const CHIP_ICON_AND_GAP_PX = 20
const CHIP_REMOVE_BUTTON_PX = 17
const CHIP_ITEM_GAP_PX = 7
const MORE_BADGE_RESERVED_PX = 36

/**
 * 估算单枚无外框套装项的真实展示宽度（px，与 CSS 17px 图标 + 3px 间距 + 11.5px 字号精确对齐）。
 */
export function estimateSetChipWidth(label: string, removable = false): number {
  let textWidth = 0
  for (const ch of String(label ?? "").trim()) {
    textWidth += ch.charCodeAt(0) > 127 ? 11.5 : 6.8
  }
  return Math.ceil(CHIP_ICON_AND_GAP_PX + textWidth + (removable ? CHIP_REMOVE_BUTTON_PX : 0) + 1)
}

/**
 * 根据容器实测宽度决定可完整展示的套装数量：
 * - 全部放得下时完整显示，不产生 `+N`
 * - 放不下时为 `+N` 预留宽度，至少保留 1 枚完整套装
 */
export function countVisibleSetChips(
  labels: string[],
  availableWidthPx: number,
  options: VisibleSetChipOptions = {},
): number {
  const total = Array.isArray(labels) ? labels.length : 0
  if (total <= 0) return 0
  const maxVisible = options.maxVisible ?? total
  const limit = Math.min(total, Math.max(1, maxVisible))
  const width = Number(availableWidthPx)
  if (!Number.isFinite(width) || width <= 0) {
    return limit
  }

  const removable = Boolean(options.removable)
  const widths = labels.slice(0, limit).map(label => estimateSetChipWidth(label, removable))

  // 先检查全部（未超上限时）是否无需 `+N` 即可直接完整放下
  if (limit === total) {
    const allWidth = widths.reduce((sum, item, idx) => sum + item + (idx > 0 ? CHIP_ITEM_GAP_PX : 0), 0)
    if (allWidth <= width) {
      return total
    }
  }

  // 需要 `+N` 徽标时，预留其宽度再尽量放满完整项
  const budget = Math.max(0, width - MORE_BADGE_RESERVED_PX)
  let used = 0
  let count = 0
  for (let i = 0; i < widths.length; i += 1) {
    const next = used + (i > 0 ? CHIP_ITEM_GAP_PX : 0) + widths[i]
    if (next <= budget) {
      used = next
      count += 1
    } else {
      break
    }
  }
  return Math.max(1, count)
}
