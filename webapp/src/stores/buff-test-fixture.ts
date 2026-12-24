import { readBuildSelectionDocument, readLegacySelectionDocument } from "@runtime/build-storage"
import type { useBuildStore } from "./build"

export async function submitBuffDraft(store: ReturnType<typeof useBuildStore>, patch: Record<string, unknown>, meta: any) {
  await store.saveBuffState({
    selectedBuffIds: store.activeBuffIds(meta),
    addedBuffs: store.addedBuffs,
    runtimeInputs: store.runtimeInputs,
    buffPickerState: store.buffPickerState,
    skillLevels: store.skillLevels,
    ...patch,
  }, meta, {
    expectedBuild: readBuildSelectionDocument(),
    expectedLegacy: readLegacySelectionDocument(),
    validate: async () => {},
  })
}
