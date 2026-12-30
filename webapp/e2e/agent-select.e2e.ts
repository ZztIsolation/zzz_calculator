import { expect, test, type Page } from "@playwright/test"

async function openAgentPicker(page: Page) {
  const control = page.locator(".agent-select")
  await control.getByTestId("agent-select-trigger").click()
  const modal = page.getByTestId("agent-picker-modal")
  await expect(modal).toBeVisible()
  return { control, modal }
}

test("Sunbringer keeps the fire icon and variant label when searched and selected", async ({ page }) => {
  await page.goto("/")
  const { control, modal } = await openAgentPicker(page)
  const fire = modal.locator('[data-agent-attribute="fire"]')
  const src = await fire.locator("img").getAttribute("src")
  await fire.click()
  await modal.locator('[data-testid="agent-picker-search"] input').fill("燎源")
  const card = modal.getByTestId("agent-picker-grid").locator('[data-agent-id="sunbringer"]')
  await expect(card).toContainText("燎源 · 锋御")
  await card.click()
  const meta = control.getByTestId("agent-select-trigger").locator(".agent-select-meta")
  await expect(meta).toContainText("燎源 · 锋御")
  await expect(meta.locator("img")).toHaveAttribute("src", src!)
  await expect.poll(() => meta.locator("img").evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0)
  expect(await meta.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true)
})

test("selects a role through visual roster specialty filter", async ({ page }) => {
  await page.goto("/")
  const { control, modal } = await openAgentPicker(page)
  const specialty = modal.locator('[data-agent-category="attack"]')
  await expect(specialty).toBeVisible()
  if (test.info().project.use.isMobile) await specialty.tap()
  else await specialty.click()
  const agent = modal.locator('[data-testid="agent-picker-grid"] .agent-select-option').first()
  const name = (await agent.locator(".agent-select-name").textContent())!.trim()
  if (test.info().project.use.isMobile) await agent.tap()
  else await agent.click()
  await expect(control).toContainText(name)
  await expect(modal).toHaveCount(0)
})

test("searches roles across specialties by name or pinyin and selects with the keyboard", async ({ page }) => {
  await page.goto("/")
  const { control, modal } = await openAgentPicker(page)
  const searchInput = modal.locator('[data-testid="agent-picker-search"] input')
  await searchInput.fill("airui")
  await expect(modal.locator('[data-testid="agent-picker-grid"] [data-agent-id="aria"]')).toBeVisible()
  await searchInput.press("Enter")
  await expect(control).toContainText("爱芮")
  await expect(modal).toHaveCount(0)
})

test("groups ice agents, keeps their labels and restores the recent strip on reset", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("zzz-calculator.webapp.recentAgents.v1",
    JSON.stringify(["hoshimi_miyabi", "ye_shunguang", "sunbringer", "alice_thymefield", "remielle_dan"])))
  await page.goto("/")
  const { modal } = await openAgentPicker(page)
  const grid = modal.getByTestId("agent-picker-grid")
  const recent = modal.getByTestId("agent-picker-recent")
  await expect(recent).toBeVisible()
  const icons = modal.locator(".agent-filter-icon")
  await expect.poll(() => icons.evaluateAll(images => images.length > 0 &&
    images.every(img => (img as HTMLImageElement).naturalWidth > 0))).toBe(true)
  const ice = modal.locator('[data-agent-attribute="ice"]')
  const anomaly = modal.locator('[data-agent-category="anomaly"]')
  await expect(modal.locator('[data-agent-attribute="frost"]')).toHaveCount(0)
  await ice.click()
  await anomaly.click()
  await expect(recent).toHaveCount(0)
  await expect(ice).toHaveAttribute("aria-pressed", "true")
  await expect(anomaly).toHaveAttribute("aria-pressed", "true")
  await expect(grid.locator('[data-agent-id="hoshimi_miyabi"]')).toContainText("烈霜 · 异常")
  await expect(grid.locator('[data-agent-id="promeia"]')).toContainText("冰 · 异常")
  await expect(grid.locator('[data-agent-id="ellen_joe"]')).toHaveCount(0)
  await page.getByRole("button", { name: "清空筛选", exact: true }).click()
  await expect(recent).toBeVisible()
  await expect(modal.getByTestId("agent-picker-search").locator("input")).toBeFocused()
  await expect(grid.locator('[data-agent-id="ellen_joe"]')).toBeVisible()
})

