import { expect, test, type Page } from "@playwright/test"
import { APPLIED_DEFAULT_AGENT_STORAGE_KEY, appliedDefaultAgentDocument } from "./default-agent-helper"
import { maintenanceSandbox } from "./maintenance-sandbox"

async function openTeamBuffModal(page: Page) {
  await page.getByTestId("open-buff-picker").click()
  await expect(page.getByTestId("team-master-rail")).toBeVisible()
}

async function openCharacterBuffModal(page: Page) {
  await page.getByTestId("open-character-config").click()
  await expect(page.getByTestId("character-master-rail")).toBeVisible()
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

async function selectNaiveOption(page: Page, container: ReturnType<Page["locator"]>, optionText: string) {
  await container.click()
  await page.locator(".n-base-select-option").filter({ hasText: optionText }).first().click()
}

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(2)
}

test("Lucy legacy 1923 & coverage 0 preservation, C4 followBuffCoverage UI, new 2266 default, custom panel scaling, and 320/390/125% layout", async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("phase4a-lucy-seeded")) return
    sessionStorage.setItem("phase4a-lucy-seeded", "1")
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
                teammateSlots: [{ teammateId: "lucy", cinemaLevel: 4 }, null],
              },
              combat: {
                activeBuffIds: [
                  "lucy.ex_special_cheer_on",
                  "lucy.cinema_4.cheer_on_crit_dmg",
                ],
                runtimeInputs: {
                  "lucy.ex_special_cheer_on": {
                    effects: { lucy_ex_special_cheer_on_atk: { sourceValue: 1923, coverage: 1 } },
                  },
                  "lucy.cinema_4.cheer_on_crit_dmg": {
                    effects: { lucy_cinema_4_crit_dmg: { coverage: 1 } },
                  },
                },
              },
            },
            burnice_white: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 0,
            },
          },
        },
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildDoc))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })

  await page.goto("/")

  // Open Team Buff modal on legacy Zhu Yuan + Lucy C4: 1923 preserved (14级 +561.4), C4 active without warning
  await openTeamBuffModal(page)
  const cheerCard = page.locator('[data-buff-id="lucy.ex_special_cheer_on"]')
  const c4Card = page.locator('[data-buff-id="lucy.cinema_4.cheer_on_crit_dmg"]')
  await expect(cheerCard.locator(".runtime-grid input")).toHaveValue("1923")
  await expect(cheerCard).toContainText("561.366")
  await expect(c4Card.getByTestId("buff-follow-coverage-status")).toHaveCount(0)

  // Uncheck cheer_on -> C4 shows followBuffCoverage inactive notice + one-click enable button
  await cheerCard.locator(".buff-row-toggle").click()
  const followNotice = c4Card.getByTestId("buff-follow-coverage-status")
  await expect(followNotice).toBeVisible()
  await expect(followNotice).toContainText("未启用")
  await expect(followNotice).toContainText("不生效")

  // Narrow viewports (390px, 320px) & 125% desktop equivalent (1152px): zero horizontal overflow
  for (const width of [1152, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(followNotice).toBeVisible()
    await assertNoHorizontalOverflow(page)
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // Click one-click enable button -> re-enables cheer_on cleanly
  await c4Card.getByTestId("buff-follow-enable-target").click()
  await expect(cheerCard).toHaveClass(/is-selected/)
  await expect(c4Card.getByTestId("buff-follow-coverage-status")).toHaveCount(0)

  // Set cheer_on coverage to 50% -> C4 shows effective 50% while keeping its own input at 100%
  const cheerCovInput = cheerCard.locator(".rule-coverage-control input")
  await cheerCovInput.fill("50")
  await cheerCovInput.blur()
  await expect(c4Card.getByTestId("buff-follow-coverage-status")).toContainText("50%")
  await expect(c4Card.locator(".rule-coverage-control input")).toHaveValue("100")

  // Set cheer_on coverage to 0%, apply, reload -> explicit 0% and C4 100% persisted untouched
  await cheerCovInput.fill("0")
  await cheerCovInput.blur()
  await expect(c4Card.getByTestId("buff-follow-coverage-status")).toContainText("0%")
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  await page.reload()

  const persisted = await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    return doc.byOwner?.default?.byAgent?.zhu_yuan?.combat?.runtimeInputs
  })
  expect(persisted["lucy.ex_special_cheer_on"].effects.lucy_ex_special_cheer_on_atk.coverage).toBe(0)
  expect(persisted["lucy.cinema_4.cheer_on_crit_dmg"].effects.lucy_cinema_4_crit_dmg.coverage).toBe(1)

  // Newly picking Lucy teammate on Burnice defaults to 2266 ATK (+600 cap)
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    doc.byOwner.default.currentAgentId = "burnice_white"
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
  })
  await page.reload()
  await openTeamBuffModal(page)
  await chooseTeammate(page, 0, "露西")
  await expect(cheerCard.locator(".runtime-grid input")).toHaveValue("2266")
  await expect(cheerCard).toContainText("攻击力 +600")
  await page.getByRole("button", { name: "取消", exact: true }).click()

  // Switch to Custom Panel mode on Lucy C4: verify L12 1282->+377.7, 2266->+600, and self C4 followBuffCoverage
  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    doc.byOwner.default.currentAgentId = "lucy"
    doc.byOwner.default.byAgent.lucy = {
      agentLevel: 60,
      coreSkillLevel: "F",
      cinemaLevel: 4,
      wEngineId: "zzz_wiki_486",
      wEngineLevel: 60,
      wEngineModificationLevel: 1,
      skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
      combat: {
        manuallyUncheckedDefaultBuffIds: ["wEngine:zzz_wiki_486.team"],
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
  })
  await page.goto("/")
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()
  const atkInput = page.getByTestId("custom-stat-atk").locator("input")
  await atkInput.fill("1282")
  await atkInput.blur()
  // 1282 + 377.732 = 1,659.7; C4 active with cheer_on -> 60% critDmg
  await expect(page.locator(".workbench-right")).toContainText("1,659.7")
  await expect(page.locator(".workbench-right")).toContainText("60%")

  await atkInput.fill("2266")
  await atkInput.blur()
  // 2266 + 600 = 2,866
  await expect(page.locator(".workbench-right")).toContainText("2,866")

  // Uncheck self cheer_on in Character modal -> C4 shows followBuffCoverage notice & applying drops critDmg from 60% to 50%
  await openCharacterBuffModal(page)
  const selfCheer = page.locator('[data-buff-id="agent:lucy.skill.cheer_on"]')
  const selfC4 = page.locator('[data-buff-id="agent:lucy.cinema.4"]')
  await selfCheer.locator(".buff-row-toggle").click()
  await expect(selfC4.getByTestId("buff-follow-coverage-status")).toContainText("未启用「加油！」")
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("character-master-rail")).toHaveCount(0)
  await expect(page.locator(".workbench-right")).not.toContainText("60%")
  await expect(page.locator(".workbench-right")).toContainText("2,266")
})

