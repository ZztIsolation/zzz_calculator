import { FALLBACK_STORAGE_KEY, isClearableStorageKey } from "./storage-keys.js"
import { readSafeJson } from "@runtime/storage-guard.js"
import {
    accountSummary as summarizeAccounts,
    buildScannerImportPlan,
    clearOwnerInventory,
    createAccount as createInventoryAccount,
    deleteAccount as deleteInventoryAccount,
    deleteDriveDisc,
    deleteDriveDiscLoadout as deleteInventoryLoadout,
    driveDiscContentFingerprint,
    driveDiscIdentityFingerprint,
    createDriveDiscExport,
    migrateDriveDiscSetAliases,
    migrateDriveDiscStatUnits,
    normalizeInventoryStore,
    ownerScopedStore,
    resetDriveDiscRestrictions as resetInventoryDriveDiscRestrictions,
    setDriveDiscExclusions as setInventoryDriveDiscExclusions,
    setDriveDiscReservations as setInventoryDriveDiscReservations,
    switchAccount as switchInventoryAccount,
    updateAccount as updateInventoryAccount,
    upsertDriveDisc,
    upsertDriveDiscLoadout as upsertInventoryLoadout,
} from "@core/inventory-model.js"
import { withDriveDiscImportOwnerLock } from "@runtime/drive-disc-import-lock"
import {
    cleanupDeletedOwnerCustomPanelsUnlocked,
    notifyCustomPanelBrowserDataCleared,
} from "@runtime/custom-panel-storage"
import {
    assertAccountSelectionReady,
    synchronizeAccountSelection,
    accountSelectionNeedsRepair,
    clearAccountSelectionRepair,
    CURRENT_ACCOUNT_STORAGE_KEY,
    clearAccountSwitchInFlight,
    isAccountSwitchInFlight,
    markAccountSwitchInFlight,
} from "@runtime/selection-storage.js"

export { driveDiscContentFingerprint, driveDiscIdentityFingerprint, ownerScopedStore }

export const DRIVE_DISC_STORAGE_TIMEOUT = "DRIVE_DISC_STORAGE_TIMEOUT"
export const DEFAULT_STORAGE_TIMEOUT_MS = 15_000

const DB_NAME = "zzz-calculator-user-store"
const DB_VERSION = 1
const STATE_STORE = "state"
const STORE_KEY = "userDriveDiscStore"
const GLOBAL_STORE_LOCK_NAME = "zzz-drive-disc-import:store"
let switchAccountActiveLocally = false

export { isAppStorageKey } from "./storage-keys.js"

function cleanupStaleAccountSwitchMarker(options = {}) {
    if (switchAccountActiveLocally) return
    const inFlight = isAccountSwitchInFlight()
    if (!inFlight) return
    const hasWebLocks = typeof navigator !== "undefined" && typeof navigator.locks?.request === "function"
    if (options.holdingGlobalLock) {
        if (hasWebLocks) clearAccountSwitchInFlight()
        return
    }
    if (!hasWebLocks) return
    try {
        void navigator.locks.request(GLOBAL_STORE_LOCK_NAME, { ifAvailable: true }, lock => {
            if (lock && !switchAccountActiveLocally) {
                clearAccountSwitchInFlight()
            }
        }).catch(() => {})
    } catch {
        // Ignore probe failures in restricted Web Locks environments.
    }
}

// In-tab invalidation only. Other tabs are refreshed explicitly by the user.
let inventoryWriteRevision = 0
export function currentInventoryWriteRevision() {
    return inventoryWriteRevision
}

function normalizedTimeout(value, fallback = DEFAULT_STORAGE_TIMEOUT_MS) {
    if (value === undefined || value === null || value === "") return fallback
    const timeout = Number(value)
    return Number.isFinite(timeout) && timeout >= 0 ? timeout : fallback
}

function storageTimeout(options = {}) {
    return normalizedTimeout(options.storageTimeoutMs ?? options.timeoutMs)
}

