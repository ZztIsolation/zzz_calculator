import path from "node:path"
import { fileURLToPath } from "node:url"
import { effectScope, markRaw, shallowRef } from "vue"
import { createPinia, setActivePinia } from "pinia"
import { afterEach, beforeEach, expect, it, vi } from "vitest"
import { loadCalculatorContext } from "../../../../backend/calculator.js"
import { buildMeta } from "@core/calculator-core.js"
import * as inventory from "@runtime/local-store.js"
import { WEBAPP_BUILD_STORAGE_KEY } from "@runtime/build-storage"
import { HOME_SELECTION_STORAGE_KEY } from "@runtime/selection-storage.js"
import { useAccountStore } from "@/stores/account"
import { activeBuffIdsForBuild, buffSelectionPatch, useBuildStore } from "@/stores/build"
import { teammateSourcesFromStore } from "@runtime/enka-teammate-sources"
import { syncEnkaTeammates } from "@/utils/enkaTeammates"
import { useCatalogStore } from "@/stores/catalog"
import { useOptimizerStore } from "@/stores/optimizer"
import { useCustomPanelStore } from "@/stores/custom-panel"
import { reloadWorkbenchModeFromStorage, setWorkbenchMode } from "@runtime/workbench-mode"
import { captureDiscScenario, capturePanelScenario, copyScenarioDraft, evaluateScenario } from "@/stores/scenario"
import { commitScenarioDocuments, useScenarioCommit } from "./useScenarioCommit"

const catalog = markRaw(await loadCalculatorContext(path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..")))
const meta = markRaw(buildMeta(catalog))
const example = catalog.examples.yeShunguang.input
const agentId = example.agentId
let scope = effectScope()

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
  reloadWorkbenchModeFromStorage()
  setActivePinia(createPinia())
  scope = effectScope()
  const store = useCatalogStore()
  store.catalog = catalog
  store.meta = meta
  useAccountStore().summary = { currentOwnerId: "default", owners: [{ id: "default", label: "A" }] } as any
})
afterEach(() => {
  scope.stop()
  vi.restoreAllMocks()
  localStorage.clear()
})

async function fixture(mode: "loadout" | "manual" | "optimized" = "manual", hidden: Record<string, string> = {}) {
  const build = useBuildStore()
  const optimizer = useOptimizerStore()
  const live = structuredClone(example.driveDiscs)
  const ids = Object.fromEntries(live.map((d: any) => [d.partition, d.id]))
  const store = { currentOwnerId: "default", driveDiscs: live,
    driveDiscLoadouts: [{ id: "preset", agentId, driveDiscIdsBySlot: ids }] }
  vi.spyOn(inventory, "readCurrentInventoryUnlocked").mockImplementation(async () => store)
  build.applyAgentConfig(agentId, meta, { discMode: mode, selectedLoadoutId: "preset", selectedOptimizedRank: 2,
    manualDriveDiscIdsBySlot: mode === "manual" ? ids : hidden, wEngineId: example.wEngineId })
  optimizer.activeAgentId = agentId
  optimizer.fourPieceBuffMode = "manual"
  build.calculate(catalog, meta, live)
  await build.waitForBuildWrites()
  const initial = captureDiscScenario(build, "default", live)
  const a = await evaluateScenario(initial, useCatalogStore())
  const edited = copyScenarioDraft(a)
  if (edited.source.kind !== "driveDisc") throw Error()
  edited.source.slots[0] = null
  const b = shallowRef(await evaluateScenario(edited, useCatalogStore()))
  const options = { initial, inventoryReady: true, publish: async (update: () => void) => update(),
    get equipped() {
      return build.discMode === "manual" ? live.filter((d: any) => build.manualDriveDiscIdsBySlot[d.partition]) : live
    } }
  const actions = scope.run(() => useScenarioCommit(shallowRef(a), b, options))!
  return { actions, build, b, edited, store, live, options }
}

