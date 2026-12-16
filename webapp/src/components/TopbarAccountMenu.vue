<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from "vue"
import { getActivePinia } from "pinia"
import { NAlert, NButton, NInput, NModal } from "naive-ui"
import { Check, ChevronDown, Lock, Plus, RefreshCw, Users } from "lucide-vue-next"
import { useRouter } from "vue-router"
import { useAccountStore } from "@/stores/account"
import { useInventoryStore } from "@/stores/inventory"
import { usePacketCaptureStore } from "@/stores/packet-capture"

const accountStore = useAccountStore()
const router = useRouter()

const rootRef = ref<HTMLElement | null>(null)
const triggerRef = ref<HTMLButtonElement | null>(null)
const createInputRef = ref<any>(null)

const menuOpen = ref(false)
const menuError = ref("")
const showCreateModal = ref(false)
const labelDraft = ref("")
const createError = ref("")
const creatingAccount = ref(false)

const inventoryStore = computed(() => (getActivePinia() ? useInventoryStore() : null))
const packetCaptureStore = computed(() => {
  try {
    return usePacketCaptureStore()
  } catch {
    return null
  }
})

const isLoadError = computed(() => accountStore.loadState === "error")
const currentOwnerLabel = computed(() => accountStore.currentOwnerLabel)
const hasCurrentOwnerLabel = computed(() => !isLoadError.value && Boolean(currentOwnerLabel.value))

const accountChipText = computed(() => {
  if (isLoadError.value) return "账号加载失败"
  if (currentOwnerLabel.value) return `账号 / ${currentOwnerLabel.value}`
  return "账号加载中"
})

const triggerTitle = computed(() => {
  if (isLoadError.value) return "账号加载失败，点击查看详情或重试"
  if (currentOwnerLabel.value) return `当前账号：${currentOwnerLabel.value}，点击切换或管理账号`
  return "账号加载中"
})

const triggerAriaLabel = computed(() => triggerTitle.value)

const switchLockedByTask = computed(() => {
  const inventory = inventoryStore.value
  const ocrBusy = Boolean(
    inventory?.scanIsActive
    || inventory?.scanPreparing
    || inventory?.scanStatus === "review"
    || inventory?.importApplying,
  )
  const capture = packetCaptureStore.value
  const captureStatus = String(capture?.status ?? "")
  const captureBusy = Boolean(
    capture?.isActive
    || ["ensuring", "starting", "waiting_login", "capturing", "live", "preview", "importing"].includes(captureStatus),
  )
  return ocrBusy || captureBusy
})

function closeMenu(options: { restoreFocus?: boolean } = {}) {
  if (!menuOpen.value) return
  menuOpen.value = false
  if (options.restoreFocus) {
    void nextTick(() => triggerRef.value?.focus())
  }
}

function toggleMenu() {
  if (menuOpen.value) {
    closeMenu()
    return
  }
  menuError.value = ""
  menuOpen.value = true
}

function handleDocumentPointerDown(event: Event) {
  if (!menuOpen.value) return
  const target = event.target as Node | null
  if (target && rootRef.value?.contains(target)) return
  closeMenu()
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (!menuOpen.value) return
  if (event.key === "Escape") {
    event.preventDefault()
    closeMenu({ restoreFocus: true })
  }
}

watch(menuOpen, open => {
  if (typeof document === "undefined") return
  if (open) {
    document.addEventListener("pointerdown", handleDocumentPointerDown)
    document.addEventListener("keydown", handleDocumentKeydown)
  } else {
    document.removeEventListener("pointerdown", handleDocumentPointerDown)
    document.removeEventListener("keydown", handleDocumentKeydown)
  }
})

onBeforeUnmount(() => {
  if (typeof document === "undefined") return
  document.removeEventListener("pointerdown", handleDocumentPointerDown)
  document.removeEventListener("keydown", handleDocumentKeydown)
})

