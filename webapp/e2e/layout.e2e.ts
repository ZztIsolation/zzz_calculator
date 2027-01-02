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
  await select.getByTestId("agent-select-trigger").click()
  const searchInput = page.locator('[data-testid="agent-picker-search"] input')
  await searchInput.fill(option)
  await searchInput.press("Enter")
  await expect(page.getByTestId("agent-picker-modal")).toHaveCount(0)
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

  expect(appearance.width).toBeGreaterThanOrEqual(density === "compact" ? 84 : 116)
  expect(appearance.height).toBeGreaterThanOrEqual(density === "compact" ? 30 : 34)
  expect(
    appearance.backgroundColor !== "rgba(0, 0, 0, 0)" || appearance.backgroundImage !== "none",
  ).toBe(true)
  expect(appearance.fontWeight).toBeGreaterThanOrEqual(600)
  expect(appearance.borderWidth).toBeGreaterThanOrEqual(density === "compact" ? 1 : 2)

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

test("workbench columns keep v3 ordering: summary-first right column and optimizer-first center column", async ({ page }) => {
  await openApp(page)

  const rightColumn = page.locator(".workbench-right-sticky")
  const summary = rightColumn.locator(".workbench-summary-section")
  const panel = rightColumn.locator(".damage-panel-card")
  const whiteBox = rightColumn.locator(".workbench-whitebox-section")

  await expect(summary).toBeVisible()
  await expect(panel).toBeVisible()
  await expect(whiteBox).toBeVisible()

  const [columnBox, summaryBox, panelBox, whiteBoxBox] = await Promise.all([
    rightColumn.boundingBox(),
    summary.boundingBox(),
    panel.boundingBox(),
    whiteBox.boundingBox(),
  ])

  expect(columnBox).not.toBeNull()
  expect(summaryBox).not.toBeNull()
  expect(panelBox).not.toBeNull()
  expect(whiteBoxBox).not.toBeNull()
  expect(panelBox!.y).toBeGreaterThanOrEqual(summaryBox!.y + summaryBox!.height - 1)
  expect(whiteBoxBox!.y).toBeGreaterThanOrEqual(panelBox!.y + panelBox!.height - 1)
  await expect(panel).toHaveCSS("border-top-width", "1px")
  await expect(whiteBox).toHaveCSS("border-top-width", "1px")

  for (const sectionBox of [summaryBox!, panelBox!, whiteBoxBox!]) {
    expect(sectionBox.x).toBeGreaterThanOrEqual(columnBox!.x - 1)
    expect(sectionBox.x + sectionBox.width).toBeLessThanOrEqual(columnBox!.x + columnBox!.width + 1)
  }

  // 中栏：优化卡片置顶，6 槽驱动盘方案紧随其下，三栏宽屏保持齐高
  const optimizerBox = await page.locator(".optimizer-constraint-panel").boundingBox()
  const driveDiscBox = await page.locator(".drive-disc-workbench-panel").boundingBox()
  expect(optimizerBox).not.toBeNull()
  expect(driveDiscBox).not.toBeNull()
  expect(driveDiscBox!.y).toBeGreaterThanOrEqual(optimizerBox!.y + optimizerBox!.height - 1)

  await expectStableLayout(page, "damage-whitebox")
})

test("damage white box keeps the preview anchored and locks the selected source on click", async ({ page }) => {
  test.skip((page.viewportSize()?.width ?? 0) <= 1280, "窄屏点击直接打开伤害详情")
  await openApp(page)
  if (!(await page.getByTestId("agent-select-trigger").innerText()).includes("挽昼")) {
    await chooseWorkbenchAgent(page, "挽昼")
  }
  const tiles = page.getByTestId("whitebox-multiplier-tile")
  const sharp = tiles.filter({ hasText: "锐暴乘区" })
  const skill = tiles.filter({ hasText: "技能倍率" })
  const pop = page.getByTestId("whitebox-floating-popover")
  const preview = pop.locator(".whitebox-preview")
  const badges = (root: Locator) => root.locator(".whitebox-source-badge").evaluateAll(elements =>
    elements.map(el => [el.textContent, getComputedStyle(el).color, getComputedStyle(el).backgroundColor]))

  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" })
    await skill.hover()
    await expect(pop).toHaveAttribute("role", "tooltip")
    await expect(pop).toHaveCSS("animation-name", "none")
    const first = await pop.boundingBox()
    await sharp.hover()
    await expect(preview).toContainText("暴击率")
    await expect(preview).toContainText("锐暴伤害")
    await expect(preview.locator(".whitebox-source-item")).toHaveCount(7)
    await expect(pop.locator("button, [tabindex]")).toHaveCount(0)
    expect(await preview.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0)
    const colors = await badges(preview)
    expect(colors.find(([name]) => name === "角色")![1]).not.toBe(colors.find(([name]) => name === "音擎")![1])
    const second = await pop.boundingBox()
    expect(second!.y).toBe(first!.y)
    expect(second!.y + second!.height).toBeLessThanOrEqual(page.viewportSize()!.height - 13)

    await sharp.click()
    await expect(sharp.locator(".whitebox-trigger-pin")).toBeVisible()
    await skill.hover()
    await expect(page.locator(".damage-whitebox-tile.is-active")).toHaveCount(1)
    await skill.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)))
    expect(await skill.evaluate(el => getComputedStyle(el).borderColor))
      .not.toBe(await sharp.evaluate(el => getComputedStyle(el).borderColor))
    await expect(pop).toHaveAttribute("role", "dialog")
    await expect(pop.locator(".whitebox-pop-title-row")).toContainText("锐暴乘区")
    expect(await badges(pop)).toEqual(colors)
    await sharp.hover()
    const details = pop.getByTestId("whitebox-popover-open-details")
    const box = (await details.boundingBox())!
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 15 })
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2)
    const inspector = page.getByTestId("damage-details-inspector")
    await expect(inspector.getByRole("heading")).toHaveText("锐暴乘区")
    expect(await badges(inspector)).toEqual(colors)
    await page.keyboard.press("Escape")
    await expect(inspector).toHaveCount(0)
  }
})

