import { toCalculatorDriveDisc } from "@core/drive-disc-core.js"
import { isLuminescenceSettlement } from "@core/luminescence.js"
import { damageSkillRowsWithGeneratedTotals, defaultSkillLevel, isCoreSkillLevelScale, isSkillMoveUnlockedForCinema } from "@core/skillMultiplierCandidates.js"
import type { ScenarioDraft, ScenarioInput, ScenarioSnapshot } from "@/stores/scenario"
import { CALCULATION_SEMANTICS_VERSION } from "./calculationVersion"
import { teammateBuffCandidates, wEngineIdFromTeamBuffId } from "./combatBuffs"
import { inferBuffPickerState } from "./teammateBuffPicker"

type Reason = "account" | "agent" | "catalog" | "version" | "metric"
  | Extract<ScenarioSnapshot, { status: "blocked" }>["reason"]
  | keyof ReturnType<typeof scenarioConditions>

type Group = keyof ReturnType<typeof scenarioConditions>
export interface ScenarioChange {
  group: Group
  field: string
  key?: string
  a: unknown
  b: unknown
}

export interface ScenarioCompatibility {
  changes: ScenarioChange[]
  scope: "fixed" | "team" | "combined" | "blocked" | "stale"
  reasons: Reason[]
  allowDelta: boolean
  allowRelative: boolean
}

// 字段录入顺序与比较无关，事件的出招顺序则必须保留。
function canonical<T>(value: T): T {
  return JSON.parse(JSON.stringify(value, (_, item) => {
    if (!item || typeof item !== "object" || Array.isArray(item)) return item
    return Object.fromEntries(Object.keys(item).sort().map(key => [key, item[key]]))
  }))
}

// 目录倍率由当前练度决定。没有单独练度选择的招式，省略等级与填入默认等级等价。
function skillReference(ref: any, levels: Record<string, number | string>, categories: any[]) {
  const { level, ...identity } = ref
  if (level == null || levels[ref.categoryId] != null) return identity
  const category = categories.find(item => item.id === ref.categoryId)
  const move = category?.moves?.find((item: any) => item.id === ref.moveId)
  const row = move?.rows?.find((item: any) => item.id === ref.rowId)
    ?? (move && damageSkillRowsWithGeneratedTotals(category, move).find((item: any) => item.id === ref.rowId))
  if (row && String(level) === String(defaultSkillLevel(category, move, row))) return identity
  return ref
}

function eventConditions(event: any, levels: Record<string, number | string>, categories: any[]) {
  const { label, ...active } = event
  if (event.anomalySource?.snapshot) {
    const { capturedAt, sourceConfigHash, ...snapshot } = event.anomalySource.snapshot
    active.anomalySource = { ...event.anomalySource, snapshot }
  }
  // 仅排除有目录引用时会被结算覆盖的缓存值，保留手填倍率、积蓄占比和触发条件。
  if (event.skillRef && !event.normalized && ["direct", "sheer", "sharp"].includes(event.kind)) {
    delete active.skillMultiplier
    active.skillRef = skillReference(event.skillRef, levels, categories)
  }
  if (event.additionalProficiencySkillRef && event.disorderType === "polarized") {
    active.additionalProficiencySkillRef = skillReference(event.additionalProficiencySkillRef, levels, categories)
    delete active.additionalProficiencyMultiplier
    delete active.additionalProficiencyMultiplierPct
    delete active.additionalProficiencySkillSource
  }
  if (event.releaseSkillRef && event.settlementType === "release") {
    active.releaseSkillRef = skillReference(event.releaseSkillRef, levels, categories)
    delete active.releaseSkillMultiplier
    delete active.releaseSkillSource
  }
  if (Array.isArray(event.buildupContributors)) {
    active.buildupContributors = event.buildupContributors.map((entry: any) => {
      if (!entry.skillRef) return entry
      const { skillSource, ...contributor } = entry
      return { ...contributor, skillRef: skillReference(entry.skillRef, levels, categories) }
    })
  }
  return active
}

