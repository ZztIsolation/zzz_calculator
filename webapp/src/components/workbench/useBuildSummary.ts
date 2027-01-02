import { buildDefaultLoadoutName } from "@/utils/loadoutNaming"
import { DEFAULT_TARGET_DEFENSE } from "@core/damageTargetPresets.js"
import { computed, readonly } from "vue"
import { thumbnailForAgent, thumbnailForBuff } from "@/utils/assets"
import { buildCombatBuffGroups, type BuffCategory } from "@/utils/combatBuffs"
import { resolveSharedMechanismRuntimeInputs } from "@/utils/sharedMechanismUi"
import { inferBuffPickerState, normalizeBuffPickerState, type TeammateSlot } from "@/utils/teammateBuffPicker"
import { labelOf, textOf } from "@/utils/format"
import { isCustomBuffEnabled } from "@core/shared-combat.js"
import { type WorkbenchSession } from "@/workbench/workbenchLifecycle"

export function useBuildSummary(session: WorkbenchSession) {
  const { catalogStore, buildStore, selectedAgent } = session.context
  const { activeBuffIdsForPanel } = session.optimization

  const selectedWEngine = computed(() => catalogStore.displayWEngines.find((item: any) => item.id === buildStore.wEngineId))
  const selectedSkillCatalog = computed(() => catalogStore.displayAgentSkills.find((item: any) => item.id === buildStore.agentId || item.agentId === buildStore.agentId))

  const selectedDamageEvent = computed(() => {
    const events = buildStore.damageConfig.events ?? []
    const event = events.find(item => item.id === buildStore.damageConfig.selectedEventId) ?? events[0]
    return !event || event.kind === "skillGroup" ? undefined : readonly(event)
  })
  const currentDamageElement = computed(() => selectedDamageEvent.value?.damageElement ?? selectedAgent.value?.damageElement ?? selectedAgent.value?.attribute ?? "physical")

  const activeBuffIdSet = computed(() => new Set(activeBuffIdsForPanel.value))
  const combatBuffGroupsForWorkbench = computed(() => buildCombatBuffGroups({
    meta: catalogStore.meta,
    catalogBuffs: catalogStore.combatBuffs,
    driveDiscSets: catalogStore.displayDriveDiscSets,
    agentId: buildStore.agentId,
    coreSkillLevel: String(buildStore.coreSkillLevel),
    cinemaLevel: buildStore.cinemaLevel,
    potentialLevel: buildStore.potentialLevel,
    wEngineId: buildStore.wEngineId,
    wEngineModificationLevel: buildStore.wEngineModificationLevel,
    addedBuffs: buildStore.addedBuffs,
    skillLevels: buildStore.skillLevels,
  }))
  const activeSharedMechanismConflicts = computed(() => resolveSharedMechanismRuntimeInputs(
    buildStore.runtimeInputs,
    [
      ...(combatBuffGroupsForWorkbench.value.self ?? []),
      ...(combatBuffGroupsForWorkbench.value.teammate ?? []),
    ],
    {
      buffPickerState: buildStore.buffPickerState,
      activeBuffIds: activeBuffIdsForPanel.value,
    },
  ).conflicts)
  function countActiveBuffsInCategory(category: BuffCategory): number {
    const active = activeBuffIdSet.value
    return (combatBuffGroupsForWorkbench.value[category] ?? []).filter((buff: any) => active.has(buff.id)).length
  }
  const selfBuffCount = computed(() => countActiveBuffsInCategory("self"))
  const selfWEngineBuffCount = computed(() => countActiveBuffsInCategory("selfWEngine"))
  const characterBuffCount = computed(() => selfBuffCount.value + selfWEngineBuffCount.value)
  const teammateBuffCount = computed(() => countActiveBuffsInCategory("teammate"))
  const teammateWEngineBuffCount = computed(() => countActiveBuffsInCategory("teammateWEngine"))
  const teammateDriveDiscBuffCount = computed(() => countActiveBuffsInCategory("teammateDriveDisc"))
  const teamTotalBuffCount = computed(() => teammateBuffCount.value + teammateWEngineBuffCount.value + teammateDriveDiscBuffCount.value)
  const fieldBuffCount = computed(() => countActiveBuffsInCategory("field"))
  const bossBuffCount = computed(() => countActiveBuffsInCategory("boss"))
  const customTotalBuffCount = computed(() => buildStore.addedBuffs
    .filter((buff: any) => buff?.sourceKind === "custom").length)
  const customAddedBuffCount = computed(() => buildStore.addedBuffs
    .filter((buff: any) => buff?.sourceKind === "custom" && isCustomBuffEnabled(buff)).length)
  const envTotalBuffCount = computed(() => fieldBuffCount.value + bossBuffCount.value + customAddedBuffCount.value)
  const activeFieldBuff = computed(() => {
    const active = activeBuffIdSet.value
    return (combatBuffGroupsForWorkbench.value.field ?? []).find((buff: any) => active.has(buff.id)) ?? null
  })
  const activeBossBuff = computed(() => buildStore.activeBossBuff(catalogStore.meta))
  const envCategoryPills = computed(() => [
    {
      key: "field" as const,
      label: "场地",
      active: Boolean(activeFieldBuff.value),
      text: activeFieldBuff.value ? labelOf(activeFieldBuff.value) : "未选",
    },
    {
      key: "boss" as const,
      label: "Boss",
      active: Boolean(activeBossBuff.value),
      text: activeBossBuff.value ? (textOf(activeBossBuff.value.bossName) || labelOf(activeBossBuff.value)) : "未选",
    },
    {
      key: "custom" as const,
      label: "自定义",
      active: customAddedBuffCount.value > 0,
      text: customTotalBuffCount.value > 0
        ? (customAddedBuffCount.value < customTotalBuffCount.value
          ? `${customAddedBuffCount.value}/${customTotalBuffCount.value}`
          : `${customAddedBuffCount.value} 项`)
        : "0",
    },
  ])
  const envSummaryText = computed(() => {
    const parts: string[] = []
    if (fieldBuffCount.value) parts.push(`场地 ${fieldBuffCount.value}`)
    if (bossBuffCount.value) parts.push(`Boss ${bossBuffCount.value}`)
    if (customAddedBuffCount.value) {
      parts.push(customAddedBuffCount.value < customTotalBuffCount.value
        ? `自定义 ${customAddedBuffCount.value}/${customTotalBuffCount.value}`
        : `自定义 ${customAddedBuffCount.value}`)
    } else if (customTotalBuffCount.value) {
      parts.push(`自定义 0/${customTotalBuffCount.value}`)
    }
    return parts.length ? parts.join(" · ") : "未启用场地、Boss 或自定义增益"
  })

  type ResolvedTeammateSlotItem = {
    index: 0 | 1
    slot: TeammateSlot | null
    id: string
    name: string
    src: string
    meta: string
  }

  const resolvedTeammateSlots = computed<ResolvedTeammateSlotItem[]>(() => {
    const candidates = combatBuffGroupsForWorkbench.value.teammate
    const normalized = normalizeBuffPickerState(buildStore.buffPickerState)
    const rawSlots = normalized
      ? normalized.teammateSlots
      : inferBuffPickerState(candidates, activeBuffIdsForPanel.value).teammateSlots
    const agents = catalogStore.meta?.agents ?? []
    const active = activeBuffIdSet.value
    return ([0, 1] as const).map(index => {
      const slot = rawSlots[index] ?? null
      if (!slot?.teammateId) {
        return { index, slot: null, id: "", name: "", src: "", meta: "" }
      }
      const id = slot.teammateId
      const agent = agents.find((item: any) => item.id === id)
      const sampleBuff = candidates.find((buff: any) => String(buff?.ownerId ?? buff?.teammateId ?? "") === id)
      const ownerActiveCount = candidates.filter((buff: any) =>
        String(buff?.ownerId ?? buff?.teammateId ?? "") === id && active.has(buff.id)).length
      const name = agent
        ? labelOf(agent)
        : (sampleBuff?.ownerName ? labelOf({ name: sampleBuff.ownerName }) : id)
      const src = agent
        ? thumbnailForAgent(agent)
        : (sampleBuff ? thumbnailForBuff(sampleBuff) : "")
      const meta = ownerActiveCount > 0
        ? `${slot.cinemaLevel} 影 · ${ownerActiveCount} 项`
        : `${slot.cinemaLevel} 影`
      return { index, slot, id, name, src, meta }
    })
  })

  function defaultLoadoutName() {
    return buildDefaultLoadoutName({
      wEngineName: selectedWEngine.value ? labelOf(selectedWEngine.value) : "",
      teammateNames: resolvedTeammateSlots.value.map(item => item.name).filter(Boolean),
      existingNames: session.calculation.currentAgentLoadouts.value.map((item: any) => String(item?.name ?? "")),
    })
  }

  const hasAnyTeammateConfig = computed(() =>
    resolvedTeammateSlots.value.some(item => Boolean(item.slot))
    || teamTotalBuffCount.value > 0,
  )

  const effectiveTargetConfig = computed(() => buildStore.effectiveTargetConfig(catalogStore.meta))

  const activeLinkedBoss = computed(() => {
    const boss = activeBossBuff.value
    if (!boss?.target || typeof boss.target !== "object") return null
    const eff = effectiveTargetConfig.value
    const appearance = Array.isArray(boss.appearances) ? boss.appearances[0] : null
    const modeLabel = appearance?.modeId === "critical_assault"
      ? "危局强袭战"
      : appearance?.modeId === "defense_v5"
        ? "式舆防卫战"
        : ""
    const period = appearance
      ? `${modeLabel ? `${modeLabel} · ` : ""}${appearance.gameVersion ?? "?"}版本第${appearance.phaseNo ?? "?"}期`
      : ""
    return {
      id: String(boss.id),
      name: textOf(boss.bossName) || labelOf(boss),
      period,
      icon: thumbnailForBuff(boss),
      defense: Number(eff?.defense ?? boss.target.defense ?? DEFAULT_TARGET_DEFENSE),
      resistanceByElement: eff?.resistanceByElement ?? {},
    }
  })

  const summary = {
    selectedWEngine: readonly(selectedWEngine), selectedSkillCatalog: readonly(selectedSkillCatalog),
    selectedDamageEvent, currentDamageElement,
    activeSharedMechanismConflicts, characterBuffCount, teammateBuffCount, teammateWEngineBuffCount,
    teammateDriveDiscBuffCount, envTotalBuffCount, envCategoryPills, envSummaryText,
    resolvedTeammateSlots, hasAnyTeammateConfig, effectiveTargetConfig, activeLinkedBoss,
  }
  return { summary, defaultLoadoutName }
}

export type BuildSummary = ReturnType<typeof useBuildSummary>["summary"]