test("damage white box restores keyboard focus and clears pinned content across the desktop breakpoint", async ({ page }) => {
  test.skip(page.viewportSize()?.width !== 1920, "跨尺寸键盘流程在桌面执行一次")
  await openApp(page)
  const tile = page.getByTestId("whitebox-multiplier-tile").filter({ hasText: "技能倍率" })
  if (!(await page.getByTestId("agent-select-trigger").innerText()).includes("挽昼")) {
    await chooseWorkbenchAgent(page, "挽昼")
  }
  const pop = page.getByTestId("whitebox-floating-popover")
  const details = pop.getByTestId("whitebox-popover-open-details")
  const close = pop.getByTestId("whitebox-popover-close")
  const inspector = page.getByTestId("damage-details-inspector")
  await tile.focus()
  await page.keyboard.press("Enter")
  await expect(details).toBeFocused()
  await expect(tile).toHaveAttribute("aria-controls", (await pop.getAttribute("id"))!)
  await page.keyboard.press("Tab")
  await expect(close).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(pop.locator(".whitebox-pop-scroll")).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(pop).toHaveCount(0)
  await expect(page.getByTestId("whitebox-multiplier-tile").filter({ hasText: "锐暴乘区" })).toBeFocused()

  await tile.press("Space")
  await expect(details).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(tile).toBeFocused()
  await tile.press("Enter")
  await close.click()
  await expect(tile).toBeFocused()
  await tile.press("Enter")
  await details.press("Enter")
  await expect(inspector.getByRole("heading")).toHaveText("技能倍率")
  await page.keyboard.press("Escape")
  await expect(inspector).toHaveCount(0)
  await expect(tile).toBeFocused()

  await tile.press("Enter")
  await page.getByTestId("agent-select-trigger").focus()
  await expect(pop).toHaveCount(0)
  await tile.click()
  const footer = page.getByTestId("whitebox-open-details")
  await footer.click()
  await expect(inspector.getByRole("heading")).toHaveText("技能倍率")
  await page.keyboard.press("Escape")
  await expect(footer).toBeFocused()
  await tile.click()
  await expect(pop).toHaveAttribute("role", "dialog")
  await page.setViewportSize({ width: 1280, height: 720 })
  await expect(pop).toHaveCount(0)
  await expect(tile).not.toHaveAttribute("aria-expanded")
  await expect(tile).toHaveAttribute("aria-haspopup", "dialog")
  await tile.click()
  await expect(inspector.getByRole("heading")).toHaveText("技能倍率")
})

test("damage white box fits overflowing sources without losing their total or squeezing narrow names", async ({ page }) => {
  test.skip(page.viewportSize()?.width !== 1920, "使用同一批来源依次检查长列表和窄屏")
  await openApp(page)
  if (!(await page.getByTestId("agent-select-trigger").innerText()).includes("挽昼")) {
    await chooseWorkbenchAgent(page, "挽昼")
  }
  await page.locator(".env-mini-pill", { hasText: "自定义" }).click()
  const form = page.getByTestId("env-custom-form-pane")
  await form.getByTestId("custom-cat-panel").click()
  const coverage = form.locator(".custom-composer-field--coverage input")
  for (let i = 1; i <= 10; i++) {
    await form.locator('[data-option-id="defPctOutOfCombat"]').click()
    await form.locator(".custom-composer-field--value input").fill(String(10 + i))
    await coverage.fill("75")
    await coverage.press("Enter")
  }
  await page.getByRole("button", { name: "应用选择" }).click()
  const tile = page.getByTestId("whitebox-multiplier-tile").filter({ hasText: "局内防御力" })
  const pop = page.getByTestId("whitebox-floating-popover")
  const preview = pop.locator(".whitebox-preview")
  await tile.hover()
  await expect(preview.locator(".whitebox-preview-summary")).toContainText("含手动")
  await expect(preview.locator(".whitebox-preview-row")).toContainText("13 项")
  const total = await preview.locator(".whitebox-preview-row .num").innerText()
  const shown = await preview.locator(".whitebox-source-item").count()
  // 380px 预算按单行最多放 7 条明细。长数值、覆盖率实际换行后必须再缩容。
  expect(shown).toBeGreaterThan(3)
  expect(shown).toBeLessThan(7)
  await expect(preview).toContainText(`共省略 ${13 - shown} 项来源`)
  expect(await preview.evaluate(el => el.scrollHeight - el.clientHeight)).toBe(0)
  await tile.click()
  await expect(pop.locator(".whitebox-source-item")).toHaveCount(13)
  await expect(pop.locator(".inline-source-group-total")).toHaveText(total)
  const scroll = pop.locator(".whitebox-pop-scroll")
  expect(await scroll.evaluate(el => el.scrollHeight > el.clientHeight)).toBe(true)
  await scroll.evaluate(el => { el.scrollTop = el.scrollHeight })
  await expect(pop.locator(".whitebox-source-item").last()).toBeInViewport()
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 780 })
    await expect(pop).toHaveCount(0)
    await tile.click()
    const inspector = page.getByTestId("damage-details-inspector")
    const item = inspector.locator(".whitebox-source-item").filter({ hasText: "手动" }).first()
    await expect(item).toContainText("面板 +")
    await item.scrollIntoViewIfNeeded()
    expect(await item.locator(".whitebox-source-label").evaluate(el => el.clientWidth)).toBeGreaterThan(110)
    expect(await item.evaluate(el => el.scrollWidth - el.clientWidth)).toBe(0)
    await expectStableLayout(page, "damage-details")
    await page.keyboard.press("Escape")
    await expect(inspector).toHaveCount(0)
  }
})

