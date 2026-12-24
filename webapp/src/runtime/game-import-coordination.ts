const activeCaptureByBridge = new WeakMap<object, boolean>()
const activeHelperUpdateByBridge = new WeakMap<object, boolean>()

export function setPacketCaptureActiveForBridge(bridge: object | null | undefined, active: boolean): void {
  if (!bridge || typeof bridge !== "object") return
  activeCaptureByBridge.set(bridge, Boolean(active))
}

export function isPacketCaptureActiveForBridge(bridge: object | null | undefined): boolean {
  if (!bridge || typeof bridge !== "object") return false
  return activeCaptureByBridge.get(bridge) === true
}

export function setHelperUpdateActiveForBridge(bridge: object | null | undefined, active: boolean): void {
  if (!bridge || typeof bridge !== "object") return
  activeHelperUpdateByBridge.set(bridge, Boolean(active))
}

export function isHelperUpdateActiveForBridge(bridge: object | null | undefined): boolean {
  if (!bridge || typeof bridge !== "object") return false
  return activeHelperUpdateByBridge.get(bridge) === true
}

export function captureOwnerChoices(
  owners: Array<{ id: string; label?: string; driveDiscCount?: number }> | null,
  current: string | null, selected: string, preview: string | null, frozenLabel: string | null,
) {
  const currentId = current ?? "default"
  const configId = selected || currentId
  const previewId = preview || currentId
  const labels = new Map((owners ?? []).map(owner => [String(owner.id), owner.label]))
  const currentLabel = labels.get(currentId) ?? currentId
  return {
    options: (owners ?? []).map(owner => {
      const count = Number(owner.driveDiscCount)
      const suffix = Number.isFinite(count) && count >= 0 ? `（现有 ${count} 张）` : ""
      return { label: String(owner.label ?? owner.id ?? "未命名账号") + suffix, value: String(owner.id) }
    }),
    currentLabel, configId, previewId,
    configExists: labels.has(configId), previewExists: labels.has(previewId),
    configLabel: labels.get(configId) ?? currentLabel,
    previewLabel: frozenLabel || labels.get(previewId) || currentLabel,
    willSwitch: Boolean(selected && current && selected !== current),
  }
}