test("defaults to sunbringer on first visit and switches returning accounts once per featured release", async ({ page }) => {
  await page.goto("/")
  const control = page.locator(".agent-select")
  await expect(control).toContainText("挽昼")

  // Simulate an existing account returning from an older version before sunbringer was applied.
  await page.evaluate(() => {
    localStorage.removeItem("zzz-calculator.webapp.defaultAgentApplied.v1")
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "ye_shunguang",
          byAgent: { ye_shunguang: { agentLevel: 55 } },
        },
      },
    }))
    localStorage.removeItem("zzz-calculator.homeSelection.v1")
  })
  await page.reload()
  await expect(control).toContainText("挽昼")

  // After switching manually, reloading keeps the user's chosen character and preserved config.
  const { modal } = await openAgentPicker(page)
  const searchInput = modal.locator('[data-testid="agent-picker-search"] input')
  await searchInput.fill("叶瞬光")
  await searchInput.press("Enter")
  await expect(control).toContainText("叶瞬光")
  await page.reload()
  await expect(control).toContainText("叶瞬光")
})

test("keeps the role picker inside the viewport at narrow and short sizes", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-1920", "The standard projects cover desktop and mobile viewport classes")
  await page.goto("/")
  await page.evaluate(() => localStorage.setItem("zzz-calculator.webapp.recentAgents.v1", '["sunbringer"]'))
  for (const [width, height] of [[1366, 768], [844, 360], [390, 844], [360, 800], [320, 400]]) {
    await test.step(`${width}x${height}`, async () => {
      await page.setViewportSize({ width, height })
      const { modal } = await openAgentPicker(page)
      const dialog = page.locator(".agent-picker-modal")
      const bounds = await dialog.boundingBox()
      expect(bounds).not.toBeNull()
      expect(bounds!.x).toBeGreaterThanOrEqual(-1)
      expect(bounds!.y).toBeGreaterThanOrEqual(-1)
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1)
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(height + 1)
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width + 1)
      const layout = await modal.evaluate(el => {
        const cards = Array.from(el.querySelectorAll(".agent-picker-card"), card => card.getBoundingClientRect())
        const scroll = el.querySelector(".n-scrollbar-container")!.getBoundingClientRect()
        return {
          columns: cards.filter(card => card.top === cards[0].top).length,
          portrait: el.querySelector<HTMLElement>(".agent-picker-card-media")!.offsetWidth,
          complete: cards.filter(card => card.bottom <= scroll.bottom + 1).length,
          rows: Array.from(el.querySelectorAll(".agent-picker-filter-pills"), row =>
            new Set(Array.from(row.children, btn => btn.getBoundingClientRect().top)).size),
          wrapped: Array.from(el.querySelectorAll(".agent-filter-pill span")).some(label =>
            label.getBoundingClientRect().height > parseFloat(getComputedStyle(label).lineHeight) + 1),
        }
      })
      expect(layout.rows).toEqual([1, 1])
      expect(layout.wrapped).toBe(false)
      if (width === 1366) {
        expect(layout.columns).toBe(6)
        expect(layout.portrait).toBe(104)
        expect(layout.complete).toBeGreaterThanOrEqual(18)
      }
      if (width === 390) expect(layout.columns).toBe(3)
      await page.keyboard.press("Escape")
      await expect(modal).toHaveCount(0)
    })
  }
})
