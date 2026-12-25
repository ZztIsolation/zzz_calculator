import { expect, test, type Page } from "@playwright/test"
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from "./default-agent-helper"
import { maintenanceSandbox } from "./maintenance-sandbox"

async function openTeamBuffModal(page: Page) {
  await page.getByTestId("open-buff-picker").click()
  await expect(page.getByTestId("team-master-rail")).toBeVisible()
}

async function chooseTeammate(page: Page, slot: number, queryOrName: string, expectedName = queryOrName) {
  const nav = page.getByTestId(`team-nav-slot-${slot}`)
  const picker = page.getByTestId("teammate-inline-picker")
  if (await nav.isVisible()) {
    await nav.click()
  }
  if (!(await picker.isVisible())) {
    const emptyPick = page.getByTestId(`team-empty-pick-${slot}`)
    const switchBtn = page.getByTestId(`team-switch-slot-${slot}`)
    if (await emptyPick.isVisible()) await emptyPick.click()
    else if (await switchBtn.isVisible()) await switchBtn.click()
    await expect(picker).toBeVisible()
  }
  const input = page.locator('[data-testid="teammate-picker-search"] input')
  await input.fill(queryOrName)
  await input.press("Enter")
  const colSlot = page.getByTestId(`teammate-slot-${slot}`)
  if (await colSlot.isVisible()) {
    await expect(colSlot).toContainText(expectedName)
  } else {
    await expect(page.getByTestId(`team-nav-slot-${slot}`)).toContainText(expectedName)
  }
}

test("Astra legacy dual-input conflict notice, single core input, save/reopen preservation, narrow layout, and custom panel bounds", async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("phase3b-astra-seeded")) return
    sessionStorage.setItem("phase3b-astra-seeded", "1")
    const buildDoc = {
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "zhu_yuan",
          byAgent: {
            zhu_yuan: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 0,
              buffPickerState: {
                origin: "legacyUser",
                teammateSlots: [{ teammateId: "yaojiayin", cinemaLevel: 2 }, null],
              },
              combat: {
                activeBuffIds: [
                  "yaojiayin.core_andante_atk",
                  "yaojiayin.cinema_2.core_andante_atk_bonus",
                ],
                runtimeInputs: {
                  "yaojiayin.core_andante_atk": {
                    effects: { yaojiayin_core_andante_atk_flat: { sourceValue: 2963, coverage: 1 } },
                  },
                  "yaojiayin.cinema_2.core_andante_atk_bonus": {
                    effects: { yaojiayin_cinema_2_core_atk_delta: { sourceValue: 3429, coverage: 0.5 } },
                  },
                },
              },
            },
          },
        },
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildDoc))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })

  await page.goto("/")

  // Normal workbench surfaces conflict notice without mutating archive
  const workbenchConflict = page.getByTestId("workbench-shared-mechanism-conflict-notice")
  await expect(workbenchConflict).toBeVisible()
  await expect(workbenchConflict).toContainText("2963")
  await expect(workbenchConflict).toContainText("3429")

  // Open Team Buff picker: single core ATK input + modifier-only C2 switch + conflict notice
  await openTeamBuffModal(page)
  const modalConflict = page.getByTestId("shared-mechanism-conflict-notice")
  await expect(modalConflict).toBeVisible()
  await expect(modalConflict).toContainText("2963")
  await expect(modalConflict).toContainText("3429")

  const coreCard = page.locator('[data-buff-id="yaojiayin.core_andante_atk"]')
  const c2Card = page.locator('[data-buff-id="yaojiayin.cinema_2.core_andante_atk_bonus"]')
  await expect(coreCard.locator(".runtime-grid input")).toHaveCount(1)
  await expect(coreCard.locator(".runtime-grid input")).toHaveValue("2963")
  await expect(coreCard.locator(".rule-coverage-control input")).toHaveCount(1)
  await expect(c2Card.locator(".runtime-grid input")).toHaveCount(0)
  await expect(c2Card.locator(".rule-coverage-control input")).toHaveCount(0)
  await expect(c2Card).toContainText("19%")
  await expect(c2Card).toContainText("400")

  // Narrow viewports (390px and 320px): zero page-level horizontal overflow with conflict notice visible
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(modalConflict).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(2)
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // Apply & reload: legacy archive entry is preserved without silent overwrite
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  await page.reload()
  await expect(page.getByTestId("workbench-shared-mechanism-conflict-notice")).toBeVisible()
  const persistedRuntime = await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    return doc.byOwner?.default?.byAgent?.zhu_yuan?.combat?.runtimeInputs
  })
  expect(persistedRuntime["yaojiayin.core_andante_atk"].effects.yaojiayin_core_andante_atk_flat.sourceValue).toBe(2963)
  expect(persistedRuntime["yaojiayin.cinema_2.core_andante_atk_bonus"].effects.yaojiayin_cinema_2_core_atk_delta.sourceValue).toBe(3429)

  // Switch to Custom Panel mode on Astra C2 and verify 2962 vs 2963 cap (+1599.5 vs +1600)
  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    doc.byOwner.default.currentAgentId = "yaojiayin"
    doc.byOwner.default.byAgent.yaojiayin = {
      agentLevel: 60,
      coreSkillLevel: "F",
      cinemaLevel: 2,
      wEngineId: "zzz_wiki_1107",
      wEngineLevel: 60,
      wEngineModificationLevel: 1,
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
  })
  await page.goto("/")
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  const atkInput = page.getByTestId("custom-stat-atk").locator("input")
  await atkInput.fill("2963")
  await atkInput.blur()
  // 2963 out-of-combat + 1600 in-combat cap = 4,563
  await expect(page.locator(".workbench-right")).toContainText("4,563")
  await atkInput.fill("2962")
  await atkInput.blur()
  // 2962 + 1599.48 = 4,561.5
  await expect(page.locator(".workbench-right")).toContainText("4,561")
})

