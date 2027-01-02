import type { TeammateSlot } from '@/calculation/teammateState'

export type TeammateSources = {
  ownerId: string
  uid: string
  history: Record<string, any>
  configs: Record<string, any>
  loadouts: readonly any[]
  discs: readonly any[]
}
export type TeammateSlotIssue = {
  code: 'invalid_loadout' | 'missing_loadout' | 'partial_discs' | 'incomplete_import' | 'retained_buff'
  buffId?: string
  text: string
  canResetLoadout?: boolean
}

// 资料归属与完整度分开判断。不完整的快照仍属于本账号，但不能自动填入装备。
export function teammateSource(sources: TeammateSources | undefined, agentId: string) {
  const record = sources?.history?.[agentId]
  if (!sources || !record) return null
  const accountSnapshot = record.sourceType === 'account-snapshot'
  if (accountSnapshot) {
    if (record.ownerId && sources.ownerId && String(record.ownerId) !== String(sources.ownerId)) return null
  } else if (!sources.uid || record.uid !== sources.uid) return null
  const status: 'imported' | 'partial' = record.completeness === 'full' ? 'imported' : 'partial'
  return { record, accountSnapshot, status }
}

export function teammateImportStatus(sources: TeammateSources | undefined, agentId: string): 'imported' | 'missing' | 'partial' {
  return teammateSource(sources, agentId)?.status ?? 'missing'
}

export function hasImportedTeammateHistory(sources: TeammateSources | undefined): boolean {
  if (!sources) return false
  if (sources.uid) return true
  return Object.keys(sources.history ?? {}).some(agentId => teammateImportStatus(sources, agentId) === 'imported')
}

export function teammateRecordSourceLabel(sources: TeammateSources | undefined, agentId: string): string {
  const source = teammateSource(sources, agentId)
  if (source?.status !== 'imported') return ''
  if (!source.accountSnapshot) return 'Enka 导入'
  return source.record.sourceKind === 'packet-capture' ? '抓包导入' : '快照导入'
}

export function teammateLoadoutOptions(sources: TeammateSources, teammateId: string) {
  return sources.loadouts.filter(item => item.agentId === teammateId).map(item => ({ label: item.name || item.id, value: item.id }))
}
export function selectedDiscs(
  sources: TeammateSources,
  slot: TeammateSlot,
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

// 先确定重复音擎的归属，再按获选精修生成效果。同精修时保留第一槽。
export function importedTeamEngines(slots: readonly { owner: string; snapshot: { wEngine?: any } | null }[]) {
  const engines = new Map<string, { owner: string, engine: any, count: number }>()
  for (const { owner, snapshot } of slots) {
    const engine = snapshot?.wEngine
    if (!engine || !Number.isInteger(engine.modificationLevel)) continue
    const id = `wEngine:${engine.id}.team`
    const existing = engines.get(id)
    if (!existing) {
      engines.set(id, { owner, engine, count: 1 })
    } else if (engine.modificationLevel > existing.engine.modificationLevel) {
      engines.set(id, { owner, engine, count: existing.count + 1 })
    } else {
      existing.count += 1
    }
  }
  return engines
}
