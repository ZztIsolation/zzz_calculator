import { h, type VNodeChild } from "vue"
import ImageAvatar from "@/components/ImageAvatar.vue"
import { canonicalFilterAttribute } from "@/utils/agentTaxonomy"
import { thumbnailForAgent, thumbnailForDriveDiscSet } from "@/utils/assets"
import { driveDiscDisplayId } from "@/utils/driveDiscProvenance"
import { attributeLabel, formatDriveDiscStat, formatNumber, labelOf, specialtyLabel } from "@/utils/format"
import { driveDiscUsageStateForAgent, resolveDriveDiscDisplaySetName } from "@core/inventory-model.js"
import { DRIVE_DISC_STORE_BUSY } from "@runtime/drive-disc-import-lock"
import { DRIVE_DISC_STORAGE_TIMEOUT } from "@runtime/local-store.js"

export const ALL_PRESET_AGENTS = "__all__"
export const PRESET_PAGE_SIZE = 12

export const SUB_STAT_LABELS: Record<string, string> = {
  hpFlat: "小生命（固定生命值）",
  atkFlat: "小攻击（固定攻击力）",
  defFlat: "小防御（固定防御力）",
  hpPct: "大生命（生命值%）",
  atkPct: "大攻击（攻击力%）",
  defPct: "大防御（防御力%）",
  critRate: "暴击率",
  critDmg: "暴击伤害",
  anomalyProficiency: "异常精通",
  penFlat: "穿透值",
}

export const PERCENT_SUB_STATS = new Set(["hpPct", "atkPct", "defPct", "critRate", "critDmg"])

export const ROLL_COUNT_OPTIONS = Array.from({ length: 6 }, (_, index) => ({
  label: `${index + 1} 个词条`,
  value: index + 1,
}))

export const ROLL_EPSILON = 1e-6
export const LOADOUT_SAVE_LOCK_TIMEOUT_MS = 5_000
export const LOADOUT_SAVE_STORAGE_TIMEOUT_MS = 15_000

export const RESTRICTION_STATUS_OPTIONS = [
  { label: "全部限制状态", value: "" },
  { label: "可用", value: "available" },
  { label: "已锁定", value: "reserved" },
  { label: "已排除", value: "excluded" },
]

export const DRIVE_DISC_SORT_OPTIONS = [
  { label: "默认排序", value: "default" },
  { label: "等级从高到低", value: "level_desc" },
  { label: "等级从低到高", value: "level_asc" },
  { label: "强化次数从多到少", value: "rolls_desc" },
  { label: "按套装归类", value: "set" },
]

export interface FilterChip {
  key: string
  label: string
  clear: () => void
}

export type SelectOption = {
  label: string
  value: string
  set?: any
}

export interface SlotTab {
  name: string
  value: number
  count: number
}

export interface LoadoutDiscRow {
  slot: number
  id: string
  disc: any | null
  missingReference: boolean
}

export interface LoadoutSetSummaryItem {
  setId: string
  name: string
  count: number
}

export interface RestrictionConflictMode {
  title: string
  copy: string
  action: string
}

export interface ImportPreviewSection {
  key: string
  label: string
  count: number
  rows: any[]
}

export function canonicalPresetAttribute(raw: unknown): string {
  const value = String(raw ?? "").trim()
  if (value === "auric_ink") return "ether"
  return canonicalFilterAttribute(value)
}

export function formatDiscMainStat(disc: any, meta: any): string {
  return formatDriveDiscStat(disc?.mainStat, meta)
}

export function resolveDriveDiscSet(disc: any, driveDiscSets: any[]) {
  const byId = driveDiscSets.find((set: any) => set.id === disc?.setId)
  if (byId) {
    return byId
  }
  const setName = String(disc?.setName ?? "").trim()
  const byName = setName
    ? driveDiscSets.find((set: any) => labelOf(set) === setName || set?.name?.zhCN === setName || set?.name?.en === setName)
    : null
  if (byName) {
    return byName
  }
  return {
    id: String(disc?.setId ?? ""),
    name: { zhCN: setName || String(disc?.setId ?? "未知套装") },
    images: {},
  }
}