test("damage white box opens floating popover without growing height and opens details modal", async ({ page }) => {
  await openApp(page)

  const summary = page.locator(".workbench-summary-section")
  const whiteBox = page.locator(".workbench-whitebox-section")
  await expect(summary).toContainText("当前总伤害")
  await expect(summary).not.toContainText("即时刷新")
  await expect(whiteBox).not.toContainText("随当前驱动盘方案实时刷新")
  await expect(whiteBox.locator(".panel-header button")).toHaveCount(0)
  await expect(whiteBox.getByTestId("whitebox-toggle-all")).toHaveCount(0)

  const beforeWhiteBox = await whiteBox.boundingBox()
  expect(beforeWhiteBox).not.toBeNull()

  const firstTile = whiteBox.locator("[data-testid='whitebox-multiplier-tile'].is-expandable").first()
  await expect(firstTile).toBeVisible()
  await firstTile.click()

  const viewportWidth = page.viewportSize()?.width ?? 1440
  if (viewportWidth > 1280) {
    const popover = page.getByTestId("whitebox-floating-popover")
    await expect(popover).toBeVisible()
    await expect(popover.getByTestId("whitebox-popover-pinned")).toContainText("已固定")
    const [afterWhiteBox, popoverBox] = await Promise.all([whiteBox.boundingBox(), popover.boundingBox()])
    expect(Math.abs(afterWhiteBox!.height - beforeWhiteBox!.height)).toBeLessThanOrEqual(1)
    expect(popoverBox!.x).toBeGreaterThanOrEqual(0)
    expect(popoverBox!.x + popoverBox!.width).toBeLessThanOrEqual(viewportWidth + 1)
    await popover.getByTestId("whitebox-popover-close").click()
    await expect(popover).toHaveCount(0)
  } else {
    // 窄屏点乘区直接进入统一的新版伤害详情弹窗并定位该乘区
    const detailsSurface = page.locator('[data-layout-surface="damage-details"]')
    await expect(detailsSurface).toBeVisible()
    await expect(detailsSurface.getByTestId("damage-details-inspector")).toBeVisible()
    await page.keyboard.press("Escape")
    await expect(detailsSurface).toHaveCount(0)
  }

  await whiteBox.getByTestId("whitebox-open-details").click()
  const detailsSurface = page.locator('[data-layout-surface="damage-details"]')
  await expect(detailsSurface).toBeVisible()
  await expect(detailsSurface.locator(".damage-detail-row").first()).toBeVisible()
  await expect(detailsSurface.getByTestId("damage-details-inspector")).toBeVisible()
  await expectStableLayout(page, "damage-details")

  const secondRow = detailsSurface.locator(".damage-detail-row").nth(1)
  if (await secondRow.count()) {
    await secondRow.click()
    await expect(secondRow).toHaveAttribute("aria-selected", "true")
  }
  await expectStableLayout(page, "damage-details")

  await page.keyboard.press("Escape")
  await expect(detailsSurface).toHaveCount(0)

  // 真实几何回归：校验 10/11/12 项乘区在 368 / 368.5（亚像素边界）/ 369px 容器下的真实行分布与右边界无溢出
  const geometryReport = await page.evaluate(() => {
    const wb = document.querySelector(".damage-whitebox")
    if (!wb) return null
    const host = document.createElement("div")
    host.style.position = "fixed"
    host.style.left = "-9999px"
    host.style.top = "0"
    document.body.appendChild(host)

    const cases = [
      { count: 10, cls: "damage-whitebox-grid damage-whitebox-grid--cols-4 damage-whitebox-grid--n-10" },
      { count: 11, cls: "damage-whitebox-grid damage-whitebox-grid--cols-4 damage-whitebox-grid--n-11" },
      { count: 12, cls: "damage-whitebox-grid damage-whitebox-grid--cols-4 damage-whitebox-grid--n-12" },
    ]
    const output: Record<string, Record<string, { rows: number[], maxOverflow: number, minWidth: number }>> = {}

    for (const width of [368, 368.5, 369]) {
      host.style.width = `${width}px`
      output[String(width)] = {}
      for (const item of cases) {
        const clone = wb.cloneNode(true) as HTMLElement
        const grid = clone.querySelector(".damage-whitebox-grid") as HTMLElement | null
        if (!grid || !grid.firstElementChild) continue
        grid.className = item.cls
        const sample = grid.firstElementChild.cloneNode(true) as HTMLElement
        grid.innerHTML = ""
        for (let i = 0; i < item.count; i += 1) {
          const tile = sample.cloneNode(true) as HTMLElement
          const name = tile.querySelector(".damage-whitebox-tile-name")
          if (name) name.textContent = `乘区${i + 1}`
          grid.appendChild(tile)
        }
        host.innerHTML = ""
        host.appendChild(clone)

        const gridRect = grid.getBoundingClientRect()
        const byRow = new Map<number, number>()
        let maxOverflow = 0
        let minWidth = Number.POSITIVE_INFINITY
        for (const child of Array.from(grid.children)) {
          const rect = child.getBoundingClientRect()
          const rowKey = Math.round(rect.top)
          byRow.set(rowKey, (byRow.get(rowKey) ?? 0) + 1)
          maxOverflow = Math.max(maxOverflow, rect.right - gridRect.right)
          minWidth = Math.min(minWidth, rect.width)
        }
        const rows = Array.from(byRow.entries()).sort((a, b) => a[0] - b[0]).map(([, count]) => count)
        output[String(width)][String(item.count)] = { rows, maxOverflow, minWidth }
      }
    }
    host.remove()
    return output
  })

  expect(geometryReport).not.toBeNull()
  for (const narrowWidth of ["368", "368.5"]) {
    expect(geometryReport![narrowWidth]["10"].rows).toEqual([3, 3, 2, 2])
    expect(geometryReport![narrowWidth]["11"].rows).toEqual([3, 3, 3, 2])
    expect(geometryReport![narrowWidth]["12"].rows).toEqual([3, 3, 3, 3])
    for (const count of ["10", "11", "12"]) {
      expect(geometryReport![narrowWidth][count].maxOverflow).toBeLessThanOrEqual(1)
      expect(geometryReport![narrowWidth][count].minWidth).toBeGreaterThanOrEqual(80)
    }
  }
  expect(geometryReport!["369"]["10"].rows).toEqual([4, 3, 3])
  expect(geometryReport!["369"]["11"].rows).toEqual([4, 4, 3])
  expect(geometryReport!["369"]["12"].rows).toEqual([4, 4, 4])
  for (const count of ["10", "11", "12"]) {
    expect(geometryReport!["369"][count].maxOverflow).toBeLessThanOrEqual(1)
    expect(geometryReport!["369"][count].minWidth).toBeGreaterThanOrEqual(75)
  }
})

