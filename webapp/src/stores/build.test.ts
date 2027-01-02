import { submitBuffDraft } from "./buff-test-fixture"
import { createPinia, setActivePinia } from "pinia"
import { beforeEach, describe, expect, it, vi } from "vitest"
import { fileURLToPath } from "node:url"
import path from "node:path"
import { buildMeta, calculateInCombatPanel, loadCalculatorContext } from "../../../backend/calculator.js"
import {
  APPLIED_DEFAULT_AGENT_STORAGE_KEY,
  activeDriveDisc4pcRuntimeInputs,
  clearAppliedDefaultAgentForOwner,
  defaultDamageConfig,
  hasAdminDefaultCalculation,
  markDefaultAgentAppliedForMeta,
  normalizeDamageModeForAgent,
  resolveBossTargetConfig,
  useBuildStore,
} from "@/stores/build"
import { useAccountStore } from "@/stores/account"
import { readBuildSelectionDocument, readLegacySelectionDocument } from '@runtime/build-storage'

function teammateWEngineMeta() {
  const teamWEngine = (id: string) => ({
    id,
    name: { zhCN: id },
    modification: { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
    effect: {
      teamBuff: {
        scope: "inCombat",
        effects: [{ id: `${id}-atk`, type: "fixed", stat: "atkFlat", value: 10 }],
      },
    },
  })
  return {
    agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
    wEngines: [
      { id: "engine_a", name: { zhCN: "当前音擎" } },
      teamWEngine("engine_team"),
      teamWEngine("engine_team_default"),
      teamWEngine("engine_team_invalid"),
    ],
    combatBuffs: [],
  }
}

function buffPickerMeta() {
  const ownBuff = { scope: "inCombat", effects: [] }
  return {
    agents: [{
      id: "agent_a",
      name: { zhCN: "角色 A" },
      combatBuffs: {
        corePassive: ownBuff,
        additionalAbility: ownBuff,
        skillBuffs: [{ id: "optional", ...ownBuff }],
      },
    }, { id: "agent_b", name: { zhCN: "角色 B" } }],
    wEngines: [
      { id: "engine_a", name: { zhCN: "当前音擎" }, effect: { selfBuff: ownBuff, teamBuff: ownBuff } },
      { id: "engine_team", name: { zhCN: "队友音擎" }, effect: { teamBuff: ownBuff } },
    ],
    teammateCombatBuffGroups: ["teammate_a", "teammate_b", "teammate_c"].map(id => ({
      id,
      name: { zhCN: id },
      buffs: [{ id: `${id}.core`, ...ownBuff }, { id: `${id}.cinema1`, ...ownBuff }],
    })),
    combatBuffs: [
      { id: "field.buff", sourceType: "field", effects: [] },
      { id: "boss.buff", sourceType: "boss", effects: [] },
    ],
  }
}

function legacyBuffPickerBuild() {
  const meta = buffPickerMeta()
  const store = useBuildStore()
  store.applyAgentConfig("agent_a", meta, { wEngineId: "engine_a" })
  store.selectedBuffIds = [
    "agent:agent_a.skill.optional",
    "teammate_a.core", "teammate_b.core", "teammate_c.cinema1",
    "field.buff", "boss.buff", "teammateDriveDisc4pc:team_set",
    "wEngine:engine_team.team", "custom.buff",
  ]
  store.manuallyUncheckedDefaultBuffIds = ["agent:agent_a.corePassive", "wEngine:engine_a.self"]
  store.addedBuffs = [
    { id: "custom.buff", sourceKind: "custom", stats: [{ stat: "atkFlat", value: 100 }] },
    { id: "wEngine:engine_team.team", sourceKind: "wEngineTeam", wEngineModificationLevel: 5 },
    { id: "teammateDriveDisc4pc:team_set", sourceKind: "teammateDriveDisc4pc", setId: "team_set", runtime: { coverage: 0.4 } },
  ]
  store.runtimeInputs = Object.fromEntries([
    ...store.selectedBuffIds,
    "agent:agent_a.corePassive", "agent:agent_a.additionalAbility",
    "wEngine:engine_a.self", "wEngine:engine_a.team", "teammate:teammate_a",
  ].map((id, index) => [id, { coverage: (index + 1) / 20 }]))
  return { store, meta }
}

// 只暂停第一次写入。测试决定何时放行，失败时也要释放队列并恢复浏览器环境。
async function withWriteLock(run: (lock: {
  entered: Promise<void>
  release: () => void
  names: string[]
}) => Promise<void>) {
  const original = Object.getOwnPropertyDescriptor(navigator, "locks")
  const names: string[] = []
  let notify!: () => void
  let release!: () => void
  const entered = new Promise<void>(resolve => { notify = resolve })
  const gate = new Promise<void>(resolve => { release = resolve })
  const request = async (name: string, options: unknown, callback?: () => unknown) => {
    names.push(name)
    if (names.length === 1) {
      notify()
      await gate
    }
    return typeof options === "function" ? options() : callback!()
  }
  Object.defineProperty(navigator, "locks", { configurable: true, value: { request } })
  try {
    await run({ entered, release, names })
  } finally {
    release()
    if (original) Object.defineProperty(navigator, "locks", original)
    else Reflect.deleteProperty(navigator, "locks")
  }
}

describe("build store", () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    localStorage.clear()
  })

  it.each([0, 1, 2])("preserves default-owner records on first alt save, legacy version %i", async version => {
    const key = "zzz-calculator.currentAccount.v1"
    const legacyKey = "zzz-calculator.homeSelection.v1"
    const initial = { currentAgentId: "agent_a", byAgent: { agent_a: { agentLevel: 43 }, agent_b: { agentLevel: 19 } } }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({ version: 1, ...initial }))
    if (!version) localStorage.removeItem(legacyKey)
    else localStorage.setItem(legacyKey, JSON.stringify({
      version, extra: { tag: 3 }, ...(version === 1 ? initial : { byOwner: { default: initial } }),
    }))
    const meta = buffPickerMeta()
    const open = (ownerId: string) => {
      setActivePinia(createPinia())
      localStorage.setItem(key, ownerId)
      const store = useBuildStore()
      store.initialize({}, meta, { ownerId, preserveSavedSelection: true })
      return store
    }
    expect(open("default").agentLevel).toBe(43)
    await open("alt").persist()
    const saved = readBuildSelectionDocument()
    expect(saved.byOwner?.alt?.byAgent?.agent_b).toBeUndefined()
    expect(saved.byOwner?.default?.byAgent?.agent_b.agentLevel).toBe(19)
    if (version) expect(JSON.parse(localStorage.getItem(legacyKey)!)).toMatchObject({
      extra: { tag: 3 }, byOwner: { default: initial },
    })
    expect(open("default").agentLevel).toBe(43)
  })

  it.each(["save", "undo", "rollback", "first-write"])("keeps legacy default builds across alt showcase %s", async action => {
    const buildKey = "zzz-calculator.webapp.build.v1"
    const homeKey = "zzz-calculator.homeSelection.v1"
    const meta = buffPickerMeta()
    const original = {
      version: 1, currentAgentId: "agent_a", future: "root",
      byAgent: {
        agent_a: { agentLevel: 43, lastAnomalySourceSnapshot: { extra: 7 } },
        agent_b: { agentLevel: 19, damage: { events: [{ extra: 8 }] } },
      },
    }
    const raw = JSON.stringify(original, null, 2)
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    localStorage.setItem(buildKey, raw)
    localStorage.removeItem(homeKey)
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify({
      version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "A" }, { id: "alt", label: "B" }],
      driveDiscs: [], driveDiscLoadouts: [], imports: [],
    }))
    const open = () => {
      setActivePinia(createPinia())
      const store = useBuildStore()
      store.initialize({}, meta, { ownerId: "default", preserveSavedSelection: true })
      return store.agentLevel
    }
    expect(open()).toBe(43)
    const accounts = useAccountStore()
    await accounts.load()
    await accounts.switchTo("alt")
    const { planEnkaImport, applyEnkaImportPlan } = await import("@/utils/enkaImport")
    const { undoLastEnkaImport } = await import("@runtime/enka-import-transaction")
    const uid = "1302309616"
    const plan = await planEnkaImport(uid, [{
      agentId: "agent_b", agentName: "角色 B", sourceUid: uid, agentLevel: 60, cinemaLevel: 6,
      coreSkillLevel: "F", skillLevels: { basic: 16 }, wEngine: null, driveDiscSourceCount: null, driveDiscPreset: null,
    }])
    if (action === "rollback" || action === "first-write") {
      const put = Storage.prototype.setItem
      let failed = false
      const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
        if (action === "first-write" ? key === buildKey : !failed && key === homeKey) {
          failed = true
          throw new Error("disk full")
        }
        put.call(this, key, value)
      })
      try {
        await expect(applyEnkaImportPlan(plan)).rejects.toThrow("disk full")
      } finally {
        spy.mockRestore()
      }
      expect(localStorage.getItem(buildKey)).toBe(raw)
      expect(localStorage.getItem(homeKey)).toBeNull()
      const { loadUserDriveDiscStoreFresh } = await import("@runtime/local-store.js")
      const { pendingDriveDiscImportJournal } = await import("@core/drive-disc-import/transaction-plan.js")
      expect(pendingDriveDiscImportJournal(await loadUserDriveDiscStoreFresh(), "alt")).toBeFalsy()
    } else {
      await applyEnkaImportPlan(plan)
      if (action === "undo") await undoLastEnkaImport("alt")
      const doc = readBuildSelectionDocument()
      expect(doc.future).toBe("root")
      expect(doc.byOwner.default.byAgent).toEqual(original.byAgent)
      if (action === "save") expect(doc.byOwner.alt.byAgent.agent_b.agentLevel).toBe(60)
    }
    await accounts.switchTo("default")
    expect(open()).toBe(43)
  })


  it("persists dormant anomaly CRIT choices for attribute, turbulence and release across reloads", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const agent = catalog.agentsMap.get("aria")
    const store = useBuildStore()
    store.applyAgentConfig("aria", meta, { wEngineId: "zzz_wiki_212" })
    store.setDamageConfig({ mode: "custom", selectedEventId: "attribute", events: [
      { id: "attribute", kind: "anomaly", settlementType: "attribute", anomalyEffect: "assault", critMode: "crit" },
      { id: "turbulence", kind: "anomaly", settlementType: "turbulence", anomalyEffect: "assault", elapsedSeconds: 0, critMode: "nonCrit" },
      { ...agent.defaultCalculationConfig.events[0], id: "release", critMode: "crit" },
    ] }, agent)
    await store.persist()
    setActivePinia(createPinia())
    const restored = useBuildStore()
    restored.initialize({}, meta)
    expect(restored.damageConfig.events.map((event: any) => event.critMode)).toEqual(["crit", "nonCrit", "crit"])
    expect(restored.damageConfig.events.map((event: any) => event.settlementType)).toEqual(["attribute", "turbulence", "release"])
  })

  it("resolves field requirements from saved slots even with all teammate buffs off", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const store = useBuildStore()
    const id = "field.critical_assault.v3_4.p3.jianfeng"
    store.applyAgentConfig("sunbringer", meta, { wEngineId: "zzz_wiki_2330" })
    await submitBuffDraft(store, {
      selectedBuffIds: [id],
      buffPickerState: { teammateSlots: [null, { teammateId: "robin", cinemaLevel: 0 }] },
    }, meta)
    setActivePinia(createPinia())
    const restored = useBuildStore()
    restored.initialize(catalog, meta, { preserveSavedSelection: true })
    const input = restored.buildInput(catalog, meta, [])
    expect(input.combatBuffs.teammateIds).toEqual(["robin"])
    const panel = calculateInCombatPanel(catalog, input)
    restored.buffPickerState = { teammateSlots: [null, null] }
    const empty = restored.buildInput(catalog, meta, [])
    expect(empty.combatBuffs.teammateIds).toEqual([])
    expect(empty.combatBuffs.activeBuffIds).toEqual(input.combatBuffs.activeBuffIds)
    const without = calculateInCombatPanel(catalog, empty)
    expect(panel.inCombat.panel.def - without.inCombat.panel.def).toBeCloseTo(panel.outOfCombat.panel.def * 0.15)
    restored.selectedBuffIds = [id, "robin.special.guardian_aria"]
    expect(restored.fieldTeammateIds(meta)).toEqual([])
    restored.buffPickerState = null
    expect(restored.fieldTeammateIds(meta)).toEqual(["robin"])
    restored.selectedBuffIds = ["robin.special.guardian_aria"]
    expect(restored.buildInput(catalog, meta, []).combatBuffs.teammateIds).toBeUndefined()
  })

  it("restores Robin's skill tier from the second slot, even with her C6 Buff unchecked", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const store = useBuildStore()
    const special = "robin.special.guardian_aria"
    store.applyAgentConfig("claret", meta, { wEngineId: "zzz_wiki_2188" })
    await submitBuffDraft(store, {
      selectedBuffIds: [special, "robin.core_guardian_aria_beat"],
      buffPickerState: { teammateSlots: [null, { teammateId: "robin", cinemaLevel: 6 }] },
    }, meta)
    setActivePinia(createPinia())
    const restored = useBuildStore()
    restored.initialize(catalog, meta, { preserveSavedSelection: true })
    const request = restored.buildInput(catalog, meta, [])
    expect(request.combatBuffs.teammateCinemaLevels).toEqual({ robin: 6 })
    const result = calculateInCombatPanel(catalog, request)
    expect(result.inCombat.activeEffects.find((buff: any) => buff.key === special).stats[0].value).toBe(1150)
    restored.buffPickerState = null
    restored.selectedBuffIds = [special, "robin.cinema_6.sky_bird_destination"]
    expect(restored.buildInput(catalog, meta, []).combatBuffs.teammateCinemaLevels).toEqual({ robin: 6 })
  })

  it("drops both legacy teammate level formats on load and save without an import", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const store = useBuildStore()
    const id = "yaojiayin.special_aria_buff"
    const legacy = {
      [id]: {
        yaojiayin_special_aria_dmg_bonus: { sourceValue: 7, coverage: 0 },
        effects: { yaojiayin_special_aria_crit_dmg: { sourceValue: 9, coverage: 0.5 } },
      },
      "robin.special.guardian_aria": { robin_special_guardian_aria_def: { sourceValue: 25000 } },
    }
    const clean = {
      [id]: {
        yaojiayin_special_aria_dmg_bonus: { coverage: 0 },
        effects: { yaojiayin_special_aria_crit_dmg: { coverage: 0.5 } },
      },
      "robin.special.guardian_aria": legacy["robin.special.guardian_aria"],
    }
    store.applyAgentConfig("claret", meta, { selectedBuffIds: [id], runtimeInputs: legacy })
    expect(store.runtimeInputs).toEqual(clean)
    await store.saveBuffState({ selectedBuffIds: [id], runtimeInputs: legacy }, meta, {
      expectedBuild: readBuildSelectionDocument(), expectedLegacy: readLegacySelectionDocument(), validate: async () => {},
    })
    expect(readBuildSelectionDocument().byOwner.default.byAgent.claret.combat.runtimeInputs).toEqual(clean)
    expect(legacy[id].yaojiayin_special_aria_dmg_bonus.sourceValue).toBe(7)
  })

  it("persists picker slots per account and character without collapsing empty positions", async () => {
    const meta = buffPickerMeta()
    localStorage.setItem("zzz-calculator.currentAccount.v1", "alice")
    const store = useBuildStore()
    store.applyAgentConfig("agent_a", meta, { wEngineId: "engine_a" })
    const firstState = { teammateSlots: [null, { teammateId: "teammate_b", cinemaLevel: 4 }], origin: "legacyUser" as const }
    await submitBuffDraft(store, { selectedBuffIds: store.activeBuffIds(meta), buffPickerState: firstState }, meta)
    store.selectAgent("agent_b", meta)
    expect(store.buffPickerState).toBeNull()
    await submitBuffDraft(store, { selectedBuffIds: [], buffPickerState: {
      teammateSlots: [{ teammateId: "teammate_a", cinemaLevel: 1 }, null],
    } }, meta)
    store.selectAgent("agent_a", meta)
    expect(store.buffPickerState?.teammateSlots).toEqual(firstState.teammateSlots)
    await submitBuffDraft(store, { selectedBuffIds: store.activeBuffIds(meta) }, meta)
    expect(store.buffPickerState?.teammateSlots).toEqual(firstState.teammateSlots)

    for (const key of ["zzz-calculator.webapp.build.v1", "zzz-calculator.homeSelection.v1"]) {
      const config = JSON.parse(localStorage.getItem(key)!).byOwner.alice.byAgent.agent_a
      expect(config.buffPickerState.teammateSlots).toEqual(firstState.teammateSlots)
      expect(config.combat.buffPickerState).toBeUndefined()
    }
    localStorage.setItem("zzz-calculator.currentAccount.v1", "bob")
    store.initialize({}, meta)
    expect(store.buffPickerState).toBeNull()
    localStorage.setItem("zzz-calculator.currentAccount.v1", "alice")
    setActivePinia(createPinia())
    const restored = useBuildStore()
    restored.initialize({}, meta)
    expect(restored.buffPickerState?.teammateSlots).toEqual(firstState.teammateSlots)
  })

  it('keeps both saved documents and the visible build intact when the second Buff write fails, then retries', async () => {
    const meta = buffPickerMeta()
    const store = useBuildStore()
    store.applyAgentConfig('agent_a', meta, { wEngineId: 'engine_a' })
    await store.persist()
    const before = store.buffSaveFingerprint()
    const expectedBuild = readBuildSelectionDocument()
    const expectedLegacy = readLegacySelectionDocument()
    const payload = { selectedBuffIds: [...store.activeBuffIds(meta), 'field.buff'], addedBuffs: [], runtimeInputs: {},
      buffPickerState: { teammateSlots: [{ teammateId: 'teammate_a', cinemaLevel: 2 }, null] } }
    const original = Storage.prototype.setItem
    let failed = false
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (key, value) {
      if (key === 'zzz-calculator.homeSelection.v1' && !failed) { failed = true; throw new Error('quota-test') }
      original.call(this, key, value)
    })
    const options = { expectedBuild, expectedLegacy, validate: async () => {} }
    await expect(store.saveBuffState(payload, meta, options)).rejects.toThrow('quota-test')
    spy.mockRestore()
    expect(store.buffSaveFingerprint()).toBe(before)
    expect(readBuildSelectionDocument()).toEqual(expectedBuild)
    expect(readLegacySelectionDocument()).toEqual(expectedLegacy)
    await store.saveBuffState(payload, meta, options)
    expect(store.selectedBuffIds).toContain('field.buff')
    store.applyAgentConfig('agent_a', meta, readBuildSelectionDocument().byOwner.default.byAgent.agent_a)
    expect(store.buffPickerState?.teammateSlots[0]?.cinemaLevel).toBe(2)
  })

  it('replaces cleared Enka overrides in visible state after a successful resync save', async () => {
    const meta = buffPickerMeta(); const store = useBuildStore()
    store.applyAgentConfig('agent_a', meta, { wEngineId: 'engine_a' })
    await store.persist()
    const payload = { selectedBuffIds: [...store.activeBuffIds(meta)], addedBuffs: [], runtimeInputs: {},
      buffPickerState: { teammateSlots: [{ teammateId: 'teammate_a', cinemaLevel: 1 }, null],
        enka: { version: 1, ownerId: 'default', uid: '123456789', owners: { 'cinema:teammate_a': 'teammate_a' },
          applied: { 'cinema:teammate_a': 1 }, overrides: { 'cinema:teammate_a': 1 } } } }
    const options = () => ({ expectedBuild: readBuildSelectionDocument(), expectedLegacy: readLegacySelectionDocument(), validate: async () => {} })
    await store.saveBuffState(payload, meta, options())
    const reset = JSON.parse(JSON.stringify(payload))
    reset.buffPickerState.teammateSlots[0].cinemaLevel = 0
    reset.buffPickerState.enka.applied['cinema:teammate_a'] = 0
    reset.buffPickerState.enka.overrides = {}
    await store.saveBuffState(reset, meta, options())
    expect(store.buffPickerState?.teammateSlots).toEqual(reset.buffPickerState.teammateSlots)
    expect(store.buffPickerState?.enka).toEqual(reset.buffPickerState.enka)
    expect(readBuildSelectionDocument().byOwner.default.byAgent.agent_a.buffPickerState).toEqual(store.buffPickerState)
  })

  it('rejects a stale Buff draft before replacing a concurrent document', async () => {
    const meta = buffPickerMeta(); const store = useBuildStore()
    store.applyAgentConfig('agent_a', meta, { wEngineId: 'engine_a' })
    await store.persist()
    const expectedBuild = readBuildSelectionDocument(); const expectedLegacy = readLegacySelectionDocument()
    localStorage.setItem('zzz-calculator.homeSelection.v1', JSON.stringify({ concurrent: true }))
    await expect(store.saveBuffState({ selectedBuffIds: ['field.buff'] }, meta, {
      expectedBuild, expectedLegacy, validate: async () => {},
    })).rejects.toThrow('配置在保存期间')
    expect(JSON.parse(localStorage.getItem('zzz-calculator.homeSelection.v1')!)).toEqual({ concurrent: true })
    expect(store.selectedBuffIds).not.toContain('field.buff')
  })

  it("rejects a Buff draft when both documents were captured after a different tab saved", async () => {
    const meta = buffPickerMeta()
    const store = useBuildStore()
    store.initialize({}, meta)
    await store.persist()
    const other = useBuildStore(createPinia())
    other.initialize({}, meta)
    other.cinemaLevel = 6
    await other.persist()

    // 打开弹窗等待库存期间，另页已提交。此时两份文档一致，但本页角色仍是旧版本。
    await expect(store.saveBuffState({ selectedBuffIds: ["field.buff"] }, meta, {
      expectedBuild: readBuildSelectionDocument(), expectedLegacy: readLegacySelectionDocument(), validate: async () => {},
    })).rejects.toThrow("已被其他页面或导入更新")
    for (const doc of [readBuildSelectionDocument(), readLegacySelectionDocument()]) {
      expect(doc.byOwner.default.byAgent.agent_a.cinemaLevel).toBe(6)
    }
    expect(store.selectedBuffIds).not.toContain("field.buff")
  })

  it("detects legacy three-owner selections read-only without mutating store or storage", () => {
    const { store, meta } = legacyBuffPickerBuild()
    const beforeBuild = localStorage.getItem("zzz-calculator.webapp.build.v1")
    const beforeLegacy = localStorage.getItem("zzz-calculator.homeSelection.v1")
    const beforeIds = [...store.selectedBuffIds]
    const beforeAdded = [...store.addedBuffs]

    expect(store.needsLegacyTeammateReset(meta)).toBe(true)
    expect(store.selectedBuffIds).toEqual(beforeIds)
    expect(store.addedBuffs).toEqual(beforeAdded)
    expect(store.buffPickerState).toBeNull()
    expect(localStorage.getItem("zzz-calculator.webapp.build.v1")).toBe(beforeBuild)
    expect(localStorage.getItem("zzz-calculator.homeSelection.v1")).toBe(beforeLegacy)
  })

  it("resets legacy three-owner selections before editing while retaining both own Buff tabs exactly", async () => {
    const { store, meta } = legacyBuffPickerBuild()
    const ownIds = ["agent:agent_a.skill.optional", "agent:agent_a.additionalAbility", "wEngine:engine_a.team"]
    const ownRuntimeIds = [...ownIds, "agent:agent_a.corePassive", "wEngine:engine_a.self"]
    const expectedRuntime = Object.fromEntries(ownRuntimeIds.map(id => [id, store.runtimeInputs[id]]))
    const unchecked = [...store.manuallyUncheckedDefaultBuffIds]
    expect(await store.prepareBuffPicker(meta)).toBe(true)
    expect(store.activeBuffIds(meta)).toEqual(expect.arrayContaining(ownIds))
    expect(store.activeBuffIds(meta)).toHaveLength(ownIds.length)
    expect(store.selectedBuffIds).toEqual(["agent:agent_a.skill.optional"])
    expect(store.manuallyUncheckedDefaultBuffIds).toEqual(unchecked)
    expect(store.runtimeInputs).toEqual(expectedRuntime)
    expect(store.addedBuffs).toEqual([])
    expect(store.buffPickerState).toEqual({ teammateSlots: [null, null] })

    // No apply call follows: canceling the new picker cannot restore old Buffs.
    for (const key of ["zzz-calculator.webapp.build.v1", "zzz-calculator.homeSelection.v1"]) {
      const config = JSON.parse(localStorage.getItem(key)!).byOwner.default.byAgent.agent_a
      expect(config.combat.activeBuffIds).toEqual(["agent:agent_a.skill.optional"])
      expect(config.combat.runtimeInputs).toEqual(expectedRuntime)
      expect(config.combat.addedBuffs).toEqual([])
      expect(config.combat.manuallyUncheckedDefaultBuffIds).toEqual(unchecked)
      expect(config.buffPickerState).toEqual({ teammateSlots: [null, null] })
    }
    setActivePinia(createPinia())
    const restored = useBuildStore()
    restored.initialize({}, meta)
    expect(restored.activeBuffIds(meta)).toEqual(store.activeBuffIds(meta))
    expect(restored.runtimeInputs).toEqual(expectedRuntime)
    expect(await restored.prepareBuffPicker(meta)).toBe(false)
  })

  it("preserves a currently equipped engine team effect activated by a legacy added-only reference", async () => {
    const { store, meta } = legacyBuffPickerBuild()
    store.manuallyUncheckedDefaultBuffIds.push("wEngine:engine_a.team")
    store.addedBuffs.push({ id: "wEngine:engine_a.team", sourceKind: "wEngineTeam", runtime: { coverage: 0.35 } })
    delete store.runtimeInputs["wEngine:engine_a.team"]
    expect(store.activeBuffIds(meta)).toContain("wEngine:engine_a.team")
    await store.prepareBuffPicker(meta)
    expect(store.addedBuffs).toEqual([])
    expect(store.activeBuffIds(meta)).toContain("wEngine:engine_a.team")
    expect(store.manuallyUncheckedDefaultBuffIds).toContain("wEngine:engine_a.team")
    expect(store.runtimeInputs["wEngine:engine_a.team"]).toEqual({ coverage: 0.35 })
  })

  it("does not reset two-owner legacy selections or configurations already using picker slots", async () => {
    const { store, meta } = legacyBuffPickerBuild()
    store.selectedBuffIds = ["teammate_a.core", "teammate_a.cinema1", "teammate_b.core", "field.buff"]
    const before = JSON.parse(JSON.stringify(store.$state))
    expect(await store.prepareBuffPicker(meta)).toBe(false)
    expect(store.$state).toEqual(before)
    expect(localStorage.getItem("zzz-calculator.webapp.build.v1")).toBeNull()
    store.selectedBuffIds.push("teammate_c.core")
    store.buffPickerState = { teammateSlots: [null, null] }
    const withState = JSON.parse(JSON.stringify(store.$state))
    expect(await store.prepareBuffPicker(meta)).toBe(false)
    expect(store.$state).toEqual(withState)
  })

  it("leaves the legacy selection intact when reset persistence fails and supports retry", async () => {
    const { store, meta } = legacyBuffPickerBuild()
    await store.persist()
    const before = JSON.parse(JSON.stringify(store.$state))
    const beforeSaved = localStorage.getItem("zzz-calculator.webapp.build.v1")
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => {
      throw new Error("保存空间不足")
    })
    try {
      await expect(store.prepareBuffPicker(meta)).rejects.toThrow("保存空间不足")
      expect(store.$state).toEqual(before)
      expect(localStorage.getItem("zzz-calculator.webapp.build.v1")).toBe(beforeSaved)
    } finally {
      write.mockRestore()
    }
    expect(await store.prepareBuffPicker(meta)).toBe(true)
    expect(store.buffPickerState).toEqual({ teammateSlots: [null, null] })
  })

  it("rolls back the first reset document if writing the legacy copy fails", async () => {
    const { store, meta } = legacyBuffPickerBuild()
    await store.persist()
    const before = JSON.parse(JSON.stringify(store.$state))
    const keys = ["zzz-calculator.webapp.build.v1", "zzz-calculator.homeSelection.v1"]
    const beforeDocuments = keys.map(key => localStorage.getItem(key))
    const originalSetItem = Storage.prototype.setItem
    let failLegacyWrite = true
    const write = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === keys[1] && failLegacyWrite) {
        failLegacyWrite = false
        throw new Error("旧版配置保存失败")
      }
      return originalSetItem.call(this, key, value)
    })
    try {
      await expect(store.prepareBuffPicker(meta)).rejects.toThrow("旧版配置保存失败")
      expect(store.$state).toEqual(before)
      expect(keys.map(key => localStorage.getItem(key))).toEqual(beforeDocuments)
      expect(await store.prepareBuffPicker(meta)).toBe(true)
    } finally {
      write.mockRestore()
    }
  })

  it("does not overwrite a different agent while the reset save is pending", async () => {
    const { store, meta } = legacyBuffPickerBuild()
    await withWriteLock(async ({ release }) => {
      const pending = store.prepareBuffPicker(meta)
      expect(store.selectedBuffIds).toContain("teammate_c.cinema1")
      store.applyAgentConfig("agent_b", meta, {
        selectedBuffIds: ["teammate_b.core"],
        buffPickerState: { teammateSlots: [{ teammateId: "teammate_b", cinemaLevel: 2 }, null] },
      })
      const switchedState = JSON.parse(JSON.stringify(store.$state))
      release()
      expect(await pending).toBe(false)
      expect(store.$state).toEqual(switchedState)
      const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1")!)
      expect(saved.byOwner.default.byAgent.agent_a.buffPickerState).toEqual({ teammateSlots: [null, null] })
      expect(saved.byOwner.default.currentAgentId).toBe("agent_b")
    })
  })

  it("rejects a queued reset or stale auto-save when another tab switches accounts or imports new config", async () => {
    const { store, meta } = legacyBuffPickerBuild()
    await withWriteLock(async ({ release }) => {
      const pending = store.prepareBuffPicker(meta)
      localStorage.setItem("zzz-calculator.currentAccount.v1", "other")
      const beforeState = JSON.parse(JSON.stringify(store.$state))
      release()
      await expect(pending).rejects.toThrow("已切换当前账号")
      expect(store.$state).toEqual(beforeState)
      expect(localStorage.getItem("zzz-calculator.webapp.build.v1")).toBeNull()
      expect(store.externalSyncConflict).toContain("已切换当前账号")
    })

    // Same-account external import updates agent_a behind this tab's back -> blocks clobbering
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    setActivePinia(createPinia())
    const liveTab = useBuildStore()
    liveTab.initialize({}, meta, { ownerId: "default" })
    await liveTab.persist()
    const importedDoc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1")!)
    importedDoc.byOwner.default.byAgent[liveTab.agentId].cinemaLevel = 6
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(importedDoc))

    await expect(liveTab.persist()).rejects.toThrow("已被其他页面或导入更新")
    expect(JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1")!).byOwner.default.byAgent[liveTab.agentId].cinemaLevel).toBe(6)
  })

  it("keeps real calculation input and damage unchanged when only picker presentation state changes", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const sample = catalog.examples.yeShunguang.input
    const store = useBuildStore()
    store.applyAgentConfig(sample.agentId, meta, {
      ...sample,
      combat: { activeBuffIds: sample.combatBuffs?.activeBuffIds ?? [], runtimeInputs: sample.combatBuffs?.runtimeInputs ?? {} },
    })
    const before = store.buildInput(catalog, meta, sample.driveDiscs ?? [])
    const resultBefore = calculateInCombatPanel(catalog, before)
    await submitBuffDraft(store, {
      selectedBuffIds: store.activeBuffIds(meta),
      buffPickerState: { teammateSlots: [{ teammateId: "rina", cinemaLevel: 6 }, null] },
    }, meta)
    const after = store.buildInput(catalog, meta, sample.driveDiscs ?? [])
    expect(after).toEqual(before)
    expect(calculateInCombatPanel(catalog, after)).toEqual(resultBefore)
    expect(after).not.toHaveProperty("buffPickerState")
    expect(after.combatBuffs).not.toHaveProperty("buffPickerState")
  })

  it("defaults potential characters to their authored level and keeps ordinary characters at P0", () => {
    const potentialAgent = {
      id: "potential_agent",
      name: { zhCN: "潜能角色" },
      potentialVision: { defaultLevel: 6, maxLevel: 6 },
    }
    const ordinaryAgent = { id: "ordinary_agent", name: { zhCN: "普通角色" } }
    const meta = {
      agents: [potentialAgent, ordinaryAgent],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    const store = useBuildStore()

    store.initialize({}, meta)
    expect(store.agentId).toBe("potential_agent")
    expect(store.potentialLevel).toBe(6)
    expect(store.buildInput({}, meta, []).potentialLevel).toBe(6)

    store.selectAgent("ordinary_agent", meta)
    expect(store.potentialLevel).toBe(0)
    store.setPotentialLevel(6, meta)
    expect(store.potentialLevel).toBe(0)
  })

  it("persists potential level per owner and agent while old saves use the authored default", () => {
    localStorage.setItem("zzz-calculator.currentAccount.v1", "alice")
    const potentialAgent = {
      id: "potential_agent",
      name: { zhCN: "潜能角色" },
      potentialVision: { defaultLevel: 6, maxLevel: 6 },
    }
    const meta = {
      agents: [potentialAgent],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "alice",
      byOwner: {
        alice: {
          currentAgentId: "potential_agent",
          byAgent: { potential_agent: { wEngineId: "engine_a" } },
        },
      },
    }))
    const store = useBuildStore()

    store.initialize({}, meta)
    expect(store.potentialLevel).toBe(6)
    store.setPotentialLevel(0, meta)
    expect(store.potentialLevel).toBe(0)

    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    expect(saved.byOwner.alice.byAgent.potential_agent.potentialLevel).toBe(0)
    setActivePinia(createPinia())
    const restored = useBuildStore()
    restored.initialize({}, meta)
    expect(restored.potentialLevel).toBe(0)
  })

  it("does not inherit another owner's potential level when the current owner has no build", async () => {
    localStorage.setItem("zzz-calculator.currentAccount.v1", "bob")
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "alice",
      byOwner: {
        alice: {
          currentAgentId: "potential_agent",
          byAgent: {
            potential_agent: { wEngineId: "engine_a", potentialLevel: 0 },
          },
        },
      },
    }))
    const potentialAgent = {
      id: "potential_agent",
      name: { zhCN: "潜能角色" },
      potentialVision: { defaultLevel: 6, maxLevel: 6 },
    }
    const meta = {
      agents: [potentialAgent],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    const store = useBuildStore()

    store.initialize({}, meta)
    expect(store.potentialLevel).toBe(6)
    await store.persist()

    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    expect(saved.byOwner.alice.byAgent.potential_agent.potentialLevel).toBe(0)
    expect(saved.byOwner.bob.byAgent.potential_agent.potentialLevel).toBe(6)
  })

  it("switches an active admin default when potential level changes", () => {
    const agent = {
      id: "potential_agent",
      potentialVision: { defaultLevel: 6, maxLevel: 6 },
      defaultCalculationConfig: {
        mode: "custom",
        selectedEventId: "p0-hit",
        events: [{ id: "p0-hit", kind: "direct", skillMultiplier: 100, count: 1 }],
        potentialVariants: [{
          minPotentialLevel: 1,
          maxPotentialLevel: 6,
          mode: "custom",
          selectedEventId: "p1-hit",
          events: [{ id: "p1-hit", kind: "direct", skillMultiplier: 200, count: 1 }],
        }],
      },
    }
    const meta = { agents: [agent], wEngines: [], combatBuffs: [] }
    const store = useBuildStore()

    store.applyAgentConfig(agent.id, meta)
    store.setDamageConfig({ mode: "adminDefault" }, agent)
    expect(store.damageConfig.selectedEventId).toBe("p1-hit")
    store.setPotentialLevel(0, meta)
    expect(store.damageConfig.selectedEventId).toBe("p0-hit")
  })

  it("keeps authored final skill levels for armorer cinema variants", () => {
    const agent = {
      id: "claret",
      specialty: "armorer",
      defaultCalculationConfig: {
        mode: "custom",
        selectedEventId: "sharp-hit",
        events: [{ id: "sharp-hit", kind: "sharp", skillMultiplier: 100, count: 1 }],
        variants: [
          {
            cinemaLevel: 3,
            selectedEventId: "sharp-hit",
            skillLevelsByCategory: { basic: 14, dodge: 14, assist: 14, special: 14, chain: 14 },
            events: [{ id: "sharp-hit", kind: "sharp", skillMultiplier: 100, count: 1 }],
          },
          {
            cinemaLevel: 5,
            selectedEventId: "sharp-hit",
            skillLevelsByCategory: { basic: 16, dodge: 16, assist: 16, special: 16, chain: 16 },
            events: [{ id: "sharp-hit", kind: "sharp", skillMultiplier: 100, count: 1 }],
          },
        ],
      },
    }
    const meta = { agents: [agent], wEngines: [], combatBuffs: [] }
    const store = useBuildStore()

    store.applyAgentConfig(agent.id, meta)
    expect(store.skillLevels.basic).toBe(12)
    store.setCinemaLevel(3, meta)
    expect(store.skillLevels.basic).toBe(14)
    expect(store.buildInput({}, meta, []).damage.skillLevelsByCategory.basic).toBe(14)
    store.setCinemaLevel(5, meta)
    expect(store.skillLevels.basic).toBe(16)
    store.updateSkillLevel("basic", 13)
    store.setCinemaLevel(6, meta)
    expect(store.skillLevels.basic).toBe(13)
    store.updateSkillLevels({ basic: 15, dodge: 11 })
    expect(store.skillLevels.basic).toBe(15)
    expect(store.skillLevels.dodge).toBe(11)
    expect(store.damageConfig.skillLevelsByCategory).toMatchObject({ basic: 15, dodge: 11 })
    store.updateSkillLevel("basic", 13)
    store.setDamageConfig({ mode: "custom", events: [{ id: "custom", kind: "sharp", skillMultiplier: 100 }] }, agent)
    store.setDamageConfig({ mode: "adminDefault" }, agent)
    expect(store.skillLevels.basic).toBe(16)
  })

  it("migrates an old armorer admin snapshot that stored every skill at level 12", () => {
    const agent = {
      id: "claret",
      specialty: "armorer",
      defaultCalculationConfig: {
        mode: "custom",
        selectedEventId: "sharp-hit",
        events: [{ id: "sharp-hit", kind: "sharp", skillMultiplier: 100, count: 1 }],
        variants: [{
          cinemaLevel: 3,
          selectedEventId: "sharp-hit",
          skillLevelsByCategory: { basic: 14, dodge: 14, assist: 14, special: 14, chain: 14 },
          events: [{ id: "sharp-hit", kind: "sharp", skillMultiplier: 100, count: 1 }],
        }],
      },
    }
    const meta = { agents: [agent], wEngines: [], combatBuffs: [] }
    const store = useBuildStore()

    store.applyAgentConfig(agent.id, meta, {
      cinemaLevel: 3,
      skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
      damage: { mode: "adminDefault", skillLevelsByCategory: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 } },
    })

    expect(store.skillLevels).toMatchObject({ basic: 14, special: 14, chain: 14 })
    expect(store.damageConfig.skillLevelsByCategory).toMatchObject({ basic: 14, special: 14, chain: 14 })
  })

  it("builds a damage input with visual-era defaults preserved", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{
        id: "agent_a",
        name: { zhCN: "角色 A" },
        coreSkill: { levels: [{ level: "F", label: { zhCN: "F" } }] },
        combatBuffs: {
          corePassive: { scope: "inCombat", effects: [] },
          additionalAbility: { scope: "inCombat", effects: [] },
          skillBuffs: [
            { id: "skill-on", scope: "inCombat", defaultChecked: true, effects: [] },
            { id: "skill-off", scope: "inCombat", defaultChecked: false, effects: [] },
          ],
          cinemaBuffs: [{ scope: "inCombat", cinemaLevel: 1, effects: [] }],
        },
        defaultCalculationConfig: {
          selectedEventId: "default-hit",
          events: [{ id: "default-hit", kind: "direct", skillMultiplier: 100 }],
        },
      }],
      wEngines: [{
        id: "engine_a",
        name: { zhCN: "音擎 A" },
        effect: { selfBuff: { scope: "inCombat", effects: [] } },
        modification: { minLevel: 1, maxLevel: 5 },
      }],
      combatBuffs: [{ id: "teammate_buff", effects: [] }],
    }
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"
    store.coreSkillLevel = "F"
    store.cinemaLevel = 1
    store.selectedBuffIds = ["teammate_buff"]

    const input = store.buildInput({}, meta, [])
    expect(input.damage.selectedEventId).toBe("default-hit")
    expect(input.damage.target.stunned).toBeUndefined()
    expect(input.damage.events[0].stunned).toBe(true)
    expect(input.combatBuffs.activeBuffIds).toContain("agent:agent_a.corePassive")
    expect(input.combatBuffs.activeBuffIds).toContain("agent:agent_a.skill.skill-on")
    expect(input.combatBuffs.activeBuffIds).not.toContain("agent:agent_a.skill.skill-off")
    expect(input.combatBuffs.activeBuffIds).toContain("agent:agent_a.cinema.1")
    expect(input.combatBuffs.activeBuffIds).toContain("wEngine:engine_a.self")
    expect(input.combatBuffs.activeBuffIds).toContain("teammate_buff")
  })

  it("migrates Sigrid Tempering runtime independently while honoring the new default", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{
        id: "sigrid",
        name: { zhCN: "希格莉德·德拉叙尔" },
        combatBuffs: {
          corePassive: { scope: "inCombat", effects: [] },
          skillBuffs: [{
            id: "tempering",
            scope: "inCombat",
            defaultChecked: true,
            effects: [{ id: "tempering-sheathed-spear-damage", type: "fixed", stat: "dmgBonus", value: 20 }],
          }],
        },
      }],
      wEngines: [],
      combatBuffs: [],
    }
    store.applyAgentConfig("sigrid", meta, {
      combat: {
        manuallyUncheckedDefaultBuffIds: ["agent:sigrid.corePassive"],
        runtimeInputs: {
          "agent:sigrid.corePassive": {
            coverage: 0.6,
            effects: {
              "sky-patrol-stunned-target-bonus": { coverage: 0.8 },
              "tempering-sheathed-spear-damage": { coverage: 0.35, enabled: false },
            },
          },
        },
      },
    })

    expect(store.runtimeInputs["agent:sigrid.skill.tempering"]).toEqual({
      effects: {
        "tempering-sheathed-spear-damage": { coverage: 0.35, enabled: false },
      },
    })
    expect(store.runtimeInputs["agent:sigrid.corePassive"]).toEqual({
      coverage: 0.6,
      effects: {
        "sky-patrol-stunned-target-bonus": { coverage: 0.8 },
      },
    })
    expect(store.activeBuffIds(meta)).toContain("agent:sigrid.skill.tempering")
    expect(store.activeBuffIds(meta)).not.toContain("agent:sigrid.corePassive")

    store.applyAgentConfig("sigrid", meta, {
      combat: {
        runtimeInputs: {
          "agent:sigrid.corePassive": {
            coverage: 0.45,
            effects: {
              "tempering-sheathed-spear-damage": { coverage: 0.2 },
            },
          },
          "agent:sigrid.skill.tempering": {
            effects: {
              "tempering-sheathed-spear-damage": { coverage: 0.9 },
            },
          },
        },
      },
    })
    expect(store.runtimeInputs["agent:sigrid.skill.tempering"].effects["tempering-sheathed-spear-damage"].coverage).toBe(0.9)
    expect(store.runtimeInputs["agent:sigrid.corePassive"]).toEqual({ coverage: 0.45 })

    store.applyAgentConfig("sigrid", meta, {
      combat: {
        runtimeInputs: {
          "agent:sigrid.corePassive": { coverage: 0.55 },
        },
      },
    })
    expect(store.runtimeInputs["agent:sigrid.skill.tempering"].effects["tempering-sheathed-spear-damage"].coverage).toBe(0.55)
    expect(store.runtimeInputs["agent:sigrid.corePassive"]).toEqual({ coverage: 0.55 })
  })

  it("keeps current skill levels authoritative over stale damage snapshots", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    store.applyAgentConfig("agent_a", meta, {
      wEngineId: "engine_a",
      skillLevels: { basic: 4, special: 8 },
      damage: {
        mode: "custom",
        skillLevelsByCategory: { basic: 12, special: 12 },
        selectedEventId: "legacy-hit",
        events: [{ id: "legacy-hit", kind: "direct", skillMultiplier: 100, count: 1 }],
      },
    })

    expect(store.skillLevels).toMatchObject({ basic: 4, special: 8 })
    expect(store.buildInput({}, meta, []).damage.skillLevelsByCategory).toMatchObject({ basic: 4, special: 8 })

    store.updateSkillLevel("basic", 7)
    store.persist()

    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    expect(saved.byOwner.default.byAgent.agent_a.skillLevels).toMatchObject({ basic: 7, special: 8 })
    expect(saved.byOwner.default.byAgent.agent_a.damage.skillLevelsByCategory).toMatchObject({ basic: 7, special: 8 })
  })

  it("migrates and persists legacy Luminescence events with the minimal score structure", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "remielle_dan", name: { zhCN: "蕾米埃尔·丹" } }],
      wEngines: [],
      combatBuffs: [],
    }
    store.applyAgentConfig("remielle_dan", meta, {
      damage: {
        mode: "custom",
        selectedEventId: "legacy-luminescence",
        events: [{
          id: "legacy-luminescence",
          kind: "anomaly",
          settlementType: "luminescence",
          count: 3,
          stunned: true,
          triggerActorRef: { agentId: "remielle_dan" },
          records: [{ kind: "normal", T: 3150, k: 1.25, B: 7.13, sourceElement: "physical" }],
          resistanceMode: "sourceElement",
        }],
      },
    })

    const expected = {
      id: "legacy-luminescence",
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 3150,
      luminescenceDamageSharePct: 50,
    }
    expect(store.damageConfig.events[0]).toEqual(expected)

    store.persist()
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    expect(saved.byOwner.default.byAgent.remielle_dan.damage.events[0]).toEqual(expected)
  })

  it("preserves the editable teammate attack inside Dan's fixed admin score model", () => {
    const event = {
      id: "dan-luminescence",
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 2800,
      luminescenceDamageSharePct: 50,
    }
    const agent = {
      id: "remielle_dan",
      name: { zhCN: "蕾米埃尔·丹" },
      defaultCalculationConfig: {
        mode: "anomaly",
        selectedEventId: event.id,
        events: [event],
      },
    }
    const meta = { agents: [agent], wEngines: [], combatBuffs: [] }
    const store = useBuildStore()
    store.agentId = agent.id

    store.setDamageConfig({
      mode: "adminDefault",
      selectedEventId: event.id,
      events: [{ ...event, teammateAttack: 3200, luminescenceDamageSharePct: 62.5 }],
    }, agent)

    expect(store.damageConfig.events).toEqual([{ ...event, teammateAttack: 3200, luminescenceDamageSharePct: 62.5 }])
    expect(store.buildInput({}, meta, []).damage.events).toEqual([{ ...event, teammateAttack: 3200, luminescenceDamageSharePct: 62.5 }])
    store.setCinemaLevel(2, meta)
    expect(store.damageConfig.events).toEqual([{ ...event, teammateAttack: 3200, luminescenceDamageSharePct: 62.5 }])
    expect(store.buildInput({}, meta, []).cinemaLevel).toBe(2)

    store.persist()
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    expect(saved.byOwner.default.byAgent.remielle_dan.damage.events).toEqual([{ ...event, teammateAttack: 3200, luminescenceDamageSharePct: 62.5 }])
  })

  it("drops legacy measured-reference fields from Dan's build inputs and persistence", () => {
    const event = {
      id: "dan-luminescence",
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 2800,
      luminescenceDamageSharePct: 50,
      referenceAnomalyProficiency: 642,
      referenceLuminescenceDamageMultiplier: 1.51,
    }
    const agent = {
      id: "remielle_dan",
      defaultCalculationConfig: { mode: "anomaly", selectedEventId: event.id, events: [event] },
    }
    const meta = { agents: [agent], wEngines: [], combatBuffs: [] }
    const store = useBuildStore()
    store.agentId = agent.id
    store.setDamageConfig({ mode: "adminDefault", selectedEventId: event.id, events: [event] }, agent)

    const expected = {
      id: "dan-luminescence",
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 2800,
      luminescenceDamageSharePct: 50,
    }
    expect(store.damageConfig.events[0]).toEqual(expected)
    expect(store.buildInput({}, meta, []).damage.events[0]).toEqual(expected)
    store.setCinemaLevel(2, meta)
    expect(store.damageConfig.events[0]).toEqual(expected)
    store.persist()
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    expect(saved.byOwner.default.byAgent.remielle_dan.damage.events[0]).toEqual(expected)
  })

  it("does not silently replace an invalid Luminescence teammate attack", () => {
    const event = {
      id: "dan-luminescence",
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 2800,
      luminescenceDamageSharePct: 50,
    }
    const agent = {
      id: "remielle_dan",
      defaultCalculationConfig: { mode: "anomaly", selectedEventId: event.id, events: [event] },
    }
    const store = useBuildStore()

    store.setDamageConfig({
      mode: "adminDefault",
      selectedEventId: event.id,
      events: [{ ...event, teammateAttack: null }],
    }, agent)

    expect(store.damageConfig.events[0].teammateAttack).toBeNull()
  })

  it("does not silently replace an invalid Luminescence damage share", () => {
    const event = {
      id: "dan-luminescence",
      kind: "anomaly",
      settlementType: "luminescence",
      triggerActorRef: { agentId: "remielle_dan" },
      teammateAttack: 2800,
      luminescenceDamageSharePct: 50,
    }
    const agent = {
      id: "remielle_dan",
      defaultCalculationConfig: { mode: "anomaly", selectedEventId: event.id, events: [event] },
    }
    const store = useBuildStore()

    store.setDamageConfig({
      mode: "adminDefault",
      selectedEventId: event.id,
      events: [{ ...event, luminescenceDamageSharePct: null }],
    }, agent)

    expect(store.damageConfig.events[0].luminescenceDamageSharePct).toBeNull()
  })

  it("migrates legacy target stun state only into non-admin events", () => {
    const store = useBuildStore()
    const agent = {
      id: "agent_a",
      name: { zhCN: "角色 A" },
      defaultCalculationConfig: {
        selectedEventId: "admin-hit",
        events: [{ id: "admin-hit", kind: "direct", skillMultiplier: 200, count: 1 }],
      },
    }
    const meta = {
      agents: [agent],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }

    store.applyAgentConfig("agent_a", meta, {
      wEngineId: "engine_a",
      targetConfig: { stunned: false, stunMultiplierPercent: 175 },
      damage: {
        mode: "custom",
        selectedEventId: "legacy-hit",
        events: [
          { id: "legacy-hit", kind: "direct", skillMultiplier: 100, count: 1 },
          { id: "explicit-hit", kind: "direct", skillMultiplier: 100, count: 1, stunned: true },
        ],
      },
    })

    expect(store.damageConfig.events.map((event: any) => event.stunned)).toEqual([false, true])
    expect(store.targetConfig.stunned).toBeUndefined()

    store.applyAgentConfig("agent_a", meta, {
      wEngineId: "engine_a",
      targetConfig: { stunned: false, stunMultiplierPercent: 175 },
      damage: { mode: "adminDefault", events: [] },
    })

    expect(store.damageConfig.mode).toBe("adminDefault")
    expect(store.damageConfig.events[0]).toMatchObject({ id: "admin-hit", stunned: true })
  })

  it("upgrades legacy release variants to actor-backed release settlements", () => {
    const store = useBuildStore()
    const agent = {
      id: "release_agent",
      name: { zhCN: "异放角色" },
      anomalyReleaseProfiles: [{
        id: "default-release",
        default: true,
        supportedElements: ["ether"],
        resultMode: "originalAnomalyRatio",
        expression: { kind: "constant", value: 1, unit: "decimal" },
      }],
      defaultCalculationConfig: {
        selectedEventId: "default-release-event",
        events: [{ id: "default-release-event", kind: "anomaly", settlementType: "release", anomalyEffect: "corruption" }],
      },
    }
    const meta = { agents: [agent], wEngines: [], combatBuffs: [] }

    store.applyAgentConfig(agent.id, meta, {
      damage: {
        mode: "custom",
        selectedEventId: "legacy-release",
        events: [{
          id: "legacy-release",
          kind: "anomaly",
          settlementType: "attribute",
          anomalyEffect: "corruption",
          anomalyVariant: "release",
          procCount: 20,
        }],
      },
    })

    expect(store.damageConfig.events[0]).toMatchObject({
      id: "legacy-release",
      settlementType: "release",
      triggerActorRef: { agentId: agent.id, profileId: "default-release" },
      anomalySource: { actorRef: { agentId: agent.id } },
    })
    expect(store.damageConfig.events[0].anomalyVariant).toBeUndefined()
    expect(store.damageConfig.events[0].procCount).toBeUndefined()
  })

  it("normalizes saved Aria Release events to Corruption and a live self source", () => {
    const store = useBuildStore()
    const aria = {
      id: "aria",
      name: { zhCN: "爱芮" },
      anomalyReleaseProfiles: [{
        id: "core_passive",
        default: true,
        supportedElements: ["ether"],
        resultMode: "originalAnomalyRatio",
        expression: { kind: "constant", value: 1, unit: "decimal" },
      }],
      defaultCalculationConfig: {
        selectedEventId: "aria-default-release",
        events: [{ id: "aria-default-release", kind: "anomaly", settlementType: "release", anomalyEffect: "corruption" }],
      },
    }
    const meta = { agents: [aria], wEngines: [], combatBuffs: [] }

    store.applyAgentConfig(aria.id, meta, {
      damage: {
        mode: "custom",
        selectedEventId: "saved-release",
        events: [{
          id: "saved-release",
          kind: "anomaly",
          settlementType: "release",
          anomalyEffect: "burn",
          anomalyVariant: "release",
          procCount: 20,
          disorderType: "normal",
          elapsedSeconds: 2,
          triggerActorRef: { agentId: "other_agent", profileId: "missing" },
          anomalySource: {
            actorRef: { agentId: "other_agent" },
            snapshot: {
              agentId: "other_agent",
              panel: { anomalyMastery: 200 },
              outOfCombatPanel: { anomalyMastery: 200 },
            },
          },
        }],
      },
    })

    expect(store.damageConfig.events[0]).toMatchObject({
      id: "saved-release",
      kind: "anomaly",
      settlementType: "release",
      anomalyEffect: "corruption",
      triggerActorRef: { agentId: "aria", profileId: "core_passive" },
      anomalySource: { actorRef: { agentId: "aria" } },
    })
    expect(store.damageConfig.events[0].anomalySource).not.toHaveProperty("snapshot")
    expect(store.damageConfig.events[0]).not.toHaveProperty("anomalyVariant")
    expect(store.damageConfig.events[0]).not.toHaveProperty("procCount")
    expect(store.damageConfig.events[0]).not.toHaveProperty("disorderType")
    expect(store.damageConfig.events[0]).not.toHaveProperty("elapsedSeconds")
  })

  it("keeps field buffs independent while allowing exactly one selected Boss Buff", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [],
      combatBuffs: [
        { id: "field.v3.p1", sourceType: "field", effects: [] },
        { id: "boss.encounter.a", sourceType: "boss", effects: [] },
        { id: "boss.encounter.b", sourceType: "boss", effects: [] },
      ],
    }
    store.applyAgentConfig("agent_a", meta, {
      selectedBuffIds: ["field.v3.p1", "boss.encounter.a", "boss.encounter.b"],
      runtimeInputs: {
        "boss.encounter.a": { effects: { a: { stacks: 1 } } },
        "boss.encounter.b": { effects: { b: { stacks: 2 } } },
      },
    })

    expect(store.activeBuffIds(meta)).toEqual(["field.v3.p1", "boss.encounter.a"])
    expect(store.runtimeInputs).toHaveProperty("boss.encounter.a")
    expect(store.runtimeInputs).not.toHaveProperty("boss.encounter.b")
  })

  it("clears all field buffs when a legacy configuration contains multiple field selections", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [],
      combatBuffs: [
        { id: "field.v3.p1", sourceType: "field", effects: [] },
        { id: "field.v3.p2", sourceType: "field", effects: [] },
        { id: "boss.encounter.a", sourceType: "boss", effects: [] },
      ],
    }
    store.applyAgentConfig("agent_a", meta, {
      selectedBuffIds: ["field.v3.p1", "field.v3.p2", "boss.encounter.a"],
      runtimeInputs: {
        "field.v3.p1": { effects: { p1: { coverage: 0.4 } } },
        "field.v3.p2": { effects: { p2: { coverage: 0.6 } } },
      },
    })

    expect(store.activeBuffIds(meta)).toEqual(["boss.encounter.a"])
    expect(store.runtimeInputs).not.toHaveProperty("field.v3.p1")
    expect(store.runtimeInputs).not.toHaveProperty("field.v3.p2")
  })

  it("clears multiple field buffs while loading a persisted agent configuration", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [
        { id: "field.v3.p1", sourceType: "field", effects: [] },
        { id: "field.v3.p2", sourceType: "field", effects: [] },
      ],
    }
    store.applyAgentConfig("agent_a", meta, {
      wEngineId: "engine_a",
      combat: {
        activeBuffIds: ["field.v3.p1", "field.v3.p2"],
        runtimeInputs: {
          "field.v3.p1": { coverage: 0.4 },
          "field.v3.p2": { coverage: 0.6 },
        },
      },
    })

    expect(store.activeBuffIds(meta)).toEqual([])
    expect(store.runtimeInputs).not.toHaveProperty("field.v3.p1")
    expect(store.runtimeInputs).not.toHaveProperty("field.v3.p2")
  })

  it("preserves disabled Field Buff effects in the final calculation input", () => {
    const store = useBuildStore()
    const fieldBuff = {
      id: "field.v3.p1",
      sourceType: "field",
      scope: "inCombat",
      effects: [{
        id: "field-atk",
        type: "fixed",
        stat: "atkFlat",
        value: 100,
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
      }],
    }
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [fieldBuff],
    }
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"
    store.selectedBuffIds = [fieldBuff.id]
    store.runtimeInputs = {
      [fieldBuff.id]: { effects: { "field-atk": { enabled: false, coverage: 0.4 } } },
    }

    const input = store.buildInput({}, meta, [])
    expect(input.combatBuffs.runtimeInputs[fieldBuff.id].effects["field-atk"]).toMatchObject({
      enabled: false,
      coverage: 0.4,
    })
  })

  it("preserves disabled Boss Buff effects in the final calculation input", () => {
    const store = useBuildStore()
    const bossBuff = {
      id: "boss.encounter.a",
      sourceType: "boss",
      scope: "inCombat",
      effects: [{
        id: "boss-dmg",
        type: "fixed",
        stat: "dmgBonus",
        value: 20,
        coverage: { default: 1, min: 0, max: 1, step: 0.1 },
      }],
    }
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [bossBuff],
    }
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"
    store.selectedBuffIds = [bossBuff.id]
    store.runtimeInputs = {
      [bossBuff.id]: { effects: { "boss-dmg": { enabled: false, coverage: 0.6 } } },
    }

    const input = store.buildInput({}, meta, [])
    expect(input.combatBuffs.runtimeInputs[bossBuff.id].effects["boss-dmg"]).toMatchObject({
      enabled: false,
      coverage: 0.6,
    })
  })

  it("migrates a legacy concrete Boss target into Buff selection and resets target values", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [
        { id: "field.v3.p1", sourceType: "field", effects: [] },
        { id: "boss.encounter.a", sourceType: "boss", effects: [] },
        { id: "boss.encounter.b", sourceType: "boss", effects: [] },
      ],
    }

    store.applyAgentConfig("agent_a", meta, {
      wEngineId: "engine_a",
      combat: {
        activeBuffIds: ["field.v3.p1", "boss.encounter.a"],
        runtimeInputs: {
          "boss.encounter.a": { effects: { a: { stacks: 1 } } },
          "boss.encounter.b": { effects: { b: { stacks: 2 } } },
        },
      },
      targetConfig: {
        targetMode: "specific",
        bossId: "boss.b",
        bossEncounterId: "boss.encounter.b",
        defense: 952,
        levelCoefficient: 794,
        stunned: false,
        stunMultiplierPercent: 175,
        resistanceByElement: { physical: 20, fire: -20 },
      },
    })

    expect(store.selectedBuffIds).toEqual(["field.v3.p1", "boss.encounter.b"])
    expect(store.activeBuffIds(meta)).toEqual(["field.v3.p1", "boss.encounter.b"])
    expect(store.runtimeInputs).not.toHaveProperty("boss.encounter.a")
    expect(store.runtimeInputs).toHaveProperty("boss.encounter.b")
    expect(store.targetConfig).toEqual({
      presetId: "normal-boss",
      defense: 952.8,
      levelCoefficient: 794,
      stunMultiplierPercent: 175,
      resistanceByElement: Object.fromEntries(["physical", "fire", "ice", "electric", "ether", "wind"].map(element => [element, 0])),
    })
  })

  it("auto-links active Boss defense and 6-element resistances via effectiveTargetConfig and exits cleanly to custom", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" }, attribute: "fire" }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      // 模拟真实 catalogMeta：combatBuffs 不含 target，完整 target 在 bossCombatBuffs 中
      combatBuffs: [
        {
          id: "boss.replica_v3_3",
          sourceType: "boss",
          bossName: { zhCN: "复写体·猎血清道夫" },
          effects: [],
        },
      ],
      bossCombatBuffs: [
        {
          id: "boss.replica_v3_3",
          sourceType: "boss",
          bossName: { zhCN: "复写体·猎血清道夫" },
          target: {
            defense: 476.4,
            weaknessElements: ["fire", "wind"],
            resistanceElements: ["physical"],
            resistanceOverrides: { ice: 40 },
          },
          effects: [],
        },
      ],
    }

    store.applyAgentConfig("agent_a", meta, {
      wEngineId: "engine_a",
      combat: { activeBuffIds: [] },
      targetConfig: {
        presetId: "custom",
        defense: 1200,
        levelCoefficient: 794,
        stunMultiplierPercent: 180,
        resistanceByElement: { physical: 0, fire: 10, ice: 0, electric: 0, ether: 0, wind: 0 },
      },
    })

    // 1) 未选 Boss 时使用自定义目标
    expect(store.activeBossBuff(meta)).toBeNull()
    expect(store.effectiveTargetConfig(meta)).toMatchObject({
      presetId: "custom",
      defense: 1200,
      stunMultiplierPercent: 180,
    })

    // 2) 选中 Boss 后，effectiveTargetConfig 自动应用 Boss 防御与 6 属性抗性（含 overrides 优先），保留失衡倍率，且不破坏底层自定义目标
    store.selectedBuffIds = ["boss.replica_v3_3"]
    store.runtimeInputs = { "boss.replica_v3_3": { effects: { r1: { stacks: 2 } } } }
    expect(store.activeBossBuff(meta)?.id).toBe("boss.replica_v3_3")
    expect(store.effectiveTargetConfig(meta)).toEqual({
      presetId: "boss",
      defense: 476.4,
      levelCoefficient: 794,
      stunMultiplierPercent: 180,
      resistanceByElement: {
        physical: 20,
        fire: -20,
        ice: 40,
        electric: 0,
        ether: 0,
        wind: -20,
      },
    })
    expect(store.targetConfig.defense).toBe(1200)
    expect(store.buildInput(null, meta, []).damage.target.defense).toBe(476.4)
    expect(store.buildInput(null, meta, []).damage.target.resistanceByElement.fire).toBe(-20)

    // 3) 清除 Boss 后恢复原自定义目标
    store.selectedBuffIds = []
    expect(store.effectiveTargetConfig(meta).defense).toBe(1200)
    expect(store.effectiveTargetConfig(meta).resistanceByElement.fire).toBe(10)

    // 4) 再次选中 Boss 后点击「改为自定义」：复制 Boss 防御/抗性入自定义目标，并一并移除 Boss Buff 与其 runtimeInputs
    store.selectedBuffIds = ["boss.replica_v3_3"]
    store.runtimeInputs = { "boss.replica_v3_3": { effects: { r1: { stacks: 2 } } } }
    store.exitBossTargetToCustom(meta)
    expect(store.selectedBuffIds).toEqual([])
    expect(store.runtimeInputs).not.toHaveProperty("boss.replica_v3_3")
    expect(store.activeBossBuff(meta)).toBeNull()
    expect(store.targetConfig).toMatchObject({
      presetId: "taichu-nightmare",
      defense: 476.4,
      stunMultiplierPercent: 180,
    })
    expect(store.targetConfig.resistanceByElement).toEqual({
      physical: 20,
      fire: -20,
      ice: 40,
      electric: 0,
      ether: 0,
      wind: -20,
    })
  })

  it("only enables default agent and w-engine buffs that are in-combat", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{
        id: "agent_a",
        name: { zhCN: "角色 A" },
        combatBuffs: {
          corePassive: { scope: "outOfCombat", effects: [] },
          additionalAbility: { scope: "inCombat", effects: [] },
          cinemaBuffs: [
            { scope: "outOfCombat", cinemaLevel: 1, effects: [] },
            { scope: "inCombat", cinemaLevel: 2, effects: [] },
          ],
        },
      }],
      wEngines: [{
        id: "engine_a",
        name: { zhCN: "音擎 A" },
        effect: {
          selfBuff: { scope: "outOfCombat", effects: [] },
          teamBuff: { scope: "inCombat", effects: [] },
        },
      }],
    }
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"
    store.cinemaLevel = 2

    const ids = store.buildInput({}, meta, []).combatBuffs.activeBuffIds

    expect(ids).not.toContain("agent:agent_a.corePassive")
    expect(ids).toContain("agent:agent_a.additionalAbility")
    expect(ids).not.toContain("agent:agent_a.cinema.1")
    expect(ids).toContain("agent:agent_a.cinema.2")
    expect(ids).not.toContain("wEngine:engine_a.self")
    expect(ids).toContain("wEngine:engine_a.team")
  })

  it("loads owner-scoped main-branch calculation config for the current account", () => {
    localStorage.setItem("zzz-calculator.currentAccount.v1", "alice")
    localStorage.setItem("zzz-calculator.homeSelection.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "alice",
      byOwner: {
        default: {
          currentAgentId: "agent_a",
          byAgent: {
            agent_a: { wEngineId: "engine_a", agentLevel: 60 },
          },
        },
        alice: {
          currentAgentId: "agent_b",
          byAgent: {
            agent_b: {
              agentLevel: 55,
              coreSkillLevel: "E",
              cinemaLevel: 2,
              skillLevels: { basic: 9 },
              wEngineId: "engine_b",
              wEngineLevel: 50,
              wEngineModificationLevel: 3,
              combat: {
                activeBuffIds: ["manual_buff"],
                runtimeInputs: { manual_buff: { effects: {} } },
              },
              damage: {
                mode: "custom",
                selectedEventId: "direct-2",
                events: [{ id: "direct-2", kind: "direct", skillMultiplier: 220, count: 1 }],
                target: {
                  presetId: "custom",
                  defense: 888,
                  stunned: false,
                  stunMultiplierPercent: 150,
                  resistanceByElement: { physical: 20 },
                },
              },
            },
          },
        },
      },
    }))
    const store = useBuildStore()
    const meta = {
      agents: [
        { id: "agent_a", name: { zhCN: "角色 A" }, coreSkill: { levels: [{ level: "F" }] } },
        { id: "agent_b", name: { zhCN: "角色 B" }, coreSkill: { levels: [{ level: "E" }] } },
      ],
      wEngines: [
        { id: "engine_a", name: { zhCN: "音擎 A" }, agentId: "agent_a" },
        { id: "engine_b", name: { zhCN: "音擎 B" }, agentId: "agent_b", modification: { minLevel: 1, maxLevel: 5 } },
      ],
      combatBuffs: [{ id: "manual_buff", effects: [] }],
    }

    store.initialize({}, meta)

    expect(store.agentId).toBe("agent_b")
    expect(store.agentLevel).toBe(55)
    expect(store.wEngineId).toBe("engine_b")
    expect(store.wEngineModificationLevel).toBe(3)
    expect(store.damageConfig.selectedEventId).toBe("direct-2")
    expect(store.targetConfig.defense).toBe(888)

    const input = store.buildInput({}, meta, [])
    expect(input.damage.agentLevel).toBe(55)
    expect(input.damage.selectedEventId).toBe("direct-2")
    expect(input.damage.target.defense).toBe(888)
    expect(input.combatBuffs.activeBuffIds).toContain("manual_buff")
  })

  it("falls back from saved hidden agents and w-engines without deleting their configs", () => {
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "hidden_agent",
          byAgent: {
            hidden_agent: { agentLevel: 42, wEngineId: "hidden_engine" },
            visible_agent: { agentLevel: 55, wEngineId: "hidden_engine" },
          },
        },
      },
    }))
    const hiddenAgent = { id: "hidden_agent", name: { zhCN: "隐藏角色" } }
    const visibleAgent = { id: "visible_agent", name: { zhCN: "可见角色" } }
    const hiddenEngine = { id: "hidden_engine", name: { zhCN: "隐藏音擎" } }
    const visibleEngine = { id: "visible_engine", name: { zhCN: "可见音擎" } }
    const meta = {
      agents: [hiddenAgent, visibleAgent],
      displayAgents: [visibleAgent],
      wEngines: [hiddenEngine, visibleEngine],
      displayWEngines: [visibleEngine],
      combatBuffs: [],
    }
    const store = useBuildStore()

    store.initialize({}, meta)

    expect(store.agentId).toBe("visible_agent")
    expect(store.agentLevel).toBe(55)
    expect(store.wEngineId).toBe("visible_engine")

    store.persist()
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    expect(saved.byOwner.default.currentAgentId).toBe("visible_agent")
    expect(saved.byOwner.default.byAgent.hidden_agent).toEqual({ agentLevel: 42, wEngineId: "hidden_engine" })
  })

  it("clears active selections when the workbench has no visible agents", () => {
    const store = useBuildStore()
    store.agentId = "previous_agent"
    store.wEngineId = "previous_engine"
    store.result = { damage: 1 }
    store.outOfCombat = { panel: {} }

    store.initialize({}, {
      agents: [{ id: "hidden_agent" }],
      displayAgents: [],
      wEngines: [{ id: "hidden_engine" }],
      displayWEngines: [],
    })

    expect(store.agentId).toBe("")
    expect(store.wEngineId).toBe("")
    expect(store.result).toBe(null)
    expect(store.outOfCombat).toBe(null)
  })

  it("passes teammate drive-disc team buffs through the core input shape", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [
        { id: "engine_a", name: { zhCN: "音擎 A" } },
        {
          id: "engine_team",
          name: { zhCN: "队友音擎" },
          modification: { minLevel: 1, maxLevel: 5 },
          effect: { teamBuff: { scope: "inCombat", effects: [] } },
        },
      ],
      combatBuffs: [],
    }
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"
    store.selectedBuffIds = ["teammateDriveDisc4pc:set_a"]

    const input = store.buildInput({}, meta, [])
    expect(input.combatBuffs.activeBuffIds).toContain("teammateDriveDisc4pc:set_a")
    expect(input.combatBuffs.teammateDriveDiscSetIds).toEqual(["set_a"])
  })

  it("activates the current character's equipped 4-piece drive-disc buffs", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    const catalog = {
      driveDiscSets: [{
        id: "set_a",
        name: { zhCN: "套装 A" },
        fourPiece: {
          selfBuff: {
            scope: "inCombat",
            effects: [{ id: "self", type: "fixed", stat: "dmgBonus", value: 10 }],
          },
          teamBuff: {
            scope: "inCombat",
            effects: [{ id: "team", type: "fixed", stat: "atkFlat", value: 30 }],
          },
        },
      }],
    }
    const driveDiscs = [1, 2, 3, 4, 5, 6].map(slot => ({
      id: `disc-${slot}`,
      partition: slot,
      setId: slot <= 4 ? "set_a" : "set_b",
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [],
    }))
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"

    const input = store.buildInput(catalog, meta, driveDiscs)
    expect(input.combatBuffs.activeBuffIds).toContain("driveDisc4pc:set_a.self")
    expect(input.combatBuffs.activeBuffIds).toContain("driveDisc4pc:set_a.team")
    expect(input.combatBuffs.activeBuffIds).not.toContain("driveDisc4pc:set_b.self")
  })

  it("applies saved manual runtime only to matching active 4-piece sets", () => {
    const catalog = {
      driveDiscSets: [{
        id: "set_a",
        fourPiece: {
          selfBuff: {
            effects: [{ id: "self", type: "fixed", stat: "dmgBonus", value: 10 }],
          },
        },
      }],
    }
    const matchingDiscs = [1, 2, 3, 4, 5, 6].map(slot => ({
      id: `disc-${slot}`,
      partition: slot,
      setId: slot <= 4 ? "set_a" : "set_b",
    }))
    const runtime = {
      effects: { self: { enabled: false, coverage: 0.5 } },
    }
    const manualSettings = {
      fourPieceBuffMode: "manual",
      fourPieceBuffRuntimeInputs: {
        "driveDisc4pc:set_a.self": runtime,
        "driveDisc4pc:set_b.self": { effects: { other: { enabled: true } } },
      },
    }

    expect(activeDriveDisc4pcRuntimeInputs(catalog, matchingDiscs, manualSettings)).toEqual({
      "driveDisc4pc:set_a.self": runtime,
    })
    expect(activeDriveDisc4pcRuntimeInputs(catalog, matchingDiscs.slice(0, 3), manualSettings)).toEqual({})
    expect(activeDriveDisc4pcRuntimeInputs(catalog, matchingDiscs, {
      ...manualSettings,
      fourPieceBuffMode: "auto",
    })).toEqual({})
  })

  it("merges selected optimized 4-piece runtime overrides into the calculation input", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    const catalog = {
      driveDiscSets: [{
        id: "set_a",
        name: { zhCN: "套装 A" },
        fourPiece: {
          selfBuff: {
            scope: "inCombat",
            effects: [{ id: "self", type: "fixed", stat: "dmgBonus", value: 10, coverage: { default: 1, min: 0, max: 1, step: 0.1 } }],
          },
        },
      }],
    }
    const driveDiscs = [1, 2, 3, 4, 5, 6].map(slot => ({
      id: `disc-${slot}`,
      partition: slot,
      setId: slot <= 4 ? "set_a" : "set_b",
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [],
    }))
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"

    const input = store.buildInput(catalog, meta, driveDiscs, {
      runtimeInputs: {
        "driveDisc4pc:set_a.self": { effects: { self: { enabled: true, coverage: 0.25 } } },
      },
    })

    expect(input.combatBuffs.activeBuffIds).toContain("driveDisc4pc:set_a.self")
    expect(input.combatBuffs.runtimeInputs["driveDisc4pc:set_a.self"].effects.self.coverage).toBe(0.25)
  })

  it("matches main branch custom buff payload semantics", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"
    store.selectedBuffIds = ["wEngine:engine_team.team"]
    store.addedBuffs = [
      {
        id: "custom-a",
        sourceCategory: "custom",
        sourceKind: "custom",
        name: { zhCN: "自定义 A" },
        stats: [{ stat: "atkPct", value: 12, mode: "percent" }],
        effects: [{ type: "fixed", stat: "dmgBonus", value: 8, mode: "percent" }],
      },
      {
        id: "wEngine:engine_team.team",
        sourceCategory: "wEngine",
        sourceKind: "wEngineTeam",
        wEngineModificationLevel: 5,
        effects: [{ type: "fixed", stat: "atkFlat", value: 999 }],
        runtime: { coverage: 0.5, effects: {} },
      },
    ]

    const input = store.buildInput({}, meta, [])

    expect(input.combatBuffs.manualStats).toEqual([
      expect.objectContaining({ stat: "atkPct", value: 12, mode: "pct" }),
    ])
    expect(input.combatBuffs.manualEffects).toHaveLength(1)
    expect(input.combatBuffs.manualEffects[0].effects[0]).toEqual(expect.objectContaining({
      stat: "dmgBonus",
      value: 8,
      mode: "pct",
    }))
    expect(input.combatBuffs.manualEffects.map((item: any) => item.id)).not.toContain("wEngine:engine_team.team")
    expect(input.combatBuffs.wEngineTeamModificationLevels).toEqual({
      "wEngine:engine_team.team": 5,
    })
    expect(input.combatBuffs.runtimeInputs["wEngine:engine_team.team"].coverage).toBeUndefined()
  })

  it("field-merges custom buff runtime inputs so partial external runtime never wipes buff.runtime 0% coverage, and ignores undeclared coverage", () => {
    const meta = teammateWEngineMeta()
    const store = useBuildStore()
    store.initialize({}, meta)
    store.addedBuffs = [
      {
        id: "custom-zero-cov",
        sourceCategory: "custom",
        sourceKind: "custom",
        name: { zhCN: "旧零覆盖防" },
        stats: [{
          id: "r",
          stat: "defFlat",
          label: "固定防御力",
          value: 300,
          mode: "flat",
          coverage: { default: 0.5, min: 0, max: 1, step: 0.05 },
        }],
        effects: [],
        runtime: { effects: { r: { coverage: 0 } } },
      },
      {
        id: "custom-undeclared",
        sourceCategory: "custom",
        sourceKind: "custom",
        name: { zhCN: "无声明防御" },
        stats: [{ id: "u1", stat: "defFlat", label: "固定防御力", value: 300, mode: "flat" }],
        effects: [],
      },
    ]
    store.runtimeInputs = {
      "custom-zero-cov": { effects: { r: { enabled: true } } },
      "custom-undeclared": { coverage: 0 },
    }

    const input = store.buildInput({}, meta, [])
    const zeroEntry = input.combatBuffs.manualStats.find((item: any) => item.buffId === "custom-zero-cov")
    const undeclaredEntry = input.combatBuffs.manualStats.find((item: any) => item.buffId === "custom-undeclared")
    expect(zeroEntry.runtimeInput.effects.r.coverage).toBe(0)
    expect(input.combatBuffs.runtimeInputs["custom-zero-cov"].effects.r.coverage).toBe(0)
    expect(undeclaredEntry.coverage).toBeUndefined()
    expect(undeclaredEntry.runtimeInput).toBeUndefined()
  })

  it("activates legacy added-only teammate w-engines and clamps persisted ranks by metadata", () => {
    const id = "wEngine:engine_team.team"
    localStorage.setItem("zzz-calculator.currentAccount.v1", "alice")
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "alice",
      byOwner: {
        alice: {
          currentAgentId: "agent_a",
          byAgent: {
            agent_a: {
              wEngineId: "engine_a",
              combat: {
                activeBuffIds: [],
                addedBuffs: [{
                  id,
                  sourceCategory: "wEngine",
                  sourceKind: "wEngineTeam",
                  wEngineModificationLevel: 99,
                }],
              },
            },
          },
        },
      },
    }))
    const meta = teammateWEngineMeta()
    const store = useBuildStore()

    store.initialize({}, meta)

    expect(store.selectedBuffIds).toEqual([])
    expect(store.addedBuffs[0].wEngineModificationLevel).toBe(5)
    expect(store.activeBuffIds(meta)).toContain(id)
    const input = store.buildInput({}, meta, [])
    expect(input.combatBuffs.activeBuffIds).toContain(id)
    expect(input.combatBuffs.wEngineTeamModificationLevels).toEqual({ [id]: 5 })

    store.persist()
    for (const key of ["zzz-calculator.webapp.build.v1", "zzz-calculator.homeSelection.v1"]) {
      const saved = JSON.parse(localStorage.getItem(key) || "{}")
      const combat = saved.byOwner.alice.byAgent.agent_a.combat
      expect(combat.activeBuffIds).toEqual([])
      expect(combat.addedBuffs[0].wEngineModificationLevel).toBe(5)
    }

    setActivePinia(createPinia())
    const restored = useBuildStore()
    restored.initialize({}, meta)
    expect(restored.activeBuffIds(meta)).toContain(id)
    expect(restored.buildInput({}, meta, []).combatBuffs.wEngineTeamModificationLevels[id]).toBe(5)
  })

  it("normalizes legacy current and teammate w-engine ids to the canonical catalog id", () => {
    const legacyId = "neon_fantasies"
    const canonicalId = "zzz_wiki_1908"
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{
        id: canonicalId,
        legacyIds: [legacyId],
        name: { zhCN: "霓虹妄想" },
        modification: { minLevel: 1, maxLevel: 5, defaultLevel: 1 },
        effect: {
          selfBuff: { scope: "inCombat", effects: [] },
          teamBuff: { scope: "inCombat", effects: [] },
        },
      }],
      combatBuffs: [],
    }
    const store = useBuildStore()

    store.applyAgentConfig("agent_a", meta, {
      wEngineId: legacyId,
      combat: {
        activeBuffIds: [`wEngine:${legacyId}.self`, `wEngine:${legacyId}.team`],
        addedBuffs: [{
          id: `wEngine:${legacyId}.team`,
          sourceCategory: "wEngine",
          sourceKind: "wEngineTeam",
          wEngineModificationLevel: 3,
        }],
      },
    })

    expect(store.wEngineId).toBe(canonicalId)
    expect(store.selectedBuffIds).toEqual([`wEngine:${canonicalId}.self`, `wEngine:${canonicalId}.team`])
    expect(store.addedBuffs[0].id).toBe(`wEngine:${canonicalId}.team`)
    expect(store.activeBuffIds(meta)).toContain(`wEngine:${canonicalId}.self`)
    expect(store.activeBuffIds(meta)).toContain(`wEngine:${canonicalId}.team`)
  })

  it("restores one engine record and preserves an explicit zero in either key order", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const store = useBuildStore()
    const legacy = "wEngine:neon_fantasies.team"
    const current = "wEngine:zzz_wiki_1908.team"
    const pair = [[legacy, { coverage: 1 }], [current, { coverage: 0 }]] as const
    const restore = (entries: typeof pair[number][]) => {
      store.applyAgentConfig("hoshimi_miyabi", meta, { combat: {
        activeBuffIds: [legacy, current],
        runtimeInputs: Object.fromEntries(entries),
        manuallyUncheckedDefaultBuffIds: ["wEngine:neon_fantasies.self"],
        addedBuffs: entries.map(([id]) => ({ id, sourceKind: "wEngineTeam", wEngineModificationLevel: id === current ? 5 : 2 })),
      } })
      return store.buildInput(catalog, meta, [])
    }
    const onlyLegacy = restore([pair[0]])
    expect(onlyLegacy.combatBuffs.runtimeInputs[current].effects.effect_wiki_1908_team_dmg.coverage).toBe(1)
    const forward = restore([...pair])
    const reverse = restore([...pair].reverse())
    expect(reverse).toEqual(forward)
    expect(store.manuallyUncheckedDefaultBuffIds).toContain("wEngine:zzz_wiki_1908.self")
    expect(store.addedBuffs).toHaveLength(1)
    expect(reverse.combatBuffs.wEngineTeamModificationLevels[current]).toBe(5)
    expect(reverse.combatBuffs.runtimeInputs).not.toHaveProperty([legacy])
    expect(reverse.combatBuffs.runtimeInputs[current].effects.effect_wiki_1908_team_dmg.coverage).toBe(0)
  })

  it.each([
    { engine: "1908", effects: ["effect_wiki_1908_team_dmg"], max: 2 },
    { engine: "1826", effects: ["effect_wiki_1826_team_dmg", "effect_wiki_1826_team_atk"], max: 2 },
    { engine: "951", effects: ["effect_wiki_951_team_crit_dmg_iceCritDmg", "effect_wiki_951_team_crit_dmg_fireCritDmg"], max: 20 },
  ])("restores legacy team W-Engine $engine stacks from any effect and preserves coverage", async ({ engine, effects, max }) => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const store = useBuildStore()
    const id = `wEngine:zzz_wiki_${engine}.team`
    const restore = (runtime: object) => {
      store.applyAgentConfig("hoshimi_miyabi", meta, { combat: {
        activeBuffIds: [id], runtimeInputs: { [id]: runtime },
        addedBuffs: [{ id, sourceKind: "wEngineTeam", wEngineModificationLevel: 1 }],
      } })
      return store.buildInput(catalog, meta, [])
    }
    const first = effects[0]!
    const defaults = restore({ coverage: 1 }).combatBuffs.runtimeInputs[id].effects
    for (const key of effects) expect(defaults[key].stacks).toBe(max)
    for (const stacks of [0, 1, max]) {
      for (const coverage of [0, 0.5, 1]) {
        const current = restore({ effects: Object.fromEntries(effects.map(key => [key, { coverage, stacks }])) })
        const expected = calculateInCombatPanel(catalog, current).damage.totalFinalDamage
        for (const effect of effects) {
          const legacy = restore({ coverage, [effect]: { stacks } })
          for (const key of effects) {
            expect(legacy.combatBuffs.runtimeInputs[id].effects[key]).toMatchObject({ coverage, stacks })
          }
          expect(calculateInCombatPanel(catalog, legacy).damage.totalFinalDamage).toBe(expected)
          if (stacks === 0 && effect === effects.at(-1)) {
            await store.persist()
            store.selectAgent("hoshimi_miyabi", meta)
            const reloaded = store.buildInput(catalog, meta, []).combatBuffs.runtimeInputs[id].effects
            for (const key of effects) expect(reloaded[key]).toMatchObject({ stacks, coverage })
          }
        }
      }
    }
    const last = effects.at(-1)!
    const mixed = restore({ coverage: 1, [first]: { stacks: 1 }, effects: { [last]: { stacks: 0, coverage: 0 } } })
    expect(mixed.combatBuffs.runtimeInputs[id].effects[first].stacks).toBe(0)
    expect(mixed.combatBuffs.runtimeInputs[id].effects[last]).toMatchObject({ coverage: 0, stacks: 0 })
  })

  it("normalizes missing and non-numeric teammate w-engine ranks to refinement 1", async () => {
    const meta = teammateWEngineMeta()
    const store = useBuildStore()
    store.applyAgentConfig("agent_a", meta, { wEngineId: "engine_a" })
    const defaultId = "wEngine:engine_team_default.team"
    const invalidId = "wEngine:engine_team_invalid.team"

    await submitBuffDraft(store, {
      selectedBuffIds: [defaultId, invalidId],
      addedBuffs: [
        {
          id: defaultId,
          sourceCategory: "wEngine",
          sourceKind: "wEngineTeam",
        },
        {
          id: invalidId,
          sourceCategory: "wEngine",
          sourceKind: "wEngineTeam",
          wEngineModificationLevel: "not-a-rank",
        },
      ],
      runtimeInputs: {},
    }, meta)

    expect(store.addedBuffs.map(item => item.wEngineModificationLevel)).toEqual([1, 1])
    expect(store.buildInput({}, meta, []).combatBuffs.wEngineTeamModificationLevels).toEqual({
      [defaultId]: 1,
      [invalidId]: 1,
    })
  })

  it("migrates known legacy skill prefixes when loading and applying added buffs", async () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" }, combatBuffs: {} }],
      wEngines: [],
      combatBuffs: [],
    }
    const legacyBuff = {
      id: "legacy-ultimate",
      sourceCategory: "custom",
      sourceKind: "custom",
      name: { zhCN: "旧终结技 Buff" },
      effects: [{
        type: "fixed",
        stat: "dmgBonus",
        value: 20,
        target: { kind: "skill", skillTargets: [{ categoryId: "chain", moveIdPrefixes: ["ultimate_"] }] },
      }],
    }

    store.applyAgentConfig("agent_a", meta, { combat: { addedBuffs: [legacyBuff] } })
    expect(store.addedBuffs[0].effects[0].target.skillTargets).toEqual([
      { kind: "skillType", skillType: "ultimate" },
    ])

    await submitBuffDraft(store, { selectedBuffIds: [], addedBuffs: [{
      ...legacyBuff,
      id: "legacy-chain",
      effects: [{
        ...legacyBuff.effects[0],
        target: { kind: "skill", skillTargets: [{ categoryId: "chain", moveIdPrefixes: ["chain_"] }] },
      }],
    }] }, meta)
    expect(store.addedBuffs[0].effects[0].target.skillTargets).toEqual([
      { kind: "skillType", skillType: "chain" },
    ])
  })

  it("persists advanced damage, buff runtime, and default-buff exclusions", async () => {
    const store = useBuildStore()
    const meta = {
      agents: [{
        id: "agent_a",
        name: { zhCN: "角色 A" },
        coreSkill: { levels: [{ level: "F", label: { zhCN: "F" } }] },
        combatBuffs: { corePassive: { scope: "inCombat", effects: [] } },
      }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" }, effect: { selfBuff: { scope: "inCombat", effects: [] } } }],
      combatBuffs: [{
        id: "teammate_buff",
        effects: [{ id: "stacked", type: "stacked", stat: "atkFlat", value: 10, maxStacks: 3 }],
      }],
    }
    store.applyAgentConfig("agent_a", meta, { wEngineId: "engine_a" })
    store.setDamageConfig({
      mode: "custom",
      selectedEventId: "anomaly-1",
      events: [{ id: "anomaly-1", kind: "anomaly", anomalyEffect: "assault", procCount: 1 }],
      target: {
        presetId: "custom",
        defense: 1000,
        stunned: false,
        stunMultiplierPercent: 200,
        resistanceByElement: { physical: 20 },
      },
    })
    await submitBuffDraft(store, {
      selectedBuffIds: ["wEngine:engine_a.self", "teammate_buff"],
      runtimeInputs: { teammate_buff: { effects: { stacked: { stacks: 2 } } } },
    }, meta)

    const input = store.buildInput({}, meta, [])
    expect(input.damage.selectedEventId).toBe("anomaly-1")
    expect(input.damage.target.defense).toBe(1000)
    expect(input.damage.target.stunned).toBeUndefined()
    expect(input.damage.events[0].stunned).toBe(false)
    expect(store.targetConfig.defense).toBe(1000)
    expect(store.damageConfig.target).toBeUndefined()
    expect(input.combatBuffs.activeBuffIds).not.toContain("agent:agent_a.corePassive")
    expect(input.combatBuffs.runtimeInputs.teammate_buff.effects.stacked.stacks).toBe(2)

    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    expect(saved.byOwner.default.byAgent.agent_a.combat.manuallyUncheckedDefaultBuffIds).toContain("agent:agent_a.corePassive")
    expect(saved.byOwner.default.byAgent.agent_a.targetConfig.defense).toBe(1000)
    expect(saved.byOwner.default.byAgent.agent_a.targetConfig.stunned).toBeUndefined()
    expect(saved.byOwner.default.byAgent.agent_a.damage.target).toBeUndefined()
  })

  it("preserves future snapshots and Release event fields through a compatibility save", () => {
    const releaseEvent = {
      id: "release-1",
      kind: "anomaly",
      settlementType: "release",
      anomalyEffect: "corruption",
      triggerActorRef: { agentId: "agent_a", profileId: "aria-release" },
      anomalySource: {
        actorRef: { agentId: "source_agent" },
        snapshot: { agentId: "source_agent", sourceConfigHash: "future-hash" },
      },
      count: 1,
    }
    const sourceSnapshot = {
      agentId: "source_agent",
      sourceConfigHash: "future-hash",
      capturedAt: "2026-07-27T00:00:00.000Z",
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "agent_a",
          byAgent: {
            agent_a: {
              wEngineId: "engine_a",
              lastAnomalySourceSnapshot: sourceSnapshot,
              futureBuildField: { keep: true },
              damage: {
                mode: "custom",
                selectedEventId: "release-1",
                events: [releaseEvent],
              },
            },
          },
        },
      },
    }))
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    const store = useBuildStore()

    store.initialize({}, meta)
    store.persist()

    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    const config = saved.byOwner.default.byAgent.agent_a
    expect(config.lastAnomalySourceSnapshot).toEqual(sourceSnapshot)
    expect(config.futureBuildField).toEqual({ keep: true })
    expect(config.damage.events[0]).toMatchObject(releaseEvent)
  })

  it("persists calculation config in an owner-scoped and main-compatible shape", () => {
    localStorage.setItem("zzz-calculator.currentAccount.v1", "alice")
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"
    store.setTargetConfig({
      presetId: "custom",
      defense: 1234,
      stunned: false,
      stunMultiplierPercent: 175,
      resistanceByElement: { fire: 20 },
    })
    store.setDamageConfig({
      mode: "custom",
      selectedEventId: "direct-2",
      events: [{ id: "direct-2", kind: "direct", skillMultiplier: 250, count: 1 }],
    })
    store.persist()

    const webappSaved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    expect(webappSaved.byOwner.alice.currentAgentId).toBe("agent_a")
    expect(webappSaved.byOwner.alice.byAgent.agent_a.targetConfig.defense).toBe(1234)
    expect(webappSaved.byOwner.alice.byAgent.agent_a.targetConfig.stunned).toBeUndefined()
    expect(webappSaved.byOwner.alice.byAgent.agent_a.damage.events[0].stunned).toBe(true)
    expect(webappSaved.byOwner.alice.byAgent.agent_a.damage.target).toBeUndefined()

    const legacySaved = JSON.parse(localStorage.getItem("zzz-calculator.homeSelection.v1") || "{}")
    expect(legacySaved.byOwner.alice.currentAgentId).toBe("agent_a")
    expect(legacySaved.byOwner.alice.byAgent.agent_a.damage.target.defense).toBe(1234)
    expect(legacySaved.byOwner.alice.byAgent.agent_a.damage.target.resistanceByElement.fire).toBe(20)
  })

  it("keeps enemy target config when calculation config is saved separately", () => {
    const store = useBuildStore()
    const meta = {
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"
    store.setTargetConfig({
      presetId: "custom",
      defense: 1234,
      stunned: false,
      stunMultiplierPercent: 180,
      resistanceByElement: { physical: 20 },
    })

    store.setDamageConfig({
      mode: "custom",
      selectedEventId: "direct-2",
      events: [{ id: "direct-2", kind: "direct", skillMultiplier: 250, count: 1 }],
    })

    expect(store.targetConfig.defense).toBe(1234)
    expect(store.targetConfig.stunned).toBeUndefined()
    expect(store.damageConfig.target).toBeUndefined()
    expect(store.damageConfig.events[0].stunned).toBe(true)

    const input = store.buildInput({}, meta, [])
    expect(input.damage.selectedEventId).toBe("direct-2")
    expect(input.damage.target.defense).toBe(1234)
    expect(input.damage.target.resistanceByElement.physical).toBe(20)
  })

  it("expands skill group references for calculation input without rewriting the saved config", () => {
    const store = useBuildStore()
    const agent = {
      id: "agent_a",
      name: { zhCN: "角色 A" },
      skillGroups: [
        {
          id: "loop",
          name: { zhCN: "一变" },
          defaultCount: 10,
          minCount: 0,
          step: 1,
          events: [{ id: "hit", kind: "direct", skillMultiplier: 100, count: 2 }],
        },
        {
          id: "ultimate",
          name: { zhCN: "一大" },
          defaultCount: 2,
          minCount: 0,
          step: 1,
          events: [{ id: "burst", kind: "direct", skillMultiplier: 500, count: 1 }],
        },
      ],
    }
    const meta = {
      agents: [agent],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"
    store.setDamageConfig({
      mode: "custom",
      selectedEventId: "loop-ref",
      events: [
        { id: "intro", kind: "direct", skillMultiplier: 50, count: 1 },
        { id: "loop-ref", kind: "skillGroup", skillGroupId: "loop", count: 3, stunned: false },
        { id: "ult-ref", kind: "skillGroup", skillGroupId: "ultimate", count: 2, stunned: true },
      ],
    }, agent)

    expect(store.damageConfig.events.map((event: any) => event.kind)).toEqual(["direct", "skillGroup", "skillGroup"])

    const input = store.buildInput({}, meta, [])
    expect(input.damage.selectedEventId).toBe("loop-ref__hit")
    expect(input.damage.events.map((event: any) => event.id)).toEqual(["intro", "loop-ref__hit", "ult-ref__burst"])
    expect(input.damage.events.map((event: any) => event.kind)).toEqual(["direct", "direct", "direct"])
    expect(input.damage.events.map((event: any) => event.count)).toEqual([1, 6, 2])
    expect(input.damage.events.map((event: any) => event.stunned)).toEqual([true, false, true])

    const metaWithoutSkillGroups = {
      ...meta,
      agents: [{ id: "agent_a", name: { zhCN: "角色 A" } }],
    }
    const catalogWithSkillGroups = {
      agents: [agent],
      agentsMap: new Map([[agent.id, agent]]),
    }
    const inputFromCatalogFallback = store.buildInput(catalogWithSkillGroups, metaWithoutSkillGroups, [])
    expect(inputFromCatalogFallback.damage.selectedEventId).toBe("loop-ref__hit")
    expect(inputFromCatalogFallback.damage.events.map((event: any) => event.kind)).toEqual(["direct", "direct", "direct"])
    expect(inputFromCatalogFallback.damage.events.map((event: any) => event.count)).toEqual([1, 6, 2])
    expect(inputFromCatalogFallback.damage.events.map((event: any) => event.stunned)).toEqual([true, false, true])
  })

  it("ignores stale saved events when admin default mode uses role skill groups", () => {
    const store = useBuildStore()
    const agent = {
      id: "agent_a",
      name: { zhCN: "角色 A" },
      defaultCalculationConfig: {
        mode: "custom",
        selectedEventId: "loop-ref",
        events: [{ id: "loop-ref", kind: "skillGroup", skillGroupId: "loop", count: 10 }],
      },
      skillGroups: [{
        id: "loop",
        name: { zhCN: "一变" },
        defaultCount: 10,
        minCount: 0,
        step: 1,
        events: [{ id: "real-hit", kind: "direct", skillMultiplier: 500, count: 2 }],
      }],
    }
    const meta = {
      agents: [agent],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎 A" } }],
      combatBuffs: [],
    }
    store.agentId = "agent_a"
    store.wEngineId = "engine_a"
    store.setDamageConfig({
      mode: "adminDefault",
      selectedEventId: "stale-direct",
      events: [{ id: "stale-direct", kind: "direct", skillMultiplier: 100, count: 10 }],
    }, agent)

    expect(store.damageConfig.selectedEventId).toBe("loop-ref")
    expect(store.damageConfig.events.map((event: any) => event.kind)).toEqual(["skillGroup"])

    const input = store.buildInput({}, meta, [])
    expect(input.damage.selectedEventId).toBe("loop-ref__real-hit")
    expect(input.damage.events).toEqual([
      expect.objectContaining({
        id: "loop-ref__real-hit",
        kind: "direct",
        skillMultiplier: 500,
        count: 20,
      }),
    ])
  })

  it("selects the highest configured admin default loop at or below the current cinema", () => {
    const agent = {
      id: "agent_a",
      name: { zhCN: "角色 A" },
      defaultCalculationConfig: {
        mode: "custom",
        selectedEventId: "loop-0",
        events: [{ id: "loop-0", kind: "direct", skillMultiplier: 100, count: 1 }],
        variants: [
          {
            cinemaLevel: 2,
            mode: "custom",
            selectedEventId: "loop-2",
            events: [{ id: "loop-2", kind: "direct", skillMultiplier: 200, count: 2 }],
          },
          {
            cinemaLevel: 6,
            mode: "custom",
            selectedEventId: "loop-6",
            events: [{ id: "loop-6", kind: "direct", skillMultiplier: 600, count: 6 }],
          },
        ],
      },
    }

    expect(defaultDamageConfig(agent, 0).selectedEventId).toBe("loop-0")
    expect(defaultDamageConfig(agent, 0).mode).toBe("adminDefault")
    expect(defaultDamageConfig(agent, 1).selectedEventId).toBe("loop-0")
    expect(defaultDamageConfig(agent, 2).selectedEventId).toBe("loop-2")
    expect(defaultDamageConfig(agent, 5).selectedEventId).toBe("loop-2")
    expect(defaultDamageConfig(agent, 6).selectedEventId).toBe("loop-6")
  })

  it("refreshes saved admin default events when the current cinema changes", () => {
    const store = useBuildStore()
    const agent = {
      id: "agent_a",
      name: { zhCN: "角色 A" },
      defaultCalculationConfig: {
        mode: "custom",
        selectedEventId: "loop-0",
        events: [{ id: "loop-0", kind: "direct", skillMultiplier: 100, count: 1 }],
        variants: [
          {
            cinemaLevel: 2,
            mode: "custom",
            selectedEventId: "loop-2",
            events: [{ id: "loop-2", kind: "direct", skillMultiplier: 200, count: 2 }],
          },
        ],
      },
    }
    const meta = { agents: [agent], wEngines: [], combatBuffs: [] }

    store.agentId = "agent_a"
    store.setDamageConfig({
      mode: "adminDefault",
      selectedEventId: "stale",
      events: [{ id: "stale", kind: "direct", skillMultiplier: 50, count: 1 }],
    }, agent)
    expect(store.damageConfig.selectedEventId).toBe("loop-0")

    store.setCinemaLevel(5, meta)
    expect(store.damageConfig.selectedEventId).toBe("loop-2")
    expect(store.damageConfig.events[0]).toMatchObject({ id: "loop-2", skillMultiplier: 200 })
  })

  it("normalizes the sheer objective away from non-rupture agents", () => {
    const store = useBuildStore()
    const agent = { id: "agent_a", specialty: "attack" }

    store.setDamageConfig({
      mode: "sheer",
      selectedEventId: "sheer-1",
      events: [{ id: "sheer-1", kind: "sheer", skillMultiplier: 100, count: 1 }],
    }, agent)

    expect(store.damageConfig.mode).toBe("single")
    expect(store.damageConfig.selectedEventId).toBe("direct-1")
    expect(store.damageConfig.events).toHaveLength(1)
    expect(store.damageConfig.events[0].kind).toBe("direct")
  })

  it("normalizes admin default away when the agent has no default calculation", () => {
    expect(normalizeDamageModeForAgent("adminDefault", { id: "agent_a", specialty: "attack" })).toBe("single")
  })

  it("allows admin default mode when the agent only has skill groups", () => {
    expect(normalizeDamageModeForAgent("adminDefault", {
      id: "agent_a",
      specialty: "attack",
      skillGroups: [{
        id: "loop",
        events: [{ id: "hit", kind: "direct", skillMultiplier: 100, count: 1 }],
      }],
      defaultCalculationConfig: {
        mode: "custom",
        selectedEventId: null,
        events: [],
      },
    })).toBe("adminDefault")
  })

  it("keeps the sheer objective for rupture agents", () => {
    const store = useBuildStore()
    const agent = { id: "agent_a", specialty: "rupture" }

    store.setDamageConfig({
      mode: "sheer",
      selectedEventId: "sheer-1",
      events: [{ id: "sheer-1", kind: "sheer", skillMultiplier: 100, count: 1 }],
    }, agent)

    expect(store.damageConfig.mode).toBe("sheer")
    expect(store.damageConfig.selectedEventId).toBe("sheer-1")
    expect(store.damageConfig.events[0].kind).toBe("sheer")
  })

  it("retains manual coverage from Roxy's split buffs through calculation and reload", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const store = useBuildStore()
    const stun = "roxy.additional_stun"
    const imbuement = "roxy.additional_imbuement"
    const ability = "roxy.additional_ability"
    const combat = {
      activeBuffIds: [stun, imbuement],
      runtimeInputs: {
        [stun]: { effects: { roxy_additional_stun: { coverage: 0 } } },
        [imbuement]: { effects: { roxy_additional_imbuement: { coverage: 0.3 } } },
      },
    }
    store.applyAgentConfig("hoshimi_miyabi", meta, { combat })
    const effects = () => store.buildInput(catalog, meta, []).combatBuffs.runtimeInputs[ability].effects
    const manual = { roxy_additional_stun: { coverage: 0 }, roxy_additional_imbuement: { coverage: 0.3 } }
    expect(store.selectedBuffIds).toEqual([ability])
    expect(effects()).toMatchObject(manual)
    await store.persist()
    store.initialize(catalog, meta, { preserveSavedSelection: true })
    expect(effects()).toMatchObject(manual)
    expect(store.runtimeInputs).not.toHaveProperty([stun])
    expect(store.runtimeInputs).not.toHaveProperty([imbuement])

    // 旧版本曾只替换选中编号，运行值仍留在两个旧编号上。已写入新版的字段优先。
    store.applyAgentConfig("hoshimi_miyabi", meta, { combat: {
      activeBuffIds: [ability],
      runtimeInputs: { ...combat.runtimeInputs, [ability]: { effects: { roxy_additional_stun: { coverage: 0.6 } } } },
    } })
    expect(effects()).toMatchObject({ ...manual, roxy_additional_stun: { coverage: 0.6 } })
  })

  it("saves a queued draft for the previous agent without switching back or applying it to the current agent", async () => {
    const meta = buffPickerMeta()
    const store = useBuildStore()
    store.applyAgentConfig("agent_a", meta)
    const pending = submitBuffDraft(store, { selectedBuffIds: ["field.buff"] }, meta)
    store.applyAgentConfig("agent_b", meta)
    await pending

    expect(store.agentId).toBe("agent_b")
    expect(store.selectedBuffIds).not.toContain("field.buff")
    for (const document of [readBuildSelectionDocument(), readLegacySelectionDocument()]) {
      const saved = document.byOwner.default
      expect(saved.currentAgentId).toBe("agent_b")
      expect(saved.byAgent.agent_a.combat.activeBuffIds).toContain("field.buff")
      expect(saved.byAgent.agent_b).toBeUndefined()
    }
  })

  it.each([[], ["agent_b"], ["agent_b", "agent_a"]].map(via => ({ via })))(
    "reports a failed automatic save only on the original selection (via $via)", async ({ via }) => {
      const { store, meta } = legacyBuffPickerBuild()
      const write = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("保存失败") })
      try {
        const pending = store.persist()
        for (const id of via) store.applyAgentConfig(id, meta)
        await expect(pending).rejects.toThrow("保存失败")
        if (via.length) expect(store.saveError).toBe("")
        else expect(store.saveError).toContain("保存失败")
      } finally {
        write.mockRestore()
      }
    },
  )

  it.each(["before", "after"])("keeps a failed edit when its write settles %s reopening", async timing => {
    const store = useBuildStore()
    const meta = buffPickerMeta()
    store.initialize({}, meta)
    await store.persist()
    await withWriteLock(async ({ entered, release }) => {
      store.cinemaLevel = 2
      const pending = store.persist()
      await entered
      const reopen = () => store.initialize({}, meta, { resumePending: true })
      expect(store.saveState).toEqual({ status: "saving", pendingOwnerId: "default" })
      if (timing === "after") reopen()
      const fail = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("quota") })
      try {
        release()
        await expect(pending).rejects.toThrow("quota")
      } finally {
        fail.mockRestore()
      }
      if (timing === "before") reopen()
      expect(store.cinemaLevel).toBe(2)
      expect(store.saveError).toContain("quota")
      expect(store.saveState.status).toBe("failed")
      store.applyAgentConfig("agent_b", meta)
      expect(store.saveState).toEqual({ status: "idle", pendingOwnerId: "default" })
      store.discardForExternalReload()
      expect(store.hasPendingSelections).toBe(false)
      expect(store.saveError).toBe("")
      expect(store.saveState).toEqual({ status: "idle", pendingOwnerId: null })
    })
  })

  it("only moves the agent pointer when an expired preview overlaps a failed switch or draft", async () => {
    const store = useBuildStore()
    const meta = buffPickerMeta()
    const saved = { discMode: "optimized", selectedOptimizedRank: 3 }
    const raw = JSON.stringify({ version: 2, currentOwnerId: "default", byOwner: {
      default: { currentAgentId: "agent_a", byAgent: { agent_b: saved } },
    } })
    for (const key of ["zzz-calculator.webapp.build.v1", "zzz-calculator.homeSelection.v1"]) localStorage.setItem(key, raw)
    store.initialize({}, meta)
    await withWriteLock(async ({ entered, release }) => {
      store.selectAgent("agent_b", meta)
      store.previewManualDiscs()
      const pending = store.persist()
      await entered
      const fail = vi.spyOn(Storage.prototype, "setItem").mockImplementationOnce(() => { throw new Error("quota") })
      try {
        release()
        await expect(pending).rejects.toThrow("quota")
      } finally {
        fail.mockRestore()
      }
      await store.persist()
      expect(store.saveError).toBe("")
      await expect(store.saveBuffState({ selectedBuffIds: [], runtimeInputs: {}, addedBuffs: [] }, meta, {
        validate: async () => { throw new Error("资料已变化") },
      })).rejects.toThrow("资料已变化")
      await store.persist()
      for (const doc of [readBuildSelectionDocument(), readLegacySelectionDocument()]) {
        expect(doc.byOwner.default.currentAgentId).toBe("agent_b")
        expect(doc.byOwner.default.byAgent.agent_b).toEqual(saved)
      }
      store.setDiscMode("manual")
      await store.persist()
      expect(readBuildSelectionDocument().byOwner.default.byAgent.agent_b.discMode).toBe("manual")
    })
  })

  it("restores the latest queued edit when switching away and back under a write lock", async () => {
    const store = useBuildStore()
    const meta = buffPickerMeta()
    store.initialize({}, meta)
    await store.persist()
    await withWriteLock(async ({ entered, release }) => {
      store.setCinemaLevel(1, meta)
      await entered
      store.setCinemaLevel(2, meta)
      store.selectAgent("agent_b", meta)
      store.setCinemaLevel(3, meta)
      store.selectAgent("agent_a", meta)
      const visible = store.cinemaLevel
      release()
      await store.persist()
      expect(visible).toBe(2)
      for (const doc of [readBuildSelectionDocument(), readLegacySelectionDocument()]) {
        const owner = doc.byOwner.default
        expect(owner.currentAgentId).toBe("agent_a")
        expect(owner.byAgent.agent_a.cinemaLevel).toBe(2)
        expect(owner.byAgent.agent_b.cinemaLevel).toBe(3)
      }
    })
  })

  it("does not adopt another tab's baseline when returning to an agent with a queued edit", async () => {
    const store = useBuildStore()
    const meta = buffPickerMeta()
    store.initialize({}, meta)
    await store.persist()
    await withWriteLock(async ({ entered, release }) => {
      store.cinemaLevel = 2
      const pending = store.persist()
      await entered
      store.selectAgent("agent_b", meta)
      const doc = readBuildSelectionDocument()
      doc.byOwner.default.byAgent.agent_a.cinemaLevel = 6
      localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
      store.initialize({}, meta, { ownerId: "default", resumePending: true })
      store.selectAgent("agent_a", meta)
      release()
      await expect(pending).rejects.toThrow("已被其他页面或导入更新")
      expect(store.cinemaLevel).toBe(2)
      store.setCinemaLevel(3, meta)
      store.selectAgent("agent_b", meta)
      store.selectAgent("agent_a", meta)
      expect(store.cinemaLevel).toBe(3)
      expect(readBuildSelectionDocument().byOwner.default.byAgent.agent_a.cinemaLevel).toBe(6)
      store.initialize({}, meta)
      expect(store.cinemaLevel).toBe(6)
    })
  })

  it("does not expose a queued draft before validation or after rejection", async () => {
    const store = useBuildStore()
    const meta = buffPickerMeta()
    store.initialize({}, meta)
    await store.persist()
    await withWriteLock(async ({ entered, release }) => {
      const pending = store.saveBuffState({ selectedBuffIds: ["field.buff"], runtimeInputs: {}, addedBuffs: [] }, meta, {
        validate: async () => { throw new Error("草稿校验失败") },
      })
      await entered
      store.selectAgent("agent_b", meta)
      store.selectAgent("agent_a", meta)
      const visible = store.selectedBuffIds.includes("field.buff")
      release()
      await expect(pending).rejects.toThrow("草稿校验失败")
      await store.persist()
      expect(visible).toBe(false)
      expect(readBuildSelectionDocument().byOwner.default.byAgent.agent_a.combat.activeBuffIds).not.toContain("field.buff")
    })
  })

  it("serializes ordinary build persistence with the drive disc import lock", async () => {
    await withWriteLock(async ({ release, names }) => {
      release()
      const store = useBuildStore()
      store.agentId = "agent_a"
      store.agentLevel = 60

      await store.persist()

      expect(names).toEqual([
        "zzz-drive-disc-import:store",
      ])
      const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
      expect(saved.byOwner.default.byAgent.agent_a.agentLevel).toBe(60)
    })
  })

  it("rejects a queued build save when an import changes the selection documents first", async () => {
    await withWriteLock(async ({ entered, release }) => {
      const store = useBuildStore()
      store.agentId = "agent_a"
      store.agentLevel = 50
      const save = store.persist()
      await entered
      localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
        version: 2,
        currentOwnerId: "default",
        byOwner: { default: { currentAgentId: "agent_a", byAgent: { agent_a: { agentLevel: 60 } } } },
      }))
      release()

      await expect(save).rejects.toThrow("配置在保存期间被导入或其他页面更新")
      const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
      expect(saved.byOwner.default.byAgent.agent_a.agentLevel).toBe(60)
      expect(store.saveError).toContain("配置在保存期间被导入或其他页面更新")
      expect(store.saveState).toEqual({ status: "conflict", pendingOwnerId: "default" })
    })
  })

  it("defaults a release-profile agent to one self-sourced anomaly event without an administrator rotation", () => {
    const vivian = {
      id: "vivian",
      name: { zhCN: "薇薇安" },
      attribute: "ether",
      specialty: "anomaly",
      anomalyReleaseProfiles: [{ id: "core_passive", default: true, supportedElements: ["ether"] }],
      combatBuffs: { corePassive: null, additionalAbility: null, cinemaBuffs: [] },
    }
    const engine = { id: "engine_a", name: { zhCN: "音擎 A" } }
    const meta = { agents: [vivian], wEngines: [engine], combatBuffs: [] }

    expect(hasAdminDefaultCalculation(vivian)).toBe(false)
    const config = defaultDamageConfig(vivian)
    expect(config.mode).toBe("anomaly")
    expect(config.events).toHaveLength(1)
    expect(config.events[0]).toMatchObject({
      kind: "anomaly",
      settlementType: "release",
      anomalyEffect: "corruption",
      count: 1,
      stunned: true,
      triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
      anomalySource: { actorRef: { agentId: "vivian" } },
    })

    const store = useBuildStore()
    store.initialize(meta, meta)
    expect(store.damageConfig.mode).toBe("anomaly")
    expect(store.damageConfig.events[0].settlementType).toBe("release")
    expect(store.damageConfig.events[0].anomalyEffect).toBe("corruption")
    const optimizerInput = store.buildInput(meta, meta, [])
    expect(optimizerInput.damage.mode).toBe("anomaly")
    expect(optimizerInput.damage.events).toHaveLength(1)
    expect(optimizerInput.damage.events[0]).toMatchObject({
      settlementType: "release",
      anomalyEffect: "corruption",
      triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
      anomalySource: { actorRef: { agentId: "vivian" } },
    })
  })

  it("keeps Vivian Plan B single self-sourced release default at P6 despite skillGroups, preserves legacy P0 saves, and falls back C6 profiles when lowering cinema", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const vivian = catalog.agentsMap.get("vivian")
    expect(vivian.skillGroups?.length).toBeGreaterThanOrEqual(3)
    expect(hasAdminDefaultCalculation(vivian)).toBe(false)

    const freshDefault = defaultDamageConfig(vivian, 0, 6)
    expect(freshDefault.mode).toBe("anomaly")
    expect(freshDefault.events).toHaveLength(1)
    expect(freshDefault.events[0]).toMatchObject({
      kind: "anomaly",
      settlementType: "release",
      anomalyEffect: "corruption",
      count: 1,
      stunned: true,
      triggerActorRef: { agentId: "vivian", profileId: "core_passive" },
      anomalySource: { actorRef: { agentId: "vivian" } },
    })

    // Fresh build defaults to P6 with single self-sourced release and no preselected teammates
    const store = useBuildStore()
    store.applyAgentConfig("vivian", meta, {})
    expect(store.potentialLevel).toBe(6)
    expect(store.damageConfig.mode).toBe("anomaly")
    expect(store.damageConfig.events).toHaveLength(1)
    expect(store.buffPickerState).toBeNull()
    expect(store.selectedBuffIds).toEqual([])

    // Legacy / explicit P0 save and manual events must NOT be overwritten
    store.applyAgentConfig("vivian", meta, {
      potentialLevel: 0,
      cinemaLevel: 2,
      damage: {
        mode: "custom",
        selectedEventId: "manual-e1",
        events: [{ id: "manual-e1", kind: "direct", skillMultiplier: 200, count: 1, stunned: false, critMode: "expected" }],
      },
    })
    expect(store.potentialLevel).toBe(0)
    expect(store.cinemaLevel).toBe(2)
    expect(store.damageConfig.mode).toBe("custom")
    expect(store.damageConfig.events[0].id).toBe("manual-e1")

    // Selecting C6 special release then lowering cinema 6 -> 2 cleanly falls back to core_passive
    store.applyAgentConfig("vivian", meta, {
      cinemaLevel: 6,
      potentialLevel: 6,
      damage: {
        mode: "anomaly",
        selectedEventId: "vivian-self-corruption-release",
        events: [{
          id: "vivian-self-corruption-release",
          kind: "anomaly",
          settlementType: "release",
          anomalyEffect: "corruption",
          count: 1,
          stunned: true,
          triggerActorRef: { agentId: "vivian", profileId: "cinema6_special_release_5" },
          anomalySource: { actorRef: { agentId: "vivian" } },
        }],
      },
    })
    expect(store.damageConfig.events[0].triggerActorRef.profileId).toBe("cinema6_special_release_5")
    store.setCinemaLevel(2, meta)
    expect(store.damageConfig.events[0].triggerActorRef.profileId).toBe("core_passive")
  })

  it("uses Velina's maintained Wind Corrosion default for a new build", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const agent = catalog.agentsMap.get("velina")
    const store = useBuildStore()
    store.applyAgentConfig("velina", meta, {})
    await store.persist()
    expect(store.damageConfig.mode).toBe("adminDefault")
    expect(store.buildInput(catalog, meta, []).damage.events[0]).toMatchObject({ kind: "anomaly", settlementType: "attribute", anomalyEffect: "wind_corrosion", procCount: 1, count: 1 })
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1")!)
    expect(saved.byOwner.default.byAgent.velina.damage.mode).toBe("adminDefault")
    for (let level = 0; level <= 6; level++) {
      expect(defaultDamageConfig(agent, level).events).toEqual(agent.defaultCalculationConfig.events)
    }
  })

  it("preserves Velina's saved direct configuration instead of applying the maintained default", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const store = useBuildStore()
    store.applyAgentConfig("velina", meta, { damage: { mode: "single", selectedEventId: "direct-1", events: [{ id: "direct-1", kind: "direct", skillMultiplier: 100, count: 1, stunned: true, critMode: "expected" }] } })
    await store.persist()
    expect(store.damageConfig.mode).toBe("single")
    expect(store.buildInput(catalog, meta, []).damage.events[0]).toMatchObject({ kind: "direct", skillMultiplier: 100, count: 1 })
    const saved = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1")!)
    expect(saved.byOwner.default.byAgent.velina.damage.mode).toBe("single")
  })

  it("exposes sunbringer as the catalog defaultAgentId and switches each account once per featured default release", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    expect(catalog.defaultAgentId).toBe("sunbringer")
    expect(meta.defaultAgentId).toBe("sunbringer")

    // Seed two existing accounts that had previously selected older characters before the update.
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "ye_shunguang",
          byAgent: { ye_shunguang: { agentLevel: 50 } },
        },
        alt: {
          currentAgentId: "hoshimi_miyabi",
          byAgent: { hoshimi_miyabi: { agentLevel: 55 } },
        },
      },
    }))

    // First load for account "default": switches once to sunbringer and preserves ye_shunguang config.
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    const first = useBuildStore()
    first.initialize(catalog, meta)
    expect(first.agentId).toBe("sunbringer")
    await first.persist()
    const afterFirstSwitch = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1")!)
    expect(afterFirstSwitch.byOwner.default.byAgent.ye_shunguang.agentLevel).toBe(50)
    expect(JSON.parse(localStorage.getItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY)!)).toEqual({
      version: 1,
      byOwner: { default: "sunbringer" },
    })

    // User switches back to ye_shunguang on "default"; reloading stays on ye_shunguang.
    first.selectAgent("ye_shunguang", meta)
    await first.persist()
    expect(first.agentLevel).toBe(50)
    setActivePinia(createPinia())
    const reloadedDefault = useBuildStore()
    reloadedDefault.initialize(catalog, meta)
    expect(reloadedDefault.agentId).toBe("ye_shunguang")
    expect(reloadedDefault.agentLevel).toBe(50)

    // Switching to account "alt": applies sunbringer once for "alt", then respects user's choice.
    localStorage.setItem("zzz-calculator.currentAccount.v1", "alt")
    setActivePinia(createPinia())
    const altStore = useBuildStore()
    altStore.initialize(catalog, meta)
    expect(altStore.agentId).toBe("sunbringer")
    await altStore.persist()
    altStore.selectAgent("hoshimi_miyabi", meta)
    await altStore.persist()
    setActivePinia(createPinia())
    const reloadedAlt = useBuildStore()
    reloadedAlt.initialize(catalog, meta)
    expect(reloadedAlt.agentId).toBe("hoshimi_miyabi")
    expect(reloadedAlt.agentLevel).toBe(55)

    // Next website release changes defaultAgentId: switches account "alt" once again.
    const nextMeta = { ...meta, defaultAgentId: "aria" }
    setActivePinia(createPinia())
    const nextRelease = useBuildStore()
    nextRelease.initialize({ ...catalog, defaultAgentId: "aria" }, nextMeta)
    expect(nextRelease.agentId).toBe("aria")
    expect(JSON.parse(localStorage.getItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY)!).byOwner.alt).toBe("aria")

    // Deleting an account clears its applied marker, and malformed marker storage degrades safely.
    clearAppliedDefaultAgentForOwner("alt")
    expect(JSON.parse(localStorage.getItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY)!).byOwner.alt).toBeUndefined()
    localStorage.setItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY, "{broken-json")
    setActivePinia(createPinia())
    const recovered = useBuildStore()
    recovered.initialize(catalog, meta)
    expect(recovered.agentId).toBe("sunbringer")
    expect(JSON.parse(localStorage.getItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY)!).byOwner.alt).toBe("sunbringer")

    // Preserving saved selection (e.g. post-import refresh) keeps the imported character and marks current default applied.
    localStorage.removeItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY)
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    setActivePinia(createPinia())
    const postImport = useBuildStore()
    postImport.initialize(catalog, meta, { preserveSavedSelection: true })
    expect(postImport.agentId).toBe("ye_shunguang")
    expect(JSON.parse(localStorage.getItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY)!).byOwner.default).toBe("sunbringer")

    // Helper remains available for explicit callers too.
    localStorage.removeItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY)
    markDefaultAgentAppliedForMeta(meta, "default", catalog)
    expect(JSON.parse(localStorage.getItem(APPLIED_DEFAULT_AGENT_STORAGE_KEY)!).byOwner.default).toBe("sunbringer")
  })

  it("auto-normalizes legacy misconfigured direct custom events to sharp for armorer and sheer for rupture agents", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)
    const store = useBuildStore()

    store.applyAgentConfig("sunbringer", meta, {
      damage: {
        mode: "custom",
        selectedEventId: "direct-1",
        events: [
          {
            id: "direct-1",
            kind: "direct",
            skillRef: { agentSkillId: "sunbringer", categoryId: "basic", moveId: "move_1601004", rowId: "damage" },
            critMode: "crit",
            count: 2,
            stunned: false,
          },
          {
            id: "direct-2",
            kind: "direct",
            skillRef: { agentSkillId: "sunbringer", categoryId: "chain", moveId: "move_1601021", rowId: "damage" },
            critMode: "expected",
            count: 1,
            stunned: true,
          },
        ],
      },
    })
    expect(store.damageConfig.events.map((event: any) => event.kind)).toEqual(["sharp", "sharp"])
    expect(store.damageConfig.events[0]).toMatchObject({
      id: "direct-1",
      kind: "sharp",
      critMode: "sharpCrit",
      count: 2,
      stunned: false,
      skillRef: { agentSkillId: "sunbringer", categoryId: "basic", moveId: "move_1601004", rowId: "damage" },
    })
    expect(store.damageConfig.events[1]).toMatchObject({
      id: "direct-2",
      kind: "sharp",
      critMode: "expected",
      count: 1,
      stunned: true,
    })

    store.applyAgentConfig("yixuan", meta, {
      damage: {
        mode: "custom",
        selectedEventId: "direct-1",
        events: [{
          id: "direct-1",
          kind: "direct",
          skillMultiplier: 250,
          critMode: "expected",
          count: 3,
          stunned: true,
        }],
      },
    })
    expect(store.damageConfig.events[0]).toMatchObject({
      id: "direct-1",
      kind: "sheer",
      skillMultiplier: 250,
      critMode: "expected",
      count: 3,
      stunned: true,
    })
  })

  it("preserves lastAnomalySourceSnapshot.capturedAt when repeated calculate produces identical snapshot content", async () => {
    const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..")
    const catalog = await loadCalculatorContext(repoRoot)
    const meta = buildMeta(catalog)
    vi.useFakeTimers()
    try {
      vi.setSystemTime(new Date("2026-12-07T10:00:00.000Z"))
      const store = useBuildStore()
      store.initialize(catalog, meta)
      const before = readBuildSelectionDocument()
      store.calculate(catalog, store.buildInput(catalog, meta, []))
      const firstCapturedAt = store.lastAnomalySourceSnapshot?.capturedAt
      expect(firstCapturedAt).toBe("2026-12-07T10:00:00.000Z")
      expect(readBuildSelectionDocument()).toEqual(before)
      await store.persist()
      const saved = readBuildSelectionDocument().byOwner.default.byAgent[store.agentId]
      expect(saved.lastAnomalySourceSnapshot.capturedAt).toBe(firstCapturedAt)

      vi.setSystemTime(new Date("2026-12-07T10:05:00.000Z"))
      store.calculate(catalog, store.buildInput(catalog, meta, []))
      expect(store.lastAnomalySourceSnapshot?.capturedAt).toBe("2026-12-07T10:00:00.000Z")
    } finally {
      vi.useRealTimers()
    }
  })

  it("drains already-queued old-account saves during suspendPersistence and suppresses old-account autosaves until re-initialized", async () => {
    const meta = buffPickerMeta()
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    const store = useBuildStore()
    store.initialize({}, meta)

    await withWriteLock(async ({ entered, release }) => {
      store.agentLevel = 55
      const queuedSave = store.persist()
      await entered

      // Acquire persistence pause while queuedSave is still waiting in buildPersistQueue
      const suspendPromise = store.suspendPersistence()

      // New autosave during drain/pause is suppressed and must not enqueue
      store.agentLevel = 40
      await store.persist()

      // Release the lock: already-queued save (agentLevel=55) MUST flush cleanly without being killed!
      release()
      await queuedSave
      const releasePause = await suspendPromise

      expect(readBuildSelectionDocument().byOwner.default.byAgent.agent_a.agentLevel).toBe(55)
      expect(store.externalSyncConflict).toBe("")

      // While pause lease is held, new persist calls remain suppressed
      store.agentLevel = 42
      await store.persist()
      expect(readBuildSelectionDocument().byOwner.default.byAgent.agent_a.agentLevel).toBe(55)

      // Once the scoped lease is released in finally, normal persistence resumes immediately
      releasePause()
      store.agentLevel = 58
      await store.persist()
      expect(readBuildSelectionDocument().byOwner.default.byAgent.agent_a.agentLevel).toBe(58)
    })
  })

  it("silently discards stale-generation queued writes after initialize without setting externalSyncConflict", async () => {
    const meta = buffPickerMeta()
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    const store = useBuildStore()
    store.initialize({}, meta)

    await withWriteLock(async ({ entered, release }) => {
      store.agentLevel = 51
      const staleSave = store.persist()
      await entered

      // Re-initialize advances generation before the old queued save runs inside the lock
      store.initialize({}, meta)
      release()
      await expect(staleSave).resolves.toBeUndefined()
      expect(store.externalSyncConflict).toBe("")
      expect(readBuildSelectionDocument()?.byOwner?.default?.byAgent?.agent_a?.agentLevel).not.toBe(51)
    })
  })

  it("rolls back the first document on ordinary persist() when the second localStorage write fails, then retries cleanly", async () => {
    const meta = buffPickerMeta()
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    const store = useBuildStore()
    store.initialize({}, meta)
    store.agentLevel = 50
    await store.persist()

    const beforeBuild = localStorage.getItem("zzz-calculator.webapp.build.v1")
    const beforeLegacy = localStorage.getItem("zzz-calculator.homeSelection.v1")
    const originalSetItem = Storage.prototype.setItem
    let shouldFail = true
    const spy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (key, value) {
      if (key === "zzz-calculator.homeSelection.v1" && shouldFail) {
        shouldFail = false
        throw new Error("quota-full")
      }
      return originalSetItem.call(this, key, value)
    })

    try {
      store.agentLevel = 59
      await expect(store.persist()).rejects.toThrow("quota-full")
      expect(localStorage.getItem("zzz-calculator.webapp.build.v1")).toBe(beforeBuild)
      expect(localStorage.getItem("zzz-calculator.homeSelection.v1")).toBe(beforeLegacy)
    } finally {
      spy.mockRestore()
    }

    await expect(useAccountStore().switchTo("other")).rejects.toThrow("配装尚未保存")
    // The failed ordinary edit belongs to this session, even after visiting another agent.
    store.selectAgent("agent_b", meta)
    store.selectAgent("agent_a", meta)
    expect(store.agentLevel).toBe(59)
    // Retry must succeed without triggering a false baseline conflict
    await expect(store.persist()).resolves.toBeUndefined()
    expect(store.externalSyncConflict).toBe("")
    expect(readBuildSelectionDocument().byOwner.default.byAgent.agent_a.agentLevel).toBe(59)
  })

  it("reloads imported values together with the matching baseline before saving", async () => {
    const meta = buffPickerMeta()
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    const store = useBuildStore()
    store.initialize({}, meta)
    await store.persist()

    // Simulate an in-tab drive disc import rewriting buildSelection & legacySelection
    const buildDoc = readBuildSelectionDocument()
    const legacyDoc = readLegacySelectionDocument()
    buildDoc.byOwner.default.byAgent.agent_a.selectedLoadoutId = "imported-loadout"
    legacyDoc.byOwner.default.byAgent.agent_a.selectedLoadoutId = "imported-loadout"
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildDoc))
    localStorage.setItem("zzz-calculator.homeSelection.v1", JSON.stringify(legacyDoc))

    store.initialize({}, meta, { ownerId: "default", preserveSavedSelection: true, resumePending: true })
    expect(store.selectedLoadoutId).toBe("imported-loadout")
    store.agentLevel = 57
    await expect(store.persist()).resolves.toBeUndefined()
    expect(store.externalSyncConflict).toBe("")
  })

  it("atomically persists applyCalculationAndTargetConfig before updating Pinia state and handles Boss link/detach", async () => {
    const bossMeta = {
      ...buffPickerMeta(),
      combatBuffs: [
        {
          id: "boss.test",
          sourceType: "boss",
          target: {
            defense: 1200,
            weaknessElements: ["ice"],
            resistanceElements: ["fire"],
            resistanceOverrides: { ice: null, fire: "", electric: 0 },
          },
          effects: [],
        },
      ],
    }

    // resolveBossTargetConfig ignores null/empty overrides and honors explicit numeric 0
    const resolved = resolveBossTargetConfig(bossMeta.combatBuffs[0])
    expect(resolved.resistanceByElement.ice).toBe(-20)
    expect(resolved.resistanceByElement.fire).toBe(20)
    expect(resolved.resistanceByElement.electric).toBe(0)

    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    const store = useBuildStore()
    store.initialize({}, bossMeta)
    store.selectedBuffIds = ["boss.test"]
    store.runtimeInputs = { "boss.test": { coverage: 1 } }
    await store.persist()

    // 1. While Boss is active and detachBoss is false, only stunMultiplierPercent updates in targetConfig
    await store.applyCalculationAndTargetConfig({
      damageConfig: { mode: "single", selectedEventId: "direct-1", events: [{ id: "direct-1", kind: "direct", skillMultiplier: 320, count: 1, stunned: true }] },
      targetConfig: { presetId: "custom", defense: 500, stunMultiplierPercent: 200 },
      detachBoss: false,
    }, bossMeta.agents[0], bossMeta)
    expect(store.selectedBuffIds).toContain("boss.test")
    expect(store.targetConfig.stunMultiplierPercent).toBe(200)
    expect(store.targetConfig.defense).toBe(952.8)
    expect(store.damageConfig.events[0].skillMultiplier).toBe(320)

    // 2. When persistence fails during detachBoss, Pinia memory remains 100% untouched
    const originalSetItem = Storage.prototype.setItem
    const failSpy = vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("storage-write-denied")
    })
    try {
      await expect(store.applyCalculationAndTargetConfig({
        damageConfig: { mode: "single", selectedEventId: "direct-1", events: [{ id: "direct-1", kind: "direct", skillMultiplier: 999, count: 1, stunned: true }] },
        targetConfig: { presetId: "custom", defense: 777, stunMultiplierPercent: 175 },
        detachBoss: true,
      }, bossMeta.agents[0], bossMeta)).rejects.toThrow("storage-write-denied")
      expect(store.selectedBuffIds).toContain("boss.test")
      expect(store.targetConfig.defense).toBe(952.8)
      expect(store.damageConfig.events[0].skillMultiplier).toBe(320)
    } finally {
      failSpy.mockRestore()
    }

    // 3. When persistence succeeds with detachBoss=true, Boss buff is detached and custom target applied atomically
    await store.applyCalculationAndTargetConfig({
      damageConfig: { mode: "single", selectedEventId: "direct-1", events: [{ id: "direct-1", kind: "direct", skillMultiplier: 450, count: 1, stunned: true }] },
      targetConfig: { presetId: "custom", defense: 777, stunMultiplierPercent: 175 },
      detachBoss: true,
    }, bossMeta.agents[0], bossMeta)
    expect(store.selectedBuffIds).not.toContain("boss.test")
    expect(store.runtimeInputs["boss.test"]).toBeUndefined()
    expect(store.targetConfig.presetId).toBe("custom")
    expect(store.targetConfig.defense).toBe(777)
    expect(store.targetConfig.stunMultiplierPercent).toBe(175)
    expect(store.damageConfig.events[0].skillMultiplier).toBe(450)
    void originalSetItem
  })

  it("releases buildStore persistence pause automatically when accountStore.switchTo fails and increments externalReloadVersion", async () => {
    const meta = buffPickerMeta()
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    const buildStore = useBuildStore()
    buildStore.initialize({}, meta)
    const accountStore = useAccountStore()

    await expect(accountStore.switchTo("nonexistent-owner")).rejects.toThrow()

    buildStore.agentLevel = 57
    await buildStore.persist()
    expect(readBuildSelectionDocument().byOwner.default.byAgent.agent_a.agentLevel).toBe(57)

    expect(accountStore.externalReloadVersion).toBe(0)
    accountStore.notifyExternalReload()
    expect(accountStore.externalReloadVersion).toBe(1)
  })

  it("migrates legacy Zhao core buff split without gifting Cohesion to Yixuan+Zhao alone, while preserving Cohesion for eligible teams and migrating HP input", async () => {
    const zhaoMeta = {
      agents: [
        { id: "yixuan", name: { zhCN: "仪玄" }, specialty: "rupture", combatBuffs: {} },
        { id: "evelyn_chevalier", name: { zhCN: "伊芙琳" }, specialty: "attack", combatBuffs: {} },
      ],
      wEngines: [{ id: "engine_a", name: { zhCN: "音擎" }, effect: {} }],
      teammateCombatBuffGroups: [
        {
          id: "zhao",
          name: { zhCN: "照" },
          attribute: "ice",
          specialty: "defense",
          buffs: [
            { id: "buff_7a09645b2f", source: { zhCN: "核心被动" }, scope: "inCombat", effects: [] },
            { id: "zhao.additional.cohesion", source: { zhCN: "额外能力：凝聚力" }, scope: "inCombat", effects: [] },
          ],
        },
        {
          id: "nicole",
          name: { zhCN: "妮可" },
          attribute: "ether",
          specialty: "support",
          buffs: [{ id: "nicole.core_def_reduction", source: { zhCN: "核心被动" }, scope: "inCombat", effects: [] }],
        },
      ],
      combatBuffs: [],
    }
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "yixuan",
          byAgent: {
            yixuan: {
              wEngineId: "engine_a",
              buffPickerState: { teammateSlots: [{ teammateId: "zhao", cinemaLevel: 0 }, null] },
              combat: {
                activeBuffIds: ["buff_7a09645b2f"],
                runtimeInputs: {
                  buff_7a09645b2f: {
                    effects: {
                      effect_2b727bb5b2: { coverage: 1 },
                      effect_zhao_hp_to_dmg: { sourceValue: 24032, coverage: 0.8 },
                    },
                  },
                },
              },
            },
            evelyn_chevalier: {
              wEngineId: "engine_a",
              buffPickerState: { teammateSlots: [{ teammateId: "zhao", cinemaLevel: 0 }, null] },
              combat: {
                activeBuffIds: ["buff_7a09645b2f"],
                runtimeInputs: {
                  buff_7a09645b2f: {
                    effects: {
                      effect_zhao_hp_to_dmg: { sourceValue: 24032, coverage: 0.9 },
                    },
                  },
                },
              },
            },
          },
        },
      },
    }))

    // 1. Yixuan + Zhao only: must NOT auto-enable Cohesion, MUST migrate saved HP/coverage without losing value
    const store = useBuildStore()
    store.initialize({}, zhaoMeta)
    expect(store.selectedBuffIds).toContain("buff_7a09645b2f")
    expect(store.selectedBuffIds).not.toContain("zhao.additional.cohesion")
    expect(store.runtimeInputs["zhao.additional.cohesion"]?.effects?.effect_zhao_hp_to_dmg).toEqual({
      sourceValue: 24032,
      coverage: 0.8,
    })
    expect(store.runtimeInputs["buff_7a09645b2f"]?.effects?.effect_zhao_hp_to_dmg).toBeUndefined()
    expect(store.runtimeInputs["buff_7a09645b2f"]?.effects?.effect_2b727bb5b2).toEqual({ coverage: 1 })

    // 2. Evelyn (attack) + Zhao: eligible legacy team migrates Cohesion enabled + HP input
    store.selectAgent("evelyn_chevalier", zhaoMeta)
    expect(store.selectedBuffIds).toContain("buff_7a09645b2f")
    expect(store.selectedBuffIds).toContain("zhao.additional.cohesion")
    expect(store.runtimeInputs["zhao.additional.cohesion"]?.effects?.effect_zhao_hp_to_dmg).toEqual({
      sourceValue: 24032,
      coverage: 0.9,
    })

    // 3. Yixuan + Zhao + Nicole (3rd support member): eligible legacy 3-member team preserves Cohesion
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "yixuan",
          byAgent: {
            yixuan: {
              wEngineId: "engine_a",
              buffPickerState: {
                teammateSlots: [
                  { teammateId: "zhao", cinemaLevel: 0 },
                  { teammateId: "nicole", cinemaLevel: 0 },
                ],
              },
              combat: {
                activeBuffIds: ["buff_7a09645b2f", "nicole.core_def_reduction"],
                runtimeInputs: {
                  buff_7a09645b2f: { effects: { effect_zhao_hp_to_dmg: { sourceValue: 24032 } } },
                },
              },
            },
          },
        },
      },
    }))
    setActivePinia(createPinia())
    const thirdStore = useBuildStore()
    thirdStore.initialize({}, zhaoMeta)
    expect(thirdStore.selectedBuffIds).toContain("buff_7a09645b2f")
    expect(thirdStore.selectedBuffIds).toContain("zhao.additional.cohesion")
    expect(thirdStore.runtimeInputs["zhao.additional.cohesion"]?.effects?.effect_zhao_hp_to_dmg?.sourceValue).toBe(24032)

    // 4. Once user explicitly unchecks Cohesion and saves, reload does NOT re-enable it
    await thirdStore.saveBuffState({
      selectedBuffIds: ["buff_7a09645b2f", "nicole.core_def_reduction"],
      addedBuffs: [],
      runtimeInputs: thirdStore.runtimeInputs,
      buffPickerState: thirdStore.buffPickerState,
    }, zhaoMeta, {})
    setActivePinia(createPinia())
    const reloaded = useBuildStore()
    reloaded.initialize({}, zhaoMeta)
    expect(reloaded.selectedBuffIds).toContain("buff_7a09645b2f")
    expect(reloaded.selectedBuffIds).not.toContain("zhao.additional.cohesion")

    // 5. Partial new runtime (only coverage on zhao.additional.cohesion) must STILL inherit legacy sourceValue from buff_7a09645b2f
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "evelyn_chevalier",
          byAgent: {
            evelyn_chevalier: {
              wEngineId: "engine_a",
              buffPickerState: { teammateSlots: [{ teammateId: "zhao", cinemaLevel: 0 }, null] },
              combat: {
                activeBuffIds: ["buff_7a09645b2f", "zhao.additional.cohesion"],
                runtimeInputs: {
                  buff_7a09645b2f: { effects: { effect_zhao_hp_to_dmg: { sourceValue: 24032, coverage: 0.9 } } },
                  "zhao.additional.cohesion": { effects: { effect_zhao_hp_to_dmg: { coverage: 0.6 } } },
                },
              },
            },
          },
        },
      },
    }))
    setActivePinia(createPinia())
    const partialStore = useBuildStore()
    partialStore.initialize({}, zhaoMeta)
    expect(partialStore.runtimeInputs["zhao.additional.cohesion"]?.effects?.effect_zhao_hp_to_dmg).toEqual({
      sourceValue: 24032,
      coverage: 0.6,
    })
  })

  it("auto-falls back locked single-skill moves on lowering cinemaLevel or restoring saved state, while preserving custom mode events", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const meta = buildMeta(catalog)

    // 1. Single-skill mode on Zhu Yuan: pick C6 buckshot at C6, then drop to C0 -> falls back to unlocked move
    const store = useBuildStore()
    store.applyAgentConfig("zhu_yuan", meta, {
      cinemaLevel: 6,
      damage: {
        mode: "single",
        selectedEventId: "direct-1",
        events: [{
          id: "direct-1",
          kind: "direct",
          damageElement: "ether",
          skillMultiplier: 880,
          skillRef: {
            agentSkillId: "zhu_yuan",
            categoryId: "cinema",
            moveId: "cinema_6_ether_afterglow_buckshot",
            rowId: "four_buckshots",
            level: 1,
          },
          critMode: "expected",
          count: 1,
          stunned: true,
        }],
      },
    })
    expect(store.damageConfig.events[0].skillRef.moveId).toBe("cinema_6_ether_afterglow_buckshot")

    store.setCinemaLevel(0, meta)
    expect(store.damageConfig.mode).toBe("single")
    expect(store.damageConfig.events[0].skillRef.moveId).not.toBe("cinema_6_ether_afterglow_buckshot")
    expect(store.damageConfig.events[0].skillRef.categoryId).toBe("basic")
    expect(store.damageConfig.events[0].skillMultiplier).toBeGreaterThan(0)

    // 2. Restoring a saved single-skill (sheer) config on Yixuan with C2 move at C1 -> auto-falls back immediately
    const sheerStore = useBuildStore()
    sheerStore.applyAgentConfig("yixuan", meta, {
      cinemaLevel: 1,
      damage: {
        mode: "sheer",
        selectedEventId: "sheer-1",
        events: [{
          id: "sheer-1",
          kind: "sheer",
          damageElement: "ether",
          skillMultiplier: 1200,
          skillRef: {
            agentSkillId: "yixuan",
            categoryId: "special",
            moveId: "thousand_talismans_break",
            rowId: "row_1783851000658",
            level: 12,
          },
          critMode: "expected",
          count: 1,
          stunned: true,
        }],
      },
    })
    expect(sheerStore.damageConfig.mode).toBe("sheer")
    expect(sheerStore.damageConfig.events[0].skillRef.moveId).not.toBe("thousand_talismans_break")
    expect(sheerStore.damageConfig.events[0].skillRef.categoryId).toBe("special")

    // 3. Custom mode on Zhu Yuan: dropping cinema 6 -> 0 preserves user's C6 event (core zeroes it & UI warns)
    const customStore = useBuildStore()
    customStore.applyAgentConfig("zhu_yuan", meta, {
      cinemaLevel: 6,
      damage: {
        mode: "custom",
        selectedEventId: "custom-c6",
        events: [{
          id: "custom-c6",
          kind: "direct",
          damageElement: "ether",
          skillMultiplier: 880,
          skillRef: {
            agentSkillId: "zhu_yuan",
            categoryId: "cinema",
            moveId: "cinema_6_ether_afterglow_buckshot",
            rowId: "four_buckshots",
            level: 1,
          },
          critMode: "expected",
          count: 1,
          stunned: true,
        }],
      },
    })
    customStore.setCinemaLevel(0, meta)
    expect(customStore.damageConfig.mode).toBe("custom")
    expect(customStore.damageConfig.events[0].skillRef.moveId).toBe("cinema_6_ether_afterglow_buckshot")
  })

  it("persists Banyue shared Wisdom King stacks across cinema switches, reload, core/additional toggles, and legacy saves", async () => {
    const catalog = await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../.."))
    const baseMeta = buildMeta(catalog)
    const visibleBanyue = { ...catalog.agentsMap.get("banyue"), hidden: false }
    const meta = {
      ...baseMeta,
      agents: baseMeta.agents.map((item: any) => item.id === "banyue" ? visibleBanyue : item),
      displayAgents: [...baseMeta.displayAgents.filter((item: any) => item.id !== "banyue"), visibleBanyue],
    }
    const { calculateInCombatPanel } = await import("@core/calculator-core.js")

    const store = useBuildStore()
    store.applyAgentConfig("banyue", meta, {
      cinemaLevel: 6,
      coreSkillLevel: "F",
      wEngineId: "zzz_wiki_1721",
      combat: {
        activeBuffIds: [],
        runtimeInputs: {
          // Legacy single-side edit: only additionalAbility edited to 1, cinema.6 kept at untouched default 3
          "agent:banyue.additionalAbility": { effects: { "banyue-additional-wisdom-king-fire-dmg": { stacks: 1 } } },
          "agent:banyue.cinema.6": { effects: { "banyue-c6-wisdom-king-fire-dmg-extra": { stacks: 3 } } },
        },
      },
    })
    await store.persist()

    // Core F (36%) + C2 (15%) + Additional+C6 shared 1 stack (13%) = 64% Fire DMG
    const c6Input = store.buildInput(catalog, meta, [])
    expect(c6Input.combatBuffs.runtimeInputs["agent:banyue.additionalAbility"].effects["banyue-additional-wisdom-king-fire-dmg"].stacks).toBe(1)
    expect(c6Input.combatBuffs.runtimeInputs["agent:banyue.cinema.6"].effects["banyue-c6-wisdom-king-fire-dmg-extra"].stacks).toBe(1)
    const c6Res = calculateInCombatPanel(catalog, c6Input)
    expect(c6Res.inCombat.panel.fireDmg).toBeCloseTo(0.36 + 0.15 + 0.13, 8)

    // Switch C6 -> C0 -> C6: non-C6 keeps 1 stack (36% + 5% = 41%), back to C6 restores 1 stack (64%)
    store.setCinemaLevel(0, meta)
    const c0Res = calculateInCombatPanel(catalog, store.buildInput(catalog, meta, []))
    expect(c0Res.inCombat.panel.fireDmg).toBeCloseTo(0.36 + 0.05, 8)
    store.setCinemaLevel(6, meta)
    await store.persist()

    // Simulate reload in fresh Pinia instance
    setActivePinia(createPinia())
    const reloaded = useBuildStore()
    reloaded.initialize(catalog, meta)
    reloaded.selectAgent("banyue", meta)
    const reloadedRes = calculateInCombatPanel(catalog, reloaded.buildInput(catalog, meta, []))
    expect(reloadedRes.inCombat.panel.fireDmg).toBeCloseTo(0.36 + 0.15 + 0.13, 8)

    // Turn OFF Core Passive while keeping C2 + Additional + C6: C2's +15% Fire/+15% Crit must vanish
    await submitBuffDraft(reloaded, {
      selectedBuffIds: [
        "agent:banyue.additionalAbility",
        "agent:banyue.cinema.1",
        "agent:banyue.cinema.2",
        "agent:banyue.cinema.4",
        "agent:banyue.cinema.6",
        "wEngine:zzz_wiki_1721.self",
      ],
      runtimeInputs: {
        "agent:banyue.additionalAbility": { effects: { "banyue-additional-wisdom-king-fire-dmg": { stacks: 1 } } },
        "agent:banyue.cinema.6": { effects: { "banyue-c6-wisdom-king-fire-dmg-extra": { stacks: 1 } } },
      },
    }, meta)
    const coreOffRes = calculateInCombatPanel(catalog, reloaded.buildInput(catalog, meta, []))
    expect(coreOffRes.inCombat.panel.fireDmg).toBeCloseTo(0.13, 8)
    expect(coreOffRes.inCombat.panel.critDmg).toBeCloseTo(0.5, 8)
  })
})
