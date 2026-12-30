export const FALLBACK_STORAGE_KEY = "zzz-calculator.userStore.v1"
export const CURRENT_ACCOUNT_SWITCHING_KEY = "zzz-calculator.currentAccountSwitching.v1"
export const CUSTOM_PANEL_INVALIDATION_EPOCH_KEY = "zzz-calculator.webapp.custom-panel-epoch.v1"
export const CHANGELOG_STATE_STORAGE_KEY = "zzz-calculator.changelog.state.v1"

export const ROLE_TAB_DRAFT = "zzz_maintenance_tab_draft_v1"

export function clearRoleTabDraft() {
    try { sessionStorage.removeItem(ROLE_TAB_DRAFT) } catch { /* Optional session storage. */ }
}

const prefixes = ["zzz-calculator.", "zzz_maintenance_vue_draft_", "zzz_maintenance_agent_draft_"]
// Old backups may include these leases. Never restore them as live state.
export const legacyTransientKeys = Object.freeze([
    CURRENT_ACCOUNT_SWITCHING_KEY,
    "zzz-calculator.webapp.packet-capture.active-owner.v1",
    "zzz-calculator.packetCapture.activeOwner.v1",
])
const localOnly = new Set([
    CUSTOM_PANEL_INVALIDATION_EPOCH_KEY,
    CHANGELOG_STATE_STORAGE_KEY,
    "zzz-calculator.scanner.last-storage-root.v1",
    "zzz-calculator.helper.ever-connected.v1",
])

export function storageKeyKind(key) {
    if (key === FALLBACK_STORAGE_KEY) return "inventory"
    if (legacyTransientKeys.includes(key)) return "transient"
    if (localOnly.has(key)) return "local"
    if (typeof key === "string" && prefixes.some(prefix => key.startsWith(prefix))) return "setting"
    return "unrelated"
}

export function isAppStorageKey(key) {
    const kind = storageKeyKind(key)
    return kind === "inventory" || kind === "setting"
}

export function isClearableStorageKey(key) {
    return key === ROLE_TAB_DRAFT || storageKeyKind(key) !== "unrelated"
}
