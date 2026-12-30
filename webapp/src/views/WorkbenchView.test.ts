import { useCustomPanelStore } from "@/stores/custom-panel"
import { setWorkbenchMode } from "@runtime/workbench-mode"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { flushPromises, mount } from "@vue/test-utils"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, describe, expect, it, vi } from "vitest"
import { defineComponent, h, nextTick } from "vue"
import { useAccountStore } from "@/stores/account"
import { useBuildStore } from "@/stores/build"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { useOptimizerStore } from "@/stores/optimizer"
import agentsData from "../../../data/agents.json"
import agentSkillsData from "../../../data/agent_skills.json"
import wEnginesData from "../../../data/w_engines.json"
import driveDiscSetsData from "../../../data/drive_disc_sets.json"
import combatBuffCatalog from "../../../data/combat_buffs.json"
import { projectTeammateGroupMechanismBuffs } from "@core/sharedMechanism.js"

function projectedRobinTeammateGroup() {
  const raw = combatBuffCatalog.teammates.find(group => group.id === "robin")!
  return projectTeammateGroupMechanismBuffs(structuredClone(raw), agentsData.agents)
}

const messageMock = vi.hoisted(() => ({
  error: vi.fn(),
  success: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}))

const optimizerConfigImportState = vi.hoisted(() => ({
  shouldFailNext: false,
  attempts: 0,
}))

vi.mock("naive-ui", async importOriginal => {
  const actual = await importOriginal<typeof import("naive-ui")>()
  return {
    ...actual,
    useMessage: () => messageMock,
  }
})

vi.mock("@runtime/enka-teammate-sources", () => ({
  teammateSourcesFromStore: () => ({ ownerId: "default", history: {}, loadouts: [] }),
  readTeammateSources: () => Promise.resolve({
    build: "",
    legacy: "",
    sources: { ownerId: "default", history: {}, loadouts: [] },
  }),
}))

vi.mock("@/components/CalculationConfigModal.vue", () => ({
  __esModule: true,
  default: defineComponent({
    name: "CalculationConfigModal",
    props: ["show", "saveHandler", "targetConfig", "linkedBoss", "damageConfig"],
    emits: ["update:show", "save", "change-boss"],
    setup(props) {
      return () => (props.show ? h("div", { "data-testid": "stub-calculation-config-modal" }) : null)
    },
  }),
}))

vi.mock("@/components/OptimizerConfigModal.vue", () => {
  optimizerConfigImportState.attempts += 1
  if (optimizerConfigImportState.shouldFailNext) {
    optimizerConfigImportState.shouldFailNext = false
    throw new Error("Chunk load failed")
  }
  return {
    __esModule: true,
    default: defineComponent({
      name: "OptimizerConfigModal",
      props: ["show"],
      emits: ["update:show", "save"],
      setup(props) {
        return () => (props.show ? h("div", { "data-testid": "stub-optimizer-config-modal" }) : null)
      },
    }),
  }
})

import LuminescenceParameterFields from "@/components/LuminescenceParameterFields.vue"
import WorkbenchView from "@/views/WorkbenchView.vue"

const viewPath = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "WorkbenchView.vue")
const viewDir = path.dirname(fileURLToPath(import.meta.url))
const workbenchComponentDir = path.resolve(viewDir, "../components/workbench")
const viewSource = readFileSync(viewPath, "utf8").replace(/\r\n/g, "\n")
const source = [
  viewSource,
  ...readdirSync(workbenchComponentDir).filter(file => file.endsWith(".vue")).sort().map(file => readFileSync(path.join(workbenchComponentDir, file), "utf8")),
  readFileSync(path.resolve(viewDir, "../styles/workbench.css"), "utf8"),
  readFileSync(path.resolve(viewDir, "../styles/workbench-view.css"), "utf8"),
].join("\n")
const componentDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../components")
const slotCardSource = readFileSync(path.join(componentDir, "DriveDiscSlotCard.vue"), "utf8")
const pickerSource = readFileSync(path.join(componentDir, "DriveDiscPickerModal.vue"), "utf8")

