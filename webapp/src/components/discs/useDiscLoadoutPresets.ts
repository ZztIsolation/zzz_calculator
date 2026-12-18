import { computed, ref, watch } from "vue"
import { ATTRIBUTE_ORDER, SPECIALTY_ORDER } from "@/utils/agentTaxonomy"
import { attributeLabel, specialtyLabel } from "@/utils/format"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import {
  ALL_PRESET_AGENTS,
  buildLoadoutDiscRows,
  buildLoadoutSetSummary,
  canonicalPresetAttribute,
  discOptionLabel,
  findKnownAgent,
  LOADOUT_SAVE_LOCK_TIMEOUT_MS,
  LOADOUT_SAVE_STORAGE_TIMEOUT_MS,
  loadoutDisplayName,
  loadoutSaveFailureMessage,
  PRESET_PAGE_SIZE,
  resolveAgentDisplayName,
  suggestWarehouseLoadoutName,
} from "./discsHelpers"

export interface UseDiscLoadoutPresetsOptions {
  message: {
    success: (text: string) => void
    error: (text: string) => void
  }
}

export function useDiscLoadoutPresets(options: UseDiscLoadoutPresetsOptions) {
  const catalogStore = useCatalogStore()
  const inventoryStore = useInventoryStore()
  const { message } = options

  const presetAgentId = ref<string>(ALL_PRESET_AGENTS)
  const presetSpecialty = ref<string>("")
  const presetAttribute = ref<string>("")
  const presetSearch = ref<string>("")
  const presetPage = ref<number>(1)
  const expandedLoadoutIds = ref<Set<string>>(new Set())
  const collapsedLoadoutIds = ref<Set<string>>(new Set())

  const showLoadoutEditor = ref(false)
  const loadoutDraft = ref<any>({ driveDiscIdsBySlot: {} })
  const loadoutIsNew = ref(false)
  const loadoutSaving = ref(false)
  const loadoutSaveError = ref("")
  const deleteLoadoutId = ref("")
  const showLoadoutDiscPicker = ref(false)
  const activeLoadoutDiscSlot = ref(0)

  const agentForId = (agentId: string | null | undefined) =>
    findKnownAgent(agentId, catalogStore.knownAgents)
  const agentName = (agentId: string | null | undefined) =>
    resolveAgentDisplayName(agentId, catalogStore.knownAgents)
  const currentOwnerId = () => String(inventoryStore.store?.currentOwnerId ?? "default")

  const presetAgentOptions = computed(() => {
    const counts = new Map<string, number>()
    for (const loadout of inventoryStore.loadouts) {
      const id = String(loadout.agentId ?? "")
      counts.set(id, (counts.get(id) ?? 0) + 1)
    }
    return [
      { value: ALL_PRESET_AGENTS, label: `全部角色（${inventoryStore.loadouts.length} 套）` },
      ...Array.from(counts, ([value, count]) => ({ value, label: `${agentName(value)}（${count} 套）` })),
    ]
  })

  const presetSpecialtyOptions = computed(() => {
    const seen = new Set<string>()
    for (const loadout of inventoryStore.loadouts) {
      const specialty = String(agentForId(loadout.agentId)?.specialty ?? "").trim()
      if (specialty) seen.add(specialty)
    }
    const ordered = [...seen].sort((left, right) => {
      const leftIdx = (SPECIALTY_ORDER as readonly string[]).indexOf(left)
      const rightIdx = (SPECIALTY_ORDER as readonly string[]).indexOf(right)
      if (leftIdx >= 0 && rightIdx >= 0) return leftIdx - rightIdx
      if (leftIdx >= 0) return -1
      if (rightIdx >= 0) return 1
      return specialtyLabel(left).localeCompare(specialtyLabel(right), "zh-CN")
    })
    return [
      { value: "", label: "全部职业" },
      ...ordered.map(value => ({ value, label: specialtyLabel(value) })),
    ]
  })

  const presetAttributeOptions = computed(() => {
    const seen = new Set<string>()
    for (const loadout of inventoryStore.loadouts) {
      const attribute = canonicalPresetAttribute(agentForId(loadout.agentId)?.attribute)
      if (attribute) seen.add(attribute)
    }
    const ordered = [...seen].sort((left, right) => {
      const leftIdx = (ATTRIBUTE_ORDER as readonly string[]).indexOf(left)
      const rightIdx = (ATTRIBUTE_ORDER as readonly string[]).indexOf(right)
      if (leftIdx >= 0 && rightIdx >= 0) return leftIdx - rightIdx
      if (leftIdx >= 0) return -1
      if (rightIdx >= 0) return 1
      return attributeLabel(left).localeCompare(attributeLabel(right), "zh-CN")
    })
    return [
      { value: "", label: "全部属性" },
      ...ordered.map(value => ({ value, label: attributeLabel(value) })),
    ]
  })

  const hasActivePresetFilters = computed(() => (
    presetAgentId.value !== ALL_PRESET_AGENTS
    || Boolean(presetSpecialty.value)
    || Boolean(presetAttribute.value)
    || Boolean(presetSearch.value.trim())
  ))

  function resetPresetFilters() {
    presetAgentId.value = ALL_PRESET_AGENTS
    presetSpecialty.value = ""
    presetAttribute.value = ""
    presetSearch.value = ""
  }

  watch(presetAgentOptions, opts => {
    if (!opts.some(option => option.value === presetAgentId.value)) {
      presetAgentId.value = ALL_PRESET_AGENTS
    }
  }, { immediate: true, flush: "sync" })

  watch(presetSpecialtyOptions, opts => {
    if (presetSpecialty.value && !opts.some(option => option.value === presetSpecialty.value)) {
      presetSpecialty.value = ""
    }
  }, { flush: "sync" })

  watch(presetAttributeOptions, opts => {
    if (presetAttribute.value && !opts.some(option => option.value === presetAttribute.value)) {
      presetAttribute.value = ""
    }
  }, { flush: "sync" })

  watch(presetAgentId, () => {
    expandedLoadoutIds.value = new Set()
    collapsedLoadoutIds.value = new Set()
    presetPage.value = 1
  })

  watch([presetSpecialty, presetAttribute, presetSearch], () => {
    presetPage.value = 1
  })

  const visibleLoadouts = computed(() => {
    const needle = presetSearch.value.trim().toLowerCase()
    return inventoryStore.loadouts.filter((loadout: any) => {
      if (presetAgentId.value !== ALL_PRESET_AGENTS && String(loadout.agentId ?? "") !== presetAgentId.value) {
        return false
      }
      const agent = agentForId(loadout.agentId)
      if (presetSpecialty.value && String(agent?.specialty ?? "") !== presetSpecialty.value) {
        return false
      }
      if (presetAttribute.value && canonicalPresetAttribute(agent?.attribute) !== presetAttribute.value) {
        return false
      }
      if (!needle) return true
      const setNames = buildLoadoutSetSummary(
        loadout,
        inventoryStore.driveDiscs,
        catalogStore.driveDiscSets,
        currentOwnerId(),
      ).map(item => item.name)
      const haystack = [
        loadoutDisplayName(loadout),
        agentName(loadout.agentId),
        String(loadout.agentId ?? ""),
        agent?.specialty ? specialtyLabel(agent.specialty) : "",
        agent?.attribute ? attributeLabel(agent.attribute) : "",
        ...setNames,
      ].join(" ").toLowerCase()
      return haystack.includes(needle)
    })
  })

  const presetTotalPages = computed(() => Math.max(1, Math.ceil(visibleLoadouts.value.length / PRESET_PAGE_SIZE)))
  watch(presetTotalPages, total => {
    if (presetPage.value > total) presetPage.value = total
  }, { flush: "sync" })

  const pagedLoadouts = computed(() => {
    const start = (presetPage.value - 1) * PRESET_PAGE_SIZE
    return visibleLoadouts.value.slice(start, start + PRESET_PAGE_SIZE)
  })

  const isPresetAutoExpanded = computed(() => (
    presetAgentId.value !== ALL_PRESET_AGENTS || visibleLoadouts.value.length === 1
  ))

  function isLoadoutExpanded(loadoutId: string): boolean {
    if (isPresetAutoExpanded.value) return !collapsedLoadoutIds.value.has(loadoutId)
    return expandedLoadoutIds.value.has(loadoutId)
  }

  function toggleLoadoutExpanded(loadoutId: string) {
    if (isPresetAutoExpanded.value) {
      const next = new Set(collapsedLoadoutIds.value)
      if (next.has(loadoutId)) next.delete(loadoutId)
      else next.add(loadoutId)
      collapsedLoadoutIds.value = next
      return
    }
    const next = new Set(expandedLoadoutIds.value)
    if (next.has(loadoutId)) next.delete(loadoutId)
    else next.add(loadoutId)
    expandedLoadoutIds.value = next
  }

  const allPagedLoadoutsExpanded = computed(() => (
    pagedLoadouts.value.length > 0 && pagedLoadouts.value.every((loadout: any) => isLoadoutExpanded(loadout.id))
  ))

  function toggleAllPagedLoadouts() {
    const expand = !allPagedLoadoutsExpanded.value
    if (isPresetAutoExpanded.value) {
      const next = new Set(collapsedLoadoutIds.value)
      for (const loadout of pagedLoadouts.value) {
        if (expand) next.delete(loadout.id)
        else next.add(loadout.id)
      }
      collapsedLoadoutIds.value = next
      return
    }
    const next = new Set(expandedLoadoutIds.value)
    for (const loadout of pagedLoadouts.value) {
      if (expand) next.add(loadout.id)
      else next.delete(loadout.id)
    }
    expandedLoadoutIds.value = next
  }

  const loadoutDeleteTarget = computed(() =>
    inventoryStore.loadouts.find((item: any) => item.id === deleteLoadoutId.value),
  )

  const loadoutMissingSlots = computed(() =>
    [1, 2, 3, 4, 5, 6].filter(slot => !loadoutDraft.value.driveDiscIdsBySlot?.[String(slot)]),
  )

  const loadoutEditorRows = computed(() =>
    buildLoadoutDiscRows(loadoutDraft.value, inventoryStore.driveDiscs, currentOwnerId()),
  )

  function discOptionsForSlot(slot: number) {
    return [
      { label: "空槽位", value: "" },
      ...inventoryStore.discOptionsForSlot(slot).map((disc: any) => ({
        label: discOptionLabel(disc, catalogStore.meta),
        value: disc.id,
      })),
    ]
  }

  function openNewLoadout() {
    const selectedAgentId = presetAgentId.value === ALL_PRESET_AGENTS ? "" : presetAgentId.value
    const initialAgentId = selectedAgentId || catalogStore.displayAgents[0]?.id || catalogStore.agents[0]?.id || ""
    loadoutIsNew.value = true
    loadoutDraft.value = {
      id: `loadout-${Date.now()}`,
      name: suggestWarehouseLoadoutName(initialAgentId, inventoryStore.loadouts, catalogStore.knownAgents),
      agentId: initialAgentId,
      driveDiscIdsBySlot: {},
    }
    activeLoadoutDiscSlot.value = 0
    loadoutSaveError.value = ""
    showLoadoutDiscPicker.value = false
    showLoadoutEditor.value = true
  }

  watch(() => loadoutDraft.value?.agentId, (nextAgentId, prevAgentId) => {
    if (!showLoadoutEditor.value || !loadoutIsNew.value || nextAgentId === prevAgentId) return
    const currentName = String(loadoutDraft.value?.name ?? "").trim()
    if (!currentName || /· 预设 \d+$/.test(currentName)) {
      loadoutDraft.value.name = suggestWarehouseLoadoutName(
        String(nextAgentId ?? ""),
        inventoryStore.loadouts,
        catalogStore.knownAgents,
      )
    }
  })

  function openEditLoadout(loadout: any) {
    loadoutIsNew.value = false
    loadoutDraft.value = JSON.parse(JSON.stringify(loadout))
    loadoutDraft.value.driveDiscIdsBySlot = {
      ...(loadout.idsBySlot ?? {}),
      ...(loadout.driveDiscIdsBySlot ?? {}),
    }
    activeLoadoutDiscSlot.value = 0
    loadoutSaveError.value = ""
    showLoadoutDiscPicker.value = false
    showLoadoutEditor.value = true
  }

  function openLoadoutDiscPicker(slot: number) {
    if (loadoutSaving.value) return
    activeLoadoutDiscSlot.value = Number(slot)
    showLoadoutDiscPicker.value = true
  }

  function selectLoadoutDisc(disc: any) {
    if (loadoutSaving.value || !activeLoadoutDiscSlot.value || !disc?.id) return
    loadoutDraft.value.driveDiscIdsBySlot = {
      ...(loadoutDraft.value.driveDiscIdsBySlot ?? {}),
      [String(activeLoadoutDiscSlot.value)]: String(disc.id),
    }
    showLoadoutDiscPicker.value = false
  }

  function clearLoadoutDiscSlot() {
    if (loadoutSaving.value || !activeLoadoutDiscSlot.value) return
    const next = { ...(loadoutDraft.value.driveDiscIdsBySlot ?? {}) }
    delete next[String(activeLoadoutDiscSlot.value)]
    loadoutDraft.value.driveDiscIdsBySlot = next
    showLoadoutDiscPicker.value = false
  }

  function cancelLoadoutEditor() {
    if (loadoutSaving.value) return
    showLoadoutDiscPicker.value = false
    showLoadoutEditor.value = false
    loadoutSaveError.value = ""
  }

  async function saveLoadout() {
    if (loadoutSaving.value) return
    loadoutSaving.value = true
    loadoutSaveError.value = ""
    try {
      await inventoryStore.saveLoadout(loadoutDraft.value, {
        waitTimeoutMs: LOADOUT_SAVE_LOCK_TIMEOUT_MS,
        storageTimeoutMs: LOADOUT_SAVE_STORAGE_TIMEOUT_MS,
        purpose: "保存套装预设",
      })
      presetAgentId.value = String(loadoutDraft.value.agentId ?? "")
      loadoutIsNew.value = false
      showLoadoutDiscPicker.value = false
      showLoadoutEditor.value = false
      message.success("套装预设已保存")
    } catch (error) {
      loadoutSaveError.value = loadoutSaveFailureMessage(error)
      message.error(loadoutSaveError.value)
    } finally {
      loadoutSaving.value = false
    }
  }

  async function confirmDeleteLoadout() {
    await inventoryStore.removeLoadout(deleteLoadoutId.value)
    deleteLoadoutId.value = ""
    showLoadoutEditor.value = false
  }

  function closeAllPresetOverlays() {
    showLoadoutEditor.value = false
    showLoadoutDiscPicker.value = false
    deleteLoadoutId.value = ""
  }

  return {
    presetAgentId,
    presetSpecialty,
    presetAttribute,
    presetSearch,
    presetPage,
    presetAgentOptions,
    presetSpecialtyOptions,
    presetAttributeOptions,
    hasActivePresetFilters,
    resetPresetFilters,
    visibleLoadouts,
    presetTotalPages,
    pagedLoadouts,
    isLoadoutExpanded,
    toggleLoadoutExpanded,
    allPagedLoadoutsExpanded,
    toggleAllPagedLoadouts,
    showLoadoutEditor,
    loadoutDraft,
    loadoutIsNew,
    loadoutSaving,
    loadoutSaveError,
    deleteLoadoutId,
    loadoutDeleteTarget,
    showLoadoutDiscPicker,
    activeLoadoutDiscSlot,
    loadoutMissingSlots,
    loadoutEditorRows,
    discOptionsForSlot,
    openNewLoadout,
    openEditLoadout,
    openLoadoutDiscPicker,
    selectLoadoutDisc,
    clearLoadoutDiscSlot,
    cancelLoadoutEditor,
    saveLoadout,
    confirmDeleteLoadout,
    closeAllPresetOverlays,
  }
}
