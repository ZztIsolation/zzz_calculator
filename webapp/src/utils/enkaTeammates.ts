import { buffModifiers, defaultRuntimeForBuff, effectRules, localizedText, normalizeRuntimeForBuff, runtimeParameterDefinitions, runtimeSourceGroups } from '@core/shared-combat.js'
import { teammateBuffCandidates, teammateDriveDiscBuffCandidates, teamWEngineBuffCandidates } from './combatBuffs'
import {
  clearManualTeammateKeys,
  hasManualTeammateKey,
  isTeammatePotentialBuff,
  markManualTeammateKey,
  normalizeBuffPickerState,
  teammateCinemaLevel,
  teammateOwnerId,
  ZHAO_ADDITIONAL_BUFF_ID,
  zhaoAdditionalAbilityConditionMet,
  type BuffPickerState,
} from './teammateBuffPicker'

export type TeammateSources = {
  ownerId: string
  uid: string
  history: Record<string, any>
  configs: Record<string, any>
  loadouts: any[]
  discs: any[]
}
export type EnkaTeammateState = {
  version: 1
  ownerId: string
  uid: string
  owners: Record<string, string>
  applied: Record<string, any>
  overrides: Record<string, any>
}
export type TeammateSyncOperation =
  | { kind: 'refresh' | 'resync' }
  | { kind: 'select' | 'cinema'; slotIndex: number }

export type TeammateSlotIssue = {
  code: 'invalid_loadout' | 'missing_loadout' | 'partial_discs' | 'incomplete_import'
  text: string
  canResetLoadout?: boolean
}

export type TeammateSyncSummary = {
  /** Keyed by buff id (wEngine:<id>.team or teammateDriveDisc4pc:<setId>) -> owning teammate name */
  equipmentOwnerNames: Record<string, string>
  /** Actionable per-slot issues (never populated for normal manual unimported slots) */
  slotIssues: Record<number, TeammateSlotIssue[]>
  /** Auto-resolution notes (dedupe higher refine, duplicate 4pc set, same as main agent W-Engine) */
  autoNotes: string[]
}

export function teammateImportStatus(sources: TeammateSources | undefined, agentId: string): 'imported' | 'missing' | 'partial' {
  const record = sources?.history?.[agentId]
  if (!record) return 'missing'
  if (record.sourceType === 'account-snapshot') {
    if (record.ownerId && sources?.ownerId && String(record.ownerId) !== String(sources.ownerId)) return 'missing'
    return record.completeness === 'full' ? 'imported' : 'partial'
  }
  if (!sources?.uid || record.uid !== sources.uid) return 'missing'
  return record.completeness === 'full' ? 'imported' : 'partial'
}

export function hasImportedTeammateHistory(sources: TeammateSources | undefined): boolean {
  if (!sources) return false
  if (sources.uid) return true
  return Object.keys(sources.history ?? {}).some(agentId => teammateImportStatus(sources, agentId) === 'imported')
}

export function teammateRecordSourceLabel(sources: TeammateSources | undefined, agentId: string): string {
  if (teammateImportStatus(sources, agentId) !== 'imported') return ''
  const record = sources?.history?.[agentId]
  if (record?.sourceType === 'account-snapshot') {
    return record.sourceKind === 'packet-capture' ? '抓包导入' : '快照导入'
  }
  return 'Enka 导入'
}
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value))
export function sameTeammateValue(left: any, right: any): boolean {
  const stable = (value: any): any => Array.isArray(value) ? value.map(stable)
    : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, stable(value[key])])) : value
  return JSON.stringify(stable(left)) === JSON.stringify(stable(right))
}
function mergeFields(base: any, patch: any): any {
  const result = clone(base ?? {})
  for (const [key, value] of Object.entries(patch ?? {})) result[key] = value && typeof value === 'object' && !Array.isArray(value)
    ? mergeFields(result[key], value) : clone(value)
  return result
}
function changedFields(current: any, previous: any): any {
  return Object.fromEntries(Object.entries(current ?? {}).flatMap(([key, value]) => {
    if (sameTeammateValue(value, previous?.[key])) return []
    return [[key, value && typeof value === 'object' && !Array.isArray(value) ? changedFields(value, previous?.[key]) : value]]
  }))
}
// Record deliberate edits even when a user returns to the automatic default.
export function recordEnkaTeammateEdit(state: BuffPickerState, key: string, value: any, previousValue?: any) {
  markManualTeammateKey(state, key)
  const enka = state.enka
  if (!enka?.owners[key]) return
  enka.overrides[key] = key.startsWith('runtime:')
    ? mergeFields(enka.overrides[key], changedFields(value, previousValue ?? enka.applied[key])) : clone(value)
}