export function scenarioEnvironmentIds(meta: any) {
  return new Set<string>([
    ...(meta?.combatBuffs ?? []).filter((buff: any) => ["field", "boss"].includes(buff.sourceType)),
    ...(meta?.bossCombatBuffs ?? []),
  ].map((buff: any) => buff.id))
}

export function scenarioDiscValue(disc: any) {
  if (!disc) return null
  const value = toCalculatorDriveDisc(disc)
  return { ...value, id: String(value.id), partition: Number(value.partition) }
}

export function validScenarioSkills(events: any[], build: ScenarioDraft["build"], meta: any) {
  const skills = meta.agentSkills?.find((item: any) => item.agentId === build.agentId)
  function valid(ref: any, kind = "damageMultiplier") {
    if (ref == null) return true
    if (ref.agentSkillId && ref.agentSkillId !== skills?.id) return false
    const category = skills?.categories?.find((item: any) => item.id === ref.categoryId)
    const move = category?.moves?.find((item: any) => item.id === ref.moveId)
    if (!move || !isSkillMoveUnlockedForCinema(move, build.cinemaLevel)) return false
    // P0 也能选择已录入招式。潜能成长由本侧构筑在结算时处理。
    const rows = kind === "damageMultiplier" ? damageSkillRowsWithGeneratedTotals(category, move) : move.rows
    return rows.some((row: any) => row.id === ref.rowId && (row.kind ?? "damageMultiplier") === kind)
  }
  return Array.isArray(events) && events.every(event => isPlainObject(event) && valid(event.skillRef)
    && valid(event.releaseSkillRef, "releaseMultiplier")
    && valid(event.additionalProficiencySkillRef, "polarizedDisorderMultiplier")
    && (event.buildupContributors == null || (Array.isArray(event.buildupContributors)
      && event.buildupContributors.every((entry: any) => isPlainObject(entry) && valid(entry.skillRef)))))
}

