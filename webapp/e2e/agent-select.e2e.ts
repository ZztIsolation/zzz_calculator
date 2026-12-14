import { expect, test, type Page } from "@playwright/test"

async function openAgentPicker(page: Page) {
  const control = page.locator(".agent-select")
  await control.getByTestId("agent-select-trigger").click()
  const modal = page.getByTestId("agent-picker-modal")
  await expect(modal).toBeVisible()
  return { control, modal }
}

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
  for (const [width, height] of [[1366, 768], [844, 360], [390, 844], [320, 400]]) {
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
      await page.keyboard.press("Escape")
      await expect(modal).toHaveCount(0)
    })
  }
})
