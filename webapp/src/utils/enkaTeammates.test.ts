import { beforeAll, describe, expect, it } from 'vitest'
import { fileURLToPath } from 'node:url'
import path from 'node:path'
import { buildMeta, calculateInCombatPanel, loadCalculatorContext } from '../../../backend/calculator.js'
import {
  hasImportedTeammateHistory,
  recordEnkaTeammateEdit,
  syncEnkaTeammates,
  teammateImportStatus,
  teammateRecordSourceLabel,
  type TeammateSources,
} from './enkaTeammates'
import { mergeTeammateImportHistories } from '@runtime/enka-teammate-sources'
import { activeTeammateCinemaLevels, normalizeBuffPickerState } from './teammateBuffPicker'
import { teammateBuffCandidates, teamWEngineBuffCandidates } from './combatBuffs'

let meta: any
let catalog: any
beforeAll(async () => {
  catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..'))
  meta = buildMeta(catalog)
})
const copy = (value: any) => JSON.parse(JSON.stringify(value))
function sources(): TeammateSources {
  const loadouts: any[] = [], discs: any[] = []
  const source: TeammateSources = { ownerId: 'test-owner', uid: '123456789', history: {}, configs: {}, loadouts, discs }
  for (const id of ['yaojiayin', 'zhao']) {
    source.history[id] = { agentId: id, agentName: id, uid: source.uid, completeness: 'full', snapshot: {
      agentLevel: 60, coreSkillLevel: 6, cinemaLevel: 0, skillLevels: { special: 12 },
      wEngine: id === 'yaojiayin' ? { id: 'zzz_wiki_486', name: '好斗的阿炮', modificationLevel: 5, level: 60 } : null,
      selectedLoadoutId: id,
    } }
    discs.push(...[1, 2, 3, 4].map(partition => ({ id: `${id}-${partition}`, partition, setId: 'zzz_wiki_1001' })))
    loadouts.push({ id, agentId: id, driveDiscIdsBySlot: Object.fromEntries([1, 2, 3, 4].map(partition => [partition, `${id}-${partition}`])) })
  }
  return source
}
function draft() {
  return { selectedBuffIds: ['field.manual'], addedBuffs: [], runtimeInputs: { 'field.manual': { coverage: 0.5 } },
    buffPickerState: { teammateSlots: [{ teammateId: 'yaojiayin', cinemaLevel: 0 }, { teammateId: 'zhao', cinemaLevel: 0 }] } }
}
const sync = (input: any, source = sources(), reset = false) => syncEnkaTeammates(input, source, meta, 'ye_shunguang',
  { kind: reset || !input.buffPickerState?.enka ? 'resync' : 'refresh' })

function fromTeammateSelection(payload: any, id: string) {
  const { selectedBuffIds, runtimeInputs, buffPickerState } = payload
  const teammateCinemaLevels = activeTeammateCinemaLevels(teammateBuffCandidates(meta), selectedBuffIds, buffPickerState)
  expect(selectedBuffIds).toContain(id)
  const result = calculateInCombatPanel(catalog, { ...catalog.examples.yeShunguang.input,
    combatBuffs: { activeBuffIds: [id], teammateCinemaLevels, runtimeInputs } })
  return result.inCombat.activeEffects.find((effect: any) => effect.key === id).stats.map((stat: any) => stat.value)
}

