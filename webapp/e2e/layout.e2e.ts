import { expect, test, type Locator, type Page } from "@playwright/test"

const FIELD_SELECTOR = [
  "[data-layout-field]",
  ".maintenance-field",
  ".maintenance-switch-field",
].join(", ")

async function openApp(page: Page, pathname = "/") {
  await page.goto(pathname)
  await expect(page.locator("#app")).toBeVisible()
  await page.waitForLoadState("networkidle")
}

async function expectStableLayout(page: Page, surfaceName: string) {
  const surface = page.locator(`[data-layout-surface="${surfaceName}"]`).first()
  await expect(surface).toBeVisible()

  const issues = await surface.evaluate((root, fieldSelector) => {
    const tolerance = 2
    const messages: string[] = []
    const rootElement = root as HTMLElement
    const surfaceRect = rootElement.getBoundingClientRect()

    if (rootElement.scrollWidth > rootElement.clientWidth + tolerance) {
      messages.push(`surface ${rootElement.getAttribute("data-layout-surface")} overflows by ${rootElement.scrollWidth - rootElement.clientWidth}px`)
    }

    for (const element of rootElement.querySelectorAll<HTMLElement>(fieldSelector)) {
      const fieldRect = element.getBoundingClientRect()
      if (fieldRect.width === 0 || fieldRect.height === 0) continue

      const owner = element.closest<HTMLElement>("[data-layout-surface]") ?? rootElement
      const ownerRect = owner.getBoundingClientRect()
      const fieldName = element.getAttribute("data-layout-field")
        || element.querySelector(":scope > .metric-title, :scope > dt, :scope > span")?.textContent?.trim()
        || element.className

      if (fieldRect.left < ownerRect.left - tolerance || fieldRect.right > ownerRect.right + tolerance) {
        messages.push(`field ${fieldName} escapes ${owner.getAttribute("data-layout-surface")}`)
      }

      const label = element.querySelector<HTMLElement>(":scope > .metric-title, :scope > dt, :scope > span")
      if (label && (label.scrollWidth > label.clientWidth + tolerance || label.scrollHeight > label.clientHeight + tolerance)) {
        messages.push(`label ${label.textContent?.trim()} is clipped`)
      }

      const control = element.matches(".n-input, .n-input-number, .n-select")
        ? element
        : element.querySelector<HTMLElement>(".n-input, .n-input-number, .n-select")
      if (control) {
        const controlRect = control.getBoundingClientRect()
        if (controlRect.left < fieldRect.left - tolerance || controlRect.right > fieldRect.right + tolerance) {
          messages.push(`control in ${fieldName} escapes its field`)
        }
      }
    }

    if (surfaceRect.left < -tolerance || surfaceRect.right > window.innerWidth + tolerance) {
      messages.push(`surface ${rootElement.getAttribute("data-layout-surface")} escapes the viewport`)
    }

    return messages
  }, FIELD_SELECTOR)

  const documentOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  if (documentOverflow > 2) issues.push(`document overflows by ${documentOverflow}px`)
  expect(issues, issues.join("\n")).toEqual([])
}

async function chooseNaiveOption(page: Page, label: string, option: string) {
  await page.getByLabel(label).click()
  await page.locator(".n-base-select-option").filter({ hasText: option }).last().click()
}

async function chooseWorkbenchAgent(page: Page, option: string) {
  const select = page.locator(".agent-select")
  await select.locator(".n-base-selection").click()
  await select.locator("input").fill(option)
  await select.locator("input").press("ArrowDown")
  await select.locator("input").press("Enter")
}

