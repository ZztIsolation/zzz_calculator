import { expectNavigationFits, expectNavigationReachable } from "./navigation-assertions"
import { expect, test, type Locator } from "@playwright/test"

const THEME_KEY = "zzz-calculator.webapp.theme.v1"

for (const width of [320, 360, 390]) {
  test(`all six navigation entries remain reachable and aligned at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 844 })
    await page.route("**/api/app-config", async route => {
      try {
        const response = await route.fetch()
        await route.fulfill({ response, json: { ...await response.json(), maintenanceEnabled: true, enkaImportEnabled: true } })
      } catch (error) {
        if (!/disposed|closed|Target page/i.test(String(error))) throw error
      }
    })
    await page.goto("/")
    await expectNavigationReachable(page)
    await page.screenshot({ path: testInfo.outputPath(`navigation-${width}.png`) })
    // A narrower local container exercises scrolling even when the viewport's links all fit.
    const nav = page.getByRole("navigation", { name: "主导航" })
    await nav.evaluate(element => { element.style.width = "140px" })
    await expect.poll(() => nav.evaluate(element => element.scrollWidth - element.clientWidth)).toBeGreaterThan(0)
    await expectNavigationReachable(page)
    await expect.poll(() => nav.evaluate(element => element.scrollLeft)).toBeGreaterThan(0)
    await page.screenshot({ path: testInfo.outputPath(`navigation-scrolled-${width}.png`) })
  })
}

test("navigation indicator follows reduced motion preference", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.goto("/")
  await page.getByRole("navigation", { name: "主导航" }).getByRole("link").nth(1).click()
  await expectNavigationFits(page)
  // 减少动画偏好下不播放过渡，滑块直接落位。
  await expect.poll(() => page.evaluate(() => getComputedStyle(document.querySelector(".nav-indicator")!).transitionDuration)).toBe("0s")
  await expect.poll(() => page.evaluate(() => {
    const nav = document.querySelector("nav.nav")!
    const current = nav.querySelector('a[aria-current="page"]')!.getBoundingClientRect()
    const box = nav.querySelector(".nav-indicator")!.getBoundingClientRect()
    return Math.max(Math.abs(current.left - box.left), Math.abs(current.width - box.width))
  })).toBeLessThanOrEqual(2)
})

// Composite transparent surfaces to measure contrast against the visible background.
async function expectReadable(locator: Locator) {
  const measureContrast = () => locator.evaluate(element => {
    const parse = (value: string) => (value.match(/[\d.]+/g) ?? []).map(Number)
    const blend = (front: number[], back: number[]) => {
      const alpha = front[3] ?? 1
      return front.slice(0, 3).map((value, index) => value * alpha + back[index]! * (1 - alpha))
    }
    const chain: Element[] = []
    for (let node: Element | null = element; node; node = node.parentElement) chain.unshift(node)
    let background = [255, 255, 255]
    for (const node of chain) background = blend(parse(getComputedStyle(node).backgroundColor), background)
    const foreground = blend(parse(getComputedStyle(element).color), background)
    const luminance = (rgb: number[]) => rgb.map(channel => {
      const s = channel / 255
      return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
    }).reduce((sum, channel, index) => sum + channel * [0.2126, 0.7152, 0.0722][index]!, 0)
    const values = [luminance(foreground), luminance(background)].sort((a, b) => b - a)
    return (values[0]! + 0.05) / (values[1]! + 0.05)
  })
  await expect.poll(measureContrast, { message: `text contrast for ${locator}` }).toBeGreaterThanOrEqual(4.5)
}

for (const width of [1440, 390, 320]) {
  test(`theme button, persistence and readable workbench at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 1000 })
    await page.emulateMedia({ colorScheme: "light" })
    await page.goto("/")
    const button = page.getByTestId("theme-toggle")
    const githubLink = page.getByTestId("github-star-link")
    const resultScore = page.locator(".optimizer-result-score-value")
    await expect(githubLink).toBeVisible()
    await expect(githubLink).toHaveAttribute("href", "https://github.com/ZztIsolation/zzz_calculator")
    await expect(githubLink).toHaveAccessibleName("开源仓库 · 觉得好用欢迎点颗 Star 支持")
    await expectReadable(githubLink)
    await expect(button).toHaveAccessibleName("主题：跟随系统（点击切换为浅色）")
    await expect(page.getByText("未选择驱动盘", { exact: true }).first()).toBeVisible()
    await expect(resultScore).toHaveCount(0)
    await button.focus()
    await expect(button).toBeFocused()
    expect(await button.evaluate(el => parseFloat(getComputedStyle(el).outlineWidth))).toBeGreaterThanOrEqual(2)
    await button.press("Enter")
    await expect(button).toHaveAccessibleName("主题：浅色（点击切换为深色）")
    await page.screenshot({ animations: "disabled", path: testInfo.outputPath(`light-${width}.png`) })
    await button.press("Space")
    await expect(button).toHaveAccessibleName("主题：深色（点击切换为跟随系统）")
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 18, 22)")
    await expectReadable(githubLink)
    for (const selector of [
      ".selected-set-chip",
      ".optimizer-set-select-button",
      ".optimizer-action-button--start",
      ".agent-summary-bar",
      ".damage-whitebox-sum b",
    ]) {
      await expectReadable(page.locator(selector).first())
    }
    await expectReadable(page.locator(".drive-disc-analysis-strip span"))
    await page.screenshot({ animations: "disabled", path: testInfo.outputPath(`dark-${width}.png`) })
    await expect(page.locator(".nav")).toBeVisible()
    const overflow = await page.locator(".app-topbar").evaluate(el => ({
      page: document.documentElement.scrollWidth - innerWidth,
      bar: el.scrollWidth - el.clientWidth,
      githubRight: el.querySelector(".github-star-link")!.getBoundingClientRect().right,
      buttonRight: el.querySelector(".theme-toggle")!.getBoundingClientRect().right,
      changelogRight: el.querySelector(".changelog-toggle")!.getBoundingClientRect().right,
    }))
    expect(overflow.page).toBeLessThanOrEqual(2)
    expect(overflow.bar).toBeLessThanOrEqual(2)
    await expectNavigationFits(page)
    await expect(page.getByTestId("changelog-toggle")).toBeVisible()
    expect(overflow.githubRight).toBeLessThanOrEqual(width)
    expect(overflow.buttonRight).toBeLessThanOrEqual(width)
    expect(overflow.changelogRight).toBeLessThanOrEqual(width)
    await page.reload()
    await expect(button).toHaveAccessibleName("主题：深色（点击切换为跟随系统）")
    expect(await page.evaluate(key => localStorage.getItem(key), THEME_KEY)).toBe("dark")
    await page.getByRole("link", { name: "设置", exact: true }).click()
    await expect(page).toHaveURL(/\/settings$/)
    await expect(button).toHaveAccessibleName("主题：深色（点击切换为跟随系统）")
    await button.click()
    await expect(page.locator("html")).not.toHaveAttribute("data-theme")
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(237, 240, 246)")
    await page.emulateMedia({ colorScheme: "dark" })
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 18, 22)")
  })
}

