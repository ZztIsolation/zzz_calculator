import { maintenanceSandbox } from "./e2e/maintenance-sandbox"
import { defineConfig } from "@playwright/test"

const executablePath = process.env.PLAYWRIGHT_EXECUTABLE_PATH?.trim() || undefined
const video = process.env.PLAYWRIGHT_DISABLE_VIDEO === "1"
  ? "off"
  : process.env.CI
    ? "on-first-retry"
    : "retain-on-failure"
const port = Number(process.env.PLAYWRIGHT_PORT || 8787)
const baseURL = `http://127.0.0.1:${port}`
const optimizedCiMatrix = process.env.PLAYWRIGHT_CI_MATRIX !== "full" && process.env.PLAYWRIGHT_MATRIX !== "full"
const responsiveSpecs = [
  /(?:^|[\\/])layout\.e2e\.ts$/,
  /(?:^|[\\/])calculation-modal-layout\.e2e\.ts$/,
  /(?:^|[\\/])teammate-buff-picker\.e2e\.ts$/,
]
const responsiveDesktop1366Specs = [
  ...responsiveSpecs,
  /(?:^|[\\/])scanner-browser-feedback\.e2e\.ts$/,
]
const responsiveMobileSpecs = [
  ...responsiveDesktop1366Specs,
  /(?:^|[\\/])agent-select\.e2e\.ts$/,
]
const project = (name: string, use: Record<string, unknown>, testMatch?: RegExp[]) => ({
  name,
  use,
  ...(optimizedCiMatrix && testMatch ? { testMatch } : {}),
})

export default defineConfig({
  testDir: "./e2e",
  testMatch: "**/*.e2e.ts",
  outputDir: "../output/playwright/test-results",
  fullyParallel: false,
  workers: process.env.CI ? 1 : undefined,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI
    ? [["line"], ["./e2e/matrix-reporter.ts"], ["html", { outputFolder: "../output/playwright/report", open: "never" }]]
    : [["line"], ["./e2e/matrix-reporter.ts"]],
  use: {
    baseURL,
    launchOptions: executablePath ? { executablePath } : undefined,
    screenshot: "only-on-failure",
    trace: process.env.CI ? "on-first-retry" : "retain-on-failure",
    video,
  },
  projects: [
    project("desktop-1920", { viewport: { width: 1920, height: 1080 } }),
    project("desktop-1440", { viewport: { width: 1440, height: 1000 } }, responsiveSpecs),
    project("desktop-1366", { viewport: { width: 1366, height: 768 } }, responsiveDesktop1366Specs),
    project("desktop-125-percent", { viewport: { width: 1536, height: 864 }, deviceScaleFactor: 1.25 }, responsiveSpecs),
    project("mobile-390", { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }, responsiveMobileSpecs),
  ],
  webServer: {
    command: "npm --prefix .. run serve",
    url: `${baseURL}/api/health`,
    env: {
      PORT: String(port),
      DRIVE_DISC_RESERVATIONS_UI_ENABLED: "false",
      DRIVE_DISC_EXCLUSIONS_UI_ENABLED: "false",
    },
    reuseExistingServer: !maintenanceSandbox && !process.env.CI,
    timeout: 120_000,
  },
})