describe('Enka teammate configuration using the authored catalog', () => {
  it('marks only the current bound UID history as imported, including teammate-only characters', () => {
    const source = sources()
    expect(teammateImportStatus(source, 'yaojiayin')).toBe('imported')
    expect(teammateImportStatus(source, 'soukaku')).toBe('missing')
    source.history.yaojiayin.completeness = 'partial'
    expect(teammateImportStatus(source, 'yaojiayin')).toBe('partial')
    source.uid = '987654321'
    expect(teammateImportStatus(source, 'yaojiayin')).toBe('missing')
    expect(teammateImportStatus(undefined, 'yaojiayin')).toBe('missing')
  })
  it.each([true, false])('preserves a legacy slot on first import, including staggered adoption (%s)', together => {
    const id = 'caesar.additional_battle_spirit_dmg'
    const source = sources()
    const caesar = { ...source.history.zhao, agentId: 'caesar_king', agentName: '凯撒' }
    if (together) source.history.caesar_king = caesar
    const input = { ...draft(), selectedBuffIds: [id], buffPickerState: {
      origin: 'legacyUser', manualKeys: ['slot:1:teammateId'],
      teammateSlots: [{ teammateId: 'caesar_king', cinemaLevel: 0 }, { teammateId: 'zhao', cinemaLevel: 0 }],
    } }
    const added = syncEnkaTeammates(input, source, meta, 'ye_shunguang', { kind: 'select', slotIndex: 1 }).payload
    source.history.caesar_king = caesar
    const first = sync(added, source).payload
    expect(first.selectedBuffIds).toContain(id)
    expect(first.buffPickerState.enka.overrides['enabled:' + id]).toBe(true)
    expect(sync(first, source).payload.selectedBuffIds).toEqual(first.selectedBuffIds)
    expect(sync(first, source, true).payload.selectedBuffIds).not.toContain(id)
  })

  it.each([[0, 1], [1, 0]])('uses manual cinema %i from the first refresh with imported cinema %i', (manual, imported) => {
    const source = sources()
    source.history.yaojiayin.snapshot.cinemaLevel = imported
    const input = draft()
    const picker = normalizeBuffPickerState(input.buffPickerState)!
    picker.teammateSlots[0]!.cinemaLevel = manual
    recordEnkaTeammateEdit(picker, 'cinema:yaojiayin', manual)
    const first = syncEnkaTeammates({ ...input, buffPickerState: picker }, source, meta, 'ye_shunguang').payload
    const id = 'yaojiayin.cinema_1.enemy_res_reduction'
    expect(first.buffPickerState.teammateSlots[0].cinemaLevel).toBe(manual)
    expect(first.selectedBuffIds.includes(id)).toBe(Boolean(manual))
    expect(sync(first, source).payload.selectedBuffIds).toEqual(first.selectedBuffIds)
    expect(sync(first, source, true).payload.selectedBuffIds.includes(id)).toBe(Boolean(imported))
  })

  it.each(['missing', 'partial'])('resets only imported slots while the other record is %s', status => {
    const source = sources()
    const yao = source.history.yaojiayin
    if (status === 'missing') delete source.history.yaojiayin
    else source.history.yaojiayin = { ...yao, completeness: 'partial' }
    source.history.zhao.snapshot.cinemaLevel = 1
    const input = sync(draft(), source).payload
    const picker = input.buffPickerState
    for (const [index, manual] of [1, 0].entries()) {
      const slot = picker.teammateSlots[index]
      slot.cinemaLevel = manual
      recordEnkaTeammateEdit(picker, 'cinema:' + slot.teammateId, manual)
    }
    recordEnkaTeammateEdit(picker, 'enabled:yaojiayin.special_aria_buff', false)
    const reset = copy(sync(input, source, true).payload)
    expect(reset.buffPickerState.manualKeys).toEqual(['cinema:yaojiayin', 'enabled:yaojiayin.special_aria_buff'])
    expect(reset.buffPickerState.teammateSlots[1].cinemaLevel).toBe(1)
    source.history.yaojiayin = yao
    const refreshed = sync(reset, source).payload
    expect(refreshed.buffPickerState.teammateSlots[0].cinemaLevel).toBe(1)
    expect(refreshed.selectedBuffIds).not.toContain('yaojiayin.special_aria_buff')
    expect(refreshed.selectedBuffIds).toContain('yaojiayin.cinema_1.enemy_res_reduction')
    expect(sync(refreshed, source, true).payload.selectedBuffIds).not.toContain('yaojiayin.cinema_1.enemy_res_reduction')
  })

  it('uses imported facts and keeps native Buff defaults enabled with a notice for missing attack', () => {
    const { payload, notices } = sync(draft())
    expect(payload.selectedBuffIds).toContain('yaojiayin.special_aria_buff')
    expect(fromTeammateSelection(payload, 'yaojiayin.special_aria_buff')).toEqual([0.20, 0.25])
    expect(payload.selectedBuffIds).toContain('yaojiayin.core_andante_atk')
    expect(notices.some(text => text.includes('耀嘉音初始攻击力') && text.includes('请核对'))).toBe(true)
    expect(payload.addedBuffs).toContainEqual(expect.objectContaining({ id: 'wEngine:zzz_wiki_486.team', wEngineModificationLevel: 5 }))
    expect(payload.selectedBuffIds.filter((id: string) => id === 'teammateDriveDisc4pc:zzz_wiki_1001')).toHaveLength(1)
    expect(notices.some(text => text.includes('重复团队效果'))).toBe(true)
    expect(payload.selectedBuffIds).toContain('field.manual')
    expect(payload.runtimeInputs['field.manual']).toEqual({ coverage: 0.5 })
  })

  it('keeps manual overrides across ordinary import and refresh, and clears them only on explicit resync', () => {
    const first = sync(draft()).payload
    first.buffPickerState.teammateSlots[0].cinemaLevel = 1
    first.selectedBuffIds = first.selectedBuffIds.filter((id: string) => id !== 'yaojiayin.special_aria_buff')
    first.addedBuffs[0].wEngineModificationLevel = 2
    const saved = sync(first).payload
    const updated = sources()
    updated.history.yaojiayin.snapshot.skillLevels.special = 14
    const restored = sync(copy(saved), updated).payload
    expect(restored.buffPickerState.teammateSlots[0].cinemaLevel).toBe(1)
    expect(restored.selectedBuffIds).not.toContain('yaojiayin.special_aria_buff')
    expect(restored.selectedBuffIds).toContain('yaojiayin.cinema_1.enemy_res_reduction')
    expect(restored.addedBuffs[0].wEngineModificationLevel).toBe(2)
    expect(restored.runtimeInputs['yaojiayin.special_aria_buff'].effects.yaojiayin_special_aria_dmg_bonus).not.toHaveProperty('sourceValue')
    const reset = sync(restored, updated, true).payload
    expect(reset.buffPickerState.teammateSlots[0].cinemaLevel).toBe(0)
    expect(reset.selectedBuffIds).toContain('yaojiayin.special_aria_buff')
    expect(reset.selectedBuffIds).not.toContain('yaojiayin.cinema_1.enemy_res_reduction')
    expect(reset.addedBuffs[0].wEngineModificationLevel).toBe(5)
    expect(reset.buffPickerState.enka.overrides).toEqual({})
    expect(sync(copy(reset), updated).payload).toEqual(reset)
  })

  it('preserves manually selected teammates with no import history', () => {
    const source = sources(); source.history = {}
    const input = draft(); input.selectedBuffIds.push('yaojiayin.core_andante_atk')
    const result = sync(input, source, true).payload
    expect(result.buffPickerState.teammateSlots).toEqual(input.buffPickerState.teammateSlots)
    expect(result.selectedBuffIds).toEqual(input.selectedBuffIds)
  })

  it('keeps manual coverage when reimporting a different skill level', () => {
    const first = sync(draft()).payload
    first.runtimeInputs['yaojiayin.special_aria_buff'].effects.yaojiayin_special_aria_dmg_bonus.coverage = 0.5
    const saved = sync(first).payload
    const source = sources(); source.history.yaojiayin.snapshot.skillLevels.special = 14
    const result = sync(saved, source).payload.runtimeInputs['yaojiayin.special_aria_buff']
    expect(result.effects.yaojiayin_special_aria_dmg_bonus.coverage).toBe(0.5)
    expect(result.effects.yaojiayin_special_aria_dmg_bonus).not.toHaveProperty('sourceValue')
  })

  it('cleans stale automatic effects without removing explicit manual effects', () => {
    const initial = sync(draft()).payload
    initial.selectedBuffIds = initial.selectedBuffIds.filter((id: string) => id !== 'yaojiayin.core_andante_atk')
    const manual = sync(initial).payload
    manual.selectedBuffIds.push('yaojiayin.core_andante_atk')
    const saved = sync(manual).payload
    const source = sources(); delete source.history.yaojiayin
    const result = sync(saved, source).payload
    expect(result.selectedBuffIds).not.toContain('yaojiayin.special_aria_buff')
    expect(result.selectedBuffIds).toContain('yaojiayin.core_andante_atk')
    expect(result.selectedBuffIds).toContain('field.manual')
    expect(result.buffPickerState.teammateSlots[0].teammateId).toBe('yaojiayin')
  })

  it('preserves native attack and coverage edits on first sync and after reopening', () => {
    const input: any = draft()
    input.selectedBuffIds.push('yaojiayin.core_andante_atk')
    input.runtimeInputs['yaojiayin.core_andante_atk'] = {
      effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 2900, coverage: 0.5 } },
    }
    const first = sync(input).payload
    const reopened = sync(copy(first)).payload
    expect(reopened.selectedBuffIds).toContain('yaojiayin.core_andante_atk')
    expect(reopened.runtimeInputs['yaojiayin.core_andante_atk'].effects.yaojiayin_core_andante_atk_flat)
      .toEqual(expect.objectContaining({ sourceValue: 2900, coverage: 0.5 }))
    const cancelled = copy(reopened)
    cancelled.selectedBuffIds = cancelled.selectedBuffIds.filter((id: string) => id !== 'yaojiayin.core_andante_atk')
    expect(sync(sync(cancelled).payload).payload.selectedBuffIds).not.toContain('yaojiayin.core_andante_atk')
  })

  it('restores an old automatically disabled passive without overriding a manual cancellation', () => {
    const old = sync(draft()).payload
    const key = 'enabled:yaojiayin.core_andante_atk'
    old.selectedBuffIds = old.selectedBuffIds.filter((id: string) => id !== 'yaojiayin.core_andante_atk')
    old.buffPickerState.enka.applied[key] = false
    expect(sync(copy(old)).payload.selectedBuffIds).toContain('yaojiayin.core_andante_atk')
    old.buffPickerState.enka.overrides[key] = false
    expect(sync(old).payload.selectedBuffIds).not.toContain('yaojiayin.core_andante_atk')
  })

  it('never uses history from another bound UID or calculator account', () => {
    const first = sync(draft()).payload
    const source = sources(); source.uid = '987654321'
    const result = sync(first, source).payload
    expect(result.selectedBuffIds).toEqual(['field.manual'])
    expect(result.addedBuffs).toEqual([])
  })

  it('does not carry manual automatic-source overrides into another bound UID', () => {
    const first = sync(draft()).payload
    first.runtimeInputs['yaojiayin.core_andante_atk'].effects.yaojiayin_core_andante_atk_flat.sourceValue = 2900
    first.selectedBuffIds = first.selectedBuffIds.filter((id: string) => id !== 'yaojiayin.special_aria_buff')
    const saved = sync(first).payload
    const source = sources(); source.uid = '987654321'
    const result = sync(saved, source).payload
    expect(result.buffPickerState.enka.overrides).toEqual({})
    expect(result.runtimeInputs['yaojiayin.core_andante_atk']).toBeUndefined()
    expect(result.selectedBuffIds).toEqual(['field.manual'])
  })

  function handpickedSet(bound: boolean) {
    const source = sources()
    if (!bound) source.uid = ''
    const yao = source.history.yaojiayin
    Object.assign(yao, { sourceType: 'account-snapshot', sourceKind: 'packet-capture', ownerId: source.ownerId })
    yao.snapshot.selectedLoadoutId = null
    source.history.zhao.snapshot.selectedLoadoutId = null
    const first = sync(draft(), source).payload
    const set = 'teammateDriveDisc4pc:zzz_wiki_1001'
    expect(first.selectedBuffIds).not.toContain(set)
    first.buffPickerState.teammateSlots[0].loadoutId = 'yaojiayin'
    recordEnkaTeammateEdit(first.buffPickerState, 'loadout:0', 'yaojiayin')
    const saved = copy(sync(first, source).payload)
    expect(saved.selectedBuffIds).toContain(set)
    return { source, set, saved }
  }

  it('keeps the handpicked snapshot set when binding Enka only in the same account', () => {
    const { source, set, saved } = handpickedSet(false)
    // 旧存档只在 overrides 记录四件套开关及覆盖率，没有 manualKeys。
    const edited = copy(saved)
    edited.selectedBuffIds = edited.selectedBuffIds.filter((id: string) => id !== set)
    const effects = edited.runtimeInputs[set].effects
    const effectId = Object.keys(effects)[0]!
    effects[effectId].coverage = 0.3
    const disabled = copy(sync(edited, source).payload)
    expect(disabled.buffPickerState.enka.overrides['enabled:' + set]).toBe(false)
    source.uid = 'new-binding'
    const rebound = sync(disabled, source).payload
    expect(rebound.selectedBuffIds).not.toContain(set)
    expect(rebound.runtimeInputs[set].effects[effectId].coverage).toBe(0.3)
    expect(sync(copy(rebound), source).payload).toEqual(rebound)
    const bound = sync(saved, source).payload
    expect(bound.buffPickerState.teammateSlots[0].loadoutId).toBe('yaojiayin')
    expect(bound.selectedBuffIds).toContain(set)
    expect(sync(bound, source, true).payload.selectedBuffIds).not.toContain(set)
    const other = sync(saved, { ...source, ownerId: 'another' }).payload
    expect(other.buffPickerState.teammateSlots[0].loadoutId).toBeUndefined()
    expect(other.selectedBuffIds).not.toContain(set)
  })

  it.each([
    { legacy: false, provider: null },
    { legacy: true, provider: null },
    { legacy: false, provider: 'yaojiayin' },
    { legacy: true, provider: 'zhao' },
  ])('resets a re-enabled set with its provider ($provider, legacy $legacy)', ({ legacy, provider }) => {
    const { source, set, saved: picked } = handpickedSet(true)
    const independent = 'teammateDriveDisc4pc:manual'
    const effects = picked.runtimeInputs[set].effects
    const effectId = Object.keys(effects)[0]!
    effects[effectId].coverage = 0.31
    recordEnkaTeammateEdit(picked.buffPickerState, 'enabled:' + set, false)
    recordEnkaTeammateEdit(picked.buffPickerState, 'enabled:' + set, true)
    picked.selectedBuffIds.push(independent)
    recordEnkaTeammateEdit(picked.buffPickerState, 'enabled:' + independent, true)
    const saved = copy(sync(picked, source).payload)
    expect(saved.buffPickerState.enka.overrides['enabled:' + set]).toBe(true)
    if (legacy) delete saved.buffPickerState.manualKeys

    const partial = copy(source)
    partial.history.yaojiayin.completeness = 'partial'
    expect(sync(saved, partial, true).payload.selectedBuffIds).toContain(set)
    if (provider) source.history[provider].snapshot.selectedLoadoutId = provider
    const reset = sync(saved, source, true).payload
    expect(reset.buffPickerState.teammateSlots[0].loadoutId).toBeUndefined()
    expect(reset.selectedBuffIds.filter((id: string) => id === set)).toHaveLength(provider ? 1 : 0)
    expect(reset.buffPickerState.enka.owners['enabled:' + set]).toBe(provider ?? undefined)
    expect(reset.runtimeInputs[set].effects[effectId].coverage).toBe(provider === 'zhao' ? 1 : 0.31)
    expect(reset.selectedBuffIds).toContain(independent)
    expect(reset.buffPickerState.enka.overrides['enabled:' + set]).toBeUndefined()
    expect(sync(copy(reset), source).payload).toEqual(reset)
  })

  it.each(['refresh', 'resync'] as const)('does not transfer hand-edited coverage from slot two to slot one on %s', kind => {
    const source = sources()
    const set = 'teammateDriveDisc4pc:zzz_wiki_1001'
    const key = 'runtime:' + set
    const first = sync(draft(), source).payload
    const slot = first.buffPickerState.teammateSlots[0]
    source.loadouts = [...source.loadouts, { id: 'empty', agentId: 'yaojiayin', driveDiscIdsBySlot: {} }]
    slot.loadoutId = 'empty'
    recordEnkaTeammateEdit(first.buffPickerState, 'loadout:0', slot.loadoutId)
    const second = sync(first, source).payload
    expect(second.buffPickerState.enka.owners[key]).toBe('zhao')
    const runtime = second.runtimeInputs[set]
    const previous = copy(runtime)
    const effect = Object.keys(runtime.effects)[0]!
    runtime.effects[effect].coverage = 0.3
    recordEnkaTeammateEdit(second.buffPickerState, key, runtime, previous)
    const saved = copy(sync(second, source).payload)
    expect(saved.runtimeInputs[set].effects[effect].coverage).toBe(0.3)
    if (kind === 'refresh') delete saved.buffPickerState.teammateSlots[0].loadoutId
    const restored = sync(saved, source, kind === 'resync').payload
    expect(restored.buffPickerState.enka.owners[key]).toBe('yaojiayin')
    expect(restored.runtimeInputs[set].effects[effect].coverage).toBe(1)
    expect(restored.buffPickerState.manualKeys ?? []).not.toContain(key)
    expect(sync(copy(restored), source).payload).toEqual(restored)
  })

  it('does not transfer the previous showcase set switch after a real UID rebind', () => {
    const source = sources()
    const id = 'teammateDriveDisc4pc:zzz_wiki_1001'
    const first = sync(draft(), source).payload
    first.selectedBuffIds = first.selectedBuffIds.filter((item: string) => item !== id)
    recordEnkaTeammateEdit(first.buffPickerState, 'enabled:' + id, false)
    const persisted = copy(sync(first, source).payload)
    source.uid = 'replacement'
    source.history.yaojiayin.uid = source.uid
    const other = sync(persisted, source).payload
    expect(other.selectedBuffIds).toContain(id)
    expect(other.buffPickerState.manualKeys ?? []).not.toContain('enabled:' + id)
  })

  it('uses imported refinement on the first legacy reset and keeps it on a second reset', () => {
    const id = 'wEngine:zzz_wiki_486.team'
    const input = {
      ...draft(), selectedBuffIds: [id],
      addedBuffs: [{ id, sourceCategory: 'wEngine', sourceKind: 'wEngineTeam', wEngineModificationLevel: 2 }],
      buffPickerState: { ...draft().buffPickerState, origin: 'legacyUser', manualKeys: ['engine:' + id] },
    }
    const first = sync(input).payload
    expect(first.addedBuffs).toContainEqual(expect.objectContaining({ id, wEngineModificationLevel: 5 }))
    expect(sync(copy(first), sources(), true).payload).toEqual(first)
  })

  it('tracks the selected loadout and drops sets with fewer than four valid distinct slots', () => {
    const first = sync(draft()).payload
    const source = sources()
    source.discs = source.discs.filter(disc => disc.partition !== 4)
    expect(sync(first, source).payload.selectedBuffIds).not.toContain('teammateDriveDisc4pc:zzz_wiki_1001')
    source.configs.yaojiayin = { discMode: 'optimized', selectedLoadoutId: 'yaojiayin' }
    source.history.zhao.snapshot.selectedLoadoutId = null
    expect(sync(draft(), source).payload.selectedBuffIds).not.toContain('teammateDriveDisc4pc:zzz_wiki_1001')
  })

  it('uses the higher imported refinement for the same engine', () => {
    const source = sources()
    source.history.zhao.snapshot.wEngine = { ...source.history.yaojiayin.snapshot.wEngine, modificationLevel: 5 }
    source.history.yaojiayin.snapshot.wEngine.modificationLevel = 1
    const result = sync(draft(), source).payload
    expect(result.addedBuffs.filter((item: any) => item.id === 'wEngine:zzz_wiki_486.team')).toEqual([
      expect.objectContaining({ wEngineModificationLevel: 5 }),
    ])
  })

  it('does not transfer a shared engine override to a different teammate', () => {
    const source = sources()
    source.history.zhao.snapshot.wEngine = { ...source.history.yaojiayin.snapshot.wEngine, modificationLevel: 3 }
    const first = sync(draft(), source).payload
    first.addedBuffs[0].wEngineModificationLevel = 2
    const saved = sync(first, source).payload
    saved.buffPickerState.teammateSlots[0] = null
    const result = sync(saved, source).payload
    expect(result.addedBuffs[0].wEngineModificationLevel).toBe(3)
    expect(result.buffPickerState.enka.owners['engine:wEngine:zzz_wiki_486.team']).toBe('zhao')
    expect(result.buffPickerState.enka.overrides['engine:wEngine:zzz_wiki_486.team']).toBeUndefined()
  })

  it('drops account-specific overrides when the calculator account changes', () => {
    const first = sync(draft()).payload
    first.addedBuffs[0].wEngineModificationLevel = 2
    const saved = sync(first).payload
    const source = sources(); source.ownerId = 'another-owner'
    const result = sync(saved, source).payload
    expect(result.addedBuffs[0].wEngineModificationLevel).toBe(5)
    expect(result.buffPickerState.enka.overrides).toEqual({})
  })

  it('preserves the native own-engine selection and runtime when a teammate has the same engine', () => {
    const input: any = draft()
    const id = 'wEngine:zzz_wiki_486.team'
    input.runtimeInputs[id] = { marker: 'native-own-engine' }
    const result = syncEnkaTeammates(input, sources(), meta, 'ye_shunguang', { kind: 'resync' }, 'zzz_wiki_486')
    expect(result.payload.selectedBuffIds).not.toContain(id)
    expect(result.payload.runtimeInputs[id]).toEqual(input.runtimeInputs[id])
    expect(result.payload.addedBuffs).toEqual([])
    expect(result.notices.some(text => text.includes('沿用自身音擎配置'))).toBe(true)
    const prior = sync(draft()).payload
    const switched = syncEnkaTeammates(prior, sources(), meta, 'ye_shunguang', { kind: 'refresh' }, 'zzz_wiki_486').payload
    expect(switched.selectedBuffIds).toContain(id)
    expect(switched.runtimeInputs[id]).toEqual(prior.runtimeInputs[id])
    expect(switched.addedBuffs).toEqual([])
    expect(switched.buffPickerState.enka.owners[`enabled:${id}`]).toBeUndefined()
  })
})