test("event management keeps disorder labels and controls visible", async ({ page }) => {
  await openApp(page)
  await expectProminentConfigButton(page, "open-calculation-config", "配置技能循环与目标", "compact")
  await page.getByTestId("open-calculation-config").click()
  await page.getByTestId("calc-mode-custom").click()
  await page.getByTestId("custom-add-anomaly-btn").click()
  await page.getByTestId("custom-add-anomaly-disorder").click()
  await page.locator(".calc-row-edit-trigger").last().click()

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

test("calculation summary keeps Step 4 compact without inline expansion across agents", async ({ page }) => {
  await openApp(page)
  await chooseWorkbenchAgent(page, "星见雅")

  const summary = page.locator('[data-layout-surface="calculation-summary"]')
  await expect(summary).toContainText("共 8 项事件")
  await expect(page.getByTestId("calculation-event-summary-toggle")).toHaveCount(0)
  await expectStableLayout(page, "calculation-summary")

  // 耀变角色无输出轴：隐藏默认方案行，原地呈现紧凑两行参数编辑，保持 Step 4 不多出一块
  await chooseWorkbenchAgent(page, "蕾米埃尔·丹")
  await expect(summary).not.toContainText("默认方案")
  await expect(summary).not.toContainText("共 1 项事件")
  const lumRow = summary.getByTestId("luminescence-summary-row")
  await expect(lumRow).toBeVisible()
  await expect(lumRow.getByTestId("luminescence-teammate-attack")).toBeVisible()
  await expect(lumRow.getByTestId("luminescence-damage-share")).toBeVisible()
  await expect(summary.locator(".battle-row")).toHaveCount(2)
  await expectStableLayout(page, "calculation-summary")
})

test("Dan team score parameters stay synchronized inline in Step 4 and in calculation settings", async ({ page }) => {
  test.slow()
  await openApp(page)
  await chooseWorkbenchAgent(page, "蕾米埃尔·丹")

  const summary = page.locator('[data-layout-surface="calculation-summary"]')
  const lumRow = summary.getByTestId("luminescence-summary-row")
  const teammateAttack = lumRow.getByTestId("luminescence-teammate-attack").locator("input")
  const damageShare = lumRow.getByTestId("luminescence-damage-share").locator("input")
  const currentScore = page.locator(".summary-value").first()

  await expect(summary).not.toContainText("默认方案")
  await expect(teammateAttack).toHaveValue("2800")
  await expect(damageShare).toHaveValue("50")
  await expectStableLayout(page, "calculation-summary")
  const help = lumRow.getByRole("button", { name: "耀变伤害占比说明" })
  await teammateAttack.focus()
  await help.focus()
  await expect(help).toBeFocused()
  await expect(help).not.toHaveCSS("outline-style", "none")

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
  await expect(summary.getByTestId("luminescence-summary-row")).toHaveCount(0)
  await expect(summary).toContainText("默认方案")
  await chooseWorkbenchAgent(page, "蕾米埃尔·丹")
  await expect(teammateAttack).toHaveValue("3200")
  await expect(damageShare).toHaveValue("45")

  await page.reload()
  await expect(teammateAttack).toHaveValue("3200")
  await expect(damageShare).toHaveValue("45")

  await teammateAttack.fill("")
  await teammateAttack.press("Tab")
  await expect(lumRow).toHaveClass(/is-error/)
  await expectStableLayout(page, "calculation-summary")

  // 缺流明必填参数时，点击“开始优化”优先直接打开参数弹窗
  await page.getByRole("button", { name: "开始优化", exact: true }).click()
  const lumModal = page.getByTestId("luminescence-param-modal")
  await expect(lumModal).toBeVisible()
  await expect(page.getByTestId("empty-team-confirm-modal")).toHaveCount(0)
})

test("optimizer, 4-step left cards, boss modal, and scoped buff pickers use protected field layouts", async ({ page }) => {
  await openApp(page)
  await expect(page.getByTestId("workbench-guide-bar")).toHaveCount(0)
  await expectProminentConfigButton(page, "open-optimizer-config", "优化条件", "compact")
  await expectProminentConfigButton(page, "open-buff-picker", "配置队友与装备增益", "compact")

  const buffButton = page.getByTestId("open-buff-picker")
  const calcButton = page.getByTestId("open-calculation-config")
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
  const conditionsBox = (await page.getByTestId("open-optimizer-config").boundingBox())!
  const startBox = (await optimizerStart.boundingBox())!
  expect(Math.abs(conditionsBox.y - startBox.y)).toBeLessThan(2)
  expect(Math.abs(conditionsBox.height - startBox.height)).toBeLessThan(2)
  expect(conditionsBox.x + conditionsBox.width).toBeLessThan(startBox.x)
  const setGrid = (await page.locator(".opt-set-grid").boundingBox())!
  expect(conditionsBox.y).toBeGreaterThan(setGrid.y + setGrid.height)
  expect(startAppearance.width).toBeGreaterThanOrEqual(136)
  expect(startAppearance.height).toBeGreaterThanOrEqual(40)
  expect(startAppearance.borderWidth).toBeGreaterThanOrEqual(1)
  expect(startAppearance.fontWeight).toBeGreaterThanOrEqual(600)

  await optimizerStart.focus()
  await expect(optimizerStart).toBeFocused()
  await expect(optimizerStart).toHaveCSS("outline-width", "3px")
  await expect(optimizerStart).toHaveCSS("outline-offset", "3px")

  await page.emulateMedia({ reducedMotion: "reduce" })
  await optimizerStart.hover()
  const reducedMotionAppearance = await optimizerStart.evaluate(element => {
    const style = getComputedStyle(element)
    const sweepStyle = getComputedStyle(element, "::after")
    return {
      transitionDuration: style.transitionDuration,
      transform: style.transform,
      sweepContent: sweepStyle.content,
    }
  })
  expect(reducedMotionAppearance.transitionDuration.split(",").every(value => value.trim() === "0s")).toBe(true)
  expect(reducedMotionAppearance.transform).toBe("none")
  expect(reducedMotionAppearance.sweepContent).toBe("none")
  await page.emulateMedia({ reducedMotion: "no-preference" })

  await expectNoBorderOverlay(page, optimizerStart, "开始优化")
  await expectNoBorderOverlay(page, page.getByTestId("open-optimizer-config"), "优化条件")
  await expectNoBorderOverlay(page, buffButton, "配置队友与装备增益")
  await expectNoBorderOverlay(page, calcButton, "配置技能循环与目标")

  await expectStableLayout(page, "workbench")

  // Boss 设置弹窗可正常打开且不溢出
  await page.getByTestId("open-enemy-target-modal").click()
  await expectStableLayout(page, "enemy-target")
  await page.keyboard.press("Escape")

  // 锁/排说明悬停/点击胶囊在开启锁定功能时可正常展示说明且不挤占驱动盘区高度
  const helpBtn = page.getByTestId("disc-restriction-help")
  if (await helpBtn.count()) {
    await expect(helpBtn).toBeVisible()
    await helpBtn.click()
    await expect(page.locator(".disc-help-popover-body")).toContainText("锁定：")
    await expect(page.locator(".disc-help-popover-body")).toContainText("批量管理或一键重置请前往「驱动盘」页。")
    await page.keyboard.press("Escape")
  }

  const optimizerSection = page.locator(".optimizer-constraint-panel")
  const driveDiscSection = page.locator(".drive-disc-workbench-panel")
  const saveLoadoutActions = page.getByRole("button", { name: "存为套装", exact: true })

  await expect(optimizerSection.getByTestId("optimizer-status-slot")).toBeVisible()
  await expect(optimizerSection).not.toContainText(/内核|真实评分|剪枝|上界|自动套装|4\+2 计划|4\+2 组合|六件计划|六件组合/)
  await expect(saveLoadoutActions).toHaveCount(1)
  await expect(driveDiscSection.getByRole("button", { name: "存为套装", exact: true })).toHaveCount(1)

  await page.getByTestId("open-optimizer-config").click()
  await expectStableLayout(page, "optimizer-config")
  await page.getByRole("button", { name: "取消", exact: true }).click()

  // 验证三个作用域 Buff 弹窗均可正常打开且布局稳定
  await page.getByTestId("open-character-config").click()
  await expect(page.getByTestId("character-identity-summary")).toBeVisible()
  await expect(page.getByTestId("character-skills-pane")).toBeVisible()
  await expectStableLayout(page, "buff-picker")
  await page.getByRole("button", { name: "取消", exact: true }).click()

  await page.getByTestId("open-env-buff-picker").click()
  await page.locator(".n-tabs-tab").filter({ hasText: "自定义 Buff" }).click()
  await expectStableLayout(page, "custom-buff-effect")
  await page.getByRole("button", { name: "取消", exact: true }).click()

  await page.getByTestId("open-buff-picker").click()
  await expect(page.getByTestId("team-master-rail")).toBeVisible()
  const mobileGearTab = page.getByTestId("team-nav-gear")
  if (await mobileGearTab.isVisible()) await mobileGearTab.click()
  // 通过四件套多选下拉勾选带层数控件的团队四件套（山大王），验证右侧全宽参数区与 buff-runtime 稳定无溢出
  await page.getByTestId("team-disc4-dropdown-trigger").click()
  await expect(page.getByTestId("team-disc4-dropdown-panel")).toBeVisible()
  const stackedTile = page.getByTestId("team-disc-tile-king_of_the_summit")
  await stackedTile.click()
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("team-disc4-dropdown-panel")).toHaveCount(0)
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

test("drive-disc editor substat select menu stays unclipped and scrollable", async ({ page }) => {
  await openApp(page, "/discs")
  await page.getByTestId("open-drive-disc-editor").click()

  const modal = page.locator(".calculation-modal.n-card").filter({ hasText: "新增驱动盘" })
  await expect(modal).toBeVisible()
  const modalBody = modal.locator(".calculation-modal-body")
  const header = modal.locator(":scope > .n-card-header")
  const footer = modal.locator(":scope > .n-card__footer")

  const shellMetrics = await modal.evaluate(el => {
    const card = el as HTMLElement
    const hdr = card.querySelector(":scope > .n-card-header") as HTMLElement
    const ftr = card.querySelector(":scope > .n-card__footer") as HTMLElement
    const body = card.querySelector(".calculation-modal-body") as HTMLElement
    return {
      cardOverflow: getComputedStyle(card).overflow,
      headerRadius: getComputedStyle(hdr).borderRadius,
      footerRadius: getComputedStyle(ftr).borderRadius,
      bodyOverflowY: getComputedStyle(body).overflowY,
    }
  })
  expect(shellMetrics.cardOverflow).toBe("visible")
  expect(shellMetrics.headerRadius).toBe("13px 13px 0px 0px")
  expect(shellMetrics.footerRadius).toBe("0px 0px 13px 13px")
  expect(["auto", "scroll"]).toContain(shellMetrics.bodyOverflowY)

  const chooseModalOption = async (label: string, option: string) => {
    await modal.getByLabel(label, { exact: true }).click()
    const activeMenu = modal.locator(".n-base-select-menu:visible").last()
    await expect(activeMenu).toBeVisible()
    await activeMenu.locator(".n-base-select-option").filter({ hasText: option }).first().click()
    await expect(modal.locator(".n-base-select-menu:visible")).toHaveCount(0)
  }

  // 切换到 3 号位（主词条默认固定防御力，占用 1 项副词条池，剩余 9 项）
  await chooseModalOption("驱动盘位置", "3号位")
  await expect(modal.getByLabel("驱动盘主词条", { exact: true })).toContainText("防御力")

  // 场景一：未填满（0 条已选）时，副词条 4 下拉有 9 项超出默认限高，真实滚轮滚动后可点击末项「穿透值」
  const row4Select = modal.getByLabel("副词条 4 类型", { exact: true })
  await row4Select.click()
  const menu = modal.locator(".n-base-select-menu:visible").last()
  await expect(menu).toBeVisible()

  const scrollContainer = menu.locator(".n-scrollbar-container, .v-vl").first()
  const beforeScroll = await scrollContainer.evaluate(el => ({
    scrollHeight: el.scrollHeight,
    clientHeight: el.clientHeight,
    scrollTop: el.scrollTop,
  }))
  expect(beforeScroll.scrollHeight).toBeGreaterThan(beforeScroll.clientHeight)

  const menuBox = await menu.boundingBox()
  expect(menuBox).not.toBeNull()
  await page.mouse.move(menuBox!.x + menuBox!.width / 2, menuBox!.y + menuBox!.height / 2)
  await page.mouse.wheel(0, 800)
  await expect.poll(async () => scrollContainer.evaluate(el => el.scrollTop)).toBeGreaterThan(0)

  const penOptionUnfilled = menu.locator(".n-base-select-option").filter({ hasText: "穿透值" }).first()
  await penOptionUnfilled.click()
  await expect(modal.locator(".n-base-select-menu:visible")).toHaveCount(0)
  await expect(row4Select).toContainText("穿透值")

  // 填满四条：大防御 / 暴击率 / 暴击伤害 / 异常精通
  await chooseModalOption("副词条 1 类型", "大防御")
  await chooseModalOption("副词条 2 类型", "暴击率")
  await chooseModalOption("副词条 3 类型", "暴击伤害")
  await chooseModalOption("副词条 4 类型", "异常精通")
  await expect(header).toBeVisible()
  await expect(footer).toBeVisible()

  // 场景二：四条选满后重开第 4 行（剩 6 项，低于默认限高不会出现滚动条），验证真实可点击末项「穿透值」
  await row4Select.click()
  const reopenedMenu = modal.locator(".n-base-select-menu:visible").last()
  await expect(reopenedMenu).toBeVisible()

  const penOptionFilled = reopenedMenu.locator(".n-base-select-option").filter({ hasText: "穿透值" }).first()
  const viewport = page.viewportSize()
  if (viewport && viewport.width === 1920 && viewport.height === 1080) {
    const modalRect = await modal.boundingBox()
    const penRect = await penOptionFilled.boundingBox()
    expect(modalRect).not.toBeNull()
    expect(penRect).not.toBeNull()
    // 确认在 1920×1080 下确实触发了向下超出弹窗底边（回归原缺陷位置）
    expect(penRect!.y + penRect!.height).toBeGreaterThan(modalRect!.y + modalRect!.height)
  }

  await penOptionFilled.click()
  await expect(modal.locator(".n-base-select-menu:visible")).toHaveCount(0)
  await expect(row4Select).toContainText("穿透值")
  await expect(modalBody).toBeVisible()
  await modal.getByRole("button", { name: "取消", exact: true }).click()
})

test("maintenance forms reflow within the editor container", { tag: "@maintenance" }, async ({ page }) => {
  await openApp(page, "/maintenance")
  await expect(page.locator(".maintenance-field").first()).toBeVisible()
  await expectStableLayout(page, "maintenance-editor")
})

test("administrator default-loop events remain reachable inside the modal", { tag: "@maintenance" }, async ({ page }) => {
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
      id: "narrow-filter-disc-1",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 1,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [{ stat: "critRate", value: 4.8 }],
    }],
  })
  await page.goto("/discs")
  await expect(page.locator("#app")).toBeVisible()
  await page.waitForLoadState("networkidle")
  await page.getByPlaceholder("搜索套装、词条或编号").fill("a".repeat(40))
  await expect(page.locator(".active-filter-chip")).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})

