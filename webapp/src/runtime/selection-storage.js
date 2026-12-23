import { CURRENT_ACCOUNT_SWITCHING_KEY } from "./storage-keys.js"
export const HOME_SELECTION_STORAGE_KEY = "zzz-calculator.homeSelection.v1"
export const CURRENT_ACCOUNT_STORAGE_KEY = "zzz-calculator.currentAccount.v1"
export { CURRENT_ACCOUNT_SWITCHING_KEY }
const ACCOUNT_SWITCH_IN_FLIGHT_TTL_MS = 15_000
import { readSafeJson } from "@runtime/storage-guard.js"

let accountSwitchInFlightTarget = ""
let accountSwitchInFlightAt = 0

function removeAccountSwitchingKeyQuietly() {
    try {
        localStorage.removeItem(CURRENT_ACCOUNT_SWITCHING_KEY)
    } catch {
        // Ignore cleanup failures in restricted storage modes.
    }
}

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
    const normalizedTarget = String(targetOwnerId || "switching")
    accountSwitchInFlightTarget = normalizedTarget
    accountSwitchInFlightAt = Date.now()
    try {
        localStorage.setItem(
            CURRENT_ACCOUNT_SWITCHING_KEY,
            JSON.stringify({ targetOwnerId: normalizedTarget, at: accountSwitchInFlightAt }),
        )
    } catch {
        // In-memory marker still protects same-tab concurrent queues when storage throws.
    }
}

export function clearAccountSwitchInFlight() {
    accountSwitchInFlightTarget = ""
    accountSwitchInFlightAt = 0
    removeAccountSwitchingKeyQuietly()
}

let selectionNeedsRepair = false

export function synchronizeAccountSelection(ownerId) {
    selectionNeedsRepair = true
    const id = String(ownerId ?? "").trim()
    if (!id) throw new Error("账号数据缺少当前账号。")
    if (localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY) !== id) {
        localStorage.setItem(CURRENT_ACCOUNT_STORAGE_KEY, id)
        if (localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY) !== id) throw new Error("当前账号未同步，请重新加载。")
    }
    selectionNeedsRepair = false
}

export function accountSelectionNeedsRepair() {
    return selectionNeedsRepair
}

export function clearAccountSelectionRepair() {
    selectionNeedsRepair = false
}

// Call under the inventory lock, after reading the persisted owner. Recovery and
// account selection repair must remain possible when a previous switch failed.
export function assertAccountSelectionReady(currentOwnerId, expectedOwnerId) {
    const selected = localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY)
    if (selectionNeedsRepair || (selected && selected !== currentOwnerId)
        || (expectedOwnerId && expectedOwnerId !== currentOwnerId)) {
        throw new Error("当前账号已变化或尚未同步，请重新加载后再保存。")
    }
}

export function isAccountSwitchInFlight() {
    const now = Date.now()
    if (accountSwitchInFlightTarget) {
        if (Number.isFinite(accountSwitchInFlightAt) && now - accountSwitchInFlightAt <= ACCOUNT_SWITCH_IN_FLIGHT_TTL_MS) {
            return true
        }
        accountSwitchInFlightTarget = ""
        accountSwitchInFlightAt = 0
        removeAccountSwitchingKeyQuietly()
        return false
    }
    try {
        const raw = localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY)
        if (!raw) return false
        let parsed
        try {
            parsed = JSON.parse(raw)
        } catch {
            removeAccountSwitchingKeyQuietly()
            return false
        }
        if (
            !parsed
            || typeof parsed !== "object"
            || Array.isArray(parsed)
            || typeof parsed.at !== "number"
            || !Number.isFinite(parsed.at)
        ) {
            removeAccountSwitchingKeyQuietly()
            return false
        }
        if (now - parsed.at > ACCOUNT_SWITCH_IN_FLIGHT_TTL_MS) {
            removeAccountSwitchingKeyQuietly()
            return false
        }
        return true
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
            ...value,
            version: 2,
            currentOwnerId: value.currentOwnerId ?? activeOwnerId,
            byOwner: value.byOwner,
        }
    }
    const { byAgent, currentAgentId, ...extensions } = value
    return {
        ...extensions,
        version: 2,
        currentOwnerId: "default",
        byOwner: {
            default: {
                currentAgentId: currentAgentId ?? null,
                byAgent: byAgent && typeof byAgent === "object" ? byAgent : {},
            },
        },
    }
}

export function saveHomeSelection(selection) {
    readSafeJson(HOME_SELECTION_STORAGE_KEY, null)
    const ownerId = selection.currentOwnerId ?? currentAccountId()
    const { byAgent, currentAgentId, ...extensions } = selection
    localStorage.setItem(HOME_SELECTION_STORAGE_KEY, JSON.stringify({
        ...extensions,
        version: 2,
        currentOwnerId: ownerId,
        byOwner: selection.byOwner ?? {
            [ownerId]: {
                currentAgentId: currentAgentId ?? null,
                byAgent: byAgent ?? {},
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
