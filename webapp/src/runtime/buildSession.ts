import { computed, ref, shallowReactive, shallowRef, watch } from "vue"
import type { BuildSnapshot } from "@/types/calculation"
import { accountSelectionNeedsRepair, isAccountSwitchInFlight, readExplicitCurrentAccountId } from "./selection-storage.js"
import { activeOwnerId, readSavedAgent, readBuildSelectionDocument, readLegacySelectionDocument, writeSelectionDocuments } from "./build-storage"
import { buildPersistenceDocuments, persistedBuildConfig, selectionForOwner, type SelectionDocument } from "./buildPersistence"
import { withDriveDiscImportOwnerLock } from "./drive-disc-import-lock"
import { sharedExternalSyncConflict } from "./cross-tab-sync"
import { buildSaveState } from "./buildSync"

export interface BuildPersistOptions {
  expectedBuild?: unknown
  expectedLegacy?: unknown
  validate?: () => Promise<void>
}

interface PendingSelection {
  snapshot: BuildSnapshot
  error: string
  currentAgentOnly: boolean
  operation?: Promise<void>
}

// 两份存档都含所有账号。各配装实例独立记录读取基线，写入按同一顺序排队。
let writeQueue: Promise<void> = Promise.resolve()

function agentFingerprint(document: SelectionDocument, ownerId: string, agentId: string) {
  const owner = selectionForOwner(document, ownerId)
  return JSON.stringify(owner.byAgent?.[agentId] ?? null)
}

function documentFingerprint(document: unknown) {
  return JSON.stringify(document ?? null)
}