function storageTimeoutError(purpose = "浏览器数据库操作", cause) {
    const error = new Error(`${purpose}超时，请稍后重试。`)
    error.code = DRIVE_DISC_STORAGE_TIMEOUT
    if (cause !== undefined) error.cause = cause
    return error
}

function lockOptions(options = {}) {
    const result = {}
    const waitTimeoutMs = options.waitTimeoutMs ?? options.lockTimeoutMs
    if (waitTimeoutMs !== undefined && waitTimeoutMs !== null) result.waitTimeoutMs = waitTimeoutMs
    if (options.purpose !== undefined) result.purpose = options.purpose
    if (options.signal !== undefined) result.signal = options.signal
    return result
}

function abortTransaction(transaction) {
    if (!transaction || typeof transaction.abort !== "function") {
        return { accepted: false, error: new Error("浏览器数据库事务无法中止，请刷新页面确认保存结果。") }
    }
    if (abortedTransactions.has(transaction)) return { accepted: true, error: null }
    abortedTransactions.add(transaction)
    try {
        transaction.abort()
        return { accepted: true, error: null }
    } catch (error) {
        abortedTransactions.delete(transaction)
        return { accepted: false, error }
    }
}

function requestToPromise(request, options = {}) {
    const timeoutMs = options.timeoutHandledByTransaction ? null : storageTimeout(options)
    const purpose = options.purpose ?? "浏览器数据库请求"
    return new Promise((resolve, reject) => {
        let settled = false
        let timer = null
        const finish = (callback, value) => {
            if (settled) return
            settled = true
            if (timer !== null) clearTimeout(timer)
            callback(value)
        }
        request.onsuccess = () => finish(resolve, request.result)
        request.onerror = () => finish(reject, request.error ?? new Error("浏览器数据库请求失败。"))
        if (timeoutMs !== null) {
            timer = setTimeout(() => {
                try {
                    options.onTimeout?.()
                } finally {
                    finish(reject, storageTimeoutError(purpose))
                }
            }, timeoutMs)
        }
    })
}

function transactionToPromise(transaction, options = {}) {
    const timeoutMs = storageTimeout(options)
    const purpose = options.purpose ?? "浏览器数据库事务"
    return new Promise((resolve, reject) => {
        let settled = false
        let timer = null
        const finish = (callback, value) => {
            if (settled) return
            settled = true
            if (timer !== null) clearTimeout(timer)
            callback(value)
        }
        transaction.oncomplete = () => {
            transactionTimeoutErrors.delete(transaction)
            finish(resolve)
        }
        transaction.onerror = () => {
            const timeoutError = transactionTimeoutErrors.get(transaction)
            finish(reject, timeoutError ?? transaction.error ?? new Error("浏览器数据库事务失败。"))
        }
        transaction.onabort = () => {
            const timeoutError = transactionTimeoutErrors.get(transaction)
            finish(reject, timeoutError ?? transaction.error ?? new Error("浏览器数据库事务已中止。"))
        }
        if (timeoutMs !== null) {
            timer = setTimeout(() => {
                const timeoutError = storageTimeoutError(purpose)
                transactionTimeoutErrors.set(transaction, timeoutError)
                const aborted = abortTransaction(transaction)
                if (aborted.accepted) {
                    finish(reject, timeoutError)
                    return
                }
                transactionTimeoutErrors.delete(transaction)
                if (String(aborted.error?.name ?? "") !== "InvalidStateError") {
                    finish(reject, aborted.error)
                }
            }, timeoutMs)
        }
    })
}

let dbPromise = null
let dbOpenEntry = null
let pendingStoreLoad = null
const abortedTransactions = new WeakSet()
const transactionTimeoutErrors = new WeakMap()

