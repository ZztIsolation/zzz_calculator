import { accountSnapshotImportHistoryForOwner, mergeTeammateImportHistories } from "@core/account-import/index.js"
import { enkaImportHistoryForOwner } from "@core/enka-import/import-plan.js"
import { loadUserDriveDiscStore } from "@runtime/local-store.js"
import { labelOf } from "@/utils/format"

export type SyncedAgentSummaryItem = {
  agentId: string
  agentName: string
  sourceType: "enka" | "account-snapshot"
  completeness: "full" | "partial"
  teammateOnly: boolean
  lastImportedAt: string | null
  uid: string | null
  snapshot: Record<string, any>
}

export type MergedAccountSyncSummary = {
  ownerId: string
  agents: SyncedAgentSummaryItem[]
  playableCount: number
  teammateOnlyCount: number
}

export async function readMergedAccountSyncSummary(options: {
  ownerId?: string | null
  displayAgents?: any[]
  knownAgents?: any[]
} = {}): Promise<MergedAccountSyncSummary> {
  const store = await loadUserDriveDiscStore()
  const ownerId = String(options.ownerId || store?.currentOwnerId || "default")
  const enkaHistory = enkaImportHistoryForOwner(store, ownerId)
  const snapshotHistory = accountSnapshotImportHistoryForOwner(store, ownerId)
  const merged = mergeTeammateImportHistories(enkaHistory?.byAgent, snapshotHistory?.byAgent)

  const playableIds = new Set(
    (options.displayAgents ?? [])
      .map((agent: any) => String(agent?.id ?? "").trim())
      .filter(Boolean),
  )
  const knownById = new Map<string, any>()
  for (const item of [...(options.knownAgents ?? []), ...(options.displayAgents ?? [])]) {
    const id = String(item?.id ?? "").trim()
    if (id && !knownById.has(id)) {
      knownById.set(id, item)
    }
  }

  const agents: SyncedAgentSummaryItem[] = Object.entries(merged)
    .map(([keyId, rawRecord]: [string, any]) => {
      if (!rawRecord || typeof rawRecord !== "object") return null
      const agentId = String(rawRecord.agentId ?? keyId ?? "").trim()
      if (!agentId) return null
      const known = knownById.get(agentId)
      const agentName = String(rawRecord.agentName || (known ? labelOf(known) : agentId)).trim() || agentId
      const isPlayable = playableIds.size > 0 ? playableIds.has(agentId) : !Boolean(rawRecord.teammateOnly)
      const teammateOnly = Boolean(rawRecord.teammateOnly) || !isPlayable
      return {
        agentId,
        agentName,
        sourceType: rawRecord.sourceType === "account-snapshot" ? "account-snapshot" : "enka",
        completeness: rawRecord.completeness === "partial" ? "partial" : "full",
        teammateOnly,
        lastImportedAt: rawRecord.lastImportedAt ? String(rawRecord.lastImportedAt) : null,
        uid: rawRecord.uid ? String(rawRecord.uid) : null,
        snapshot: rawRecord.snapshot && typeof rawRecord.snapshot === "object" ? rawRecord.snapshot : {},
      } satisfies SyncedAgentSummaryItem
    })
    .filter((item): item is SyncedAgentSummaryItem => Boolean(item))
    .sort((left, right) => {
      const leftPartial = left.completeness === "partial"
      const rightPartial = right.completeness === "partial"
      if (leftPartial !== rightPartial) return leftPartial ? 1 : -1
      if (left.teammateOnly !== right.teammateOnly) return left.teammateOnly ? 1 : -1
      const leftTime = Date.parse(String(left.lastImportedAt ?? "")) || 0
      const rightTime = Date.parse(String(right.lastImportedAt ?? "")) || 0
      if (leftTime !== rightTime) return rightTime - leftTime
      return left.agentName.localeCompare(right.agentName, "zh-CN")
    })

  const playableCount = agents.filter(item => !item.teammateOnly).length
  const teammateOnlyCount = agents.filter(item => item.teammateOnly).length

  return {
    ownerId,
    agents,
    playableCount,
    teammateOnlyCount,
  }
}