async function expectProminentConfigButton(
  page: Page,
  testId: string,
  label: string,
  density: "standard" | "compact" = "standard",
) {
  const button = page.getByTestId(testId)
  await expect(button).toBeVisible()
  await expect(button).toHaveText(label)

  const appearance = await button.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return {
      width: rect.width,
      height: rect.height,
      backgroundColor: style.backgroundColor,
      backgroundImage: style.backgroundImage,
      fontWeight: Number(style.fontWeight),
      borderColor: style.borderColor,
      borderWidth: Number.parseFloat(style.borderWidth),
    }
  })

  expect(appearance.width).toBeGreaterThanOrEqual(density === "compact" ? 96 : 116)
  expect(appearance.height).toBeGreaterThanOrEqual(density === "compact" ? 34 : 40)
  expect(
    appearance.backgroundColor !== "rgba(0, 0, 0, 0)" || appearance.backgroundImage !== "none",
  ).toBe(true)
  expect(appearance.fontWeight).toBeGreaterThanOrEqual(700)
  expect(appearance.borderWidth).toBeGreaterThanOrEqual(density === "compact" ? 1 : 2)
  expect(appearance.borderColor).not.toBe(appearance.backgroundColor)

  await button.focus()
  await expect(button).toBeFocused()
  const focusAppearance = await button.evaluate(element => {
    const style = getComputedStyle(element)
    return {
      focusVisible: element.matches(":focus-visible"),
      outlineWidth: Number.parseFloat(style.outlineWidth),
      outlineOffset: Number.parseFloat(style.outlineOffset),
    }
  })
  expect(focusAppearance.focusVisible).toBe(true)
  expect(focusAppearance.outlineWidth).toBeGreaterThanOrEqual(3)
  expect(focusAppearance.outlineOffset).toBeGreaterThanOrEqual(2)
}

async function readActionButtonAppearance(page: Page, testId: string) {
  return page.getByTestId(testId).evaluate(element => {
    const style = getComputedStyle(element)
    return {
      backgroundImage: style.backgroundImage,
      borderColor: style.borderColor,
      borderWidth: Number.parseFloat(style.borderWidth),
      borderRadius: style.borderRadius,
      color: style.color,
      fontWeight: Number(style.fontWeight),
    }
  })
}

async function expectNoBorderOverlay(page: Page, button: Locator, label: string) {
  // naive-ui paints its own border overlay inside a button; a visible bordered
  // child means that overlay leaked past the button's own border.
  const readVisibleBorderedDescendants = () =>
    button.evaluate(element =>
      [...element.querySelectorAll("*")]
        .filter(child => {
          const style = getComputedStyle(child)
          return style.display !== "none" && Number.parseFloat(style.borderTopWidth) > 0
        })
        .map(child => `${child.getAttribute("class")} -> ${getComputedStyle(child).borderTopColor}`),
    )

  expect(await readVisibleBorderedDescendants(), `${label} at rest`).toEqual([])
  await button.hover()
  expect(await readVisibleBorderedDescendants(), `${label} on hover`).toEqual([])
  await page.mouse.move(0, 0)
  await button.focus()
  expect(await readVisibleBorderedDescendants(), `${label} on focus`).toEqual([])
}

test("right workbench column keeps panel, summary, and white box in order", async ({ page }) => {
  await openApp(page)

  const rightColumn = page.locator(".workbench-right-sticky")
  const panel = rightColumn.locator(".damage-panel-card")
  const summary = rightColumn.locator(".workbench-summary-section")
  const whiteBox = rightColumn.locator(".workbench-whitebox-section")

  await expect(panel).toBeVisible()
  await expect(summary).toBeVisible()
  await expect(whiteBox).toBeVisible()

  const [columnBox, panelBox, summaryBox, whiteBoxBox] = await Promise.all([
    rightColumn.boundingBox(),
    panel.boundingBox(),
    summary.boundingBox(),
    whiteBox.boundingBox(),
  ])

  expect(columnBox).not.toBeNull()
  expect(panelBox).not.toBeNull()
  expect(summaryBox).not.toBeNull()
  expect(whiteBoxBox).not.toBeNull()
  expect(summaryBox!.y).toBeGreaterThanOrEqual(panelBox!.y + panelBox!.height)
  expect(whiteBoxBox!.y).toBeGreaterThanOrEqual(summaryBox!.y + summaryBox!.height)
  await expect(summary).toHaveCSS("border-top-width", "1px")
  await expect(whiteBox).toHaveCSS("border-top-width", "1px")

  for (const sectionBox of [panelBox!, summaryBox!, whiteBoxBox!]) {
    expect(sectionBox.x).toBeGreaterThanOrEqual(columnBox!.x - 1)
    expect(sectionBox.x + sectionBox.width).toBeLessThanOrEqual(columnBox!.x + columnBox!.width + 1)
  }

  await expectStableLayout(page, "damage-whitebox")
})

