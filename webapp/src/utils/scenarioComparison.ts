import { CUSTOM_PANEL_PERCENT_KEYS, CUSTOM_PANEL_STAT_KEYS } from "@core/customPanel-core.js"
import type { ScenarioSnapshot } from "@/stores/scenario"
import { scenarioCompatibility } from "./scenarioCompatibility"
import { settlementTitles } from "./settlementTitles"

type Ready = Extract<ScenarioSnapshot, { status: "ready" }>
type Settlement = Ready["result"]["damage"]["events"][number]

interface EventSide {
  id: string
  index: number
  title: string
  value: number
}

export interface ScenarioEventRow {
  status: "matched" | "onlyA" | "onlyB" | "unmatched"
  reason?: "missingId" | "duplicateId" | "unknownSource" | "differentSource"
  a: EventSide | null
  b: EventSide | null
  delta: number | null
  relativePct: number | null
}

function difference(a: number, b: number, allowRelative: boolean) {
  const delta = b - a
  const pct = allowRelative && a !== 0 ? delta / a * 100 : NaN
  return {
    delta: Number.isFinite(delta) ? delta : null,
    relativePct: Number.isFinite(pct) ? pct : null,
  }
}

// 结算后的倍率、等级和技能标签可能随练度变化，招式身份只看目录路径。
function skillPath(ref: any) {
  if (!ref?.categoryId || !ref.moveId || !ref.rowId) return null
  return [ref.agentSkillId, ref.categoryId, ref.moveId, ref.rowId]
}

function sourceKey(event: Settlement, byId: Map<string, Settlement | null>): string | null {
  const { kind, input } = event
  const settlement = event.settlementType ?? input?.settlementType
  if (kind === "emberSettlement") {
    // 烬灭没有自己的技能引用，按核心追加的后缀查找触发招式。
    const parentId = event.id.match(/^(.+)::(?:ember|echo)$/)?.[1]
    const parent = parentId && byId.get(parentId)
    if (!parent || parent.kind !== "sharp") return null
    const trigger = sourceKey(parent, byId)
    return trigger && JSON.stringify([kind, settlement, trigger])
  }
  if (!input) return null
  if (["direct", "sheer", "sharp"].includes(kind)) {
    const ref = input.skillSource ?? input.skillRef
    const path = ref ? skillPath(ref) : Number.isFinite(input.skillMultiplier)
      ? ["manual", input.skillMultiplier, input.damageBasis, input.damageElement] : null
    return path && JSON.stringify([kind, settlement, path])
  }
  if (kind !== "anomaly" || !["attribute", "disorder", "release", "turbulence"].includes(settlement)) return null
  const effect = input.anomalyEffect ?? input.previousAnomalyEffect
  if (!effect) return null
  const trigger = input.triggerActorRef
  const actor = input.anomalySource?.actorRef
  if (settlement === "release" && (!trigger?.agentId || !trigger.profileId?.trim() || !actor?.agentId)) return null
  const refs = [input.releaseSkillSource ?? input.releaseSkillRef,
    input.additionalProficiencySkillSource ?? input.additionalProficiencySkillRef]
  const paths = refs.map(ref => ref == null ? [] : skillPath(ref))
  const contributors = (input.buildupContributors ?? []).map((entry: any) => skillPath(entry.skillSource ?? entry.skillRef))
  if (paths.includes(null) || contributors.includes(null)) return null
  return JSON.stringify([kind, settlement, effect, input.previousAnomalyEffect, input.anomalyVariant,
    input.disorderType, trigger?.agentId, trigger?.profileId, actor?.agentId, paths, contributors])
}

function indexedEvents(events: Settlement[]) {
  const titles = settlementTitles(events)
  const byId = new Map<string, Settlement | null>()
  for (const event of events) byId.set(event.id, byId.has(event.id) ? null : event)
  const sides = events.map((event, index) => ({
    id: event.id, index, title: titles[index], value: event.finalDamage,
  }))
  return { sides, byId }
}

function eventRows(a: Settlement[], b: Settlement[], allowRelative: boolean) {
  const left = indexedEvents(a)
  const right = indexedEvents(b)
  const candidates = new Map(right.sides.map(side => [side.id, side]))
  const paired = new Set<string>()
  const rows: ScenarioEventRow[] = []
  function check(side: EventSide, fromA: boolean) {
    const id = side.id
    const x = left.byId.get(id), y = right.byId.get(id)
    const single = { a: fromA ? side : null, b: fromA ? null : side, delta: null, relativePct: null }
    const reject = (reason: ScenarioEventRow["reason"]) =>
      rows.push({ ...single, status: "unmatched", reason })
    if (!id?.trim()) return reject("missingId")
    if (x === null || y === null) return reject("duplicateId")
    if (!x || !y) return rows.push({ ...single, status: fromA ? "onlyA" : "onlyB" })
    const sourceA = sourceKey(x, left.byId), sourceB = sourceKey(y, right.byId)
    if (!sourceA || !sourceB) return reject("unknownSource")
    if (sourceA !== sourceB) return reject("differentSource")
    paired.add(id)
    rows.push({ status: "matched", a: side, b: candidates.get(id)!,
      ...difference(x.finalDamage, y.finalDamage, allowRelative) })
  }
  for (const side of left.sides) check(side, true)
  for (const side of right.sides) if (!paired.has(side.id)) check(side, false)
  return rows
}

function panelChanges(a: Ready, b: Ready) {
  const left = a.result.outOfCombat.panel, right = b.result.outOfCombat.panel
  return CUSTOM_PANEL_STAT_KEYS.flatMap(stat => {
    const x = left[stat], y = right[stat]
    if (x === y || !Number.isFinite(x) || !Number.isFinite(y)) return []
    const percentagePoints = CUSTOM_PANEL_PERCENT_KEYS.has(stat)
    const factor = percentagePoints ? 100 : 1
    return [{ stat, percentagePoints, a: x * factor, b: y * factor, delta: (y - x) * factor }]
  })
}

export function compareScenarios(
  a: ScenarioSnapshot, b: ScenarioSnapshot, current: Parameters<typeof scenarioCompatibility>[2],
) {
  const compatibility = scenarioCompatibility(a, b, current)
  if (!compatibility.allowDelta || a.status !== "ready" || b.status !== "ready") {
    return { ...compatibility, total: null, rows: [], panelChanges: [] }
  }
  // C13 的 total 已区分总伤与评分。选中事件、次数和白盒子段均不参与再次汇总。
  const total = {
    metric: a.metric, suffix: a.result.damage.scoreSuffix ?? null, a: a.total, b: b.total,
    ...difference(a.total, b.total, compatibility.allowRelative),
  }
  const rows = a.metric === "damage"
    ? eventRows(a.result.damage.events, b.result.damage.events, compatibility.allowRelative) : []
  return { ...compatibility, total, rows, panelChanges: panelChanges(a, b) }
}

export type ScenarioComparison = ReturnType<typeof compareScenarios>
