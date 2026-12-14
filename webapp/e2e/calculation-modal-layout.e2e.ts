import { expect, test, type Locator, type Page } from "@playwright/test"

async function expectPinnedActions(page: Page) {
  const modal = page.getByRole("dialog")
  await expect(modal).toHaveClass(/calculation-modal/)
  // Check geometry before clicking: Playwright's auto-scroll could hide the original bug.
  await expect.poll(() => modal.evaluate(root => {
    const rect = root.getBoundingClientRect()
    const footer = root.querySelector<HTMLElement>(".calculation-modal-footer")!
    const footerRect = footer.getBoundingClientRect()
    const actions = [...footer.querySelectorAll<HTMLButtonElement>("button")]
    const wrapper = root.closest<HTMLElement>(".n-scrollbar-container")
    return rect.top >= 15 && rect.bottom <= innerHeight - 15
      && rect.left >= 0 && rect.right <= innerWidth
      && footerRect.top >= rect.top && footerRect.bottom <= rect.bottom
      && actions.every(button => {
        const box = button.getBoundingClientRect()
        const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2)
        return box.height >= 40 && box.bottom <= innerHeight && !!hit && button.contains(hit)
      })
      && (!wrapper || wrapper.scrollHeight <= wrapper.clientHeight + 2)
      && document.documentElement.scrollWidth <= innerWidth + 2
  })).toBe(true)

  const nestedScrollers = await modal.evaluate(root => {
    const scrollers = [...root.querySelectorAll<HTMLElement>("*")].filter(element =>
      /auto|scroll/.test(getComputedStyle(element).overflowY)
      && element.scrollHeight > element.clientHeight + 2)
    return scrollers.filter(element => scrollers.some(parent => parent !== element && parent.contains(element)))
      .map(element => element.className)
  })
  expect(nestedScrollers).toEqual([])
}

async function scrollWithoutMovingActions(page: Page, scroller: Locator) {
  const footer = page.locator(".calculation-modal-footer")
  const before = await footer.boundingBox()
  await scroller.evaluate(element => { element.scrollTop = element.scrollHeight })
  await expect.poll(() => scroller.evaluate(element => element.scrollTop)).toBeGreaterThan(0)
  const after = await footer.boundingBox()
  expect(Math.abs(after!.y - before!.y)).toBeLessThanOrEqual(1)
  await expectPinnedActions(page)
}