export function isPlainObject(value: unknown): value is Record<string, any> {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

export const MAIN_STAT_SLOTS = new Set(["4", "5", "6"])

export function originalMainStatForSlot(source: ScenarioDraft["source"] | undefined, slot: string): string | undefined {
  if (!MAIN_STAT_SLOTS.has(slot) || !isPlainObject(source)) return undefined
  if (source.kind === "customPanel") {
    const mainStats = isPlainObject(source.record) ? source.record.mainStats : null
    const stat = isPlainObject(mainStats) && Object.prototype.hasOwnProperty.call(mainStats, slot) ? mainStats[slot] : undefined
    return typeof stat === "string" && stat ? stat : undefined
  }
  if (source.kind === "driveDisc") {
    const disc = Array.isArray(source.slots) ? source.slots[Number(slot) - 1] : null
    const stat = isPlainObject(disc) && isPlainObject(disc.mainStat) ? disc.mainStat.stat : undefined
    return typeof stat === "string" && stat ? stat : undefined
  }
  return undefined
}

export function activeMainStatChanges(draft: Pick<ScenarioDraft, "source" | "mainStatChanges">) {
  const result: Record<string, { from: string; to: string }> = {}
  if (!isPlainObject(draft?.mainStatChanges)) return result
  for (const [slot, target] of Object.entries(draft.mainStatChanges)) {
    if (!MAIN_STAT_SLOTS.has(slot) || typeof target !== "string" || !target) continue
    const original = originalMainStatForSlot(draft.source, slot)
    if (!original || target === original) continue
    result[slot] = { from: original, to: target }
  }
  return result
}

// 在求值时固定比较依据，输入标识与变化分组使用同一份数据。比较时不再依赖实时目录。
export function scenarioConditions({ source, build, rollChanges = {}, mainStatChanges = {} }: ScenarioDraft, input: ScenarioInput, meta: any) {
  const { combatBuffs, damage } = input
  const candidates = teammateBuffCandidates(meta)
  const teammateIds = new Set(candidates.map(buff => buff.id))
  const picker = build.buffPickerState ?? inferBuffPickerState(candidates, combatBuffs.activeBuffIds)
  const members = picker.teammateSlots.flatMap(slot => slot ? [{ teammateId: slot.teammateId, cinemaLevel: slot.cinemaLevel }] : [])
    .sort((a, b) => a.teammateId.localeCompare(b.teammateId))
  const externalEngines: Record<string, unknown> = {}
  const buffs: Record<string, unknown> = {}
  const environment: Record<string, unknown> = {}
  const fieldIds = scenarioEnvironmentIds(meta)
  const team: Record<string, unknown> = {}
  const equipment: Record<string, unknown> = {}
  // 运行参数中包含目录的未选默认项，只比较当前启用的效果。
  for (const id of combatBuffs.activeBuffIds) {
    const engine = wEngineIdFromTeamBuffId(id)
    const runtime = combatBuffs.runtimeInputs[id] ?? null
    if (engine && engine !== input.wEngineId) {
      externalEngines[id] = { runtime, modificationLevel: combatBuffs.wEngineTeamModificationLevels[id] ?? 1 }
    } else if (teammateIds.has(id) || id.startsWith("teammateDriveDisc4pc:")) {
      team[id] = runtime
    } else if (id.startsWith("driveDisc4pc:") || id.startsWith("wEngine:")) {
      equipment[id] = runtime
    } else if (fieldIds.has(id)) {
      environment[id] = runtime
    } else {
      buffs[id] = runtime
    }
  }
  const panel = source.kind === "driveDisc" ? {
    slots: Object.fromEntries(source.slots.map((d, i) => [i + 1, scenarioDiscValue(d)])),
  } : {
    panel: source.record.panel,
    fourPieceSetId: source.record.fourPieceSetId,
    twoPieceSetId: source.record.twoPieceSetId,
  }
  const { presetId, ...target } = damage.target
  const bossId = meta.bossCombatBuffs?.find((buff: any) => combatBuffs.activeBuffIds.includes(buff.id))?.id
  // 等级来源由技能目录决定。核心招式不一定出现在五类普通技能的等级表中。
  const levels = { ...damage.skillLevelsByCategory }
  const skills = meta.agentSkills?.find((item: any) => item.agentId === input.agentId)
  for (const category of skills?.categories ?? []) {
    if (isCoreSkillLevelScale(category)) levels[category.id] = input.coreSkillLevel
  }
  const events = damage.events.map((event: any) => eventConditions(event, levels, skills?.categories ?? []))
  const score = events.length === 1 && isLuminescenceSettlement(events[0])
  const normalizedRolls = isPlainObject(rollChanges)
    ? Object.fromEntries(Object.entries(rollChanges).filter(([, n]) => n))
    : {}
  const normalizedMainStats = activeMainStatChanges({ source, mainStatChanges })
  // 固定字段顺序，保留可直接用于列出变更的结构，也隔离运行参数对目录的引用。
  return {
    target: canonical({ bossId, target, environment }),
    rotation: canonical({ events: score ? [] : events }),
    scoreParameters: canonical(score ? events[0] : {}),
    level: canonical({ agentLevel: input.agentLevel, coreSkillLevel: input.coreSkillLevel,
      cinemaLevel: input.cinemaLevel, potentialLevel: input.potentialLevel, levels }),
    buffs: canonical({ effects: buffs, manualStats: combatBuffs.manualStats, manualEffects: combatBuffs.manualEffects }),
    team: canonical({ members, effects: team, engines: externalEngines,
      teammateCinemaLevels: combatBuffs.teammateCinemaLevels, setIds: [...combatBuffs.teammateDriveDiscSetIds].sort() }),
    equipment: canonical({ source: source.kind, ...panel, rollChanges: normalizedRolls, mainStatChanges: normalizedMainStats,
      wEngineId: input.wEngineId, wEngineLevel: input.wEngineLevel,
      wEngineModificationLevel: input.wEngineModificationLevel, effects: equipment }),
  }
}

type Ready = Extract<ScenarioSnapshot, { status: "ready" }>

// 仅主控换装时，同一份队友配置会在两侧分别被覆盖和生效。
// 比较换装前后的配置时补回被覆盖的那一份，不把它计入单侧生效条件或计算指纹。
function teamForComparison(side: Ready, other: Ready) {
  const team = side.conditions.team
  const { wEngineId, combatBuffs } = side.input
  if (wEngineId === other.input.wEngineId) return team
  const id = combatBuffs.activeBuffIds.find((key: string) => wEngineIdFromTeamBuffId(key) === wEngineId)
  if (!id || !side.draft.build.addedBuffs.some(buff => buff.sourceKind === "wEngineTeam" && buff.id === id)) return team
  const engine = canonical({
    runtime: combatBuffs.runtimeInputs[id] ?? null,
    modificationLevel: combatBuffs.wEngineTeamModificationLevels[id] ?? 1,
  })
  return { ...team, engines: { ...team.engines, [id]: engine } }
}

// 变更清单和可比性共用同一次判断。盘按号位、增益按来源、手填面板按属性展开。
function inputChanges(a: Ready, b: Ready) {
  const changes: ScenarioChange[] = []
  for (const group of Object.keys(a.conditions) as Group[]) {
    const left: Record<string, any> = group === "team" ? teamForComparison(a, b) : a.conditions[group]
    const right: Record<string, any> = group === "team" ? teamForComparison(b, a) : b.conditions[group]
    for (const field of new Set([...Object.keys(left), ...Object.keys(right)])) {
      const x = left[field], y = right[field]
      if (JSON.stringify(x) === JSON.stringify(y)) continue
      if (!["slots", "effects", "engines", "panel", "rollChanges", "mainStatChanges"].includes(field)) {
        changes.push({ group, field, a: x, b: y })
        continue
      }
      for (const key of new Set([...Object.keys(x ?? {}), ...Object.keys(y ?? {})])) {
        if (JSON.stringify(x?.[key]) !== JSON.stringify(y?.[key])) {
          changes.push({ group, field, key, a: x?.[key], b: y?.[key] })
        }
      }
    }
  }
  return changes
}

export function scenarioCompatibility(
  a: ScenarioSnapshot, b: ScenarioSnapshot,
  current: { ownerId: string; agentId: string; catalogFingerprint: string },
): ScenarioCompatibility {
  const reject = (reason: Reason, scope: "blocked" | "stale" = "blocked"): ScenarioCompatibility =>
    ({ scope, changes: [], reasons: [reason], allowDelta: false, allowRelative: false })

  for (const snapshot of [a, b]) {
    if (snapshot.draft.ownerId !== current.ownerId) return reject("account")
    if (snapshot.draft.build.agentId !== current.agentId) return reject("agent")
    if (!current.catalogFingerprint || snapshot.catalogFingerprint !== current.catalogFingerprint) return reject("catalog", "stale")
    if (snapshot.calculationVersion !== CALCULATION_SEMANTICS_VERSION) return reject("version", "stale")
  }
  if (a.status !== "ready") return reject(a.reason)
  if (b.status !== "ready") return reject(b.reason)
  if (a.metric !== b.metric || a.result.damage.scoreSuffix !== b.result.damage.scoreSuffix) return reject("metric")
  if (!Number.isFinite(b.total - a.total) || !Number.isFinite(a.total) || !Number.isFinite(b.total)
    || [a, b].some(side => !side.result.damage.events.length
      || side.result.damage.events.some(event => !Number.isFinite(event.finalDamage)))) return reject("calculationFailed")

  const changes = inputChanges(a, b)
  const reasons = [...new Set(changes.map(change => change.group))]
  const scope = reasons.length === 1 && reasons[0] === "team" ? "team"
    : reasons.every(key => key === "equipment") ? "fixed" : "combined"
  return {
    scope, reasons, changes, allowDelta: true,
    allowRelative: a.total !== 0 && !reasons.some(key => ["target", "rotation", "scoreParameters"].includes(key)),
  }
}
