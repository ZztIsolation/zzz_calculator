import type { CalculationInput } from "@/types/calculation"

// 这个版本也写入优化结果缓存。排序和 JSON 的缺省值处理必须与已存的 v9 榜单一致。
export const CALCULATION_SEMANTICS_VERSION = 9

function ordered(value: unknown): unknown {
  // 伤害事件、手动效果等数组的顺序有意义，只对对象的键排序。
  if (Array.isArray(value)) return value.map(ordered)
  if (!value || typeof value !== "object") return value
  const source = value as Record<string, unknown>
  const result: Record<string, unknown> = Object.create(null)
  for (const key of Object.keys(source).sort()) result[key] = ordered(source[key])
  return result
}

export function canonicalFingerprint(value: object): string {
  return JSON.stringify(ordered(value))
}

type FingerprintInput = CalculationInput & { ownerId?: string; settings?: unknown }

// 自定义循环按全轴总伤害评分。让明细选中项固定在首条，不改变事件顺序或实际计算请求。
function scoringDamage(damage: CalculationInput["damage"]) {
  if (damage?.mode !== "custom" || !Array.isArray(damage.events) || damage.events.length < 2) return damage
  return { ...damage, selectedEventId: damage.events[0]?.id }
}

// 旧 v9 榜单可能保存了另一条明细。只调整内存中的比较依据，不覆盖旧存档。
export function restoredCalculationFingerprint(text: string): string {
  if (!text.includes('"selectedEventId"')) return text
  try {
    const saved = JSON.parse(text)
    if (saved?.calculationSemanticsVersion !== CALCULATION_SEMANTICS_VERSION) return text
    const damage = scoringDamage(saved.damage)
    return damage === saved.damage ? text : canonicalFingerprint({ ...saved, damage })
  } catch {
    return text
  }
}

export function calculationInputFingerprint(input: FingerprintInput, scope: "workbench" | "optimizer"): string {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return JSON.stringify({ calculationSemanticsVersion: CALCULATION_SEMANTICS_VERSION })
  }
  // 账号和约束独立校验。保留旧输入的 combat、skillLevelsByCategory 和扩展字段。
  const { label, ownerId, settings, driveDiscs, damage, ...conditions } = input
  return canonicalFingerprint({
    ...conditions,
    damage: scope === "optimizer" ? scoringDamage(damage) : damage,
    // 工作台收到的是库存层已提取的计算用盘。优化器用搜索候选替换穿戴盘。
    ...(scope === "workbench" && { driveDiscs }),
    calculationSemanticsVersion: CALCULATION_SEMANTICS_VERSION,
  })
}
