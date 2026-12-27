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

async function assertNoHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
  expect(overflow).toBeLessThanOrEqual(2)
}

test("4B legacy Soukaku/Pan saves keep 2499 & explicit 0 coverage and C1 manual 0 across cancel/apply/reload, with follow UI and 320/390/125% layout", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("phase4b-team-seeded")) return
    sessionStorage.setItem("phase4b-team-seeded", "1")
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
                teammateSlots: [
                  { teammateId: "pan_yinhu", cinemaLevel: 6 },
                  { teammateId: "soukaku", cinemaLevel: 4 },
                ],
              },
              combat: {
                activeBuffIds: [
                  "pan_yinhu.core_open_meridians_sheer_force",
                  "pan_yinhu.cinema_6_open_meridians_amplify",
                  "pan_yinhu.additional_stupefaction_dmg",
                  "pan_yinhu.cinema_1_stupefaction_dmg",
                  "soukaku.core_fly_the_flag_atk",
                  "soukaku.additional_ice_damage",
                  "soukaku.cinema_4.fly_the_flag_ice_res_reduction",
                ],
                manuallyUncheckedDefaultBuffIds: [
                  "agent:zhu_yuan.corePassive",
                  "agent:zhu_yuan.additionalAbility",
                  "agent:zhu_yuan.cinema.1",
                ],
                runtimeInputs: {
                  "soukaku.core_fly_the_flag_atk": {
                    effects: { soukaku_core_fly_the_flag_atk: { sourceValue: 2499, sourceManual: true, coverage: 0 } },
                  },
                  "pan_yinhu.core_open_meridians_sheer_force": {
                    effects: { pan_yinhu_core_sheer_force: { sourceValue: 2800, sourceManual: true, coverage: 1 } },
                  },
                  "pan_yinhu.additional_stupefaction_dmg": {
                    effects: { pan_yinhu_additional_stupefaction_dmg: { coverage: 0.5 } },
                  },
                  "pan_yinhu.cinema_1_stupefaction_dmg": {
                    effects: { pan_yinhu_cinema_1_stupefaction_dmg: { coverage: 1 } },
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
  await openTeamBuffModal(page)

  const soukakuCore = page.locator('[data-buff-id="soukaku.core_fly_the_flag_atk"]')
  const soukakuIce = page.locator('[data-buff-id="soukaku.additional_ice_damage"]')
  const soukakuC4 = page.locator('[data-buff-id="soukaku.cinema_4.fly_the_flag_ice_res_reduction"]')
  const panCore = page.locator('[data-buff-id="pan_yinhu.core_open_meridians_sheer_force"]')
  const panC6 = page.locator('[data-buff-id="pan_yinhu.cinema_6_open_meridians_amplify"]')
  const panAdd = page.locator('[data-buff-id="pan_yinhu.additional_stupefaction_dmg"]')
  const panC1 = page.locator('[data-buff-id="pan_yinhu.cinema_1_stupefaction_dmg"]')

  // Legacy values preserved; Soukaku ice & C4 independent of core coverage 0 (no follow notice)
  await expect(soukakuCore.locator(".runtime-grid input")).toHaveValue("2499")
  await expect(soukakuCore.locator(".rule-coverage-control input")).toHaveValue("0")
  await expect(soukakuIce.getByTestId("buff-follow-coverage-status")).toHaveCount(0)
  await expect(soukakuC4.getByTestId("buff-follow-coverage-status")).toHaveCount(0)

  // Pan Open Meridians 2800 ATK -> 504 base, C6 modifier preview present; C1 follows Stupefaction 50% while own input stays 100
  await expect(panCore).toContainText("504")
  await expect(panC6).toBeVisible()
  await expect(panAdd.locator(".rule-coverage-control input")).toHaveValue("50")
  await expect(panC1.getByTestId("buff-follow-coverage-status")).toContainText("50%")
  await expect(panC1.locator(".rule-coverage-control input")).toHaveValue("100")

  // 1152 (1440 at 125%), 390 and 320px: zero horizontal overflow with notice visible
  for (const width of [1152, 390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await expect(panC1.getByTestId("buff-follow-coverage-status")).toBeVisible()
    await assertNoHorizontalOverflow(page)
  }
  await page.setViewportSize({ width: 1440, height: 900 })

  // Draft edit then Cancel: nothing persisted, reopen still 2499 / 0
  await soukakuCore.locator(".runtime-grid input").fill("3000")
  await panC1.locator(".rule-coverage-control input").fill("80")
  await page.getByRole("button", { name: "取消", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  await openTeamBuffModal(page)
  await expect(soukakuCore.locator(".runtime-grid input")).toHaveValue("2499")
  await expect(panC1.locator(".rule-coverage-control input")).toHaveValue("100")

  // Uncheck Stupefaction -> C1 inactive notice with enable button; click enable re-checks Stupefaction
  await panAdd.locator(".buff-row-toggle").click()
  await expect(panC1.getByTestId("buff-follow-coverage-status")).toContainText("未启用")
  await panC1.getByTestId("buff-follow-enable-target").click()
  await expect(panAdd).toHaveClass(/is-selected/)

  // Set C1 own coverage explicitly to 0 -> non-intrusive manual-0 reminder without enable button; Apply + reload persists all
  await panC1.locator(".rule-coverage-control input").fill("0")
  await panC1.locator(".rule-coverage-control input").blur()
  await expect(panC1.getByTestId("buff-follow-coverage-status")).toContainText("保留手动设置")
  await expect(panC1.getByTestId("buff-follow-enable-target")).toHaveCount(0)
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("team-master-rail")).toHaveCount(0)
  await page.reload()

  const persisted = await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    const cfg = doc.byOwner?.default?.byAgent?.zhu_yuan
    return { runtimeInputs: cfg?.combat?.runtimeInputs ?? cfg?.runtimeInputs, activeIds: cfg?.combat?.activeBuffIds ?? cfg?.selectedBuffIds }
  })
  expect(persisted.runtimeInputs["soukaku.core_fly_the_flag_atk"].effects.soukaku_core_fly_the_flag_atk).toMatchObject({ sourceValue: 2499, coverage: 0 })
  expect(persisted.runtimeInputs["pan_yinhu.cinema_1_stupefaction_dmg"].effects.pan_yinhu_cinema_1_stupefaction_dmg.coverage).toBe(0)
  expect(persisted.activeIds).toContain("pan_yinhu.cinema_1_stupefaction_dmg")

  // Reopen modal after reload: values intact; setting Stupefaction to 50% keeps manual C1 0
  await openTeamBuffModal(page)
  await expect(soukakuCore.locator(".runtime-grid input")).toHaveValue("2499")
  await expect(soukakuCore.locator(".rule-coverage-control input")).toHaveValue("0")
  await expect(panC1.locator(".rule-coverage-control input")).toHaveValue("0")
  const panAddCov = panAdd.locator(".rule-coverage-control input")
  await panAddCov.fill("50")
  await panAddCov.blur()
  await expect(panC1.getByTestId("buff-follow-coverage-status")).toContainText("保留手动设置")
  await expect(panC1.locator(".rule-coverage-control input")).toHaveValue("0")
  await page.getByRole("button", { name: "取消", exact: true }).click()

  // Fresh pick of Soukaku on Burnice defaults to 2500 (+1000), never inheriting 2499 from Zhu Yuan's legacy save
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    doc.byOwner.default.currentAgentId = "burnice_white"
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
  })
  await page.reload()
  await openTeamBuffModal(page)
  await chooseTeammate(page, 0, "苍角")
  await expect(soukakuCore.locator(".runtime-grid input")).toHaveValue("2500")
  await expect(soukakuCore).toContainText("1000")
  await page.getByRole("button", { name: "取消", exact: true }).click()
})

