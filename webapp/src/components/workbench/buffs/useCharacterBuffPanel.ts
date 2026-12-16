import { computed, ref, watch } from "vue"
import { BUFF_EFFECT_GROUPS, effectGroupsForRules, type BuffEffectGroup } from "@/utils/buffEffectGroups"
import { runtimeEffectRules } from "@core/shared-combat.js"
import type { BuffDraftSession } from "./useBuffDraftSession"
import { buffText } from "./buffPickerHelpers"

export function useCharacterBuffPanel(session: BuffDraftSession) {
  const query = ref("")
  const effectFilter = ref<BuffEffectGroup | "all">("all")
  const characterToolsOpen = ref(false)

  function resetPanelState() {
    query.value = ""
    effectFilter.value = "all"
    characterToolsOpen.value = false
    session.resetPinnedIds()
  }

  watch(() => session.props.show, value => {
    if (value) resetPanelState()
  })

  function effectGroupsFor(buff: any): Set<BuffEffectGroup> {
    return effectGroupsForRules(runtimeEffectRules(buff, session.runtimeFor(buff)))
  }

  const queryMatchedSelfBuffs = computed(() => {
    const needle = query.value.trim().toLowerCase()
    return (session.groupedBuffs.value.self ?? []).filter(buff => !needle || buffText(buff).includes(needle))
  })

  const queryMatchedWEngineBuffs = computed(() => {
    const needle = query.value.trim().toLowerCase()
    return (session.groupedBuffs.value.selfWEngine ?? []).filter(buff => !needle || buffText(buff).includes(needle))
  })

  const effectFilterOptions = computed(() => {
    const present = new Set<BuffEffectGroup>()
    for (const buff of [...queryMatchedSelfBuffs.value, ...queryMatchedWEngineBuffs.value]) {
      for (const group of effectGroupsFor(buff)) present.add(group)
    }
    return BUFF_EFFECT_GROUPS.filter(group => present.has(group.id))
  })

  watch(effectFilterOptions, options => {
    if (effectFilter.value !== "all" && !options.some(option => option.id === effectFilter.value)) {
      effectFilter.value = "all"
    }
  })

  function filterAndPin(list: any[]) {
    const filtered = list.filter(buff =>
      effectFilter.value === "all" || effectGroupsFor(buff).has(effectFilter.value),
    )
    const pinned = filtered.filter(buff => session.pinnedIds.value.has(buff.id))
    return pinned.length ? [...pinned, ...filtered.filter(buff => !session.pinnedIds.value.has(buff.id))] : filtered
  }

  const visibleSelfBuffs = computed(() => filterAndPin(queryMatchedSelfBuffs.value))
  const visibleWEngineBuffs = computed(() => filterAndPin(queryMatchedWEngineBuffs.value))
  const visibleBuffs = computed(() => [...visibleSelfBuffs.value, ...visibleWEngineBuffs.value])

  const sections = computed(() => [
    {
      key: "self",
      label: "角色自身增益",
      buffs: visibleSelfBuffs.value,
      selectedCount: session.categorySelectedCount("self"),
      totalCount: (session.groupedBuffs.value.self ?? []).length,
    },
    {
      key: "selfWEngine",
      label: "装备音擎增益",
      buffs: visibleWEngineBuffs.value,
      selectedCount: session.categorySelectedCount("selfWEngine"),
      totalCount: (session.groupedBuffs.value.selfWEngine ?? []).length,
    },
  ])

  const effectSummaryById = computed(() => {
    const summaries = new Map<string, string>()
    for (const buff of visibleBuffs.value) {
      summaries.set(String(buff?.id ?? ""), session.effectSummaryFor(buff))
    }
    return summaries
  })

  function summaryFor(buff: any): string {
    return effectSummaryById.value.get(String(buff?.id ?? "")) ?? ""
  }

  function applyDraftSkillPreset(preset: 12 | "max") {
    const controls = session.props.skillLevelControls ?? []
    const next = { ...session.draftSkillLevels.value }
    for (const control of controls) {
      const values = control.options.map(option => Number(option.value)).filter(Number.isFinite)
      if (!values.length) continue
      if (preset === "max") {
        next[control.id] = Math.max(...values)
      } else {
        const target = values.includes(12)
          ? 12
          : values.reduce((closest, val) => (Math.abs(val - 12) < Math.abs(closest - 12) ? val : closest), values[0])
        next[control.id] = target
      }
    }
    session.draftSkillLevels.value = next
  }

  function draftSkillPresetActive(preset: 12 | "max"): boolean {
    const controls = session.props.skillLevelControls ?? []
    if (!controls.length) return false
    return controls.every(control => {
      const values = control.options.map(option => Number(option.value)).filter(Number.isFinite)
      if (!values.length) return false
      const expected = preset === "max"
        ? Math.max(...values)
        : (values.includes(12)
            ? 12
            : values.reduce((closest, val) => (Math.abs(val - 12) < Math.abs(closest - 12) ? val : closest), values[0]))
      return Number(session.draftSkillLevels.value[control.id] ?? control.value) === expected
    })
  }

  function setSkillLevel(controlId: string, value: number | string) {
    session.draftSkillLevels.value = {
      ...session.draftSkillLevels.value,
      [controlId]: Number(value),
    }
  }

  function addVisibleBuffs() {
    for (const buff of visibleBuffs.value) {
      session.toggle(buff.id, true)
    }
  }

  function removeVisibleBuffs() {
    for (const buff of visibleBuffs.value) {
      session.toggle(buff.id, false)
    }
  }

  return {
    query,
    effectFilter,
    effectFilterOptions,
    characterToolsOpen,
    sections,
    visibleBuffs,
    summaryFor,
    applyDraftSkillPreset,
    draftSkillPresetActive,
    setSkillLevel,
    addVisibleBuffs,
    removeVisibleBuffs,
  }
}
