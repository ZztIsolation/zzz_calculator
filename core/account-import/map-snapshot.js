import {
  normalizeUnknownGameSetId,
  resolveAgentByGameId,
  resolveDriveDiscSetByGameId,
  resolveTeammateByGameId,
  resolveWEngineByGameId,
} from "../game-id-mapping.js"
import { normalizeDriveDiscSetAlias } from "../inventory-model.js"

function displayItems(catalog, displayKey, fallbackKey) {
  const displayed = catalog?.[displayKey]
  if (Array.isArray(displayed)) return displayed
  return Array.isArray(catalog?.[fallbackKey])
    ? catalog[fallbackKey].filter(item => item?.hidden !== true)
    : []
}

function localizedName(item) {
  if (typeof item === "string") return item.trim()
  if (!item || typeof item !== "object") return ""
  return String(item.zhCN ?? item.zhCn ?? item.en ?? "").trim()
}

function itemById(items, id) {
  const target = String(id ?? "").trim()
  if (!target) return null
  return items.find(item => String(item?.id ?? "") === target) ?? null
}

function mapDriveDisc(parsedDisc, { catalogSetsById, gameIdIndex, unknownSetIds, warnings }) {
  let setId = ""
  let setName = parsedDisc.setName || ""
  let canonicalSetName = null
  let gameSetId = parsedDisc.setGameId ?? null
  let unknownSet = false

  if (gameSetId != null) {
    const resolved = resolveDriveDiscSetByGameId(gameIdIndex, gameSetId)
    const catalogSet = resolved ? catalogSetsById.get(resolved.id) : null
    if (resolved && catalogSet) {
      setId = catalogSet.id
      setName = localizedName(catalogSet.name) || resolved.name || setName
      canonicalSetName = catalogSet.name ? { ...catalogSet.name } : resolved.canonicalName
    } else {
      setId = normalizeUnknownGameSetId(gameSetId)
      setName = setName || `套装 #${gameSetId}`
      unknownSet = true
      if (!unknownSetIds.has(gameSetId)) {
        unknownSetIds.add(gameSetId)
        warnings.push(`驱动盘套装 #${gameSetId}（${setName}）当前目录未收录，已保留入库并在目录更新后自动对齐。`)
      }
    }
  } else if (parsedDisc.internalSetId) {
    const catalogSet = catalogSetsById.get(parsedDisc.internalSetId)
    if (catalogSet) {
      setId = catalogSet.id
      setName = localizedName(catalogSet.name) || setName || catalogSet.id
      canonicalSetName = catalogSet.name ? { ...catalogSet.name } : null
    } else {
      setId = parsedDisc.internalSetId
    }
  } else if (setName) {
    const aliased = normalizeDriveDiscSetAlias({ setId: "", setName }, { gameIdIndex })
    setId = aliased.setId || ""
    canonicalSetName = aliased.canonicalSetName ?? null
    if (!setId) {
      unknownSet = true
    }
  }

  return {
    ...parsedDisc,
    setId,
    ...(gameSetId != null ? { gameSetId } : {}),
    setName: setName || setId || "未知套装",
    canonicalSetName,
    unknownSet,
  }
}

