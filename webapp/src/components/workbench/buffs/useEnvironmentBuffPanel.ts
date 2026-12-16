import { computed, ref, watch } from "vue"
import { buffApplicabilityForAgent, ruleApplicabilityForAgent } from "@/utils/buffApplicability"
import { buffDisplayName, labelOf } from "@/utils/format"
import { SKILL_TYPES, skillTypeForMove } from "@core/skillTargets.js"
import {
  CUSTOM_BUFF_SKILL_STAT_OPTIONS,
  CUSTOM_BUFF_STAT_OPTIONS,
  RES_IGNORE_STAT_BY_ELEMENT,
  compareGameVersions,
  damageElementShortLabel,
  fieldBuffPeriod,
  fieldBuffPeriodKey,
  fieldBuffPeriodLabel,
  fieldBuffPhaseLabel,
  localizedText,
  normalizeCustomBuffEffect,
  normalizeCustomBuffStat,
} from "@core/shared-combat.js"
import type { BuffDraftSession } from "./useBuffDraftSession"
import {
  type CustomBuffOption,
  bossAppearanceKey,
  bossAppearanceLabel,
  bossAppearances,
  bossMatchesAppearance,
  buffText,
  customSkillTypeOptions,
  envBuffDisplayTitle,
  modifierLinesFor,
  optionValueExists,
  rowsForSkillTarget,
} from "./buffPickerHelpers"

export type EnvTabName = "field" | "boss" | "custom"

