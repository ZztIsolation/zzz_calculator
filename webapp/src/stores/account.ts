import { defineStore, getActivePinia } from "pinia"
import { deleteAccount as planDeleteInventoryAccount } from "@core/inventory-model.js"
import { buildDriveDiscImportTransactionPlan } from "@core/drive-disc-import/transaction-plan.js"
import {
  accountSummary,
  accountSummaryFresh,
  createAccount,
  loadUserDriveDiscStoreFresh,
  switchAccount,
  updateAccount,
} from "@runtime/local-store.js"
import { broadcastAppDataSync, sharedExternalSyncConflict } from "@runtime/cross-tab-sync"
import { pendingBuildAction } from "@runtime/buildSync"
import {
  clearAppliedDefaultAgentForOwner,
  readBuildSelectionDocument,
  readLegacySelectionDocument,
} from "@runtime/build-storage"
import { clearCustomPanelsForOwnerSafe, pruneOrphanCustomPanelOwnersSafe } from "@runtime/custom-panel-storage"
import { commitDriveDiscImportPlan } from "@runtime/drive-disc-import-transaction"
import { recoverPendingEnkaImport } from "@runtime/enka-import-transaction"
import { accountSelectionNeedsRepair, readExplicitCurrentAccountId } from "@runtime/selection-storage.js"

export type AccountLoadState = "idle" | "loading" | "ready" | "error"

type SummaryLoadOptions = { canApply?: () => boolean; forceApply?: boolean }
const pendingLoads = new WeakMap<object, SummaryLoadOptions & { request: Promise<any> }>()
const summaryGenerations = new WeakMap<object, number>()

class AccountSummaryApplyError extends Error {}

async function mutateAccount(store: any, operation: string, task: () => Promise<void>) {
  if (store.operation) throw new Error("账号操作执行中，请稍候。")
  store.operation = operation
  store.operationError = ""
  summaryGenerations.set(store, (summaryGenerations.get(store) ?? 0) + 1)
  try {
    await task()
  } catch (error) {
    store.operationError = accountErrorMessage(error)
    if (accountSelectionNeedsRepair()) {
      // Invalidate reads begun during the failed switch, including coalesced loads.
      summaryGenerations.set(store, (summaryGenerations.get(store) ?? 0) + 1)
      pendingLoads.delete(store)
      store.loadState = "error"
      store.error = store.operationError
    }
    throw error
  } finally {
    store.operation = ""
  }
}

function accountErrorMessage(error: unknown) {
  if (error && typeof error === "object" && "message" in error) {
    const message = String((error as { message?: unknown }).message ?? "").trim()
    if (message) return message
  }
  return String(error)
}

function applyAccountSummary(store: any, summary: any) {
  const ownerId = String(summary?.currentOwnerId ?? "").trim()
  if (!ownerId) {
    const failure = new AccountSummaryApplyError("账号数据缺少当前账号。")
    summaryGenerations.set(store, (summaryGenerations.get(store) ?? 0) + 1)
    store.loadState = "error"
    store.error = failure.message
    throw failure
  }
  // 账号管理页也会主动读摘要。以返回时的待写状态为准，不能先换账号再拦截重载。
  const build = (getActivePinia() as any)?._s?.get("build")
  if (pendingBuildAction(build?.saveState, ownerId) === "defer") {
    sharedExternalSyncConflict.value = "其他页面已切换账号，本页配装尚未保存。重新加载会丢弃未保存的修改。"
    store.loadState = "ready"
    return store.summary
  }
  summaryGenerations.set(store, (summaryGenerations.get(store) ?? 0) + 1)
  store.summary = summary
  store.loadState = "ready"
  store.error = ""
  return summary
}

function withoutOwnerSelection(document: any, ownerId: string, currentOwnerId: string): any {
  const source = document && typeof document === "object" && !Array.isArray(document)
    ? JSON.parse(JSON.stringify(document))
    : { version: 2, currentOwnerId, byOwner: {} }
  if (source.byOwner && typeof source.byOwner === "object") {
    delete source.byOwner[ownerId]
    if (source.currentOwnerId === ownerId) source.currentOwnerId = currentOwnerId
    return source
  }
  if (ownerId !== "default") return source
  return { version: 2, currentOwnerId, byOwner: {} }
}