function timeoutPromise(promise, timeoutMs, onTimeout, purpose) {
    if (timeoutMs === null) return promise
    return new Promise((resolve, reject) => {
        let settled = false
        const timer = setTimeout(() => {
            if (settled) return
            settled = true
            try {
                onTimeout?.()
            } catch {
                // Timeout cleanup must not replace the stable timeout error.
            } finally {
                reject(storageTimeoutError(purpose))
            }
        }, timeoutMs)
        promise.then(value => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            resolve(value)
        }, error => {
            if (settled) return
            settled = true
            clearTimeout(timer)
            reject(error)
        })
    })
}

function openDb(options = {}) {
    if (typeof indexedDB === "undefined") {
        return null
    }
    if (!dbPromise) {
        const entry = {
            promise: null,
            waiters: 0,
            settled: false,
            stale: false,
            staleError: null,
        }
        const promise = new Promise((resolve, reject) => {
            const request = indexedDB.open(DB_NAME, DB_VERSION)
            request.onupgradeneeded = () => {
                const db = request.result
                if (!db.objectStoreNames.contains(STATE_STORE)) {
                    db.createObjectStore(STATE_STORE)
                }
            }
            request.onsuccess = () => {
                entry.settled = true
                const db = request.result
                if (entry.stale) {
                    db.close?.()
                    reject(entry.staleError ?? storageTimeoutError("打开浏览器数据库"))
                    return
                }
                resolve(db)
            }
            request.onerror = () => {
                entry.settled = true
                reject(request.error ?? new Error("打开浏览器数据库失败。"))
            }
        })
        entry.promise = promise
        dbPromise = promise
        dbOpenEntry = entry
        promise.then(db => {
            if (dbPromise !== promise) {
                db.close?.()
                return
            }
            const resetConnection = () => {
                if (dbPromise === promise) {
                    dbPromise = null
                    dbOpenEntry = null
                }
            }
            db.onversionchange = () => {
                db.close?.()
                resetConnection()
            }
            db.onclose = resetConnection
        }).catch(() => {
            if (dbPromise === promise) {
                dbPromise = null
                dbOpenEntry = null
            }
        })
    }
    const entry = dbOpenEntry
    entry.waiters += 1
    let waiterReleased = false
    const releaseWaiter = () => {
        if (waiterReleased) return
        waiterReleased = true
        entry.waiters = Math.max(0, entry.waiters - 1)
    }
    const timeoutMs = storageTimeout(options)
    return timeoutPromise(
        entry.promise,
        timeoutMs,
        () => {
            releaseWaiter()
            if (!entry.settled && entry.waiters === 0 && dbPromise === entry.promise) {
                entry.stale = true
                entry.staleError = storageTimeoutError(options.purpose ?? "打开浏览器数据库")
                dbPromise = null
                dbOpenEntry = null
            }
        },
        options.purpose ?? "打开浏览器数据库",
    ).finally(releaseWaiter)
}

function deleteDatabase() {
    if (typeof indexedDB === "undefined") {
        return Promise.resolve()
    }
    return new Promise((resolve, reject) => {
        const request = indexedDB.deleteDatabase(DB_NAME)
        request.onsuccess = () => resolve()
        request.onerror = () => reject(request.error ?? new Error("删除浏览器数据库失败。"))
        request.onblocked = () => reject(new Error("数据库仍被其他标签页占用，请关闭其他计算器标签页后重试。"))
    })
}

function readFallbackStore() {
    return readSafeJson(FALLBACK_STORAGE_KEY, null)
}

function migratePersistedInventoryStore(store) {
    return migrateDriveDiscStatUnits(migrateDriveDiscSetAliases(store))
}

export const DRIVE_DISC_STORAGE_QUOTA_EXCEEDED = "DRIVE_DISC_STORAGE_QUOTA_EXCEEDED"
const FALLBACK_COMPACT_MAX_RECEIPTS = 20
const FALLBACK_COMPACT_MAX_IMPORTS = 50

function isQuotaExceededError(error) {
    if (!error || typeof error !== "object") return false
    return error.name === "QuotaExceededError"
        || error.name === "NS_ERROR_DOM_QUOTA_REACHED"
        || error.code === 22
        || error.code === 1014
}

