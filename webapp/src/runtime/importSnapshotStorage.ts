import { loadUserDriveDiscStoreFresh, saveUserDriveDiscStoreUnlocked } from "@runtime/local-store.js"
import { readBuildSelectionDocument, readLegacySelectionDocument, writeSelectionDocuments } from "@runtime/build-storage"

export async function currentState() {
  return {
    store: await loadUserDriveDiscStoreFresh(),
    buildSelection: readBuildSelectionDocument(),
    legacySelection: readLegacySelectionDocument(),
  }
}

export async function persistUnlocked(snapshot: Awaited<ReturnType<typeof currentState>>, label: string) {
  const previousBuildSelection = readBuildSelectionDocument()
  const previousLegacySelection = readLegacySelectionDocument()
  try {
    writeSelectionDocuments(snapshot.buildSelection, snapshot.legacySelection)
    return await saveUserDriveDiscStoreUnlocked(snapshot.store)
  } catch (error) {
    try {
      writeSelectionDocuments(previousBuildSelection, previousLegacySelection)
    } catch (restoreError) {
      throw new Error(`保存${label}快照失败，且配置恢复未完成：${error instanceof Error ? error.message : String(error)}；恢复错误：${restoreError instanceof Error ? restoreError.message : String(restoreError)}`)
    }
    throw error
  }
}