test("damage white box shows row sources on expand and opens flat details modal without overflow", async ({ page }) => {
  await openApp(page)

  const summary = page.locator(".workbench-summary-section")
  const whiteBox = page.locator(".workbench-whitebox-section")
  await expect(summary).toContainText("当前总伤害")
  await expect(summary).not.toContainText("即时刷新")
  await expect(whiteBox).not.toContainText("随当前驱动盘方案实时刷新")
  await expect(whiteBox.locator(".panel-header button")).toHaveCount(0)

  const firstRowHead = whiteBox.locator(".damage-whitebox-row.is-expandable .damage-whitebox-row-head").first()
  await firstRowHead.click()
  const inlineSourceTrigger = whiteBox.locator(".damage-whitebox-row.is-expanded [data-testid='damage-source-trigger']").first()
  await expect(inlineSourceTrigger).toBeVisible()
  await inlineSourceTrigger.click()
  const popover = page.locator(".damage-source-popover").first()
  await expect(popover).toBeVisible()
  const popoverOverflow = await popover.evaluate(el => el.scrollWidth - el.clientWidth)
  expect(popoverOverflow).toBeLessThanOrEqual(1)
  await expectStableLayout(page, "damage-whitebox")

  // Real second click on the trigger must close the popover instead of reopening it.
  await inlineSourceTrigger.click()
  await expect(inlineSourceTrigger).toHaveAttribute("aria-expanded", "false")

  await whiteBox.getByTestId("whitebox-open-details").click()
  const detailsSurface = page.locator('[data-layout-surface="damage-details"]')
  await expect(detailsSurface).toBeVisible()
  await expect(detailsSurface.locator(".damage-detail-row").first()).toBeVisible()
  await expectStableLayout(page, "damage-details")

  const modalSourceTrigger = detailsSurface.locator("[data-testid='damage-source-trigger']").first()
  await expect(modalSourceTrigger).toBeVisible()
  await modalSourceTrigger.click()
  const modalPopover = page.locator(".damage-source-popover").last()
  await expect(modalPopover).toBeVisible()
  const modalPopoverOverflow = await modalPopover.evaluate(el => el.scrollWidth - el.clientWidth)
  expect(modalPopoverOverflow).toBeLessThanOrEqual(1)
  await expectStableLayout(page, "damage-details")

  // Escape closes only the source popover while keeping the details modal open.
  await page.keyboard.press("Escape")
  await expect(modalSourceTrigger).toHaveAttribute("aria-expanded", "false")
  await expect(detailsSurface).toBeVisible()
})

test("event management keeps disorder labels and controls visible", async ({ page }) => {
  await openApp(page)
  await expectProminentConfigButton(page, "open-calculation-config", "编辑事件", "compact")
  await page.getByTestId("open-calculation-config").click()
  await chooseNaiveOption(page, "计算方式", "自定义")
  await page.getByRole("button", { name: "添加异常事件", exact: true }).click()
  await page.getByTestId("anomaly-settlement-selector").getByText("紊乱结算", { exact: true }).click()

  const elapsedField = page.locator('[data-layout-field="elapsed-seconds"]')
  await expect(elapsedField).toBeVisible()
  await expect(elapsedField.locator(".metric-title")).toHaveText("已流逝秒数")
  await expect(elapsedField.locator(".n-input-number")).toBeVisible()
  await expectStableLayout(page, "calculation-config")

  await elapsedField.locator(".metric-title").evaluate(element => {
    element.textContent = "用于验证完整显示的超长中文字段名称"
  })
  await expectStableLayout(page, "calculation-config")
})

