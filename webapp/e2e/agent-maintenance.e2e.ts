import { readFile, writeFile } from "node:fs/promises"
import path from "node:path"
import { maintenanceSandbox } from "./maintenance-sandbox"
import { expect, test, type Page } from "@playwright/test"
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from "./default-agent-helper"

// This spec writes catalogs. The dedicated runner supplies a disposable data directory.
test.skip(!maintenanceSandbox, "Run with the isolated agent-maintenance browser runner")

async function selectVelina(page: Page) {
  await page.goto("/maintenance")
  await page.locator(".record-option").filter({ hasText: "维琳娜" }).click()
  await expect(page.locator(".maintenance-editor-head")).toContainText("维琳娜")
}
function nameInput(page: Page) {
  return page.locator(".maintenance-field").filter({ has: page.getByText("中文名称", { exact: true }) }).locator("input").first()
}

test("default two-piece choices can be edited, previewed, saved and cleared", async ({ page, request }, testInfo) => {
  test.setTimeout(60_000)
  const readCatalog = async () => (await (await request.get("/api/maintenance/catalog")).json()).data
  const original = (await readCatalog()).agents.agents.find((agent: any) => agent.id === "velina")
  const field = page.locator(".maintenance-field").filter({ has: page.getByText("默认 2 件套", { exact: true }) })
  const save = async () => {
    const response = page.waitForResponse(response => response.url().endsWith("/api/maintenance/agents") && response.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await response).ok()).toBe(true)
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")
  }
  const toggleSet = async (label: string) => {
    // Click the padding: the center may be a selected tag's remove button.
    await field.locator(".n-base-selection").click({ position: { x: 5, y: 5 } })
    await field.locator("input").fill(label)
    await page.locator(".n-base-select-option:visible").filter({ hasText: label }).click()
    await page.getByRole("heading", { name: "优先驱动盘", exact: true }).click()
    await expect(page.locator(".n-base-select-menu:visible")).toHaveCount(0)
  }
  try {
    await selectVelina(page)
    await expect(field).toContainText("摇摆爵士")
    await expect(field).toContainText("月光骑士颂")
    await toggleSet("摇摆爵士")
    await expect(field).toContainText("月光骑士颂")
    await expect(field).not.toContainText("摇摆爵士")
    await save()
    expect((await readCatalog()).agents.agents.find((agent: any) => agent.id === "velina").preferredDriveDiscs.defaultTwoPieceSetIds).toEqual(["moonlight_lullaby"])
    await page.reload()
    await page.locator(".record-option").filter({ hasText: "维琳娜" }).click()
    await expect(field).toContainText("月光骑士颂")
    await toggleSet("摇摆爵士")
    await expect(field).toContainText("月光骑士颂")
    await expect(field).toContainText("摇摆爵士")
    await page.locator(".save-preview summary").click()
    await expect(page.locator(".save-preview pre")).toContainText('"默认 2 件套"')
    await expect(page.locator(".save-preview pre")).toContainText("摇摆爵士")
    await expect(page.locator(".save-preview pre")).not.toContainText("swing_jazz")
    await save()
    await field.screenshot({ path: testInfo.outputPath("default-two-piece.png") })
    for (const label of ["摇摆爵士", "月光骑士颂"]) {
      await toggleSet(label)
    }
    await expect(field).not.toContainText("摇摆爵士")
    await expect(field).not.toContainText("月光骑士颂")
    await save()
    await page.reload()
    await page.locator(".record-option").filter({ hasText: "维琳娜" }).click()
    await expect(field).not.toContainText("摇摆爵士")
    await expect(field).not.toContainText("月光骑士颂")
    expect((await readCatalog()).agents.agents.find((agent: any) => agent.id === "velina").preferredDriveDiscs.defaultTwoPieceSetIds ?? []).toEqual([])
  } finally {
    const latest = await readCatalog()
    expect((await request.post("/api/maintenance/agents", { headers: { "If-Match": `"${latest.agentRevisions.velina}"` }, data: original })).ok()).toBe(true)
  }
})

