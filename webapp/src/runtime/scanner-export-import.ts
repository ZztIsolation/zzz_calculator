import { loadUserDriveDiscStoreFresh, ownerScopedStore, planScannerExportImport } from "@runtime/local-store.js"
import { commitDriveDiscImportPlan, freezeDriveDiscInventoryImportPlan } from "@runtime/drive-disc-import-transaction"

export async function importScannerExportToStore(input: unknown, options: Parameters<typeof planScannerExportImport>[1] = {}) {
    const plan = await planScannerExportImport(input, options)
    if (plan.hasUnresolvedConflicts) {
        throw Object.assign(new Error("驱动盘导入存在待确认的疑似同盘，请先预览并处理。"), {
            code: "DRIVE_DISC_IMPORT_CONFLICT",
            conflicts: plan.reconciliation.conflicts,
        })
    }
    const frozenPlan = await freezeDriveDiscInventoryImportPlan(plan)
    await commitDriveDiscImportPlan(frozenPlan)
    const saved = await loadUserDriveDiscStoreFresh(options)
    return {
        ...ownerScopedStore(saved, plan.ownerId),
        lastImportSummary: plan.summary,
    }
}