function compactStoreForFallbackQuota(store) {
    let trimmed = false
    const next = { ...store }
    if (next.driveDiscImportState?.byOwner && typeof next.driveDiscImportState.byOwner === "object") {
        const nextByOwner = {}
        for (const [ownerId, rawOwnerState] of Object.entries(next.driveDiscImportState.byOwner)) {
            if (!rawOwnerState || typeof rawOwnerState !== "object") {
                nextByOwner[ownerId] = rawOwnerState
                continue
            }
            const ownerState = { ...rawOwnerState }
            // Never strip pendingJournal (needed for crash recovery); only trim
            // committed undoJournal and excess captureReceipts when localStorage is full.
            if (ownerState.undoJournal) {
                delete ownerState.undoJournal
                trimmed = true
            }
            if (ownerState.captureReceipts && typeof ownerState.captureReceipts === "object") {
                const entries = Object.entries(ownerState.captureReceipts)
                if (entries.length > FALLBACK_COMPACT_MAX_RECEIPTS) {
                    entries.sort(([, left], [, right]) => (
                        (Date.parse(String(left?.committedAt ?? "")) || 0)
                        - (Date.parse(String(right?.committedAt ?? "")) || 0)
                    ))
                    ownerState.captureReceipts = Object.fromEntries(entries.slice(-FALLBACK_COMPACT_MAX_RECEIPTS))
                    trimmed = true
                }
            }
            nextByOwner[ownerId] = ownerState
        }
        next.driveDiscImportState = {
            ...next.driveDiscImportState,
            byOwner: nextByOwner,
        }
    }
    if (Array.isArray(next.imports) && next.imports.length > FALLBACK_COMPACT_MAX_IMPORTS) {
        next.imports = next.imports.slice(-FALLBACK_COMPACT_MAX_IMPORTS)
        trimmed = true
    }
    return { compacted: next, trimmed }
}

function storageQuotaError(cause) {
    const error = new Error("浏览器本地存储（localStorage）空间已满，无法保存更多驱动盘数据；请退出无痕/禁用 IndexedDB 模式，或导出备份后清理部分驱动盘再试。")
    error.code = DRIVE_DISC_STORAGE_QUOTA_EXCEEDED
    if (cause !== undefined) error.cause = cause
    return error
}

async function writePersistedStore(store, options = {}) {
    const timeoutMs = storageTimeout(options)
    const pendingDb = openDb({
        ...options,
        storageTimeoutMs: timeoutMs,
        purpose: options.purpose ?? "写入驱动盘库存",
    })
    if (!pendingDb) {
        if (typeof options.unreadableFallback !== "string" || localStorage.getItem(FALLBACK_STORAGE_KEY) !== options.unreadableFallback) {
            readFallbackStore()
        }
        try {
            localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(store))
            return store
        } catch (error) {
            if (!isQuotaExceededError(error)) throw error
            const { compacted, trimmed } = compactStoreForFallbackQuota(store)
            if (!trimmed) throw storageQuotaError(error)
            try {
                localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(compacted))
                console.warn("浏览器 localStorage 空间不足，已自动精简历史撤销快照以确保驱动盘数据保存成功。")
                return compacted
            } catch (retryError) {
                throw isQuotaExceededError(retryError) ? storageQuotaError(retryError) : retryError
            }
        }
    }
    const db = await pendingDb
    const tx = db.transaction(STATE_STORE, "readwrite")
    const completed = transactionToPromise(tx, {
        storageTimeoutMs: timeoutMs,
        purpose: options.purpose ?? "写入驱动盘库存",
    })
    try {
        tx.objectStore(STATE_STORE).put(store, STORE_KEY)
    } catch (error) {
        const timeoutError = transactionTimeoutErrors.get(tx)
        transactionTimeoutErrors.delete(tx)
        abortTransaction(tx)
        await completed.catch(() => {})
        throw timeoutError ?? error
    }
    await completed
    return store
}