test("calculation summary keeps all events collapsed behind an inline toggle", async ({ page }) => {
  await openApp(page)
  await chooseWorkbenchAgent(page, "星见雅")

  const summary = page.locator('[data-layout-surface="calculation-summary"]')
  const eventTags = summary.locator(".calculation-event-summary-tags .calculation-event-row")
  const toggle = page.getByTestId("calculation-event-summary-toggle")
  const heading = summary.locator(".calculation-event-summary-heading")
  const modeLabel = summary.locator("dt").first()
  const eventSummaryLabel = summary.locator(".calculation-event-summary-heading .metric-title")
  const sectionHeader = summary.locator("xpath=preceding-sibling::*[1]")

  const labelStyle = async (locator: typeof modeLabel) => locator.evaluate(element => {
    const style = getComputedStyle(element)
    return {
      color: style.color,
      fontFamily: style.fontFamily,
      fontSize: style.fontSize,
      fontWeight: style.fontWeight,
      lineHeight: style.lineHeight,
    }
  })
  // 开关在“事件摘要”这一行、事件列表之前；展开后位置不变，不用滚到底部再收起
  const expectToggleInHeading = async () => {
    const [toggleBox, headingBox] = await Promise.all([toggle.boundingBox(), heading.boundingBox()])
    expect(toggleBox).not.toBeNull()
    expect(headingBox).not.toBeNull()
    expect(toggleBox!.y).toBeGreaterThanOrEqual(headingBox!.y - 4)
    expect(toggleBox!.y + toggleBox!.height).toBeLessThanOrEqual(headingBox!.y + headingBox!.height + 4)
    if (await eventTags.count()) {
      const firstEventBox = await eventTags.first().boundingBox()
      expect(toggleBox!.y + toggleBox!.height).toBeLessThanOrEqual(firstEventBox!.y + 4)
    }
    // 返回相对标题行的位置：点击后页面可能滚动，比较绝对坐标没有意义
    return { x: toggleBox!.x - headingBox!.x, y: toggleBox!.y - headingBox!.y }
  }

  await expect(summary).toContainText("事件摘要")
  // 默认全部收起，只显示“N 项”
  await expect(toggle).toHaveText("展开")
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await expect(toggle).toHaveCSS("font-size", "14px")
  await expect(eventTags).toHaveCount(0)
  await expect(heading).toContainText("8 项")
  await expect(eventSummaryLabel).toHaveText("事件摘要")
  expect(await labelStyle(eventSummaryLabel)).toEqual(await labelStyle(modeLabel))
  const collapsedToggleBox = await expectToggleInHeading()

  const [headerBox, modeLabelBox] = await Promise.all([
    sectionHeader.boundingBox(),
    modeLabel.boundingBox(),
  ])
  expect(headerBox).not.toBeNull()
  expect(modeLabelBox).not.toBeNull()
  const contentStartGap = modeLabelBox!.y - (headerBox!.y + headerBox!.height)
  expect(contentStartGap).toBeGreaterThanOrEqual(0)
  expect(contentStartGap).toBeLessThanOrEqual(10)
  await expectStableLayout(page, "calculation-summary")

  await toggle.click()
  await expect(toggle).toHaveText("收起")
  await expect(toggle).toHaveAttribute("aria-expanded", "true")
  await expect(eventTags).toHaveCount(8)
  const expandedToggleBox = await expectToggleInHeading()
  expect(Math.abs(expandedToggleBox.y - collapsedToggleBox.y)).toBeLessThanOrEqual(1)
  await expectStableLayout(page, "calculation-summary")

  await toggle.click()
  await expect(toggle).toHaveText("展开")
  await expect(toggle).toHaveAttribute("aria-expanded", "false")
  await expect(eventTags).toHaveCount(0)

  // 耀变角色的事件摘要同样默认收起
  await chooseWorkbenchAgent(page, "蕾米埃尔·丹")
  await expect(page.getByTestId("calculation-event-summary-toggle")).toHaveText("展开")
  await expectStableLayout(page, "calculation-summary")
})