test("packet-capture dual-mode UI and GameImportModal stay free of overflow across viewports and themes", async ({ page }) => {
  await page.route("**/api/app-config", async route => {
    try {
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
    } catch (error) {
      if (!/disposed|closed|Target page/i.test(String(error))) throw error
    }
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
  await expect(page.getByTestId("enka-limitation-notice")).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
  await page.getByTestId("import-goto-discs-import").click()
  await expect(page).toHaveURL(/\/discs$/)
  await expect(modalSurface).toBeVisible()
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)
})

test("workbench scales vertical breathing by viewport height and keeps damage delta inline without bouncing", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-1920", "multi-viewport vertical breathing check runs once under desktop-1920")

  // 预先导入 1 个 1 号位测试驱动盘，用于验证换盘瞬态涨跌提示不引发右栏跳动
  await openApp(page, "/discs")
  await page.getByRole("button", { name: "导入文件", exact: true }).click()
  const importDialog = page.getByRole("dialog")
  await importDialog.getByTestId("disc-import-toggle-paste").click()
  await importDialog.locator("textarea").fill(JSON.stringify([
    {
      序号: 1,
      名称: "星之碑",
      槽位: 1,
      品质: "S",
      等级: 15,
      最大等级: 15,
      主属性: { 生命值: 2200 },
      副属性: [{ 暴击率: "4.8%" }, { 暴击伤害: "9.6%" }, { 防御力: "14.4%" }, { 攻击力: "3%" }],
    },
  ]))
  await importDialog.getByRole("button", { name: "预览", exact: true }).click()
  await importDialog.getByRole("button", { name: "确认导入", exact: true }).click()
  await expect(importDialog).toHaveCount(0)

  await openApp(page, "/")
  await expect(page.locator(".workbench-left")).toBeVisible()

  const readMetrics = () => page.evaluate(() => {
    const h = (sel: string) => Math.round(document.querySelector(sel)?.getBoundingClientRect().height ?? 0)
    const td = document.querySelector(".workbench-right .data-table tbody tr td")
    return {
      leftH: h(".workbench-left"),
      centerH: h(".workbench-center"),
      rightH: h(".workbench-right"),
      discCardH: h(".disc-slot-card"),
      panelFont: td ? getComputedStyle(td).fontSize : "",
      docScrollH: document.documentElement.scrollHeight,
      innerH: window.innerHeight,
      overflowX: document.documentElement.scrollWidth - window.innerWidth,
    }
  })

  // 1366x768 矮屏保持紧凑基线，避免一屏挤出大段滚动
  await page.setViewportSize({ width: 1366, height: 768 })
  await page.waitForTimeout(120)
  const compact = await readMetrics()
  expect(compact.panelFont).toBe("12.5px")
  expect(compact.discCardH).toBeGreaterThanOrEqual(114)
  expect(compact.discCardH).toBeLessThanOrEqual(120)
  expect(compact.leftH).toBeLessThanOrEqual(730)
  expect(compact.centerH).toBeLessThanOrEqual(730)
  expect(compact.rightH).toBeLessThanOrEqual(730)
  expect(compact.overflowX).toBeLessThanOrEqual(1)

  // 1440x900 与 1920x950（常见 1080p 浏览器净高）自适应舒展，且一屏零滚动、三栏齐高
  for (const [width, height, minDiscH] of [[1440, 900, 125], [1920, 950, 131]] as const) {
    await page.setViewportSize({ width, height })
    await page.waitForTimeout(120)
    const m = await readMetrics()
    expect(m.panelFont).toBe("13.5px")
    expect(m.discCardH).toBeGreaterThanOrEqual(minDiscH)
    expect(m.docScrollH).toBeLessThanOrEqual(m.innerH + 2)
    expect(m.overflowX).toBeLessThanOrEqual(1)
    expect(Math.max(m.leftH, m.centerH, m.rightH) - Math.min(m.leftH, m.centerH, m.rightH)).toBeLessThanOrEqual(16)
  }

  // 装备 1 号位触发瞬态涨跌提示：同行紧贴标题展示，且面板与右栏零纵向跳动
  const panelTopBefore = await page.locator(".damage-panel-card").evaluate(el => el.getBoundingClientRect().top)
  await page.locator('.disc-slot-card[data-slot="1"]').first().click()
  await page.locator(".manual-disc-option").first().click()

  const deltaBadge = page.locator(".summary-title-row .summary-delta")
  await expect(deltaBadge).toBeVisible()
  await expect(page.locator(".summary-chip-row")).toHaveCount(0)

  const deltaLayout = await page.evaluate(() => {
    const labelRect = document.querySelector(".summary-label")!.getBoundingClientRect()
    const deltaRect = document.querySelector(".summary-title-row .summary-delta")!.getBoundingClientRect()
    const panelTop = document.querySelector(".damage-panel-card")!.getBoundingClientRect().top
    return {
      gapX: deltaRect.left - labelRect.right,
      deltaCount: document.querySelectorAll(".summary-delta").length,
      panelTop,
    }
  })
  expect(deltaLayout.deltaCount).toBe(1)
  expect(deltaLayout.gapX).toBeGreaterThanOrEqual(4)
  expect(deltaLayout.gapX).toBeLessThanOrEqual(12)
  expect(Math.abs(deltaLayout.panelTop - panelTopBefore)).toBeLessThanOrEqual(1)
})