// Stable catalog IDs bind imported skill levels; translated labels are display-only.
const skillSources: Record<string, Record<string, string>> = {
  'yaojiayin.special_aria_buff': { yaojiayin_special_aria_dmg_bonus: 'special', yaojiayin_special_aria_crit_dmg: 'special' },
  'remielle_dan.special.timeflow_hymn': { remielle_dan_special_team_dmg: 'special' },
}
function withoutImportedFields(runtime: any, buffId: string): any {
  const result = clone(runtime ?? {})
  for (const id of Object.keys(skillSources[buffId] ?? {})) {
    if (!result.effects?.[id]) continue
    delete result.effects[id].sourceValue
    if (!Object.keys(result.effects[id]).length) delete result.effects[id]
  }
  if (result.effects && !Object.keys(result.effects).length) delete result.effects
  return result
}
export function hasImportedRuntimeOverride(state: BuffPickerState | null | undefined, buffId: string): boolean {
  const importedRuleIds = Object.keys(skillSources[buffId] ?? {})
  if (!importedRuleIds.length) return false
  const runtimeKey = `runtime:${buffId}`
  const overrideEffects = state?.enka?.overrides?.[runtimeKey]?.effects
  if (overrideEffects && importedRuleIds.some(ruleId =>
    Object.prototype.hasOwnProperty.call(overrideEffects?.[ruleId] ?? {}, 'sourceValue'))) {
    return true
  }
  return Boolean(!state?.enka && hasManualTeammateKey(state, runtimeKey))
}
function automaticBuff(buff: any, snapshot: any) {
  const source = localizedText(buff.sourceLabel ?? buff.source)
  const notices: string[] = []
  let selectable = Boolean(effectRules(buff).length || buffModifiers(buff).length)
  if (!selectable) notices.push('目录没有可计算效果')
  if (isTeammatePotentialBuff(buff)) notices.push('潜能默认按满级启用，请按实际潜能等级核对')
  if (/额外能力|additional/i.test(source)) { selectable = false; notices.push('额外能力的队伍触发条件需手动确认') }
  if (/核心|core/i.test(source) && Number(snapshot.coreSkillLevel) !== 6) {
    selectable = false
    notices.push('当前核心等级不能由目录的固定满级效果确定，请手动核对')
  }
  const imported: any = {}
  for (const group of runtimeSourceGroups(buff)) {
    let resolved = true
    for (const id of group.ruleIds) {
      const category = skillSources[buff.id]?.[id]
      const value = category ? snapshot.skillLevels?.[category] : undefined
      if (!Number.isInteger(value) || value < 1 || value > 16) { resolved = false; continue }
      imported.effects ??= {}
      imported.effects[id] = { sourceValue: value }
    }
    if (!resolved) notices.push(`${localizedText(group.label) || '效果参数'}无法从导入资料自动确定；沿用默认值或手动值，请核对`)
  }
  for (const definition of runtimeParameterDefinitions(buff)) notices.push(`${localizedText(definition.label) || definition.id}需要手动核对`)
  return { selectable, imported, notices }
}
export function teammateLoadoutOptions(sources: TeammateSources, teammateId: string) {
  return sources.loadouts.filter(item => item.agentId === teammateId).map(item => ({ label: item.name || item.id, value: item.id }))
}
function selectedDiscs(
  sources: TeammateSources,
  slot: any,
  snapshot: any,
  notices: string[],
  name: string,
  issues?: TeammateSlotIssue[],
  autoNotes?: string[],
): any[] {
  const loadoutId = slot.loadoutId ?? snapshot.selectedLoadoutId
  const loadout = sources.loadouts.find(item => item.id === loadoutId && item.agentId === slot.teammateId)
  if (!loadout) {
    notices.push(`${name}：${slot.loadoutId ? '所选驱动盘方案已失效' : '缺少有效导入配装'}，请重新选择或导入；四件套仅保留手动设置`)
    if (slot.loadoutId) {
      issues?.push({
        code: 'invalid_loadout',
        text: '原驱动盘方案已失效，四件套未自动带入',
        canResetLoadout: Boolean(snapshot.selectedLoadoutId && sources.loadouts.some(item => item.id === snapshot.selectedLoadoutId && item.agentId === slot.teammateId)),
      })
    } else if (snapshot.selectedLoadoutId) {
      issues?.push({
        code: 'missing_loadout',
        text: '缺少有效导入配装，四件套未自动带入',
      })
    }
    return []
  }
  notices.push(`${name}：驱动盘来源为${slot.loadoutId ? '手选方案' : '导入配装'}「${loadout.name || loadout.id}」`)
  const ids = new Set<string>()
  const discs = [1, 2, 3, 4, 5, 6].flatMap(partition => {
    const id = String(loadout.driveDiscIdsBySlot?.[partition] ?? '')
    const disc = sources.discs.find(item => item.id === id && Number(item.partition) === partition)
    if (!disc || ids.has(id)) return []
    ids.add(id)
    return [disc]
  })
  if (discs.length < 6) {
    notices.push(`${name}：方案仅有 ${discs.length} 个有效盘位，按现有驱动盘判断四件套`)
    autoNotes?.push(`${name}：当前驱动盘方案仅有 ${discs.length} 个有效盘位，已按现有驱动盘判断四件套`)
  }
  return discs
}