export function resolveDriveDiscName(disc: any, driveDiscSets: any[]): string {
  return resolveDriveDiscDisplaySetName(disc, labelOf(resolveDriveDiscSet(disc, driveDiscSets)))
}

export function resolveDriveDiscIcon(disc: any, driveDiscSets: any[]): string {
  return thumbnailForDriveDiscSet(resolveDriveDiscSet(disc, driveDiscSets))
}

export function driveDiscIdentityMeta(disc: any): string {
  return driveDiscDisplayId(disc)
}

export function findKnownAgent(agentId: string | null | undefined, knownAgents: any[]) {
  return knownAgents.find((agent: any) => agent.id === agentId)
}

export function resolveAgentDisplayName(agentId: string | null | undefined, knownAgents: any[]): string {
  if (!agentId) return "公共"
  const agent = findKnownAgent(agentId, knownAgents)
  return agent ? labelOf(agent) : `未知角色（${agentId}）`
}

export function formatAgentMetaText(agent: any): string {
  if (!agent) return ""
  const parts: string[] = []
  if (agent.specialty) parts.push(specialtyLabel(agent.specialty))
  if (agent.attribute) parts.push(attributeLabel(agent.attribute))
  return parts.join(" · ")
}

export function explicitExclusionIds(disc: any): string[] {
  return Array.isArray(disc?.excludedForAgentIds)
    ? disc.excludedForAgentIds.map((id: any) => String(id ?? "").trim()).filter(Boolean)
    : []
}

export function buildRestrictionSummary(disc: any, knownAgents: any[], filteredAgentId = ""): string[] {
  const lines: string[] = []
  const reservedForAgentId = String(disc?.reservedForAgentId ?? "").trim()
  const exclusions = explicitExclusionIds(disc)
  const nameOf = (id: string) => resolveAgentDisplayName(id, knownAgents)
  if (reservedForAgentId) lines.push(`专属：${nameOf(reservedForAgentId)}`)
  if (exclusions.length) {
    lines.push(`排除：${exclusions.map(nameOf).join("、")}`)
  }
  if (filteredAgentId) {
    const usage = driveDiscUsageStateForAgent(disc, filteredAgentId)
    if (usage.state === "excluded-by-reservation") {
      lines.push(`由${nameOf(reservedForAgentId)}占用`)
    } else if (usage.state === "excluded-explicit" && !exclusions.length) {
      lines.push(`排除：${nameOf(filteredAgentId)}`)
    }
  }
  return lines
}

export function loadoutDisplayName(loadout: any): string {
  const name = String(loadout?.name ?? "").trim()
  if (name) return name
  const id = String(loadout?.id ?? "").trim()
  if (!id || /^(snapshot-loadout:|enka-loadout:|loadout-)/i.test(id)) {
    return "未命名预设"
  }
  return id
}

export function buildLoadoutDiscRows(loadout: any, driveDiscs: any[], fallbackOwnerId: string): LoadoutDiscRow[] {
  const idsBySlot = loadout?.driveDiscIdsBySlot ?? loadout?.idsBySlot ?? {}
  const ownerId = String(loadout?.ownerId ?? fallbackOwnerId ?? "default")
  return [1, 2, 3, 4, 5, 6].map(slot => {
    const id = String(idsBySlot[String(slot)] ?? "").trim()
    const disc = id
      ? driveDiscs.find((item: any) =>
          String(item.id) === id
          && String(item.ownerId ?? "default") === ownerId
          && Number(item.partition) === slot)
      : null
    return { slot, id, disc: disc ?? null, missingReference: Boolean(id && !disc) }
  })
}

