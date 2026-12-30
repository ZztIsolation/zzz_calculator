<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue"
import { getActivePinia } from "pinia"
import { NAlert, NButton, NConfigProvider, NMessageProvider } from "naive-ui"
import { storageIssues, exportUnreadableData } from "@runtime/storage-guard.js"
import { sharedExternalSyncConflict, subscribeAppDataSync, type AppDataSyncEvent } from "@runtime/cross-tab-sync"
import { Calculator, Database, Download, HardDrive, Settings2, UserRound, Monitor, Sun, Moon, Star, RefreshCw, Sparkles } from "lucide-vue-next"
import { useRoute, useRouter } from "vue-router"
import { useAccountStore } from "@/stores/account"
import { useAppConfigStore } from "@/stores/app-config"
import { useInventoryStore } from "@/stores/inventory"
import { usePacketCaptureStore } from "@/stores/packet-capture"
import { useTheme } from "@/runtime/theme"
import { useChangelog } from "@/runtime/changelog"
import { RELEASE_NOTES } from "@/data/releaseNotes"
import { reloadWorkbenchModeFromStorage } from "@runtime/workbench-mode"
import { clearRoleTabDraft } from "@runtime/storage-keys.js"
import { clearAllCustomPanelSessionDrafts, clearCustomPanelSessionDraft } from "@runtime/custom-panel-storage"
import PersonalBackupPanel from "@/components/PersonalBackupPanel.vue"
import TopbarAccountMenu from "@/components/TopbarAccountMenu.vue"
import ChangelogModal from "@/components/ChangelogModal.vue"
import ChangelogToast from "@/components/ChangelogToast.vue"

const GameImportModal = Object.assign(
  defineAsyncComponent(() => import("@/components/GameImportModal.vue")),
  { name: "GameImportModal" },
)

const accountStore = useAccountStore()
const appConfigStore = useAppConfigStore()
const packetCaptureStore = usePacketCaptureStore()
const route = useRoute()
const router = useRouter()
const props = defineProps<{ startupError?: string }>()
const maintenanceEnabled = computed(() => appConfigStore.config.maintenanceEnabled)
const enkaImportDisabledNotice = computed(() => route.query.notice === "enka-import-disabled")
const gameImportMounted = ref(false)
watch(
  () => Boolean(appConfigStore.packetCaptureUiEnabled && packetCaptureStore.modalOpen),
  shouldMount => {
    if (shouldMount) gameImportMounted.value = true
  },
  { immediate: true },
)

const inventoryStore = computed(() => (getActivePinia() ? useInventoryStore() : null))
const externalSyncNotice = ref("")
const syncReloading = ref(false)
const syncBannerMessage = computed(() => sharedExternalSyncConflict.value || externalSyncNotice.value)

const GITHUB_REPO_URL = "https://github.com/ZztIsolation/zzz_calculator"
const githubLinkLabel = "开源仓库 · 觉得好用欢迎点颗 Star 支持"

const { preference, naiveTheme, themeOverrides, cyclePreference } = useTheme()
const themeButtonLabel = computed(() => ({
  system: "主题：跟随系统（点击切换为浅色）",
  light: "主题：浅色（点击切换为深色）",
  dark: "主题：深色（点击切换为跟随系统）",
})[preference.value])

const {
  hasUnread: hasUnreadChangelog,
  modalOpen: changelogModalOpen,
  toastEntry: changelogToastEntry,
  modalUnreadIds: changelogModalUnreadIds,
  openChangelogModal,
  closeChangelogModal,
  dismissChangelogToast,
  tryAutoPrompt: tryChangelogAutoPrompt,
} = useChangelog()
const changelogButtonLabel = computed(() => (
  hasUnreadChangelog.value ? "更新日志（有新更新）" : "更新日志"
))

function hasActiveOverlayModal() {
  return typeof document !== "undefined"
    && Boolean(document.querySelector(".n-modal-body-wrapper, .n-drawer-body-content-wrapper"))
}

function checkChangelogAutoPrompt() {
  const blocked = Boolean(
    props.startupError
    || storageIssues.value.length > 0
    || route.path === "/maintenance"
    || (appConfigStore.packetCaptureUiEnabled && packetCaptureStore.modalOpen)
    || hasActiveOverlayModal(),
  )
  tryChangelogAutoPrompt({ blocked })
}

