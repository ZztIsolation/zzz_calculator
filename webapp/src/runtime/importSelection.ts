import type { Ref } from "vue"

type FrozenImportContext = {
  uid: string
  ownerId: string
  generation: number
  agentIds: string[]
  isRebind: boolean
  previousUid: string
}

export function previewSelection(input: FrozenImportContext): FrozenImportContext {
  return {
    uid: String(input.uid),
    ownerId: String(input.ownerId),
    generation: Number(input.generation),
    agentIds: [...(input.agentIds ?? [])].map(String),
    isRebind: Boolean(input.isRebind),
    previousUid: String(input.previousUid ?? ""),
  }
}

interface SelectionState {
  loadedUid: Readonly<Ref<string>>
  loadedOwnerId: Readonly<Ref<string>>
  loadedIsRebind: Readonly<Ref<boolean>>
  loadedPreviousUid: Readonly<Ref<string>>
  uid: Readonly<Ref<string>>
  ownerId: Readonly<Ref<string>>
  rebindMode: Readonly<Ref<boolean>>
  selectedIds: Readonly<Ref<string[]>>
  binding: Readonly<Ref<{ uid?: string } | null>>
  accountStore: { currentOwnerId: string | null }
  generation: () => number
}

export function importSelection({
  loadedUid, loadedOwnerId, loadedIsRebind, loadedPreviousUid,
  uid, ownerId, rebindMode, binding, accountStore, selectedIds, generation,
}: SelectionState) {
  function frozenImportContext(agents: readonly { agentId: string | number }[]): FrozenImportContext {
    return {
      uid: loadedUid.value,
      ownerId: loadedOwnerId.value,
      generation: generation(),
      agentIds: agents.map(agent => String(agent.agentId)),
      isRebind: loadedIsRebind.value,
      previousUid: loadedPreviousUid.value,
    }
  }

  function selectionMatchesSnapshot(snapshot: FrozenImportContext): boolean {
    if (generation() !== snapshot.generation) return false
    if (loadedUid.value !== snapshot.uid || uid.value.trim() !== snapshot.uid) return false
    if (loadedOwnerId.value !== snapshot.ownerId || ownerId.value !== snapshot.ownerId || accountStore.currentOwnerId !== snapshot.ownerId) return false
    if (loadedIsRebind.value !== snapshot.isRebind || rebindMode.value !== snapshot.isRebind) return false
    if (snapshot.isRebind && (loadedPreviousUid.value !== snapshot.previousUid
      || String(binding.value?.uid ?? "") !== snapshot.previousUid)) return false
    const currentIds = selectedIds.value
    return currentIds.length === snapshot.agentIds.length
      && snapshot.agentIds.every(agentId => currentIds.includes(agentId))
  }

  function planMatchesSnapshot(plan: { uid: string; ownerId: string; kind?: string; previousUid?: string } | null, snapshot: FrozenImportContext): boolean {
    return selectionMatchesSnapshot(snapshot)
      && String(plan?.uid ?? "") === snapshot.uid
      && String(plan?.ownerId ?? "") === snapshot.ownerId
      && Boolean(plan?.kind === "enka-rebind") === snapshot.isRebind
      && (!snapshot.isRebind || String(plan?.previousUid ?? "") === snapshot.previousUid)
  }

  return { frozenImportContext, selectionMatchesSnapshot, planMatchesSnapshot }
}