test("4B custom panel Soukaku F scaling/core-off independence and Pan/Caesar self modals keep self-only rules isolated", async ({ page }) => {
  test.setTimeout(120_000)
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.addInitScript(({ defaultAppliedKey, defaultAppliedDoc }) => {
    if (sessionStorage.getItem("phase4b-self-seeded")) return
    sessionStorage.setItem("phase4b-self-seeded", "1")
    const buildDoc = {
      version: 2,
      currentOwnerId: "default",
      byOwner: {
        default: {
          currentAgentId: "soukaku",
          byAgent: {
            soukaku: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 4,
              wEngineId: "zzz_wiki_215",
              wEngineLevel: 60,
              wEngineModificationLevel: 1,
              combat: {
                manuallyUncheckedDefaultBuffIds: ["wEngine:zzz_wiki_215.self", "wEngine:zzz_wiki_215.team"],
              },
            },
            pan_yinhu: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 6,
              wEngineId: "zzz_wiki_1345",
              wEngineLevel: 60,
              wEngineModificationLevel: 1,
              combat: {
                manuallyUncheckedDefaultBuffIds: ["wEngine:zzz_wiki_1345.self", "wEngine:zzz_wiki_1345.team"],
              },
            },
            caesar_king: {
              agentLevel: 60,
              coreSkillLevel: "F",
              cinemaLevel: 6,
              wEngineId: "zzz_wiki_799",
              wEngineLevel: 60,
              wEngineModificationLevel: 1,
              combat: {
                manuallyUncheckedDefaultBuffIds: ["wEngine:zzz_wiki_799.self", "wEngine:zzz_wiki_799.team"],
              },
            },
          },
        },
      },
    }
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(buildDoc))
    if (defaultAppliedDoc) localStorage.setItem(defaultAppliedKey, defaultAppliedDoc)
  }, { defaultAppliedKey: APPLIED_DEFAULT_AGENT_STORAGE_KEY, defaultAppliedDoc: appliedDefaultAgentDocument() })

  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "自定义面板" }).click()
  await page.goto("/")
  await expect(page.getByTestId("custom-panel-workbench-column")).toBeVisible()

  const atkInput = page.getByTestId("custom-stat-atk").locator("input")
  await atkInput.fill("2500")
  await atkInput.blur()
  await expect(page.locator(".workbench-right")).toContainText("3,500")

  await atkInput.fill("2499")
  await atkInput.blur()
  await expect(page.locator(".workbench-right")).toContainText("3,498.6")

  // Uncheck self corePassive -> ATK drops to 2499 (no Soukaku core bonus), iceDmg/C4 independent, and custom Soukaku 0 coverage does not stick
  await openCharacterBuffModal(page)
  const selfCore = page.locator('[data-buff-id="agent:soukaku.corePassive"]')
  const selfIce = page.locator('[data-buff-id="agent:soukaku.additionalAbility"]')
  const selfC4 = page.locator('[data-buff-id="agent:soukaku.cinema.4"]')
  await expect(selfC4).toBeVisible()
  await selfCore.locator(".buff-row-toggle").click()
  await expect(selfIce.getByTestId("buff-follow-coverage-status")).toHaveCount(0)
  await expect(selfC4.getByTestId("buff-follow-coverage-status")).toHaveCount(0)
  await page.getByRole("button", { name: "应用选择", exact: true }).click()
  await expect(page.getByTestId("character-master-rail")).toHaveCount(0)
  await expect(page.locator(".workbench-right")).toContainText("2,499")

  // Pan Yinhu main: self corePassive never produces Open Meridians 540 sheerForce even with own teammate entries selected; C1 follows self Stupefaction
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    doc.byOwner.default.currentAgentId = "pan_yinhu"
    doc.byOwner.default.byAgent.pan_yinhu.selectedBuffIds = [
      "pan_yinhu.core_open_meridians_sheer_force",
      "pan_yinhu.cinema_6_open_meridians_amplify",
      "pan_yinhu.additional_stupefaction_dmg",
      "pan_yinhu.cinema_1_stupefaction_dmg",
    ]
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
  })
  await page.goto("/settings")
  await page.getByTestId("settings-workbench-mode-row").getByRole("radio", { name: "驱动盘配装" }).click()
  await page.goto("/")
  await openCharacterBuffModal(page)
  const panSelfCore = page.locator('[data-buff-id="agent:pan_yinhu.corePassive"]')
  const panSelfAdd = page.locator('[data-buff-id="agent:pan_yinhu.additionalAbility"]')
  const panSelfC1 = page.locator('[data-buff-id="agent:pan_yinhu.cinema.1"]')
  await expect(panSelfCore).not.toContainText("贯穿力 +")
  await expect(panSelfCore.locator(".rule-coverage-control")).toHaveCount(0)
  await panSelfAdd.locator(".buff-row-toggle").click()
  await expect(panSelfC1.getByTestId("buff-follow-coverage-status")).toContainText("未启用")
  await page.getByRole("button", { name: "取消", exact: true }).click()

  // Caesar main: F core +1000, C2 card shows 150% while own buffModifiers stay modifier-only; C1 independent of core toggle
  await page.evaluate(() => {
    const doc = JSON.parse(localStorage.getItem("zzz-calculator.webapp.build.v1") || "{}")
    doc.byOwner.default.currentAgentId = "caesar_king"
    localStorage.setItem("zzz-calculator.webapp.build.v1", JSON.stringify(doc))
  })
  await page.goto("/")
  await openCharacterBuffModal(page)
  const caesarCore = page.locator('[data-buff-id="agent:caesar_king.corePassive"]')
  const caesarC2 = page.locator('[data-buff-id="agent:caesar_king.cinema.2"]')
  const caesarC1 = page.locator('[data-buff-id="agent:caesar_king.cinema.1"]')
  await expect(caesarCore).toContainText("1000")
  await expect(caesarC2).toContainText("150%")
  await expect(caesarC1).toContainText("15%")
  await caesarCore.locator(".buff-row-toggle").click()
  await expect(caesarC1.getByTestId("buff-follow-coverage-status")).toHaveCount(0)
  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 })
    await assertNoHorizontalOverflow(page)
  }
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole("button", { name: "取消", exact: true }).click()
})

