import { computed, ref, watch, type ComputedRef } from "vue"
import { useDriveDiscPagination, usePersistedPageSize } from "@/utils/driveDiscPagination"
import { classifyCalculatorJson, wrongEntryGuidanceFor } from "@/utils/calculatorJsonClassifier"
import { labelOf, statLabel } from "@/utils/format"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { driveDiscUsageStateForAgent } from "@core/inventory-model.js"
import { isAccountSnapshotPayload } from "@core/account-import/index.js"
import {
  defaultMainStatForSlot,
  defaultMainStatValue,
  DRIVE_DISC_SORT_OPTIONS,
  emptyEditorSubStat,
  explicitExclusionIds,
  findKnownAgent,
  fixedEditorSubStats,
  resolveAgentDisplayName,
  resolveDriveDiscName,
  resolveDriveDiscSet,
  RESTRICTION_STATUS_OPTIONS,
  storedSubStat,
  SUB_STAT_LABELS,
  validateDiscDraftObject,
  type FilterChip,
  type RestrictionConflictMode,
  type SelectOption,
  type SlotTab,
} from "./discsHelpers"

type CatalogName = string | Record<string, string>

interface InventoryDisc {
  id: string
  setId?: string
  setName?: string
  partition?: number
  excludedForAgentIds?: string[]
  reservedForAgentId?: string | null
}

interface ReservationAction {
  kind: "reservation"
  discIds: string[]
  agentId: string | null
  successMessage: string
}

interface ExclusionAction {
  kind?: "exclusion"
  discIds: string[]
  agentId: string
  excluded: boolean
  successMessage?: string
}

type PendingAction = ReservationAction | (ExclusionAction & { kind: "exclusion" })

export interface UseDiscInventoryOptions {
  reservationUiEnabled: ComputedRef<boolean>
  exclusionUiEnabled: ComputedRef<boolean>
  message: {
    success: (text: string) => void
    error: (text: string) => void
    warning: (text: string) => void
  }
}