async function retryLoad() {
  menuError.value = ""
  try {
    if (typeof accountStore.load === "function") {
      await accountStore.load()
    } else if (typeof accountStore.ensureLoaded === "function") {
      await accountStore.ensureLoaded({ force: true })
    }
  } catch {
    // Store error state renders inside the popover.
  }
}

async function performSafeSwitch(ownerId: string) {
  let build: any = null
  if (getActivePinia()) {
    const [{ useBuildStore }, { useOptimizerStore }] = await Promise.all([
      import("@/stores/build"),
      import("@/stores/optimizer"),
    ])
    const optimizer = useOptimizerStore()
    if (optimizer?.isBusy) {
      optimizer.cancel()
    }
    build = useBuildStore()
  }
  await accountStore.switchTo(ownerId, {
    beforeSwitch: async () => {
      await build?.prepareForAccountSwitch()
    },
    onSwitchFailed: () => build?.resumeAfterFailedAccountSwitch(),
  })
}

async function handleSwitch(ownerId: string) {
  if (ownerId === accountStore.currentOwnerId) {
    closeMenu()
    return
  }
  if (switchLockedByTask.value || accountStore.operation) return
  menuError.value = ""
  try {
    await performSafeSwitch(ownerId)
    closeMenu()
  } catch (error) {
    menuError.value = error instanceof Error ? error.message : String(error)
  }
}

function focusCreateInput() {
  const target = createInputRef.value
  if (!target) return
  if (typeof target.focus === "function") target.focus()
  if (typeof target.select === "function") target.select()
  const el = target.$el?.querySelector?.("input") as HTMLInputElement | null
  if (el) {
    el.focus()
    el.select()
  }
}

function openCreateModal() {
  closeMenu()
  createError.value = ""
  accountStore.operationError = ""
  labelDraft.value = "新账号"
  showCreateModal.value = true
  void nextTick(() => focusCreateInput())
}

async function saveCreateAccount() {
  if (creatingAccount.value || accountStore.operation) return
  const label = labelDraft.value.trim() || "新账号"
  createError.value = ""
  menuError.value = ""
  const previousIds = new Set((accountStore.owners ?? []).map((owner: any) => owner.id))
  creatingAccount.value = true
  let createdId = ""
  try {
    try {
      await accountStore.create(label)
      const owners = accountStore.owners ?? []
      const created = owners.find((owner: any) => !previousIds.has(owner.id))
        ?? (owners.length > previousIds.size ? owners[owners.length - 1] : null)
      createdId = String(created?.id ?? "")
    } catch (error) {
      createError.value = error instanceof Error ? error.message : String(error)
      return
    }
    if (createdId && createdId !== accountStore.currentOwnerId && !switchLockedByTask.value) {
      try {
        await performSafeSwitch(createdId)
      } catch (error) {
        showCreateModal.value = false
        const detail = error instanceof Error ? error.message : String(error)
        menuError.value = `账号已创建，但切换失败：${detail}`
        menuOpen.value = true
        return
      }
    }
    showCreateModal.value = false
  } finally {
    creatingAccount.value = false
  }
}

function goManageAccounts() {
  closeMenu()
  void router?.push?.("/accounts")
}
</script>

