import {
  defaultRuntimeForBuff,
  effectRuleId,
  effectRules,
  normalizeRuntimeForBuff,
} from "@core/shared-combat.js"

function hasOwn(obj: unknown, key: string): boolean {
  return Boolean(obj && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, key))
}

export function normalizeFourPieceRuntimeForBuff(buff: any, runtime: any) {
  const input = runtime && typeof runtime === "object" ? runtime : {}
  const normalized = normalizeRuntimeForBuff(buff, input)
  if (!normalized.effects || typeof normalized.effects !== "object") {
    normalized.effects = {}
  }
  for (const rule of effectRules(buff)) {
    const id = effectRuleId(rule)
    const configured = input.effects?.[id] ?? (hasOwn(input, id) ? input[id] : undefined)
    normalized.effects[id] = {
      ...(normalized.effects?.[id] ?? {}),
      enabled: configured?.enabled !== false,
    }
  }
  return normalized
}

export function fourPieceBuffEntriesForSet(set: any): any[] {
  if (!set?.id || !set?.fourPiece) return []
  const fourPiece = set.fourPiece
  const entries: any[] = []
  const selfBuff = fourPiece.selfBuff
    ?? (Array.isArray(fourPiece.effects) && fourPiece.effects.length ? fourPiece : null)
  if (selfBuff && effectRules(selfBuff).length > 0) {
    entries.push({
      ...selfBuff,
      id: `driveDisc4pc:${set.id}.self`,
      setId: set.id,
      setName: set.name,
      part: "self",
      sourceType: "driveDisc4pc",
      description: selfBuff.description ?? fourPiece.effectText ?? fourPiece.description,
    })
  }
  const teamBuff = fourPiece.teamBuff ?? null
  if (teamBuff && effectRules(teamBuff).length > 0) {
    entries.push({
      ...teamBuff,
      id: `driveDisc4pc:${set.id}.team`,
      setId: set.id,
      setName: set.name,
      part: "team",
      sourceType: "driveDisc4pcTeam",
      description: teamBuff.description ?? fourPiece.effectText ?? fourPiece.description,
    })
  }
  return entries
}

export function defaultFourPieceRuntimeInputsForSet(set: any): Record<string, any> {
  const result: Record<string, any> = {}
  for (const entry of fourPieceBuffEntriesForSet(set)) {
    result[entry.id] = normalizeFourPieceRuntimeForBuff(entry, defaultRuntimeForBuff(entry))
  }
  return result
}