test("Lucia main agent does not settle by sheerForce, scales darkbreaker 12/16, and Yixuan teammate darkbreaker 23999/24000 & tiers work cleanly", async ({ page }) => {
  test.setTimeout(90_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("phase4a-lucia-seeded")) return
    sessionStorage.setItem("phase4a-lucia-seeded", "1")
    const buildDoc = {
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "lucia_elowen",
          byAgent: {
            lucia_elowen: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 0,
              wEngineId: "zzz_wiki_1611",
              wEngineLevel: 60,
              wEngineModificationLevel: 1,
              skillLevels: { basic: 12, dodge: 12, assist: 12, special: 12, chain: 12 },
            },
            yixuan: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 0,
            },
          },
        },
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildDoc))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })

  // Switch to Custom Panel mode to test Lucia HP 11021 vs 24000 & darkbreaker on/off
  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.goto("/")
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()

  const hpInput = page.getByTestId("custom-stat-hp").locator("input")
  await hpInput.fill("24000")
  await hpInput.blur()
  const summaryValue = page.locator(".workbench-right .summary-value").first()
  await expect(summaryValue).toBeVisible()
  const dmgAt24000 = (await summaryValue.textContent())?.trim()
  expect(dmgAt24000).toMatch(/\d/)

  // Character modal: darkbreaker materializes as 破暗（12级）+900, switching to max -> 破暗（16级）+996, back to Lv12 + unchecking keeps Lv12 damage identical
  await openCharacterBuffModal(page)
  const darkRow = page.locator('[data-buff-id="agent:lucia_elowen.skill.darkbreaker"]')
  await expect(darkRow).toContainText("破暗（12级）")
  await expect(darkRow).toContainText("900")
  await page.getByTestId("skill-level-preset-max").click()
  await expect(darkRow).toContainText("破暗（16级）")
  await expect(darkRow).toContainText("996")
  await page.getByTestId("skill-level-preset-12").click()
  await expect(darkRow).toContainText("破暗（12级）")
  await darkRow.locator(".buff-row-toggle").click()
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("character-master-rail")).toHaveCount(0)

  const dmgWithoutDarkbreaker = (await summaryValue.textContent())?.trim()
  expect(dmgWithoutDarkbreaker).toBe(dmgAt24000)

  // Chorus consumes HP independently of Darkbreaker. Its own toggle restores the ATK-only control.
  await hpInput.fill("11021")
  await hpInput.blur()
  const readDamage = async () => Number((await summaryValue.innerText()).replace(/,/g, ""))
  await expect.poll(readDamage).toBeLessThan(Number(dmgAt24000!.replace(/,/g, "")))
  const lowHpDamage = await readDamage()
  await openCharacterBuffModal(page)
  const hpRow = page.locator('[data-buff-id="agent:lucia_elowen.skill.chorus_hp_final_hit"]')
  await expect(hpRow).toHaveClass(/is-selected/)
  await hpRow.locator(".buff-row-toggle").click()
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("character-master-rail")).toHaveCount(0)
  await expect.poll(readDamage).toBeLessThan(lowHpDamage)
  const atkOnly = await readDamage()
  expect(atkOnly).toBeGreaterThan(0)
  await hpInput.fill("24000")
  await hpInput.blur()
  expect(await readDamage()).toBe(atkOnly)

  // Switch back to normal workbench on Yixuan and pick Lucia teammate: 24000 -> 900/948/996, 23999 -> 892.6, 390/320px zero overflow
  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "驱动盘配装" }).click()
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    doc.byOwner.default.currentAgentId = "yixuan"
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
  })
  await page.goto("/")
  await openTeamBuffModal(page)
  await chooseTeammate(page, 0, "卢西娅")
  const darkTeamCard = page.locator('[data-buff-id="lucia_elowen.ex_special_darkbreaker_sheer_force"]')
  await expect(darkTeamCard).toContainText("强化特殊技（12级）")
  await expect(darkTeamCard).toContainText("贯穿力 +900")
  await selectNaiveOption(page, page.getByTestId("teammate-cinema-0"), "3 影")
  await expect(darkTeamCard).toContainText("强化特殊技（14级）")
  await expect(darkTeamCard).toContainText("贯穿力 +948")
  await selectNaiveOption(page, page.getByTestId("teammate-cinema-0"), "5 影")
  await expect(darkTeamCard).toContainText("强化特殊技（16级）")
  await expect(darkTeamCard).toContainText("贯穿力 +996")
  await selectNaiveOption(page, page.getByTestId("teammate-cinema-0"), "0 影")
  await expect(darkTeamCard).toContainText("贯穿力 +900")

  const teamHpInput = darkTeamCard.locator(".runtime-grid input")
  await teamHpInput.fill("23999")
  await teamHpInput.blur()
  await expect(darkTeamCard).toContainText("892.6")

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await assertNoHorizontalOverflow(page)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  await page.reload()
  await openTeamBuffModal(page)
  await expect(darkTeamCard.locator(".runtime-grid input")).toHaveValue("23999")
})

