import { ref, watch } from "vue"

export function useCaptureCountdown(active: () => boolean, startedAt: () => number | null | undefined) {
  const nowMs = ref(Date.now())
  watch([active, startedAt], ([visible], _, onCleanup) => {
    if (!visible) return
    nowMs.value = Date.now()
    const interval = setInterval(() => { nowMs.value = Date.now() }, 1000)
    onCleanup(() => clearInterval(interval))
  }, { immediate: true })
  return nowMs
}
