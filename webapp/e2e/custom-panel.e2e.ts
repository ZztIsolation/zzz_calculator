import { expect, test, type Page } from "@playwright/test"

test("switches workbench mode in Settings, edits custom panel with live inline analysis, persists across reload, and restores drive disc mode cleanly", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/settings")

  // Verify settings still keeps 4 bands and exposes workbench mode inside the first band
  await expect(page.locator(".settings-band")).toHaveCount(4)
  const modeRow = page.getByTestId("settings-workbench-mode-row")
  await expect(modeRow).toBeVisible()
  await modeRow.getByRole("radio", { name: "自定义面板" }).click()

  // Navigate to workbench: optimizer and 6 disc slots are replaced by custom panel + inline analysis
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "计算" }).click()
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  await expect(page.getByTestId("custom-panel-input-card")).toBeVisible()
  await expect(page.getByTestId("custom-panel-analysis-card")).toBeVisible()
  await expect(page.getByTestId("open-optimizer-config")).toHaveCount(0)

  // Edit ATK, Crit Rate, Crit DMG and verify right-hand panel & inline analysis update live
  const atkInput = page.getByTestId("custom-stat-atk").locator("input")
  const critRateInput = page.getByTestId("custom-stat-critRate").locator("input")
  const critDmgInput = page.getByTestId("custom-stat-critDmg").locator("input")

  await atkInput.fill("3450")
  await atkInput.blur()
  await critRateInput.fill("80")
  await critRateInput.blur()
  await critDmgInput.fill("170")
  await critDmgInput.blur()

  await expect(page.locator(".workbench-right")).toContainText("3,450")
  await expect(page.getByTestId("custom-analysis-diff-list")).toBeVisible()

  // Switch inline analysis tabs: gains curve & main stat replacement
  const analysisCard = page.getByTestId("custom-panel-analysis-card")
  await analysisCard.getByRole("radio", { name: "收益曲线" }).click()
  await expect(analysisCard.locator("svg.custom-line-chart")).toBeVisible()

  await analysisCard.getByRole("radio", { name: "主词条替换" }).click()
  await expect(analysisCard).toContainText("在上方选择 4/5/6 号位当前主词条")

  // No horizontal page overflow at desktop 1440px and mobile 390px
  const desktopOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(desktopOverflow).toBeLessThanOrEqual(1)

  await page.setViewportSize({ width: 390, height: 844 })
  const mobileOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(mobileOverflow).toBeLessThanOrEqual(1)
  await page.setViewportSize({ width: 1440, height: 900 })

  // Reload page: mode and hand-entered stats persist
  await page.reload()
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  await expect(page.getByTestId("custom-stat-atk").locator("input")).toHaveValue("3450")

  // Switch back to driveDisc mode in Settings: original optimizer & disc slots return intact
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "设置" }).click()
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "驱动盘配装" }).click()
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "计算" }).click()
  await expect(page.getByTestId("open-optimizer-config")).toBeVisible()
  await expect(page.getByTestId("custom-panel-workbench-column")).toHaveCount(0)
})

test("persists custom panel edits on immediate reload without waiting for debounce, ignores invalid input, and survives rapid navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "计算" }).click()
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  await expect(page.getByTestId("custom-stat-atk").locator("input")).not.toHaveValue("")
  await expect(page.getByTestId("custom-stat-atk").locator("input")).not.toHaveValue("0")
  await expect(page.getByTestId("custom-analysis-diff-list")).toBeVisible()

  // Same-task input + immediate reload (0ms wait, without blurring or waiting 260ms)
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    page.evaluate(() => {
      const input = document.querySelector('[data-testid="custom-stat-atk"] input') as HTMLInputElement | null
      if (!input) throw new Error("missing custom-stat-atk input")
      input.focus()
      input.value = "3789"
      input.dispatchEvent(new Event("input", { bubbles: true }))
      window.location.reload()
    }),
  ])
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  await expect(page.getByTestId("custom-stat-atk").locator("input")).toHaveValue("3789")
  await expect(page.locator(".workbench-right")).toContainText("3,789")

  // Invalid negative value must not overwrite saved value across reload
  const hpInput = page.getByTestId("custom-stat-hp").locator("input")
  const validHp = await hpInput.inputValue()
  await hpInput.fill("-999")
  await page.reload()
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  await expect(page.getByTestId("custom-stat-hp").locator("input")).toHaveValue(validHp)
  await expect(page.getByTestId("custom-stat-atk").locator("input")).toHaveValue("3789")

  // Rapid edit + immediate mode switch away and back must preserve edit
  await page.getByTestId("custom-stat-atk").locator("input").fill("3912")
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "设置" }).click()
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "驱动盘配装" }).click()
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "计算" }).click()
  await expect(page.getByTestId("custom-stat-atk").locator("input")).toHaveValue("3912")
})