// 主导航的滑块：一个绝对定位的白色块滑到当前链接下面。
// 链接位置只在导航尺寸变化时量一次并缓存，切页时直接取缓存，避免新页面渲染时强制排版。
// 滑动只用 transform（平移 + 横向缩放），交给合成线程播放。
const navRef = ref<HTMLElement | null>(null)
const navIndicator = ref({ left: 0, width: 0, baseWidth: 0, visible: false, animated: false })
const navIndicatorStyle = computed(() => {
  const { left, width, baseWidth } = navIndicator.value
  return {
    width: `${baseWidth}px`,
    transform: `translateX(${left}px) scaleX(${baseWidth > 0 ? width / baseWidth : 1})`,
  }
})
let navResizeObserver: ResizeObserver | null = null
let navLinkBoxes = new Map<string, { left: number; width: number }>()
let unsubscribeAppDataSync: (() => void) | null = null
let syncCheckInFlight = false

function cacheNavLinkBoxes() {
  const links = [...(navRef.value?.querySelectorAll<HTMLAnchorElement>("a[href]") ?? [])]
  navLinkBoxes = new Map(links.map(link => [link.getAttribute("href") ?? "", { left: link.offsetLeft, width: link.offsetWidth }]))
}

function moveNavIndicator(path: string, animate: boolean) {
  const box = navLinkBoxes.get(path)
  if (!box) {
    navIndicator.value = { ...navIndicator.value, visible: false, animated: false }
    return
  }
  const current = navIndicator.value
  const animated = animate && current.visible
  if (animated && current.left === box.left && current.width === box.width) return
  navIndicator.value = {
    left: box.left,
    width: box.width,
    // 动画期间保持原宽度、用缩放过渡；结束后再换成真实宽度。
    baseWidth: animated && current.baseWidth > 0 ? current.baseWidth : box.width,
    visible: true,
    animated,
  }
}

function settleNavIndicator() {
  const current = navIndicator.value
  if (current.baseWidth !== current.width) navIndicator.value = { ...current, baseWidth: current.width, animated: false }
}

function measureNavIndicator(animate: boolean) {
  cacheNavLinkBoxes()
  moveNavIndicator(route.path, animate)
}

function prefersReducedMotion() {
  return typeof window.matchMedia === "function"
    && window.matchMedia("(prefers-reduced-motion: reduce)").matches
}

async function refreshAccountStoreSilently() {
  try {
    if (typeof accountStore.load === "function") {
      await accountStore.load()
    } else if (typeof accountStore.ensureLoaded === "function") {
      await accountStore.ensureLoaded({ force: true })
    }
  } catch {
    // Store error state is presented by account-aware UI.
  }
}

async function syncBuildAndCatalogAfterExternalChange(options: {
  ownerId?: string
  preserveSavedSelection?: boolean
  reinitializeIfMounted?: boolean
} = {}) {
  const pinia = getActivePinia() as any
  if (!pinia) return
  const mountedBuild = pinia._s?.get?.("build") ?? null
  if (!mountedBuild) return
  const mountedCatalog = pinia._s?.get?.("catalog") ?? null
  if (
    options.reinitializeIfMounted !== false
    && mountedCatalog?.catalog
    && mountedCatalog?.meta
    && typeof mountedBuild.initialize === "function"
  ) {
    mountedBuild.initialize(mountedCatalog.catalog, mountedCatalog.meta, {
      ...(options.preserveSavedSelection ? { preserveSavedSelection: true } : {}),
      ownerId: options.ownerId,
    })
  } else {
    mountedBuild.refreshMountedBaselines?.(options.ownerId)
  }
}

let pendingExternalSyncEvent: AppDataSyncEvent | null = null
let pendingMajorExternalReload = false

