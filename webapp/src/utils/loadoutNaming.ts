export interface BuildDefaultLoadoutNameParams {
  wEngineName?: string
  teammateNames?: string[]
  existingNames?: string[]
  now?: Date
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

function formatMonthDay(date: Date): string {
  const month = String(date.getMonth() + 1).padStart(2, "0")
  const day = String(date.getDate()).padStart(2, "0")
  return `${month}${day}`
}

/**
 * 5A 自动套装命名：`音擎 · 队友1+队友2 · MMDD-n`
 * - 省去冗余角色名（套装列表与工作台下拉框已按角色归类或自带角色头）
 * - 无队友时展示「单人」，单队友只写队友名，双队友用 `+` 连接
 * - 在同前缀现有套装中取最大序号 + 1，避免重名或删除中间项后撞号
 */
export function buildDefaultLoadoutName({
  wEngineName = "",
  teammateNames = [],
  existingNames = [],
  now = new Date(),
}: BuildDefaultLoadoutNameParams): string {
  const weaponPart = String(wEngineName ?? "").trim() || "无音擎"
  const cleanTeammates = (Array.isArray(teammateNames) ? teammateNames : [])
    .map(name => String(name ?? "").trim())
    .filter(Boolean)
  const teamPart = cleanTeammates.length ? cleanTeammates.join("+") : "单人"
  const prefix = `${weaponPart} · ${teamPart} · ${formatMonthDay(now)}`
  const pattern = new RegExp(`^${escapeRegExp(prefix)}-(\\d+)$`)
  let maxIndex = 0
  for (const existing of Array.isArray(existingNames) ? existingNames : []) {
    const match = String(existing ?? "").trim().match(pattern)
    if (!match) continue
    const num = Number(match[1])
    if (Number.isInteger(num) && num > maxIndex) {
      maxIndex = num
    }
  }
  return `${prefix}-${maxIndex + 1}`
}
