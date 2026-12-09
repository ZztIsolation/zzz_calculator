import { computed, onBeforeUnmount, onMounted, ref } from "vue"

export const WHITEBOX_SOURCE_POPOVER_CLOSE_DELAY = 240

/**
 * 统一管理白盒来源弹层的 hover / click / focus / Escape 状态机：
 * - 移动端/点击支持首次打开、再次点击关闭；
 * - 桌面端点击固定某行后，指针掠过其他行不会劫持切换；
 * - 任意来源弹层打开时按 Escape 仅关闭弹层，不穿透关闭外层详情弹窗；
 * - 点击固定态下若键盘 Tab 将焦点移到另一控件，自动收起避免残留孤立弹层。
 */
export function useWhiteBoxSourcePopover() {
  const activeKey = ref<string | null>(null)
  const openedVia = ref<"hover" | "click" | null>(null)
  const pointerInPopover = ref(false)
  let closeTimer: number | null = null

  const hasOpenPopover = computed(() => activeKey.value !== null)

  function clearCloseTimer() {
    if (closeTimer !== null) {
      window.clearTimeout(closeTimer)
      closeTimer = null
    }
  }

  function clear() {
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
    if (activeKey.value !== key) pointerInPopover.value = false
    activeKey.value = key
    openedVia.value = "hover"
  }

  function toggleByClick(key: string) {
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