describe("WorkbenchView optimizer progress", () => {
  it("uses the start button as the only optimizer entrypoint with precheck delegation", () => {
    expect(source).not.toContain("任务规模预估")
    expect(source).not.toContain("previewOptimization")
    expect(source).toContain("@click=\"handleStartOptimizationClick\"")
    expect(source).toContain("async function runOptimization")
  })

  it("renders optimizer progress inside the fixed-height status slot while busy", () => {
    expect(source).toContain('data-testid="optimizer-status-slot"')
    expect(source).toContain('v-if="optimizerStore.isBusy"')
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

  it("keeps internal algorithms and legacy trigger modes out of the workbench", () => {
    expect(source).not.toContain("optimizerAlgorithmOptions")
    expect(source).not.toContain("heuristic-potential")
    expect(source).not.toContain("optimizerResultKindText")
    expect(source).not.toContain("4件套 Buff：手动")
  })

  it("exposes a clickable summary and persistent condition entry beside the primary button", () => {
    expect(source).toContain('data-testid="optimizer-condition-summary"')
    expect(source).toContain("minimumSummary(optimizerStore.minimums)")
    expect(source).toContain("optimizerConditions.title")
    expect(source).not.toContain("主词条限制 $")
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

  it("places optimizer controls above the drive-disc scheme and keeps save actions in the scheme panel", () => {
    const optimizerSectionStart = source.indexOf('class="workbench-card workbench-section optimizer-constraint-panel card-opt-top"')
    const driveDiscSectionStart = source.indexOf('class="workbench-card workbench-section drive-disc-workbench-panel card-discs"')
    expect(optimizerSectionStart).toBeGreaterThan(-1)
    expect(driveDiscSectionStart).toBeGreaterThan(optimizerSectionStart)
    const optimizerSection = source.slice(optimizerSectionStart, source.indexOf("</section>", optimizerSectionStart))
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
    expect(source).toContain('class="drive-disc-analysis-btn" size="small" data-testid="open-drive-disc-analysis"')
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

  it("edits Luminescence team parameters inline inside Step 4 while hiding the redundant default-scheme row and prioritizing missing params on optimize", () => {
    expect(source).toContain('import LuminescenceParameterFields from "@/components/LuminescenceParameterFields.vue"')
    expect(source).toContain('import { resolveLuminescenceParameters } from "@/utils/luminescenceParameters"')
    expect(source).toContain("const activeLuminescenceEvent = computed")
    expect(source).toContain("const isPureLuminescenceMode = computed")
    expect(source).toContain("resolveLuminescenceParameters(activeLuminescenceEvent.value)")
    expect(source).toContain('data-layout-surface="calculation-summary"')
    expect(source).toContain('v-if="!isPureLuminescenceMode"')
    expect(source).toContain('data-testid="luminescence-summary-row"')
    expect(source).toContain('class="battle-row battle-row--luminescence"')
    expect(source).toContain('data-testid="luminescence-param-modal"')
    expect(source).toContain('variant="compact"')
    expect(source).toContain("共 {{ damageEventSummary.length }} 项事件")
    expect(source).not.toContain('data-testid="open-luminescence-modal"')
  })

  it("keeps Step 4 compact without inline expansion and locks calculation inputs while optimizing", () => {
    expect(source).toContain('class="battle-row"')
    expect(source).not.toContain("calculation-event-summary-toggle")
    expect(source).toContain('data-testid="open-calculation-config"')
    expect(source).toContain("请先填写有效的队友初始攻击力和耀变伤害占比。")
  })

  it("does not invent or persist a measured-reference build", () => {
    expect(source).not.toContain('"referenceAnomalyProficiency"')
    expect(source).not.toContain('"referenceLuminescenceDamageMultiplier"')
    expect(source).not.toContain("patch.referenceAnomalyProficiency")
    expect(source).not.toContain("patch.referenceLuminescenceDamageMultiplier")
  })

  it("splits buff counts across character, team, and environment cards without counting own W-Engine team buffs as teammates", () => {
    expect(source).toContain("activeBuffIdsForPanel")
    expect(source).toContain("buildCombatBuffGroups({")
    expect(source).toContain("const characterBuffCount = computed")
    expect(source).toContain("const teamTotalBuffCount = computed")
    expect(source).toContain("const envTotalBuffCount = computed")
    expect(source).toContain("const hasAnyTeammateConfig = computed")
    expect(source).toContain("const customAddedBuffCount = computed")
    expect(source).toContain('buff?.sourceKind === "custom"')
  })

  it("scopes BuffPickerModal to character, team, or environment and runs legacy teammate reset only after read-only pre-check confirmation on team scope", () => {
    expect(source).toContain('buildStore.needsLegacyTeammateReset(catalogStore.meta)')
    expect(source).toContain('data-testid="legacy-teammate-reset-modal"')
    expect(source).toContain('scope === "team" && Boolean(options?.confirmedLegacyReset)\n      ? await buildStore.prepareBuffPicker(catalogStore.meta)\n      : false')
    expect(source).toContain('data-testid="open-character-config"')
    expect(source).toContain('data-testid="open-buff-picker"')
    expect(source).toContain('data-testid="open-env-buff-picker"')
    expect(source).toContain(':allowed-categories="buffPickerAllowedCategories"')
    expect(source).toContain(':include-skills-tab="buffPickerIncludeSkillsTab"')
    expect(source).toContain(':skill-level-controls="skillLevelControls"')
    expect(source).toContain(':next-step-label="buffPickerNextStepLabel"')
    expect(source).toContain(':advance-next="advanceFromBuffPicker"')
    expect(source).toContain(':target-config="buildStore.targetConfig"')
    expect(source).toContain(':save-handler="saveCalculationAndTargetConfig"')
  })

  it("merges damage and optimizer into one three-column modular card workbench", () => {
    expect(source).not.toContain("<NTabs")
    expect(source).not.toContain("NTabPane")
    expect(source).toContain("workbench-merged-grid")
    expect(source).toContain("workbench-left")
    expect(source).toContain("workbench-center")
    expect(source).toContain("workbench-right")
    expect(source.match(/class="[^"]*workbench-column/g)).toHaveLength(3)
    expect(source.match(/class="[^"]*workbench-card/g)?.length ?? 0).toBeGreaterThanOrEqual(8)
    expect(source).toContain("workbench-section")
    expect(source).toContain("DamageWhiteBox")
    expect(source).toContain("PanelStatTable")
    expect(source.match(/<PanelStatTable/g)).toHaveLength(1)
    expect(source.match(/:important-stats="selectedAgent\?\.importantPanelStats"/g)).toHaveLength(1)
    expect(source).toContain(':in-combat-panel="activeInCombatPanel"')
    expect(source).toContain("damage-panel-compare")
    expect(source).not.toContain("damage-panel-grid")
  })

  it("moves 5 skill levels and quick presets into the character configuration modal", () => {
    const buffsSubdir = path.join(workbenchComponentDir, "buffs")
    const buffPickerSource = [
      readFileSync(path.join(componentDir, "BuffPickerModal.vue"), "utf8"),
      ...(existsSync(buffsSubdir)
        ? readdirSync(buffsSubdir).filter(file => file.endsWith(".vue")).sort().map(file => readFileSync(path.join(buffsSubdir, file), "utf8"))
        : []),
    ].join("\n")
    expect(source).toContain("skillLevelsSummaryText")
    expect(buffPickerSource).toContain('data-testid="skill-level-preset-12"')
    expect(buffPickerSource).toContain('data-testid="skill-level-preset-max"')
    expect(source).not.toContain('data-layout-surface="skill-level-fields"')
  })

  it("orders the right column as damage summary, panel, then white box", () => {
    const summaryStart = source.indexOf("<DamageSummaryBar")
    const panelStart = source.indexOf('<section class="workbench-section damage-panel-card">')
    const whiteBoxStart = source.indexOf('<section class="workbench-card workbench-section workbench-whitebox-section">')

    expect(summaryStart).toBeGreaterThan(-1)
    expect(panelStart).toBeGreaterThan(summaryStart)
    expect(whiteBoxStart).toBeGreaterThan(panelStart)
    expect(source).toContain(".workbench-summary-section + .workbench-section")
  })

  it("prevents long calculation labels from widening the left workbench column", () => {
    expect(source).toContain(".workbench-left .section-band {")
    expect(source).toContain("grid-template-columns: minmax(0, 1fr);")
    expect(source).toContain(".workbench-left > *,")
    expect(source).toContain(".battle-row-copy strong {")
    expect(source).toContain("text-overflow: ellipsis;")
  })

  it("passes the rupture sheer-force flag to the panel comparison table", () => {
    expect(source.match(/:include-sheer-force=\"selectedAgent\?\.specialty === 'rupture'\"/g)).toHaveLength(1)
  })

  it("splits event management from optimizer configuration", () => {
    expect(source).toContain("showCalculationConfig")
    expect(source).toContain("showOptimizerConfig")
    expect(source).toContain("OptimizerConfigModal")
    expect(source).toContain("showOptimizerConfig = true")
    expect(source).toContain("优化条件")
    expect(source).toContain("@save=\"saveCalculationConfig\"")
    expect(source).toContain("@save=\"saveOptimizerConfig\"")
    expect(source).not.toContain("@save-optimizer")
  })

  it("passes role, saved extra fields and current panel to the optimizer editor", () => {
    expect(source).toContain(':agent="selectedAgent"')
    expect(source).toContain(':minimum-extras="optimizerStore.minimumExtras"')
    expect(source).toContain(':current-panel="activeOutOfCombat?.panel"')
  })

  it("wires the 4-step left cards, empty-team one-time confirmation, and always-prominent start CTA", () => {
    expect(source).not.toContain("<WorkbenchGuideBar")
    expect(source).not.toContain("<WorkbenchPrecheckModal")
    expect(source).toContain('data-testid="empty-team-confirm-modal"')
    expect(source).not.toContain("workbench-agent-hero-frame")
    expect(source).toContain(':imported-agent-ids="importedAgentIds"')
    expect(source).toContain('data-testid="open-character-config"')
    expect(source).toContain("技能与增益")
    expect(source).toContain('data-testid="open-buff-picker"')
    expect(source).toContain("配置队友与装备增益")
    expect(source).toContain('data-testid="workbench-team-wengine-pill"')
    expect(source).toContain('data-testid="workbench-team-disc-pill"')
    expect(source).toContain('data-testid="open-env-buff-picker"')
    expect(source).toContain('data-testid="open-calculation-config"')
    expect(source).toContain("配置技能循环与目标")
    expect(source).toContain('data-testid="open-enemy-target-modal"')
    expect(source).toContain("Boss 设置")
    expect(source).toContain('data-testid="open-optimizer-config"')
    expect(source).toContain("优化条件")
    expect(source).toContain('data-testid="disc-restriction-help"')
  })

  it("places the prominent optimization CTA beside conditions, swaps to high-contrast cancel, and decouples rerun label from dismissed notices", () => {
    expect(source).toContain('class="opt-cta-cell"')
    expect(source).toContain('class="optimizer-action-button optimizer-action-button--start"')
    expect(source).toContain("optimizer-action-button--cancel")
    expect(source).toContain("取消优化")
    expect(source).toContain("重新优化")
    expect(source).toContain("expiredNoticeDismissed")
    expect(source).toContain("countVisibleSetChips")
    expect(source).toContain("var(--app-cta-ready-bg)")
    expect(source).toContain("var(--app-cta-ready-icon)")
    expect(source).toContain("optimizer-cta-disc-icon")
    expect(source).toContain("var(--app-red-soft)")
    expect(source).toContain("var(--app-red-strong)")
    expect(source).toContain("height: calc(40px + 0.125 * var(--wb-breath));")
    expect(source).toContain("font-size: 14px;")
    expect(source).toContain("font-weight: 600;")
    expect(source).toContain("@media (prefers-reduced-motion: reduce)")
  })

  it("suppresses naive-ui border overlays on custom action buttons", () => {
    for (const family of [".optimizer-action-button", ".workbench-action-button"]) {
      for (const overlay of ["border", "state-border"]) {
        const selector = `${family.replace(".", "\\.")} :deep\\(\\.n-button__${overlay}\\)`
        expect(source).toMatch(new RegExp(`${selector}[^{}]*\\{[^}]*display: none;`))
      }
    }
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

  it("packs the agent selector and level controls into a denser profile grid", () => {
    expect(source).toContain("workbench-agent-hero")
    expect(source).toContain(".workbench-left .build-profile-grid {")
    expect(source).toContain("grid-template-columns: repeat(3, minmax(0, 1fr));")
    expect(source).toContain(".workbench-left .build-profile-grid .compact-field-wide")
    expect(source).toContain("min-height: 28px;")
  })

  it("keeps workbench borders scoped to modular cards across the three columns", () => {
    expect(source).toContain(".workbench-column {")
    expect(source).toContain(".workbench-card {")
    expect(source).toContain(".workbench-section + .workbench-section")
    expect(source).toContain(".workbench-card .metric:not(.layer-metric)")
    expect(source).toContain(".workbench-summary-section")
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
    expect(source).toContain("`默认方案 · ${name}`")
    expect(source).toContain("<strong>{{ calculationModeLabel }}</strong>")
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
    expect(source).toContain(':disabled="!canTriggerOptimization"')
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

  it("keeps two-piece and four-piece limits in drafts until explicitly applied", () => {
    expect(source).toContain("fourPieceSetModalInitialIds.value = [...optimizerStore.fourPieceSetIds]")
    expect(source).toContain("optimizerStore.setFourPieceSets(ids, buildStore.agentId)")
    expect(source).toContain("twoPieceSetModalInitialIds.value = [...optimizerStore.twoPieceSetIds]")
    expect(source).toContain("optimizerStore.setTwoPieceSetIds(ids, buildStore.agentId)")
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
    const saveDraft = readFileSync(path.join(workbenchComponentDir, "useSaveLoadout.ts"), "utf8")
    expect(saveDraft).toContain("OPTIMIZER_RESULT_SLOTS = [1, 2, 3, 4, 5, 6]")
    expect(source).toContain("selectedDriveDiscRows")
    expect(source).toContain("<DriveDiscSlotCard")
    expect(source).toContain('stat-layout="vertical"')
    expect(source).toContain(':show-reservation="reservationUiEnabled"')
    expect(source).toContain(':reservation-action="reservationUiEnabled && inventoryReady && !provisionalScheme"')
    expect(source).toContain(':differs-from-manual="row.differsFromManual"')
    expect(source).toContain(':manual-difference-label="row.manualDifferenceLabel"')
    expect(source).toContain('const compareManual = buildStore.discMode !== "manual" && resolvedManualIdBySlot.size > 0')
    expect(source).toContain('manualId ? "与当前自选不一致" : "当前自选此号位为空"')
    expect(source).not.toContain('<template v-if="reservationUiEnabled">')
  })

  it("uses the substat-first 4A inline strip with optimal ratio and no duplicated raw score", () => {
    expect(source).toContain("const currentDriveDiscScore = computed<number | null>")
    expect(source).toContain("const optimizerReferenceScore = computed<number | null>")
    expect(source).toContain(':reference-score="optimizerReferenceScore"')
    expect(source).toContain("const showDriveDiscComparisonPercentage = computed")
    expect(source).toContain("countEffectiveDriveDiscSubstats")
    expect(source).toContain("const selectedAgentImportantSubStats = computed")
    expect(source).toContain("const effectiveDriveDiscSubstats = computed")
    expect(source).toContain(':effective-substat-counts="effectiveDriveDiscSubstats"')
    expect(source).toContain(':show-rank="false"')
    expect(source).toContain(':show-controls="false"')
    expect(source).toContain(':show-score="false"')
    expect(source).toContain(':show-percentage="showDriveDiscComparisonPercentage"')
    expect(source).not.toContain("panelSummaryText")
  })

  it("labels optimized results with the actual set composition summary", () => {
    expect(source).toContain("selectedOptimizedScheme.value?.fourPieceSetId")
    expect(source).toContain("equippedSetCompositionText")
    expect(source).toContain('class="actual-4pc-pill actual-set-composition-pill"')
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

  it("uses a modal picker and current-scheme save for manual drive discs", () => {
    expect(source).toContain("showManualDiscPicker")
    expect(viewSource).toContain("<DriveDiscPickerModal")
    expect(viewSource).toContain(':show-reservation="reservationUiEnabled"')
    expect(viewSource).not.toMatch(/<DriveDiscPickerModal[\s\S]*?v-if="reservationUiEnabled"/)
    expect(pickerSource).toContain("manual-disc-option-list")
    expect(pickerSource).toContain("setFilterOptions")
    expect(pickerSource).toContain("mainStatOptions")
    expect(pickerSource).toContain("search")
    expect(source).toContain("clearManualDriveDiscSlot")
    expect(source).not.toContain("disc-slot-picker")
    expect(source).not.toContain("discOptions(row.slot)")
  })

  it("uses an icon-rich multi-select for manual drive disc sets", () => {
    expect(pickerSource).toContain("const setFilterIds = ref<string[]>([])")
    expect(pickerSource).toContain("for (const disc of props.discs)")
    expect(pickerSource).toContain(':render-label="renderSetLabel"')
    expect(pickerSource).toContain('max-tag-count="responsive"')
    expect(pickerSource).toContain("multiple")
    expect(pickerSource).toContain('placeholder="请选择套装"')
    expect(pickerSource).toContain("thumbnailForDriveDiscSet(set)")
    expect(pickerSource).not.toContain('{ label: "全部套装", value: "" }')
  })

  it("shares set filters across slots while resetting slot-specific filters", () => {
    expect(pickerSource).toContain("!setFilterIds.value.length || setFilterIds.value.includes(discSetId)")
    expect(pickerSource).toContain("setFilterIds.value.filter(id => validIds.has(id))")
    expect(pickerSource).toMatch(/watch\(\(\) => props\.slot, \(\) => \{\s+mainStatFilter\.value = ""\s+search\.value = ""/)
  })

  it("formats stored drive disc stats through the shared combat formatter", () => {
    expect(pickerSource).toContain("storedStatLabel")
    expect(source).toContain("formatDriveDiscStat")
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

  it("renders real equipped set composition cleanly beside the capped result slider", () => {
    expect(source).toContain("equippedSetCompositionText")
    expect(source).toContain("actual-set-composition-text")
    expect(source).toContain("actual-set-composition-pill")
  })
})

describe("WorkbenchView drive disc scheme source", () => {
  it("separates the scheme source segmented control from the action buttons", () => {
    expect(source).toContain("const driveDiscModeOptions = [")
    expect(source).toContain('class="drive-disc-source-row"')
    expect(source).toContain('class="mode-control-slot"')
    expect(source).toContain("<WorkbenchSegmentedControl")
    expect(source).toContain(':model-value="buildStore.discMode"')
    expect(source).toContain('role="radiogroup"')
    expect(source).toContain('role="radio"')
    expect(source).toContain("@update:model-value=\"value => inventoryReady && buildStore.setDiscMode(value as any)\"")
    expect(source).not.toContain("drive-disc-mode-toolbar")
    expect(source).not.toContain("drive-disc-mode-row")
  })

  it("keeps the optimized mode disabled until results exist", () => {
    expect(source).toContain("option.value === 'optimized' && !optimizerStore.resultSchemes.length")
  })

  it("emphasizes drive disc analysis over save loadout and uses 5A default loadout naming", () => {
    expect(source).toContain('class="toolbar drive-disc-action-toolbar"')
    expect(source).toContain("openSaveCurrentLoadout")
    expect(source).toContain('class="drive-disc-save-btn"')
    expect(source).toContain('class="drive-disc-analysis-btn" size="small" data-testid="open-drive-disc-analysis"')
    expect(source).toContain("buildDefaultLoadoutName")
    expect(source).not.toContain("六槽完整")
  })
})

describe("WorkbenchView default drive disc picker", () => {
  it("delegates manual drive disc picking uniformly to DriveDiscPickerModal with 20 rows and effective-substat sorting", () => {
    expect(pickerSource).toContain("useDriveDiscPagination(filteredDiscs, 20)")
    expect(pickerSource).toContain("driveDiscEffectiveRollsById")
    expect(pickerSource).toContain("sortMode")
    expect(pickerSource).toContain("canSortByEffective")
    expect(pickerSource).toContain('aria-label="驱动盘排序方式"')
    expect(pickerSource).toContain("effectiveRolls")
    expect(pickerSource).toContain('surface: "manual-drive-disc-picker"')
  })
})

describe("WorkbenchView 0-disc warehouse guidance and cross-account guards", () => {
  it("routes 0-disc guidance directly to /discs and binds explicit ownerId and optimizer context", () => {
    expect(source).toContain('buildStore.initialize(catalogStore.catalog, catalogStore.meta, { ownerId })')
    expect(source).toContain('optimizerStore.ensureResultContext(ownerId, buildStore.agentId, catalogFingerprint.value)')
    expect(source).toContain('data-testid="workbench-goto-discs-btn"')
    expect(source).toContain("仓库暂无驱动盘 · 前往驱动盘仓库 →")
    expect(source).toContain('data-testid="workbench-opt-error-goto-discs-btn"')
    expect(source).toContain('router.push("/discs")')
    expect(source).not.toContain('router.push("/import")')
    expect(source).not.toContain('to="/import"')
  })
})

describe("WorkbenchView runtime state & persistence guards", () => {
  const dan = (agentsData as any).agents.find((agent: any) => agent.id === "remielle_dan")
  const miyabi = (agentsData as any).agents.find((agent: any) => agent.id === "hoshimi_miyabi")
  const miyabiWEngine = (wEnginesData as any).wEngines[0]
  const firstSet = (driveDiscSetsData as any).sets[0]
  const sampleBoss = {
    id: "boss.test_guard",
    sourceType: "boss",
    bossName: { zhCN: "测试守卫 Boss" },
    name: { zhCN: "测试守卫 Boss" },
    target: { defense: 952.8, weaknessElements: ["ice"], resistanceElements: ["fire"] },
    effects: [],
  }

  async function mountWorkbenchWithStores(agent = miyabi, restore?: {
    mode: "manual" | "loadout" | "optimized"
    rank: number
    empty?: boolean
  }) {
    const pinia = createPinia()
    setActivePinia(pinia)
    const catalogStore = useCatalogStore()
    const inventoryStore = useInventoryStore()
    const accountStore = useAccountStore()
    const buildStore = useBuildStore()
    const optimizerStore = useOptimizerStore()

    const meta = {
      agents: [miyabi, dan],
      displayAgents: [miyabi, dan],
      wEngines: [miyabiWEngine],
      displayWEngines: [miyabiWEngine],
      driveDiscSets: [firstSet],
      displayDriveDiscSets: [firstSet],
      agentSkills: (agentSkillsData as any).agentSkills,
      displayAgentSkills: (agentSkillsData as any).agentSkills,
      combatBuffs: [sampleBoss],
      bossCombatBuffs: [sampleBoss],
      damageTargetPresets: [
        { id: "normal-boss", name: { zhCN: "正常boss" }, defense: 952.8 },
        { id: "taichu-nightmare", name: { zhCN: "太初梦魇" }, defense: 476.4 },
      ],
    }
    catalogStore.$patch({
      loaded: true,
      loading: false,
      catalog: {
        agents: [miyabi, dan],
        wEngines: [miyabiWEngine],
        driveDiscSets: [firstSet],
        agentSkills: (agentSkillsData as any).agentSkills,
        combatBuffs: [sampleBoss],
        defaultAgentId: agent.id,
      },
      meta,
      combatBuffs: [sampleBoss],
    })
    vi.spyOn(catalogStore, "load").mockResolvedValue(undefined as any)
    inventoryStore.$patch({
      loading: false,
      store: { currentOwnerId: "default", owners: [{ id: "default", label: "默认账号" }], driveDiscs: [], loadouts: [] } as any,
      driveDiscs: [],
      loadouts: [],
    })
    vi.spyOn(inventoryStore, "load").mockResolvedValue(undefined as any)
    accountStore.$patch({
      loadState: "ready",
      summary: { currentOwnerId: "default", owners: [{ id: "default", label: "默认账号" }] },
    })
    vi.spyOn(buildStore, "initialize").mockImplementation(() => {
      buildStore.applyAgentConfig(agent.id, meta, restore ? {
        discMode: restore.mode, selectedOptimizedRank: restore.rank, selectedLoadoutId: "mine",
      } : {})
    })
    vi.spyOn(buildStore, "calculate").mockImplementation(() => {
      buildStore.result = {
        damage: agent.id === "remielle_dan"
          ? { objectiveKind: "luminescenceTeamScore", scoreSuffix: "× k", score: 1234.5, finalDamage: 1234.5, totalFinalDamage: 1234.5, events: [{}] }
          : { totalFinalDamage: 50000, finalDamage: 50000, events: [{}] },
        inCombat: { panel: { atk: 3000 }, activeEffects: [] },
        outOfCombat: { panel: { atk: 2500 }, base: { atk: 1500 } },
      }
      buildStore.outOfCombat = { panel: { atk: 2500 } }
      buildStore.error = ""
    })
    if (restore) {
      const discs = sampleDiscs("ok")
      inventoryStore.store.driveDiscs = restore.empty ? [] : discs
      inventoryStore.store.driveDiscLoadouts = [{
        id: "mine", ownerId: "default", agentId: agent.id,
        driveDiscIdsBySlot: Object.fromEntries(discs.map(disc => [disc.partition, disc.id])),
      }]
      const entry = {
        calculationSemanticsVersion: 9, completedSettings: { algorithm: "exact-super-bound", enableUpperBoundPruning: true },
        completedSettingsFingerprint: JSON.stringify({ constraintSemanticsVersion: 4, algorithm: "exact-super-bound", enableUpperBoundPruning: true }),
        catalogFingerprint: catalogStore.optimizerFingerprint,
        resultSchemes: [{ rank: 1, score: 200, driveDiscs: sampleDiscs("deleted") }, { rank: 2, score: 100, driveDiscs: discs }],
      }
      localStorage.setItem("zzz-calculator.webapp.optimizer-results.v1", JSON.stringify({
        version: 2, entries: { ["default::" + agent.id]: entry },
      }))
    } else {
      vi.spyOn(optimizerStore, "initialize").mockImplementation(() => { optimizerStore.activeAgentId = buildStore.agentId })
      vi.spyOn(optimizerStore, "loadAgentSettings").mockImplementation(() => { optimizerStore.activeAgentId = buildStore.agentId })
      vi.spyOn(optimizerStore, "reset").mockImplementation(() => {})
      vi.spyOn(optimizerStore, "restoreSavedResults").mockReturnValue(false)
      vi.spyOn(optimizerStore, "ensureResultContext").mockImplementation(() => {})
    }

    const wrapper = mount(WorkbenchView, {
      global: {
        plugins: [pinia],
        stubs: {
          AgentSelect: true,
          WEngineSelect: true,
          DriveDiscSlotCard: true,
          OptimizerResultSelector: true,
          SaveLoadoutModal: true,
          SchemeReservationConflictModal: true,
          WorkbenchQuickModals: true,
          DamageWhiteBox: true,
          PanelStatTable: true,
        },
      },
    })
    await flushPromises()
    await nextTick()
    return { wrapper, buildStore, accountStore, catalogStore, inventoryStore, optimizerStore }
  }

  const sampleDiscs = (prefix: string) => Array.from({ length: 6 }, (_, i) => ({
    id: prefix + i, partition: i + 1, setId: firstSet.id, level: 15, mainStat: { stat: "atkFlat", value: 10 }, subStats: [],
  }))

  it.each(["manual", "loadout", "optimized"] as const)("restores surviving ranks without changing %s mode", async mode => {
    const { wrapper, buildStore, optimizerStore } = await mountWorkbenchWithStores(miyabi, { mode, rank: 1 })
    try {
      expect(optimizerStore.resultSchemes.map(row => row.rank)).toEqual([2])
      expect(buildStore.selectedOptimizedRank).toBe(2)
      expect(buildStore.discMode).toBe(mode)
    } finally {
      wrapper.unmount()
      localStorage.removeItem("zzz-calculator.webapp.optimizer-results.v1")
    }
  })

  it("protects individual provisional discs but keeps manual and completed controls", async () => {
    const { wrapper, inventoryStore, optimizerStore, buildStore } = await mountWorkbenchWithStores()
    const { useAppConfigStore } = await import("@/stores/app-config")
    useAppConfigStore().$patch({ config: { driveDiscReservationsUiEnabled: true, driveDiscExclusionsUiEnabled: true } })
    const discs = sampleDiscs("partial")
    inventoryStore.store.driveDiscs = discs
    const reserve = vi.spyOn(inventoryStore, "reserveDiscs")
    const exclude = vi.spyOn(inventoryStore, "excludeDiscs")
    optimizerStore.$patch({ resultSchemes: [{ rank: 1, score: 101, driveDiscs: discs }], resultsAreProvisional: true })
    buildStore.selectedOptimizedRank = 1
    buildStore.discMode = "optimized"
    await nextTick()
    const vm = wrapper.vm as any
    for (const running of [false, true]) {
      optimizerStore.$patch({ status: running ? "running" : "idle", resultsAreProvisional: !running })
      await nextTick()
      expect(wrapper.get('[data-testid="scenario-start"]').attributes("disabled")).toBeDefined()
      await vm.startComparison()
      expect(vm.scenario).toBeNull()
    }
    optimizerStore.$patch({ status: "idle", resultsAreProvisional: true })
    await nextTick()
    const card = wrapper.getComponent({ name: "DriveDiscSlotCard" })
    expect(card.props()).toMatchObject({ reservationAction: false, exclusionAction: false })
    card.vm.$emit("toggle-reservation", discs[0])
    card.vm.$emit("toggle-exclusion", discs[0])
    await flushPromises()
    expect(reserve).not.toHaveBeenCalled()
    expect(exclude).not.toHaveBeenCalled()
    buildStore.discMode = "manual"
    await nextTick()
    expect(card.props()).toMatchObject({ reservationAction: true, exclusionAction: true })
    buildStore.discMode = "optimized"
    optimizerStore.resultsAreProvisional = false
    await nextTick()
    expect(card.props()).toMatchObject({ reservationAction: true, exclusionAction: true })
    wrapper.unmount()
  })

  it("returns to manual when no optimized ranks survive", async () => {
    const { wrapper, buildStore, optimizerStore } = await mountWorkbenchWithStores(miyabi, {
      mode: "optimized", rank: 1, empty: true,
    })
    try {
      expect(optimizerStore.resultSchemes).toEqual([])
      expect(buildStore.discMode).toBe("manual")
    } finally {
      wrapper.unmount()
      localStorage.removeItem("zzz-calculator.webapp.optimizer-results.v1")
    }
  })

  it.each(["manual", "optimized"] as const)("freezes the %s selection and retries the same save", async mode => {
    const { wrapper, accountStore, buildStore, inventoryStore, optimizerStore } = await mountWorkbenchWithStores()
    accountStore.summary = { currentOwnerId: "save-owner", owners: [{ id: "save-owner", label: "保存账号" }, { id: "different-owner", label: "其他账号" }] } as any
    inventoryStore.store.currentOwnerId = "save-owner"
    await flushPromises()
    await nextTick()
    const first = sampleDiscs("a")
    const second = sampleDiscs("b")
    const selected = vi.spyOn(inventoryStore, "calculatorDriveDiscs").mockReturnValue(first)
    optimizerStore.resultSchemes = [first, second].map((driveDiscs, i) => ({ driveDiscs, rank: i + 1, score: 200 - i }))
    buildStore.discMode = mode
    buildStore.selectedOptimizedRank = 1
    let rejectSave!: (error: Error) => void
    const save = vi.spyOn(inventoryStore, "saveLoadout")
      .mockImplementationOnce(() => new Promise((_, reject) => { rejectSave = reject }))
      .mockRejectedValueOnce({ code: "DRIVE_DISC_STORAGE_TIMEOUT" })
      .mockResolvedValue({ id: "saved" } as any)
    await nextTick()
    await wrapper.get(".drive-disc-save-btn").trigger("click")
    const modal = wrapper.getComponent({ name: "SaveLoadoutModal" })
    expect(modal.props("show")).toBe(true)
    modal.vm.$emit("update:name", "原始方案")
    selected.mockReturnValue(second)
    inventoryStore.store.currentOwnerId = "different-owner"
    buildStore.agentId = dan.id
    buildStore.manualDriveDiscIdsBySlot = { "1": "b0" }
    buildStore.selectedOptimizedRank = 2
    await nextTick()
    modal.vm.$emit("save")
    modal.vm.$emit("save")
    modal.vm.$emit("cancel")
    await nextTick()
    expect(save).toHaveBeenCalledTimes(1)
    expect(modal.props()).toMatchObject({ busy: true, show: true })
    const [payload, options] = save.mock.calls[0]
    expect(payload).toMatchObject({
      id: expect.any(String), name: "原始方案", agentId: miyabi.id,
      driveDiscIdsBySlot: Object.fromEntries(first.map(d => [d.partition, d.id])),
      ...(mode === "manual" ? { source: { type: "manual", scope: "workbench" } } : { score: 200, source: { type: "optimizer", rank: 1 } }),
    })
    expect(options).toMatchObject({ ownerId: "save-owner", waitTimeoutMs: 5000, storageTimeoutMs: 15000, purpose: "保存套装" })
    rejectSave(Object.assign(new Error(), { code: "DRIVE_DISC_STORE_BUSY" }))
    for (const text of ["其他页面", "数据库响应超时"]) {
      await flushPromises()
      expect(modal.props()).toMatchObject({ show: true, busy: false, name: "原始方案", error: expect.stringContaining(text) })
      modal.vm.$emit("save")
    }
    await flushPromises()
    expect(save.mock.calls).toEqual(Array(3).fill([payload, options]))
    expect(buildStore.selectedLoadoutId).not.toBe("saved")
    expect(modal.props("show")).toBe(false)
    wrapper.unmount()
  })

  it("keeps rankings visible and marks only changed scoring inputs or constraints stale", async () => {
    const { wrapper, optimizerStore, buildStore, inventoryStore, catalogStore } = await mountWorkbenchWithStores()
    const discsA = sampleDiscs("a")
    inventoryStore.store.driveDiscs = discsA
    class WorkerStub {
      onmessage: any
      terminate() {}
      postMessage({ runId, input }: any) {
        queueMicrotask(() => this.onmessage({ data: { type: "complete", runId, result: {
          settings: input.settings, metrics: { estimatedCombinationCount: 1, processedCombinationCount: 1 },
          results: [{ rank: 1, score: 200, driveDiscs: discsA }],
        } } }))
      }
    }
    optimizerStore.fourPieceSetIds = [firstSet.id]
    vi.stubGlobal("Worker", WorkerStub)
    try {
      const input = { ...buildStore.buildInput(catalogStore.catalog, catalogStore.meta, []), ownerId: "default" }
      await optimizerStore.run(catalogStore.catalog, inventoryStore.store, input)
      buildStore.discMode = "optimized"
      await nextTick()
      const warning = "配置已更新，需重新优化"
      expect(optimizerStore.resultSchemes).toHaveLength(1)
      expect(wrapper.text()).not.toContain(warning)
      buildStore.buffPickerState = { teammateSlots: [null, null] } as any
      await nextTick()
      expect(wrapper.text()).not.toContain(warning)
      const old = optimizerStore.fourPieceSetIds
      optimizerStore.fourPieceSetIds = ["new-set"]
      await nextTick()
      expect(wrapper.text()).toContain(warning)
      optimizerStore.fourPieceSetIds = old
      await nextTick()
      expect(wrapper.text()).not.toContain(warning)
      buildStore.cinemaLevel = buildStore.cinemaLevel === 6 ? 0 : 6
      await nextTick()
      expect(wrapper.text()).toContain(warning)
      const selectors = wrapper.findAllComponents({ name: "OptimizerResultSelector" })
      expect(selectors.length).toBeGreaterThan(0)
      for (const selector of selectors) {
        expect(selector.props("stale")).toBe(true)
        expect(selector.props("results")[0]).toMatchObject({ rank: 1, score: 200 })
      }
      expect(optimizerStore.resultSchemes[0].score).toBe(200)
    } finally {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
  })

  afterEach(() => {
    vi.restoreAllMocks()
    messageMock.error.mockReset()
    messageMock.success.mockReset()
    messageMock.warning.mockReset()
    messageMock.info.mockReset()
    optimizerConfigImportState.shouldFailNext = false
    localStorage.clear()
  })

  it("routes second-slot scaling changes only to the custom calculation", async () => {
    const { wrapper, buildStore, catalogStore } = await mountWorkbenchWithStores()
    const load = vi.spyOn(useCustomPanelStore(), "loadForContext").mockResolvedValue(undefined as any)
    try {
      catalogStore.meta.teammateCombatBuffGroups = [projectedRobinTeammateGroup()]
      buildStore.selectedBuffIds = ["robin.special.guardian_aria"]
      buildStore.buffPickerState = { teammateSlots: [null, { teammateId: "robin", cinemaLevel: 2 }] }
      setWorkbenchMode("customPanel", { broadcast: false })
      await flushPromises()
      vi.mocked(buildStore.calculate).mockClear()
      load.mockClear()
      buildStore.buffPickerState.teammateSlots[1]!.cinemaLevel = 3
      await nextTick()
      expect(load).toHaveBeenCalledTimes(1)
      expect(load.mock.calls[0][3].combatBuffs.teammateCinemaLevels).toEqual({ robin: 3 })
      expect(buildStore.calculate).not.toHaveBeenCalled()
    } finally {
      wrapper.unmount()
      setWorkbenchMode("driveDisc", { broadcast: false })
    }
  })

  it.each([0, 1])("recalculates only for enabled teammate skills in slot %i", async slot => {
    const { wrapper, buildStore, catalogStore } = await mountWorkbenchWithStores()
    catalogStore.meta.teammateCombatBuffGroups = [projectedRobinTeammateGroup()]
    buildStore.selectedBuffIds = ["robin.special.guardian_aria"]
    buildStore.buffPickerState = { teammateSlots: [null, null] }
    buildStore.buffPickerState.teammateSlots[slot] = { teammateId: "robin", cinemaLevel: 2 }
    await nextTick()
    for (const cinemaLevel of [3, 4, 5, 2]) {
      vi.mocked(buildStore.calculate).mockClear()
      buildStore.buffPickerState.teammateSlots[slot]!.cinemaLevel = cinemaLevel
      await nextTick()
      expect(buildStore.calculate).toHaveBeenCalledTimes(1)
    }
    buildStore.selectedBuffIds = ["robin.core_polyphonic_resonance"]
    await nextTick()
    vi.mocked(buildStore.calculate).mockClear()
    buildStore.buffPickerState.teammateSlots[slot]!.cinemaLevel = 6
    await nextTick()
    expect(buildStore.calculate).not.toHaveBeenCalled()
    wrapper.unmount()
  })

  it("rolls back buildStore memory state cleanly when Step 4 saveCalculationAndTargetConfig persist() rejects, and delegates to applyCalculationAndTargetConfig when present", async () => {
    const { wrapper, buildStore, catalogStore } = await mountWorkbenchWithStores(miyabi)
    buildStore.$patch({
      selectedBuffIds: [sampleBoss.id],
      addedBuffs: [{ id: "custom-1", sourceKind: "custom", stats: [] }],
      manuallyUncheckedDefaultBuffIds: ["agent:hoshimi_miyabi.corePassive"],
      targetConfig: {
        presetId: "normal-boss",
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
      },
    })
    const beforeDamage = JSON.parse(JSON.stringify(buildStore.damageConfig))
    const beforeTarget = JSON.parse(JSON.stringify(buildStore.targetConfig))
    const beforeSelectedBuffs = [...buildStore.selectedBuffIds]
    const beforeAddedBuffs = JSON.parse(JSON.stringify(buildStore.addedBuffs))
    const beforeUnchecked = [...buildStore.manuallyUncheckedDefaultBuffIds]

    await wrapper.get('[data-testid="open-calculation-config"]').trigger("click")
    await flushPromises()
    const modal = wrapper.getComponent({ name: "CalculationConfigModal" })
    const saveHandler = modal.props("saveHandler") as (payload: any) => Promise<void>

    // 1) 真实原子事务：底层存储写入抛错时必须彻底保持内存状态不被污染并向上抛错
    const setItemSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("持久化写入失败")
    })
    await expect(saveHandler({
      damageConfig: { mode: "single", selectedEventId: "direct-1", events: [{ id: "direct-1", kind: "direct", skillMultiplier: 555, count: 2, stunned: false }] },
      targetConfig: { presetId: "taichu-nightmare", defense: 476.4, stunMultiplierPercent: 200, resistanceByElement: { physical: 0, fire: 0, ice: -20, electric: 0, ether: 0, wind: 0 } },
      detachBoss: true,
    })).rejects.toThrow("持久化写入失败")

    expect(setItemSpy).toHaveBeenCalledTimes(1)
    setItemSpy.mockRestore()
    expect(buildStore.damageConfig).toEqual(beforeDamage)
    expect(buildStore.targetConfig).toEqual(beforeTarget)
    expect(buildStore.selectedBuffIds).toEqual(beforeSelectedBuffs)
    expect(buildStore.addedBuffs).toEqual(beforeAddedBuffs)
    expect(buildStore.manuallyUncheckedDefaultBuffIds).toEqual(beforeUnchecked)

    // 2) 存储恢复正常后，委托 buildStore.applyCalculationAndTargetConfig 原子落盘并提交内存
    const atomicSpy = vi.spyOn(buildStore, "applyCalculationAndTargetConfig")
    const payload = {
      damageConfig: { mode: "single", selectedEventId: "direct-1", events: [{ id: "direct-1", kind: "direct", skillMultiplier: 555, count: 2, stunned: false }] },
      targetConfig: { presetId: "taichu-nightmare", defense: 476.4, stunMultiplierPercent: 200, resistanceByElement: { physical: 0, fire: 0, ice: -20, electric: 0, ether: 0, wind: 0 } },
      detachBoss: true,
    }
    await saveHandler(payload)
    expect(atomicSpy).toHaveBeenCalledTimes(1)
    expect(atomicSpy).toHaveBeenCalledWith(payload, miyabi, catalogStore.meta)
    expect(buildStore.selectedBuffIds).not.toContain(sampleBoss.id)
    expect(buildStore.targetConfig.presetId).toBe("taichu-nightmare")
    wrapper.unmount()
  })

  it("reloads workbench when accountStore.externalReloadVersion increments under the same currentOwnerId", async () => {
    const { wrapper, accountStore, inventoryStore } = await mountWorkbenchWithStores(miyabi)
    const initialLoads = (inventoryStore.load as any).mock.calls.length
    ;(accountStore as any).externalReloadVersion = 1
    await flushPromises()
    await nextTick()
    expect((inventoryStore.load as any).mock.calls.length).toBe(initialLoads + 1)
    wrapper.unmount()
  })

  it("keeps persisted valid Luminescence config intact when inline input is cleared and displays Chinese guidance without leaking English field names", async () => {
    const { wrapper, buildStore } = await mountWorkbenchWithStores(dan)
    const setDamageSpy = vi.spyOn(buildStore, "setDamageConfig")
    const lumFields = wrapper.getComponent(LuminescenceParameterFields)

    // 清空队友初始攻击力（输入 null）：不写回 buildStore.setDamageConfig，不覆盖合法落盘配置
    await lumFields.vm.$emit("update", { teammateAttack: null })
    await nextTick()
    expect(setDamageSpy).not.toHaveBeenCalled()
    expect(buildStore.damageConfig.events[0].teammateAttack).toBe(2800)
    expect(wrapper.get('[data-testid="luminescence-summary-row"]').classes()).toContain("is-error")
    expect(wrapper.get(".workbench-summary-section").text()).toContain("请先填写有效的队友初始攻击力与耀变伤害占比")
    expect(wrapper.get(".workbench-whitebox-section").text()).toContain("请先填写有效的队友初始攻击力与耀变伤害占比")
    expect(wrapper.text()).not.toContain("teammateAttack")
    expect(wrapper.text()).not.toContain("luminescenceDamageSharePct")

    // 重新输入合法数值后正常写回落盘并消除提示
    await lumFields.vm.$emit("update", { teammateAttack: 3200 })
    await nextTick()
    expect(setDamageSpy).toHaveBeenCalledTimes(1)
    expect(buildStore.damageConfig.events[0].teammateAttack).toBe(3200)
    expect(wrapper.get('[data-testid="luminescence-summary-row"]').classes()).not.toContain("is-error")
    wrapper.unmount()
  })

  it("clears failed lazy modal Promise cache on error, resets visibility, shows Chinese toast, and allows retry", async () => {
    const { wrapper } = await mountWorkbenchWithStores(miyabi)
    optimizerConfigImportState.attempts = 0
    optimizerConfigImportState.shouldFailNext = true

    // 首次点击加载失败：清除失败 Promise 缓存、复位弹窗可见态并给出中文轻提示
    await wrapper.get('[data-testid="open-optimizer-config"]').trigger("click")
    await flushPromises()
    await nextTick()
    expect(optimizerConfigImportState.attempts).toBe(1)
    expect(messageMock.error).toHaveBeenCalledWith("弹窗加载失败，请重试或刷新页面")
    expect(wrapper.find('[data-testid="stub-optimizer-config-modal"]').exists()).toBe(false)

    // 再次点击可重新触发加载并成功打开弹窗
    await wrapper.get('[data-testid="open-optimizer-config"]').trigger("click")
    await flushPromises()
    await nextTick()
    expect(optimizerConfigImportState.attempts).toBe(2)
    expect(wrapper.find('[data-testid="stub-optimizer-config-modal"]').exists()).toBe(true)
    wrapper.unmount()
  })

  it("disables Step 4 calculation trigger before agent initialization or while optimizer is busy", async () => {
    const { wrapper, buildStore } = await mountWorkbenchWithStores(miyabi)
    const optimizerStore = useOptimizerStore()
    const trigger = wrapper.get('[data-testid="open-calculation-config"]')
    expect(trigger.attributes("disabled")).toBeUndefined()

    optimizerStore.$patch({ status: "running" })
    await nextTick()
    expect(trigger.attributes("disabled")).toBeDefined()

    optimizerStore.$patch({ status: "idle" })
    buildStore.$patch({ agentId: "" })
    await nextTick()
    expect(trigger.attributes("disabled")).toBeDefined()
    wrapper.unmount()
  })

  it("recovers full workbench state from drive-disc retry button after initial inventory failure", async () => {
    const pinia = createPinia()
    setActivePinia(pinia)
    const catalogStore = useCatalogStore()
    const inventoryStore = useInventoryStore()
    const accountStore = useAccountStore()
    const buildStore = useBuildStore()
    const optimizerStore = useOptimizerStore()
    const meta = {
      agents: [miyabi],
      displayAgents: [miyabi],
      wEngines: [miyabiWEngine],
      displayWEngines: [miyabiWEngine],
      driveDiscSets: [firstSet],
      displayDriveDiscSets: [firstSet],
      agentSkills: (agentSkillsData as any).agentSkills,
      displayAgentSkills: (agentSkillsData as any).agentSkills,
      combatBuffs: [sampleBoss],
      bossCombatBuffs: [sampleBoss],
      damageTargetPresets: [{ id: "normal-boss", name: { zhCN: "正常boss" }, defense: 952.8 }],
    }
    catalogStore.$patch({
      loaded: true,
      loading: false,
      catalog: {
        agents: [miyabi],
        wEngines: [miyabiWEngine],
        driveDiscSets: [firstSet],
        agentSkills: (agentSkillsData as any).agentSkills,
        combatBuffs: [sampleBoss],
        defaultAgentId: miyabi.id,
      },
      meta,
      combatBuffs: [sampleBoss],
    })
    vi.spyOn(catalogStore, "load").mockResolvedValue(undefined as any)
    accountStore.$patch({
      loadState: "ready",
      summary: { currentOwnerId: "default", owners: [{ id: "default", label: "默认账号" }] },
    })
    const discs = sampleDiscs("ok")
    const invLoad = vi.spyOn(inventoryStore, "load")
      .mockImplementationOnce(async () => {
        inventoryStore.error = "IndexedDB 读取失败"
        inventoryStore.store = null
        return "failed"
      })
      .mockImplementationOnce(async () => {
        inventoryStore.error = ""
        inventoryStore.store = { currentOwnerId: "default", owners: [{ id: "default", label: "默认账号" }], driveDiscs: discs, driveDiscLoadouts: [] } as any
        return "loaded"
      })
    vi.spyOn(buildStore, "initialize").mockImplementation(() => {
      buildStore.applyAgentConfig(miyabi.id, meta, {})
    })
    const calcSpy = vi.spyOn(buildStore, "calculate").mockImplementation(() => {
      buildStore.result = { damage: { totalFinalDamage: 50000, finalDamage: 50000, events: [{}] }, inCombat: { panel: { atk: 3000 }, activeEffects: [] }, outOfCombat: { panel: { atk: 2500 }, base: { atk: 1500 } } }
      buildStore.outOfCombat = { panel: { atk: 2500 } }
    })
    const persistSpy = vi.spyOn(buildStore, "persist").mockResolvedValue(undefined as any)
    vi.spyOn(optimizerStore, "initialize").mockImplementation(() => { optimizerStore.activeAgentId = buildStore.agentId })
    vi.spyOn(optimizerStore, "loadAgentSettings").mockImplementation(() => { optimizerStore.activeAgentId = buildStore.agentId })
    vi.spyOn(optimizerStore, "reset").mockImplementation(() => {})
    vi.spyOn(optimizerStore, "restoreSavedResults").mockReturnValue(false)
    vi.spyOn(optimizerStore, "ensureResultContext").mockImplementation(() => {})

    const wrapper = mount(WorkbenchView, {
      global: {
        plugins: [pinia],
        stubs: {
          AgentSelect: true, WEngineSelect: true, DriveDiscSlotCard: true, OptimizerResultSelector: true,
          SaveLoadoutModal: true, SchemeReservationConflictModal: true, WorkbenchQuickModals: true, DamageWhiteBox: true, PanelStatTable: true,
        },
      },
    })
    await flushPromises()
    await nextTick()
    buildStore.wEngineLevel = 42
    await nextTick()
    expect(invLoad).toHaveBeenCalledTimes(1)
    expect(calcSpy).not.toHaveBeenCalled()
    expect(persistSpy).not.toHaveBeenCalled()
    expect(wrapper.get('[data-testid="open-buff-picker"]').attributes("disabled")).toBeDefined()
    expect(wrapper.find('[data-testid="workbench-retry-inventory-btn"]').exists()).toBe(true)

    await wrapper.get('[data-testid="workbench-retry-inventory-btn"]').trigger("click")
    await flushPromises()
    await nextTick()
    await flushPromises()
    await nextTick()
    expect(invLoad).toHaveBeenCalledTimes(2)
    expect(buildStore.wEngineLevel).toBe(42)
    expect(calcSpy).toHaveBeenCalled()
    expect(wrapper.find(".workbench-inline-error").exists()).toBe(false)
    expect(wrapper.get('[data-testid="open-buff-picker"]').attributes("disabled")).toBeUndefined()
    expect(wrapper.find('[data-testid="workbench-retry-inventory-btn"]').exists()).toBe(false)
    wrapper.unmount()
  })

  it("waits for build writes, rejects stale comparison requests, and places compare button in summary header without library controls", async () => {
    const { wrapper, buildStore } = await mountWorkbenchWithStores()
    const vm = wrapper.vm as any
    try {
      expect(wrapper.find('[data-testid="scenario-library-open"]').exists()).toBe(false)
      expect(wrapper.find('[data-testid="scenario-save-current"]').exists()).toBe(false)
      expect(wrapper.find('.workbench-summary-section [data-testid="scenario-start"]').exists()).toBe(true)
      expect(wrapper.find('.damage-panel-bar [data-testid="scenario-start"]').exists()).toBe(false)

      let release!: () => void
      const pending = new Promise<void>(resolve => { release = resolve })
      const wait = vi.spyOn(buildStore, "waitForBuildWrites").mockReturnValueOnce(pending)
      const opening = vm.startComparison()
      expect(wait).toHaveBeenCalledOnce()
      expect(vm.scenario).toBeNull()
      buildStore.wEngineLevel = 42
      release()
      await opening
      expect(vm.scenario).toBeNull()
      await vm.startComparison()
      expect(vm.scenario.build.wEngineLevel).toBe(42)
    } finally { wrapper.unmount() }
  })

  it("drops the comparison draft on account switch without saving or switching workbench mode", async () => {
    const { wrapper, accountStore, buildStore } = await mountWorkbenchWithStores()
    const persist = vi.spyOn(buildStore, "persist").mockResolvedValue(undefined as any)
    try {
      const vm = wrapper.vm as any
      await wrapper.get('[data-testid="scenario-start"]').trigger("click")
      await flushPromises()
      expect(vm.scenario?.source.kind).toBe("driveDisc")
      vm.scenario.build.wEngineId = "edited"
      expect(buildStore.wEngineId).not.toBe("edited")
      expect(persist).not.toHaveBeenCalled()
      accountStore.summary = { currentOwnerId: "other", owners: [{ id: "other", label: "B" }] } as any
      expect(vm.scenario).toBeNull()
    } finally {
      wrapper.unmount()
    }
  })

  it("keeps custom panel operational when inventory fails and isolates previous account discs on failed switch", async () => {
    const { wrapper, accountStore, inventoryStore, buildStore } = await mountWorkbenchWithStores(miyabi)
    const customLoad = vi.spyOn(useCustomPanelStore(), "loadForContext").mockResolvedValue(undefined as any)
    const persistSpy = vi.spyOn(buildStore, "persist").mockResolvedValue(undefined as any)
    try {
      const discsA = sampleDiscs("owner-a")
      inventoryStore.store = { currentOwnerId: "default", owners: [{ id: "default", label: "A" }, { id: "owner-b", label: "B" }], driveDiscs: discsA, driveDiscLoadouts: [] } as any
      buildStore.manualDriveDiscIdsBySlot = Object.fromEntries(discsA.map(disc => [String(disc.partition), disc.id]))
      await nextTick()

      // Switch to owner-b with failing inventory load: must never leak owner-a's discs
      vi.spyOn(inventoryStore, "load").mockImplementationOnce(async () => {
        inventoryStore.error = "读取 B 账号库存失败"
        return "failed"
      })
      persistSpy.mockClear()
      accountStore.summary = { currentOwnerId: "owner-b", owners: [{ id: "default", label: "A" }, { id: "owner-b", label: "B" }] } as any
      await flushPromises()
      await nextTick()
      expect(wrapper.find('[data-testid="workbench-retry-inventory-btn"]').exists()).toBe(true)
      expect(wrapper.get(".drive-disc-save-btn").attributes("disabled")).toBeDefined()
      expect(persistSpy).not.toHaveBeenCalled()

      expect(wrapper.getComponent({ name: "WorkbenchResultColumn" }).props("calculationContext").result).toBeNull()
      expect(wrapper.get('[data-testid="open-optimizer-config"]').attributes("disabled")).toBeDefined()
      expect(wrapper.get('[data-testid="start-optimization-btn"]').attributes("disabled")).toBeDefined()
      // Switch to custom panel mode while inventory is still broken: custom panel still calculates independently
      customLoad.mockClear()
      setWorkbenchMode("customPanel", { broadcast: false })
      await flushPromises()
      await nextTick()
      expect(customLoad).toHaveBeenCalledTimes(1)
      expect(customLoad.mock.calls[0][0]).toBe("owner-b")
      const panel = useCustomPanelStore()
      panel.$patch({ ready: true, ownerId: "owner-b", agentId: buildStore.agentId, result: { damage: { events: [] } } })
      await nextTick()
      expect(wrapper.get('[data-testid="scenario-start"]').attributes("disabled")).toBeUndefined()
    } finally {
      wrapper.unmount()
      setWorkbenchMode("driveDisc", { broadcast: false })
    }
  })

  it("passes sameAsReference=true for identical 6-disc loadout so floating-point tail diffs still show optimal 100%", async () => {
    const { wrapper, buildStore, inventoryStore, optimizerStore, catalogStore } = await mountWorkbenchWithStores(miyabi)
    const bestDiscs = sampleDiscs("best")
    inventoryStore.store.driveDiscs = bestDiscs
    inventoryStore.store.driveDiscLoadouts = [{
      id: "saved-best", ownerId: "default", agentId: miyabi.id,
      driveDiscIdsBySlot: Object.fromEntries(bestDiscs.map(disc => [disc.partition, disc.id])),
    }]
    class WorkerStub {
      onmessage: any
      terminate() {}
      postMessage({ runId, input }: any) {
        queueMicrotask(() => this.onmessage({ data: { type: "complete", runId, result: {
          settings: input.settings, metrics: { estimatedCombinationCount: 1, processedCombinationCount: 1 },
          results: [{ rank: 1, score: 24472789.602230452, driveDiscs: bestDiscs }],
        } } }))
      }
    }
    vi.stubGlobal("Worker", WorkerStub)
    try {
      const fp = catalogStore.optimizerFingerprint
      optimizerStore.setCatalogFingerprint(fp)
      optimizerStore.fourPieceSetIds = [firstSet.id]
      const input = { ...buildStore.buildInput(catalogStore.catalog, catalogStore.meta, []), ownerId: "default" }
      await optimizerStore.run(catalogStore.catalog, inventoryStore.store, input)
      vi.mocked(buildStore.calculate).mockImplementation(() => {
        buildStore.result = {
          damage: { totalFinalDamage: 24472789.602230445, finalDamage: 24472789.602230445, events: [{}] },
          inCombat: { panel: { atk: 3000 }, activeEffects: [] },
          outOfCombat: { panel: { atk: 2500 }, base: { atk: 1500 } },
        }
        buildStore.outOfCombat = { panel: { atk: 2500 } }
      })
      buildStore.discMode = "loadout"
      buildStore.selectedLoadoutId = "saved-best"
      await nextTick()
      const selector = wrapper.getComponent({ name: "OptimizerResultSelector" })
      expect(selector.props("sameAsReference")).toBe(true)
      expect(selector.props("showPercentage")).toBe(true)
      expect(selector.props("referenceScore")).toBe(24472789.602230452)
    } finally {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
  })

  it("removes the legacy optimizer comparison modal and closes active scenarios on external mode switch", () => {
    expect(viewSource).not.toContain("OptimizerComparisonModal")
    expect(viewSource).not.toContain("open-optimizer-comparison")
    expect(viewSource).not.toContain("showOptimizerComparison")

    const modeWatchStart = viewSource.indexOf("watch(workbenchMode,")
    expect(modeWatchStart).toBeGreaterThan(-1)
    const modeWatchBlock = viewSource.slice(modeWatchStart, modeWatchStart + 200)
    expect(modeWatchBlock).toContain("scenario.value = null")

    const customPanelWatchStart = viewSource.indexOf("watch(isCustomPanelMode,")
    expect(customPanelWatchStart).toBeGreaterThan(-1)
    const customPanelWatchBlock = viewSource.slice(customPanelWatchStart, customPanelWatchStart + 450)
    expect(customPanelWatchBlock).toContain("showOptimizerConfig.value = false")
    expect(customPanelWatchBlock).toContain("showDriveDiscAnalysis.value = false")
  })

  it("keeps manual/optimized switching, rank selection, unmet notice, and priority status badge without the old comparison button", async () => {
    const { wrapper, buildStore, inventoryStore, optimizerStore, catalogStore } = await mountWorkbenchWithStores(miyabi)
    const rank1Discs = sampleDiscs("rank1")
    const rank2Discs = sampleDiscs("rank2")
    const rank3Discs = sampleDiscs("rank3")
    inventoryStore.store.driveDiscs = [...rank1Discs, ...rank2Discs, ...rank3Discs]
    const priorities = [
      { type: "maximize" as const, stat: "energyRegen" },
      { type: "reach" as const, stat: "hp", value: 26000 },
      { type: "output" as const },
    ]
    class WorkerStub {
      onmessage: any
      terminate() {}
      postMessage({ runId, input }: any) {
        queueMicrotask(() => this.onmessage({ data: { type: "complete", runId, result: {
          settings: input.settings,
          metrics: { estimatedCombinationCount: 3, processedCombinationCount: 3 },
          results: [
            { rank: 1, score: 131000, rankingValues: [1.98, 0, 24261, 131000], objectiveValues: { hp: 24261, energyRegen: 1.98 }, driveDiscs: rank1Discs },
            { rank: 2, score: 140000, rankingValues: [1.92, 1, 0, 140000], objectiveValues: { hp: 26362, energyRegen: 1.92 }, driveDiscs: rank2Discs },
            { rank: 3, score: 136000, rankingValues: [1.85, 1, 0, 136000], objectiveValues: { hp: 26100, energyRegen: 1.85 }, driveDiscs: rank3Discs },
          ],
        } } }))
      }
    }
    vi.stubGlobal("Worker", WorkerStub)
    try {
      const fp = catalogStore.optimizerFingerprint
      optimizerStore.setCatalogFingerprint(fp)
      optimizerStore.fourPieceSetIds = [firstSet.id]
      optimizerStore.applyAdvancedSettings({
        objectiveMode: "priority",
        objectiveModeSource: "manual",
        optimizationPriorities: priorities,
        prioritiesSource: "manual",
        fourPieceBuffMode: optimizerStore.fourPieceBuffMode,
        fourPieceBuffRuntimeInputs: optimizerStore.fourPieceBuffRuntimeInputs,
        mainStatLimits: optimizerStore.mainStatLimits,
        minimums: optimizerStore.minimums,
      })
      const input = { ...buildStore.buildInput(catalogStore.catalog, catalogStore.meta, []), ownerId: "default" }
      await optimizerStore.run(catalogStore.catalog, inventoryStore.store, input)
      const panelByRank: Record<number, { hp: number; energyRegen: number; score: number }> = {
        1: { hp: 24261, energyRegen: 1.98, score: 131000 },
        2: { hp: 26362, energyRegen: 1.92, score: 140000 },
        3: { hp: 26100, energyRegen: 1.85, score: 136000 },
      }
      const applyPanelForCurrent = () => {
        const current = panelByRank[buildStore.selectedOptimizedRank] ?? panelByRank[1]
        buildStore.result = {
          damage: { totalFinalDamage: current.score, finalDamage: current.score, events: [{}] },
          inCombat: { panel: { hp: current.hp, energyRegen: current.energyRegen }, activeEffects: [] },
          outOfCombat: { panel: { hp: current.hp, energyRegen: current.energyRegen }, base: { hp: 10000 } },
        }
        buildStore.outOfCombat = { panel: { hp: current.hp, energyRegen: current.energyRegen } }
      }
      vi.mocked(buildStore.calculate).mockImplementation(applyPanelForCurrent)
      buildStore.selectOptimizedRank(1)
      applyPanelForCurrent()
      await nextTick()

      expect(wrapper.find('[data-testid="open-optimizer-comparison"]').exists()).toBe(false)
      expect(wrapper.get('[data-testid="optimizer-unmet-notice"]').text()).toContain("第 2 套")
      const selectors = wrapper.findAllComponents({ name: "OptimizerResultSelector" })
      const inlineSelector = selectors.find(component => component.props("compact") === true)!
      const barSelector = selectors.find(component => component.props("barMode") === true)!
      expect(inlineSelector).toBeTruthy()
      expect(barSelector).toBeTruthy()
      expect(inlineSelector.props("objectiveDisplay").badge.text).toContain("生命差")
      expect(inlineSelector.props("objectiveDisplay").badge.title).toContain("首套")

      // Switch workbench optimized rank via OptimizerResultSelector bar-mode
      barSelector.vm.$emit("update:modelValue", 2)
      applyPanelForCurrent()
      await nextTick()
      expect(buildStore.selectedOptimizedRank).toBe(2)
      expect(inlineSelector.props("objectiveDisplay").badge.text).toContain("回能低")
      expect(inlineSelector.props("objectiveDisplay").badge.title).toContain("首个差异")

      // Switch between manual and optimized modes via segmented control
      const sourceControl = wrapper.get('[aria-label="驱动盘方案来源"]')
      const radios = sourceControl.findAll('button[role="radio"]')
      const manualBtn = radios.find(btn => btn.text().trim() === "自选")!
      const optimizedBtn = radios.find(btn => btn.text().trim() === "优化结果")!
      await manualBtn.trigger("click")
      await nextTick()
      expect(buildStore.discMode).toBe("manual")
      await optimizedBtn.trigger("click")
      await nextTick()
      expect(buildStore.discMode).toBe("optimized")
      expect(buildStore.selectedOptimizedRank).toBe(2)
    } finally {
      wrapper.unmount()
      vi.unstubAllGlobals()
    }
  })

  it("clears unresolved priority errors via structured store action without string matching", () => {
    const switchFnStart = viewSource.indexOf("function switchWorkbenchObjectiveMode")
    expect(switchFnStart).toBeGreaterThan(-1)
    const switchFnBlock = viewSource.slice(switchFnStart, switchFnStart + 650)
    expect(switchFnBlock).toContain("optimizerStore.clearUnresolvedPriorityError()")
    expect(switchFnBlock).not.toContain('includes("动态优化目标")')
  })
})
