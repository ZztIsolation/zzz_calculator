import { expect, test, type Page } from "@playwright/test"
import { readFile } from "node:fs/promises"

const snapshotPayload = {
  format: "zzz-calculator-account-snapshot",
  version: 1,
  exportedAt: "2026-12-06T12:00:00.000Z",
  source: { name: "e2e-exporter", version: "1.0.0", kind: "packet-capture" },
  skillLevelMode: "base",
  driveDiscs: [
    {
      id: "e2e-disc-1",
      uid: "e2e-uid-1",
      equipmentId: 34241, // 34200 荆棘玫瑰 S 1号位
      level: 15,
      locked: true,
      mainStat: { propertyId: 11103, value: 2200 },
      subStats: [
        { propertyId: 20103, value: 7.2, rolls: 3 },
        { propertyId: 21103, value: 14.4, rolls: 3 },
      ],
    },
    {
      id: "e2e-disc-2",
      uid: "e2e-uid-2",
      setId: 34200,
      slot: 2,
      rarity: "S",
      level: 15,
      mainStat: { propertyId: 12103, value: 316 },
      subStats: [{ propertyId: 20103, value: 4.8 }],
    },
    {
      id: "e2e-disc-future",
      equipmentId: 39945, // future uncatalogued set
      level: 15,
      mainStat: { propertyId: 12102, value: 30 },
      subStats: [],
    },
  ],
  wEngines: [
    { id: "e2e-we-1", uid: "we-u-1", wEngineId: 14109, level: 60, modification: 5, phase: 2 },
  ],
  agents: [
    {
      agentId: 1041, // 11号 (has potentialVision)
      level: 60,
      mindscape: 3,
      coreSkill: "F",
      potential: 3,
      skills: { basic: 11, dodge: 10, assist: 10, special: 12, chain: 12 },
      equipped: {
        wEngineRef: "e2e-we-1",
        driveDiscRefs: { "1": "e2e-disc-1", "2": "e2e-disc-2" },
      },
    },
    {
      agentId: 9999, // uncatalogued -> skipped
      level: 60,
      mindscape: 0,
      coreSkill: "F",
    },
  ],
}

async function mockAppConfig(page: Page) {
  await page.route("**/api/app-config", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      maintenanceEnabled: false,
      scanTelemetryEnabled: false,
      scanTelemetryRetentionDays: 30,
      enkaImportEnabled: true,
      driveDiscReservationsUiEnabled: false,
      driveDiscExclusionsUiEnabled: false,
    }),
  }))
}

async function readBuildSelection(page: Page) {
  return page.evaluate(() => JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}"))
}

async function readInventoryStore(page: Page) {
  return page.evaluate(() => new Promise<any>((resolve, reject) => {
    const req = indexedDB.open("zzz-calculator-user-store", 1)
    req.onerror = () => reject(req.error)
    req.onsuccess = () => {
      const db = req.result
      const tx = db.transaction("state", "readonly")
      const get = tx.objectStore("state").get("userDriveDiscStore")
      get.onerror = () => { db.close(); reject(get.error) }
      get.onsuccess = () => { const res = get.result; db.close(); resolve(res) }
    }
  }))
}

