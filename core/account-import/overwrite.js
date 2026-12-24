export function latestPacketCaptureWatermark(store, ownerId) {
  let latestMs = null
  let latestIso = null
  const consider = value => {
    if (value == null || String(value).trim() === "") return
    const iso = String(value).trim()
    const parsedMs = Date.parse(iso)
    if (!Number.isFinite(parsedMs)) return
    if (latestMs === null || parsedMs > latestMs) {
      latestMs = parsedMs
      latestIso = iso
    }
  }

  for (const record of store?.imports ?? []) {
    if (String(record?.ownerId ?? "default") !== ownerId) continue
    if (record?.sourceKind !== "packet-capture") continue
    consider(record?.exportedAt)
  }

  const ownerImportState = store?.driveDiscImportState?.byOwner?.[ownerId]
  consider(ownerImportState?.packetCaptureWatermark?.exportedAt)
  consider(ownerImportState?.lastPacketCaptureExportedAt)

  return latestMs === null ? null : { ms: latestMs, exportedAt: latestIso }
}

export function assertSafePacketCaptureOverwrite({ store, ownerId, mapped, shouldImportDriveDiscs, removeMissing }) {
  if (!removeMissing) return
  if (shouldImportDriveDiscs && mapped.mappedDriveDiscs.length === 0) {
    if (mapped?.source?.kind === "packet-capture") {
      const error = new Error("抓包快照不包含任何驱动盘，已拒绝执行覆盖清空，避免误删当前账号库存。")
      error.code = "PACKET_CAPTURE_EMPTY_OVERWRITE_REJECTED"
      throw error
    }
    const error = new Error("该账号文件不包含任何驱动盘，已拒绝执行同步移除，避免清空当前账号库存。如需清空数据请前往设置页。")
    error.code = "ACCOUNT_SNAPSHOT_EMPTY_OVERWRITE_REJECTED"
    throw error
  }
  if (mapped?.source?.kind !== "packet-capture") return
  const watermark = latestPacketCaptureWatermark(store, ownerId)
  if (!watermark) return
  const incomingIso = mapped?.exportedAt ? String(mapped.exportedAt).trim() : ""
  const incomingMs = incomingIso ? Date.parse(incomingIso) : NaN
  if (Number.isFinite(incomingMs) && incomingMs < watermark.ms) {
    const error = new Error(
      `检测到旧抓包快照（${incomingIso} 早于当前账号已入库抓包时间 ${watermark.exportedAt}），已拒绝覆盖写入以防数据倒灌。`,
    )
    error.code = "PACKET_CAPTURE_STALE_SNAPSHOT"
    throw error
  }
}
