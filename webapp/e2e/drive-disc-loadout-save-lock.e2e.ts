import { expect, test, type Page } from "@playwright/test"
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from "./default-agent-helper"

const DB_NAME = "zzz-calculator-user-store"
const DB_VERSION = 1
const STATE_STORE = "state"
const STORE_KEY = "userDriveDiscStore"
const GLOBAL_DRIVE_DISC_STORE_LOCK = "zzz-drive-disc-import:store"
const AGENT_ID = "ye_shunguang"

const slotMainStats: Record<number, { stat: string, value: number, mode?: string }> = {
  1: { stat: "hpFlat", value: 2200 },
  2: { stat: "atkFlat", value: 316 },
  3: { stat: "defFlat", value: 184 },
  4: { stat: "critRate", value: 24, mode: "pct" },
  5: { stat: "physicalDmg", value: 30, mode: "pct" },
  6: { stat: "atkPct", value: 30, mode: "pct" },
}

const seededDiscs = [1, 2, 3, 4, 5, 6].map(slot => ({
  id: `loadout-save-lock-e2e-disc-${slot}`,
  ownerId: "default",
  setId: slot <= 4 ? "woodpecker_electro" : "hormone_punk",
  setName: slot <= 4 ? "啄木鸟电音" : "激素朋克",
  partition: slot,
  rarity: "S",
  level: 15,
  maxLevel: 15,
  locked: false,
  equippedBy: null,
  mainStat: {
    ...slotMainStats[slot],
    mode: slotMainStats[slot].mode ?? "flat",
    label: slotMainStats[slot].stat,
  },
  subStats: [
    { stat: "critRate", value: 4.8, mode: "pct", label: "暴击率" },
    { stat: "critDmg", value: 9.6 + slot, mode: "pct", label: "暴击伤害" },
    { stat: "atkPct", value: 6, mode: "pct", label: "攻击力" },
  ],
  source: { type: "test", sequence: slot },
}))

const seededStore = {
  version: 1,
  updatedAt: "2026-08-30T00:00:00.000Z",
  currentOwnerId: "default",
  owners: [{ id: "default", label: "默认用户" }],
  imports: [],
  driveDiscs: seededDiscs,
  driveDiscLoadouts: [],
}

const seededBuildSelection = {
  version: 2,
  currentOwnerId: "default",
  byOwner: {
    default: {
      currentAgentId: AGENT_ID,
      byAgent: {
        [AGENT_ID]: {
          discMode: "manual",
          manualDriveDiscIdsBySlot: {},
        },
      },
    },
  },
}

const seededOptimizerSettings = {
  version: 3,
  currentAgentId: AGENT_ID,
  byAgent: {
    [AGENT_ID]: {
      algorithm: "exact-super-bound",
      fourPieceSetId: "woodpecker_electro",
      fourPieceSetIds: ["woodpecker_electro"],
      fourPieceSetSource: "manual",
      twoPieceSetIds: ["hormone_punk"],
      fourPieceBuffMode: "auto",
      fourPieceBuffRuntimeInputs: {},
      mainStatLimits: { 4: [], 5: [], 6: [] },
      minimumDefaultsVersion: 2,
      minimums: {},
    },
  },
}

async function openDatabase(page: Page): Promise<void> {
  await page.evaluate(({ dbName, dbVersion, stateStore }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(dbName, dbVersion)
    request.onerror = () => reject(request.error)
    request.onupgradeneeded = () => {
      const database = request.result
      if (!database.objectStoreNames.contains(stateStore)) {
        database.createObjectStore(stateStore)
      }
    }
    request.onsuccess = () => {
      request.result.close()
      resolve()
    }
  }), { dbName: DB_NAME, dbVersion: DB_VERSION, stateStore: STATE_STORE })
}