export function useDiscInventory(options: UseDiscInventoryOptions) {
  const catalogStore = useCatalogStore()
  const inventoryStore = useInventoryStore()
  const { reservationUiEnabled, exclusionUiEnabled, message } = options

  // 仓库每页数量可选（5 / 10 / 20 / 50），默认 5，并记住上次的选择
  const filterResetKey = computed(() => JSON.stringify([
    inventoryStore.search,
    inventoryStore.setFilterIds,
    inventoryStore.mainStatFilter,
    inventoryStore.slotFilter,
    inventoryStore.subStatFilterKeys,
    inventoryStore.subStatFilterMode,
    inventoryStore.subStatMinRolls,
    inventoryStore.sortBy,
    inventoryStore.reservationFilter,
    inventoryStore.restrictionStatusFilter,
    inventoryStore.restrictionAgentFilter,
  ]))
  const { pageSize: discPageSizeSetting, pageSizeOptions: discPageSizeOptions } = usePersistedPageSize("zzz-calculator.webapp.discs.pageSize.v2")
  const { page: discPage, pageSize: discPageSize, pagedItems: pagedDiscs } = useDriveDiscPagination(
    computed(() => inventoryStore.filteredDriveDiscs),
    discPageSizeSetting,
    filterResetKey,
  )

  const selectedDisc = ref<InventoryDisc | null>(null)
  const showDiscEditor = ref(false)
  const discDraft = ref<{
    id?: string
    setName?: string
    canonicalSetName?: CatalogName
    setId?: string
    partition?: number
    rarity?: string
    level?: number
    maxLevel?: number
    mainStat: { stat?: string; value?: number }
    subStats: { stat?: string; rolls?: number | null; value?: number }[]
    locked?: boolean
  }>({ mainStat: {}, subStats: [] })
  const discSaving = ref(false)
  const confirmDelete = ref(false)

  const showDiscReservation = ref(false)
  const reservationDisc = ref<InventoryDisc | null>(null)
  const reservationAgentId = ref("")
  const reservationSaving = ref(false)
  const showReservationConflict = ref(false)
  const reservationConflicts = ref<{ kind?: string }[]>([])
  const pendingReservationAction = ref<PendingAction | null>(null)
  const showDiscExclusions = ref(false)
  const exclusionDisc = ref<InventoryDisc | null>(null)
  const exclusionAgentIds = ref<string[]>([])
  const confirmResetRestrictions = ref(false)
  const resetRestrictionsBusy = ref(false)
  const resetRestrictionsError = ref("")

  const restrictionResetSummary = computed(() => {
    if (!reservationUiEnabled.value) {
      return { affectedCount: 0, reservedCount: 0, excludedCount: 0 }
    }
    const includeExclusions = exclusionUiEnabled.value
    let affectedCount = 0
    let reservedCount = 0
    let excludedCount = 0
    for (const disc of inventoryStore.driveDiscs) {
      const reservedForAgentId = String(disc?.reservedForAgentId ?? "").trim()
      const hasReservation = Boolean(reservedForAgentId)
      const hasExclusion = includeExclusions
        && explicitExclusionIds(disc).some(agentId => agentId !== reservedForAgentId)
      if (hasReservation) reservedCount += 1
      if (hasExclusion) excludedCount += 1
      if (hasReservation || hasExclusion) affectedCount += 1
    }
    return { affectedCount, reservedCount, excludedCount }
  })

  const resetRestrictionsTitle = computed(() => (
    exclusionUiEnabled.value ? "重置全部使用限制" : "重置全部专属锁定"
  ))

  const resetRestrictionsMessage = computed(() => {
    const { affectedCount, reservedCount, excludedCount } = restrictionResetSummary.value
    if (!exclusionUiEnabled.value) {
      return `将解除当前账号下全部 ${reservedCount} 张驱动盘的专属锁定，恢复为公共可用状态。不会删除驱动盘或套装预设。`
    }
    if (reservedCount > 0 && excludedCount > 0) {
      return `将重置当前账号下全部 ${affectedCount} 张已标记驱动盘（含 ${reservedCount} 张专属锁定、${excludedCount} 张主动排除），恢复为公共可用状态。不会删除驱动盘或套装预设。`
    }
    if (reservedCount > 0) {
      return `将解除当前账号下全部 ${reservedCount} 张驱动盘的专属锁定，恢复为公共可用状态。不会删除驱动盘或套装预设。`
    }
    return `将清空当前账号下全部 ${excludedCount} 张驱动盘的主动排除标记，恢复为公共可用状态。不会删除驱动盘或套装预设。`
  })

  watch(confirmResetRestrictions, visible => {
    if (!visible) resetRestrictionsError.value = ""
  }, { flush: "sync" })

  const agentName = (agentId: string | null | undefined) =>
    resolveAgentDisplayName(agentId, catalogStore.knownAgents)

  const slotTabs = computed<SlotTab[]>(() => [
    { name: "全部", value: 0, count: inventoryStore.filteredSlotCounts.total },
    ...[1, 2, 3, 4, 5, 6].map(slot => ({
      name: `${slot}号位`,
      value: slot,
      count: inventoryStore.filteredSlotCounts[slot] ?? 0,
    })),
  ])

  const setOptions = computed<SelectOption[]>(() =>
    catalogStore.driveDiscSets.map((set: { id: string; name?: CatalogName }) => ({ label: labelOf(set), value: set.id, set })),
  )

  const inventorySetFilterOptions = computed<SelectOption[]>(() => {
    const byId = new Map<string, SelectOption>()
    for (const set of catalogStore.driveDiscSets) {
      const id = String(set?.id ?? "").trim()
      if (!id) continue
      byId.set(id, { label: labelOf(set), value: id, set })
    }
    for (const disc of inventoryStore.driveDiscs) {
      const resolved = resolveDriveDiscSet(disc, catalogStore.driveDiscSets)
      const id = String(resolved?.id || disc?.setId || "").trim()
      if (!id || byId.has(id)) continue
      byId.set(id, { label: resolveDriveDiscName(disc, catalogStore.driveDiscSets), value: id, set: resolved })
    }
    return [...byId.values()].sort((left, right) => left.label.localeCompare(right.label, "zh-CN"))
  })

  function updateInventorySetFilter(value: Array<string | number> | null) {
    inventoryStore.setFilterIds = Array.isArray(value) ? value.map(String).filter(Boolean) : []
  }

  function updateSubStatFilterKeys(value: Array<string | number> | null) {
    inventoryStore.subStatFilterKeys = Array.isArray(value) ? value.map(String).filter(Boolean) : []
  }

  const subStatFilterOptions = computed(() =>
    allowedSubStatKeys.value.map(stat => ({
      label: statLabel(stat, catalogStore.meta),
      value: stat,
    })),
  )

  const mainStatFilterOptions = computed(() =>
    inventoryStore.mainStatOptions.map((stat: string) => ({
      label: statLabel(stat, catalogStore.meta),
      value: stat,
    })),
  )

  const agentOptions = computed(() => catalogStore.displayKnownAgents.map((agent: { id: string; name?: CatalogName; teammateOnly?: boolean }) => ({
    label: agent.teammateOnly ? `${labelOf(agent)}（队友）` : labelOf(agent),
    value: agent.id,
  })))

  const restrictionAgentOptions = computed(() => {
    const ids = new Set<string>(catalogStore.displayKnownAgents.map((agent: { id: string; name?: CatalogName; teammateOnly?: boolean }) => String(agent.id)).filter(Boolean))
    for (const disc of inventoryStore.driveDiscs) {
      const reservedForAgentId = String(disc.reservedForAgentId ?? "").trim()
      if (reservedForAgentId) ids.add(reservedForAgentId)
      for (const agentId of Array.isArray(disc.excludedForAgentIds) ? disc.excludedForAgentIds : []) {
        const cleaned = String(agentId ?? "").trim()
        if (cleaned) ids.add(cleaned)
      }
    }
    return [
      { label: "全部角色", value: "" },
      ...[...ids]
        .map(id => ({ label: agentName(id), value: id }))
        .sort((left, right) => left.label.localeCompare(right.label, "zh-CN")),
    ]
  })

  const reservationFilterOptions = computed(() => {
    const opts = [
      { label: "全部专属状态", value: "" },
      { label: "所有角色专属盘", value: "reserved" },
      { label: "公共驱动盘", value: "public" },
    ]
    const ids = [...new Set<string>(inventoryStore.driveDiscs
      .map((disc: InventoryDisc) => String(disc.reservedForAgentId ?? "").trim())
      .filter(Boolean))]
    for (const id of ids) {
      opts.push({ label: agentName(id), value: id })
    }
    return opts
  })

  const reservationAgentOptions = computed(() => {
    const opts = [...agentOptions.value]
    const current = String(reservationDisc.value?.reservedForAgentId ?? "").trim()
    if (current && !opts.some(option => option.value === current)) {
      const known = findKnownAgent(current, catalogStore.knownAgents)
      opts.push({ label: known ? agentName(current) : `未知角色（${current}）`, value: current })
    }
    return opts
  })

  const exclusionAgentOptions = computed(() => {
    const opts = restrictionAgentOptions.value.filter(option => option.value)
    for (const id of exclusionAgentIds.value) {
      if (!opts.some(option => option.value === id)) {
        opts.push({ label: agentName(id), value: id })
      }
    }
    return opts
  })

  const statOptions = computed(() => Object.entries(catalogStore.meta?.statRules?.statDisplay ?? {})
    .map(([value]) => ({ label: statLabel(value, catalogStore.meta), value }))
    .sort((left, right) => left.label.localeCompare(right.label, "zh-CN")))

  const subStatSteps = computed<Record<string, number>>(
    () => catalogStore.meta?.statRules?.driveDisc?.sRankSubStatBaseStep ?? {},
  )

  const allowedSubStatKeys = computed<string[]>(() => {
    const pool = catalogStore.meta?.statRules?.driveDisc?.subStatPool ?? []
    return pool.filter((stat: string) => Number(subStatSteps.value[stat]) > 0 && SUB_STAT_LABELS[stat])
  })

  const mainStatOptions = computed<{ label: string; value: string }[]>(() => {
    const slot = String(discDraft.value.partition ?? 1)
    const pool = catalogStore.meta?.statRules?.driveDisc?.mainStatPools?.[slot] ?? statOptions.value.map(item => item.value)
    return pool.map((value: string) => ({ label: statLabel(value, catalogStore.meta), value }))
  })

  const discEditorValidationMessage = computed(() => {
    if (!showDiscEditor.value) return ""
    return validateDiscDraftObject(discDraft.value, allowedSubStatKeys.value)
  })

  function openNewDisc() {
    selectedDisc.value = null
    const stat = defaultMainStatForSlot(1, catalogStore.meta)
    discDraft.value = {
      setId: catalogStore.driveDiscSets[0]?.id ?? "woodpecker_electro",
      partition: 1,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat, value: defaultMainStatValue(stat) },
      subStats: fixedEditorSubStats([], subStatSteps.value),
      locked: false,
    }
    showDiscEditor.value = true
  }

  function openEditDisc(disc: InventoryDisc) {
    selectedDisc.value = disc
    discDraft.value = JSON.parse(JSON.stringify(disc))
    discDraft.value.subStats = fixedEditorSubStats(discDraft.value.subStats ?? [], subStatSteps.value)
    showDiscEditor.value = true
  }

  async function saveDisc() {
    if (discSaving.value) return
    const validationMessage = discEditorValidationMessage.value
    if (validationMessage) {
      message.error(validationMessage)
      return
    }
    discSaving.value = true
    try {
      const draft: typeof discDraft.value = JSON.parse(JSON.stringify(discDraft.value))
      const set = catalogStore.driveDiscSets.find((item: { id: string; name?: CatalogName }) => item.id === draft.setId)
      const setChanged = Boolean(selectedDisc.value)
        && String(selectedDisc.value?.setId ?? "") !== String(draft.setId ?? "")
      if (setChanged && set?.name) {
        draft.canonicalSetName = JSON.parse(JSON.stringify(set.name))
      }
      await inventoryStore.saveDisc({
        ...draft,
        rarity: "S",
        maxLevel: 15,
        setName: setChanged ? labelOf(set) || draft.setName : draft.setName || labelOf(set),
        subStats: (draft.subStats ?? []).map(item => storedSubStat(item, subStatSteps.value)),
      })
      showDiscEditor.value = false
      selectedDisc.value = null
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error ?? "")
      message.error(`保存驱动盘失败：${reason || "未知错误"}`)
    } finally {
      discSaving.value = false
    }
  }

  watch(() => discDraft.value.partition, slot => {
    if (!showDiscEditor.value) return
    const pool: (string | undefined)[] = mainStatOptions.value.map(item => item.value)
    if (!pool.includes(discDraft.value.mainStat?.stat)) {
      const stat = defaultMainStatForSlot(slot, catalogStore.meta)
      discDraft.value.mainStat = {
        stat,
        value: defaultMainStatValue(stat),
      }
    }
  })

  watch(() => discDraft.value.mainStat?.stat, stat => {
    if (!showDiscEditor.value || !stat) return
    discDraft.value.subStats = (discDraft.value.subStats ?? []).map(item =>
      item?.stat === stat ? emptyEditorSubStat() : item,
    )
  })

  async function deleteSelectedDisc() {
    const id = selectedDisc.value?.id ?? discDraft.value?.id
    if (!id) return
    await inventoryStore.removeDisc(id)
    selectedDisc.value = null
    showDiscEditor.value = false
    confirmDelete.value = false
  }

  function openDiscReservation(disc: InventoryDisc) {
    reservationDisc.value = disc
    reservationAgentId.value = String(disc?.reservedForAgentId ?? "")
    showDiscReservation.value = true
  }

  function openDiscExclusions(disc: InventoryDisc) {
    exclusionDisc.value = disc
    exclusionAgentIds.value = explicitExclusionIds(disc)
    showDiscExclusions.value = true
  }

  function openResetRestrictionsConfirm() {
    if (!reservationUiEnabled.value || resetRestrictionsBusy.value || !restrictionResetSummary.value.affectedCount) return
    resetRestrictionsError.value = ""
    confirmResetRestrictions.value = true
  }

  async function confirmResetAllRestrictions() {
    if (resetRestrictionsBusy.value || !reservationUiEnabled.value) return
    const ownerId = String(inventoryStore.store?.currentOwnerId ?? "").trim()
    resetRestrictionsBusy.value = true
    resetRestrictionsError.value = ""
    try {
      const result = await inventoryStore.resetDiscRestrictions({
        ownerId: ownerId || undefined,
        clearReservations: true,
        clearExclusions: exclusionUiEnabled.value,
      })
      confirmResetRestrictions.value = false
      const changedCount = Array.isArray(result?.changedIds) ? result.changedIds.length : 0
      if (changedCount > 0) {
        message.success(exclusionUiEnabled.value
          ? `已重置 ${changedCount} 张驱动盘的使用限制`
          : `已解除 ${changedCount} 张驱动盘的专属锁定`)
      } else {
        message.success("当前账号已无需要重置的驱动盘标记")
      }
    } catch (error) {
      resetRestrictionsError.value = error instanceof Error ? error.message : String(error)
    } finally {
      resetRestrictionsBusy.value = false
    }
  }

  async function commitReservation(action: ReservationAction, opts: { allowTransfer?: boolean; allowExclusionOverride?: boolean } = {}) {
    reservationSaving.value = true
    try {
      const result = await inventoryStore.reserveDiscs(
        action.discIds,
        action.agentId || null,
        opts.allowTransfer === true,
        opts.allowExclusionOverride === true,
      )
      if (!result.applied) {
        pendingReservationAction.value = action
        reservationConflicts.value = result.conflicts ?? []
        showReservationConflict.value = true
        return false
      }
      message.success(action.successMessage)
      showDiscReservation.value = false
      reservationDisc.value = null
      return true
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      reservationSaving.value = false
    }
  }

  async function commitExclusion(action: ExclusionAction, allowReservationRelease = false) {
    reservationSaving.value = true
    try {
      const result = await inventoryStore.excludeDiscs(
        action.discIds,
        action.agentId,
        action.excluded,
        allowReservationRelease,
      )
      if (!result.applied) {
        pendingReservationAction.value = { ...action, kind: "exclusion" }
        reservationConflicts.value = result.conflicts ?? []
        showReservationConflict.value = true
        return false
      }
      if (action.successMessage) message.success(action.successMessage)
      return true
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
      return false
    } finally {
      reservationSaving.value = false
    }
  }

  async function applyDiscExclusions() {
    const disc = exclusionDisc.value
    if (!disc?.id || disc.reservedForAgentId) return
    const current = new Set(explicitExclusionIds(disc))
    const next = new Set(exclusionAgentIds.value.map(String).filter(Boolean))
    const removals = [...current].filter(id => !next.has(id))
    const additions = [...next].filter(id => !current.has(id))
    for (const agentId of removals) {
      if (!await commitExclusion({ discIds: [disc.id], agentId, excluded: false })) return
    }
    for (const agentId of additions) {
      if (!await commitExclusion({ discIds: [disc.id], agentId, excluded: true })) return
    }
    showDiscExclusions.value = false
    exclusionDisc.value = null
    message.success("已更新主动排除角色")
  }

  async function convertLockedDiscToExclusion() {
    const disc = exclusionDisc.value
    const agentId = String(disc?.reservedForAgentId ?? "").trim()
    if (!disc?.id || !agentId) return
    await commitExclusion({
      kind: "exclusion",
      discIds: [disc.id],
      agentId,
      excluded: true,
      successMessage: "已解除锁定并排除",
    })
  }

  async function applyDiscReservation() {
    if (!reservationDisc.value) return
    const targetAgentId = reservationAgentId.value || null
    await commitReservation({
      kind: "reservation",
      discIds: [reservationDisc.value.id],
      agentId: targetAgentId,
      successMessage: targetAgentId ? `已锁定给${agentName(targetAgentId)}` : "已解除角色专属",
    })
  }

  async function togglePresetDiscReservation(disc: Pick<InventoryDisc, "id">, loadout: { agentId?: string }) {
    const inventoryDisc = inventoryStore.driveDiscs.find((item: InventoryDisc) => item.id === disc?.id)
    const targetAgentId = String(loadout?.agentId ?? "").trim()
    if (!inventoryDisc?.id || !targetAgentId) return
    const currentAgentId = String(inventoryDisc.reservedForAgentId ?? "").trim()
    const nextAgentId = currentAgentId === targetAgentId ? null : targetAgentId
    await commitReservation({
      kind: "reservation",
      discIds: [inventoryDisc.id],
      agentId: nextAgentId,
      successMessage: nextAgentId ? `已锁定给${agentName(nextAgentId)}` : "已解除角色专属",
    })
  }

  async function togglePresetDiscExclusion(disc: Pick<InventoryDisc, "id">, loadout: { agentId?: string }) {
    const inventoryDisc = inventoryStore.driveDiscs.find((item: InventoryDisc) => item.id === disc?.id)
    const targetAgentId = String(loadout?.agentId ?? "").trim()
    if (!inventoryDisc?.id || !targetAgentId) return
    const usage = driveDiscUsageStateForAgent(inventoryDisc, targetAgentId)
    if (usage.state === "excluded-by-reservation") return
    await commitExclusion({
      kind: "exclusion",
      discIds: [inventoryDisc.id],
      agentId: targetAgentId,
      excluded: usage.state !== "excluded-explicit",
      successMessage: usage.state === "excluded-explicit" ? "已取消排除" : "已排除，下次自动优化将跳过此盘",
    })
  }

  const restrictionConflictMode = computed<RestrictionConflictMode>(() => {
    const kind = reservationConflicts.value[0]?.kind
    if (pendingReservationAction.value?.kind === "exclusion" || kind === "reserved-current") {
      return {
        title: "解除锁定并排除",
        copy: "确认后会解除当前锁定，并将该盘加入锁定角色的主动排除列表。",
        action: "解除锁定并排除",
      }
    }
    if (kind === "excluded-current") {
      return {
        title: "取消排除并锁定",
        copy: "确认后会取消目标角色的主动排除记录，并将该盘锁定给该角色。",
        action: "取消排除并锁定",
      }
    }
    return {
      title: "专属角色冲突",
      copy: "该驱动盘已专属其他角色。确认后将其转移给目标角色，未确认前不会修改任何数据。",
      action: "转移并锁定",
    }
  })

  async function confirmReservationTransfer() {
    const action = pendingReservationAction.value
    if (!action) return
    const applied = action.kind === "exclusion"
      ? await commitExclusion(action, true)
      : await commitReservation(action, {
          allowTransfer: reservationConflicts.value.some(conflict => conflict.kind !== "excluded-current"),
          allowExclusionOverride: reservationConflicts.value.some(conflict => conflict.kind === "excluded-current"),
        })
    if (applied) {
      showReservationConflict.value = false
      reservationConflicts.value = []
      pendingReservationAction.value = null
      showDiscExclusions.value = false
      exclusionDisc.value = null
    }
  }

  const activeFilterChips = computed<FilterChip[]>(() => {
    const chips: FilterChip[] = []
    const search = String(inventoryStore.search ?? "").trim()
    if (search) chips.push({ key: "search", label: `搜索：${search}`, clear: () => { inventoryStore.search = "" } })
    for (const setId of inventoryStore.setFilterIds) {
      const option = inventorySetFilterOptions.value.find(item => item.value === setId)
      chips.push({
        key: `set:${setId}`,
        label: `套装：${option?.label ?? setId}`,
        clear: () => {
          inventoryStore.setFilterIds = inventoryStore.setFilterIds.filter(id => id !== setId)
        },
      })
    }
    if (inventoryStore.mainStatFilter) {
      chips.push({
        key: "mainStat",
        label: `主词条：${statLabel(inventoryStore.mainStatFilter, catalogStore.meta)}`,
        clear: () => { inventoryStore.mainStatFilter = "" },
      })
    }
    if (inventoryStore.slotFilter) {
      chips.push({
        key: "slot",
        label: `${inventoryStore.slotFilter}号位`,
        clear: () => { inventoryStore.slotFilter = 0 },
      })
    }
    if (inventoryStore.subStatFilterKeys.length) {
      const names = inventoryStore.subStatFilterKeys
        .map(key => statLabel(key, catalogStore.meta))
        .join(inventoryStore.subStatFilterMode === "any" ? " / " : " + ")
      chips.push({
        key: "subStats",
        label: `副词条：${names}`,
        clear: () => { inventoryStore.subStatFilterKeys = [] },
      })
    }
    if (Number(inventoryStore.subStatMinRolls ?? 0) > 0) {
      chips.push({
        key: "subStatMinRolls",
        label: `强化 ≥ +${inventoryStore.subStatMinRolls}`,
        clear: () => { inventoryStore.subStatMinRolls = 0 },
      })
    }
    if (inventoryStore.sortBy && inventoryStore.sortBy !== "default") {
      const sortOption = DRIVE_DISC_SORT_OPTIONS.find(item => item.value === inventoryStore.sortBy)
      chips.push({
        key: "sortBy",
        label: `排序：${sortOption?.label ?? inventoryStore.sortBy}`,
        clear: () => { inventoryStore.sortBy = "default" },
      })
    }
    if (reservationUiEnabled.value && !exclusionUiEnabled.value && inventoryStore.reservationFilter) {
      const option = reservationFilterOptions.value.find((item) => item.value === inventoryStore.reservationFilter)
      chips.push({
        key: "reservation",
        label: String(option?.label ?? inventoryStore.reservationFilter),
        clear: () => { inventoryStore.reservationFilter = "" },
      })
    }
    if (exclusionUiEnabled.value && inventoryStore.restrictionStatusFilter) {
      const option = RESTRICTION_STATUS_OPTIONS.find(item => item.value === inventoryStore.restrictionStatusFilter)
      chips.push({
        key: "restrictionStatus",
        label: option?.label ?? inventoryStore.restrictionStatusFilter,
        clear: () => { inventoryStore.restrictionStatusFilter = "" },
      })
    }
    if (exclusionUiEnabled.value && inventoryStore.restrictionAgentFilter) {
      const option = restrictionAgentOptions.value.find((item) => item.value === inventoryStore.restrictionAgentFilter)
      chips.push({
        key: "restrictionAgent",
        label: String(option?.label ?? inventoryStore.restrictionAgentFilter),
        clear: () => { inventoryStore.restrictionAgentFilter = "" },
      })
    }
    return chips
  })

  function clearAllFilters() {
    for (const chip of activeFilterChips.value) chip.clear()
  }

  const showImport = ref(false)
  const importText = ref("")
  const importFileName = ref("")
  const readingFile = ref(false)
  const removeMissing = ref(false)
  const importError = ref("")
  const confirmRemoveMissingImport = ref(false)
  let pendingRemoval: object | undefined
  const showAccountSnapshot = ref(false)
  const accountSnapshotInitialText = ref("")

  function invalidatePreview() {
    confirmRemoveMissingImport.value = false
    pendingRemoval = undefined
    importError.value = ""
    return inventoryStore.clearImportPreview()
  }

  watch(confirmRemoveMissingImport, visible => {
    if (!visible) pendingRemoval = undefined
  }, { flush: "sync" })
  function resetFileSource() {
    readingFile.value = false
    importFileName.value = ""
    invalidatePreview()
  }
  watch(showImport, resetFileSource, { flush: "sync" })
  watch(importText, resetFileSource, { flush: "sync" })
  watch(() => {
    const store = inventoryStore.store
    return store?.owners?.some((owner: { id: string }) => owner.id === store.currentOwnerId) ? store.currentOwnerId : null
  }, () => {
    if (showImport.value) resetFileSource()
  }, { flush: "sync" })
  watch(removeMissing, () => {
    if (readingFile.value) return // The new preview will use the latest option.
    const refresh = inventoryStore.importPlan && importText.value.trim()
    invalidatePreview()
    if (refresh) void previewImport()
  }, { flush: "sync" })

  const nativeImportPreview = computed(() => {
    if (inventoryStore.importPreview?.importType === "zzz-calculator-drive-disc-export") return true
    try {
      return JSON.parse(importText.value || "null")?.format === "zzz-calculator-drive-disc-export"
    } catch {
      return false
    }
  })

  const removeMissingImportMessage = computed(() =>
    `本次同步将删除当前账号的 ${inventoryStore.importPlan?.summary?.removed ?? 0} 张驱动盘，并清理相关套装预设槽位。`)

  function openAccountSnapshot(initialText = "") {
    accountSnapshotInitialText.value = initialText
    showAccountSnapshot.value = true
  }

  function updateShowAccountSnapshot(visible: boolean) {
    showAccountSnapshot.value = visible
    if (!visible) accountSnapshotInitialText.value = ""
  }

  function redirectOrBlockWrongJsonIfDetected(rawText: string): boolean {
    const classification = classifyCalculatorJson(rawText)
    if (classification.kind === "account-snapshot") {
      showImport.value = false
      importText.value = ""
      importError.value = ""
      openAccountSnapshot(rawText)
      return true
    }
    if (classification.kind === "personal-backup" || classification.kind === "recovery-copy" || classification.kind === "unreadable-data") {
      const guidance = wrongEntryGuidanceFor(classification, "drive-discs")
      if (guidance.blocked) {
        importError.value = guidance.title && guidance.message
          ? `${guidance.title}：${guidance.message}`
          : (guidance.message || guidance.title || "该文件不支持在驱动盘仓库直接导入。")
        return true
      }
    }
    try {
      const parsed = JSON.parse(rawText)
      if (isAccountSnapshotPayload(parsed)) {
        showImport.value = false
        importText.value = ""
        importError.value = ""
        openAccountSnapshot(rawText)
        return true
      }
    } catch {
      // Let normal JSON error reporting handle malformed JSON.
    }
    return false
  }

  async function previewImport() {
    if (readingFile.value) return
    invalidatePreview()
    if (redirectOrBlockWrongJsonIfDetected(importText.value)) return
    const preview = inventoryStore.previewImportText(importText.value, removeMissing.value)
    const request = inventoryStore.importRequest
    try {
      await preview
    } catch (error) {
      if (request === inventoryStore.importRequest) importError.value = error instanceof Error ? error.message : String(error)
    }
  }

  async function previewFileImport(payload: Event | File) {
    const isFile = typeof File !== "undefined" && payload instanceof File
    const input = isFile ? null : ((payload as Event).target as HTMLInputElement | null)
    const file = isFile ? (payload as File) : input?.files?.[0]
    if (!file) return
    const request = invalidatePreview()
    readingFile.value = true
    importFileName.value = ""
    if (input) input.value = ""
    try {
      const text = await file.text()
      if (request !== inventoryStore.importRequest) return
      // The synchronous input watcher finishes before we start the new preview.
      readingFile.value = false
      if (redirectOrBlockWrongJsonIfDetected(text)) return
      importText.value = text
      importFileName.value = file.name
      await previewImport()
    } catch (error) {
      if (request === inventoryStore.importRequest) importError.value = error instanceof Error ? error.message : String(error)
    } finally {
      if (request === inventoryStore.importRequest) readingFile.value = false
    }
  }

  function requestImportScannerJson() {
    const plan = inventoryStore.importPlan
    if (!showImport.value || !plan || inventoryStore.importResolving || inventoryStore.importApplying) return
    if (inventoryStore.importDraft?.options.removeMissing !== removeMissing.value) return
    if (removeMissing.value || plan.summary?.removed) {
      pendingRemoval = plan
      confirmRemoveMissingImport.value = true
      return
    }
    void importScannerJson()
  }

  async function importScannerJson(confirmedPlan?: object) {
    importError.value = ""
    try {
      const summary = await inventoryStore.confirmImportPreview(confirmedPlan)
      if (inventoryStore.importRefreshOwner) {
        message.warning("驱动盘已导入，但页面刷新失败，请点击重新加载。")
      } else {
        message.success(`导入完成：新增 ${summary?.added ?? 0}，更新 ${summary?.updated ?? 0}，移除 ${summary?.removed ?? 0}`)
      }
      showImport.value = false
      importText.value = ""
      removeMissing.value = false
    } catch (error) {
      importError.value = error instanceof Error ? error.message : String(error)
    }
  }

  function confirmDangerImport() {
    const plan = pendingRemoval
    confirmRemoveMissingImport.value = false
    if (plan && plan === inventoryStore.importPlan && showImport.value) void importScannerJson(plan)
  }

  async function resolveJsonImportConflict(resolution:
    | { key: string; action: "update"; existingId: string }
    | { key: string; action: "add" }
  ) {
    importError.value = ""
    try {
      await inventoryStore.resolveImportConflict(resolution)
    } catch (error) {
      importError.value = error instanceof Error ? error.message : String(error)
    }
  }

  async function exportDriveDiscs() {
    let objectUrl = ""
    try {
      const exported = await inventoryStore.prepareCurrentAccountExport()
      const blob = new Blob([exported.text], { type: exported.mimeType })
      objectUrl = URL.createObjectURL(blob)
      const anchor = document.createElement("a")
      anchor.href = objectUrl
      anchor.download = exported.fileName
      anchor.style.display = "none"
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      message.success(`已导出 ${exported.payload.driveDiscs.length} 个驱动盘`)
    } catch (error) {
      message.error(error instanceof Error ? error.message : String(error))
    } finally {
      if (objectUrl) URL.revokeObjectURL(objectUrl)
    }
  }

  function closeAllInventoryOverlays() {
    showDiscEditor.value = false
    confirmDelete.value = false
    showDiscReservation.value = false
    showReservationConflict.value = false
    showDiscExclusions.value = false
    confirmResetRestrictions.value = false
    resetRestrictionsError.value = ""
    showImport.value = false
    confirmRemoveMissingImport.value = false
    updateShowAccountSnapshot(false)
  }

  return {
    discPage,
    discPageSize,
    discPageSizeOptions,
    pagedDiscs,
    slotTabs,
    setOptions,
    inventorySetFilterOptions,
    updateInventorySetFilter,
    subStatFilterOptions,
    updateSubStatFilterKeys,
    sortOptions: DRIVE_DISC_SORT_OPTIONS,
    mainStatFilterOptions,
    agentOptions,
    restrictionStatusOptions: RESTRICTION_STATUS_OPTIONS,
    restrictionAgentOptions,
    reservationFilterOptions,
    reservationAgentOptions,
    exclusionAgentOptions,
    subStatSteps,
    allowedSubStatKeys,
    mainStatOptions,
    activeFilterChips,
    clearAllFilters,
    selectedDisc,
    showDiscEditor,
    discDraft,
    discSaving,
    confirmDelete,
    discEditorValidationMessage,
    openNewDisc,
    openEditDisc,
    saveDisc,
    deleteSelectedDisc,
    showDiscReservation,
    reservationDisc,
    reservationAgentId,
    reservationSaving,
    showReservationConflict,
    reservationConflicts,
    restrictionConflictMode,
    showDiscExclusions,
    exclusionDisc,
    exclusionAgentIds,
    confirmResetRestrictions,
    resetRestrictionsBusy,
    resetRestrictionsError,
    restrictionResetSummary,
    resetRestrictionsTitle,
    resetRestrictionsMessage,
    openDiscReservation,
    openDiscExclusions,
    openResetRestrictionsConfirm,
    confirmResetAllRestrictions,
    applyDiscReservation,
    applyDiscExclusions,
    convertLockedDiscToExclusion,
    confirmReservationTransfer,
    togglePresetDiscReservation,
    togglePresetDiscExclusion,
    showImport,
    importText,
    readingFile,
    importFileName,
    removeMissing,
    importError,
    confirmRemoveMissingImport,
    showAccountSnapshot,
    accountSnapshotInitialText,
    nativeImportPreview,
    removeMissingImportMessage,
    openAccountSnapshot,
    updateShowAccountSnapshot,
    previewImport,
    previewFileImport,
    requestImportScannerJson,
    confirmDangerImport,
    resolveJsonImportConflict,
    exportDriveDiscs,
    closeAllInventoryOverlays,
  }
}
