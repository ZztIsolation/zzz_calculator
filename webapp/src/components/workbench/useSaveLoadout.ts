import { computed, ref } from "vue"
import type { useInventoryStore } from "@/stores/inventory"
import type { MessageApi } from "naive-ui"

interface LoadoutDisc {
  partition: number | string
  id: string | number
}

function driveDiscIdsBySlotFromDiscs(discs: LoadoutDisc[] = []) {
  return Object.fromEntries(
    discs
      .map((disc): [string, string] => [String(Number(disc.partition)), String(disc.id ?? "")])
      .filter(([slot, id]) => Number(slot) >= 1 && Number(slot) <= 6 && Boolean(id)),
  )
}

function createLoadoutId() {
  const uuid = globalThis.crypto?.randomUUID?.()
  return uuid
    ? `loadout-${uuid}`
    : `loadout-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`
}

function saveLoadoutFailureMessage(error: unknown) {
  const code = error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : ""
  if (code === "DRIVE_DISC_STORE_BUSY") {
    return "其他页面或旧版本页面正在写入驱动盘库存。请刷新或关闭其他 Calculator 页面后重试。"
  }
  if (code === "DRIVE_DISC_STORAGE_TIMEOUT") {
    return "浏览器数据库响应超时，本次套装未保存。请稍后重试。"
  }
  const detail = error instanceof Error ? error.message : String(error ?? "")
  return detail || "保存套装时发生未知错误，请重试。"
}

export function useSaveLoadout(
  saveLoadout: ReturnType<typeof useInventoryStore>["saveLoadout"],
  selectLoadout: (id: string, ownerId: string, agentId: string) => void,
  message: Pick<MessageApi, "error" | "success">,
) {
  const loadoutNameDraft = ref("")
  type SaveLoadoutDraft = {
    id: string
    ownerId: string
    mode: "manual" | "optimized"
    defaultName: string
    summaryText?: string
    agentId: string
    driveDiscIdsBySlot: Record<string, string>
    source: Record<string, unknown>
    score?: unknown
  }
  const saveLoadoutDraft = ref<SaveLoadoutDraft | null>(null)
  const saveLoadoutBusy = ref(false)
  const saveLoadoutError = ref("")
  const showSaveLoadoutModal = ref(false)
  const OPTIMIZER_RESULT_SLOTS = [1, 2, 3, 4, 5, 6]
  const SAVE_LOADOUT_WAIT_TIMEOUT_MS = 5_000
  const SAVE_LOADOUT_STORAGE_TIMEOUT_MS = 15_000
  const saveLoadoutIdsBySlot = computed(() => saveLoadoutDraft.value?.driveDiscIdsBySlot ?? {})
  const saveLoadoutDiscCount = computed(() => Object.keys(saveLoadoutIdsBySlot.value).length)
  const saveLoadoutMissingSlots = computed(() => OPTIMIZER_RESULT_SLOTS.filter(slot => !saveLoadoutIdsBySlot.value[String(slot)]))
  const saveLoadoutTitle = computed(() => saveLoadoutDraft.value?.mode === "optimized" ? "保存优化结果" : "保存自选套装")
  const saveLoadoutSummaryText = computed(() => saveLoadoutDraft.value?.summaryText ?? "")

  function openSaveCurrentLoadout(input: {
    defaultName: string
    ownerId: string
    agentId: string
    mode: "manual" | "optimized"
    discs: LoadoutDisc[]
    summaryText: string
    rank?: number
    score?: unknown
  }) {
    if (saveLoadoutBusy.value || !input.discs.length) return
    const { mode, defaultName, ownerId, agentId, summaryText } = input
    saveLoadoutDraft.value = {
      id: createLoadoutId(), ownerId, agentId, mode, defaultName, summaryText,
      driveDiscIdsBySlot: driveDiscIdsBySlotFromDiscs(input.discs),
      source: mode === "optimized" ? { type: "optimizer", rank: input.rank } : { type: "manual", scope: "workbench" },
      score: input.score,
    }
    loadoutNameDraft.value = defaultName
    saveLoadoutError.value = ""
    showSaveLoadoutModal.value = true
  }

  function closeSaveLoadoutModal() {
    if (saveLoadoutBusy.value) {
      return
    }
    showSaveLoadoutModal.value = false
    saveLoadoutError.value = ""
    saveLoadoutDraft.value = null
  }

  function updateSaveLoadoutModalVisibility(visible: boolean) {
    if (saveLoadoutBusy.value) {
      return
    }
    if (!visible) {
      closeSaveLoadoutModal()
      return
    }
    showSaveLoadoutModal.value = true
  }

  async function saveLoadoutFromModal() {
    const draft = saveLoadoutDraft.value
    if (saveLoadoutBusy.value || !draft || !Object.keys(draft.driveDiscIdsBySlot).length) {
      return
    }
    saveLoadoutBusy.value = true
    saveLoadoutError.value = ""
    let loadout: { id: string }
    try {
      loadout = await saveLoadout({
        id: draft.id,
        name: loadoutNameDraft.value.trim() || draft.defaultName,
        agentId: draft.agentId,
        driveDiscIdsBySlot: { ...draft.driveDiscIdsBySlot },
        source: { ...draft.source },
        ...(draft.mode === "optimized" ? { score: draft.score } : {}),
      }, {
        ownerId: draft.ownerId,
        waitTimeoutMs: SAVE_LOADOUT_WAIT_TIMEOUT_MS,
        storageTimeoutMs: SAVE_LOADOUT_STORAGE_TIMEOUT_MS,
        purpose: "保存套装",
      })
    } catch (error) {
      saveLoadoutError.value = saveLoadoutFailureMessage(error)
      message.error(saveLoadoutError.value)
      return
    } finally {
      saveLoadoutBusy.value = false
    }
    const mode = draft.mode
    closeSaveLoadoutModal()
    if (mode === "optimized") {
      selectLoadout(loadout.id, draft.ownerId, draft.agentId)
    }
    message.success("套装已保存")
  }

  return {
    openSaveCurrentLoadout, showSaveLoadoutModal, loadoutNameDraft, saveLoadoutBusy, saveLoadoutError,
    saveLoadoutTitle, saveLoadoutDiscCount, saveLoadoutSummaryText, saveLoadoutMissingSlots,
    updateSaveLoadoutModalVisibility, closeSaveLoadoutModal, saveLoadoutFromModal,
  }
}