test("freezes auto-commits during two-tab conflict recovery so subsequent edits never silently overwrite external changes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link", { name: "计算" }).click()
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  await expect(page.getByTestId("custom-stat-atk").locator("input")).not.toHaveValue("")
  await expect(page.getByTestId("custom-stat-atk").locator("input")).not.toHaveValue("0")
  await expect(page.getByTestId("custom-analysis-diff-list")).toBeVisible()

  // Establish initial formal record (3300)
  const atkInput = page.getByTestId("custom-stat-atk").locator("input")
  await atkInput.fill("3300")
  await atkInput.blur()
  await page.waitForTimeout(400)

  // Stage draft 3555 on baseline 3300, simulate Tab 2 writing 3777 to localStorage, then reload
  await Promise.all([
    page.waitForNavigation({ waitUntil: "domcontentloaded" }),
    page.evaluate(() => {
      const input = document.querySelector('[data-testid="custom-stat-atk"] input') as HTMLInputElement | null
      if (!input) throw new Error("missing atk input")
      input.focus()
      input.value = "3555"
      input.dispatchEvent(new Event("input", { bubbles: true }))
      const key = "zzz-calculator.webapp.custom-panels.v1"
      const doc = JSON.parse(localStorage.getItem(key) || "{}")
      const ownerId = Object.keys(doc.byOwner || {})[0]
      const agentId = Object.keys(doc.byOwner?.[ownerId]?.byAgent || {})[0]
      doc.byOwner[ownerId].byAgent[agentId].panel.atk = 3777
      localStorage.setItem(key, JSON.stringify(doc))
      window.location.reload()
    }),
  ])

  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  await expect(page.getByTestId("custom-panel-input-card")).toContainText("其他标签页")
  await expect(page.getByTestId("custom-stat-atk").locator("input")).toHaveValue("3555")

  // Editing another field while in conflict MUST keep conflict banner and NOT overwrite 3777 in localStorage
  const critInput = page.getByTestId("custom-stat-critRate").locator("input")
  await critInput.fill("77.7")
  await critInput.blur()
  await page.waitForTimeout(400)

  await expect(page.getByTestId("custom-panel-input-card")).toContainText("其他标签页")
  const storedAtk = await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.custom-panels.v1") || "{}")
    const ownerId = Object.keys(doc.byOwner || {})[0]
    const agentId = Object.keys(doc.byOwner?.[ownerId]?.byAgent || {})[0]
    return doc.byOwner?.[ownerId]?.byAgent?.[agentId]?.panel?.atk
  })
  expect(storedAtk).toBe(3777)

  // Clicking "加载最新" resolves conflict cleanly to 3777
  await page.getByTestId("custom-panel-input-card").getByRole("button", { name: "加载最新" }).click()
  await expect(page.getByTestId("custom-stat-atk").locator("input")).toHaveValue("3777")
  await expect(page.getByTestId("custom-panel-input-card")).not.toContainText("其他标签页")
})