describe('Enka synchronization operations and calculation regressions', () => {
  it('keeps the declared source type across renames, including ordinary and cinema buffs', () => {
    const local = copy(meta)
    const group = local.teammateCombatBuffGroups.find((g: any) => g.id === 'nangongyu')
    const source = sources()
    source.history.nangongyu = {
      agentId: 'nangongyu', uid: source.uid, completeness: 'full',
      snapshot: { cinemaLevel: 2, coreSkillLevel: 5, wEngine: null },
    }
    const input = { ...draft(), selectedBuffIds: [], buffPickerState: {
      teammateSlots: [{ teammateId: 'nangongyu', cinemaLevel: 0 }, null],
    } }
    const selected = () => syncEnkaTeammates(input, source, local, 'hoshimi_miyabi', { kind: 'resync' }).payload.selectedBuffIds
    const before = selected()
    expect(before).toContain('buff_a9ab2c0d63')
    expect(before).not.toContain('buff_1f08564414')
    for (const buff of group.buffs) buff.sourceLabel = buff.source = { zhCN: '队伍强化' }
    expect(selected()).toEqual(before)
    for (const buff of group.buffs) buff.sourceLabel = buff.source = { zhCN: '额外能力与核心潜能' }
    expect(selected()).toEqual(before)
  })

  it.each([undefined, 'corePassive'])('keeps a cinema gate independent of %s core eligibility', abilityType => {
    const local = copy(meta)
    const id = 'yaojiayin.core_andante_atk'
    const group = local.teammateCombatBuffGroups.find((g: any) => g.id === 'yaojiayin')
    Object.assign(group.buffs.find((b: any) => b.id === id), { cinemaLevel: 2, abilityType })
    const source = sources()
    const snapshot = source.history.yaojiayin.snapshot
    const select = () => syncEnkaTeammates(draft(), source, local, 'ye_shunguang', { kind: 'resync' }).payload
    snapshot.cinemaLevel = 2
    expect(select().selectedBuffIds).toContain(id)
    snapshot.coreSkillLevel = 5
    expect(select().selectedBuffIds).not.toContain(id)
    snapshot.cinemaLevel = 0
    const changed = select()
    changed.buffPickerState.teammateSlots[0].cinemaLevel = 2
    const viaPicker = syncEnkaTeammates(changed, source, local, 'ye_shunguang', { kind: 'cinema', slotIndex: 0 }).payload
    expect(viaPicker.selectedBuffIds).not.toContain(id)
    snapshot.coreSkillLevel = 6
    expect(syncEnkaTeammates(viaPicker, source, local, 'ye_shunguang').payload.selectedBuffIds).toContain(id)
  })

  it('requires the teammate and cinema conditions together on import and on cinema changes', () => {
    const local = copy(meta)
    const id = 'zhao.additional.cohesion'
    const group = local.teammateCombatBuffGroups.find((g: any) => g.id === 'zhao')
    group.buffs.find((b: any) => b.id === id).cinemaLevel = 2
    const source = sources()
    const input = { ...draft(), selectedBuffIds: [], buffPickerState: {
      teammateSlots: [{ teammateId: 'zhao', cinemaLevel: 0 }, null],
    } }
    for (const main of ['yixuan', 'hoshimi_miyabi']) {
      const { payload } = syncEnkaTeammates(input, source, local, main, { kind: 'resync' })
      expect(payload.selectedBuffIds).not.toContain(id)
      payload.buffPickerState.teammateSlots[0].cinemaLevel = 2
      const changed = syncEnkaTeammates(payload, source, local, main, { kind: 'cinema', slotIndex: 0 }).payload
      expect(changed.selectedBuffIds.includes(id)).toBe(main === 'hoshimi_miyabi')
      if (main === 'yixuan') {
        const withSupport = copy(changed)
        withSupport.buffPickerState.teammateSlots[1] = { teammateId: 'yaojiayin', cinemaLevel: 0 }
        const paired = syncEnkaTeammates(withSupport, source, local, main, { kind: 'select', slotIndex: 1 }).payload
        expect(paired.selectedBuffIds).toContain(id)
        paired.buffPickerState.teammateSlots[1] = null
        expect(syncEnkaTeammates(paired, source, local, main).payload.selectedBuffIds).not.toContain(id)
      }
      recordEnkaTeammateEdit(changed.buffPickerState, 'enabled:' + id, true)
      if (!changed.selectedBuffIds.includes(id)) changed.selectedBuffIds.push(id)
      expect(syncEnkaTeammates(changed, source, local, main).payload.selectedBuffIds).toContain(id)
    }
  })

  it('follows a newly imported engine after adoption instead of treating its missing checkbox as a manual cancellation', () => {
    const first = sync(draft()).payload
    const source = sources()
    const candidate = teamWEngineBuffCandidates(meta).find(buff => buff.id !== 'wEngine:zzz_wiki_486.team')!
    source.history.yaojiayin.snapshot.wEngine = { id: candidate.id.slice(8, -5), name: '新音擎', modificationLevel: 3, level: 60 }
    const result = sync(first, source).payload
    expect(result.selectedBuffIds).toContain(candidate.id)
    expect(result.selectedBuffIds).not.toContain('wEngine:zzz_wiki_486.team')
    expect(result.addedBuffs).toContainEqual(expect.objectContaining({ id: candidate.id, wEngineModificationLevel: 3 }))
  })

  it('uses Remielle cinema even when the imported skill is not maxed', () => {
    const source = sources()
    source.history = { remielle_dan: { ...source.history.yaojiayin, agentId: 'remielle_dan', snapshot: {
      coreSkillLevel: 6, cinemaLevel: 6, skillLevels: { special: 15 }, wEngine: null,
    } } }
    const input = { selectedBuffIds: [], runtimeInputs: {}, addedBuffs: [],
      buffPickerState: { teammateSlots: [{ teammateId: 'remielle_dan', cinemaLevel: 0 }, null] } }
    const result = syncEnkaTeammates(input, source, meta, 'ye_shunguang', { kind: 'select', slotIndex: 0 }).payload
    expect(result.runtimeInputs['remielle_dan.special.timeflow_hymn'].effects.remielle_dan_special_team_dmg).not.toHaveProperty('sourceValue')
    expect(fromTeammateSelection(result, 'remielle_dan.special.timeflow_hymn')).toEqual([0.24])
    expect(source.history.remielle_dan.snapshot.skillLevels.special).toBe(15)
  })

  it('preserves legacy teammate facts on refresh while keeping existing selections and scenario inputs', () => {
    const input: any = draft()
    input.buffPickerState.origin = 'legacyUser'
    input.selectedBuffIds.push('yaojiayin.special_aria_buff')
    input.buffPickerState.teammateSlots[0].cinemaLevel = 6
    input.runtimeInputs['yaojiayin.special_aria_buff'] = { effects: { yaojiayin_special_aria_dmg_bonus: { sourceValue: 16, coverage: 0.5 } } }
    input.runtimeInputs['yaojiayin.core_andante_atk'] = { effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 2900, coverage: 0.7 } } }
    const result = syncEnkaTeammates(input, sources(), meta, 'ye_shunguang').payload
    expect(result.selectedBuffIds).toEqual(input.selectedBuffIds)
    expect(result.buffPickerState.teammateSlots[0].cinemaLevel).toBe(6)
    expect(result.runtimeInputs['yaojiayin.special_aria_buff'].effects.yaojiayin_special_aria_dmg_bonus).toEqual({ coverage: 0.5 })
    expect(fromTeammateSelection(result, 'yaojiayin.special_aria_buff')).toEqual([0.12, 0.31])
    expect(result.runtimeInputs['yaojiayin.core_andante_atk'].effects.yaojiayin_core_andante_atk_flat).toMatchObject({ sourceValue: 2900, coverage: 0.7 })
    expect(syncEnkaTeammates(result, sources(), meta, 'ye_shunguang').payload).toEqual(result)
  })

  it.each([5, 6])('keeps already applied Ellen teammate choices at core %i until explicit reset', coreSkillLevel => {
    const source = sources()
    const ids = ['liuyin', 'qianxia']
    const extra = ['buff_6646686e01', 'buff_23620b7000']
    const core = ['buff_81803b7f10', 'buff_j8kf2r9m4q']
    for (const id of ids) source.history[id] = {
      agentId: id, uid: source.uid, completeness: 'full', snapshot: { cinemaLevel: 0, coreSkillLevel },
    }
    const first = { selectedBuffIds: [...extra, ...core], runtimeInputs: {}, addedBuffs: [],
      buffPickerState: { origin: 'adminDefault', teammateSlots: ids.map(teammateId => ({ teammateId, cinemaLevel: 0 })) } }
    const refresh = (input: any) => syncEnkaTeammates(input, source, meta, 'ellen_joe').payload
    const fresh = refresh(first)
    const automatic = fresh.selectedBuffIds
    for (const id of extra) expect(automatic).not.toContain(id)
    for (const id of core) expect(automatic.includes(id)).toBe(coreSkillLevel === 6)
    // 旧版把已勾选项写成上次应用值，没有创建手动覆盖。
    const old = copy(fresh)
    old.selectedBuffIds = [...new Set([...automatic, ...first.selectedBuffIds])]
    for (const id of first.selectedBuffIds) old.buffPickerState.enka.applied['enabled:' + id] = true
    const { payload: restored, syncSummary } = syncEnkaTeammates(old, source, meta, 'ellen_joe')
    const review = Object.values(syncSummary.slotIssues).flat().filter(item => item.code === 'retained_buff')
    expect(review.map(item => item.buffId).sort()).toEqual((coreSkillLevel === 6 ? [...extra] : [...extra, ...core]).sort())
    expect(restored.selectedBuffIds).toEqual(old.selectedBuffIds)
    expect(restored.buffPickerState.enka.overrides).toEqual(old.buffPickerState.enka.overrides)
    expect(refresh(restored)).toEqual(restored)
    const reset = syncEnkaTeammates(restored, source, meta, 'ellen_joe', { kind: 'resync' }).payload
    expect(refresh(reset).selectedBuffIds).toEqual(automatic)
    source.uid = 'other'
    for (const id of ids) source.history[id].uid = source.uid
    expect(refresh(restored).selectedBuffIds).toEqual(automatic)
  })

  it('adopts imported cinema and eligible Buffs from an authored default state without creating manual overrides', () => {
    const input: any = {
      selectedBuffIds: [], addedBuffs: [], runtimeInputs: {},
      buffPickerState: {
        origin: 'adminDefault', defaultFingerprint: 'ellen-default', manualKeys: [],
        teammateSlots: [{ teammateId: 'yaojiayin', cinemaLevel: 0 }, null],
      },
    }
    const source = sources()
    source.history.yaojiayin.snapshot.cinemaLevel = 1
    const result = syncEnkaTeammates(input, source, meta, 'ye_shunguang').payload
    expect(result.buffPickerState.origin).toBe('enkaAuto')
    expect(result.buffPickerState.teammateSlots[0].cinemaLevel).toBe(1)
    expect(result.selectedBuffIds).toContain('yaojiayin.cinema_1.enemy_res_reduction')
    expect(result.buffPickerState.manualKeys ?? []).toEqual([])
    expect(result.buffPickerState.enka.overrides['enabled:yaojiayin.cinema_1.enemy_res_reduction']).toBeUndefined()
  })

  it('keeps manual cinema and Buff choices made before the first Enka adoption', () => {
    const input: any = {
      selectedBuffIds: [], addedBuffs: [], runtimeInputs: {},
      buffPickerState: {
        origin: 'adminDefault', defaultFingerprint: 'ellen-default',
        manualKeys: ['cinema:yaojiayin', 'enabled:yaojiayin.cinema_1.enemy_res_reduction'],
        teammateSlots: [{ teammateId: 'yaojiayin', cinemaLevel: 0 }, null],
      },
    }
    const source = sources()
    source.history.yaojiayin.snapshot.cinemaLevel = 1
    const result = syncEnkaTeammates(input, source, meta, 'ye_shunguang').payload
    expect(result.buffPickerState.teammateSlots[0].cinemaLevel).toBe(0)
    expect(result.buffPickerState.enka.applied['cinema:yaojiayin']).toBe(0)
    expect(fromTeammateSelection(result, 'yaojiayin.special_aria_buff')).toEqual([0.20, 0.25])
    expect(result.selectedBuffIds).not.toContain('yaojiayin.cinema_1.enemy_res_reduction')
    expect(result.buffPickerState.manualKeys).toEqual(expect.arrayContaining([
      'cinema:yaojiayin', 'enabled:yaojiayin.cinema_1.enemy_res_reduction',
    ]))
  })

  it.each([
    ['rina', 1, 'rina.cinema_1.core_pen_ratio_amplify', 'rina.core_pen_ratio', 'penRatio', 0.39],
    ['qingyi', 2, 'qingyi.cinema_2_subjugation_amplify', 'qingyi.core_subjugation_stun_multiplier', 'stunDmgMultiplierBonus', 1.08],
    ['caesar_king', 2, 'caesar.cinema_2_core_atk_amplify', 'caesar.core_radiant_aegis_atk', 'atkFlat', 1500],
    ['pan_yinhu', 6, 'pan_yinhu.cinema_6_open_meridians_amplify', 'pan_yinhu.core_open_meridians_sheer_force', 'sheerForceFlat', 720],
    ['norma_hollowell', 2, 'norma_hollowell.cinema_2_technical_gap_amplify', 'norma_hollowell.additional_technical_gap', 'stunDmgMultiplierBonus', 0.6],
  ])('selects and calculates %s cinema modifiers', (id, cinema, buffId, targetId, stat, expected) => {
    const source = sources()
    source.history = { [id]: { ...source.history.yaojiayin, agentId: id, agentName: id,
      snapshot: { coreSkillLevel: 6, cinemaLevel: cinema, wEngine: null } } }
    const input = { selectedBuffIds: [targetId], addedBuffs: [], runtimeInputs: {},
      buffPickerState: { teammateSlots: [{ teammateId: id, cinemaLevel: 0 }, null] } }
    const result = syncEnkaTeammates(input, source, meta, 'yixuan', { kind: 'select', slotIndex: 0 }).payload
    expect(result.selectedBuffIds).toContain(buffId)
    const calculation = calculateInCombatPanel(catalog, { ...catalog.examples.yeShunguang.input, agentId: 'yixuan',
      combatBuffs: { activeBuffIds: result.selectedBuffIds, runtimeInputs: result.runtimeInputs } })
    const effect = calculation.inCombat.activeEffects.find((item: any) => item.key === targetId)
    const resolved = [...effect.resolvedStats, ...effect.resolvedDamageModifiers].find((item: any) => item.stat === stat)
    expect(resolved.value).toBeCloseTo(Number(expected), 10)
  })

  it('resync resets facts, selections and loadout but retains attack, coverage and stacks', () => {
    const input: any = sync(draft()).payload
    input.buffPickerState.teammateSlots[0].loadoutId = 'manual-other'
    input.runtimeInputs['yaojiayin.special_aria_buff'].effects.yaojiayin_special_aria_dmg_bonus = { sourceValue: 16, coverage: 0.4 }
    input.runtimeInputs['yaojiayin.core_andante_atk'].effects.yaojiayin_core_andante_atk_flat.sourceValue = 2900
    input.runtimeInputs['yaojiayin.cinema_1.enemy_res_reduction'].effects.yaojiayin_cinema_1_enemy_res_reduction.stacks = 1
    input.selectedBuffIds = input.selectedBuffIds.filter((id: string) => id !== 'yaojiayin.special_aria_buff')
    const result = sync(input, sources(), true).payload
    expect(result.buffPickerState.teammateSlots[0].loadoutId).toBeUndefined()
    expect(result.selectedBuffIds).toContain('yaojiayin.special_aria_buff')
    expect(result.runtimeInputs['yaojiayin.special_aria_buff'].effects.yaojiayin_special_aria_dmg_bonus).toEqual({ enabled: true, coverage: 0.4 })
    expect(result.runtimeInputs['yaojiayin.core_andante_atk'].effects.yaojiayin_core_andante_atk_flat.sourceValue).toBe(2900)
    expect(result.runtimeInputs['yaojiayin.cinema_1.enemy_res_reduction'].effects.yaojiayin_cinema_1_enemy_res_reduction.stacks).toBe(1)
    expect(sync(result).payload).toEqual(result)
  })

  it('cinema shortcuts replace only that slot cinema choices, then allow individual overrides', () => {
    let input: any = sync(draft()).payload
    input.buffPickerState.teammateSlots[0].cinemaLevel = 1
    input = syncEnkaTeammates(input, sources(), meta, 'ye_shunguang', { kind: 'cinema', slotIndex: 0 }).payload
    expect(input.selectedBuffIds).toContain('yaojiayin.cinema_1.enemy_res_reduction')
    input.selectedBuffIds = input.selectedBuffIds.filter((id: string) => id !== 'yaojiayin.cinema_1.enemy_res_reduction')
    input = sync(input).payload
    input.buffPickerState.teammateSlots[0].cinemaLevel = 2
    input = syncEnkaTeammates(input, sources(), meta, 'ye_shunguang', { kind: 'cinema', slotIndex: 0 }).payload
    expect(input.selectedBuffIds).toContain('yaojiayin.cinema_1.enemy_res_reduction')
    input.buffPickerState.teammateSlots[0].cinemaLevel = 0
    input = syncEnkaTeammates(input, sources(), meta, 'ye_shunguang', { kind: 'cinema', slotIndex: 0 }).payload
    expect(input.selectedBuffIds).not.toContain('yaojiayin.cinema_1.enemy_res_reduction')
    input.selectedBuffIds.push('yaojiayin.cinema_1.enemy_res_reduction')
    expect(sync(sync(input).payload).payload.selectedBuffIds).toContain('yaojiayin.cinema_1.enemy_res_reduction')
  })

  it('preserves explicit edits that return to a previous automatic default', () => {
    const input: any = sync(draft()).payload
    const key = 'enabled:yaojiayin.special_aria_buff'
    recordEnkaTeammateEdit(input.buffPickerState, key, false)
    recordEnkaTeammateEdit(input.buffPickerState, key, true)
    const source = sources(); delete source.history.yaojiayin
    expect(sync(input, source).payload.selectedBuffIds).toContain('yaojiayin.special_aria_buff')
  })

  it('uses the import loadout over a different current build and never replaces a missing explicit loadout', () => {
    const source = sources()
    source.configs.yaojiayin = { discMode: 'optimized', selectedLoadoutId: 'unrelated' }
    source.history.zhao.snapshot.selectedLoadoutId = null
    const first = sync(draft(), source).payload
    expect(first.selectedBuffIds).toContain('teammateDriveDisc4pc:zzz_wiki_1001')
    first.buffPickerState.teammateSlots[0].loadoutId = 'deleted-loadout'
    const result = sync(first, source)
    expect(result.payload.selectedBuffIds).not.toContain('teammateDriveDisc4pc:zzz_wiki_1001')
    expect(result.notices.some(text => text.includes('所选驱动盘方案已失效'))).toBe(true)
  })

  it('tracks cinema across refresh, manual downgrade and resync without depending on imported skill levels', () => {
    const id = 'yaojiayin.special_aria_buff'
    const source = sources()
    source.history.yaojiayin.snapshot.cinemaLevel = 3
    source.history.yaojiayin.snapshot.skillLevels.special = 7
    const first = sync(draft(), source).payload
    expect(fromTeammateSelection(first, id)).toEqual([0.22, 0.28])
    source.history.yaojiayin.snapshot.cinemaLevel = 6
    delete source.history.yaojiayin.snapshot.skillLevels
    const refreshed = sync(first, source).payload
    expect(fromTeammateSelection(refreshed, id)).toEqual([0.24, 0.31])
    refreshed.buffPickerState.teammateSlots[0].cinemaLevel = 0
    const manual = syncEnkaTeammates(refreshed, source, meta, 'ye_shunguang', { kind: 'cinema', slotIndex: 0 }).payload
    expect(fromTeammateSelection(manual, id)).toEqual([0.20, 0.25])
    expect(fromTeammateSelection(sync(manual, source, true).payload, id)).toEqual([0.24, 0.31])
  })

  it('auto-syncs packet-capture teammates without an Enka UID and applies mindscape, W-Engine refinement, and 4pc set', () => {
    const captureSource: TeammateSources = {
      ownerId: 'default',
      uid: '',
      configs: {},
      loadouts: [{
        id: 'snapshot-loadout:default:yaojiayin',
        agentId: 'yaojiayin',
        name: '导入配装 · 耀嘉音',
        driveDiscIdsBySlot: { 1: 'c1', 2: 'c2', 3: 'c3', 4: 'c4' },
      }],
      discs: [1, 2, 3, 4].map(partition => ({ id: `c${partition}`, partition, setId: 'zzz_wiki_1001' })),
      history: {
        yaojiayin: {
          agentId: 'yaojiayin',
          agentName: '耀嘉音',
          ownerId: 'default',
          sourceType: 'account-snapshot',
          sourceKind: 'packet-capture',
          uid: null,
          completeness: 'full',
          lastImportedAt: '2026-12-10T10:00:00.000Z',
          snapshot: {
            cinemaLevel: 2,
            coreSkillLevel: 6,
            skillLevels: { special: 12 },
            wEngine: { id: 'zzz_wiki_1107', name: '玲珑妆匣', level: 60, modificationLevel: 3 },
            selectedLoadoutId: 'snapshot-loadout:default:yaojiayin',
            driveDiscCount: 4,
          },
        },
      },
    }

    expect(teammateImportStatus(captureSource, 'yaojiayin')).toBe('imported')
    expect(teammateImportStatus({ ...captureSource, ownerId: 'other' }, 'yaojiayin')).toBe('missing')
    expect(hasImportedTeammateHistory(captureSource)).toBe(true)
    expect(teammateRecordSourceLabel(captureSource, 'yaojiayin')).toBe('抓包导入')

    const initial = draft()
    initial.buffPickerState.teammateSlots = [{ teammateId: 'yaojiayin', cinemaLevel: 0 }, null]
    const synced = syncEnkaTeammates(initial, captureSource, meta, 'ye_shunguang', { kind: 'select', slotIndex: 0 }).payload
    expect(synced.buffPickerState.teammateSlots[0].cinemaLevel).toBe(2)
    expect(synced.selectedBuffIds).toContain('yaojiayin.cinema_1.enemy_res_reduction')
    expect(synced.selectedBuffIds).toContain('wEngine:zzz_wiki_1107.team')
    expect(synced.addedBuffs.find((item: any) => item.id === 'wEngine:zzz_wiki_1107.team')?.wEngineModificationLevel).toBe(3)
    expect(synced.selectedBuffIds).toContain('teammateDriveDisc4pc:zzz_wiki_1001')
    expect(fromTeammateSelection(synced, 'yaojiayin.special_aria_buff')).toEqual([0.20, 0.25])

    // Subsequent refresh stays stable with uid: '' and upgrades cleanly when capture changes
    expect(syncEnkaTeammates(synced, captureSource, meta, 'ye_shunguang').payload).toEqual(synced)
    captureSource.history.yaojiayin.snapshot.cinemaLevel = 4
    captureSource.history.yaojiayin.snapshot.wEngine.modificationLevel = 5
    const upgraded = syncEnkaTeammates(synced, captureSource, meta, 'ye_shunguang').payload
    expect(upgraded.buffPickerState.teammateSlots[0].cinemaLevel).toBe(4)
    expect(upgraded.addedBuffs.find((item: any) => item.id === 'wEngine:zzz_wiki_1107.team')?.wEngineModificationLevel).toBe(5)
  })

  it('merges Enka and account-snapshot teammate histories by newest timestamp and completeness', () => {
    const enkaByAgent = {
      yaojiayin: { agentId: 'yaojiayin', uid: '10001', completeness: 'full', lastImportedAt: '2026-12-01T10:00:00.000Z', snapshot: { cinemaLevel: 0 } },
      nicole: { agentId: 'nicole', uid: '10001', completeness: 'full', lastImportedAt: '2026-12-10T10:00:00.000Z', snapshot: { cinemaLevel: 6 } },
      zhao: { agentId: 'zhao', uid: '10001', completeness: 'partial', lastImportedAt: '2026-12-11T10:00:00.000Z', snapshot: { driveDiscCount: 6 } },
    }
    const snapshotByAgent = {
      yaojiayin: { agentId: 'yaojiayin', ownerId: 'default', sourceType: 'account-snapshot', sourceKind: 'packet-capture', completeness: 'full', lastImportedAt: '2026-12-09T10:00:00.000Z', snapshot: { cinemaLevel: 2 } },
      nicole: { agentId: 'nicole', ownerId: 'default', sourceType: 'account-snapshot', sourceKind: 'exporter', completeness: 'full', lastImportedAt: '2026-12-05T10:00:00.000Z', snapshot: { cinemaLevel: 4 } },
      zhao: { agentId: 'zhao', ownerId: 'default', sourceType: 'account-snapshot', sourceKind: 'packet-capture', completeness: 'full', lastImportedAt: '2026-12-02T10:00:00.000Z', snapshot: { cinemaLevel: 1 } },
    }
    const merged = mergeTeammateImportHistories(enkaByAgent, snapshotByAgent)
    expect(merged.yaojiayin.sourceType).toBe('account-snapshot')
    expect(merged.yaojiayin.snapshot.cinemaLevel).toBe(2)
    expect(merged.nicole.sourceType).toBe('enka')
    expect(merged.nicole.snapshot.cinemaLevel).toBe(6)
    expect(merged.zhao.sourceType).toBe('account-snapshot')
    expect(merged.zhao.snapshot.cinemaLevel).toBe(1)
  })

  it('retires legacy levels from imported baselines and manual overrides, keeping both coverages and teammate HP', () => {
    const source = sources()
    const initial = draft()
    initial.buffPickerState.teammateSlots[1] = { teammateId: 'robin', cinemaLevel: 0 }
    source.history.robin = { ...source.history.yaojiayin, agentId: 'robin', snapshot: { coreSkillLevel: 6, cinemaLevel: 5 } }
    const previous = sync(initial, source).payload
    const id = 'yaojiayin.special_aria_buff'
    const key = `runtime:${id}`
    const legacy = { effects: {
      yaojiayin_special_aria_dmg_bonus: { sourceValue: 15, coverage: 0.5 },
      yaojiayin_special_aria_crit_dmg: { sourceValue: 15, coverage: 0 },
    } }
    previous.runtimeInputs[id] = copy(legacy)
    previous.buffPickerState.enka.applied[key] = copy(legacy)
    previous.buffPickerState.enka.overrides[key] = copy(legacy)
    previous.buffPickerState.manualKeys = [key]
    previous.runtimeInputs['robin.special.guardian_aria'].effects.robin_special_guardian_aria_def.sourceValue = 25000
    const refreshed = sync(previous, source).payload
    const resynced = sync(refreshed, source, true).payload
    for (const saved of [refreshed, resynced]) {
      expect(saved.runtimeInputs[id].effects.yaojiayin_special_aria_dmg_bonus).toEqual({ enabled: true, coverage: 0.5 })
      expect(saved.runtimeInputs[id].effects.yaojiayin_special_aria_crit_dmg).toEqual({ enabled: true, coverage: 0 })
      expect(JSON.stringify([saved.buffPickerState.enka.applied[key], saved.buffPickerState.enka.overrides[key]])).not.toContain('sourceValue')
      expect(saved.runtimeInputs['robin.special.guardian_aria'].effects.robin_special_guardian_aria_def.sourceValue).toBe(25000)
    }
    expect(previous.runtimeInputs[id]).toEqual(legacy)
  })

  it('heals stale teammate W-Engine manualKeys on teammate select while preserving in-slot overrides', () => {
    const engineBuffId = 'wEngine:zzz_wiki_2333.team'
    const source: TeammateSources = {
      ownerId: 'default',
      uid: '',
      configs: {},
      loadouts: [{
        id: 'snapshot-loadout:default:robin',
        agentId: 'robin',
        name: '导入配装 · 知更鸟',
        driveDiscIdsBySlot: { 1: 'r1', 2: 'r2', 3: 'r3', 4: 'r4' },
      }],
      discs: [1, 2, 3, 4].map(partition => ({ id: `r${partition}`, partition, setId: 'zzz_wiki_1001' })),
      history: {
        robin: {
          agentId: 'robin',
          agentName: '知更鸟',
          ownerId: 'default',
          sourceType: 'account-snapshot',
          sourceKind: 'packet-capture',
          uid: null,
          completeness: 'full',
          lastImportedAt: '2026-12-11T10:00:00.000Z',
          snapshot: {
            agentLevel: 60,
            coreSkillLevel: 6,
            cinemaLevel: 0,
            skillLevels: { special: 12 },
            wEngine: { id: 'zzz_wiki_2333', name: '星韵流彩', level: 60, modificationLevel: 2 },
            selectedLoadoutId: 'snapshot-loadout:default:robin',
            driveDiscCount: 4,
          },
        },
      },
    }

    // Legacy persisted state with stale manualKeys (and even stale enka.owners) for an unchecked W-Engine.
    const staleInput: any = {
      selectedBuffIds: [],
      addedBuffs: [],
      runtimeInputs: {},
      buffPickerState: {
        origin: 'adminDefault',
        manualKeys: [`enabled:${engineBuffId}`, `engine:${engineBuffId}`],
        teammateSlots: [{ teammateId: 'robin', cinemaLevel: 0 }, null],
        enka: {
          version: 1,
          ownerId: 'default',
          uid: '',
          owners: { [`enabled:${engineBuffId}`]: 'robin' },
          applied: { [`enabled:${engineBuffId}`]: false },
          overrides: { [`enabled:${engineBuffId}`]: false },
        },
      },
    }
    const selected = syncEnkaTeammates(staleInput, source, meta, 'sunbringer', { kind: 'select', slotIndex: 0 }).payload
    expect(selected.selectedBuffIds).toContain(engineBuffId)
    expect(selected.selectedBuffIds).toContain('teammateDriveDisc4pc:zzz_wiki_1001')
    expect(selected.addedBuffs).toContainEqual(expect.objectContaining({ id: engineBuffId, wEngineModificationLevel: 2 }))
    expect(selected.buffPickerState.manualKeys ?? []).not.toContain(`enabled:${engineBuffId}`)

    // Manually unchecking while Robin stays active is preserved across refresh.
    const unchecked = copy(selected)
    recordEnkaTeammateEdit(unchecked.buffPickerState, `enabled:${engineBuffId}`, false)
    unchecked.selectedBuffIds = unchecked.selectedBuffIds.filter((id: string) => id !== engineBuffId)
    unchecked.addedBuffs = unchecked.addedBuffs.filter((item: any) => item.id !== engineBuffId)
    const refreshed = syncEnkaTeammates(unchecked, source, meta, 'sunbringer', { kind: 'refresh' }).payload
    expect(refreshed.selectedBuffIds).not.toContain(engineBuffId)
    expect(refreshed.selectedBuffIds).toContain('teammateDriveDisc4pc:zzz_wiki_1001')

    // Pre-selected W-Engine refinement is preserved when selecting Robin while it is already checked.
    const preselected: any = {
      selectedBuffIds: [engineBuffId],
      addedBuffs: [{ id: engineBuffId, sourceCategory: 'wEngine', sourceKind: 'wEngineTeam', wEngineModificationLevel: 5 }],
      runtimeInputs: {},
      buffPickerState: {
        origin: 'adminDefault',
        manualKeys: [`enabled:${engineBuffId}`, `engine:${engineBuffId}`],
        teammateSlots: [{ teammateId: 'robin', cinemaLevel: 0 }, null],
      },
    }
    const kept = syncEnkaTeammates(preselected, source, meta, 'sunbringer', { kind: 'select', slotIndex: 0 }).payload
    expect(kept.selectedBuffIds).toContain(engineBuffId)
    expect(kept.addedBuffs).toContainEqual(expect.objectContaining({ id: engineBuffId, wEngineModificationLevel: 5 }))
  })

  it('keeps imported Zhao Cohesion order-independent across Yixuan+Zhao/Nicole orders, refresh, removal, and manual opt-out', () => {
    const importedSources: TeammateSources = {
      ownerId: 'default',
      uid: '10001',
      history: {
        zhao: {
          agentId: 'zhao',
          uid: '10001',
          completeness: 'full',
          snapshot: { coreSkillLevel: 6, cinemaLevel: 0 },
        },
        nicole: {
          agentId: 'nicole',
          uid: '10001',
          completeness: 'full',
          snapshot: { coreSkillLevel: 6, cinemaLevel: 0 },
        },
      },
      configs: {},
      loadouts: [],
      discs: [],
    }
    const zhaoCohesionId = 'zhao.additional.cohesion'
    const zhaoCoreId = 'buff_7a09645b2f'

    // 1. Yixuan + imported Zhao alone -> Cohesion OFF
    const soloZhao = syncEnkaTeammates({
      selectedBuffIds: [zhaoCoreId],
      addedBuffs: [],
      runtimeInputs: {},
      buffPickerState: { origin: 'adminDefault', teammateSlots: [{ teammateId: 'zhao', cinemaLevel: 0 }, null] },
    }, importedSources, meta, 'yixuan', { kind: 'select', slotIndex: 0 }).payload
    expect(soloZhao.selectedBuffIds).toContain(zhaoCoreId)
    expect(soloZhao.selectedBuffIds).not.toContain(zhaoCohesionId)

    // 2. Order A: add Support Nicole after imported Zhao -> Cohesion turns ON and stays ON across refresh
    const orderA = syncEnkaTeammates({
      ...copy(soloZhao),
      buffPickerState: {
        ...copy(soloZhao.buffPickerState),
        teammateSlots: [{ teammateId: 'zhao', cinemaLevel: 0 }, { teammateId: 'nicole', cinemaLevel: 0 }],
      },
    }, importedSources, meta, 'yixuan', { kind: 'select', slotIndex: 1 }).payload
    expect(orderA.selectedBuffIds).toContain(zhaoCohesionId)
    const orderARefreshed = syncEnkaTeammates(copy(orderA), importedSources, meta, 'yixuan', { kind: 'refresh' }).payload
    expect(orderARefreshed.selectedBuffIds).toContain(zhaoCohesionId)

    // 3. Order B: Nicole first, then imported Zhao -> Cohesion turns ON and stays ON across refresh
    const orderB = syncEnkaTeammates({
      selectedBuffIds: ['nicole.core_def_reduction', zhaoCoreId, zhaoCohesionId],
      addedBuffs: [],
      runtimeInputs: {},
      buffPickerState: {
        origin: 'adminDefault',
        teammateSlots: [{ teammateId: 'nicole', cinemaLevel: 0 }, { teammateId: 'zhao', cinemaLevel: 0 }],
      },
    }, importedSources, meta, 'yixuan', { kind: 'select', slotIndex: 1 }).payload
    expect(orderB.selectedBuffIds).toContain(zhaoCohesionId)
    const orderBRefreshed = syncEnkaTeammates(copy(orderB), importedSources, meta, 'yixuan', { kind: 'refresh' }).payload
    expect(orderBRefreshed.selectedBuffIds).toContain(zhaoCohesionId)

    // 4. Remove Nicole -> Cohesion turns OFF automatically
    const afterRemoveNicole = syncEnkaTeammates({
      ...copy(orderBRefreshed),
      selectedBuffIds: orderBRefreshed.selectedBuffIds.filter((id: string) => id !== 'nicole.core_def_reduction'),
      buffPickerState: {
        ...copy(orderBRefreshed.buffPickerState),
        teammateSlots: [null, { teammateId: 'zhao', cinemaLevel: 0 }],
      },
    }, importedSources, meta, 'yixuan', { kind: 'select', slotIndex: 0 }).payload
    expect(afterRemoveNicole.selectedBuffIds).not.toContain(zhaoCohesionId)

    // 5. Manual opt-out is preserved across refresh while Nicole remains
    const manualOff = copy(orderARefreshed)
    recordEnkaTeammateEdit(manualOff.buffPickerState, `enabled:${zhaoCohesionId}`, false)
    manualOff.selectedBuffIds = manualOff.selectedBuffIds.filter((id: string) => id !== zhaoCohesionId)
    const manualOffRefreshed = syncEnkaTeammates(manualOff, importedSources, meta, 'yixuan', { kind: 'refresh' }).payload
    expect(manualOffRefreshed.selectedBuffIds).not.toContain(zhaoCohesionId)
  })

  it('syncs Phase 4B Soukaku (formula core) and Pan Yinhu (derived core + C6 modifier + C1 follow) while preserving manual source values and coverage', () => {
    const importedSources: TeammateSources = {
      ownerId: 'phase4b-owner',
      uid: '99887766',
      history: {
        soukaku: {
          agentId: 'soukaku',
          agentName: '苍角',
          uid: '99887766',
          completeness: 'full',
          snapshot: { agentLevel: 60, coreSkillLevel: 6, cinemaLevel: 4, wEngine: null, selectedLoadoutId: '' },
        },
        pan_yinhu: {
          agentId: 'pan_yinhu',
          agentName: '潘引壶',
          uid: '99887766',
          completeness: 'full',
          snapshot: { agentLevel: 60, coreSkillLevel: 6, cinemaLevel: 6, wEngine: null, selectedLoadoutId: '' },
        },
      },
      configs: {},
      loadouts: [],
      discs: [],
    }
    const initial = {
      selectedBuffIds: [],
      addedBuffs: [],
      runtimeInputs: {
        'soukaku.core_fly_the_flag_atk': { effects: { soukaku_core_fly_the_flag_atk: { sourceValue: 2499, coverage: 1 } } },
        'pan_yinhu.core_open_meridians_sheer_force': { effects: { pan_yinhu_core_sheer_force: { sourceValue: 2800, coverage: 1 } } },
      },
      buffPickerState: {
        origin: 'adminDefault',
        teammateSlots: [{ teammateId: 'soukaku', cinemaLevel: 4 }, { teammateId: 'pan_yinhu', cinemaLevel: 6 }],
      },
    }
    const { payload, notices } = syncEnkaTeammates(initial, importedSources, meta, 'yixuan', { kind: 'resync' })
    expect(payload.selectedBuffIds).toContain('soukaku.core_fly_the_flag_atk')
    expect(payload.selectedBuffIds).toContain('soukaku.cinema_4.fly_the_flag_ice_res_reduction')
    expect(payload.selectedBuffIds).toContain('pan_yinhu.core_open_meridians_sheer_force')
    expect(payload.selectedBuffIds).toContain('pan_yinhu.cinema_6_open_meridians_amplify')
    expect(notices.some(text => text.includes('苍角初始攻击力') && text.includes('请核对'))).toBe(true)
    expect(notices.some(text => text.includes('潘引壶初始攻击力') && text.includes('请核对'))).toBe(true)
    expect(payload.runtimeInputs['soukaku.core_fly_the_flag_atk'].effects.soukaku_core_fly_the_flag_atk.sourceValue).toBe(2499)
    expect(payload.runtimeInputs['pan_yinhu.core_open_meridians_sheer_force'].effects.pan_yinhu_core_sheer_force.sourceValue).toBe(2800)
  })
})