test("imports numeric-ID account snapshot end-to-end, calculates, persists, exports, and undoes cleanly", async ({ page }) => {
  const consoleErrors: string[] = []
  const pageErrors: string[] = []
  page.on("pageerror", err => pageErrors.push(String(err)))
  page.on("console", msg => {
    if (msg.type() === "error" && !msg.text().includes("ERR_CONNECTION_REFUSED")) {
      consoleErrors.push(msg.text())
    }
  })
  await mockAppConfig(page)
  await page.goto("/import", { waitUntil: "networkidle" })
  await expect(page.getByRole("heading", { name: "展柜数据导入" })).toBeVisible()

  const panel = page.locator('[data-layout-surface="account-snapshot-import"]')
  await expect(panel).toBeVisible()
  await panel.getByRole("button", { name: "直接粘贴 JSON 文本", exact: true }).click()
  await panel.getByLabel("账号快照 JSON 内容").locator("textarea").fill(JSON.stringify(snapshotPayload))
  await panel.getByRole("button", { name: "解析预览", exact: true }).click()

  await expect(panel).toContainText("新增 3")
  await expect(panel).toContainText("11号")
  await expect(panel).toContainText("潜能")
  await expect(panel).toContainText("已自动跳过")
  await expect(panel).toContainText("39900")

  await panel.getByRole("button", { name: "确认导入", exact: true }).click()
  await expect(panel).toContainText("导入完成")

  // Verify persisted IndexedDB & localStorage build config
  const storeAfter = await readInventoryStore(page)
  expect(storeAfter.driveDiscs).toHaveLength(3)
  expect(storeAfter.driveDiscs.some((d: any) => d.setId === "zzz_wiki_2121" && d.setName === "荆棘玫瑰")).toBe(true)
  expect(storeAfter.driveDiscs.some((d: any) => d.setId === "game-set-39900")).toBe(true)

  const buildAfter = await readBuildSelection(page)
  const s11 = buildAfter?.byOwner?.default?.byAgent?.soldier_11
  expect(s11).toMatchObject({
    agentLevel: 60,
    cinemaLevel: 3,
    coreSkillLevel: "F",
    potentialLevel: 3,
    wEngineId: "hailfall_star_palace",
    wEngineModificationLevel: 2,
    discMode: "loadout",
  })
  expect(s11.skillLevels).toEqual({ basic: 13, dodge: 12, assist: 12, special: 14, chain: 14 })

  // Export numeric-ID snapshot JSON and validate format
  const downloadPromise = page.waitForEvent("download")
  await panel.getByRole("button", { name: "导出账号文件", exact: true }).click()
  const downloadPath = await (await downloadPromise).path()
  expect(downloadPath).toBeTruthy()
  const exported = JSON.parse(await readFile(downloadPath!, "utf8"))
  expect(exported.format).toBe("zzz-calculator-account-snapshot")
  expect(exported.version).toBe(1)
  expect(exported.driveDiscs).toHaveLength(3)
  expect(exported.agents.some((a: any) => a.agentId === 1041 && a.potential === 3 && a.equipped?.wEngine?.phase === 2)).toBe(true)

  // Visit /discs after reload and confirm canonical name 荆棘玫瑰 is rendered
  await page.goto("/discs", { waitUntil: "networkidle" })
  await page.reload({ waitUntil: "networkidle" })
  await expect(page.locator("main.app-main")).toContainText("荆棘玫瑰")

  // Undo last import from /discs and confirm full rollback
  await page.getByRole("button", { name: "撤销上次导入", exact: true }).click()
  const confirmDialog = page.getByRole("dialog")
  await expect(confirmDialog).toBeVisible()
  await confirmDialog.getByRole("button", { name: "确认撤销", exact: true }).click()
  await expect(page.locator(".n-message").filter({ hasText: "已撤销上一次成功导入" }).last()).toBeVisible()

  const storeUndone = await readInventoryStore(page)
  expect(storeUndone.driveDiscs).toHaveLength(0)

  // Pasting an account snapshot inside the /discs drive-disc JSON modal redirects seamlessly
  await page.getByRole("button", { name: "导入文件", exact: true }).click()
  const legacyModal = page.locator(".n-modal").filter({ hasText: "导入驱动盘 JSON" })
  await expect(legacyModal).toBeVisible()
  await legacyModal.getByTestId("disc-import-toggle-paste").click()
  await legacyModal.getByLabel("驱动盘 JSON 内容").locator("textarea").fill(JSON.stringify(snapshotPayload))
  await legacyModal.getByRole("button", { name: "预览", exact: true }).click()
  const snapshotModal = page.locator(".n-modal").filter({ hasText: "导入账号数据文件" })
  await expect(snapshotModal).toBeVisible()
  await expect(snapshotModal).toContainText("新增 3")
  expect(pageErrors).toEqual([])
  expect(consoleErrors).toEqual([])
})

test("renders account snapshot import cleanly on narrow mobile viewport without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await mockAppConfig(page)
  await page.goto("/import", { waitUntil: "networkidle" })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)
})
