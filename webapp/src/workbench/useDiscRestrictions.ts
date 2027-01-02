import type { WorkbenchContext } from "./workbenchContext"
import { computed, onBeforeUnmount, readonly, ref, shallowRef, watch, type Ref } from "vue"
import { driveDiscUsageStateForAgent } from "@core/inventory-model.js"
import type { EquippedDisc } from "@/types/calculation"

export type RestrictionAction = { ownerId: string; agentId: string } & (
  | { kind: "reservation"; discIds: string[]; lock: boolean }
  | { kind: "exclusion"; discIds: [string]; excluded: boolean }
)

interface Conflict {
  kind?: string
  discId: string
  requestedAgentId?: string
  currentAgentId?: string
}

export interface InventoryDisc extends EquippedDisc {
  ownerId?: string
  id: string
  reservedForAgentId?: string | null
  excludedForAgentIds?: string[]
}

// 单盘、整套和冲突确认共用一次账号与角色检查。临时榜只允许查看。
export function useDiscRestrictions(
  context: WorkbenchContext,
  selectedDiscs: Readonly<Ref<EquippedDisc[]>>,
  onApplied: (action: RestrictionAction) => void,
  onError: (message: string) => void,
) {
  const {
    accountStore: account, appConfigStore: appConfig, buildStore: build, inventoryStore: inventory,
    optimizerStore: optimizer, isCustomPanelMode, inventoryReady,
  } = context
  const busy = ref(false)
  const pending = shallowRef<RestrictionAction | null>(null)
  const conflicts = ref<Conflict[]>([])
  const provisionalScheme = computed(() => build.discMode === "optimized" && optimizer.resultsAreProvisional)
  const inventoryById = computed(() => new Map<string, InventoryDisc>(
    inventoryReady.value ? inventory.driveDiscs.map((disc: InventoryDisc) => [String(disc.id), disc]) : [],
  ))
  const selected = computed(() => selectedDiscs.value.flatMap(row => {
    const disc = inventoryById.value.get(String(row.id))
    return disc && Number(disc.partition) === Number(row.partition) ? [disc] : []
  }))
  const selectedSchemeCanBeLocked = computed(() => inventoryReady.value
    && !optimizer.resultsAreProvisional && build.discMode === "optimized" && !!build.agentId
    && selected.value.length === 6 && selected.value.every(disc => disc.id)
    && new Set(selected.value.map(disc => disc.id)).size === 6
    && [1, 2, 3, 4, 5, 6].every(slot => selected.value.some(disc => Number(disc.partition) === slot)))
  const selectedSchemeIsLocked = computed(() => selectedSchemeCanBeLocked.value
    && selected.value.every(disc => disc.reservedForAgentId === build.agentId))

  let generation = 0
  function clear() {
    pending.value = null
    conflicts.value = []
  }
  function invalidate() {
    generation++
    clear()
  }
  watch([context.buildScope, isCustomPanelMode], invalidate, { flush: "sync" })
  onBeforeUnmount(invalidate)

  async function apply(action: RestrictionAction, confirmed = false) {
    if (busy.value || !appConfig.driveDiscReservationsUiEnabled || provisionalScheme.value || isCustomPanelMode.value) return
    if (action.kind === "exclusion" && !appConfig.driveDiscExclusionsUiEnabled) return
    const started = generation
    const current = () => started === generation && action.ownerId === account.currentOwnerId
      && action.ownerId === inventory.store?.currentOwnerId && action.agentId === build.agentId
    if (!current() || !inventoryReady.value) {
      clear()
      onError("账号或角色已切换，请重新选择方案后操作")
      return
    }
    busy.value = true
    try {
      const { discIds, agentId, ownerId } = action
      const result = action.kind === "exclusion"
        ? await inventory.excludeDiscs(discIds, agentId, action.excluded, confirmed)
        : await inventory.reserveDiscs(
            discIds, action.lock ? agentId : null,
            confirmed && conflicts.value.some(item => item.kind !== "excluded-current"),
            confirmed && conflicts.value.some(item => item.kind === "excluded-current"),
            { ownerId, expectedReservedForAgentId: !action.lock && discIds.length > 1 ? agentId : undefined },
          )
      if (!current()) return
      if (!result.applied) {
        conflicts.value = result.conflicts ?? []
        pending.value = action
        return
      }
      clear()
      onApplied(action)
    } catch (error) {
      if (current()) onError(error instanceof Error ? error.message : String(error))
    } finally {
      busy.value = false
    }
  }

  function toggleSelectedSchemeReservation() {
    const ownerId = account.currentOwnerId
    if (!ownerId || !selectedSchemeCanBeLocked.value) return
    return apply({
      kind: "reservation", ownerId, agentId: build.agentId, lock: !selectedSchemeIsLocked.value,
      discIds: selected.value.map(disc => String(disc.id)),
    })
  }

  function toggleSchemeDiscReservation(row: EquippedDisc) {
    const disc = inventoryById.value.get(String(row?.id))
    const { agentId } = build
    const ownerId = account.currentOwnerId
    if (!disc?.id || !ownerId || !agentId) return
    return apply({
      kind: "reservation", ownerId, agentId, discIds: [disc.id],
      lock: String(disc.reservedForAgentId ?? "").trim() !== agentId,
    })
  }

  function toggleSchemeDiscExclusion(row: EquippedDisc) {
    const disc = inventoryById.value.get(String(row?.id))
    const { agentId } = build
    const ownerId = account.currentOwnerId
    if (!disc?.id || !ownerId || !agentId) return
    const { state } = driveDiscUsageStateForAgent(disc, agentId)
    if (state === "excluded-by-reservation") return
    return apply({ kind: "exclusion", ownerId, agentId, discIds: [disc.id], excluded: state !== "excluded-explicit" })
  }

  return {
    inventoryById: readonly(inventoryById), provisionalScheme, selectedSchemeCanBeLocked, selectedSchemeIsLocked,
    busy: readonly(busy), pending: readonly(pending), conflicts: readonly(conflicts), clear,
    toggleSelectedSchemeReservation, toggleSchemeDiscReservation, toggleSchemeDiscExclusion,
    confirmSchemeReservationTransfer: () => pending.value && apply(pending.value, true),
  }
}