async function exerciseBuffCategories(page: Page) {
  // 1. 角色与装备配置（单页：身份摘要 + 5 技能 + 自身/音擎分组）
  await page.getByTestId("open-character-config").click()
  const charModal = page.getByRole("dialog")
  await expect(charModal.getByTestId("character-identity-summary")).toBeVisible()
  await expect(charModal.getByTestId("character-skills-pane")).toBeVisible()
  await expectPinnedActions(page)
  const charList = charModal.locator(".buff-list-scrollbar .n-scrollbar-container").first()
  expect((await charList.boundingBox())!.height, "character: readable content area").toBeGreaterThan(60)
  await charModal.getByTestId("character-buff-more-toggle").click()
  await expect(charModal.getByTestId("character-buff-more-panel")).toBeVisible()
  await expectPinnedActions(page)
  await charModal.getByTestId("character-buff-more-toggle").click()
  const charCancel = charModal.getByRole("button", { name: "取消", exact: true })
  await charCancel.focus()
  await expect(charCancel).toBeFocused()
  await charCancel.press("Tab")
  await expect(charModal.getByRole("button", { name: "应用选择", exact: true })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(charModal).toHaveCount(0)

  // 2. 队伍与队友增益（主从分栏：槽1 / 槽2 / 队友音擎 / 队友驱动盘）
  await page.getByTestId("open-buff-picker").click()
  const teamModal = page.getByRole("dialog")
  const teamHeader = teamModal.locator(".n-card-header")
  for (const navId of ["team-nav-slot-0", "team-nav-slot-1", "team-nav-wengine", "team-nav-disc4"]) {
    await teamModal.getByTestId(navId).click()
    await expectPinnedActions(page)
    const list = teamModal.locator(".buff-list-scrollbar .n-scrollbar-container").first()
    const listBox = await list.boundingBox()
    expect(listBox!.height, `${navId}: readable content area`).toBeGreaterThan(60)

    if (navId === "team-nav-wengine") {
      const toolbar = teamModal.locator(".toolbar")
      const headerBefore = await teamHeader.boundingBox()
      const toolbarBefore = await toolbar.boundingBox()
      await scrollWithoutMovingActions(page, list)
      expect((await teamHeader.boundingBox())!.y).toBeCloseTo(headerBefore!.y, 0)
      expect((await toolbar.boundingBox())!.y).toBeCloseTo(toolbarBefore!.y, 0)
      const lastRow = teamModal.locator(".buff-row").last()
      const lastBox = await lastRow.boundingBox()
      expect(lastBox!.y + lastBox!.height).toBeLessThanOrEqual(listBox!.y + listBox!.height + 2)
      await lastRow.locator(".buff-check").click()
      await expect(lastRow).toHaveClass(/is-selected/)
      await expectPinnedActions(page)
    }
  }
  const teamCancel = teamModal.getByRole("button", { name: "取消", exact: true })
  await teamCancel.focus()
  await expect(teamCancel).toBeFocused()
  await teamCancel.press("Tab")
  await expect(teamModal.getByRole("button", { name: "应用选择", exact: true })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(teamModal).toHaveCount(0)

  // 3. 环境与其他 Buff（分段页签：场地 / Boss / 自定义）
  await page.getByTestId("open-env-buff-picker").click()
  const envModal = page.getByRole("dialog")
  for (const category of ["场地 Buff", "Boss Buff", "自定义 Buff"]) {
    await envModal.locator(".n-tabs-tab").filter({ hasText: new RegExp(`^${category}(?: \\(\\d+\\))?$`) }).click()
    await expectPinnedActions(page)
    const list = envModal.locator(".buff-list-scrollbar .n-scrollbar-container").first()
    const listBox = await list.boundingBox()
    expect(listBox!.height, `${category}: readable content area`).toBeGreaterThan(60)

    if (category === "自定义 Buff") {
      await envModal.getByPlaceholder("名称", { exact: true }).fill("短屏草稿")
      await envModal.locator(".n-radio-button").filter({ hasText: /^指定角色招式$/ }).click()
      const add = envModal.getByRole("button", { name: "添加到本次选择", exact: true })
      await add.scrollIntoViewIfNeeded()
      await expect(add).toBeInViewport()
      await expectPinnedActions(page)
      // Form and existing custom entries share this list's scroll area.
      await expect(list.locator(".custom-buff-editor")).toHaveCount(1)
    }
  }
  const envCancel = envModal.getByRole("button", { name: "取消", exact: true })
  await envCancel.focus()
  await expect(envCancel).toBeFocused()
  await envCancel.press("Tab")
  await expect(envModal.getByRole("button", { name: "应用选择", exact: true })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(envModal).toHaveCount(0)
}

async function exerciseOtherModals(page: Page) {
  for (const entry of ["open-calculation-config", "open-optimizer-config"]) {
    await page.getByTestId(entry).click()
    const modal = page.getByRole("dialog")
    await expectPinnedActions(page)
    const body = modal.locator(".calculation-modal-body")
    const overflows = await body.evaluate(element => element.scrollHeight > element.clientHeight + 2)
    if (overflows) await scrollWithoutMovingActions(page, body)
    await modal.getByRole("button", { name: "保存配置", exact: true }).click()
    await expect(modal).toHaveCount(0)
    await page.getByTestId(entry).click()
    await expectPinnedActions(page)
    await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).click()
    await expect(modal).toHaveCount(0)
  }
}

test("calculation dialogs keep actions pinned while every Buff category stays usable", async ({ page }) => {
  await page.goto("/")
  await exerciseBuffCategories(page)
  await exerciseOtherModals(page)
})

test("disc dialogs keep their actions visible with long lists and JSON previews", async ({ page }) => {
  const dialog = page.getByRole("dialog")
  async function checkLongContent(action: string, lastItem: Locator) {
    await expect(dialog).toHaveCSS("transform", "none")
    const button = dialog.getByRole("button", { name: action, exact: true })
    const header = dialog.locator(".n-card-header")
    await expect(header).toBeInViewport({ ratio: 1 })
    await expect(button).toBeInViewport({ ratio: 1 })
    const body = dialog.locator(".calculation-modal-body")
    const before = await button.boundingBox()
    await body.evaluate(element => { element.scrollTop = element.scrollHeight })
    await expect(lastItem).toBeInViewport({ ratio: 1 })
    await expect(header).toBeInViewport({ ratio: 1 })
    expect((await button.boundingBox())!.y).toBeCloseTo(before!.y, 0)
  }

  await page.goto("/")
  await page.locator(".optimizer-set-select-button").first().click()
  await checkLongContent("应用限制", dialog.locator(".set-choice").last())
  await dialog.getByRole("button", { name: "取消", exact: true }).click()

  await page.goto("/discs")
  await page.getByRole("button", { name: "批量导入", exact: true }).click()
  const discs = Array.from({ length: 24 }, (_, i) => ({
    序号: i + 1, 名称: ["啄木鸟电音", "摇摆爵士", "自由蓝调", "混沌重金属"][i % 4], 槽位: 1, 品质: "S", 等级: 15, 最大等级: 15,
    主属性: { 生命值: 2200 },
    副属性: [{ 暴击率: "2.4%" }, { 暴击伤害: "4.8%" }, { 攻击力: "3%" }, { 攻击力: 19 * (1 + Math.floor(i / 4)) }],
  }))
  await dialog.locator("textarea").fill(JSON.stringify(discs, null, 2))
  await dialog.getByRole("button", { name: "预览", exact: true }).click()
  await expect(dialog.locator(".import-preview-table tbody tr")).toHaveCount(12)
  await checkLongContent("确认导入", dialog.locator(".import-preview-table tbody tr").last())
  await dialog.getByRole("button", { name: "确认导入", exact: true }).click()
  await expect(dialog).toHaveCount(0)

  await page.goto("/")
  await page.locator('.disc-slot-card[data-slot="1"]').first().click()
  await expect(dialog.locator(".manual-disc-option")).toHaveCount(20)
  await checkLongContent("关闭", dialog.locator(".manual-disc-option").last())
  await dialog.getByRole("button", { name: "关闭", exact: true }).click()
  await expect(dialog).toHaveCount(0)
})

for (const viewport of [{ width: 1280, height: 720 }, { width: 1024, height: 576 }]) {
  test(`short calculation dialogs at ${viewport.width}x${viewport.height}`, async ({ page }, testInfo) => {
    // 1024x576 is the CSS viewport of a 1280x720 content area at 125% browser zoom.
    test.skip(testInfo.project.name !== "desktop-1440", "Run these additional short viewports once")
    await page.setViewportSize(viewport)
    await page.goto("/")
    await exerciseBuffCategories(page)
    await exerciseOtherModals(page)
  })
}

test("Buff scrolling preserves the draft until apply and restores it on cancel", async ({ page }) => {
  await page.goto("/")
  // 弹窗里改动未应用前，计算页上的队伍状态不变
  const statusOnPage = page.getByTestId("workbench-team-status")
  await expect(page.getByTestId("open-buff-picker")).toBeVisible()
  const openList = async () => {
    await page.getByTestId("open-buff-picker").click()
    await page.getByTestId("team-nav-wengine").click()
  }
  await openList()
  const original = await statusOnPage.innerText()
  // 已选会在重新打开时置顶，按 Buff id 跟踪同一条，而不是按位置
  const buffId = await page.getByRole("dialog").locator(".buff-row").last().getAttribute("data-buff-id")
  expect(buffId).toBeTruthy()
  const row = page.getByRole("dialog").locator(`.buff-row[data-buff-id="${buffId}"]`)
  await row.locator(".buff-check").click()
  await expect(row).toHaveClass(/is-selected/)
  expect(await statusOnPage.innerText()).toBe(original)
  await page.getByRole("button", { name: "取消", exact: true }).click()
  await openList()
  await expect(row).not.toHaveClass(/is-selected/)
  await row.locator(".buff-check").click()
  await expectPinnedActions(page)
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  // 应用后计算页上的队伍音擎 Buff 数量发生变化
  await expect(statusOnPage).not.toHaveText(original)
  await expect(statusOnPage).toContainText("音擎 ")
  await openList()
  await expect(row).toHaveClass(/is-selected/)
  await page.keyboard.press("Escape")
})