async function checkExternalSync(event?: AppDataSyncEvent) {
  if (props.startupError) return
  if (syncCheckInFlight) {
    pendingExternalSyncEvent = event ?? pendingExternalSyncEvent ?? {
      kind: "storage-changed",
      sourceTabId: "queued",
      timestamp: Date.now(),
    }
    return
  }
  if (typeof accountStore.readFreshSummaryReadOnly !== "function") return
  syncCheckInFlight = true
  try {
    const pinia = getActivePinia() as any
    const mountedCustomPanel = pinia?._s?.get?.("custom-panel") ?? null
    const hasOpenModal = typeof document !== "undefined"
      && Boolean(document.querySelector(".n-modal-body-wrapper, .n-drawer-body-content-wrapper"))
    const hasCustomDraft = Boolean(mountedCustomPanel && (mountedCustomPanel.isEditing || mountedCustomPanel.dirty))

    if (event?.kind === "workbench-mode-changed") {
      if (!hasOpenModal && !hasCustomDraft && !sharedExternalSyncConflict.value) {
        externalSyncNotice.value = ""
        reloadWorkbenchModeFromStorage()
      } else {
        externalSyncNotice.value = "其他标签页已切换工作台模式，已暂缓自动切换以保护当前草稿。"
      }
      return
    }

    if (event?.kind === "custom-panel-changed") {
      if (mountedCustomPanel && typeof mountedCustomPanel.reloadFromExternalChange === "function") {
        await mountedCustomPanel.reloadFromExternalChange(event.ownerId)
      }
      return
    }

    const fresh = await accountStore.readFreshSummaryReadOnly()
    const freshOwnerId = String(fresh?.currentOwnerId ?? "").trim()
    const currentOwnerId = String(accountStore.currentOwnerId ?? "").trim()
    const ownerChanged = Boolean(freshOwnerId && freshOwnerId !== currentOwnerId)
    const majorExternalChange = event?.kind === "personal-restore" || event?.kind === "browser-cleared"
    const eventOwnerId = String(event?.ownerId ?? "").trim()
    const sameAccountImportCommitted = event?.kind === "import-committed"
      && (!eventOwnerId || !currentOwnerId || eventOwnerId === currentOwnerId)
    if (!ownerChanged && !majorExternalChange && !sameAccountImportCommitted) return

    const hasConflict = Boolean(sharedExternalSyncConflict.value)
    if (majorExternalChange) {
      pendingMajorExternalReload = true
      clearRoleTabDraft()
      clearAllCustomPanelSessionDrafts()
    }
    if (!hasOpenModal && !hasConflict && !hasCustomDraft) {
      externalSyncNotice.value = ""
      if (majorExternalChange) {
        reloadWorkbenchModeFromStorage()
        mountedCustomPanel?.resetMemoryState?.()
      }
      await refreshAccountStoreSilently()
      if (typeof inventoryStore.value?.load === "function") {
        await inventoryStore.value.load()
      }
      const nextOwnerId = String(accountStore.currentOwnerId ?? freshOwnerId ?? "").trim() || undefined
      await syncBuildAndCatalogAfterExternalChange({
        ownerId: nextOwnerId,
        preserveSavedSelection: sameAccountImportCommitted && !ownerChanged,
      })
      accountStore.notifyExternalReload?.()
    } else {
      externalSyncNotice.value = ownerChanged
        ? "其他标签页已切换当前账号，已暂缓自动刷新以保护当前页面草稿。"
        : "其他标签页已更新本地数据，请确认后重新加载最新数据。"
    }
  } catch {
    // Best-effort cross-tab check; active views retain their own error handling.
  } finally {
    syncCheckInFlight = false
    const queued = pendingExternalSyncEvent
    pendingExternalSyncEvent = null
    if (queued) {
      void checkExternalSync(queued)
    }
  }
}

function handleVisibilityChange() {
  if (typeof document !== "undefined" && document.visibilityState === "visible") {
    void checkExternalSync()
  }
}

async function reloadLatestData() {
  if (syncReloading.value) return
  syncReloading.value = true
  try {
    sharedExternalSyncConflict.value = ""
    reloadWorkbenchModeFromStorage()
    const pinia = getActivePinia() as any
    const mountedBuild = pinia?._s?.get?.("build") ?? null
    if (mountedBuild) {
      mountedBuild.clearExternalSyncConflict?.()
    } else if (pinia) {
      const { useBuildStore } = await import("@/stores/build")
      useBuildStore().clearExternalSyncConflict?.()
    }
    const mountedCustomPanel = pinia?._s?.get?.("custom-panel") ?? null
    if (pendingMajorExternalReload) {
      clearAllCustomPanelSessionDrafts()
      pendingMajorExternalReload = false
    } else if (mountedCustomPanel?.ownerId && mountedCustomPanel?.agentId) {
      clearCustomPanelSessionDraft(mountedCustomPanel.ownerId, mountedCustomPanel.agentId)
    }
    mountedCustomPanel?.resetMemoryState?.()
    externalSyncNotice.value = ""
    await refreshAccountStoreSilently()
    if (typeof inventoryStore.value?.load === "function") {
      await inventoryStore.value.load()
    }
    if (pinia) {
      const targetBuild = pinia._s?.get?.("build") ?? null
      const targetCatalog = pinia._s?.get?.("catalog") ?? null
      if (targetBuild && targetCatalog?.catalog && targetCatalog?.meta && typeof targetBuild.initialize === "function") {
        targetBuild.initialize(targetCatalog.catalog, targetCatalog.meta, {
          ownerId: accountStore.currentOwnerId ?? undefined,
        })
      }
    }
    accountStore.notifyExternalReload?.()
  } finally {
    syncReloading.value = false
  }
}

