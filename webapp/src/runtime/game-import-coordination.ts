const activeCaptureByBridge = new WeakMap<object, boolean>()

export function setPacketCaptureActiveForBridge(bridge: object | null | undefined, active: boolean): void {
  if (!bridge || typeof bridge !== "object") return
  activeCaptureByBridge.set(bridge, Boolean(active))
}

export function isPacketCaptureActiveForBridge(bridge: object | null | undefined): boolean {
  if (!bridge || typeof bridge !== "object") return false
  return activeCaptureByBridge.get(bridge) === true
}