test("Velina preserves old two-piece settings and a manual clear", async ({ page }) => {
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("two-piece-seeded")) return
    sessionStorage.setItem("two-piece-seeded", "1")
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({ version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "velina", byAgent: { velina: {} } } } }))
    localStorage.setItem("zzz-calculator.webapp.optimizer.v1", JSON.stringify({ version: 4, currentAgentId: "velina", byAgent: { velina: { twoPieceSetIds: ["hormone_punk"] } } }))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })
  await page.goto("/")
  const field = page.locator('[data-layout-field="two-piece-sets"]')
  await expect(field).toContainText("额外 2 件套")
  await expect(field).toContainText("激素朋克")
  await expect(field).not.toContainText("摇摆爵士")
  await expect(field).not.toContainText("月光骑士颂")
  await field.getByRole("button", { name: "清空", exact: true }).click()
  await expect(field).toContainText("自动匹配任意 2 件套")
  await page.reload()
  await expect(field).toContainText("自动匹配任意 2 件套")
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("zzz-calculator.webapp.optimizer.v1")!).byAgent.velina)
  expect(saved.twoPieceSetIds).toEqual([])
  expect(saved.twoPieceSetSource).toBe("manual")
  expect(saved.twoPieceDefaultsVersion).toBe(1)
})

test("role save conflict survives refresh and retains the default rotation", async ({ page, browser, request }, testInfo) => {
  // Two editors, a reload and a final conditional write share the test timeout.
  test.setTimeout(60_000)
  const data = (await (await request.get("/api/maintenance/catalog")).json()).data
  const original = data.agents.agents.find((agent: any) => agent.id === "velina")
  const otherContext = await browser.newContext({ baseURL: testInfo.project.use.baseURL as string, viewport: testInfo.project.use.viewport })
  const other = await otherContext.newPage()
  try {
    await selectVelina(page)
    await selectVelina(other)
    await nameInput(page).fill("维琳娜·服务器修改")
    await nameInput(other).fill("维琳娜·本机草稿")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")
    await other.getByRole("button", { name: "保存", exact: true }).first().click()
    await expect(other.locator(".agent-conflict-panel")).toBeVisible()
    await expect(other.getByRole("button", { name: "保存", exact: true }).first()).toBeDisabled()
    await other.reload()
    await expect(other.locator(".agent-conflict-panel")).toContainText("维琳娜·本机草稿")
    await expect(other.locator(".agent-conflict-panel")).toContainText("维琳娜·服务器修改")
    const panel = other.locator(".agent-conflict-panel")
    expect(await panel.evaluate(element => element.scrollWidth <= element.clientWidth + 2)).toBe(true)
    await panel.screenshot({ path: testInfo.outputPath("role-conflict.png") })
    await other.getByRole("button", { name: "保留我的修改", exact: true }).click()
    await other.getByRole("button", { name: "保存", exact: true }).first().click()
    await expect(other.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")
    const saved = (await (await request.get("/api/maintenance/catalog")).json()).data.agents.agents.find((agent: any) => agent.id === "velina")
    expect(saved.name.zhCN).toBe("维琳娜·本机草稿")
    expect(saved.defaultCalculationConfig.events).toEqual(original.defaultCalculationConfig.events)
    expect(saved.defaultCalculationConfig.name).toEqual(original.defaultCalculationConfig.name)
  } finally {
    await otherContext.close()
    const latest = (await (await request.get("/api/maintenance/catalog")).json()).data
    const response = await request.post("/api/maintenance/agents", { headers: { "If-Match": `"${latest.agentRevisions.velina}"` }, data: original })
    expect(response.ok()).toBe(true)
  }
})

test("same-origin editors keep unsaved changes across a save in another tab", async ({ page, request }) => {
  test.setTimeout(60_000)
  const data = (await (await request.get("/api/maintenance/catalog")).json()).data
  const original = data.agents.agents.find((agent: any) => agent.id === "velina")
  const other = await page.context().newPage()
  try {
    await selectVelina(page)
    await selectVelina(other)
    await nameInput(page).fill("维琳娜甲")
    await nameInput(other).fill("维琳娜乙")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")
    await expect(nameInput(other)).toHaveValue("维琳娜乙")
    other.once("dialog", dialog => dialog.accept())
    await other.reload()
    const conflict = other.locator(".agent-conflict-panel")
    await expect(conflict).toContainText("维琳娜乙", { timeout: 15_000 })
    await expect(conflict).toContainText("维琳娜甲")
    await expect(other.getByRole("button", { name: "保留我的修改", exact: true })).toBeVisible()
    await expect(other.getByRole("button", { name: "保存", exact: true }).first()).toBeDisabled()
    await page.reload()
    await expect(page.locator(".record-option").first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole("button", { name: "保留我的修改", exact: true })).toHaveCount(0)
  } finally {
    await other.close()
    const latest = (await (await request.get("/api/maintenance/catalog")).json()).data
    const response = await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.velina}"` }, data: original,
    })
    expect(response.ok()).toBe(true)
  }
})