export function buildLoadoutSetSummary(
  loadout: any,
  driveDiscs: any[],
  driveDiscSets: any[],
  fallbackOwnerId: string,
): LoadoutSetSummaryItem[] {
  const counts = new Map<string, LoadoutSetSummaryItem>()
  for (const row of buildLoadoutDiscRows(loadout, driveDiscs, fallbackOwnerId)) {
    if (!row.disc) continue
    const setId = String(row.disc.setId || row.disc.setName || "")
    const name = resolveDriveDiscName(row.disc, driveDiscSets)
    const entry = counts.get(setId)
    if (entry) entry.count += 1
    else counts.set(setId, { setId, name, count: 1 })
  }
  return [...counts.values()].sort((left, right) => right.count - left.count || left.name.localeCompare(right.name, "zh-CN"))
}

export function formatLoadoutScoreText(loadout: any): string {
  if (loadout?.score === null || loadout?.score === undefined || !Number.isFinite(Number(loadout.score))) {
    return ""
  }
  return `评分 ${formatNumber(Number(loadout.score), 0)}`
}

export function suggestWarehouseLoadoutName(targetAgentId: string, loadouts: any[], knownAgents: any[]): string {
  const baseLabel = targetAgentId ? resolveAgentDisplayName(targetAgentId, knownAgents) : "通用"
  const prefix = `${baseLabel} · 预设 `
  let maxIndex = 0
  for (const loadout of loadouts) {
    const existing = String(loadout?.name ?? "").trim()
    if (!existing.startsWith(prefix)) continue
    const suffix = Number(existing.slice(prefix.length))
    if (Number.isInteger(suffix) && suffix > maxIndex) maxIndex = suffix
  }
  return `${prefix}${maxIndex + 1}`
}

export function loadoutSaveFailureMessage(error: unknown): string {
  const code = String((error as any)?.code ?? "")
  if (code === DRIVE_DISC_STORE_BUSY) {
    return "其他页面或旧版本页面正在写入驱动盘库存。请刷新或关闭其他 Calculator 页面后重试。"
  }
  if (code === DRIVE_DISC_STORAGE_TIMEOUT) {
    return "浏览器数据库响应超时，本次套装预设未保存。请稍后重试。"
  }
  const detail = error instanceof Error ? error.message : String(error ?? "")
  return detail || "保存套装预设时发生未知错误，请重试。"
}

export function discOptionLabel(disc: any, meta: any): string {
  const displayId = driveDiscDisplayId(disc)
  return `${disc.setName || disc.setId} · ${disc.partition}号位 · ${formatDiscMainStat(disc, meta)}${displayId ? ` · ${displayId}` : ""}`
}

export function defaultMainStatForSlot(slot: number | string | undefined, meta: any): string {
  const pool = meta?.statRules?.driveDisc?.mainStatPools?.[String(slot)] ?? []
  return pool[0] ?? "hpFlat"
}

export function defaultMainStatValue(stat: string): number {
  const defaults: Record<string, number> = {
    hpFlat: 2200,
    atkFlat: 316,
    defFlat: 184,
    critRate: 24,
    critDmg: 48,
    anomalyProficiency: 92,
    anomalyMastery: 30,
    energyRegen: 60,
  }
  return defaults[stat] ?? 30
}

export function subStatStepFor(stat: string, steps: Record<string, number>): number {
  const step = Number(steps[stat] ?? 0)
  return Number.isFinite(step) && step > 0 ? step : 0
}

export function subStatValueFor(stat: string, rolls: unknown, steps: Record<string, number>): number {
  const value = subStatStepFor(stat, steps) * Number(rolls)
  return Number.isFinite(value) ? Number(value.toFixed(6)) : 0
}

export function inferredRollCount(item: any, steps: Record<string, number>): number | null {
  const step = subStatStepFor(String(item?.stat ?? ""), steps)
  const value = Number(item?.value)
  if (!step || !Number.isFinite(value)) {
    return null
  }
  const rolls = value / step
  const integerRolls = Math.round(rolls)
  if (Math.abs(rolls - integerRolls) > ROLL_EPSILON || integerRolls < 1 || integerRolls > 6) {
    return null
  }
  return integerRolls
}