export const useAccountStore = defineStore("account", {
  state: () => ({
    summary: null as any,
    loadState: "idle" as AccountLoadState,
    error: "",
    operation: "",
    operationError: "",
    externalReloadVersion: 0,
  }),
  getters: {
    owners: state => state.summary?.owners ?? [],
    loading: state => state.loadState === "loading",
    currentOwnerId: state => String(state.summary?.currentOwnerId ?? "").trim() || null,
    currentOwner: state => (state.summary?.owners ?? []).find((owner: any) => owner.id === state.summary?.currentOwnerId) ?? null,
    currentOwnerLabel: state => {
      const owner = (state.summary?.owners ?? []).find((item: any) => item.id === state.summary?.currentOwnerId)
      return String(owner?.label ?? "").trim() || null
    },
    ownerLabelById: state => (ownerId: string) => {
      const owner = (state.summary?.owners ?? []).find((item: any) => item.id === ownerId)
      return String(owner?.label ?? "").trim() || null
    },
  },
  actions: {
    ensureLoaded(options: SummaryLoadOptions & { force?: boolean } = {}) {
      if (!options.force && !accountSelectionNeedsRepair() && this.loadState === "ready" && this.summary) {
        return Promise.resolve(this.summary)
      }
      const pending = pendingLoads.get(this)
      if (pending) {
        // 主动重载覆盖暂缓守卫；跨页自动刷新则保留草稿复查。
        if (options.forceApply) {
          pending.forceApply = true
          pending.canApply = undefined
        } else if (!pending.forceApply) {
          pending.canApply ??= options.canApply
        }
        return pending.request
      }

      this.loadState = "loading"
      this.error = ""
      const generation = summaryGenerations.get(this) ?? 0
      const request = accountSummary()
        .then(async summary => {
          // A different tab can switch after this load read its snapshot.
          const selected = readExplicitCurrentAccountId()
          if (selected && selected !== summary?.currentOwnerId && (summaryGenerations.get(this) ?? 0) === generation) {
            summary = await accountSummaryFresh()
          }
          const current = pendingLoads.get(this)
          if ((summaryGenerations.get(this) ?? 0) === generation) {
            // summary 变化会同步关闭工作台弹窗，调用方在 await 返回后检查已经太晚。
            if (current?.request === request && current.canApply?.() === false) {
              this.loadState = this.summary ? "ready" : "idle"
              return this.summary
            }
            return applyAccountSummary(this, summary)
          }
          // A newer account mutation already settled the state; do not leave
          // the view stuck on "loading" just because this stale read returned.
          if (current?.request === request && this.loadState === "loading") this.loadState = "ready"
          return this.summary
        })
        .catch(error => {
          if ((summaryGenerations.get(this) ?? 0) !== generation && !(error instanceof AccountSummaryApplyError)) {
            if (pendingLoads.get(this)?.request === request && this.loadState === "loading") this.loadState = "ready"
            return this.summary
          }
          this.loadState = "error"
          this.error = accountErrorMessage(error)
          throw error
        })
        .finally(() => {
          if (pendingLoads.get(this)?.request === request) pendingLoads.delete(this)
        })
      pendingLoads.set(this, {
        request,
        forceApply: options.forceApply,
        canApply: options.forceApply ? undefined : options.canApply,
      })
      return request
    },
    load(options: SummaryLoadOptions = {}) {
      return this.ensureLoaded({ force: true, canApply: options.canApply, forceApply: options.forceApply })
    },
    async readFreshSummaryReadOnly() {
      return await accountSummaryFresh()
    },
    notifyExternalReload() {
      this.externalReloadVersion += 1
    },
    async create(label: string) {
      return mutateAccount(this, "create", async () => {
        const next = applyAccountSummary(this, await createAccount({ label }))
        broadcastAppDataSync("account-mutated", String(next?.currentOwnerId ?? ""))
      })
    },
    async rename(id: string, label: string) {
      return mutateAccount(this, "rename", async () => {
        const next = applyAccountSummary(this, await updateAccount(id, { label }))
        broadcastAppDataSync("account-mutated", String(next?.currentOwnerId ?? ""))
      })
    },
    async switchTo(id: string) {
      return mutateAccount(this, "switch", async () => {
        const pinia = getActivePinia() as any
        const mountedOptimizer = pinia?._s?.get?.("optimizer") ?? null
        if (mountedOptimizer?.isBusy) {
          mountedOptimizer.cancel()
        }
        const mountedBuild = pinia?._s?.get?.("build") ?? null
        const releaseBuildPause = await mountedBuild?.suspendPersistence?.()
        try {
          await recoverPendingEnkaImport(id)
          const next = applyAccountSummary(this, await switchAccount(id))
          broadcastAppDataSync("account-switched", String(next?.currentOwnerId ?? id))
        } finally {
          releaseBuildPause?.()
        }
      })
    },
    async remove(id: string) {
      return mutateAccount(this, "remove", async () => {
        await recoverPendingEnkaImport(id)
        const store = await loadUserDriveDiscStoreFresh()
        const deletion = planDeleteInventoryAccount(store, id)
        const buildSelection = readBuildSelectionDocument()
        const legacySelection = readLegacySelectionDocument()
        const nextOwnerId = String(deletion.nextStore.currentOwnerId ?? "default")
        const transactionId = String(globalThis.crypto?.randomUUID?.() ?? `account-delete-${Date.now()}`)
        const plan = buildDriveDiscImportTransactionPlan({
          kind: "account-delete",
          ownerId: id,
          transactionId,
          store,
          nextStore: deletion.nextStore,
          buildSelection,
          legacySelection,
          nextBuildSelection: withoutOwnerSelection(buildSelection, id, nextOwnerId),
          nextLegacySelection: withoutOwnerSelection(legacySelection, id, nextOwnerId),
          metadata: { deletedOwnerId: id },
        })
        await commitDriveDiscImportPlan(plan)
        clearAppliedDefaultAgentForOwner(id)
        const next = applyAccountSummary(this, await accountSummary())
        await clearCustomPanelsForOwnerSafe(id)
        if (Array.isArray(next?.owners) && next.owners.length) {
          void pruneOrphanCustomPanelOwnersSafe(next.owners.map((owner: any) => String(owner?.id ?? "")))
        }
        broadcastAppDataSync("account-mutated", String(next?.currentOwnerId ?? ""))
      })
    },
  },
})
