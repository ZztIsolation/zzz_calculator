import { localizedText, runtimeParameterDefinitions, runtimeSourceGroups } from '@core/shared-combat.js'
import { teammateBuffCandidates, teammateDriveDiscBuffCandidates, teamWEngineBuffCandidates } from './combatBuffs'
import { createTeammateMerge } from '@/calculation/teammateOverrides'
import { importedBuffEligibility, teammateRequirementsMet, teamSpecialtiesForSlots, teammateCinemaLevel,
  teammateOwnerId } from '@/calculation/teammateSelection'
import { followsTeammateImports, type BuffPickerState, type TeammateSyncOperation } from '@/calculation/teammateState'
import { importedTeamEngines, selectedDiscs, teammateSource, type TeammateSources, type TeammateSlotIssue } from './teammateSources'

export type { EnkaTeammateState, TeammateSyncOperation } from '@/calculation/teammateState'
export { recordEnkaTeammateEdit, sameTeammateValue } from '@/calculation/teammateOverrides'
export { hasImportedTeammateHistory, teammateImportStatus, teammateLoadoutOptions, teammateRecordSourceLabel,
  type TeammateSources, type TeammateSlotIssue } from './teammateSources'

export type TeammateSyncSummary = {
  /** Keyed by buff id (wEngine:<id>.team or teammateDriveDisc4pc:<setId>) -> owning teammate name */
  equipmentOwnerNames: Record<string, string>
  /** Actionable per-slot issues (never populated for normal manual unimported slots) */
  slotIssues: Record<number, TeammateSlotIssue[]>
  /** Auto-resolution notes (dedupe higher refine, duplicate 4pc set, same as main agent W-Engine) */
  autoNotes: string[]
}

function automaticBuff(buff: any, snapshot: any) {
  const { ability, modeled, confirmAdditional, confirmCore, selectable } = importedBuffEligibility(buff, snapshot.coreSkillLevel)
  const notices: string[] = []
  if (!modeled) notices.push('目录没有可计算效果')
  if (ability === 'potential') notices.push('潜能默认按满级启用，请按实际潜能等级核对')
  if (confirmAdditional) notices.push('额外能力的队伍触发条件需手动确认')
  if (confirmCore) notices.push('当前核心等级不能由目录的固定满级效果确定，请手动核对')
  for (const group of runtimeSourceGroups(buff)) {
    notices.push(`${localizedText(group.label) || '效果参数'}无法从导入资料自动确定；沿用默认值或手动值，请核对`)
  }
  for (const definition of runtimeParameterDefinitions(buff)) notices.push(`${localizedText(definition.label) || definition.id}需要手动核对`)
  return { selectable, needsConfirmation: modeled && (confirmAdditional || confirmCore), confirmCore, notices }
}

// 影画、增益和装备共用同一批可用队友，保留槽位顺序与不完整资料提示。
function resolveTeamSlots(picker: BuffPickerState, sources: TeammateSources, operation: TeammateSyncOperation,
  agentId: string, characterBuffs: any[]) {
  const adopt = followsTeammateImports(picker) || operation.kind === 'resync' || operation.kind === 'select'
  return picker.teammateSlots.flatMap((slot, slotIndex) => {
    if (!slot) return []
    const owner = slot.teammateId
    const source = teammateSource(sources, owner)
    const buffs = characterBuffs.filter(buff => teammateOwnerId(buff) === owner)
    const unavailable = owner === agentId || !buffs.length
    const eligible = adopt && !unavailable && source?.status === 'imported'
    const snapshot = eligible ? source.record.snapshot ?? {} : null
    const skipped = !adopt || eligible ? null : unavailable ? 'unavailable' : 'incomplete'
    return [{ slot, slotIndex, owner, buffs, partial: source?.status === 'partial', skipped, snapshot }]
  })
}

