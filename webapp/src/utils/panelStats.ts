import { isPercentPanelStat } from "@core/panelStats.js"
import { formatNumber, formatPercent } from "@/utils/format"

export const PANEL_ROUNDING_EPSILON = 1e-9

function ceilPanelDisplayInteger(value: number): number {
  if (!Number.isFinite(value)) return value
  const rounded = value > 0
    ? Math.ceil(value - PANEL_ROUNDING_EPSILON)
    : Math.floor(value + PANEL_ROUNDING_EPSILON)
  return rounded === 0 ? 0 : rounded
}

function floorPanelDisplayInteger(value: number): number {
  if (!Number.isFinite(value)) return value
  const rounded = value >= 0
    ? Math.floor(value + PANEL_ROUNDING_EPSILON)
    : Math.ceil(value - PANEL_ROUNDING_EPSILON)
  return rounded === 0 ? 0 : rounded
}

// 局内展示近似整数：对齐实测样本（20148×1.05=21155.4→21155，20650×1.05=21682.5→21682，18139×1.05=19045.95→19046，
// +144.576→+145，+44.4672→+44）；半值按偶数舍入匹配 21682.5→21682，仅作展示，不推广至结算。
function roundInCombatDisplayInteger(value: number): number {
  if (!Number.isFinite(value)) return value
  const sign = value < 0 ? -1 : 1
  const abs = Math.abs(value)
  const floor = Math.floor(abs)
  const frac = abs - floor
  if (Math.abs(frac - 0.5) <= PANEL_ROUNDING_EPSILON) {
    const even = floor % 2 === 0 ? floor : floor + 1
    return even === 0 ? 0 : sign * even
  }
  const rounded = frac > 0.5 ? floor + 1 : floor
  return rounded === 0 ? 0 : sign * rounded
}

export function formatPanelValue(key: string, value: number, scope: "outOfCombat" | "inCombat" = "outOfCombat"): string {
  if (scope === "inCombat") {
    if (key === "hp" || key === "atk" || key === "sheerForce") {
      return formatNumber(roundInCombatDisplayInteger(value), 0)
    }
    if (key === "def" || key === "anomalyMastery") {
      return formatNumber(floorPanelDisplayInteger(value), 0)
    }
  } else {
    if (key === "hp") {
      return formatNumber(ceilPanelDisplayInteger(value), 0)
    }
    if (key === "atk" || key === "def" || key === "anomalyMastery") {
      return formatNumber(floorPanelDisplayInteger(value), 0)
    }
  }
  if (key === "energyRegen") {
    return formatNumber(value, 2)
  }
  return isPercentPanelStat(key) ? formatPercent(value) : formatNumber(value, 1)
}