test("open dialogs follow the system without closing or losing their draft", async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("/")
  await page.locator(".optimizer-set-select-button").first().click()
  const choice = page.locator(".set-choice").first()
  await expect(choice).toBeVisible()
  const checked = await choice.locator("input").isChecked()
  await choice.click()
  await page.emulateMedia({ colorScheme: "dark" })
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 18, 22)")
  await expect(choice).toBeVisible()
  await expect(choice.locator("input")).toBeChecked({ checked: !checked })
  await expectReadable(choice.locator("strong"))
  await page.screenshot({ animations: "disabled", path: test.info().outputPath("dark-set-dialog.png") })
  await page.getByRole("button", { name: "取消", exact: true }).click()
  await page.getByTestId("open-buff-picker").click()
  const teamRail = page.getByTestId("team-master-rail")
  await expect(teamRail).toBeVisible()
  await page.screenshot({ animations: "disabled", path: test.info().outputPath("dark-buff-dialog.png") })
  await page.emulateMedia({ colorScheme: "light" })
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(237, 240, 246)")
  await expect(teamRail).toBeVisible()
})

test("explicit preference overrides system changes on every main route", async ({ page }) => {
  const errors: string[] = []
  page.on("pageerror", error => errors.push(error.message))
  await page.emulateMedia({ colorScheme: "dark" })
  await page.goto("/")
  await page.getByTestId("theme-toggle").click()
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(237, 240, 246)")
  await page.emulateMedia({ colorScheme: "light" })
  await page.getByTestId("theme-toggle").click()
  for (const path of ["/discs", "/accounts", "/settings", "/import", "/maintenance"]) {
    await page.goto(path)
    await expect(page.getByTestId("theme-toggle")).toHaveAccessibleName("主题：深色（点击切换为跟随系统）")
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 18, 22)")
    await page.waitForLoadState("networkidle")
    await page.screenshot({ animations: "disabled", path: test.info().outputPath(`dark${path.replaceAll("/", "-")}.png`) })
  }
  expect(errors).toEqual([])
})