test("Dan team score parameters stay synchronized inside and outside calculation settings", async ({ page }) => {
  test.slow()
  await openApp(page)
  await chooseWorkbenchAgent(page, "蕾米埃尔·丹")

  const summary = page.locator('[data-layout-surface="calculation-summary"]')
  const teammateAttack = summary.getByTestId("luminescence-teammate-attack").locator("input")
  const damageShare = summary.getByTestId("luminescence-damage-share").locator("input")
  const currentScore = page.locator(".summary-value").first()

  await expect(summary).toContainText("队伍评分参数")
  await expect(summary).toContainText("事件 1 项")
  await expect(summary).toContainText("队伍异常评分")
  await expect(summary.locator("dt")).toHaveText(["模式"])
  await expect(teammateAttack).toHaveValue("2800")
  await expect(damageShare).toHaveValue("50")
  await expectStableLayout(page, "calculation-summary")

  const initialScore = await currentScore.innerText()
  await teammateAttack.fill("3200")
  await teammateAttack.press("Tab")
  await expect(teammateAttack).toHaveValue("3200")
  await expect.poll(() => currentScore.innerText()).not.toBe(initialScore)

  await damageShare.fill("62.5")
  await damageShare.press("Tab")
  await expect(damageShare).toHaveValue("62.5")

  await page.getByTestId("open-calculation-config").click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByTestId("luminescence-teammate-attack").locator("input")).toHaveValue("3200")
  await expect(dialog.getByTestId("luminescence-damage-share").locator("input")).toHaveValue("62.5")
  await dialog.getByTestId("luminescence-damage-share").locator("input").fill("45")
  await dialog.getByRole("button", { name: "保存配置", exact: true }).click()
  await expect(damageShare).toHaveValue("45")

  await page.getByTestId("open-calculation-config").click()
  await page.getByRole("dialog").getByTestId("luminescence-damage-share").locator("input").fill("70")
  await page.getByRole("dialog").getByRole("button", { name: "取消", exact: true }).click()
  await expect(damageShare).toHaveValue("45")

  await chooseWorkbenchAgent(page, "叶瞬光")
  await expect(page.locator('[data-layout-surface="calculation-summary"]')).not.toContainText("队伍评分参数")
  await chooseWorkbenchAgent(page, "蕾米埃尔·丹")
  await expect(summary.getByTestId("luminescence-teammate-attack").locator("input")).toHaveValue("3200")
  await expect(summary.getByTestId("luminescence-damage-share").locator("input")).toHaveValue("45")

  await page.reload()
  await expect(summary.getByTestId("luminescence-teammate-attack").locator("input")).toHaveValue("3200")
  await expect(summary.getByTestId("luminescence-damage-share").locator("input")).toHaveValue("45")

  await summary.getByTestId("luminescence-teammate-attack").locator("input").fill("")
  await summary.getByTestId("luminescence-teammate-attack").locator("input").press("Tab")
  await expect(summary).toContainText("参数无效")
  await expect(page.getByRole("button", { name: "开始优化", exact: true })).toBeDisabled()
  await expectStableLayout(page, "calculation-summary")
})