function readAndMigrateFallbackStore() {
    const persisted = readFallbackStore()
    const migrated = migratePersistedInventoryStore(persisted)
    if (migrated !== persisted) {
        try {
            localStorage.setItem(FALLBACK_STORAGE_KEY, JSON.stringify(migrated))
        } catch (error) {
            console.warn("自动修正驱动盘数据后回写浏览器存储失败。", error)
        }
    }
    return normalizeInventoryStore(migrated)
}

async function readAndMigratePersistedStore(options = {}) {
    cleanupStaleAccountSwitchMarker({ holdingGlobalLock: Boolean(options._insideGlobalLock) })
    const timeoutMs = storageTimeout(options)
    const pendingDb = openDb({
        ...options,
        storageTimeoutMs: timeoutMs,
        purpose: options.purpose ?? "读取驱动盘库存",
    })
    if (!pendingDb) {
        return readAndMigrateFallbackStore()
    }

    const db = await pendingDb
    const tx = db.transaction(STATE_STORE, "readwrite")
    const completed = transactionToPromise(tx, {
        storageTimeoutMs: timeoutMs,
        purpose: options.purpose ?? "读取驱动盘库存",
    })
    // Handle completion immediately because request and transaction settle on
    // separate paths and a timeout must not become an unhandled rejection.
    completed.catch(() => {})
    const objectStore = tx.objectStore(STATE_STORE)
    let persisted
    try {
        const request = objectStore.get(STORE_KEY)
        persisted = await Promise.race([
            requestToPromise(request, {
                timeoutHandledByTransaction: true,
                purpose: options.purpose ?? "读取驱动盘库存",
            }),
            completed.then(() => request.result),
        ])
    } catch (error) {
        const timeoutError = transactionTimeoutErrors.get(tx)
        transactionTimeoutErrors.delete(tx)
        abortTransaction(tx)
        await completed.catch(() => {})
        throw timeoutError ?? error
    }

    const migrated = migratePersistedInventoryStore(persisted)
    if (migrated !== persisted) {
        try {
            objectStore.put(migrated, STORE_KEY)
            await completed
        } catch (error) {
            const timeoutError = transactionTimeoutErrors.get(tx)
            transactionTimeoutErrors.delete(tx)
            abortTransaction(tx)
            await completed.catch(() => {})
            if (timeoutError) throw timeoutError
            console.warn("自动修正驱动盘数据后回写浏览器存储失败。", error)
        }
    } else {
        await completed
    }
    return normalizeInventoryStore(migrated)
}

export function loadUserDriveDiscStore(options = {}) {
    if (pendingStoreLoad) return pendingStoreLoad
    const pending = readAndMigratePersistedStore(options).finally(() => {
        if (pendingStoreLoad === pending) pendingStoreLoad = null
    })
    pendingStoreLoad = pending
    return pending
}

export function loadUserDriveDiscStoreFresh(options = {}) {
    return readAndMigratePersistedStore(options)
}

// Read-only checks can inspect stored metadata without migrating or hashing discs.
export async function readRawInventory(options = {}) {
    const timeoutMs = storageTimeout(options)
    const purpose = options.purpose ?? "读取驱动盘库存"
    const pendingDb = openDb({ ...options, storageTimeoutMs: timeoutMs, purpose })
    if (!pendingDb) return readFallbackStore()

    const db = await pendingDb
    const tx = db.transaction(STATE_STORE, "readonly")
    const completed = transactionToPromise(tx, {
        storageTimeoutMs: timeoutMs,
        purpose,
    })
    completed.catch(() => {})
    try {
        const request = tx.objectStore(STATE_STORE).get(STORE_KEY)
        const persisted = await Promise.race([
            requestToPromise(request, {
                timeoutHandledByTransaction: true,
                purpose,
            }),
            completed.then(() => request.result),
        ])
        await completed
        return persisted
    } catch (error) {
        const timeoutError = transactionTimeoutErrors.get(tx)
        transactionTimeoutErrors.delete(tx)
        abortTransaction(tx)
        await completed.catch(() => {})
        throw timeoutError ?? error
    }
}

