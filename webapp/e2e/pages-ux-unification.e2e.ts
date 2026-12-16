import { expect, test } from "@playwright/test"
import { expectNavigationFits } from "./navigation-assertions"

test("topbar account switcher handles long names across viewports, switches accounts safely, and enforces 0-disc /discs routing", async ({ page }) => {
  const pageErrors: string[] = []
  page.on("pageerror", err => pageErrors.push(String(err)))

  await page.route("**/api/app-config", route => route.fulfill({
    status: 200,
    contentType: "application/json",
    body: JSON.stringify({
      maintenanceEnabled: true,
      scanTelemetryEnabled: false,
      scanTelemetryRetentionDays: 30,
      enkaImportEnabled: true,
      driveDiscReservationsUiEnabled: true,
      driveDiscExclusionsUiEnabled: true,
      packetCaptureUiEnabled: true,
    }),
  }))

  await page.goto("/", { waitUntil: "networkidle" })

  // 1. 0-disc workbench directs user to /discs (NOT /import), where dual-mode OCR + Packet Capture empty state renders
  const gotoDiscsBtn = page.getByTestId("workbench-goto-discs-btn")
  await expect(gotoDiscsBtn).toBeVisible()
  await gotoDiscsBtn.click()
  await expect(page).toHaveURL(/\/discs$/)
  await expect(page.getByTestId("packet-capture-empty-state")).toBeVisible()
  await expect(page.getByTestId("empty-card-packet-capture")).toBeVisible()

  // Visiting /import clearly explains Enka showcase limitations and jumps to /discs?open=import -> opens dual-mode GameImportModal
  await page.goto("/import", { waitUntil: "networkidle" })
  await expect(page.getByTestId("enka-limitation-notice")).toContainText("公开展柜仅能读取游戏个人主页展示的角色及所穿驱动盘")
  await page.getByTestId("import-goto-discs-import").click()
  await expect(page).toHaveURL(/\/discs$/)
  const gameImportModal = page.locator('[data-layout-surface="game-import-modal"]')
  await expect(gameImportModal).toBeVisible()
  await expect(page.getByTestId("tab-packet-capture")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(gameImportModal).toBeHidden()

  // 2. Create a very long-named second account via topbar quick switcher and verify Escape + viewport overflow safety
  const trigger = page.getByTestId("topbar-account-trigger")
  await trigger.click()
  await expect(page.getByTestId("topbar-account-menu")).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(page.getByTestId("topbar-account-menu")).toHaveCount(0)
  await expect(trigger).toBeFocused()

  await trigger.click()
  await page.getByTestId("topbar-account-create").click()
  const modal = page.getByRole("dialog").filter({ hasText: "新建账号" })
  await expect(modal).toBeVisible()
  const longName = "超长测试账号名称用于验证窄屏顶栏单行截断不撑高不溢出ABCDEFGHIJKLMNOPQRSTUVWXYZ"
  await modal.getByPlaceholder("账号名称").fill(longName)
  await modal.getByRole("button", { name: "保存并切换", exact: true }).click()
  await expect(modal).toHaveCount(0)
  await expect(trigger).toHaveAttribute("title", new RegExp(longName.slice(0, 12)))

  for (const width of [320, 360, 390, 900, 901, 1440]) {
    await page.setViewportSize({ width, height: width <= 900 ? 844 : 960 })
    await expectNavigationFits(page)
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
    expect(overflow, `viewport ${width}px overflow`).toBeLessThanOrEqual(2)
  }

  // 3. Accounts page: 0-disc current account routes to /discs, showcase/export shortcuts are omitted, and non-current account can be switched
  await page.setViewportSize({ width: 1280, height: 900 })
  await trigger.click()
  await page.getByTestId("topbar-account-manage").click()
  await expect(page).toHaveURL(/\/accounts$/)
  await expect(page.getByTestId("account-action-discs")).toBeVisible()
  await expect(page.getByTestId("account-action-import")).toHaveCount(0)
  await expect(page.getByTestId("account-action-export")).toHaveCount(0)

  // Switch back to default account
  await page.getByRole("button", { name: "切换", exact: true }).first().click()
  await expect(trigger).toContainText("账号 /")

  // 4. Settings page: theme segmented control, offline scanner default path + copy action, and wrong-entry JSON redirection to /import#account-snapshot
  await page.goto("/settings", { waitUntil: "networkidle" })
  const themeBand = page.getByTestId("settings-theme-band")
  await expect(themeBand).toBeVisible()
  await themeBand.getByRole("radio", { name: "深色", exact: true }).click()
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark")
  await themeBand.getByRole("radio", { name: "浅色", exact: true }).click()
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light")
  await expect(page.getByTestId("scanner-storage-path")).toContainText("%LOCALAPPDATA%\\ZZZScannerNext")
  await expect(page.getByTestId("copy-scanner-storage-path")).toBeVisible()

  // Mis-selecting an account-snapshot JSON in PersonalBackupPanel guides user to /import#account-snapshot
  await page.getByLabel("选择完整备份恢复").setInputFiles({
    name: "single-account.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({
      format: "zzz-calculator-account-snapshot",
      version: 1,
      driveDiscs: [],
      agents: [],
    }), "utf8"),
  })
  await expect(page.getByTestId("backup-wrong-entry-alert")).toBeVisible()
  await page.getByTestId("backup-wrong-entry-link").click()
  await expect(page).toHaveURL(/\/import#account-snapshot$/)

  // Mis-pasting a personal-backup JSON in AccountSnapshotImportPanel guides user back to /settings#personal-backup
  const snapshotPanel = page.locator('[data-layout-surface="account-snapshot-import"]')
  await snapshotPanel.getByTestId("snapshot-toggle-paste").click()
  await snapshotPanel.getByLabel("账号快照 JSON 内容").locator("textarea").fill(JSON.stringify({
    format: "zzz-calculator-personal-backup",
    version: 1,
    data: {},
  }))
  await snapshotPanel.getByRole("button", { name: "解析预览", exact: true }).click()
  await expect(snapshotPanel.getByTestId("snapshot-wrong-entry-guidance")).toBeVisible()
  await snapshotPanel.getByTestId("snapshot-wrong-entry-action").click()
  await expect(page).toHaveURL(/\/settings#personal-backup$/)

  expect(pageErrors).toEqual([])
})
