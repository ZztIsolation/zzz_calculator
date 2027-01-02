import { computed, type Ref } from "vue"
import { useAppConfigStore } from "@/stores/app-config"
import { useBuildStore } from "@/stores/build"
import { useCustomPanelStore } from "@/stores/custom-panel"
import { useAccountStore } from "@/stores/account"
import { useCatalogStore } from "@/stores/catalog"
import { useInventoryStore } from "@/stores/inventory"
import { useOptimizerStore } from "@/stores/optimizer"
import { useWorkbenchMode } from "@runtime/workbench-mode"

export interface InventoryReadinessLike {
  loading?: boolean
  error?: string | null
  store?: { currentOwnerId?: string | null } | null
}

function hasInventoryForOwner(
  inventory: InventoryReadinessLike | null | undefined,
  ownerId: string | null | undefined,
): boolean {
  const expected = String(ownerId ?? "").trim()
  if (!expected || !inventory) return false
  if (String(inventory.error ?? "").trim()) return false
  const storeOwner = String(inventory.store?.currentOwnerId ?? "").trim()
  return Boolean(inventory.store) && storeOwner === expected
}

export function isInventoryReadyForOwner(
  inventory: InventoryReadinessLike | null | undefined,
  ownerId: string | null | undefined,
): boolean {
  return !inventory?.loading && hasInventoryForOwner(inventory, ownerId)
}

// 每次进入工作台只建立一次。会话负责切换绑定，各业务区只读取就绪状态。
export function createWorkbenchContext(
  initializedOwner: Readonly<Ref<string | null>>,
  inventoryBound: Readonly<Ref<boolean>>,
  workbenchReady: Readonly<Ref<boolean>>,
) {
  const accountStore = useAccountStore()
  const catalogStore = useCatalogStore()
  const buildStore = useBuildStore()
  const inventoryStore = useInventoryStore()
  const optimizerStore = useOptimizerStore()
  const customPanelStore = useCustomPanelStore()
  const appConfigStore = useAppConfigStore()
  const { mode: workbenchMode, isCustomPanelMode, setMode: setWorkbenchMode } = useWorkbenchMode()

  // 同一账号在别处导入或恢复资料后，先前的任务和确认也必须失效。
  const accountScope = computed(() => ({
    ownerId: accountStore.currentOwnerId,
    reloadVersion: accountStore.externalReloadVersion,
  }))
  const buildScope = computed(() => ({ ...accountScope.value, agentId: buildStore.agentId }))
  const selectedAgent = computed(() => catalogStore.displayAgents.find(item => item.id === buildStore.agentId))
  const catalogFingerprint = computed(() => catalogStore.optimizerFingerprint)
  const buildReady = computed(() => !!initializedOwner.value && initializedOwner.value === accountStore.currentOwnerId)
  const inventoryLoadError = computed(() => String(inventoryStore.error ?? "").trim())
  const hasBoundInventory = computed(() => buildReady.value && inventoryBound.value
    && hasInventoryForOwner(inventoryStore, initializedOwner.value))
  const inventoryReady = computed(() => hasBoundInventory.value && !inventoryStore.loading)
  // 首次保存和队友同步完成前，优化不能再次读库打断初始化。
  const optimizerReady = computed(() => workbenchReady.value && inventoryReady.value && !!buildStore.agentId
    && optimizerStore.activeAgentId === buildStore.agentId)

  return {
    accountStore, catalogStore, buildStore, inventoryStore, optimizerStore, customPanelStore, appConfigStore,
    accountScope, buildScope, workbenchMode, isCustomPanelMode, setWorkbenchMode, selectedAgent, catalogFingerprint,
    buildReady, inventoryLoadError, hasBoundInventory, inventoryReady, optimizerReady,
  }
}

export type WorkbenchContext = ReturnType<typeof createWorkbenchContext>