test("scenario keeps both sources temporary, switches teammates and resets without saving", async ({ page }) => {
  test.setTimeout(90000)
  await seedScenarioInventory(page)
  await page.goto("/")
  const start = page.getByTestId("scenario-start")
  const modal = page.getByTestId("scenario")
  const a = page.getByTestId("scenario-a")
  const b = page.getByTestId("scenario-b")
  const saved = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)
    .filter(([k]) => /build\.v1|custom-panels|workbench.mode|homeSelection|userStore/i.test(k))))
  await expect(start).toBeEnabled()
  await start.focus()
  await page.keyboard.press("Enter")
  await expect(modal).toBeVisible()
  await expect(a).not.toHaveText("—")
  const baseline = await a.innerText()
  await expect(b).toHaveText(baseline)
  const before = await saved()
  for (let i = 0; i < 5; i++) await page.getByTestId("roll-critDmg").click()
  await expect(page.getByTestId("count-critDmg")).toHaveValue("5")
  await expect(page.getByTestId("scenario-counts")).toContainText("净 +5")
  await expect(b).not.toHaveText(baseline)
  await expect(a).toHaveText(baseline)
  await modal.getByTestId("reset-critDmg").click()
  await page.getByTestId("roll-atkPct").click()
  await page.getByTestId("scenario-tab-gear").click()
  await page.getByTestId("scenario-slot-1").click()
  await expect(page.locator('[data-layout-surface="scenario-picker"]')).toBeVisible()
  await page.locator(".manual-disc-option").click()
  await expect(page.getByTestId("scenario-slot-1")).toContainText("啄木鸟电音")
  await expect(a).toHaveText(baseline)
  await page.getByTestId("scenario-reset").click()
  await expect(b).toHaveText(baseline)
  await expect(page.getByTestId("scenario-slot-1")).toContainText("选择驱动盘")
  await page.getByTestId("scenario-tab-team").click()
  await page.getByTestId("scenario-team").click()
  const picker = page.getByTestId("teammate-inline-picker")
  await expect(picker).toBeVisible()
  await picker.locator(".ta-agent-card").filter({ hasText: "卢西娅" }).click()
  await page.getByRole("button", { name: "应用选择" }).click()
  await expect(page.getByTestId("scenario-team")).toContainText("卢西娅")
  await page.getByTestId("scenario-tab-team").click()
  await page.getByTestId("scenario-team").click()
  await page.getByTestId("team-switch-slot-0").click()
  await picker.locator(".ta-agent-card").filter({ hasText: "洛克茜" }).click()
  await page.getByRole("button", { name: "应用选择" }).click()
  await expect(page.getByTestId("scenario-team")).toContainText("洛克茜")
  await expect(page.getByTestId("scenario-team")).not.toContainText("卢西娅")
  await expect(b).not.toHaveText("—")
  const replaced = await b.innerText()
  await page.getByTestId("scenario-reset").click()
  await page.getByTestId("scenario-tab-team").click()
  await page.getByTestId("scenario-team").click()
  await picker.locator(".ta-agent-card").filter({ hasText: "洛克茜" }).click()
  await page.getByRole("button", { name: "应用选择" }).click()
  await expect(b).toHaveText(replaced)
  await modal.getByTestId("scenario-tab-gear").click()
  await modal.getByRole("radio", { name: "自定义面板" }).click()
  const atk = modal.getByTestId("custom-stat-atk").locator("input")
  await atk.fill("3450")
  await atk.blur()
  await expect(b).not.toHaveText("—")
  await page.getByTestId("scenario-reset").click()
  await expect(page.getByTestId("scenario-slot-1")).toBeVisible()
  await expect(b).toHaveText(baseline)
  await modal.getByTestId("scenario-tab-adjust").click()
  await expect(modal.getByTestId("count-atkPct")).toHaveValue("0")
  await modal.getByTestId("scenario-tab-team").click()
  await expect(page.getByTestId("scenario-team")).not.toContainText("洛克茜")
  await page.getByTestId("scenario-end").click()
  await expect(modal).toHaveCount(0)
  expect(await saved()).toEqual(before)
  await expect(page.getByTestId("open-optimizer-config")).toBeVisible()
})

