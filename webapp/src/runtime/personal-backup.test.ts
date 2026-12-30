import { recoverStartupData } from "./startup-recovery"
import { storageKeyKind, isClearableStorageKey } from "./storage-keys.js"
import { beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import { createPersonalBackup, previewPersonalRestore, restorePersonalBackup, recoverPersonalRestore, validatePersonalBackup } from "./personal-backup"
import { isAppStorageKey, loadUserDriveDiscStoreFresh, clearAllBrowserData, saveUserDriveDiscStore, saveUserDriveDiscStoreUnlocked } from "./local-store.js"
import {
  readCustomPanelEffectiveEpoch,
  readCustomPanelSessionDraft,
  writeCustomPanelSessionDraft,
  ensureCustomPanelInvalidationEpoch,
} from "./custom-panel-storage"
import {
  CURRENT_ACCOUNT_SWITCHING_KEY,
  clearAccountSwitchInFlight,
  isAccountSwitchInFlight,
  markAccountSwitchInFlight,
} from "./selection-storage.js"

const KEY = "zzz-calculator.webapp.build.v1"
const FALLBACK = "zzz-calculator.userStore.v1"
beforeEach(async () => {
  localStorage.clear()
  await saveUserDriveDiscStore({ version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "A" }, { id: "alt", label: "B" }],
    driveDiscs: [{ id: "d1", ownerId: "default", setId: "woodpecker_electro", partition: 1, level: 15, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [], equippedBy: "miyabi", reservedForAgentId: "miyabi" }],
    driveDiscLoadouts: [{ id: "l1", ownerId: "default", driveDiscIdsBySlot: { 1: "d1" } }], imports: [],
    enkaImportState: { version: 1, byOwner: { alt: { binding: { uid: "123456789" } } } }, futureField: { retain: true } })
  localStorage.setItem(KEY, JSON.stringify({ version: 2, byOwner: { default: { byAgent: { miyabi: { agentLevel: 60, combat: { activeBuffIds: ["test"] } } } } } }))
  localStorage.setItem("unrelated-site", "keep")
})
afterEach(() => vi.restoreAllMocks())

