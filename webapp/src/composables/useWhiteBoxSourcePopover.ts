import { computed, onBeforeUnmount, onMounted, ref } from "vue"

export const WHITEBOX_SOURCE_POPOVER_OPEN_DELAY = 150
export const WHITEBOX_SOURCE_POPOVER_CLOSE_DELAY = 240

export interface WhiteBoxSourcePopoverOptions {
  openDelayMs?: number
  canPreview?: (key: string) => boolean
  onRestoreFocus?: (key: string) => void
}

/** 悬停首次延迟、换格即时更新。固定后只响应显式切换和关闭。 */
export function useWhiteBoxSourcePopover(options: WhiteBoxSourcePopoverOptions = {}) {
  const openDelayMs = Math.max(0, Number(options.openDelayMs ?? WHITEBOX_SOURCE_POPOVER_OPEN_DELAY))
  const activeKey = ref<string | null>(null)
  const openedVia = ref<"hover" | "click" | null>(null)
  const pointerInPopover = ref(false)
  let openTimer: number | null = null
  let closeTimer: number | null = null

  const hasOpenPopover = computed(() => activeKey.value !== null)

  function clearOpenTimer() {
    if (openTimer !== null) {
      window.clearTimeout(openTimer)
      openTimer = null
    }
  }

  function clearCloseTimer() {
    if (closeTimer !== null) {
      window.clearTimeout(closeTimer)
      closeTimer = null
    }
  }

  function clear(restoreFocus = false) {
    const pinnedKey = openedVia.value === "click" ? activeKey.value : null
    clearOpenTimer()
    clearCloseTimer()
    pointerInPopover.value = false
    activeKey.value = null
    openedVia.value = null
    if (restoreFocus && pinnedKey !== null) options.onRestoreFocus?.(pinnedKey)
  }

  function isOpen(key: string): boolean {
    return activeKey.value === key
  }

  function openByHover(key: string) {
    // 已有点击固定的弹层时，鼠标划过其他行不劫持切换
    if (openedVia.value === "click") return
    clearCloseTimer()
    clearOpenTimer()
    if (activeKey.value === key) {
      openedVia.value = "hover"
      return
    }
    // 已有悬停弹层时滑向相邻格立即切换；从外部初次进入按防误触延迟打开
    if (activeKey.value !== null || openDelayMs === 0) {
      pointerInPopover.value = false
      activeKey.value = key
      openedVia.value = "hover"
      return
    }
    openTimer = window.setTimeout(() => {
      openTimer = null
      if (openedVia.value === "click" || options.canPreview?.(key) === false) return
      pointerInPopover.value = false
      activeKey.value = key
      openedVia.value = "hover"
    }, openDelayMs)
  }

  function toggleByClick(key: string) {
    clearOpenTimer()
    clearCloseTimer()
    if (activeKey.value === key && openedVia.value === "click") {
      clear(true)
      return
    }
    pointerInPopover.value = false
    activeKey.value = key
    openedVia.value = "click"
  }

  function scheduleClose() {
    clearOpenTimer()
    if (openedVia.value === "click") return
    clearCloseTimer()
    closeTimer = window.setTimeout(() => {
      closeTimer = null
      if (!pointerInPopover.value && openedVia.value !== "click") {
        activeKey.value = null
        openedVia.value = null
      }
    }, WHITEBOX_SOURCE_POPOVER_CLOSE_DELAY)
  }

  function enterPopover() {
    clearCloseTimer()
    pointerInPopover.value = true
  }

  function leavePopover() {
    pointerInPopover.value = false
    scheduleClose()
  }

  function onDocumentKeydown(event: KeyboardEvent) {
    if (event.key !== "Escape") return
    if (activeKey.value === null) {
      clearOpenTimer()
      return
    }
    event.stopPropagation()
    clear(true)
  }

  onMounted(() => {
    window.addEventListener("keydown", onDocumentKeydown, true)
  })

  onBeforeUnmount(() => {
    clearOpenTimer()
    clearCloseTimer()
    window.removeEventListener("keydown", onDocumentKeydown, true)
  })

  return {
    activeKey,
    openedVia,
    hasOpenPopover,
    isOpen,
    openByHover,
    toggleByClick,
    scheduleClose,
    enterPopover,
    leavePopover,
    clear,
  }
}
