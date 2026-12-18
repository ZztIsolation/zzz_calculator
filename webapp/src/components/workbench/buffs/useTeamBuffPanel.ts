import { computed, nextTick, onBeforeUnmount, ref, watch, type Ref } from "vue"
import { buffApplicabilityForAgent, ruleApplicabilityForAgent } from "@/utils/buffApplicability"
import { stripTrailingCoverageText } from "@/utils/coveragePercent"
import {
  hasImportedRuntimeOverride,
  hasImportedTeammateHistory,
  recordEnkaTeammateEdit,
  sameTeammateValue,
  syncEnkaTeammates,
  teammateImportStatus,
  teammateLoadoutOptions,
  teammateRecordSourceLabel,
  type TeammateSyncOperation,
  type TeammateSyncSummary,
} from "@/utils/enkaTeammates"
import { thumbnailForBuff } from "@/utils/assets"
import {
  clearManualTeammateKeys,
  hasManualTeammateKey,
  inferBuffPickerState,
  normalizeBuffPickerState,
  shouldAutoSelectTeammateBuff,
  teammateCinemaLevel,
  teammateOwnerId,
  ZHAO_ADDITIONAL_BUFF_ID,
  zhaoAdditionalAbilityConditionMet,
  type BuffPickerState,
} from "@/utils/teammateBuffPicker"
import { teammateBuffCandidates, teamWEngineBuffCandidates } from "@/utils/combatBuffs"
import { buffDisplayName, labelOf, specialtyLabel, statLabel } from "@/utils/format"
import {
  localizedText,
  runtimeEffectRules,
  runtimeStackGroups,
} from "@core/shared-combat.js"
import type { BuffDraftSession } from "./useBuffDraftSession"
import {
  buffSpecialty,
  buffText,
  isTeammateOwnedBuff,
  modifierLinesFor,
  normalizedTeamWEngineLevel,
  stripTeamWEngineName,
  teamGearDisplayName,
} from "./buffPickerHelpers"

export interface TeamBuffPanelDomRefs {
  wengineRegionRef: Ref<HTMLElement | null>
  disc4RegionRef: Ref<HTMLElement | null>
  teamWEngineSearchRef: Ref<any>
}