test("Zhao Cohesion stays off in Yixuan+Zhao duo, auto-enables with 3rd Support, and preserves manual override across reload", async ({ page }) => {
  test.setTimeout(60_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("phase3b-zhao-seeded")) return
    sessionStorage.setItem("phase3b-zhao-seeded", "1")
    const buildDoc = {
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "yixuan",
          byAgent: { yixuan: { agentLevel: 60, coreSkillLevel: "F", cinemaLevel: 0 } },
        },
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildDoc))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })

  await page.goto("/")
  await openTeamBuffModal(page)
  await chooseTeammate(page, 0, "照")
  const cohesionCard = page.locator('[data-buff-id="zhao.additional.cohesion"]')
  await expect(cohesionCard).toBeVisible()
  await expect(cohesionCard).not.toHaveClass(/is-selected/)

  // Adding 3rd Support Nicole auto-enables Zhao Cohesion
  await chooseTeammate(page, 1, "妮可")
  await expect(cohesionCard).toHaveClass(/is-selected/)
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)

  // Reopen, manually uncheck Cohesion, apply, reload -> manual choice persists
  await openTeamBuffModal(page)
  await expect(cohesionCard).toHaveClass(/is-selected/)
  await cohesionCard.locator(".buff-row-toggle").click()
  await expect(cohesionCard).not.toHaveClass(/is-selected/)
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)

  await page.reload()
  await openTeamBuffModal(page)
  await expect(cohesionCard).not.toHaveClass(/is-selected/)
})

test("edits Astra shared mechanism, saves/reopens cleanly, saves linked teammate C2 without derived copies, and stays readable in narrow container", { tag: "@maintenance" }, async ({ page, request }) => {
  test.skip(!maintenanceSandbox, "Run with the isolated maintenance sandbox runner")
  test.setTimeout(60_000)
  const readCatalog = async () => (await (await request.get("/api/maintenance/catalog")).json()).data
  const initialCatalog = await readCatalog()
  const originalAstra = initialCatalog.agents.agents.find((agent: any) => agent.id === "yaojiayin")

  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/maintenance")
    await page.locator(".record-option").filter({ hasText: "耀嘉音" }).click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("耀嘉音")

    // Linked read-only previews render for corePassive, skillBuffs, and cinemaBuffs
    await expect(page.getByTestId("linked-self-preview-corePassive")).toContainText("比例=35")
    await expect(page.getByTestId("linked-self-preview-skill-0")).toContainText("20%")
    await expect(page.getByTestId("linked-self-preview-cinema-2")).toContainText("19%")

    // SharedMechanismEditor displays Chinese controls & parameter deltas
    const mechCards = page.locator(".shared-mechanism-card")
    await expect(mechCards).toHaveCount(4)
    await expect(page.getByTestId("linked-self-preview-cinema-1")).toContainText("18%")
    const c2Card = mechCards.filter({ has: page.getByRole("heading", { name: "影画二：贪心艺术核心加攻增强" }) })
    await expect(c2Card).toContainText("比例增量")
    await expect(c2Card).toContainText("上限增量")

    // Edit Astra shared mechanism name and save -> reload -> verify persisted & raw linked consumers
    const firstNameInput = mechCards.first().locator(".maintenance-field").filter({ has: page.getByText("机制名称", { exact: true }) }).locator("input").first()
    await firstNameInput.fill("《如歌的行板》核心加攻·沙箱验证")
    const saveResp = page.waitForResponse(res => res.url().endsWith("/api/maintenance/agents") && res.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await saveResp).ok()).toBe(true)
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")

    await page.reload()
    await page.locator(".record-option").filter({ hasText: "耀嘉音" }).click()
    await expect(firstNameInput).toHaveValue("《如歌的行板》核心加攻·沙箱验证")
    const savedAstra = (await readCatalog()).agents.agents.find((agent: any) => agent.id === "yaojiayin")
    expect(savedAstra.combatBuffs.corePassive.effects).toEqual([])
    expect(savedAstra.combatBuffs.cinemaBuffs.find((b: any) => b.cinemaLevel === 1)).toMatchObject({
      mechanismRef: { mechanismId: "cinema1_res_reduction" }, effects: [],
    })
    expect(savedAstra.combatBuffs.cinemaBuffs.find((b: any) => b.cinemaLevel === 2).buffModifiers).toEqual([])

    // Narrow container check on /maintenance (390px)
    await page.setViewportSize({ width: 390, height: 844 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(2)
    await page.setViewportSize({ width: 1440, height: 900 })

    // Teammate Buffs tab: Astra C2 read-only linked preview saves cleanly
    await page.locator(".maintenance-tabs button").filter({ hasText: "队友 Buff" }).click()
    await page.locator(".record-option").filter({ hasText: "耀嘉音" }).click()
    await page.locator(".teammate-buff-item").filter({ hasText: "影画二" }).locator("button.teammate-buff-select").click()
    await expect(page.locator(".linked-mechanism-preview")).toContainText("19%")
    const teamSaveResp = page.waitForResponse(res => res.url().endsWith("/api/maintenance/teammate-buffs") && res.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await teamSaveResp).ok()).toBe(true)
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")
  } finally {
    const latest = await readCatalog()
    expect((await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.yaojiayin}"` },
      data: originalAstra,
    })).ok()).toBe(true)
  }
})