async function writeInventoryStore(page: Page, store: any): Promise<void> {
  await page.evaluate(({ dbName, dbVersion, stateStore, storeKey, value }) => new Promise<void>((resolve, reject) => {
    const request = indexedDB.open(dbName, dbVersion)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      const transaction = database.transaction(stateStore, "readwrite")
      transaction.onerror = () => reject(transaction.error)
      transaction.onabort = () => reject(transaction.error)
      transaction.oncomplete = () => {
        database.close()
        resolve()
      }
      transaction.objectStore(stateStore).put(value, storeKey)
    }
  }), {
    dbName: DB_NAME,
    dbVersion: DB_VERSION,
    stateStore: STATE_STORE,
    storeKey: STORE_KEY,
    value: store,
  })
}

async function readInventoryStore(page: Page): Promise<any> {
  return page.evaluate(({ dbName, dbVersion, stateStore, storeKey }) => new Promise((resolve, reject) => {
    const request = indexedDB.open(dbName, dbVersion)
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const database = request.result
      const transaction = database.transaction(stateStore, "readonly")
      const getRequest = transaction.objectStore(stateStore).get(storeKey)
      getRequest.onerror = () => reject(getRequest.error)
      getRequest.onsuccess = () => {
        database.close()
        resolve(getRequest.result)
      }
    }
  }), {
    dbName: DB_NAME,
    dbVersion: DB_VERSION,
    stateStore: STATE_STORE,
    storeKey: STORE_KEY,
  })
}

async function seedBrowserState(page: Page, store = seededStore): Promise<void> {
  // Seed from a same-origin inert page so an already-mounted app cannot race
  // the fixture with its own startup persistence.
  const seedPath = "/__drive_disc_loadout_save_seed__"
  await page.route(`**${seedPath}`, route => route.fulfill({
    status: 200,
    contentType: "text/html",
    body: "<!doctype html><html><body>seed</body></html>",
  }))
  await page.goto(seedPath)
  await openDatabase(page)
  await writeInventoryStore(page, store)
  await page.evaluate(({ buildSelection, optimizerSettings, defaultAppliedKey, defaultAppliedDoc }) => {
    localStorage.setItem("zzz-calculator.currentAccount.v1", "default")
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildSelection))
    localStorage.setItem("zzz-calculator.homeSelection.v1", JSON.stringify(buildSelection))
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify(optimizerSettings))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, {
    buildSelection: seededBuildSelection,
    optimizerSettings: seededOptimizerSettings,
    defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY,
    defaultAppliedDoc: appliedDefaultAgentDocument(),
  })
  await page.unroute(`**${seedPath}`)
  await page.goto("/")
  await expect(page.locator("#app")).toBeVisible()
  await page.waitForLoadState("networkidle")
  await expect.poll(
    async () => (await readInventoryStore(page))?.driveDiscs?.length,
    { timeout: 15_000 },
  ).toBe(6)
  await expect(page.locator(".agent-select")).toContainText("叶瞬光")
}

test("optimizer applies absolute impact limits in the built worker and ignores empty extra fields", async ({ page }) => {
  await seedBrowserState(page)
  const status = page.getByTestId("optimizer-status-slot")
  const summary = page.getByTestId("optimizer-condition-summary")
  const modal = page.getByRole("dialog")
  const add = modal.getByRole("button", { name: "添加属性" })
  const save = modal.getByRole("button", { name: "保存配置" })
  const impact = modal.getByRole("textbox", { name: "冲击力最低值" })
  const start = page.getByTestId("start-optimization-btn")
  await summary.click()
  await add.click()
  await page.getByTestId("minimum-picker").getByRole("button", { name: "冲击力" }).click()
  // None of the six seeded discs or either set changes the agent's 83 impact.
  await expect(modal.locator('[data-stat="impact"]')).toContainText("当前 83")
  await impact.fill("93")
  await save.click()
  await expect(summary).toContainText("冲击力 ≥ 93")
  await start.click()
  const confirm = page.getByTestId("empty-team-continue")
  if (await confirm.isVisible()) await confirm.click()
  await expect(status.getByRole("alert")).toContainText("面板", { timeout: 20000 })
  await expect(page.getByRole("radio", { name: "优化结果", exact: true })).toBeDisabled()
  await page.getByTestId("open-optimizer-config").click()
  await impact.fill("83")
  await save.click()
  await start.click()
  await expect(page.getByRole("radio", { name: "优化结果", exact: true })).toBeEnabled({ timeout: 20000 })
  await expect(status).toContainText("找到 1 套")
  await summary.click()
  await add.click()
  await page.getByTestId("minimum-picker").getByRole("button", { name: "防御力" }).click()
  await save.click()
  await expect(status).toContainText("找到 1 套")
  await expect(summary).not.toContainText("防御力")
})