test("character modal uses generous dual-pane scrolling and chains cleanly across all four configuration modals", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop-1920", "4-step modal relay check runs once under desktop-1920")

  await openApp(page, "/")
  await page.setViewportSize({ width: 1440, height: 900 })

  // Step 1: 角色详情双栏布局，右栏 Buff 滚动区充裕（远高于旧版 ~314px）
  await page.getByTestId("open-character-config").click()
  const dialog = page.getByRole("dialog")
  await expect(dialog.getByTestId("character-master-rail")).toBeVisible()
  await expect.poll(() => dialog.locator(".buff-list-scrollbar .n-scrollbar-container").first().evaluate(
    el => Math.round(el.getBoundingClientRect().height),
  )).toBeGreaterThanOrEqual(480)

  // 无改动时接力按钮显示「去配队 →」，直接串联进入第 2 步
  const step1Relay = dialog.getByTestId("buff-picker-advance-next")
  await expect(step1Relay).toHaveText("去配队 →")
  await step1Relay.click()

  // Step 2: 队伍配置主从分栏，继续串联至第 3 步
  await expect(dialog.getByTestId("team-master-rail")).toBeVisible()
  const step2Relay = dialog.getByTestId("buff-picker-advance-next")
  await expect(step2Relay).toHaveText("去环境 Buff →")
  await step2Relay.click()

  // Step 3: 环境 Buff，继续串联至第 4 步
  await expect(dialog.locator(".env-top-bar")).toBeVisible()
  const step3Relay = dialog.getByTestId("buff-picker-advance-next")
  await expect(step3Relay).toHaveText("去技能循环 →")
  await step3Relay.click()

  // Step 4: 技能循环与目标，敌方目标默认常驻展开并共享草稿保存
  const calcSurface = page.locator('[data-layout-surface="calculation-config"]')
  await expect(calcSurface).toBeVisible()
  await expect(calcSurface.getByTestId("calculation-inline-target")).toBeVisible()
  await expect(calcSurface.getByTestId("calculation-target-toggle")).toHaveCount(0)
  await expect(calcSurface.getByTestId("calculation-target-editor")).toBeVisible()
  await expectStableLayout(page, "calculation-config")
  await page.getByRole("button", { name: "保存配置", exact: true }).click()
  await expect(calcSurface).toHaveCount(0)
})