test("scenario custom panel stays isolated on a narrow screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ colorScheme: "dark" })
  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.goto("/")
  const original = page.getByTestId("custom-panel-input-card").getByTestId("custom-stat-atk").locator("input")
  await original.fill("3350")
  await original.blur()
  await page.getByTestId("scenario-start").click()
  const modal = page.getByTestId("scenario")
  const field = modal.getByTestId("custom-stat-atk").locator("input")
  await modal.getByTestId("roll-critDmg").click()
  await modal.getByTestId("roll-atkPct").click()
  await expect(modal.getByTestId("scenario-counts")).toContainText("净 +2")
  await modal.getByTestId("reset-atkPct").click()
  await expect(modal.getByTestId("scenario-counts")).toContainText("净 +1")
  await modal.getByTestId("scenario-tab-gear").click()
  await expect(field).toHaveValue("3350")
  await field.fill("4200")
  await field.blur()
  await expect(original).toHaveValue("3350")
  await expect(page.getByTestId("scenario-b")).not.toHaveText("—")
  await expect(page.getByTestId("scenario-end")).toBeInViewport()
  expect(await modal.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)
  await field.fill("-10")
  await field.blur()
  await expect(page.getByTestId("scenario-b")).toHaveText("—")
  await expect(field).toHaveValue("-10")
  await field.fill("4200")
  await field.blur()
  await expect(page.getByTestId("scenario-b")).not.toHaveText("—")
  await modal.getByRole("radio", { name: "驱动盘配装" }).click()
  await expect(page.getByTestId("scenario-slot-1")).toBeVisible()
  await modal.getByTestId("scenario-tab-gear").click()
  await modal.getByRole("radio", { name: "自定义面板" }).click()
  await expect(field).toHaveValue("4200")
  await page.getByTestId("scenario-end").click()
  await expect(original).toHaveValue("3350")
  await page.reload()
  await expect(original).toHaveValue("3350")
  await expect(modal).toHaveCount(0)
})

async function seedScenarioInventory(page: Page) {
  await page.addInitScript(() => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined })
    if (localStorage.getItem("zzz-calculator.userStore.v1")) return
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify({
      version: 1, currentOwnerId: "default", owners: [{ id: "default", label: "默认用户" }],
      imports: [], driveDiscLoadouts: [],
      driveDiscs: [{ id: "trial", ownerId: "default", setId: "woodpecker_electro", setName: "啄木鸟电音",
        partition: 1, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "hpFlat", value: 2200 },
        subStats: [{ stat: "defPct", value: 9.6 }, { stat: "critRate", value: 9.6 },
          { stat: "critDmg", value: 14.4 }, { stat: "atkFlat", value: 19 }] }],
    }))
  })
}

async function savedBuild(page: Page) {
  return page.evaluate(() => {
    const entry = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1")!).byOwner.default
    return entry.byAgent[entry.currentAgentId]
  })
}