export async function checkPersistedOwnerExistsUnlocked(ownerId, options = {}) {
    const owner = String(ownerId ?? "").trim()
    if (!owner) return false
    const persisted = await readRawInventory({ purpose: "核对账号是否存在", ...options })
    if (!persisted || typeof persisted !== "object") {
        return true
    }
    const rawOwners = Array.isArray(persisted.owners)
        ? persisted.owners.map(item => String(item?.id ?? "").trim()).filter(Boolean)
        : []
    const effectiveOwners = rawOwners.length ? rawOwners : ["default"]
    return effectiveOwners.includes(owner)
}

// Clearing browser data is destructive and must participate in the same global
// inventory lock as imports and personal-data restores; otherwise it can delete
// a pending restore journal that still holds the only pre-restore snapshot.
// Do not call this while already holding the global inventory lock (Web Locks
// are not reentrant).
export async function clearAllBrowserData() {
    return withDriveDiscImportOwnerLock("all", async () => {
        let pendingRestore
        try {
            pendingRestore = (await loadUserDriveDiscStoreFresh())?.personalDataRestore
        } catch {
            // A corrupt or unreadable store must not block the explicit clear-data
            // escape hatch; the user already cannot read this data.
        }
        if (pendingRestore?.before) {
            throw new Error("存在未完成的个人数据恢复事务，请刷新页面完成恢复后再清除数据。")
        }

        inventoryWriteRevision += 1
        if (dbPromise) {
            try {
                const db = await dbPromise
                db.close()
            } catch {
            }
            dbPromise = null
        }
        dbOpenEntry = null
        pendingStoreLoad = null

        await deleteDatabase()
        try {
            const keys = Array.from({ length: localStorage.length }, (_, index) => localStorage.key(index))
                .filter(Boolean)
            for (const key of keys) {
                if (isClearableStorageKey(key)) {
                    localStorage.removeItem(key)
                }
            }
        } catch {
        }
        try {
            if (typeof sessionStorage !== "undefined") {
                const sessionKeys = Array.from({ length: sessionStorage.length }, (_, index) => sessionStorage.key(index))
                    .filter(Boolean)
                for (const key of sessionKeys) {
                    if (isClearableStorageKey(key)) {
                        sessionStorage.removeItem(key)
                    }
                }
            }
        } catch {
        }
        notifyCustomPanelBrowserDataCleared()
        clearAccountSelectionRepair()
        inventoryWriteRevision += 1
    }, { purpose: "清除网页数据" })
}

function currentOwnerView(normalizedStore) {
    // Both readers already normalize the fresh document. Scoping must not hash
    // every disc a second time; keep reads fresh without a long-lived cache.
    const ownerId = normalizedStore.currentOwnerId
    const belongsToOwner = item => (item.ownerId ?? "default") === ownerId
    return {
        ...normalizedStore,
        imports: normalizedStore.imports.filter(belongsToOwner),
        driveDiscs: normalizedStore.driveDiscs.filter(belongsToOwner),
        driveDiscLoadouts: normalizedStore.driveDiscLoadouts.filter(belongsToOwner),
    }
}

export async function loadCurrentUserDriveDiscStore(options = {}) {
    return currentOwnerView(await loadUserDriveDiscStore(options))
}

export async function loadCurrentUserDriveDiscStoreFresh(options = {}) {
    return currentOwnerView(await loadUserDriveDiscStoreFresh(options))
}

export async function exportCurrentUserDriveDiscs(options = {}) {
    return createDriveDiscExport(await loadUserDriveDiscStore(options), options)
}