export function useEnvironmentBuffPanel(session: BuffDraftSession) {
  const activeTab = ref<EnvTabName>("field")
  const query = ref("")

  const fieldVersion = ref("")
  const fieldPeriod = ref("")
  const bossVersion = ref("")
  const bossPeriod = ref("")

  const editingCustomBuffId = ref<string | null>(null)
  const customName = ref("自定义 Buff")
  const customRow = ref<any>({
    targetKind: "default",
    optionIndex: 0,
    value: 0,
    skillTargets: [],
  })

  let pendingLocatedFieldPeriod = ""
  let pendingLocatedBossPeriod = ""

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

  const customBuffs = computed(() => {
    const needle = query.value.trim().toLowerCase()
    return session.draftAddedBuffs.value
      .filter(buff => buff?.sourceKind === "custom")
      .filter(buff => !needle || buffText(buff).includes(needle))
  })

  const visibleBuffs = computed(() => {
    if (activeTab.value === "custom") return customBuffs.value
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
  const envCustomBuffCount = computed(() =>
    session.draftAddedBuffs.value.filter(buff => buff?.sourceKind === "custom").length,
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
    return {
      name,
      title: "自定义 Buff",
      configured: envCustomBuffCount.value > 0,
      badge: envCustomBuffCount.value > 0 ? `${envCustomBuffCount.value} 项` : "未添加",
      statusText: envCustomBuffCount.value > 0 ? `已添加 ${envCustomBuffCount.value} 项自定义增益` : "按需补充全局或招式增益",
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

  function envEffectRowsFor(buff: any) {
    return session.effectRowsFor(buff).map(row => ({
      ...row,
      applicability: ruleApplicabilityForAgent(row.rule, session.selectedAgent.value, session.props.meta),
    }))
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

  // 自定义 Buff 表单
  const customOptionList = computed<CustomBuffOption[]>(() => {
    const options = customRow.value.targetKind !== "default"
      ? CUSTOM_BUFF_SKILL_STAT_OPTIONS
      : CUSTOM_BUFF_STAT_OPTIONS
    if (session.currentDamageElement.value !== "lumiflux") return options
    return options.filter(([stat]: any) => !["enemyResReduction", "allResIgnore", "currentResIgnore"].includes(stat))
  })

  const customStatOptions = computed(() => customOptionList.value.map((option, index) => ({
    label: option[1],
    value: index,
  })))

  const customQuickPresets = computed(() => {
    if (customRow.value.targetKind !== "default") return []
    const wanted: Array<{ label: string, match: (opt: CustomBuffOption) => boolean }> = [
      { label: "局外攻击%", match: ([stat, , , basis]) => stat === "atkPct" && basis === "outOfCombatAtk" },
      { label: "固定攻击", match: ([stat]) => stat === "atkFlat" },
      { label: "暴击率%", match: ([stat]) => stat === "critRate" },
      { label: "暴击伤害%", match: ([stat]) => stat === "critDmg" },
      { label: "通用增伤%", match: ([stat]) => stat === "dmgBonus" },
      { label: "减防%", match: ([stat]) => stat === "enemyDefReduction" },
      { label: "减抗%", match: ([stat]) => stat === "enemyResReduction" },
      { label: "失衡易伤%", match: ([stat]) => stat === "stunDmgMultiplierBonus" },
    ]
    const list = customOptionList.value
    return wanted.flatMap(item => {
      const index = list.findIndex(item.match)
      return index >= 0 ? [{ label: item.label, optionIndex: index }] : []
    })
  })

  const agentSkillOptions = computed(() => session.displayAgentSkills.value.map((skill: any) => {
    const agent = session.displayAgents.value.find(
      (item: any) => item?.id === skill?.agentId || item?.id === skill?.id,
    )
    const label = localizedText(agent?.name) || localizedText(skill?.name) || skill?.id
    return {
      label: String(label).replace(/技能倍率$/u, "").trim() || skill?.id,
      value: skill?.id,
    }
  }).filter((option: any) => option.value))

  const defaultSkillCatalog = computed(() => session.displayAgentSkills.value
    .find((skill: any) => skill?.id === session.props.agentId || skill?.agentId === session.props.agentId)
    ?? (session.props.meta?.agentSkills ?? [])[0]
    ?? null)

  function skillCatalogById(agentSkillId = "") {
    return session.displayAgentSkills.value.find(
      (skill: any) => skill?.id === agentSkillId || skill?.agentId === agentSkillId,
    ) ?? defaultSkillCatalog.value ?? null
  }

  function normalizedCustomSkillTarget(target: any = {}) {
    const selectedSkillId = target.agentSkillId && optionValueExists(agentSkillOptions.value, target.agentSkillId)
      ? target.agentSkillId
      : defaultSkillCatalog.value?.id ?? agentSkillOptions.value[0]?.value ?? ""
    const skill = skillCatalogById(selectedSkillId)
    const categories = skill?.categories ?? []
    const availableTypes = SKILL_TYPES.filter((skillType: string) => categories.some((category: any) =>
      (category.moves ?? []).some((move: any) => skillTypeForMove(category, move) === skillType),
    ))
    const selectedSkillType = availableTypes.includes(target.skillType) ? target.skillType : availableTypes[0] ?? "basic"
    const category = categories.find((item: any) => item?.id === target.categoryId
      && (item.moves ?? []).some((move: any) => skillTypeForMove(item, move) === selectedSkillType))
      ?? categories.find((item: any) => (item.moves ?? []).some((move: any) => skillTypeForMove(item, move) === selectedSkillType))
      ?? null
    const moves = (category?.moves ?? []).filter((move: any) => skillTypeForMove(category, move) === selectedSkillType)
    const explicitlyAllMoves = Object.prototype.hasOwnProperty.call(target, "moveId") && !target.moveId
    const move = explicitlyAllMoves ? null : moves.find((item: any) => item?.id === target.moveId) ?? moves[0] ?? null
    const rows = rowsForSkillTarget(category, move)
    const row = rows.find((item: any) => item?.id === target.rowId) ?? null
    return {
      kind: "specific",
      agentSkillId: selectedSkillId,
      categoryId: category?.id ?? "",
      skillType: selectedSkillType,
      ...(move ? { moveId: move.id } : {}),
      ...(row ? { rowId: row.id } : {}),
    }
  }

  const customSkillTargetFields = computed(() => {
    const current = normalizedCustomSkillTarget(customRow.value.skillTargets?.[0] ?? {})
    const skill = skillCatalogById(current.agentSkillId)
    const categories = skill?.categories ?? []
    const category = categories.find((item: any) => item?.id === current.categoryId) ?? null
    const moves = (category?.moves ?? []).filter((item: any) => skillTypeForMove(category, item) === current.skillType)
    const move = moves.find((item: any) => item?.id === current.moveId) ?? null
    const availableTypes = new Set<string>()
    for (const candidateCategory of categories) {
      for (const candidateMove of candidateCategory.moves ?? []) {
        const skillType = skillTypeForMove(candidateCategory, candidateMove)
        if (skillType) availableTypes.add(skillType)
      }
    }
    return {
      target: current,
      skillOptions: agentSkillOptions.value,
      skillTypeOptions: customSkillTypeOptions.filter(option => availableTypes.has(option.value)),
      moveOptions: [
        { label: "该角色此大类的全部招式", value: "" },
        ...moves.map((item: any) => ({ label: labelOf(item), value: item.id })),
      ],
      rowOptions: [
        { label: "整招式", value: "" },
        ...rowsForSkillTarget(category, move).map((item: any) => ({
          label: localizedText(item?.label) || labelOf(item) || item?.id,
          value: item.id,
        })),
      ],
    }
  })

  function resolveCustomBuffStatOption(stat: string) {
    if (stat === "enemyDefIgnore") return "enemyDefReduction"
    if (stat === "currentResIgnore") return RES_IGNORE_STAT_BY_ELEMENT[session.currentDamageElement.value] ?? ""
    return stat
  }

  function resolveCustomBuffStatLabel(stat: string, fallbackLabel: string) {
    const elementLabel = damageElementShortLabel(session.currentDamageElement.value)
    if (stat === "currentResIgnore") return `${elementLabel}抗性无视%`
    if (stat === "enemyResReduction") return `${elementLabel}减抗%`
    return fallbackLabel
  }

  function setCustomTargetKind(value: string) {
    const targetKind = ["specific", "skillType"].includes(value) ? value : "default"
    customRow.value = {
      targetKind,
      optionIndex: 0,
      value: customRow.value.value ?? 0,
      skillTargets: targetKind === "specific"
        ? [normalizedCustomSkillTarget({})]
        : targetKind === "skillType"
          ? [{ kind: "skillType", skillType: "basic" }]
          : [],
    }
  }

  function setCustomOptionIndex(value: number | string) {
    customRow.value = {
      ...customRow.value,
      optionIndex: Number(value) || 0,
    }
  }

  function setCustomSkillTarget(target: any) {
    customRow.value = {
      ...customRow.value,
      skillTargets: [normalizedCustomSkillTarget(target)],
    }
  }

  function updateCustomSkillAgent(agentSkillId: string) {
    setCustomSkillTarget({ agentSkillId })
  }

  function updateCustomSkillType(skillType: string) {
    const current = customSkillTargetFields.value.target
    setCustomSkillTarget({ agentSkillId: current.agentSkillId, skillType })
  }

  function updateCustomGeneralSkillTypes(values: Array<string | number>) {
    customRow.value = {
      ...customRow.value,
      skillTargets: values.map(value => ({ kind: "skillType", skillType: String(value) })),
    }
  }

  function updateCustomSkillMove(moveId: string) {
    const current = customSkillTargetFields.value.target
    setCustomSkillTarget({
      agentSkillId: current.agentSkillId,
      categoryId: current.categoryId,
      skillType: current.skillType,
      moveId,
    })
  }

  function updateCustomSkillRow(rowId: string) {
    const current = customSkillTargetFields.value.target
    setCustomSkillTarget({ ...current, rowId })
  }

  function cancelEditCustomBuff() {
    editingCustomBuffId.value = null
    customName.value = "自定义 Buff"
    customRow.value = {
      targetKind: "default",
      optionIndex: 0,
      value: 0,
      skillTargets: [],
    }
  }

  function customBuffRuleCount(buff: any): number {
    const statCount = Array.isArray(buff?.stats) ? buff.stats.length : 0
    const effectCount = Array.isArray(buff?.effects) ? buff.effects.length : 0
    return statCount + effectCount
  }

  function canInlineEditCustomBuff(buff: any): boolean {
    return customBuffRuleCount(buff) === 1
  }

  function startEditCustomBuff(buff: any) {
    if (!buff || !canInlineEditCustomBuff(buff)) return
    const firstStat = Array.isArray(buff.stats) && buff.stats.length ? buff.stats[0] : null
    const firstEffect = Array.isArray(buff.effects) && buff.effects.length ? buff.effects[0] : null
    const entry = firstStat ?? firstEffect
    if (!entry) return

    let targetKind: "default" | "specific" | "skillType" = "default"
    let skillTargets: any[] = []
    if (firstEffect?.target?.kind === "skill" && Array.isArray(firstEffect.target.skillTargets) && firstEffect.target.skillTargets.length) {
      if (firstEffect.target.skillTargets[0]?.kind === "specific") {
        targetKind = "specific"
        skillTargets = [normalizedCustomSkillTarget(firstEffect.target.skillTargets[0])]
      } else {
        targetKind = "skillType"
        skillTargets = firstEffect.target.skillTargets.map((t: any) => ({ kind: "skillType", skillType: String(t.skillType ?? "basic") }))
      }
    }

    const options = targetKind !== "default" ? CUSTOM_BUFF_SKILL_STAT_OPTIONS : CUSTOM_BUFF_STAT_OPTIONS
    const filteredOptions = session.currentDamageElement.value === "lumiflux"
      ? options.filter(([stat]: any) => !["enemyResReduction", "allResIgnore", "currentResIgnore"].includes(stat))
      : options

    const matchIndex = filteredOptions.findIndex(([optStat, optLabel, optMode, optBasis]: any) => {
      const resolvedStat = resolveCustomBuffStatOption(optStat)
      if (resolvedStat !== entry.stat) return false
      if (firstStat) {
        if (optMode !== entry.mode) return false
        if ((optBasis ?? null) !== (entry.basis ?? null)) return false
        if (optStat === "enemyDefIgnore" && !String(entry.label ?? "").includes("无视")) return false
        if (optStat === "enemyDefReduction" && String(entry.label ?? "").includes("无视")) return false
        return true
      }
      const resolvedLabel = resolveCustomBuffStatLabel(optStat, optLabel)
      return !entry.label || resolvedLabel === entry.label || optLabel === entry.label
    })
    const fallbackIndex = matchIndex >= 0
      ? matchIndex
      : Math.max(0, filteredOptions.findIndex(([optStat]: any) => resolveCustomBuffStatOption(optStat) === entry.stat))

    editingCustomBuffId.value = buff.id
    customName.value = buffDisplayName(buff) || "自定义 Buff"
    customRow.value = {
      targetKind,
      optionIndex: fallbackIndex,
      value: Number(entry.value ?? 0),
      skillTargets,
    }
  }

  function addCustomBuff() {
    const option = customOptionList.value[Number(customRow.value.optionIndex) || 0]
    const value = Number(customRow.value.value ?? 0)
    if (!option || !Number.isFinite(value) || value === 0
      || (customRow.value.targetKind !== "default" && !customRow.value.skillTargets?.length)) {
      return
    }
    const editingId = editingCustomBuffId.value
    const existing = editingId
      ? session.draftAddedBuffs.value.find(item => item.id === editingId) ?? null
      : null
    const existingRule = (existing?.stats?.[0] ?? existing?.effects?.[0]) ?? null
    const preservedRuleCoverage = existingRule?.coverage !== undefined
      ? JSON.parse(JSON.stringify(existingRule.coverage))
      : undefined
    const preservedBuffCoverage = existing?.coverage !== undefined
      ? JSON.parse(JSON.stringify(existing.coverage))
      : undefined
    const preservedRuntime = existing?.runtime !== undefined
      ? JSON.parse(JSON.stringify(existing.runtime))
      : undefined
    const [optionStat, label, mode, basis] = option
    const stat = resolveCustomBuffStatOption(optionStat)
    const stats = mode !== "eventModifier" && customRow.value.targetKind === "default"
      ? [normalizeCustomBuffStat({
          id: existingRule?.id ?? "stat-1",
          label: resolveCustomBuffStatLabel(optionStat, label),
          stat,
          value,
          mode,
          basis,
        }, session.props.meta)]
          .filter(Boolean)
          .map((item: any) => (preservedRuleCoverage !== undefined ? { ...item, coverage: preservedRuleCoverage } : item))
      : []
    const effects = mode === "eventModifier" || customRow.value.targetKind !== "default"
      ? [normalizeCustomBuffEffect({
          id: existingRule?.id ?? "effect-1",
          type: "fixed",
          stat,
          label: resolveCustomBuffStatLabel(optionStat, label),
          value,
          mode: "flat",
          target: customRow.value.targetKind === "specific"
            ? { kind: "skill", skillTargets: [normalizedCustomSkillTarget(customRow.value.skillTargets?.[0] ?? {})] }
            : customRow.value.targetKind === "skillType"
              ? { kind: "skill", skillTargets: customRow.value.skillTargets }
              : { kind: "default" },
        })]
          .filter(Boolean)
          .map((item: any) => (preservedRuleCoverage !== undefined ? { ...item, coverage: preservedRuleCoverage } : item))
      : []
    if (!stats.length && !effects.length) return
    const entry = {
      id: editingId || `custom-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: customName.value.trim() || "自定义 Buff" },
      ...(preservedBuffCoverage !== undefined ? { coverage: preservedBuffCoverage } : {}),
      ...(preservedRuntime !== undefined ? { runtime: preservedRuntime } : {}),
      stats,
      effects,
    }
    if (editingId && session.draftAddedBuffs.value.some(item => item.id === editingId)) {
      session.draftAddedBuffs.value = session.draftAddedBuffs.value.map(item => item.id === editingId ? entry : item)
    } else {
      session.draftAddedBuffs.value = [...session.draftAddedBuffs.value, entry]
    }
    cancelEditCustomBuff()
  }

  function removeCustomBuff(id: string) {
    session.draftAddedBuffs.value = session.draftAddedBuffs.value.filter(buff => buff.id !== id)
    if (editingCustomBuffId.value === id) {
      cancelEditCustomBuff()
    }
    const nextRuntime = { ...session.draftRuntimeInputs.value }
    delete nextRuntime[id]
    session.draftRuntimeInputs.value = nextRuntime
  }

  function initializeEnvironmentSession() {
    query.value = ""
    fieldVersion.value = ""
    fieldPeriod.value = ""
    bossVersion.value = ""
    bossPeriod.value = ""
    cancelEditCustomBuff()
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
      editingCustomBuffId.value = null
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
    editingCustomBuffId,
    customName,
    customRow,
    customQuickPresets,
    customStatOptions,
    customSkillTargetFields,
    envCustomBuffCount,
    customBuffs,
    canInlineEditCustomBuff,
    startEditCustomBuff,
    cancelEditCustomBuff,
    setCustomTargetKind,
    setCustomOptionIndex,
    updateCustomSkillAgent,
    updateCustomSkillType,
    updateCustomGeneralSkillTypes,
    updateCustomSkillMove,
    updateCustomSkillRow,
    addCustomBuff,
    removeCustomBuff,
  }
}