test("scenario confirms disc changes and restores the saved selection without touching default buffs", async ({ page }) => {
  await seedScenarioInventory(page)
  await page.goto("/")
  await page.getByTestId("scenario-start").click()
  const modal = page.getByTestId("scenario")
  const apply = page.getByTestId("scenario-apply")
  const restore = page.getByTestId("scenario-restore")
  await expect(apply).toBeDisabled()
  const a = await savedBuild(page)
  await expect(restore).toHaveCount(0)
  await page.getByTestId("roll-critDmg").click()
  await modal.getByTestId("scenario-tab-details").click()
  for (const side of ["A", "B"]) {
    await modal.getByRole("button", { name: new RegExp("^查看 " + side + " ") }).first().click()
    await expect(page.getByTestId("scenario-whitebox")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(page.getByTestId("scenario-whitebox")).toHaveCount(0)
    await expect(modal).toBeVisible()
  }
  await modal.getByTestId("scenario-tab-adjust").click()
  await expect(modal.getByTestId("count-critDmg")).toHaveValue("1")
  await modal.getByTestId("reset-critDmg").click()
  await page.getByTestId("scenario-tab-gear").click()
  await page.getByTestId("scenario-slot-1").click()
  await page.locator(".manual-disc-option").click()
  await expect(modal.getByTestId("scenario-changes")).toContainText("1 号位")
  await modal.getByTestId("scenario-tab-adjust").click()
  await page.getByTestId("roll-critDmg").click()
  await expect(apply).toBeDisabled()
  await modal.getByTestId("reset-critDmg").click()
  await apply.click()
  await expect(restore).toBeVisible()
  const b = await savedBuild(page)
  expect(b.manualDriveDiscIdsBySlot["1"]).toBe("trial")
  expect(b.combat).toEqual(a.combat)
  await restore.click()
  await expect(page.getByTestId("scenario-reset")).toBeVisible()
  expect(await savedBuild(page)).toEqual(a)
  await page.getByTestId("scenario-end").click()
  await page.reload()
  await expect(page.getByTestId("scenario-start")).toBeEnabled()
  expect((await savedBuild(page)).manualDriveDiscIdsBySlot).toEqual(a.manualDriveDiscIdsBySlot)
})

test("scenario switches to a custom panel, confirms overwrite, restores and reloads", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("scenario-start").click()
  const modal = page.getByTestId("scenario")
  const apply = page.getByTestId("scenario-apply")
  await modal.getByTestId("scenario-tab-gear").click()
  await modal.getByRole("radio", { name: "自定义面板" }).click()
  const def = modal.getByTestId("custom-stat-def").locator("input")
  await def.fill("2890")
  await def.blur()
  await apply.click()
  await expect(apply).toHaveText("确认应用")
  await apply.click()
  await expect(page.getByTestId("scenario-restore")).toBeVisible()
  const saved = page.getByTestId("custom-panel-input-card").getByTestId("custom-stat-def").locator("input")
  await expect(saved).toHaveValue("2890")
  await page.getByTestId("scenario-restore").click()
  await expect(page.getByTestId("scenario-reset")).toBeVisible()
  await expect(saved).toHaveCount(0)
  expect(await page.evaluate(() => localStorage.getItem("zzz-calculator.webapp.custom-panels.v1"))).toBeNull()
  await apply.click()
  await apply.click()
  await expect(page.getByTestId("scenario-restore")).toBeVisible()
  await page.getByTestId("scenario-end").click()
  await page.reload()
  await expect(saved).toHaveValue("2890")
  // 上一次面板编辑仍在防抖期，首次应用也必须以本页的最新存档为 A。
  await saved.fill("2891")
  await saved.blur()
  await page.getByTestId("scenario-start").click()
  await modal.getByTestId("scenario-tab-gear").click()
  const field = modal.getByTestId("custom-stat-def").locator("input")
  await field.fill("3000")
  await field.blur()
  await apply.click()
  await expect(page.getByTestId("scenario-restore")).toBeVisible()
  await expect(saved).toHaveValue("3000")
  await page.getByTestId("scenario-restore").click()
  await expect(saved).toHaveValue("2891")
  await modal.getByRole("radio", { name: "驱动盘配装" }).click()
  await apply.click()
  await apply.click()
  await expect(page.getByTestId("scenario-restore")).toBeVisible()
  await expect(saved).toHaveCount(0)
  await page.getByTestId("scenario-restore").click()
  await expect(saved).toHaveValue("2891")
})

test("scenario refuses deleted discs and stale configuration without losing B", async ({ page }) => {
  await seedScenarioInventory(page)
  await page.goto("/")
  await page.getByTestId("scenario-start").click()
  await page.getByTestId("scenario-tab-gear").click()
  await page.getByTestId("scenario-slot-1").click()
  await page.locator(".manual-disc-option").click()
  const before = await savedBuild(page)
  await page.evaluate(() => {
    const key = "zzz-calculator.userStore.v1"
    const store = JSON.parse(localStorage.getItem(key)!)
    store.driveDiscs = []
    localStorage.setItem(key, JSON.stringify(store))
  })
  await page.getByTestId("scenario-apply").click()
  await expect(page.getByTestId("scenario-error")).toContainText("驱动盘已删除")
  await expect(page.getByTestId("scenario-slot-1")).toContainText("啄木鸟电音")
  expect(await savedBuild(page)).toEqual(before)
})