async function prepareOptimizedScheme(page: Page): Promise<void> {
  await seedBrowserState(page)
  expect(await page.evaluate(() => typeof navigator.locks?.request)).toBe("function")

  // Keep the real worker pending until both cancel-button states are inspected.
  // A fixed delay can expire between the visibility check and focus on a busy host.
  let releaseWorker!: () => void
  const buttonChecked = new Promise<void>(resolve => { releaseWorker = resolve })
  await page.route("**/optimizer.worker-*.js", async route => {
    await buttonChecked
    await route.continue()
  })
  try {
    const startOptimization = page.getByRole("button", { name: "开始优化", exact: true })
    await expect(startOptimization).toBeEnabled()
    const startBox = await startOptimization.boundingBox()
    expect(startBox).not.toBeNull()
    await startOptimization.click()
    const emptyTeamContinue = page.getByTestId("empty-team-continue")
    if (await emptyTeamContinue.isVisible()) {
      await emptyTeamContinue.click()
    }
    const cancelOptimization = page.getByRole("button", { name: "取消优化", exact: true })
    await expect(cancelOptimization).toBeVisible()
    await expect(cancelOptimization).toHaveClass(/optimizer-action-button--cancel/)
    await expect(cancelOptimization).toHaveClass(/n-button--error-type/)
    const cancelBox = await cancelOptimization.boundingBox()
    expect(cancelBox).not.toBeNull()
    expect(Math.abs(cancelBox!.width - startBox!.width)).toBeLessThanOrEqual(1)
    expect(Math.abs(cancelBox!.height - startBox!.height)).toBeLessThanOrEqual(1)

    const readVisibleBorderedDescendants = () =>
      cancelOptimization.evaluate(element =>
        [...element.querySelectorAll("*")]
          .filter(child => {
            const style = getComputedStyle(child)
            return style.display !== "none" && Number.parseFloat(style.borderTopWidth) > 0
          })
          .map(child => `${child.getAttribute("class")} -> ${getComputedStyle(child).borderTopColor}`),
      )

    expect(await readVisibleBorderedDescendants(), "取消优化 at rest").toEqual([])
    await cancelOptimization.focus()
    expect(await readVisibleBorderedDescendants(), "取消优化 on focus").toEqual([])
  } finally {
    releaseWorker()
  }

  await expect(page.getByRole("radio", { name: "优化结果", exact: true })).toBeEnabled({ timeout: 20_000 })
  await expect(page.locator('.drive-disc-workbench-panel .disc-slot-card[data-slot="1"]')).toContainText("啄木鸟电音")
  await expect(page.locator('.drive-disc-workbench-panel .disc-slot-card[data-slot="6"]')).toContainText("激素朋克")
  await expect(page.getByRole("button", { name: "存为套装", exact: true })).toBeEnabled()
}

async function openSaveOptimizedLoadout(page: Page, name: string) {
  await page.getByRole("button", { name: "存为套装", exact: true }).click()
  const modal = page.getByTestId("save-loadout-modal")
  await expect(modal).toBeVisible()
  await expect(modal).toContainText("保存优化结果")
  await expect(modal).toContainText("有效副词条")
  await modal.getByPlaceholder("输入套装名称").fill(name)
  return modal
}

