import { computed, onBeforeUnmount, onMounted, ref } from "vue"

export const WHITEBOX_SOURCE_POPOVER_OPEN_DELAY = 150
export const WHITEBOX_SOURCE_POPOVER_CLOSE_DELAY = 240

export interface WhiteBoxSourcePopoverOptions {
  openDelayMs?: number
}

/**
 * 统一管理白盒来源弹层的 hover / click / focus / Escape 状态机：
 * - 首次悬停支持防误触延迟（默认 150ms），悬停已展开时滑向相邻乘区零延迟切换；
 * - 移动端/点击支持首次打开、再次点击关闭；
 * - 桌面端点击固定某行后，指针掠过其他行不会劫持切换，但点击另一行直接无缝切换固定；
 * - 任意来源弹层打开时按 Escape 仅关闭弹层，不穿透关闭外层弹窗；
 * - 点击固定态下若键盘 Tab 将焦点移到另一控件，自动收起避免残留孤立弹层。
 */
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

  function clear() {
    clearOpenTimer()
    clearCloseTimer()
    pointerInPopover.value = false
    activeKey.value = null
    openedVia.value = null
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
      if (openedVia.value === "click") return
      pointerInPopover.value = false
      activeKey.value = key
      openedVia.value = "hover"
    }, openDelayMs)
  }

  function toggleByClick(key: string) {
    clearOpenTimer()
    clearCloseTimer()
    if (activeKey.value === key && openedVia.value === "click") {
      clear()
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

  function handleTriggerBlur(key: string, relatedTarget: EventTarget | null) {
    if (activeKey.value !== key) return
    if (openedVia.value === "click") {
      // 键盘 Tab 移动到页面上的其他可聚焦控件时关闭孤立弹层；鼠标点到非聚焦弹层内容时 relatedTarget 为 null，保持打开
      if (relatedTarget instanceof Element) {
        clear()
      }
      return
    }
    scheduleClose()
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
    if (event.key !== "Escape" || activeKey.value === null) return
    event.stopPropagation()
    clear()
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
    handleTriggerBlur,
    enterPopover,
    leavePopover,
    clear,
  }
}
