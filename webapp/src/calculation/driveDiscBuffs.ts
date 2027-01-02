import { clone } from "@/calculation/configValues"
import { effectRules } from "@core/shared-combat.js"

function driveDiscSetById(catalog: any, setId: string) {
  if (!setId) {
    return null
  }
  const map = catalog?.driveDiscSetsMap
  if (map && typeof map.get === "function") {
    return map.get(setId) ?? null
  }
  return (catalog?.driveDiscSets ?? []).find((set: any) => set?.id === setId) ?? null
}

function legacyDriveDiscFourPieceBuff(fourPiece: any) {
  if (!fourPiece || fourPiece.selfBuff || !effectRules(fourPiece).length) {
    return null
  }
  return {
    scope: "inCombat",
    condition: fourPiece.condition ?? null,
    durationSeconds: fourPiece.durationSeconds ?? null,
    cooldownSeconds: fourPiece.cooldownSeconds ?? null,
    appliesToOutOfCombatPanel: false,
    ...(fourPiece.coverage ? { coverage: fourPiece.coverage } : {}),
    effects: effectRules(fourPiece),
  }
}

function driveDiscFourPieceSelfBuff(set: any) {
  const fourPiece = set?.fourPiece
  const buff = fourPiece?.selfBuff ?? legacyDriveDiscFourPieceBuff(fourPiece)
  return effectRules(buff).length ? { ...buff, scope: "inCombat" } : null
}

function driveDiscFourPieceTeamBuff(set: any) {
  const buff = set?.fourPiece?.teamBuff ?? null
  return effectRules(buff).length ? { ...buff, scope: "inCombat" } : null
}

export function activeDriveDisc4pcBuffIds(catalog: any, driveDiscs: any[] = []) {
  const counts = new Map<string, number>()
  for (const disc of driveDiscs ?? []) {
    const setId = String(disc?.setId ?? "")
    if (setId) {
      counts.set(setId, (counts.get(setId) ?? 0) + 1)
    }
  }
  const ids: string[] = []
  for (const [setId, count] of counts.entries()) {
    if (count < 4) {
      continue
    }
    const set = driveDiscSetById(catalog, setId)
    if (driveDiscFourPieceSelfBuff(set)) {
      ids.push(`driveDisc4pc:${setId}.self`)
    }
    if (driveDiscFourPieceTeamBuff(set)) {
      ids.push(`driveDisc4pc:${setId}.team`)
    }
  }
  return ids
}

export function activeDriveDisc4pcRuntimeInputs(catalog: any, driveDiscs: any[] = [], settings: any = {}) {
  if (settings?.fourPieceBuffMode !== "manual") {
    return {}
  }
  const source = settings?.fourPieceBuffRuntimeInputs
  if (!source || typeof source !== "object" || Array.isArray(source)) {
    return {}
  }
  return Object.fromEntries(
    activeDriveDisc4pcBuffIds(catalog, driveDiscs)
      .map(id => [id, source[id]] as [string, any])
      .filter(([, runtime]) => runtime && typeof runtime === "object" && !Array.isArray(runtime))
      .map(([id, runtime]) => [id, clone(runtime)]),
  )
}