export function useTeamBuffPanel(
  session: BuffDraftSession,
  domRefs: TeamBuffPanelDomRefs,
) {
  const teamNavTarget = ref<"slot0" | "slot1" | "gear">("slot0")
  const teamActiveSlot = ref<0 | 1>(0)
  const teamPickingSlot = ref<0 | 1 | null>(null)
  const teamActiveGearDropdown = ref<null | "wengine" | "disc4">(null)
  const teamMoreOpenSlot = ref<0 | 1 | null>(null)
  const teamExpandedGearLoreIds = ref<Set<string>>(new Set())
  const teamGearEmptyCue = ref<{ wengine: boolean, disc4: boolean }>({ wengine: false, disc4: false })
  const teamGearCueShownForSession = ref(false)
  let teamGearCueTimer: ReturnType<typeof setTimeout> | null = null
  const teamSyncSummary = ref<TeammateSyncSummary>({ equipmentOwnerNames: {}, slotIssues: {}, autoNotes: [] })
  const teamSyncNotesOpen = ref(false)
  const teamWEngineQuery = ref("")
  const teamWEngineSpecialty = ref<string>("recommended")

  function clearTeamGearCueTimer() {
    if (teamGearCueTimer !== null) {
      clearTimeout(teamGearCueTimer)
      teamGearCueTimer = null
    }
  }

  function triggerTeamGearEmptyCue(wengine: boolean, disc4: boolean) {
    clearTeamGearCueTimer()
    teamGearEmptyCue.value = { wengine, disc4 }
    teamGearCueTimer = setTimeout(() => {
      teamGearEmptyCue.value = { wengine: false, disc4: false }
      teamGearCueTimer = null
    }, 2200)
  }

  function syncMetaWithDriveDiscs() {
    const props = session.props
    return props.meta?.driveDiscSets?.length || !props.driveDiscSets?.length
      ? props.meta
      : { ...(props.meta ?? {}), driveDiscSets: props.driveDiscSets }
  }

  function syncTeammates(operation: TeammateSyncOperation = { kind: "refresh" }) {
    if (!session.props.teammateSources) {
      teamSyncSummary.value = { equipmentOwnerNames: {}, slotIssues: {}, autoNotes: [] }
      return
    }
    const result = syncEnkaTeammates(
      {
        selectedBuffIds: [...session.draft.value],
        addedBuffs: session.draftAddedBuffs.value,
        runtimeInputs: session.draftRuntimeInputs.value,
        buffPickerState: session.draftBuffPickerState.value,
      },
      session.props.teammateSources,
      syncMetaWithDriveDiscs(),
      session.props.agentId ?? "",
      operation,
      session.props.wEngineId,
    )
    session.draft.value = new Set(result.payload.selectedBuffIds)
    session.draftAddedBuffs.value = result.payload.addedBuffs
    session.draftRuntimeInputs.value = result.payload.runtimeInputs
    session.draftBuffPickerState.value = result.payload.buffPickerState
    teamSyncSummary.value = result.syncSummary ?? { equipmentOwnerNames: {}, slotIssues: {}, autoNotes: [] }
  }

  function selectedTeamWEngineLevel(buff: any): number {
    const reference = session.draftAddedBuffs.value.find(
      item => item?.sourceKind === "wEngineTeam" && item?.id === buff?.id,
    )
    return normalizedTeamWEngineLevel(buff, reference?.wEngineModificationLevel)
  }

  function syncSelectedTeamWEngineReferences(candidates: any[] = []) {
    const candidateById = new Map(candidates.map(buff => [buff.id, buff]))
    const seen = new Set<string>()
    const next: any[] = []
    for (const item of session.draftAddedBuffs.value) {
      if (item?.sourceKind !== "wEngineTeam") {
        next.push(item)
        continue
      }
      const buff = candidateById.get(item.id)
      if (!buff || !session.draft.value.has(item.id)) {
        next.push(item)
        continue
      }
      if (seen.has(item.id)) continue
      seen.add(item.id)
      next.push({
        ...item,
        id: buff.id,
        sourceCategory: "wEngine",
        sourceKind: "wEngineTeam",
        wEngineModificationLevel: normalizedTeamWEngineLevel(buff, item.wEngineModificationLevel),
      })
    }
    for (const buff of candidates) {
      if (!session.draft.value.has(buff.id) || seen.has(buff.id)) continue
      next.push({
        id: buff.id,
        sourceCategory: "wEngine",
        sourceKind: "wEngineTeam",
        wEngineModificationLevel: normalizedTeamWEngineLevel(buff, buff.wEngineModificationLevel),
      })
    }
    session.draftAddedBuffs.value = next
  }

  function upsertTeamWEngineReference(buff: any, value: unknown = buff?.wEngineModificationLevel) {
    const level = normalizedTeamWEngineLevel(buff, value)
    let found = false
    const next = session.draftAddedBuffs.value.map(item => {
      if (item?.sourceKind !== "wEngineTeam" || item?.id !== buff.id) {
        return item
      }
      found = true
      return {
        ...item,
        sourceCategory: "wEngine",
        sourceKind: "wEngineTeam",
        wEngineModificationLevel: level,
      }
    })
    if (!found) {
      next.push({
        id: buff.id,
        sourceCategory: "wEngine",
        sourceKind: "wEngineTeam",
        wEngineModificationLevel: level,
      })
    }
    session.draftAddedBuffs.value = next
  }

  function removeTeamWEngineReference(id: string) {
    session.draftAddedBuffs.value = session.draftAddedBuffs.value.filter(
      item => item?.sourceKind !== "wEngineTeam" || item?.id !== id,
    )
  }

  function setTeamWEngineModificationLevel(buff: any, value: unknown) {
    session.resyncNotice.value = ""
    upsertTeamWEngineReference(buff, value)
    recordEnkaTeammateEdit(
      session.draftBuffPickerState.value,
      `engine:${buff.id}`,
      normalizedTeamWEngineLevel(buff, value),
    )
  }

  const teammateOwners = computed(() => {
    const owners = new Map<string, any>()
    for (const buff of session.groupedBuffs.value.teammate ?? []) {
      const id = teammateOwnerId(buff)
      if (id && id !== session.props.agentId && !owners.has(id)) owners.set(id, buff)
    }
    return [...owners].map(([value, buff]) => ({
      value,
      label: localizedText(buff.ownerName ?? buff.teammateName) || value,
      buff,
    }))
  })

  function teammateOptionsFor(index: number) {
    const otherId = session.draftBuffPickerState.value.teammateSlots[1 - index]?.teammateId
    return teammateOwners.value
      .filter(owner => owner.value !== otherId)
      .map(({ label, value, buff }) => ({
        label,
        value,
        attribute: buff.teammateAttribute ?? undefined,
        specialty: buff.teammateSpecialty ?? undefined,
        avatar: thumbnailForBuff(buff),
        aliases: Array.isArray(buff.aliases) ? buff.aliases : [],
        importStatus: teammateImportStatus(session.props.teammateSources, value),
      }))
  }

  function teammateCinemaSource(index: number): string {
    const slot = session.draftBuffPickerState.value.teammateSlots[index]
    if (!slot) return ""
    if (teammateImportStatus(session.props.teammateSources, slot.teammateId) !== "imported") return ""
    if (hasManualTeammateKey(session.draftBuffPickerState.value, `cinema:${slot.teammateId}`)
      || Object.prototype.hasOwnProperty.call(session.draftBuffPickerState.value.enka?.overrides ?? {}, `cinema:${slot.teammateId}`)) {
      return "用户修改"
    }
    return teammateRecordSourceLabel(session.props.teammateSources, slot.teammateId)
  }

  function teammateSourceLabel(buff: any): string {
    const owner = teammateOwnerId(buff)
    if (teammateImportStatus(session.props.teammateSources, owner) !== "imported") return ""
    const enabledKey = `enabled:${buff.id}`
    if (hasManualTeammateKey(session.draftBuffPickerState.value, enabledKey)
      || Object.prototype.hasOwnProperty.call(session.draftBuffPickerState.value.enka?.overrides ?? {}, enabledKey)
      || hasImportedRuntimeOverride(session.draftBuffPickerState.value, buff.id)) {
      return "用户修改"
    }
    return teammateRecordSourceLabel(session.props.teammateSources, owner)
  }

  const teamRailSlots = computed(() => session.draftBuffPickerState.value.teammateSlots.map((slot, index) => {
    const owner = slot ? teammateOwners.value.find(item => item.value === slot.teammateId) : null
    const agent = slot ? session.displayAgents.value.find((item: any) => item?.id === slot.teammateId) : null
    const name = slot
      ? (agent ? labelOf(agent) : (owner?.label ?? slot.teammateId))
      : ""
    const src = slot
      ? (owner ? thumbnailForBuff(owner.buff) : "")
      : ""
    const specialty = slot
      ? String(owner?.buff?.teammateSpecialty ?? agent?.specialty ?? "").trim()
      : ""
    const selectedSlotCount = slot
      ? (session.groupedBuffs.value.teammate ?? []).filter(
          buff => teammateOwnerId(buff) === slot.teammateId && session.draft.value.has(buff.id),
        ).length
      : 0
    const sourceTag = slot ? teammateCinemaSource(index) : ""
    return {
      index: index as 0 | 1,
      navKey: (index === 0 ? "slot0" : "slot1") as "slot0" | "slot1",
      label: index === 0 ? "队友一" : "队友二",
      shortLabel: `队友 ${index + 1}`,
      slot,
      name,
      src,
      specialty,
      specialtyText: specialty ? specialtyLabel(specialty) : "",
      selectedCount: selectedSlotCount,
      sourceTag,
    }
  }))

  const activeTeammateCount = computed(() =>
    session.draftBuffPickerState.value.teammateSlots.filter(Boolean).length,
  )

  const pickingTeamSlotIndex = computed<0 | 1>(() => teamPickingSlot.value ?? teamActiveSlot.value)
  const pickingTeamSlotEntry = computed(() => teamRailSlots.value[pickingTeamSlotIndex.value]!)

  const currentTeamSpecialties = computed(() => {
    const specs: string[] = []
    for (const item of teamRailSlots.value) {
      if (item.specialty && !specs.includes(item.specialty)) specs.push(item.specialty)
    }
    return specs
  })

  const selectedTeamWEngineBuffs = computed(() =>
    (session.groupedBuffs.value.teammateWEngine ?? []).filter(buff => session.draft.value.has(buff.id)),
  )

  const selectedTeamDriveDiscBuffs = computed(() =>
    (session.groupedBuffs.value.teammateDriveDisc ?? []).filter(buff => session.draft.value.has(buff.id)),
  )

  const selectedTeamWEngineChips = computed(() =>
    selectedTeamWEngineBuffs.value.map(buff => ({
      id: buff.id,
      name: stripTeamWEngineName(buff),
      icon: thumbnailForBuff(buff),
      roundIcon: false,
    })),
  )

  const selectedTeamDriveDiscChips = computed(() =>
    selectedTeamDriveDiscBuffs.value.map(buff => ({
      id: buff.id,
      name: buffDisplayName(buff),
      icon: thumbnailForBuff(buff),
      roundIcon: true,
    })),
  )

  const mobileGearPreviewIcons = computed(() => {
    const items: Array<{ id: string, src: string, name: string, round: boolean }> = []
    for (const buff of selectedTeamWEngineBuffs.value.slice(0, 2)) {
      items.push({ id: buff.id, src: thumbnailForBuff(buff), name: stripTeamWEngineName(buff), round: false })
    }
    for (const buff of selectedTeamDriveDiscBuffs.value.slice(0, Math.max(0, 3 - items.length))) {
      items.push({ id: buff.id, src: thumbnailForBuff(buff), name: buffDisplayName(buff), round: true })
    }
    return items
  })

  const teamWEngineSpecialtyChips = computed(() => {
    const present = [...new Set((session.groupedBuffs.value.teammateWEngine ?? []).map(buffSpecialty).filter(Boolean))]
    const order = ["support", "stun", "defense", "anomaly", "attack", "rupture", "armorer"]
    const ordered = [
      ...order.filter(item => present.includes(item)),
      ...present.filter(item => !order.includes(item)),
    ]
    return ordered.map(value => ({ value, label: specialtyLabel(value) || value }))
  })

  const filteredTeamWEnginePickerBuffs = computed(() => {
    const needle = teamWEngineQuery.value.trim().toLowerCase()
    const specs = currentTeamSpecialties.value
    const list = (session.groupedBuffs.value.teammateWEngine ?? []).filter(buff => {
      if (teamWEngineSpecialty.value !== "all" && teamWEngineSpecialty.value !== "recommended") {
        if (buffSpecialty(buff) !== teamWEngineSpecialty.value) return false
      }
      if (!needle) return true
      return buffText(buff).includes(needle)
    })
    if (teamWEngineSpecialty.value === "recommended" && specs.length) {
      return [...list].sort((left, right) => {
        const leftMatch = specs.includes(buffSpecialty(left)) ? 0 : 1
        const rightMatch = specs.includes(buffSpecialty(right)) ? 0 : 1
        if (leftMatch !== rightMatch) return leftMatch - rightMatch
        const leftPinned = session.pinnedIds.value.has(left.id) ? 0 : 1
        const rightPinned = session.pinnedIds.value.has(right.id) ? 0 : 1
        return leftPinned - rightPinned
      })
    }
    const pinned = list.filter(buff => session.pinnedIds.value.has(buff.id))
    return pinned.length ? [...pinned, ...list.filter(buff => !session.pinnedIds.value.has(buff.id))] : list
  })

  const effectSummaryById = computed(() => {
    const summaries = new Map<string, string>()
    const pool = [
      ...(session.groupedBuffs.value.teammate ?? []),
      ...(session.groupedBuffs.value.teammateWEngine ?? []),
      ...(session.groupedBuffs.value.teammateDriveDisc ?? []),
    ]
    for (const buff of pool) {
      summaries.set(String(buff?.id ?? ""), session.effectSummaryFor(buff))
    }
    return summaries
  })

  function summaryFor(buff: any): string {
    return effectSummaryById.value.get(String(buff?.id ?? "")) ?? ""
  }

  function setTeamGearDropdown(kind: "wengine" | "disc4", open: boolean) {
    if (open) {
      teamMoreOpenSlot.value = null
      if (teamGearEmptyCue.value[kind]) {
        teamGearEmptyCue.value = { ...teamGearEmptyCue.value, [kind]: false }
      }
      teamActiveGearDropdown.value = kind
      if (kind === "wengine") {
        if (!teamWEngineQuery.value.trim()) {
          teamWEngineSpecialty.value = currentTeamSpecialties.value.length ? "recommended" : "all"
        }
        void nextTick(() => {
          const inst = domRefs.teamWEngineSearchRef.value
          if (inst && typeof inst.focus === "function") inst.focus()
        })
      }
    } else if (teamActiveGearDropdown.value === kind) {
      teamActiveGearDropdown.value = null
    }
  }

  function jumpOrOpenMobileGear(kind: "wengine" | "disc4") {
    teamNavTarget.value = "gear"
    const count = kind === "wengine"
      ? selectedTeamWEngineBuffs.value.length
      : selectedTeamDriveDiscBuffs.value.length
    if (!count) {
      void nextTick(() => setTeamGearDropdown(kind, true))
      return
    }
    void nextTick(() => {
      const el = kind === "wengine" ? domRefs.wengineRegionRef.value : domRefs.disc4RegionRef.value
      if (el && typeof el.scrollIntoView === "function") {
        el.scrollIntoView({ block: "start", behavior: "auto" })
      }
    })
  }

  function setTeamSlotMoreOpen(slotIndex: 0 | 1, open: boolean) {
    if (open) {
      teamActiveGearDropdown.value = null
      teamMoreOpenSlot.value = slotIndex
    } else if (teamMoreOpenSlot.value === slotIndex) {
      teamMoreOpenSlot.value = null
    }
  }

  function selectTeamNav(target: "slot0" | "slot1" | "gear") {
    teamNavTarget.value = target
    teamMoreOpenSlot.value = null
    if (target === "gear") return
    teamActiveGearDropdown.value = null
    const idx: 0 | 1 = target === "slot1" ? 1 : 0
    teamActiveSlot.value = idx
    teamPickingSlot.value = session.draftBuffPickerState.value.teammateSlots[idx] ? null : idx
  }

  function openTeamSlotPicker(index: 0 | 1) {
    teamMoreOpenSlot.value = null
    teamActiveGearDropdown.value = null
    teamActiveSlot.value = index
    teamNavTarget.value = index === 1 ? "slot1" : "slot0"
    teamPickingSlot.value = index
  }

  function cancelTeamSlotPicker() {
    const currentIdx = teamPickingSlot.value ?? teamActiveSlot.value
    teamPickingSlot.value = null
    const slots = session.draftBuffPickerState.value.teammateSlots
    if (!slots[currentIdx]) {
      const otherIdx: 0 | 1 = currentIdx === 0 ? 1 : 0
      if (slots[otherIdx]) {
        teamActiveSlot.value = otherIdx
        teamNavTarget.value = otherIdx === 1 ? "slot1" : "slot0"
      }
    }
  }

  function setTeammateSlot(index: number, value: string | null) {
    const teammateId = String(value ?? "").trim()
    const slots = session.draftBuffPickerState.value.teammateSlots
    const previousId = slots[index]?.teammateId
    if ((previousId ?? "") === teammateId || (teammateId && (slots[1 - index]?.teammateId === teammateId
      || !teammateOwners.value.some(owner => owner.value === teammateId)))) return

    recordEnkaTeammateEdit(session.draftBuffPickerState.value, `slot:${index}:teammateId`, teammateId || null, previousId || null)

    if (previousId) {
      const meta = session.props.meta ?? {}
      const allCandidates = teammateBuffCandidates({
        ...meta,
        displayTeammateCombatBuffGroups: meta.teammateCombatBuffGroups ?? meta.displayTeammateCombatBuffGroups,
        displayCombatBuffs: meta.combatBuffs ?? meta.displayCombatBuffs,
      })
      const ids = new Set([...(session.groupedBuffs.value.teammate ?? []), ...allCandidates]
        .filter(buff => teammateOwnerId(buff) === previousId).map(buff => buff.id))
      const otherSlotId = slots[1 - index]?.teammateId ?? ""
      const otherImportedEngineId = otherSlotId
        && teammateImportStatus(session.props.teammateSources, otherSlotId) === "imported"
        ? session.props.teammateSources?.history?.[otherSlotId]?.snapshot?.wEngine?.id
        : null
      const sharedEngineBuffId = otherImportedEngineId ? `wEngine:${otherImportedEngineId}.team` : ""
      const previousOwnedKeys = new Set(
        Object.entries(session.draftBuffPickerState.value.enka?.owners ?? {})
          .filter(([, owner]) => owner === previousId)
          .map(([key]) => key),
      )
      const previousEngineId = teammateImportStatus(session.props.teammateSources, previousId) === "imported"
        ? session.props.teammateSources?.history?.[previousId]?.snapshot?.wEngine?.id
        : null
      const previousEngineBuffId = previousEngineId ? `wEngine:${previousEngineId}.team` : ""
      if (previousEngineBuffId && previousEngineBuffId !== sharedEngineBuffId) {
        previousOwnedKeys.add(`enabled:${previousEngineBuffId}`)
        previousOwnedKeys.add(`engine:${previousEngineBuffId}`)
        previousOwnedKeys.add(`runtime:${previousEngineBuffId}`)
      }
      clearManualTeammateKeys(session.draftBuffPickerState.value, key => key === `cinema:${previousId}`
        || previousOwnedKeys.has(key)
        || [...ids].some(id => key === `enabled:${id}` || key === `runtime:${id}` || key === `engine:${id}`))
      session.draft.value = new Set([...session.draft.value].filter(id => !ids.has(id)))
      session.draftRuntimeInputs.value = Object.fromEntries(Object.entries(session.draftRuntimeInputs.value)
        .filter(([id]) => !ids.has(id) && id !== `teammate:${previousId}`))
    }
    const specialtiesForSlots = (targetSlots: BuffPickerState["teammateSlots"]) => [
      session.selectedAgent.value?.specialty,
      ...targetSlots.map(slot => {
        if (!slot) return ""
        const owner = teammateOwners.value.find(item => item.value === slot.teammateId)
        const agent = session.displayAgents.value.find((item: any) => item?.id === slot.teammateId)
        return owner?.buff?.teammateSpecialty ?? agent?.specialty ?? ""
      }),
    ]
    const previousTeamSpecialties = specialtiesForSlots(slots)
    const nextSlots = [...slots] as BuffPickerState["teammateSlots"]
    nextSlots[index] = teammateId ? { teammateId, cinemaLevel: 0 } : null
    session.draftBuffPickerState.value = { ...session.draftBuffPickerState.value, teammateSlots: nextSlots }
    const nextTeamSpecialties = specialtiesForSlots(nextSlots)
    if (teammateId) {
      for (const buff of session.groupedBuffs.value.teammate ?? []) {
        if (teammateOwnerId(buff) === teammateId && shouldAutoSelectTeammateBuff(buff, nextTeamSpecialties)) {
          session.toggle(buff.id, true, false)
        }
      }
    }
    const zhaoInOtherSlot = nextSlots.some((slot, slotIdx) => slotIdx !== index && slot?.teammateId === "zhao")
    if (zhaoInOtherSlot) {
      const hasZhaoCohesion = (session.groupedBuffs.value.teammate ?? []).some(
        buff => buff?.id === ZHAO_ADDITIONAL_BUFF_ID,
      )
      if (hasZhaoCohesion) {
        const manualKey = `enabled:${ZHAO_ADDITIONAL_BUFF_ID}`
        const isManualChoice = hasManualTeammateKey(session.draftBuffPickerState.value, manualKey)
          || Object.prototype.hasOwnProperty.call(session.draftBuffPickerState.value.enka?.overrides ?? {}, manualKey)
        const isImportedZhao = teammateImportStatus(session.props.teammateSources, "zhao") === "imported"
        const prevConditionMet = zhaoAdditionalAbilityConditionMet(previousTeamSpecialties)
        const nextConditionMet = zhaoAdditionalAbilityConditionMet(nextTeamSpecialties)
        if (isImportedZhao) {
          // Imported Zhao baseline is computed directly inside syncTeammates() below;
          // only clear a prior manual ON override if the qualifying 3rd teammate was just removed.
          if (prevConditionMet && !nextConditionMet && session.draft.value.has(ZHAO_ADDITIONAL_BUFF_ID)) {
            clearManualTeammateKeys(session.draftBuffPickerState.value, key => key === manualKey)
            if (session.draftBuffPickerState.value.enka?.overrides) {
              delete session.draftBuffPickerState.value.enka.overrides[manualKey]
            }
          }
        } else if (!nextConditionMet) {
          const currentlySelected = session.draft.value.has(ZHAO_ADDITIONAL_BUFF_ID)
          if (!isManualChoice || (prevConditionMet && currentlySelected)) {
            session.toggle(ZHAO_ADDITIONAL_BUFF_ID, false, false)
            if (prevConditionMet && isManualChoice && currentlySelected) {
              clearManualTeammateKeys(session.draftBuffPickerState.value, key => key === manualKey)
            }
          }
        } else if (!isManualChoice) {
          session.toggle(ZHAO_ADDITIONAL_BUFF_ID, true, false)
        }
      }
    }
    session.resyncNotice.value = ""
    syncTeammates({ kind: "select", slotIndex: index })
  }

  function pickTeammateFromInline(teammateId: string) {
    const idx: 0 | 1 = teamPickingSlot.value ?? teamActiveSlot.value
    const previousCount = session.draftBuffPickerState.value.teammateSlots.filter(Boolean).length
    setTeammateSlot(idx, teammateId)
    teamActiveSlot.value = idx
    teamNavTarget.value = idx === 1 ? "slot1" : "slot0"
    teamPickingSlot.value = null
    const nextCount = session.draftBuffPickerState.value.teammateSlots.filter(Boolean).length
    if (previousCount < 2 && nextCount === 2 && !teamGearCueShownForSession.value) {
      teamGearCueShownForSession.value = true
      const emptyW = selectedTeamWEngineBuffs.value.length === 0
      const emptyD = selectedTeamDriveDiscBuffs.value.length === 0
      if (emptyW || emptyD) {
        triggerTeamGearEmptyCue(emptyW, emptyD)
      }
    }
  }

  function clearTeamSlot(index: 0 | 1) {
    teamMoreOpenSlot.value = null
    setTeammateSlot(index, null)
    teamActiveSlot.value = index
    teamNavTarget.value = index === 1 ? "slot1" : "slot0"
    teamPickingSlot.value = index
  }

  function setTeammateCinema(index: number, value: number) {
    const slot = session.draftBuffPickerState.value.teammateSlots[index]
    const cinemaLevel = Math.max(0, Math.min(6, Math.trunc(Number(value) || 0)))
    if (!slot || slot.cinemaLevel === cinemaLevel) return
    session.resyncNotice.value = ""
    recordEnkaTeammateEdit(session.draftBuffPickerState.value, `cinema:${slot.teammateId}`, cinemaLevel, slot.cinemaLevel)
    const slots = [...session.draftBuffPickerState.value.teammateSlots] as BuffPickerState["teammateSlots"]
    slots[index] = { ...slot, cinemaLevel }
    session.draftBuffPickerState.value = { ...session.draftBuffPickerState.value, teammateSlots: slots }
    if (teammateImportStatus(session.props.teammateSources, slot.teammateId) === "imported") {
      syncTeammates({ kind: "cinema", slotIndex: index })
      return
    }
    for (const buff of session.groupedBuffs.value.teammate ?? []) {
      const level = teammateCinemaLevel(buff)
      if (teammateOwnerId(buff) === slot.teammateId && level !== null) {
        session.toggle(buff.id, level <= cinemaLevel, false)
      }
    }
  }

  function setTeammateLoadout(index: number, value: string | null) {
    const slot = session.draftBuffPickerState.value.teammateSlots[index]
    if (!slot) return
    session.resyncNotice.value = ""
    recordEnkaTeammateEdit(session.draftBuffPickerState.value, `loadout:${index}`, value || null)
    if (value) slot.loadoutId = value
    else delete slot.loadoutId
    syncTeammates()
  }

  const hasSelectedImportedTeammate = computed(() =>
    session.draftBuffPickerState.value.teammateSlots.some(slot =>
      Boolean(slot && slot.teammateId !== session.props.agentId
        && teammateImportStatus(session.props.teammateSources, slot.teammateId) === "imported"),
    ),
  )

  const canResyncTeammates = computed(() => {
    if (!session.props.show || !session.props.teammateSources || !hasSelectedImportedTeammate.value) {
      return false
    }
    const currentSelected = [...session.draft.value].sort()
    const resynced = syncEnkaTeammates(
      {
        selectedBuffIds: [...session.draft.value],
        addedBuffs: session.draftAddedBuffs.value,
        runtimeInputs: session.draftRuntimeInputs.value,
        buffPickerState: session.draftBuffPickerState.value,
      },
      session.props.teammateSources,
      syncMetaWithDriveDiscs(),
      session.props.agentId ?? "",
      { kind: "resync" },
      session.props.wEngineId,
    ).payload

    const sortAddedBuffs = (items: any[] | undefined) => [...(items ?? [])].sort((left, right) => {
      const leftKey = `${String(left?.sourceKind ?? "")}:${String(left?.id ?? "")}`
      const rightKey = `${String(right?.sourceKind ?? "")}:${String(right?.id ?? "")}`
      return leftKey.localeCompare(rightKey)
    })
    const resyncedSelected = [...(resynced.selectedBuffIds ?? [])].sort()
    if (!sameTeammateValue(currentSelected, resyncedSelected)) return true
    if (!sameTeammateValue(sortAddedBuffs(session.draftAddedBuffs.value), sortAddedBuffs(resynced.addedBuffs))) return true
    if (!sameTeammateValue(session.draftRuntimeInputs.value, resynced.runtimeInputs)) return true
    if (!sameTeammateValue(session.draftBuffPickerState.value.teammateSlots, resynced.buffPickerState?.teammateSlots)) return true

    const slots = session.draftBuffPickerState.value.teammateSlots
    for (let index = 0; index < slots.length; index += 1) {
      if (teammateCinemaSource(index) === "用户修改") return true
    }
    const activeImportedOwners = new Set(
      slots
        .filter(slot => slot && slot.teammateId !== session.props.agentId
          && teammateImportStatus(session.props.teammateSources, slot.teammateId) === "imported")
        .map(slot => slot!.teammateId),
    )
    for (const buff of session.groupedBuffs.value.teammate ?? []) {
      if (activeImportedOwners.has(teammateOwnerId(buff)) && teammateSourceLabel(buff) === "用户修改") return true
    }
    return false
  })

  const resyncTeammateTooltip = computed(() => {
    if (!hasSelectedImportedTeammate.value) {
      return "当前未选择已导入资料的队友。"
    }
    if (!canResyncTeammates.value) {
      return "当前队友配置已与导入数据一致，无需重置（仅同步影画、技能等级、音擎、Buff 勾选与驱动盘，保留手填面板与覆盖率）。"
    }
    return "将当前队友的影画、技能等级、音擎、Buff 勾选与驱动盘恢复为最近一次导入的数据（保留手填面板与覆盖率，点「应用选择」后生效）。"
  })

  function resyncTeammatesFromImport() {
    if (!canResyncTeammates.value) return
    syncTeammates({ kind: "resync" })
    teamMoreOpenSlot.value = null
    session.resyncNotice.value = "已重置为导入配置，点击「应用选择」后生效。"
  }

  const teamSlotBuffGroupsByIndex = computed(() => teamRailSlots.value.map(entry => {
    const slot = entry.slot
    if (!slot) {
      return { regular: [] as any[], cinema: [] as any[], all: [] as any[] }
    }
    const all = (session.groupedBuffs.value.teammate ?? []).filter(
      buff => teammateOwnerId(buff) === slot.teammateId,
    )
    const regular: any[] = []
    const cinemaItems: Array<{ buff: any, level: number, order: number }> = []
    all.forEach((buff, order) => {
      const level = teammateCinemaLevel(buff)
      if (level === null) {
        regular.push(buff)
      } else {
        cinemaItems.push({ buff, level, order })
      }
    })
    cinemaItems.sort((left, right) => (left.level - right.level) || (left.order - right.order))
    const cinema = cinemaItems.map(item => item.buff)
    return { regular, cinema, all }
  }))

  function teamSlotBuffGroups(index: 0 | 1) {
    return teamSlotBuffGroupsByIndex.value[index] ?? { regular: [], cinema: [], all: [] }
  }

  function teamSlotIssues(index: 0 | 1) {
    return teamSyncSummary.value.slotIssues[index] ?? []
  }

  function teamSlotLoadoutOptions(index: 0 | 1) {
    const slot = teamRailSlots.value[index]?.slot
    if (!slot || !session.props.teammateSources) return []
    const base = teammateLoadoutOptions(session.props.teammateSources, slot.teammateId)
    if (slot.loadoutId && !base.some(option => option.value === slot.loadoutId)) {
      return [{ label: "已失效的驱动盘方案", value: slot.loadoutId, disabled: true }, ...base]
    }
    return base
  }

  function showTeamSlotLoadout(index: 0 | 1): boolean {
    const slot = teamRailSlots.value[index]?.slot
    if (!slot || !session.props.teammateSources) return false
    return teamSlotLoadoutOptions(index).length > 0
      || teammateImportStatus(session.props.teammateSources, slot.teammateId) === "imported"
      || Boolean(slot.loadoutId)
  }

  function showTeamSlotMoreMenu(index: 0 | 1): boolean {
    return showTeamSlotLoadout(index) || hasImportedTeammateHistory(session.props.teammateSources)
  }

  function isTeamGearLoreExpanded(id: string): boolean {
    return teamExpandedGearLoreIds.value.has(id)
  }

  function toggleTeamGearLore(id: string) {
    const next = new Set(teamExpandedGearLoreIds.value)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    teamExpandedGearLoreIds.value = next
  }

  function teamEffectRowsFor(buff: any) {
    return session.effectRowsFor(buff).map(row => ({
      ...row,
      applicability: ruleApplicabilityForAgent(row.rule, session.selectedAgent.value, session.props.meta),
    }))
  }

  function teamBuffApplicabilityFor(buff: any) {
    return buffApplicabilityForAgent(
      teamEffectRowsFor(buff),
      modifierLinesFor(buff),
      session.selectedAgent.value,
    )
  }

  function teamGearRuleText(buff: any, row: { rule: any, text: string, coverage: any }): string {
    const stacks = runtimeStackGroups(buff)
    const rows = session.effectRowsFor(buff)
    const allStacked = rows.length > 0 && rows.every(item => item.rule?.type === "stacked")
    return stripTrailingCoverageText(row.text, {
      hasCoverage: Boolean(row.coverage),
      hasStacks: stacks.length > 0,
      allRulesStacked: allStacked,
    })
  }

  function teamGearCoverageAriaLabel(buff: any, row: { rule: any, text: string, coverage: any }): string {
    const gearName = teamGearDisplayName(buff)
    const rows = session.effectRowsFor(buff)
    if (rows.length <= 1) return `${gearName}覆盖率`
    return `${gearName} ${teamGearRuleText(buff, row)}覆盖率`
  }

  function driveDiscTileShortStat(buff: any): string {
    const rules = runtimeEffectRules(buff, session.runtimeFor(buff))
    const first = rules[0]
    if (first) {
      const statShort: Record<string, string> = {
        dmgBonus: "增伤",
        critDmg: "暴伤",
        sharpDmgBonus: "锐化增伤",
        atkPct: "攻击",
        atkFlat: "攻击",
        anomalyProficiency: "精通",
        enemyDefReduction: "减防",
        penRatio: "穿透",
      }
      const label = statShort[String(first.stat ?? "")] || statLabel(String(first.stat ?? ""))
      const unit = first.stat === "atkFlat" || first.stat === "anomalyProficiency" ? "" : "%"
      if (first.type === "stacked" && Number(first.valuePerStack) > 0 && Number(first.maxStacks) > 0) {
        const total = Number(first.valuePerStack) * Number(first.maxStacks)
        const val = Number.isInteger(total) ? String(total) : total.toFixed(1).replace(/\.0$/, "")
        return `满层${label} +${val}${unit}`
      }
      if (Number.isFinite(Number(first.value)) && Number(first.value) > 0) {
        const v = Number(first.value)
        const val = Number.isInteger(v) ? String(v) : v.toFixed(1).replace(/\.0$/, "")
        return `${first.stat === "sharpDmgBonus" ? "" : "全队"}${label} +${val}${unit}`
      }
    }
    return summaryFor(buff)
  }

  const hasActiveOverlay = computed(() =>
    teamActiveGearDropdown.value !== null
    || teamMoreOpenSlot.value !== null
    || (teamPickingSlot.value !== null && activeTeammateCount.value > 0),
  )

  function initializeTeamSession() {
    const props = session.props
    const candidates = teamWEngineBuffCandidates(props.meta, props.wEngineId, session.draftAddedBuffs.value)
    const candidateIds = new Set(candidates.map((buff: any) => buff.id))
    const selected = new Set(session.draft.value)
    for (const item of session.draftAddedBuffs.value) {
      if (item?.sourceKind === "wEngineTeam" && candidateIds.has(item.id)) {
        selected.add(item.id)
      }
    }
    session.draft.value = selected
    session.draftBuffPickerState.value = normalizeBuffPickerState(props.buffPickerState)
      ?? inferBuffPickerState(session.groupedBuffs.value.teammate ?? [], selected)
    syncSelectedTeamWEngineReferences(candidates)
    syncTeammates()

    clearTeamGearCueTimer()
    teamGearEmptyCue.value = { wengine: false, disc4: false }
    teamSyncNotesOpen.value = false
    teamWEngineQuery.value = ""
    teamExpandedGearLoreIds.value = new Set()
    teamActiveGearDropdown.value = null
    teamMoreOpenSlot.value = null

    const slots = session.draftBuffPickerState.value.teammateSlots
    teamGearCueShownForSession.value = Boolean(slots[0]?.teammateId && slots[1]?.teammateId)
    const target = props.initialTeamTarget
      ?? (props.initialTab === "teammateWEngine"
        ? "wengine"
        : props.initialTab === "teammateDriveDisc"
          ? "disc4"
          : "slot0")
    const isEmptyTeam = !slots[0] && !slots[1]
    if (target === "slot1") {
      teamActiveSlot.value = 1
      teamNavTarget.value = "slot1"
      teamPickingSlot.value = slots[1] ? null : 1
    } else if (target === "wengine" || target === "disc4") {
      teamActiveSlot.value = slots[0] ? 0 : (slots[1] ? 1 : 0)
      teamNavTarget.value = "gear"
      teamPickingSlot.value = isEmptyTeam ? 0 : null
      void nextTick(() => setTeamGearDropdown(target, true))
    } else {
      const defaultIdx: 0 | 1 = slots[0] ? 0 : (slots[1] ? 1 : 0)
      teamActiveSlot.value = defaultIdx
      teamNavTarget.value = defaultIdx === 1 ? "slot1" : "slot0"
      teamPickingSlot.value = isEmptyTeam ? 0 : null
    }
    teamWEngineSpecialty.value = currentTeamSpecialties.value.length ? "recommended" : "all"

    session.resetPinnedIds()
    session.rebaselineSnapshot()
  }

  session.registerScopeHooks({
    onToggle(id, checked, buff, recordManual) {
      if (recordManual && isTeammateOwnedBuff(buff)) {
        recordEnkaTeammateEdit(session.draftBuffPickerState.value, `enabled:${id}`, checked)
      }
      if (checked) {
        if (buff?.isTeammateWEngine) {
          upsertTeamWEngineReference(buff)
        }
      } else {
        if (teamExpandedGearLoreIds.value.has(id)) {
          const nextLore = new Set(teamExpandedGearLoreIds.value)
          nextLore.delete(id)
          teamExpandedGearLoreIds.value = nextLore
        }
        if (buff?.isTeammateWEngine) {
          removeTeamWEngineReference(id)
        }
      }
    },
    onUpdateRuntime(buff, runtime, previousRuntime) {
      if (isTeammateOwnedBuff(buff)) {
        recordEnkaTeammateEdit(session.draftBuffPickerState.value, `runtime:${buff.id}`, runtime, previousRuntime)
      }
    },
    onBeforeApply() {
      syncTeammates()
      const candidates = session.groupedBuffs.value.teammateWEngine ?? []
      syncSelectedTeamWEngineReferences(candidates)
      const availableIds = new Set(candidates.map((buff: any) => buff.id))
      const addedBuffs = session.draftAddedBuffs.value.filter(item =>
        item?.sourceKind !== "wEngineTeam"
        || !availableIds.has(item.id)
        || session.draft.value.has(item.id),
      )
      return {
        addedBuffs,
        buffPickerState: normalizeBuffPickerState(session.draftBuffPickerState.value)!,
      }
    },
  })

  if (session.props.show) {
    initializeTeamSession()
  }

  watch(() => session.props.show, value => {
    if (value) {
      initializeTeamSession()
    } else {
      clearTeamGearCueTimer()
      teamGearEmptyCue.value = { wengine: false, disc4: false }
      teamActiveGearDropdown.value = null
      teamMoreOpenSlot.value = null
    }
  })

  onBeforeUnmount(() => {
    clearTeamGearCueTimer()
    session.registerScopeHooks(null)
  })

  return {
    teamNavTarget,
    teamActiveSlot,
    teamPickingSlot,
    teamActiveGearDropdown,
    teamMoreOpenSlot,
    teamGearEmptyCue,
    teamSyncSummary,
    teamSyncNotesOpen,
    teamWEngineQuery,
    teamWEngineSpecialty,
    teamRailSlots,
    activeTeammateCount,
    pickingTeamSlotIndex,
    pickingTeamSlotEntry,
    currentTeamSpecialties,
    selectedTeamWEngineBuffs,
    selectedTeamDriveDiscBuffs,
    selectedTeamWEngineChips,
    selectedTeamDriveDiscChips,
    mobileGearPreviewIcons,
    teamWEngineSpecialtyChips,
    filteredTeamWEnginePickerBuffs,
    canResyncTeammates,
    resyncTeammateTooltip,
    hasActiveOverlay,
    summaryFor,
    selectTeamNav,
    openTeamSlotPicker,
    cancelTeamSlotPicker,
    pickTeammateFromInline,
    clearTeamSlot,
    teammateOptionsFor,
    setTeammateCinema,
    setTeammateLoadout,
    showTeamSlotLoadout,
    showTeamSlotMoreMenu,
    teamSlotIssues,
    teamSlotLoadoutOptions,
    setTeamSlotMoreOpen,
    resyncTeammatesFromImport,
    teamSlotBuffGroups,
    teamEffectRowsFor,
    teamBuffApplicabilityFor,
    jumpOrOpenMobileGear,
    setTeamGearDropdown,
    selectedTeamWEngineLevel,
    setTeamWEngineModificationLevel,
    isTeamGearLoreExpanded,
    toggleTeamGearLore,
    teamGearRuleText,
    teamGearCoverageAriaLabel,
    driveDiscTileShortStat,
  }
}