describe("complete personal backup", () => {
  it("round trips all accounts, references, binding and config without touching other site keys", async () => {
    const backup = await createPersonalBackup()
    const store = await loadUserDriveDiscStoreFresh()
    store.driveDiscs[0].level = 12
    await saveUserDriveDiscStore(store)
    localStorage.setItem(KEY, '{"version":2,"byOwner":{}}')
    await restorePersonalBackup(await previewPersonalRestore(backup))
    const restored = await createPersonalBackup()
    expect(restored.data.inventory.driveDiscs).toEqual(backup.data.inventory.driveDiscs)
    expect(restored.data.inventory.driveDiscLoadouts).toEqual(backup.data.inventory.driveDiscLoadouts)
    expect(restored.data.inventory.enkaImportState).toEqual(backup.data.inventory.enkaImportState)
    expect(restored.data.inventory.futureField).toEqual({ retain: true })
    expect(restored.data.localStorage).toEqual(backup.data.localStorage)
    expect(localStorage.getItem("unrelated-site")).toBe("keep")
  })

  it("rejects unknown formats, duplicate ids and broken configuration before writing", async () => {
    const backup = await createPersonalBackup()
    expect(() => validatePersonalBackup({ ...backup, version: 99 })).toThrow("v1")
    backup.data.inventory.driveDiscs.push(backup.data.inventory.driveDiscs[0])
    expect(() => validatePersonalBackup(backup)).toThrow("重复 ID")
    backup.data.inventory.driveDiscs.pop()
    backup.data.localStorage[0].value = "broken"
    expect(() => validatePersonalBackup(backup)).toThrow("无法解析")
  })

  it("rejects a stale preview and preserves subsequent edits", async () => {
    const plan = await previewPersonalRestore(await createPersonalBackup())
    localStorage.setItem(KEY, '{"changed":true}')
    await expect(restorePersonalBackup(plan)).rejects.toThrow("预览后数据已变化")
    expect(localStorage.getItem(KEY)).toBe('{"changed":true}')
  })

  it("rolls back a settings write failure and retains the original inventory", async () => {
    const backup = await createPersonalBackup()
    backup.data.localStorage[0].value = '{"changed":true}'
    const plan = await previewPersonalRestore(backup)
    const epochBefore = ensureCustomPanelInvalidationEpoch("default")
    writeCustomPanelSessionDraft("default", "ellen_joe", {
      record: {
        panel: { hp: 10000, atk: 3456 },
        fourPieceSetId: "",
        twoPieceSetId: "",
        mainStats: { "4": "", "5": "", "6": "" },
        fourPieceRuntimeInputs: {},
        lastAnomalySourceSnapshot: null,
      },
      baselineFingerprint: "",
      revision: 1,
      invalidationEpoch: epochBefore,
    })
    const original = Storage.prototype.setItem
    let fail = true
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === KEY && fail) { fail = false; throw new Error("quota") }
      return original.call(this, key, value)
    })
    await expect(restorePersonalBackup(plan)).rejects.toThrow("quota")
    expect(localStorage.getItem(KEY)).toBe(plan.before.localStorage[0].value)
    expect((await loadUserDriveDiscStoreFresh()).personalDataRestore).toBeUndefined()
    // Rollback must preserve existing session drafts and invalidation epoch
    expect(readCustomPanelSessionDraft("default", "ellen_joe")?.record?.panel?.atk).toBe(3456)
    expect(readCustomPanelEffectiveEpoch("default")).toBe(epochBefore)

    // Subsequent successful restore clears session drafts and bumps epoch
    await restorePersonalBackup(await previewPersonalRestore(backup))
    expect(readCustomPanelSessionDraft("default", "ellen_joe")).toBeNull()
    expect(readCustomPanelEffectiveEpoch("default")).not.toBe(epochBefore)
  })

  it("recovers an interrupted restore before normal application reads", async () => {
    const before = (await createPersonalBackup()).data
    await saveUserDriveDiscStoreUnlocked({ ...before.inventory, personalDataRestore: { version: 1, id: "interrupted", before } },
      { personalDataRestoreTransactionId: "interrupted" })
    localStorage.setItem(KEY, '{"partiallyApplied":true}')
    await recoverPersonalRestore()
    expect(localStorage.getItem(KEY)).toBe(before.localStorage[0].value)
    expect((await loadUserDriveDiscStoreFresh()).personalDataRestore).toBeUndefined()
  })

  it("allows an explicit backup restore of a corrupt fallback and preserves the raw recovery copy", async () => {
    const backup = await createPersonalBackup()
    localStorage.setItem(FALLBACK, "{broken-inventory")
    await expect(recoverStartupData()).rejects.toMatchObject({ code: "LOCAL_DATA_PARSE_ERROR" })
    expect(localStorage.getItem(FALLBACK)).toBe("{broken-inventory")
    const plan = await previewPersonalRestore(backup)
    expect(plan.before.unreadableFallback).toBe("{broken-inventory")
    await restorePersonalBackup(plan)
    expect((await loadUserDriveDiscStoreFresh()).driveDiscs).toHaveLength(1)
    expect(plan.before.unreadableFallback).toBe("{broken-inventory")
  })

  it("blocks ordinary inventory writes while a restore journal is pending", async () => {
    const before = (await createPersonalBackup()).data
    const journal = { version: 1, id: "pending-guard", before }
    await saveUserDriveDiscStoreUnlocked({ ...before.inventory, personalDataRestore: journal },
      { personalDataRestoreTransactionId: "pending-guard" })

    const current = await loadUserDriveDiscStoreFresh()
    current.driveDiscs[0].level = 13
    await expect(saveUserDriveDiscStore(current)).rejects.toThrow("未完成的个人数据恢复事务")
    expect((await loadUserDriveDiscStoreFresh()).personalDataRestore?.id).toBe("pending-guard")
  })

  it("refuses to clear browser data while a recoverable restore journal is pending", async () => {
    const before = (await createPersonalBackup()).data
    const journal = { version: 1, id: "clear-guard", before }
    await saveUserDriveDiscStoreUnlocked({ ...before.inventory, personalDataRestore: journal },
      { personalDataRestoreTransactionId: "clear-guard" })
    localStorage.setItem(KEY, '{"keep":true}')

    await expect(clearAllBrowserData()).rejects.toThrow("未完成的个人数据恢复事务")
    expect((await loadUserDriveDiscStoreFresh()).personalDataRestore?.id).toBe("clear-guard")
    expect(localStorage.getItem(KEY)).toBe('{"keep":true}')
    expect(localStorage.getItem("unrelated-site")).toBe("keep")
  })

  it("still clears an unreadable fallback instead of trapping the user", async () => {
    localStorage.setItem(FALLBACK, "{broken-inventory")
    localStorage.setItem(KEY, "{}")

    await expect(clearAllBrowserData()).resolves.toBeUndefined()
    expect(localStorage.getItem(FALLBACK)).toBeNull()
    expect(localStorage.getItem(KEY)).toBeNull()
    expect(localStorage.getItem("unrelated-site")).toBe("keep")
  })

  it("refuses a full backup while the inventory fallback is unreadable", async () => {
    await createPersonalBackup()
    localStorage.setItem(FALLBACK, "{broken-inventory")
    await expect(createPersonalBackup()).rejects.toThrow("导出原始内容")
  })

  it("keeps the app storage scope explicit and preserves unrelated site keys", async () => {
    localStorage.setItem("zzz_maintenance_vue_draft_v4", '{"draft":true}')
    localStorage.setItem("zzz_maintenance_agent_draft_v5", '{"draft":true}')
    localStorage.setItem("unrelated-site", "keep")

    const backup = await createPersonalBackup()
    const keys = backup.data.localStorage.map(record => record.key)
    expect(keys).toContain("zzz_maintenance_vue_draft_v4")
    expect(keys).toContain("zzz_maintenance_agent_draft_v5")
    expect(keys).not.toContain(FALLBACK)
    expect(keys).not.toContain("unrelated-site")

    await restorePersonalBackup(await previewPersonalRestore(backup))
    expect(localStorage.getItem("zzz_maintenance_agent_draft_v5")).toBe('{"draft":true}')
    expect(localStorage.getItem("unrelated-site")).toBe("keep")
  })

  it("generates a restore id when crypto.randomUUID is unavailable", async () => {
    const backup = await createPersonalBackup()
    vi.stubGlobal("crypto", {})
    try {
      const plan = await previewPersonalRestore(backup)
      expect(plan.id).toMatch(/^personal-restore-/)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("excludes transient switching/capture lease keys and machine-local scanner path from backups", async () => {
    const captureKey = "zzz-calculator.webapp.packet-capture.active-owner.v1"
    const legacyCaptureKey = "zzz-calculator.packetCapture.activeOwner.v1"
    const scannerStorageKey = "zzz-calculator.scanner.last-storage-root.v1"
    const helperEverConnectedKey = "zzz-calculator.helper.ever-connected.v1"
    expect(isAppStorageKey(CURRENT_ACCOUNT_SWITCHING_KEY)).toBe(false)
    expect(isAppStorageKey(captureKey)).toBe(false)
    expect(isAppStorageKey(legacyCaptureKey)).toBe(false)
    expect(isAppStorageKey(scannerStorageKey)).toBe(false)
    expect(isAppStorageKey(helperEverConnectedKey)).toBe(false)

    localStorage.setItem(CURRENT_ACCOUNT_SWITCHING_KEY, JSON.stringify({ targetOwnerId: "alt", at: Date.now() }))
    localStorage.setItem(captureKey, JSON.stringify({ taskId: "t1", tabId: "tab1", updatedAt: Date.now() }))
    localStorage.setItem(legacyCaptureKey, "legacy-owner")
    localStorage.setItem(scannerStorageKey, "C:\\Users\\Alice\\AppData\\Local\\ZZZScannerNext")
    localStorage.setItem(helperEverConnectedKey, "1")

    const backup = await createPersonalBackup()
    const keys = backup.data.localStorage.map(record => record.key)
    expect(keys).not.toContain(CURRENT_ACCOUNT_SWITCHING_KEY)
    expect(keys).not.toContain(captureKey)
    expect(keys).not.toContain(legacyCaptureKey)
    expect(keys).not.toContain(scannerStorageKey)
    expect(keys).not.toContain(helperEverConnectedKey)

    // Even if an older backup file contains transient keys, restore strips them and clears localStorage,
    // while leaving this machine's cached scanner path untouched.
    const legacyBackup = JSON.parse(JSON.stringify(backup))
    legacyBackup.data.localStorage.push(
      { key: CURRENT_ACCOUNT_SWITCHING_KEY, value: "alt" },
      { key: captureKey, value: '{"taskId":"old"}' },
    )
    await restorePersonalBackup(await previewPersonalRestore(legacyBackup))
    expect(localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY)).toBeNull()
    expect(localStorage.getItem(captureKey)).toBeNull()
    expect(localStorage.getItem(legacyCaptureKey)).toBeNull()
    expect(localStorage.getItem(scannerStorageKey)).toBe("C:\\Users\\Alice\\AppData\\Local\\ZZZScannerNext")

    // clearAllBrowserData still removes transient and machine-local keys as well.
    localStorage.setItem(CURRENT_ACCOUNT_SWITCHING_KEY, JSON.stringify({ targetOwnerId: "alt", at: Date.now() }))
    localStorage.setItem(captureKey, '{"taskId":"t2"}')
    await clearAllBrowserData()
    expect(localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY)).toBeNull()
    expect(localStorage.getItem(captureKey)).toBeNull()
    expect(localStorage.getItem(scannerStorageKey)).toBeNull()
  })

  it("enforces 15s TTL and cleans up malformed or stale account switch markers on startup read", async () => {
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date("2026-12-16T00:00:00.000Z"))
      clearAccountSwitchInFlight()

      // Legacy plain-string marker is pruned immediately.
      localStorage.setItem(CURRENT_ACCOUNT_SWITCHING_KEY, "alt")
      expect(isAccountSwitchInFlight()).toBe(false)
      expect(localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY)).toBeNull()

      // Malformed JSON or missing timestamp is pruned immediately.
      localStorage.setItem(CURRENT_ACCOUNT_SWITCHING_KEY, "{broken")
      expect(isAccountSwitchInFlight()).toBe(false)
      expect(localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY)).toBeNull()

      localStorage.setItem(CURRENT_ACCOUNT_SWITCHING_KEY, JSON.stringify({ targetOwnerId: "alt" }))
      expect(isAccountSwitchInFlight()).toBe(false)
      expect(localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY)).toBeNull()

      // Valid timestamp stays active within 15s and expires after >15s.
      markAccountSwitchInFlight("alt")
      const stored = JSON.parse(localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY)!)
      expect(stored).toMatchObject({ targetOwnerId: "alt", at: Date.now() })
      expect(isAccountSwitchInFlight()).toBe(true)

      vi.advanceTimersByTime(15_001)
      expect(isAccountSwitchInFlight()).toBe(false)
      expect(localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY)).toBeNull()

      // Startup inventory load clears a stale marker from localStorage.
      localStorage.setItem(CURRENT_ACCOUNT_SWITCHING_KEY, JSON.stringify({ targetOwnerId: "alt", at: Date.now() - 20_000 }))
      await loadUserDriveDiscStoreFresh()
      expect(localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY)).toBeNull()

      // When Web Locks are available and unlocked, startup read also cleans a crashed-tab marker even within TTL.
      const originalLocks = Object.getOwnPropertyDescriptor(navigator, "locks")
      Object.defineProperty(navigator, "locks", {
        configurable: true,
        value: {
          request: vi.fn(async (_name: string, _opts: any, cb: (lock: any) => any) => cb({ name: _name })),
        },
      })
      try {
        localStorage.setItem(CURRENT_ACCOUNT_SWITCHING_KEY, JSON.stringify({ targetOwnerId: "alt", at: Date.now() }))
        await loadUserDriveDiscStoreFresh()
        await Promise.resolve()
        expect(localStorage.getItem(CURRENT_ACCOUNT_SWITCHING_KEY)).toBeNull()
      } finally {
        if (originalLocks) Object.defineProperty(navigator, "locks", originalLocks)
        else delete (navigator as any).locks
      }
    } finally {
      clearAccountSwitchInFlight()
      vi.useRealTimers()
    }
  })
})

it.each([
  [KEY, "setting"], ["zzz_maintenance_agent_draft_v5", "setting"],
  ["zzz_maintenance_vue_draft_v4", "setting"], [FALLBACK, "inventory"],
  [CURRENT_ACCOUNT_SWITCHING_KEY, "transient"], ["zzz-calculator.packetCapture.activeOwner.v1", "transient"],
  ["zzz-calculator.scanner.last-storage-root.v1", "local"], ["zzz-calculator.webapp.custom-panel-epoch.v1", "local"],
  ["another.site", "unrelated"],
])("keeps backup and clear scopes distinct for %s", (key, kind) => {
  expect(storageKeyKind(key)).toBe(kind)
  expect(isAppStorageKey(key)).toBe(["setting", "inventory"].includes(kind))
  expect(isClearableStorageKey(key)).toBe(kind !== "unrelated")
})