<template>
  <div ref="rootRef" class="topbar-account-menu">
    <button
      ref="triggerRef"
      type="button"
      class="account-chip"
      :class="{ 'is-error': isLoadError }"
      data-testid="topbar-account-trigger"
      :aria-expanded="menuOpen"
      aria-haspopup="menu"
      :title="triggerTitle"
      :aria-label="triggerAriaLabel"
      @click="toggleMenu"
    >
      <span class="account-chip__label" aria-live="polite">{{ accountChipText }}</span>
      <ChevronDown
        v-if="hasCurrentOwnerLabel"
        class="account-chip__chevron"
        :class="{ 'is-open': menuOpen }"
        :size="14"
        aria-hidden="true"
      />
    </button>

    <div
      v-if="menuOpen"
      class="account-menu-popover"
      role="menu"
      data-testid="topbar-account-menu"
      aria-label="账号快捷菜单"
    >
      <template v-if="isLoadError">
        <div class="account-menu-header">账号加载失败</div>
        <p class="account-menu-error-detail">{{ accountStore.error || "本地账号信息暂时无法读取" }}</p>
        <div class="account-menu-retry">
          <NButton
            size="small"
            secondary
            data-testid="topbar-account-retry"
            @click="retryLoad"
          >
            <template #icon><RefreshCw :size="14" /></template>
            重试加载
          </NButton>
        </div>
      </template>

      <template v-else>
        <div class="account-menu-header">切换账号</div>

        <div
          v-if="switchLockedByTask"
          class="account-menu-lock"
          data-testid="topbar-account-lock-notice"
        >
          <Lock :size="13" aria-hidden="true" />
          <span>扫描或抓包进行中，暂不可切换</span>
        </div>

        <div
          v-if="menuError || accountStore.operationError"
          class="account-menu-error"
          role="alert"
        >
          {{ menuError || accountStore.operationError }}
        </div>

        <div v-if="accountStore.loadState === 'loading' || accountStore.loadState === 'idle'" class="account-menu-empty">
          正在加载账号…
        </div>

        <div v-else-if="accountStore.owners.length" class="account-menu-list">
          <button
            v-for="owner in accountStore.owners"
            :key="owner.id"
            type="button"
            role="menuitemradio"
            class="account-menu-item"
            :class="{ 'is-current': owner.id === accountStore.currentOwnerId }"
            :aria-checked="owner.id === accountStore.currentOwnerId"
            :disabled="switchLockedByTask || Boolean(accountStore.operation)"
            :data-testid="`topbar-account-option-${owner.id}`"
            @click="handleSwitch(owner.id)"
          >
            <span class="account-menu-item__main">
              <span class="account-menu-item__name" :title="owner.label">{{ owner.label }}</span>
              <span class="account-menu-item__meta num">{{ owner.driveDiscCount ?? 0 }} 张盘</span>
            </span>
            <Check
              v-if="owner.id === accountStore.currentOwnerId"
              class="account-menu-item__check"
              :size="15"
              aria-hidden="true"
            />
          </button>
        </div>

        <div v-else class="account-menu-empty">暂无账号</div>

        <div class="account-menu-divider" role="separator"></div>

        <div class="account-menu-actions">
          <button
            type="button"
            role="menuitem"
            class="account-menu-action"
            data-testid="topbar-account-create"
            :disabled="Boolean(accountStore.operation) || accountStore.loadState !== 'ready'"
            @click="openCreateModal"
          >
            <Plus :size="15" aria-hidden="true" />
            <span>新建账号…</span>
          </button>
          <button
            type="button"
            role="menuitem"
            class="account-menu-action"
            data-testid="topbar-account-manage"
            @click="goManageAccounts"
          >
            <Users :size="15" aria-hidden="true" />
            <span>管理全部账号</span>
          </button>
        </div>
      </template>
    </div>

    <NModal
      v-model:show="showCreateModal"
      preset="card"
      class="calculation-modal"
      style="width: min(440px, calc(100vw - 24px)); max-width: 440px"
      :closable="!creatingAccount && !accountStore.operation"
      :mask-closable="!creatingAccount && !accountStore.operation"
      :close-on-esc="!creatingAccount && !accountStore.operation"
      title="新建账号"
    >
      <div class="section-band calculation-modal-body">
        <NAlert v-if="createError" type="error">{{ createError }}</NAlert>
        <NInput
          ref="createInputRef"
          v-model:value="labelDraft"
          :disabled="creatingAccount || Boolean(accountStore.operation)"
          placeholder="账号名称"
          @keyup.enter="saveCreateAccount"
        />
      </div>
      <template #footer>
        <div class="drawer-footer calculation-modal-footer">
          <NButton :disabled="creatingAccount || Boolean(accountStore.operation)" @click="showCreateModal = false">取消</NButton>
          <NButton
            type="primary"
            :loading="creatingAccount || Boolean(accountStore.operation)"
            :disabled="creatingAccount || Boolean(accountStore.operation)"
            data-testid="topbar-create-confirm-btn"
            @click="saveCreateAccount"
          >
            {{ switchLockedByTask ? "创建账号" : "保存并切换" }}
          </NButton>
        </div>
      </template>
    </NModal>
  </div>