// 点击后先让滑块开始滑动，再挂载新页面；后台标签页没有动画帧时，最多等 50ms。
// 减少动画偏好下没有过渡可播，直接落位，不额外等待切页。
const removeNavGuard = router.beforeEach(async to => {
  if (to.path === route.path || !navLinkBoxes.has(to.path)) return
  const animate = !prefersReducedMotion()
  moveNavIndicator(to.path, animate)
  if (!animate) return
  await Promise.race([
    new Promise(resolve => requestAnimationFrame(() => resolve(null))),
    new Promise(resolve => setTimeout(resolve, 50)),
  ])
})

// 被重定向或取消的导航以最终路由为准。
watch(() => route.path, path => {
  void nextTick(() => moveNavIndicator(path, true))
  packetCaptureStore.closeImportModalIfSafe?.()
})

watch(() => maintenanceEnabled.value, () => {
  void nextTick(() => measureNavIndicator(false))
})

watch(
  [
    () => route.path,
    () => props.startupError,
    () => storageIssues.value.length,
    () => Boolean(appConfigStore.packetCaptureUiEnabled && packetCaptureStore.modalOpen),
  ],
  () => {
    void nextTick(() => checkChangelogAutoPrompt())
  },
)

onMounted(() => {
  void nextTick(() => measureNavIndicator(false))
  if (typeof ResizeObserver !== "undefined" && navRef.value) {
    navResizeObserver = new ResizeObserver(() => measureNavIndicator(false))
    navResizeObserver.observe(navRef.value)
  }
  if (!props.startupError && typeof accountStore.ensureLoaded === "function") {
    void Promise.resolve(accountStore.ensureLoaded()).catch(() => {})
  }
  unsubscribeAppDataSync = subscribeAppDataSync(event => {
    void checkExternalSync(event)
  })
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange)
  }
  checkChangelogAutoPrompt()
})

onBeforeUnmount(() => {
  navResizeObserver?.disconnect()
  removeNavGuard()
  unsubscribeAppDataSync?.()
  unsubscribeAppDataSync = null
  if (typeof document !== "undefined") {
    document.removeEventListener("visibilitychange", handleVisibilityChange)
  }
})
</script>