test("optimizer and buff configuration use protected field layouts", async ({ page }) => {
  await openApp(page)
  await expectProminentConfigButton(page, "open-optimizer-config", "计算配置")
  await expectProminentConfigButton(page, "open-buff-picker", "选择 Buff", "compact")

  const buffActionAppearance = await readActionButtonAppearance(page, "open-buff-picker")
  expect(buffActionAppearance.backgroundImage).toContain("linear-gradient")
  expect(await readActionButtonAppearance(page, "open-optimizer-config")).toEqual(buffActionAppearance)
  expect(await readActionButtonAppearance(page, "open-calculation-config")).toEqual(buffActionAppearance)

  const optimizerStart = page.getByRole("button", { name: "开始优化", exact: true })
  await expect(optimizerStart).toBeVisible()
  await expect(optimizerStart).toHaveClass(/optimizer-action-button--start/)
  const startAppearance = await optimizerStart.evaluate(element => {
    const rect = element.getBoundingClientRect()
    const style = getComputedStyle(element)
    return {
      width: rect.width,
      height: rect.height,
      backgroundImage: style.backgroundImage,
      borderColor: style.borderColor,
      borderWidth: Number.parseFloat(style.borderWidth),
      fontWeight: Number(style.fontWeight),
    }
  })
  expect(startAppearance.width).toBeGreaterThanOrEqual(116)
  expect(startAppearance.height).toBeGreaterThanOrEqual(40)
  expect(startAppearance.backgroundImage).toContain("linear-gradient")
  expect(startAppearance.backgroundImage).toContain("rgb(15, 159, 110)")
  expect(startAppearance.backgroundImage).toContain("rgb(8, 122, 85)")
  expect(startAppearance.borderColor).toBe("rgb(6, 104, 71)")
  expect(startAppearance.borderWidth).toBeGreaterThanOrEqual(2)
  expect(startAppearance.fontWeight).toBeGreaterThanOrEqual(800)

  await optimizerStart.focus()
  await expect(optimizerStart).toBeFocused()
  await expect(optimizerStart).toHaveCSS("outline-width", "3px")
  await expect(optimizerStart).toHaveCSS("outline-offset", "3px")

  const configurationAppearance = await page.getByTestId("open-optimizer-config").evaluate(element => {
    const style = getComputedStyle(element)
    return { backgroundImage: style.backgroundImage, borderColor: style.borderColor }
  })
  expect(configurationAppearance.backgroundImage).not.toContain("rgb(15, 159, 110)")
  expect(configurationAppearance.borderColor).not.toBe(startAppearance.borderColor)

  await page.emulateMedia({ reducedMotion: "reduce" })
  await optimizerStart.hover()
  const reducedMotionAppearance = await optimizerStart.evaluate(element => {
    const style = getComputedStyle(element)
    const sweepStyle = getComputedStyle(element, "::after")
    return {
      transitionDuration: style.transitionDuration,
      transform: style.transform,
      sweepOpacity: sweepStyle.opacity,
      sweepTransform: sweepStyle.transform,
      sweepTransitionDuration: sweepStyle.transitionDuration,
    }
  })
  expect(reducedMotionAppearance.transitionDuration.split(",").every(value => value.trim() === "0s")).toBe(true)
  expect(reducedMotionAppearance.transform).toBe("none")
  expect(reducedMotionAppearance.sweepOpacity).toBe("0")
  expect(reducedMotionAppearance.sweepTransform).toBe("none")
  expect(reducedMotionAppearance.sweepTransitionDuration.split(",").every(value => value.trim() === "0s")).toBe(true)
  await page.emulateMedia({ reducedMotion: "no-preference" })

  await expectNoBorderOverlay(page, optimizerStart, "开始优化")
  await expectNoBorderOverlay(page, page.getByTestId("open-optimizer-config"), "计算配置")
  await expectNoBorderOverlay(page, page.getByTestId("open-buff-picker"), "选择 Buff")
  await expectNoBorderOverlay(page, page.getByTestId("open-calculation-config"), "编辑事件")

  await expectStableLayout(page, "workbench")

  const optimizerSection = page.locator(".optimizer-constraint-panel")
  const driveDiscSection = page.locator(".drive-disc-workbench-panel")
  const saveLoadoutActions = page.getByRole("button", { name: "存为套装", exact: true })

  await expect(optimizerSection.locator(".optimizer-progress-card")).toHaveCount(0)
  await expect(optimizerSection).not.toContainText(/内核|真实评分|剪枝|上界|自动套装|4\+2 计划|4\+2 组合|六件计划|六件组合/)
  await expect(saveLoadoutActions).toHaveCount(1)
  await expect(driveDiscSection.getByRole("button", { name: "存为套装", exact: true })).toHaveCount(1)

  await page.getByTestId("open-optimizer-config").click()
  await expectStableLayout(page, "optimizer-config")
  await page.getByRole("button", { name: "取消", exact: true }).click()

  await page.getByTestId("open-buff-picker").click()
  await page.locator(".n-tabs-tab").filter({ hasText: "自定义 Buff" }).click()
  await expectStableLayout(page, "custom-buff-effect")

  for (const tab of ["自身 Buff", "自身音擎 Buff", "队友 Buff", "队友音擎 Buff", "队友驱动盘 Buff", "场地 Buff", "Boss Buff"]) {
    await page.locator(".n-tabs-tab").filter({ hasText: tab }).click()
    // 未选中的 Buff 默认收起，参数区要展开后才渲染
    const collapsed = page.locator('.buff-expand-toggle[aria-expanded="false"]')
    for (let index = await collapsed.count(); index > 0; index -= 1) await collapsed.first().click()
    if (await page.locator('[data-layout-surface="buff-runtime"]').count()) break
  }
  expect(await page.locator('[data-layout-surface="buff-runtime"]').count()).toBeGreaterThan(0)
  await expect(page.locator('[data-layout-surface="buff-runtime"]').first()).toBeVisible()
  await expectStableLayout(page, "buff-picker")
})

