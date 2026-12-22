function isVisibleNaiveOverlay(el: Element): boolean {
  let current: Element | null = el
  while (current && current !== document.body && current !== document.documentElement) {
    if (current instanceof HTMLElement) {
      if (current.hidden || current.style.display === "none" || current.style.visibility === "hidden") {
        return false
      }
    }
    const className = typeof current.className === "string" ? current.className : ""
    if (/(?:^|\s)\S*-leave-(?:active|to)(?:\s|$)/.test(className)) {
      return false
    }
    if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
      const style = window.getComputedStyle(current)
      if (style.display === "none" || style.visibility === "hidden") {
        return false
      }
    }
    current = current.parentElement
  }
  return true
}

export function hasOpenNaiveDropdown(): boolean {
  if (typeof document === "undefined") return false
  const activeEl = document.activeElement
  if (activeEl instanceof Element && activeEl.closest(".n-base-selection--active")) {
    return true
  }
  const overlays = document.body.querySelectorAll(".n-select-menu, .n-base-select-menu, .n-popover:not(.n-tooltip)")
  for (const overlay of overlays) {
    if (isVisibleNaiveOverlay(overlay)) {
      return true
    }
  }
  return false
}

export function listenForTeamMenuEvents(
  handlePointerDown: (event: PointerEvent) => void,
  handleKeydown: (event: KeyboardEvent) => void,
  handleViewportChange: (event: Event) => void,
) {
  window.addEventListener("pointerdown", handlePointerDown, true)
  window.addEventListener("keydown", handleKeydown, true)
  window.addEventListener("resize", handleViewportChange, { passive: true })
  window.addEventListener("scroll", handleViewportChange, true)
  return () => {
    window.removeEventListener("pointerdown", handlePointerDown, true)
    window.removeEventListener("keydown", handleKeydown, true)
    window.removeEventListener("resize", handleViewportChange)
    window.removeEventListener("scroll", handleViewportChange, true)
  }
}
