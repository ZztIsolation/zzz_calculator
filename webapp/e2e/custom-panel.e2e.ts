import { expect, test } from "@playwright/test"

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

test("switches mode directly on workbench, uses large-icon set picker with 2pc grouping, preserves precision, imports 4pc triggers, and undoes reset", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })

  // Seed 6 equipped discs (4pc Woodpecker + 2pc Dawn's Bloom) via warehouse JSON import
  await page.goto("/discs")
  await page.getByRole("button", { name: "导入文件", exact: true }).click()
  const importDialog = page.getByRole("dialog")
  await importDialog.getByTestId("disc-import-toggle-paste").click()
  await importDialog.locator("textarea").fill(JSON.stringify([
    { 序号: 1, 名称: "啄木鸟电音", 槽位: 1, 品质: "S", 等级: 15, 最大等级: 15, 主属性: { 生命值: 2200 }, 副属性: [{ 暴击率: "4.8%" }, { 暴击伤害: "9.6%" }, { 攻击力: "6%" }, { 防御力: "9.6%" }] },
    { 序号: 2, 名称: "啄木鸟电音", 槽位: 2, 品质: "S", 等级: 15, 最大等级: 15, 主属性: { 攻击力: 316 }, 副属性: [{ 暴击率: "4.8%" }, { 暴击伤害: "9.6%" }, { 防御力: "4.8%" }, { 生命值: "3%" }] },
    { 序号: 3, 名称: "啄木鸟电音", 槽位: 3, 品质: "S", 等级: 15, 最大等级: 15, 主属性: { 防御力: 184 }, 副属性: [{ 暴击率: "2.4%" }, { 暴击伤害: "9.6%" }, { 攻击力: "6%" }, { 穿透值: 18 }] },
    { 序号: 4, 名称: "啄木鸟电音", 槽位: 4, 品质: "S", 等级: 15, 最大等级: 15, 主属性: { 暴击伤害: "48%" }, 副属性: [{ 暴击率: "4.8%" }, { 攻击力: "6%" }, { 防御力: "4.8%" }, { 生命值: "3%" }] },
    { 序号: 5, 名称: "拂晓生花", 槽位: 5, 品质: "S", 等级: 15, 最大等级: 15, 主属性: { 攻击力: "30%" }, 副属性: [{ 暴击率: "4.8%" }, { 暴击伤害: "9.6%" }, { 防御力: "4.8%" }, { 生命值: "3%" }] },
    { 序号: 6, 名称: "拂晓生花", 槽位: 6, 品质: "S", 等级: 15, 最大等级: 15, 主属性: { 攻击力: "30%" }, 副属性: [{ 暴击率: "4.8%" }, { 暴击伤害: "9.6%" }, { 防御力: "4.8%" }, { 生命值: "3%" }] },
  ]))
  await importDialog.getByRole("button", { name: "预览", exact: true }).click()
  await importDialog.getByRole("button", { name: "确认导入", exact: true }).click()
  await expect(importDialog).toHaveCount(0)

  await page.goto("/")
  await expect(page.getByTestId("workbench-mode-bar")).toBeVisible()
  // Equip all 6 discs manually
  for (const slot of [1, 2, 3, 4, 5, 6]) {
    await page.locator(`.disc-slot-card[data-slot="${slot}"]`).first().click()
    await page.locator(".manual-disc-option").first().click()
  }
  await expect(page.locator(".summary-value")).toBeVisible()
  const equippedDamage = (await page.locator(".summary-value").innerText()).trim()

  // Switch directly from workbench mode bar without leaving workbench
  await page.getByTestId("workbench-mode-bar").getByRole("radio", { name: "自定义面板" }).click()
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()

  // Import equipped panel + sets + 4pc runtime triggers -> damage matches drive disc mode
  await page.getByTestId("custom-panel-import-equipped").click()
  await expect(page.getByTestId("custom-set-4")).toContainText("啄木鸟电音")
  await expect(page.getByTestId("custom-set-2")).toContainText("拂晓生花")
  await expect(page.getByTestId("custom-2pc-hint")).toContainText("已补算局内效果")
  await expect(page.locator(".summary-value")).toHaveText(equippedDamage)

  // Defense displays as integer while idle and reveals exact decimal on focus; unchanged blur keeps damage identical
  const defInput = page.getByTestId("custom-stat-def").locator("input")
  const idleDef = await defInput.inputValue()
  expect(idleDef).toMatch(/^\d+$/)
  await defInput.focus()
  await defInput.blur()
  await expect(defInput).toHaveValue(idleDef)
  await expect(page.locator(".summary-value")).toHaveText(equippedDamage)

  // Open 4pc large-icon picker: verify icon >= 24px, >= 8 complete options visible at desktop & >= 5 at 390px
  await page.getByTestId("custom-set-4").click()
  const picker = page.getByTestId("custom-set-picker")
  await expect(picker).toBeVisible()
  // Wait for NModal entrance transition to finish so bounding rects reflect settled geometry.
  await expect(picker.locator('input[type="search"]')).toBeFocused()
  await expect.poll(() => picker.evaluate(root => root.querySelector(".set-option img")!.getBoundingClientRect().width)).toBeGreaterThanOrEqual(24)
  const desktopPickerStats = await picker.evaluate(root => {
    const scroll = root.querySelector(".set-scroll")!.getBoundingClientRect()
    const options = Array.from(root.querySelectorAll(".set-option"))
    const visibleCount = options.filter(el => {
      const r = el.getBoundingClientRect()
      return r.top >= scroll.top - 1 && r.bottom <= scroll.bottom + 1
    }).length
    const iconRect = root.querySelector(".set-option img")!.getBoundingClientRect()
    return { visibleCount, iconW: iconRect.width, iconH: iconRect.height }
  })
  expect(desktopPickerStats.iconW).toBeGreaterThanOrEqual(24)
  expect(desktopPickerStats.visibleCount).toBeGreaterThanOrEqual(8)
  await page.keyboard.press("Escape")
  await expect(picker).toHaveCount(0)

  // Open 2pc picker on 390px mobile: combat group sits above panel group and >= 5 options visible
  await page.setViewportSize({ width: 390, height: 844 })
  await page.getByTestId("custom-set-2").click()
  await expect(picker).toBeVisible()
  await expect(picker.locator('input[type="search"]')).toBeFocused()
  await expect(picker.getByTestId("custom-set-group-combat")).toBeVisible()
  await expect(picker.getByTestId("custom-set-group-panel")).toBeVisible()
  const mobileVisibleCount = await picker.evaluate(root => {
    const scroll = root.querySelector(".set-scroll")!.getBoundingClientRect()
    return Array.from(root.querySelectorAll(".set-option")).filter(el => {
      const r = el.getBoundingClientRect()
      return r.top >= scroll.top - 1 && r.bottom <= scroll.bottom + 1
    }).length
  })
  expect(mobileVisibleCount).toBeGreaterThanOrEqual(5)
  await picker.getByTestId("custom-set-group-panel").locator(".set-option").first().click()
  await expect(picker).toHaveCount(0)
  await expect(page.getByTestId("custom-2pc-hint")).toContainText("纯面板")
  await page.setViewportSize({ width: 1440, height: 900 })

  // Reset to baseline and one-click undo restores sets & stats
  await page.getByTestId("custom-panel-reset").click()
  await expect(page.getByTestId("custom-panel-reset-banner")).toBeVisible()
  await expect(page.getByTestId("custom-set-4")).not.toContainText("啄木鸟电音")
  await page.getByTestId("custom-panel-undo-reset").click()
  await expect(page.getByTestId("custom-panel-reset-banner")).toHaveCount(0)
  await expect(page.getByTestId("custom-set-4")).toContainText("啄木鸟电音")

  // Switch back to drive disc mode directly on workbench
  await page.getByTestId("workbench-mode-bar").getByRole("radio", { name: "驱动盘配装" }).click()
  await expect(page.getByTestId("open-optimizer-config")).toBeVisible()
})