async function holdGlobalStoreLock(page: Page): Promise<void> {
  await page.evaluate(lockName => {
    const state = window as typeof window & {
      __driveDiscLockAcquired?: boolean
      __driveDiscLockRelease?: () => void
      __driveDiscLockTask?: Promise<unknown>
    }
    state.__driveDiscLockAcquired = false
    state.__driveDiscLockTask = navigator.locks.request(lockName, async () => {
      state.__driveDiscLockAcquired = true
      await new Promise<void>(resolve => {
        state.__driveDiscLockRelease = resolve
      })
    })
  }, GLOBAL_DRIVE_DISC_STORE_LOCK)
  await expect.poll(() => page.evaluate(() => Boolean((window as any).__driveDiscLockAcquired))).toBe(true)
}

async function releaseGlobalStoreLock(page: Page): Promise<void> {
  await page.evaluate(async () => {
    const state = window as typeof window & {
      __driveDiscLockRelease?: () => void
      __driveDiscLockTask?: Promise<unknown>
    }
    state.__driveDiscLockRelease?.()
    await state.__driveDiscLockTask
  })
}

async function pendingGlobalStoreLockCount(page: Page): Promise<number> {
  return page.evaluate(async lockName => {
    const snapshot = await navigator.locks.query()
    return (snapshot.pending ?? []).filter(lock => lock.name === lockName).length
  }, GLOBAL_DRIVE_DISC_STORE_LOCK)
}

test("switching back under a different tab's write lock preserves the latest edit", async ({ context, page }) => {
  await seedBrowserState(page)
  const locker = await context.newPage()
  await locker.goto("/api/health")
  const cinema = page.locator(".build-compact-grid .compact-field").filter({ hasText: "影画" }).locator(".n-base-selection")
  const ready = page.getByTestId("open-buff-picker")
  await expect(ready).toBeEnabled()
  await holdGlobalStoreLock(locker)
  try {
    await cinema.click()
    await page.locator(".n-base-select-option:visible").filter({ hasText: /^2 影$/ }).click()
    await expect.poll(() => pendingGlobalStoreLockCount(locker)).toBeGreaterThan(0)
    for (const agent of ["evelyn_chevalier", AGENT_ID]) {
      await page.getByTestId("agent-select-trigger").click()
      await page.getByTestId("agent-picker-grid").locator(`[data-agent-id="${agent}"]`).click()
    }
    await expect(cinema).toContainText("2 影")
    const nav = page.getByRole("navigation", { name: "主导航" })
    await nav.getByRole("link", { name: "设置" }).click()
    await expect(page.getByTestId("settings-workbench-mode-row")).toBeVisible()
    await nav.getByRole("link", { name: "计算" }).click()
    await expect(cinema).toContainText("2 影")
    await expect(ready).toBeDisabled()
  } finally {
    await releaseGlobalStoreLock(locker)
    await locker.close()
  }
  await expect(ready).toBeEnabled()
  await page.reload()
  await expect(ready).toBeEnabled()
  await expect(page.getByTestId("agent-select-trigger")).toContainText("叶瞬光")
  await expect(cinema).toContainText("2 影")
})

test("workbench saves an optimized loadout through real Web Locks and IndexedDB", async ({ page }) => {
  test.slow()
  await prepareOptimizedScheme(page)

  const loadoutName = "E2E 优化套装 - 直接保存"
  const modal = await openSaveOptimizedLoadout(page, loadoutName)
  await modal.getByTestId("confirm-save-loadout").click()

  await expect(modal).toBeHidden({ timeout: 10_000 })
  await expect(page.locator(".n-message").filter({ hasText: "套装已保存" })).toBeVisible()
  const persisted = await readInventoryStore(page)
  expect(persisted.driveDiscLoadouts).toHaveLength(1)
  expect(persisted.driveDiscLoadouts[0]).toMatchObject({
    ownerId: "default",
    agentId: AGENT_ID,
    name: loadoutName,
    status: "complete",
    source: { type: "optimizer", rank: 1 },
    driveDiscIdsBySlot: Object.fromEntries(seededDiscs.map(disc => [String(disc.partition), disc.id])),
  })
})