test("edits 4A Lucy & Lucia in isolated maintenance sandbox, verifies followBuffCoverage, raw save roundtrip, reverse-ref delete block, and narrow layout", { tag: "@maintenance" }, async ({ page, request }) => {
  test.skip(!maintenanceSandbox, "Run with the isolated maintenance sandbox runner")
  test.setTimeout(90_000)
  const readCatalog = async () => (await (await request.get("/api/maintenance/catalog")).json()).data
  const initialCatalog = await readCatalog()
  const originalLucy = initialCatalog.agents.agents.find((agent: any) => agent.id === "lucy")

  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/maintenance")
    await page.locator(".record-option").filter({ hasText: "露西" }).first().click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("露西")

    // Lucy linked previews + SharedMechanismEditor Chinese labels & followBuffCoverage
    await expect(page.getByTestId("linked-self-preview-skill-0")).toContainText("固定加成=88")
    await expect(page.getByTestId("linked-self-preview-cinema-4")).toContainText("加油！")
    const lucyMechCards = page.locator(".shared-mechanism-card")
    await expect(lucyMechCards).toHaveCount(2)
    await expect(lucyMechCards.nth(0)).toContainText("固定加成")
    await expect(lucyMechCards.nth(1)).toContainText("覆盖率随目标状态折算")
    await expect(lucyMechCards.nth(1)).not.toContainText("倍率")

    // Edit mechanism name -> save -> reload -> verify persisted & raw linked consumers stay empty
    const firstNameInput = lucyMechCards.first().locator(".maintenance-field").filter({ has: page.getByText("机制名称", { exact: true }) }).locator("input").first()
    await firstNameInput.fill("加油！·4A沙箱验证")
    const saveResp = page.waitForResponse(res => res.url().endsWith("/api/maintenance/agents") && res.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await saveResp).ok()).toBe(true)
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")

    await page.reload()
    await page.locator(".record-option").filter({ hasText: "露西" }).first().click()
    await expect(firstNameInput).toHaveValue("加油！·4A沙箱验证")
    const savedLucy = (await readCatalog()).agents.agents.find((agent: any) => agent.id === "lucy")
    expect(savedLucy.combatBuffs.skillBuffs[0].effects).toEqual([])
    expect(savedLucy.combatBuffs.cinemaBuffs[0].buffModifiers).toEqual([])

    // Narrow layout on /maintenance (390px, 320px)
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await assertNoHorizontalOverflow(page)
    }
    await page.setViewportSize({ width: 1440, height: 900 })

    // Lucia agent editor: 4 linked previews + standalone C2/C6 editable
    await page.locator(".record-option").filter({ hasText: "卢西娅" }).first().click()
    await expect(page.getByTestId("linked-self-preview-corePassive")).toContainText("20%")
    await expect(page.getByTestId("linked-self-preview-additionalAbility")).toContainText("30%")
    await expect(page.getByTestId("linked-self-preview-skill-0")).toContainText("上限=900")
    await expect(page.getByTestId("linked-self-preview-cinema-1")).toContainText("18%")
    await expect(page.getByTestId("linked-self-preview-cinema-2")).toHaveCount(0)

    // Teammate Buffs tab -> Lucy: C4 read-only saves cleanly, deleting reverse-referenced cheer_on is blocked
    await page.locator(".maintenance-tabs button").filter({ hasText: "队友 Buff" }).click()
    await page.locator(".record-option").filter({ hasText: "露西" }).first().click()
    await page.locator(".teammate-buff-item").filter({ hasText: "影画四" }).locator("button.teammate-buff-select").click()
    await expect(page.locator(".linked-mechanism-preview")).toContainText("加油！")
    const teamSaveResp = page.waitForResponse(res => res.url().endsWith("/api/maintenance/teammate-buffs") && res.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await teamSaveResp).ok()).toBe(true)

    await page.locator(".teammate-buff-item").filter({ hasText: "强化特殊技" }).locator("button.teammate-buff-select").click()
    await page.getByRole("button", { name: "删除当前 Buff" }).click()
    const delResp = page.waitForResponse(res => res.url().includes("/api/maintenance/teammate-buffs/lucy/") && res.request().method() === "DELETE")
    await page.locator(".n-modal, [role='dialog']").getByRole("button", { name: "删除", exact: true }).click()
    expect((await delResp).status()).toBe(400)
    await expect(page.locator(".maintenance-save-strip")).toContainText("删除失败")

    // Lucia teammate C2 stays editable (standalone) while darkbreaker is read-only
    await page.locator(".record-option").filter({ hasText: "卢西娅" }).first().click()
    await page.locator(".teammate-buff-item").filter({ hasText: "影画二" }).locator("button.teammate-buff-select").click()
    await expect(page.locator(".linked-mechanism-preview")).toHaveCount(0)
    await expect(page.locator(".buff-body-editor")).toContainText("Buff 规则")
  } finally {
    const latest = await readCatalog()
    expect((await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.lucy}"` },
      data: originalLucy,
    })).ok()).toBe(true)
  }
})