export async function saveUserDriveDiscStoreUnlocked(store, options = {}) {
    const pendingRestore = store?.personalDataRestore
    if (pendingRestore && (!pendingRestore.id || pendingRestore.id !== options?.personalDataRestoreTransactionId)) {
        throw new Error("存在未完成的个人数据恢复事务，请刷新页面完成恢复后再修改数据。")
    }
    const nextStore = {
        ...normalizeInventoryStore(migratePersistedInventoryStore(store)),
        updatedAt: new Date().toISOString(),
    }
    let savedStore = nextStore
    inventoryWriteRevision += 1
    pendingStoreLoad = null
    try {
        savedStore = await writePersistedStore(nextStore, options)
    } finally {
        // Invalidate reads overlapping a write, including failed transactions.
        pendingStoreLoad = null
        inventoryWriteRevision += 1
    }
    return savedStore
}

// Only the full-backup recovery transaction uses this to restore an original
// unreadable fallback after a failed replacement. Normal writes remain guarded.
export function restoreUnreadableInventoryFallback(raw, transactionId) {
    inventoryWriteRevision += 1
    const current = readFallbackStore()
    if (current?.personalDataRestore?.id !== transactionId) throw new Error("数据恢复事务已变化，保留恢复记录，请刷新后重试。")
    localStorage.setItem(FALLBACK_STORAGE_KEY, raw)
}

export async function saveUserDriveDiscStore(store, options = {}) {
    const ownerId = String(store?.currentOwnerId ?? "store")
    return withDriveDiscImportOwnerLock(
        ownerId,
        () => {
            cleanupStaleAccountSwitchMarker({ holdingGlobalLock: true })
            return saveUserDriveDiscStoreUnlocked(store, options)
        },
        lockOptions(options),
    )
}

function withFreshLockedStore(ownerId, task, options = {}) {
    return withDriveDiscImportOwnerLock(String(ownerId ?? "store"), async () => {
        cleanupStaleAccountSwitchMarker({ holdingGlobalLock: true })
        const store = await loadUserDriveDiscStoreFresh({ ...options, _insideGlobalLock: true })
        return task(store, options)
    }, lockOptions(options))
}

function mutateUserDriveDiscStore(ownerId, task, options = {}) {
    return withFreshLockedStore(ownerId, store => {
        assertAccountSelectionReady(store.currentOwnerId, options.expectedOwnerId)
        return task(store, options)
    }, options)
}

export async function accountSummary(options = {}) {
    const fresh = await loadUserDriveDiscStoreFresh(options)
    if (!accountSelectionNeedsRepair() && localStorage.getItem(CURRENT_ACCOUNT_STORAGE_KEY) === fresh.currentOwnerId) {
        return summarizeAccounts(fresh)
    }
    // Bootstrap and recovery must read the authoritative owner under the same
    // lock as switchAccount. Never repair the key from a previously read summary.
    return withFreshLockedStore("accounts", store => {
        synchronizeAccountSelection(store.currentOwnerId)
        return summarizeAccounts(store)
    }, options)
}

export async function accountSummaryFresh(options = {}) {
    return summarizeAccounts(await loadUserDriveDiscStoreFresh(options))
}

export async function createAccount(account = {}, options = {}) {
    return mutateUserDriveDiscStore("accounts", async (store, options) => {
        const result = createInventoryAccount(store, account)
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
        return summarizeAccounts(saved)
    }, options)
}

export async function updateAccount(id, patch = {}, options = {}) {
    return mutateUserDriveDiscStore(id, async (store, options) => {
        const result = updateInventoryAccount(store, id, patch)
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
        return summarizeAccounts(saved)
    }, options)
}

export async function switchAccount(id, options = {}) {
    return mutateUserDriveDiscStore(id, async (store, options) => {
        switchAccountActiveLocally = true
        markAccountSwitchInFlight(id)
        try {
            const result = switchInventoryAccount(store, id)
            const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
            synchronizeAccountSelection(saved.currentOwnerId)
            return summarizeAccounts(saved)
        } finally {
            switchAccountActiveLocally = false
            clearAccountSwitchInFlight()
        }
    }, options)
}

export async function deleteAccount(id, options = {}) {
    return mutateUserDriveDiscStore(id, async (store, options) => {
        const result = deleteInventoryAccount(store, id)
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
        cleanupDeletedOwnerCustomPanelsUnlocked(id)
        return summarizeAccounts(saved)
    }, options)
}