async function seedFallback(page: Page) {
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("agent-maintenance-test-seeded")) return
    sessionStorage.setItem("agent-maintenance-test-seeded", "1")
    const config = { agentLevel: 60, cinemaLevel: 0, damage: { mode: "single", selectedEventId: "direct-1", events: [{ id: "direct-1", kind: "direct", skillMultiplier: 100, count: 1, critMode: "expected", stunned: true }] } }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({ version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "velina", byAgent: { velina: config } } } }))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })
  await page.goto("/")
}

test("a new Velina build uses the maintained Wind Corrosion default", async ({ page }) => {
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("velina-default-seeded")) return
    sessionStorage.setItem("velina-default-seeded", "1")
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify({ version: 2, currentOwnerId: "default", byOwner: { default: { currentAgentId: "velina", byAgent: { velina: {} } } } }))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })
  await page.goto("/")
  const section = page.locator(".workbench-calculation-section")
  const summaryRow = section.locator(".battle-row--clickable")
  await expect(section).toContainText("单次风化")
  await expect(section).toContainText("共 1 项事件")
  await expect(summaryRow).toHaveAttribute("title", "属性异常 · 风化 ×1")
  await expect(page.getByTestId("whitebox-single-event-title")).toHaveText("风化")
  await expect(page.locator(".velina-default-restore")).toHaveCount(0)
  await page.reload()
  await expect(section).toContainText("单次风化")
  await expect(section).toContainText("共 1 项事件")
  await expect(summaryRow).toHaveAttribute("title", "属性异常 · 风化 ×1")
  await expect(page.getByTestId("whitebox-single-event-title")).toHaveText("风化")
  const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1")!).byOwner.default.byAgent.velina.damage)
  expect(saved.mode).toBe("adminDefault")
  expect(saved.selectedEventId).toBe("velina-broad-vortex-release")
  expect(saved.events).toHaveLength(1)
  expect(saved.events[0]).toMatchObject({
    id: "velina-broad-vortex-release",
    kind: "anomaly",
    settlementType: "attribute",
    anomalyEffect: "wind_corrosion",
    anomalyVariant: "normal",
    procCount: 1,
    count: 1,
    stunned: true,
  })
  expect(saved.events[0]).not.toHaveProperty("releaseSource")
})

test("an existing Velina calculation survives reload without a recovery prompt", async ({ page }) => {
  await seedFallback(page)
  await expect(page.locator(".workbench-calculation-section")).toContainText("单个技能伤害")
  await expect(page.locator(".velina-default-restore")).toHaveCount(0)
  await page.reload()
  await expect(page.locator(".workbench-calculation-section")).toContainText("单个技能伤害")
  await expect(page.locator(".velina-default-restore")).toHaveCount(0)
})

test("maintenance refresh recovers an already written engine without resubmitting", async ({ page, request }) => {
  const data = process.env.ZZZ_CALCULATOR_DATA_DIR!
  const rules = path.join(data, "stat_rules.json")
  const originalRules = await readFile(rules)
  const engineFile = path.join(data, "w_engines.json")
  const engines = async () => JSON.parse(await readFile(engineFile, "utf8")).wEngines
  const original = (await engines())[0]
  const edited = "临时音擎·刷新验证"
  const writes: string[] = []
  page.on("request", req => {
    if (req.method() === "POST") writes.push(new URL(req.url()).pathname)
  })
  try {
    await page.goto("/maintenance")
    await page.locator(".maintenance-tabs button").filter({ hasText: "音擎" }).click()
    await expect(nameInput(page)).toHaveValue(original.name.zhCN)
    await nameInput(page).fill(edited)
    await writeFile(rules, "{broken")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    const status = page.locator(".maintenance-save-strip")
    await expect(status).toContainText("已保存，刷新失败")
    expect((await engines())[0].name.zhCN).toBe(edited)
    const liveName = async () => (await (await request.get("/api/catalog")).json()).wEngines[0].name.zhCN
    expect(await liveName()).toBe(original.name.zhCN)
    const retry = page.getByRole("button", { name: "刷新", exact: true }).first()
    await retry.click()
    await expect(status).toContainText("运行目录仍无法刷新")
    await writeFile(rules, originalRules)
    await retry.click()
    await expect(status).toContainText("完整目录已刷新")
    expect(await liveName()).toBe(edited)
    await expect(nameInput(page)).toHaveValue(edited)
    expect(writes).toEqual(["/api/maintenance/w-engines", "/api/maintenance/refresh-catalog", "/api/maintenance/refresh-catalog"])
  } finally {
    await writeFile(rules, originalRules)
    expect((await request.post("/api/maintenance/w-engines", { data: original })).ok()).toBe(true)
  }
})

