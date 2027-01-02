import { defineAsyncComponent, onBeforeUnmount, ref, watch, type Component } from "vue"
import { useMessage } from "naive-ui"

// 第一次打开后保留弹窗。悬停预取和点击共用一次加载，失败后允许重新打开。
export function useWorkbenchModal<T extends Component>(
  factory: () => Promise<{ default: T }>,
  show = ref(false),
) {
  const message = useMessage()
  const mounted = ref(show.value)
  let pending: Promise<{ default: T }> | undefined
  let disposed = false

  function load() {
    pending ??= factory().catch(error => {
      pending = undefined
      throw error
    })
    return pending
  }

  const component = defineAsyncComponent<T>({
    loader: load,
    onError(_error, _retry, fail) {
      if (!disposed) {
        show.value = false
        mounted.value = false
        message.error("弹窗加载失败，请重试或刷新页面")
      }
      fail()
    },
  })

  watch(show, visible => { if (visible) mounted.value = true })
  onBeforeUnmount(() => { disposed = true })

  function prefetch() {
    void load().catch(() => {})
  }

  return { component, mounted, show, prefetch }
}
