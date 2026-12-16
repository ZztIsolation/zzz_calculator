export const HOME_SELECTION_STORAGE_KEY = "zzz-calculator.homeSelection.v1"
export const CURRENT_ACCOUNT_STORAGE_KEY = "zzz-calculator.currentAccount.v1"
export const CURRENT_ACCOUNT_SWITCHING_KEY = "zzz-calculator.currentAccountSwitching.v1"
import { readSafeJson } from "@runtime/storage-guard.js"

let accountSwitchInFlightTarget = ""

export function readJsonStorage(key, fallback) {
    return readSafeJson(key, fallback)
}

export function readExplicitCurrentAccountId() {
    try {
        const value = localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY)
        return value !== null && String(value).trim() ? String(value).trim() : null
    } catch {
        return null
    }
}

export function markAccountSwitchInFlight(targetOwnerId) {
    accountSwitchInFlightTarget = String(targetOwnerId || "switching")
    try {
        localStorage.setItem(CURRENT_ACCOUNT_SWITCHING_KEY, accountSwitchInFlightTarget)
    } catch {
        // In-memory marker still protects same-tab concurrent queues when storage throws.
    }
}

export function clearAccountSwitchInFlight() {
    accountSwitchInFlightTarget = ""
    try {
        localStorage.removeItem(CURRENT_ACCOUNT_SWITCHING_KEY)
    } catch {
        // Ignore cleanup failures in restricted storage modes.
    }
}

export function isAccountSwitchInFlight() {
    if (accountSwitchInFlightTarget) return true
    try {
        return Boolean(localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY))
    } catch {
        return false
    }
}

export function currentAccountId() {
    return localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY) || "default"
}

export function setCurrentAccountId(ownerId) {
    localStorage.setItem(CURRENT_ACCOUNT_STORAGE_KEY, ownerId || "default")
}

export function loadHomeSelection() {
    const activeOwnerId = currentAccountId()
    const value = readJsonStorage(HOME_SELECTION_STORAGE_KEY, null)
    if (!value || typeof value !== "object") {
        return {
            version: 2,
            currentOwnerId: activeOwnerId,
            byOwner: { [activeOwnerId]: { currentAgentId: null, byAgent: {} } },
        }
    }
    if (value.byOwner && typeof value.byOwner === "object") {
        return {
            version: 2,
            currentOwnerId: value.currentOwnerId ?? activeOwnerId,
            byOwner: value.byOwner,
        }
    }
    return {
        version: 2,
        currentOwnerId: "default",
        byOwner: {
            default: {
                currentAgentId: value.currentAgentId ?? null,
                byAgent: value.byAgent && typeof value.byAgent === "object" ? value.byAgent : {},
            },
        },
    }
}

export function saveHomeSelection(selection) {
    readSafeJson(HOME_SELECTION_STORAGE_KEY, null)
    const ownerId = selection.currentOwnerId ?? currentAccountId()
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, JSON.stringify({
        version: 2,
        currentOwnerId: ownerId,
        byOwner: selection.byOwner ?? {
            [ownerId]: {
                currentAgentId: selection.currentAgentId ?? null,
                byAgent: selection.byAgent ?? {},
            },
        },
    }))
}

export function loadCurrentOwnerSelection(ownerId = currentAccountId()) {
    const selection = loadHomeSelection()
    return selection.byOwner?.[ownerId] ?? { currentAgentId: null, byAgent: {} }
}

export function saveCurrentOwnerSelection(ownerSelection, ownerId = currentAccountId()) {
    const selection = loadHomeSelection()
    saveHomeSelection({
        version: 2,
        currentOwnerId: ownerId,
        byOwner: {
            ...(selection.byOwner ?? {}),
            [ownerId]: {
                currentAgentId: ownerSelection.currentAgentId ?? null,
                byAgent: ownerSelection.byAgent ?? {},
            },
        },
    })
}

export function deleteOwnerSelection(ownerId) {
    const selection = loadHomeSelection()
    const byOwner = { ...(selection.byOwner ?? {}) }
    delete byOwner[ownerId]
    saveHomeSelection({
        version: 2,
        currentOwnerId: selection.currentOwnerId === ownerId ? currentAccountId() : selection.currentOwnerId,
        byOwner,
    })
}