test("drive-disc editor and analysis stay inside their modal surfaces", async ({ page }) => {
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

  await openApp(page, "/discs")
  const mainStatFilter = page.getByLabel("主词条筛选", { exact: true })
  await expect(mainStatFilter.getByText("请选择主词条", { exact: true })).toBeVisible()
  await chooseNaiveOption(page, "主词条筛选", "生命值")
  await expect(mainStatFilter).toContainText("生命值")
  await page.getByTestId("clear-drive-disc-filters").click()
  await expect(mainStatFilter.getByText("请选择主词条", { exact: true })).toBeVisible()
  await page.getByTestId("open-drive-disc-editor").click()
  const attributePrompts = page.getByText("选择属性", { exact: true })
  await expect(attributePrompts).toHaveCount(4)
  await expect(attributePrompts.first()).toBeVisible()
  await chooseNaiveOption(page, "副词条 1 类型", "暴击率")
  await expect(attributePrompts).toHaveCount(3)
  await expectStableLayout(page, "drive-disc-editor")
  await page.getByRole("button", { name: "取消", exact: true }).click()

  await openApp(page)
  await page.locator(".disc-slot-card").filter({ hasText: "1号位" }).first().click()
  const setSelect = page.locator(".manual-disc-set-select")
  await expect(setSelect.getByText("请选择套装", { exact: true })).toBeVisible()
  await setSelect.click()
  const setOption = page.locator(".n-base-select-option:visible").filter({ hasText: "啄木鸟电音" })
  await setOption.click()
  await expect(setSelect).toContainText("啄木鸟电音")
  await setOption.click()
  await page.getByText("只显示当前号位的已有驱动盘", { exact: true }).click()
  await expect(setSelect.getByText("请选择套装", { exact: true })).toBeVisible()
  await expectStableLayout(page, "manual-drive-disc-picker")
  const search = page.getByPlaceholder("套装、属性、序号")
  await search.fill("zzzz9999")
  const noMatches = page.getByText("没有符合条件的驱动盘", { exact: true })
  await expect(noMatches).toBeInViewport({ ratio: 1 })
  const clearFilters = page.getByRole("button", { name: "清除筛选", exact: true })
  await expect(clearFilters).toBeInViewport({ ratio: 1 })
  await clearFilters.click()
  await expect(search).toHaveValue("")
  await page.locator(".manual-disc-option").first().click()
  await page.getByTestId("open-drive-disc-analysis").click()
  await expectStableLayout(page, "drive-disc-analysis")
  await page.keyboard.press("Escape")
  await page.locator('.disc-slot-card[data-slot="2"]').first().click()
  await expect(page.getByText("仓库中暂无该号位的驱动盘", { exact: true })).toBeInViewport({ ratio: 1 })
  const warehouse = page.getByRole("link", { name: "前往驱动盘仓库", exact: true })
  await expect(warehouse).toBeInViewport({ ratio: 1 })
  await warehouse.click()
  await expect(page).toHaveURL(/\/discs$/)
})

test("maintenance forms reflow within the editor container", async ({ page }) => {
  await openApp(page, "/maintenance")
  await expect(page.locator(".maintenance-field").first()).toBeVisible()
  await expectStableLayout(page, "maintenance-editor")
})

