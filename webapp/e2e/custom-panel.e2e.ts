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
