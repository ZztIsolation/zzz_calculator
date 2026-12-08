import { readdirSync, readFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { describe, expect, it } from "vitest"

const viewDir = path.dirname(fileURLToPath(import.meta.url))
const componentDir = path.resolve(viewDir, "../components")
const workbenchComponentDir = path.join(componentDir, "workbench")
const read = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n")
// 计算页拆分后，这里把页面本身、拆出的子组件和共用区块样式拼在一起检查，
// 这样结构类断言不依赖代码具体落在哪个文件里
const viewSource = read(path.join(viewDir, "WorkbenchView.vue"))
const source = [
  viewSource,
  ...readdirSync(workbenchComponentDir).filter(file => file.endsWith(".vue")).sort().map(file => read(path.join(workbenchComponentDir, file))),
  read(path.resolve(viewDir, "../styles/workbench.css")),
].join("\n")
const slotCardSource = readFileSync(path.join(componentDir, "DriveDiscSlotCard.vue"), "utf8")
const pickerSource = readFileSync(path.join(componentDir, "DriveDiscPickerModal.vue"), "utf8")

describe("WorkbenchView optimizer progress", () => {
  it("uses the start button as the only optimizer entrypoint", () => {
    expect(source).not.toContain("任务规模预估")
    expect(source).not.toContain("previewOptimization")
    expect(source).toContain("@click=\"runOptimization\"")
  })

  it("renders optimizer progress only after a run has started", () => {
    expect(source).toContain("optimizer-progress-card")
    expect(source).toContain('v-if="optimizerProgressVisible"')
    expect(source).toContain("const optimizerProgressVisible = computed")
    expect(source).not.toContain(':data-active="optimizerProgress ? \'true\' : \'false\'"')
  })

  it("keeps the optimizer progress summary focused on state, percent, and elapsed time", () => {
    expect(source).toContain("optimizerProgressPercent")
    expect(source).toContain("optimizerElapsed")
    expect(source).toContain("optimizerUiStatus")
    expect(source).toContain("optimizerStatusSummary")
    expect(source).toContain("optimizerProgressPrimaryText")
    expect(source).toContain("optimizerProgressIndeterminate")
    expect(source).toContain("'is-indeterminate': optimizerProgressIndeterminate")
    expect(source).toContain('role="progressbar"')
    expect(source).toContain(':aria-valuenow="optimizerProgressIndeterminate ? undefined : Math.round(optimizerProgressPercent)"')
  })

  it("labels completed results from the submitted settings snapshot", () => {
    expect(source).toContain("const optimizerResultAlgorithm = computed")
    expect(source).toContain("optimizerProgress.value?.settings?.algorithm")
    expect(source).toContain("optimizerStore.completedSettings?.algorithm")
    expect(source).toContain('optimizerResultAlgorithm.value === "heuristic-potential"')
  })

  it("shows constraint chips only for non-default choices", () => {
    expect(source).toContain('optimizerStore.algorithm === "heuristic-potential"')
    expect(source).toContain('optimizerStore.fourPieceBuffMode === "manual"')
    expect(source).toContain("activeMainStatLimitCount.value")
    expect(source).toContain("activeMinimumCount.value")
    expect(source).toContain('v-if="optimizerConstraintChips.length"')
    expect(source).not.toContain('`算法：${optimizerAlgorithmOptions.find')
    expect(source).not.toContain('`4件套 Buff：${optimizerStore.fourPieceBuffMode')
    expect(source).not.toContain('"未限定主词条"')
    expect(source).not.toContain('"未限定最小值"')
  })

  it("does not expose optimizer implementation diagnostics in the workbench", () => {
    for (const symbol of [
      "optimizerRunMeta",
      "optimizerRunNote",
      "optimizerDetailChips",
      "optimizerRate",
      "optimizerHasFreeTwoPieceMetrics",
      "optimizerSetMetricChips",
      "candidateChipTexts",
      "algorithmProgressText",
      "candidateText",
      "prunedBySuperBound",
      "scoredCombinationCount",
      "boundChecksPerSecond",
      "freeTwoPieceAutoSetCount",
      "freeFourTwoPlanCount",
      "freeFourTwoCombinationCount",
      "freeSixPiecePlanCount",
      "freeSixPieceCombinationCount",
      "candidateCountsBySlot",
    ]) {
      expect(source).not.toContain(symbol)
    }
    for (const text of [
      "内核 dense",
      "内核 map",
      "真实评分",
      "上界速度",
      "自动套装",
      "4+2 计划",
      "4+2 组合",
      "六件计划",
      "六件组合",
      "候选 1号位",
    ]) {
      expect(source).not.toContain(text)
    }
  })

  it("keeps save actions in the drive-disc scheme instead of the optimizer controls", () => {
    const optimizerSectionStart = source.indexOf('<section class="workbench-section optimizer-constraint-panel">')
    const driveDiscSectionStart = source.indexOf('<section class="workbench-section drive-disc-workbench-panel">')
    expect(optimizerSectionStart).toBeGreaterThan(-1)
    expect(driveDiscSectionStart).toBeGreaterThan(optimizerSectionStart)
    const optimizerSection = source.slice(optimizerSectionStart, driveDiscSectionStart)
    expect(optimizerSection).not.toContain("openSaveOptimizedLoadout")
    expect(optimizerSection).not.toContain("存为套装")
    expect(source).toContain('@click="openSaveCurrentLoadout"')
    expect(source).toContain("存为套装")
  })

  it("offers only single-worker browser algorithms and hides pool metrics", () => {
    expect(source).not.toContain("精确搜索（并行）")
    expect(source).not.toContain('value: "exact-super-bound-parallel"')
    expect(source).not.toContain("并行 x${optimizerMetrics.value.workerCount}")
    expect(source).not.toContain("optimizerMetrics.value?.parallelTaskCount")
  })

  it("describes an empty two-piece restriction as automatic complete-set matching", () => {
    expect(source).toContain('"自动匹配任意 2 件套"')
    expect(source).not.toContain('"未选择额外 2 件套"')
  })

  it("keeps drive disc substat analysis on the calculation workbench", () => {
    expect(source).toContain("DriveDiscAnalysisModal")
    expect(source).toContain("showDriveDiscAnalysis")
    expect(source).toContain("driveDiscAnalysisInput")
    expect(source).toContain("词条分析")
    expect(source).toContain('<NButton type="primary" size="small" data-testid="open-drive-disc-analysis"')
    expect(source).not.toContain("driveDiscAnalysisSourceLabel")
  })

  it("uses the team anomaly score label while accepting legacy Luminescence results", () => {
    expect(source).toContain('["luminescenceTeamScore", "luminescenceScore"]')
    expect(source).toContain("队伍异常评分")
    expect(source).not.toContain("耀变评分白盒")
    expect(source).toContain("currentLuminescenceDamageMultiplier")
    expect(source).toContain("currentTeamAnomalyDamageMultiplier")
    expect(source).toContain("luminescenceDamageMultiplier: currentLuminescenceDamageMultiplier")
    expect(source).toContain("teamAnomalyDamageMultiplier: currentTeamAnomalyDamageMultiplier")
  })

  it("edits Luminescence team parameters inside the calculation summary", () => {
    expect(source).toContain('import LuminescenceParameterFields from "@/components/LuminescenceParameterFields.vue"')
    expect(source).toContain('import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"')
    expect(source).toContain("const activeLuminescenceEvent = computed")
    expect(source).toContain("resolveLuminescenceParameters(activeLuminescenceEvent.value).valid")
    expect(source).toContain('data-layout-surface="calculation-summary"')
    expect(source).toContain("队伍评分参数")
    expect(source).toContain('variant="compact"')
    expect(source).toContain('@update="updateLuminescenceParameters"')
    expect(source).toContain("事件 {{ buildStore.damageConfig.events?.length ?? 1 }} 项")
    const updater = source.slice(
      source.indexOf("function updateLuminescenceParameters"),
      source.indexOf("function saveOptimizerConfig"),
    )
    expect(updater).toContain("if (!current || optimizerStore.isBusy) return")
    expect(updater).toContain("events[index] = { ...events[index], ...patch }")
    expect(updater).toContain("buildStore.setDamageConfig({")
    expect(updater).toContain("}, selectedAgent.value)")
    expect(updater).not.toContain("buildStore.upsertDamageEvent")
  })

  it("keeps non-Luminescence summaries unchanged and locks calculation inputs while optimizing", () => {
    expect(source).toContain('v-if="!activeLuminescenceEvent" class="metric calculation-event-summary"')
    expect(source).toContain('class="calculation-event-summary-heading"')
    expect(source).toContain('class="calculation-event-count"')
    expect(source).toContain(':disabled="optimizerStore.isBusy" @click="openCalculationConfig"')
    expect(source).toContain(':disabled="optimizerStore.isBusy"')
    expect(source).toContain("&& luminescenceParametersValid.value")
    expect(source).toContain("请先填写有效的队友初始攻击力和耀变伤害占比。")
  })

  it("does not invent or persist a measured-reference build", () => {
    expect(source).not.toContain('"referenceAnomalyProficiency"')
    expect(source).not.toContain('"referenceLuminescenceDamageMultiplier"')
    expect(source).not.toContain("patch.referenceAnomalyProficiency")
    expect(source).not.toContain("patch.referenceLuminescenceDamageMultiplier")
  })

  it("shows every active combat Buff in grouped source lists", () => {
    expect(source).toContain("activeBuffIdsForPanel")
    expect(source).toContain("const activeBuffGroups = computed(() => groupActiveBuffs(activeBuffBadges.value))")
    expect(source).toContain('import { groupActiveBuffs } from "@/utils/activeBuffGroups"')
    expect(source).not.toContain(".slice(0, 8).map(id =>")
    expect(source).toContain("v-if=\"!activeBuffIdsForPanel.length\"")
  })

  it("keeps the in-combat Buff section collapsed by default and persists the toggle", () => {
    expect(source).toContain('import { readBuffSectionExpanded, writeBuffSectionExpanded } from "@/utils/workbenchPreferences"')
    expect(source).toContain("const buffSectionExpanded = ref(false)")
    expect(source).toContain('data-testid="toggle-workbench-buff"')
    expect(source).toContain(':expanded="buffSectionExpanded"')
    expect(source).toContain('aria-controls="workbench-buff-content"')
    expect(source).toContain("buffSectionExpanded.value = readBuffSectionExpanded()")
    expect(source).toContain("watch(buffSectionExpanded, expanded => writeBuffSectionExpanded(expanded))")
    expect(source).toContain(':hidden="!buffSectionExpanded && !buffContextError"')
  })

  it("wires teammate w-engine refinement labels while counting only true custom buffs", () => {
    expect(source).toContain("buffLabelForId(id, {")
    expect(source).toContain("addedBuffs: buildStore.addedBuffs")
    expect(source).toContain("const customAddedBuffCount = computed")
    expect(source).toContain('.filter((buff: any) => buff?.sourceKind === "custom").length')
    expect(source).toContain("自定义 {{ customAddedBuffCount }} 条")
    expect(source).not.toContain("自定义 {{ buildStore.addedBuffs.length }} 条")
  })

  it("merges damage and optimizer into one three-column workbench", () => {
    expect(source).not.toContain("<NTabs")
    expect(source).not.toContain("NTabPane")
    expect(source).toContain("workbench-merged-grid")
    expect(source).toContain("workbench-left")
    expect(source).toContain("workbench-center")
    expect(source).toContain("workbench-right")
    expect(source.match(/class="[^"]*workbench-surface/g)).toHaveLength(3)
    expect(source).toContain("workbench-section")
    expect(source).toContain("DamageWhiteBox")
    expect(source).toContain("PanelStatTable")
    expect(source.match(/<PanelStatTable/g)).toHaveLength(1)
    expect(source.match(/:important-stats="selectedAgent\?\.importantPanelStats"/g)).toHaveLength(1)
    expect(source).toContain(':in-combat-panel="buildStore.result?.inCombat?.panel"')
    expect(source).toContain("damage-panel-compare")
    expect(source).not.toContain("damage-panel-grid")
  })

  it("offers one-click skill level presets that write all categories at once", () => {
    expect(source).toContain('data-testid="skill-level-preset-12"')
    expect(source).toContain('data-testid="skill-level-preset-max"')
    expect(source).toContain("buildStore.updateSkillLevels(levels)")
    expect(source).toContain(':aria-pressed="skillLevelPresetActive(12)"')
  })

  it("resets the result change badge when the drive-disc scheme changes", () => {
    expect(source).toContain(':context-key="summaryContextKey"')
    const start = source.indexOf("const summaryContextKey = computed")
    expect(start).toBeGreaterThan(-1)
    const contextKey = source.slice(start, start + 400)
    expect(contextKey).toContain('mode === "manual"')
    expect(contextKey).toContain("selectedDriveDiscs.value.map((disc: any) => disc.id)")
    expect(contextKey).toContain("`${buildStore.agentId}|${mode}|${scheme}`")
  })

  it("offers one-click skill level presets that write all categories at once", () => {
    expect(source).toContain('data-testid="skill-level-preset-12"')
    expect(source).toContain('data-testid="skill-level-preset-max"')
    expect(source).toContain("buildStore.updateSkillLevels(levels)")
    expect(source).toContain(':aria-pressed="skillLevelPresetActive(12)"')
  })

  it("orders the right column as panel, damage summary, then white box", () => {
    // 作者版把面板放在伤害汇总之前（见 WorkbenchResultColumn.test.ts）
    const summaryStart = source.indexOf('<DamageSummaryBar class="workbench-summary-section"')
    const panelStart = source.indexOf('<section class="workbench-section damage-panel-card">')
    const whiteBoxStart = source.indexOf('<section class="workbench-section workbench-whitebox-section">')

    expect(panelStart).toBeGreaterThan(-1)
    expect(summaryStart).toBeGreaterThan(panelStart)
    expect(whiteBoxStart).toBeGreaterThan(summaryStart)
  })

  it("computes per-disc contributions off the main calculation and passes them to slot cards", () => {
    const logic = source.slice(source.indexOf("function updateDriveDiscContributions()"), source.indexOf("onBeforeUnmount(() => clearTimeout(driveDiscContributionTimer))"))
    expect(logic).toContain("activeDriveDisc4pcRuntimeInputs(catalog, remaining, optimizerStore.settings)")
    expect(logic).toContain("calculateInCombatPanel(catalog, buildStore.buildInput(catalog, meta, remaining, { runtimeInputs }))")
    expect(logic).toContain("setTimeout(updateDriveDiscContributions, DRIVE_DISC_CONTRIBUTION_DELAY_MS)")
    expect(source).toContain(':contribution="row.disc ? driveDiscContributions[String(row.disc.id)] ?? null : null"')
  })

  it("restores saved optimizer results and leaves an expired optimized mode for manual", () => {
    const restore = source.slice(source.indexOf("function restoreOptimizerResults()"), source.indexOf("const restoredResultsTimeText"))
    expect(restore).toContain("optimizerStore.restoreSavedResults(\n    ownerId, buildStore.agentId, inventoryStore.driveDiscs, catalogFingerprint.value,")
    expect(restore).toContain('if (buildStore.discMode === "optimized") {')
    expect(restore).toContain('buildStore.setDiscMode("manual")')
    expect(restore).toContain("optimizedResultsExpired.value = true")
    // 加载时角色从空值初始化不算切换
    expect(restore).toContain("if (previousAgentId && previousAgentId !== agentId) optimizedResultsExpired.value = false")
    expect(source).toContain("    recalculate()\n    restoreOptimizerResults()\n")
    expect(source).toContain('data-testid="optimizer-results-expired-notice"')
    expect(source).toContain('data-testid="optimizer-restored-results-note"')
  })

  it("prevents long Miyabi calculation labels from widening the left workbench column", () => {
    expect(source).toContain('class="workbench-section-body metric-grid calculation-summary-grid"')
    expect(source).toContain('class="metric calculation-event-summary"')
    expect(source).toContain('class="workbench-inset-list calculation-event-summary-tags"')
    expect(source).toContain(".workbench-left .section-band {")
    expect(source).toContain("grid-template-columns: minmax(0, 1fr);")
    expect(source).toContain(".workbench-left > *,")
    expect(source).toContain(".workbench-inset-name {")
    expect(source).toContain("overflow-wrap: anywhere;")
    expect(source).toContain("text-overflow: ellipsis;")
  })

  it("uses compact spacing and shared label typography in the calculation summary", () => {
    expect(source).toContain(`.calculation-summary-grid > .metric {
  margin: 0;
}`)
    expect(source).toContain(`.calculation-event-summary-heading .metric-title {
  min-width: 0;
  margin: 0;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 400;
  line-height: 1.6;
}`)
  })

  it("keeps all calculation events collapsed by default behind an accessible toggle", () => {
    expect(source).toContain("const showAllDamageEvents = ref(false)")
    expect(source).toContain("const visibleDamageEventSummary = computed(() => showAllDamageEvents.value ? damageEventSummary.value : [])")
    expect(source).toContain('data-testid="calculation-event-summary-toggle"')
    expect(source).toContain(':expanded="showAllDamageEvents"')
    expect(source).toContain('aria-controls="calculation-event-summary-list"')
    expect(source.match(/label="展开"\n\s*expanded-label="收起"/g)).toHaveLength(2)
    expect(source).toContain('<ol v-show="showAllDamageEvents" id="calculation-event-summary-list"')
    const heading = source.slice(source.indexOf('<div class="calculation-event-summary-heading">'), source.indexOf('id="calculation-event-summary-list" class="workbench-inset-list'))
    expect(heading).toContain('data-testid="calculation-event-summary-toggle"')
    expect(source).toContain("watch(damageEventSummarySignature")
  })

  it("passes the rupture sheer-force flag to the panel comparison table", () => {
    expect(source.match(/:include-sheer-force=\"selectedAgent\?\.specialty === 'rupture'\"/g)).toHaveLength(1)
  })

  it("splits event management from optimizer configuration", () => {
    expect(source).toContain("showCalculationConfig")
    expect(source).toContain("showOptimizerConfig")
    expect(source).toContain("OptimizerConfigModal")
    expect(source).toContain("openLazyDialog(optimizerConfigDialog, showOptimizerConfig)")
    expect(source).toContain('@click="openOptimizerConfig"')
    expect(source).toContain("计算配置")
    expect(source).toContain("@save=\"saveCalculationConfig\"")
    expect(source).toContain("@save=\"saveOptimizerConfig\"")
    expect(source).not.toContain("@save-optimizer")
  })

  it("exposes the four out-of-combat panel minimum fields", () => {
    expect(source).toContain('{ key: "atk", label: "攻击力" }')
    expect(source).toContain('{ key: "anomalyProficiency", label: "异常精通" }')
    expect(source).toContain('{ key: "critRate", label: "暴击率%" }')
    expect(source).toContain('{ key: "critDmg", label: "暴击伤害%" }')
    expect(source).not.toContain('{ key: "energyRegen", label: "能量自动回复%" }')
  })

  it("makes all workbench configuration entrypoints prominent without competing with the run action", () => {
    expect(source).toContain('<NButton class="prominent-config-button workbench-action-button workbench-action-button--buff" size="small" data-testid="open-buff-picker"')
    expect(source).toContain('<NButton class="prominent-config-button workbench-action-button workbench-action-button--calculation" size="small" data-testid="open-calculation-config"')
    expect(source).toContain("编辑事件")
    expect(source).toContain('<NButton class="prominent-config-button workbench-action-button workbench-action-button--optimizer" size="medium" data-testid="open-optimizer-config"')
    expect(source.match(/class="prominent-config-button(?:\s|"|')/g)).toHaveLength(3)
    expect(source).toContain("选择 Buff")
  })

  it("separates optimizer execution styling from configuration actions", () => {
    expect(source).toContain('<NButton v-if="!optimizerStore.isBusy" class="optimizer-action-button optimizer-action-button--start" type="primary" :disabled="!canRunOptimization" @click="runOptimization">')
    expect(source).toContain('<NButton v-else class="optimizer-action-button optimizer-action-button--cancel" type="warning" @click="optimizerStore.cancel">取消优化</NButton>')
  })

  it("uses one rich selector for each selected agent and w-engine", () => {
    expect(source).not.toContain("selection-summary")
    expect(source).toContain("<AgentSelect")
    expect(source).toContain("<WEngineSelect")
    expect(source).toContain(':items="catalogStore.displayAgents"')
    expect(source).toContain(':items="catalogStore.displayWEngines"')
    expect(source).toContain(':agent="selectedAgent"')
    expect(source).toContain('aria-label="选择角色"')
    expect(source).toContain('aria-label="选择音擎"')
  })

  it("packs the agent selector and level controls into a denser three-column section", () => {
    expect(source).toContain("workbench-agent-header")
    expect(source).toContain('data-layout-surface="agent-profile-fields"')
    expect(source).toContain('data-layout-surface="skill-level-fields"')
  })

  it("keeps workbench borders scoped to one surface per column", () => {
    expect(source.match(/class="[^"]*workbench-surface/g)).toHaveLength(3)
    expect(source).not.toContain('class="panel optimizer-constraint-panel"')
    expect(source).not.toContain('class="panel drive-disc-workbench-panel"')
  })

  it("passes the selected core skill level into the Buff picker", () => {
    expect(source).toContain(':core-skill-level="String(buildStore.coreSkillLevel)"')
  })

  it("shows the resolved admin default calculation name in the settings summary", () => {
    expect(source).toContain("const calculationModeLabel = computed")
    expect(source).toContain("selectedAgent.value?.defaultCalculationConfig,")
    expect(source).toContain("buildStore.potentialLevel,")
    expect(source).toContain("`默认循环（${name}）`")
    expect(source).toContain("<dd>{{ calculationModeLabel }}</dd>")
    expect(source).not.toContain("<dd>{{ damageModeLabel(buildStore.damageConfig.mode) }}</dd>")
  })

  it("shows potential controls only for agents with a potential vision and wires the level everywhere", () => {
    expect(source).toContain('v-if="selectedAgent?.potentialVision"')
    expect(source).toContain('aria-label="潜能影像"')
    expect(source).toContain('label: level === 0 ? "P0 · 关闭 / 未激发" : `P${level}`')
    expect(source).toContain("buildStore.setPotentialLevel")
    expect(source).toContain("potentialLevel: buildStore.potentialLevel")
    expect(source.match(/:potential-level="buildStore\.potentialLevel"/g)).toHaveLength(2)
    expect(source).toContain("build-profile-grid--potential")
  })

  it("loads optimizer constraints from the selected agent", () => {
    expect(source).toContain("optimizerStore.initialize(")
    expect(source).toContain("catalogStore.displayAgents.find((item: any) => item.id === buildStore.agentId)")
    expect(source).toContain("optimizerStore.loadAgentSettings")
    expect(source).not.toContain("optimizerStore.applyAgentPreferredDriveDiscSet")
    expect(source).toContain("@update:value=\"value => selectAgent(String(value))\"")
  })

  it("uses display collections for every workbench catalog picker", () => {
    expect(source).toContain(':items="catalogStore.displayAgents"')
    expect(source).toContain("catalogStore.displayWEngines.find")
    expect(source).toContain("[...catalogStore.displayDriveDiscSets]")
    expect(source).toContain(':drive-disc-sets="catalogStore.displayDriveDiscSets"')
    expect(source).toContain("catalogStore.displayAgentSkills.find")
  })

  it("prevents optimization when a required display collection is empty", () => {
    expect(source).toContain("const canRunOptimization = computed")
    expect(source).toContain("if (!canRunOptimization.value)")
    expect(source).toContain(':disabled="!canRunOptimization"')
    expect(source).toContain("当前没有可用于优化的可见角色、音擎或驱动盘套装")
    expect(source).toContain("&& optimizerStore.fourPieceSetIds.length")
    // 弹窗内部用 require-selection + 草稿是否变化控制“应用限制”，细节见 OptimizerSetChoiceModal.test.ts
    expect(source).toContain("require-selection")
    expect(source).toContain(':initial-ids="fourPieceSetModalInitialIds"')
    expect(source).toContain('@apply="applyFourPieceSetModalSelection"')
    expect(source).not.toContain('optimizerStore.setFourPieceSets([catalogStore.displayDriveDiscSets[0]?.id ?? ""].filter(Boolean))')
  })

  it("applies the currently saved matching four-piece runtime to every drive-disc mode", () => {
    expect(source).toContain("selectedDriveDiscRuntimeInputs")
    expect(source).toContain("activeDriveDisc4pcRuntimeInputs")
    expect(source).toContain("optimizerStore.settings")
    expect(source).not.toContain("selectedOptimizedRuntimeInputs")
    expect(source).toContain("selectedBuildOptions.value")
    expect(source).toContain("driveDiscRuntimeInputs: selectedDriveDiscRuntimeInputs.value")
  })

  it("marks retained optimizer rankings as stale after constraints or calculation inputs change", () => {
    expect(source).toContain("optimizerStore.resultsAreStale")
    expect(source).toContain("optimizerStore.calculationInputChanged(optimizerInput())")
    expect(source).toContain("optimizerResultsAreStale")
    expect(source).toContain("配置已更新，需重新优化")
    expect(source).toContain(':stale="optimizerResultsAreStale"')
  })

  it("keeps two-piece and four-piece limits in drafts until explicitly applied", () => {
    expect(source).toContain("fourPieceSetModalInitialIds.value = [...optimizerStore.fourPieceSetIds]")
    expect(source).toContain("optimizerStore.setFourPieceSets(ids)")
    expect(source).toContain("twoPieceSetModalInitialIds.value = [...optimizerStore.twoPieceSetIds]")
    expect(source).toContain("optimizerStore.setTwoPieceSetIds(ids)")
    expect(source).toContain('@apply="applyFourPieceSetModalSelection"')
    expect(source).toContain('@apply="applyTwoPieceSetModalSelection"')
  })
})

describe("WorkbenchView drive disc loadout isolation", () => {
  it("uses the current agent loadouts for options, selection, scoring, and calculation", () => {
    expect(source).toContain("inventoryStore.loadoutsForAgent(buildStore.agentId)")
    expect(source).toContain("currentAgentLoadouts.value")
    expect(source).toContain("loadoutId: selectedLoadout.value?.id ?? \"\"")
    expect(source).toContain("agentId: buildStore.agentId")
    expect(source).toContain(":value=\"selectedLoadout?.id ?? ''\"")
    expect(source).toContain("hasMismatchedLoadoutSelection")
    expect(source).toContain("当前保存的套装不属于该角色，请重新选择该角色的套装。")
    expect(source).not.toContain("inventoryStore.loadouts.find((item: any) => item.id === buildStore.selectedLoadoutId)")
    expect(source).not.toContain("...inventoryStore.loadouts.map((item: any)")
  })
})

describe("WorkbenchView optimizer result details", () => {
  it("uses an immediate top-ten slider selector instead of a rank dropdown", () => {
    expect(source).toContain("OPTIMIZED_RESULT_LIMIT = 10")
    expect(source).toContain("topOptimizedResultSchemes")
    expect(source).toContain("OptimizerResultSelector")
    expect(source).toContain(':model-value="buildStore.selectedOptimizedRank"')
    expect(source).toContain('@update:model-value="buildStore.selectOptimizedRank"')
    expect(source).toContain("buildStore.selectedOptimizedRank")
    expect(source).not.toContain("optimizer-result-rank-select")
    expect(source).not.toContain("showOptimizedApplyConfirm")
    expect(source).not.toContain("applySelectedOptimizerResult")
    expect(source).not.toContain("optimizerStore.results.slice(0, 10)")
  })

  it("renders every optimizer result slot with full drive disc attributes", () => {
    expect(source).toContain("OPTIMIZER_RESULT_SLOTS = [1, 2, 3, 4, 5, 6]")
    expect(source).toContain("selectedDriveDiscRows")
    expect(source).toContain("<DriveDiscSlotCard")
    expect(source).toContain('stat-layout="vertical"')
    expect(source).toContain(':show-reservation="reservationUiEnabled && !activeReference"')
    expect(source).toContain(':reservation-action="reservationUiEnabled && !activeReference"')
    expect(source).not.toContain('<template v-if="reservationUiEnabled">')
  })

  it("uses the unified score selector for every non-optimized scheme source", () => {
    expect(source).toContain("const currentDriveDiscScore = computed<number | null>")
    expect(source).toContain("const optimizerReferenceScore = computed<number | null>")
    expect(source).toContain("const driveDiscReferenceScore = computed")
    expect(source).toContain("const showDriveDiscComparisonPercentage = computed")
    expect(source).toContain("countEffectiveDriveDiscSubstats")
    expect(source).toContain("const selectedAgentImportantSubStats = computed")
    expect(source).toContain("const effectiveDriveDiscSubstats = computed")
    expect(source).toContain(':effective-substat-counts="effectiveDriveDiscSubstats"')
    expect(source).toContain(':show-rank="false"')
    expect(source).toContain(':show-controls="false"')
    expect(source).toContain(':show-percentage="showDriveDiscComparisonPercentage"')
    expect(source).not.toContain("panelSummaryText")
  })

  it("labels optimized results with the four-piece set that produced them", () => {
    expect(source).toContain("selectedOptimizedScheme.value?.fourPieceSetId")
    expect(source).toContain("实际 4 件套：{{ labelOf(selectedOptimizedFourPieceSet) }}")
  })

  it("gates one-disc reservation controls without exposing batch reservation actions", () => {
    expect(source).toContain("reservationUiEnabled")
    expect(source).toContain("toggleSchemeDiscReservation")
    expect(source).toContain("applySchemeDiscReservation")
    expect(source).toContain("schemeReservationConflicts")
    expect(source).toContain('target-agent-id="buildStore.agentId"')
    expect(source).toContain("reservation-action")
    expect(source).toContain('@toggle-reservation="toggleSchemeDiscReservation"')
    expect(source).toContain("转移并锁定")
    expect(source).toContain("inventoryById.get(String(disc.id))")
    expect(slotCardSource).toContain("disc-reservation-button")
    expect(slotCardSource).toContain("toggleReservation")
    expect(pickerSource).toContain("showReservation")
    expect(source).not.toContain("保存并锁定")
    expect(source).not.toContain("转移并锁定整套")
  })

  it("gates role exclusions separately and keeps results visible when restrictions change", () => {
    expect(source).toContain("driveDiscExclusionsUiEnabled")
    expect(source).toContain("toggleSchemeDiscExclusion")
    expect(source).toContain('@toggle-exclusion="toggleSchemeDiscExclusion"')
    expect(source).toContain("解除锁定并排除")
    expect(source).toContain("取消排除并锁定")
    expect(source).toContain("驱动盘使用限制已更新，需重新优化")
    expect(source).toContain("当前结果仍可查看和计算")
    expect(source).toContain("锁定：")
    expect(source).toContain("排除：")
    expect(source).toContain("restriction-hint-button-lock")
    expect(source).toContain("restriction-hint-button-exclusion")
    expect(source).toContain("<LockKeyhole")
    expect(source).toContain("<Ban")
    expect(slotCardSource).toContain("disc-exclusion-button")
    expect(pickerSource).toContain("excluded-explicit")
  })

  it("uses the shared modal picker and current-scheme save for manual drive discs", () => {
    // 无论是否开启使用限制，自选都使用同一个 DriveDiscPickerModal，不再保留重复的旧弹窗
    expect(source).toContain("showManualDiscPicker")
    expect(source).toContain('<DriveDiscPickerModal\n    v-model:show="showManualDiscPicker"')
    expect(source).toContain(':show-reservation="reservationUiEnabled"')
    expect(source).not.toContain('<NModal v-else v-model:show="showManualDiscPicker"')
    expect(pickerSource).toContain("manual-disc-option-list")
    expect(pickerSource).toContain("mainStatOptions")
    expect(pickerSource).toContain('aria-label="搜索驱动盘"')
    expect(source).toContain("clearManualDriveDiscSlot")
    expect(source).toContain("showSaveLoadoutModal")
    expect(source).toContain("openSaveCurrentLoadout")
    expect(source).toContain("source: { type: \"manual\", scope: \"workbench\" }")
    expect(source).not.toContain("disc-slot-picker")
    expect(source).not.toContain("discOptions(row.slot)")
  })

  it("freezes the loadout payload while the save modal is open", () => {
    expect(source).toContain("type SaveLoadoutDraft = {")
    expect(source).toContain("id: string")
    expect(source).toContain("ownerId: string")
    expect(source).toContain("const saveLoadoutDraft = ref<SaveLoadoutDraft | null>(null)")
    expect(source).toContain("function createLoadoutId()")
    expect(source.match(/id: createLoadoutId\(\)/g)).toHaveLength(2)
    expect(source.match(/ownerId: String\(inventoryStore\.store\?\.currentOwnerId/g)).toHaveLength(2)
    expect(source).toContain("driveDiscIdsBySlot: driveDiscIdsBySlotFromDiscs(scheme.driveDiscs)")
    expect(source).toContain("agentId: String(buildStore.agentId ?? \"\")")
    expect(source).toContain("score: scheme.score")
    expect(source).toContain("source: { type: \"optimizer\", rank: scheme.rank }")
    expect(source).toContain("id: draft.id")
    expect(source).toContain("ownerId: draft.ownerId")
    expect(source).toContain("driveDiscIdsBySlot: { ...draft.driveDiscIdsBySlot }")
    expect(source).toContain("source: { ...draft.source }")
  })

  it("keeps a pending loadout save open and blocks duplicate or dismiss actions", () => {
    expect(source).toContain("const saveLoadoutBusy = ref(false)")
    expect(source).toContain("if (saveLoadoutBusy.value || !draft")
    expect(source).toContain(':mask-closable="!saveLoadoutBusy"')
    expect(source).toContain(':close-on-esc="!saveLoadoutBusy"')
    expect(source).toContain(':closable="!saveLoadoutBusy"')
    expect(source).toContain(':disabled="saveLoadoutBusy" @click="closeSaveLoadoutModal"')
    expect(source).toContain(':loading="saveLoadoutBusy"')
    expect(source).toContain(':disabled="saveLoadoutBusy || !saveLoadoutDiscCount"')
    expect(source).toContain("saveLoadoutBusy.value = false")
  })

  it("keeps save failures visible and retryable with stable error guidance", () => {
    expect(source).toContain("const SAVE_LOADOUT_WAIT_TIMEOUT_MS = 5_000")
    expect(source).toContain("const SAVE_LOADOUT_STORAGE_TIMEOUT_MS = 15_000")
    expect(source).toContain("waitTimeoutMs: SAVE_LOADOUT_WAIT_TIMEOUT_MS")
    expect(source).toContain("storageTimeoutMs: SAVE_LOADOUT_STORAGE_TIMEOUT_MS")
    expect(source).toContain('purpose: "保存套装"')
    expect(source).toContain('code === "DRIVE_DISC_STORE_BUSY"')
    expect(source).toContain('code === "DRIVE_DISC_STORAGE_TIMEOUT"')
    expect(source).toContain('data-testid="save-loadout-error"')
    expect(source).toContain("saveLoadoutError.value = saveLoadoutFailureMessage(error)")
    expect(source).toContain("message.error(saveLoadoutError.value)")
    expect(source).toContain('message.success("套装已保存")')
  })

  it("uses an icon-rich multi-select for manual drive disc sets", () => {
    expect(pickerSource).toContain("const setFilterIds = ref<string[]>([])")
    expect(pickerSource).toContain("for (const disc of props.discs)")
    expect(pickerSource).toContain(':render-label="renderSetLabel"')
    expect(pickerSource).toContain('max-tag-count="responsive"')
    expect(pickerSource).toContain("multiple")
    expect(pickerSource).toContain('placeholder="全部套装"')
    expect(pickerSource).toContain("thumbnailForDriveDiscSet(set)")
    expect(pickerSource).not.toContain('{ label: "全部套装", value: "" }')
    expect(source).toContain(':discs="inventoryStore.driveDiscs"')
  })

  it("shares set filters across slots while resetting slot-specific filters", () => {
    // 弹窗实例常驻：套装筛选跨号位保留，每次打开只重置主词条与搜索
    expect(pickerSource).toContain("!setFilterIds.value.length || setFilterIds.value.includes(discSetId)")
    expect(pickerSource).toContain("setFilterIds.value = setFilterIds.value.filter(id => validIds.has(id))")
    expect(pickerSource).toMatch(/watch\(\(\) => props\.show, visible => \{\s+if \(!visible\) return\s+mainStatFilter\.value = ""\s+search\.value = ""/)
    expect(source).toMatch(/activeManualDiscSlot\.value = Number\(slot\)\s+showManualDiscPicker\.value = true/)
  })

  it("formats stored drive disc stats through the shared combat formatter", () => {
    expect(source).toContain("storedStatLabel")
    expect(source).toContain("formatStoredStatValue")
  })
})

describe("WorkbenchView first-screen dedup", () => {
  it("keeps the drive disc panel subtitle free of the duplicated scheme score line", () => {
    expect(source).not.toContain("driveDiscAnalysisSourceLabel")
    expect(source).not.toContain("currentSchemeScoreLabel")
    expect(source).not.toContain('{{ selectedDriveDiscs.length }} / 6')
  })

  it("keeps the total score tag out of the panel card header", () => {
    expect(source).not.toContain("totalDamageLabel")
  })

  it("hides the optimized four-piece set label when it only repeats the user's own limit", () => {
    expect(source).toContain("const optimizedResultSetIsUserPinned = computed")
    expect(source).toContain("optimizerStore.fourPieceSetIds.includes(id)")
    expect(source).toContain("buildStore.discMode === 'optimized' && selectedOptimizedFourPieceSet && !optimizedResultSetIsUserPinned")
  })
})

describe("WorkbenchView drive disc scheme source", () => {
  it("separates the scheme source segmented control from the action buttons", () => {
    expect(source).toContain("const driveDiscModeOptions = [")
    expect(source).toContain('class="drive-disc-source-row"')
    expect(source).toContain('class="drive-disc-source-label"')
    expect(source).toContain("<WorkbenchSegmentedControl")
    expect(source).toContain(':model-value="buildStore.discMode"')
    expect(source).toContain('role="radiogroup"')
    expect(source).toContain('role="radio"')
    expect(source).toContain("@update:model-value=\"value => buildStore.setDiscMode(value as any)\"")
    expect(source).not.toContain("drive-disc-mode-toolbar")
    expect(source).not.toContain("drive-disc-mode-row")
  })

  it("keeps the optimized mode disabled until results exist", () => {
    expect(source).toContain("option.value === 'optimized' && !optimizerStore.resultSchemes.length")
  })

  it("keeps save and analysis as secondary actions next to the source row", () => {
    expect(source).toContain('class="toolbar drive-disc-action-toolbar"')
    expect(source).toContain("openSaveCurrentLoadout")
    expect(source).toContain('<NButton type="primary" size="small" data-testid="open-drive-disc-analysis"')
  })
})

describe("WorkbenchView default drive disc picker", () => {
  it("uses the shared picker with 20 rows and effective-substat sorting", () => {
    // 本地版只保留一个驱动盘选择弹窗，分页与有效词条排序由 DriveDiscPickerModal 提供
    expect(source).not.toContain('data-layout-surface="manual-drive-disc-picker"')
    expect(pickerSource).toContain("useDriveDiscPagination(filteredDiscs, 20)")
    expect(pickerSource).toContain('aria-label="驱动盘排序方式"')
    expect(pickerSource).toContain("canSortByEffective")
  })
})
