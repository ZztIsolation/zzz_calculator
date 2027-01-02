import type { WorkbenchContext } from "./workbenchContext"
import { nextTick, onBeforeUnmount, ref, watch, type Ref } from "vue"
import { readTeammateSources } from "@runtime/enka-teammate-sources"
import { teammateBuffCandidates } from "@/calculation/combatBuffCandidates"
import { sameTeammateValue, syncEnkaTeammates, type TeammateSources } from "@/utils/enkaTeammates"
import { inferBuffPickerState, selectedTeammateOwnerIds } from "@/calculation/teammateSelection"

interface BuffSession {
  context: Awaited<ReturnType<typeof readTeammateSources>>
  state: string
  agentId: string
  generation: number
}

export function useWorkbenchBuffs(context: WorkbenchContext, pickerOpen: Readonly<Ref<boolean>>) {
  const { accountStore: account, buildStore: build, catalogStore: catalog, inventoryReady } = context
  const teammateSources = ref<TeammateSources>()
  let draft: BuffSession | null = null
  let generation = 0

  function invalidate() {
    generation++
    draft = null
    teammateSources.value = undefined
  }
  watch(() => build.agentId, invalidate, { flush: "sync" })
  onBeforeUnmount(invalidate)

  function currentBuffPayload() {
    return {
      selectedBuffIds: build.activeBuffIds(catalog.meta),
      addedBuffs: build.addedBuffs,
      runtimeInputs: build.runtimeInputs,
      buffPickerState: build.buffPickerState,
    }
  }

  // 等重算和写入完成，再记录弹窗或自动同步所依据的两份存档与导入资料。
  async function captureSession(started: number): Promise<BuffSession | null> {
    const ownerId = account.currentOwnerId
    const agentId = build.agentId
    const current = () => started === generation && ownerId === account.currentOwnerId && agentId === build.agentId
    await nextTick()
    if (!current()) return null
    await build.persist()
    if (!current()) return null
    const state = build.buffSaveFingerprint()
    const context = await readTeammateSources()
    if (!current() || context.sources.ownerId !== ownerId || state !== build.buffSaveFingerprint()) return null
    return { context, state, agentId, generation: started }
  }

  async function commit(payload: unknown, session: BuffSession) {
    await build.saveBuffState(payload, catalog.meta, {
      expectedBuild: session.context.build,
      expectedLegacy: session.context.legacy,
      validate: async () => {
        const current = await readTeammateSources()
        if (session.generation !== generation || build.agentId !== session.agentId
          || account.currentOwnerId !== session.context.sources.ownerId
          || build.buffSaveFingerprint() !== session.state
          || !sameTeammateValue(current.sources, session.context.sources)) {
          throw new Error("账号、配装或导入资料已变化，草稿已保留。请核对后重新打开 Buff 配置。")
        }
      },
    })
  }

  async function prepareBuffDraft(resetLegacy: boolean) {
    const started = generation
    const reset = resetLegacy && await build.prepareBuffPicker(catalog.meta)
    const session = await captureSession(started)
    if (!session) return null
    draft = session
    teammateSources.value = session.context.sources
    return { reset }
  }

  async function applyBuffs(payload: unknown) {
    if (!draft) throw new Error("请重新打开 Buff 配置。")
    await commit(payload, draft)
  }

  function teamForSync() {
    const input = currentBuffPayload()
    if (!input.buffPickerState) {
      const candidates = teammateBuffCandidates(catalog.meta)
      const owners = selectedTeammateOwnerIds(candidates, input.selectedBuffIds)
      // 超过两名队友的旧配装只能由用户在队伍弹窗确认重置。
      if (!owners.size || owners.size > 2) return
      input.buffPickerState = inferBuffPickerState(candidates, input.selectedBuffIds)
    }
    return input
  }

  async function refreshAutomaticTeammates() {
    if (pickerOpen.value || !inventoryReady.value || !account.currentOwnerId || !build.agentId) return
    if (build.loadedOwnerId && build.loadedOwnerId !== account.currentOwnerId) return
    if (!teamForSync()) return
    const session = await captureSession(generation)
    if (!session || pickerOpen.value || !inventoryReady.value) return
    const input = teamForSync()
    if (!input) return
    const result = syncEnkaTeammates(input, session.context.sources, catalog.meta, session.agentId, { kind: "refresh" }, build.wEngineId)
    if (!sameTeammateValue(currentBuffPayload(), result.payload)) await commit(result.payload, session)
  }

  return { teammateSources, prepareBuffDraft, applyBuffs, refreshAutomaticTeammates, invalidate }
}