test("workbench drive disc cards show a subtle tooltip icon only for slots differing from manual selection", async ({ page }) => {
  const discs = [
    {
      id: "diff-disc-1",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 1,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "hpFlat", value: 2200 },
      subStats: [{ stat: "critRate", value: 4.8 }],
    },
    {
      id: "diff-disc-2-manual",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 2,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "atkFlat", value: 316 },
      subStats: [{ stat: "critDmg", value: 9.6 }],
    },
    {
      id: "diff-disc-2-alt",
      ownerId: "default",
      setId: "swing_jazz",
      setName: "摇摆爵士",
      partition: 2,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "atkFlat", value: 316 },
      subStats: [{ stat: "critRate", value: 7.2 }],
    },
    {
      id: "diff-disc-3-alt",
      ownerId: "default",
      setId: "woodpecker_electro",
      setName: "啄木鸟电音",
      partition: 3,
      rarity: "S",
      level: 15,
      maxLevel: 15,
      mainStat: { stat: "defFlat", value: 184 },
      subStats: [{ stat: "atkPct", value: 6 }],
    },
  ]
  const store = {
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "默认用户" }],
    imports: [],
    driveDiscs: discs,
    driveDiscLoadouts: [{
      id: "diff-e2e-loadout",
      ownerId: "default",
      name: "换盘对比测试套装",
      agentId: "hoshimi_miyabi",
      driveDiscIdsBySlot: {
        1: "diff-disc-1",
        2: "diff-disc-2-alt",
        3: "diff-disc-3-alt",
      },
    }],
  }
  const buildDoc = {
    version: 2,
    currentOwnerId: "default",
    byOwner: {
      default: {
        currentAgentId: "hoshimi_miyabi",
        byAgent: {
          hoshimi_miyabi: {
            discMode: "loadout",
            selectedLoadoutId: "diff-e2e-loadout",
            manualDriveDiscIdsBySlot: {
              1: "diff-disc-1",
              2: "diff-disc-2-manual",
            },
          },
        },
      },
    },
  }

  await page.addInitScript(({ seededStore, seededBuild }) => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined })
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify(seededStore))
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(seededBuild))
  }, { seededStore: store, seededBuild: buildDoc })

  await openApp(page)
  await chooseWorkbenchAgent(page, "星见雅")

  const slot1 = page.locator('.disc-slot-card[data-slot="1"]')
  const slot2 = page.locator('.disc-slot-card[data-slot="2"]')
  const slot3 = page.locator('.disc-slot-card[data-slot="3"]')
  const slot4 = page.locator('.disc-slot-card[data-slot="4"]')

  const important = slot1.locator(".disc-slot-card-sub-stat-important")
  await expect(important.locator("dt")).toBeVisible()
  await expect(important.locator("dt")).toHaveCSS("font-weight", "700")
  await expect(important.locator("dt")).toHaveCSS("overflow-wrap", "anywhere")
  await expect(important.locator("dd")).toHaveCSS("white-space", "nowrap")
  const labelColor = await important.locator("dt").evaluate(element => getComputedStyle(element).color)
  await expect(important.locator(".disc-slot-card-sub-stat-rolls")).toHaveCSS("color", labelColor)
  await expect(important.locator("dd")).not.toHaveCSS("color", labelColor)

  await expect(slot1.getByTestId("disc-manual-diff-indicator")).toHaveCount(0)
  await expect(slot4.getByTestId("disc-manual-diff-indicator")).toHaveCount(0)

  const slot2Indicator = slot2.getByTestId("disc-manual-diff-indicator")
  const slot3Indicator = slot3.getByTestId("disc-manual-diff-indicator")
  await expect(slot2Indicator).toBeVisible()
  await expect(slot3Indicator).toBeVisible()

  await slot2Indicator.hover()
  await expect(page.locator(".n-tooltip").filter({ hasText: "与当前自选不一致" })).toBeVisible()

  await slot3Indicator.hover()
  await expect(page.locator(".n-tooltip").filter({ hasText: "当前自选此号位为空" })).toBeVisible()

  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(1)

  // 切回自选模式时不展示差异图标
  await page.getByRole("radio", { name: "自选", exact: true }).click()
  await expect(page.getByTestId("disc-manual-diff-indicator")).toHaveCount(0)
})