export function syncEnkaTeammates(input: any, sources: TeammateSources, meta: any, agentId: string,
  operation: TeammateSyncOperation = { kind: 'refresh' }, currentWEngineId = '') {
  const payload = clone(input)
  const picker = normalizeBuffPickerState(payload.buffPickerState) ?? { teammateSlots: [null, null] }
  payload.buffPickerState = picker
  const previous = picker.enka
  const ownEngineBuffId = `wEngine:${currentWEngineId}.team`
  const scopeMatches = previous?.ownerId === sources.ownerId && previous?.uid === sources.uid
  const overrides: Record<string, any> = scopeMatches ? clone(previous?.overrides ?? {}) : {}
  const manualKeys = new Set(picker.manualKeys ?? [])
  const characterBuffs = teammateBuffCandidates(meta)
  const setBuffs = teammateDriveDiscBuffCandidates(meta?.driveDiscSets ?? [])
  const byId = new Map([...characterBuffs, ...teamWEngineBuffCandidates(meta, '', payload.addedBuffs ?? []), ...setBuffs].map(buff => [buff.id, buff]))
  const selected = new Set<string>(payload.selectedBuffIds ?? [])
  payload.runtimeInputs ??= {}
  payload.addedBuffs ??= []
  const activeOwners = new Set(picker.teammateSlots.filter(Boolean).map(slot => slot!.teammateId))
  const targetOwner = 'slotIndex' in operation ? picker.teammateSlots[operation.slotIndex]?.teammateId : undefined
  const initializes = (owner: string) => operation.kind === 'resync' || (operation.kind === 'select' && targetOwner === owner)
  const hasManual = (key: string) => manualKeys.has(key)
    || (operation.kind !== 'resync' && Object.prototype.hasOwnProperty.call(overrides, key))
  const read = (key: string): any => {
    const split = key.indexOf(':'); const kind = key.slice(0, split); const id = key.slice(split + 1)
    if (kind === 'cinema') return picker.teammateSlots.find(slot => slot?.teammateId === id)?.cinemaLevel
    if (kind === 'enabled') return selected.has(id)
    if (kind === 'runtime') return normalizeRuntimeForBuff(byId.get(id), payload.runtimeInputs[id] ?? {})
    return payload.addedBuffs.find((item: any) => item.id === id && item.sourceKind === 'wEngineTeam')?.wEngineModificationLevel
  }
  if (scopeMatches) for (const [key, value] of Object.entries(previous?.applied ?? {})) {
    if (!activeOwners.has(previous!.owners[key]!)) continue
    const current = read(key)
    if (current !== undefined && !sameTeammateValue(current, value)) {
      const changed = changedFields(current, value)
      overrides[key] = key.startsWith('runtime:')
        ? mergeFields(overrides[key], withoutImportedFields(changed, key.slice('runtime:'.length)))
        : clone(current)
    }
  }
  if (operation.kind === 'resync') {
    clearManualTeammateKeys(picker, key => !key.startsWith('slot:'))
    manualKeys.clear()
    for (const key of picker.manualKeys ?? []) manualKeys.add(key)
  }
  if (previous && !scopeMatches) for (const slot of picker.teammateSlots) if (slot) delete slot.loadoutId
  // Legacy saved states have no provenance. Keep them stable until the user
  // explicitly chooses a teammate or requests a resync.
  const allowFirstAdoption = picker.origin === 'adminDefault' || picker.origin === 'enkaAuto'
    || Boolean(previous) || operation.kind === 'resync' || operation.kind === 'select'
  const availableSlots = (allowFirstAdoption ? picker.teammateSlots : []).filter(slot => slot && slot.teammateId !== agentId
    && characterBuffs.some(buff => teammateOwnerId(buff) === slot.teammateId)
    && teammateImportStatus(sources, slot.teammateId) === 'imported')
  // Choose the owner before materializing shared engine effects and defaults.
  const engines = new Map<string, { owner: string, engine: any, count: number }>()
  for (const slot of availableSlots) {
    const engine = sources.history[slot!.teammateId]?.snapshot?.wEngine
    if (!engine || !Number.isInteger(engine.modificationLevel)) continue
    const id = `wEngine:${engine.id}.team`
    const existing = engines.get(id)
    if (!existing) {
      engines.set(id, { owner: slot!.teammateId, engine, count: 1 })
    } else if (engine.modificationLevel > existing.engine.modificationLevel) {
      engines.set(id, { owner: slot!.teammateId, engine, count: existing.count + 1 })
    } else {
      existing.count += 1
    }
  }
  const values: Record<string, any> = {}
  const owners: Record<string, string> = {}
  const notices: string[] = []
  const equipmentOwnerNames: Record<string, string> = {}
  const slotIssues: Record<number, TeammateSlotIssue[]> = {}
  const autoNotes: string[] = []
  const ownerDisplayName = (ownerId: string) =>
    localizedText(characterBuffs.find(buff => teammateOwnerId(buff) === ownerId)?.ownerName) || '队友'
  const pushSlotIssue = (slotIndex: number, issue: TeammateSlotIssue) => {
    slotIssues[slotIndex] ??= []
    if (!slotIssues[slotIndex]!.some(existing => existing.code === issue.code && existing.text === issue.text)) {
      slotIssues[slotIndex]!.push(issue)
    }
  }
  const put = (owner: string, key: string, baseline: any) => {
    if (key in values) return
    if (previous?.owners[key] && previous.owners[key] !== owner) delete overrides[key]
    const manual = hasManual(key)
    if (initializes(owner) && !manual && !key.startsWith('runtime:')) delete overrides[key]
    if (manual && !Object.prototype.hasOwnProperty.call(overrides, key)) {
      const current = read(key)
      if (current !== undefined) overrides[key] = clone(current)
    }
    values[key] = baseline; owners[key] = owner
  }
  const putBuff = (owner: string, buff: any, snapshot: any, enabled: boolean) => {
    const key = `runtime:${buff.id}`
    const auto = automaticBuff(buff, snapshot)
    put(owner, `enabled:${buff.id}`, enabled)
    const sameOwner = scopeMatches && previous?.owners[key] === owner
    const native = !previous?.owners[key] || sameOwner ? payload.runtimeInputs[buff.id] ?? {} : {}
    const runtime = normalizeRuntimeForBuff(buff, native)
    if (!previous?.owners[key] && !hasManual(key)) {
      // First adoption overwrites imported facts, preserving only scenario inputs.
      const contextual = withoutImportedFields(changedFields(runtime, defaultRuntimeForBuff(buff)), buff.id)
      if (Object.keys(contextual).length) overrides[key] = contextual
    }
    if (initializes(owner) && overrides[key] && !hasManual(key)) overrides[key] = withoutImportedFields(overrides[key], buff.id)
    put(owner, key, normalizeRuntimeForBuff(buff, mergeFields(runtime, auto.imported)))
    return auto
  }
  const mainAgentSpecialty = String((meta?.agents ?? []).find((item: any) => item?.id === agentId)?.specialty ?? '').trim()
  const teamSpecialties = [
    mainAgentSpecialty,
    ...picker.teammateSlots.map(slot => {
      if (!slot?.teammateId) return ''
      const group = (meta?.teammateCombatBuffGroups ?? []).find((item: any) => item?.id === slot.teammateId)
      const buff = characterBuffs.find(item => teammateOwnerId(item) === slot.teammateId)
      const agent = (meta?.agents ?? []).find((item: any) => item?.id === slot.teammateId)
      return String(group?.specialty ?? buff?.teammateSpecialty ?? agent?.specialty ?? '').trim()
    }),
  ]
  const zhaoCohesionTeamMet = zhaoAdditionalAbilityConditionMet(teamSpecialties)
  for (let slotIndex = 0; slotIndex < picker.teammateSlots.length; slotIndex += 1) {
    const slot = picker.teammateSlots[slotIndex]
    if (!slot) continue
    const owner = slot.teammateId
    const status = teammateImportStatus(sources, owner)
    const name = ownerDisplayName(owner)
    if (status === 'partial') {
      pushSlotIssue(slotIndex, { code: 'incomplete_import', text: '导入资料不完整，相关增益与装备需手动核对' })
    }
    if (!allowFirstAdoption && !previous) continue
    if (owner === agentId || !characterBuffs.some(buff => teammateOwnerId(buff) === owner)) { notices.push('队友已不在可用目录中，自动效果已清理'); continue }
    const record = sources.history[owner]
    if (status !== 'imported') { notices.push(`${name}：暂无完整导入资料，仅保留手动设置`); continue }
    const snapshot = record.snapshot ?? {}
    if (operation.kind === 'resync') delete slot.loadoutId
    const cinemaKey = `cinema:${owner}`
    if (initializes(owner)) delete overrides[cinemaKey]
    if (operation.kind === 'cinema' && targetOwner === owner) overrides[cinemaKey] = slot.cinemaLevel
    const cinema = overrides[cinemaKey] ?? snapshot.cinemaLevel
    if (Number.isInteger(cinema) && cinema >= 0 && cinema <= 6) put(owner, cinemaKey, cinema)
    for (const buff of characterBuffs.filter(item => teammateOwnerId(item) === owner)) {
      const level = teammateCinemaLevel(buff)
      const auto = automaticBuff(buff, snapshot)
      const eligible = buff.id === ZHAO_ADDITIONAL_BUFF_ID
        ? zhaoCohesionTeamMet
        : (auto.selectable || selected.has(buff.id)) && (level === null || (Number.isInteger(cinema) && level <= cinema))
      putBuff(owner, buff, snapshot, eligible)
      if (operation.kind === 'cinema' && targetOwner === owner && level !== null) overrides[`enabled:${buff.id}`] = level <= slot.cinemaLevel
      if (level === null || level <= cinema) notices.push(...auto.notices.map(text => `${name} · ${localizedText(buff.source) || buff.id}：${text}`))
    }
    const engine = snapshot.wEngine
    const engineId = engine ? `wEngine:${engine.id}.team` : ''
    if (engineId && engineId === ownEngineBuffId) {
      const msg = `${name}与当前角色携带相同音擎，团队效果沿用自身音擎配置`
      notices.push(msg)
      autoNotes.push(msg)
    } else if (engines.get(engineId)?.owner === owner) {
      const key = `engine:${engineId}`
      const enabledKey = `enabled:${engineId}`
      const runtimeKey = `runtime:${engineId}`
      const level = scopeMatches && previous?.owners[key] === owner && !initializes(owner) ? overrides[key] ?? engine.modificationLevel : engine.modificationLevel
      const buff = teamWEngineBuffCandidates(meta, '', [{ id: engineId, sourceKind: 'wEngineTeam', wEngineModificationLevel: level }]).find(item => item.id === engineId)
      if (buff) {
        // Selecting a teammate should adopt their imported W-Engine rather than
        // letting stale manualKeys from an earlier session suppress it.
        if (operation.kind === 'select' && targetOwner === owner && !selected.has(engineId)) {
          clearManualTeammateKeys(picker, candidate => candidate === enabledKey || candidate === key || candidate === runtimeKey)
          manualKeys.delete(enabledKey)
          manualKeys.delete(key)
          manualKeys.delete(runtimeKey)
          delete overrides[enabledKey]
          delete overrides[key]
          delete overrides[runtimeKey]
        }
        byId.set(engineId, buff)
        putBuff(owner, buff, snapshot, automaticBuff(buff, snapshot).selectable)
        put(owner, key, engine.modificationLevel)
        equipmentOwnerNames[engineId] = name
        notices.push(`${name}：团队音擎「${engine.name || engine.id}」来源为导入精修 ${engine.modificationLevel}；重复音擎优先较高精修，仅计算一次`)
        if ((engines.get(engineId)?.count ?? 1) > 1) {
          autoNotes.push(`两位队友均携带「${engine.name || engine.id}」，按较高精修（${engine.modificationLevel} 精）仅计算一次`)
        }
      }
    } else if (!engine) notices.push(`${name}：音擎缺少有效映射，不自动带入`)
    const slotDiscIssues: TeammateSlotIssue[] = []
    const counts = new Map<string, number>()
    for (const disc of selectedDiscs(sources, slot, snapshot, notices, name, slotDiscIssues, autoNotes)) counts.set(disc.setId, (counts.get(disc.setId) ?? 0) + 1)
    for (const issue of slotDiscIssues) pushSlotIssue(slotIndex, issue)
    for (const buff of setBuffs) if ((counts.get(buff.setId) ?? 0) >= 4) {
      if (`enabled:${buff.id}` in values) {
        const dupMsg = `两位队友均携带「${localizedText(buff.name) || buff.setId}」，重名四件套仅计算一次（采用队友一）`
        notices.push('重复团队效果仅计算一次，四件套采用队友一的配置')
        autoNotes.push(dupMsg)
        continue
      }
      const auto = putBuff(owner, buff, snapshot, automaticBuff(buff, snapshot).selectable)
      equipmentOwnerNames[buff.id] = name
      notices.push(...auto.notices.map(text => `${name}的四件套：${text}`))
    }
  }
  // Clean only adapter-owned fields. Manual choices survive loss of a source.
  for (const [key, owner] of Object.entries(previous?.owners ?? {})) {
    if (key.slice(key.indexOf(':') + 1) === ownEngineBuffId || key in values) continue
    if (manualKeys.has(key)) {
      const current = read(key)
      if (current !== undefined) values[key] = current
      owners[key] = owner
    } else if (scopeMatches && activeOwners.has(owner) && key in overrides) {
      values[key] = key.startsWith('runtime:') ? read(key) : overrides[key]; owners[key] = owner
    } else if (key.startsWith('enabled:')) {
      selected.delete(key.slice(8))
      payload.addedBuffs = payload.addedBuffs.filter((item: any) => item.id !== key.slice(8) || item.sourceKind !== 'wEngineTeam')
    } else if (key.startsWith('runtime:')) delete payload.runtimeInputs[key.slice(8)]
  }
  if (previous?.owners[`engine:${ownEngineBuffId}`]) payload.addedBuffs = payload.addedBuffs.filter((item: any) => item.id !== ownEngineBuffId || item.sourceKind !== 'wEngineTeam')
  for (const [key, baseline] of Object.entries(values)) {
    const value = key.startsWith('runtime:') ? mergeFields(baseline, overrides[key]) : overrides[key] ?? baseline
    const split = key.indexOf(':'); const kind = key.slice(0, split); const id = key.slice(split + 1)
    if (kind === 'cinema') {
      const slot = picker.teammateSlots.find(item => item?.teammateId === id)
      if (slot) slot.cinemaLevel = value
    } else if (kind === 'enabled') {
      if (value) selected.add(id)
      else {
        selected.delete(id)
        payload.addedBuffs = payload.addedBuffs.filter((item: any) => item.id !== id || item.sourceKind !== 'wEngineTeam')
      }
    } else if (kind === 'runtime') payload.runtimeInputs[id] = clone(value)
    else if (kind === 'engine' && selected.has(id)) {
      payload.addedBuffs = payload.addedBuffs.filter((item: any) => item.id !== id || item.sourceKind !== 'wEngineTeam')
      payload.addedBuffs.push({ id, sourceCategory: 'wEngine', sourceKind: 'wEngineTeam', wEngineModificationLevel: value })
    }
  }
  for (const key of Object.keys(overrides)) if (!(key in owners) || (typeof overrides[key] === 'object' && !Object.keys(overrides[key] ?? {}).length)) delete overrides[key]
  payload.selectedBuffIds = [...selected]
  const applied = Object.fromEntries(Object.keys(values).map(key => [key, read(key)]).filter(([, value]) => value !== undefined))
  if (Object.keys(owners).length) {
    if (picker.origin === 'adminDefault' && !picker.manualKeys?.length) picker.origin = 'enkaAuto'
    picker.enka = { version: 1, ownerId: sources.ownerId, uid: sources.uid, owners, applied, overrides }
  } else if (previous) {
    picker.enka = { version: 1, ownerId: sources.ownerId, uid: sources.uid, owners, applied, overrides }
  }
  for (const [key, owner] of Object.entries(owners)) {
    if (!key.startsWith('enabled:')) continue
    const id = key.slice('enabled:'.length)
    if (!equipmentOwnerNames[id] && (id.startsWith('wEngine:') || id.startsWith('teammateDriveDisc4pc:')) && !hasManual(key)) {
      equipmentOwnerNames[id] = ownerDisplayName(owner)
    }
  }
  const syncSummary: TeammateSyncSummary = {
    equipmentOwnerNames,
    slotIssues,
    autoNotes: [...new Set(autoNotes)],
  }
  return { payload, notices: [...new Set(notices)], syncSummary }
}