test("workbench times out behind another page lock without a late write, then saves on retry", async ({ context, page }) => {
  test.slow()
  await prepareOptimizedScheme(page)

  const loadoutName = "E2E 优化套装 - 锁释放后重试"
  const modal = await openSaveOptimizedLoadout(page, loadoutName)
  const lockPage = await context.newPage()
  await lockPage.goto("/")
  await expect(lockPage.locator("#app")).toBeVisible()
  await holdGlobalStoreLock(lockPage)

  const saveButton = modal.getByTestId("confirm-save-loadout")
  const cancelButton = modal.getByTestId("cancel-save-loadout")
  const nameInput = modal.getByPlaceholder("输入套装名称")
  const saveStartedAt = Date.now()
  await saveButton.click()
  await expect(saveButton).toBeDisabled()
  await expect(cancelButton).toBeDisabled()
  await expect(nameInput).toBeDisabled()
  await expect(modal.getByTestId("save-loadout-error")).toContainText("其他页面或旧版本页面正在写入驱动盘库存", { timeout: 8_000 })
  expect(Date.now() - saveStartedAt).toBeGreaterThanOrEqual(4_500)
  await expect(saveButton).toBeEnabled()
  await expect(cancelButton).toBeEnabled()
  await expect(nameInput).toBeEnabled()
  await expect(nameInput).toHaveValue(loadoutName)

  let persisted = await readInventoryStore(page)
  expect(persisted.driveDiscLoadouts).toHaveLength(0)
  // Edge can retain an aborted lock entry until the held lock is released;
  // the timed-out callback guard must still prevent that entry from writing.
  expect(await pendingGlobalStoreLockCount(page)).toBeLessThanOrEqual(1)

  await releaseGlobalStoreLock(lockPage)
  await expect.poll(() => pendingGlobalStoreLockCount(page)).toBe(0)
  await page.waitForTimeout(500)
  persisted = await readInventoryStore(page)
  expect(persisted.driveDiscLoadouts).toHaveLength(0)
  await lockPage.close()

  await saveButton.click()
  await expect(modal).toBeHidden({ timeout: 10_000 })
  await expect(page.locator(".n-message").filter({ hasText: "套装已保存" })).toBeVisible()
  await expect(page.locator(".optimizer-result-optimal-pill")).toContainText("背包最优 100%")
  persisted = await readInventoryStore(page)
  expect(persisted.driveDiscLoadouts).toHaveLength(1)
  expect(persisted.driveDiscLoadouts[0]).toMatchObject({
    ownerId: "default",
    agentId: AGENT_ID,
    name: loadoutName,
    source: { type: "optimizer", rank: 1 },
  })
})

test("a surviving second place is never labelled inventory best until a new run", async ({ page }) => {
  await seedBrowserState(page)
  const store = await readInventoryStore(page)
  const better = structuredClone(store.driveDiscs[0])
  better.id = "better"
  better.subStats[1].value = 14.4
  store.driveDiscs.push(better)
  await writeInventoryStore(page, store)
  await page.reload()
  const start = page.getByTestId("start-optimization-btn")
  const optimal = page.locator(".optimizer-result-optimal-pill")
  const run = async () => {
    await start.click()
    const confirm = page.getByTestId("empty-team-continue")
    if (await confirm.isVisible()) await confirm.click()
    await expect(optimal).toContainText("背包最优")
  }
  await run()
  const before = await readInventoryStore(page)
  before.driveDiscs.find((d: any) => d.id === better.id).subStats[1].value = 19.2
  await writeInventoryStore(page, before)
  await page.reload()
  await expect(page.getByTestId("optimizer-status-slot")).toContainText("需重跑")
  await expect(page.getByRole("radio", { name: "优化结果", exact: true })).toBeEnabled()
  await expect(optimal).toHaveCount(0)
  await expect(page.getByTestId("optimizer-result-rank-input").locator("input")).toHaveValue("2")
  await run()
})