</template>

<style scoped>
.topbar-account-menu {
  position: relative;
  display: inline-flex;
  align-items: center;
  min-width: 0;
}

.account-chip__chevron {
  flex: 0 0 auto;
  color: var(--app-muted);
  transition: transform 0.16s ease;
}

.account-chip__chevron.is-open {
  transform: rotate(180deg);
}

.account-menu-popover {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  z-index: 40;
  width: 268px;
  max-width: calc(100vw - 24px);
  padding: 6px;
  border: 1px solid var(--app-border-strong);
  border-radius: var(--app-radius);
  background: var(--app-panel);
  box-shadow: var(--app-shadow);
}

.account-menu-header {
  padding: 6px 8px 4px;
  color: var(--app-muted);
  font-size: 12px;
  font-weight: 600;
}

.account-menu-lock {
  display: flex;
  align-items: center;
  gap: 6px;
  margin: 4px 4px 6px;
  padding: 7px 9px;
  border: 1px solid var(--app-amber-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-amber-soft);
  color: var(--app-amber-strong);
  font-size: 12px;
  line-height: 1.4;
}

.account-menu-lock svg {
  flex: 0 0 auto;
}

.account-menu-error {
  margin: 4px 4px 6px;
  padding: 7px 9px;
  border: 1px solid var(--app-red-line);
  border-radius: var(--app-radius-sm);
  background: var(--app-red-soft);
  color: var(--app-red-strong);
  font-size: 12px;
  line-height: 1.4;
}

.account-menu-error-detail {
  margin: 4px 8px 10px;
  color: var(--app-text-secondary);
  font-size: 12.5px;
  line-height: 1.45;
  overflow-wrap: anywhere;
}

.account-menu-retry {
  padding: 0 8px 6px;
}

.account-menu-list {
  display: grid;
  gap: 2px;
  max-height: min(260px, 45dvh);
  overflow-y: auto;
}

.account-menu-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: var(--app-radius-sm);
  background: transparent;
  color: var(--app-text);
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease, border-color 0.14s ease;
}

.account-menu-item:hover:not(:disabled) {
  background: var(--app-panel-muted);
}

.account-menu-item:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: -1px;
}

.account-menu-item.is-current {
  border-color: var(--app-accent-surface-border);
  background: var(--app-accent-surface);
}

.account-menu-item:disabled {
  opacity: 0.56;
  cursor: not-allowed;
}

.account-menu-item__main {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 8px;
  min-width: 0;
  flex: 1 1 auto;
}

.account-menu-item__name {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 13.5px;
  font-weight: 600;
}

.account-menu-item__meta {
  flex: 0 0 auto;
  color: var(--app-muted);
  font-size: 12px;
}

.account-menu-item__check {
  flex: 0 0 auto;
  color: var(--app-blue-strong);
}

.account-menu-empty {
  padding: 10px 8px;
  color: var(--app-muted);
  font-size: 12.5px;
}

.account-menu-divider {
  height: 1px;
  margin: 6px 4px;
  background: var(--app-border);
}

.account-menu-actions {
  display: grid;
  gap: 2px;
}

.account-menu-action {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 8px 10px;
  border: 0;
  border-radius: var(--app-radius-sm);
  background: transparent;
  color: var(--app-text-secondary);
  font-size: 13px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.14s ease, color 0.14s ease;
}

.account-menu-action:hover:not(:disabled) {
  background: var(--app-panel-muted);
  color: var(--app-text);
}

.account-menu-action:focus-visible {
  outline: var(--app-focus-ring);
  outline-offset: -1px;
}

.account-menu-action:disabled {
  opacity: 0.52;
  cursor: not-allowed;
}

@media (prefers-reduced-motion: reduce) {
  .account-chip__chevron,
  .account-menu-item,
  .account-menu-action {
    transition: none;
  }
}
</style>
