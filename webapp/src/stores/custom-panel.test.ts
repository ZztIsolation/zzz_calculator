import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { createPinia, setActivePinia } from "pinia"
import { readFileSync } from "node:fs"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { loadCalculatorContext } from "../../../backend/calculator.js"
import { buildMeta } from "@core/calculator-core.js"
import {
  clearAllCustomPanelSessionDrafts,
  clearCustomPanelsForOwnerSafe,
  CUSTOM_PANEL_SESSION_DRAFTS_KEY,
  CUSTOM_PANELS_STORAGE_KEY,
  readCustomAgentRecord,
  readCustomPanelSessionDraft,
  readCustomPanelsDocument,
  saveCustomAgentRecordLocked,
} from "@runtime/custom-panel-storage"
import { withDriveDiscImportOwnerLock } from "@runtime/drive-disc-import-lock"
import { clearAllBrowserData } from "@runtime/local-store.js"
import { validatePersonalBackup } from "@runtime/personal-backup"
import {
  readWorkbenchMode,
  reloadWorkbenchModeFromStorage,
  setWorkbenchMode,
  WORKBENCH_MODE_STORAGE_KEY,
} from "@runtime/workbench-mode"
import { WEBAPP_BUILD_STORAGE_KEY } from "@runtime/build-storage"
import { savedCustomAnomalySourceSnapshotForAgent, useCustomPanelStore } from "@/stores/custom-panel"
import { normalizeFourPieceRuntimeForBuff } from "@/utils/fourPieceRuntime"

void readFileSync
const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
const catalog = await loadCalculatorContext(rootDir)
void buildMeta(catalog)

function firstWEngineFor(agentId: string): string {
  const agent = catalog.agentsMap.get(agentId)
  return catalog.wEngines.find((item: any) => item.specialty === agent?.specialty)?.id ?? catalog.wEngines[0].id
}

function sampleSharedInput(agentId = "ellen_joe") {
  return {
    agentId,
    agentLevel: 60,
    coreSkillLevel: "F",
    cinemaLevel: 0,
    potentialLevel: 0,
    wEngineId: firstWEngineFor(agentId),
    wEngineLevel: 60,
    wEngineModificationLevel: 1,
    driveDiscs: [],
    combatBuffs: {
      activeBuffIds: [],
      teammateDriveDiscSetIds: [],
      manualStats: [],
      manualEffects: [],
      runtimeInputs: {},
      wEngineTeamModificationLevels: {},
    },
    damage: {
      mode: "single",
      agentLevel: 60,
      target: {
        defense: 952.8,
        levelCoefficient: 794,
        stunMultiplierPercent: 150,
        resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
      },
      events: [
        {
          id: "direct-1",
          kind: "direct",
          damageElement: "ice",
          skillMultiplier: 1000,
          count: 1,
          stunned: true,
          critMode: "expected",
        },
      ],
    },
  }
}