test("administrator default-loop events remain reachable inside the modal", async ({ page }) => {
  const browserErrors: string[] = []
  page.on("console", message => {
    if (message.type() === "error") browserErrors.push(message.text())
  })
  page.on("pageerror", error => browserErrors.push(error.message))

  await openApp(page, "/maintenance")
  await page.locator(".record-option").filter({ hasText: "仪玄" }).click()
  await page.getByRole("button", { name: "管理默认循环" }).click()
  await page.locator(".default-loop-tabs .n-tabs-tab").filter({ hasText: /^6 影$/ }).click()

  const surface = page.locator('[data-layout-surface="default-calculation-config"]')
  const sidebar = surface.locator(".calculation-master-sidebar")
  const eventList = surface.locator(".calculation-event-list")
  const eventItems = eventList.locator(".calculation-event-list-item")
  const lastEvent = eventItems.last()
  const editorPanel = surface.locator(".calculation-master-editor-panel")
  const footer = page.locator(".default-loop-footer")

  await expect(eventItems).toHaveCount(6)
  await expectStableLayout(page, "default-calculation-config")
  await expect(footer).toBeVisible()

  const viewportWidth = page.viewportSize()?.width ?? 0
  const scrollRegion = viewportWidth <= 600 ? eventList : sidebar
  const scrollMetrics = await scrollRegion.evaluate(element => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
  }))
  expect(scrollMetrics.scrollHeight).toBeGreaterThan(scrollMetrics.clientHeight)

  await scrollRegion.evaluate(element => { element.scrollTop = element.scrollHeight })
  const lastEventIsVisible = await lastEvent.evaluate((element, regionSelector) => {
    const region = element.closest(regionSelector)!
    const regionRect = region.getBoundingClientRect()
    const eventRect = element.getBoundingClientRect()
    return eventRect.top >= regionRect.top - 1 && eventRect.bottom <= regionRect.bottom + 1
  }, viewportWidth <= 600 ? ".calculation-event-list" : ".calculation-master-sidebar")
  expect(lastEventIsVisible).toBe(true)
  if (viewportWidth > 600) {
    await expect(sidebar.getByRole("button", { name: "添加技能（贯穿）", exact: true })).toBeInViewport({ ratio: 1 })
    const listMetrics = await eventList.evaluate(element => ({ clientHeight: element.clientHeight, scrollHeight: element.scrollHeight }))
    expect(listMetrics.scrollHeight).toBeLessThanOrEqual(listMetrics.clientHeight + 1)
  }

  const expectedTitle = (await lastEvent.locator("strong").innerText()).trim()
  await lastEvent.locator(".calculation-event-select").click()
  await expect(lastEvent).toHaveClass(/active/)
  await expect(editorPanel.locator("h4")).toHaveText(expectedTitle)

  const surfaceMetrics = await surface.evaluate(element => ({
    clientHeight: element.clientHeight,
    scrollHeight: element.scrollHeight,
    scrollTop: element.scrollTop,
  }))

  if (viewportWidth <= 600) {
    expect(surfaceMetrics.scrollHeight).toBeGreaterThan(surfaceMetrics.clientHeight)
    await surface.evaluate(element => { element.scrollTop = element.scrollHeight })
    const detailIsReachable = await editorPanel.evaluate(element => {
      const surface = element.closest<HTMLElement>('[data-layout-surface="default-calculation-config"]')!
      const surfaceRect = surface.getBoundingClientRect()
      const detailRect = element.getBoundingClientRect()
      return detailRect.bottom > surfaceRect.top && detailRect.top < surfaceRect.bottom
    })
    expect(detailIsReachable).toBe(true)
  } else {
    expect(surfaceMetrics.scrollHeight).toBeLessThanOrEqual(surfaceMetrics.clientHeight + 1)
    expect(surfaceMetrics.scrollTop).toBe(0)
    await expect(footer).toBeVisible()
  }

  expect(browserErrors).toEqual([])
})

test("inventory filter chips keep long queries inside the page at narrow width", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 844 })
  await page.goto("/discs")
  await expect(page.locator("#app")).toBeVisible()
  await page.waitForLoadState("networkidle")
  await page.getByPlaceholder("搜索套装、主词条或 ID").fill("a".repeat(40))
  await expect(page.locator(".active-filter-chip")).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})

test("packet-capture dual-mode UI and GameImportModal stay free of overflow across viewports and themes", async ({ page }) => {
  await page.route("**/api/app-config", async route => {
    const response = await route.fetch()
    const payload = await response.json()
    await route.fulfill({
      response,
      json: {
        ...payload,
        enkaImportEnabled: true,
        packetCaptureUiEnabled: true,
      },
    })
  })

  await page.goto("/discs")
  await expect(page.locator("#app")).toBeVisible()
  await page.waitForLoadState("networkidle")

  await expect(page.getByTestId("open-game-import-btn")).toBeVisible()
  await expect(page.getByTestId("packet-capture-empty-state")).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)

  // Open unified dual-mode modal and check both tabs in light & dark themes
  await page.getByTestId("open-game-import-btn").click()
  const modalSurface = page.locator('[data-layout-surface="game-import-modal"]')
  await expect(modalSurface).toBeVisible()
  await expect(page.getByTestId("tab-packet-capture")).toBeVisible()
  await expect(page.getByTestId("tab-ocr-scan")).toBeVisible()

  for (const theme of ["light", "dark"] as const) {
    await page.evaluate(nextTheme => document.documentElement.setAttribute("data-theme", nextTheme), theme)
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
    await expect.poll(() => modalSurface.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)

    await page.getByTestId("tab-ocr-scan").click()
    await expect(page.getByTestId("panel-ocr-scan")).toBeVisible()
    await expect.poll(() => modalSurface.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)

    await page.getByTestId("tab-packet-capture").click()
    await expect(page.getByTestId("panel-packet-capture")).toBeVisible()
  }

  // Narrow 320px check on /discs modal and /import banner
  await page.setViewportSize({ width: 320, height: 844 })
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  await expect.poll(() => modalSurface.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1)

  await page.goto("/import")
  await expect(page.getByTestId("import-packet-capture-banner")).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})