export function mapAccountSnapshotToCatalog(parsed, catalog, { gameIdIndex = null } = {}) {
  const index = gameIdIndex ?? catalog?.gameIdIndex ?? null
  const visibleAgents = displayItems(catalog, "displayAgents", "agents")
  const visibleTeammates = (() => {
    const groups = displayItems(catalog, "displayTeammateCombatBuffGroups", "teammateCombatBuffGroups")
    if (groups.length) return groups
    return Array.isArray(catalog?.combatBuffs?.teammates)
      ? catalog.combatBuffs.teammates.filter(item => item?.hidden !== true)
      : []
  })()
  const visibleWEngines = displayItems(catalog, "displayWEngines", "wEngines")
  const visibleSets = displayItems(catalog, "displayDriveDiscSets", "driveDiscSets")
  const catalogSetsById = new Map(visibleSets.map(item => [String(item?.id ?? ""), item]))

  const warnings = [...(parsed?.warnings ?? [])]
  const unknownSetIds = new Set()

  const mappedDriveDiscs = (parsed?.driveDiscs ?? []).map(disc =>
    mapDriveDisc(disc, { catalogSetsById, gameIdIndex: index, unknownSetIds, warnings }),
  )

  const mappedAgents = []
  const skippedAgents = []

  for (const agent of parsed?.agents ?? []) {
    const byAgentGameId = agent.agentGameId != null ? resolveAgentByGameId(index, agent.agentGameId) : null
    const agentInternalId = byAgentGameId?.id ?? agent.internalAgentId
    const calculableAgent = itemById(visibleAgents, agentInternalId)

    const byTeammateGameId = !calculableAgent && agent.agentGameId != null
      ? resolveTeammateByGameId(index, agent.agentGameId)
      : null
    const teammateInternalId = byTeammateGameId?.id ?? byAgentGameId?.id ?? agent.internalAgentId
    const teammateItem = calculableAgent ? null : itemById(visibleTeammates, teammateInternalId)

    const agentItem = calculableAgent ?? teammateItem
    const byGameId = calculableAgent ? byAgentGameId : (byTeammateGameId ?? byAgentGameId)
    const teammateOnly = !calculableAgent && Boolean(teammateItem)

    if (!agentItem) {
      const label = byGameId?.name
        || (agent.agentGameId != null ? `角色 #${agent.agentGameId}` : String(agent.internalAgentId))
      skippedAgents.push({
        gameId: agent.agentGameId,
        id: agentInternalId ?? byTeammateGameId?.id ?? null,
        name: label,
        reason: byGameId ? "Calculator 当前目录未开放" : "Calculator 当前映射未收录",
      })
      continue
    }

    const agentName = localizedName(agentItem.name) || byGameId?.name || agentItem.id

    // Potential level boundary validation against agent.potentialVision (playable agents only)
    let potentialLevel = null
    if (!teammateOnly && agent.potentialLevel != null) {
      const maxPotential = Math.max(0, Math.trunc(Number(agentItem.potentialVision?.maxLevel ?? 0)))
      if (maxPotential <= 0) {
        if (agent.potentialLevel > 0) {
          warnings.push(`${agentName} 当前未实装潜能系统，已忽略潜能等级 ${agent.potentialLevel}。`)
        }
      } else if (agent.potentialLevel > maxPotential) {
        potentialLevel = maxPotential
        warnings.push(`${agentName} 潜能等级 ${agent.potentialLevel} 超出上限 ${maxPotential}，已夹紧为 ${maxPotential}。`)
      } else {
        potentialLevel = agent.potentialLevel
      }
    }

    // W-Engine mapping
    let mappedWEngine = null
    if (agent.wEngine) {
      const engineByGameId = agent.wEngine.wEngineGameId != null
        ? resolveWEngineByGameId(index, agent.wEngine.wEngineGameId)
        : null
      const engineInternalId = engineByGameId?.id ?? agent.wEngine.internalWEngineId
      const engineItem = itemById(visibleWEngines, engineInternalId)
      if (engineItem) {
        const minMod = Number(engineItem.modification?.minLevel ?? 1)
        const maxMod = Number(engineItem.modification?.maxLevel ?? 5)
        const modLevel = agent.wEngine.modificationLevel != null
          ? Math.max(minMod, Math.min(maxMod, agent.wEngine.modificationLevel))
          : null
        mappedWEngine = {
          id: engineItem.id,
          gameId: agent.wEngine.wEngineGameId ?? engineByGameId?.gameId ?? null,
          name: localizedName(engineItem.name) || engineByGameId?.name || engineItem.id,
          level: agent.wEngine.level,
          modificationLevel: modLevel,
        }
      } else {
        const engineLabel = engineByGameId?.name
          || (agent.wEngine.wEngineGameId != null ? `#${agent.wEngine.wEngineGameId}` : String(agent.wEngine.internalWEngineId))
        warnings.push(
          teammateOnly
            ? `${agentName} 的音擎 ${engineLabel} 当前目录未收录，不自动带入团队音擎效果。`
            : `${agentName} 的音擎 ${engineLabel} 当前目录未收录，保留原音擎配置。`,
        )
      }
    }

    mappedAgents.push({
      ...agent,
      agentId: agentItem.id,
      agentName,
      agentGameId: agent.agentGameId ?? byGameId?.gameId ?? null,
      ...(teammateOnly ? { teammateOnly: true } : {}),
      potentialLevel,
      wEngine: mappedWEngine,
    })
  }

  return {
    ...parsed,
    mappedDriveDiscs,
    mappedAgents,
    skippedAgents,
    unknownSetGameIds: [...unknownSetIds],
    warnings,
  }
}