describe('Enka teammate sync with Phase 4C Qianxia/Youye linked buffs', () => {
  it('keeps manual sourceValue for linked Qianxia/Youye formula cores and selects correct buff IDs', () => {
    const importedSources: TeammateSources = {
      ownerId: 'phase4c-owner',
      uid: '77889900',
      history: {
        qianxia: {
          agentId: 'qianxia',
          agentName: '千夏',
          uid: '77889900',
          completeness: 'full',
          snapshot: { agentLevel: 60, coreSkillLevel: 6, cinemaLevel: 2, wEngine: null, selectedLoadoutId: '' },
        },
        youye: {
          agentId: 'youye',
          agentName: '浮波柚叶',
          uid: '77889900',
          completeness: 'full',
          snapshot: { agentLevel: 60, coreSkillLevel: 6, cinemaLevel: 1, wEngine: null, selectedLoadoutId: '' },
        },
      },
      configs: {},
      loadouts: [],
      discs: [],
    }
    const initial = {
      selectedBuffIds: [],
      addedBuffs: [],
      runtimeInputs: {
        buff_j8kf2r9m4q: { effects: { effect_d4n8q2lm: { sourceValue: 3499, sourceManual: true, coverage: 1 } } },
        buff_883a921c63: { effects: { effect_105516c8a1: { sourceValue: 2999, sourceManual: true, coverage: 1 }, effect_68de5894c8: { coverage: 1 } } },
      },
      buffPickerState: {
        origin: 'adminDefault',
        teammateSlots: [{ teammateId: 'qianxia', cinemaLevel: 2 }, { teammateId: 'youye', cinemaLevel: 1 }],
      },
    }
    const { payload } = syncEnkaTeammates(initial, importedSources, meta, 'zhu_yuan', { kind: 'resync' })
    expect(payload.selectedBuffIds).toContain('buff_j8kf2r9m4q')
    expect(payload.selectedBuffIds).toContain('qianxia.cinema_2.aether_curtain_atk_pct')
    expect(payload.selectedBuffIds).toContain('buff_883a921c63')
    expect(payload.selectedBuffIds).toContain('youye.cinema_1.amplify_additional_ability')
    const qRt = payload.runtimeInputs.buff_j8kf2r9m4q?.effects?.effect_d4n8q2lm
      ?? Object.values(payload.runtimeInputs.buff_j8kf2r9m4q?.effects ?? {}).find((v: any) => v?.sourceValue === 3499) as any
    expect(qRt?.sourceValue).toBe(3499)
    const yRt = payload.runtimeInputs.buff_883a921c63?.effects?.effect_105516c8a1
      ?? Object.values(payload.runtimeInputs.buff_883a921c63?.effects ?? {}).find((v: any) => v?.sourceValue === 2999) as any
    expect(yRt?.sourceValue).toBe(2999)
  })
})
