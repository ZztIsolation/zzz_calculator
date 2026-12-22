import { expect, test } from "@playwright/test"

function parseIntStat(text: string): number {
  const numeric = Number(String(text).replace(/[^0-9.-]/g, ""))
  if (!Number.isFinite(numeric)) {
    throw new Error(`Unable to parse stat from: ${text}`)
  }
  return numeric
}

test("desktop custom buff attribute grid: alias search, 3x3 panel matrix, Enter to add, inline value edit, all-moves scope summary, enable/disable across reload, and zero overflow", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")

  const customPill = page.locator(".env-mini-pill", { hasText: "自定义" })
  await expect(customPill).toBeVisible()
  await expect(customPill).toContainText("0")

  // Wait until catalog calculation completes and read baseline in-combat DEF
  const defRow = page.locator(".workbench-right tr", { hasText: "防御力" }).first()
  await expect(defRow).toBeVisible()
  await expect(defRow.locator("td").nth(1)).toHaveText(/\d+/)
  const baseInCombatDef = parseIntStat(await defRow.locator("td").nth(1).innerText())
  expect(baseInCombatDef).toBeGreaterThan(0)

  // Open Environment -> Custom Buff tab directly via pill
  await customPill.click()
  const formPane = page.getByTestId("env-custom-form-pane")
  const listPane = page.getByTestId("env-custom-list-pane")
  await expect(formPane).toBeVisible()
  await expect(listPane).toBeVisible()

  // 1) Alias search: typing "爆伤" finds 暴击伤害% (no misleading 锐暴伤害-only result or empty state)
  const attrSearch = formPane.getByTestId("custom-attr-search").locator("input")
  await attrSearch.fill("爆伤")
  await expect(formPane.getByTestId("custom-attr-grid")).toContainText("暴击伤害%")
  await attrSearch.fill("")

  // 2) Verify 1A proximity: no large gap between last attribute tile and composer bar
  const lastTileBox = await formPane.locator(".custom-attr-tile").last().boundingBox()
  const composerBox = await formPane.locator(".custom-composer-bar").boundingBox()
  expect(lastTileBox).toBeTruthy()
  expect(composerBox).toBeTruthy()
  expect(composerBox!.y - (lastTileBox!.y + lastTileBox!.height)).toBeLessThanOrEqual(28)

  // Switch to 面板 category -> 3x3 matrix visible -> click 固定防御力 -> auto-focused value -> fill 300 + 50% coverage -> Enter to add
  await formPane.getByTestId("custom-cat-panel").click()
  await expect(formPane.getByTestId("custom-panel-matrix")).toBeVisible()
  await formPane.locator('[data-option-id="defFlat"]').click()
  const valueInput = formPane.locator(".custom-composer-field--value input")
  const coverageInput = formPane.locator(".custom-composer-field--coverage input")
  await expect(valueInput).toBeFocused()
  await valueInput.fill("300")
  await coverageInput.fill("50")
  await coverageInput.press("Enter")

  const defCard = listPane.locator(".env-custom-added-card", { hasText: "固定防御力" })
  await expect(defCard).toBeVisible()
  await expect(defCard).toContainText("+300")
  await expect(defCard).toContainText("覆盖率 50%")
  await expect(defCard).not.toContainText("自定义 Buff")

  // 3) Inline edit value on right-hand card: 300 -> 400 (50% coverage => +200 DEF)
  await defCard.getByTestId("custom-inline-value-btn").click()
  const inlineInput = defCard.getByTestId("custom-inline-value-editor").locator("input")
  await expect(inlineInput).toBeFocused()
  await inlineInput.fill("400")
  await inlineInput.press("Enter")
  await expect(defCard).toContainText("+400")

  // 4) Specific move buff: test 1366x768 with default concrete move (+ 倍率行 row!) + note input + draft guard visible
  await formPane.getByRole("radio", { name: "指定角色招式", exact: true }).click()
  const skillTargetGrid = formPane.locator("[data-layout-surface='custom-skill-target']")
  await expect(skillTargetGrid.locator("label").filter({ has: page.locator("span", { hasText: /^倍率行$/ }) })).toHaveCount(1)

  await page.setViewportSize({ width: 1366, height: 768 })
  await formPane.getByTestId("custom-toggle-note-btn").click()
  await valueInput.fill("25")
  await page.getByRole("button", { name: "应用选择" }).click()
  await expect(page.getByTestId("env-custom-draft-guard")).toBeVisible()
  // Even under worst-case 1366x768 height (concrete move + 倍率行 + note + draft guard), composer & add button stay inside pane and clickable
  const paneBox1366 = await formPane.boundingBox()
  const composer1366 = await formPane.locator(".custom-composer-bar").boundingBox()
  const scroll1366 = await formPane.locator(".custom-attr-scroll").boundingBox()
  const submit1366 = await formPane.locator(".custom-composer-submit").boundingBox()
  expect(paneBox1366 && composer1366 && scroll1366 && submit1366).toBeTruthy()
  expect(composer1366!.y + composer1366!.height).toBeLessThanOrEqual(paneBox1366!.y + paneBox1366!.height + 2)
  expect(scroll1366!.height).toBeGreaterThanOrEqual(68)
  const hitSubmitCenter = await page.evaluate(({ x, y }) => {
    const el = document.elementFromPoint(x, y)
    return Boolean(el && el.closest(".custom-composer-submit"))
  }, { x: submit1366!.x + submit1366!.width / 2, y: submit1366!.y + submit1366!.height / 2 })
  expect(hitSubmitCenter).toBe(true)
  const overflow1366 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow1366).toBeLessThanOrEqual(1)

  // Resume editing, switch to "该角色此大类的全部招式", collapse scope bar, and submit via Enter
  await page.getByTestId("env-custom-draft-guard").getByRole("button", { name: "继续编辑" }).click()
  await formPane.getByTestId("custom-toggle-note-btn").click()
  const moveField = skillTargetGrid.locator("label").filter({ has: page.locator("span", { hasText: /^招式$/ }) })
  await moveField.locator(".n-base-selection").click()
  await page.locator(".n-base-select-option", { hasText: "该角色此大类的全部招式" }).click()
  await expect(moveField).toContainText("该角色此大类的全部招式")
  await expect(skillTargetGrid.locator("label").filter({ has: page.locator("span", { hasText: /^倍率行$/ }) })).toHaveCount(0)
  await formPane.getByTestId("custom-specific-scope-box").getByRole("button", { name: /收起/ }).click()
  await expect(skillTargetGrid).toHaveCount(0)
  await expect(formPane.getByTestId("custom-specific-scope-box")).toContainText("全部招式")

  await valueInput.press("Enter")
  await expect(listPane).toContainText("技能目标伤害加成%")
  await expect(listPane).toContainText("全部招式")

  // 5) Check desktop 1440px zero horizontal overflow
  await page.setViewportSize({ width: 1440, height: 900 })
  const overflow1440 = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow1440).toBeLessThanOrEqual(1)

  // 6) Apply and verify workbench pill count + DEF increase (+200 from +400 * 50%)
  await page.getByRole("button", { name: "应用选择" }).click()
  await expect(formPane).toHaveCount(0)
  await expect(customPill).toContainText("2 项")
  await expect.poll(async () => parseIntStat(await defRow.locator("td").nth(1).innerText())).toBe(baseInCombatDef + 200)

  // 7) Reopen, disable 固定防御力, verify count 1/2 and DEF returns to baseline, then reload to verify persistence
  await customPill.click()
  await expect(listPane).toBeVisible()
  await defCard.locator(".n-checkbox").click()
  await expect(listPane).toContainText("已添加 2 项 · 启用 1 项")
  await page.getByRole("button", { name: "应用选择" }).click()
  await expect(customPill).toContainText("1/2")
  await expect.poll(async () => parseIntStat(await defRow.locator("td").nth(1).innerText())).toBe(baseInCombatDef)

  await page.reload()
  await expect(customPill).toContainText("1/2")
  await customPill.click()
  await expect(listPane).toContainText("已添加 2 项 · 启用 1 项")
  await expect(listPane).toContainText("+400")
  await expect(listPane).toContainText("全部招式")
})