test("scenario rolls back failed writes and retries readback without writing twice", async ({ page }) => {
  await seedScenarioInventory(page)
  await page.goto("/")
  await page.getByTestId("scenario-start").click()
  await page.getByTestId("scenario-tab-gear").click()
  await page.getByTestId("scenario-slot-1").click()
  await page.locator(".manual-disc-option").click()
  const apply = page.getByTestId("scenario-apply")
  const error = page.getByTestId("scenario-error")
  const a = await savedBuild(page)
  await page.evaluate(() => {
    const old = Storage.prototype.setItem
    Storage.prototype.setItem = function (key, value) {
      if (key === "zzz-calculator.homeSelection.v1") {
        Storage.prototype.setItem = old
        throw new DOMException("quota", "QuotaExceededError")
      }
      old.call(this, key, value)
    }
  })
  await apply.click()
  await expect(error).toContainText("原配置已保留")
  expect(await savedBuild(page)).toEqual(a)
  await expect(page.getByTestId("scenario-slot-1")).toContainText("啄木鸟电音")
  await page.evaluate(() => {
    const write = Storage.prototype.setItem
    const read = Storage.prototype.getItem
    let saved = false
    ;(window as any).savedWrites = 0
    Storage.prototype.setItem = function (key, value) {
      write.call(this, key, value)
      if (key === "zzz-calculator.homeSelection.v1") {
        saved = true
        ;(window as any).savedWrites++
      }
    }
    Storage.prototype.getItem = function (key) {
      if (saved && key === "zzz-calculator.webapp.build.v1") {
        Storage.prototype.getItem = read
        throw Error("simulated read failure")
      }
      return read.call(this, key)
    }
  })
  await apply.click()
  await expect(error).toContainText("回读未完成")
  await page.getByRole("button", { name: "重试读取" }).click()
  await expect(page.getByTestId("scenario-restore")).toBeVisible()
  expect(await page.evaluate(() => (window as any).savedWrites)).toBe(1)
  expect((await savedBuild(page)).manualDriveDiscIdsBySlot["1"]).toBe("trial")
})

test("scenario blocks restoration over newer configuration, keeps B and closes cleanly", async ({ page }) => {
  await page.goto("/")
  await page.getByTestId("scenario-start").click()
  await page.getByTestId("scenario-tab-team").click()
  await page.getByTestId("scenario-team").click()
  await page.getByTestId("teammate-inline-picker").locator(".ta-agent-card").filter({ hasText: "卢西娅" }).click()
  await page.getByRole("button", { name: "应用选择" }).click()
  await page.getByTestId("scenario-apply").click()
  await expect(page.getByTestId("scenario-restore")).toBeVisible()
  expect((await savedBuild(page)).buffPickerState.teammateSlots[0].teammateId).toBe("lucia_elowen")
  const other = await page.context().newPage()
  await other.goto("/settings")
  await other.evaluate(() => {
    const key = "zzz-calculator.webapp.build.v1"
    const doc = JSON.parse(localStorage.getItem(key)!)
    const owner = doc.byOwner.default
    owner.byAgent[owner.currentAgentId].cinemaLevel = 4
    localStorage.setItem(key, JSON.stringify(doc))
  })
  await page.getByTestId("scenario-restore").click()
  await expect(page.getByTestId("scenario-error")).toContainText("已被其他页面或导入更新")
  expect((await savedBuild(page)).cinemaLevel).toBe(4)
  await page.getByTestId("scenario-end").click()
  await expect(page.getByTestId("scenario")).toHaveCount(0)
})