test("a failed account inventory read hides old damage and preserves edits on retry", async ({ page }) => {
  await seedBrowserState(page, { ...seededStore, owners: [...seededStore.owners, { id: "other", label: "备用账号" }] })
  const nav = page.getByRole("navigation", { name: "主导航" })
  const settings = () => page.evaluate(() => localStorage.getItem("zzz-calculator.webapp.optimizer.v1"))
  const previous = await settings()
  const oldDamage = await page.locator(".workbench-summary-section").innerText()
  await nav.getByRole("link", { name: "账号", exact: true }).click()
  await page.getByTestId("account-action-switch").click()
  await expect.poll(async () => (await readInventoryStore(page)).currentOwnerId).toBe("other")
  await page.evaluate(key => {
    const get = IDBObjectStore.prototype.get
    IDBObjectStore.prototype.get = function (target) {
      if (target === key && this.name === "state") {
        IDBObjectStore.prototype.get = get
        throw new Error("模拟库存读取失败")
      }
      return get.call(this, target)
    }
  }, STORE_KEY)
  await nav.getByRole("link", { name: "计算", exact: true }).click()
  const retry = page.getByTestId("workbench-retry-inventory-btn")
  await expect(retry).toBeVisible()
  await expect(page.getByTestId("open-optimizer-config")).toBeDisabled()
  await expect(page.getByTestId("start-optimization-btn")).toBeDisabled()
  await expect(page.locator(".optimizer-set-select-button").first()).toBeDisabled()
  await expect(page.locator(".workbench-summary-section")).not.toHaveText(oldDamage)
  expect(await settings()).toBe(previous)
  const engine = page.getByRole("textbox", { name: "等级", exact: true }).nth(1)
  await engine.fill("42")
  await engine.press("Tab")
  await retry.click()
  await expect(retry).toBeHidden()
  await expect(engine).toHaveValue("42")
  await expect(page.getByTestId("open-optimizer-config")).toBeEnabled()
  await expect(page.locator(".workbench-summary-section")).not.toContainText("较上次")
  await page.reload()
  await expect(engine).toHaveValue("42")
  expect((await readInventoryStore(page)).driveDiscs).toEqual(seededDiscs.map(d => expect.objectContaining({ id: d.id })))
})

test("Ye Shunguang best set survives rounding, save and reload", async ({ page }) => {
  const values = [[9.6,9.6,6,9],[14.4,4.8,6,18],[9.6,7.2,6,18],[14.4,19.2,3,9],[19.2,2.4,6,18],[14.4,4.8,6,18]]
  const driveDiscs = seededDiscs.map((disc, i) => ({
    ...disc,
    subStats: ["critDmg", i === 3 ? "defPct" : "critRate", i === 5 ? "hpPct" : "atkPct", "anomalyProficiency"]
      .map((stat, j) => ({ stat, value: values[i]![j]!, mode: j === 3 ? "flat" : "pct", label: stat })),
  }))
  await seedBrowserState(page, { ...seededStore, driveDiscs })
  await page.getByTestId("start-optimization-btn").click()
  await page.getByTestId("empty-team-continue").click()
  const best = page.locator(".optimizer-result-optimal-pill")
  await expect(best).toContainText("背包最优 100%")
  const modal = await openSaveOptimizedLoadout(page, "浮点回归")
  await modal.getByTestId("confirm-save-loadout").click()
  await expect(page.getByRole("radio", { name: "已有套装" })).toBeChecked()
  await expect(best).toContainText("背包最优 100%")
  await page.reload()
  await expect(page.getByRole("radio", { name: "已有套装" })).toBeChecked()
  await expect(best).toContainText("背包最优 100%")
})
