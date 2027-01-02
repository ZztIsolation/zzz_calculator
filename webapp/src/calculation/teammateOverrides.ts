import { defaultRuntimeForBuff, normalizeRuntimeForBuff } from '@core/shared-combat.js'
import { clearLegacyTeammateSkillLevels, teammateOwnerId } from './teammateSelection'
import { resolveSharedMechanismRuntimeInputs } from './sharedMechanismRuntime'
import {
  clearManualTeammateKeys, clearTeammateChoice, hasManualTeammateChoice, hasManualTeammateKey,
  markManualTeammateKey, normalizeBuffPickerState,
  type BuffPickerState, type TeammateSlot, type TeammateSyncOperation,
} from './teammateState'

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

// 主动选回默认值也是一次手动编辑。
export function recordEnkaTeammateEdit(state: BuffPickerState, key: string, value: any, previousValue?: any) {
  markManualTeammateKey(state, key)
  const enka = state.enka
  if (!enka?.owners[key]) return
  enka.overrides[key] = key.startsWith('runtime:')
    ? mergeFields(enka.overrides[key], changedFields(value, previousValue ?? enka.applied[key])) : clone(value)
}

// 一次同步仅在副本上登记来源。手动值和上次自动写入的值分开保存，最后一起应用。
export function createTeammateMerge(input: any, scope: { ownerId: string; uid: string; isAccountSnapshot: (owner: string) => boolean },
  operation: TeammateSyncOperation, characterBuffs: any[], byId: Map<string, any>, ownEngineBuffId: string) {
  const payload = clone(input)
  const picker = normalizeBuffPickerState(payload.buffPickerState) ?? { teammateSlots: [null, null] }
  payload.buffPickerState = picker
  const previous = picker.enka
  // 方案、开关和手填参数按同一来源判断。抓包及快照只跟随计算器账号。
  const scopeMatches = (owner: string) => previous?.ownerId === scope.ownerId
    && (previous.uid === scope.uid || scope.isAccountSnapshot(owner))
  if (previous) {
    for (const slot of picker.teammateSlots) {
      if (slot?.loadoutId && !scopeMatches(slot.teammateId)) delete slot.loadoutId
    }
    // 只撤销已归属旧导入方案的手选标记，独立添加的全队装备仍由玩家决定。
    clearManualTeammateKeys(picker, key => {
      const owner = previous.owners[key]
      return !!owner && key.includes(':teammateDriveDisc4pc:') && !scopeMatches(owner)
    })
  }
  const selected = new Set<string>(payload.selectedBuffIds ?? [])
  payload.runtimeInputs ??= {}
  payload.addedBuffs ??= []
  clearLegacyTeammateSkillLevels(characterBuffs, payload.runtimeInputs, previous)
  const migratedRuntimeView = resolveSharedMechanismRuntimeInputs(payload.runtimeInputs, characterBuffs, {
    buffPickerState: picker,
  }).runtimeInputs
  const targetOwner = 'slotIndex' in operation ? picker.teammateSlots[operation.slotIndex]?.teammateId : undefined
  const initializes = (owner: string) => operation.kind === 'resync' || (operation.kind === 'select' && targetOwner === owner)
  const read = (key: string): any => {
    const split = key.indexOf(':'); const kind = key.slice(0, split); const id = key.slice(split + 1)
    if (kind === 'cinema') return picker.teammateSlots.find(slot => slot?.teammateId === id)?.cinemaLevel
    if (kind === 'enabled') return selected.has(id)
    if (kind === 'runtime') return normalizeRuntimeForBuff(byId.get(id), payload.runtimeInputs[id] ?? {})
    return payload.addedBuffs.find((item: any) => item.id === id && item.sourceKind === 'wEngineTeam')?.wEngineModificationLevel
  }
  // 普通读取保留同一来源的手填值。旧档只有上次应用值时，按字段找出用户改过的部分。
  const activeOwners = new Set(picker.teammateSlots.flatMap(slot => slot ? [slot.teammateId] : []))
  const overrides: Record<string, any> = {}
  if (previous) {
    for (const [key, value] of Object.entries(previous.overrides)) {
      const owner = previous.owners[key]
      if (owner && scopeMatches(owner)) overrides[key] = value
    }
    for (const [key, value] of Object.entries(previous.applied)) {
      const owner = previous.owners[key]
      if (!owner || !activeOwners.has(owner) || !scopeMatches(owner)) continue
      const current = read(key)
      if (current === undefined || sameTeammateValue(current, value)) continue
      overrides[key] = key.startsWith('runtime:')
        ? mergeFields(overrides[key], changedFields(current, value))
        : clone(current)
    }
  }
  const hasManual = (key: string) => operation.kind === 'resync'
    ? hasManualTeammateKey(picker, key)
    : hasManualTeammateChoice(picker, key, overrides)
  const clearOverride = (key: string) => clearTeammateChoice(picker, key, overrides)
  const values: Record<string, any> = {}
  const owners: Record<string, string> = {}
  const put = (owner: string, key: string, baseline: any) => {
    if (key in values) return
    // 首次匹配的旧档装备到这里才有提供者。重置恢复开关与精修，同一提供者的手填参数保留。
    if (previous?.owners[key] && previous.owners[key] !== owner) {
      // 四件套换人时不能用上一位的手动标记把旧覆盖率读回来，清理不依赖槽位顺序。
      if (key.startsWith('runtime:teammateDriveDisc4pc:')) clearOverride(key)
      else delete overrides[key]
    }
    if (operation.kind === 'resync' && !key.startsWith('runtime:')) {
      clearOverride(key)
    } else if (hasManual(key) && !Object.prototype.hasOwnProperty.call(overrides, key)) {
      const current = read(key)
      if (current !== undefined) overrides[key] = clone(current)
    }
    values[key] = baseline
    owners[key] = owner
  }
  const putBuff = (owner: string, buff: any, enabled: boolean) => {
    const key = `runtime:${buff.id}`
    put(owner, `enabled:${buff.id}`, enabled)
    const sameOwner = scopeMatches(owner) && previous?.owners[key] === owner
    const native = !previous?.owners[key] || sameOwner
      ? migratedRuntimeView[buff.id] ?? payload.runtimeInputs[buff.id] ?? {}
      : {}
    const runtime = normalizeRuntimeForBuff(buff, native)
    if (!previous?.owners[key] && !hasManual(key)) {
      const contextual = changedFields(runtime, defaultRuntimeForBuff(buff))
      if (Object.keys(contextual).length) overrides[key] = contextual
    }
    put(owner, key, runtime)
  }

  // 只对本轮实际采用完整资料的槽位执行。未被新方案带入的旧四件套不会再经过 put。
  function resetImportedSlot(slot: TeammateSlot, slotIndex: number) {
    const owner = slot.teammateId
    delete slot.loadoutId
    for (const field of Object.keys(overrides)) {
      if (field.startsWith('enabled:teammateDriveDisc4pc:') && previous?.owners[field] === owner) clearOverride(field)
    }
    clearManualTeammateKeys(picker, field => {
      if (field === `cinema:${owner}` || field === `loadout:${slotIndex}`) return true
      if (!/^(enabled|runtime|engine):/.test(field)) return false
      const buff = byId.get(field.slice(field.indexOf(':') + 1))
      return (previous?.owners[field] || teammateOwnerId(buff)) === owner
    })
  }

  function beginImportedSlot(slotIndex: number, importedCinema: number) {
    const slot = picker.teammateSlots[slotIndex]!
    if (operation.kind === 'resync') resetImportedSlot(slot, slotIndex)
    const owner = slot.teammateId
    const key = `cinema:${owner}`
    if (initializes(owner)) delete overrides[key]
    if (operation.kind === 'cinema' && targetOwner === owner) overrides[key] = slot.cinemaLevel
    if (Number.isInteger(importedCinema) && importedCinema >= 0 && importedCinema <= 6) put(owner, key, importedCinema)
    // 首次登记时 put 会恢复手动影画。门槛和最终写入必须采用同一档位。
    return overrides[key] ?? values[key] ?? slot.cinemaLevel
  }

  function putCharacterBuff(slotIndex: number, buff: any, rule: {
    eligible: boolean; selectable: boolean; needsConfirmation: boolean; gated: boolean
  }) {
    const { eligible, selectable, gated } = rule
    const owner = picker.teammateSlots[slotIndex]!.teammateId
    const key = `enabled:${buff.id}`
    const changingGate = operation.kind === 'cinema' && targetOwner === owner && gated
    if (changingGate) clearOverride(key)
    // 另一槽可能已经同步。按当前开关的来源识别首次接入，用户主动重置时例外。
    if (operation.kind !== 'resync' && !previous?.owners[key] && (!picker.origin || picker.origin === 'legacyUser')
      && !hasManualTeammateKey(picker, `slot:${slotIndex}:teammateId`)
      && selected.has(buff.id) && !selectable && eligible) overrides[key] = true
    // 旧版也会将已勾选的额外能力、非满级核心登记为上次应用值。
    // 同一来源读档时沿用，不把它升级为手选，也不绕过换人、重置或影画门槛。
    const keepApplied = rule.needsConfirmation && !initializes(owner) && !changingGate
      && scopeMatches(owner) && previous?.owners[key] === owner && previous.applied[key] === true && selected.has(buff.id)
    putBuff(owner, buff, eligible && (selectable || keepApplied))
    return { keptForReview: eligible && keepApplied && !hasManual(key) }
  }

  function engineLevel(owner: string, id: string, imported: number) {
    const key = `engine:${id}`
    return scopeMatches(owner) && previous?.owners[key] === owner && !initializes(owner) ? overrides[key] ?? imported : imported
  }

  function putEngine(owner: string, buff: any, selectable: boolean, imported: number) {
    const id = buff.id
    if (operation.kind === 'select' && targetOwner === owner && !selected.has(id)) {
      for (const kind of ['enabled', 'engine', 'runtime']) clearOverride(`${kind}:${id}`)
    }
    byId.set(id, buff)
    putBuff(owner, buff, selectable)
    put(owner, `engine:${id}`, imported)
  }

  function removeEngine(id: string) {
    payload.addedBuffs = payload.addedBuffs.filter((item: any) => item.id !== id || item.sourceKind !== 'wEngineTeam')
  }

  function removeStaleFields() {
    // 来源消失时仅清理曾自动写入的字段。
    for (const [key, owner] of Object.entries(previous?.owners ?? {})) {
      if (key.slice(key.indexOf(':') + 1) === ownEngineBuffId || key in values) continue
      if (hasManualTeammateKey(picker, key)) {
        const current = read(key)
        if (current !== undefined) values[key] = current
        owners[key] = owner
      } else if (scopeMatches(owner) && activeOwners.has(owner) && key in overrides) {
        values[key] = key.startsWith('runtime:') ? read(key) : overrides[key]
        owners[key] = owner
      } else if (key.startsWith('enabled:')) {
        selected.delete(key.slice(8))
        removeEngine(key.slice(8))
      } else if (key.startsWith('runtime:')) delete payload.runtimeInputs[key.slice(8)]
    }
    if (previous?.owners[`engine:${ownEngineBuffId}`]) removeEngine(ownEngineBuffId)
  }

  function finish() {
    removeStaleFields()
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
          removeEngine(id)
        }
      } else if (kind === 'runtime') payload.runtimeInputs[id] = clone(value)
      else if (kind === 'engine' && selected.has(id)) {
        removeEngine(id)
        payload.addedBuffs.push({ id, sourceCategory: 'wEngine', sourceKind: 'wEngineTeam', wEngineModificationLevel: value })
      }
    }
    for (const key of Object.keys(overrides)) if (!(key in owners) || (typeof overrides[key] === 'object' && !Object.keys(overrides[key] ?? {}).length)) delete overrides[key]
    payload.selectedBuffIds = [...selected]
    const applied = Object.fromEntries(Object.keys(values).map(key => [key, read(key)]).filter(([, value]) => value !== undefined))
    if (Object.keys(owners).length || previous) {
      if (Object.keys(owners).length && picker.origin === 'adminDefault' && !picker.manualKeys?.length) picker.origin = 'enkaAuto'
      picker.enka = { version: 1, ownerId: scope.ownerId, uid: scope.uid, owners, applied, overrides }
    }
    const automaticOwners = new Map<string, string>()
    for (const [key, owner] of Object.entries(owners)) {
      if (key.startsWith('enabled:') && !hasManual(key)) automaticOwners.set(key.slice(8), owner)
    }
    return { payload, automaticOwners }
  }

  return {
    picker, beginImportedSlot, putCharacterBuff, engineLevel, putEngine, putBuff, finish,
    hasBuff: (id: string) => `enabled:${id}` in values,
  }
}
