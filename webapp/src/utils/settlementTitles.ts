import { damageEventKindLabel, damageEventSubjectLabel, damageEventTitle } from "./format"

export function isLuminescenceScoreKind(value: unknown): boolean {
  return ["luminescenceTeamScore", "luminescenceScore"].includes(String(value ?? ""))
}

function isRawIdentifierText(value: string): boolean {
  return /^[a-z][A-Za-z0-9_.:-]*$/u.test(value.trim())
}

function readableLabel(value: unknown): string {
  const text = String(value ?? "").trim()
  return text && !isRawIdentifierText(text) ? text : ""
}

const REDUNDANT_CATEGORY_PREFIXES = new Set([
  "普通攻击",
  "普攻",
  "特殊技",
  "连携技",
  "连携技与终结技",
  "终结技",
  "闪避",
  "支援技",
  "核心技",
])

function cleanSkillPath(text: string): string {
  const parts = text.split(" / ").map(part => part.trim()).filter(Boolean)
  if (!parts.length) return ""
  const working = [...parts]
  // 去掉与招式名重复或冗余的技能大类前缀（如 “连携技与终结技 / 终结技：xxx” -> “终结技：xxx”）
  if (working.length >= 2) {
    const first = working[0]
    const second = working[1]
    if (second.startsWith(first) || (REDUNDANT_CATEGORY_PREFIXES.has(first) && /[：:]/u.test(second))) {
      working.shift()
    }
  }
  if (working.length === 1) return working[0]
  // 清理尾段冗余 “伤害倍率” 后缀，与第 4 步弹窗保持一致
  const rowText = working[working.length - 1]
  const moveHead = working.slice(0, -1).join(" / ")
  if (rowText === "伤害倍率" || rowText === "倍率") {
    return moveHead
  }
  const compactRow = rowText.replace(/伤害倍率$/u, "").replace(/倍率$/u, "").trim()
  if (!compactRow) return moveHead
  const moveSuffix = moveHead.includes("：") ? moveHead.slice(moveHead.lastIndexOf("：") + 1).trim() : moveHead
  if (compactRow === moveSuffix || moveHead.endsWith(compactRow)) {
    return moveHead
  }
  return `${moveHead} · ${compactRow}`
}

function eventSkillLabel(event: any): string {
  const raw = readableLabel(event?.input?.skillSource?.label)
    || readableLabel(event?.skillSource?.label)
    || readableLabel(event?.label)
  return raw ? cleanSkillPath(raw) : ""
}

function baseEventTitle(event: any, meta?: any, skillCatalog?: any, objectiveKind?: unknown): string {
  if (event?.kind === "emberSettlement") return String(event.label ?? "烬灭")
  if (isLuminescenceScoreKind(event?.objectiveKind ?? objectiveKind)) {
    return "队伍异常评分"
  }
  if (event?.input?.settlementType === "turbulence") {
    return damageEventTitle(event.input, meta, skillCatalog)
  }
  const skillLabel = eventSkillLabel(event)
  if (skillLabel) return skillLabel
  const source = event?.input ?? event
  return `${damageEventKindLabel(source)} · ${damageEventSubjectLabel(source, meta, skillCatalog)}`
}

export function settlementTitles(list: any[], meta?: any, skillCatalog?: any, objectiveKind?: unknown): string[] {
  const rawEntries = list.map((event, index) => {
    const base = baseEventTitle(event, meta, skillCatalog, objectiveKind)
    const count = Number(event?.count ?? 1)
    const isTurbulence = event?.input?.settlementType === "turbulence"
    const isPolarized = event?.input?.disorderType === "polarized"
    const stunned = event?.input?.stunned
    return { event, index, base, count, isTurbulence, isPolarized, stunned }
  })

  // 检测同名事件（如柏妮思 2 个余烬/灼烧紊乱、月城柳 3 个感电紊乱、希格莉德 2 个敛枪式第三段），按极性/失衡状态自动补区分标
  const groupByBase = new Map<string, typeof rawEntries>()
  for (const item of rawEntries) {
    const arr = groupByBase.get(item.base) ?? []
    arr.push(item)
    groupByBase.set(item.base, arr)
  }

  return rawEntries.map(item => {
    const peers = groupByBase.get(item.base) ?? [item]
    let title = item.base
    if (peers.length > 1) {
      const hasMixedPolarity = peers.some(p => p.isPolarized) && peers.some(p => !p.isPolarized)
      if (hasMixedPolarity && item.isPolarized) {
        title = `${title}（极性）`
      }
      const hasStunned = peers.some(p => p.stunned === true)
      const hasUnstunned = peers.some(p => p.stunned === false)
      if (hasStunned && hasUnstunned && typeof item.stunned === "boolean") {
        title = `${title} · ${item.stunned ? "失衡" : "非失衡"}`
      }
    }
    const countSuffix = !item.isTurbulence && Number.isFinite(item.count) && item.count !== 1 ? ` ×${item.count}` : ""
    return `${title}${countSuffix}`
  })
}