describe("custom panel store & isolated storage", () => {
  beforeEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    setActivePinia(createPinia())
    reloadWorkbenchModeFromStorage()
  })

  afterEach(() => {
    localStorage.clear()
    sessionStorage.clear()
    reloadWorkbenchModeFromStorage()
  })

  it("persists workbench mode independently without touching buildSelection", () => {
    expect(readWorkbenchMode()).toBe("driveDisc")
    setWorkbenchMode("customPanel", { broadcast: false })
    expect(localStorage.getItem(WORKBENCH_MODE_STORAGE_KEY)).toBe("customPanel")
    expect(localStorage.getItem(WEBAPP_BUILD_STORAGE_KEY)).toBeNull()
  })

  it("isolates custom panel records by owner & agent without writing buildSelection", async () => {
    const sentinelBuild = JSON.stringify({ version: 1, currentOwnerId: "acc-1", byOwner: { "acc-1": { currentAgentId: "ellen_joe", byAgent: {} } } })
    localStorage.setItem(WEBAPP_BUILD_STORAGE_KEY, sentinelBuild)

    const store = useCustomPanelStore()
    const input = sampleSharedInput("ellen_joe")
    await store.loadForContext("acc-1", "ellen_joe", catalog, input)
    expect(store.ready).toBe(true)
    expect(store.result?.damage?.finalDamage).toBeGreaterThan(0)

    store.updateStatValue("atk", 3456)
    await store.recalculate(catalog, input, { immediateAnalysis: true, persist: false })
    store.schedulePersist({ immediate: true })
    await new Promise(resolve => setTimeout(resolve, 20))

    // buildSelection MUST remain byte-for-byte untouched so drive disc import undo never conflicts!
    expect(localStorage.getItem(WEBAPP_BUILD_STORAGE_KEY)).toBe(sentinelBuild)
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3456)
    expect(readCustomAgentRecord("acc-2", "ellen_joe")).toBeNull()

    // Custom anomaly source snapshot is stored in custom-panels storage only
    const snap = savedCustomAnomalySourceSnapshotForAgent("acc-1", "ellen_joe")
    expect(snap?.agentId).toBe("ellen_joe")
    expect(snap?.outOfCombatPanel?.atk).toBe(3456)
  })

  it("clears deleted owner custom panels safely without throwing", async () => {
    await saveCustomAgentRecordLocked("acc-del", "ellen_joe", {
      panel: { hp: 10000, atk: 3000 },
      fourPieceSetId: "",
      twoPieceSetId: "",
      mainStats: { "4": "", "5": "", "6": "" },
      fourPieceRuntimeInputs: {},
      lastAnomalySourceSnapshot: null,
    })
    await saveCustomAgentRecordLocked("acc-keep", "ellen_joe", {
      panel: { hp: 10000, atk: 3100 },
      fourPieceSetId: "",
      twoPieceSetId: "",
      mainStats: { "4": "", "5": "", "6": "" },
      fourPieceRuntimeInputs: {},
      lastAnomalySourceSnapshot: null,
    })

    const removed = await clearCustomPanelsForOwnerSafe("acc-del")
    expect(removed).toBe(true)
    expect(readCustomAgentRecord("acc-del", "ellen_joe")).toBeNull()
    expect(readCustomAgentRecord("acc-keep", "ellen_joe")?.panel?.atk).toBe(3100)
    expect(Object.keys(readCustomPanelsDocument().byOwner)).toEqual(["acc-keep"])
  })

  it("preserves explicitly disabled 4pc effect rules via shared fourPieceRuntime helper", () => {
    const buff = {
      id: "driveDisc4pc:woodpecker_electro.self",
      sourceType: "driveDisc4pc",
      effects: [
        { id: "rule-a", type: "fixed", stat: "atkPct", value: 9, mode: "pct" },
        { id: "rule-b", type: "fixed", stat: "critRate", value: 8, mode: "flat" },
      ],
    }
    const normalized = normalizeFourPieceRuntimeForBuff(buff, {
      effects: {
        "rule-a": { enabled: false },
        "rule-b": { enabled: true },
      },
    })
    expect(normalized.effects["rule-a"].enabled).toBe(false)
    expect(normalized.effects["rule-b"].enabled).toBe(true)
  })

  it("validates workbench mode & custom panel records inside personal backup pre-check", () => {
    const baseBackup = (extraLocalStorage: Array<{ key: string; value: string }>) => ({
      format: "zzz-calculator-personal-backup",
      version: 1,
      createdAt: "2026-12-18T00:00:00.000Z",
      data: {
        inventory: {
          version: 1,
          currentOwnerId: "default",
          owners: [{ id: "default", label: "默认账号" }],
          driveDiscs: [],
          driveDiscLoadouts: [],
          imports: [],
        },
        localStorage: extraLocalStorage,
      },
    })

    // Old backup without new keys passes cleanly
    expect(() => validatePersonalBackup(baseBackup([]))).not.toThrow()

    // Valid new keys pass
    expect(() => validatePersonalBackup(baseBackup([
      { key: WORKBENCH_MODE_STORAGE_KEY, value: "customPanel" },
      {
        key: CUSTOM_PANELS_STORAGE_KEY,
        value: JSON.stringify({
          version: 1,
          byOwner: { default: { byAgent: { ellen_joe: { panel: { hp: 10000, atk: 3000 } } } } },
        }),
      },
    ]))).not.toThrow()

    // Invalid workbench mode fails pre-check
    expect(() => validatePersonalBackup(baseBackup([
      { key: WORKBENCH_MODE_STORAGE_KEY, value: "invalidMode" },
    ]))).toThrow(/工作台模式无效/)

    // Corrupted custom panels document fails pre-check
    expect(() => validatePersonalBackup(baseBackup([
      { key: CUSTOM_PANELS_STORAGE_KEY, value: JSON.stringify({ version: 99, byOwner: [] }) },
    ]))).toThrow(/自定义面板格式无效/)
  })

  it("recovers a same-tick stat edit across immediate reload before the 260ms debounce fires", async () => {
    const store1 = useCustomPanelStore()
    const input = sampleSharedInput("ellen_joe")
    await store1.loadForContext("acc-1", "ellen_joe", catalog, input)

    // Edit synchronously and simulate immediate browser reload before the 260ms save timer runs
    store1.updateStatValue("atk", 3580)
    expect(readCustomPanelSessionDraft("acc-1", "ellen_joe")?.record?.panel?.atk).toBe(3580)
    expect(readCustomAgentRecord("acc-1", "ellen_joe")).toBeNull()
    store1.cancelPendingWork()

    // Fresh store (simulating page reload) restores draft, recomputes anomaly snapshot, and commits locked save
    setActivePinia(createPinia())
    const store2 = useCustomPanelStore()
    await store2.loadForContext("acc-1", "ellen_joe", catalog, input)
    await store2.flushPendingSave()

    expect(store2.panel.atk).toBe(3580)
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3580)
    expect(savedCustomAnomalySourceSnapshotForAgent("acc-1", "ellen_joe")?.outOfCombatPanel?.atk).toBe(3580)
    expect(readCustomPanelSessionDraft("acc-1", "ellen_joe")).toBeNull()
    expect(store2.dirty).toBe(false)
  })

  it("never commits invalid values on valid-to-invalid transition and preserves dirty for newer edits", async () => {
    const store = useCustomPanelStore()
    const input = sampleSharedInput("ellen_joe")
    await store.loadForContext("acc-1", "ellen_joe", catalog, input)

    store.updateStatValue("atk", 3420)
    await store.recalculate(catalog, input, { persist: true })
    // Transition to invalid value before debounce fires
    store.updateStatValue("hp", -50)
    await store.recalculate(catalog, input, { persist: true })
    await store.flushPendingSave()

    expect(store.validationErrors.length).toBeGreaterThan(0)
    expect(store.dirty).toBe(true)
    const saved = readCustomAgentRecord("acc-1", "ellen_joe")
    expect(saved?.panel?.hp ?? 1).toBeGreaterThan(0)
    const draft = readCustomPanelSessionDraft("acc-1", "ellen_joe")
    expect(draft?.record?.panel?.hp ?? 1).toBeGreaterThan(0)
  })

  it("flushes previous agent edits cleanly on rapid agent switch without clobbering the next agent", async () => {
    const store = useCustomPanelStore()
    const ellenInput = sampleSharedInput("ellen_joe")
    const zhuInput = sampleSharedInput("zhu_yuan")

    await store.loadForContext("acc-1", "ellen_joe", catalog, ellenInput)
    store.updateStatValue("atk", 3610)
    // Switch agent immediately before 260ms debounce elapses
    await store.loadForContext("acc-1", "zhu_yuan", catalog, zhuInput)
    await store.flushPendingSave()

    expect(store.agentId).toBe("zhu_yuan")
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3610)
    expect(readCustomAgentRecord("acc-1", "zhu_yuan")).toBeNull()
  })

  it("detects two-tab conflict on reload without silently overwriting external changes", async () => {
    const store1 = useCustomPanelStore()
    const input = sampleSharedInput("ellen_joe")
    await store1.loadForContext("acc-1", "ellen_joe", catalog, input)
    store1.updateStatValue("atk", 3300)
    await store1.flushPendingSave()

    // Tab 1 starts editing (baseline = 3300) before 260ms save
    store1.updateStatValue("atk", 3400)
    store1.cancelPendingWork()

    // Tab 2 saves a different value (3900) to localStorage
    await saveCustomAgentRecordLocked("acc-1", "ellen_joe", {
      panel: { ...store1.baselinePanel, atk: 3900 },
      fourPieceSetId: "",
      twoPieceSetId: "",
      mainStats: { "4": "", "5": "", "6": "" },
      fourPieceRuntimeInputs: {},
      lastAnomalySourceSnapshot: null,
    })

    // Tab 1 reloads: must keep draft in memory, surface conflict notice, and NOT overwrite 3900
    setActivePinia(createPinia())
    const store2 = useCustomPanelStore()
    await store2.loadForContext("acc-1", "ellen_joe", catalog, input)
    expect(store2.panel.atk).toBe(3400)
    expect(store2.externalConflictNotice).toContain("其他标签页")
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3900)

    // Resolving with 'reload' discards draft and loads 3900
    await store2.resolveExternalConflict("reload")
    expect(store2.panel.atk).toBe(3900)
    expect(store2.externalConflictNotice).toBe("")
    expect(readCustomPanelSessionDraft("acc-1", "ellen_joe")).toBeNull()
  })

  it("prevents draft resurrection after owner deletion or external clear", async () => {
    const store1 = useCustomPanelStore()
    const input = sampleSharedInput("ellen_joe")
    await store1.loadForContext("acc-del", "ellen_joe", catalog, input)
    store1.updateStatValue("atk", 3333)
    await store1.flushPendingSave()

    // Create a pending draft on an already-saved record
    store1.updateStatValue("atk", 3444)
    expect(readCustomPanelSessionDraft("acc-del", "ellen_joe")?.record?.panel?.atk).toBe(3444)
    store1.cancelPendingWork()

    // Case A: owner deletion clears both localStorage and sessionStorage drafts
    await clearCustomPanelsForOwnerSafe("acc-del")
    expect(readCustomPanelSessionDraft("acc-del", "ellen_joe")).toBeNull()

    // Case B: simulate another tab clearing localStorage while this tab still holds a stale draft with non-empty baselineFingerprint
    await store1.loadForContext("acc-2", "ellen_joe", catalog, input)
    store1.updateStatValue("atk", 3555)
    await store1.flushPendingSave()
    store1.updateStatValue("atk", 3666)
    store1.cancelPendingWork()
    localStorage.removeItem(CUSTOM_PANELS_STORAGE_KEY)

    setActivePinia(createPinia())
    const store2 = useCustomPanelStore()
    await store2.loadForContext("acc-2", "ellen_joe", catalog, input)
    expect(store2.panel.atk).toBe(store2.baselinePanel.atk)
    expect(readCustomPanelSessionDraft("acc-2", "ellen_joe")).toBeNull()
    clearAllCustomPanelSessionDrafts()
    expect(sessionStorage.getItem(CUSTOM_PANEL_SESSION_DRAFTS_KEY)).toBeNull()
  })

  it("freezes auto-commits after conflict recovery so subsequent edits cannot silently overwrite external data", async () => {
    const store1 = useCustomPanelStore()
    const input = sampleSharedInput("ellen_joe")
    await store1.loadForContext("acc-1", "ellen_joe", catalog, input)
    store1.updateStatValue("atk", 3300)
    await store1.flushPendingSave()

    // Tab 1 stages draft 3555 on baseline 3300 and reloads before committing
    store1.updateStatValue("atk", 3555)
    store1.cancelPendingWork()

    // Tab 2 saves 3777
    await saveCustomAgentRecordLocked("acc-1", "ellen_joe", {
      panel: { ...store1.baselinePanel, atk: 3777 },
      fourPieceSetId: "",
      twoPieceSetId: "",
      mainStats: { "4": "", "5": "", "6": "" },
      fourPieceRuntimeInputs: {},
      lastAnomalySourceSnapshot: null,
    })

    // Reload triggers conflict
    setActivePinia(createPinia())
    const store2 = useCustomPanelStore()
    await store2.loadForContext("acc-1", "ellen_joe", catalog, input)
    expect(store2.panel.atk).toBe(3555)
    expect(store2.externalConflictNotice).toContain("其他标签页")

    // Editing another field (critRate) while conflicted MUST NOT overwrite 3777 or clear the notice
    store2.updateStatValue("critRate", 66.6)
    await store2.recalculate(catalog, input, { persist: true, immediatePersist: true })
    await store2.flushPendingSave()
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3777)
    expect(store2.externalConflictNotice).toContain("其他标签页")

    // External tab writes 3888 AND notifies via reloadFromExternalChange:
    // the first observed conflict baseline (3777) MUST remain frozen so a single overwrite click cannot silently clobber 3888!
    await saveCustomAgentRecordLocked("acc-1", "ellen_joe", {
      panel: { ...store1.baselinePanel, atk: 3888 },
      fourPieceSetId: "",
      twoPieceSetId: "",
      mainStats: { "4": "", "5": "", "6": "" },
      fourPieceRuntimeInputs: {},
      lastAnomalySourceSnapshot: null,
    })
    await store2.reloadFromExternalChange("acc-1")
    await store2.resolveExternalConflict("overwrite")
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3888)
    expect(store2.externalConflictNotice).toContain("其他标签页")

    // Confirming overwrite again against the newly observed version (3888) succeeds cleanly
    await store2.resolveExternalConflict("overwrite")
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3555)
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.critRate).toBe(66.6)
    expect(store2.externalConflictNotice).toBe("")
  })