it.each(["manual", "loadout", "optimized"] as const)("从 %s 换盘后恢复原来源、手选及排名", async mode => {
  const { build, actions } = await fixture(mode)
  const before = build.buffSaveFingerprint()
  const docs = [WEBAPP_BUILD_STORAGE_KEY, HOME_SELECTION_STORAGE_KEY].map(k => localStorage.getItem(k))
  await actions.commit()
  expect(actions.error.value).toBe("")
  expect(actions.applied.value).toBe(true)
  expect(build.discMode).toBe("manual")
  expect(build.manualDriveDiscIdsBySlot[1]).toBeUndefined()
  await actions.commit(true)
  expect(actions.error.value).toBe("")
  expect(actions.applied.value).toBe(false)
  expect(build.buffSaveFingerprint()).toBe(before)
  expect([WEBAPP_BUILD_STORAGE_KEY, HOME_SELECTION_STORAGE_KEY].map(k => localStorage.getItem(k))).toEqual(docs)
})

it("开窗前已不存在的隐藏手选盘不妨碍换盘，恢复预设也不会重建盘号", async () => {
  const { build, actions } = await fixture("loadout", { "1": "gone" })
  await actions.commit()
  expect(actions.error.value).toBe("")
  await actions.commit(true)
  expect(actions.error.value).toBe("")
  expect(build.discMode).toBe("loadout")
  expect(build.manualDriveDiscIdsBySlot[1]).toBeUndefined()
  for (const key of [WEBAPP_BUILD_STORAGE_KEY, HOME_SELECTION_STORAGE_KEY]) {
    expect(localStorage.getItem(key)).not.toContain("gone")
  }
})

it("失效预设已按空盘开启对比，可以换盘再恢复空盘", async () => {
  const { build, options, b, store, live } = await fixture("loadout")
  store.driveDiscLoadouts = []
  build.calculate(catalog, meta, [])
  await build.waitForBuildWrites()
  const initial = captureDiscScenario(build, "default", [])
  const a = shallowRef(await evaluateScenario(initial, useCatalogStore()))
  const props = { ...options, initial, get equipped() {
    return build.discMode === "manual" ? live.filter((d: any) => build.manualDriveDiscIdsBySlot[d.partition]) : []
  } }
  const actions = scope.run(() => useScenarioCommit(a, b, props))!
  await actions.commit()
  expect(actions.error.value).toBe("")
  await actions.commit(true)
  expect(actions.error.value).toBe("")
  expect(props.equipped).toEqual([])
})

it("相同实盘从历史载入时忽略额外元数据并保留原预设模式", async () => {
  const { build, actions, b, options } = await fixture("loadout")
  const draft = structuredClone(options.initial)
  if (draft.source.kind !== "driveDisc") throw Error()
  Object.assign(draft.source.slots[0]!, { partition: "1", updatedAt: "earlier" })
  draft.build.agentLevel = 50
  b.value = await evaluateScenario(draft, useCatalogStore())
  await actions.commit()
  expect(actions.error.value).toBe("")
  expect(build.discMode).toBe("loadout")
})

it("历史完整配置可应用，修改候选不影响原始恢复点", async () => {
  const { build, actions, b, edited } = await fixture()
  const before = build.buffSaveFingerprint()
  const engine = meta.wEngines.find((item: any) => item.id !== build.wEngineId)
  edited.build.agentLevel = 50
  edited.build.wEngineId = engine.id
  edited.build.wEngineLevel = 40
  edited.build.cinemaLevel = 1
  edited.build.damageConfig = { mode: "custom", events: [{ id: "custom", kind: "direct", count: 3, skillMultiplier: 150 }] }
  b.value = await evaluateScenario(edited, useCatalogStore())
  expect(actions.canApply.value).toBe(true)
  await actions.commit()
  expect(actions.error.value).toBe("")
  expect(build).toMatchObject({ agentLevel: 50, wEngineId: engine.id, wEngineLevel: 40, cinemaLevel: 1 })
  expect(build.damageConfig.events[0].count).toBe(3)
  b.value = await evaluateScenario({ ...edited, rollChanges: { critDmg: 2 } }, useCatalogStore())
  await actions.commit(true)
  expect(actions.error.value).toBe("")
  expect(build.buffSaveFingerprint()).toBe(before)
})