export async function previewScannerExportImport(input, options = {}) {
    return (await planScannerExportImport(input, options)).preview
}

export async function planScannerExportImport(input, options = {}) {
    const currentStore = await loadUserDriveDiscStore(options)
    return buildScannerImportPlan(currentStore, input, options)
}

export async function clearUserDriveDiscStore(ownerId = null, options = {}) {
    return mutateUserDriveDiscStore(ownerId, async (store, options) => {
        const result = clearOwnerInventory(store, ownerId)
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
        return {
            store: ownerScopedStore(saved, result.ownerId),
            previous: result.previous,
        }
    }, options)
}

export async function upsertUserDriveDisc(driveDisc, options = {}) {
    return mutateUserDriveDiscStore(driveDisc?.ownerId, async store => {
        const result = upsertDriveDisc(store, driveDisc, options)
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
        return ownerScopedStore(saved, result.ownerId)
    }, options)
}

export async function deleteUserDriveDisc(id, operationOptions = {}) {
    return mutateUserDriveDiscStore("store", async (store, options) => {
        const result = deleteDriveDisc(store, id)
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
        return {
            store: ownerScopedStore(saved, result.ownerId),
            deleted: result.deleted,
        }
    }, operationOptions)
}

export async function setDriveDiscReservations(input = {}, operationOptions = {}) {
    return mutateUserDriveDiscStore(input.ownerId, async (store, options) => {
        const result = setInventoryDriveDiscReservations(store, input)
        if (!result.applied) {
            return {
                ...result,
                store: ownerScopedStore(store, result.ownerId),
            }
        }
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
        return {
            ...result,
            store: ownerScopedStore(saved, result.ownerId),
        }
    }, operationOptions)
}

export async function setDriveDiscExclusions(input = {}, operationOptions = {}) {
    return mutateUserDriveDiscStore(input.ownerId, async (store, options) => {
        const result = setInventoryDriveDiscExclusions(store, input)
        if (!result.applied) {
            return {
                ...result,
                store: ownerScopedStore(store, result.ownerId),
            }
        }
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
        return {
            ...result,
            store: ownerScopedStore(saved, result.ownerId),
        }
    }, operationOptions)
}

export async function resetDriveDiscRestrictions(input = {}, operationOptions = {}) {
    return mutateUserDriveDiscStore(input.ownerId, async (store, options) => {
        const result = resetInventoryDriveDiscRestrictions(store, input)
        if (!result.applied || !result.changedIds.length) {
            return {
                ...result,
                store: ownerScopedStore(store, result.ownerId),
            }
        }
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
        return {
            ...result,
            store: ownerScopedStore(saved, result.ownerId),
        }
    }, operationOptions)
}

export async function upsertDriveDiscLoadout(loadout, options = {}) {
    return mutateUserDriveDiscStore(loadout?.ownerId ?? options.ownerId, async (store, persistOptions) => {
        const ownerId = loadout?.ownerId ?? options.ownerId ?? store.currentOwnerId
        if (!store.owners.some(owner => owner.id === ownerId)) {
            throw new Error("保存套装的目标账号已不存在，请重新选择账号。")
        }
        const result = upsertInventoryLoadout(store, { ...loadout, ownerId }, options)
        if (!result.applied) {
            return {
                ...result,
                store: ownerScopedStore(store, result.ownerId),
            }
        }
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, persistOptions)
        return {
            ...result,
            store: ownerScopedStore(saved, result.ownerId),
            loadout: result.loadout,
        }
    }, options)
}

export async function deleteDriveDiscLoadout(id, operationOptions = {}) {
    return mutateUserDriveDiscStore("store", async (store, options) => {
        const result = deleteInventoryLoadout(store, id)
        const saved = await saveUserDriveDiscStoreUnlocked(result.nextStore, options)
        return {
            store: ownerScopedStore(saved, result.ownerId),
            deleted: result.deleted,
        }
    }, operationOptions)
}
