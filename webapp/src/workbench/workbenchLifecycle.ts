import { useWorkbenchBuffs } from "./useWorkbenchBuffs"
import { useWorkbenchOptimization } from "./useWorkbenchOptimization"
import { useWorkbenchCalculation } from "./useWorkbenchCalculation"
import type { CalculationResult, OutOfCombatResult } from "@/types/calculation"
import { computed, readonly, onMounted, onBeforeUnmount, ref, watch, type Ref } from "vue"
import { createWorkbenchContext, isInventoryReadyForOwner } from "./workbenchContext"

export function useWorkbenchSession(pickerOpen: Readonly<Ref<boolean>>) {
  const initializedOwner = ref<string | null>(null)
  const inventoryBound = ref(false)
  const workbenchLoadStatus = ref<"loading" | "ready" | "catalog-error" | "inventory-error">("loading")
  const pendingSync = ref<symbol>()
  const selectionError = ref("")
  const buffContextReady = computed(() => workbenchLoadStatus.value === "ready" && !pendingSync.value && !selectionError.value)
  const context = createWorkbenchContext(initializedOwner, inventoryBound, buffContextReady)
  const {
    catalogStore, accountStore, buildStore, inventoryStore, customPanelStore, optimizerStore, selectedAgent,
    isCustomPanelMode, inventoryLoadError, buildReady, inventoryReady, hasBoundInventory,
  } = context
  const inventoryUnavailable = computed(() => !inventoryStore.loading && !inventoryReady.value && (
    Boolean(inventoryLoadError.value)
    || workbenchLoadStatus.value === "inventory-error"
    || Boolean(inventoryStore.store && String(inventoryStore.store.currentOwnerId ?? "") !== String(accountStore.currentOwnerId ?? ""))
  ))
  const loadError = ref("")
  const buffContextError = computed(() => loadError.value || selectionError.value)
  let disposed = false
  let loadSequence = 0
  let pendingSelection = false

  const calculation = useWorkbenchCalculation(context)
  const optimization = useWorkbenchOptimization(context, calculation)
  const buffs = useWorkbenchBuffs(context, pickerOpen)
  const canDisplayResult = computed(() => buildReady.value && (isCustomPanelMode.value
    ? customPanelStore.ownerId === initializedOwner.value && customPanelStore.agentId === buildStore.agentId
    : hasBoundInventory.value))
  const activeOutOfCombat = computed<OutOfCombatResult | null>(() => !canDisplayResult.value ? null
    : isCustomPanelMode.value ? customPanelStore.outOfCombat : buildStore.outOfCombat)
  const activeCalcResult = computed<CalculationResult | null>(() => !canDisplayResult.value ? null
    : isCustomPanelMode.value ? customPanelStore.result : buildStore.result)
  const activeCalcError = computed(() => !canDisplayResult.value ? ""
    : isCustomPanelMode.value ? customPanelStore.error : buildStore.error)

  watch(context.buildScope, () => {
    pendingSync.value = undefined
    selectionError.value = ""
    buildStore.result = null
    buildStore.outOfCombat = null
    buildStore.error = ""
  }, { flush: "sync" })

  async function loadWorkbench(reason: "initial" | "reload" | "retry") {
    const keepBuild = reason === "retry" && buildReady.value && !!buildStore.agentId
    const sequence = ++loadSequence
    const ownerId = accountStore.currentOwnerId
    const isCurrent = () => !disposed && sequence === loadSequence && ownerId === accountStore.currentOwnerId
    if (!keepBuild) initializedOwner.value = null
    pendingSelection = false
    inventoryBound.value = false
    buffs.invalidate()
    workbenchLoadStatus.value = "loading"
    pendingSync.value = undefined
    loadError.value = ""
    selectionError.value = ""
    try {
      const [catalog, inventory] = await Promise.allSettled([catalogStore.load(), inventoryStore.load(isCurrent)])
      if (!isCurrent()) return
      if (catalog.status === "rejected" || !catalogStore.catalog || !catalogStore.meta || catalogStore.error) {
        workbenchLoadStatus.value = "catalog-error"
        loadError.value = catalog.status === "rejected" && catalog.reason instanceof Error
          ? catalog.reason.message : catalogStore.error || "目录加载失败，请重试。"
        return
      }
      if (!ownerId) throw new Error("请先重新加载账号。")

      // 自定义面板只依赖账号和目录。即使库存读取失败，也允许它独立计算。
      if (!keepBuild) buildStore.initialize(catalogStore.catalog, catalogStore.meta, { ownerId, resumePending: true })
      initializedOwner.value = ownerId
      if (inventory.status === "rejected") throw inventory.reason
      if (inventory.value === "failed" || inventory.value === "superseded" || !isInventoryReadyForOwner(inventoryStore, ownerId)) {
        throw new Error(inventoryLoadError.value || "库存加载失败，请重试。")
      }
      pendingSelection = false
      inventoryBound.value = true
      await bindSelectedAgent(reason)
    } catch (error) {
      if (!isCurrent()) return
      workbenchLoadStatus.value = "inventory-error"
      loadError.value = error instanceof Error ? error.message : "队友资料加载失败，请重试。"
    }
  }

  function retryWorkbench() {
    if (!inventoryStore.loading) void loadWorkbench("retry")
  }

  // 首次加载、重试和换人共用一次绑定。即使切回同一角色，只有最新绑定能报告错误和开放优化。
  async function bindSelectedAgent(reason: "initial" | "reload" | "retry" | "select" = "select") {
    const request = Symbol()
    pendingSync.value = request
    const isCurrent = () => !disposed && pendingSync.value === request
    workbenchLoadStatus.value = "ready"
    selectionError.value = ""
    try {
      if (!isCustomPanelMode.value) {
        if (reason === "initial") {
          optimizerStore.initialize(catalogStore.catalog, selectedAgent.value)
        } else {
          if (reason !== "select") optimizerStore.reset()
          optimizerStore.loadAgentSettings(selectedAgent.value, catalogStore.catalog)
        }
        optimization.restoreOptimizerResults()
      }
      await calculation.waitForSave()
      if (!isCurrent() || !inventoryReady.value) return
      await buffs.refreshAutomaticTeammates()
      if (isCurrent()) await calculation.waitForSave()
    } catch (error) {
      if (isCurrent()) selectionError.value = error instanceof Error ? error.message : "队友资料加载失败，请重试。"
    } finally {
      if (isCurrent()) pendingSync.value = undefined
    }
  }

  async function selectAgent(agentId: string) {
    if (!buildReady.value) return
    buildStore.selectAgent(agentId, catalogStore.meta)
    pendingSelection = !inventoryReady.value
    if (!pendingSelection) await bindSelectedAgent()
  }

  // 优化前会重读库存。期间可多次切换，读完只恢复最后选中的角色，不能重启旧任务。
  watch(inventoryReady, ready => {
    if (!ready || !pendingSelection) return
    pendingSelection = false
    void bindSelectedAgent()
  }, { flush: "sync" })

  watch(context.accountScope, () => {
    if (!disposed) void loadWorkbench("reload")
  }, { flush: "sync" })

  watch(isCustomPanelMode, customActive => {
    if (customActive) return
    void customPanelStore.flushPendingSave()
    customPanelStore.cancelPendingWork()
    if (hasBoundInventory.value && inventoryStore.loading) {
      pendingSelection = true
      return
    }
    if (!inventoryReady.value || workbenchLoadStatus.value !== "ready") {
      retryWorkbench()
      return
    }
    if (catalogStore.catalog) {
      optimizerStore.loadAgentSettings(selectedAgent.value, catalogStore.catalog)
      optimization.restoreOptimizerResults()
    }
  }, { flush: "sync" })

  function handleCustomPanelLifecycleFlush() {
    if (isCustomPanelMode.value) {
      void customPanelStore.flushPendingSave()
    }
  }

  function handleCustomPanelVisibilityChange() {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      handleCustomPanelLifecycleFlush()
    }
  }

  onMounted(() => {
    if (typeof window !== "undefined") {
      window.addEventListener("pagehide", handleCustomPanelLifecycleFlush)
    }
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleCustomPanelVisibilityChange)
    }
    void loadWorkbench("initial")
  })
  onBeforeUnmount(() => {
    disposed = true
    if (typeof window !== "undefined") {
      window.removeEventListener("pagehide", handleCustomPanelLifecycleFlush)
    }
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleCustomPanelVisibilityChange)
    }
    void customPanelStore.flushPendingSave()
    customPanelStore.cancelPendingWork()
  })

  return {
    context, calculation, optimization, buffs, inventoryUnavailable,
    activeOutOfCombat: readonly(activeOutOfCombat), activeCalcResult: readonly(activeCalcResult),
    activeCalcError, buffContextReady, buffContextError,
    retryWorkbench, selectAgent,
  }
}

export type WorkbenchSession = ReturnType<typeof useWorkbenchSession>