test("equipped discs, analysis and configuration dialogs stay readable in dark mode", async ({ page }) => {
  test.slow()
  await page.addInitScript(store => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined })
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify(store))
  }, {
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "默认用户" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: [{
      id: "layout-disc-1",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 1,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [
        { stat: "critRate", value: 9.6 },
        { stat: "critDmg", value: 19.2 },
        { stat: "atkPct", value: 9 },
        { stat: "atkFlat", value: 57 },
      ],
    }],
  })
  await page.emulateMedia({ colorScheme: "dark" })
  const subStatRows = ["暴击率 +3 9.6%", "暴击伤害 +3 19.2%", "攻击力 +2 9%", "攻击力 +2 57"]
  await page.goto("/discs")
  const inventoryStats = page.locator(".inventory-table tbody tr .disc-substats-cell").first()
  await expect(inventoryStats.locator(".disc-substat-cell")).toHaveCount(4)
  for (const [index, expected] of subStatRows.entries()) {
    const [label, roll, value] = expected.split(" ")
    const cell = inventoryStats.locator(".disc-substat-cell").nth(index)
    await expect(cell.locator(".disc-substat-label")).toHaveText(label)
    await expect(cell.locator(".disc-roll-count")).toHaveText(roll)
    await expect(cell.locator(".disc-substat-value")).toHaveText(value)
  }
  const rolls = inventoryStats.locator(".disc-roll-count")
  await expect(rolls).toHaveText(["+3", "+3", "+2", "+2"])
  await expect(rolls.first()).toHaveCSS("font-weight", "800")
  await expect(rolls.first()).toHaveCSS("color", "rgb(243, 245, 249)")
  await page.emulateMedia({ colorScheme: "light" })
  await expect(rolls.first()).toHaveCSS("color", "rgb(19, 24, 38)")
  await page.emulateMedia({ colorScheme: "dark" })
  await page.goto("/")
  await page.locator(".disc-slot-card").filter({ hasText: "1号位" }).first().click()
  const option = page.locator(".manual-disc-option").first()
  await expect(option.locator(".manual-disc-option-stat > .manual-disc-sub-row")).toHaveText(subStatRows)
  await expect(option.locator(".disc-roll-count")).toHaveCount(0)
  await expect(option).toBeVisible()
  await expectReadable(option.locator("strong").first())
  await option.click()
  const importantRoll = page.locator(".disc-slot-card-sub-stat-rolls-important").first()
  await expect(importantRoll).toHaveCSS("color", "rgb(251, 146, 60)")
  await page.emulateMedia({ colorScheme: "light" })
  await expect(importantRoll).toHaveCSS("color", "rgb(249, 115, 22)")
  await page.emulateMedia({ colorScheme: "dark" })
  await page.mouse.move(0, 0)
  const slotBadge = page.locator('.disc-slot-card[data-slot="1"] .disc-vinyl-slot-badge')
  await expect(slotBadge).toHaveCSS("color", "rgb(255, 255, 255)")
  await page.emulateMedia({ colorScheme: "light" })
  await expect(slotBadge).toHaveCSS("color", "rgb(255, 255, 255)")
  await page.emulateMedia({ colorScheme: "dark" })
  await expect(page.locator(".optimizer-result-score-value")).toHaveCount(0)
  await expectReadable(page.locator(".optimizer-result-effective-total"))
  await expectReadable(page.locator(".optimizer-result-effective-substats"))
  await expect(page.locator(".optimizer-result-ratio")).toHaveCount(0)
  await expect(page.locator(".optimizer-result-optimal-pill")).toHaveCount(0)
  await page.getByTestId("open-drive-disc-analysis").click()
  const analysis = page.locator('[data-layout-surface="drive-disc-analysis"]')
  await expect(analysis).toBeVisible()
  const gainBars = page.locator("[data-testid='substat-gain-bars'] .gain-bar-row")
  await expect(gainBars.first()).toBeVisible()
  await expectReadable(gainBars.first().locator(".gain-bar-name"))
  const bestGainValue = page.locator("[data-testid='substat-gain-bars'] .gain-bar-row.is-best .gain-bar-value")
  await expect(bestGainValue).toBeVisible()
  await expectReadable(bestGainValue)
  const secondGainValue = gainBars.nth(1).locator(".gain-bar-value")
  await expect(secondGainValue).toBeVisible()
  await expectReadable(secondGainValue)
  await page.screenshot({ animations: "disabled", path: test.info().outputPath("dark-analysis.png") })
  await page.keyboard.press("Escape")
  await expect(analysis).not.toBeVisible()
  for (const [name, surface] of [["配置技能循环与目标", "calculation-config"], ["优化条件", "optimizer-config"]]) {
    await page.getByRole("button", { name, exact: true }).click()
    const dialog = page.locator(`[data-layout-surface="${surface}"]`)
    await expect(dialog).toBeVisible()
    await page.screenshot({ animations: "disabled", path: test.info().outputPath(`dark-${surface}.png`) })
    await page.keyboard.press("Escape")
    await expect(dialog).not.toBeVisible()
  }
  await page.reload()
  await expect(page.locator(".optimizer-result-effective-total")).toBeVisible()
  await page.locator(".disc-slot-card").filter({ hasText: "1号位" }).first().click()
  await page.getByRole("button", { name: "卸下此槽位" }).click()
  await expect(page.locator(".drive-disc-analysis-strip")).toHaveText("未选择驱动盘")
  await expect(page.locator(".optimizer-result-effective-total")).toHaveCount(0)
})

