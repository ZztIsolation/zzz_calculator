import { expect, test, type Locator, type Page } from "@playwright/test"
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from "./default-agent-helper"

async function expectPinnedActions(page: Page) {
  const modal = page.getByRole("dialog")
  await expect(modal).toHaveClass(/calculation-modal/)
  // Check geometry before clicking: Playwright's auto-scroll could hide the original bug.
  await expect.poll(() => modal.evaluate(root => {
    const rect = root.getBoundingClientRect()
    const footer = root.querySelector<HTMLElement>(".calculation-modal-footer")!
    const footerRect = footer.getBoundingClientRect()
    const actions = [...footer.querySelectorAll<HTMLButtonElement>("button")]
      .filter(button => !button.classList.contains("ta-status-pill"))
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

  // 2. 队伍与装备增益（方案 A：宽屏 32/32/36 三列同屏，中屏左内切换 + 右独立装备，窄屏三页签单层滚动）
  await page.getByTestId("open-buff-picker").click()
  const teamModal = page.getByRole("dialog")
  await expect(teamModal).toBeVisible()
  const teamHeader = teamModal.locator(".n-card-header")
  const mobileGearTabVisible = await teamModal.getByTestId("team-nav-gear").isVisible()
  if (await teamModal.getByTestId("team-nav-slot-0").isVisible()) {
    for (const navId of ["team-nav-slot-0", "team-nav-slot-1"]) {
      await teamModal.getByTestId(navId).click()
      await expectPinnedActions(page)
      const activePane = (await teamModal.getByTestId("team-left-pane").isVisible())
        ? teamModal.getByTestId("team-left-pane")
        : teamModal.getByTestId(navId === "team-nav-slot-0" ? "team-slot-pane-0" : "team-slot-pane-1")
      const leftList = activePane.locator(".buff-list-scrollbar .n-scrollbar-container").first()
      if (await leftList.count()) {
        expect((await leftList.boundingBox())!.height, `${navId}: readable content area`).toBeGreaterThan(60)
      }
    }
  } else {
    await expectPinnedActions(page)
    for (const paneId of ["team-slot-pane-0", "team-slot-pane-1"]) {
      const slotPane = teamModal.getByTestId(paneId)
      await expect(slotPane).toBeVisible()
      const slotList = slotPane.locator(".buff-list-scrollbar .n-scrollbar-container").first()
      if (await slotList.count()) {
        expect((await slotList.boundingBox())!.height, `${paneId}: readable content area`).toBeGreaterThan(60)
      }
    }
  }

  // 打开音擎多选下拉并验证在视口内不被裁切、搜索可键入、Esc 先关下拉不关弹窗
  if (mobileGearTabVisible) {
    await teamModal.getByTestId("team-nav-gear").click()
  }
  await expectPinnedActions(page)
  const headerBefore = await teamHeader.boundingBox()
  const weHeaderBefore = await teamModal.getByTestId("team-wengine-header").boundingBox()
  await teamModal.getByTestId("team-wengine-dropdown-trigger").click()
  const wePanel = page.getByTestId("team-wengine-dropdown-panel")
  await expect(wePanel).toBeVisible()
  const wePanelBox = await wePanel.boundingBox()
  expect(wePanelBox).not.toBeNull()
  expect(wePanelBox!.x).toBeGreaterThanOrEqual(0)
  expect(wePanelBox!.x + wePanelBox!.width).toBeLessThanOrEqual(page.viewportSize()!.width + 2)
  expect(wePanelBox!.y + wePanelBox!.height).toBeLessThanOrEqual(page.viewportSize()!.height + 2)
  const lastWeOpt = wePanel.locator(".ta-we-option").last()
  await lastWeOpt.scrollIntoViewIfNeeded()
  await lastWeOpt.locator(".buff-check").click()
  await expect(lastWeOpt).toHaveClass(/is-selected/)
  await page.keyboard.press("Escape")
  await expect(wePanel).toHaveCount(0)
  await expect(teamModal).toBeVisible()
  await expect(teamModal.getByTestId("team-selected-wengines")).toBeVisible()

  // 打开四件套多选下拉勾选首项，展开原文触发类别区单层滚动，确认不移动顶栏与类别标题栏且无嵌套滚动
  await teamModal.getByTestId("team-disc4-dropdown-trigger").click()
  const discPanel = page.getByTestId("team-disc4-dropdown-panel")
  await expect(discPanel).toBeVisible()
  await discPanel.locator(".ta-disc-tile").first().click()
  await page.keyboard.press("Escape")
  await expect(discPanel).toHaveCount(0)
  await expect(teamModal.getByTestId("team-disc4-params")).toBeVisible()
  const loreToggle = teamModal.getByTestId("team-selected-wengines").getByTestId("team-gear-lore-toggle").first()
  if (await loreToggle.count()) {
    await loreToggle.click()
  }
  const gearScroller = mobileGearTabVisible
    ? teamModal.getByTestId("team-selected-gear-list")
    : teamModal.getByTestId("team-wengine-section").locator(".ta-gear-cat-body")
  if (await gearScroller.evaluate(el => el.scrollHeight > el.clientHeight + 2)) {
    await scrollWithoutMovingActions(page, gearScroller)
  }
  expect((await teamHeader.boundingBox())!.y).toBeCloseTo(headerBefore!.y, 0)
  if (!mobileGearTabVisible) {
    expect((await teamModal.getByTestId("team-wengine-header").boundingBox())!.y).toBeCloseTo(weHeaderBefore!.y, 0)
  }
  await expectPinnedActions(page)

  const teamCancel = teamModal.getByRole("button", { name: "取消", exact: true })
  await teamCancel.focus()
  await expect(teamCancel).toBeFocused()
  await teamCancel.press("Tab")
  await expect(teamModal.getByRole("button", { name: "应用选择", exact: true })).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(teamModal).toHaveCount(0)

  // 3. 环境与其他 Buff（顶部 3 张等宽状态导航卡：场地 / Boss / 自定义）
  await page.getByTestId("open-env-buff-picker").click()
  const envModal = page.getByRole("dialog")
  for (const [tabId, category] of [["env-tab-field", "场地 Buff"], ["env-tab-boss", "Boss Buff"], ["env-tab-custom", "自定义 Buff"]] as const) {
    await envModal.getByTestId(tabId).click()
    await expectPinnedActions(page)
    const list = envModal.locator(".buff-list-scrollbar .n-scrollbar-container").first()
    const listBox = await list.boundingBox()
    expect(listBox!.height, `${category}: readable content area`).toBeGreaterThan(60)

    if (category === "自定义 Buff") {
      const formPane = envModal.getByTestId("env-custom-form-pane")
      const listPane = envModal.getByTestId("env-custom-list-pane")
      await expect(formPane).toBeVisible()
      await expect(listPane).toBeVisible()
      const specificRadio = formPane.getByRole("radio", { name: "指定角色招式", exact: true })
      await specificRadio.click()
      await expect(specificRadio).toHaveAttribute("aria-checked", "true")
      await expect(formPane.locator(".custom-attr-tile").first()).toBeVisible()
      await formPane.getByTestId("custom-toggle-note-btn").click()
      await formPane.locator(".custom-composer-note-row input").fill("短屏草稿")
      const add = formPane.locator(".custom-composer-submit")
      await add.scrollIntoViewIfNeeded()
      await expect(add).toBeInViewport()
      await expectPinnedActions(page)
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

async function openAgentOptimizer(page: Page, id: string) {
  await page.goto("/")
  await page.getByTestId("agent-select-trigger").click()
  await page.getByTestId("agent-picker-grid").locator('[data-agent-id="' + id + '"]').click()
  await page.getByTestId("open-optimizer-config").click()
  const modal = page.getByRole("dialog")
  await expect(modal.getByRole("heading", { name: "驱动盘优化条件", exact: true })).toBeVisible()
  return modal
}

test("optimizer conditions add, restore and remove role-specific panel limits", async ({ page }) => {
  const modal = await openAgentOptimizer(page, "soldier_0_anby")
  const add = modal.getByRole("button", { name: "添加属性" })
  const picker = page.getByTestId("minimum-picker")
  const defense = modal.getByRole("textbox", { name: "防御力最低值" })
  const energy = modal.getByRole("textbox", { name: "能量自动回复最低值" })
  const summary = page.getByTestId("optimizer-condition-summary")
  await expect(modal.locator(".optimizer-minimum-grid input")).toHaveCount(4)
  await expect(modal.getByRole("textbox", { name: /穿透率最低值/ })).toHaveValue("")
  await expect(defense).toHaveCount(0)
  await add.click()
  await expect(picker).toBeVisible()
  await expect(picker).toBeInViewport({ ratio: 1 })
  await expect(picker).not.toContainText(/贯穿力|锐暴伤害|攻击力|穿透率/)
  await page.keyboard.press("Escape")
  await expect(picker).not.toBeVisible()
  await expect(modal).toBeVisible()
  await add.click()
  await picker.getByRole("button", { name: "防御力" }).click()
  await expect(defense).toBeFocused()
  await defense.fill("1200")
  await add.click()
  await expect(picker).not.toContainText("防御力")
  await picker.getByRole("button", { name: "能量自动回复" }).click()
  await energy.fill("1.65")
  await add.click()
  await picker.getByRole("button", { name: "冲击力" }).click()
  await expectPinnedActions(page)
  await modal.getByRole("button", { name: "保存配置" }).click()
  await expect(summary).toContainText("防御力 ≥ 1200")
  await expect(summary).toHaveAttribute("title", /能量自动回复 ≥ 1\.65$/)
  await page.reload()
  await summary.click()
  await expect(defense).toHaveValue("1200")
  await expect(energy).toHaveValue("1.65")
  await expect(modal.getByRole("textbox", { name: "冲击力最低值" })).toHaveValue("")
  await modal.getByRole("button", { name: "移除防御力下限" }).click()
  await expect(defense).toHaveCount(0)
  await modal.getByRole("button", { name: "保存配置" }).click()
  await expect(summary).toContainText("能量自动回复 ≥ 1.65")
  await summary.click()
  await expect(defense).toHaveCount(0)
  await modal.getByRole("button", { name: "取消", exact: true }).click()
  await page.getByTestId("agent-select-trigger").click()
  await page.getByTestId("agent-picker-grid").locator('[data-agent-id="yixuan"]').click()
  await summary.click()
  await expect(energy).toHaveCount(0)
  await expect(modal.getByRole("textbox", { name: "贯穿力最低值" })).toHaveValue("")
  await expect(modal.getByRole("textbox", { name: "生命值最低值" })).toHaveValue("")
})

test("optimizer fits a shared stack group and preserves percentages and drafts", async ({ page }) => {
  const modal = await openAgentOptimizer(page, "soldier_0_anby")
  await expectPinnedActions(page)
  await expect(modal).not.toContainText(/算法|手动配置触发参数/)
  const body = modal.locator(".optimizer-config-panel")
  const [horizontal, vertical] = await body.evaluate(el => [el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight])
  expect(horizontal).toBeLessThanOrEqual(2)
  if (!test.info().project.use.isMobile) expect(vertical).toBeLessThanOrEqual(2)
  const coverage = modal.locator(".optimizer-rule-coverage-control input")
  const minimum = modal.getByRole("textbox", { name: /暴击率最低值/ })
  await minimum.fill("72.4")
  await expect(coverage).toHaveCount(1)
  await coverage.fill("60")
  await modal.getByRole("button", { name: "分别设置" }).click()
  await expect(coverage).toHaveCount(2)
  await expect(coverage.last()).toHaveValue("60")
  await coverage.last().fill("40")
  await modal.getByRole("button", { name: "保存配置" }).click()
  await expect(modal).toHaveCount(0)
  await page.reload()
  await page.getByTestId("open-optimizer-config").click()
  await expect(minimum).toHaveValue("72.4")
  await expect(coverage.first()).toHaveValue("60")
  await expect(coverage.last()).toHaveValue("40")
  await modal.getByRole("button", { name: "恢复推荐配置" }).click()
  await expect(minimum).toHaveValue("")
  await expect(coverage).toHaveValue("100")
  await modal.getByRole("button", { name: "取消" }).click()
  await page.getByTestId("open-optimizer-config").click()
  await expect(minimum).toHaveValue("72.4")
  await expect(coverage.last()).toHaveValue("40")
})

test("all four-piece sets open by default and collapse independently", async ({ page }) => {
  const modal = await openAgentOptimizer(page, "ellen_joe")
  const expanded = modal.locator('.set-toggle[aria-expanded="true"]')
  await expect(expanded).toHaveCount(3)
  await expect(modal.getByRole("button", { name: "查看说明" })).toHaveCount(3)
  await expectPinnedActions(page)
  const polar = modal.locator(".optimizer-runtime-card").filter({ hasText: "极地重金属" })
  const toggle = polar.getByRole("button", { name: "极地重金属" })
  await expect(polar.locator(".optimizer-effect-value")).toHaveText(["普通攻击、冲刺攻击伤害 +20%", "额外增伤 +20%"])
  await expect(polar.getByRole("checkbox", { name: /极地重金属.*普通攻击/ })).toBeChecked()
  await expect(polar.getByRole("checkbox", { name: /极地重金属.*额外增伤.*冻结/ })).toBeChecked()
  const coverage = polar.locator(".optimizer-rule-coverage-control input")
  await coverage.fill("45")
  await toggle.click()
  await expect(expanded).toHaveCount(2)
  await expect(polar.locator(".effect-summary")).toContainText("45%")
  await toggle.click()
  await expect(coverage).toHaveValue("45")
  await toggle.click()
  await modal.getByRole("button", { name: "取消" }).click()
  await page.getByTestId("open-optimizer-config").click()
  await expect(expanded).toHaveCount(3)
  await expect(coverage).toHaveValue("70")
})

test("editing an automatic set keeps rule defaults for other sets after reload", async ({ page }) => {
  const modal = await openAgentOptimizer(page, "ellen_joe")
  await page.evaluate(() => {
    const key = "zzz-calculator.webapp.optimizer.v1"
    const settings = JSON.parse(localStorage.getItem(key)!)
    Object.assign(settings.byAgent.ellen_joe, {
      fourPieceBuffMode: "auto", fourPieceSetSource: "manual", fourPieceSetIds: ["shadow_harmony"],
    })
    localStorage.setItem(key, JSON.stringify(settings))
  })
  await page.reload()
  await page.getByTestId("open-optimizer-config").click()
  const coverage = modal.locator(".optimizer-rule-coverage-control input")
  await expect(coverage).toHaveCount(1)
  await coverage.fill("40")
  await modal.getByRole("button", { name: "保存配置" }).click()
  await expect(modal).toHaveCount(0)
  await page.reload()
  await page.locator('[data-layout-field="four-piece-sets"]').getByRole("button", { name: "选择", exact: true }).click()
  await modal.locator(".set-choice-text strong").filter({ hasText: "极地重金属" }).click()
  await modal.getByRole("button", { name: "应用限制" }).click()
  await page.getByTestId("open-optimizer-config").click()
  await expect(coverage.first()).toHaveValue("40")
  await expect(coverage.last()).toHaveValue("100")
})

test("saving a minimum preserves the coverage of temporarily removed sets", async ({ page }) => {
  const modal = await openAgentOptimizer(page, "ellen_joe")
  const polar = modal.locator(".optimizer-runtime-card").filter({ hasText: "极地重金属" })
  await expect(polar.locator(".optimizer-rule-coverage-control input")).toHaveValue("70")
  await modal.getByRole("button", { name: "取消" }).click()
  const sets = page.locator('[data-layout-field="four-piece-sets"]').getByRole("button", { name: "选择", exact: true })
  await sets.click()
  await modal.getByRole("button", { name: "移除 极地重金属" }).click()
  await modal.getByRole("button", { name: "应用限制" }).click()
  await page.getByTestId("open-optimizer-config").click()
  await expect(polar).toHaveCount(0)
  await modal.getByRole("textbox", { name: /暴击率最低值/ }).fill("1")
  await modal.getByRole("button", { name: "保存配置" }).click()
  await sets.click()
  await modal.locator(".set-choice-text strong").filter({ hasText: "极地重金属" }).click()
  await modal.getByRole("button", { name: "应用限制" }).click()
  await page.getByTestId("open-optimizer-config").click()
  await expect(polar).toContainText("队伍中任意角色对敌人施加冻结或触发碎冰")
  await expect(polar.locator(".optimizer-rule-coverage-control input")).toHaveValue("70")
  await expectPinnedActions(page)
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
  await page.getByRole("button", { name: "导入文件", exact: true }).click()
  await dialog.getByTestId("disc-import-toggle-paste").click()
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
    await expect(page.getByTestId("team-master-rail")).toBeVisible()
    const mobileNav = page.getByTestId("team-nav-gear")
    if (await mobileNav.isVisible()) await mobileNav.click()
    await page.getByTestId("team-wengine-dropdown-trigger").click()
    await expect(page.getByTestId("team-wengine-dropdown-panel")).toBeVisible()
  }
  await openList()
  const original = await statusOnPage.innerText()
  // 已选会在重新打开时置顶，按 Buff id 跟踪同一条，而不是按位置
  const buffId = await page.getByTestId("team-wengine-dropdown-panel").locator(".ta-we-option").last().getAttribute("data-buff-id")
  expect(buffId).toBeTruthy()
  const row = page.getByTestId("team-wengine-dropdown-panel").locator(`.ta-we-option[data-buff-id="${buffId}"]`)
  await row.scrollIntoViewIfNeeded()
  await row.locator(".buff-check").click()
  await expect(row).toHaveClass(/is-selected/)
  expect(await statusOnPage.innerText()).toBe(original)
  await page.keyboard.press("Escape")
  await page.getByRole("button", { name: "取消", exact: true }).click()
  await openList()
  await row.scrollIntoViewIfNeeded()
  await expect(row).not.toHaveClass(/is-selected/)
  await row.locator(".buff-check").click()
  await page.keyboard.press("Escape")
  await expectPinnedActions(page)
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  // 应用后计算页上的队伍音擎 Buff 数量发生变化
  await expect(statusOnPage).not.toHaveText(original)
  await expect(statusOnPage).toContainText("音擎 ")
  await openList()
  await expect(row).toHaveClass(/is-selected/)
  await page.keyboard.press("Escape")
  await page.keyboard.press("Escape")
})

test("Step 4 custom rotation Plan X+ full-width table, Chinese catalog search, preset preview, Esc layered close, and persistence", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === "mobile-390", "Desktop multi-pane Plan X+ check")
  await page.goto("/")
  await expect(page.getByTestId("open-buff-picker")).toBeEnabled()
  await page.getByTestId("open-calculation-config").click()
  const modal = page.getByRole("dialog")
  await expectPinnedActions(page)

  // 1) 复制默认方案进入自定义循环 -> 默认全宽循环表，不挤占右侧面板
  await modal.getByTestId("calculation-fork-custom").click()
  await expect(modal.getByTestId("custom-rotation-table-pane")).toBeVisible()
  await expect(modal.getByTestId("custom-right-pane")).toHaveCount(0)
  const initialRows = await modal.locator(".calc-custom-row").count()
  expect(initialRows).toBeGreaterThanOrEqual(4)

  // 2) 行内增次与切失衡不抢占右栏
  await modal.locator(".calc-custom-row").first().getByRole("button", { name: "增加次数" }).click()
  await expect(modal.getByTestId("custom-right-pane")).toHaveCount(0)
  await modal.getByTestId("custom-event-stun-0").click()
  await expect(modal.getByTestId("custom-event-stun-0")).toHaveText("未失衡")
  await expect(modal.getByTestId("custom-right-pane")).toHaveCount(0)

  // 3) 打开「+ 招式」分组中文目录，真实点击键入搜索中文段名“毁伤”，不泄露英文 rowId，点击添加不收起目录
  await modal.getByTestId("custom-add-skill-btn").click()
  await expect(modal.getByTestId("custom-catalog-pane")).toBeVisible()
  const searchInput = modal.getByTestId("skill-catalog-search").locator("input")
  await searchInput.click()
  await page.keyboard.type("毁伤")
  const firstPick = modal.locator('[data-testid^="skill-pick-"]').first()
  await expect(firstPick).toBeVisible()
  await expect(modal.getByTestId("custom-catalog-pane")).not.toContainText("maim")
  await expect(modal.getByTestId("custom-catalog-pane")).not.toContainText("damage_1")
  await firstPick.click()
  await expect(modal.locator(".calc-custom-row")).toHaveCount(initialRows + 1)
  await expect(modal.getByTestId("custom-catalog-pane")).toBeVisible()

  // 4) 异常菜单直达乱流（不再单列重复添加乱流按钮）
  await modal.getByTestId("custom-add-anomaly-btn").click()
  await expect(page.getByTestId("custom-anomaly-menu")).toBeVisible()
  await page.getByTestId("custom-add-anomaly-turbulence").click()
  await expect(modal.locator(".calc-custom-row")).toHaveCount(initialRows + 2)

  // 5) 预设组合预览并添加挽昼「失衡前常规招式」-> 自动继承组内一致的非失衡状态
  const presetBtn = modal.getByTestId("custom-add-preset-btn")
  if (await presetBtn.isVisible()) {
    await presetBtn.click()
    const presetMenu = page.getByTestId("custom-preset-menu")
    await expect(presetMenu).toBeVisible()
    const preStunCard = presetMenu.locator(".calc-preset-card", { hasText: "失衡前常规招式" })
    if (await preStunCard.count()) {
      await preStunCard.locator(".calc-preset-preview-btn").click()
      await expect(preStunCard.locator(".calc-preset-detail-list li")).toHaveCount(13)
      await preStunCard.locator('[data-testid^="custom-preset-add-"]').click()
      await expect(modal.locator(".calc-custom-row")).toHaveCount(initialRows + 3)
      await expect(modal.locator(".calc-custom-row").last().locator(".calc-row-stun")).toHaveText("未失衡")
    } else {
      await page.keyboard.press("Escape")
    }
  }

  // 6) Esc 分层关闭：先关右栏恢复全宽表，仍保持弹窗开启
  await page.keyboard.press("Escape")
  await expect(modal.getByTestId("custom-right-pane")).toHaveCount(0)
  await expect(modal).toBeVisible()
  await expectPinnedActions(page)

  // 7) 保存并刷新页面回读验证
  const finalCount = await modal.locator(".calc-custom-row").count()
  await modal.getByRole("button", { name: "保存配置", exact: true }).click()
  await expect(modal).toHaveCount(0)
  await page.reload()
  await page.getByTestId("open-calculation-config").click()
  const reopened = page.getByRole("dialog")
  await expect(reopened.locator(".calc-custom-row")).toHaveCount(finalCount)
  await expect(reopened.getByTestId("custom-right-pane")).toHaveCount(0)
  await reopened.getByRole("button", { name: "取消", exact: true }).click()
  await expect(reopened).toHaveCount(0)
})

async function expectPriorityModalLayout(page: Page, modal: Locator) {
  await expectPinnedActions(page)
  const body = modal.locator(".calculation-modal-body")
  if (await body.evaluate(el => el.scrollHeight > el.clientHeight + 2)) {
    await scrollWithoutMovingActions(page, body)
  }

  const issues = await modal.evaluate(root => {
    const tolerance = 2
    const messages: string[] = []
    const checkOverflow = (el: Element | null, name: string) => {
      if (!el) return
      const htmlEl = el as HTMLElement
      if (htmlEl.scrollWidth > htmlEl.clientWidth + tolerance) {
        messages.push(`${name} overflows horizontally by ${htmlEl.scrollWidth - htmlEl.clientWidth}px`)
      }
    }
    checkOverflow(root, "dialog")
    checkOverflow(root.querySelector(".calculation-modal-body"), "calculation-modal-body")
    checkOverflow(root.querySelector(".objective-section"), "objective-section")
    checkOverflow(root.querySelector(".priority-editor"), "priority-editor")

    const editor = root.querySelector<HTMLElement>('[data-layout-surface="optimizer-priorities"]')
    if (editor) {
      const editorRect = editor.getBoundingClientRect()
      for (const field of editor.querySelectorAll<HTMLElement>("[data-layout-field]")) {
        const rect = field.getBoundingClientRect()
        if (rect.width === 0 || rect.height === 0) continue
        if (rect.left < editorRect.left - tolerance || rect.right > editorRect.right + tolerance) {
          messages.push(`priority field ${field.getAttribute("data-testid") || field.className} escapes optimizer-priorities`)
        }
        for (const control of field.querySelectorAll<HTMLElement>("select, input, button")) {
          const cRect = control.getBoundingClientRect()
          if (cRect.width === 0 || cRect.height === 0) continue
          if (cRect.left < rect.left - tolerance || cRect.right > rect.right + tolerance) {
            messages.push(`control ${control.getAttribute("aria-label") || control.tagName} escapes priority field`)
          }
        }
      }
    }

    if (document.documentElement.scrollWidth > window.innerWidth + tolerance) {
      messages.push(`document overflows horizontally by ${document.documentElement.scrollWidth - window.innerWidth}px`)
    }
    return messages
  })
  expect(issues, issues.join("\n")).toEqual([])
}

test("optimizer conditions modal in priority mode shows out-of-combat labels, mechanism tag and stays within viewport", async ({ page }) => {
  // 1. 耀嘉音：默认属性优先，含「随机制」标签与「局外攻击力」下拉文案
  const modal = await openAgentOptimizer(page, "yaojiayin")
  const priorityModeBtn = modal.getByTestId("modal-objective-mode-priority")
  await expect(priorityModeBtn).toHaveAttribute("aria-checked", "true")
  await expect(priorityModeBtn).toContainText("荐")
  await expect(modal.getByTestId("modal-objective-scope-note")).toHaveText("按局外面板比较，不计入局内增益")

  const yaoStatSelect = modal.getByTestId("priority-row-0").locator("select").first()
  await expect(yaoStatSelect).toHaveValue("atk")
  await expect(yaoStatSelect).toContainText("局外攻击力")
  await expect(yaoStatSelect).toContainText("局外生命值")
  await expect(modal.getByTestId("priority-dynamic-tag")).toBeVisible()
  await expect(modal.getByTestId("priority-dynamic-tag")).toHaveText("随机制")
  await expectPriorityModalLayout(page, modal)
  await modal.getByRole("button", { name: "取消", exact: true }).click()
  await expect(modal).toHaveCount(0)

  // 2. 知更鸟：默认属性优先，固定目标使用「局外生命值」文案且无「随机制」标签
  await page.getByTestId("agent-select-trigger").click()
  await page.getByTestId("agent-picker-grid").locator('[data-agent-id="robin"]').click()
  await page.getByTestId("open-optimizer-config").click()
  await expect(modal.getByRole("heading", { name: "驱动盘优化条件", exact: true })).toBeVisible()
  await expect(modal.getByTestId("modal-objective-mode-priority")).toHaveAttribute("aria-checked", "true")
  await expect(modal.getByTestId("modal-objective-scope-note")).toHaveText("按局外面板比较，不计入局内增益")

  const robinStatSelect = modal.getByTestId("priority-row-0").locator("select").first()
  await expect(robinStatSelect).toHaveValue("hp")
  await expect(robinStatSelect).toContainText("局外生命值")
  await expect(robinStatSelect).toContainText("局外攻击力")
  await expect(modal.getByTestId("priority-dynamic-tag")).toHaveCount(0)
  await expectPriorityModalLayout(page, modal)
  await modal.getByRole("button", { name: "取消", exact: true }).click()
  await expect(modal).toHaveCount(0)
})

test("custom optimization priority survives reopening modal, saving unchanged, and reloading", async ({ page }) => {
  const modal = await openAgentOptimizer(page, "yaojiayin")
  const priorityModeBtn = modal.getByTestId("modal-objective-mode-priority")
  await expect(priorityModeBtn).toHaveAttribute("aria-checked", "true")
  await expect(modal.getByTestId("priority-dynamic-tag")).toBeVisible()

  const valueInput = modal.getByTestId("priority-row-0").locator('input[type="number"]')
  await expect(valueInput).toHaveValue("3429")
  await valueInput.fill("2100")
  await valueInput.blur()
  await expect(modal.getByTestId("priority-dynamic-tag")).toHaveCount(0)
  await modal.getByRole("button", { name: "保存配置", exact: true }).click()
  await expect(modal).toHaveCount(0)

  const summaryLine = page.getByTestId("optimizer-priority-summary-line")
  await expect(summaryLine).toContainText("2,100")
  await expect(summaryLine).toContainText("已自定义")

  // Reopen without making any edits and save again; custom value must not revert to dynamic target.
  await page.getByTestId("open-optimizer-config").click()
  await expect(modal.getByRole("heading", { name: "驱动盘优化条件", exact: true })).toBeVisible()
  await expect(valueInput).toHaveValue("2100")
  await expect(modal.getByTestId("priority-dynamic-tag")).toHaveCount(0)
  await modal.getByRole("button", { name: "保存配置", exact: true }).click()
  await expect(modal).toHaveCount(0)
  await expect(summaryLine).toContainText("2,100")
  await expect(summaryLine).toContainText("已自定义")

  // Reload page and confirm persistence on Yao Jiayin.
  await page.reload()
  await expect(page.getByTestId("agent-select-trigger")).toContainText("耀嘉音")
  await expect(summaryLine).toContainText("2,100")
  await expect(summaryLine).toContainText("已自定义")

  await page.getByTestId("open-optimizer-config").click()
  await expect(modal.getByRole("heading", { name: "驱动盘优化条件", exact: true })).toBeVisible()
  await expect(valueInput).toHaveValue("2100")
  await expect(modal.getByTestId("priority-dynamic-tag")).toHaveCount(0)
  await modal.getByRole("button", { name: "取消", exact: true }).click()
  await expect(modal).toHaveCount(0)
})

test("unresolved dynamic targets stay preserved without modal edits, block optimization & cache writes, and allow damage mode switch", async ({ page }) => {
  const yaoSevenDiscsStore = {
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "默认用户" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: [
      { id: "d1", ownerId: "default", setId: "zzz_wiki_1001", setName: "静听嘉音", partition: 1, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "hpFlat", value: 2200 }, subStats: [{ stat: "atkPct", value: 9 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "atkFlat", value: 38 }] },
      { id: "d2", ownerId: "default", setId: "zzz_wiki_1001", setName: "静听嘉音", partition: 2, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "atkFlat", value: 316 }, subStats: [{ stat: "atkPct", value: 9 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpPct", value: 3 }] },
      { id: "d3", ownerId: "default", setId: "zzz_wiki_1001", setName: "静听嘉音", partition: 3, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "defFlat", value: 184 }, subStats: [{ stat: "atkPct", value: 6 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "atkFlat", value: 38 }] },
      { id: "d4", ownerId: "default", setId: "zzz_wiki_1001", setName: "静听嘉音", partition: 4, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "atkPct", value: 30, mode: "pct" }, subStats: [{ stat: "atkFlat", value: 38 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }] },
      { id: "d5", ownerId: "default", setId: "swing_jazz", setName: "摇摆爵士", partition: 5, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "atkPct", value: 30, mode: "pct" }, subStats: [{ stat: "atkFlat", value: 38 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defPct", value: 4.8 }] },
      { id: "d6a", ownerId: "default", setId: "swing_jazz", setName: "摇摆爵士", partition: 6, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "energyRegen", value: 60, mode: "pct" }, subStats: [{ stat: "atkPct", value: 9 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "atkFlat", value: 19 }] },
      { id: "d6b", ownerId: "default", setId: "swing_jazz", setName: "摇摆爵士", partition: 6, rarity: "S", level: 15, maxLevel: 15, mainStat: { stat: "atkPct", value: 30, mode: "pct" }, subStats: [{ stat: "critRate", value: 7.2 }, { stat: "critDmg", value: 14.4 }, { stat: "atkFlat", value: 38 }, { stat: "hpFlat", value: 112 }] },
    ],
  }

  // Path A: deleted_mech loaded on Yaojiayin without touching modal must stay intact across reload and block optimization
  const deletedPriorities = [
    { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "deleted_mech" } },
    { type: "maximize", stat: "energyRegen" },
    { type: "output" },
  ]
  await page.addInitScript(({ storeData, priorities, defaultAppliedKey, defaultAppliedDoc }) => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined })
    if (sessionStorage.getItem("__e2e_unresolved_seeded")) return
    sessionStorage.setItem("__e2e_unresolved_seeded", "1")
    if (defaultAppliedDoc) {
      localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
    }
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify(storeData))
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({
      version: 2,
      currentOwnerId: "default",
      byOwner: { default: { currentAgentId: "yaojiayin", byAgent: {} } },
    }))
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      version: 4,
      currentAgentId: "yaojiayin",
      byAgent: {
        yaojiayin: {
          objectiveMode: "priority",
          objectiveModeSource: "manual",
          prioritiesSource: "manual",
          optimizationPriorities: priorities,
        },
      },
    }))
    localStorage.removeItem("zzz-calculator.webapp.optimizer-results.v1")
  }, {
    storeData: yaoSevenDiscsStore,
    priorities: deletedPriorities,
    defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY,
    defaultAppliedDoc: appliedDefaultAgentDocument(),
  })

  await page.goto("/")
  await expect(page.getByTestId("agent-select-trigger")).toContainText("耀嘉音")
  await expect(page.getByTestId("workbench-objective-mode-priority")).toHaveAttribute("aria-checked", "true")
  await expect(page.getByTestId("optimizer-priority-summary-line")).toContainText("动态目标已失效")
  await expect(page.getByTestId("optimizer-blocked-notice")).toContainText("动态优化目标已失效")
  await expect(page.getByTestId("start-optimization-btn")).toBeDisabled()

  // Reload without ever opening modal or clicking save: deleted_mech reference must still be preserved intact
  await page.reload()
  await expect(page.getByTestId("agent-select-trigger")).toContainText("耀嘉音")
  await expect(page.getByTestId("workbench-objective-mode-priority")).toHaveAttribute("aria-checked", "true")
  await expect(page.getByTestId("start-optimization-btn")).toBeDisabled()
  const persistedAfterReload = await page.evaluate(() =>
    JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1") || "{}"),
  )
  expect(persistedAfterReload.byAgent?.yaojiayin?.objectiveMode).toBe("priority")
  expect(persistedAfterReload.byAgent?.yaojiayin?.optimizationPriorities).toEqual(deletedPriorities)

  // Path B: stale effectId blocks modal save AND blocks Start Optimization after closing modal, with zero cache written;
  // switching explicitly to damage mode unlocks Start Optimization and runs cleanly.
  await page.evaluate(() => {
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({
      version: 4,
      currentAgentId: "yaojiayin",
      byAgent: {
        yaojiayin: {
          objectiveMode: "priority",
          objectiveModeSource: "manual",
          prioritiesSource: "manual",
          optimizationPriorities: [
            { type: "reach", stat: "atk", targetSource: { kind: "mechanismCap", mechanismId: "core_andante_atk", effectId: "stale_id" } },
            { type: "output" },
          ],
        },
      },
    }))
    localStorage.removeItem("zzz-calculator.webapp.optimizer-results.v1")
  })
  await page.reload()
  await expect(page.getByTestId("agent-select-trigger")).toContainText("耀嘉音")
  await expect(page.getByTestId("start-optimization-btn")).toBeDisabled()

  await page.getByTestId("open-optimizer-config").click()
  const modal = page.getByRole("dialog")
  await expect(modal.getByTestId("priority-unresolved-tag")).toHaveText("机制已失效")
  await expect(modal.getByRole("button", { name: "保存配置", exact: true })).toBeDisabled()
  await modal.getByRole("button", { name: "取消", exact: true }).click()
  await expect(modal).toHaveCount(0)

  await expect(page.getByTestId("start-optimization-btn")).toBeDisabled()
  const cacheBeforeSwitch = await page.evaluate(() => localStorage.getItem("zzz-calculator.webapp.optimizer-results.v1"))
  expect(cacheBeforeSwitch).toBeNull()

  // User actively switches to damage mode -> Start Optimization becomes enabled and runs cleanly
  await page.getByTestId("workbench-objective-mode-damage").click()
  await expect(page.getByTestId("workbench-objective-mode-damage")).toHaveAttribute("aria-checked", "true")
  await expect(page.getByTestId("start-optimization-btn")).toBeEnabled()
  await page.getByTestId("start-optimization-btn").click()
  const soloContinueBtn = page.getByRole("button", { name: /仍要继续|继续优化/ })
  if (await soloContinueBtn.waitFor({ state: "visible", timeout: 1500 }).then(() => true).catch(() => false)) {
    await soloContinueBtn.click()
  }
  await expect(page.getByTestId("optimizer-status-slot")).toHaveAttribute("data-status", "done", { timeout: 15000 })
})