export function createBuildSession(currentAgentId: () => string) {
  const loadedOwnerId = ref("")
  const externalSyncConflict = ref("")
  const baselines = new Map<string, { build: string; legacy: string }>()
  const pendingSelections = shallowReactive(new Map<string, PendingSelection>())
  // 错误属于这一次编辑。重新打开时继续观察同一笔写入，换人或显式加载其他配置时不沿用。
  const activeEdit = shallowRef<PendingSelection>()
  const saveError = computed(() => activeEdit.value?.error ?? "")
  const saveState = computed(() => {
    // 同一会话的待写编辑属于同一账号。即使尚未加载角色，也以写入时捕获的账号为准。
    const pending = pendingSelections.values().next().value
    return buildSaveState(pending?.snapshot.ownerId ?? null, activeEdit.value, externalSyncConflict.value)
  })
  let generation = 0
  let selectionVersion = 0
  let pauseDepth = 0
  let manualPreview: string | undefined

  watch(externalSyncConflict, message => {
    sharedExternalSyncConflict.value = message
  })

  function begin(ownerId: string) {
    manualPreview = undefined
    loadedOwnerId.value = ownerId
    externalSyncConflict.value = ""
    activeEdit.value = undefined
    generation += 1
    baselines.clear()
    pendingSelections.clear()
  }

  function openAgent(agentId: string, supplied?: object) {
    manualPreview = undefined
    selectionVersion++
    if (!loadedOwnerId.value) loadedOwnerId.value = activeOwnerId()
    const owner = loadedOwnerId.value
    const pending = pendingSelections.get(agentId)
    activeEdit.value = pending?.snapshot.ownerId === owner && !supplied ? pending : undefined
    if (activeEdit.value) {
      // 保留原读取基线。等待写入期间其他标签页的修改仍须触发冲突。
      return persistedBuildConfig(activeEdit.value.snapshot)
    }
    const row = readSavedAgent(agentId, owner)
    if (!pending) baselines.set(agentId, {
      build: documentFingerprint(row.build),
      legacy: documentFingerprint(row.legacy),
    })
    return supplied ?? row.config
  }

  function assertWritable({ ownerId, agentId }: BuildSnapshot, options: BuildPersistOptions) {
    if (externalSyncConflict.value) throw new Error(externalSyncConflict.value)
    const explicitOwner = readExplicitCurrentAccountId()
    if (accountSelectionNeedsRepair() || isAccountSwitchInFlight() || (explicitOwner ?? "default") !== ownerId) {
      externalSyncConflict.value = "其他页面已切换当前账号，未保存修改已保留，请刷新或核对账号后再试。"
      throw new Error("其他页面已切换当前账号，草稿已保留，请刷新或核对后再保存。")
    }
    if (!options.validate) assertAgentUnchanged(ownerId, agentId)
  }

  function assertAgentUnchanged(ownerId: string, agentId: string) {
    const baseline = baselines.get(agentId)
    if (!baseline) return
    const build = agentFingerprint(readBuildSelectionDocument(), ownerId, agentId)
    const legacy = agentFingerprint(readLegacySelectionDocument(), ownerId, agentId)
    if (build !== baseline.build || legacy !== baseline.legacy) {
      externalSyncConflict.value = "当前角色配置已被其他页面或导入更新，未保存修改已保留，请刷新后再试。"
      throw new Error("当前角色配置已被其他页面或导入更新，请刷新后再保存。")
    }
  }

  function write(snapshot: BuildSnapshot, pending: PendingSelection | undefined) {
    const { ownerId, agentId } = snapshot
    // 排队时可能已切换角色。保存旧角色的数据，但不能让旧请求改回当前选择。
    const selected = loadedOwnerId.value === ownerId ? currentAgentId() || agentId : agentId
    const { nextBuildSelection, nextLegacySelection, baseline } = buildPersistenceDocuments(
      snapshot, readBuildSelectionDocument(), readLegacySelectionDocument(), readExplicitCurrentAccountId(), selected,
      pending?.snapshot === snapshot && pending.currentAgentOnly,
    )
    writeSelectionDocuments(nextBuildSelection, nextLegacySelection)
    baselines.set(agentId, baseline)
    // 失败保留本次编辑供重试。较早的写入成功也不能清掉之后的修改。
    if (pendingSelections.get(agentId) === pending) {
      pendingSelections.delete(agentId)
      if (activeEdit.value === pending) activeEdit.value = undefined
    }
  }

  async function save(snapshot: BuildSnapshot, kind: "selection" | "agent" | "draft", options: BuildPersistOptions = {}) {
    const started = generation
    if (pauseDepth) throw new Error("正在切换账号或导入数据，已暂停配置写入。")
    // 已应用的编辑即使拒写也要留给本会话。未提交的弹窗草稿不参与回读。
    if (kind !== "draft") {
      activeEdit.value = shallowReactive({ snapshot, error: "", currentAgentOnly: kind === "agent" })
      pendingSelections.set(snapshot.agentId, activeEdit.value)
    }
    assertWritable(snapshot, options)
    const pending = pendingSelections.get(snapshot.agentId)
    if ((typeof navigator === "undefined" || !navigator.locks?.request) && !options.validate) {
      write(snapshot, pending)
      return
    }

    const operation = writeQueue.then(async () => {
      if (started !== generation) return
      assertWritable(snapshot, options)
      const expectedBuild = documentFingerprint(options.validate ? options.expectedBuild : readBuildSelectionDocument())
      const expectedLegacy = documentFingerprint(options.validate ? options.expectedLegacy : readLegacySelectionDocument())
      await withDriveDiscImportOwnerLock(snapshot.ownerId, async () => {
        if (started !== generation) return
        await options.validate?.()
        if (started !== generation) return
        assertWritable(snapshot, options)
        const build = documentFingerprint(readBuildSelectionDocument())
        const legacy = documentFingerprint(readLegacySelectionDocument())
        if (build !== expectedBuild || legacy !== expectedLegacy) {
          const message = "配置在保存期间被导入或其他页面更新，请刷新后重试。"
          if (!options.validate) externalSyncConflict.value = message
          throw new Error(message)
        }
        // 弹窗等库存时，另页可能已更新角色。后读的两份文档一致仍需核对本页的读取基线。
        if (options.validate) assertAgentUnchanged(snapshot.ownerId, snapshot.agentId)
        write(snapshot, pending)
      })
    })
    if (pending?.snapshot === snapshot) pending.operation = operation
    writeQueue = operation.catch(() => undefined)
    return operation
  }

  // 换人不取消排队的旧写入，但旧弹窗不能再向当前页面交回草稿。
  function track(snapshot: BuildSnapshot) {
    const started = generation
    const selection = selectionVersion
    return () => started === generation && selection === selectionVersion
      && (!loadedOwnerId.value || loadedOwnerId.value === snapshot.ownerId)
      && activeOwnerId() === snapshot.ownerId && currentAgentId() === snapshot.agentId
  }

  // 榜单过期后，预览自选会重算异常面板。只有实际编辑才应使导入撤销失效。
  function previewFingerprint(snapshot: BuildSnapshot) {
    return JSON.stringify({ ...snapshot, lastAnomalySourceSnapshot: undefined })
  }

  function setManualPreview(snapshot?: BuildSnapshot) {
    manualPreview = snapshot ? previewFingerprint(snapshot) : undefined
  }

  async function saveSelection(snapshot: BuildSnapshot, selectingAgent = false) {
    const previous = pendingSelections.get(snapshot.agentId)
    // 换人写入可能还在等锁。预览不替换这笔写入，失败后重试原始内容。
    let currentAgentOnly = selectingAgent && snapshot.discMode === "optimized" && (!previous || previous.currentAgentOnly)
    if (manualPreview && manualPreview === previewFingerprint(snapshot)) {
      if (!previous) return
      if (!previous.error) return previous.operation
      snapshot = previous.snapshot
      currentAgentOnly = previous.currentAgentOnly
    } else {
      manualPreview = undefined
    }
    try {
      await save(snapshot, currentAgentOnly ? "agent" : "selection")
    } catch (error) {
      const pending = pendingSelections.get(snapshot.agentId)
      if (pending?.snapshot === snapshot) {
        pending.error = error instanceof Error ? error.message : String(error)
      }
      throw error
    }
  }

  async function commitDraft(snapshot: BuildSnapshot, options?: BuildPersistOptions) {
    const isCurrent = track(snapshot)
    await save(snapshot, "draft", options)
    if (!isCurrent()) return false
    manualPreview = undefined
    return true
  }

  function pause() {
    pauseDepth += 1
    let released = false
    return () => {
      if (released) return
      released = true
      pauseDepth -= 1
    }
  }

  async function suspend() {
    const release = pause()
    await writeQueue
    if (saveState.value.pendingOwnerId !== null) {
      release()
      throw new Error("配装尚未保存，请先处理保存错误后再试。")
    }
    return release
  }

  function discardForExternalReload() {
    // 主动丢弃不等待失败的写入。模式切换和账号读取都可能触发重算，
    // 直到新角色与读取基线一起就绪，旧页面不能写回两份存档。
    const release = pause()
    begin(loadedOwnerId.value)
    return (error?: string) => {
      if (error) externalSyncConflict.value = error
      release()
    }
  }

  return {
    loadedOwnerId,
    externalSyncConflict,
    saveState,
    get paused() { return pauseDepth > 0 },
    begin,
    openAgent,
    saveError,
    saveSelection,
    setManualPreview,
    commitDraft,
    suspend,
    discardForExternalReload,
  }
}