<template>
  <NConfigProvider :theme="naiveTheme" :theme-overrides="themeOverrides">
    <NMessageProvider>
      <div class="app-shell">
        <header class="app-topbar">
          <div class="brand">
            <img class="brand-mark" src="/zzz-mark.svg" alt="">
            <span>ZZZ Calculator</span>
          </div>
          <nav ref="navRef" class="nav" :class="{ 'nav--has-indicator': navIndicator.visible }" aria-label="主导航">
            <span
              class="nav-indicator"
              :class="{ 'is-visible': navIndicator.visible, 'is-animated': navIndicator.animated }"
              :style="navIndicatorStyle"
              aria-hidden="true"
              @transitionend="settleNavIndicator"
            ></span>
            <RouterLink to="/">
              <Calculator :size="16" />
              <span>计算</span>
            </RouterLink>
            <RouterLink to="/discs">
              <Database :size="16" />
              <span>驱动盘</span>
            </RouterLink>
            <RouterLink to="/accounts">
              <UserRound :size="16" />
              <span>账号</span>
            </RouterLink>
            <RouterLink to="/import">
              <Download :size="16" />
              <span>展柜</span>
            </RouterLink>
            <RouterLink to="/settings">
              <HardDrive :size="16" />
              <span>设置</span>
            </RouterLink>
            <RouterLink v-if="maintenanceEnabled" to="/maintenance">
              <Settings2 :size="16" />
              <span>维护</span>
            </RouterLink>
          </nav>
          <div class="topbar-actions">
            <a
              class="github-star-link"
              data-testid="github-star-link"
              :href="GITHUB_REPO_URL"
              target="_blank"
              rel="noopener noreferrer"
              :title="githubLinkLabel"
              :aria-label="githubLinkLabel"
            >
              <svg class="github-star-link__mark" viewBox="0 0 16 16" width="15" height="15" fill="currentColor" aria-hidden="true">
                <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z" />
              </svg>
              <span class="github-star-link__label">
                <Star class="github-star-link__star" :size="13" aria-hidden="true" />
                <span>Star</span>
              </span>
            </a>
            <button
              type="button"
              class="theme-toggle"
              data-testid="theme-toggle"
              :title="themeButtonLabel"
              :aria-label="themeButtonLabel"
              @click="cyclePreference"
            >
              <Monitor v-if="preference === 'system'" :size="16" aria-hidden="true" />
              <Sun v-else-if="preference === 'light'" :size="16" aria-hidden="true" />
              <Moon v-else :size="16" aria-hidden="true" />
            </button>
            <button
              type="button"
              class="changelog-toggle"
              data-testid="changelog-toggle"
              :title="changelogButtonLabel"
              :aria-label="changelogButtonLabel"
              @click="openChangelogModal"
            >
              <Sparkles :size="16" aria-hidden="true" />
              <span v-if="hasUnreadChangelog" class="changelog-unread-dot" data-testid="changelog-unread-dot" aria-hidden="true" />
            </button>
            <TopbarAccountMenu />
          </div>
        </header>
        <main class="app-main" :class="{ 'app-main--workbench': route.path === '/' }">
          <NAlert v-if="storageIssues.length" type="error" title="本地数据读取失败，原始内容已保留">
            已阻止相关数据保存。请先下载原始内容，再使用备份恢复；不要清空浏览器数据。
            <NButton @click="exportUnreadableData">导出原始内容</NButton>
          </NAlert>
          <NAlert v-if="props.startupError" type="error" :title="props.startupError" />
          <PersonalBackupPanel v-if="props.startupError" rescue-mode />
          <div
            v-if="!props.startupError && syncBannerMessage"
            class="cross-tab-sync-banner"
            role="status"
            data-testid="cross-tab-sync-banner"
          >
            <span class="cross-tab-sync-banner__text">{{ syncBannerMessage }}</span>
            <NButton
              size="small"
              secondary
              :loading="syncReloading"
              data-testid="cross-tab-sync-reload"
              @click="reloadLatestData"
            >
              <template #icon><RefreshCw :size="14" /></template>
              重新加载最新数据
            </NButton>
          </div>
          <NAlert v-if="enkaImportDisabledNotice" type="warning" title="展柜数据导入当前未启用。" />
          <RouterView v-if="!props.startupError" v-slot="{ Component }">
            <KeepAlive include="DiscsView" :max="1">
              <component :is="Component" :key="route.name === 'discs' ? `discs:${accountStore.currentOwnerId}` : route.name" />
            </KeepAlive>
          </RouterView>
        </main>
        <footer class="site-footer">
          <div class="site-footer__inner">
            <a
              href="https://beian.miit.gov.cn/"
              target="_blank"
              rel="noopener noreferrer"
            >浙ICP备2026054969号-1</a>
            <span class="site-footer__sep" aria-hidden="true">·</span>
            <button
              type="button"
              class="site-footer__link-button"
              data-testid="footer-changelog-trigger"
              @click="openChangelogModal"
            >更新日志</button>
          </div>
        </footer>
      </div>
      <GameImportModal
        v-if="appConfigStore.packetCaptureUiEnabled && (gameImportMounted || packetCaptureStore.modalOpen)"
        :show="packetCaptureStore.modalOpen"
        :initial-tab="packetCaptureStore.modalInitialTab"
        :initial-scope="packetCaptureStore.modalInitialScope"
        @update:show="packetCaptureStore.setModalOpen($event)"
      />
      <ChangelogToast
        :entry="changelogModalOpen ? null : changelogToastEntry"
        @view="openChangelogModal"
        @dismiss="dismissChangelogToast"
      />
      <ChangelogModal
        :show="changelogModalOpen"
        :entries="RELEASE_NOTES"
        :unread-ids="changelogModalUnreadIds"
        @update:show="value => { if (!value) closeChangelogModal() }"
      />
    </NMessageProvider>
  </NConfigProvider>
</template>

<style scoped>
.cross-tab-sync-banner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 10px 14px;
  margin-bottom: 12px;
  padding: 9px 14px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius);
  background: var(--app-amber-soft);
  color: var(--app-text);
  font-size: 13px;
  line-height: 1.45;
}

.cross-tab-sync-banner__text {
  min-width: 0;
  flex: 1 1 260px;
}
</style>
