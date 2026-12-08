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

  expect(appearance.width).toBeGreaterThanOrEqual(88)
  expect(appearance.height).toBeGreaterThanOrEqual(density === "compact" ? 32 : 34)
  expect(appearance.backgroundColor).not.toBe("rgba(0, 0, 0, 0)")
  expect(appearance.fontWeight).toBeGreaterThanOrEqual(700)
  expect(appearance.borderWidth).toBeGreaterThanOrEqual(1)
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
      backgroundColor: style.backgroundColor,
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

test("workbench keeps the result first, then panel and white box", async ({ page }) => {
  await openApp(page)

  const viewport = page.viewportSize()!
  const panel = page.locator(".damage-panel-card")
  const summary = page.locator(".workbench-summary-section")
  const whiteBox = page.locator(".workbench-whitebox-section")

  await expect(panel).toBeVisible()
  await expect(summary).toBeVisible()
  await expect(whiteBox).toBeVisible()

  const [panelBox, summaryBox, whiteBoxBox] = await Promise.all([
    panel.boundingBox(),
    summary.boundingBox(),
    whiteBox.boundingBox(),
  ])
  expect(panelBox).not.toBeNull()
  expect(summaryBox).not.toBeNull()
  expect(whiteBoxBox).not.toBeNull()

  if (viewport.width > 1280) {
    // 宽屏：三栏等高、各自吸顶并独立滚动，右栏内依次是结果、面板、白盒。
    const rightColumn = page.locator(".workbench-right-sticky")
    const columnBox = await rightColumn.boundingBox()
    expect(columnBox).not.toBeNull()
    expect(panelBox!.y).toBeGreaterThanOrEqual(summaryBox!.y + summaryBox!.height - 1)
    expect(whiteBoxBox!.y).toBeGreaterThanOrEqual(panelBox!.y + panelBox!.height)
    await expect(whiteBox).toHaveCSS("border-top-width", "1px")
    for (const sectionBox of [panelBox!, summaryBox!, whiteBoxBox!]) {
      expect(sectionBox.x).toBeGreaterThanOrEqual(columnBox!.x - 1)
      expect(sectionBox.x + sectionBox.width).toBeLessThanOrEqual(columnBox!.x + columnBox!.width + 1)
    }
    const columnMetrics = await Promise.all([".workbench-left", ".workbench-center", ".workbench-right-sticky"].map(async column => ({
      column,
      metrics: await page.locator(column).evaluate(element => ({
        position: getComputedStyle(element).position,
        overflowY: getComputedStyle(element).overflowY,
        height: element.getBoundingClientRect().height,
        bottom: element.getBoundingClientRect().bottom,
      })),
    })))
    const expectedHeight = columnMetrics[0].metrics.height
    for (const { column, metrics } of columnMetrics) {
      expect(metrics.position, column).toBe("sticky")
      expect(metrics.overflowY, column).toBe("auto")
      expect(metrics.height, column).toBeCloseTo(expectedHeight, 0)
      expect(metrics.bottom, column).toBeCloseTo(columnMetrics[0].metrics.bottom, 0)
    }
    expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(viewport.height + 1)
    for (const column of [".workbench-left", ".workbench-center", ".workbench-right-sticky"]) {
      const metrics = await page.locator(column).evaluate(element => ({
        position: getComputedStyle(element).position,
        height: element.getBoundingClientRect().height,
      }))
      expect(metrics.position, column).toBe("sticky")
      expect(metrics.height, column).toBeLessThanOrEqual(viewport.height)
    }
  } else {
    // 窄屏：结果条在全部配置之前，面板和白盒在驱动盘之后。
    const [agentBox, driveDiscBox] = await Promise.all([
      page.locator(".workbench-agent-section").boundingBox(),
      page.locator(".drive-disc-workbench-panel").boundingBox(),
    ])
    expect(agentBox).not.toBeNull()
    expect(driveDiscBox).not.toBeNull()
    expect(agentBox!.y).toBeGreaterThanOrEqual(summaryBox!.y + summaryBox!.height)
    expect(panelBox!.y).toBeGreaterThanOrEqual(driveDiscBox!.y + driveDiscBox!.height)
    if (viewport.width <= 980) {
      // 单栏：驱动盘排在角色等配置之前，面板与白盒在配置之后。
      expect(driveDiscBox!.y).toBeGreaterThanOrEqual(summaryBox!.y + summaryBox!.height)
      expect(agentBox!.y).toBeGreaterThanOrEqual(driveDiscBox!.y + driveDiscBox!.height)
      expect(panelBox!.y).toBeGreaterThanOrEqual(agentBox!.y + agentBox!.height)
    }
  }

  // 顶栏账号按钮保持单行，名字过长时省略。
  const accountChip = await page.getByTestId("account-switcher").boundingBox()
  expect(accountChip!.height).toBeLessThanOrEqual(32)

  // 结果条吸顶时不能压住顶栏。
  const [topbarBottom, summaryTop] = await Promise.all([
    page.locator(".app-topbar").evaluate(element => element.getBoundingClientRect().bottom),
    page.evaluate(() => {
      window.scrollTo(0, document.documentElement.scrollHeight)
      return new Promise<number>(resolve => requestAnimationFrame(() =>
        resolve(document.querySelector(".workbench-summary-section")!.getBoundingClientRect().top)))
    }),
  ])
  expect(summaryTop).toBeGreaterThanOrEqual(topbarBottom - 1)
  await page.evaluate(() => window.scrollTo(0, 0))

  await expectStableLayout(page, "damage-whitebox")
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

  // 三个配置入口外观一致，并且都是浅色强调（不是实心主按钮）。
  await page.mouse.move(0, 0)
  for (const testId of ["open-buff-picker", "open-optimizer-config", "open-calculation-config"]) {
    // toHaveCSS 会重试，等颜色过渡结束后再读外观
    await expect(page.getByTestId(testId)).toHaveCSS("background-color", "rgb(237, 244, 255)")
  }
  const buffActionAppearance = await readActionButtonAppearance(page, "open-buff-picker")
  expect(buffActionAppearance.backgroundImage).toBe("none")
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
      backgroundColor: style.backgroundColor,
      borderColor: style.borderColor,
      borderWidth: Number.parseFloat(style.borderWidth),
      fontWeight: Number(style.fontWeight),
    }
  })
  expect(startAppearance.width).toBeGreaterThanOrEqual(128)
  expect(startAppearance.height).toBeGreaterThanOrEqual(40)
  expect(startAppearance.backgroundColor).toBe("rgb(15, 159, 110)")
  expect(startAppearance.borderColor).toBe("rgb(8, 122, 85)")
  expect(startAppearance.borderWidth).toBeGreaterThanOrEqual(1)
  expect(startAppearance.fontWeight).toBeGreaterThanOrEqual(800)

  await optimizerStart.focus()
  await expect(optimizerStart).toBeFocused()
  await expect(optimizerStart).toHaveCSS("outline-width", "3px")
  await expect(optimizerStart).toHaveCSS("outline-offset", "3px")

  const configurationAppearance = await page.getByTestId("open-optimizer-config").evaluate(element => {
    const style = getComputedStyle(element)
    return { backgroundColor: style.backgroundColor, borderColor: style.borderColor }
  })
  expect(configurationAppearance.backgroundColor).not.toBe(startAppearance.backgroundColor)
  expect(configurationAppearance.borderColor).not.toBe(startAppearance.borderColor)

  await page.emulateMedia({ reducedMotion: "reduce" })
  await optimizerStart.hover()
  const reducedMotionAppearance = await optimizerStart.evaluate(element => {
    const style = getComputedStyle(element)
    return {
      transitionDuration: style.transitionDuration,
      transform: style.transform,
    }
  })
  expect(reducedMotionAppearance.transitionDuration.split(",").every(value => value.trim() === "0s")).toBe(true)
  expect(reducedMotionAppearance.transform).toBe("none")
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
  await page.getByTestId("open-drive-disc-editor").click()
  await expectStableLayout(page, "drive-disc-editor")
  await page.getByRole("button", { name: "取消", exact: true }).click()

  await openApp(page)
  await page.locator(".disc-slot-card").filter({ hasText: "1号位" }).first().click()
  await expectStableLayout(page, "manual-drive-disc-picker")
  await page.locator(".manual-disc-option").first().click()
  await page.getByTestId("open-drive-disc-analysis").click()
  await expectStableLayout(page, "drive-disc-analysis")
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