function withMockWebLocks<T>(run: () => Promise<T>): Promise<T> {
  const original = Object.getOwnPropertyDescriptor(navigator, "locks")
  let queue: Promise<unknown> = Promise.resolve()
  Object.defineProperty(navigator, "locks", {
    configurable: true,
    value: {
      request: (_name: string, optsOrCb: any, maybeCb?: any) => {
        const cb = typeof optsOrCb === "function" ? optsOrCb : maybeCb
        const next = queue.then(() => cb({ name: _name }))
        queue = next.catch(() => {})
        return next
      },
    },
  })
  return run().finally(() => {
    if (original) Object.defineProperty(navigator, "locks", original)
    else delete (navigator as any).locks
  })
}

  it("blocks in-flight initial commit from resurrecting data after clearAllBrowserData", async () => {
    await withMockWebLocks(async () => {
      const store = useCustomPanelStore()
      const input = sampleSharedInput("ellen_joe")
      await store.loadForContext("acc-1", "ellen_joe", catalog, input)

      // Initial edit stages draft + epoch before clear runs
      store.updateStatValue("atk", 3999)

      // Clear acquires the global lock first; the queued commit waits behind it
      let releaseClearBlocker!: () => void
      const blockerEntered = new Promise<void>(resolve => {
        void withDriveDiscImportOwnerLock("acc-1", async () => {
          resolve()
          await new Promise<void>(done => { releaseClearBlocker = done })
        }, { purpose: "test-block" })
      })
      await blockerEntered

      const clearPromise = clearAllBrowserData()
      const pendingFlush = store.flushPendingSave()
      store.resetMemoryState()
      releaseClearBlocker()
      await Promise.all([clearPromise, pendingFlush])

      expect(readCustomAgentRecord("acc-1", "ellen_joe")).toBeNull()
      expect(readCustomPanelSessionDraft("acc-1", "ellen_joe")).toBeNull()
    })
  })

  it("chains same-tab sequential commits without self-conflict and keeps anomaly snapshots fresh", async () => {
    await withMockWebLocks(async () => {
      const store = useCustomPanelStore()
      const input = sampleSharedInput("ellen_joe")
      await store.loadForContext("acc-1", "ellen_joe", catalog, input)
      store.updateStatValue("atk", 3000)
      await store.flushPendingSave()

      // Block lock and enqueue two sequential edits (3100 -> 3200) on the same tab
      let releaseLock!: () => void
      const lockEntered = new Promise<void>(resolve => {
        void withDriveDiscImportOwnerLock("acc-1", async () => {
          resolve()
          await new Promise<void>(done => { releaseLock = done })
        }, { purpose: "test-seq" })
      })
      await lockEntered

      store.updateStatValue("atk", 3100)
      const flush1 = store.flushPendingSave()
      store.updateStatValue("atk", 3200)
      const flush2 = store.flushPendingSave()
      releaseLock()
      await Promise.all([flush1, flush2])

      expect(store.externalConflictNotice).toBe("")
      expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3200)

      // Same-tick edit -> flush -> cancel MUST still persist fresh anomaly snapshot (3999, not 3200)
      store.updateStatValue("atk", 3999)
      const flush3 = store.flushPendingSave()
      store.cancelPendingWork()
      await flush3
      expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3999)
      expect(savedCustomAnomalySourceSnapshotForAgent("acc-1", "ellen_joe")?.outOfCombatPanel?.atk).toBe(3999)

      // Shared buff change (+500 ATK) without editing custom panel MUST persist updated anomaly snapshot
      await store.loadForContext("acc-1", "ellen_joe", catalog, input)
      const baseInCombatAtk = savedCustomAnomalySourceSnapshotForAgent("acc-1", "ellen_joe")?.panel?.atk ?? 0
      expect(baseInCombatAtk).toBeGreaterThan(3900)
      const buffedInput = {
        ...input,
        combatBuffs: {
          ...input.combatBuffs,
          manualStats: [{ stat: "atkFlat", value: 500, mode: "flat" }],
        },
      }
      await store.loadForContext("acc-1", "ellen_joe", catalog, buffedInput)
      await store.flushPendingSave()
      const buffedSnapAtk = savedCustomAnomalySourceSnapshotForAgent("acc-1", "ellen_joe")?.panel?.atk ?? 0
      expect(buffedSnapAtk).toBeCloseTo(baseInCombatAtk + 500, 4)
    })
  })

  it("preserves exact energyRegen precision (2.496) without rounding across Orphie/Burnice step thresholds", async () => {
    const store = useCustomPanelStore()
    const orphieInput = {
      ...sampleSharedInput("orphie_magusa"),
      wEngineId: "zzz_wiki_1586",
      damage: {
        mode: "single",
        agentLevel: 60,
        target: {
          defense: 952.8,
          levelCoefficient: 794,
          stunMultiplierPercent: 150,
          resistanceByElement: { physical: 0, fire: 0, ice: 0, electric: 0, ether: 0, wind: 0 },
        },
        events: [
          {
            id: "orphie-direct",
            kind: "direct",
            damageElement: "fire",
            skillMultiplier: 1000,
            count: 1,
            stunned: true,
            critMode: "expected",
          },
        ],
      },
    }
    await store.loadForContext("acc-er", "orphie_magusa", catalog, orphieInput)
    expect(store.panel.energyRegen).toBeCloseTo(2.496, 6)
    expect(store.outOfCombat?.panel?.energyRegen).toBeCloseTo(2.496, 6)
    // Core F at 2.496 ER gives 440 ATK (not 460 from rounded 2.50)
    const inCombatAtkFromDefault = store.result?.inCombat?.panel?.atk ?? 0

    // Import from equipped must also keep 2.496
    await store.importFromEquipped({ ...store.outOfCombat.panel, energyRegen: 2.496 }, [])
    await store.flushPendingSave()
    expect(readCustomAgentRecord("acc-er", "orphie_magusa")?.panel?.energyRegen).toBeCloseTo(2.496, 6)
    expect(store.result?.inCombat?.panel?.atk).toBeCloseTo(inCombatAtkFromDefault, 6)

    // Reload from storage must keep 2.496 and identical in-combat ATK
    setActivePinia(createPinia())
    const store2 = useCustomPanelStore()
    await store2.loadForContext("acc-er", "orphie_magusa", catalog, orphieInput)
    expect(store2.panel.energyRegen).toBeCloseTo(2.496, 6)
    expect(store2.result?.inCombat?.panel?.atk).toBeCloseTo(inCombatAtkFromDefault, 6)
  })

  it("ignores external notifications for other agents and prevents historical-fingerprint spoofing across reloads", async () => {
    const store = useCustomPanelStore()
    const input = sampleSharedInput("ellen_joe")
    await store.loadForContext("acc-1", "ellen_joe", catalog, input)
    store.updateStatValue("atk", 3300)
    await store.flushPendingSave()

    // Editing ellen_joe while another tab updates zhu_yuan MUST NOT freeze ellen_joe
    store.updateStatValue("atk", 3400)
    await saveCustomAgentRecordLocked("acc-1", "zhu_yuan", {
      panel: { hp: 10000, atk: 2999 },
      fourPieceSetId: "",
      twoPieceSetId: "",
      mainStats: { "4": "", "5": "", "6": "" },
      fourPieceRuntimeInputs: {},
      lastAnomalySourceSnapshot: null,
    })
    await store.reloadFromExternalChange("acc-1")
    expect(store.externalConflictNotice).toBe("")
    await store.flushPendingSave()
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3400)

    // Historical transition (slot 4 "" -> "critRate") must NOT survive reload to spoof an external revert & re-apply
    store.updateMainStat("4", "critRate")
    await store.flushPendingSave()
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.mainStats?.["4"]).toBe("critRate")

    // External tab reverts slot 4 back to "" and this tab reloads
    const rec = readCustomAgentRecord("acc-1", "ellen_joe")!
    await saveCustomAgentRecordLocked("acc-1", "ellen_joe", { ...rec, mainStats: { ...rec.mainStats, "4": "" } })
    await store.loadForContext("acc-1", "ellen_joe", catalog, input, { forceReload: true })
    expect(store.mainStats["4"]).toBe("")

    // External tab sets slot 4 back to "critRate" while this tab edits slot 5 "iceDmg"
    await saveCustomAgentRecordLocked("acc-1", "ellen_joe", { ...rec, mainStats: { ...rec.mainStats, "4": "critRate" } })
    store.updateMainStat("5", "iceDmg")
    await store.flushPendingSave()
    // Must detect conflict instead of silently wiping external slot 4 = "critRate"
    expect(store.externalConflictNotice).toContain("其他标签页")
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.mainStats?.["4"]).toBe("critRate")
  })

  it("prevents two-tab snapshot ping-pong, refreshes pending commit on shared buff change, and clears snapshot on calc error", async () => {
    const baseInput = sampleSharedInput("ellen_joe")
    const buffedInput = {
      ...baseInput,
      combatBuffs: {
        ...baseInput.combatBuffs,
        manualStats: [{ stat: "atkFlat", value: 500, mode: "flat" }],
      },
    }

    // Tab A saves at baseInput (+0)
    const tabA = useCustomPanelStore()
    await tabA.loadForContext("acc-1", "ellen_joe", catalog, baseInput)
    tabA.updateStatValue("atk", 3300)
    await tabA.flushPendingSave()
    const snapAt3300 = savedCustomAnomalySourceSnapshotForAgent("acc-1", "ellen_joe")?.panel?.atk ?? 0

    // Tab B loads passively with +500 shared buff: passive load MUST NOT auto-write back and cause ping-pong
    setActivePinia(createPinia())
    const tabB = useCustomPanelStore()
    await tabB.loadForContext("acc-1", "ellen_joe", catalog, buffedInput)
    await tabB.flushPendingSave()
    expect(savedCustomAnomalySourceSnapshotForAgent("acc-1", "ellen_joe")?.panel?.atk).toBeCloseTo(snapAt3300, 4)

    // Edit ATK to 3456 and within debounce change shared buff +500: committed snapshot must reflect 3456 + 500
    tabB.updateStatValue("atk", 3456)
    await tabB.loadForContext("acc-1", "ellen_joe", catalog, buffedInput)
    await tabB.flushPendingSave()
    const expectedAtkWith500 = tabB.result?.inCombat?.panel?.atk ?? 0
    expect(savedCustomAnomalySourceSnapshotForAgent("acc-1", "ellen_joe")?.panel?.atk).toBeCloseTo(expectedAtkWith500, 4)

    // Broken shared input (calc error) must NOT carry forward stale anomaly snapshot on save
    const brokenInput = {
      ...baseInput,
      damage: {
        ...baseInput.damage,
        events: [{
          id: "bad-ref",
          kind: "direct",
          damageElement: "ice",
          skillRef: { agentSkillId: "nonexistent_agent", categoryId: "basic", moveId: "missing", rowId: "damage" },
          count: 1,
          stunned: true,
          critMode: "expected",
        }],
      },
    }
    await tabB.loadForContext("acc-1", "ellen_joe", catalog, brokenInput)
    tabB.updateStatValue("atk", 3488)
    await tabB.flushPendingSave()
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3488)
    expect(savedCustomAnomalySourceSnapshotForAgent("acc-1", "ellen_joe")).toBeNull()
  })

  it("isolates per-owner invalidation, blocks stale post-clear edits, surfaces quota errors, and advances draft baseline after commit", async () => {
    const input = sampleSharedInput("ellen_joe")

    // Case 1: deleting Owner B must NOT kill Owner A's pending save or draft
    const storeA = useCustomPanelStore()
    await storeA.loadForContext("acc-A", "ellen_joe", catalog, input)
    storeA.updateStatValue("atk", 3456)
    await clearCustomPanelsForOwnerSafe("acc-B")
    await storeA.flushPendingSave()
    expect(readCustomAgentRecord("acc-A", "ellen_joe")?.panel?.atk).toBe(3456)

    // Case 2: after clearAllBrowserData, editing another stat in stale mounted memory must NOT resurrect old panel
    await clearAllBrowserData()
    storeA.updateStatValue("critRate", 88.8)
    await storeA.flushPendingSave()
    expect(readCustomAgentRecord("acc-A", "ellen_joe")).toBeNull()
    expect(readCustomPanelSessionDraft("acc-A", "ellen_joe")).toBeNull()

    // Case 3: first save hitting localStorage quota error must preserve sessionStorage draft and surface persistError
    setActivePinia(createPinia())
    const storeQuota = useCustomPanelStore()
    const origSetItem = Storage.prototype.setItem
    const quotaSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key: string, value: string) {
      if (this === localStorage) {
        throw new DOMException("QuotaExceededError", "QuotaExceededError")
      }
      return origSetItem.call(this, key, value)
    })
    try {
      await storeQuota.loadForContext("acc-q", "ellen_joe", catalog, input)
      storeQuota.updateStatValue("atk", 3611)
      await storeQuota.flushPendingSave()
      expect(storeQuota.persistError).toMatch(/QuotaExceededError/)
      expect(readCustomPanelSessionDraft("acc-q", "ellen_joe")?.record?.panel?.atk).toBe(3611)
    } finally {
      quotaSpy.mockRestore()
    }

    // Case 4: first commit (3555) finishes while newer draft (3666) is staged -> reload recovers 3666 without false conflict
    await withMockWebLocks(async () => {
      setActivePinia(createPinia())
      const storeSeq = useCustomPanelStore()
      await storeSeq.loadForContext("acc-seq", "ellen_joe", catalog, input)

      let releaseLock!: () => void
      const lockEntered = new Promise<void>(resolve => {
        void withDriveDiscImportOwnerLock("acc-seq", async () => {
          resolve()
          await new Promise<void>(done => { releaseLock = done })
        }, { purpose: "test-baseline-advance" })
      })
      await lockEntered

      storeSeq.updateStatValue("atk", 3555)
      const firstCommit = storeSeq.flushPendingSave()
      // Edit 3666 stages draft while 3555 is still waiting for lock
      storeSeq.updateStatValue("atk", 3666)
      releaseLock()
      await firstCommit
      // Simulate immediate reload right after 3555 committed while 3666 is still only in sessionStorage draft
      storeSeq.cancelPendingWork()

      setActivePinia(createPinia())
      const reloaded = useCustomPanelStore()
      await reloaded.loadForContext("acc-seq", "ellen_joe", catalog, input)
      await reloaded.flushPendingSave()
      expect(reloaded.externalConflictNotice).toBe("")
      expect(reloaded.panel.atk).toBe(3666)
      expect(readCustomAgentRecord("acc-seq", "ellen_joe")?.panel?.atk).toBe(3666)
    })
  })

  it("开发工具每次代理 action 时，runtimeFor 仍按 Store 状态共享并保持实例隔离", async () => {
    const patchActionsLikePiniaDevtools = <T extends Record<string, any>>(target: T, actionNames: (keyof T)[]) => {
      for (const name of actionNames) {
        const original = target[name]
        ;(target as any)[name] = function (...args: any[]) {
          const tracked = new Proxy(target, {
            get(...trapArgs) {
              return Reflect.get(...trapArgs)
            },
            set(...trapArgs) {
              return Reflect.set(...trapArgs)
            },
          })
          return original.apply(tracked, args)
        }
      }
    }

    const actions = [
      "assertScenarioBaseline",
      "cancelPendingWork",
      "resetMemoryState",
      "setActiveAnalysisTab",
      "loadForContext",
      "recalculate",
      "scheduleAnalysis",
      "enqueueCommitJob",
      "stageAndPlanCommit",
      "flushPendingSave",
      "schedulePersist",
      "commitLocalMutation",
      "updateStatValue",
      "reloadFromExternalChange",
      "resolveExternalConflict",
    ] as const

    const input = sampleSharedInput("ellen_joe")
    const store = useCustomPanelStore()
    const other = useCustomPanelStore(createPinia())
    patchActionsLikePiniaDevtools(store, [...actions])
    patchActionsLikePiniaDevtools(other, [...actions])

    // 复现 Vite dev 下输入 3450：经由独立 action proxy 仍能重算、落盘并通过基线校验
    await store.loadForContext("acc-1", "ellen_joe", catalog, input)
    await other.loadForContext("acc-2", "ellen_joe", catalog, input)
    store.updateStatValue("atk", 3450)
    await store.flushPendingSave()
    expect(store.panel.atk).toBe(3450)
    expect(store.result?.outOfCombat?.panel?.atk).toBeCloseTo(3450, 4)
    expect(store.dirty).toBe(false)
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3450)
    expect(() => store.assertScenarioBaseline()).not.toThrow()

    // 外部修改触发冲突冻结，后续经由新 proxy 的自动保存不得覆盖，显式覆盖后恢复
    await saveCustomAgentRecordLocked("acc-1", "ellen_joe", {
      ...store.currentRecord,
      panel: { ...store.panel, atk: 3900 },
    })
    expect(() => store.assertScenarioBaseline()).toThrow("面板尚未保存或已被其他页面更新")
    store.updateStatValue("atk", 3600)
    await store.flushPendingSave()
    expect(store.externalConflictNotice).toContain("其他标签页已修改")
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3900)

    store.updateStatValue("atk", 3650)
    await store.flushPendingSave()
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3900)

    await store.resolveExternalConflict("overwrite")
    expect(store.externalConflictNotice).toBe("")
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3650)
    expect(() => store.assertScenarioBaseline()).not.toThrow()

    // 另一个 Pinia 实例保持完全隔离，互不干扰保存与取消
    other.updateStatValue("atk", 2800)
    await other.flushPendingSave()
    expect(readCustomAgentRecord("acc-2", "ellen_joe")?.panel?.atk).toBe(2800)
    expect(readCustomAgentRecord("acc-1", "ellen_joe")?.panel?.atk).toBe(3650)
    expect(store.panel.atk).toBe(3650)
    other.cancelPendingWork()
    expect(store.ready).toBe(true)
    expect(() => store.assertScenarioBaseline()).not.toThrow()
  })
})