test("Lucy optimization priorities support dynamic preview, redacted save preview, persistence, and delete protection", async ({ page, request }) => {
  test.setTimeout(60_000)
  const readCatalog = async () => (await (await request.get("/api/maintenance/catalog")).json()).data
  const readLucy = async () => (await readCatalog()).agents.agents.find((agent: any) => agent.id === "lucy")
  const original = await readLucy()

  const selectLucy = async () => {
    await page.locator(".record-option").filter({ hasText: "露西" }).click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("露西")
  }
  const save = async () => {
    const responsePromise = page.waitForResponse(
      response => response.url().endsWith("/api/maintenance/agents") && response.request().method() === "POST",
    )
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await responsePromise).status()).toBe(200)
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")
  }
  const selectObjectiveMode = async (optionText: string) => {
    const select = page.getByTestId("agent-default-objective-mode")
    await select.click()
    await page.locator(".n-base-select-option:visible").filter({ hasText: optionText }).click()
    await expect(select).toContainText(optionText)
  }

  try {
    await page.goto("/maintenance")
    await selectLucy()

    const prioritiesCard = page.getByTestId("agent-optimization-priorities-card")
    const dynamicPreview = page.getByTestId("agent-priority-dynamic-preview")
    const sourceSelect = page.getByTestId("priority-target-source-0")
    const mechanismSelect = page.getByTestId("priority-mechanism-select-0")
    const targetValueInput = page.getByLabel("第 1 优先级目标数值")

    await expect(dynamicPreview).toBeVisible()
    await expect(dynamicPreview).toContainText("2,266")
    await expect(dynamicPreview).toContainText("2,083")
    await expect(dynamicPreview).toContainText("1,923")
    await expect(sourceSelect).toHaveValue("mechanismCap")
    await expect(mechanismSelect).toHaveValue("cheer_on")

    expect(await prioritiesCard.evaluate(el => el.scrollWidth <= el.clientWidth + 2)).toBe(true)
    expect(await dynamicPreview.evaluate(el => el.scrollWidth <= el.clientWidth + 2)).toBe(true)

    const cheerOnCard = page.locator(".shared-mechanism-card").filter({
      has: page.locator("h4", { hasText: /^加油！$/ }),
    })
    await expect(cheerOnCard).toContainText("优化目标 · 局外攻击力")
    await expect(cheerOnCard.locator('button[title="删除共享机制（被引用时不可删除）"]')).toBeDisabled()

    await selectObjectiveMode("伤害优先")
    await sourceSelect.selectOption("fixed")
    await targetValueInput.fill("2100")
    await targetValueInput.blur()
    await expect(dynamicPreview).toHaveCount(0)

    const savePreviewSummary = page.locator(".save-preview summary")
    const savePreviewPre = page.locator(".save-preview pre")
    await savePreviewSummary.click()
    await expect(savePreviewPre).toContainText("默认优化模式")
    await expect(savePreviewPre).toContainText("伤害优先")
    await expect(savePreviewPre).toContainText("推荐优化优先级")
    await expect(savePreviewPre).toContainText("2100")
    await expect(savePreviewPre).not.toContainText("cheer_on")

    await save()

    const savedFixed = await readLucy()
    expect(savedFixed.preferredDriveDiscs.defaultObjectiveMode).toBe("damage")
    expect(savedFixed.preferredDriveDiscs.optimizationPriorities[0]).toEqual({
      type: "reach",
      stat: "atk",
      value: 2100,
    })
    expect(savedFixed.preferredDriveDiscs.optimizationPriorities[0]).not.toHaveProperty("targetSource")

    await page.reload()
    await selectLucy()
    await expect(page.getByTestId("agent-default-objective-mode")).toContainText("伤害优先")
    await expect(sourceSelect).toHaveValue("fixed")
    await expect(targetValueInput).toHaveValue("2100")

    await sourceSelect.selectOption("mechanismCap")
    await mechanismSelect.selectOption("cheer_on")
    await selectObjectiveMode("自动（有属性目标时默认属性优先）")
    await save()

    await page.reload()
    await selectLucy()
    await expect(dynamicPreview).toBeVisible()
    await expect(dynamicPreview).toContainText("2,266")
    await expect(dynamicPreview).toContainText("2,083")
    await expect(dynamicPreview).toContainText("1,923")
    await expect(sourceSelect).toHaveValue("mechanismCap")
    await expect(mechanismSelect).toHaveValue("cheer_on")

    const restored = await readLucy()
    expect(restored.preferredDriveDiscs.optimizationPriorities[0].targetSource?.mechanismId).toBe("cheer_on")
    expect(restored.preferredDriveDiscs.defaultObjectiveMode).toBeUndefined()
  } finally {
    const latest = await readCatalog()
    const response = await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.lucy}"` },
      data: original,
    })
    expect(response.ok()).toBe(true)
  }
})
