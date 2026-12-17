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
