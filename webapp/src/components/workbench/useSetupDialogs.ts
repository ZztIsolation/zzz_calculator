import { computed, nextTick, onBeforeUnmount, ref, watch, type Ref } from "vue"
import { useMessage } from "naive-ui"
import { type BuffCategory } from "@/utils/combatBuffs"
import { labelOf } from "@/utils/format"
import { type WorkbenchSession } from "@/workbench/workbenchLifecycle"
import { type BuildSummary } from "./useBuildSummary"
import { useWorkbenchModal } from "./useWorkbenchModal"

export function useSetupDialogs(session: WorkbenchSession, summary: BuildSummary, showBuffPicker: Ref<boolean>) {
  const { catalogStore, buildStore, selectedAgent } = session.context
  const { buffContextReady } = session
  const { prepareBuffDraft } = session.buffs
  const { activeLinkedBoss } = summary

  const message = useMessage()
  let disposed = false
  onBeforeUnmount(() => { disposed = true })

  const buffPicker = useWorkbenchModal(() => import("@/components/BuffPickerModal.vue"), showBuffPicker)
  const calculationConfig = useWorkbenchModal(() => import("@/components/CalculationConfigModal.vue"))
  const showCalculationConfig = calculationConfig.show
  const showEnemyTargetModal = ref(false)

  type BuffPickerScope = "character" | "team" | "environment"
  const buffPickerScope = ref<BuffPickerScope>("team")
  const buffPickerInitialTab = ref<BuffCategory | "skills" | undefined>(undefined)
  const openingBuffPicker = ref(false)
  const buffPickerResetNotice = ref("")
  const legacyTeammateResetBusy = ref(false)
  const pendingTeamOpenTarget = ref<{ initialTab?: BuffCategory | "skills", teamTarget?: "slot0" | "slot1" | "wengine" | "disc4" } | null>(null)

  watch(session.context.buildScope, () => {
    pendingTeamOpenTarget.value = null
    showCalculationConfig.value = false
    showEnemyTargetModal.value = false
    showBuffPicker.value = false
  }, { flush: "sync" })

  const buffPickerModalTitle = computed(() => {
    if (buffPickerScope.value === "character") {
      return `角色与装备配置（${selectedAgent.value ? labelOf(selectedAgent.value) : "当前角色"}）`
    }
    if (buffPickerScope.value === "environment") {
      return "配置环境与其他 Buff"
    }
    return "配置队伍与装备增益"
  })
  const buffPickerAllowedCategories = computed<BuffCategory[]>(() => {
    if (buffPickerScope.value === "character") return ["self", "selfWEngine"]
    if (buffPickerScope.value === "environment") return ["field", "boss", "custom"]
    return ["teammate", "teammateWEngine", "teammateDriveDisc"]
  })
  const buffPickerIncludeSkillsTab = computed(() => buffPickerScope.value === "character")
  const buffPickerInitialTeamTarget = ref<"slot0" | "slot1" | "wengine" | "disc4">("slot0")

  const buffPickerNextStepLabel = computed(() => {
    if (buffPickerScope.value === "character") return "去配队"
    if (buffPickerScope.value === "team") return "去环境 Buff"
    return "去技能循环"
  })

  async function advanceFromBuffPicker() {
    const scope = session.context.buildScope.value
    const fromScope = buffPickerScope.value
    if (fromScope === "environment") calculationConfig.prefetch()
    await nextTick()
    if (disposed || scope !== session.context.buildScope.value) return
    if (fromScope === "character") {
      await openBuffPicker("team", "teammate")
      return
    }
    if (fromScope === "team") {
      await openBuffPicker("environment", "field")
      return
    }
    showCalculationConfig.value = true
  }

  function cancelLegacyTeammateReset() {
    if (legacyTeammateResetBusy.value) return
    pendingTeamOpenTarget.value = null
  }

  async function confirmLegacyTeammateReset() {
    if (legacyTeammateResetBusy.value) return
    const pending = pendingTeamOpenTarget.value
    if (!pending) return
    legacyTeammateResetBusy.value = true
    try {
      const opened = await openBuffPicker("team", pending.initialTab, pending.teamTarget, { confirmedLegacyReset: true })
      if (opened && pendingTeamOpenTarget.value === pending) pendingTeamOpenTarget.value = null
    } finally {
      legacyTeammateResetBusy.value = false
    }
  }

  async function openBuffPicker(
    scope: BuffPickerScope = "team",
    initialTab?: BuffCategory | "skills",
    teamTarget?: "slot0" | "slot1" | "wengine" | "disc4",
    options?: { confirmedLegacyReset?: boolean },
  ): Promise<boolean> {
    if (openingBuffPicker.value || !buffContextReady.value) return false
    buffPicker.prefetch()
    // 仅在队伍视角对旧版 >2 队友存档做只读预检，确认后再清理并写入，默认进入不擅自修改旧数据。
    if (scope === "team" && !options?.confirmedLegacyReset && buildStore.needsLegacyTeammateReset(catalogStore.meta)) {
      pendingTeamOpenTarget.value = { initialTab, teamTarget }
      return false
    }
    openingBuffPicker.value = true
    buffPickerScope.value = scope
    buffPickerInitialTab.value = initialTab ?? (scope === "character" ? "skills" : scope === "environment" ? "field" : "teammate")
    buffPickerInitialTeamTarget.value = teamTarget
      ?? (initialTab === "teammateWEngine" ? "wengine" : initialTab === "teammateDriveDisc" ? "disc4" : "slot0")
    buffPickerResetNotice.value = ""
    try {
      const draft = await prepareBuffDraft(scope === "team" && Boolean(options?.confirmedLegacyReset))
      if (!draft) return false
      buffPickerResetNotice.value = draft.reset
        ? "旧配置包含超过两名队友，已保留自身及自身音擎 Buff，其余已重置"
        : ""
      showBuffPicker.value = true
      return true
    } catch (error) {
      message.error(error instanceof Error ? error.message : "Buff 配置保存失败，请重试。")
      return false
    } finally {
      openingBuffPicker.value = false
    }
  }

  function openBossFromTargetModal() {
    showEnemyTargetModal.value = false
    void openBuffPicker("environment", "boss")
  }

  function detachLinkedBossTarget() {
    buildStore.exitBossTargetToCustom(catalogStore.meta)
  }

  function openBossFromCalculationModal() {
    showCalculationConfig.value = false
    void openBuffPicker("environment", "boss")
  }

  function updateTargetConfig(config: any) {
    if (activeLinkedBoss.value) {
      buildStore.setTargetConfig({
        ...buildStore.targetConfig,
        stunMultiplierPercent: config?.stunMultiplierPercent,
      })
      return
    }
    buildStore.setTargetConfig(config)
  }

  const legacyTeammateResetModalState = computed(() => ({
    show: Boolean(pendingTeamOpenTarget.value),
    busy: legacyTeammateResetBusy.value,
  }))

  return {
    setup: {
      buffPicker, calculationConfig, showBuffPicker, showCalculationConfig, showEnemyTargetModal,
      buffPickerScope, buffPickerInitialTab, openingBuffPicker, buffPickerResetNotice,
      buffPickerModalTitle, buffPickerAllowedCategories, buffPickerIncludeSkillsTab,
      buffPickerInitialTeamTarget, buffPickerNextStepLabel, advanceFromBuffPicker, openBuffPicker,
      openBossFromCalculationModal,
    },
    showEnemyTargetModal, cancelLegacyTeammateReset, confirmLegacyTeammateReset, openBuffPicker,
    openBossFromTargetModal, detachLinkedBossTarget, updateTargetConfig, legacyTeammateResetModalState,
  }
}

export type SetupDialogs = ReturnType<typeof useSetupDialogs>["setup"]
