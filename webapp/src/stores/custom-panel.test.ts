import { afterEach, beforeEach, describe, expect, it } from "vitest"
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
    }, { allowOverwriteConflict: true })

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
})