test("workbench objective mode toggle keeps zero vertical bounce, zero overflow, and supports comparison and goal analysis", async ({ page }) => {
  const seededStore = {
    version: 1,
    currentOwnerId: "default",
    owners: [{ id: "default", label: "默认用户" }],
    imports: [],
    driveDiscLoadouts: [],
    driveDiscs: [
      {
        id: "prio-disc-1",
        ownerId: "default",
        setId: "zzz_wiki_1001",
        setName: "静听嘉音",
        partition: 1,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "hpFlat", value: 2200 },
        subStats: [{ stat: "atkPct", value: 9 }, { stat: "atkFlat", value: 38 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }],
      },
      {
        id: "prio-disc-2",
        ownerId: "default",
        setId: "zzz_wiki_1001",
        setName: "静听嘉音",
        partition: 2,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "atkFlat", value: 316 },
        subStats: [{ stat: "atkPct", value: 9 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpPct", value: 3 }],
      },
      {
        id: "prio-disc-3",
        ownerId: "default",
        setId: "zzz_wiki_1001",
        setName: "静听嘉音",
        partition: 3,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "defFlat", value: 184 },
        subStats: [{ stat: "atkPct", value: 6 }, { stat: "atkFlat", value: 38 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }],
      },
      {
        id: "prio-disc-4",
        ownerId: "default",
        setId: "zzz_wiki_1001",
        setName: "静听嘉音",
        partition: 4,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "atkPct", value: 30, mode: "pct" },
        subStats: [{ stat: "atkFlat", value: 38 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpFlat", value: 112 }],
      },
      {
        id: "prio-disc-5",
        ownerId: "default",
        setId: "swing_jazz",
        setName: "摇摆爵士",
        partition: 5,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "atkPct", value: 30, mode: "pct" },
        subStats: [{ stat: "atkFlat", value: 38 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "defPct", value: 4.8 }],
      },
      {
        id: "prio-disc-6a",
        ownerId: "default",
        setId: "swing_jazz",
        setName: "摇摆爵士",
        partition: 6,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "energyRegen", value: 60, mode: "pct" },
        subStats: [{ stat: "atkPct", value: 9 }, { stat: "atkFlat", value: 19 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }],
      },
      {
        id: "prio-disc-6b",
        ownerId: "default",
        setId: "swing_jazz",
        setName: "摇摆爵士",
        partition: 6,
        rarity: "S",
        level: 15,
        maxLevel: 15,
        mainStat: { stat: "atkPct", value: 30, mode: "pct" },
        subStats: [{ stat: "atkFlat", value: 38 }, { stat: "critRate", value: 4.8 }, { stat: "critDmg", value: 9.6 }, { stat: "hpPct", value: 3 }],
      },
    ],
  }

  await page.addInitScript(store => {
    Object.defineProperty(window, "indexedDB", { configurable: true, value: undefined })
    localStorage.setItem("zzz-calculator.userStore.v1", JSON.stringify(store))
  }, seededStore)

  await openApp(page)
  await chooseWorkbenchAgent(page, "耀嘉音")

  const modeSwitch = page.getByTestId("workbench-objective-mode-switch")
  const damageBtn = page.getByTestId("workbench-objective-mode-damage")
  const priorityBtn = page.getByTestId("workbench-objective-mode-priority")
  await expect(modeSwitch).toBeVisible()
  await expect(damageBtn).toBeVisible()
  await expect(priorityBtn).toBeVisible()
  await expect(priorityBtn).toHaveAttribute("aria-checked", "true")
  await expect(priorityBtn).toContainText("荐")
  await expect(page.getByTestId("optimizer-priority-summary-line")).toBeVisible()

  // 记录相对 .workbench-center 顶边的 Y 坐标，避免窄屏点击自动滚动干扰跳动检测
  const readDiscCardTops = () => page.evaluate(() => {
    const centerTop = document.querySelector<HTMLElement>(".workbench-center")?.getBoundingClientRect().top ?? 0
    return Array.from(document.querySelectorAll<HTMLElement>(".disc-slot-card"))
      .map(el => el.getBoundingClientRect().top - centerTop)
  })
  const readOverflowMetrics = () => page.evaluate(() => {
    const center = document.querySelector<HTMLElement>(".workbench-center")
    return {
      docOverflow: document.documentElement.scrollWidth - window.innerWidth,
      centerOverflow: center ? center.scrollWidth - center.clientWidth : 0,
    }
  })

  const priorityTops = await readDiscCardTops()
  expect(priorityTops).toHaveLength(6)
  const overflowPriority = await readOverflowMetrics()
  expect(overflowPriority.docOverflow).toBeLessThanOrEqual(2)
  expect(overflowPriority.centerOverflow).toBeLessThanOrEqual(2)

  // 切换到「伤害优先」验证下方 6 张驱动盘卡片 0 纵向跳动与 0 横向溢出
  await damageBtn.click()
  await expect(damageBtn).toHaveAttribute("aria-checked", "true")
  await expect(page.getByTestId("optimizer-priority-summary-line")).toHaveCount(0)
  const damageTops = await readDiscCardTops()
  expect(damageTops).toHaveLength(6)
  for (let i = 0; i < 6; i += 1) {
    expect(Math.abs(damageTops[i] - priorityTops[i]), `slot ${i + 1} top shifted on switch to damage`).toBeLessThanOrEqual(1)
  }
  const overflowDamage = await readOverflowMetrics()
  expect(overflowDamage.docOverflow).toBeLessThanOrEqual(2)
  expect(overflowDamage.centerOverflow).toBeLessThanOrEqual(2)

  // 切回「属性优先」再次校验 0 纵向跳动
  await priorityBtn.click()
  await expect(priorityBtn).toHaveAttribute("aria-checked", "true")
  await expect(page.getByTestId("optimizer-priority-summary-line")).toBeVisible()
  const restoredTops = await readDiscCardTops()
  for (let i = 0; i < 6; i += 1) {
    expect(Math.abs(restoredTops[i] - priorityTops[i]), `slot ${i + 1} top shifted on switch back to priority`).toBeLessThanOrEqual(1)
  }

  // 桌面视口校验三栏高度平衡与一屏约束
  const viewport = page.viewportSize() ?? { width: 1440, height: 900 }
  if (viewport.width >= 1280) {
    const colMetrics = await page.evaluate(() => {
      const h = (sel: string) => Math.round(document.querySelector(sel)?.getBoundingClientRect().height ?? 0)
      return {
        leftH: h(".workbench-left"),
        centerH: h(".workbench-center"),
        rightH: h(".workbench-right"),
        docScrollH: document.documentElement.scrollHeight,
        innerH: window.innerHeight,
      }
    })
    if (viewport.height >= 900) {
      expect(Math.max(colMetrics.leftH, colMetrics.centerH, colMetrics.rightH) - Math.min(colMetrics.leftH, colMetrics.centerH, colMetrics.rightH)).toBeLessThanOrEqual(16)
      expect(colMetrics.docScrollH).toBeLessThanOrEqual(colMetrics.innerH + 2)
    } else {
      expect(colMetrics.leftH).toBeLessThanOrEqual(viewport.height - 20)
      expect(colMetrics.centerH).toBeLessThanOrEqual(viewport.height - 20)
      expect(colMetrics.rightH).toBeLessThanOrEqual(viewport.height - 20)
    }
  }

  // 用 7 盘最小夹具（仅 2 组方案）触发一次快速优化
  await page.getByTestId("start-optimization-btn").click()
  const emptyTeamContinue = page.getByTestId("empty-team-continue")
  if (await emptyTeamContinue.isVisible({ timeout: 1000 }).catch(() => false)) {
    await emptyTeamContinue.click()
  }
  const compareBtn = page.getByTestId("open-optimizer-comparison")
  await expect(compareBtn).toBeVisible({ timeout: 10_000 })

  // 校验「方案对比」弹窗无横向溢出
  await compareBtn.click()
  const compareSurface = page.locator('[data-layout-surface="optimizer-comparison"]')
  await expect(compareSurface).toBeVisible()
  await expect(compareSurface.getByTestId("comparison-row-1")).toBeVisible()
  await expect(compareSurface.getByTestId("comparison-row-1").locator(".comparison-badge")).toHaveAttribute("title", /.+/)
  const compareOverflow = await compareSurface.evaluate(el => ({
    surface: el.scrollWidth - el.clientWidth,
    dialog: (el.closest('[role="dialog"]') as HTMLElement | null)?.scrollWidth
      ? (el.closest('[role="dialog"]')!.scrollWidth - el.closest('[role="dialog"]')!.clientWidth)
      : 0,
    doc: document.documentElement.scrollWidth - window.innerWidth,
  }))
  expect(compareOverflow.surface).toBeLessThanOrEqual(2)
  expect(compareOverflow.dialog).toBeLessThanOrEqual(2)
  expect(compareOverflow.doc).toBeLessThanOrEqual(2)
  await page.keyboard.press("Escape")
  await expect(compareSurface).toHaveCount(0)

  // 校验「驱动盘词条分析」的「目标进度」页签可切换且无横向溢出
  await page.getByTestId("open-drive-disc-analysis").click()
  const analysisSurface = page.locator('[data-layout-surface="drive-disc-analysis"]')
  await expect(analysisSurface).toBeVisible()
  await expect(analysisSurface.getByTestId("analysis-goal-progress")).toBeVisible()
  await analysisSurface.getByRole("radio", { name: "输出差异", exact: true }).click()
  await expect(analysisSurface.getByTestId("analysis-goal-progress")).toHaveCount(0)
  await analysisSurface.getByRole("radio", { name: "目标进度", exact: true }).click()
  await expect(analysisSurface.getByTestId("analysis-goal-progress")).toBeVisible()
  const goalTableWrap = analysisSurface.getByTestId("analysis-goal-progress")
  const firstGoalRow = goalTableWrap.locator("tbody tr").first()
  const firstGoalGuidance = firstGoalRow.locator("td").last()
  await expect(firstGoalGuidance).not.toHaveText("")
  await expect(firstGoalGuidance).not.toContainText("机制已满")
  if ((page.viewportSize()?.width ?? 0) === 390) {
    for (const cellIndex of [2, 3, 4, 5]) {
      await expect(firstGoalRow.locator("td").nth(cellIndex)).toBeInViewport({ ratio: 1 })
    }
    await expect(firstGoalGuidance).toHaveCSS("white-space", "normal")
    const narrowGoalMetrics = await goalTableWrap.evaluate(el => {
      const firstRow = el.querySelector("tbody tr")
      const cells = firstRow ? Array.from(firstRow.querySelectorAll("td")) : []
      const criticalCells = cells.slice(2, 6).map(cell => {
        const rect = cell.getBoundingClientRect()
        return {
          left: rect.left,
          right: rect.right,
          height: rect.height,
          overflowX: cell.scrollWidth - cell.clientWidth,
        }
      })
      return {
        wrapOverflowX: el.scrollWidth - el.clientWidth,
        viewportWidth: window.innerWidth,
        criticalCells,
      }
    })
    expect(narrowGoalMetrics.wrapOverflowX).toBeLessThanOrEqual(2)
    expect(narrowGoalMetrics.criticalCells).toHaveLength(4)
    for (const cell of narrowGoalMetrics.criticalCells) {
      expect(cell.left).toBeGreaterThanOrEqual(0)
      expect(cell.right).toBeLessThanOrEqual(narrowGoalMetrics.viewportWidth)
      expect(cell.height).toBeGreaterThan(0)
      expect(cell.overflowX).toBeLessThanOrEqual(2)
    }
  }
  await expectStableLayout(page, "drive-disc-analysis")
  await page.keyboard.press("Escape")
  await expect(analysisSurface).toHaveCount(0)
})