test("custom panel preserves exact values and compact set choice across workbench and comparison", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.goto("/")
  const card = page.getByTestId("custom-panel-input-card")
  const def = card.getByTestId("custom-stat-def").locator("input")
  await def.fill("1312.768")
  await def.blur()
  await expect(def).toHaveValue("1312")
  await def.focus()
  await expect(def).toHaveValue("1312.768")
  await def.blur()
  await page.reload()
  await expect(def).toHaveValue("1312")
  await def.focus()
  await expect(def).toHaveValue("1312.768")
  await def.blur()

  const picker = page.getByTestId("custom-set-picker")
  async function checkPicker(minimum: number) {
    await expect(picker).toBeVisible()
    await expect.poll(() => picker.evaluate(el => {
      const grid = el.querySelector(".set-grid")!.getBoundingClientRect()
      return [...el.querySelectorAll(".set-option")].filter(option => {
        const bounds = option.getBoundingClientRect()
        const icon = option.querySelector("img")!.getBoundingClientRect()
        return bounds.top >= grid.top && bounds.bottom <= grid.bottom && icon.width >= 24 && icon.width <= 28
      }).length
    })).toBeGreaterThanOrEqual(minimum)
  }
  await card.getByTestId("custom-set-4").click()
  await checkPicker(8)
  const search = picker.getByRole("searchbox")
  await search.fill("啄木鸟电音")
  await search.press("Enter")
  await expect(card.getByTestId("custom-set-4")).toContainText("啄木鸟电音")
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByTestId("scenario-start").click()
  const modal = page.getByTestId("scenario")
  await modal.getByTestId("scenario-tab-gear").click()
  await modal.getByTestId("custom-set-4").click()
  await checkPicker(5)
  await expect(picker.getByRole("button", { name: "啄木鸟电音", exact: true })).toHaveAttribute("aria-pressed", "true")
  await page.keyboard.press("Escape")
  await expect(picker).toHaveCount(0)
  await expect(modal).toBeVisible()
  await modal.getByTestId("custom-set-4").click()
  await picker.getByRole("button", { name: "清空选择" }).click()
  await expect(modal.getByTestId("custom-set-4")).not.toContainText("啄木鸟电音")
  await page.getByTestId("scenario-end").click()
  await expect(card.getByTestId("custom-set-4")).toContainText("啄木鸟电音")
})