export function emptyEditorSubStat() {
  return { stat: "", value: 0, rolls: 1 }
}

export function fixedEditorSubStats(items: any[] = [], steps: Record<string, number> = {}) {
  return [
    ...items.slice(0, 4).map((item: any) => ({
      ...item,
      rolls: inferredRollCount(item, steps),
    })),
    ...Array.from({ length: 4 }, () => emptyEditorSubStat()),
  ].slice(0, 4)
}

export function storedSubStat(item: any, steps: Record<string, number>) {
  const stat = String(item?.stat ?? "")
  const rollCount = Number(item?.rolls)
  if (!Number.isInteger(rollCount) || rollCount < 1 || rollCount > 6) {
    return { stat, value: item?.value }
  }
  return {
    stat,
    value: subStatValueFor(stat, rollCount, steps),
  }
}

export function formattedSubStatValue(item: any, steps: Record<string, number>): string {
  if (!item?.stat || !Number.isInteger(Number(item?.rolls))) {
    return "待选择"
  }
  const value = subStatValueFor(item.stat, item.rolls, steps)
  return PERCENT_SUB_STATS.has(item.stat) ? `${value}%` : String(value)
}

export function validateDiscDraftObject(draft: any, allowedSubStatKeys: string[]): string {
  if (String(draft?.rarity ?? "S") !== "S") {
    return "手动编辑仅支持 S 级驱动盘；当前导入记录会保持原样。"
  }
  const subStats = draft?.subStats ?? []
  if (subStats.length !== 4) {
    return "请为四个副词条分别选择属性。"
  }
  const seen = new Set<string>()
  for (const item of subStats) {
    const stat = String(item?.stat ?? "")
    if (!stat) {
      return "请为四个副词条分别选择属性。"
    }
    if (!allowedSubStatKeys.includes(stat)) {
      return "请选择合法的驱动盘副词条。"
    }
    if (stat === String(draft?.mainStat?.stat ?? "")) {
      return "副词条不能与主词条相同。"
    }
    if (seen.has(stat)) {
      return "同一种副词条不能重复选择。"
    }
    seen.add(stat)
    const rolls = Number(item?.rolls)
    if (!Number.isInteger(rolls) || rolls < 1 || rolls > 6) {
      return `${SUB_STAT_LABELS[stat]}的现有数值无法精确换算为 1～6 个词条，请重新选择词条数。`
    }
  }
  return ""
}

export function createRenderSetOptionLabel(getDriveDiscSets: () => any[]) {
  return (option: any): VNodeChild => {
    const driveDiscSets = getDriveDiscSets()
    const set = option?.set ?? driveDiscSets.find((item: any) => item.id === option?.value)
    const name = String(option?.label ?? labelOf(set) ?? option?.value ?? "未知套装")
    return h("span", { class: "discs-select-option-row" }, [
      h(ImageAvatar, { src: thumbnailForDriveDiscSet(set), name, size: 20, round: true, bare: true }),
      h("span", { class: "discs-select-option-text", title: name }, name),
    ])
  }
}

export function createRenderAgentOptionLabel(getKnownAgents: () => any[]) {
  return (option: any): VNodeChild => {
    const id = String(option?.value ?? "")
    const text = String(option?.label ?? id)
    const agent = id && id !== ALL_PRESET_AGENTS && !["reserved", "public"].includes(id)
      ? findKnownAgent(id, getKnownAgents())
      : null
    if (!agent) return text
    return h("span", { class: "discs-select-option-row" }, [
      h(ImageAvatar, { src: thumbnailForAgent(agent), name: labelOf(agent), size: 20, round: true }),
      h("span", { class: "discs-select-option-text", title: text }, text),
    ])
  }
}