test("returning users see the changelog toast once and can read release notes in both themes", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify({
      version: 1,
      currentOwnerId: "default",
      owners: [{ id: "default", label: "默认用户" }],
      imports: [],
      driveDiscLoadouts: [],
      driveDiscs: [],
    }))
  })
  await page.emulateMedia({ colorScheme: "light" })
  await page.goto("/")

  const toast = page.getByTestId("changelog-toast")
  await expect(toast).toBeVisible()
  await expect(page.getByTestId("changelog-unread-dot")).toBeVisible()
  await expectReadable(toast.locator(".changelog-toast__title"))
  await expectReadable(toast.getByTestId("changelog-toast-view"))
  await expectReadable(toast.getByTestId("changelog-toast-dismiss"))

  await page.getByTestId("theme-toggle").click()
  await page.getByTestId("theme-toggle").click()
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(16, 18, 22)")
  await expectReadable(toast.locator(".changelog-toast__title"))
  await expectReadable(toast.getByTestId("changelog-toast-view"))
  await expectReadable(toast.getByTestId("changelog-toast-dismiss"))

  await toast.getByTestId("changelog-toast-dismiss").click()
  await expect(toast).toHaveCount(0)
  await expect(page.getByTestId("changelog-unread-dot")).toBeVisible()

  await page.reload()
  await expect(toast).toHaveCount(0)
  await expect(page.getByTestId("changelog-unread-dot")).toBeVisible()

  await page.getByTestId("changelog-toggle").click()
  await expect(page.getByTestId("changelog-modal")).toBeVisible()
  await expect(page.getByTestId("changelog-unread-dot")).toHaveCount(0)
  await page.getByTestId("changelog-modal-close").click()
  await expect(page.getByTestId("changelog-modal")).toHaveCount(0)
})
