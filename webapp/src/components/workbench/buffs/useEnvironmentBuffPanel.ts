import { computed, onBeforeUnmount, ref, watch } from "vue"
import { buffApplicabilityForAgent, ruleApplicabilityForAgent } from "@/utils/buffApplicability"
import { specialtyLabel } from "@/utils/format"
import { selectedTeammateIds } from "@/utils/teammateBuffPicker"
import {
  compareGameVersions,
  fieldBuffPeriod,
  fieldBuffPeriodKey,
  fieldBuffPeriodLabel,
  fieldBuffPhaseLabel,
  teamRequirementMatches,
} from "@core/shared-combat.js"
import type { BuffDraftSession } from "./useBuffDraftSession"
import { useCustomBuffPanel } from "./useCustomBuffPanel"
import {
  bossAppearanceKey,
  bossAppearanceLabel,
  bossAppearances,
  bossMatchesAppearance,
  buffText,
  envBuffDisplayTitle,
  modifierLinesFor,
} from "./buffPickerHelpers"

export type EnvTabName = "field" | "boss" | "custom"

export function useEnvironmentBuffPanel(session: BuffDraftSession) {
  const activeTab = ref<EnvTabName>("field")
  const query = ref("")

  const fieldVersion = ref("")
  const fieldPeriod = ref("")
  const bossVersion = ref("")
  const bossPeriod = ref("")

  let pendingLocatedFieldPeriod = ""
  let pendingLocatedBossPeriod = ""

  const custom = useCustomBuffPanel(session, {
    onRevealCustomTab: () => {
      activeTab.value = "custom"
    },
  })

  session.registerScopeHooks({
    onBeforeCommitAttempt: custom.handleCommitAttempt,
  })
  onBeforeUnmount(() => {
    session.registerScopeHooks(null)
  })

  const fieldBuffs = computed(() => session.groupedBuffs.value.field ?? [])
  const bossBuffs = computed(() => session.groupedBuffs.value.boss ?? [])

  const fieldVersionOptions = computed(() => {
    const versions = [...new Set(fieldBuffs.value
      .map(buff => fieldBuffPeriod(buff).gameVersion)
      .filter(Boolean))]
    return versions
      .sort((left, right) => compareGameVersions(right, left))
      .map(version => ({ label: `${version}版本`, value: version }))
  })

  const selectedFieldVersion = computed(() => fieldVersion.value || fieldVersionOptions.value[0]?.value || "")

  const fieldPeriodOptions = computed(() => {
    const seen = new Set<string>()
    return fieldBuffs.value
      .filter(buff => fieldBuffPeriod(buff).gameVersion === selectedFieldVersion.value)
      .sort((left, right) => {
        const leftPeriod = fieldBuffPeriod(left)
        const rightPeriod = fieldBuffPeriod(right)
        const phaseOrder = rightPeriod.phaseNo - leftPeriod.phaseNo
        if (phaseOrder !== 0) return phaseOrder
        const modeOrder = (modeId: string) => modeId === "defense_v5" ? 1 : 0
        return modeOrder(rightPeriod.modeId) - modeOrder(leftPeriod.modeId)
      })
      .map(buff => {
        const key = fieldBuffPeriodKey(buff)
        if (!key || seen.has(key)) return null
        seen.add(key)
        return {
          label: fieldBuffPeriodLabel(buff) || fieldBuffPhaseLabel(buff) || key,
          value: key,
        }
      })
      .filter(Boolean) as Array<{ label: string, value: string }>
  })

  const selectedFieldPeriod = computed(() => fieldPeriod.value || fieldPeriodOptions.value[0]?.value || "")

  function syncFieldFilters() {
    const nextVersion = fieldVersionOptions.value[0]?.value ?? ""
    if (!fieldVersion.value || !fieldVersionOptions.value.some(option => option.value === fieldVersion.value)) {
      fieldVersion.value = nextVersion
    }
    const nextPeriod = fieldPeriodOptions.value[0]?.value ?? ""
    if (!fieldPeriod.value || !fieldPeriodOptions.value.some(option => option.value === fieldPeriod.value)) {
      fieldPeriod.value = nextPeriod
    }
  }

  watch(fieldBuffs, syncFieldFilters)
  watch(fieldVersion, () => {
    fieldPeriod.value = pendingLocatedFieldPeriod
    pendingLocatedFieldPeriod = ""
    syncFieldFilters()
  })
  watch(fieldPeriod, syncFieldFilters)

  function fieldBuffMatchesFilters(buff: any): boolean {
    const period = fieldBuffPeriod(buff)
    return (!selectedFieldVersion.value || period.gameVersion === selectedFieldVersion.value)
      && (!selectedFieldPeriod.value || fieldBuffPeriodKey(buff) === selectedFieldPeriod.value)
  }

  const bossVersionOptions = computed(() => {
    const versions = [...new Set(bossBuffs.value
      .flatMap(buff => bossAppearances(buff).map((appearance: any) => appearance.gameVersion))
      .filter(Boolean))]
    return versions
      .sort((left, right) => compareGameVersions(right, left))
      .map(version => ({ label: `${version}版本`, value: version }))
  })

  const selectedBossVersion = computed(() => bossVersion.value || bossVersionOptions.value[0]?.value || "")

  const bossPeriodOptions = computed(() => {
    const appearances = bossBuffs.value
      .flatMap(buff => bossAppearances(buff))
      .filter((appearance: any) => appearance.gameVersion === selectedBossVersion.value)
      .sort((left: any, right: any) => Number(right.phaseNo) - Number(left.phaseNo)
        || String(right.modeId).localeCompare(String(left.modeId)))
    const seen = new Set<string>()
    return appearances.flatMap((appearance: any) => {
      const key = bossAppearanceKey(appearance)
      if (!key || seen.has(key)) return []
      seen.add(key)
      return [{ label: bossAppearanceLabel(appearance), value: key }]
    })
  })

  const selectedBossPeriod = computed(() => bossPeriod.value || bossPeriodOptions.value[0]?.value || "")

  function syncBossFilters() {
    const nextVersion = bossVersionOptions.value[0]?.value ?? ""
    if (!bossVersion.value || !bossVersionOptions.value.some(option => option.value === bossVersion.value)) {
      bossVersion.value = nextVersion
    }
    const nextPeriod = bossPeriodOptions.value[0]?.value ?? ""
    if (!bossPeriod.value || !bossPeriodOptions.value.some(option => option.value === bossPeriod.value)) {
      bossPeriod.value = nextPeriod
    }
  }

  watch(bossBuffs, syncBossFilters)
  watch(bossVersion, () => {
    bossPeriod.value = pendingLocatedBossPeriod
    pendingLocatedBossPeriod = ""
    syncBossFilters()
  })
  watch(bossPeriod, syncBossFilters)

  function bossBuffMatchesFilters(buff: any): boolean {
    return bossMatchesAppearance(buff, selectedBossVersion.value, selectedBossPeriod.value)
  }

  const visibleBuffs = computed(() => {
    if (activeTab.value === "custom") return custom.customBuffs.value
    const needle = query.value.trim().toLowerCase()
    const source = activeTab.value === "field"
      ? (needle ? fieldBuffs.value : fieldBuffs.value.filter(fieldBuffMatchesFilters))
      : (needle ? bossBuffs.value : bossBuffs.value.filter(bossBuffMatchesFilters))
    const matched = source.filter(buff => !needle || buffText(buff).includes(needle))
    const pinned = matched.filter(buff => session.pinnedIds.value.has(buff.id))
    return pinned.length ? [...pinned, ...matched.filter(buff => !session.pinnedIds.value.has(buff.id))] : matched
  })

  watch(activeTab, () => {
    query.value = ""
    session.resetPinnedIds()
  })

  const envSelectedFieldBuff = computed(() =>
    fieldBuffs.value.find(buff => session.draft.value.has(buff.id)) ?? null,
  )
  const envSelectedBossBuff = computed(() =>
    bossBuffs.value.find(buff => session.draft.value.has(buff.id)) ?? null,
  )

  const envTabs = computed<EnvTabName[]>(() => {
    const allowed = session.props.allowedCategories?.length ? new Set(session.props.allowedCategories) : null
    const candidates: EnvTabName[] = ["field", "boss", "custom"]
    const filtered = allowed ? candidates.filter(name => allowed.has(name)) : candidates
    return filtered.length ? filtered : candidates
  })

  const envCategoryCards = computed(() => envTabs.value.map(name => {
    if (name === "field") {
      const selected = envSelectedFieldBuff.value
      return {
        name,
        title: "场地 Buff",
        configured: Boolean(selected),
        badge: selected ? "已启用" : "未选择",
        statusText: selected ? envBuffDisplayTitle(selected) : "未选择场地增益",
      }
    }
    if (name === "boss") {
      const selected = envSelectedBossBuff.value
      return {
        name,
        title: "Boss Buff",
        configured: Boolean(selected),
        badge: selected ? "已关联目标" : "未选择",
        statusText: selected ? envBuffDisplayTitle(selected) : "选择危局 Boss · 自动联动目标",
      }
    }
    const enabled = custom.envCustomBuffCount.value
    const total = custom.envCustomBuffTotalCount.value
    return {
      name,
      title: "自定义 Buff",
      configured: enabled > 0,
      badge: total > 0
        ? (enabled < total ? `${enabled}/${total} 项` : `${enabled} 项`)
        : "未添加",
      statusText: total > 0
        ? (enabled < total ? `已添加 ${total} 项 · 启用 ${enabled} 项` : `已添加 ${total} 项自定义增益`)
        : "按需补充全局或招式增益",
    }
  }))

  const activePinnedEnvBuff = computed(() => {
    if (activeTab.value === "field") return envSelectedFieldBuff.value
    if (activeTab.value === "boss") return envSelectedBossBuff.value
    return null
  })

  const activePinnedEnvHidden = computed(() => {
    const active = activePinnedEnvBuff.value
    if (!active) return false
    return !visibleBuffs.value.some(buff => buff.id === active.id)
  })

  function locatePinnedEnvBuff() {
    const active = activePinnedEnvBuff.value
    if (!active) return
    query.value = ""
    if (activeTab.value === "field") {
      const period = fieldBuffPeriod(active)
      const key = fieldBuffPeriodKey(active)
      if (period.gameVersion && period.gameVersion !== fieldVersion.value) {
        pendingLocatedFieldPeriod = key || ""
        fieldVersion.value = period.gameVersion
      }
      if (key) fieldPeriod.value = key
    } else if (activeTab.value === "boss") {
      const first = bossAppearances(active)[0]
      const key = first ? bossAppearanceKey(first) : ""
      if (first?.gameVersion && first.gameVersion !== bossVersion.value) {
        pendingLocatedBossPeriod = key || ""
        bossVersion.value = first.gameVersion
      }
      if (key) bossPeriod.value = key
    }
  }

  function clearPinnedEnvBuff() {
    const active = activePinnedEnvBuff.value
    if (!active) return
    session.toggle(active.id, false)
  }

  const teammateIds = computed(() => selectedTeammateIds(
    session.groupedBuffs.value.teammate, session.props.selectedIds, session.props.buffPickerState,
  ))

  function envEffectRowsFor(buff: any) {
    return session.effectRowsFor(buff).map(row => {
      const team = row.rule.requirement?.team
      const teamMet = team ? teamRequirementMatches(team, session.props.meta, session.selectedAgent.value, teammateIds.value) : undefined
      const needed = team && team.minimum > 1 ? `队伍需要 ${team.minimum} 名` : "队伍缺少"
      return {
        ...row,
        applicability: ruleApplicabilityForAgent(row.rule, session.selectedAgent.value, session.props.meta),
        teamMet,
        teamLabel: team && (teamMet ? "已满足" : `${needed}${specialtyLabel(team.specialty)}角色`),
      }
    })
  }

  function envBuffApplicabilityFor(buff: any) {
    return buffApplicabilityForAgent(
      envEffectRowsFor(buff),
      modifierLinesFor(buff),
      session.selectedAgent.value,
    )
  }

  const effectSummaryById = computed(() => {
    const summaries = new Map<string, string>()
    const pool = [
      ...visibleBuffs.value,
      ...(envSelectedFieldBuff.value ? [envSelectedFieldBuff.value] : []),
      ...(envSelectedBossBuff.value ? [envSelectedBossBuff.value] : []),
    ]
    for (const buff of pool) {
      summaries.set(String(buff?.id ?? ""), session.effectSummaryFor(buff))
    }
    return summaries
  })

  function summaryFor(buff: any): string {
    return effectSummaryById.value.get(String(buff?.id ?? "")) ?? ""
  }

  function initializeEnvironmentSession() {
    query.value = ""
    fieldVersion.value = ""
    fieldPeriod.value = ""
    bossVersion.value = ""
    bossPeriod.value = ""
    custom.initializeCustomSession()
    const initial = session.props.initialTab
    activeTab.value = (initial === "field" || initial === "boss" || initial === "custom")
      && envTabs.value.includes(initial)
      ? initial
      : (envTabs.value[0] ?? "field")
    syncFieldFilters()
    syncBossFilters()
    session.resetPinnedIds()
  }

  if (session.props.show) {
    initializeEnvironmentSession()
  }

  watch(() => session.props.show, value => {
    if (value) {
      initializeEnvironmentSession()
    } else {
      custom.cancelEditCustomBuff()
    }
  })

  return {
    activeTab,
    query,
    fieldVersion,
    fieldPeriod,
    fieldVersionOptions,
    fieldPeriodOptions,
    bossVersion,
    bossPeriod,
    bossVersionOptions,
    bossPeriodOptions,
    visibleBuffs,
    envCategoryCards,
    activePinnedEnvBuff,
    activePinnedEnvHidden,
    locatePinnedEnvBuff,
    clearPinnedEnvBuff,
    envEffectRowsFor,
    envBuffApplicabilityFor,
    summaryFor,
    ...custom,
  }
}