it("历史四件套设置与工作台不同，提示核对触发设置且不覆盖工作台", async () => {
  const { options, b, actions } = await fixture()
  const draft = structuredClone(options.initial)
  if (draft.source.kind !== "driveDisc") throw Error()
  const id = "driveDisc4pc:" + example.driveDiscs[0].setId + ".self"
  draft.source.runtimeInputs = { [id]: { effects: { effect_n3x8p5rw: { coverage: 0.25 } } } }
  b.value = await evaluateScenario(draft, useCatalogStore())
  const write = vi.spyOn(Storage.prototype, "setItem")
  await actions.commit()
  expect(actions.error.value).toContain("四件套触发设置不同")
  expect(write).not.toHaveBeenCalled()
})

it("无法正常回读的配置不落盘", async () => {
  const { b, edited, actions, build } = await fixture()
  const before = build.buffSaveFingerprint()
  const write = vi.spyOn(Storage.prototype, "setItem")
  edited.build.wEngineModificationLevel = 100
  b.value = await evaluateScenario(edited, useCatalogStore())
  await actions.commit()
  expect(actions.error.value).not.toBe("")
  expect(write).not.toHaveBeenCalled()
  expect(build.buffSaveFingerprint()).toBe(before)
})

it("即使直接调用也不允许部分应用含虚拟词条的 B", async () => {
  const { b, edited, actions, build } = await fixture()
  const before = build.buffSaveFingerprint()
  edited.rollChanges = { critDmg: 5 }
  b.value = await evaluateScenario(edited, useCatalogStore())
  const write = vi.spyOn(Storage.prototype, "setItem")
  expect(actions.canApply.value).toBe(false)
  await actions.commit()
  expect(write).not.toHaveBeenCalled()
  expect(build.buffSaveFingerprint()).toBe(before)
})

it("等待库存核验时切号，迟到的 B 不落盘", async () => {
  const { actions, store } = await fixture()
  vi.mocked(inventory.readCurrentInventoryUnlocked).mockImplementation(async () => {
    useAccountStore().summary = { currentOwnerId: "other", owners: [] } as any
    return store
  })
  const write = vi.spyOn(Storage.prototype, "setItem")
  await actions.commit()
  expect(actions.applied.value).toBe(false)
  expect(actions.error.value).toContain("变化")
  expect(write).not.toHaveBeenCalled()
})

it("A 的盘已强化，恢复失败保留恢复点，不能把原盘写回库存", async () => {
  const { actions, live, build } = await fixture()
  await actions.commit()
  const before = build.buffSaveFingerprint()
  live[0].mainStat.value += 100
  const write = vi.spyOn(Storage.prototype, "setItem")
  await actions.commit(true)
  expect(actions.applied.value).toBe(true)
  expect(actions.error.value).toContain("数值")
  expect(build.buffSaveFingerprint()).toBe(before)
  expect(write).not.toHaveBeenCalled()
})

it("跨来源最后一步失败时回退所有已写文档，包括原先不存在的面板", () => {
  const raw = new Map([["build", "A"], ["legacy", "old"], ["panel", null], ["mode", null]])
  localStorage.setItem("build", "A")
  localStorage.setItem("legacy", "old")
  const put = Storage.prototype.setItem
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(function (this: Storage, key, value) {
    if (key === "mode") throw Error("quota")
    put.call(this, key, value)
  })
  expect(() => commitScenarioDocuments(raw, new Map([...raw.keys()].map(k => [k, "new"])))).toThrow("原配置已保留")
  for (const [key, value] of raw) expect(localStorage.getItem(key)).toBe(value)
})