test("scenario summary stays single-line at 320px dark, omits library controls, keeps input focus and clean Esc", async ({ page }) => {
  test.setTimeout(90000)
  await seedScenarioInventory(page)
  await page.setViewportSize({ width: 320, height: 720 })
  await page.emulateMedia({ colorScheme: "dark" })
  await page.goto("/")

  const saved = () => page.evaluate(() => Object.fromEntries(Object.entries(localStorage)
    .filter(([k]) => /build\.v1|custom-panels|workbench.mode|homeSelection|userStore/i.test(k))))

  await expect(page.getByTestId("scenario-library-open")).toHaveCount(0)
  await expect(page.getByTestId("scenario-save-current")).toHaveCount(0)
  await expect(page.getByTestId("scenario-start")).toBeEnabled()
  const before = await saved()
  await page.getByTestId("scenario-start").click()

  const modal = page.getByTestId("scenario")
  const a = page.getByTestId("scenario-a")
  const b = page.getByTestId("scenario-b")
  await expect(modal).toBeVisible()
  await expect(page.getByTestId("scenario-library-a")).toHaveCount(0)
  await expect(page.getByTestId("scenario-library-b")).toHaveCount(0)
  await expect(page.getByTestId("scenario-save-b")).toHaveCount(0)
  await expect(page.getByTestId("scenario-unify")).toHaveCount(0)
  await expect(a).not.toHaveText("—")
  const baseline = await a.innerText()

  // Add rolls so A, B and delta show full multi-digit values
  for (let i = 0; i < 5; i++) await page.getByTestId("roll-critDmg").click()
  await expect(b).not.toHaveText(baseline)

  // 320px dark: zero horizontal overflow, A/B side-by-side + delta below, numbers stay on 1 line, top & footer stay visible while body scrolls
  const layout320 = await modal.evaluate(root => {
    const lineCount = (el: Element | null) => {
      if (!el?.firstChild) return 0
      const range = document.createRange()
      range.selectNodeContents(el)
      return range.getClientRects().length
    }
    const aEl = root.querySelector('[data-testid="scenario-a"]')!
    const bEl = root.querySelector('[data-testid="scenario-b"]')!
    const gEl = root.querySelector('[data-testid="scenario-gain"]')!
    const scroll = root.querySelector(".scenario-scroll") as HTMLElement
    scroll.scrollTop = scroll.scrollHeight
    return {
      modalOverflow: root.scrollWidth - root.clientWidth,
      pageOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      aLines: lineCount(aEl),
      bLines: lineCount(bEl),
      aRect: aEl.getBoundingClientRect().toJSON(),
      bRect: bEl.getBoundingClientRect().toJSON(),
      gRect: gEl.getBoundingClientRect().toJSON(),
    }
  })
  expect(layout320.modalOverflow).toBeLessThanOrEqual(1)
  expect(layout320.pageOverflow).toBeLessThanOrEqual(1)
  expect(layout320.aLines).toBe(1)
  expect(layout320.bLines).toBe(1)
  expect(Math.abs(layout320.aRect.top - layout320.bRect.top)).toBeLessThanOrEqual(4)
  expect(layout320.gRect.top).toBeGreaterThanOrEqual(layout320.aRect.bottom - 1)
  await expect(a).toBeInViewport()
  await expect(page.getByTestId("scenario-end")).toBeInViewport()
  await expect(page.getByTestId("scenario-apply")).toBeInViewport()

  const overlapCheck = await modal.evaluate(root => {
    const checkSide = (side: "a" | "b") => {
      const title = root.querySelector(`.side--${side} .side-title`)!.getBoundingClientRect()
      const value = root.querySelector(`[data-testid="scenario-${side}"]`)!.getBoundingClientRect()
      const actions = root.querySelector(`.side--${side} .side-actions`)!.getBoundingClientRect()
      return {
        titleAboveValue: title.bottom <= value.top + 1,
        valueAboveActions: value.bottom <= actions.top + 1,
      }
    }
    return {
      overflow: root.scrollWidth - root.clientWidth,
      a: checkSide("a"),
      b: checkSide("b"),
    }
  })
  expect(overlapCheck.overflow).toBeLessThanOrEqual(1)
  expect(overlapCheck.a.titleAboveValue).toBe(true)
  expect(overlapCheck.a.valueAboveActions).toBe(true)
  expect(overlapCheck.b.titleAboveValue).toBe(true)
  expect(overlapCheck.b.valueAboveActions).toBe(true)

  await page.getByTestId("scenario-reset").click()
  await expect(b).toHaveText(baseline)

  // Attribute input retains focus across clear, minus sign and negative/positive numeric typing
  const atkInput = page.getByTestId("count-atkPct")
  await atkInput.click()
  await atkInput.fill("")
  await expect(atkInput).toBeFocused()
  await expect(atkInput).toHaveValue("")
  await page.keyboard.type("-")
  await expect(atkInput).toBeFocused()
  await expect(atkInput).toHaveValue("-")
  await page.keyboard.type("3")
  await expect(atkInput).toBeFocused()
  await expect(atkInput).toHaveValue("-3")
  await atkInput.fill("2")
  await expect(atkInput).toBeFocused()
  await expect(page.getByTestId("scenario-counts")).toContainText("增加 2")
  await expect(b).not.toHaveText("—")

  // Desktop 1366px: 3-column summary, source toggle & whitebox Esc stay clean without polluting edits or workbench storage
  await page.setViewportSize({ width: 1366, height: 768 })
  const layout1366 = await modal.evaluate(root => {
    const aRect = root.querySelector('[data-testid="scenario-a"]')!.getBoundingClientRect()
    const gRect = root.querySelector('[data-testid="scenario-gain"]')!.getBoundingClientRect()
    return {
      modalOverflow: root.scrollWidth - root.clientWidth,
      sameRow: Math.abs(aRect.top - gRect.top) <= 6,
    }
  })
  expect(layout1366.modalOverflow).toBeLessThanOrEqual(1)
  expect(layout1366.sameRow).toBe(true)

  await modal.getByTestId("scenario-tab-gear").click()
  await modal.getByRole("radio", { name: "自定义面板" }).click()
  await expect(b).not.toHaveText("—")
  await modal.getByRole("radio", { name: "驱动盘配装" }).click()
  await expect(a).toHaveText(baseline)

  await modal.getByTestId("scenario-tab-details").click()
  await modal.getByRole("button", { name: /^查看 A / }).first().click()
  await expect(page.getByTestId("scenario-whitebox")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("scenario-whitebox")).toHaveCount(0)
  await expect(modal).toBeVisible()

  await modal.getByTestId("scenario-tab-adjust").click()
  await expect(atkInput).toHaveValue("2")
  await page.keyboard.press("Escape")
  await expect(modal).toHaveCount(0)
  expect(await saved()).toEqual(before)
})