export function syncEnkaTeammates(input: any, sources: TeammateSources, meta: any, agentId: string,
  operation: TeammateSyncOperation = { kind: 'refresh' }, currentWEngineId = '') {
  const ownEngineBuffId = `wEngine:${currentWEngineId}.team`
  const characterBuffs = teammateBuffCandidates(meta)
  const setBuffs = teammateDriveDiscBuffCandidates(meta?.driveDiscSets ?? [])
  const byId = new Map([...characterBuffs, ...teamWEngineBuffCandidates(meta, '', input.addedBuffs ?? []), ...setBuffs].map(buff => [buff.id, buff]))
  const merge = createTeammateMerge(input, {
    ownerId: sources.ownerId, uid: sources.uid,
    isAccountSnapshot: owner => Boolean(teammateSource(sources, owner)?.accountSnapshot),
  }, operation, characterBuffs, byId, ownEngineBuffId)
  const { picker } = merge
  const slots = resolveTeamSlots(picker, sources, operation, agentId, characterBuffs)
  const engines = importedTeamEngines(slots)
  const notices: string[] = []
  const equipmentOwnerNames: Record<string, string> = {}
  const slotIssues: Record<number, TeammateSlotIssue[]> = {}
  const autoNotes: string[] = []
  const ownerDisplayName = (ownerId: string) =>
    localizedText(characterBuffs.find(buff => teammateOwnerId(buff) === ownerId)?.ownerName) || '队友'
  const pushSlotIssue = (slotIndex: number, issue: TeammateSlotIssue) => {
    slotIssues[slotIndex] ??= []
    if (!slotIssues[slotIndex]!.some(existing => existing.code === issue.code
      && existing.text === issue.text && existing.buffId === issue.buffId)) {
      slotIssues[slotIndex]!.push(issue)
    }
  }
  const mainAgentSpecialty = String((meta?.agents ?? []).find((item: any) => item?.id === agentId)?.specialty ?? '').trim()
  const teamSpecialties = teamSpecialtiesForSlots(mainAgentSpecialty, picker.teammateSlots, meta, characterBuffs)
  for (const { slot, slotIndex, owner, buffs, partial, skipped, snapshot } of slots) {
    const name = ownerDisplayName(owner)
    if (partial) {
      pushSlotIssue(slotIndex, { code: 'incomplete_import', text: '导入资料不完整，相关增益与装备需手动核对' })
    }
    if (skipped === 'unavailable') notices.push('队友已不在可用目录中，自动效果已清理')
    if (skipped === 'incomplete') notices.push(`${name}：暂无完整导入资料，仅保留手动设置`)
    if (!snapshot) continue
    const cinema = merge.beginImportedSlot(slotIndex, snapshot.cinemaLevel)
    for (const buff of buffs) {
      const level = teammateCinemaLevel(buff)
      const auto = automaticBuff(buff, snapshot)
      const eligible = teammateRequirementsMet(buff, teamSpecialties, cinema)
      const { keptForReview } = merge.putCharacterBuff(slotIndex, buff, { eligible, selectable: auto.selectable,
        needsConfirmation: auto.needsConfirmation, gated: level !== null })
      if (keptForReview) pushSlotIssue(slotIndex, {
        code: 'retained_buff', buffId: buff.id,
        text: auto.confirmCore ? '已保留原核心被动，效果按满级计算，请核对等级。' : '已保留原额外能力，请核对队伍触发条件。',
      })
      if (level === null || level <= cinema) notices.push(...auto.notices.map(text => `${name} · ${localizedText(buff.source) || buff.id}：${text}`))
    }
    const engine = snapshot.wEngine
    const engineId = engine ? `wEngine:${engine.id}.team` : ''
    if (engineId && engineId === ownEngineBuffId) {
      const msg = `${name}与当前角色携带相同音擎，团队效果沿用自身音擎配置`
      notices.push(msg)
      autoNotes.push(msg)
    } else if (engines.get(engineId)?.owner === owner) {
      const level = merge.engineLevel(owner, engineId, engine.modificationLevel)
      const buff = teamWEngineBuffCandidates(meta, '', [{ id: engineId, sourceKind: 'wEngineTeam', wEngineModificationLevel: level }]).find(item => item.id === engineId)
      if (buff) {
        merge.putEngine(owner, buff, importedBuffEligibility(buff, snapshot.coreSkillLevel).selectable, engine.modificationLevel)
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
      if (merge.hasBuff(buff.id)) {
        const dupMsg = `两位队友均携带「${localizedText(buff.name) || buff.setId}」，重名四件套仅计算一次（采用队友一）`
        notices.push('重复团队效果仅计算一次，四件套采用队友一的配置')
        autoNotes.push(dupMsg)
        continue
      }
      const auto = automaticBuff(buff, snapshot)
      merge.putBuff(owner, buff, auto.selectable)
      equipmentOwnerNames[buff.id] = name
      notices.push(...auto.notices.map(text => `${name}的四件套：${text}`))
    }
  }
  const { payload, automaticOwners } = merge.finish()
  for (const [id, owner] of automaticOwners) {
    if (!equipmentOwnerNames[id] && (id.startsWith('wEngine:') || id.startsWith('teammateDriveDisc4pc:'))) {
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