it("导入队友仍有四件套时可应用，删盘后拒绝写回过期效果", async () => {
  const { actions, b, edited, store } = await fixture()
  const teammateId = "yaojiayin"
  const discs = [1, 2, 3, 4].map(partition => ({ id: "team-" + partition, partition, setId: "zzz_wiki_1001" }))
  store.driveDiscs = [...store.driveDiscs, ...discs]
  store.driveDiscLoadouts.push({ id: "team", agentId: teammateId,
    driveDiscIdsBySlot: Object.fromEntries(discs.map(d => [d.partition, d.id])) })
  const record = { agentId: teammateId, agentName: "耀嘉音", uid: "123456789", completeness: "full",
    snapshot: { selectedLoadoutId: "team", cinemaLevel: 0, coreSkillLevel: 6, agentLevel: 60 } }
  Object.assign(store, { enkaImportState: { version: 1, byOwner: { default: {
    binding: { uid: record.uid }, history: { version: 1, byAgent: { [teammateId]: record } },
  } } } })
  const config = edited.build
  const { payload } = syncEnkaTeammates({
    selectedBuffIds: activeBuffIdsForBuild(config, meta), runtimeInputs: config.runtimeInputs, addedBuffs: [],
    buffPickerState: { teammateSlots: [{ teammateId, cinemaLevel: 0 }, null] },
  }, teammateSourcesFromStore(store), meta, agentId, { kind: "resync" }, config.wEngineId)
  expect(payload.selectedBuffIds).toContain("teammateDriveDisc4pc:zzz_wiki_1001")
  Object.assign(config, buffSelectionPatch(config, payload, meta))
  b.value = await evaluateScenario(edited, useCatalogStore())
  await actions.commit()
  expect(actions.error.value).toBe("")
  expect(actions.applied.value).toBe(true)
  await actions.commit(true)
  expect(actions.error.value).toBe("")
  store.driveDiscs = store.driveDiscs.filter((d: any) => d.id !== "team-4")
  const write = vi.spyOn(Storage.prototype, "setItem")
  await actions.commit()
  expect(actions.error.value).toContain("导入队友")
  expect(write).not.toHaveBeenCalled()
})

it("纯手填模式中，库存已切账号但共享选择键仍是旧账号时禁止应用", async () => {
  const { options, build } = await fixture()
  setWorkbenchMode("customPanel", { broadcast: false })
  const panel = useCustomPanelStore()
  await panel.loadForContext("default", agentId, catalog, build.buildInput(catalog, meta, []))
  options.initial = capturePanelScenario(build, panel)
  const a = await evaluateScenario(options.initial, useCatalogStore())
  const draft = copyScenarioDraft(a)
  if (draft.source.kind !== "customPanel") throw Error()
  draft.source.record.panel.atk += 100
  const b = shallowRef(await evaluateScenario(draft, useCatalogStore()))
  const actions = scope.run(() => useScenarioCommit(shallowRef(a), b, options))!
  expect(actions.canApply.value).toBe(true)
  localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify({
    currentOwnerId: "other", owners: [{ id: "default" }, { id: "other" }],
  }))
  expect(await inventory.checkPersistedOwnerExistsUnlocked("default")).toBe(true)
  const write = vi.spyOn(Storage.prototype, "setItem")
  await actions.commit()
  expect(actions.error.value).toContain("变化")
  expect(actions.applied.value).toBe(false)
  expect(write).not.toHaveBeenCalled()
})

it("从手填切实盘后原手选盘被删除，恢复 A 不写回失效 ID", async () => {
  const { options, build, store, b } = await fixture()
  setWorkbenchMode("customPanel", { broadcast: false })
  const panel = useCustomPanelStore()
  await panel.loadForContext("default", agentId, catalog, build.buildInput(catalog, meta, []))
  options.initial = capturePanelScenario(build, panel)
  const a = shallowRef(await evaluateScenario(options.initial, useCatalogStore()))
  const actions = scope.run(() => useScenarioCommit(a, b, options))!
  await actions.commit()
  expect(actions.error.value).toBe("")
  expect(actions.applied.value).toBe(true)
  store.driveDiscs = store.driveDiscs.filter((disc: any) => disc.partition !== 1)
  const write = vi.spyOn(Storage.prototype, "setItem")
  await actions.commit(true)
  expect(actions.error.value).toContain("删除")
  expect(actions.applied.value).toBe(true)
  expect(write).not.toHaveBeenCalled()
})

it.each(["account", "disc"])("回读失败后 %s 已变化，重试不能用旧内存确认成功或重写配置", async kind => {
  const { actions, options, store } = await fixture()
  vi.spyOn(options, "publish").mockRejectedValueOnce(new Error("读取中断"))
  await actions.commit()
  expect(actions.pendingRead.value).toBe(true)
  if (kind === "account") localStorage.setItem("zzz-calculator.currentAccount.v1", "other")
  else store.driveDiscs = store.driveDiscs.filter((disc: any) => disc.partition !== 2)
  const write = vi.spyOn(Storage.prototype, "setItem")
  await actions.commit()
  expect(actions.applied.value).toBe(false)
  expect(actions.pendingRead.value).toBe(true)
  expect(write).not.toHaveBeenCalled()
})