test("4B maintenance sandbox edits shared templates, saves/reloads raw linked entries, blocks reverse-ref deletes and fits 320/390/125%", { tag: "@maintenance" }, async ({ page, request }) => {
  test.skip(!maintenanceSandbox, "Run with the isolated maintenance sandbox runner")
  test.setTimeout(150_000)
  const readCatalog = async () => (await (await request.get("/api/maintenance/catalog")).json()).data
  const initialCatalog = await readCatalog()
  const originalSoukaku = structuredClone(initialCatalog.agents.agents.find((agent: any) => agent.id === "soukaku"))
  const originalPan = structuredClone(initialCatalog.agents.agents.find((agent: any) => agent.id === "pan_yinhu"))

  try {
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto("/maintenance")
    await page.locator(".record-option").filter({ hasText: "苍角" }).first().click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("苍角")

    await expect(page.getByTestId("linked-self-preview-corePassive")).toContainText("比例=0.4")
    await expect(page.getByTestId("linked-self-preview-additionalAbility")).toContainText("20%")
    await expect(page.getByTestId("linked-self-preview-cinema-4")).toContainText("10%")
    await expect(page.getByTestId("linked-self-preview-cinema-6")).toHaveCount(0)

    const soukakuCards = page.locator(".shared-mechanism-card")
    await expect(soukakuCards).toHaveCount(3)
    await expect(soukakuCards.nth(0)).toContainText("涡流展旗加攻系数")
    await expect(soukakuCards.nth(0)).not.toContainText("flyTheFlagVortexAtkRatio")

    // Edit template ice value 20 -> 24 via '本人数值' input -> self linked preview updates -> save -> reload persists single source
    const iceCard = soukakuCards.nth(1)
    const valueInput = iceCard.locator(".maintenance-field").filter({ hasText: /^本人数值/ }).locator("input").first()
    await valueInput.fill("24")
    await valueInput.blur()
    await expect(page.getByTestId("linked-self-preview-additionalAbility")).toContainText("24%")
    const saveSoukaku = page.waitForResponse(res => res.url().endsWith("/api/maintenance/agents") && res.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await saveSoukaku).ok()).toBe(true)
    await expect(page.locator(".maintenance-save-strip")).toContainText("完整目录已刷新")

    await page.reload()
    await page.locator(".record-option").filter({ hasText: "苍角" }).first().click()
    await expect(page.getByTestId("linked-self-preview-additionalAbility")).toContainText("24%")
    const savedSoukaku = (await readCatalog()).agents.agents.find((agent: any) => agent.id === "soukaku")
    expect(savedSoukaku.combatBuffs.additionalAbility.effects).toEqual([])
    expect(savedSoukaku.combatBuffs.sharedMechanisms.find((m: any) => m.id === "fly_the_flag_ice_dmg").effects[0].value).toBe(24)

    // Pan Yinhu agent editor: 4 mechanisms, C1 followBuffCoverage without factor input, inline corePassive has no linked preview
    await page.locator(".record-option").filter({ hasText: "潘引壶" }).first().click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("潘引壶")
    const panCards = page.locator(".shared-mechanism-card")
    await expect(panCards).toHaveCount(4)
    await expect(panCards.nth(3)).toContainText("覆盖率随目标状态折算")
    await expect(panCards.nth(3)).not.toContainText("倍率")
    await expect(page.getByTestId("linked-self-preview-corePassive")).toHaveCount(0)
    await expect(page.getByTestId("linked-self-preview-cinema-1")).toContainText("气绝")

    // Teammate Buffs -> Pan Yinhu: C6 modifier-only linked preview 720 saves cleanly with modifierIds preserved
    const panBuffItem = (label: string) => page.locator(".teammate-buff-item").filter({
      has: page.locator("button.teammate-buff-select strong", { hasText: new RegExp(`^${label}$`) }),
    })
    await page.locator(".maintenance-tabs button").filter({ hasText: "队友 Buff" }).click()
    await page.locator(".record-option").filter({ hasText: "潘引壶" }).first().click()
    await panBuffItem("影画六").locator("button.teammate-buff-select").click()
    await expect(page.locator(".linked-mechanism-preview")).toContainText("720")
    const saveTeam = page.waitForResponse(res => res.url().endsWith("/api/maintenance/teammate-buffs") && res.request().method() === "POST")
    await page.getByRole("button", { name: "保存", exact: true }).first().click()
    expect((await saveTeam).ok()).toBe(true)

    const rawPanGroup = (await readCatalog()).combatBuffs.teammates.find((g: any) => g.id === "pan_yinhu")
    const savedPanC6 = rawPanGroup.buffs.find((b: any) => b.id === "pan_yinhu.cinema_6_open_meridians_amplify")
    expect(savedPanC6.effects).toEqual([])
    expect(savedPanC6.buffModifiers).toEqual([])
    expect(savedPanC6.modifierIds).toEqual({ open_meridians_c6_amplify_modifier: "pan_yinhu_cinema_6_amplify_core_sheer_force" })

    // Delete Stupefaction target while C1 followBuffCoverage references it -> 400 blocked and retained
    await panBuffItem("额外能力").locator("button.teammate-buff-select").click()
    await page.getByRole("button", { name: "删除当前 Buff" }).click()
    const delStupefaction = page.waitForResponse(res => res.url().includes("/api/maintenance/teammate-buffs/pan_yinhu/") && res.request().method() === "DELETE")
    await page.locator(".n-modal, [role='dialog']").getByRole("button", { name: "删除", exact: true }).click()
    expect((await delStupefaction).status()).toBe(400)
    await expect(page.locator(".maintenance-save-strip")).toContainText("删除失败")
    await expect(panBuffItem("额外能力")).toHaveCount(1)

    // Delete Open Meridians core target while C6 multiplyResolvedValue references it -> 400 blocked and retained
    await panBuffItem("核心被动（F级）").locator("button.teammate-buff-select").click()
    await page.getByRole("button", { name: "删除当前 Buff" }).click()
    const delCore = page.waitForResponse(res => res.url().includes("/api/maintenance/teammate-buffs/pan_yinhu/") && res.request().method() === "DELETE")
    await page.locator(".n-modal, [role='dialog']").getByRole("button", { name: "删除", exact: true }).click()
    expect((await delCore).status()).toBe(400)
    await expect(page.locator(".maintenance-save-strip")).toContainText("删除失败")

    // Caesar agent editor: Chinese aegisAtkBonus label, C2 linked modifier preview, inline C6 untouched
    await page.locator(".maintenance-tabs button").filter({ hasText: "角色" }).first().click()
    await page.locator(".record-option").filter({ hasText: "凯撒" }).first().click()
    await expect(page.locator(".maintenance-editor-head")).toContainText("凯撒")
    const caesarCards = page.locator(".shared-mechanism-card")
    await expect(caesarCards).toHaveCount(4)
    await expect(caesarCards.first()).toContainText("荣光之盾加攻")
    await expect(caesarCards.first()).not.toContainText("aegisAtkBonus")
    await expect(page.getByTestId("linked-self-preview-corePassive")).toContainText("1000")
    await expect(page.getByTestId("linked-self-preview-cinema-2")).toContainText("150%")
    await expect(page.getByTestId("linked-self-preview-cinema-6")).toHaveCount(0)

    for (const width of [1152, 390, 320]) {
      await page.setViewportSize({ width, height: 844 })
      await assertNoHorizontalOverflow(page)
    }
  } finally {
    const latest = await readCatalog()
    expect((await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.soukaku}"` },
      data: originalSoukaku,
    })).ok()).toBe(true)
    expect((await request.post("/api/maintenance/agents", {
      headers: { "If-Match": `"${latest.agentRevisions.pan_yinhu}"` },
      data: originalPan,
    })).ok()).toBe(true)
  }
})
